"""隔离回归测试。python -B windows/tools/test_runtime.py"""
import ctypes
import hashlib
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import zipfile
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backend
import core_update
import paths
import sysproxy
import tun_service
import yaml


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for k, v in vars(paths).copy().items():
            if isinstance(v, Path) and v.is_relative_to(paths.APP_ROOT / 'data'):
                self.enterContext(patch.object(paths, k, root / v.relative_to(paths.APP_ROOT / 'data')))
        # A failing assertion must never let cleanup stop the user's TUN.
        self.enterContext(patch.multiple(tun_service, start=Mock(), stop=Mock(), _elevate=Mock()))
        self.b = backend.Backend()
        self.reg = {'ProxyEnable': [0, 4], 'ProxyServer': ['old', 1]}
        self.enterContext(patch.multiple(sysproxy, _read=self.reg.get, _notify=Mock(),
            _write=lambda k, v, t: self.reg.update({k: [v, t]}), _delete=lambda k: self.reg.pop(k, None)))
        self.addCleanup(self.b.shutdown)

    def test_redirect_policy(self):
        source = 'https://example.com/path'
        self.assertEqual(backend._safe_redirect(source, '/file'), 'https://example.com/file')
        for target in ('file:///invalid', 'http://example.com', 'https://user@example.com/'):
            with self.assertRaises(ValueError):
                backend._safe_redirect(source, target)

    def test_invalid_subscription_never_downloaded_or_saved(self):
        original = dict(id='test', name='before', url='https://example.org/')
        self.b.index = dict(items=[original.copy()])
        with patch.object(self.b, '_download_sub', side_effect=ValueError('unexpected')) as fetch:
            for value in ('https://', 'https://:443', 'https://host:bad', 'https://host:65536',
                          'https://host:0', 'https://host:', 'https://bad host/', 'https://[bad'):
                self.assertFalse(self.b.import_profile_url(value)['ok'])
                self.assertFalse(self.b.edit_profile('test', 'new', value)['ok'])
                self.assertEqual(self.b._find('test'), original)
            fetch.assert_not_called()
        for value in ('https://example.org/a?key=x%2Fy', 'http://[::1]:8080/list'):
            self.assertTrue(self.b.edit_profile('test', 'new', value)['ok'])

    def test_late_download_cannot_overwrite_edited_subscription(self):
        item = dict(id='test', name='n', source='url', url='https://example.org/old',
                    file='test.yaml', userinfo=dict(total=100), update_interval=12)
        self.b.index = dict(items=[item])
        target = paths.PROFILES_DIR / 'test.yaml'
        target.write_text('original')
        def download(*a, **kw):
            self.b.edit_profile('test', 'n', 'https://example.org/new')
            return 'old', '', dict(total=500), 9
        with patch.object(self.b, '_download_sub', download), patch.object(backend, '_parse_profile_text', return_value=('old', {})):
            self.assertFalse(self.b.update_profile('test')['ok'])
        self.assertEqual(target.read_text(), 'original')
        self.assertNotIn('userinfo', item)
        self.assertNotIn('update_interval', item)

    def test_profile_listener_policy(self):
        self.b.index = {'active': 'local', 'items': [{'id': 'local', 'file': 'test.yaml'}]}
        source = paths.PROFILES_DIR / 'test.yaml'
        raw = dict(proxies=[dict(name='local', type='direct')], rules=['MATCH,DIRECT'],
                   dns=dict(listen='0.0.0.0:5053'), **{'external-controller-pipe': 'example',
                   'external-controller-unix': 'local.sock', 'listeners': [{}]})
        source.write_text(yaml.safe_dump(raw))
        self.assertTrue(self.b._build_runtime_config()[0])
        result = yaml.safe_load(paths.RUNTIME_CONFIG.read_bytes())
        self.assertFalse({'listeners', 'external-controller-pipe', 'external-controller-unix'} & result.keys())
        self.assertNotIn('listen', result['dns'])
        self.assertEqual(yaml.safe_load(source.read_bytes()), raw)

    def test_rejected_edit_keeps_original_profile(self):
        item = dict(id='sample', name='before', url='https://example.com/list')
        self.b.index = dict(active='sample', items=[item])
        self.assertFalse(self.b.edit_profile('sample', 'after', 'invalid')['ok'])
        self.assertEqual(item['name'], 'before')
        self.assertTrue(self.b.edit_profile('sample', 'after', '')['ok'])
        self.assertEqual(item['url'], 'https://example.com/list')

    def test_local_quota(self):
        import json
        import os
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, LOCALAPPDATA=folder):
            p = Path(folder) / 'ClashLite' / 'quota.json'
            self.assertIsNone(backend._node_quota('example'))
            p.parent.mkdir()
            q = dict(node='example', month='2026-01', used=10, limit=100, warning_at=80, updated=1)
            p.write_text(json.dumps(q))
            self.assertIsNone(backend._node_quota('other'))
            self.assertEqual(backend._node_quota('example')['used'], 10)
            for invalid in ['{', 'null', json.dumps(dict(q, limit=0)), json.dumps(dict(q, used=-1))]:
                p.write_text(invalid)
                self.assertIsNone(backend._node_quota('example'))

    def test_proxy(self):
        path = paths.SYSPROXY_BACKUP
        original = self.reg.copy()
        sysproxy.enable('127.0.0.1', 7897, path)
        sysproxy.enable('127.0.0.1', 7898, path, reapply=True)
        with patch.object(sysproxy, '_delete', side_effect=PermissionError):
            self.assertRaises(PermissionError, sysproxy.disable, path)
        self.assertTrue(path.exists())
        sysproxy.disable(path)
        self.assertEqual(self.reg, original)
        sysproxy.enable('127.0.0.1', 7897, path)
        self.reg['ProxyServer'] = ['other', 1]
        self.assertFalse(sysproxy.enable('127.0.0.1', 7898, path, reapply=True))
        sysproxy.disable(path)
        sysproxy.disable(path)
        self.assertEqual(sysproxy.current(), {'server': 'other', 'enabled': True})

    def test_external_proxy_change(self):
        b = self.b
        b.settings['system_proxy'] = True
        sysproxy.enable('127.0.0.1', b.settings['mixed_port'], paths.SYSPROXY_BACKUP)
        self.assertTrue(b.get_state()['system_proxy'])
        self.reg['ProxyEnable'] = [0, 4]
        self.assertFalse(b.get_state()['system_proxy'])
        self.reg.update(ProxyEnable=[1, 4], ProxyServer=['other', 1])
        self.assertFalse(b.system_proxy_active())
        other = self.reg.copy()
        b.set_system_proxy(False)
        self.assertEqual(self.reg, other)

    def test_startup_conflict_preserves_other_proxy(self):
        b = self.b
        b.settings.update(tun_mode=True, auto_system_proxy=True)
        b.index = {'active': 'local', 'items': [{'id': 'local', 'file': 'test.yaml'}]}
        self.reg.update(ProxyEnable=[1, 4], ProxyServer=['other', 1])
        original = self.reg.copy()
        with patch.object(b, '_try_import_cfw'), patch.object(b, 'update_tun_service', return_value={'ok': True}), \
                patch.object(tun_service, 'interface', side_effect=OSError('otherVPN')), \
                patch.object(b, 'set_system_proxy') as enable, patch.object(b, '_sampler_loop'), \
                patch.object(b, '_autoupdate_loop'), self.assertLogs(level='WARNING'):
            launch = b._launch_core
            with patch.object(b, '_launch_core', side_effect=lambda exe: launch(exe)
                              if b.settings['tun_mode'] else (True, '')):
                b.startup()
            enable.assert_not_called()
            self.assertIn('otherVPN', b.get_state()['tun_warning'])
            self.assertFalse(b.settings['tun_mode'])
            self.assertEqual(self.reg, original)

    def test_window_signature_is_private(self):
        shared = ctypes.windll.user32.SetWindowPos
        signature = shared.argtypes
        import winframe
        self.assertIsNot(winframe.user32.SetWindowPos, shared)
        self.assertEqual(shared.argtypes, signature)
        self.assertEqual(len(winframe.user32.SetWindowPos.argtypes), 7)

    def test_virtual_route_rejected_before_restart(self):
        b = self.b
        b.index = {'active': 'local', 'items': [{'id': 'local'}]}
        row = tun_service._IfRow(alias='otherVPN', oper_status=1, kind=6)
        with patch.object(tun_service, '_best_interface', return_value=row), \
                patch.object(tun_service, 'status', return_value=tun_service.STOPPED), \
                patch.object(b, 'start_core') as start, patch.object(b, '_save_settings') as save:
            for admin in (True, False):
                with patch.object(backend, '_is_admin', return_value=admin):
                    result = b.set_setting('tun_mode', True)
                    self.assertIn('otherVPN', result['error'])
                    self.assertFalse(b.settings['tun_mode'])
            start.assert_not_called()
            save.assert_not_called()
            row.flags, row.alias = 1, 'WLAN'
            with patch.object(tun_service,'route_snapshot',return_value=('WLAN',b'',None)):
                self.assertEqual(tun_service.interface(), 'WLAN')
            with patch.object(tun_service,'route_snapshot',return_value=('Other',b'',None)):
                self.assertRaises(OSError,tun_service.interface)
            row.kind = 131
            self.assertRaises(OSError, tun_service.interface)

    def test_retry_limit(self):
        b = self.b
        b._want_core = b.core_alive = True
        b._proc = Mock()
        b._proc.poll.return_value = 1
        b.settings['system_proxy'] = True
        sysproxy.enable('127.0.0.1', 7897, paths.SYSPROXY_BACKUP)
        with patch.object(backend.time, 'monotonic') as clock, patch.object(b, '_build_runtime_config',
                return_value=(False, 'simulated')) as build, self.assertLogs(level='ERROR'):
            for clock.return_value in range(100, 200):
                b._tick()
        self.assertEqual(build.call_count, 5)
        self.assertFalse(b._want_core or b.settings['system_proxy'] or sysproxy.current()['enabled'])

    def test_sampling(self):
        b = self.b
        b._want_core = b.core_alive = True
        b._proc = Mock()
        b._proc.poll.return_value = None
        b.set_ui_visible(False)
        b._api = Mock(return_value={'connections': [{'id': '1'}], 'downloadTotal': 42})
        with patch.object(backend.time, 'monotonic', return_value=100) as clock:
            b._tick()
            b._tick()
            self.assertEqual(b.get_connections()['downloadTotal'], 42)
            self.assertEqual(b.get_connections()['connections'][0]['id'], '1')
            self.assertEqual(b._api.call_count, 1)
            clock.return_value += 10
            b._api.return_value = {}
            b._tick()
            self.assertEqual(b.get_connections()['closed'][0]['id'], '1')

    def test_rotation(self):
        path = paths.LOGS_DIR / 'core.log'
        with backend._open_core_log(path) as f:
            f.write(b'x' * (6 << 20))
            f.flush()
            backend._rotate_log()
            f.write(b'new')
        self.assertEqual(path.read_bytes(), b'new')
        self.assertEqual(path.with_suffix('.log.1').stat().st_size, 5 << 20)

    def test_delay_fallback(self):
        self.b.core_alive = True
        with patch.object(self.b, '_test_one', side_effect=[0, 88]) as probe, \
                patch.object(self.b, '_refresh_proxies') as refresh:
            self.assertEqual(self.b.test_node_delay('sample')['delay'], 88)
            self.assertEqual(probe.call_count, 2)
            refresh.assert_called_once()

    def test_group_partial_fallback(self):
        b = self.b
        b.core_alive = True
        items = [{'name': n, 'leaf': True} for n in ('A', 'B', 'C')]
        b._proxies_snap = {'groups': [{'name': 'g', 'items': items}]}
        with patch.object(b, '_refresh_proxies'), patch.object(b, '_probe', return_value={'A': 20}), \
                patch.object(b, '_test_one', side_effect=lambda n, url: 50 if n == 'B' else 0) as probe:
            result = b.test_delay('g')
            self.assertEqual(result['delays'], {'A': 20, 'B': 50, 'C': 0})
            self.assertEqual(result['failed'], 1)
            self.assertCountEqual([c.args for c in probe.call_args_list],
                                  [(n, backend.BACKUP_DELAY_URL) for n in ('B', 'C')])

    def test_probe_error_labels(self):
        for status, detail, label in [(504, b'', '超时'), (503, b'DNS lookup', 'DNS'),
                                      (503, b'connection refused', '拒绝'), (503, b'', '内核测速失败')]:
            error = backend.urllib.error.HTTPError('local', status, '', {}, io.BytesIO(detail))
            with patch.object(self.b, '_probe', side_effect=error):
                delay, reason = self.b._try_probes('A', [backend.DELAY_URL])
                self.assertEqual(delay, 0)
                self.assertIn(label, reason)

    def test_local_http_status_fallback(self):
        self.start_local()
        hits = []

        class Handler(BaseHTTPRequestHandler):
            def do_HEAD(self):
                hits.append(self.path)
                self.send_response(403 if self.path == '/primary' else 200)
                self.end_headers()

            def log_message(self, *args):
                pass

        with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = f'http://127.0.0.1:{server.server_port}'
            try:
                with patch.dict(backend.PROBE_STATUS, {base + '/primary': 204, base + '/backup': 200}, clear=True):
                    result = self.b.test_node_delay('Local')
                    self.assertGreater(result['delay'], 0, result)
                    self.assertIn('/primary', hits)
                    self.assertIn('/backup', hits)
            finally:
                server.shutdown()
                thread.join()

    def test_service_mode(self):
        self.start_local()
        b = self.b
        with patch.object(backend, '_is_admin', return_value=False), \
                patch.object(tun_service, 'status', return_value=0) as status, \
                patch.object(tun_service, 'start') as start, patch.object(tun_service, 'stop') as stop, \
                patch.object(tun_service, 'interface', return_value='WLAN'):
            self.assertFalse(b.set_setting('tun_mode', True)['ok'])
            status.return_value = tun_service.STOPPED
            self.assertTrue(b.set_setting('tun_mode', True)['ok'])
            start.assert_called_once_with(b.settings['mixed_port'], b._proc.pid)
            cfg = yaml.safe_load(paths.RUNTIME_CONFIG.read_text('utf8'))
            self.assertFalse(cfg['tun']['enable'])
            self.assertEqual(cfg['interface-name'], 'WLAN')
            self.assertFalse(b.manage_tun_service(False)['ok'])
            self.assertTrue(b.set_setting('tun_mode', False)['ok'])
            stop.assert_called_once()
            self.assertNotIn('interface-name', yaml.safe_load(paths.RUNTIME_CONFIG.read_text('utf8')))
            start.side_effect = OSError('simulated')
            self.assertFalse(b.set_setting('tun_mode', True)['ok'])
            self.assertFalse(b.settings['tun_mode'])
            self.assertTrue(b.core_alive)

    def test_service_upgrade_startup(self):
        b = self.b
        with patch.object(b, '_try_import_cfw'), patch.object(tun_service, 'status', return_value=1), \
                patch.object(tun_service, 'versions', side_effect=[(1, 2), (2, 2)]), \
                patch.object(tun_service, '_elevate') as run:
            b.startup()
            run.assert_called_once_with('lite-update')
            self.assertEqual(b.get_state()['service_version'], 2)

    def test_service_upgrade_skip(self):
        with patch.object(tun_service, 'versions') as versions, patch.object(tun_service, '_elevate') as run:
            for pair in [(0, 0), (2, 2), (3, 2)]:
                versions.return_value = pair
                self.assertTrue(self.b.update_tun_service()['ok'])
            run.assert_not_called()

    def test_service_upgrade_cancel_retry(self):
        with patch.object(tun_service, 'versions', return_value=(1, 2)), \
                patch.object(tun_service, 'status', return_value=1), \
                patch.object(tun_service, '_elevate', side_effect=OSError('cancelled')):
            self.assertFalse(self.b.update_tun_service()['ok'])
            self.assertEqual(self.b._service_versions, (1, 2))
        with patch.object(tun_service, 'status', return_value=1), \
                patch.object(tun_service, '_elevate', side_effect=OSError('failed')), \
                patch.object(tun_service, 'start') as restart:
            self.assertRaises(OSError, tun_service.upgrade, (7897, 42))
            restart.assert_called_once_with(7897, 42)

    def test_service_install_cancelled(self):
        with patch.object(tun_service, 'manage', side_effect=OSError('cancelled')):
            self.assertFalse(self.b.manage_tun_service(True)['ok'])
            self.assertFalse(self.b.settings['tun_mode'])

    def test_core_checks(self):
        self.assertRaises(ValueError, core_update.binary, '../bad')
        self.assertRaises(ValueError, core_update.install, ('v1.2.3', '', '0' * 64), lambda _: b'bad')
        self.assertGreater(core_update.version('v1.20.0'), core_update.version('v1.9.99'))
        with patch.object(self.b, '_download_binary', return_value=b'{"tag_name":"v1.20.0","assets":[]}'):
            self.assertFalse(self.b.check_core_update()['ok'])

    def test_core_switch(self):
        b = self.b
        tag = core_update.BUNDLED
        self.start_local()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w') as z:
            z.write(paths.CORE_EXE, 'mihomo.exe')
        raw = buf.getvalue()
        release = (tag, 'fixture', hashlib.sha256(raw).hexdigest())
        with patch.object(core_update, 'BUNDLED', 'v1.0.0'), patch.object(core_update, 'latest', return_value=release), \
                patch.object(b, '_download_binary', return_value=raw):
            self.assertTrue(b.check_core_update()['available'])
            self.assertTrue(b.switch_core(tag)['ok'])
            self.assertEqual(b._proc.args[0], str(core_update.binary(tag)))
            self.assertTrue(b.restart_core()['ok'])
            self.assertTrue(b.switch_core('')['ok'])
            self.assertEqual(b._proc.args[0], str(paths.CORE_EXE))
            self.assertFalse(core_update.binary(tag).exists())
            with patch.object(core_update, 'install'):
                self.assertFalse(b.switch_core(tag)['ok'])
                self.assertTrue(b.core_alive)
                self.assertEqual(b.get_state()['core_tag'], '')

    def start_local(self):
        b = self.b
        with socket.socket() as a, socket.socket() as c:
            for sock, key in [(a, 'mixed_port'), (c, 'controller_port')]:
                sock.bind(('127.0.0.1', 0))
                b.settings[key] = sock.getsockname()[1]
        b.index = {'active': 'local', 'items': [{'id': 'local', 'file': 'test.yaml'}]}
        profile = paths.PROFILES_DIR / 'test.yaml'
        profile.write_text('proxies: [{name: Local, type: direct}]\nrules: ["MATCH,DIRECT"]')
        self.assertEqual(b.start_core(), (True, ''))
        return profile

    def test_fallback_policy(self):
        base={'proxy-groups':[{'name':'Group'}]}
        for key in ('DIRECT','REJECT','PASS','Missing','Group'):
            self.assertEqual(backend._build_simple_rules(dict(base,rules=['MATCH,'+key]))[-1],'MATCH,Group')
        self.assertRaises(ValueError,backend._build_simple_rules,{'proxies':[{'name':'D','type':'direct'}]})

    def test_global_safety(self):
        b=self.b
        b.core_alive=True
        values={'GLOBAL':{'now':'Group'},'Group':{'now':'DIRECT','all':['DIRECT']}}
        with patch.object(b,'_api',return_value={'proxies':values}) as api:
            self.assertFalse(b.set_mode('global')['ok'])
            values['Group']['now']='Group'
            self.assertFalse(b.set_mode('global')['ok'])
            self.assertEqual(b.settings['mode'],'rule')
            values['Group']['now']='Server'
            values['Server']={'type':'WireGuard'}
            self.assertTrue(b.set_mode('global')['ok'])
            api.side_effect=OSError()
            self.assertFalse(b.set_mode('direct')['ok'])
            self.assertEqual(b.settings['mode'],'global')

    def test_bypass_inputs_and_failure(self):
        b=self.b
        for values in [['a,b.exe'],['a.exe\n'],['a.exe']*65,['../bad.exe'],['notexe'],['*']]:
            self.assertFalse(b.set_bypass(values)['ok'])
        self.assertTrue(b.set_bypass(['QQ.exe','qq.exe'])['ok'])
        b.core_alive=True
        with patch.object(b,'reload_core',side_effect=[(False,'failed'),(True,'')]):
            self.assertFalse(b.set_bypass(['Test App.exe'])['ok'])
        self.assertEqual(b.settings['bypass_apps'],['QQ.exe'])

    def test_bypass_actual_core(self):
        b=self.b
        p=self.start_local()
        p.write_text('proxies: [{name: Sample, type: socks5, server: 127.0.0.1, port: 1}]\nrules: ["MATCH,DIRECT"]')
        self.assertTrue(b.reload_core()[0])
        self.assertTrue(b.select_proxy('GLOBAL','Sample')['ok'])
        self.assertTrue(b.set_bypass(['QQ.exe'])['ok'])
        self.assertTrue(b.set_mode('global')['ok'])
        rules=b.get_rules()['rules']
        self.assertEqual((rules[0]['payload'].lower(),rules[-1]['proxy']),('qq.exe','GLOBAL'))
        self.assertFalse(b.select_proxy('GLOBAL','DIRECT')['ok'])
        self.assertTrue(b.set_mode('direct')['ok'])
        self.assertTrue(b.set_mode('rule')['ok'])
        self.assertTrue(b.set_bypass([])['ok'])
        self.assertEqual(b.get_rules()['rules'][-1]['proxy'],'DIRECT')

    def test_backup_and_import(self):
        b=self.b
        root=paths.DATA_DIR
        path=root/'check.clb'
        self.start_local()
        b.index['items'][0].update(name='Example',url='https://example.invalid/a?secret=demo')
        pw='unit-test-only'
        with patch.object(b,'_choose_file',return_value=path):
            self.assertTrue(b.manage_backup('backup',pw)['ok'])
            self.assertNotIn(b'example.invalid',path.read_bytes())
            self.assertFalse(b.manage_backup('backup',pw)['ok'])
            self.assertFalse(b.manage_backup('restore',pw+'1')['ok'])
            self.assertTrue(b.manage_backup('restore',pw)['ok'])
            self.assertEqual(len(b.index['items']),2)
            self.assertEqual(b.index['active'],'local')
            self.assertNotIn('secret',str(b.get_profiles()))
            blob=bytearray(path.read_bytes())
            blob[-1]^=1
            path.write_bytes(blob)
            self.assertFalse(b.manage_backup('restore',pw)['ok'])
            self.assertEqual(len(b.index['items']),2)

    def test_private_logs(self):
        line='12:20:18 level=warning timeout https://example.invalid/a?id=demo 192.0.2.1'
        self.assertEqual(backend.tools.safe_log([line]),'12:20:18 WARNING 连接超时')

    def test_lookup(self):
        rules=[dict(type='DomainSuffix',payload='example.com',proxy='DIRECT'),dict(type='Match',payload='',proxy='Group')]
        query=backend.tools.lookup
        self.assertIn('DIRECT',query('https://www.example.com/page','rule',rules,[])['label'])
        self.assertIn('Group',query('otherexample.com','rule',rules,[])['label'])
        conns=[dict(metadata={'host':'example.com'},rule='Match',chains=['Sample'])]
        self.assertIn('Sample',query('example.com','rule',rules,conns)['label'])
        self.assertIn('候选',query('other.org','rule',[dict(type='GeoIP',payload='CN',proxy='DIRECT')]+rules,[])['label'])

    def test_network_resume(self):
        b=self.b
        b._relay_if='LAN'
        lan=('LAN',b'a',None)
        wifi=('WiFi',b'b',None)
        with patch.object(tun_service,'route_snapshot',side_effect=[lan,OSError('conflict'),wifi,wifi,wifi,wifi]), \
                patch.object(b,'_build_runtime_config',return_value=(True,'')),patch.object(b,'_refresh_proxies'), \
                patch.object(b,'_api') as api:
            for t in (5,10,15): b._check_network(t)
            api.assert_not_called()
            b._check_network(20)
            self.assertEqual(b._relay_if,'WiFi')
            b._check_network(100)
            b._check_network(105)
            self.assertEqual(api.call_count,2)

    def test_route_ipv6_conflict(self):
        a=Mock(alias='LAN',flags=1,tunnel=0,kind=6)
        b=Mock(alias='Other',flags=1,tunnel=0,kind=6)
        routes=[(socket.AF_INET,1,a,b''),(socket.AF_INET6,1,b,b'')]
        with patch.object(tun_service,'_defaults',return_value=routes):
            self.assertRaises(OSError,tun_service.route_snapshot)
            b.alias='LAN'
            self.assertEqual(tun_service.route_snapshot()[0],'LAN')
            b.flags=0
            self.assertRaises(OSError,tun_service.route_snapshot)

    def test_quota_conflict(self):
        import os,json
        b=self.b
        with patch.dict(os.environ, LOCALAPPDATA=str(paths.DATA_DIR)):
            d=paths.DATA_DIR/'ClashLite'
            d.mkdir()
            q=dict(node='X',month='2026-01',used=10,limit=100,warning_at=80,updated=1)
            (d/'quota.json').write_text(json.dumps(q))
            (paths.PROFILES_DIR/'x.yaml').write_text('proxies: [{name: X}]')
            b.index['items']=[dict(id='a'),dict(id='b',file='x.yaml')]
            self.assertIsNone(b._read_quota('X','a'))
            (d/'quota.json').write_text(json.dumps(dict(q,profile_id='a')))
            b._quota_until=0
            self.assertEqual(b._read_quota('X','a')['used'],10)
            self.assertIsNone(b._read_quota('X','b'))

    def test_process_routing_loopback(self):
        # One local endpoint, one isolated mixed port. No Internet or system proxy.
        class Endpoint(BaseHTTPRequestHandler):
            def do_HEAD(self):
                self.send_response(204)
                self.end_headers()
            def log_message(self,*args):
                pass
        b=self.b
        with ThreadingHTTPServer(('127.0.0.1',0),Endpoint) as endpoint:
            threading.Thread(target=endpoint.serve_forever,daemon=True).start()
            try:
                path=self.start_local()
                path.write_text('proxies: [{name: Local, type: direct}]\nrules: ["MATCH,REJECT"]')
                self.assertTrue(b.reload_core()[0])
                url=f'http://127.0.0.1:{endpoint.server_port}/'
                def probe():
                    return backend.tools.network_probe(url,b.settings['mixed_port'])
                self.assertNotIn('204',probe())
                self.assertTrue(b.set_bypass([Path(sys.executable).name])['ok'])
                self.assertIn('204',probe())
                self.assertTrue(b.set_bypass([])['ok'])
                self.assertNotIn('204',probe())
            finally:
                endpoint.shutdown()

    def test_diagnostics_offline(self):
        b = self.b
        with patch.object(tun_service,'route_snapshot',return_value=('LAN',b'',None)), \
                patch.object(backend.tools,'network_probe') as net, patch.object(socket,'getaddrinfo') as dns:
            b.core_alive=True
            self.assertEqual(b.check_network()['results']['物理出口'],'LAN')
            dns.assert_not_called()
            net.assert_not_called()
            net.return_value='HTTP 204'
            self.assertIn('Google',b.check_network(True)['results'])
            self.assertEqual(net.call_count,4)
            dns.assert_called_once()

    def test_app_service_parameters(self):
        b = self.b
        self.start_local()
        with patch.object(backend, '_is_admin', return_value=False), \
                patch.object(tun_service,'interface',return_value='LAN'), \
                patch.object(tun_service,'status',return_value=tun_service.STOPPED), \
                patch.object(tun_service,'versions',return_value=(2,3)) as versions, \
                patch.object(tun_service,'start') as start:
            self.assertTrue(b.set_setting('tun_mode',True)['ok'])
            self.assertFalse(b.set_bypass(['Demo.exe'])['ok'])
            versions.return_value=(3,3)
            self.assertTrue(b.set_bypass(['Demo.exe'])['ok'])
            self.assertEqual(start.call_args.args[2],['Demo.exe'])
            self.assertTrue(b.set_bypass([])['ok'])
            self.assertEqual(len(start.call_args.args),2)

    def test_real_core(self):
        b = self.b
        profile = self.start_local()
        b._tick()
        self.assertTrue(b.get_state()['core_running'])
        b._proc.kill()
        b._proc.wait(timeout=4)
        profile.rename(profile.with_suffix('.off'))
        with self.assertLogs(level='ERROR'):
            b._tick()
        self.assertTrue(b._want_core)
        profile.with_suffix('.off').rename(profile)
        b._next_restart_at = 0
        b._tick()
        self.assertTrue(b.core_alive)
        self.assertEqual(b.reload_core(), (True, ''))

    def test_tun_and_sysproxy_mutual_exclusion(self):
        self.start_local()
        b = self.b
        self.assertTrue(b.set_system_proxy(True)['ok'])
        self.assertTrue(b.system_proxy_active())
        with patch.object(backend, '_is_admin', return_value=False), \
                patch.object(tun_service, 'status', return_value=tun_service.STOPPED), \
                patch.object(tun_service, 'interface', return_value='WLAN'):
            self.assertTrue(b.set_setting('tun_mode', True)['ok'])
            self.assertFalse(b.settings['system_proxy'])
            self.assertFalse(sysproxy.current()['enabled'])
            res = b.set_system_proxy(True)
            self.assertFalse(res['ok'])
            self.assertIn('TUN', res['error'])
            cfg = yaml.safe_load(paths.RUNTIME_CONFIG.read_text('utf8'))
            self.assertEqual(cfg['dns']['default-nameserver'], ['223.5.5.5', '119.29.29.29'])
            self.assertEqual(cfg['dns']['nameserver'], ['https://dns.alidns.com/dns-query', 'https://doh.pub/dns-query'])
            self.assertTrue(b.set_setting('tun_mode', False)['ok'])
        # Startup with tun_mode + auto_system_proxy must not dual-enable system proxy.
        b.settings.update(tun_mode=True, auto_system_proxy=True)
        with patch.object(b, '_try_import_cfw'), patch.object(b, 'update_tun_service', return_value={'ok': True}), \
                patch.object(b, 'start_core', return_value=(True, '')), \
                patch.object(b, 'set_system_proxy') as enable, patch.object(b, '_sampler_loop'), \
                patch.object(b, '_autoupdate_loop'):
            b.startup()
        enable.assert_not_called()

    def test_admin_tun_mtu_configured(self):
        b = self.b
        b.index = {'active': 'local', 'items': [{'id': 'local', 'file': 'test.yaml'}]}
        (paths.PROFILES_DIR / 'test.yaml').write_text('proxies: [{name: Local, type: direct}]\nrules: ["MATCH,DIRECT"]')
        b.settings['tun_mode'] = True
        self.assertTrue(b._build_runtime_config()[0])
        cfg = yaml.safe_load(paths.RUNTIME_CONFIG.read_text('utf8'))
        self.assertEqual(cfg['tun']['mtu'], 1500)

    def test_crash_releases_sysproxy_early_and_restores(self):
        b = self.b
        b._want_core = b.core_alive = True
        b._proc = Mock()
        b._proc.poll.return_value = 1
        b.settings['system_proxy'] = True
        sysproxy.enable('127.0.0.1', 7897, paths.SYSPROXY_BACKUP)
        with patch.object(backend.time, 'monotonic') as clock, \
                patch.object(b, 'start_core', side_effect=[(False, 'err1'), (False, 'err2')]), \
                self.assertLogs(level='ERROR'):
            clock.return_value = 100
            b._tick()
            self.assertTrue(sysproxy.current()['enabled'])
            clock.return_value = 105
            b._tick()
            self.assertFalse(sysproxy.current()['enabled'])
            self.assertTrue(b._suspended_sysproxy)
        # Verify recovery restores system proxy when core comes back alive.
        b._proc.poll.return_value = 1
        b.core_alive = False
        b._next_restart_at = 0
        def fake_start():
            b._proc.poll.return_value = None
            b.core_alive = True
            return True, ''
        with patch.object(b, 'start_core', side_effect=fake_start):
            b._tick()
        self.assertFalse(b._suspended_sysproxy)
        self.assertTrue(b.settings['system_proxy'])
        self.assertTrue(sysproxy.current()['enabled'])

    def test_resume_same_interface_after_route_error_and_cooldown(self):
        b = self.b
        b._relay_if = 'LAN'
        b._relay_active = True
        b._proc = Mock(pid=4321)
        b._proc.poll.return_value = None
        b._recover_after = 115
        lan = ('LAN', b'a', None)
        with patch.object(tun_service, 'route_snapshot', side_effect=[lan, OSError(), lan, lan, lan, lan]), \
                patch.object(b, '_build_runtime_config', return_value=(True, '')), \
                patch.object(b, '_refresh_proxies'), patch.object(b, '_api') as api:
            for t in (5, 100, 105, 110):
                b._check_network(t)
            tun_service.stop.assert_not_called()
            for t in (115, 120):
                b._check_network(t)
            api.assert_called_once()
            tun_service.stop.assert_called_once()
            tun_service.start.assert_called_once_with(b.settings['mixed_port'], 4321)
            self.assertFalse(b._relay_restart_pending)

    def test_resume_same_interface_once_per_wake(self):
        b = self.b
        b._relay_if = 'LAN'
        b._relay_active = True
        b._proc = Mock(pid=4321)
        b._proc.poll.return_value = None
        with patch.object(tun_service, 'route_snapshot', return_value=('LAN', b'a', None)), \
                patch.object(b, '_build_runtime_config', return_value=(True, '')), \
                patch.object(b, '_refresh_proxies'), patch.object(b, '_api'):
            for t in (5, 100, 105, 110, 200, 205, 210):
                b._check_network(t)
            self.assertEqual(tun_service.start.call_count, 2)
            self.assertEqual(tun_service.stop.call_count, 2)

    def test_tun_rolls_back_when_proxy_disable_fails(self):
        self.start_local()
        b = self.b
        self.assertTrue(b.set_system_proxy(True)['ok'])
        with patch.object(backend, '_is_admin', return_value=False), \
                patch.object(tun_service, 'status', return_value=tun_service.STOPPED), \
                patch.object(tun_service, 'interface', return_value='WLAN'):
            for error in (PermissionError('denied'), None):
                with self.subTest(error=error), patch.object(sysproxy, 'disable', side_effect=error):
                    result = b.set_setting('tun_mode', True)
                    self.assertFalse(result['ok'])
                    self.assertFalse(b.settings['tun_mode'])
                    self.assertFalse(b._relay_active)
                    self.assertTrue(b.core_alive)
                    self.assertTrue(b.system_proxy_active())
                    self.assertFalse(yaml.safe_load(paths.RUNTIME_CONFIG.read_text('utf8')).get('tun', {}).get('enable'))

    def test_crash_respects_external_proxy_changes(self):
        b = self.b
        def recover():
            b._proc.poll.return_value = None
            b.core_alive = True
            return True, ''
        for before, change in ((True, {'ProxyServer': ['external:8000', 1]}),
                               (False, {'ProxyServer': ['external:8000', 1], 'ProxyEnable': [1, 4]}),
                               (False, {'ProxyOverride': ['custom', 1]}),
                               (False, {'ProxyEnable': [1, 4]})):
            with self.subTest(before=before, change=change):
                self.reg.clear()
                self.reg.update(ProxyEnable=[0, 4], ProxyServer=['old', 1])
                b._proc = Mock()
                b._proc.poll.return_value = 1
                b._want_core = True
                b._crash_count = 1
                b._next_restart_at = 0
                b.settings['system_proxy'] = True
                sysproxy.enable('127.0.0.1', b.settings['mixed_port'], paths.SYSPROXY_BACKUP)
                if before:
                    self.reg.update(change)
                with patch.object(b, 'start_core', return_value=(False, 'mock')), self.assertLogs(level='ERROR'):
                    b._tick()
                if not before:
                    self.reg.update(change)
                expected = self.reg.copy()
                b._next_restart_at = 0
                with patch.object(b, 'start_core', side_effect=recover):
                    b._tick()
                self.assertEqual(self.reg, expected)
                self.assertFalse(b.settings['system_proxy'])
                self.assertFalse(b._suspended_sysproxy)

    def _mock_relay_ticks(self):
        b = self.b
        b._proc = Mock(pid=4321)
        b._proc.poll.return_value = None
        b._relay_active = b._want_core = b.core_alive = True
        b.settings.update(tun_mode=True, system_proxy=False, bypass_apps=['Test.exe'])
        b._relay_if = 'LAN'
        b._last_loop = 5
        self.enterContext(patch.object(tun_service, 'route_snapshot', return_value=('LAN', b'a', None)))
        self.enterContext(patch.multiple(b, _build_runtime_config=Mock(return_value=(True,'')),
            _api=Mock(return_value={}), _refresh_proxies=Mock(), _check_global=Mock(),
            restart_core=Mock(), _save_settings=Mock()))
        self.addCleanup(setattr,b,'_proc',None)
        return b

    def test_retry_interrupted_relay_without_losing_tun(self):
        b = self._mock_relay_ticks()
        tun_service.start.side_effect = [OSError('temporary'),None]
        with patch.object(tun_service,'status',return_value=tun_service.STOPPED), patch.object(backend.time,'monotonic') as clock:
            for clock.return_value in [100,105,110]:
                b._tick()
            self.assertTrue(b.get_state()['tun_recovering'])
            self.assertEqual(tun_service.start.call_count,1)
            clock.return_value = 115
            b._tick()
            self.assertEqual(tun_service.start.call_count,2)
            tun_service.start.assert_called_with(b.settings['mixed_port'],4321,['Test.exe'])
            self.assertTrue(b.settings['tun_mode'])
            self.assertFalse(b._relay_recovery_until)
            b.restart_core.assert_not_called()
            self.assertFalse(b.settings['system_proxy'])

    def test_relay_retry_deadline_not_extended(self):
        b = self._mock_relay_ticks()
        tun_service.start.side_effect = OSError('persistent')
        with patch.object(tun_service,'status',return_value=tun_service.STOPPED), patch.object(backend.time,'monotonic') as clock:
            for clock.return_value in range(100,196,5):
                b._tick()
        self.assertFalse(b.settings['tun_mode'])
        self.assertFalse(b.settings['system_proxy'])
        self.assertFalse(b._relay_recovery_until)
        b.restart_core.assert_called_once()
        self.assertLessEqual(tun_service.start.call_count,9)

    def test_running_relay_start_failure_survives_next_tick(self):
        b = self._mock_relay_ticks()
        tun_service.start.side_effect = [OSError('temporary'),None]
        with patch.object(tun_service,'status',side_effect=[4,4,1,1]), patch.object(backend.time,'monotonic') as clock:
            for clock.return_value in [100,105,110,115]:
                b._tick()
        self.assertEqual(tun_service.start.call_count,2)
        self.assertTrue(b.settings['tun_mode'])
        b.restart_core.assert_not_called()

    def test_service_stop_without_wake_is_not_retried(self):
        b = self._mock_relay_ticks()
        with patch.object(tun_service,'status',return_value=tun_service.STOPPED), patch.object(backend.time,'monotonic',return_value=10):
            b._tick()
        self.assertFalse(b.settings['tun_mode'])
        tun_service.start.assert_not_called()

    def test_network_resume_restarts_active_relay(self):
        b = self.b
        b._relay_if = 'LAN'
        b._relay_active = True
        b._proc = Mock(pid=4321)
        b._proc.poll.return_value = None
        b.settings['bypass_apps'] = ['QQ.exe']
        lan = ('LAN', b'a', None)
        wifi = ('WiFi', b'b', None)
        with patch.object(tun_service, 'route_snapshot', side_effect=[lan, wifi, wifi]), \
                patch.object(b, '_build_runtime_config', return_value=(True, '')), \
                patch.object(b, '_refresh_proxies'), patch.object(b, '_api') as api, \
                patch.object(tun_service, 'stop') as stop, patch.object(tun_service, 'start') as start:
            b._check_network(5)
            b._check_network(10)
            b._check_network(15)
            api.assert_called_once()
            stop.assert_called_once()
            start.assert_called_once_with(b.settings['mixed_port'], 4321, ['QQ.exe'])

    def test_block_quic_setting_and_lookup(self):
        b = self.b
        self.start_local()
        self.assertTrue(b.get_state()['settings']['block_quic'])
        rules = b.get_rules()['rules']
        self.assertTrue(any(r['type'] == 'AND' and '443' in r['payload'] and r['proxy'] == 'REJECT' for r in rules))
        pred = backend.tools.lookup('example.com', 'rule', [
            dict(type='AND', payload='((NETWORK,UDP),(DST-PORT,443))', proxy='REJECT'),
            dict(type='DomainSuffix', payload='example.com', proxy='DIRECT'),
        ], [])
        self.assertIn('规则预测 · DomainSuffix', pred['label'])
        self.assertTrue(b.set_setting('block_quic', False)['ok'])
        self.assertFalse(b.get_state()['settings']['block_quic'])
        rules_off = b.get_rules()['rules']
        self.assertFalse(any(r['type'] == 'AND' and '443' in r['payload'] for r in rules_off))


if __name__ == '__main__':
    unittest.main(verbosity=2)
