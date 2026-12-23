"""Clash Lite Windows 后端：内核进程管理、mihomo REST 客户端、订阅管理、系统代理。
所有供前端调用的方法统一返回可 JSON 序列化的 dict。"""
import base64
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

log = logging.getLogger('clashlite')

DEFAULT_SETTINGS = {
    'mixed_port': 7897,
    'controller_port': 9097,
    'secret': '',
    'mode': 'rule',
    'allow_lan': False,
    'auto_start': False,
    'close_to_tray': True,
    'start_hidden': False,
    'auto_update': True,
    'simple_rules': False,
    'system_proxy': False,
}
ALLOWED_SETTINGS = {'allow_lan', 'auto_start', 'close_to_tray', 'start_hidden', 'auto_update', 'simple_rules'}
MODES = ('rule', 'global', 'direct')
GROUP_TYPES = ('Selector', 'URLTest', 'Fallback', 'LoadBalance', 'Relay', 'Compatible', 'Pass')
DELAY_URL = 'http://www.gstatic.com/generate_204'
AUTO_UPDATE_INTERVAL = 24 * 3600

_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OPENER_NR = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


def _open_direct(req, timeout=10.0):
    return _OPENER.open(req, timeout=timeout)


def _last_delay(proxy_obj):
    hist = proxy_obj.get('history') if isinstance(proxy_obj, dict) else None
    if not hist:
        return None
    last = hist[-1] or {}
    d = last.get('delay')
    return int(d) if d is not None else None


def _port_free(port):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(('127.0.0.1', port))
        return True
    except OSError:
        return False
    finally:
        s.close()


def _parse_profile_text(text):
    """解析 Clash 订阅文本（兼容 base64 编码的订阅），返回 (yaml_text, stats)。"""
    raw = text or ''
    cfg = None
    try:
        cfg = yaml.safe_load(raw)
    except Exception:
        cfg = None
    if not (isinstance(cfg, dict) and (cfg.get('proxies') or cfg.get('proxy-providers'))):
        try:
            b64 = re.sub(r'\s+', '', raw)
            b64 += '=' * (-len(b64) % 4)
            decoded = base64.b64decode(b64).decode('utf-8', 'ignore')
            cfg2 = yaml.safe_load(decoded)
            if isinstance(cfg2, dict) and (cfg2.get('proxies') or cfg2.get('proxy-providers')):
                cfg = cfg2
                raw = decoded
        except Exception:
            pass
    if not (isinstance(cfg, dict) and (cfg.get('proxies') or cfg.get('proxy-providers'))):
        raise ValueError('不是有效的 Clash 订阅（未找到 proxies 配置）')
    proxies = cfg.get('proxies') or []
    groups = [g.get('name') for g in (cfg.get('proxy-groups') or []) if isinstance(g, dict) and g.get('name')]
    rules = cfg.get('rules') or []
    stats = {
        'node_count': len(proxies),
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
    """极简规则：内网地址与国内流量直连，其余沿用订阅原 MATCH 的去向（通常为代理组）。"""
    target = ''
    for r in (base.get('rules') or []):
        parts = [x.strip() for x in str(r).split(',')]
        if len(parts) >= 2 and parts[0].upper() == 'MATCH':
            target = parts[1]
    if not target:
        for g in (base.get('proxy-groups') or []):
            if isinstance(g, dict) and g.get('name'):
                target = str(g['name'])
                break
    if not target:
        target = 'DIRECT'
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


class Backend:
    def __init__(self):
        self._window = None
        self._force_close = None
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
        self._last_totals = None
        self._last_tick = None
        self._stop = threading.Event()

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
        port = int(self.settings['controller_port'])
        url = f'http://127.0.0.1:{port}{path}'
        data = json.dumps(body).encode('utf-8') if body is not None else None
        headers = {'Authorization': 'Bearer ' + self.settings['secret']}
        if data is not None:
            headers['Content-Type'] = 'application/json'
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        with _open_direct(req, timeout) as r:
            raw = r.read()
        return json.loads(raw.decode('utf-8')) if raw else {}

    def _refresh_proxies(self):
        try:
            raw = self._api('GET', '/proxies', timeout=2.0)
        except Exception:
            return
        proxies = raw.get('proxies') or {}
        self.proxies_raw = proxies
        groups = []
        for name, p in proxies.items():
            if name == 'GLOBAL' or not isinstance(p, dict):
                continue
            if 'all' not in p:
                continue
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
            groups.append({
                'name': name,
                'type': p.get('type', ''),
                'selectable': p.get('type') == 'Selector',
                'now': p.get('now'),
                'items': items,
            })
        self._proxies_snap = {'groups': groups}

    # ---------------- core lifecycle ----------------
    def _ensure_geodata(self):
        rt = paths.RUNTIME_DIR
        if (rt / 'geoip.metadb').exists() or (rt / 'Country.mmdb').exists():
            return
        home = Path(os.environ.get('USERPROFILE', ''))
        for cand in (home / '.config' / 'clash' / 'Country.mmdb', paths.DATA_DIR / 'Country.mmdb'):
            try:
                if cand.exists():
                    shutil.copy2(cand, rt / 'Country.mmdb')
                    log.info('已复制离线 GeoIP 数据库: %s', cand)
                    return
            except OSError as e:
                log.warning('复制 GeoIP 失败: %s', e)

    def _build_runtime_config(self):
        item = self._active_item()
        if not item:
            return False, '尚未导入订阅'
        src = paths.PROFILES_DIR / str(item.get('file', ''))
        if not src.exists():
            return False, '订阅文件丢失，请重新导入'
        try:
            base = yaml.safe_load(src.read_text(encoding='utf-8', errors='ignore')) or {}
        except Exception as e:
            return False, f'订阅文件解析失败: {e}'
        if not isinstance(base, dict) or not (base.get('proxies') or base.get('proxy-providers')):
            return False, '订阅内容不是有效的 Clash 配置（缺少 proxies）'
        cfg = dict(base)
        for k in ('port', 'socks-port', 'redir-port', 'tproxy-port', 'listener', 'listeners',
                  'external-controller-tls', 'external-ui', 'external-ui-url', 'external-ui-name',
                  'tun', 'mixed-port'):
            cfg.pop(k, None)
        cfg['mixed-port'] = int(self.settings['mixed_port'])
        cfg['allow-lan'] = bool(self.settings['allow_lan'])
        cfg['bind-address'] = '*' if self.settings['allow_lan'] else '127.0.0.1'
        cfg['mode'] = self.settings['mode']
        cfg['log-level'] = 'info'
        cfg['external-controller'] = f"127.0.0.1:{int(self.settings['controller_port'])}"
        cfg['secret'] = self.settings['secret']
        prof = cfg.get('profile') if isinstance(cfg.get('profile'), dict) else {}
        prof.update({'store-selected': True, 'store-fake-ip': True})
        cfg['profile'] = prof
        cfg['tun'] = {'enable': False}
        cfg['geodata-mode'] = False
        cfg['geo-auto-update'] = False
        cfg['find-process-mode'] = 'off'
        if self.settings.get('simple_rules'):
            cfg['rules'] = _build_simple_rules(base)
            cfg.pop('rule-providers', None)
            cfg.pop('sub-rules', None)
        paths.RUNTIME_CONFIG.write_text(yaml.safe_dump(cfg, allow_unicode=True, sort_keys=False), encoding='utf-8')
        return True, ''

    def _tail_core_log(self, n=400):
        try:
            p = paths.LOGS_DIR / 'core.log'
            raw = p.read_bytes()[-n:]
            lines = [l for l in raw.decode('utf-8', 'ignore').replace('\r', '').split('\n') if l.strip()]
            return lines[-1].strip() if lines else ''
        except Exception:
            return ''

    def _stop_core_proc(self):
        p = self._proc
        self._proc = None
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

    def start_core(self):
        with self._lock:
            self._stop_core_proc()
            self._want_core = False
            if not paths.CORE_EXE.exists():
                return False, '缺少内核文件 mihomo.exe'
            ok, err = self._build_runtime_config()
            if not ok:
                return False, err
            self._ensure_geodata()
            core_log_path = paths.LOGS_DIR / 'core.log'
            try:
                if core_log_path.exists() and core_log_path.stat().st_size > 5 * 1024 * 1024:
                    bak = paths.LOGS_DIR / 'core.log.1'
                    bak.unlink(missing_ok=True)
                    core_log_path.replace(bak)
            except OSError:
                pass
            try:
                core_log = open(core_log_path, 'ab')
            except OSError:
                core_log = subprocess.DEVNULL
            creation = 0x08000000 if os.name == 'nt' else 0  # CREATE_NO_WINDOW
            try:
                self._proc = subprocess.Popen(
                    [str(paths.CORE_EXE), '-d', str(paths.RUNTIME_DIR), '-f', str(paths.RUNTIME_CONFIG)],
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
                return False, '内核启动失败' + (f'：{tail}' if tail else '')
            self.core_alive = True
            self._want_core = True
            self._last_totals = None
            self._last_tick = None
            self._refresh_proxies()
            item = self._active_item()
            if item:
                self._apply_selected(item)
            log.info('内核已启动，版本 %s，混合端口 %s', self.core_version, self.settings['mixed_port'])
            return True, ''

    def restart_core(self):
        with self._lock:
            was_sys = bool(self.settings.get('system_proxy'))
            ok, err = self.start_core()
            if not ok:
                if was_sys:
                    try:
                        sysproxy.disable(paths.SYSPROXY_BACKUP)
                    except Exception:
                        pass
                    self.settings['system_proxy'] = False
                    self._save_settings()
                return {'ok': False, 'error': err}
            if was_sys:
                try:
                    sysproxy.enable('127.0.0.1', int(self.settings['mixed_port']), paths.SYSPROXY_BACKUP)
                except Exception as e:
                    log.warning('系统代理重新应用失败: %s', e)
            return {'ok': True}

    # ---------------- sampler / watchdog ----------------
    def _push_point(self, up, down):
        with self._lock:
            self._pts.append([up, down])

    def _tick(self):
        p = self._proc
        want = self._want_core
        if want and p is not None and p.poll() is not None:
            rc = p.returncode
            log.warning('内核异常退出 (code=%s)，稍后自动重启', rc)
            self.core_alive = False
            time.sleep(1.5)
            with self._lock:
                if not self._want_core:
                    return
                ok, err = self.start_core()
                if not ok:
                    log.error('内核自动重启失败: %s', err)
            return
        running = bool(want and p is not None and p.poll() is None and self.core_alive)
        if not running:
            if not (want and p is not None and p.poll() is None):
                self.core_alive = False
                self.traffic.update({'up_rate': 0, 'down_rate': 0})
                self._push_point(0, 0)
                self._stat = {'conn': 0, 'tcp': 0, 'udp': 0}
                self._last_totals = None
            return
        try:
            c = self._api('GET', '/connections', timeout=1.2)
        except Exception:
            self._push_point(0, 0)
            self.traffic.update({'up_rate': 0, 'down_rate': 0})
            return
        now_t = time.time()
        down = int(c.get('downloadTotal') or 0)
        up = int(c.get('uploadTotal') or 0)
        conns = c.get('connections') or []
        tcp = sum(1 for x in conns if (x.get('metadata') or {}).get('network') == 'tcp')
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
        self._push_point(int(round(ur)), int(round(dr)))
        self._refresh_proxies()

    def _sampler_loop(self):
        while not self._stop.is_set():
            t0 = time.time()
            try:
                self._tick()
            except Exception as e:
                log.debug('sampler 异常: %s', e)
            self._stop.wait(max(0.2, 1.0 - (time.time() - t0)))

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
                if time.time() - float(item.get('updated_at') or 0) < AUTO_UPDATE_INTERVAL:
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
                sysproxy.backup_restore(paths.SYSPROXY_BACKUP)
                log.info('已恢复上次残留的系统代理设置')
            except Exception as e:
                log.warning('恢复系统代理失败: %s', e)
        if self.settings.get('system_proxy'):
            self.settings['system_proxy'] = False
            self._save_settings()
        self._try_import_cfw()
        item = self._active_item()
        if item:
            ok, err = self.start_core()
            if not ok:
                log.error('启动时内核启动失败: %s', err)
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
        st = self.settings
        snap = self._proxies_snap or {'groups': []}
        groups = snap.get('groups') or []
        cur = None
        grp = next((g for g in groups if g.get('selectable')), groups[0] if groups else None)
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
                'node_count': item.get('node_count', 0), 'rule_count': item.get('rule_count', 0),
                'group_count': item.get('group_count', 0), 'groups': item.get('groups', []),
                'updated_at': item.get('updated_at', 0),
            }
        running = bool(self.core_alive and self._proc is not None and self._proc.poll() is None)
        tr = self.traffic
        with self._lock:
            pts = list(self._pts)
        return {
            'core_running': running,
            'core_version': self.core_version if running else '',
            'mode': st.get('mode', 'rule'),
            'system_proxy': bool(st.get('system_proxy')),
            'mixed_port': int(st.get('mixed_port', 7897)),
            'profile': profile,
            'current_node': cur,
            'traffic': {
                'up': tr.get('up', 0), 'down': tr.get('down', 0),
                'up_rate': tr.get('up_rate', 0), 'down_rate': tr.get('down_rate', 0),
                'points': pts,
            },
            'conn_count': self._stat.get('conn', 0),
            'tcp': self._stat.get('tcp', 0),
            'udp': self._stat.get('udp', 0),
            'settings': {
                'allow_lan': bool(st.get('allow_lan')),
                'auto_start': bool(st.get('auto_start')),
                'close_to_tray': bool(st.get('close_to_tray')),
                'start_hidden': bool(st.get('start_hidden')),
                'auto_update': bool(st.get('auto_update')),
                'simple_rules': bool(st.get('simple_rules')),
                'data_dir': str(paths.DATA_DIR),
            },
        }

    def get_proxies(self):
        if not (self._proxies_snap or {}).get('groups'):
            if self.core_alive:
                self._refresh_proxies()
        snap = self._proxies_snap or {'groups': []}
        # 去掉内部字段 leaf
        groups = []
        for g in snap.get('groups', []):
            groups.append({
                'name': g['name'], 'type': g['type'], 'selectable': g['selectable'], 'now': g.get('now'),
                'items': [{'name': i['name'], 'type': i.get('type', ''), 'delay': i.get('delay'), 'selected': i.get('selected', False)} for i in g.get('items', [])],
            })
        return {'groups': groups}

    def select_proxy(self, group, name):
        try:
            if not self.core_alive:
                return {'ok': False, 'error': '内核未运行'}
            snap = self._proxies_snap or {'groups': []}
            grp = next((g for g in snap.get('groups', []) if g['name'] == group), None)
            if not grp:
                return {'ok': False, 'error': '分组不存在'}
            if not grp.get('selectable'):
                return {'ok': False, 'error': '该分组为自动选择，无法手动切换'}
            if not any(i['name'] == name for i in grp.get('items', [])):
                return {'ok': False, 'error': '节点不在该分组中'}
            self._api('PUT', '/proxies/' + urllib.parse.quote(group, safe=''), {'name': name})
            self._refresh_proxies()
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': f'切换失败: {e}'}

    def _test_one(self, name):
        try:
            q = urllib.parse.urlencode({'timeout': 3000, 'url': DELAY_URL})
            r = self._api('GET', f'/proxies/{urllib.parse.quote(name, safe="")}/delay?{q}', timeout=4.5)
            d = r.get('delay')
            return int(d) if d else 0
        except Exception:
            return 0

    def test_delay(self, group_name):
        try:
            if not self.core_alive:
                return {'ok': False, 'error': '内核未运行'}
            snap = self._proxies_snap or {'groups': []}
            grp = next((g for g in snap.get('groups', []) if g['name'] == group_name), None)
            if not grp:
                return {'ok': False, 'error': '分组不存在'}
            names = [i['name'] for i in grp.get('items', []) if i.get('leaf')]
            if not names:
                return {'ok': False, 'error': '没有可测速的节点'}
            delays = {}
            with ThreadPoolExecutor(max_workers=8) as ex:
                futs = {ex.submit(self._test_one, n): n for n in names}
                for f in as_completed(futs):
                    n = futs[f]
                    try:
                        delays[n] = f.result()
                    except Exception:
                        delays[n] = 0
            self._refresh_proxies()
            return {'ok': True, 'delays': delays}
        except Exception as e:
            return {'ok': False, 'error': f'测速失败: {e}'}

    def set_mode(self, mode):
        if mode not in MODES:
            return {'ok': False, 'error': '无效的模式'}
        try:
            if not self.core_alive:
                return {'ok': False, 'error': '内核未运行'}
            self._api('PATCH', '/configs', {'mode': mode})
            self.settings['mode'] = mode
            self._save_settings()
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': f'切换模式失败: {e}'}

    # ---------------- connections / rules ----------------
    def get_connections(self):
        if not self.core_alive:
            return {'connections': [], 'downloadTotal': 0, 'uploadTotal': 0}
        try:
            c = self._api('GET', '/connections', timeout=1.5)
            return {
                'connections': c.get('connections') or [],
                'downloadTotal': int(c.get('downloadTotal') or 0),
                'uploadTotal': int(c.get('uploadTotal') or 0),
            }
        except Exception:
            return {'connections': [], 'downloadTotal': 0, 'uploadTotal': 0}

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

    # ---------------- system proxy / settings ----------------
    def set_system_proxy(self, on):
        with self._lock:
            on = bool(on)
            try:
                if on:
                    if not (self.core_alive and self._proc is not None and self._proc.poll() is None):
                        return {'ok': False, 'error': '内核未运行，无法开启系统代理'}
                    sysproxy.enable('127.0.0.1', int(self.settings['mixed_port']), paths.SYSPROXY_BACKUP)
                    self.settings['system_proxy'] = True
                else:
                    sysproxy.disable(paths.SYSPROXY_BACKUP)
                    self.settings['system_proxy'] = False
                self._save_settings()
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
            if port != old and not _port_free(port):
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

    def set_setting(self, key, value):
        if key not in ALLOWED_SETTINGS:
            return {'ok': False, 'error': '未知设置项'}
        value = bool(value)
        with self._lock:
            if key == 'auto_start':
                if not sysproxy.set_autostart(value, self._autostart_command()):
                    return {'ok': False, 'error': '写入开机启动项失败'}
            self.settings[key] = value
            self._save_settings()
            if key in ('allow_lan', 'simple_rules') and self._active_item():
                r = self.restart_core()
                if not r.get('ok'):
                    return r
            return {'ok': True}

    def open_data_dir(self):
        try:
            os.startfile(str(paths.DATA_DIR))
            return {'ok': True}
        except Exception as e:
            return {'ok': False, 'error': str(e)}

    # ---------------- profiles ----------------
    def _download_sub(self, url):
        cur = url
        hops = 0
        while True:
            req = urllib.request.Request(cur, headers={'User-Agent': 'clash.meta (clash-lite/0.1)', 'Accept': '*/*'})
            try:
                r = _OPENER_NR.open(req, timeout=20)
            except urllib.error.HTTPError as e:
                if e.code in (301, 302, 303, 307, 308):
                    loc = e.headers.get('Location')
                    e.close()
                    if loc and hops < 4:
                        cur = urllib.parse.urljoin(cur, loc)
                        hops += 1
                        continue
                    raise ValueError('重定向过多')
                raise
            with r:
                raw = r.read(8 * 1024 * 1024 + 1)
                cd = r.headers.get('Content-Disposition', '') or ''
            if len(raw) > 8 * 1024 * 1024:
                raise ValueError('订阅内容超过 8MB 上限')
            return raw.decode('utf-8', 'ignore'), cd

    def _add_profile(self, name, source, url, text, stats, selected=None):
        with self._lock:
            pid = uuid.uuid4().hex[:8]
            fname = f'{pid}.yaml'
            (paths.PROFILES_DIR / fname).write_text(text, encoding='utf-8')
            item = {'id': pid, 'name': name, 'source': source, 'url': url or '', 'file': fname,
                    'updated_at': int(time.time()), **stats}
            if selected:
                item['selected'] = selected
            self.index['items'].append(item)
            self.index['active'] = pid
            self._save_index()
            ok, err = self.start_core()
            if not ok:
                return {'ok': False, 'error': err or '内核启动失败'}
            return {'ok': True, 'id': pid}

    def import_profile_url(self, url, name=''):
        url = (url or '').strip()
        if not re.match(r'^https?://', url, re.I):
            return {'ok': False, 'error': '订阅链接需以 http:// 或 https:// 开头'}
        try:
            text, cd = self._download_sub(url)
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
        return self._add_profile(name[:64], 'url', url, text, stats)

    def import_profile_path(self, path):
        try:
            p = Path(path)
            if p.stat().st_size > 8 * 1024 * 1024:
                return {'ok': False, 'error': '文件过大（超过 8MB）'}
            text, stats = _parse_profile_text(p.read_text(encoding='utf-8', errors='ignore'))
            return self._add_profile(p.stem[:64] or '本地配置', 'file', '', text, stats)
        except Exception as e:
            return {'ok': False, 'error': f'导入失败: {e}'}

    def update_profile(self, pid):
        item = self._find(pid)
        if not item:
            return {'ok': False, 'error': '订阅不存在'}
        if item.get('source') != 'url' or not item.get('url'):
            return {'ok': False, 'error': '本地文件订阅无法在线更新，请重新导入'}
        try:
            text, _cd = self._download_sub(item['url'])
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
            (paths.PROFILES_DIR / cur['file']).write_text(text, encoding='utf-8')
            cur.update(stats)
            cur['updated_at'] = int(time.time())
            self._save_index()
            if self.index.get('active') == pid:
                ok, err = self.start_core()
                if not ok:
                    return {'ok': False, 'error': err or '内核启动失败'}
            return {'ok': True}

    def select_profile(self, pid):
        with self._lock:
            item = self._find(pid)
            if not item:
                return {'ok': False, 'error': '订阅不存在'}
            old = self.index.get('active')
            self.index['active'] = pid
            self._save_index()
            ok, err = self.start_core()
            if not ok:
                self.index['active'] = old
                self._save_index()
                return {'ok': False, 'error': err or '内核启动失败'}
            if self.settings.get('system_proxy'):
                try:
                    sysproxy.enable('127.0.0.1', int(self.settings['mixed_port']), paths.SYSPROXY_BACKUP)
                except Exception:
                    pass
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
        aid = self.index.get('active')
        out = []
        for it in self.index.get('items', []):
            out.append({
                'id': it.get('id'), 'name': it.get('name'), 'source': it.get('source', 'file'),
                'url': it.get('url', ''), 'node_count': it.get('node_count', 0),
                'rule_count': it.get('rule_count', 0), 'updated_at': it.get('updated_at', 0),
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
                self._window.hide()
                return {'ok': True, 'hidden': True}
            if self._force_close is not None:
                self._force_close()
            if self._window is not None:
                self._window.destroy()
        except Exception as e:
            log.warning('关闭窗口失败: %s', e)
        return {'ok': True, 'hidden': False}
