"""Clash Lite Windows 入口：单实例自动唤起、clash:// 协议转发、动态状态托盘与窗口生命周期。"""
import ctypes
import json
import logging
import secrets
import socket
import sys
import threading
import urllib.parse
from logging.handlers import RotatingFileHandler
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import paths  # noqa: E402
import winframe  # noqa: E402
from backend import Backend  # noqa: E402

log = logging.getLogger('clashlite')
allow_close = False


def _allow_close():
    global allow_close
    allow_close = True


def setup_logging():
    fmt = logging.Formatter('%(asctime)s %(levelname)s %(name)s: %(message)s')
    fh = RotatingFileHandler(paths.LOGS_DIR / 'app.log', maxBytes=512 * 1024, backupCount=1, encoding='utf-8')
    fh.setFormatter(fmt)
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.addHandler(fh)
    if '--debug' in sys.argv:
        sh = logging.StreamHandler(sys.stderr)
        sh.setFormatter(fmt)
        root.addHandler(sh)
        root.setLevel(logging.DEBUG)


def _enable_dpi_awareness():
    """打包后的 exe 默认 manifest 不声明 DPI 感知，需在创建任何窗口前显式开启（PerMonitorV2）。"""
    try:
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        return
    except Exception:
        pass
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        pass


def _window_size():
    """逻辑像素下的初始/最小窗口尺寸，限制不超过屏幕可用区域（pywebview 自行按 DPI 换算）。"""
    u = ctypes.windll.user32
    sw, sh = u.GetSystemMetrics(0), u.GetSystemMetrics(1)
    try:
        dpi = u.GetDpiForSystem()
    except Exception:
        dpi = 96
    scale = max(1.0, dpi / 96.0)
    lw, lh = sw / scale, sh / scale
    w_l = int(min(1220, max(760, lw - 80)))
    h_l = int(min(800, max(560, lh - 100)))
    return w_l, h_l, int(min(1040, w_l)), int(min(680, h_l))


def _extract_clash_scheme_url():
    """支持 clash://install-config?url=...&name=... 启动参数。"""
    for arg in sys.argv[1:]:
        if arg.lower().startswith('clash://'):
            try:
                u = urllib.parse.urlsplit(arg)
                if u.hostname != 'install-config':
                    continue
                qs = urllib.parse.parse_qs(u.query)
                sub_url = (qs.get('url') or [''])[0]
                sub_name = (qs.get('name') or [''])[0]
                if sub_url:
                    return sub_url, sub_name
            except Exception:
                pass
    return None, None


def _confirm_import(backend, url, name):
    try:
        source = urllib.parse.urlsplit(url)
        if source.scheme not in ('http', 'https') or not source.hostname or source.username is not None:
            return
        host = source.hostname.encode('idna').decode('ascii')
        if any(ord(c) < 33 or c in '/\\%' for c in host):
            return
    except (ValueError, UnicodeError):
        return
    text = f'来源 {source.scheme}://{host}\n请确认你信任该来源。导入可能切换当前代理。'
    if ctypes.windll.user32.MessageBoxW(None, text, '导入外部订阅？', 0x134) == 6:
        backend.import_profile_url(url, name)


def _notify_running_instance(sub_url=None, sub_name=None) -> bool:
    """二次启动时通知已有实例直接唤起窗口（并可选转发 clash:// 订阅链接）。"""
    try:
        if not paths.IPC_FILE.exists():
            return False
        info = json.loads(paths.IPC_FILE.read_text(encoding='utf-8'))
        port = int(info['port'])
        token = str(info['token'])
        payload = json.dumps({'token': token, 'action': 'show', 'url': sub_url or '', 'name': sub_name or ''}) + '\n'
        with socket.create_connection(('127.0.0.1', port), timeout=1.5) as s:
            s.settimeout(1.5)
            s.sendall(payload.encode('utf-8'))
            resp = s.recv(32)
            return resp.startswith(b'OK')
    except Exception:
        return False


class _IpcServer:
    def __init__(self, on_show, on_import):
        self._on_show = on_show
        self._on_import = on_import
        self._token = secrets.token_hex(16)
        self._sock = None
        self._stop = threading.Event()

    def start(self):
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.bind(('127.0.0.1', 0))
            s.listen(4)
            s.settimeout(1.0)
            self._sock = s
            port = s.getsockname()[1]
            paths.IPC_FILE.write_text(json.dumps({'port': port, 'token': self._token}), encoding='utf-8')
            threading.Thread(target=self._loop, daemon=True, name='ipc').start()
        except Exception as e:
            log.warning('单实例 IPC 服务启动失败: %s', e)

    def _loop(self):
        while not self._stop.is_set() and self._sock is not None:
            try:
                conn, _ = self._sock.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            with conn:
                try:
                    conn.settimeout(1.5)
                    raw = conn.recv(4096).decode('utf-8', 'ignore').strip()
                    msg = json.loads(raw) if raw else {}
                    if msg.get('token') != self._token:
                        conn.sendall(b'DENY')
                        continue
                    conn.sendall(b'OK')
                    self._on_show()
                    u = str(msg.get('url') or '').strip()
                    if u:
                        threading.Thread(target=self._on_import, args=(u, str(msg.get('name') or '')), daemon=True).start()
                except Exception:
                    pass

    def stop(self):
        self._stop.set()
        if self._sock is not None:
            try:
                self._sock.close()
            except OSError:
                pass
            self._sock = None
        try:
            paths.IPC_FILE.unlink(missing_ok=True)
        except OSError:
            pass


def single_instance(sub_url=None, sub_name=None):
    """返回互斥量句柄；若已有实例在运行则优先通过 IPC 唤起主窗口并转发链接。"""
    kernel32 = ctypes.windll.kernel32
    kernel32.CreateMutexW.restype = ctypes.c_void_p
    kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
    handle = kernel32.CreateMutexW(None, False, 'Local\\ClashLiteSingleton_v1')
    if kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
        if _notify_running_instance(sub_url, sub_name):
            return None
        ctypes.windll.user32.MessageBoxW(
            None, 'Clash Lite 已在运行。\n请查看任务栏右下角的托盘图标。', 'Clash Lite', 0x40)
        return None
    return handle


def _make_badge_icon(base_img, dot_rgba):
    """在应用图标右下角绘制状态圆点（带白色外圈），一眼区分代理状态。"""
    from PIL import Image, ImageDraw
    img = base_img.convert('RGBA').resize((64, 64), Image.LANCZOS)
    draw = ImageDraw.Draw(img)
    draw.ellipse((36, 36, 62, 62), fill=(255, 255, 255, 255))
    draw.ellipse((40, 40, 58, 58), fill=dot_rgba)
    return img


class Tray:
    def __init__(self, backend, window):
        self.backend = backend
        self.window = window
        self.icon = None
        self._icons = {}
        self._last_state = None

    def _show(self, icon=None, item=None):
        try:
            self.backend.set_ui_visible(True)
            self.window.show()
            winframe.bring_to_front(self.window)
        except Exception as e:
            log.warning('托盘显示窗口失败: %s', e)

    def _toggle_proxy(self, icon=None, item=None):
        try:
            self.backend.set_system_proxy(not self.backend.system_proxy_active())
        except Exception as e:
            log.warning('托盘切换系统代理失败: %s', e)

    def _set_mode(self, mode):
        def handler(icon=None, item=None):
            try:
                result = self.backend.set_mode(mode)
                if not result.get('ok'):
                    ctypes.windll.user32.MessageBoxW(None, result.get('error','模式切换失败'), 'Clash Lite', 0x30)
            except Exception as e:
                log.warning('托盘切换模式失败: %s', e)
        return handler

    def _quit(self, icon=None, item=None):
        _allow_close()
        try:
            if self.icon is not None:
                self.icon.stop()
        except Exception:
            pass
        try:
            self.window.destroy()
        except Exception:
            pass

    def _compute_status(self):
        if not self.backend.core_alive:
            return 'off', 'Clash Lite · 内核未运行'
        mode_zh = {'rule': '规则', 'global': '全局', 'direct': '直连'}.get(self.backend.settings.get('mode', 'rule'), '规则')
        tun = bool(self.backend.settings.get('tun_mode'))
        sys_on = self.backend.system_proxy_active()
        if tun:
            return 'tun', f'Clash Lite · TUN ({mode_zh})'
        if sys_on:
            return 'sys', f'Clash Lite · 系统代理 ({mode_zh})'
        return 'idle', f'Clash Lite · 未开启代理 ({mode_zh})'

    def sync_status(self):
        if self.icon is None or not self._icons:
            return
        try:
            key, title = self._compute_status()
            if (key, title) == self._last_state:
                return
            self._last_state = (key, title)
            self.icon.icon = self._icons.get(key) or self._icons['idle']
            self.icon.title = title
        except Exception:
            pass

    def start(self):
        if self.icon is not None:
            return
        try:
            import pystray
            from PIL import Image
            if paths.ICON_FILE.exists():
                base = Image.open(paths.ICON_FILE)
            else:
                base = Image.new('RGBA', (64, 64), (91, 108, 240, 255))
            self._icons = {
                'off': _make_badge_icon(base, (220, 38, 38, 255)),
                'idle': _make_badge_icon(base, (148, 163, 184, 255)),
                'sys': _make_badge_icon(base, (22, 163, 74, 255)),
                'tun': _make_badge_icon(base, (138, 99, 244, 255)),
            }
            key, title = self._compute_status()
            self._last_state = (key, title)
            mode_menu = pystray.Menu(
                pystray.MenuItem('规则模式', self._set_mode('rule'), radio=True,
                                 checked=lambda item: self.backend.settings.get('mode') == 'rule'),
                pystray.MenuItem('全局模式', self._set_mode('global'), radio=True,
                                 checked=lambda item: self.backend.settings.get('mode') == 'global'),
                pystray.MenuItem('直连模式', self._set_mode('direct'), radio=True,
                                 checked=lambda item: self.backend.settings.get('mode') == 'direct'),
            )
            menu = pystray.Menu(
                pystray.MenuItem('显示主界面', self._show, default=True),
                pystray.MenuItem('系统代理', self._toggle_proxy,
                                 checked=lambda item: self.backend.system_proxy_active(),
                                 enabled=lambda item: not self.backend.settings.get('tun_mode')),
                pystray.MenuItem('代理模式', mode_menu),
                pystray.Menu.SEPARATOR,
                pystray.MenuItem('退出 Clash Lite', self._quit),
            )
            self.icon = pystray.Icon('ClashLite', self._icons[key], title, menu)
            threading.Thread(target=self.icon.run, daemon=True, name='tray').start()
        except Exception as e:
            log.warning('托盘启动失败: %s', e)


def _offline_check():
    # Run before the single-instance mutex, profile discovery or IPC.
    import subprocess
    import desktop_tools
    try:
        data = {'items': [], 'rules': ['MATCH,DIRECT']}
        key = secrets.token_hex(16)
        payload = desktop_tools.archive(key, data=data)
        if desktop_tools.archive(key, blob=payload) != data:
            return 2
        for resource in [paths.ICON_FILE, paths.BUNDLED_MMDB, paths.WEB_DIR/'index.html',
                         paths.WEB_DIR/'app.js', paths.WEB_DIR/'app.css']:
            if not resource.stat().st_size:
                return 3
        check = subprocess.run([str(paths.CORE_EXE),'lite-check'], timeout=15,
                               capture_output=True, creationflags=0x08000000)
        return 0 if not check.returncode and b'ClashLiteTun/revision=4;' in check.stdout else 4
    except Exception:
        return 5


def main():
    if sys.argv[1:] == ['--self-check']:
        return _offline_check()
    _enable_dpi_awareness()
    sub_url, sub_name = _extract_clash_scheme_url()
    mutex = single_instance(sub_url, sub_name)
    if mutex is None:
        return 0
    paths.ensure_dirs()
    setup_logging()
    log.info('启动 Clash Lite %s (frozen=%s, python=%s)', paths.APP_VERSION, paths.is_frozen(), sys.version.split()[0])

    backend = Backend()
    # 在主线程加载 WebView 的同时准备内核。
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=1) as pool:
        startup = pool.submit(backend.startup)
        import webview
        startup.result()

    if sub_url:
        threading.Thread(target=lambda: _confirm_import(backend, sub_url, sub_name or ''), daemon=True).start()

    hidden = bool(backend.settings.get('start_hidden')) and '--show' not in sys.argv and not sub_url
    if hidden:
        backend.set_ui_visible(False)
    url = (paths.WEB_DIR / 'index.html').as_uri() + '#plat=win'
    win_w, win_h, min_w, min_h = _window_size()
    window = webview.create_window(
        'Clash Lite', url, js_api=backend,
        width=win_w, height=win_h, min_size=(min_w, min_h),
        frameless=True, easy_drag=False, hidden=hidden,
        background_color='#f4f6fb', text_select=True, zoomable=False,
    )
    backend._window = window
    backend._force_close = _allow_close
    tray = Tray(backend, window)
    backend._on_status_change = tray.sync_status
    ipc = _IpcServer(
        on_show=tray._show,
        on_import=lambda u, n: _confirm_import(backend, u, n),
    )
    ipc.start()

    def on_closing():
        if allow_close:
            return True
        if backend.settings.get('close_to_tray', True):
            try:
                backend.set_ui_visible(False)
                window.hide()
            except Exception as e:
                log.warning('隐藏到托盘失败: %s', e)
            return False
        return True

    def on_shown():
        backend.set_ui_visible(True)
        winframe.attach(window)

    def on_loaded():
        if not winframe.is_attached(window):
            winframe.attach(window)
        tray.start()
        tray.sync_status()

    window.events.closing += on_closing
    window.events.shown += on_shown
    window.events.loaded += on_loaded

    try:
        webview.start(gui='edgechromium', debug='--debug' in sys.argv, icon=str(paths.ICON_FILE))
    finally:
        log.info('主循环结束，正在清理')
        ipc.stop()
        backend.shutdown()
        try:
            if tray.icon is not None:
                tray.icon.stop()
        except Exception:
            pass
    return 0


if __name__ == '__main__':
    sys.exit(main())
