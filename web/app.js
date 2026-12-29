/* Clash Lite · shared UI (Windows WebView2 shell + Android WebView shell) */
'use strict';

const Q = new URLSearchParams(location.search.slice(1) + '&' + location.hash.slice(1));
const PLAT = Q.get('plat') || (window.pywebview ? 'win' : (window.AndroidBridge ? 'android' : 'mock'));
const IS_AND = PLAT === 'android';

/* ================= icons ================= */
const I = {
  logo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2.5 4.5 13.5h6l-1.5 8 9-11h-6z"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10.6 12 3.6l8.5 7"/><path d="M5.8 9.4V20h12.4V9.4"/><path d="M10 20v-5.4h4V20"/></svg>',
  nodes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2"/><path d="M12 3.4c2.7 2.4 4.1 5.3 4.1 8.6s-1.4 6.2-4.1 8.6c-2.7-2.4-4.1-5.3-4.1-8.6s1.4-6.2 4.1-8.6z"/></svg>',
  sub: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.6 14.4l4.8-4.8"/><path d="M11 6.9 12.7 5.2a4 4 0 0 1 5.6 5.6L16.6 12.5"/><path d="M13 17.1l-1.7 1.7a4 4 0 0 1-5.6-5.6l1.7-1.7"/></svg>',
  conn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 12h4l2.5-6.2 5.2 12.4 2.7-6.2h4"/></svg>',
  rules: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.3 19 5.8v5.7c0 4.7-3 7.9-7 9-4-1.1-7-4.3-7-9V5.8z"/><path d="m8.8 12 2.3 2.3 4.3-4.5"/></svg>',
  logs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6h14M5 11h14M5 16h9"/><circle cx="18" cy="17" r="2.2"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5h9.5"/><circle cx="16.8" cy="7.5" r="2.1"/><path d="M20 16.5h-9.5"/><circle cx="7.2" cy="16.5" r="2.1"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.4"/><path d="m15.8 15.8 4.4 4.4"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5A8 8 0 0 0 5.6 7L4 8.6"/><path d="M4 4v4.6h4.6"/><path d="M4 12.5A8 8 0 0 0 18.4 17l1.6-1.6"/><path d="M20 20v-4.6h-4.6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.6 4.4 4.4L19 7.4"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5.5 5.5l13 13M18.5 5.5l-13 13"/></svg>',
  min: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14"/></svg>',
  max: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="5.5" y="5.5" width="13" height="13" rx="2"/></svg>'
};

/* ================= helpers ================= */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const REGION_ZH = [
  ['香港', 'HK'], ['台湾', 'TW'], ['臺灣', 'TW'], ['日本', 'JP'], ['东京', 'JP'], ['大阪', 'JP'],
  ['新加坡', 'SG'], ['狮城', 'SG'], ['美国', 'US'], ['洛杉矶', 'US'], ['圣何塞', 'US'], ['西雅图', 'US'], ['纽约', 'US'],
  ['韩国', 'KR'], ['首尔', 'KR'], ['英国', 'UK'], ['伦敦', 'UK'], ['德国', 'DE'], ['法兰克福', 'DE'],
  ['法国', 'FR'], ['巴黎', 'FR'], ['加拿大', 'CA'], ['多伦多', 'CA'], ['温哥华', 'CA'],
  ['澳大利亚', 'AU'], ['澳洲', 'AU'], ['悉尼', 'AU'], ['荷兰', 'NL'], ['阿姆斯特丹', 'NL'],
  ['俄罗斯', 'RU'], ['莫斯科', 'RU'], ['印度', 'IN'], ['土耳其', 'TR'], ['巴西', 'BR'],
  ['阿根廷', 'AR'], ['越南', 'VN'], ['泰国', 'TH'], ['菲律宾', 'PH'], ['马来西亚', 'MY'],
  ['爱尔兰', 'IE'], ['瑞士', 'CH'], ['瑞典', 'SE'], ['芬兰', 'FI'], ['波兰', 'PL'],
  ['意大利', 'IT'], ['西班牙', 'ES'], ['爱沙尼亚', 'EE'], ['澳门', 'MO'], ['澳門', 'MO']
];
const REGION_EN = {
  japan: 'JP', hongkong: 'HK', singapore: 'SG', unitedstates: 'US', america: 'US', australia: 'AU',
  germany: 'DE', estonia: 'EE', taiwan: 'TW', korea: 'KR', unitedkingdom: 'UK', britain: 'UK',
  france: 'FR', canada: 'CA', netherlands: 'NL', russia: 'RU', india: 'IN', philippines: 'PH',
  thailand: 'TH', vietnam: 'VN', turkey: 'TR', brazil: 'BR', argentina: 'AR', malaysia: 'MY',
  ireland: 'IE', switzerland: 'CH', sweden: 'SE', finland: 'FI', poland: 'PL', italy: 'IT', spain: 'ES'
};
const REGION_CODE = new Set(['HK', 'TW', 'JP', 'SG', 'US', 'KR', 'UK', 'GB', 'DE', 'FR', 'CA', 'AU', 'NL', 'RU', 'IN', 'PH', 'TH', 'VN', 'TR', 'BR', 'AR', 'EE', 'MY', 'IE', 'CH', 'SE', 'FI', 'PL', 'IT', 'ES', 'MO']);

function regionOf(name) {
  const raw = String(name || '');
  // 1. 识别国旗 Emoji (两个 Regional Indicator 码点)
  const flag = /([\u{1F1E6}-\u{1F1FF}])([\u{1F1E6}-\u{1F1FF}])/u.exec(raw);
  if (flag) {
    const a = String.fromCharCode(65 + flag[1].codePointAt(0) - 0x1F1E6);
    const b = String.fromCharCode(65 + flag[2].codePointAt(0) - 0x1F1E6);
    const code = a + b;
    return code === 'GB' ? 'UK' : code;
  }
  // 2. 识别中文地区关键词
  for (let i = 0; i < REGION_ZH.length; i++) {
    if (raw.includes(REGION_ZH[i][0])) return REGION_ZH[i][1];
  }
  // 3. 识别英文全称或二字码
  const tokens = raw.split(/[^A-Za-z]+/).filter(Boolean);
  for (const t of tokens) {
    const low = t.toLowerCase();
    if (REGION_EN[low]) return REGION_EN[low];
    const up = t.toUpperCase();
    if (REGION_CODE.has(up)) return up === 'GB' ? 'UK' : up;
  }
  return '··';
}

/* delay: null = 未测速, 0 = 探测失败, >0 = 毫秒 */
function latBadge(delay, pending, testName) {
  const attr = testName ? ' data-test-node="' + esc(testName) + '" title="点击单独测速"' : '';
  const extra = testName ? ' clickable' : '';
  if (pending) return '<span class="lat none">测速中</span>';
  if (delay === null || delay === undefined) return '<span class="lat none' + extra + '"' + attr + '>未测速</span>';
  if (delay === 0) return '<span class="lat bad' + extra + '"' + attr + '>失败</span>';
  const cls = delay < 100 ? 'ok' : (delay < 200 ? 'warn' : 'bad');
  return '<span class="lat ' + cls + extra + '"' + attr + '>' + Math.round(delay) + ' ms</span>';
}
function fmtBytes(n) {
  if (n == null || isNaN(n)) return '0 B';
  if (n < 1024) return Math.round(n) + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}
function fmtRate(bps) {
  if (bps == null || isNaN(bps) || bps < 1) return '0 KB/s';
  if (bps < 1024) return Math.round(bps) + ' B/s';
  if (bps < 1048576) return (bps / 1024).toFixed(1) + ' KB/s';
  return (bps / 1048576).toFixed(1) + ' MB/s';
}
function fmtTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function fmtDate(ts) {
  if (!ts) return '长期有效';
  const d = new Date(ts * 1000);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function fmtDur(startIso) {
  const t = Date.parse(startIso);
  if (isNaN(t)) return '—';
  let s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = n => String(n).padStart(2, '0');
  return (h ? p(h) + ':' : '') + p(m) + ':' + p(ss);
}
function renderUserinfo(ui) {
  if (!ui || (!ui.total && !ui.upload && !ui.download && !ui.expire)) return '';
  const used = (ui.upload || 0) + (ui.download || 0);
  const total = ui.total || 0;
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const barCls = pct >= 90 ? ' bad' : (pct >= 75 ? ' warn' : '');
  const leftTxt = total > 0 ? ('已用 ' + fmtBytes(used) + ' / ' + fmtBytes(total) + ' (' + pct + '%)') : ('已用 ' + fmtBytes(used));
  const expTxt = ui.expire ? ('到期 ' + fmtDate(ui.expire)) : '';
  return '<div class="uinfo">' +
    '<div class="uinfo-top"><span>' + esc(leftTxt) + '</span><span>' + esc(expTxt) + '</span></div>' +
    (total > 0 ? '<div class="ubar"><div class="ubar-fill' + barCls + '" style="width:' + pct + '%"></div></div>' : '') +
  '</div>';
}

const MODE_LABEL = { rule: '规则模式', global: '全局模式', direct: '直连模式' };
const GROUP_TYPE_LABEL = { selector: '手动选择', select: '手动选择', urltest: '自动选择', fallback: '故障转移', loadbalance: '负载均衡', relay: '链式代理' };
function groupTypeLabel(t) { return GROUP_TYPE_LABEL[String(t || '').toLowerCase()] || (t || ''); }
const RULE_TYPE_ZH = {
  Domain: '域名匹配', DomainSuffix: '域名后缀', DomainKeyword: '域名关键词', DomainRegex: '域名正则', DomainWildcard: '域名通配',
  GeoSite: '域名集合', GeoIP: '地区 IP', SrcGeoIP: '源地区 IP', IPASN: 'ASN 归属', SrcIPASN: '源 ASN',
  IPCIDR: 'IP 段', SrcIPCIDR: '源 IP 段', IPSuffix: 'IP 后缀', SrcIPSuffix: '源 IP 后缀',
  SrcPort: '源端口', DstPort: '目标端口', InPort: '入站端口', InUser: '入站用户', InName: '入站名称', InType: '入站类型',
  ProcessName: '进程名', ProcessPath: '进程路径', ProcessNameRegex: '进程名正则', ProcessPathRegex: '进程路径正则',
  ProcessNameWildcard: '进程名通配', ProcessPathWildcard: '进程路径通配', RematchName: '重命名规则',
  RuleSet: '规则集', Network: '网络协议', DSCP: 'DSCP 标记', Uid: '用户 ID', SubRules: '子规则', Match: '兜底匹配',
  AND: '逻辑与', OR: '逻辑或', NOT: '逻辑非'
};
function ruleTypeLabel(t) {
  const s = String(t || '');
  return RULE_TYPE_ZH[s] || s;
}
function tgtLabel(p) {
  if (!p) return p;
  if (p === 'DIRECT') return '直连';
  if (/^REJECT/i.test(p)) return p === 'REJECT' ? '拦截' : '拦截·丢弃';
  return p;
}
function tgtCls(p) {
  if (p === 'DIRECT') return 'pill-ghost';
  if (/^REJECT/i.test(p)) return 'pill-bad';
  return 'pill-accent';
}
function applyTheme(theme) {
  const t = (theme === 'dark' || theme === 'system') ? theme : 'light';
  document.documentElement.dataset.theme = t;
}

/* ================= async bridge ================= */
let _reqSeq = 1;
const _pendingAndroid = new Map();
window.__onAndroidResult = function (reqId, raw) {
  const entry = _pendingAndroid.get(reqId);
  if (!entry) return;
  _pendingAndroid.delete(reqId);
  clearTimeout(entry.timer);
  try {
    const r = JSON.parse(raw);
    if (r && r.__err) entry.reject(new Error(r.__err));
    else entry.resolve(r);
  } catch (e) {
    entry.reject(new Error('返回数据解析失败'));
  }
};

const Bridge = {
  async call(method, ...args) {
    if (PLAT === 'mock') {
      if (!window.Mock) throw new Error('mock.js 未加载');
      return window.Mock.call(method, args);
    }
    if (PLAT === 'win') {
      if (!window.pywebview || !window.pywebview.api) {
        await new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error('pywebview 桥接超时')), 10000);
          window.addEventListener('pywebviewready', () => { clearTimeout(t); res(); }, { once: true });
        });
      }
      const fn = window.pywebview.api[method];
      if (typeof fn !== 'function') throw new Error('后端接口不存在: ' + method);
      return await fn(...args);
    }
    if (PLAT === 'android') {
      if (!window.AndroidBridge) throw new Error('AndroidBridge 不可用');
      if (typeof window.AndroidBridge.callAsync === 'function') {
        const reqId = 'r' + (_reqSeq++);
        return await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            _pendingAndroid.delete(reqId);
            reject(new Error('操作超时: ' + method));
          }, 190000);
          _pendingAndroid.set(reqId, { resolve, reject, timer });
          try {
            window.AndroidBridge.callAsync(reqId, method, JSON.stringify(args));
          } catch (e) {
            clearTimeout(timer);
            _pendingAndroid.delete(reqId);
            reject(e);
          }
        });
      }
      const raw = window.AndroidBridge.call(method, JSON.stringify(args));
      let r;
      try { r = JSON.parse(raw); } catch (e) { throw new Error('返回数据解析失败'); }
      if (r && r.__err) throw new Error(r.__err);
      return r;
    }
    throw new Error('未知平台: ' + PLAT);
  }
};

/* ================= state ================= */
const S = {
  page: 'overview',
  state: null,
  proxies: null,
  providers: null,
  conns: null,
  rules: null,
  customRules: [],
  customRulesOpen: false,
  profiles: null,
  editingProfile: null,
  logs: [],
  logSearch: '',
  logLevel: 'all',
  group: null,
  nodeSearch: '',
  nodeSort: 'default',   // default | delay | name
  hideTimeout: false,
  testing: Object.create(null),           // group -> true
  testingNode: Object.create(null),       // node name -> true
  connSearch: '',
  connTab: 'active',     // active | closed
  connSort: 'default',   // default | down | time
  geoFiles: null,
  updatingGeo: false,
  ruleSearch: '',
  ruleFilter: 'all',
  selecting: {},         // group::name -> true
  appPickerOpen: false,
  installedApps: null,
  appSearch: '',
  appModeDraft: 'all',
  appSelectedDraft: new Set()
};

function toast(msg, err) {
  const w = document.getElementById('toasts');
  if (!w) return;
  const d = document.createElement('div');
  d.className = 'toast' + (err ? ' err' : '');
  d.textContent = err ? String(msg).replace(/https?:\/\/[^\s]+/gi, maskUrl) : msg;
  w.appendChild(d);
  setTimeout(() => { d.style.opacity = '0'; d.style.transition = 'opacity .25s'; setTimeout(() => d.remove(), 260); }, err ? 4200 : 2200);
}
async function act(fn) {
  try { return await fn(); }
  catch (e) { toast((e && e.message) ? e.message : String(e), true); return null; }
}

/* ================= shell ================= */
const NAV = [
  ['overview', '概览', 'home'], ['nodes', '节点', 'nodes'], ['subs', '订阅', 'sub'],
  ['conns', '连接', 'conn'], ['rules', '规则', 'rules'], ['logs', '日志', 'logs'], ['settings', '设置', 'gear']
];
const TITLES = {
  overview: ['概览', '实时状态与流量'],
  nodes: ['节点', '选择与延迟测试'],
  subs: ['订阅', '配置导入与更新'],
  conns: ['连接', '当前活动连接'],
  rules: ['规则', '按顺序匹配与自定义规则'],
  logs: ['日志', '内核运行日志'],
  settings: ['设置', '偏好、外观与内核']
};

function mountShell() {
  const isWin = PLAT === 'win';
  document.body.classList.toggle('android', IS_AND);
  const wctl = isWin
    ? '<div class="wctl" id="wctl"><button id="wMin" title="最小化">' + I.min + '</button><button id="wMax" title="最大化">' + I.max + '</button><button class="x" id="wClose" title="关闭">' + I.x + '</button></div>'
    : '';
  document.getElementById('app').outerHTML =
    '<div class="app" id="app">' +
      '<div class="side">' +
        '<div class="brand"><div class="logo">' + I.logo + '</div><div><b>Clash Lite</b><small>' + (PLAT === 'android' ? 'Android' : 'Windows') + '</small></div></div>' +
        '<div class="nav" id="nav">' + NAV.map(n => '<button class="nav-item" data-nav="' + n[0] + '">' + I[n[2]] + '<span>' + n[1] + '</span></button>').join('') + '</div>' +
        '<div class="side-foot" id="sideFoot"><div class="row"><span class="dot" id="sideDot"></span><span id="sideTitle">内核启动中</span></div><small id="sideSub">…</small></div>' +
      '</div>' +
      '<div class="main">' +
        '<div class="tbar pywebview-drag-region"><div class="tt"><span id="pageTitle"></span><small id="pageSub"></small></div><div class="extras"><button data-open="rules">' + I.rules + '规则</button><button data-open="logs">' + I.logs + '日志</button></div>' + wctl + '</div>' +
        '<div class="content" id="content"></div>' +
      '</div>' +
    '</div>';
  document.getElementById('nav').addEventListener('click', e => {
    const b = e.target.closest('[data-nav]');
    if (b) navigate(b.getAttribute('data-nav'));
  });
  document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => navigate(b.dataset.open));
  if (isWin) {
    document.getElementById('wMin').onclick = () => Bridge.call('win_minimize').catch(() => {});
    document.getElementById('wMax').onclick = () => Bridge.call('win_maximize').catch(() => {});
    document.getElementById('wClose').onclick = () => Bridge.call('win_close').catch(() => {});
  }
}

function paintSide() {
  const st = S.state; if (!st) return;
  document.querySelector('.brand small').textContent = (IS_AND ? 'Android' : 'Windows') + (st.app_version ? ' · v' + st.app_version : '');
  document.getElementById('sideDot').className = 'dot' + (st.core_running ? '' : ' off');
  document.getElementById('sideTitle').textContent = st.core_running ? '内核运行中' : '内核未运行';
  const tunTag = (!IS_AND && st.settings && st.settings.tun_mode) ? (st.tun_recovering ? ' · TUN 恢复中' : ' · TUN') : '';
  document.getElementById('sideSub').innerHTML = 'mihomo ' + esc(st.core_version || '—') + tunTag + '<br>混合端口 ' + esc(st.mixed_port);
}

/* ================= navigation ================= */
function navigate(page) {
  if (page !== 'logs') { S.logs = []; S.privateLogs = true; }
  if (!Object.prototype.hasOwnProperty.call(PAGES, page)) return;
  S.page = page;
  document.querySelectorAll('[data-open]').forEach(b => b.classList.toggle('active', b.dataset.open === page));
  document.getElementById('app').dataset.page = page;
  document.querySelectorAll('#nav .nav-item').forEach(b => b.classList.toggle('active', b.getAttribute('data-nav') === page));
  const t = TITLES[page] || ['', ''];
  document.getElementById('pageTitle').textContent = t[0];
  document.getElementById('pageSub').textContent = t[1];
  const content = document.getElementById('content');
  content.scrollTop = 0;
  PAGES[page].enter(content);
}

const PAGES = {
  overview: { enter: enterOverview },
  nodes: { enter: enterNodes },
  subs: { enter: enterSubs },
  conns: { enter: enterConns },
  rules: { enter: enterRules },
  logs: { enter: enterLogs },
  settings: { enter: enterSettings }
};

/* ================= overview ================= */
function enterOverview(c) {
  c.innerHTML =
    '<div class="page desk-home">' +
    '<div id="routeAlert" role="status" hidden></div>' +
      '<div class="card hero">' +
        '<svg class="wave" aria-hidden="true" viewBox="0 0 800 160" preserveAspectRatio="none">' +
        Array.from({length: 17}, (_, i) => '<path d="M0 ' + (134 + i * 4) + ' C270 ' + (240 - i * 10) + ' 310 ' + (-115 + i * 11) + ' 518 ' + (60 + i * 5) + ' S730 ' + (140 - i * 7) + ' 850 ' + (4 + i * 3) + '"/>').join('') + '</svg>' +
        '<div class="hero-l">' +
          '<button class="bigswitch" id="heroSwitch" title="' + (IS_AND ? '开关 VPN 代理' : '开关系统代理') + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v10M6.4 5.5a9 9 0 1 0 11.2 0"/></svg></button>' +
          '<div><div class="hero-t" id="heroTitle">…</div><div class="hero-s" id="heroSub">…</div></div>' +
        '</div>' +
        '<div class="seg" id="modeSeg"><button data-mode="rule">规则</button><button data-mode="global">全局</button><button data-mode="direct">直连</button></div>' +
      '</div>' +
      '<div class="grid2">' +
        '<div class="card cur-node">' +
          '<div class="card-h"><h3>当前节点</h3><span class="pill pill-accent" id="cnGroup">—</span></div>' +
          '<div class="cn-name" id="cnName">—</div>' +
          '<div class="cn-meta" id="cnMeta"></div>' +
          '<div class="cn-list" id="cnList"></div>' +
          '<div class="cn-foot"><span class="mut" style="font-size:11.5px" id="cnFoot"></span><button class="btn ghost" id="toNodes">切换节点 ' + I.arrow + '</button></div>' +
        '</div>' +
        '<div class="card traffic">' +
          '<div class="card-h"><h3>实时流量</h3><div class="tr-legend"><span><i style="background:var(--accent)"></i>下载</span><span><i style="background:var(--accent-2)"></i>上传</span></div></div>' +
          '<div class="tr-rates"><div class="r"><span class="arrow dn">↓</span><b id="trDown">0 KB/s</b></div><div class="r"><span class="arrow up">↑</span><b id="trUp">0 KB/s</b></div><span class="mut" style="font-size:11.5px;margin-left:auto">最近 60 秒</span></div>' +
          '<div class="chart" id="chartBox"></div>' +
          '<div class="tr-totals" id="trTotals"></div>' +
          '<div id="nodeQuota" class="node-quota" hidden><div><b></b><span></span></div><progress max="1"></progress><small></small></div>' +
        '</div>' +
      '</div>' +
      (IS_AND ? '' : '<div class="desk-tools"><button data-tool="apps">应用绕过</button><button data-tool="lookup">分流查询</button><button data-tool="diag">网络诊断</button><button data-tool="tun" id="quickTun">TUN</button></div>') +
      '<div class="grid4">' +
        '<div class="card stat"><div class="stat-ic">' + I.nodes + '</div><div><div class="lb">节点</div><div class="vl" id="stNodes">—</div><div class="sb" id="stNodesSub">—</div></div></div>' +
        '<div class="card stat"><div class="stat-ic">' + I.rules + '</div><div><div class="lb">规则</div><div class="vl" id="stRules">—</div><div class="sb" id="stRulesSub">规则模式生效中</div></div></div>' +
        '<div class="card stat"><div class="stat-ic">' + I.conn + '</div><div><div class="lb">活动连接</div><div class="vl" id="stConns">—</div><div class="sb" id="stConnsSub">—</div></div></div>' +
        '<div class="card stat"><div class="stat-ic">' + I.sub + '</div><div><div class="lb">' + (IS_AND ? 'VPN 代理' : '系统代理') + '</div><div class="vl" id="stSys" style="font-size:16px">—</div><div class="sb">' + (IS_AND ? '接管全局流量' : '退出时自动恢复') + '</div></div><button class="switch" id="stSysSwitch"><i></i></button></div>' +
      '</div>' +
    '</div>';

  document.getElementById('heroSwitch').onclick = async () => {
    if (!S.state || S.changingProxy) return;
    if (!S.state.profile) return navigate('subs');
    if (S.state.core_running) return toggleSystemProxy();
    S.changingProxy = true;
    paintOverview();
    try {
      const r = await act(() => Bridge.call('restart_core'));
      if (r && !r.ok) toast(r.error || '内核启动失败', true);
      await loadProxies();
    } finally {
      S.changingProxy = false;
      await refreshState();
    }
  };
  document.getElementById('stSysSwitch').onclick = toggleSystemProxy;
  document.getElementById('toNodes').onclick = () => {
    if (!S.state?.profile) return navigate('subs');
    S.group = S.state.current_node?.group || null;
    navigate('nodes');
  };
  document.getElementById('modeSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-mode]');
    if (b) setMode(b.getAttribute('data-mode'));
  });
  document.getElementById('cnMeta').onclick = e => {
    const target = e.target.closest('[data-test-node]');
    if (target) testSingleNode(target.dataset.testNode);
  };
  document.getElementById('cnList').addEventListener('click', e => {
    const r = e.target.closest('[data-name]');
    if (!r || r.disabled) return;
    selectNode(r.getAttribute('data-group'), r.getAttribute('data-name'));
  });
  paintOverview();
}

function currentGroupData() {
  const p = S.proxies; if (!p || !p.groups || !p.groups.length) return null;
  const st = S.state;
  const name = st && st.current_node && st.current_node.group;
  if (name) {
    const hit = p.groups.find(g => g.name === name);
    if (hit) return hit;
  }
  if (st && st.mode === 'global') {
    const glb = p.groups.find(g => g.is_global);
    if (glb) return glb;
  }
  return p.groups.find(g => g.selectable && !g.is_global) || p.groups[0];
}

function paintOverview() {
  if (S.page !== 'overview') return;
  const st = S.state; if (!st) return;
  const running = st.core_running;
  const sys = !!st.system_proxy;
  const tunOn = !IS_AND && !!(st.settings && st.settings.tun_mode);
  const sw = document.getElementById('heroSwitch');
  if (!sw) return;

  const alert = document.getElementById('routeAlert');
  alert.textContent = st.tun_recovering ? 'TUN 尚未恢复，流量可能直连。正在重试。' : st.network_warning || (st.mode === 'global' && st.current_node?.name === 'DIRECT' ? '全局出口为直连，请检查节点' : '');
  alert.hidden = !alert.textContent;
  const tun = document.getElementById('quickTun');
  if (tun) {
    tun.textContent = st.tun_recovering ? 'TUN 恢复中' : tunOn && running ? 'TUN 已开启' : 'TUN 未开启';
    tun.classList.toggle('active', tunOn && running && !st.tun_recovering);
  }
  const apps = document.querySelector('.desk-home [data-tool="apps"]');
  if(apps)apps.textContent = '应用绕过' + (st.bypass_apps?.length ? ' · '+st.bypass_apps.length : '');
  const connected = running && (sys || tunOn) && !st.tun_recovering;
  const action = !st.profile ? '导入订阅' : !running ? '启动内核' :
    (sys ? '关闭' : '开启') + (IS_AND ? ' VPN' : '系统代理');
  sw.classList.toggle('on', sys);
  sw.disabled = !!S.changingProxy;
  sw.title = action;
  sw.setAttribute('aria-label', action);
  sw.setAttribute('aria-pressed', String(sys));
  sw.closest('.hero').classList.toggle('connected', connected);
  document.getElementById('heroTitle').textContent = S.changingProxy ? '正在切换…' :
    !st.profile ? '添加第一个订阅' : !running ? '内核未运行' : sys ?
    (IS_AND ? 'VPN 已开启' : '系统代理已开启') : st.tun_recovering ? 'TUN 恢复中' : tunOn ? 'TUN 已开启' : '代理未开启';
  document.getElementById('heroSub').textContent = !st.profile ? '点击左侧按钮导入链接或文件' :
    !running ? '点击左侧按钮重新启动' : st.tun_recovering ? '正在等待转发服务恢复' : !sys ? (tunOn ? (st.mode === 'direct' ? '直连模式 · 流量不经过代理节点' : '全局虚拟网卡接管中 · 无需开启系统代理') : '点击左侧按钮连接') :
    st.mode === 'direct' ? '直连模式 · 流量不经过代理节点' :
    IS_AND ? (st.mode === 'rule' ? '按规则分流' : '全局代理') :
      (tunOn ? 'TUN 已开启 · ' : '') + '本地端口 ' + st.mixed_port;

  document.querySelectorAll('#modeSeg [data-mode]').forEach(b => {
    b.classList.toggle('on', b.getAttribute('data-mode') === st.mode);
    b.disabled = !running;
  });

  /* current node */
  const cn = st.mode === 'direct' ? null : st.current_node;
  const grp = currentGroupData();
  const cnName = document.getElementById('cnName');
  const cnGroup = document.getElementById('cnGroup');
  const cnMeta = document.getElementById('cnMeta');
  if (cn) {
    cnGroup.textContent = (cn.group === 'GLOBAL' ? '全局出口' : cn.group) + ' · ' + groupTypeLabel(grp ? grp.type : 'selector');
    cnName.innerHTML = '<span class="tag">' + esc(regionOf(cn.name)) + '</span><span class="txt">' + esc(cn.name) + '</span>';
    const pending = !!S.testingNode[cn.name];
    cnMeta.innerHTML = latBadge(cn.delay, pending, cn.name) +
      (pending ? '' : '<button class="btn sm" data-test-node="' + esc(cn.name) + '">重测</button>') + '<span class="mut">' + esc(cn.type || '') + '</span>';
  } else {
    cnGroup.textContent = '—';
    cnName.textContent = !st.profile ? '尚未导入订阅' : st.mode === 'direct' ? '直连 · 不经过代理节点' : '尚未选择节点';
    cnMeta.innerHTML = '';
  }

  /* quick switch rows */
  const list = document.getElementById('cnList');
  document.getElementById('toNodes').innerHTML = (st.profile ? '切换节点 ' : '导入订阅 ') + I.arrow;
  if (st.profile && st.mode !== 'direct' && grp && grp.items) {
    const others = grp.items.filter(it => !it.selected && it.delay != null && it.delay > 0 && it.delay < 110);
    const rest = grp.items.filter(it => !it.selected && !others.includes(it) && it.delay != null && it.delay > 0);
    const untested = grp.items.filter(it => !it.selected && it.delay == null);
    const picks = others.concat(rest, untested).slice(0, 3);
    const disAttr = grp.selectable ? '' : ' disabled';
    list.innerHTML = picks.map(it =>
      '<button class="cn-row" data-group="' + esc(grp.name) + '" data-name="' + esc(it.name) + '"' + disAttr + '><span class="tag">' + esc(regionOf(it.name)) + '</span><span class="nm">' + esc(it.name) + '</span>' + latBadge(it.delay) + '</button>'
    ).join('');
    if (!picks.length && grp.items.length > 1) list.innerHTML = '<div class="mut">暂无可用备选节点，可前往节点页重新测速</div>';
    document.getElementById('cnFoot').textContent = '共 ' + grp.items.length + ' 个节点 · ' + (grp.selectable ? '手动选择' : '自动选择');
  } else {
    list.innerHTML = '';
    document.getElementById('cnFoot').textContent = st.profile ? '' : '去「订阅」页导入一个配置';
  }

  const quotaBox = document.getElementById('nodeQuota');
  renderNodeQuota(quotaBox, st.node_quota);
  if (!st.node_quota && st.profile?.userinfo?.total > 0) {
    const ui = st.profile.userinfo;
    const used = Number(ui.upload || 0) + Number(ui.download || 0);
    quotaBox.hidden = false;
    quotaBox.dataset.level = used >= ui.total ? 'bad' : used >= ui.total * 0.9 ? 'warn' : 'normal';
    quotaBox.querySelector('b').textContent = '订阅剩余 ' + fmtBytes(Math.max(0, ui.total - used));
    quotaBox.querySelector('span').textContent = ui.expire ? fmtDate(ui.expire) + ' 到期' : '订阅提供方统计';
    quotaBox.querySelector('progress').value = Math.min(1, used / ui.total);
    quotaBox.querySelector('small').textContent = '已用 ' + fmtBytes(used) + ' / ' + fmtBytes(ui.total) + ' · 随订阅更新';
  }
  /* traffic */
  const tr = st.traffic || {};
  document.getElementById('trDown').textContent = fmtRate(tr.down_rate);
  document.getElementById('trUp').textContent = fmtRate(tr.up_rate);
  paintChart(tr.points || []);
  document.getElementById('trTotals').innerHTML =
    '<span>本次累计 下载 <b>' + fmtBytes(tr.down) + '</b></span><span>上传 <b>' + fmtBytes(tr.up) + '</b></span><span>活动连接 <b>' + (st.conn_count || 0) + '</b></span>';

  /* stats */
  const pf = st.profile;
  const simpleRules = !!(st.settings && st.settings.simple_rules);
  const customCnt = ((st.settings && st.settings.custom_rule_count) || 0) + (st.bypass_apps?.length || 0);
  document.getElementById('stNodes').textContent = pf ? String(pf.node_count) : '—';
  document.getElementById('stNodesSub').textContent = pf
    ? (pf.group_count + ' 个分组' + (pf.provider_count ? ' · ' + pf.provider_count + ' 节点集' : '') + (pf.groups && pf.groups.length ? ' · ' + pf.groups.slice(0, 2).join('/') : ''))
    : '未导入订阅';
  document.getElementById('stRules').textContent = pf ? (simpleRules ? '极简' : String(pf.rule_count + customCnt)) : '—';
  document.getElementById('stRulesSub').textContent = pf
    ? (simpleRules ? ((7 + customCnt) + ' 条生效 · 原 ' + pf.rule_count + ' 条已精简') : ((MODE_LABEL[st.mode] || st.mode).replace('模式', '模式生效中') + (customCnt ? ' · 含 ' + customCnt + ' 条自定义' : '')))
    : '—';
  document.getElementById('stConns').textContent = String(st.conn_count || 0);
  document.getElementById('stConnsSub').textContent = 'TCP ' + (st.tcp || 0) + ' · UDP ' + (st.udp || 0);
  document.getElementById('stSys').textContent = sys ? '已开启' : '未开启';
  const ssw = document.getElementById('stSysSwitch');
  ssw.classList.toggle('on', sys);
  ssw.disabled = !running || !!S.changingProxy;
  ssw.setAttribute('aria-label', IS_AND ? 'VPN 代理' : '系统代理');
  ssw.setAttribute('aria-pressed', String(sys));
}

function renderNodeQuota(box, q) {
  box.hidden = !q;
  if (!q) return;
  const gb = n => (n / 1e9).toFixed(2).replace(/\.00$/, '');
  const stale = Date.now() - q.updated * 1000 > 5400000 || new Date().toISOString().slice(0, 7) !== q.month;
  const blocked = q.used >= q.limit;
  const warn = q.used >= q.warning_at;
  const d = new Date(q.updated * 1000);
  const pad = n => String(n).padStart(2, '0');
  box.dataset.level = blocked ? 'bad' : warn || stale ? 'warn' : 'normal';
  box.querySelector('b').textContent = (stale ? '上次记录 · ' : '') +
    (blocked ? '已达停用线' : '距停用还剩 ' + gb(q.limit - q.used) + ' GB');
  box.querySelector('span').textContent = (stale ? '待更新 · ' : '') +
    pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' 同步';
  box.querySelector('progress').value = Math.min(1, q.used / q.limit);
  box.querySelector('small').textContent = q.month + ' 收发合计 ' + gb(q.used) + ' GB · ' +
    gb(q.warning_at) + ' GB 预警 · ' + gb(q.limit) + ' GB 停用';
}

function paintChart(points) {
  const box = document.getElementById('chartBox');
  if (!box) return;
  const W = 620, H = 150, padTop = 14, padBot = 6, n = 60;
  const arr = new Array(Math.max(0, n - points.length)).fill([0, 0]).concat(points).slice(-n);
  let maxV = 1024;
  arr.forEach(p => { maxV = Math.max(maxV, p[0], p[1]); });
  const X = i => (i / (n - 1)) * W;
  const Y = v => H - padBot - (v / maxV) * (H - padTop - padBot);
  const line = k => arr.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(p[k]).toFixed(1)).join(' ');
  const down = line(1), up = line(0);
  if (!box.dataset.seeded) {
    box.dataset.seeded = '1';
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
      '<defs>' +
      '<linearGradient id="gdn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.28"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient>' +
      '<linearGradient id="gup" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent-2);stop-opacity:.22"/><stop offset="1" style="stop-color:var(--accent-2);stop-opacity:0"/></linearGradient>' +
      '</defs>' +
      '<path d="M0,40 H' + W + ' M0,80 H' + W + ' M0,120 H' + W + '" style="stroke:var(--border);stroke-width:1;fill:none;stroke-dasharray:3 5"/>' +
      '<path id="chDownFill" fill="url(#gdn)"/><path id="chUpFill" fill="url(#gup)"/>' +
      '<path id="chDownLine" style="fill:none;stroke:var(--accent);stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round"/>' +
      '<path id="chUpLine" style="fill:none;stroke:var(--accent-2);stroke-width:2;stroke-linejoin:round;stroke-linecap:round"/>' +
      '</svg>';
  }
  box.querySelector('#chDownFill').setAttribute('d', down + ' L' + W + ',' + H + ' L0,' + H + ' Z');
  box.querySelector('#chUpFill').setAttribute('d', up + ' L' + W + ',' + H + ' L0,' + H + ' Z');
  box.querySelector('#chDownLine').setAttribute('d', down);
  box.querySelector('#chUpLine').setAttribute('d', up);
}

/* ================= actions ================= */
async function toggleSystemProxy() {
  if (!S.state || S.changingProxy || !S.state.core_running) return;
  const target = !S.state.system_proxy;
  S.changingProxy = true;
  paintOverview();
  try {
    const r = await act(() => Bridge.call('set_system_proxy', target));
    if (r && !r.ok) toast(r.error || '设置失败', true);
    else if (r) toast((IS_AND ? 'VPN' : '系统代理') + (r.system_proxy ? '已开启' : '已关闭'));
  } finally {
    S.changingProxy = false;
    await refreshState();
    paintOverview();
  }
}
async function setMode(mode) {
  if (!S.state || S.state.mode === mode || S.changingMode) return;
  S.changingMode = true;
  try {
    let rollback;
    if (mode === 'global') {
      await loadProxies();
      const group = S.proxies?.groups?.find(g => g.is_global);
      const node = S.state.current_node?.name;
      if (!group || ['DIRECT','REJECT','REJECT-DROP','PASS','COMPATIBLE',''].includes(group.now || '')) {
        if (!group || !node || ['DIRECT', 'REJECT', 'REJECT-DROP', 'COMPATIBLE', 'PASS', 'GLOBAL'].includes(node) ||
            !group.items.some(item => item.name === node)) {
          navigate('nodes');
          S.group = group?.name || 'GLOBAL';
          toast('全局出口未选代理，请先选择代理节点，再切换全局');
          return;
        }
        if (!window.confirm('全局出口未选代理。改用「' + node + '」并切换到全局模式？')) return;
        rollback = group.now;
        const selected = await act(() => Bridge.call('select_proxy', group.name, node));
        if (!selected?.ok) { toast(selected?.error || '未能选择全局出口', true); return; }
      }
    }
    const r = await act(() => Bridge.call('set_mode', mode));
    if (!r?.ok && rollback) await act(() => Bridge.call('select_proxy', 'GLOBAL', rollback));
    if (r && !r.ok) toast(r.error || '切换失败', true);
    if (r?.ok) {
      S.group = mode === 'global' ? 'GLOBAL' : null;
      toast('已切换到' + MODE_LABEL[mode]);
    }
    await loadProxies();
    await refreshState();
    if (S.page === 'nodes') paintNodesShell();
  } finally {
    S.changingMode = false;
  }
}
async function selectNode(group, name) {
  const key = group + '::' + name;
  if (Object.keys(S.selecting).some(k => S.selecting[k])) return;
  S.selecting[key] = true;
  try {
    const r = await Bridge.call('select_proxy', group, name);
    if (r && r.ok === false) { toast(r.error || '切换失败', true); return; }
    await loadProxies();
    await refreshState();
    if (S.page === 'nodes') paintNodesGrid();
    if (S.page === 'overview') paintOverview();
    toast('已切换到 ' + name);
  } catch (e) {
    toast(e && e.message ? e.message : String(e), true);
  } finally {
    S.selecting[key] = false;
  }
}

/* ================= nodes ================= */
function enterNodes(c) {
  c.innerHTML = '<div class="page" id="nodesPage"></div>';
  paintNodesShell();
  Promise.all([loadProxies(), loadProviders()]).then(() => {
    if (S.page === 'nodes') paintNodesShell();
  });
}
async function loadProviders() {
  try {
    S.providers = await Bridge.call('get_providers');
  } catch (e) {
    S.providers = { providers: [] };
  }
}
function activeNodesGroup() {
  const p = S.proxies;
  if (!p || !p.groups || !p.groups.length) return null;
  if (!S.group || !p.groups.some(g => g.name === S.group)) {
    if (S.state && S.state.mode === 'global' && p.groups.some(g => g.is_global)) S.group = 'GLOBAL';
    else S.group = p.groups[0].name;
  }
  return p.groups.find(x => x.name === S.group) || p.groups[0];
}
function paintNodesShell() {
  const root = document.getElementById('nodesPage');
  if (!root) return;
  const p = S.proxies;
  if (!p || !p.groups || !p.groups.length) {
    root.innerHTML = '<div class="card"><div class="empty">还没有可用的节点，请先到「订阅」页导入配置</div></div>';
    return;
  }
  const g = activeNodesGroup();
  const testing = !!S.testing[g.name];
  const provs = (S.providers && S.providers.providers) || [];
  const provHtml = provs.length
    ? '<div class="card prov-bar"><b>节点集：</b>' + provs.map(pr =>
        '<button class="btn sm" data-upd-prov="' + esc(pr.name) + '">' + I.refresh + esc(pr.name) + ' (' + pr.count + ')</button>'
      ).join('') + '</div>'
    : '';

  root.innerHTML =
    provHtml +
    '<div class="cmd">' +
      '<div class="chips" id="groupChips"></div>' +
      '<div class="cmd-r">' +
        '<div class="search">' + I.search + '<input id="nodeSearch" placeholder="搜索节点…" value="' + esc(S.nodeSearch) + '"></div>' +
        '<select class="sel-box" id="nodeSort" title="排序方式">' +
          '<option value="default"' + (S.nodeSort === 'default' ? ' selected' : '') + '>默认顺序</option>' +
          '<option value="delay"' + (S.nodeSort === 'delay' ? ' selected' : '') + '>按延迟升序</option>' +
          '<option value="name"' + (S.nodeSort === 'name' ? ' selected' : '') + '>按名称排序</option>' +
        '</select>' +
        '<button class="btn sm' + (S.hideTimeout ? ' on' : '') + '" id="hideTimeoutBtn" title="隐藏测速失败的节点">隐藏失败</button>' +
        '<button class="btn primary' + (testing ? ' spin' : '') + '" id="testBtn"' + (testing ? ' disabled' : '') + '>' + I.refresh + (testing ? '测速中…' : '测速') + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="nodes-grid" id="nodesGrid"></div>' +
    '<div class="footnote" id="nodesFoot"></div>';

  // 搜索框只触发局部网格刷新，避免重建 input 打断中文输入法 (IME)
  document.getElementById('nodeSearch').addEventListener('input', e => {
    S.nodeSearch = e.target.value;
    paintNodesGrid();
  });
  document.getElementById('nodeSort').addEventListener('change', e => {
    S.nodeSort = e.target.value;
    paintNodesGrid();
  });
  document.getElementById('hideTimeoutBtn').addEventListener('click', () => {
    S.hideTimeout = !S.hideTimeout;
    document.getElementById('hideTimeoutBtn').classList.toggle('on', S.hideTimeout);
    paintNodesGrid();
  });
  document.getElementById('groupChips').addEventListener('click', e => {
    const b = e.target.closest('[data-group]');
    if (!b) return;
    S.group = b.getAttribute('data-group');
    S.nodeSearch = '';
    const inp = document.getElementById('nodeSearch');
    if (inp) inp.value = '';
    paintNodesChips();
    paintNodesGrid();
    syncTestButton();
  });
  document.getElementById('testBtn').onclick = () => {
    const curG = activeNodesGroup();
    if (curG) testGroup(curG.name);
  };
  document.getElementById('nodesGrid').addEventListener('click', e => {
    const latEl = e.target.closest('[data-test-node]');
    if (latEl) {
      e.stopPropagation();
      testSingleNode(latEl.getAttribute('data-test-node'));
      return;
    }
    const card = e.target.closest('.ncard');
    if (!card) return;
    const name = card.getAttribute('data-name');
    const grp = activeNodesGroup();
    if (!grp) return;
    if (!grp.selectable) { toast('「' + grp.name + '」是自动选择分组，无法手动切换'); return; }
    if (name === grp.now) return;
    selectNode(grp.name, name);
  });
  root.querySelectorAll('[data-upd-prov]').forEach(btn => {
    btn.onclick = async () => {
      const pname = btn.getAttribute('data-upd-prov');
      btn.disabled = true; btn.classList.add('spin');
      const r = await act(() => Bridge.call('update_provider', pname));
      if (r && r.ok) {
        toast('节点集 ' + pname + ' 已更新');
        await Promise.all([loadProxies(), loadProviders(), refreshState()]);
        if (S.page === 'nodes') paintNodesShell();
      } else if (r && r.error) {
        toast(r.error, true);
        btn.disabled = false; btn.classList.remove('spin');
      }
    };
  });

  paintNodesChips();
  paintNodesGrid();
}
function paintNodesChips() {
  const box = document.getElementById('groupChips');
  const p = S.proxies;
  if (!box || !p || !p.groups) return;
  const g = activeNodesGroup();
  box.innerHTML = p.groups.map(x => {
    const lbl = x.is_global ? '全局 (GLOBAL)' : x.name;
    return '<button class="chip' + (g && x.name === g.name ? ' on' : '') + '" data-group="' + esc(x.name) + '">' + esc(lbl) + ' <small>' + esc(groupTypeLabel(x.type)) + ' · ' + x.items.length + '</small></button>';
  }).join('');
}
function syncTestButton() {
  const btn = document.getElementById('testBtn');
  const g = activeNodesGroup();
  if (!btn || !g) return;
  const testing = !!S.testing[g.name];
  btn.disabled = testing;
  btn.classList.toggle('spin', testing);
  btn.innerHTML = I.refresh + (testing ? '测速中…' : '测速');
}
function paintNodesGrid() {
  const grid = document.getElementById('nodesGrid');
  const foot = document.getElementById('nodesFoot');
  if (!grid) return;
  const g = activeNodesGroup();
  if (!g) return;
  const searching = S.nodeSearch.trim().toLowerCase();
  const groupTesting = !!S.testing[g.name];

  let items = g.items.filter(it => {
    if (searching && !it.name.toLowerCase().includes(searching)) return false;
    if (S.hideTimeout && it.delay === 0) return false;
    return true;
  });

  if (S.nodeSort === 'delay') {
    const score = d => (d == null ? 999998 : (d === 0 ? 999999 : d));
    items = items.slice().sort((a, b) => score(a.delay) - score(b.delay));
  } else if (S.nodeSort === 'name') {
    items = items.slice().sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }

  const cards = items.map(it => {
    const sel = it.selected || (it.name === g.now);
    const dis = !g.selectable;
    const pending = groupTesting || !!S.testingNode[it.name];
    const testTarget = it.leaf ? it.name : '';
    return '<div class="ncard' + (sel ? ' sel' : '') + (dis ? ' disabled' : '') + '" data-name="' + esc(it.name) + '">' +
      '<div class="nc-top"><span class="tag">' + esc(regionOf(it.name)) + '</span><span class="nm" title="' + esc(it.name) + '">' + esc(it.name) + '</span>' + (sel ? '<span class="ck">' + I.check + '</span>' : '') + '</div>' +
      '<div class="nc-bot">' + latBadge(it.delay, pending, testTarget) + '<span class="tp">' + esc(it.type || '') + '</span></div>' +
    '</div>';
  }).join('');

  grid.innerHTML = cards || '<div class="empty" style="grid-column:1/-1">没有匹配的节点</div>';
  if (foot) {
    const sortTxt = S.nodeSort === 'delay' ? '按延迟排序' : (S.nodeSort === 'name' ? '按名称排序' : '按订阅顺序显示');
    foot.innerHTML = '<span>共 ' + g.items.length + ' 个节点 · ' + (g.selectable ? '点击卡片切换，点击延迟标签可单节点测速' : '该分组由内核自动选择') + '</span><span>' + ((searching || S.hideTimeout) ? '当前显示 ' + items.length + ' 个 · ' : '') + sortTxt + '</span>';
  }
}

let lastProbe = 0;
async function testSingleNode(name, quiet = false) {
  if (!name || S.testingNode[name]) return;
  S.testingNode[name] = true;
  lastProbe = Date.now();
  if (S.page === 'overview') paintOverview();
  else paintNodesGrid();
  try {
    const r = await Bridge.call('test_node_delay', name);
    if (!quiet && r && !r.ok) toast(r.error || '测速失败', true);
    if (!quiet && r && r.ok && !r.delay) toast(r.reason || '测速失败，可换节点或稍后重试', true);
    await loadProxies();
  } catch (e) {
    if (!quiet) toast(e.message || String(e), true);
  } finally {
    delete S.testingNode[name];
    if (S.page === 'nodes') paintNodesGrid();
    await refreshState();
  }
}

async function testGroup(name) {
  if (S.testing[name]) return;
  S.testing[name] = true;
  syncTestButton();
  paintNodesGrid();
  try {
    const r = await Bridge.call('test_delay', name);
    if (r && r.ok === false) {
      toast(r.error || '测速失败', true);
    } else {
      await loadProxies();
      toast(r?.failed ? '测速完成，' + r.failed + ' 个节点探测失败' : '测速完成', !!r?.failed);
    }
  } catch (e) {
    toast(e && e.message ? e.message : String(e), true);
  } finally {
    S.testing[name] = false;
    if (S.page === 'nodes') {
      syncTestButton();
      paintNodesGrid();
    }
    await refreshState();
  }
}

/* ================= connections ================= */
function enterConns(c) {
  c.innerHTML =
    '<div class="page">' +
      '<div class="cmd">' +
        '<div class="cmd-l">' +
          '<div class="seg" id="connTabSeg">' +
            '<button data-ctab="active" class="' + (S.connTab === 'active' ? 'on' : '') + '">活动中 <span id="connCount">0</span></button>' +
            '<button data-ctab="closed" class="' + (S.connTab === 'closed' ? 'on' : '') + '">已关闭 <span id="closedCount">0</span></button>' +
          '</div>' +
          '<span class="mut" style="font-size:12px" id="connSummary"></span>' +
        '</div>' +
        '<div class="cmd-r">' +
          '<div class="search">' + I.search + '<input id="connSearch" placeholder="搜索主机、进程或规则…" value="' + esc(S.connSearch) + '"></div>' +
          '<select class="sel-box" id="connSort" title="排序">' +
            '<option value="default"' + (S.connSort === 'default' ? ' selected' : '') + '>默认顺序</option>' +
            '<option value="down"' + (S.connSort === 'down' ? ' selected' : '') + '>按下行流量</option>' +
            '<option value="time"' + (S.connSort === 'time' ? ' selected' : '') + '>按连接时长</option>' +
          '</select>' +
          '<button class="btn danger" id="connActionBtn">' + (S.connTab === 'closed' ? '清空历史' : '关闭全部连接') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="card table-card"><table class="tbl">' +
        '<thead><tr><th>主机 / 地址</th><th>网络</th><th>规则</th><th>路由链路</th><th style="text-align:right">上行</th><th style="text-align:right">下行</th><th style="text-align:right">时长</th><th></th></tr></thead>' +
        '<tbody id="connBody"><tr><td colspan="8" class="empty">加载中…</td></tr></tbody>' +
      '</table></div>' +
    '</div>';
  document.getElementById('connTabSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-ctab]');
    if (!b) return;
    S.connTab = b.getAttribute('data-ctab');
    document.querySelectorAll('#connTabSeg [data-ctab]').forEach(x => x.classList.toggle('on', x.getAttribute('data-ctab') === S.connTab));
    const ab = document.getElementById('connActionBtn');
    if (ab) ab.textContent = S.connTab === 'closed' ? '清空历史' : '关闭全部连接';
    paintConns();
  });
  document.getElementById('connSearch').addEventListener('input', e => {
    S.connSearch = e.target.value;
    paintConns();
  });
  document.getElementById('connSort').addEventListener('change', e => {
    S.connSort = e.target.value;
    paintConns();
  });
  document.getElementById('connActionBtn').onclick = async () => {
    if (S.connTab === 'closed') {
      if (!window.confirm('清空所有已关闭连接的记录？')) return;
      const r = await act(() => Bridge.call('clear_closed_connections'));
      if (r?.ok) { toast('已清空历史连接'); await refreshConns(); }
      else if (r) toast(r.error || '清空失败', true);
    } else {
      if (!window.confirm('关闭所有活动连接？正在进行的下载和通话会中断。')) return;
      const r = await act(() => Bridge.call('close_all_connections'));
      if (r?.ok) { toast('已关闭全部连接'); await refreshConns(); }
      else if (r) toast(r.error || '关闭失败', true);
    }
  };
  document.getElementById('connBody').addEventListener('click', async e => {
    const b = e.target.closest('[data-cid]');
    if (!b) return;
    b.disabled = true;
    await act(() => Bridge.call('close_connection', b.getAttribute('data-cid')));
    await refreshConns();
  });
  loadConns();
}
async function loadConns() {
  S.conns = await act(() => Bridge.call('get_connections'));
  paintConns();
}
async function refreshConns() {
  if (S.page !== 'conns') return;
  S.conns = await act(() => Bridge.call('get_connections'));
  paintConns();
}
function paintConns() {
  if (S.page !== 'conns') return;
  const body = document.getElementById('connBody');
  if (!body) return;
  const data = S.conns || { connections: [], closed: [], downloadTotal: 0, uploadTotal: 0 };
  const activeList = data.connections || [];
  const closedList = data.closed || [];
  const isClosed = S.connTab === 'closed';
  const conns = isClosed ? closedList : activeList;
  const q = S.connSearch.trim().toLowerCase();
  const cEl = document.getElementById('connCount');
  if (cEl) cEl.textContent = String(activeList.length);
  const clEl = document.getElementById('closedCount');
  if (clEl) clEl.textContent = String(closedList.length);
  document.getElementById('connSummary').textContent = '本次累计 下载 ' + fmtBytes(data.downloadTotal) + ' · 上传 ' + fmtBytes(data.uploadTotal);
  let rows = conns.filter(c => {
    if (!q) return true;
    const m = c.metadata || {};
    const ruleTxt = c.rule ? ruleTypeLabel(c.rule) : '';
    return String(m.host || '').toLowerCase().includes(q)
      || String(m.destinationIP || '').toLowerCase().includes(q)
      || String(m.process || '').toLowerCase().includes(q)
      || String(c.rule || '').toLowerCase().includes(q)
      || String(c.rulePayload || '').toLowerCase().includes(q)
      || ruleTxt.toLowerCase().includes(q)
      || String((c.chains || []).join(' ')).toLowerCase().includes(q);
  });
  if (S.connSort === 'down') {
    rows = rows.slice().sort((a, b) => (b.download || 0) - (a.download || 0));
  } else if (S.connSort === 'time') {
    rows = rows.slice().sort((a, b) => (Date.parse(a.start) || 0) - (Date.parse(b.start) || 0));
  }
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="8" class="empty">' + (conns.length ? '没有匹配的连接' : (isClosed ? '暂无已关闭的历史连接' : '当前没有活动连接')) + '</td></tr>';
    return;
  }
  body.innerHTML = rows.map(c => {
    const m = c.metadata || {};
    const host = m.host || ((m.destinationIP || '') + ':' + (m.destinationPort || ''));
    const proc = m.process ? (' [' + m.process + ']') : '';
    // mihomo chains 顺序为 [最终节点, ..., 外层策略组]，反转后按实际流量走向展示
    const chains = (c.chains || []).slice().reverse();
    const head = chains[0] || '—';
    const rest = chains.slice(1);
    const rule = c.rule ? ruleTypeLabel(c.rule) : '—';
    const payload = c.rulePayload ? String(c.rulePayload) : '';
    const net = (m.network || '').toUpperCase();
    const durTxt = isClosed && c.closedAt
      ? fmtDurSpan(c.start, c.closedAt)
      : fmtDur(c.start);
    return '<tr>' +
      '<td class="host" title="' + esc(host + proc) + '">' + esc(host) + (m.process ? '<small class="mut"> · ' + esc(m.process) + '</small>' : '') + '</td>' +
      '<td><span class="net' + (net === 'UDP' ? ' udp' : '') + '">' + esc(net || '—') + '</span></td>' +
      '<td class="rule-col" title="' + esc(rule + (payload ? ' · ' + payload : '')) + '"><span class="pill pill-ghost">' + esc(rule) + '</span>' + (payload ? '<span class="rule-pl">' + esc(payload) + '</span>' : '') + '</td>' +
      '<td class="chain" title="' + esc(chains.join(' → ')) + '"><span class="pill ' + tgtCls(head) + '">' + esc(tgtLabel(head)) + '</span>' + (rest.length ? ' → ' + esc(rest.join(' → ')) : '') + '</td>' +
      '<td class="r">' + fmtBytes(c.upload) + '</td>' +
      '<td class="r">' + fmtBytes(c.download) + '</td>' +
      '<td class="r">' + durTxt + '</td>' +
      '<td style="width:24px">' + (isClosed ? '' : '<button class="xbtn" data-cid="' + esc(c.id) + '" title="关闭此连接">' + I.x + '</button>') + '</td>' +
    '</tr>';
  }).join('');
}
function fmtDurSpan(startIso, endMs) {
  const t = Date.parse(startIso);
  if (isNaN(t)) return '—';
  let s = Math.max(0, Math.floor((endMs - t) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = n => String(n).padStart(2, '0');
  return (h ? p(h) + ':' : '') + p(m) + ':' + p(ss);
}

/* ================= rules ================= */
const RULE_ROW_LIMIT = 500;
async function enterRules(c) {
  c.innerHTML = '<div class="page"><div class="card"><div class="empty">加载中…</div></div></div>';
  const [rr, cr] = await Promise.all([
    act(() => Bridge.call('get_rules')),
    Bridge.call('get_custom_rules').catch(() => ({ rules: [] }))
  ]);
  S.rules = rr;
  S.customRules = (cr && cr.rules) || [];
  if (S.page !== 'rules') return;
  paintRulesShell(c);
}
function ruleTargetKey(p) {
  if (p === 'DIRECT') return 'DIRECT';
  if (/^REJECT/i.test(p)) return 'REJECT';
  return p || '—';
}
function ruleChipLabel(key) {
  return key === 'all' ? '全部' : (tgtLabel(key) || '—');
}
function paintRulesShell(c) {
  const rules = (S.rules && S.rules.rules) || [];
  const simple = !!(S.state && S.state.settings && S.state.settings.simple_rules);
  const customEditor = S.customRulesOpen
    ? '<div class="card">' +
        '<div class="card-h"><h3>自定义前置规则（每行一条，优先于订阅规则匹配）</h3></div>' +
        '<textarea class="code-area" id="customRulesInput" placeholder="示例：\nDOMAIN-SUFFIX,example.com,DIRECT\nDOMAIN-KEYWORD,openai,Proxy\nIP-CIDR,192.168.100.0/24,DIRECT,no-resolve">' + esc((S.customRules || []).join('\n')) + '</textarea>' +
        '<div class="import-row">' +
          '<button class="btn primary sm" id="saveCustomRules">保存并热重载</button><button class="btn sm" data-tool="rule">添加规则</button>' +
          '<button class="btn sm" id="cancelCustomRules">收起</button>' +
          '<span class="mut" style="font-size:11.5px">以 # 开头为注释，目标名需与当前策略组名一致或为 DIRECT / REJECT</span>' +
        '</div>' +
      '</div>'
    : '';

  c.innerHTML =
    '<div class="page">' +
      '<div class="cmd">' +
        '<div class="cmd-l"><h3>规则</h3><span class="pill pill-ghost" id="ruleCount">共 ' + rules.length + ' 条</span>' +
          (simple ? '<span class="pill pill-accent">极简规则生效中</span>' : '') +
          (S.customRules.length ? '<span class="pill pill-ok">自定义 ' + S.customRules.length + ' 条</span>' : '') +
          '<button class="btn sm" data-tool="lookup">分流查询</button><button class="btn sm" data-tool="apps">应用绕过</button></div>' +
        '<div class="cmd-r">' +
          '<button class="btn sm' + (S.customRulesOpen ? ' on' : '') + '" id="toggleCustomRules">自定义前置规则</button>' +
          '<div class="search">' + I.search + '<input id="ruleSearch" placeholder="搜索规则…" value="' + esc(S.ruleSearch) + '"></div>' +
        '</div>' +
      '</div>' +
      customEditor +
      '<div class="chips" id="ruleChips"></div>' +
      '<div class="card rule-list" id="ruleList"></div>' +
    '</div>';

  document.getElementById('toggleCustomRules').onclick = () => {
    S.customRulesOpen = !S.customRulesOpen;
    paintRulesShell(c);
  };
  if (S.customRulesOpen) {
    document.getElementById('cancelCustomRules').onclick = () => {
      S.customRulesOpen = false;
      paintRulesShell(c);
    };
    document.getElementById('saveCustomRules').onclick = async () => {
      const btn = document.getElementById('saveCustomRules');
      const txt = document.getElementById('customRulesInput').value || '';
      btn.disabled = true; btn.textContent = '应用中…';
      const r = await act(() => Bridge.call('set_custom_rules', txt));
      if (r && r.ok) {
        toast('已应用 ' + (r.count || 0) + ' 条自定义规则');
        S.customRulesOpen = false;
        await refreshState();
        enterRules(c);
      } else {
        if (r && r.error) toast(r.error, true);
        btn.disabled = false; btn.textContent = '保存并热重载';
      }
    };
  }
  document.getElementById('ruleSearch').addEventListener('input', e => {
    S.ruleSearch = e.target.value;
    paintRuleRows();
  });
  document.getElementById('ruleChips').addEventListener('click', e => {
    const b = e.target.closest('[data-rf]');
    if (!b) return;
    S.ruleFilter = b.getAttribute('data-rf');
    paintRuleChips();
    paintRuleRows();
  });
  paintRuleChips();
  paintRuleRows();
}
function paintRuleChips() {
  const box = document.getElementById('ruleChips');
  if (!box) return;
  const rules = (S.rules && S.rules.rules) || [];
  const counts = {};
  for (const r of rules) {
    const k = ruleTargetKey(r.proxy);
    counts[k] = (counts[k] || 0) + 1;
  }
  const keys = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  if (S.ruleFilter !== 'all' && !counts[S.ruleFilter]) S.ruleFilter = 'all';
  if (!rules.length) { box.innerHTML = ''; box.style.display = 'none'; return; }
  box.style.display = '';
  let html = '<button class="chip' + (S.ruleFilter === 'all' ? ' on' : '') + '" data-rf="all">全部 <small>' + rules.length + '</small></button>';
  html += keys.map(k =>
    '<button class="chip' + (S.ruleFilter === k ? ' on' : '') + '" data-rf="' + esc(k) + '">' + esc(ruleChipLabel(k)) + ' <small>' + counts[k] + '</small></button>'
  ).join('');
  box.innerHTML = html;
}
function paintRuleRows() {
  const box = document.getElementById('ruleList');
  if (!box) return;
  const rules = (S.rules && S.rules.rules) || [];
  if (!rules.length) { box.innerHTML = '<div class="empty">还没有规则，请先到「订阅」页导入配置</div>'; return; }
  const q = S.ruleSearch.trim().toLowerCase();
  const rf = S.ruleFilter;
  let html = '';
  let matched = 0;
  let shown = 0;
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (rf !== 'all' && ruleTargetKey(r.proxy) !== rf) continue;
    const raw = String(r.type || '');
    const type = ruleTypeLabel(r.type);
    const tgt = tgtLabel(r.proxy || '');
    const hit = !q || String(r.payload || '').toLowerCase().includes(q) || String(r.proxy || '').toLowerCase().includes(q) || String(tgt || '').toLowerCase().includes(q) || type.toLowerCase().includes(q) || raw.toLowerCase().includes(q);
    if (!hit) continue;
    matched++;
    if (shown >= RULE_ROW_LIMIT) continue;
    shown++;
    html += '<div class="rule-row">' +
      '<span class="idx">' + (i + 1) + '</span>' +
      '<span class="rt" title="' + esc(raw) + '">' + esc(type) + '</span>' +
      '<span class="payload">' + esc(r.payload || '') + '</span>' +
      '<span class="arrow">' + I.arrow + '</span>' +
      '<span class="pill ' + tgtCls(r.proxy) + '">' + esc(tgt || '—') + '</span>' +
    '</div>';
  }
  const cnt = document.getElementById('ruleCount');
  if (cnt) cnt.textContent = matched === rules.length ? ('共 ' + rules.length + ' 条') : ('显示 ' + matched + ' / 共 ' + rules.length + ' 条');
  if (matched > shown) html += '<div class="rule-more">仅显示前 ' + shown + ' 条，还有 ' + (matched - shown) + ' 条，请用搜索或筛选缩小范围</div>';
  box.innerHTML = html || '<div class="empty">没有匹配的规则</div>';
}

/* ================= logs ================= */
function enterLogs(c) {
  c.innerHTML =
    '<div class="page">' +
      '<div class="cmd">' +
        '<div class="cmd-l"><h3>内核日志</h3><span class="pill pill-ghost" id="logCount">0 行</span></div>' +
        '<div class="cmd-r">' +
          '<div class="seg" id="logLvlSeg">' +
            '<button data-lvl="all" class="' + (S.logLevel === 'all' ? 'on' : '') + '">全部</button>' +
            '<button data-lvl="info" class="' + (S.logLevel === 'info' ? 'on' : '') + '">INFO</button>' +
            '<button data-lvl="warn" class="' + (S.logLevel === 'warn' ? 'on' : '') + '">WARN</button>' +
            '<button data-lvl="err" class="' + (S.logLevel === 'err' ? 'on' : '') + '">ERR</button>' +
          '</div>' +
          '<div class="search">' + I.search + '<input id="logSearch" placeholder="过滤日志…" value="' + esc(S.logSearch) + '"></div>' +
          '<button class="btn sm" id="rawLogs">显示原文</button><button class="btn sm" data-tool="export">脱敏导出</button>' +
          '<button class="btn sm" id="logRefresh">' + I.refresh + '刷新</button>' +
          '<button class="btn sm danger" id="logClear">清空</button>' +
        '</div>' +
      '</div>' +
      '<div class="log-box" id="logBox"><div class="empty">加载中…</div></div>' +
    '</div>';
  S.privateLogs = true;
  S.logs = [];
  document.getElementById('rawLogs').onclick = async e => {
    if (S.privateLogs && !confirm('原文可能包含地址、域名或订阅凭据。仅在本机查看？')) return;
    S.privateLogs = !S.privateLogs;
    S.logs = [];
    paintLogs();
    e.currentTarget.textContent = S.privateLogs ? '显示原文' : '隐藏原文';
    await refreshLogs(true);
  };
  document.getElementById('logSearch').addEventListener('input', e => {
    S.logSearch = e.target.value;
    paintLogs();
  });
  document.getElementById('logLvlSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-lvl]');
    if (!b) return;
    S.logLevel = b.getAttribute('data-lvl');
    document.querySelectorAll('#logLvlSeg [data-lvl]').forEach(x => x.classList.toggle('on', x.getAttribute('data-lvl') === S.logLevel));
    paintLogs();
  });
  document.getElementById('logRefresh').onclick = () => refreshLogs(true);
  document.getElementById('logClear').onclick = async () => {
    if (!window.confirm('清空本地日志？')) return;
    const r = await act(() => Bridge.call('clear_logs'));
    if (r && r.ok) { S.logs = []; paintLogs(); toast('日志已清空'); }
  };
  refreshLogs(true);
}
function classifyLogLine(ln) {
  if (/level=(error|fatal)|\[ERR\]|\bERROR\b|ERR\b|FATAL/i.test(ln)) return 'err';
  if (/level=warning|\[WARN\]|WARN/i.test(ln)) return 'warn';
  return 'info';
}
async function refreshLogs(scrollToBottom) {
  if (S.page !== 'logs') return;
  try {
    const privacy = S.privateLogs;
    const r = await Bridge.call('get_logs', 300, privacy);
    if (S.page !== 'logs' || privacy !== S.privateLogs) return;
    if (!scrollToBottom && Array.isArray(r?.lines) && S.logs.length === r.lines.length && r.lines.every((s,i) => s===S.logs[i])) return;
    if (r && Array.isArray(r.lines)) S.logs = r.lines;
  } catch (e) {}
  paintLogs(scrollToBottom);
}
function paintLogs(scrollToBottom) {
  if (S.page !== 'logs') return;
  const box = document.getElementById('logBox');
  if (!box) return;
  const atBottom = scrollToBottom || (box.scrollHeight - box.scrollTop - box.clientHeight < 40);
  const q = S.logSearch.trim().toLowerCase();
  const lvl = S.logLevel;
  const filtered = [];
  for (const ln of (S.logs || [])) {
    const kind = classifyLogLine(ln);
    if (lvl !== 'all' && kind !== lvl) continue;
    if (q && !ln.toLowerCase().includes(q)) continue;
    filtered.push({ ln, kind });
  }
  const cnt = document.getElementById('logCount');
  if (cnt) cnt.textContent = filtered.length + ' 行';
  if (!filtered.length) {
    box.innerHTML = '<div class="empty">暂无日志输出</div>';
    return;
  }
  box.innerHTML = filtered.map(x => '<div class="log-line lvl-' + x.kind + '">' + esc(x.ln) + '</div>').join('');
  if (atBottom) box.scrollTop = box.scrollHeight;
}

/* ================= subscriptions ================= */
async function enterSubs(c) {
  c.innerHTML = '<div class="page"><div class="card"><div class="empty">加载中…</div></div></div>';
  await loadProfiles();
  if (S.page !== 'subs') return;
  paintSubs(c);
}
async function loadProfiles() {
  S.profiles = await act(() => Bridge.call('get_profiles'));
}
function paintSubs(c) {
  if (S.page !== 'subs') return;
  const data = S.profiles || { profiles: [] };
  const list = data.profiles || [];
  const active = list.find(p => p.active);
  const others = list.filter(p => !p.active);

  const editBoxHtml = p => (S.editingProfile === p.id)
    ? '<div class="edit-box">' +
        '<input class="text-input" id="editName" placeholder="备注名" value="' + esc(p.name) + '">' +
        '<input class="text-input" id="editUrl" type="password" autocomplete="new-password" placeholder="新订阅链接（留空保持不变）">' +
        '<div class="import-row" style="margin-top:2px">' +
          '<button class="btn primary sm" id="saveEditProf">保存</button>' +
          '<button class="btn sm" id="cancelEditProf">取消</button>' +
        '</div>' +
      '</div>'
    : '';

  const activeCard = active
    ? '<div class="card">' +
        '<div class="card-h"><h3>当前订阅</h3><span class="pill pill-ok">使用中</span></div>' +
        '<div class="pf-name">' + esc(active.name) + '</div>' +
        '<div class="pf-meta">' + (active.source === 'url' ? '订阅链接' : '本地文件') + ' · ' + active.node_count + ' 个节点' + (active.provider_count ? ' · ' + active.provider_count + ' 节点集' : '') + ' · ' + active.rule_count + ' 条规则' + ((S.state && S.state.settings && S.state.settings.simple_rules) ? '（已启用极简规则）' : '') + '</div>' +
        '<div class="pf-meta mut">更新于 ' + fmtTime(active.updated_at) + (active.url ? '<span> · ' + esc(maskUrl(active.url)) + '</span>' : '') + '</div>' +
        renderUserinfo(active.userinfo) +
        editBoxHtml(active) +
        '<div class="pf-actions">' +
          (active.source === 'url' ? '<button class="btn primary" id="updActive">' + I.refresh + '更新订阅</button>' : '') +
          '<button class="btn" id="editActive">编辑</button>' +
          '<button class="btn" id="reselectActive">重新导入</button>' +
          '<button class="btn danger" id="delActive">删除</button>' +
        '</div>' +
      '</div>'
    : '<div class="card">' +
        '<div class="card-h"><h3>当前订阅</h3></div>' +
        '<div class="empty" style="padding:18px 4px">粘贴订阅链接或选择本地 YAML 文件后即可使用</div>' +
      '</div>';

  const importCard =
    '<div class="card">' +
      '<div class="card-h"><h3>导入新订阅</h3></div>' +
      '<input class="text-input" id="subUrl" type="password" placeholder="粘贴订阅链接，例如 https://example.com/subscribe?token=…" autocomplete="off">' +
      '<input class="text-input" id="subName" placeholder="备注名（可选）" autocomplete="off" style="margin-top:8px">' +
      '<div class="import-row">' +
        '<button class="btn primary" id="importUrl">从链接导入</button>' +
        '<button class="btn" id="importFile">选择本地 .yaml 文件</button>' +
        '<label class="chk-inline" title="直连失败时本就会自动回退代理；勾选可强制优先走本地代理"><input type="checkbox" id="importViaProxy"> 优先走代理</label>' +
      '</div>' +
      '<div class="pf-meta mut" style="margin-top:12px">支持 Clash / mihomo YAML、Base64 订阅及常见节点 URI 列表；直连失败时自动回退本地代理拉取。</div>' +
    '</div>';

  const othersCard = others.length
    ? '<div class="card"><div class="card-h"><h3>其他订阅（' + others.length + '）</h3></div>' +
        others.map(p =>
          '<div class="prof-item">' +
            '<div class="pi-main"><div class="pi-name">' + esc(p.name) + '</div>' +
            '<div class="pi-sub">' + (p.source === 'url' ? '订阅链接' : '本地文件') + ' · ' + p.node_count + ' 个节点 · ' + p.rule_count + ' 条规则 · 更新于 ' + fmtTime(p.updated_at) + '</div>' +
            renderUserinfo(p.userinfo) +
            editBoxHtml(p) +
            '</div>' +
            '<div class="pi-act">' +
              '<button class="btn primary sm" data-use="' + esc(p.id) + '">设为当前</button>' +
              '<button class="btn sm" data-edit="' + esc(p.id) + '">编辑</button>' +
              (p.source === 'url' ? '<button class="btn sm" data-upd="' + esc(p.id) + '">' + I.refresh + '</button>' : '') +
              '<button class="btn danger sm" data-del="' + esc(p.id) + '">删除</button>' +
            '</div>' +
          '</div>'
        ).join('') +
      '</div>'
    : '';

  const autoUpdate = S.state && S.state.settings ? !!S.state.settings.auto_update : true;

  c.innerHTML =
    '<div class="page">' +
      '<div class="subs-grid">' + activeCard + importCard + '</div>' +
      othersCard +
      '<div class="card set-row"><div><b>自动更新订阅</b><div class="sb">按订阅更新间隔（默认每 24 小时）在后台自动拉取最新配置</div></div><button class="switch' + (autoUpdate ? ' on' : '') + '" id="swAutoUpdate"><i></i></button></div>' +
    '</div>';

  const upd = document.getElementById('updActive');
  if (upd) upd.onclick = () => updateProfile(active.id, upd);
  const editActive = document.getElementById('editActive');
  if (editActive) editActive.onclick = () => { S.editingProfile = (S.editingProfile === active.id ? null : active.id); paintSubs(c); };
  const reselect = document.getElementById('reselectActive');
  if (reselect) reselect.onclick = () => importLocalFile();
  const delActive = document.getElementById('delActive');
  if (delActive) delActive.onclick = () => deleteProfile(active.id);
  document.getElementById('importUrl').onclick = () => importUrl();
  document.getElementById('importFile').onclick = () => importLocalFile();
  document.getElementById('swAutoUpdate').onclick = async () => {
    const r = await act(() => Bridge.call('set_setting', 'auto_update', !autoUpdate));
    if (r) { await refreshState(); paintSubs(c); }
  };
  const saveEdit = document.getElementById('saveEditProf');
  if (saveEdit) {
    saveEdit.onclick = async () => {
      const pid = S.editingProfile;
      const nm = (document.getElementById('editName').value || '').trim();
      const u = (document.getElementById('editUrl').value || '').trim();
      const r = await act(() => Bridge.call('edit_profile', pid, nm, u));
      if (r && r.ok) {
        S.editingProfile = null;
        toast('已保存修改');
        await refreshState();
        await refreshSubsView();
      } else if (r && r.error) toast(r.error, true);
    };
    document.getElementById('cancelEditProf').onclick = () => { S.editingProfile = null; paintSubs(c); };
  }
  if (othersCard) {
    c.querySelectorAll('[data-use]').forEach(b => b.onclick = () => selectProfile(b.getAttribute('data-use')));
    c.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
      const pid = b.getAttribute('data-edit');
      S.editingProfile = (S.editingProfile === pid ? null : pid);
      paintSubs(c);
    });
    c.querySelectorAll('[data-upd]').forEach(b => b.onclick = () => updateProfile(b.getAttribute('data-upd'), b));
    c.querySelectorAll('[data-del]').forEach(b => b.onclick = () => deleteProfile(b.getAttribute('data-del')));
  }
}
function maskUrl(u) {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.host : '链接已隐藏'; } catch (e) { return '链接已隐藏'; }
}
async function refreshSubsView() {
  await loadProfiles();
  if (S.page === 'subs') paintSubs(document.getElementById('content'));
}
async function importUrl() {
  const urlEl = document.getElementById('subUrl');
  const nameEl = document.getElementById('subName');
  const viaProxy = !!(document.getElementById('importViaProxy') && document.getElementById('importViaProxy').checked);
  const url = (urlEl.value || '').trim();
  if (!url) { toast('请先粘贴订阅链接', true); return; }
  if (!/^https?:\/\//i.test(url)) { toast('订阅链接需以 http:// 或 https:// 开头', true); return; }
  const btn = document.getElementById('importUrl');
  btn.disabled = true; btn.textContent = '导入中…';
  const r = await act(() => Bridge.call('import_profile_url', url, (nameEl.value || '').trim(), viaProxy ? true : null));
  if (r && r.ok) { toast('订阅导入成功'); await loadProxies(); await refreshState(); await refreshSubsView(); }
  else if (r && r.error) toast(r.error, true);
  if (document.getElementById('importUrl')) { btn.disabled = false; btn.textContent = '从链接导入'; }
}
async function importLocalFile() {
  const r = await act(() => Bridge.call('import_profile_file'));
  if (!r || r.canceled) return;
  if (r.ok) { toast('配置导入成功'); await loadProxies(); await refreshState(); await refreshSubsView(); }
  else if (r.error) toast(r.error, true);
}
async function updateProfile(id, btn) {
  if (btn) { btn.disabled = true; btn.classList.add('spin'); }
  const r = await act(() => Bridge.call('update_profile', id));
  if (r) {
    if (r.ok) toast('订阅已更新'); else if (r.error) toast(r.error, true);
  }
  await loadProxies(); await refreshState(); await refreshSubsView();
}
async function selectProfile(id) {
  const r = await act(() => Bridge.call('select_profile', id));
  if (r) {
    if (r.ok) { toast('已切换订阅'); await loadProxies(); await refreshState(); }
    else if (r.error) toast(r.error, true);
  }
  await refreshSubsView();
}
async function deleteProfile(id) {
  if (!window.confirm('删除此订阅及其本地配置？删除当前订阅可能中断连接。')) return;
  const r = await act(() => Bridge.call('delete_profile', id));
  if (r) {
    if (r.ok) { toast('已删除'); await loadProxies(); await refreshState(); }
    else if (r.error) toast(r.error, true);
  }
  await refreshSubsView();
}

/* ================= settings ================= */
function geoPillsHtml() {
  return (S.geoFiles || []).map(f =>
    f.exists
      ? '<span class="pill pill-ok">' + esc(f.name) + ' · ' + fmtBytes(f.size) + '</span>'
      : '<span class="pill pill-ghost">' + esc(f.name) + ' · 未安装</span>'
  ).join('');
}
function enterSettings(c) {
  paintSettings(c);
  const pills = c.querySelector('.geo-pills');
  Bridge.call('get_geodata_status').then(r => {
    if (r && Array.isArray(r.files)) {
      if (!pills?.isConnected) return;
      S.geoFiles = r.files;
      pills.innerHTML = geoPillsHtml();
    }
  }).catch(() => {});
}
function paintSettings(c) {
  if (S.page !== 'settings') return;
  const st = S.state;
  if (!st) { c.innerHTML = '<div class="page"><div class="card"><div class="empty">加载中…</div></div></div>'; return; }
  const s = st.settings || {};
  const update = S.coreUpdate || {};
  const coreLabel = st.core_tag ? '独立版 ' + st.core_tag : '内置版 ' + (st.core_bundled || '—');
  const coreAction = S.coreBusy || (update.url ? '下载内核包' : update.tag ? '切换内核' : '检查更新');
  const listenHost = s.allow_lan ? '0.0.0.0' : '127.0.0.1';
  const curTheme = s.theme || 'light';

  const installed = st.tun_service > 0;
  const upgrade = installed && st.service_version > 0 && st.service_version < st.service_latest;
  const tunRow = IS_AND ? '' :
    '<div class="srow"><div><b>Windows 服务模式</b><div class="sb">' +
      (st.tun_service === -1 ? '服务不可访问，请检查当前账户权限' : installed ?
        (st.tun_service === 4 ? '运行中' : '已安装，开启 TUN 时启动') : '首次安装需管理员授权，之后无需提权重启') +
      (installed && st.service_version ? ' · v' + st.service_version + (upgrade ? ' · 有新版 v' + st.service_latest : ' · 已是最新') : '') +
      '</div></div>' +
      (upgrade ? '<button class="btn sm" id="tunUpgrade"' + (S.serviceBusy ? ' disabled' : '') + '>升级服务</button>' : '') +
      '<button class="btn sm" id="tunService"' + (s.tun_mode || S.serviceBusy ? ' disabled' : '') + '>' +
      (S.serviceBusy ? '处理中…' : installed ? '卸载服务' : '安装服务') + '</button></div>' +
    '<div class="srow"><div><b>TUN 虚拟网卡模式</b><div class="sb">接管终端、UDP 等未使用系统代理的流量</div></div>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
        (!st.is_admin && !installed ? '<button class="btn sm" id="btnAdmin">提权重启</button>' : '') +
        '<button class="switch' + (s.tun_mode ? ' on' : '') + '" id="swTun"' + (S.serviceBusy ? ' disabled' : '') + '><i></i></button>' +
      '</div></div>' +
    '<div class="srow"><div><b>屏蔽 QUIC (UDP 443)</b><div class="sb">拒绝浏览器 HTTP/3 走易丢包的 UDP 443，强制回落稳定的 TCP HTTPS（开 TUN 推荐）</div></div>' +
      '<button class="switch' + (s.block_quic ? ' on' : '') + '" id="swBlockQuic"><i></i></button></div>';

  const startCard = IS_AND ? '' :
      '<div class="card">' +
        '<div class="card-h"><h3>启动与托盘</h3></div>' +
        '<div class="srow"><div><b>开机自启</b><div class="sb">登录 Windows 后自动运行 Clash Lite</div></div><button class="switch' + (s.auto_start ? ' on' : '') + '" id="swAutoStart"><i></i></button></div>' +
        '<div class="srow"><div><b>启动时自动开启系统代理</b><div class="sb">内核就绪后自动启用系统代理（开启 TUN 时自动跳过，避免冲突）</div></div><button class="switch' + (s.auto_system_proxy ? ' on' : '') + '" id="swAutoSys"><i></i></button></div>' +
        '<div class="srow"><div><b>启动时最小化到托盘</b><div class="sb">不弹出主窗口，只显示右下角托盘图标</div></div><button class="switch' + (s.start_hidden ? ' on' : '') + '" id="swStartHidden"><i></i></button></div>' +
        '<div class="srow"><div><b>关闭窗口时最小化到托盘</b><div class="sb">点 × 不退出程序，内核继续在后台运行</div></div><button class="switch' + (s.close_to_tray ? ' on' : '') + '" id="swCloseToTray"><i></i></button></div>' +
        '<div class="srow"><div><b>关联 clash:// 一键导入协议</b><div class="sb">在浏览器点击机场「一键导入 Clash」时自动唤起本程序导入订阅</div></div><button class="switch' + (s.url_scheme ? ' on' : '') + '" id="swUrlScheme"><i></i></button></div>' +
      '</div>';

  const appMode = s.app_proxy_mode || 'all';
  const appListSaved = Array.isArray(s.app_proxy_list) ? s.app_proxy_list : [];
  const appModeText = appMode === 'blacklist' ? ('绕过 ' + appListSaved.length + ' 个应用') : (appMode === 'whitelist' ? ('仅代理 ' + appListSaved.length + ' 个应用') : '代理全部应用');
  const androidAppCard = !IS_AND ? '' :
      '<div class="card">' +
        '<div class="card-h"><h3>分应用代理</h3><span class="pill pill-ghost">' + esc(appModeText) + '</span></div>' +
        '<div class="srow"><div><b>应用分流模式</b><div class="sb">控制哪些 App 走 VPN（银行/国内网购可加入绕过名单）</div></div>' +
          '<button class="btn sm" id="toggleAppPicker">' + (S.appPickerOpen ? '收起列表' : '配置应用') + '</button></div>' +
        (S.appPickerOpen ? '<div class="app-picker" id="appPickerBody"></div>' : '') +
      '</div>';

  const geoPills = geoPillsHtml();

  const openBtn = IS_AND ? '' : '<button class="btn" id="openData">打开</button>';
  c.innerHTML =
    '<div class="page">' + (IS_AND ? '' :
      '<div class="desk-tools"><button data-tool="apps">国内应用绕过</button><button data-tool="diag">网络诊断</button><button data-tool="backup">加密备份</button><button data-tool="restore">恢复备份</button></div>') +
    '<div class="set-grid">' +
      '<div class="card">' +
        '<div class="card-h"><h3>代理</h3></div>' +
        '<div class="srow"><div><b>混合端口</b><div class="sb">HTTP 与 SOCKS5 共用端口（' + listenHost + ':' + esc(st.mixed_port) + '），修改后自动重启内核</div></div>' +
          '<div style="display:flex;gap:6px;align-items:center"><input class="text-input" id="portInput" style="width:74px;text-align:center;padding:6px 8px" value="' + esc(st.mixed_port) + '"><button class="btn" id="portApply">应用</button></div></div>' +
        '<div class="srow"><div><b>' + (IS_AND ? 'VPN 代理' : '系统代理') + '</b><div class="sb">' + (IS_AND ? '开启后通过 VPN 接管本机全部流量（含 IPv6，首次需授权）' : '自动设置 Windows 系统代理，退出时恢复原设置') + '</div></div><button class="switch' + (st.system_proxy ? ' on' : '') + '" id="swSys" ' + (st.core_running ? '' : 'disabled') + '><i></i></button></div>' +
        tunRow +
        '<div class="srow"><div><b>允许局域网连接</b><div class="sb">绑定 0.0.0.0 供同一 Wi-Fi 下的设备共享代理（仅限可信局域网）</div></div><button class="switch' + (s.allow_lan ? ' on' : '') + '" id="swLan"><i></i></button></div>' +
        '<div class="srow"><div><b>极简规则</b><div class="sb">内网和国内直连，其余交给代理组。应用绕过和自定义规则仍优先，修改后自动重载</div></div><button class="switch' + (s.simple_rules ? ' on' : '') + '" id="swSimpleRules"><i></i></button></div>' +
      '</div>' +
      startCard +
      androidAppCard +
      '<div class="card">' +
        '<div class="card-h"><h3>内核与外观</h3></div>' +
        '<div class="srow"><div><b>界面主题</b><div class="sb">支持浅色「云白」、深色「夜蓝」或跟随系统</div></div>' +
          '<div class="seg" id="themeSeg">' +
            '<button data-theme="light" class="' + (curTheme === 'light' ? 'on' : '') + '">浅色</button>' +
            '<button data-theme="dark" class="' + (curTheme === 'dark' ? 'on' : '') + '">深色</button>' +
            '<button data-theme="system" class="' + (curTheme === 'system' ? 'on' : '') + '">自动</button>' +
          '</div></div>' +
        '<div class="srow"><div><b>mihomo 内核</b><div class="sb" id="coreInfo">' + (st.core_running ? '运行中' : '未运行') + ' · ' + esc(st.core_version || '—') + (st.controller_port ? ' · 控制端口 ' + esc(st.controller_port) : '') + '</div></div>' +
          '<div style="display:flex;gap:8px"><button class="btn" id="restartCore">重启内核</button></div></div>' +
        '<div class="srow"><div><b>内核更新</b><div class="sb">' + esc(coreLabel) + '</div><div class="sb">' +
          esc(update.note || (IS_AND ? '安装同签名内核包后，检查并切换' : '从 GitHub 获取 mihomo 官方稳定版')) + '</div></div>' +
          '<div style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px"><button class="btn sm" id="coreUpdate"' +
          (S.coreBusy ? ' disabled' : '') + '>' + coreAction + '</button>' +
          (st.core_tag ? '<button class="btn sm" id="coreReset"' + (S.coreBusy ? ' disabled' : '') + '>恢复内置</button>' : '') + '</div></div>' +
        '<div class="srow"><div><b>Geo 规则数据库</b><div class="sb">支持 GEOIP / GEOSITE 现代分流规则，更新时自动走本地代理</div><div class="geo-pills">' + geoPills + '</div></div>' +
          '<button class="btn' + (S.updatingGeo ? ' spin' : '') + '" id="updateGeo"' + (S.updatingGeo ? ' disabled' : '') + '>' + I.refresh + (S.updatingGeo ? '更新中…' : '更新 Geo') + '</button></div>' +
        '<div class="srow"><div><b>数据目录</b><div class="sb">配置文件、日志与运行缓存</div></div>' +
          '<div style="display:flex;gap:8px;align-items:center"><span class="val" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">' + esc(s.data_dir || '') + '</span>' + openBtn + '</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-h"><h3>关于</h3></div>' +
        '<div class="srow"><div><b>Clash Lite</b><div class="sb">v' + esc(st.app_version || '—') + ' · Windows 轻量客户端</div></div><span class="val">' + (IS_AND ? 'Android 版' : 'Windows 桌面版') + '</span></div>' +
        '<div class="srow"><div><b>配置文件位置</b><div class="sb">数据目录可能含私钥。迁移订阅请使用加密备份</div></div></div>' +
      '</div>' +
    '</div></div>';

  document.getElementById('swSys').onclick = toggleSystemProxy;
  document.getElementById('portApply').onclick = async () => {
    const raw = document.getElementById('portInput').value.trim();
    const v = /^\d{4,5}$/.test(raw) ? Number(raw) : 0;
    if (!v || v < 1024 || v > 65535) { toast('端口需在 1024 ~ 65535 之间', true); return; }
    if (v === Number(S.state.mixed_port)) return;
    if (!window.confirm('修改端口会重启内核并短暂断开连接，继续吗？')) return;
    const r = await act(() => Bridge.call('set_port', v));
    if (r) { if (r.ok) { toast('端口已切换为 ' + v); await refreshState(); paintSettings(c); } else toast(r.error || '设置失败', true); }
  };
  document.getElementById('themeSeg').addEventListener('click', async e => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    const th = b.getAttribute('data-theme');
    applyTheme(th);
    const r = await act(() => Bridge.call('set_theme', th));
    if (r && r.ok) { await refreshState(); paintSettings(c); }
  });

  const bindSw = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.onclick = async () => {
      const cur = !!(S.state.settings && S.state.settings[key]);
      if (!cur && key === 'allow_lan' && !window.confirm('允许同一局域网的设备使用此代理？请仅在可信网络开启。')) return;
      const r = await act(() => Bridge.call('set_setting', key, !cur));
      if (r) {
        if (r.ok) {
          if (key === 'simple_rules') toast(!cur ? '极简规则已开启，规则已精简为 7 条' : '已恢复订阅原规则');
          if (key === 'block_quic') toast(!cur ? '已屏蔽 QUIC (UDP 443)' : '已恢复 QUIC (UDP 443)');
          if (key === 'url_scheme') toast(!cur ? '已关联 clash:// 一键导入协议' : '已取消 clash:// 协议关联');
          await refreshState(); paintSettings(c);
        } else toast(r.error || '设置失败', true);
      }
    };
  };
  bindSw('swLan', 'allow_lan');
  const tun = document.getElementById('swTun');
  if (tun) tun.onclick = async () => {
    if (tun.disabled) return;
    tun.disabled = true;
    const r = await act(() => Bridge.call('set_setting', 'tun_mode', !s.tun_mode));
    if (r) toast(r.ok ? (s.tun_mode ? 'TUN 已关闭' : 'TUN 已开启') : r.error, !r.ok);
    await refreshState();
    if (S.page === 'settings') paintSettings(c);
  };
  bindSw('swAutoStart', 'auto_start');
  bindSw('swAutoSys', 'auto_system_proxy');
  bindSw('swStartHidden', 'start_hidden');
  bindSw('swCloseToTray', 'close_to_tray');
  bindSw('swSimpleRules', 'simple_rules');
  bindSw('swBlockQuic', 'block_quic');
  bindSw('swUrlScheme', 'url_scheme');

  const geoBtn = document.getElementById('updateGeo');
  if (geoBtn) {
    geoBtn.onclick = async () => {
      if (S.updatingGeo) return;
      S.updatingGeo = true;
      paintSettings(c);
      try {
        const r = await act(() => Bridge.call('update_geodata'));
        if (r && r.ok) toast('已更新: ' + (r.updated || []).join(', '));
        else if (r && r.error) toast(r.error, true);
        const stGeo = await Bridge.call('get_geodata_status').catch(() => null);
        if (stGeo && Array.isArray(stGeo.files)) S.geoFiles = stGeo.files;
      } finally {
        S.updatingGeo = false;
        if (S.page === 'settings') paintSettings(c);
      }
    };
  }

  const service = document.getElementById('tunService');
  const updateService = document.getElementById('tunUpgrade');
  if (service) service.onclick = () => changeService(false);
  if (updateService) updateService.onclick = () => changeService(true);
  async function changeService(update) {
    if (S.serviceBusy) return;
    S.serviceBusy = true;
    paintSettings(c);
    try {
      const r = await act(() => update ? Bridge.call('update_tun_service') : Bridge.call('manage_tun_service', !installed));
      if (r && r.ok) toast(update ? '服务已升级' : installed ? '服务已卸载' : '服务已安装，现在可以开启 TUN');
      else if (r) toast(r.error, true);
      await refreshState();
    } finally {
      S.serviceBusy = false;
      if (S.page === 'settings') paintSettings(c);
    }
  };
  const btnAdmin = document.getElementById('btnAdmin');
  if (btnAdmin) {
    btnAdmin.onclick = async () => {
      const r = await act(() => Bridge.call('restart_as_admin'));
      if (r && !r.ok && r.error) toast(r.error, true);
    };
  }

  async function changeCore(reset) {
    if (S.coreBusy) return;
    const switching = reset || update.tag;
    S.coreBusy = switching ? '切换中…' : update.url ? '打开中…' : '检查中…';
    paintSettings(c);
    try {
      if (switching) {
        const r = await Bridge.call('switch_core', reset ? '' : update.tag);
        if (!r.ok) throw new Error(r.error);
        S.coreUpdate = {};
        toast(reset ? '已恢复内置内核' : '已切换到 ' + update.tag);
        await refreshState();
        await loadProxies();
      } else if (update.url) {
        await Bridge.call('download_core', update.url);
        S.coreUpdate = {note: '安装完成后返回，点击检查更新'};
      } else {
        const r = await Bridge.call('check_core_update');
        if (!r.ok) throw new Error(r.error);
        const tag = IS_AND ? r.installed !== st.core_tag && r.installed : r.available && r.version;
        S.coreUpdate = tag ? {tag, note: tag + ' 可用，切换会短暂断开连接'} :
          r.url ? {url: r.url, note: r.version + ' 可用，下载后请安装'} :
          {note: IS_AND ? '暂无更新的独立内核包' : '已是最新稳定版'};
      }
    } catch (e) {
      S.coreUpdate = {note: e.message || '操作失败，请重试'};
      await refreshState();
    } finally {
      S.coreBusy = '';
      if (S.page === 'settings') paintSettings(c);
    }
  }
  document.getElementById('coreUpdate').onclick = () => changeCore(false);
  const reset = document.getElementById('coreReset');
  if (reset) reset.onclick = () => changeCore(true);
  document.getElementById('restartCore').onclick = async () => {
    const b = document.getElementById('restartCore');
    if (S.state.core_running && !window.confirm('重启内核会短暂中断连接，继续吗？')) return;
    b.disabled = true; b.textContent = '重启中…';
    const r = await act(() => Bridge.call('restart_core'));
    if (r && r.ok) toast('内核已重启');
    else if (r && r.error) toast(r.error, true);
    await refreshState();
    if (S.page === 'settings') paintSettings(c);
  };
  const openDataEl = document.getElementById('openData');
  if (openDataEl) openDataEl.onclick = () => Bridge.call('open_data_dir').catch(() => {});

  if (IS_AND) {
    const togApp = document.getElementById('toggleAppPicker');
    if (togApp) {
      togApp.onclick = async () => {
        S.appPickerOpen = !S.appPickerOpen;
        if (S.appPickerOpen) {
          S.appModeDraft = appMode;
          S.appSelectedDraft = new Set(appListSaved);
          paintSettings(c);
          if (!S.installedApps) {
            const res = await act(() => Bridge.call('get_installed_apps'));
            S.installedApps = (res && res.apps) || [];
          }
          paintAppPicker(c);
        } else {
          paintSettings(c);
        }
      };
    }
    if (S.appPickerOpen) paintAppPicker(c);
  }
}

function paintAppPicker(c) {
  const box = document.getElementById('appPickerBody');
  if (!box) return;
  if (!S.installedApps) {
    box.innerHTML = '<div class="empty" style="padding:14px">正在读取已安装应用…</div>';
    return;
  }
  const q = S.appSearch.trim().toLowerCase();
  const filtered = S.installedApps.filter(a => !q || a.name.toLowerCase().includes(q) || a.pkg.toLowerCase().includes(q));
  box.innerHTML =
    '<div class="seg" id="appModeSeg">' +
      '<button data-am="all" class="' + (S.appModeDraft === 'all' ? 'on' : '') + '">全部代理</button>' +
      '<button data-am="blacklist" class="' + (S.appModeDraft === 'blacklist' ? 'on' : '') + '">绕过所选</button>' +
      '<button data-am="whitelist" class="' + (S.appModeDraft === 'whitelist' ? 'on' : '') + '">仅代理所选</button>' +
    '</div>' +
    (S.appModeDraft !== 'all'
      ? '<div class="search" style="width:100%">' + I.search + '<input id="appSearchInput" placeholder="搜索应用名或包名…" value="' + esc(S.appSearch) + '"></div>' +
        '<div class="app-list" id="appListRows">' +
          (filtered.map(a =>
            '<label class="app-row"><input type="checkbox" data-pkg="' + esc(a.pkg) + '"' + (S.appSelectedDraft.has(a.pkg) ? ' checked' : '') + '><span>' + esc(a.name) + '</span><small>' + esc(a.pkg) + '</small></label>'
          ).join('') || '<div class="empty" style="padding:14px">没有匹配的应用</div>') +
        '</div>'
      : '') +
    '<div class="import-row" style="margin-top:2px">' +
      '<button class="btn primary sm" id="saveAppProxy">保存并应用</button>' +
      '<span class="mut" style="font-size:11px">已选 ' + S.appSelectedDraft.size + ' 个应用</span>' +
    '</div>';

  box.querySelector('#appModeSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-am]');
    if (!b) return;
    S.appModeDraft = b.getAttribute('data-am');
    paintAppPicker(c);
  });
  const searchInp = box.querySelector('#appSearchInput');
  if (searchInp) {
    searchInp.addEventListener('input', e => {
      S.appSearch = e.target.value;
      const pos = e.target.selectionStart;
      paintAppPicker(c);
      const next = document.getElementById('appSearchInput');
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (_) {} }
    });
  }
  const rowsEl = box.querySelector('#appListRows');
  if (rowsEl) {
    rowsEl.addEventListener('change', e => {
      const cb = e.target.closest('[data-pkg]');
      if (!cb) return;
      const pkg = cb.getAttribute('data-pkg');
      if (cb.checked) S.appSelectedDraft.add(pkg);
      else S.appSelectedDraft.delete(pkg);
      const cnt = box.querySelector('.import-row .mut');
      if (cnt) cnt.textContent = '已选 ' + S.appSelectedDraft.size + ' 个应用';
    });
  }
  box.querySelector('#saveAppProxy').onclick = async () => {
    if (S.appModeDraft === 'whitelist' && !S.appSelectedDraft.size) return toast('请至少选择一个已安装的应用', true);
    const r = await act(() => Bridge.call('set_app_proxy', S.appModeDraft, Array.from(S.appSelectedDraft)));
    if (r && r.ok) {
      toast('分应用代理设置已保存');
      S.appPickerOpen = false;
      await refreshState();
      paintSettings(c);
    } else if (r && r.error) toast(r.error, true);
  };
}

/* ================= live state ================= */
let liveTimer = null;
let liveInflight = false;
let stateTicket = 0, proxyTicket = 0;
async function loadProxies() {
  const ticket = ++proxyTicket;
  const result = await act(() => Bridge.call('get_proxies'));
  if (ticket === proxyTicket && result) S.proxies = result;
}
async function refreshState() {
  try {
    const ticket = ++stateTicket;
    const st = await Bridge.call('get_state');
    if (!st || !st.settings || ticket !== stateTicket) return;
    const previous = S.state;
    if (st.network_warning && previous && st.network_warning !== previous.network_warning) toast(st.network_warning,true);
    S.state = st;
    if (previous && (previous.profile?.id !== st.profile?.id ||
        previous.profile?.updated_at !== st.profile?.updated_at || previous.core_running !== st.core_running)) {
      S.group = null;
      S.proxies = null;
      await loadProxies();
      if (ticket !== stateTicket) return;
      if (S.page === 'nodes') paintNodesShell();
      if (S.page === 'subs' && !S.editingProfile && !document.getElementById('subUrl')?.value &&
          !document.getElementById('subName')?.value && !document.getElementById('importViaProxy')?.checked) await refreshSubsView();
    }
    if (st.settings && st.settings.theme) applyTheme(st.settings.theme);
    paintSide();
    if (previous && previous.mode !== st.mode && !S.changingMode) {
      S.group = st.mode === 'global' ? 'GLOBAL' : null;
      await loadProxies();
      if (S.page === 'nodes') paintNodesShell();
    }
    if (S.page === 'overview') paintOverview();
    if (S.page === 'settings' && document.getElementById('restartCore')) {
      const sys = document.getElementById('swSys');
      if (sys) {
        sys.classList.toggle('on', !!st.system_proxy);
        sys.disabled = !st.core_running || !!S.changingProxy;
        sys.setAttribute('aria-pressed', String(!!st.system_proxy));
      }
      const tun = document.getElementById('swTun');
      if (tun && !tun.disabled && tun.classList.contains('on') !== !!st.settings.tun_mode) {
        paintSettings(document.getElementById('content'));
      }
      const ci = document.getElementById('coreInfo');
      if (ci) ci.textContent = (st.core_running ? '运行中' : '未运行') + ' · ' + (st.core_version || '—') + (st.controller_port ? ' · 控制端口 ' + st.controller_port : '');
    }
  } catch (e) { /* keep silent during polling */ }
}
function startLive() {
  if (liveTimer) clearInterval(liveTimer);
  liveTimer = setInterval(async () => {
    if (document.hidden || liveInflight) return;
    liveInflight = true;
    try {
      await refreshState();
      if (S.state && S.state.core_running && (!S.proxies || !S.proxies.groups || !S.proxies.groups.length)) {
        await loadProxies();
        if (S.page === 'nodes') paintNodesShell();
        if (S.page === 'overview') paintOverview();
      }
      const cn = S.state && S.state.current_node;
      if (S.page === 'overview' && S.state?.mode !== 'direct' && S.state?.core_running && cn && !cn.delay &&
          !S.testing[cn.group] && !['DIRECT', 'REJECT', 'REJECT-DROP'].includes(cn.name) &&
          Date.now() - lastProbe >= 30000) testSingleNode(cn.name, true);
      if (S.page === 'conns') await refreshConns();
      if (S.page === 'logs') await refreshLogs(false);
    } finally {
      liveInflight = false;
    }
  }, 1000);
}
document.addEventListener('visibilitychange', () => {
  Bridge.call('set_ui_visible', !document.hidden).catch(() => {});
  if (!document.hidden) refreshState();
});

/* ================= boot ================= */
async function boot() {
  mountShell();
  document.querySelectorAll('#nav .nav-item').forEach(b => b.classList.toggle('active', b.getAttribute('data-nav') === 'overview'));
  await refreshState();
  await loadProxies();
  if (!S.state) throw new Error('无法读取内核状态，请重试');
  if (S.state?.tun_warning) toast(S.state.tun_warning, true);
  const initPage = Q.get('page');
  navigate(Object.prototype.hasOwnProperty.call(PAGES, initPage) ? initPage : 'overview');
  startLive();
}

window.addEventListener('DOMContentLoaded', () => {
  const start = () => boot().catch(e => {
    const app = document.getElementById('app');
    if (app) {
      app.className = 'loading';
      app.textContent = '启动失败，请检查本地服务';
      const retry = document.createElement('button');
      retry.className = 'btn primary';
      retry.textContent = '重新连接';
      retry.onclick = start;
      app.appendChild(retry);
    }
  });
  if (PLAT === 'mock') {
    const sc = document.createElement('script');
    sc.src = 'mock.js';
    sc.onload = start;
    sc.onerror = () => { document.getElementById('app').textContent = '预览模式需要 mock.js'; };
    document.head.appendChild(sc);
  } else {
    start();
  }
});

// Desktop actions use short-lived native dialogs. Never cache passwords in application state.
document.addEventListener('copy', e => {
  const target = document.activeElement;
  if (target?.type === 'password' || (S.page === 'logs' && !S.privateLogs) ||
      S.page === 'conns' || target?.id === 'customRulesInput') {
    if (!confirm('所选内容可能包含隐私信息。确定复制到系统剪贴板？')) e.preventDefault();
  }
});
function deskDialog(title, content, submit, fn) {
  const el = document.createElement('dialog');
  el.className = 'desk-dialog';
  el.setAttribute('aria-label', title);
  el.innerHTML = '<form><header><h2>' + esc(title) + '</h2><button type="button" class="btn sm" aria-label="关闭">×</button></header>' +
    content + '<div role="status" class="desk-result"></div><footer><button class="btn primary">' + esc(submit) + '</button></footer></form>';
  document.body.appendChild(el);
  const form = el.querySelector('form'), ok = el.querySelector('footer button'), close = el.querySelector('header button');
  const note = el.querySelector('.desk-result');
  close.onclick = () => el.close();
  el.oncancel = e => { if (ok.disabled) e.preventDefault(); };
  el.onclose = () => { form.reset(); el.remove(); };
  form.onsubmit = async e => {
    e.preventDefault();
    if (ok.disabled) return;
    ok.disabled = close.disabled = true;
    note.textContent = '处理中…';
    try {
      await fn(el,note);
    } catch (err) {
      note.textContent = err.message || '操作失败';
    } finally { ok.disabled = close.disabled = false; }
  };
  el.showModal();
  return el;
}
async function deskCall(method,...args) {
  const r = await Bridge.call(method,...args);
  if (r?.canceled) return null;
  if (!r?.ok) throw Error(r?.error || '操作失败，请稍后重试');
  return r;
}
async function showDesktopTool(tool) {
  if (tool==='tun') {
    const on = !S.state.settings.tun_mode;
    if (!confirm((on?'开启':'关闭')+' TUN 将重启内核，现有连接可能短暂中断。继续？')) return;
    await deskCall('set_setting','tun_mode',on);
    await refreshState();
  }
  if (tool==='diag') {
    const local=await deskCall('check_network',false);
    const lines = r => Object.entries(r.results).map(([k,v])=>'<div><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('');
    deskDialog('网络诊断','<div class="desk-check">'+lines(local)+'</div><p>联网检测会解析国内域名，并通过本机代理请求百度、Google、YouTube 和 ChatGPT。HTTP 状态仅代表该站点的响应。</p>',
      '开始联网检测',async (d,note)=>{
        const result=await deskCall('check_network',true);
        d.querySelector('.desk-check').innerHTML=lines(result);
        note.textContent='检测完成 · '+new Date().toLocaleTimeString();
      });
  }
  if (tool==='lookup') {
    deskDialog('分流查询','<p>优先查看已建立的连接。未命中时按当前规则预测，遇到 IP、应用或规则集条件时仅显示候选结果。</p><input class="text-input" placeholder="域名或网址" required maxlength="2048">',
      '查询', async(d,note)=>{note.textContent=(await deskCall('query_route',d.querySelector('input').value)).label;});
  }
  if (tool==='rule') {
    const input=document.getElementById('customRulesInput');
    const targets=[...new Set(['DIRECT','REJECT',...(S.proxies?.groups||[]).filter(g=>!g.is_global).map(g=>g.name)])];
    deskDialog('添加前置规则','<label>匹配类型<select class="text-input"><option value="DOMAIN-SUFFIX">域名后缀</option><option value="DOMAIN">完整域名</option><option value="DOMAIN-KEYWORD">域名关键词</option><option value="PROCESS-NAME">进程名</option></select></label>'+
      '<input class="text-input" placeholder="例如 example.com 或 QQ.exe" maxlength="253" required><label>出口<select class="text-input">'+targets.map(x=>'<option>'+esc(x)+'</option>').join('')+'</select></label><p>将添加到编辑框顶部。检查顺序后点击「保存并热重载」。</p>',
      '加入草稿',async d=>{
        const [type,target]=d.querySelectorAll('select'),value=d.querySelector('input').value.trim();
        if (!value || /[,\r\n]/.test(value+target.value)) throw Error('请检查匹配内容和出口名');
        input.value=[type.value,value,target.value].join(',')+'\n'+input.value;
        d.close();
      });
  }
  if (tool==='apps') {
    const options=await deskCall('bypass_options');
    const names=Object.entries(options.presets);
    const d=deskDialog('国内应用绕过',
      '<p>按进程名直连，规则和全局模式均优先。仅作用于内核能识别的进程，子进程需单独添加，所有同名程序都会生效。</p>'+
      '<div class="desk-group"><button class="btn sm" type="button" id="selectDomestic">一键选择常用应用</button><button class="btn sm" type="button" id="clearDomestic">全部清除</button></div>'+
      '<div class="desk-apps">'+names.map(([name,list],i)=>'<label title="'+esc(list.join('、'))+'"><input type="checkbox" value="'+i+'">'+esc(name)+'</label>').join('')+'</div>'+
      '<label>自定义程序 · 每行一个文件名<textarea class="code-area" placeholder="Game.exe" rows="3"></textarea></label><p>保存会重载配置，服务模式将重启 TUN。保存后请重新打开目标程序。</p>',
      '保存并应用',async (el,note)=>{
        const values=boxes.filter(b=>b.checked).flatMap(b=>names[+b.value][1]).concat(custom.value.split(/[\r\n]+/).map(x=>x.trim()).filter(Boolean));
        if(S.state.settings.tun_mode && !confirm('将重载 TUN，可能短暂断网。继续？')) {note.textContent='已取消';return;}
        await deskCall('set_bypass',values);
        el.close(); await refreshState();toast('应用绕过名单已保存');
      });
    const boxes=[...d.querySelectorAll('input')], custom=d.querySelector('textarea');
    const covered=new Set();
    boxes.forEach((b,i)=>{
      b.checked=names[i][1].every(x=>options.selected.includes(x));
      if(b.checked)names[i][1].forEach(x=>covered.add(x));
    });
    custom.value=options.selected.filter(x=>!covered.has(x)).join('\n');
    d.querySelector('#selectDomestic').onclick=()=>boxes.forEach(b=>b.checked=true);
    d.querySelector('#clearDomestic').onclick=()=>{boxes.forEach(b=>b.checked=false);custom.value='';};
  }
  if (tool==='export') {
    const r=await deskCall('export_diagnostics');
    if(r)toast('已导出时间、级别和事件类别');
  }
  if (tool==='backup' || tool==='restore') {
    const saving=tool==='backup';
    deskDialog(saving?'加密备份':'恢复备份',
      '<p>'+(saving?'包含订阅、订阅地址、自定义规则和应用名单。请妥善保管密码，丢失后无法找回。':'仅打开可信的 .clb 文件。订阅会另存为新条目，不切换当前订阅。规则及应用名单另行确认。')+'</p>'+
      '<input type="password" class="text-input" autocomplete="new-password" placeholder="密码，至少 10 位" required minlength="10" maxlength="256">'+
      (saving?'<input type="password" class="text-input" autocomplete="new-password" placeholder="再次输入密码" required>':''),
      saving?'选择保存位置':'选择备份文件',async(d,note)=>{
        const [one,two]=d.querySelectorAll('input');
        if(two && one.value!==two.value)throw Error('两次密码不一致');
        const password=one.value;
        one.value='';if(two)two.value='';
        const r=await deskCall('manage_backup',tool,password);
        if(!r){note.textContent='已取消';return;}
        d.close();
        toast((saving?'已备份 ':'已恢复 ')+r.count+' 个订阅');
        if (!saving && r.rules?.length && confirm('将 '+r.rules.length+' 条规则合并到当前规则并热重载？')) {
          const current=await Bridge.call('get_custom_rules');
          await deskCall('set_custom_rules',[...new Set([...current.rules,...r.rules])].join('\n'));
        }
        if (!saving && r.apps?.length && confirm('合并应用绕过名单并重载连接？')) {
          await deskCall('set_bypass',[...new Set([...(S.state.bypass_apps||[]),...r.apps])]);
        }
        await refreshState();
      });
  }
}
document.addEventListener('click', e=>{
  const button=e.target.closest('[data-tool]');
  if (!button || document.querySelector('.desk-dialog[open]')) return;
  button.disabled=true;
  showDesktopTool(button.dataset.tool).catch(err=>toast(err.message,true)).finally(()=>{button.disabled=false;});
});
