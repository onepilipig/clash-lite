"""Windows 系统代理（WinINet 注册表）与开机自启管理。"""
import ctypes
import json
import winreg
from pathlib import Path

INET_KEY = r'Software\Microsoft\Windows\CurrentVersion\Internet Settings'
RUN_KEY = r'Software\Microsoft\Windows\CurrentVersion\Run'
RUN_NAME = 'ClashLite'

# 覆盖完整 RFC 1918 私有网段 (10/8, 172.16/12, 192.168/16)、CGNAT、回环与 IPv6 回环
BYPASS = (
    'localhost;127.*;10.*;'
    '172.16.*;172.17.*;172.18.*;172.19.*;172.20.*;172.21.*;172.22.*;172.23.*;'
    '172.24.*;172.25.*;172.26.*;172.27.*;172.28.*;172.29.*;172.30.*;172.31.*;'
    '192.168.*;100.64.*;*.local;[::1];<local>'
)

_PROXY_VALUES = ('ProxyEnable', 'ProxyServer', 'ProxyOverride')


def _notify():
    try:
        w = ctypes.windll.wininet
        w.InternetSetOptionW(0, 39, 0, 0)  # SETTINGS_CHANGED
        w.InternetSetOptionW(0, 37, 0, 0)  # REFRESH
    except Exception:
        pass


def _read(name):
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INET_KEY) as k:
            v, t = winreg.QueryValueEx(k, name)
            return [v, t]
    except FileNotFoundError:
        return None


def _write(name, value, typ=winreg.REG_SZ):
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INET_KEY, 0, winreg.KEY_SET_VALUE) as k:
        winreg.SetValueEx(k, name, 0, typ, value)


def _delete(name):
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INET_KEY, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, name)
    except FileNotFoundError:
        pass


def current():
    en = _read('ProxyEnable')
    srv = _read('ProxyServer')
    return {'enabled': bool(en and en[0]), 'server': srv[0] if srv else ''}


def _snapshot(path):
    snap = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(snap, dict) or not all(n in snap for n in _PROXY_VALUES):
        raise ValueError('代理备份不完整')
    return snap


def _owned(snap, legacy_server=None):
    server = snap.get('managed', legacy_server)
    return bool(server and _read('ProxyServer') == [server, winreg.REG_SZ]
                and _read('ProxyEnable') == [1, winreg.REG_DWORD])


def proxy_state():
    return {name: _read(name) for name in _PROXY_VALUES}


def backup_restore(path: Path, legacy_server=None):
    if not path.exists():
        return
    snap = _snapshot(path)
    owned = _owned(snap, legacy_server)
    server = snap.get('managed', legacy_server)
    if server and _read('ProxyServer') == [server, winreg.REG_SZ]:
        # 先恢复开关，最后恢复地址。中途失败仍可凭地址重试。
        for n in ('ProxyEnable', 'ProxyOverride', 'ProxyServer'):
            if n == 'ProxyEnable' and _read(n) != [1, winreg.REG_DWORD]:
                continue
            if n == 'ProxyOverride' and _read(n) != [BYPASS, winreg.REG_SZ]:
                continue
            if snap[n] is None:
                _delete(n)
            else:
                _write(n, *snap[n])
        _notify()
    path.unlink()
    # Only a previously owned proxy can be resumed after a crash.
    if owned:
        return {name: snap[name] for name in _PROXY_VALUES}


def enable(host: str, port: int, backup_path: Path, *, reapply=False):
    snap = _snapshot(backup_path) if backup_path.exists() else None
    if not snap or not _owned(snap):
        if reapply:
            return False
        snap = proxy_state()
    snap['managed'] = f'{host}:{port}'
    tmp = backup_path.with_suffix('.tmp')
    tmp.write_text(json.dumps(snap), encoding='utf-8')
    tmp.replace(backup_path)
    try:
        _write('ProxyServer', snap['managed'], winreg.REG_SZ)
        _write('ProxyEnable', 1, winreg.REG_DWORD)
        _write('ProxyOverride', BYPASS, winreg.REG_SZ)
    except OSError:
        backup_restore(backup_path)
        raise
    _notify()
    return True


def disable(backup_path: Path):
    return backup_restore(backup_path)


def set_autostart(on: bool, command: str) -> bool:
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE | winreg.KEY_QUERY_VALUE) as k:
            if on:
                winreg.SetValueEx(k, RUN_NAME, 0, winreg.REG_SZ, command)
            else:
                try:
                    winreg.DeleteValue(k, RUN_NAME)
                except FileNotFoundError:
                    pass
        return True
    except OSError:
        return False


SCHEME_KEY = r'Software\Classes\clash'


def is_url_scheme_registered() -> bool:
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, SCHEME_KEY + r'\shell\open\command') as k:
            v, _ = winreg.QueryValueEx(k, '')
            return 'clashlite' in str(v).lower() or 'main.py' in str(v).lower()
    except OSError:
        return False


def set_url_scheme(on: bool, command_with_arg: str) -> bool:
    """在 HKCU 注册/取消 clash:// 协议关联（无需管理员权限）。"""
    try:
        if on:
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, SCHEME_KEY) as k:
                winreg.SetValueEx(k, '', 0, winreg.REG_SZ, 'URL:Clash Subscription')
                winreg.SetValueEx(k, 'URL Protocol', 0, winreg.REG_SZ, '')
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, SCHEME_KEY + r'\shell\open\command') as k:
                winreg.SetValueEx(k, '', 0, winreg.REG_SZ, command_with_arg)
        else:
            for sub in (
                SCHEME_KEY + r'\shell\open\command',
                SCHEME_KEY + r'\shell\open',
                SCHEME_KEY + r'\shell',
                SCHEME_KEY,
            ):
                try:
                    winreg.DeleteKey(winreg.HKEY_CURRENT_USER, sub)
                except OSError:
                    pass
        return True
    except OSError:
        return False
