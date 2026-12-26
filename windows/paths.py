"""路径与常量：开发模式与 PyInstaller 冻结模式共用。"""
import sys
from pathlib import Path


def is_frozen() -> bool:
    return bool(getattr(sys, 'frozen', False))


def res_root() -> Path:
    meipass = getattr(sys, '_MEIPASS', None)
    if meipass:
        return Path(meipass)
    return Path(__file__).resolve().parent.parent


def app_root() -> Path:
    if is_frozen():
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


APP_VERSION = '0.1.4'

RES = res_root()
WEB_DIR = RES / 'web'
CORE_EXE = RES / 'core' / 'win' / 'mihomo.exe'
ICON_FILE = RES / 'assets' / 'app.ico'
BUNDLED_MMDB = RES / 'assets' / 'Country.mmdb'
DEV_MMDB = RES / 'android' / 'app' / 'src' / 'main' / 'assets' / 'Country.mmdb'

APP_ROOT = app_root()
DATA_DIR = APP_ROOT / 'data'
PROFILES_DIR = DATA_DIR / 'profiles'
RUNTIME_DIR = DATA_DIR / 'runtime'
LOGS_DIR = DATA_DIR / 'logs'
SETTINGS_FILE = DATA_DIR / 'settings.json'
INDEX_FILE = PROFILES_DIR / 'index.json'
RUNTIME_CONFIG = RUNTIME_DIR / 'config.yaml'
SYSPROXY_BACKUP = DATA_DIR / 'sysproxy_backup.json'
IPC_FILE = DATA_DIR / 'ipc.json'


def ensure_dirs() -> None:
    for d in (DATA_DIR, PROFILES_DIR, RUNTIME_DIR, LOGS_DIR):
        d.mkdir(parents=True, exist_ok=True)
