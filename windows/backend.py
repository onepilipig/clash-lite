"""Clash Lite Windows 后端：内核进程管理、mihomo REST 客户端、订阅管理、系统代理、TUN 与日志。
所有供前端调用的方法统一返回可 JSON 序列化的 dict。"""
import base64
import ctypes
import _winapi
import msvcrt
import json
import logging
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections import deque
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import yaml

import paths
import sysproxy
import core_update
import tun_service
import desktop_tools as tools

log = logging.getLogger('clashlite')

DEFAULT_SETTINGS = {
    'core_tag': '',
    'mixed_port': 7897,
    'controller_port': 9097,
    'secret': '',
    'mode': 'rule',
    'allow_lan': False,
    'auto_start': False,
    'auto_system_proxy': False,
    'close_to_tray': True,
    'start_hidden': False,
    'auto_update': True,
    'simple_rules': False,
    'block_quic': True,
    'tun_mode': False,
    'system_proxy': False,
    'theme': 'light',
    'custom_rules': [],
    'bypass_apps': [],
}
ALLOWED_SETTINGS = {
    'allow_lan', 'auto_start', 'auto_system_proxy',
    'close_to_tray', 'start_hidden', 'auto_update',
    'simple_rules', 'block_quic', 'tun_mode', 'url_scheme',
}
MODES = ('rule', 'global', 'direct')
THEMES = ('light', 'dark', 'system')
GROUP_TYPES = ('Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Relay', 'Compatible', 'Pass')
DELAY_URL = 'https://www.gstatic.com/generate_204'
BACKUP_DELAY_URL = 'https://www.cloudflare.com/cdn-cgi/trace'
PROBE_STATUS = {DELAY_URL: 204, BACKUP_DELAY_URL: 200}
AUTO_UPDATE_INTERVAL = 24 * 3600

GEODATA_SOURCES = (
    ('geoip.metadb', 'https://github.com/MetaCubeX/meta-rules-dat/releases/latest/download/geoip.metadb'),
    ('geosite.dat', 'https://github.com/MetaCubeX/meta-rules-dat/releases/latest/download/geosite.dat'),
    ('Country.mmdb', 'https://github.com/MetaCubeX/meta-rules-dat/releases/latest/download/country.mmdb'),
)
GEODATA_TRACKED = ('Country.mmdb', 'geoip.metadb', 'geosite.dat', 'ASN.mmdb')

FAKE_IP_FILTER = [
    '*.lan',
    '*.local',
    '*.localhost',
    'localhost.ptlogin2.qq.com',
    'localhost.sec.qq.com',
    '*.msftconnecttest.com',
    '*.msftncsi.com',
    'captive.apple.com',
    'connectivitycheck.gstatic.com',
    'connectivitycheck.platform.hicloud.com',
    'detectportal.firefox.com',
    'time.*.com',
    'time.*.gov',
    'time.*.edu.cn',
    'time.*.apple.com',
    'time-ios.apple.com',
    'ntp.*.com',
    '*.ntp.org.cn',
    '+.pool.ntp.org',
    'stun.*.*',
    'stun.*.*.*',
    '+.stun.*.*',
    '+.stun.*.*.*',
    '*.mcdn.bilivideo.cn',
    'lens.l.google.com',
    '*.srv.nintendo.net',
    '*.stun.playstation.net',
    'xbox.*.microsoft.com',
    '*.xboxlive.com',
]

_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _valid_subscription_url(value):
    if not value or any(c.isspace() or ord(c) < 32 or c == '\\' for c in value):
        return False
    try:
        parts = urllib.parse.urlsplit(value)
        return (parts.scheme in ('http', 'https') and bool(parts.hostname)
                and not parts.netloc.endswith(':') and parts.port != 0)
    except ValueError:
        return False


def _safe_redirect(source, location):
    target = urllib.parse.urljoin(source, location)
    parts = urllib.parse.urlsplit(target)
    if (not _valid_subscription_url(target) or parts.username is not None
            or (urllib.parse.urlsplit(source).scheme == 'https' and parts.scheme != 'https')):
        raise ValueError('已拒绝不安全的重定向')
    return target


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OPENER_NR = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


def _make_proxy_opener(port):
    proxy_url = f'http://127.0.0.1:{int(port)}'
    return urllib.request.build_opener(
        urllib.request.ProxyHandler({'http': proxy_url, 'https': proxy_url}),
        _NoRedirect(),
    )


def _open_direct(req, timeout=10.0):
    return _OPENER.open(req, timeout=timeout)


def _is_admin():
    if os.name != 'nt':
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def _node_quota(node, profile_id=None, unique=True):
    """Optional local byte counters, written atomically by a separate monitor."""
    root = os.environ.get('LOCALAPPDATA')
    if not node or not root:
        return None
    try:
        with (Path(root) / 'ClashLite' / 'quota.json').open('rb') as f:
            data = json.loads(f.read(4096))
        if not isinstance(data, dict) or data.get('node') != node:
            return None
        bound = data.get('profile_id')
        if (bound is not None and bound != profile_id) or (bound is None and not unique):
            return None
        fields = ('used', 'limit', 'warning_at', 'updated')
        if any(type(data[k]) is not int or not 0 <= data[k] < 2**53 for k in fields):
            return None
        if not 0 < data['warning_at'] < data['limit'] or not 0 < data['updated'] <= time.time() + 60:
            return None
        if not re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])', data['month']):
            return None
        return {k: data[k] for k in (*fields, 'month')}
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        return None


def _last_delay(proxy_obj):
    hist = proxy_obj.get('history') if isinstance(proxy_obj, dict) else None
    if not hist:
        return None
    last = hist[-1] or {}
    # mihomo records HTTP mismatches as successful transport in history,
    # but as zero in the per-URL history for the same probe.
    for url in PROBE_STATUS:
        extra = ((proxy_obj.get('extra') or {}).get(url) or {}).get('history')
        if extra and last.get('time') and extra[-1].get('time') == last['time']:
            return int(extra[-1].get('delay') or 0)
    d = last.get('delay')
    return int(d) if d is not None else None


def _port_free(port, host='127.0.0.1'):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind((host, int(port)))
        return True
    except OSError:
        return False
    finally:
        s.close()


def _b64_decode_str(s):
    b64 = re.sub(r'\s+', '', s or '')
    b64 = b64.replace('-', '+').replace('_', '/')
    b64 += '=' * (-len(b64) % 4)
    return base64.b64decode(b64).decode('utf-8', 'ignore')


def _parse_uri_node(line, idx):
    """把常见单节点分享链接 (ss/trojan/vmess/vless/hy2) 转为 mihomo proxy 字典。"""
    line = line.strip()
    if not line or '://' not in line:
        return None
    scheme = line.split('://', 1)[0].lower()
    try:
        if scheme == 'vmess':
            data = json.loads(_b64_decode_str(line[8:]))
            name = str(data.get('ps') or f'vmess-{idx}').strip()
            node = {
                'name': name,
                'type': 'vmess',
                'server': str(data['add']),
                'port': int(data['port']),
                'uuid': str(data['id']),
                'alterId': int(data.get('aid') or 0),
                'cipher': str(data.get('scy') or 'auto'),
                'udp': True,
            }
            if str(data.get('tls', '')).lower() in ('tls', '1', 'true'):
                node['tls'] = True
                if data.get('sni'):
                    node['servername'] = str(data['sni'])
            net = str(data.get('net') or 'tcp').lower()
            if net == 'ws':
                node['network'] = 'ws'
                ws_opts = {'path': str(data.get('path') or '/')}
                if data.get('host'):
                    ws_opts['headers'] = {'Host': str(data['host'])}
                node['ws-opts'] = ws_opts
            elif net == 'grpc':
                node['network'] = 'grpc'
                if data.get('path'):
                    node['grpc-opts'] = {'grpc-service-name': str(data['path'])}
            return node

        u = urllib.parse.urlsplit(line)
        qs = urllib.parse.parse_qs(u.query)
        q1 = lambda k, default='': (qs.get(k) or [default])[0]
        name = urllib.parse.unquote(u.fragment or '').strip() or f'{scheme}-{idx}'

        if scheme == 'ss':
            userinfo = urllib.parse.unquote(u.username or '')
            password = urllib.parse.unquote(u.password or '') if u.password is not None else ''
            host = u.hostname
            port = u.port
            if not host:
                # SIP002 / legacy ss://base64(method:pass@host:port)#name
                decoded = _b64_decode_str(line[5:].split('#', 1)[0].split('?', 1)[0])
                m = re.match(r'^([^:]+):(.+)@([^:]+):(\d+)$', decoded)
                if not m:
                    return None
                cipher, password, host, port = m.group(1), m.group(2), m.group(3), int(m.group(4))
            else:
                if password:
                    cipher = userinfo
                else:
                    dec = _b64_decode_str(userinfo)
                    if ':' not in dec:
                        return None
                    cipher, password = dec.split(':', 1)
            return {
                'name': name,
                'type': 'ss',
                'server': host,
                'port': int(port),
                'cipher': cipher,
                'password': password,
                'udp': True,
            }

        if scheme == 'trojan':
            if not u.hostname or not u.port or not u.username:
                return None
            node = {
                'name': name,
                'type': 'trojan',
                'server': u.hostname,
                'port': int(u.port),
                'password': urllib.parse.unquote(u.username),
                'udp': True,
            }
            sni = q1('sni') or q1('peer')
            if sni:
                node['sni'] = sni
            if q1('allowInsecure') in ('1', 'true') or q1('insecure') in ('1', 'true'):
                node['skip-cert-verify'] = True
            if q1('type') == 'ws':
                node['network'] = 'ws'
                ws_opts = {'path': q1('path', '/')}
                if q1('host'):
                    ws_opts['headers'] = {'Host': q1('host')}
                node['ws-opts'] = ws_opts
            return node

        if scheme == 'vless':
            if not u.hostname or not u.port or not u.username:
                return None
            sec = q1('security').lower()
            node = {
                'name': name,
                'type': 'vless',
                'server': u.hostname,
                'port': int(u.port),
                'uuid': urllib.parse.unquote(u.username),
                'udp': True,
                'tls': sec in ('tls', 'reality'),
            }
            if q1('flow'):
                node['flow'] = q1('flow')
            if q1('sni'):
                node['servername'] = q1('sni')
            if q1('fp'):
                node['client-fingerprint'] = q1('fp')
            if sec == 'reality':
                node['reality-opts'] = {'public-key': q1('pbk'), 'short-id': q1('sid')}
            net = q1('type', 'tcp').lower()
            if net == 'ws':
                node['network'] = 'ws'
                ws_opts = {'path': q1('path', '/')}
                if q1('host'):
                    ws_opts['headers'] = {'Host': q1('host')}
                node['ws-opts'] = ws_opts
            elif net == 'grpc':
                node['network'] = 'grpc'
                if q1('serviceName'):
                    node['grpc-opts'] = {'grpc-service-name': q1('serviceName')}
            return node

        if scheme in ('hysteria2', 'hy2'):
            if not u.hostname or not u.port or not u.username:
                return None
            node = {
                'name': name,
                'type': 'hysteria2',
                'server': u.hostname,
                'port': int(u.port),
                'password': urllib.parse.unquote(u.username),
            }
            if q1('sni'):
                node['sni'] = q1('sni')
            if q1('insecure') in ('1', 'true'):
                node['skip-cert-verify'] = True
            if q1('obfs'):
                node['obfs'] = q1('obfs')
                if q1('obfs-password'):
                    node['obfs-password'] = q1('obfs-password')
            return node
    except Exception:
        return None
    return None


def _try_convert_uri_list(text):
    """兼容通用 Base64/纯文本节点分享链接订阅，自动生成标准 Clash YAML。"""
    lines = [ln.strip() for ln in (text or '').splitlines() if ln.strip()]
    if not lines:
        return None
    proxies = []
    seen = set()
    for i, ln in enumerate(lines, 1):
        nd = _parse_uri_node(ln, i)
        if not nd:
            continue
        base_name = nd['name'] or f'node-{i}'
        nm = base_name
        k = 2
        while nm in seen:
            nm = f'{base_name} #{k}'
            k += 1
        seen.add(nm)
        nd['name'] = nm
        proxies.append(nd)
    if not proxies:
        return None
    names = [p['name'] for p in proxies]
    cfg = {
        'proxies': proxies,
        'proxy-groups': [
            {'name': 'Proxy', 'type': 'select', 'proxies': ['Auto'] + names + ['DIRECT']},
            {'name': 'Auto', 'type': 'url-test', 'proxies': names, 'url': DELAY_URL, 'interval': 300},
        ],
        'rules': SIMPLE_RULES_HEAD + ['MATCH,Proxy'],
    }
    return cfg, yaml.safe_dump(cfg, allow_unicode=True, sort_keys=False)


def _parse_profile_text(text):
    """解析 Clash 订阅文本（兼容 UTF-8 BOM、JSON、Base64 Clash YAML 及通用节点 URI 列表）。"""
    raw = (text or '').lstrip('\ufeff')
    cfg = None
    try:
        cfg = yaml.safe_load(raw)
    except Exception:
        cfg = None
    if not (isinstance(cfg, dict) and (cfg.get('proxies') or cfg.get('proxy-providers'))):
        # 尝试纯文本 URI 列表
        conv = _try_convert_uri_list(raw)
        if conv:
            cfg, raw = conv
        else:
            # 尝试 Base64 解码后再按 YAML 或 URI 列表解析
            try:
                decoded = _b64_decode_str(raw).lstrip('\ufeff')
                cfg2 = None
                try:
                    cfg2 = yaml.safe_load(decoded)
                except Exception:
                    cfg2 = None
                if isinstance(cfg2, dict) and (cfg2.get('proxies') or cfg2.get('proxy-providers')):
                    cfg = cfg2
                    raw = decoded
                else:
                    conv2 = _try_convert_uri_list(decoded)
                    if conv2:
                        cfg, raw = conv2
            except Exception:
                pass
    if not (isinstance(cfg, dict) and (cfg.get('proxies') or cfg.get('proxy-providers'))):
        raise ValueError('不是有效的 Clash 订阅（未找到 proxies 配置）')
    proxies = cfg.get('proxies') or []
    providers = cfg.get('proxy-providers') or {}
    groups = [g.get('name') for g in (cfg.get('proxy-groups') or []) if isinstance(g, dict) and g.get('name')]
    rules = cfg.get('rules') or []
    stats = {
        'node_count': len(proxies),
        'provider_count': len(providers) if isinstance(providers, dict) else 0,
        'rule_count': len(rules),
        'group_count': len(groups),
        'groups': groups[:6],
    }
    return raw, stats


SIMPLE_RULES_HEAD = [
    'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
    'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
    'DOMAIN-SUFFIX,cn,DIRECT',
    'GEOIP,CN,DIRECT',
]


def _build_simple_rules(base):
    """Keep only a real proxy as fallback, even for direct/reject subscriptions."""
    choices = [g.get('name') for g in list(base.get('proxy-groups') or []) + list(base.get('proxies') or [])
               if isinstance(g, dict) and isinstance(g.get('name'), str) and g['name']
               and g['name'].upper() not in tools.SPECIAL and ',' not in g['name']
               and str(g.get('type','')).lower() not in ('direct','reject','pass','compatible','reject-drop')]
    if not choices:
        raise ValueError('极简规则需要至少一个可用代理组或节点')
    target = choices[0]
    for line in base.get('rules') or []:
        parts = [x.strip() for x in str(line).split(',')]
        if len(parts)>1 and parts[0].upper()=='MATCH' and parts[1] in choices:
            target = parts[1]
    return SIMPLE_RULES_HEAD + [f'MATCH,{target}']


def _name_from_cd(cd):
    if not cd:
        return ''
    m = re.search(r"filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)", cd)
    if m:
        try:
            return urllib.parse.unquote(m.group(1)).strip()
        except Exception:
            pass
    m = re.search(r'filename\s*=\s*"?([^";]+)"?', cd)
    if m:
        try:
            return m.group(1).encode('latin-1', 'ignore').decode('utf-8', 'ignore').strip()
        except Exception:
            return m.group(1).strip()
    return ''


def _parse_userinfo(hdr):
    """解析 Subscription-Userinfo 响应头（upload / download / total / expire）。"""
    if not hdr:
        return None
    out = {}
    for part in str(hdr).split(';'):
        if '=' not in part:
            continue
        k, v = part.split('=', 1)
        k = k.strip().lower()
        if k in ('upload', 'download', 'total', 'expire'):
            try:
                out[k] = int(float(v.strip()))
            except ValueError:
                pass
    return out or None


def _clean_custom_rules(raw_rules):
    out = []
    if isinstance(raw_rules, str):
        lines = raw_rules.splitlines()
    elif isinstance(raw_rules, list):
        lines = raw_rules
    else:
        return out
    for ln in lines:
        s = str(ln).strip()
        if not s or s.startswith('#'):
            continue
        if s.startswith('- '):
            s = s[2:].strip().strip('\'"')
        if ',' in s:
            out.append(s)
    return out


def _open_core_log(path):
    # 子进程继承仅追加句柄，截断后不会从旧偏移量写入空洞。
    handle = _winapi.CreateFile(str(path), 4, 3, 0, 4, 0, 0)  # FILE_APPEND_DATA, OPEN_ALWAYS
    return os.fdopen(msvcrt.open_osfhandle(handle, os.O_WRONLY | os.O_BINARY), 'wb')


def _rotate_log():
    path = paths.LOGS_DIR / 'core.log'
    if path.exists() and path.stat().st_size >= 5 * 1024 * 1024:
        with path.open('r+b') as f:
            # 仅保留最近的 5 MiB，避免日志突增时无界复制。
            f.seek(-5 * 1024 * 1024, os.SEEK_END)
            with path.with_suffix('.log.1').open('wb') as out:
                shutil.copyfileobj(f, out)
            f.truncate(0)


class Backend:
    def __init__(self):
        self._service_versions = (0, 0)
        self._core_update_lock = threading.Lock()
        self._tun_warning = ''
        self._route_error = ''
        self._relay_if = None
        self._relay_active = False
        self._suspended_sysproxy = None
        self._relay_restart_pending = False
        self._relay_recovery_until = 0.0
        self._route_check = self._last_loop = self._recover_after = 0
        self._route_snapshot = self._pending_route = None
        self._network_warning = self._mode_warning = ''
        self._quota_key = self._quota_cache = None
        self._quota_until = 0
        self._quota_unique = False
        self._simple_target = ''
        self._window = None
        self._force_close = None
        self._on_status_change = None
        paths.ensure_dirs()
        self._lock = threading.RLock()
        self.settings = self._load_settings()
        self.index = self._load_index()
        self._proc = None
        self._core_log = None
        self._want_core = False
        self.core_alive = False
        self.core_version = ''
        self.proxies_raw = {}
        self._proxies_snap = {'groups': []}
        self.traffic = {'up': 0, 'down': 0, 'up_rate': 0, 'down_rate': 0}
        self._pts = deque(maxlen=60)
        self._stat = {'conn': 0, 'tcp': 0, 'udp': 0}
        self._active_conns_map = {}
        self._closed_conns = deque(maxlen=100)
        self._last_totals = None
        self._last_tick = None
        self._last_proxies_refresh = 0.0
        self._core_started_at = 0.0
        self._crash_count = 0
        self._next_restart_at = 0.0
        self._ui_visible = True
        self._last_sample = self._log_check = 0.0
        self._stop = threading.Event()

    def _notify_tray(self):
        cb = self._on_status_change
        if cb is not None:
            try:
                cb()
            except Exception:
                pass

    # ---------------- persistence ----------------
    def _load_settings(self):
        s = dict(DEFAULT_SETTINGS)
        try:
            if paths.SETTINGS_FILE.exists():
                disk = json.loads(paths.SETTINGS_FILE.read_text(encoding='utf-8'))
                if isinstance(disk, dict):
                    for k in DEFAULT_SETTINGS:
                        if k in disk:
                            s[k] = disk[k]
        except Exception as e:
            log.warning('读取设置失败: %s', e)
        try:
            s['mixed_port'] = int(s['mixed_port'])
            s['controller_port'] = int(s['controller_port'])
        except Exception:
            s['mixed_port'], s['controller_port'] = 7897, 9097
        if s.get('mode') not in MODES:
            s['mode'] = 'rule'
        if s.get('theme') not in THEMES:
            s['theme'] = 'light'
        s['custom_rules'] = _clean_custom_rules(s.get('custom_rules') or [])
        try:
            s['bypass_apps'] = tools.app_list(s.get('bypass_apps', []))
        except ValueError:
            s['bypass_apps'] = []
        if not s.get('secret'):
            s['secret'] = secrets.token_hex(16)
            self._write_settings(s)
        return s

    def _write_settings(self, s):
        tmp = paths.SETTINGS_FILE.with_suffix('.tmp')
        tmp.write_text(json.dumps(s, ensure_ascii=False, indent=2), encoding='utf-8')
        tmp.replace(paths.SETTINGS_FILE)

    def _save_settings(self):
        self._write_settings(self.settings)

    def _load_index(self):
        idx = {'active': None, 'items': []}
        try:
            if paths.INDEX_FILE.exists():
                disk = json.loads(paths.INDEX_FILE.read_text(encoding='utf-8'))
                if isinstance(disk, dict) and isinstance(disk.get('items'), list):
                    idx = {'active': disk.get('active'), 'items': disk['items']}
        except Exception as e:
            log.warning('读取订阅索引失败: %s', e)
        return idx

    def _save_index(self):
        tmp = paths.INDEX_FILE.with_suffix('.tmp')
        tmp.write_text(json.dumps(self.index, ensure_ascii=False, indent=2), encoding='utf-8')
        tmp.replace(paths.INDEX_FILE)

    def _find(self, pid):
        for it in self.index.get('items', []):
            if it.get('id') == pid:
                return it
        return None

    def _active_item(self):
        aid = self.index.get('active')
        if not aid:
            return None
        return self._find(aid)

    # ---------------- mihomo REST ----------------
    def _api(self, method, path, body=None, timeout=3.0):
        with self._lock:
            port = int(self.settings['controller_port'])
            secret = self.settings['secret']
        url = f'http://127.0.0.1:{port}{path}'
        data = json.dumps(body).encode('utf-8') if body is not None else None
        headers = {'Authorization': 'Bearer ' + secret}
        if data is not None:
            headers['Content-Type'] = 'application/json'
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        with _open_direct(req, timeout) as r:
            raw = r.read()
        return json.loads(raw.decode('utf-8')) if raw else {}

    def _build_group_obj(self, name, p, proxies):
        items = []
        for n in (p.get('all') or []):
            q = proxies.get(n) or {}
            items.append({
                'name': n,
                'type': q.get('type', ''),
                'delay': _last_delay(q),
                'selected': n == p.get('now'),
                'leaf': q.get('type', '') not in GROUP_TYPES,
            })
        return {
            'name': name,
            'type': p.get('type', ''),
            'selectable': p.get('type') == 'Selector',
            'is_global': name == 'GLOBAL',
            'now': p.get('now'),
            'items': items,
        }

    def _refresh_proxies(self):
        try:
            raw = self._api('GET', '/proxies', timeout=2.0)
        except Exception:
            return
        proxies = raw.get('proxies') or {}
        global_obj = proxies.get('GLOBAL') if isinstance(proxies.get('GLOBAL'), dict) else None
        global_order = [n for n in ((global_obj or {}).get('all') or []) if isinstance(proxies.get(n), dict) and 'all' in proxies[n]]

        seen = set()
        ordered_names = []
        for n in global_order:
            if n != 'GLOBAL' and n not in seen:
                seen.add(n)
                ordered_names.append(n)
        for n, p in proxies.items():
            if n == 'GLOBAL' or n in seen or not isinstance(p, dict) or 'all' not in p:
                continue
            seen.add(n)
            ordered_names.append(n)

        groups = [self._build_group_obj(n, proxies[n], proxies) for n in ordered_names]
        if global_obj and 'all' in global_obj:
            groups.append(self._build_group_obj('GLOBAL', global_obj, proxies))

        # 统计实际节点总数（兼容 proxy-providers）
        leaf_count = sum(
            1 for n, p in proxies.items()
            if isinstance(p, dict) and 'all' not in p and p.get('type') not in ('Direct', 'Reject', 'RejectDrop', 'Compatible', 'Pass')
        )
        with self._lock:
            self.proxies_raw = proxies
            self._proxies_snap = {'groups': groups}
            self._last_proxies_refresh = time.time()
            item = self._active_item()
            if item and leaf_count > 0 and item.get('provider_count', 0) > 0 and item.get('node_count', 0) != leaf_count:
                item['node_count'] = leaf_count

    # ---------------- core lifecycle ----------------
    def _ensure_geodata(self):
        rt = paths.RUNTIME_DIR
        if (rt / 'geoip.metadb').exists() or (rt / 'Country.mmdb').exists():
            return
        home = Path(os.environ.get('USERPROFILE', ''))
        candidates = (
            paths.BUNDLED_MMDB,
            paths.DEV_MMDB,
            home / '.config' / 'clash' / 'Country.mmdb',
            paths.DATA_DIR / 'Country.mmdb',
        )
        for cand in candidates:
            try:
                if cand.exists():
                    shutil.copy2(cand, rt / 'Country.mmdb')
                    log.info('已复制离线 GeoIP 数据库: %s', cand)
                    return
            except OSError as e:
                log.warning('复制 GeoIP 失败: %s', e)

    def _ensure_controller_port(self):
        """确保 controller_port 不与 mixed_port 冲突且未被本机其他程序占用。"""
        mixed = int(self.settings['mixed_port'])
        cur = int(self.settings['controller_port'])
        if cur != mixed and 1024 <= cur <= 65535 and _port_free(cur, '127.0.0.1'):
            return cur
        for cand in range(9097, 9200):
            if cand != mixed and _port_free(cand, '127.0.0.1'):
                log.info('控制端口 %s 不可用，自动切换至 %s', cur, cand)
                self.settings['controller_port'] = cand
                self._save_settings()
                return cand
        # 最后退回系统临时端口
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.bind(('127.0.0.1', 0))
            cand = s.getsockname()[1]
        finally:
            s.close()
        self.settings['controller_port'] = cand
        self._save_settings()
        return cand

    def _build_runtime_config(self):
        item = self._active_item()
        if not item:
            return False, '尚未导入订阅'
        src = paths.PROFILES_DIR / str(item.get('file', ''))
        if not src.exists():
            return False, '订阅文件丢失，请重新导入'
        try:
            raw_text = src.read_text(encoding='utf-8', errors='ignore').lstrip('\ufeff')
            base = yaml.safe_load(raw_text) or {}
        except Exception as e:
            return False, '订阅文件解析失败，请检查配置格式'
        if not isinstance(base, dict) or not (base.get('proxies') or base.get('proxy-providers')):
            return False, '订阅内容不是有效的 Clash 配置（缺少 proxies）'
        cfg = dict(base)
        for k in ('port', 'socks-port', 'redir-port', 'tproxy-port', 'listener', 'listeners',
                  'external-controller-unix', 'external-controller-pipe', 'external-controller-cors',
                  'external-controller-tls', 'external-ui', 'external-ui-url', 'external-ui-name',
                  'tun', 'mixed-port'):
            cfg.pop(k, None)
        if isinstance(cfg.get('dns'), dict):
            cfg['dns'] = dict(cfg['dns'])
            cfg['dns'].pop('listen', None)
        cfg['mixed-port'] = int(self.settings['mixed_port'])
        cfg['allow-lan'] = bool(self.settings['allow_lan'])
        cfg['bind-address'] = '*' if self.settings['allow_lan'] else '127.0.0.1'
        cfg['mode'] = self.settings['mode']
        cfg['log-level'] = 'info'
        cfg['external-controller'] = f"127.0.0.1:{int(self.settings['controller_port'])}"
        cfg['secret'] = self.settings['secret']
        cfg.setdefault('unified-delay', True)
        cfg.setdefault('tcp-concurrent', True)
        cfg.setdefault('find-process-mode', 'strict')
        prof = cfg.get('profile') if isinstance(cfg.get('profile'), dict) else {}
        prof.update({'store-selected': True, 'store-fake-ip': True})
        cfg['profile'] = prof

        if self._relay_if:
            # Only the protected relay owns TUN. Bind the user's outbound sockets
            # to the real interface so they cannot loop back through the relay.
            cfg['interface-name'] = self._relay_if
            cfg['tun'] = {'enable': False}
            dns = dict(cfg['dns']) if isinstance(cfg.get('dns'), dict) else {}
            dns.update({'enable': True, 'enhanced-mode': 'redir-host'})
            dns.setdefault('default-nameserver', ['223.5.5.5', '119.29.29.29'])
            dns.setdefault('nameserver', ['https://dns.alidns.com/dns-query', 'https://doh.pub/dns-query'])
            cfg['dns'] = dns
        elif self.settings.get('tun_mode'):
            cfg['tun'] = {
                'enable': True,
                'stack': 'mixed',
                'mtu': 1500,
                'device': tun_service.NAME,
                'auto-route': True,
                'auto-detect-interface': True,
                'dns-hijack': ['any:53'],
            }
            dns_cfg = cfg.get('dns') if isinstance(cfg.get('dns'), dict) else {}
            dns_cfg = dict(dns_cfg)
            dns_cfg['enable'] = True
            dns_cfg.setdefault('enhanced-mode', 'fake-ip')
            dns_cfg.setdefault('fake-ip-range', '198.18.0.1/16')
            dns_cfg.setdefault('default-nameserver', ['223.5.5.5', '119.29.29.29'])
            dns_cfg.setdefault('nameserver', ['https://dns.alidns.com/dns-query', 'https://doh.pub/dns-query'])
            existing_filter = dns_cfg.get('fake-ip-filter')
            if not isinstance(existing_filter, list) or not existing_filter:
                dns_cfg['fake-ip-filter'] = list(FAKE_IP_FILTER)
            cfg['dns'] = dns_cfg
        else:
            cfg['tun'] = {'enable': False}

        # 保留订阅原有的 geodata-mode / rule-providers 支持，未配置时默认关闭自动下载以免无网阻塞
        cfg.setdefault('geo-auto-update', False)

        if self.settings.get('simple_rules'):
            try:
                rules = _build_simple_rules(base)
            except (ValueError,TypeError) as e:
                return False, str(e)
            self._simple_target = rules[-1].split(',',1)[1]
            cfg.pop('rule-providers', None)
            cfg.pop('sub-rules', None)
        else:
            self._simple_target = ''
            rules = list(cfg.get('rules') or [])

        custom_rules = _clean_custom_rules(self.settings.get('custom_rules') or [])
        if custom_rules:
            rules = custom_rules + rules
        apps = self.settings.get('bypass_apps', [])
        if apps:
            cfg['find-process-mode'] = 'strict'
            # Native global mode ignores PROCESS-NAME. Route other traffic via GLOBAL.
            if self.settings['mode'] == 'global':
                cfg['mode'] = 'rule'
                rules = ['MATCH,GLOBAL']
        if self.settings.get('block_quic'):
            rules = ['AND,((NETWORK,UDP),(DST-PORT,443)),REJECT'] + rules
        if apps:
            rules = [f'PROCESS-NAME,{name},DIRECT' for name in apps] + rules
        cfg['rules'] = rules

        paths.RUNTIME_CONFIG.write_text(yaml.safe_dump(cfg, allow_unicode=True, sort_keys=False), encoding='utf-8')
        return True, ''

    def _tail_core_log(self, n=600):
        try:
            p = paths.LOGS_DIR / 'core.log'
            raw = p.read_bytes()[-n:]
            lines = [l for l in raw.decode('utf-8', 'ignore').replace('\r', '').split('\n') if l.strip()]
            return lines[-1].strip() if lines else ''
        except Exception:
            return ''

    def _stop_core_proc(self):
        self._relay_recovery_until = 0.0
        self._relay_restart_pending = False
        if self._relay_active:
            try:
                tun_service.stop()
            except OSError as e:
                log.warning('TUN 服务停止失败: %s', e)
            self._relay_active = False
        self._relay_if = None
        p = self._proc
        self._proc = None
        self._active_conns_map.clear()
        self._last_sample = 0.0
        self.core_alive = False
        if p is not None and p.poll() is None:
            try:
                p.terminate()
            except OSError:
                pass
            try:
                p.wait(timeout=3)
            except Exception:
                try:
                    p.kill()
                    p.wait(timeout=2)
                except Exception:
                    pass
        if self._core_log is not None:
            try:
                self._core_log.close()
            except OSError:
                pass
            self._core_log = None

    def _apply_selected(self, item):
        sel = item.get('selected')
        if not isinstance(sel, dict) or not sel:
            return
        changed = False
        for gname, nname in sel.items():
            grp = next((g for g in self._proxies_snap.get('groups', []) if g['name'] == gname), None)
            if not grp or not grp.get('selectable'):
                continue
            if not any(i['name'] == nname for i in grp.get('items', [])):
                continue
            try:
                self._api('PUT', '/proxies/' + urllib.parse.quote(gname, safe=''), {'name': nname}, timeout=2.0)
                changed = True
            except Exception as e:
                log.warning('恢复选中节点失败 %s: %s', gname, e)
        item.pop('selected', None)
        self._save_index()
        if changed:
            self._refresh_proxies()

    def check_core_update(self):
        try:
            tag, _, _ = core_update.latest(self._download_binary)
            current = self.settings.get('core_tag') or core_update.BUNDLED
            return dict(ok=True, version=tag, available=core_update.version(tag) > core_update.version(current))
        except Exception as e:
            return dict(ok=False, error=f'检查更新失败：{e}')

    def switch_core(self, tag):
        if not self._core_update_lock.acquire(False):
            return dict(ok=False, error='内核正在更新')
        try:
            if not isinstance(tag, str):
                raise ValueError('内核版本无效')
            old = self.settings.get('core_tag', '')
            if tag:
                release = core_update.latest(self._download_binary)
                if tag != release[0] or core_update.version(tag) <= core_update.version(old or core_update.BUNDLED):
                    raise ValueError('版本已变更，请重新检查')
                core_update.install(release, self._download_binary)
            with self._lock:
                if self._stop.is_set() or old != self.settings.get('core_tag', ''):
                    raise ValueError('运行状态已变更，请重试')
                self.settings['core_tag'] = tag
                self._crash_count = self._next_restart_at = 0
                try:
                    if self._active_item():
                        ok, err = self._launch_core(core_update.binary(tag))
                        if not ok or (tag and self.core_version != tag):
                            raise ValueError(err or '运行版本不符')
                    self._save_settings()
                except Exception as e:
                    self.settings['core_tag'] = old
                    if self._active_item() and not self.start_core()[0]:
                        self._give_up()
                        raise ValueError('切换及恢复均失败，请检查订阅和日志') from e
                    raise
                if old and old != tag and core_update.TAG.fullmatch(old):
                    try:
                        core_update.binary(old).unlink(missing_ok=True)
                    except OSError:
                        log.warning('旧版内核暂时无法删除')
                return dict(ok=True)
        except Exception as e:
            return dict(ok=False, error=f'内核切换失败：{e}')
        finally:
            self._core_update_lock.release()

    def start_core(self):
        with self._lock:
            tag = self.settings.get('core_tag')
            if tag:
                try:
                    if core_update.version(tag) >= core_update.version(core_update.BUNDLED):
                        ok, err = self._launch_core(core_update.binary(tag))
                        if ok and self.core_version == tag:
                            return True, ''
                        if not ok and (self._relay_if or self._route_error):
                            return False, err
                except Exception as e:
                    log.warning('独立内核不可用: %s', e)
                self.settings['core_tag'] = ''
                self._save_settings()
                log.warning('已切回内置内核')
            return self._launch_core(paths.CORE_EXE)

    def _launch_core(self, exe):
        with self._lock:
            self._stop_core_proc()
            self._want_core = False
            self._route_error = ''
            if not exe.exists():
                return False, '缺少内核文件 mihomo.exe'
            if self.settings.get('tun_mode'):
                try:
                    outbound = tun_service.interface()
                except OSError as e:
                    self._route_error = f'无法选择出口网卡：{e}'
                    return False, self._route_error
                if not _is_admin():
                    if tun_service.status() != tun_service.STOPPED:
                        return False, 'TUN 服务未就绪，请检查服务状态'
                    self._relay_if = outbound
                self._tun_warning = ''
                self._route_snapshot = self._pending_route = None
                self._relay_restart_pending = False
                self._last_loop = self._recover_after = 0
            self._network_warning = ''
            self._ensure_controller_port()
            ok, err = self._build_runtime_config()
            if not ok:
                return False, err
            self._ensure_geodata()
            core_log_path = paths.LOGS_DIR / 'core.log'
            try:
                _rotate_log()
            except OSError as e:
                log.warning('日志轮转失败: %s', e)
            try:
                core_log = _open_core_log(core_log_path)
            except OSError:
                core_log = subprocess.DEVNULL
            creation = 0x08000000 if os.name == 'nt' else 0  # CREATE_NO_WINDOW
            try:
                self._proc = subprocess.Popen(
                    [str(exe), '-d', str(paths.RUNTIME_DIR), '-f', str(paths.RUNTIME_CONFIG)],
                    stdout=core_log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                    creationflags=creation, cwd=str(paths.RUNTIME_DIR),
                )
            except OSError as e:
                if core_log is not subprocess.DEVNULL:
                    core_log.close()
                self._proc = None
                return False, f'内核启动失败: {e}'
            self._core_log = None if core_log is subprocess.DEVNULL else core_log
            deadline = time.time() + 10
            ready = False
            while time.time() < deadline:
                if self._proc is None or self._proc.poll() is not None:
                    break
                try:
                    v = self._api('GET', '/version', timeout=0.6)
                    self.core_version = str(v.get('version') or '')
                    ready = True
                    break
                except Exception:
                    time.sleep(0.15)
            if not ready:
                tail = self._tail_core_log()
                self._stop_core_proc()
                return False, '内核启动失败' + ('：'+tools.safe_log([tail]) if tail else '')
            if self._relay_if:
                try:
                    apps = self.settings.get('bypass_apps', [])
                    if apps and tun_service.versions()[0] < 3:
                        raise OSError('应用绕过需要升级 TUN 服务')
                    if apps:
                        tun_service.start(self.settings['mixed_port'], self._proc.pid, apps)
                    else:
                        tun_service.start(self.settings['mixed_port'], self._proc.pid)
                    self._relay_active = True
                except OSError as e:
                    self._stop_core_proc()
                    return False, f'TUN 服务启动失败：{e}'
            self.core_alive = True
            self._want_core = True
            self._core_started_at = time.monotonic()
            self._last_totals = None
            self._last_tick = None
            self._refresh_proxies()
            item = self._active_item()
            if item:
                self._apply_selected(item)
            self._check_global()
            log.info('内核已启动，版本 %s，混合端口 %s，控制端口 %s，TUN=%s',
                     self.core_version, self.settings['mixed_port'], self.settings['controller_port'], self.settings.get('tun_mode'))
            self._notify_tray()
            return True, ''

    def reload_core(self):
        """优先通过 mihomo PUT /configs?force=true 毫秒级热重载配置，不可用时自动退回重启内核。"""
        with self._lock:
            if not (self.core_alive and self._proc is not None and self._proc.poll() is None):
                return self.start_core()
            ok, err = self._build_runtime_config()
            if not ok:
                return False, err
            self._ensure_geodata()
            try:
                self._api('PUT', '/configs?force=true', {'path': str(paths.RUNTIME_CONFIG)}, timeout=6.0)
            except Exception as e:
                log.info('热重载失败 (%s)，回退到重启内核', e)
                return self.start_core()
            self._refresh_proxies()
            item = self._active_item()
            if item:
                self._apply_selected(item)
            self._check_global()
            log.info('内核配置已热重载（无需重启进程）')
            self._notify_tray()
            return True, ''

    def restart_core(self):
        with self._lock:
            self._crash_count = 0
            self._next_restart_at = 0.0
            was_sys = bool(self.settings.get('system_proxy'))
            ok, err = self.start_core()
            if not ok:
                if was_sys:
                    self.set_system_proxy(False)
                return {'ok': False, 'error': err}
            if was_sys:
                try:
                    if not sysproxy.enable('127.0.0.1', int(self.settings['mixed_port']),
                                           paths.SYSPROXY_BACKUP, reapply=True):
                        self.settings['system_proxy'] = False
                        self._save_settings()
                except Exception as e:
                    self.set_system_proxy(False)
                    return {'ok': False, 'error': f'系统代理重新应用失败: {e}'}
            return {'ok': True}

    # ---------------- sampler / watchdog ----------------
    def set_ui_visible(self, visible):
        self._ui_visible = bool(visible)
        return {'ok': True}

    def _give_up(self):
        self._want_core = False
        self._suspended_sysproxy = None
        log.error('内核连续重启失败，已暂停重试')
        if self.settings.get('system_proxy'):
            self.set_system_proxy(False)
        self._notify_tray()

    def _tick(self):
        now = time.monotonic()
        with self._lock:
            p = self._proc
            if not self._want_core:
                if self.settings.get('system_proxy') and not self.core_alive:
                    self.set_system_proxy(False)
                return
            if p is None or p.poll() is not None or not self.core_alive:
                self.core_alive = False
                self.traffic.update(up_rate=0, down_rate=0)
                self._stat = dict(conn=0, tcp=0, udp=0)
                if self._crash_count >= 5:
                    self._give_up()
                    return
                if now < self._next_restart_at:
                    return
                self._crash_count += 1
                try:
                    ok, err = self.start_core()
                except Exception as e:
                    ok, err = False, str(e)
                self._next_restart_at = time.monotonic() + 1.5 * 2 ** (self._crash_count - 1)
                if not ok:
                    log.error('第 %d 次自动重启失败: %s', self._crash_count, err)
                    self._want_core = True
                    if self._crash_count >= 2 and self.settings.get('system_proxy'):
                        try:
                            self._suspended_sysproxy = sysproxy.disable(paths.SYSPROXY_BACKUP)
                            self.settings['system_proxy'] = False
                            self._save_settings()
                            self._notify_tray()
                            log.warning('内核暂未恢复，已临时释放系统代理以防断网')
                        except Exception as e:
                            log.warning('临时释放系统代理失败: %s', e)
                    if self._crash_count >= 5:
                        self._give_up()
                elif self._suspended_sysproxy:
                    expected = self._suspended_sysproxy
                    self._suspended_sysproxy = None
                    if not self.settings.get('tun_mode'):
                        try:
                            if sysproxy.proxy_state() == expected:
                                if not self.set_system_proxy(True)['ok']:
                                    log.warning('自动恢复系统代理失败')
                            else:
                                log.info('系统代理已被修改，跳过自动恢复')
                        except OSError:
                            log.warning('无法确认系统代理状态，跳过自动恢复')
                return
            service = tun_service.status() if self._relay_active else tun_service.RUNNING
            if service != tun_service.RUNNING:
                # Retry our own interrupted restart, not an unrelated manual service stop.
                waking = self._last_loop and now - self._last_loop > 18
                if (not self._relay_recovery_until and waking and
                        service == tun_service.STOPPED and self.settings.get('tun_mode')):
                    self._relay_recovery_until = now + 90
                    self._relay_restart_pending = True
                if self._relay_recovery_until > now and self.settings.get('tun_mode'):
                    if service == tun_service.STOPPED and now >= self._route_check:
                        self._route_check = now + 5
                        self._check_network(now)
                    return
                self._relay_recovery_until = 0.0
                self._relay_restart_pending = False
                log.warning('TUN 服务已停止，恢复普通模式')
                self._relay_active = False
                self._tun_warning = 'TUN 服务已意外停止，已切回普通模式'
                self.settings['tun_mode'] = False
                self._save_settings()
                self.restart_core()
                return
            self._relay_recovery_until = 0.0
            if self.settings.get('tun_mode') and now >= self._route_check:
                self._route_check = now + 5
                self._check_network(now)
            if now - self._core_started_at >= 60:
                self._crash_count = 0
            if not self._ui_visible and now - self._last_sample < 10:
                return
            self._last_sample = now
            need_proxies = self._ui_visible and time.time() - self._last_proxies_refresh >= 10

        # 网络 IO 全部放在锁外执行，避免阻塞前端 API
        try:
            c = self._api('GET', '/connections', timeout=1.2)
        except Exception:
            with self._lock:
                self._pts.append([0, 0])
                self.traffic.update({'up_rate': 0, 'down_rate': 0})
            return

        now_t = time.time()
        down = int(c.get('downloadTotal') or 0)
        up = int(c.get('uploadTotal') or 0)
        conns = c.get('connections') or []
        tcp = sum(1 for x in conns if (x.get('metadata') or {}).get('network') == 'tcp')

        with self._lock:
            if self._proc is not p or not self.core_alive:
                return
            # 追踪已关闭的历史连接（最多保留 100 条）
            cur_map = {}
            for x in conns:
                cid = x.get('id')
                if cid:
                    cur_map[cid] = x
            if self._active_conns_map:
                closed_ms = int(now_t * 1000)
                for cid, prev in self._active_conns_map.items():
                    if cid not in cur_map:
                        snap_c = dict(prev)
                        snap_c['closedAt'] = closed_ms
                        self._closed_conns.appendleft(snap_c)
            self._active_conns_map = cur_map
            self._stat = {'conn': len(conns), 'tcp': tcp, 'udp': len(conns) - tcp}
            dr = ur = 0.0
            if self._last_totals is not None and self._last_tick is not None and now_t > self._last_tick:
                pu, pd = self._last_totals
                if down >= pd and up >= pu:
                    dt = now_t - self._last_tick
                    dr = (down - pd) / dt
                    ur = (up - pu) / dt
            self._last_totals = (up, down)
            self._last_tick = now_t
            self.traffic = {'up': up, 'down': down, 'up_rate': ur, 'down_rate': dr}
            self._pts.append([int(round(ur)), int(round(dr))])

        if need_proxies:
            self._refresh_proxies()
            with self._lock:
                if self._proc is p and self.core_alive and self.settings.get('mode')=='global':
                    self._check_global()

    def _sampler_loop(self):
        while not self._stop.is_set():
            t0 = time.time()
            try:
                self._tick()
                self._notify_tray()  # Also catch external WinINet changes while hidden.
                if time.monotonic() >= self._log_check:
                    self._log_check = time.monotonic() + 15
                    _rotate_log()
            except Exception as e:
                log.debug('sampler 异常: %s', e)
            interval = 1.0 if self._ui_visible or not self.core_alive else 2.0
            self._stop.wait(max(0.2, interval - (time.time() - t0)))

    def _autoupdate_loop(self):
        while not self._stop.is_set():
            self._stop.wait(1800)
            if self._stop.is_set():
                break
            try:
                if not self.settings.get('auto_update'):
                    continue
                item = self._active_item()
                if not item or item.get('source') != 'url' or not item.get('url'):
                    continue
                interval = int(item.get('update_interval') or 0) * 3600 or AUTO_UPDATE_INTERVAL
                if time.time() - float(item.get('updated_at') or 0) < interval:
                    continue
                log.info('自动更新订阅: %s', item.get('name'))
                self.update_profile(item['id'])
            except Exception as e:
                log.debug('自动更新异常: %s', e)

    # ---------------- startup / shutdown ----------------
    def startup(self):
        # 上次异常退出可能残留系统代理设置 → 先恢复干净
        if paths.SYSPROXY_BACKUP.exists():
            try:
                sysproxy.backup_restore(paths.SYSPROXY_BACKUP, f"127.0.0.1:{self.settings['mixed_port']}")
                log.info('已恢复上次残留的系统代理设置')
            except Exception as e:
                log.warning('恢复系统代理失败: %s', e)
        if self.settings.get('system_proxy'):
            self.settings['system_proxy'] = False
            self._save_settings()
        # Before starting the core, while the previous relay is normally stopped.
        result = self.update_tun_service()
        if not result['ok']:
            log.warning('Windows 服务未升级: %s', result['error'])
        self._try_import_cfw()
        item = self._active_item()
        if item:
            ok, err = self.start_core()
            if not ok and self.settings.get('tun_mode'):
                # Do not expose raw core logs in the UI, or automatically
                # take over WinINet while another tunnel owns the route.
                self._tun_warning = self._route_error or 'TUN 启动失败，请检查日志'
                log.warning('TUN 启动失败，切回普通模式: %s', err)
                self.settings['tun_mode'] = False
                self._save_settings()
                ok, err = self.start_core()
            if not ok:
                log.error('启动时内核启动失败: %s', err)
            elif self.settings.get('auto_system_proxy') and not self.settings.get('tun_mode') and not self._tun_warning:
                r = self.set_system_proxy(True)
                if r.get('ok'):
                    log.info('已按设置自动开启系统代理')
        threading.Thread(target=self._sampler_loop, daemon=True, name='sampler').start()
        threading.Thread(target=self._autoupdate_loop, daemon=True, name='autoupdate').start()

    def shutdown(self):
        self._stop.set()
        with self._lock:
            try:
                if self.settings.get('system_proxy'):
                    sysproxy.disable(paths.SYSPROXY_BACKUP)
                    self.settings['system_proxy'] = False
                    self._save_settings()
            except Exception as e:
                log.warning('退出时恢复系统代理失败: %s', e)
            self._want_core = False
            self._stop_core_proc()

    # ---------------- state / proxies ----------------
    def get_state(self):
        with self._lock:
            st = dict(self.settings)
            snap = self._proxies_snap or {'groups': []}
            groups = snap.get('groups') or []
            mode = st.get('mode', 'rule')
            cur = None
            if mode == 'global':
                grp = next((g for g in groups if g.get('is_global')), None)
            else:
                grp = next((g for g in groups if g.get('selectable') and not g.get('is_global')), None)
                if grp is None:
                    grp = next((g for g in groups if not g.get('is_global')), groups[0] if groups else None)
            if grp and grp.get('now'):
                now = grp['now']
                it = next((i for i in grp.get('items', []) if i['name'] == now), None)
                delay = it['delay'] if it else None
                if delay is None:
                    delay = _last_delay(self.proxies_raw.get(now) or {})
                cur = {'group': grp['name'], 'name': now, 'type': (it or {}).get('type', ''), 'delay': delay}
            item = self._active_item()
            profile = None
            if item:
                profile = {
                    'id': item.get('id'), 'name': item.get('name'), 'source': item.get('source', 'file'),
                    'node_count': item.get('node_count', 0), 'provider_count': item.get('provider_count', 0),
                    'rule_count': item.get('rule_count', 0), 'group_count': item.get('group_count', 0),
                    'groups': item.get('groups', []), 'updated_at': item.get('updated_at', 0),
                    'userinfo': item.get('userinfo'),
                }
            running = bool(self.core_alive and self._proc is not None and self._proc.poll() is None)
            tr = dict(self.traffic)
            pts = list(self._pts)
            stat = dict(self._stat)
        return {
            'core_tag': st.get('core_tag', ''),
            'core_bundled': core_update.BUNDLED,
            'core_running': running,
            'core_version': self.core_version if running else '',
            'mode': mode,
            'system_proxy': self.system_proxy_active(),
            'mixed_port': int(st.get('mixed_port', 7897)),
            'controller_port': int(st.get('controller_port', 9097)),
            'is_admin': _is_admin(),
            'tun_warning': self._tun_warning,
            'tun_recovering': bool(self._relay_recovery_until),
            'network_warning': self._network_warning or self._mode_warning or (
                '极简规则的代理组未选有效节点，请在节点页选择代理'
                if mode == 'rule' and running and self._simple_target and
                not tools.valid_exit(self.proxies_raw, self._simple_target) else ''),
            'bypass_apps': list(st.get('bypass_apps', [])),
            'tun_service': tun_service.status(),
            'app_version': paths.APP_VERSION,
            'service_version': self._service_versions[0],
            'service_latest': self._service_versions[1],
            'profile': profile,
            'current_node': cur,
            'node_quota': self._read_quota(cur['name'], profile['id']) if cur and profile and mode != 'direct' else None,
            'traffic': {
                'up': tr.get('up', 0), 'down': tr.get('down', 0),
                'up_rate': tr.get('up_rate', 0), 'down_rate': tr.get('down_rate', 0),
                'points': pts,
            },
            'conn_count': stat.get('conn', 0),
            'tcp': stat.get('tcp', 0),
            'udp': stat.get('udp', 0),
            'settings': {
                'allow_lan': bool(st.get('allow_lan')),
                'auto_start': bool(st.get('auto_start')),
                'auto_system_proxy': bool(st.get('auto_system_proxy')),
                'close_to_tray': bool(st.get('close_to_tray')),
                'start_hidden': bool(st.get('start_hidden')),
                'auto_update': bool(st.get('auto_update')),
                'simple_rules': bool(st.get('simple_rules')),
                'block_quic': bool(st.get('block_quic', True)),
                'tun_mode': bool(st.get('tun_mode')),
                'url_scheme': sysproxy.is_url_scheme_registered(),
                'theme': st.get('theme', 'light'),
                'custom_rule_count': len(st.get('custom_rules') or []),
                'data_dir': str(paths.DATA_DIR),
            },
        }

    def get_proxies(self):
        if not (self._proxies_snap or {}).get('groups'):
            if self.core_alive:
                self._refresh_proxies()
        with self._lock:
            snap = self._proxies_snap or {'groups': []}
            groups = []
            for g in snap.get('groups', []):
                groups.append({
                    'name': g['name'], 'type': g['type'], 'selectable': g['selectable'],
                    'is_global': bool(g.get('is_global')), 'now': g.get('now'),
                    'items': [
                        {'name': i['name'], 'type': i.get('type', ''), 'delay': i.get('delay'),
                         'selected': i.get('selected', False), 'leaf': bool(i.get('leaf'))}
                        for i in g.get('items', [])
                    ],
                })
        return {'groups': groups}

    def select_proxy(self, group, name):
        try:
            if not self.core_alive:
                return {'ok': False, 'error': '内核未运行'}
            with self._lock:
                snap = self._proxies_snap or {'groups': []}
                grp = next((g for g in snap.get('groups', []) if g['name'] == group), None)
            if not grp:
                return {'ok': False, 'error': '分组不存在'}
            if not grp.get('selectable'):
                return {'ok': False, 'error': '该分组为自动选择，无法手动切换'}
            if (self.settings['mode'] == 'rule' and self._simple_target and
                    tools.valid_exit(self.proxies_raw, self._simple_target) and
                    not tools.valid_exit(self.proxies_raw, self._simple_target, (group,name))):
                return dict(ok=False,error='极简规则需要代理出口，若要直连请切换模式')
            if self.settings['mode']=='global':
                current = self.proxies_raw.get('GLOBAL',{}).get('now')
                if not tools.valid_exit(self.proxies_raw, name if group=='GLOBAL' else current, (group,name)):
                    return dict(ok=False,error='全局模式需要代理出口，请先切换到规则或直连模式')
            if not any(i['name'] == name for i in grp.get('items', [])):
                return {'ok': False, 'error': '节点不在该分组中'}
            self._api('PUT', '/proxies/' + urllib.parse.quote(group, safe=''), {'name': name})
            self._refresh_proxies()
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': f'切换失败: {e}'}

    def _probe(self, kind, name, url):
        q = urllib.parse.urlencode({'timeout': 3000, 'url': url, 'expected': PROBE_STATUS[url]})
        path = f'/{kind}/{urllib.parse.quote(name, safe="")}/delay?{q}'
        return self._api('GET', path, timeout=8 if kind == 'group' else 4.5)

    def _test_one(self, name, url=DELAY_URL):
        result = self._probe('proxies', name, url)
        delay = int(result.get('delay') or 0)
        if delay:
            node = self._api('GET', '/proxies/' + urllib.parse.quote(name, safe=''))
            if _last_delay(node) == 0:
                raise ValueError('测速站响应不符合预期')
        return delay

    def _try_probes(self, name, urls):
        reasons = []
        for url in urls:
            try:
                delay = self._test_one(name, url)
                if delay:
                    return delay, ''
                reason = '测速失败'
            except urllib.error.HTTPError as exc:
                with exc:
                    detail = exc.read(1024).lower()
                if exc.code == 504:
                    reason = '测速超时'
                elif b'no such host' in detail or b'dns' in detail:
                    reason = 'DNS 解析失败'
                elif b'connection refused' in detail:
                    reason = '连接被拒绝'
                else:
                    reason = f'内核测速失败（HTTP {exc.code}）'
            except TimeoutError:
                reason = '内核响应超时'
            except ValueError:
                reason = '测速响应异常'
            except OSError:
                reason = '无法连接内核'
            reasons.append(reason)
        return 0, ' / '.join(dict.fromkeys(reasons))

    def test_node_delay(self, name):
        try:
            if not self.core_alive:
                return {'ok': False, 'error': '内核未运行'}
            delay, reason = self._try_probes(str(name), PROBE_STATUS)
            self._refresh_proxies()
            return {'ok': True, 'delay': delay, 'reason': reason}
        except Exception as e:
            return {'ok': False, 'error': f'测速失败: {e}'}

    def test_delay(self, group_name):
        try:
            if not self.core_alive:
                return {'ok': False, 'error': '内核未运行'}
            with self._lock:
                snap = self._proxies_snap or {'groups': []}
                grp = next((g for g in snap.get('groups', []) if g['name'] == group_name), None)
            if not grp:
                return {'ok': False, 'error': '分组不存在'}
            names = [i['name'] for i in grp.get('items', []) if i.get('leaf')]
            if not names:
                return {'ok': False, 'error': '没有可测速的节点'}
            try:
                res = self._probe('group', group_name, DELAY_URL)
            except urllib.error.HTTPError as exc:
                exc.close()
                # A group 504 means no member passed the primary probe.
                res = {} if exc.code == 504 else None
            except (OSError, ValueError):
                res = None
            delays = {}
            if isinstance(res, dict) and res:
                self._refresh_proxies()
                for name in names:
                    if res.get(name) and _last_delay(self.proxies_raw.get(name)) != 0:
                        delays[name] = int(res[name])
            # Retry only missing/failed members. Older cores without a group
            # endpoint still get both probes. Do not retest successful nodes.
            missing = [n for n in names if n not in delays]
            if missing:
                urls = (BACKUP_DELAY_URL,) if isinstance(res, dict) else PROBE_STATUS
                with ThreadPoolExecutor(max_workers=8) as ex:
                    futures = {ex.submit(self._try_probes, n, urls): n for n in missing}
                    for future in as_completed(futures):
                        delays[futures[future]] = future.result()[0]
                self._refresh_proxies()
            return {'ok': True, 'delays': delays, 'failed': sum(d == 0 for d in delays.values())}
        except Exception as e:
            return {'ok': False, 'error': f'测速失败: {e}'}

    def set_mode(self, mode):
        if mode not in MODES:
            return dict(ok=False,error='无效的模式')
        with self._lock:
            if not self.core_alive:
                return dict(ok=False,error='内核未运行')
            old = self.settings['mode']
            try:
                if mode == 'global':
                    proxies = self._api('GET','/proxies')['proxies']
                    if not tools.valid_exit(proxies, proxies.get('GLOBAL',{}).get('now')):
                        return dict(ok=False,error='全局出口未选代理，请先在节点页选择有效的全局出口')
                self._apply_mode(mode,old)
                self._save_settings()
                self._mode_warning = ''
                self._notify_tray()
                return dict(ok=True)
            except Exception:
                if self.settings['mode']!=old:
                    try:
                        self._apply_mode(old,mode)
                        self._save_settings()
                    except Exception:
                        self._mode_warning = '模式恢复失败，请检查内核状态'
                return dict(ok=False,error='模式切换失败，请检查出口与内核状态')

    def _apply_mode(self,mode,old):
        self.settings['mode']=mode
        if self.settings.get('bypass_apps') and 'global' in (mode,old):
            if not self.reload_core()[0] or self.settings['mode']!=mode:
                raise ValueError('模式重载失败')
        else:
            self._api('PATCH','/configs',{'mode':mode})

    def get_providers(self):
        if not self.core_alive:
            return {'providers': []}
        try:
            r = self._api('GET', '/providers/proxies', timeout=2.5)
            raw = r.get('providers') or {}
            out = []
            for name, p in raw.items():
                if not isinstance(p, dict) or p.get('vehicleType') == 'Compatible':
                    continue
                out.append({
                    'name': name,
                    'count': len(p.get('proxies') or []),
                    'vehicle': p.get('vehicleType', ''),
                    'updated_at': p.get('updatedAt', ''),
                    'userinfo': p.get('subscriptionInfo'),
                })
            return {'providers': out}
        except Exception:
            return {'providers': []}

    def update_provider(self, name):
        try:
            if not self.core_alive:
                return {'ok': False, 'error': '内核未运行'}
            self._api('PUT', '/providers/proxies/' + urllib.parse.quote(str(name), safe=''), timeout=20.0)
            self._refresh_proxies()
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': f'更新节点集失败: {e}'}

    def get_connections(self):
        with self._lock:
            return {
                'connections': list(self._active_conns_map.values()) if self.core_alive else [],
                'closed': list(self._closed_conns),
                'downloadTotal': self.traffic['down'] if self.core_alive else 0,
                'uploadTotal': self.traffic['up'] if self.core_alive else 0,
            }

    def clear_closed_connections(self):
        with self._lock:
            self._closed_conns.clear()
        return {'ok': True}

    def close_all_connections(self):
        try:
            self._api('DELETE', '/connections', timeout=2.0)
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': f'操作失败: {e}'}

    def close_connection(self, cid):
        try:
            self._api('DELETE', '/connections/' + urllib.parse.quote(str(cid), safe=''), timeout=2.0)
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': f'操作失败: {e}'}

    def get_rules(self):
        if not self.core_alive:
            return {'rules': []}
        try:
            r = self._api('GET', '/rules', timeout=2.5)
            rules = []
            for x in (r.get('rules') or []):
                if not isinstance(x, dict):
                    continue
                rules.append({'type': x.get('type', ''), 'payload': x.get('payload', ''), 'proxy': x.get('proxy', '')})
            return {'rules': rules}
        except Exception:
            return {'rules': []}

    def get_custom_rules(self):
        with self._lock:
            return {'rules': list(self.settings.get('custom_rules') or [])}

    def set_custom_rules(self, text):
        cleaned = _clean_custom_rules(text)
        with self._lock:
            old = list(self.settings.get('custom_rules') or [])
            self.settings['custom_rules'] = cleaned
            self._save_settings()
            if self._active_item():
                ok, err = self.reload_core()
                if not ok:
                    self.settings['custom_rules'] = old
                    self._save_settings()
                    self.reload_core()
                    return {'ok': False, 'error': err}
        return {'ok': True, 'count': len(cleaned)}

    # ---------------- geodata management ----------------
    def get_geodata_status(self):
        rt = paths.RUNTIME_DIR
        items = []
        for name in GEODATA_TRACKED:
            p = rt / name
            if p.exists():
                st = p.stat()
                items.append({'name': name, 'exists': True, 'size': st.st_size, 'updated_at': int(st.st_mtime)})
            else:
                items.append({'name': name, 'exists': False, 'size': 0, 'updated_at': 0})
        return {'files': items}

    def _download_binary(self, url, limit=40 * 1024 * 1024):
        with self._lock:
            can_proxy = bool(self.core_alive)
            port = int(self.settings['mixed_port'])
        openers = ([_make_proxy_opener(port), _OPENER_NR] if can_proxy else [_OPENER_NR])
        last_err = None
        for opener in openers:
            try:
                cur = url
                hops = 0
                while True:
                    if urllib.parse.urlsplit(cur).scheme != 'https':
                        raise ValueError('更新只允许 HTTPS')
                    req = urllib.request.Request(cur, headers={'User-Agent': 'clash.meta (clash-lite/0.1)', 'Accept': '*/*'})
                    try:
                        r = opener.open(req, timeout=30)
                    except urllib.error.HTTPError as e:
                        if e.code in (301, 302, 303, 307, 308):
                            loc = e.headers.get('Location')
                            e.close()
                            if loc and hops < 5:
                                cur = _safe_redirect(cur, loc)
                                hops += 1
                                continue
                            raise ValueError('重定向过多')
                        raise
                    with r:
                        raw = r.read(limit + 1)
                    if len(raw) > limit:
                        raise ValueError('文件超过上限')
                    if len(raw) < 1024:
                        raise ValueError('下载文件异常过小')
                    return raw
            except Exception as e:
                last_err = e
        raise last_err or RuntimeError('下载失败')

    def update_geodata(self):
        updated = []
        errors = []
        rt = paths.RUNTIME_DIR
        rt.mkdir(parents=True, exist_ok=True)
        for fname, url in GEODATA_SOURCES:
            try:
                raw = self._download_binary(url)
                tmp = rt / (fname + '.tmp')
                tmp.write_bytes(raw)
                tmp.replace(rt / fname)
                updated.append(fname)
            except Exception as e:
                errors.append(f'{fname}: {e}')
        if not updated:
            return {'ok': False, 'error': 'Geo 数据库更新失败: ' + '; '.join(errors)}
        if self.core_alive:
            try:
                self._api('POST', '/configs/geo', {}, timeout=8.0)
            except Exception:
                self.reload_core()
        return {'ok': True, 'updated': updated, 'errors': errors}

    def get_logs(self, limit=300, private=False):
        limit = max(20, min(1000, int(limit or 300)))
        p = paths.LOGS_DIR / 'core.log'
        if not p.exists():
            return {'lines': []}
        try:
            size = p.stat().st_size
            read_bytes = min(size, 256 * 1024)
            with open(p, 'rb') as f:
                if size > read_bytes:
                    f.seek(size - read_bytes)
                raw = f.read()
            lines = [ln for ln in raw.decode('utf-8', 'ignore').replace('\r', '').split('\n') if ln.strip()]
            return {'lines': tools.safe_log(lines[-limit:]).splitlines() if private else lines[-limit:]}
        except Exception as e:
            return {'lines': [], 'error': str(e)}

    def clear_logs(self):
        p = paths.LOGS_DIR / 'core.log'
        try:
            with open(p, 'wb') as f:
                f.truncate(0)
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': str(e)}

    # ---------------- system proxy / settings ----------------
    def system_proxy_active(self):
        # Retain the ownership flag for shutdown/restore, even after an external change.
        with self._lock:
            if not self.settings.get('system_proxy'):
                return False
            try:
                actual = sysproxy.current()
            except OSError:
                return False
            return actual['enabled'] and actual['server'] == f"127.0.0.1:{self.settings['mixed_port']}"

    def set_system_proxy(self, on):
        with self._lock:
            on = bool(on)
            self._suspended_sysproxy = None
            try:
                if on:
                    if not (self.core_alive and self._proc is not None and self._proc.poll() is None):
                        return {'ok': False, 'error': '内核未运行，无法开启系统代理'}
                    if self._relay_active or self.settings.get('tun_mode'):
                        return {'ok': False, 'error': 'TUN 模式已接管全局流量，请先关闭 TUN 再开启系统代理'}
                    sysproxy.enable('127.0.0.1', int(self.settings['mixed_port']), paths.SYSPROXY_BACKUP)
                    self.settings['system_proxy'] = True
                else:
                    sysproxy.disable(paths.SYSPROXY_BACKUP)
                    actual = sysproxy.current()
                    if actual['enabled'] and actual['server'] == f"127.0.0.1:{self.settings['mixed_port']}":
                        return {'ok': False, 'error': '系统代理仍指向本程序，关闭失败'}
                    self.settings['system_proxy'] = False
                self._save_settings()
                self._notify_tray()
                return {'ok': True, 'system_proxy': self.settings['system_proxy']}
            except Exception as e:
                return {'ok': False, 'error': f'系统代理设置失败: {e}'}

    def set_port(self, port):
        try:
            port = int(port)
        except Exception:
            return {'ok': False, 'error': '端口无效'}
        if not (1024 <= port <= 65535):
            return {'ok': False, 'error': '端口需在 1024 ~ 65535 之间'}
        with self._lock:
            old = int(self.settings['mixed_port'])
            ctrl = int(self.settings['controller_port'])
            if port == ctrl:
                return {'ok': False, 'error': f'端口 {port} 与控制端口冲突'}
            bind_host = '0.0.0.0' if self.settings.get('allow_lan') else '127.0.0.1'
            if port != old and (not _port_free(port, '127.0.0.1') or not _port_free(port, bind_host)):
                return {'ok': False, 'error': f'端口 {port} 已被占用'}
            self.settings['mixed_port'] = port
            self._save_settings()
            if self._active_item():
                r = self.restart_core()
                if not r.get('ok'):
                    self.settings['mixed_port'] = old
                    self._save_settings()
                    self.restart_core()
                    return r
            return {'ok': True, 'mixed_port': port}

    def _autostart_command(self):
        if paths.is_frozen():
            return f'"{sys.executable}"'
        exe = Path(sys.executable)
        pyw = exe.with_name('pythonw.exe')
        runner = str(pyw if pyw.exists() else exe)
        return f'"{runner}" "{Path(__file__).resolve().parent / "main.py"}"'

    def set_theme(self, theme):
        theme = str(theme or '').strip().lower()
        if theme not in THEMES:
            return {'ok': False, 'error': '无效的主题'}
        with self._lock:
            self.settings['theme'] = theme
            self._save_settings()
        return {'ok': True, 'theme': theme}

    def _url_scheme_command(self):
        if paths.is_frozen():
            return f'"{sys.executable}" "%1"'
        exe = Path(sys.executable)
        pyw = exe.with_name('pythonw.exe')
        runner = str(pyw if pyw.exists() else exe)
        return f'"{runner}" "{Path(__file__).resolve().parent / "main.py"}" "%1"'

    def set_setting(self, key, value):
        if key == 'theme':
            return self.set_theme(value)
        if key not in ALLOWED_SETTINGS:
            return {'ok': False, 'error': '未知设置项'}
        value = bool(value)
        with self._lock:
            if key == 'url_scheme':
                if not sysproxy.set_url_scheme(value, self._url_scheme_command()):
                    return {'ok': False, 'error': '写入 clash:// 协议关联失败'}
                return {'ok': True}
            if key == 'auto_start':
                if not sysproxy.set_autostart(value, self._autostart_command()):
                    return {'ok': False, 'error': '写入开机启动项失败'}
            if key == 'tun_mode' and value:
                if self.settings.get('tun_mode') and self.core_alive:
                    return {'ok': True}
                if not self._active_item():
                    return {'ok': False, 'error': '请先导入订阅'}
                if not _is_admin() and tun_service.status() != tun_service.STOPPED:
                    return {'ok': False, 'error': '请先安装 Windows 服务，或以管理员身份运行'}
                # Reject conflicts before saving or stopping the working core.
                try:
                    tun_service.interface()
                except OSError as e:
                    return {'ok': False, 'error': str(e)}
            old = self.settings.get(key)
            self.settings[key] = value
            self._save_settings()
            if key in ('simple_rules', 'block_quic') and self._active_item():
                ok, err = self.reload_core()
                if not ok:
                    self.settings[key] = old
                    self._save_settings()
                    self.reload_core()
                    return {'ok': False, 'error': err}
            elif key in ('allow_lan', 'tun_mode') and self._active_item():
                # Port stays the same. Keep the system proxy intact during rollback.
                self._crash_count = self._next_restart_at = 0
                ok, err = self.start_core()
                if ok and key == 'tun_mode' and value and self.settings.get('system_proxy'):
                    result = self.set_system_proxy(False)
                    ok = result['ok']
                    err = result.get('error', '')
                if not ok:
                    self.settings[key] = old
                    self._save_settings()
                    rollback = self.restart_core()
                    if not rollback['ok']:
                        err += '；恢复原模式失败：' + rollback['error']
                    return dict(ok=False, error=err)
            self._notify_tray()
            return {'ok': True}

    def update_tun_service(self):
        with self._lock:
            current, latest = self._service_versions = tun_service.versions()
            if not current or current >= latest:
                return dict(ok=True)
            if self._relay_active and self.settings.get('bypass_apps'):
                return dict(ok=False,error='请在关闭 TUN 后升级，以保留应用绕过规则')
            resume = (self.settings['mixed_port'], self._proc.pid) if self._relay_active else None
            if tun_service.status() != (tun_service.RUNNING if resume else tun_service.STOPPED):
                return dict(ok=False, error='服务正忙，请稍后重试')
            try:
                tun_service.upgrade(resume)
                self._service_versions = tun_service.versions()
                if self._service_versions[0] != latest:
                    raise OSError('服务版本核对失败')
                return dict(ok=True)
            except OSError as e:
                return dict(ok=False, error=str(e))

    def manage_tun_service(self, install):
        with self._lock:
            if self.settings.get('tun_mode'):
                return dict(ok=False, error='请先关闭 TUN')
            try:
                tun_service.manage(bool(install))
                self._service_versions = tun_service.versions()
                return dict(ok=True)
            except OSError as e:
                return dict(ok=False, error=str(e))

    def restart_as_admin(self):
        """以管理员身份重新拉起当前程序（用于开启 Windows TUN 模式）。"""
        if os.name != 'nt':
            return {'ok': False, 'error': '仅支持 Windows'}
        if _is_admin():
            return {'ok': True, 'already_admin': True}
        try:
            if paths.is_frozen():
                exe = sys.executable
                params = '--show'
            else:
                exe = sys.executable
                params = f'"{Path(__file__).resolve().parent / "main.py"}" --show'
            self.shutdown()
            rc = ctypes.windll.shell32.ShellExecuteW(None, 'runas', exe, params, str(paths.APP_ROOT), 1)
            if rc <= 32:
                return {'ok': False, 'error': '未获得管理员授权'}
            if self._force_close is not None:
                self._force_close()
            if self._window is not None:
                self._window.destroy()
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': f'提权重启失败: {e}'}

    def open_data_dir(self):
        try:
            os.startfile(str(paths.DATA_DIR))
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': str(e)}

    # ---------------- profiles ----------------
    def _download_with_opener(self, opener, url):
        cur = url
        hops = 0
        while True:
            req = urllib.request.Request(cur, headers={'User-Agent': 'clash.meta (clash-lite/0.1)', 'Accept': '*/*'})
            try:
                r = opener.open(req, timeout=20)
            except urllib.error.HTTPError as e:
                if e.code in (301, 302, 303, 307, 308):
                    loc = e.headers.get('Location')
                    e.close()
                    if loc and hops < 4:
                        cur = _safe_redirect(cur, loc)
                        hops += 1
                        continue
                    raise ValueError('重定向过多')
                raise
            with r:
                raw = r.read(8 * 1024 * 1024 + 1)
                cd = r.headers.get('Content-Disposition', '') or ''
                ui = _parse_userinfo(r.headers.get('Subscription-Userinfo', '') or '')
                upd_iv = r.headers.get('profile-update-interval', '') or ''
            if len(raw) > 8 * 1024 * 1024:
                raise ValueError('订阅内容超过 8MB 上限')
            try:
                iv_hours = int(str(upd_iv).strip()) if upd_iv else 0
            except ValueError:
                iv_hours = 0
            return raw.decode('utf-8', 'ignore'), cd, ui, iv_hours

    def _download_sub(self, url, use_proxy=None):
        """下载订阅；默认先直连，失败且内核运行时自动通过本地代理重试。"""
        with self._lock:
            can_proxy = bool(self.core_alive)
            port = int(self.settings['mixed_port'])
        if use_proxy is True and can_proxy:
            return self._download_with_opener(_make_proxy_opener(port), url)
        try:
            return self._download_with_opener(_OPENER_NR, url)
        except Exception as first_err:
            if use_proxy is False or not can_proxy:
                raise
            log.info('直连拉取订阅失败 (%s)，自动回退通过本地代理 127.0.0.1:%s 重试', first_err, port)
            return self._download_with_opener(_make_proxy_opener(port), url)

    def _add_profile(self, name, source, url, text, stats, selected=None, userinfo=None, update_interval=0):
        with self._lock:
            pid = uuid.uuid4().hex[:8]
            fname = f'{pid}.yaml'
            dst = paths.PROFILES_DIR / fname
            dst.write_text(text, encoding='utf-8')
            old_active = self.index.get('active')
            item = {
                'id': pid, 'name': name, 'source': source, 'url': url or '', 'file': fname,
                'updated_at': int(time.time()), **stats,
            }
            if selected:
                item['selected'] = selected
            if userinfo:
                item['userinfo'] = userinfo
            if update_interval:
                item['update_interval'] = update_interval
            self.index['items'].append(item)
            self.index['active'] = pid
            self._save_index()
            ok, err = self.reload_core()
            if not ok:
                # 完整回滚：移除损坏订阅并恢复原可用内核
                self.index['items'] = [x for x in self.index['items'] if x.get('id') != pid]
                self.index['active'] = old_active
                self._save_index()
                try:
                    dst.unlink(missing_ok=True)
                except OSError:
                    pass
                if old_active:
                    self.reload_core()
                return {'ok': False, 'error': err or '内核启动失败'}
            return {'ok': True, 'id': pid}

    def import_profile_url(self, url, name='', use_proxy=None):
        url = (url or '').strip()
        if not _valid_subscription_url(url):
            return {'ok': False, 'error': '请检查订阅链接的协议、主机和端口'}
        try:
            text, cd, ui, iv = self._download_sub(url, use_proxy=use_proxy)
        except ValueError as e:
            return {'ok': False, 'error': str(e)}
        except urllib.error.URLError as e:
            return {'ok': False, 'error': f'下载订阅失败: {e.reason}'}
        except Exception as e:
            return {'ok': False, 'error': f'下载订阅失败: {type(e).__name__}'}
        try:
            text, stats = _parse_profile_text(text)
        except ValueError as e:
            return {'ok': False, 'error': str(e)}
        if not name:
            name = _name_from_cd(cd)
        if not name:
            try:
                name = urllib.parse.urlparse(url).hostname or '订阅'
            except Exception:
                name = '订阅'
        return self._add_profile(name[:64], 'url', url, text, stats, userinfo=ui, update_interval=iv)

    def import_profile_path(self, path):
        try:
            p = Path(path)
            if p.stat().st_size > 8 * 1024 * 1024:
                return {'ok': False, 'error': '文件过大（超过 8MB）'}
            text, stats = _parse_profile_text(p.read_text(encoding='utf-8', errors='ignore'))
            return self._add_profile(p.stem[:64] or '本地配置', 'file', '', text, stats)
        except Exception as e:
            return {'ok': False, 'error': f'导入失败: {e}'}

    def update_profile(self, pid, use_proxy=None):
        with self._lock:
            item = dict(self._find(pid) or {})
        if not item:
            return {'ok': False, 'error': '订阅不存在'}
        if item.get('source') != 'url' or not item.get('url'):
            return {'ok': False, 'error': '本地文件订阅无法在线更新，请重新导入'}
        try:
            text, _cd, ui, iv = self._download_sub(item['url'], use_proxy=use_proxy)
        except ValueError as e:
            return {'ok': False, 'error': str(e)}
        except urllib.error.URLError as e:
            return {'ok': False, 'error': f'下载订阅失败: {e.reason}'}
        except Exception as e:
            return {'ok': False, 'error': f'下载订阅失败: {type(e).__name__}'}
        try:
            text, stats = _parse_profile_text(text)
        except ValueError as e:
            return {'ok': False, 'error': str(e)}
        with self._lock:
            cur = self._find(pid)
            if not cur:
                return {'ok': False, 'error': '订阅不存在'}
            if cur.get('url') != item['url'] or cur.get('source') != 'url':
                return {'ok': False, 'error': '订阅链接已变更，请重新更新'}
            target = paths.PROFILES_DIR / cur['file']
            old_text = target.read_text(encoding='utf-8', errors='ignore') if target.exists() else ''
            old_meta = dict(cur)
            target.write_text(text, encoding='utf-8')
            cur.update(stats)
            cur['updated_at'] = int(time.time())
            if ui:
                cur['userinfo'] = ui
            if iv:
                cur['update_interval'] = iv
            self._save_index()
            if self.index.get('active') == pid:
                ok, err = self.reload_core()
                if not ok:
                    target.write_text(old_text, encoding='utf-8')
                    cur.clear()
                    cur.update(old_meta)
                    self._save_index()
                    self.reload_core()
                    return {'ok': False, 'error': err or '内核启动失败'}
            return {'ok': True}

    def edit_profile(self, pid, name, url=''):
        name = (name or '').strip()[:64]
        url = (url or '').strip()
        if not name:
            return {'ok': False, 'error': '名称不能为空'}
        with self._lock:
            item = self._find(pid)
            if not item:
                return {'ok': False, 'error': '订阅不存在'}
            if url:
                if not _valid_subscription_url(url):
                    return {'ok': False, 'error': '请检查订阅链接的协议、主机和端口'}
                if item.get('url') != url:
                    item.pop('userinfo', None)
                    item.pop('update_interval', None)
                item['url'] = url
                item['source'] = 'url'
            item['name'] = name
            self._save_index()
        return {'ok': True}

    def select_profile(self, pid):
        with self._lock:
            item = self._find(pid)
            if not item:
                return {'ok': False, 'error': '订阅不存在'}
            old = self.index.get('active')
            self.index['active'] = pid
            self._save_index()
            ok, err = self.reload_core()
            if not ok:
                self.index['active'] = old
                self._save_index()
                if old:
                    self.reload_core()
                return {'ok': False, 'error': err or '内核启动失败'}
            return {'ok': True}

    def delete_profile(self, pid):
        with self._lock:
            item = self._find(pid)
            if not item:
                return {'ok': False, 'error': '订阅不存在'}
            self.index['items'] = [x for x in self.index['items'] if x.get('id') != pid]
            try:
                (paths.PROFILES_DIR / item['file']).unlink()
            except OSError:
                pass
            was_active = self.index.get('active') == pid
            if was_active:
                self.index['active'] = self.index['items'][0]['id'] if self.index['items'] else None
            self._save_index()
            if was_active:
                if self.index['active']:
                    ok, err = self.start_core()
                    if not ok:
                        return {'ok': False, 'error': err or '内核启动失败'}
                else:
                    self._want_core = False
                    self._stop_core_proc()
                    if self.settings.get('system_proxy'):
                        try:
                            sysproxy.disable(paths.SYSPROXY_BACKUP)
                        except Exception:
                            pass
                        self.settings['system_proxy'] = False
                        self._save_settings()
                    self._proxies_snap = {'groups': []}
                    self.proxies_raw = {}
                    self._stat = {'conn': 0, 'tcp': 0, 'udp': 0}
            return {'ok': True}

    def get_profiles(self):
        with self._lock:
            aid = self.index.get('active')
            out = []
            for it in self.index.get('items', []):
                out.append({
                    'id': it.get('id'), 'name': it.get('name'), 'source': it.get('source', 'file'),
                    'url': self._masked_source(it.get('url')), 'node_count': it.get('node_count', 0),
                    'provider_count': it.get('provider_count', 0),
                    'rule_count': it.get('rule_count', 0), 'updated_at': it.get('updated_at', 0),
                    'userinfo': it.get('userinfo'),
                    'active': it.get('id') == aid,
                })
        return {'profiles': out}

    def import_profile_file(self):
        if self._window is None:
            return {'ok': False, 'error': '窗口不可用'}
        try:
            import webview
            res = self._window.create_file_dialog(
                webview.FileDialog.OPEN,
                allow_multiple=False,
                file_types=('Clash 配置 (*.yaml;*.yml)', '所有文件 (*.*)'),
            )
        except Exception as e:
            return {'ok': False, 'error': f'打开文件对话框失败: {e}'}
        if not res:
            return {'canceled': True}
        path = res[0] if isinstance(res, (list, tuple)) else res
        return self.import_profile_path(path)

    def _try_import_cfw(self):
        """首次启动：自动导入 Clash for Windows 当前选中的本地订阅，免配置即可用。"""
        if self.index.get('items'):
            return
        try:
            home = Path(os.environ.get('USERPROFILE', ''))
            cfw = home / '.config' / 'clash'
            list_file = cfw / 'profiles' / 'list.yml'
            if not list_file.exists():
                return
            data = yaml.safe_load(list_file.read_text(encoding='utf-8', errors='ignore')) or {}
            files = data.get('files') or []
            if not files:
                return
            try:
                idx = int(data.get('index', 0) or 0)
            except Exception:
                idx = 0
            ent = files[idx] if 0 <= idx < len(files) else files[0]
            src = cfw / 'profiles' / str(ent.get('time') or '')
            if not src.exists() or src.suffix.lower() not in ('.yml', '.yaml'):
                return
            text, stats = _parse_profile_text(src.read_text(encoding='utf-8', errors='ignore'))
            name = str(ent.get('name') or src.stem)
            for suf in ('.yaml', '.yml'):
                if name.lower().endswith(suf):
                    name = name[:-len(suf)]
            selected = {}
            for s in (ent.get('selected') or []):
                g, n = s.get('name'), s.get('now')
                if g and n and g != 'GLOBAL':
                    selected[g] = n
            r = self._add_profile(name or '我的订阅', 'file', '', text, stats, selected=selected or None)
            if r.get('ok'):
                log.info('已从 Clash for Windows 导入现有订阅: %s', name)
        except Exception as e:
            log.warning('导入 CFW 订阅失败: %s', e)

    # ---------------- window control ----------------
    def win_minimize(self):
        try:
            if self._window is not None:
                self._window.minimize()
        except Exception:
            pass
        return {'ok': True}

    def win_maximize(self):
        try:
            if self._window is not None:
                import winframe
                if winframe.is_maximized(self._window):
                    self._window.restore()
                    return {'ok': True, 'maximized': False}
                self._window.maximize()
                return {'ok': True, 'maximized': True}
        except Exception:
            pass
        return {'ok': True}

    def win_close(self, force=False):
        try:
            if self._window is not None and not force and self.settings.get('close_to_tray', True):
                self.set_ui_visible(False)
                self._window.hide()
                return {'ok': True, 'hidden': True}
            if self._force_close is not None:
                self._force_close()
            if self._window is not None:
                self._window.destroy()
        except Exception as e:
            log.warning('关闭窗口失败: %s', e)
        return {'ok': True, 'hidden': False}

    @staticmethod
    def _masked_source(url):
        if not url:
            return ''
        try:
            u = urllib.parse.urlsplit(url)
            return u.scheme+'://'+(u.hostname or '')+'/'
        except ValueError:
            return ''

    def _check_global(self):
        if self.settings['mode']!='global':
            self._mode_warning=''
            return
        if tools.valid_exit(self.proxies_raw,self.proxies_raw.get('GLOBAL',{}).get('now')):
            self._mode_warning=''
            return
        self._mode_warning='全局出口不可用，请在节点页选择有效的代理'
        # Never claim global protection when a subscription restores DIRECT.
        self.settings['mode']='rule'
        try:
            if self.settings.get('bypass_apps'):
                if not self._build_runtime_config()[0]:
                    raise ValueError()
                self._api('PUT','/configs?force=true',{'path':str(paths.RUNTIME_CONFIG)},timeout=6)
                self._refresh_proxies()
            else:
                self._api('PATCH','/configs',{'mode':'rule'})
            self._save_settings()
            self._mode_warning='全局出口不可用，已恢复规则模式，请重新选择代理'
        except Exception:
            self.settings['mode']='global'
            self._mode_warning='全局出口异常，未能恢复规则模式，请检查连接'

    def _check_network(self, now):
        # Called by the existing sampler. A conflict never takes ownership of routes.
        resumed = self._last_loop and now-self._last_loop>18
        self._last_loop=now
        # Preserve wake events across route confirmation, cooldown and retries.
        if resumed and self._relay_active:
            self._relay_restart_pending = True
        try:
            snap=tun_service.route_snapshot()
        except OSError as e:
            self._network_warning=str(e)
            self._pending_route=None
            return
        if not self._route_snapshot and (not self._relay_if or snap[0]==self._relay_if):
            self._route_snapshot=snap
        if not resumed and not self._relay_restart_pending and snap==self._route_snapshot and not self._network_warning:
            return
        if self._pending_route!=snap:
            self._pending_route=snap
            self._network_warning='正在确认出口网卡，请稍候'
            return
        if now<self._recover_after:
            return
        self._recover_after=now+30
        old=self._relay_if
        if old:
            if self._relay_active and snap[0] != old:
                self._relay_restart_pending = True
            self._relay_if=snap[0]
        try:
            if not self._build_runtime_config()[0]:
                raise ValueError()
            self._api('PUT','/configs?force=true',{'path':str(paths.RUNTIME_CONFIG)},timeout=6)
        except Exception:
            self._relay_if=old
            self._network_warning='出口更新失败，保留原连接，稍后重试'
            try:
                self._build_runtime_config()
            except Exception:
                pass
            return
        if self._relay_restart_pending and self._relay_active and self._proc is not None and self._proc.poll() is None:
            try:
                tun_service.stop()
                # Keep the first deadline across retries. Traffic can bypass TUN until start succeeds.
                if not self._relay_recovery_until:
                    self._relay_recovery_until = now + 90
                apps = self.settings.get('bypass_apps', [])
                if apps:
                    tun_service.start(self.settings['mixed_port'], self._proc.pid, apps)
                else:
                    tun_service.start(self.settings['mixed_port'], self._proc.pid)
            except OSError as e:
                self._network_warning = f'TUN 服务重载失败：{e}'
                if self._relay_recovery_until:
                    self._recover_after = now + 10
                return
        self._relay_recovery_until = 0.0
        self._relay_restart_pending = False
        self._route_snapshot=snap
        self._pending_route=None
        self._network_warning=''
        self._refresh_proxies()
        self._check_global()

    def _read_quota(self,node,pid):
        # Legacy, unbound counters may only be used when the name is unambiguous.
        with self._lock:
            records=list(self.index['items'])
            key=(pid,node,tuple((i.get('id'),i.get('updated_at')) for i in records))
            if key==self._quota_key and time.monotonic()<self._quota_until:
                return self._quota_cache
        same = key == self._quota_key
        unique = self._quota_unique if same else True
        for i in (() if same else records):
            if i['id']==pid:
                continue
            try:
                if i.get('provider_count'):
                    unique=False
                    break
                data=yaml.safe_load((paths.PROFILES_DIR/i['file']).read_text('utf8'))
                if any(x.get('name')==node for k in ('proxies','proxy-groups') for x in data.get(k) or []):
                    unique=False
                    break
            except Exception:
                unique=False
                break
        result=_node_quota(node,pid,unique)
        with self._lock:
            self._quota_unique = unique
            self._quota_key,self._quota_cache=key,result
            self._quota_until=time.monotonic()+15
        return result

    def bypass_options(self):
        return dict(ok=True, presets=tools.PRESETS, selected=self.settings.get('bypass_apps',[]))

    def set_bypass(self,names):
        try:
            apps=tools.app_list(names)
        except ValueError as e:
            return dict(ok=False,error=str(e))
        with self._lock:
            old=self.settings['bypass_apps']
            if old==apps:
                return dict(ok=True)
            if self._relay_active and apps and tun_service.versions()[0]<3:
                return dict(ok=False,error='请先在设置中升级 TUN 服务')
            running=self.core_alive
            apply=self.start_core if self._relay_active else self.reload_core
            self.settings['bypass_apps']=apps
            try:
                if running and not apply()[0]:
                    raise ValueError()
                self._save_settings()
                return dict(ok=True)
            except Exception:
                self.settings['bypass_apps']=old
                if running and not apply()[0]:
                    return dict(ok=False,error='恢复连接失败，请检查内核与 TUN 状态')
                return dict(ok=False,error='未能应用，已恢复原名单')

    def query_route(self,host):
        return tools.lookup(host,self.settings['mode'],self.get_rules()['rules'],self.get_connections()['connections'])

    def check_network(self,online=False):
        result={}
        try:
            name,_,v6=tun_service.route_snapshot()
            result['物理出口']=name
            result['IPv6 默认路由']='可用' if v6 else '无'
        except OSError as e:
            result['物理出口']=str(e)
        result['系统代理']='由本程序接管' if self.system_proxy_active() else '未接管'
        result['TUN']=self._network_warning or ('使用服务' if self._relay_active else
                         '管理员模式' if self.settings['tun_mode'] and self.core_alive else '未启用')
        result['代理内核']='运行中' if self.core_alive else '未运行'
        if self.core_alive:
            state = self.get_state()
            node = state.get('current_node') or {}
            result['当前出口'] = '直连' if state['mode']=='direct' else node.get('name','未选择')
            if state['mode']!='direct':
                delay = node.get('delay')
                result['最近测速'] = f'{delay} ms' if delay else '暂无记录'
        if online is True and self.core_alive:
            urls={'国内站点':'https://www.baidu.com/','Google':'https://www.gstatic.com/generate_204',
                  'YouTube':'https://www.youtube.com/','ChatGPT':'https://chatgpt.com/'}
            def resolve():
                try:
                    socket.getaddrinfo('www.baidu.com',443)
                    return '解析成功'
                except OSError:
                    return '解析失败'
            port=self.settings['mixed_port']
            with ThreadPoolExecutor(max_workers=5) as pool:
                jobs={k:pool.submit(tools.network_probe,url,port) for k,url in urls.items()}
                jobs['系统 DNS']=pool.submit(resolve)
                for k,job in jobs.items():
                    result[k]=job.result()
        return dict(ok=True,results=result)

    def _choose_file(self,kind,restore):
        import webview
        suffix='clb' if kind=='backup' else 'txt'
        response=self._window.create_file_dialog(
            webview.FileDialog.OPEN if restore else webview.FileDialog.SAVE,
            allow_multiple=False,save_filename='' if restore else time.strftime('ClashLite-%Y%m%d-%H%M%S.')+suffix,
            file_types=(f'Clash Lite (*.{suffix})',))
        if not response:
            return None
        p=Path(response[0] if isinstance(response,(list,tuple)) else response)
        if p.suffix.lower()!='.'+suffix:
            raise ValueError('文件扩展名不正确')
        return p

    def export_diagnostics(self):
        try:
            dest=self._choose_file('logs',False)
            if not dest:
                return dict(canceled=True)
            content='Clash Lite '+paths.APP_VERSION+'\n'+tools.safe_log(self.get_logs()['lines'])
            tools.save_new(dest,content.encode('utf8'))
            return dict(ok=True)
        except Exception:
            return dict(ok=False,error='请另选一个新的文本文件')

    def manage_backup(self,action,password):
        if action not in ('backup','restore') or not isinstance(password,str) or not 10<=len(password)<=256:
            return dict(ok=False,error='密码长度需为 10 至 256 位')
        try:
            path=self._choose_file('backup',action=='restore')
            if not path:
                return dict(canceled=True)
            if action=='backup':
                with self._lock:
                    items=[]
                    total=0
                    for i in self.index['items']:
                        p=(paths.PROFILES_DIR/i['file']).resolve()
                        if p.parent!=paths.PROFILES_DIR.resolve():
                            raise ValueError()
                        total+=p.stat().st_size
                        if total>tools.LIMIT or len(items)>=100:
                            raise ValueError()
                        items.append(dict(name=i['name'],url=i.get('url',''),text=p.read_text('utf8')))
                    doc=dict(items=items,rules=self.settings['custom_rules'],apps=self.settings['bypass_apps'])
                tools.save_new(path,tools.archive(password,data=doc))
                return dict(ok=True,count=len(items))
            with path.open('rb') as f:
                doc=tools.archive(password,blob=f.read(tools.LIMIT+52))
            return self._restore_items(doc)
        except FileExistsError:
            return dict(ok=False,error='已有同名文件，请另存')
        except Exception:
            return dict(ok=False,error='操作失败，请检查密码、文件完整性及权限（上限 16 MB / 100 个订阅）')

    def _restore_items(self,doc):
        rows=doc['items']
        if not isinstance(rows,list) or len(rows)>100:
            raise ValueError()
        rules=_clean_custom_rules(doc['rules'])
        apps=tools.app_list(doc.get('apps',[]))
        prepared=[]
        for row in rows:
            text,stats=_parse_profile_text(row['text'])
            url=row['url']
            if not isinstance(url,str) or (url and not _valid_subscription_url(url)):
                raise ValueError()
            pid=uuid.uuid4().hex[:12]
            item=dict(id=pid,name=str(row['name'])[:56]+' · 恢复',file=pid+'.yaml',url=url,
                      source='url' if url else 'file',updated_at=int(time.time()),**stats)
            prepared.append((item,text))
        with self._lock:
            old=len(self.index['items'])
            created=[]
            try:
                for i,text in prepared:
                    path=paths.PROFILES_DIR/i['file']
                    with path.open('x',encoding='utf8') as f:
                        created.append(path)
                        f.write(text)
                    self.index['items'].append(i)
                self._save_index()
            except Exception:
                del self.index['items'][old:]
                for p in created:
                    p.unlink(missing_ok=True)
                raise
        return dict(ok=True,count=len(rows),rules=rules,apps=apps)
