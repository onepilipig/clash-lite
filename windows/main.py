"""Clash Lite Windows 入口：单实例、窗口、托盘与生命周期。"""
import ctypes
import logging
import sys
import threading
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


def single_instance():
    """返回互斥量句柄；若已有实例在运行则提示并返回 None。"""
    kernel32 = ctypes.windll.kernel32
    kernel32.CreateMutexW.restype = ctypes.c_void_p
    kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
    handle = kernel32.CreateMutexW(None, False, 'Local\\ClashLiteSingleton_v1')
    if kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
        ctypes.windll.user32.MessageBoxW(
            None, 'Clash Lite 已在运行。\n请查看任务栏右下角的托盘图标。', 'Clash Lite', 0x40)
        return None
    return handle


class Tray:
    def __init__(self, backend, window):
        self.backend = backend
        self.window = window
        self.icon = None

    def _show(self, icon=None, item=None):
        try:
            self.window.show()
            winframe.bring_to_front(self.window)
        except Exception as e:
            log.warning('托盘显示窗口失败: %s', e)

    def _toggle_proxy(self, icon=None, item=None):
        try:
            self.backend.set_system_proxy(not self.backend.settings.get('system_proxy'))
        except Exception as e:
            log.warning('托盘切换系统代理失败: %s', e)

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

    def start(self):
        if self.icon is not None:
            return
        try:
            import pystray
            from PIL import Image
            if paths.ICON_FILE.exists():
                img = Image.open(paths.ICON_FILE)
            else:
                img = Image.new('RGBA', (64, 64), (91, 108, 240, 255))
            menu = pystray.Menu(
                pystray.MenuItem('显示主界面', self._show, default=True),
                pystray.MenuItem('系统代理', self._toggle_proxy,
                                 checked=lambda item: bool(self.backend.settings.get('system_proxy'))),
                pystray.Menu.SEPARATOR,
                pystray.MenuItem('退出 Clash Lite', self._quit),
            )
            self.icon = pystray.Icon('ClashLite', img, 'Clash Lite', menu)
            threading.Thread(target=self.icon.run, daemon=True, name='tray').start()
        except Exception as e:
            log.warning('托盘启动失败: %s', e)


def main():
    _enable_dpi_awareness()
    mutex = single_instance()
    if mutex is None:
        return 1
    paths.ensure_dirs()
    setup_logging()
    log.info('启动 Clash Lite %s (frozen=%s, python=%s)', paths.APP_VERSION, paths.is_frozen(), sys.version.split()[0])

    backend = Backend()
    backend.startup()

    import webview

    hidden = bool(backend.settings.get('start_hidden')) and '--show' not in sys.argv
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

    def on_closing():
        if allow_close:
            return True
        if backend.settings.get('close_to_tray', True):
            try:
                window.hide()
            except Exception as e:
                log.warning('隐藏到托盘失败: %s', e)
            return False
        return True

    def on_shown():
        winframe.attach(window)

    def on_loaded():
        if not winframe.is_attached(window):
            winframe.attach(window)
        tray.start()

    window.events.closing += on_closing
    window.events.shown += on_shown
    window.events.loaded += on_loaded

    try:
        webview.start(gui='edgechromium', debug='--debug' in sys.argv, icon=str(paths.ICON_FILE))
    finally:
        log.info('主循环结束，正在清理')
        backend.shutdown()
        try:
            if tray.icon is not None:
                tray.icon.stop()
        except Exception:
            pass
    return 0


if __name__ == '__main__':
    sys.exit(main())
