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
            self.assertEqual(tun_service.interface(), 'WLAN')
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


if __name__ == '__main__':
    unittest.main(verbosity=2)
