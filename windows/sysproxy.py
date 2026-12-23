"""Windows 系统代理（WinINet 注册表）与开机自启管理。"""
import ctypes
import json
import winreg
from pathlib import Path

INET_KEY = r'Software\Microsoft\Windows\CurrentVersion\Internet Settings'
RUN_KEY = r'Software\Microsoft\Windows\CurrentVersion\Run'
RUN_NAME = 'ClashLite'

# 与原 Clash for Windows 类似的绕过列表
BYPASS = 'localhost;127.*;10.*;172.16.*;192.168.*;100.64.*;*.local;<local>'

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
    except OSError:
        return None


def _write(name, value, typ=winreg.REG_SZ):
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INET_KEY, 0, winreg.KEY_SET_VALUE) as k:
        winreg.SetValueEx(k, name, 0, typ, value)


def _delete(name):
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INET_KEY, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, name)
    except OSError:
        pass


def current():
    en = _read('ProxyEnable')
    srv = _read('ProxyServer')
    return {'enabled': bool(en and en[0]), 'server': srv[0] if srv else ''}


def _backup_save(path: Path):
    # 只在不存在时保存，保证备份始终是“我们改动之前”的原始值
    if path.exists():
        return
    snap = {n: _read(n) for n in _PROXY_VALUES}
    path.write_text(json.dumps(snap), encoding='utf-8')


def backup_restore(path: Path):
    if not path.exists():
        return
    try:
        snap = json.loads(path.read_text(encoding='utf-8'))
    except Exception:
        snap = None
    if isinstance(snap, dict):
        for n in _PROXY_VALUES:
            v = snap.get(n)
            if v is None:
                _delete(n)
            else:
                try:
                    _write(n, v[0], v[1])
                except OSError:
                    pass
    try:
        path.unlink()
    except OSError:
        pass
    _notify()


def enable(host: str, port: int, backup_path: Path):
    _backup_save(backup_path)
    _write('ProxyEnable', 1, winreg.REG_DWORD)
    _write('ProxyServer', f'{host}:{port}', winreg.REG_SZ)
    _write('ProxyOverride', BYPASS, winreg.REG_SZ)
    _notify()


def disable(backup_path: Path):
    if backup_path.exists():
        backup_restore(backup_path)
    else:
        try:
            _write('ProxyEnable', 0, winreg.REG_DWORD)
        except OSError:
            pass
        _notify()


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
