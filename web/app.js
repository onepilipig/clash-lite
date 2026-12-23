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
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5h9.5"/><circle cx="16.8" cy="7.5" r="2.1"/><path d="M20 16.5h-9.5"/><circle cx="7.2" cy="16.5" r="2.1"/></svg>',
  power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2v8.4"/><path d="M6.6 6.9a8 8 0 1 0 10.8 0"/></svg>',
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
const REGION = { Japan: 'JP', HongKong: 'HK', Singapore: 'SG', UnitedStates: 'US', Australia: 'AU', Germany: 'DE', Estonia: 'EE', Taiwan: 'TW', Korea: 'KR', UnitedKingdom: 'UK', France: 'FR', Canada: 'CA', Netherlands: 'NL', Russia: 'RU', India: 'IN', Philippines: 'PH', Thailand: 'TH', Vietnam: 'VN', Turkey: 'TR', Brazil: 'BR', Argentina: 'AR' };
const REGION_SHORT = { HK: 'HK', JP: 'JP', US: 'US', SG: 'SG', TW: 'TW', KR: 'KR', UK: 'UK', GB: 'UK', DE: 'DE', FR: 'FR', CA: 'CA', NL: 'NL', RU: 'RU', IN: 'IN', PH: 'PH', TH: 'TH', VN: 'VN', TR: 'TR', BR: 'BR', AR: 'AR', AU: 'AU', EE: 'EE' };
function regionOf(name) {
  const s = String(name || '').replace(/^[\u{1F1E6}-\u{1F1FF}\s]+/u, '');
  const m = /^([A-Za-z]+)[-_ ]/.exec(s);
  if (!m) return '··';
  const full = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  return REGION[full] || REGION_SHORT[m[1].toUpperCase()] || '··';
}
/* delay: null = 未测速, 0 = 超时, >0 = 毫秒 */
function latBadge(delay, pending) {
  if (pending) return '<span class="lat none">测速中</span>';
  if (delay === null || delay === undefined) return '<span class="lat none">未测速</span>';
  if (delay === 0) return '<span class="lat bad">超时</span>';
  const cls = delay < 100 ? 'ok' : (delay < 200 ? 'warn' : 'bad');
  return '<span class="lat ' + cls + '">' + Math.round(delay) + ' ms</span>';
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
function fmtDur(startIso) {
  const t = Date.parse(startIso);
  if (isNaN(t)) return '—';
  let s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = n => String(n).padStart(2, '0');
  return (h ? p(h) + ':' : '') + p(m) + ':' + p(ss);
}
const MODE_LABEL = { rule: '规则模式', global: '全局模式', direct: '直连模式' };
const GROUP_TYPE_LABEL = { selector: '手动选择', select: '手动选择', urltest: '自动选择', fallback: '故障转移', loadbalance: '负载均衡', relay: '链式代理' };
function groupTypeLabel(t) { return GROUP_TYPE_LABEL[String(t || '').toLowerCase()] || (t || ''); }
/* 键为 mihomo 规则类型原始字符串（constant.RuleType.String()），覆盖全部 37 种。 */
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

/* ================= bridge ================= */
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
  conns: null,
  rules: null,
  profiles: null,
  group: null,
  nodeSearch: '',
  testing: {},       // group -> true
  connSearch: '',
  ruleSearch: '',
  ruleFilter: 'all',
  selecting: {},     // node name -> true (切换中)
  connTimer: 0
};

function toast(msg, err) {
  const w = document.getElementById('toasts');
  if (!w) return;
  const d = document.createElement('div');
  d.className = 'toast' + (err ? ' err' : '');
  d.textContent = msg;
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
  ['conns', '连接', 'conn'], ['rules', '规则', 'rules'], ['settings', '设置', 'gear']
];
const TITLES = {
  overview: ['概览', '实时状态与流量'],
  nodes: ['节点', '选择与延迟测试'],
  subs: ['订阅', '配置导入与更新'],
  conns: ['连接', '当前活动连接'],
  rules: ['规则', '按顺序匹配'],
  settings: ['设置', '偏好与内核']
};

function mountShell() {
  const isWin = PLAT === 'win';
  const wctl = isWin
    ? '<div class="wctl" id="wctl"><button id="wMin" title="最小化">' + I.min + '</button><button id="wMax" title="最大化">' + I.max + '</button><button class="x" id="wClose" title="关闭">' + I.x + '</button></div>'
    : '';
  document.getElementById('app').outerHTML =
    '<div class="app" id="app">' +
      '<div class="side">' +
        '<div class="brand"><div class="logo">' + I.logo + '</div><div><b>Clash Lite</b><small>' + (PLAT === 'android' ? 'v0.1 · Android' : 'v0.1 · Windows') + '</small></div></div>' +
        '<div class="nav" id="nav">' + NAV.map(n => '<button class="nav-item" data-nav="' + n[0] + '">' + I[n[2]] + '<span>' + n[1] + '</span></button>').join('') + '</div>' +
        '<div class="side-foot" id="sideFoot"><div class="row"><span class="dot" id="sideDot"></span><span id="sideTitle">内核启动中</span></div><small id="sideSub">…</small></div>' +
      '</div>' +
      '<div class="main">' +
        '<div class="tbar pywebview-drag-region"><div class="tt"><span id="pageTitle"></span><small id="pageSub"></small></div>' + wctl + '</div>' +
        '<div class="content" id="content"></div>' +
      '</div>' +
    '</div>';
  document.getElementById('nav').addEventListener('click', e => {
    const b = e.target.closest('[data-nav]');
    if (b) navigate(b.getAttribute('data-nav'));
  });
  if (isWin) {
    document.getElementById('wMin').onclick = () => Bridge.call('win_minimize').catch(() => {});
    document.getElementById('wMax').onclick = () => Bridge.call('win_maximize').catch(() => {});
    document.getElementById('wClose').onclick = () => Bridge.call('win_close').catch(() => {});
  }
}

function paintSide() {
  const st = S.state; if (!st) return;
  document.getElementById('sideDot').className = 'dot' + (st.core_running ? '' : ' off');
  document.getElementById('sideTitle').textContent = st.core_running ? '内核运行中' : '内核未运行';
  document.getElementById('sideSub').innerHTML = 'mihomo ' + esc(st.core_version || '—') + '<br>混合端口 ' + esc(st.mixed_port);
}

/* ================= navigation ================= */
function navigate(page) {
  S.page = page;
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
  settings: { enter: enterSettings }
};

/* ================= overview ================= */
function enterOverview(c) {
  c.innerHTML =
    '<div class="page">' +
      '<div class="card hero">' +
        '<div class="hero-l">' +
          '<button class="bigswitch" id="heroSwitch" title="' + (IS_AND ? '开关 VPN 代理' : '开关系统代理') + '"><i></i></button>' +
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
        '</div>' +
      '</div>' +
      '<div class="grid4">' +
        '<div class="card stat"><div class="stat-ic">' + I.nodes + '</div><div><div class="lb">节点</div><div class="vl" id="stNodes">—</div><div class="sb" id="stNodesSub">—</div></div></div>' +
        '<div class="card stat"><div class="stat-ic">' + I.rules + '</div><div><div class="lb">规则</div><div class="vl" id="stRules">—</div><div class="sb" id="stRulesSub">规则模式生效中</div></div></div>' +
        '<div class="card stat"><div class="stat-ic">' + I.conn + '</div><div><div class="lb">活动连接</div><div class="vl" id="stConns">—</div><div class="sb" id="stConnsSub">—</div></div></div>' +
        '<div class="card stat"><div class="stat-ic">' + I.sub + '</div><div><div class="lb">' + (IS_AND ? 'VPN 代理' : '系统代理') + '</div><div class="vl" id="stSys" style="font-size:16px">—</div><div class="sb">' + (IS_AND ? '接管全局流量' : '退出时自动恢复') + '</div></div><button class="switch" id="stSysSwitch"><i></i></button></div>' +
      '</div>' +
    '</div>';

  document.getElementById('heroSwitch').onclick = toggleSystemProxy;
  document.getElementById('stSysSwitch').onclick = toggleSystemProxy;
  document.getElementById('toNodes').onclick = () => navigate('nodes');
  document.getElementById('modeSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-mode]');
    if (b) setMode(b.getAttribute('data-mode'));
  });
  document.getElementById('cnList').addEventListener('click', e => {
    const r = e.target.closest('[data-name]');
    if (r) selectNode(r.getAttribute('data-group'), r.getAttribute('data-name'));
  });
  paintOverview();
}

function currentGroupData() {
  const p = S.proxies; if (!p || !p.groups || !p.groups.length) return null;
  const st = S.state;
  const name = st && st.current_node && st.current_node.group;
  return p.groups.find(g => g.name === name) || p.groups.find(g => g.selectable) || p.groups[0];
}

function paintOverview() {
  if (S.page !== 'overview') return;
  const st = S.state; if (!st) return;
  const running = st.core_running;
  const sys = !!st.system_proxy;
  const sw = document.getElementById('heroSwitch');
  if (!sw) return;

  sw.classList.toggle('on', sys);
  sw.disabled = !running;
  document.getElementById('heroTitle').textContent = !running ? '内核未运行' : (sys ? '代理已开启' : '代理已关闭');
  document.getElementById('heroSub').textContent = !running
    ? '请在设置页检查内核或重启内核'
    : (IS_AND
        ? (sys ? (MODE_LABEL[st.mode] || st.mode) + ' · VPN 代理已接管全局流量'
               : (MODE_LABEL[st.mode] || st.mode) + ' · VPN 代理未开启（可手动设置 127.0.0.1:' + st.mixed_port + '）')
        : (sys ? (MODE_LABEL[st.mode] || st.mode) + ' · 系统代理 127.0.0.1:' + st.mixed_port
               : (MODE_LABEL[st.mode] || st.mode) + ' · 系统代理未开启（可手动设置 127.0.0.1:' + st.mixed_port + '）'));

  document.querySelectorAll('#modeSeg [data-mode]').forEach(b => {
    b.classList.toggle('on', b.getAttribute('data-mode') === st.mode);
    b.disabled = !running;
  });

  /* current node */
  const cn = st.current_node;
  const grp = currentGroupData();
  const cnName = document.getElementById('cnName');
  const cnGroup = document.getElementById('cnGroup');
  const cnMeta = document.getElementById('cnMeta');
  if (cn) {
    cnGroup.textContent = cn.group + ' · ' + groupTypeLabel(grp ? grp.type : 'selector');
    cnName.innerHTML = '<span class="tag">' + esc(regionOf(cn.name)) + '</span><span class="txt">' + esc(cn.name) + '</span>';
    cnMeta.innerHTML = latBadge(cn.delay) + '<span class="mut">' + esc(cn.type || '') + '</span>';
  } else {
    cnGroup.textContent = '—';
    cnName.textContent = st.profile ? '尚未选择节点' : '尚未导入订阅';
    cnMeta.innerHTML = '';
  }

  /* quick switch rows */
  const list = document.getElementById('cnList');
  if (grp && grp.items) {
    const others = grp.items.filter(it => !it.selected && it.delay != null && it.delay > 0 && it.delay < 110);
    const rest = grp.items.filter(it => !it.selected && !others.includes(it) && it.delay != null && it.delay > 0);
    const picks = others.concat(rest).slice(0, 3);
    list.innerHTML = picks.map(it =>
      '<button class="cn-row" data-group="' + esc(grp.name) + '" data-name="' + esc(it.name) + '"><span class="tag">' + esc(regionOf(it.name)) + '</span><span class="nm">' + esc(it.name) + '</span>' + latBadge(it.delay) + '</button>'
    ).join('');
    document.getElementById('cnFoot').textContent = '共 ' + grp.items.length + ' 个节点 · ' + (grp.selectable ? '点击快速切换' : '该分组由内核自动选择');
  } else {
    list.innerHTML = '';
    document.getElementById('cnFoot').textContent = st.profile ? '' : '去「订阅」页导入一个配置';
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
  document.getElementById('stNodes').textContent = pf ? String(pf.node_count) : '—';
  document.getElementById('stNodesSub').textContent = pf ? pf.group_count + ' 个分组 · ' + (pf.groups || []).slice(0, 3).join(' / ') : '未导入订阅';
  document.getElementById('stRules').textContent = pf ? (simpleRules ? '极简' : String(pf.rule_count)) : '—';
  document.getElementById('stRulesSub').textContent = pf
    ? (simpleRules ? '7 条生效 · 原 ' + pf.rule_count + ' 条已精简' : (MODE_LABEL[st.mode] || st.mode).replace('模式', '模式生效中'))
    : '—';
  document.getElementById('stConns').textContent = String(st.conn_count || 0);
  document.getElementById('stConnsSub').textContent = 'TCP ' + (st.tcp || 0) + ' · UDP ' + (st.udp || 0);
  document.getElementById('stSys').textContent = sys ? '已开启' : '未开启';
  const ssw = document.getElementById('stSysSwitch');
  ssw.classList.toggle('on', sys);
  ssw.disabled = !running;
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
  if (!S.state) return;
  const target = !S.state.system_proxy;
  const r = await act(() => Bridge.call('set_system_proxy', target));
  if (r) {
    if (r.ok) toast(r.system_proxy ? (IS_AND ? 'VPN 代理已开启' : '系统代理已开启') : (IS_AND ? 'VPN 代理已关闭' : '系统代理已关闭'));
    else toast(r.error || '设置失败', true);
  }
  await refreshState();
}
async function setMode(mode) {
  if (!S.state || S.state.mode === mode) return;
  const r = await act(() => Bridge.call('set_mode', mode));
  if (r && r.ok) toast('已切换到' + MODE_LABEL[mode]);
  await refreshState();
}
async function selectNode(group, name) {
  if (S.selecting[name]) return;
  S.selecting[name] = true;
  try {
    const r = await Bridge.call('select_proxy', group, name);
    if (r && r.ok === false) { toast(r.error || '切换失败', true); return; }
    await loadProxies();
    await refreshState();
    if (S.page === 'nodes') paintNodes();
    if (S.page === 'overview') paintOverview();
    toast('已切换到 ' + name);
  } catch (e) {
    toast(e && e.message ? e.message : String(e), true);
  } finally {
    S.selecting[name] = false;
  }
}

/* ================= nodes ================= */
function enterNodes(c) {
  c.innerHTML = '<div class="page" id="nodesPage"></div>';
  paintNodes();
  loadProxies().then(() => { if (S.page === 'nodes') paintNodes(); });
}
function paintNodes() {
  const root = document.getElementById('nodesPage');
  if (!root) return;
  const p = S.proxies;
  if (!p || !p.groups || !p.groups.length) {
    root.innerHTML = '<div class="card"><div class="empty">还没有可用的节点，请先到「订阅」页导入配置</div></div>';
    return;
  }
  if (!S.group || !p.groups.some(g => g.name === S.group)) S.group = p.groups[0].name;
  const g = p.groups.find(x => x.name === S.group) || p.groups[0];
  const searching = S.nodeSearch.trim().toLowerCase();
  const testing = !!S.testing[g.name];
  const items = g.items.filter(it => !searching || it.name.toLowerCase().includes(searching));

  const chips = p.groups.map(x =>
    '<button class="chip' + (x.name === g.name ? ' on' : '') + '" data-group="' + esc(x.name) + '">' + esc(x.name) + ' <small>' + esc(groupTypeLabel(x.type)) + ' · ' + x.items.length + '</small></button>'
  ).join('');

  const cards = items.map(it => {
    const sel = it.selected || (it.name === g.now);
    const dis = !g.selectable;
    return '<div class="ncard' + (sel ? ' sel' : '') + (dis ? ' disabled' : '') + '" data-name="' + esc(it.name) + '">' +
      '<div class="nc-top"><span class="tag">' + esc(regionOf(it.name)) + '</span><span class="nm">' + esc(it.name) + '</span>' + (sel ? '<span class="ck">' + I.check + '</span>' : '') + '</div>' +
      '<div class="nc-bot">' + latBadge(it.delay, testing) + '<span class="tp">' + esc(it.type || '') + '</span></div>' +
    '</div>';
  }).join('');

  root.innerHTML =
    '<div class="cmd">' +
      '<div class="chips" id="groupChips">' + chips + '</div>' +
      '<div class="cmd-r">' +
        '<div class="search">' + I.search + '<input id="nodeSearch" placeholder="搜索节点…" value="' + esc(S.nodeSearch) + '"></div>' +
        '<button class="btn primary' + (testing ? ' spin' : '') + '" id="testBtn"' + (testing ? ' disabled' : '') + '>' + I.refresh + (testing ? '测速中…' : '测速') + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="nodes-grid" id="nodesGrid">' + (cards || '<div class="empty" style="grid-column:1/-1">没有匹配的节点</div>') + '</div>' +
    '<div class="footnote"><span>共 ' + g.items.length + ' 个节点 · ' + (g.selectable ? '点击卡片立即切换' : '该分组由内核自动选择最低延迟节点') + '</span><span>' + (searching ? '已筛选 ' + items.length + ' 个' : '按订阅顺序显示') + '</span></div>';

  document.getElementById('groupChips').addEventListener('click', e => {
    const b = e.target.closest('[data-group]');
    if (b) { S.group = b.getAttribute('data-group'); S.nodeSearch = ''; paintNodes(); }
  });
  document.getElementById('nodeSearch').addEventListener('input', e => {
    S.nodeSearch = e.target.value;
    const pos = e.target.selectionStart;
    paintNodes();
    const inp = document.getElementById('nodeSearch');
    if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (err) {} }
  });
  document.getElementById('testBtn').onclick = () => testGroup(g.name);
  document.getElementById('nodesGrid').addEventListener('click', e => {
    const card = e.target.closest('.ncard');
    if (!card) return;
    const name = card.getAttribute('data-name');
    const grp = (S.proxies.groups.find(x => x.name === S.group) || {});
    if (!grp.selectable) { toast('「' + grp.name + '」是自动选择分组，无法手动切换'); return; }
    if (name === grp.now) return;
    selectNode(grp.name, name);
  });
}

async function testGroup(name) {
  if (S.testing[name]) return;
  S.testing[name] = true;
  paintNodes();
  try {
    const r = await Bridge.call('test_delay', name);
    if (r && r.ok === false) toast(r.error || '测速失败', true);
    await loadProxies();
    toast('测速完成');
  } catch (e) {
    toast(e && e.message ? e.message : String(e), true);
  } finally {
    S.testing[name] = false;
    if (S.page === 'nodes') paintNodes();
    await refreshState();
  }
}

/* ================= connections ================= */
function enterConns(c) {
  c.innerHTML =
    '<div class="page">' +
      '<div class="cmd">' +
        '<div class="cmd-l"><h3>活动连接</h3><span class="pill pill-ok" id="connCount">0 个</span><span class="mut" style="font-size:12px" id="connSummary"></span></div>' +
        '<div class="cmd-r"><div class="search">' + I.search + '<input id="connSearch" placeholder="搜索主机或规则…" value="' + esc(S.connSearch) + '"></div><button class="btn danger" id="closeAll">关闭全部连接</button></div>' +
      '</div>' +
      '<div class="card table-card"><table class="tbl">' +
        '<thead><tr><th>主机 / 地址</th><th>网络</th><th>规则</th><th>节点或链</th><th style="text-align:right">上行</th><th style="text-align:right">下行</th><th style="text-align:right">时长</th><th></th></tr></thead>' +
        '<tbody id="connBody"><tr><td colspan="8" class="empty">加载中…</td></tr></tbody>' +
      '</table></div>' +
    '</div>';
  document.getElementById('connSearch').addEventListener('input', e => {
    S.connSearch = e.target.value;
    paintConns();
  });
  document.getElementById('closeAll').onclick = async () => {
    const r = await act(() => Bridge.call('close_all_connections'));
    if (r) { toast('已关闭全部连接'); await refreshConns(); }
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
  const data = S.conns || { connections: [], downloadTotal: 0, uploadTotal: 0 };
  const conns = data.connections || [];
  const q = S.connSearch.trim().toLowerCase();
  document.getElementById('connCount').textContent = conns.length + ' 个';
  document.getElementById('connSummary').textContent = '本次累计 下载 ' + fmtBytes(data.downloadTotal) + ' · 上传 ' + fmtBytes(data.uploadTotal);
  const rows = conns.filter(c => {
    if (!q) return true;
    const m = c.metadata || {};
    const ruleTxt = c.rule ? ruleTypeLabel(c.rule) : '';
    return String(m.host || '').toLowerCase().includes(q) || String(m.destinationIP || '').toLowerCase().includes(q) || String(c.rule || '').toLowerCase().includes(q) || ruleTxt.toLowerCase().includes(q) || String((c.chains || []).join(' ')).toLowerCase().includes(q);
  });
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="8" class="empty">' + (conns.length ? '没有匹配的连接' : '当前没有活动连接') + '</td></tr>';
    return;
  }
  body.innerHTML = rows.map(c => {
    const m = c.metadata || {};
    const host = m.host || ((m.destinationIP || '') + ':' + (m.destinationPort || ''));
    const chains = c.chains || [];
    const head = chains[0] || '—';
    const rest = chains.slice(1);
    const rule = c.rule ? ruleTypeLabel(c.rule) : '—';
    const net = (m.network || '').toUpperCase();
    return '<tr>' +
      '<td class="host" title="' + esc(host) + '">' + esc(host) + '</td>' +
      '<td><span class="net' + (net === 'UDP' ? ' udp' : '') + '">' + esc(net || '—') + '</span></td>' +
      '<td><span class="pill pill-ghost">' + esc(rule) + '</span></td>' +
      '<td class="chain"><span class="pill ' + tgtCls(head) + '">' + esc(tgtLabel(head)) + '</span>' + (rest.length ? ' → ' + esc(rest.join(' → ')) : '') + '</td>' +
      '<td class="r">' + fmtBytes(c.upload) + '</td>' +
      '<td class="r">' + fmtBytes(c.download) + '</td>' +
      '<td class="r">' + fmtDur(c.start) + '</td>' +
      '<td style="width:24px"><button class="xbtn" data-cid="' + esc(c.id) + '" title="关闭此连接">' + I.x + '</button></td>' +
    '</tr>';
  }).join('');
}

/* ================= rules ================= */
const RULE_ROW_LIMIT = 500;
async function enterRules(c) {
  c.innerHTML = '<div class="page"><div class="card"><div class="empty">加载中…</div></div></div>';
  S.rules = await act(() => Bridge.call('get_rules'));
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
  c.innerHTML =
    '<div class="page">' +
      '<div class="cmd">' +
        '<div class="cmd-l"><h3>规则</h3><span class="pill pill-ghost" id="ruleCount">共 ' + rules.length + ' 条</span>' +
          (simple ? '<span class="pill pill-accent">极简规则生效中</span>' : '') +
          '<span class="mut" style="font-size:12px">从上到下匹配，MATCH 兜底</span></div>' +
        '<div class="cmd-r"><div class="search">' + I.search + '<input id="ruleSearch" placeholder="搜索规则…" value="' + esc(S.ruleSearch) + '"></div></div>' +
      '</div>' +
      '<div class="chips" id="ruleChips"></div>' +
      '<div class="card rule-list" id="ruleList"></div>' +
    '</div>';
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
  const data = S.profiles || { profiles: [] };
  const list = data.profiles || [];
  const active = list.find(p => p.active);
  const others = list.filter(p => !p.active);

  const activeCard = active
    ? '<div class="card">' +
        '<div class="card-h"><h3>当前订阅</h3><span class="pill pill-ok">使用中</span></div>' +
        '<div class="pf-name">' + esc(active.name) + '</div>' +
        '<div class="pf-meta">' + (active.source === 'url' ? '订阅链接' : '本地文件') + ' · ' + active.node_count + ' 个节点 · ' + active.rule_count + ' 条规则' + ((S.state && S.state.settings && S.state.settings.simple_rules) ? '（已启用极简规则）' : '') + '</div>' +
        '<div class="pf-meta mut">更新于 ' + fmtTime(active.updated_at) + (active.url ? '<span title="' + esc(active.url) + '"> · ' + esc(maskUrl(active.url)) + '</span>' : '') + '</div>' +
        '<div class="pf-actions">' +
          (active.source === 'url' ? '<button class="btn primary" id="updActive">' + I.refresh + '更新订阅</button>' : '') +
          '<button class="btn" id="reselectActive">重新导入</button>' +
          '<button class="btn danger" id="delActive">删除</button>' +
        '</div>' +
      '</div>'
    : '<div class="card">' +
        '<div class="card-h"><h3>当前订阅</h3></div>' +
        '<div class="empty" style="padding:18px 4px">还没有订阅，右侧「导入新订阅」或选择本地 .yaml 文件开始</div>' +
      '</div>';

  const importCard =
    '<div class="card">' +
      '<div class="card-h"><h3>导入新订阅</h3></div>' +
      '<input class="text-input" id="subUrl" placeholder="粘贴订阅链接，例如 https://example.com/subscribe?token=…" autocomplete="off">' +
      '<input class="text-input" id="subName" placeholder="备注名（可选）" autocomplete="off" style="margin-top:8px">' +
      '<div class="import-row">' +
        '<button class="btn primary" id="importUrl">从链接导入</button>' +
        '<button class="btn" id="importFile">选择本地 .yaml 文件</button>' +
      '</div>' +
      '<div class="pf-meta mut" style="margin-top:12px">支持 Clash / mihomo 订阅链接与本地配置文件，导入后自动解析节点和规则。</div>' +
    '</div>';

  const othersCard = others.length
    ? '<div class="card"><div class="card-h"><h3>其他订阅（' + others.length + '）</h3></div>' +
        others.map(p =>
          '<div class="prof-item">' +
            '<div class="pi-main"><div class="pi-name">' + esc(p.name) + '</div>' +
            '<div class="pi-sub">' + (p.source === 'url' ? '订阅链接' : '本地文件') + ' · ' + p.node_count + ' 个节点 · ' + p.rule_count + ' 条规则 · 更新于 ' + fmtTime(p.updated_at) + '</div></div>' +
            '<div class="pi-act">' +
              '<button class="btn primary" data-use="' + esc(p.id) + '">设为当前</button>' +
              (p.source === 'url' ? '<button class="btn" data-upd="' + esc(p.id) + '">' + I.refresh + '</button>' : '') +
              '<button class="btn danger" data-del="' + esc(p.id) + '">删除</button>' +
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
      '<div class="card set-row"><div><b>自动更新订阅</b><div class="sb">每 24 小时在后台自动拉取一次带链接的订阅</div></div><button class="switch' + (autoUpdate ? ' on' : '') + '" id="swAutoUpdate"><i></i></button></div>' +
    '</div>';

  const upd = document.getElementById('updActive');
  if (upd) upd.onclick = () => updateProfile(active.id, upd);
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
  if (othersCard) {
    c.querySelectorAll('[data-use]').forEach(b => b.onclick = () => selectProfile(b.getAttribute('data-use')));
    c.querySelectorAll('[data-upd]').forEach(b => b.onclick = () => updateProfile(b.getAttribute('data-upd'), b));
    c.querySelectorAll('[data-del]').forEach(b => b.onclick = () => deleteProfile(b.getAttribute('data-del')));
  }
}
function maskUrl(u) {
  try { const x = new URL(u); return x.host; } catch (e) { return String(u).slice(0, 28); }
}
async function refreshSubsView() {
  await loadProfiles();
  if (S.page === 'subs') paintSubs(document.getElementById('content'));
}
async function importUrl() {
  const urlEl = document.getElementById('subUrl');
  const nameEl = document.getElementById('subName');
  const url = (urlEl.value || '').trim();
  if (!url) { toast('请先粘贴订阅链接', true); return; }
  if (!/^https?:\/\//i.test(url)) { toast('订阅链接需以 http:// 或 https:// 开头', true); return; }
  const btn = document.getElementById('importUrl');
  btn.disabled = true; btn.textContent = '导入中…';
  const r = await act(() => Bridge.call('import_profile_url', url, (nameEl.value || '').trim()));
  if (r && r.ok) { toast('订阅导入成功'); await loadProxies(); await refreshState(); await refreshSubsView(); }
  else if (r && r.error) toast(r.error, true);
  if (document.getElementById('importUrl')) { btn.disabled = false; btn.textContent = '从链接导入'; }
}
async function importLocalFile() {
  const r = await act(() => Bridge.call('import_profile_file'));
  if (!r) return;
  if (r.canceled) return;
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
  const r = await act(() => Bridge.call('delete_profile', id));
  if (r) {
    if (r.ok) { toast('已删除'); await loadProxies(); await refreshState(); }
    else if (r.error) toast(r.error, true);
  }
  await refreshSubsView();
}

/* ================= settings ================= */
function enterSettings(c) {
  paintSettings(c);
}
function paintSettings(c) {
  const st = S.state;
  if (!st) { c.innerHTML = '<div class="page"><div class="card"><div class="empty">加载中…</div></div></div>'; return; }
  const s = st.settings || {};
  const startCard = IS_AND ? '' :
      '<div class="card">' +
        '<div class="card-h"><h3>启动</h3></div>' +
        '<div class="srow"><div><b>开机自启</b><div class="sb">登录 Windows 后自动运行 Clash Lite</div></div><button class="switch' + (s.auto_start ? ' on' : '') + '" id="swAutoStart"><i></i></button></div>' +
        '<div class="srow"><div><b>启动时最小化到托盘</b><div class="sb">不弹出主窗口，只显示右下角托盘图标</div></div><button class="switch' + (s.start_hidden ? ' on' : '') + '" id="swStartHidden"><i></i></button></div>' +
        '<div class="srow"><div><b>关闭窗口时最小化到托盘</b><div class="sb">点 × 不退出程序，内核继续在后台运行</div></div><button class="switch' + (s.close_to_tray ? ' on' : '') + '" id="swCloseToTray"><i></i></button></div>' +
      '</div>';
  const openBtn = IS_AND ? '' : '<button class="btn" id="openData">打开</button>';
  c.innerHTML =
    '<div class="page"><div class="set-grid">' +
      '<div class="card">' +
        '<div class="card-h"><h3>代理</h3></div>' +
        '<div class="srow"><div><b>混合端口</b><div class="sb">' + (IS_AND ? 'HTTP 与 SOCKS5 共用端口（127.0.0.1），修改后自动重启内核' : 'HTTP 与 SOCKS5 共用端口（127.0.0.1），修改后自动重启内核') + '</div></div>' +
          '<div style="display:flex;gap:6px;align-items:center"><input class="text-input" id="portInput" style="width:74px;text-align:center;padding:6px 8px" value="' + esc(st.mixed_port) + '"><button class="btn" id="portApply">应用</button></div></div>' +
        '<div class="srow"><div><b>' + (IS_AND ? 'VPN 代理' : '系统代理') + '</b><div class="sb">' + (IS_AND ? '开启后通过 VPN 接管本机全部流量（首次需系统授权）' : '自动设置 Windows 系统代理，退出时恢复原设置') + '</div></div><button class="switch' + (st.system_proxy ? ' on' : '') + '" id="swSys" ' + (st.core_running ? '' : 'disabled') + '><i></i></button></div>' +
        '<div class="srow"><div><b>允许局域网连接</b><div class="sb">让同一 Wi-Fi 下的手机等设备共享代理（重启内核后生效）</div></div><button class="switch' + (s.allow_lan ? ' on' : '') + '" id="swLan"><i></i></button></div>' +
        '<div class="srow"><div><b>极简规则</b><div class="sb">忽略订阅自带分流，仅保留 内网/国内直连 + 其余代理（7 条），修改后自动重启内核</div></div><button class="switch' + (s.simple_rules ? ' on' : '') + '" id="swSimpleRules"><i></i></button></div>' +
      '</div>' +
      startCard +
      '<div class="card">' +
        '<div class="card-h"><h3>内核</h3></div>' +
        '<div class="srow"><div><b>mihomo 内核</b><div class="sb" id="coreInfo">' + (st.core_running ? '运行中' : '未运行') + ' · ' + esc(st.core_version || '—') + '</div></div>' +
          '<div style="display:flex;gap:8px"><button class="btn" id="restartCore">重启内核</button></div></div>' +
        '<div class="srow"><div><b>数据目录</b><div class="sb">配置文件、日志与运行缓存</div></div>' +
          '<div style="display:flex;gap:8px;align-items:center"><span class="val" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">' + esc(s.data_dir || '') + '</span>' + openBtn + '</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-h"><h3>关于</h3></div>' +
        '<div class="srow"><div><b>Clash Lite</b><div class="sb">v0.1 · 界面风格「云白」</div></div><span class="val">' + (IS_AND ? 'Android 版' : 'Windows 桌面版') + '</span></div>' +
        '<div class="srow"><div><b>配置文件位置</b><div class="sb">订阅与设置都保存在数据目录，可整体备份迁移</div></div></div>' +
      '</div>' +
    '</div></div>';

  document.getElementById('swSys').onclick = toggleSystemProxy;
  document.getElementById('portApply').onclick = async () => {
    const v = parseInt(document.getElementById('portInput').value, 10);
    if (!v || v < 1024 || v > 65535) { toast('端口需在 1024 ~ 65535 之间', true); return; }
    const r = await act(() => Bridge.call('set_port', v));
    if (r) { if (r.ok) { toast('端口已切换为 ' + v); await refreshState(); paintSettings(c); } else toast(r.error || '设置失败', true); }
  };
  const bindSw = (id, key) => {
    const el = document.getElementById(id);
    if (el) el.onclick = async () => {
      const cur = !!(S.state.settings && S.state.settings[key]);
      const r = await act(() => Bridge.call('set_setting', key, !cur));
      if (r) {
        if (r.ok) {
          if (key === 'simple_rules') toast(!cur ? '极简规则已开启，规则已精简为 7 条' : '已恢复订阅原规则');
          await refreshState(); paintSettings(c);
        } else toast(r.error || '设置失败', true);
      }
    };
  };
  bindSw('swLan', 'allow_lan');
  bindSw('swAutoStart', 'auto_start');
  bindSw('swStartHidden', 'start_hidden');
  bindSw('swCloseToTray', 'close_to_tray');
  bindSw('swSimpleRules', 'simple_rules');
  document.getElementById('restartCore').onclick = async () => {
    const b = document.getElementById('restartCore');
    b.disabled = true; b.textContent = '重启中…';
    const r = await act(() => Bridge.call('restart_core'));
    if (r && r.ok) toast('内核已重启');
    await refreshState();
    if (S.page === 'settings') paintSettings(c);
  };
  const openDataEl = document.getElementById('openData');
  if (openDataEl) openDataEl.onclick = () => Bridge.call('open_data_dir').catch(() => {});
}

/* ================= live state ================= */
let liveTimer = null;
async function loadProxies() {
  S.proxies = await act(() => Bridge.call('get_proxies'));
}
async function refreshState() {
  try {
    const st = await Bridge.call('get_state');
    if (!st) return;
    S.state = st;
    paintSide();
    if (S.page === 'overview') paintOverview();
    if (S.page === 'settings' && document.getElementById('restartCore')) {
      const ci = document.getElementById('coreInfo');
      if (ci) ci.textContent = (st.core_running ? '运行中' : '未运行') + ' · ' + (st.core_version || '—');
    }
  } catch (e) { /* keep silent during polling */ }
}
function startLive() {
  if (liveTimer) clearInterval(liveTimer);
  liveTimer = setInterval(async () => {
    await refreshState();
    if (S.state && S.state.core_running && (!S.proxies || !S.proxies.groups || !S.proxies.groups.length)) {
      await loadProxies();
      if (S.page === 'nodes') paintNodes();
      if (S.page === 'overview') paintOverview();
    }
    if (S.page === 'conns') await refreshConns();
  }, 1000);
}

/* ================= boot ================= */
async function boot() {
  mountShell();
  document.querySelectorAll('#nav .nav-item').forEach(b => b.classList.toggle('active', b.getAttribute('data-nav') === 'overview'));
  await refreshState();
  await loadProxies();
  const initPage = Q.get('page');
  navigate(PAGES[initPage] ? initPage : 'overview');
  startLive();
}

window.addEventListener('DOMContentLoaded', () => {
  const start = () => boot().catch(e => {
    const app = document.getElementById('app');
    if (app) app.textContent = '启动失败: ' + (e && e.message ? e.message : e);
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
