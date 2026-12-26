"""Demand-start TUN service. Only installation, upgrades and removal requires UAC."""
import ctypes as c
from ctypes import wintypes as w
import mmap
import os
import re
import socket
import subprocess
import time
from contextlib import contextmanager

import paths

NAME = 'ClashLiteTun'
STOPPED, RUNNING = 1, 4
scm = c.WinDLL('advapi32', use_last_error=True)
scm.OpenSCManagerW.restype = scm.OpenServiceW.restype = c.c_void_p


@contextmanager
def _service(access=0):
    manager = c.c_void_p(scm.OpenSCManagerW(None, None, 1))
    if not manager:
        raise c.WinError(c.get_last_error())
    handle = c.c_void_p(scm.OpenServiceW(manager, NAME, 4 | access))
    try:
        if not handle:
            raise c.WinError(c.get_last_error())
        yield handle
    finally:
        if handle:
            scm.CloseServiceHandle(handle)
        scm.CloseServiceHandle(manager)


def _state(handle):
    info = (w.DWORD * 7)()
    if not scm.QueryServiceStatus(handle, info):
        raise c.WinError(c.get_last_error())
    return info[1]


def status():
    try:
        with _service() as h:
            return _state(h)
    except OSError as e:
        return 0 if e.winerror == 1060 else -1


def _wait(handle, expected):
    for _ in range(120):
        state = _state(handle)
        if state == expected:
            return
        if expected == RUNNING and state == STOPPED:
            raise OSError('虚拟网卡启动失败，请检查其他 VPN 是否占用网卡')
        time.sleep(.1)
    raise OSError('等待 Windows 服务超时')


def start(port, pid):
    # Confirm the relay can use SOCKS before changing any routes.
    with socket.create_connection(('127.0.0.1', port), timeout=2) as conn:
        conn.sendall(b'\x05\x01\x00')
        with conn.makefile('rb') as stream:
            if stream.read(2) != b'\x05\x00':
                raise OSError('本地 SOCKS 代理未就绪，服务模式需要本机免认证')
    with _service(0x10) as h:
        args = (c.c_wchar_p * 3)(str(port), str(os.getpid()), str(pid))
        if not scm.StartServiceW(h, len(args), args):
            raise c.WinError(c.get_last_error())
        _wait(h, RUNNING)


def stop():
    with _service(0x20) as h:
        if _state(h) == RUNNING and not scm.ControlService(h, 1, (w.DWORD * 7)()):
            if c.get_last_error() != 1062:
                raise c.WinError(c.get_last_error())
        _wait(h, STOPPED)


class _IfRow(c.Structure):
    """MIB_IF_ROW2 (netioapi.h). Keep the full output buffer, including counters."""
    _fields_ = [
        ('luid', c.c_uint64), ('index', w.DWORD), ('guid', c.c_byte * 16),
        ('alias', w.WCHAR * 257), ('description', w.WCHAR * 257),
        ('address_length', w.DWORD), ('addresses', c.c_byte * 64),
        ('mtu', w.DWORD), ('kind', w.DWORD), ('tunnel', w.DWORD),
        ('media_and_access', w.DWORD * 4), ('flags', w.BYTE),
        ('oper_status', w.DWORD), ('admin_status', w.DWORD), ('media_state', w.DWORD),
        ('network_guid', c.c_byte * 16), ('connection_type', w.DWORD),
        ('speeds_and_counters', c.c_uint64 * 20),
    ]


def _interface_row(index):
    row = _IfRow(index=index)
    err = c.windll.iphlpapi.GetIfEntry2(c.byref(row))
    if err:
        raise c.WinError(err)
    return row


def _best_interface():
    # GetBestInterface only consults the local routing table.
    index = w.DWORD()
    err = c.windll.iphlpapi.GetBestInterface(0x01010101, c.byref(index))
    if err:
        raise c.WinError(err)
    return _interface_row(index.value)


def interface():
    # Do not silently bypass another VPN via a lower-priority adapter.
    row = _best_interface()
    if not row.alias or row.oper_status != 1:
        raise OSError('找不到已连接的出口网卡')
    # HardwareInterface is bit 0. Also reject software loopback and tunnels.
    if row.alias == NAME or not row.flags & 1 or row.kind in (24, 131) or row.tunnel:
        raise OSError(f'当前出口为虚拟网卡 {row.alias}，请检查其他 VPN 或 TUN 后重试')
    return row.alias


def _revision(path):
    # Only read the lite-check marker. v0.1.2 had no marker.
    with open(path, 'rb') as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as image:
        match = re.search(rb'ClashLiteTun/revision=(\d+);', image)
        return int(match[1]) if match else 1


def versions():
    if status() <= 0:
        return 0, 0
    try:
        relay = os.path.join(os.environ['ProgramFiles'], NAME, 'relay.exe')
        return _revision(relay), _revision(paths.CORE_EXE)
    except (OSError, ValueError):
        return 0, 0


class _ExecuteInfo(c.Structure):
    _fields_ = [('size', w.DWORD), ('mask', w.ULONG), ('hwnd', w.HWND),
                ('verb', w.LPCWSTR), ('file', w.LPCWSTR), ('params', w.LPCWSTR),
                ('dir', w.LPCWSTR), ('show', c.c_int), ('instance', w.HANDLE),
                ('items', c.c_void_p), ('cls', w.LPCWSTR), ('key', w.HKEY),
                ('hotkey', w.DWORD), ('icon', w.HANDLE), ('process', w.HANDLE)]


def _elevate(args):
    # Wait for the bundled helper. A stopped service stays stopped on update.
    info = _ExecuteInfo(c.sizeof(_ExecuteInfo), 0x40 | 0x100, None, 'runas',
                        str(paths.CORE_EXE), args, str(paths.CORE_EXE.parent))
    if not c.windll.shell32.ShellExecuteExW(c.byref(info)):
        raise OSError('未获得管理员授权')
    proc = w.HANDLE(info.process)
    kernel = c.windll.kernel32
    try:
        code = w.DWORD()
        if kernel.WaitForSingleObject(proc, 60000) != 0:
            raise OSError('等待服务操作超时，请检查服务状态')
        if not kernel.GetExitCodeProcess(proc, c.byref(code)) or code.value:
            raise OSError('服务操作失败，请检查服务状态和权限')
    finally:
        kernel.CloseHandle(proc)


def upgrade(resume=None):
    args = 'lite-update'
    if resume:
        port, pid = resume
        args += f' {port} {os.getpid()} {pid}'
    try:
        _elevate(args)
    finally:
        if resume and status() == STOPPED:
            start(*resume)


def manage(install):
    args = 'lite-remove'
    if install:
        whoami = os.path.join(os.environ['SystemRoot'], 'System32', 'whoami.exe')
        raw = subprocess.check_output([whoami, '/user', '/fo', 'csv', '/nh'], creationflags=0x08000000)
        sid = re.search(rb'S-1-[0-9-]+', raw)
        if not sid:
            raise OSError('无法识别 Windows 用户')
        args = 'lite-install ' + sid[0].decode('ascii')
    _elevate(args)
    if status() != (STOPPED if install else 0):
        raise OSError('服务操作未完成，请检查服务状态')
