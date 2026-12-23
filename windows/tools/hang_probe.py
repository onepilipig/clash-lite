import ctypes, subprocess, sys, time, os
from ctypes import wintypes
u = ctypes.windll.user32
u.SendMessageTimeoutW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM, wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_size_t)]
u.FindWindowW.restype = wintypes.HWND
u.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
u.IsHungAppWindow.argtypes = [wintypes.HWND]
env = dict(os.environ)
p = subprocess.Popen([sys.executable, 'main.py'], cwd=str(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
t0 = time.time()
hwnd = None
try:
    for i in range(60):
        time.sleep(0.25)
        if hwnd is None:
            hwnd = u.FindWindowW(None, 'Clash Lite')
            if hwnd:
                print(f'{time.time()-t0:5.2f}s window found hwnd={hwnd}')
            continue
        hung = bool(u.IsHungAppWindow(hwnd))
        res = ctypes.c_size_t(0)
        ok = u.SendMessageTimeoutW(hwnd, 0, 0, 0, 0x0002, 300, ctypes.byref(res))
        print(f'{time.time()-t0:5.2f}s hung={hung} ping={ok}')
        if i > 44:
            break
finally:
    subprocess.run(['taskkill', '/PID', str(p.pid), '/T', '/F'], capture_output=True)
    print('killed app pid', p.pid)
