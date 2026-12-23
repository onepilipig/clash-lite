"""隔离回归测试。python -B windows/tools/test_runtime.py"""
import hashlib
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
