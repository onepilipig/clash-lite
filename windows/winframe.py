"""无边框窗口增强：给 pywebview 的 WinForms 窗口挂上 WS_THICKFRAME + WndProc，
实现原生边缘缩放、标题栏拖拽、双击最大化/还原、贴边与跨屏 DPI 适配（Windows 10/11）。"""
import ctypes
import logging
from ctypes import wintypes

log = logging.getLogger('clashlite')

# Keep our strict SetWindowPos signature private. pywebview passes None for
# ignored dimensions via the shared ctypes.windll.user32 function.
user32 = ctypes.WinDLL('user32')
user32.SetWindowLongPtrW.restype = ctypes.c_void_p
user32.SetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_void_p]
user32.GetWindowLongPtrW.restype = ctypes.c_void_p
user32.GetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int]
user32.CallWindowProcW.restype = ctypes.c_ssize_t
user32.CallWindowProcW.argtypes = [ctypes.c_void_p, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
user32.SetWindowPos.restype = wintypes.BOOL
user32.IsZoomed.argtypes = [wintypes.HWND]
user32.IsZoomed.restype = wintypes.BOOL
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.GetWindowRect.restype = wintypes.BOOL
user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
user32.MonitorFromWindow.restype = ctypes.c_void_p
user32.GetMonitorInfoW.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
user32.GetMonitorInfoW.restype = wintypes.BOOL
user32.GetDpiForWindow.argtypes = [wintypes.HWND]
user32.GetDpiForWindow.restype = wintypes.UINT
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.IsIconic.argtypes = [wintypes.HWND]

GWL_STYLE = -16
GWLP_WNDPROC = -4
WS_THICKFRAME = 0x00040000
WS_MAXIMIZEBOX = 0x00010000
WS_MINIMIZEBOX = 0x00020000
WS_SYSMENU = 0x00080000

SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
SWP_FRAMECHANGED = 0x0020

WM_NCDESTROY = 0x0082
WM_NCCALCSIZE = 0x0083
WM_NCHITTEST = 0x0084
WM_GETMINMAXINFO = 0x0024
WM_DPICHANGED = 0x02E0

MONITOR_DEFAULTTONEAREST = 2

HTCLIENT = 1
HTCAPTION = 2
HTLEFT = 10
HTRIGHT = 11
HTTOP = 12
HTTOPLEFT = 13
HTTOPRIGHT = 14
HTBOTTOM = 15
HTBOTTOMLEFT = 16
HTBOTTOMRIGHT = 17

# 与 app.css 对齐：.tbar 高 46px；右上角 .wctl 宽约 110px（留余量 124px）
TITLE_BAR_PX = 46
BUTTONS_ZONE_PX = 124

_WNDPROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)


class _MONITORINFO(ctypes.Structure):
    _fields_ = [
        ('cbSize', wintypes.DWORD),
        ('rcMonitor', wintypes.RECT),
        ('rcWork', wintypes.RECT),
        ('dwFlags', wintypes.DWORD),
    ]


class _POINT(ctypes.Structure):
    _fields_ = [
        ('x', wintypes.LONG),
        ('y', wintypes.LONG),
    ]


class _MINMAXINFO(ctypes.Structure):
    _fields_ = [
        ('ptReserved', _POINT),
        ('ptMaxSize', _POINT),
        ('ptMaxPosition', _POINT),
        ('ptMinTrackSize', _POINT),
        ('ptMaxTrackSize', _POINT),
    ]


class _Frame:
    def __init__(self, uid, hwnd, title_h_px=TITLE_BAR_PX, buttons_w_px=BUTTONS_ZONE_PX):
        self.uid = uid
        self.hwnd = hwnd
        self._title_h_px = title_h_px
        self._buttons_w_px = buttons_w_px
        try:
            dpi = user32.GetDpiForWindow(hwnd) or 96
        except Exception:
            dpi = 96
        self._update_metrics(dpi)
        self._prev = user32.GetWindowLongPtrW(hwnd, GWLP_WNDPROC)
        self._proc = _WNDPROC(self._wndproc)
        user32.SetWindowLongPtrW(hwnd, GWLP_WNDPROC, ctypes.cast(self._proc, ctypes.c_void_p))
        style = user32.GetWindowLongPtrW(hwnd, GWL_STYLE) or 0
        style |= WS_THICKFRAME | WS_MAXIMIZEBOX | WS_MINIMIZEBOX | WS_SYSMENU
        user32.SetWindowLongPtrW(hwnd, GWL_STYLE, style)
        user32.SetWindowPos(hwnd, 0, 0, 0, 0, 0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED | SWP_NOACTIVATE)

    def _update_metrics(self, dpi):
        self.scale = max(1.0, float(dpi or 96) / 96.0)
        self.border = max(4, int(round(6 * self.scale)))
        self.title_h = int(round(self._title_h_px * self.scale))
        self.buttons_w = int(round(self._buttons_w_px * self.scale))

    def _wndproc(self, hwnd, msg, wparam, lparam):
        try:
            if msg == WM_NCCALCSIZE and wparam:
                return 0
            if msg == WM_GETMINMAXINFO:
                if self._apply_work_area(lparam):
                    return 0
            if msg == WM_NCHITTEST:
                return self._hit_test(lparam)
            if msg == WM_DPICHANGED:
                new_dpi = (wparam & 0xFFFF) or 96
                self._update_metrics(new_dpi)
                if lparam:
                    rc = ctypes.cast(lparam, ctypes.POINTER(wintypes.RECT)).contents
                    user32.SetWindowPos(
                        hwnd, 0,
                        rc.left, rc.top, rc.right - rc.left, rc.bottom - rc.top,
                        SWP_NOZORDER | SWP_NOACTIVATE,
                    )
            if msg == WM_NCDESTROY:
                prev = self._prev
                if prev:
                    user32.SetWindowLongPtrW(hwnd, GWLP_WNDPROC, prev)
                _FRAMES.pop(self.uid, None)
                return user32.CallWindowProcW(prev, hwnd, msg, wparam, lparam)
        except Exception as e:
            log.debug('wndproc 异常: %s', e)
        return user32.CallWindowProcW(self._prev, hwnd, msg, wparam, lparam)

    def _apply_work_area(self, lparam):
        """最大化时只铺满工作区而非整块屏幕，避免遮挡任务栏。"""
        mon = user32.MonitorFromWindow(self.hwnd, MONITOR_DEFAULTTONEAREST)
        if not mon:
            return False
        mi = _MONITORINFO()
        mi.cbSize = ctypes.sizeof(_MONITORINFO)
        if not user32.GetMonitorInfoW(mon, ctypes.byref(mi)):
            return False
        mmi = ctypes.cast(lparam, ctypes.POINTER(_MINMAXINFO)).contents
        mmi.ptMaxPosition.x = mi.rcWork.left - mi.rcMonitor.left
        mmi.ptMaxPosition.y = mi.rcWork.top - mi.rcMonitor.top
        mmi.ptMaxSize.x = mi.rcWork.right - mi.rcWork.left
        mmi.ptMaxSize.y = mi.rcWork.bottom - mi.rcWork.top
        return True

    def _hit_test(self, lparam):
        x = ctypes.c_short(lparam & 0xFFFF).value
        y = ctypes.c_short((lparam >> 16) & 0xFFFF).value
        rect = wintypes.RECT()
        user32.GetWindowRect(self.hwnd, ctypes.byref(rect))
        zoomed = bool(user32.IsZoomed(self.hwnd))
        if not zoomed:
            b = self.border
            left = x < rect.left + b
            right = x >= rect.right - b
            top = y < rect.top + b
            bottom = y >= rect.bottom - b
            if top and left:
                return HTTOPLEFT
            if top and right:
                return HTTOPRIGHT
            if bottom and left:
                return HTBOTTOMLEFT
            if bottom and right:
                return HTBOTTOMRIGHT
            if left:
                return HTLEFT
            if right:
                return HTRIGHT
            if top:
                return HTTOP
            if bottom:
                return HTBOTTOM
        # 标题栏区域：拖拽 / 双击最大化 / 右键系统菜单；右侧按钮区交给网页
        if rect.top <= y < rect.top + self.title_h and x < rect.right - self.buttons_w:
            return HTCAPTION
        return HTCLIENT


_FRAMES = {}


def attach(window, title_h_px=TITLE_BAR_PX, buttons_w_px=BUTTONS_ZONE_PX):
    """在窗口 shown 之后调用，给 pywebview 无边框窗口挂上原生缩放/拖拽能力。"""
    try:
        from webview.platforms import winforms
        form = winforms.BrowserView.instances.get(window.uid)
        if form is None:
            log.warning('winframe: 未找到 WinForms 窗体')
            return
        hwnd = int(form.Handle.ToInt64())
        _FRAMES[window.uid] = _Frame(window.uid, hwnd, title_h_px, buttons_w_px)
        log.info('winframe 已挂载 (hwnd=%s)', hwnd)
    except Exception as e:
        log.warning('winframe 挂载失败: %s', e)


def _hwnd(window):
    from webview.platforms import winforms
    form = winforms.BrowserView.instances.get(window.uid)
    if form is None:
        return None
    return int(form.Handle.ToInt64())


def is_attached(window):
    return window.uid in _FRAMES


def is_maximized(window):
    hwnd = _hwnd(window)
    return bool(hwnd and user32.IsZoomed(hwnd))


def bring_to_front(window):
    hwnd = _hwnd(window)
    if not hwnd:
        return
    try:
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        user32.SetForegroundWindow(hwnd)
    except Exception:
        pass
