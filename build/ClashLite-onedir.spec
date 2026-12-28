# -*- mode: python ; coding: utf-8 -*-
"""极速绿色目录版（onedir）：启动无需解压到 %TEMP%，冷启动快 3~5 倍。"""
from PyInstaller.utils.hooks import collect_all
from PyInstaller.utils.win32.versioninfo import (
    VSVersionInfo, FixedFileInfo, StringFileInfo, StringTable, StringStruct, VarFileInfo, VarStruct
)
from pathlib import Path
from runpy import run_path

app_version = run_path(str(Path(SPECPATH).parent / 'windows' / 'paths.py'))['APP_VERSION']
numbers = tuple(map(int, app_version.split('.'))) + (0,)
metadata = VSVersionInfo(
    ffi=FixedFileInfo(filevers=numbers, prodvers=numbers, fileType=1),
    kids=[StringFileInfo([StringTable('040904B0', [
        StringStruct('FileDescription', 'Clash Lite for Windows'),
        StringStruct('ProductName', 'Clash Lite'),
        StringStruct('FileVersion', app_version),
        StringStruct('ProductVersion', app_version),
        StringStruct('OriginalFilename', 'ClashLite.exe'),
    ])]), VarFileInfo([VarStruct('Translation', [1033, 1200])])],
)


datas = [
    ('../web/index.html', 'web'),
    ('../web/app.js', 'web'),
    ('../web/app.css', 'web'),
    ('../core/win/mihomo.exe', 'core/win'),
    ('../assets/app.ico', 'assets'),
    ('../android/app/src/main/assets/Country.mmdb', 'assets'),
]
binaries = []
hiddenimports = ['webview.platforms.winforms', 'webview.platforms.edgechromium', 'pystray._win32']
tmp_ret = collect_all('webview')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('clr_loader')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]
tmp_ret = collect_all('pythonnet')
datas += tmp_ret[0]; binaries += tmp_ret[1]; hiddenimports += tmp_ret[2]


a = Analysis(
    ['../windows/main.py'],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['tkinter', 'PIL.ImageTk'],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='ClashLite',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    version=metadata,
    icon=['../assets/app.ico'],
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name='ClashLite-Portable',
)
