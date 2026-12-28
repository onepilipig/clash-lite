'use strict';

function esc(s) {
  return String(s == null ? '' : s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

const REGION_ZH = [
  ['香港', 'HK'],
  ['台湾', 'TW'],
  ['臺灣', 'TW'],
  ['日本', 'JP'],
  ['东京', 'JP'],
  ['大阪', 'JP'],
  ['新加坡', 'SG'],
  ['狮城', 'SG'],
  ['美国', 'US'],
  ['洛杉矶', 'US'],
  ['圣何塞', 'US'],
  ['西雅图', 'US'],
  ['纽约', 'US'],
  ['韩国', 'KR'],
  ['首尔', 'KR'],
  ['英国', 'UK'],
  ['伦敦', 'UK'],
  ['德国', 'DE'],
  ['法兰克福', 'DE'],
  ['法国', 'FR'],
  ['巴黎', 'FR'],
  ['加拿大', 'CA'],
  ['多伦多', 'CA'],
  ['温哥华', 'CA'],
  ['澳大利亚', 'AU'],
  ['澳洲', 'AU'],
  ['悉尼', 'AU'],
  ['荷兰', 'NL'],
  ['阿姆斯特丹', 'NL'],
  ['俄罗斯', 'RU'],
  ['莫斯科', 'RU'],
  ['印度', 'IN'],
  ['土耳其', 'TR'],
  ['巴西', 'BR'],
  ['阿根廷', 'AR'],
  ['越南', 'VN'],
  ['泰国', 'TH'],
  ['菲律宾', 'PH'],
  ['马来西亚', 'MY'],
  ['爱尔兰', 'IE'],
  ['瑞士', 'CH'],
  ['瑞典', 'SE'],
  ['芬兰', 'FI'],
  ['波兰', 'PL'],
  ['意大利', 'IT'],
  ['西班牙', 'ES'],
  ['爱沙尼亚', 'EE'],
  ['澳门', 'MO'],
  ['澳門', 'MO'],
];
const REGION_EN = {
  japan: 'JP',
  hongkong: 'HK',
  singapore: 'SG',
  unitedstates: 'US',
  america: 'US',
  australia: 'AU',
  germany: 'DE',
  estonia: 'EE',
  taiwan: 'TW',
  korea: 'KR',
  unitedkingdom: 'UK',
  britain: 'UK',
  france: 'FR',
  canada: 'CA',
  netherlands: 'NL',
  russia: 'RU',
  india: 'IN',
  philippines: 'PH',
  thailand: 'TH',
  vietnam: 'VN',
  turkey: 'TR',
  brazil: 'BR',
  argentina: 'AR',
  malaysia: 'MY',
  ireland: 'IE',
  switzerland: 'CH',
  sweden: 'SE',
  finland: 'FI',
  poland: 'PL',
  italy: 'IT',
  spain: 'ES',
};
const REGION_CODE = new Set([
  'HK',
  'TW',
  'JP',
  'SG',
  'US',
  'KR',
  'UK',
  'GB',
  'DE',
  'FR',
  'CA',
  'AU',
  'NL',
  'RU',
  'IN',
  'PH',
  'TH',
  'VN',
  'TR',
  'BR',
  'AR',
  'EE',
  'MY',
  'IE',
  'CH',
  'SE',
  'FI',
  'PL',
  'IT',
  'ES',
  'MO',
]);

function regionOf(name) {
  const raw = String(name || '');
  // 1. 识别国旗 Emoji (两个 Regional Indicator 码点)
  const flag = /([\u{1F1E6}-\u{1F1FF}])([\u{1F1E6}-\u{1F1FF}])/u.exec(raw);
  if (flag) {
    const a = String.fromCharCode(65 + flag[1].codePointAt(0) - 0x1f1e6);
    const b = String.fromCharCode(65 + flag[2].codePointAt(0) - 0x1f1e6);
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
  const p = (n) => String(n).padStart(2, '0');
  return (
    d.getFullYear() +
    '-' +
    p(d.getMonth() + 1) +
    '-' +
    p(d.getDate()) +
    ' ' +
    p(d.getHours()) +
    ':' +
    p(d.getMinutes())
  );
}
function fmtDate(ts) {
  if (!ts) return '长期有效';
  const d = new Date(ts * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function fmtDur(startIso) {
  const t = Date.parse(startIso);
  if (isNaN(t)) return '—';
  let s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    ss = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return (h ? p(h) + ':' : '') + p(m) + ':' + p(ss);
}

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
    if (!window.AndroidBridge) throw new Error('AndroidBridge 不可用');
    if (typeof window.AndroidBridge.callAsync === 'function') {
      const reqId = 'r' + _reqSeq++;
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
    throw new Error('请更新 Android 桥接接口');
  },
};
function classifyLogLine(ln) {
  if (/level=(error|fatal)|\[ERR\]|ERR\b|FATAL/i.test(ln)) return 'err';
  if (/level=warning|\[WARN\]|WARN/i.test(ln)) return 'warn';
  return 'info';
}
const blue = '#325ff6',
  teal = '#039f86';
const paths = {
  menu: 'M3 6h18M3 12h14M3 18h18',
  back: 'M20 12H4m7-7-7 7 7 7',
  next: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  plus: 'M5 12h14M12 5v14',
  close: 'M6 6l12 12M6 18 18 6',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M15.5 15.5 21 21',
  ok: 'M4 12l5 5L20 6',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  pause: 'M8 5v14M16 5v14',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  home: 'M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2z',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2C5 7 5 17 12 22 19 17 19 7 12 2Z',
  link: 'M9 15l6-6M7 11l-2 2a4.3 4.3 0 0 0 6 6l2-2M11 7l2-2a4.3 4.3 0 0 1 6 6l-2 2',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  shield: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-5',
  log: 'M5 3h10l4 4v14H5zM9 9h3m-3 4h6m-6 4h6',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.1',
  gear: 'M9.5 2.5h5l.7 2.5 2 .99 2.5-.7 2.3 4-1.9 1.9v2l1.9 1.7-2.4 4.1-2.6-.6-1.9 1-.6 2.2h-5l-.6-2.2-2-1-2.5.6L2 15l1.9-1.9v-2L2 9.2l2.4-4 2.5.7 2-1zM15.6 12a3.6 3.6 0 1 1-7.2 0 3.6 3.6 0 1 1 7.2 0',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  moon: 'M20 14A9 9 0 0 1 10 3a9.2 9.2 0 1 0 10 11Z',
  auto: 'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20M12 2v20',
  heart: 'M12 21 3.7 13C-2 6.5 6.3 0 12 6.5 17.7 0 26 6.5 20.3 13Z',
  time: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  sort: 'M3 6h12M3 11h9M3 16h6M18 5v15m-3-3 3 3 3-3',
  speed: 'M3 18a10 10 0 1 1 18 0M12 14l5-6M6 12l1 1m-3 5h16',
  dl: 'M12 3v17m-7-7 7 7 7-7',
  up: 'M12 21V4m-7 7 7-7 7 7',
  sync: 'M3 11a9 9 0 0 1 15-5l2 2m0-5v5h-5M21 13a9 9 0 0 1-15 5l-2-2m0 5v-5h5',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h2v3h5m-7 3h3m4 1v-1m0-6v.1',
  folder: 'M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10H2Z',
  copy: 'M8 8h12v13H8zM4 16V3h12',
  apps: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  filter: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  wifi: 'M2 8q10-9 20 0M5 12q7-6 14 0M8 16q4-3.5 8 0M12 20v.1',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
  cloud: 'M7 18H6a4.5 4.5 0 1 1 0-9 6 6 0 0 1 12 1 4 4 0 1 1 0 8h-1M12 21V12m-3 3 3-3 3 3',
  out: 'M14 3h7v7m0-7L10 14M9 5H4v15h15v-5',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  warn: 'M10 4q2-3 4 0l8 14q1 2-2 2H4q-3 0-2-2zM12 9v4m0 3v.1',
  pin: 'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  power: 'M12 2v9m-6-6a9 9 0 1 0 12 0',
  split: 'M4 20v-4c0-6 13-3 13-10V3m-4 4 4-4 4 4M4 4v3q0 2 2 3m7 3q4 1 4 5v2m-4-4 4 4 4-4',
};
const i = (name, size = 21, c = 'currentColor', fill = 'none') =>
  '<svg width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="' +
  fill +
  '" stroke="' +
  c +
  '" stroke-width="' +
  (name == 'more' ? 3.6 : 1.85) +
  '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[name] +
  '"/></svg>';
const logo = (n = 34) =>
  '<svg width="' +
  n +
  '" height="' +
  n +
  '" viewBox="0 0 80 80"><defs><linearGradient id="lg" x2=".85" y2="1"><stop stop-color="#669aff"/><stop offset=".55" stop-color="#3766fa"/><stop offset="1" stop-color="#223bcb"/></linearGradient></defs><rect width="80" height="80" rx="22" fill="url(#lg)"/><path d="M41 14 17 45h20L29 68 63 30H42l11-16Z" fill="white"/><path d="m17 45 25-15-5 15" fill="#c2e3ff"/></svg>';
const block = (a, cls = '') => '<div class="block ' + cls + '">' + a + '</div>',
  h = (a, b = '') => '<div class="section">' + a + '<span>' + b + '</span></div>',
  tag = (a, c = '') => '<em class="' + c + '">' + a + '</em>',
  dot = '<b class="dot"></b>',
  next = i('next', 17, '#a4adbe'),
  sw = (v) => '<div class="sw ' + (v ? 'yes' : '') + '"></div>',
  left = (a, b = '') => '<div class="grow left">' + a + (b ? '<small>' + b + '</small>' : '') + '</div>',
  tile = (a, c = blue) =>
    '<div class="tile" style="color:' + c + ';background:' + c + '12">' + i(a, 19) + '</div>',
  row = (icon, title, end = '', color = blue) =>
    '<div class="row">' +
    (icon ? tile(icon, color) : '') +
    left(title) +
    (typeof end === 'boolean' ? sw(end) : '<span class="mut">' + end + '</span>') +
    '</div>';
const rep = (n, fn) => Array.from({ length: n }, (_, k) => fn(k)).join('');
const wave =
  '<svg class="wave" width="412" height="210" viewBox="0 0 412 210">' +
  rep(
    25,
    (k) =>
      '<path d="M-10 ' +
      (38 + k * 3.4) +
      ' Q 52 ' +
      (180 - k * 2) +
      ' 131 ' +
      (106 - k * 2.4) +
      ' T 295 ' +
      (110 + k * 1.5) +
      ' T 444 ' +
      (30 + k * 4.4) +
      '" stroke="#6d9bf8" fill="none" stroke-width=".8" opacity="' +
      (0.15 + 0.1 * Math.sin(k * 0.26)) +
      '"/>',
  ) +
  '</svg>';
const orbit =
  '<div class="orbit"><svg width="224" height="224" viewBox="0 0 224 224"><circle cx="112" cy="112" r="109" fill="#e2ecff" fill-opacity=".32" stroke="#d4e2ff"/>' +
  rep(
    108,
    (k) =>
      '<path transform="rotate(' +
      (k * 360) / 108 +
      ' 112 112)" d="M112 10v' +
      (k % 9 ? 4 : 7) +
      '" stroke="' +
      (k % 9 ? '#9fbffb' : '#497afe') +
      '" stroke-width="1.4" stroke-linecap="round"/>',
  ) +
  '<circle cx="198" cy="45" r="5" fill="#5286ff" stroke="white" stroke-width="2"/></svg><div class="power">' +
  i('power', 67, 'white') +
  '</div></div>';
const flag = (c) =>
  '<div class="flag"><svg width="56" height="38" viewBox="0 0 56 38">' +
  {
    jp: '<circle cx="28" cy="19" r="11" fill="#e2284b"/>',
    hk:
      '<path fill="#f33c43" d="M0 0h56v38H0z"/>' +
      rep(
        5,
        (k) =>
          '<path fill="#fff" transform="rotate(' +
          72 * k +
          ' 28 19)" d="M28 19Q19 10 30 6Q27 9 31 12Q33 16 28 19"/>',
      ),
    sg:
      '<path fill="#f32d46" d="M0 0h56v19H0z"/><circle cx="22" cy="11" r="6" fill="white"/><circle cx="24" cy="11" r="5.4" fill="#f32d46"/>' +
      rep(5, (k) => '<circle transform="rotate(' + k * 72 + ' 26 11)" cx="26" cy="8" r=".8" fill="#fff"/>'),
    us:
      rep(7, (k) => '<path stroke="#e13752" stroke-width="3" d="M0 ' + (1 + k * 5.9) + 'h56"/>') +
      '<path fill="#28519f" d="M0 0h28v20H0z"/>' +
      rep(
        12,
        (k) =>
          '<circle fill="white" cx="' +
          (12 + (k % 4) * 4) +
          '" cy="' +
          (6 + Math.floor(k / 4) * 5) +
          '" r=".85"/>',
      ),
    de: '<path stroke="#191d28" stroke-width="13" d="M0 6h56"/><path stroke="#eb3440" stroke-width="13" d="M0 19h56"/><path stroke="#ffce39" stroke-width="13" d="M0 32h56"/>',
  }[c] +
  '</svg></div>';
const brand = '<div class="brand">' + logo(30) + 'Clash Lite</div>';
const net =
  '<svg class="grid" width="212" height="212" viewBox="-110 -110 220 220" stroke="#c4e7ff" fill="none" stroke-width=".85">' +
  rep(9, (k) => '<ellipse rx="' + 100 * Math.sin((k + 1) * 0.175) + '" ry="100"/>') +
  rep(
    15,
    (k) =>
      '<ellipse cy="' + (k - 7) * 13 + '" rx="' + Math.sqrt(10000 - 169 * (k - 7) * (k - 7)) + '" ry="7"/>',
  ) +
  '<circle r="100"/></svg>';
function paintChart(points) {
  const box = document.getElementById('chartBox');
  if (!box) return;
  const W = 620,
    H = 150,
    padTop = 14,
    padBot = 6,
    n = 60;
  const arr = new Array(Math.max(0, n - points.length)).fill([0, 0]).concat(points).slice(-n);
  let maxV = 1024;
  arr.forEach((p) => {
    maxV = Math.max(maxV, p[0], p[1]);
  });
  const X = (i) => (i / (n - 1)) * W;
  const Y = (v) => H - padBot - (v / maxV) * (H - padTop - padBot);
  const line = (k) =>
    arr.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(p[k]).toFixed(1)).join(' ');
  const down = line(1),
    up = line(0);
  if (!box.dataset.seeded) {
    box.dataset.seeded = '1';
    box.innerHTML =
      '<svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" preserveAspectRatio="none">' +
      '<defs>' +
      '<linearGradient id="gdn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.28"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient>' +
      '<linearGradient id="gup" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent-2);stop-opacity:.22"/><stop offset="1" style="stop-color:var(--accent-2);stop-opacity:0"/></linearGradient>' +
      '</defs>' +
      '<path d="M0,40 H' +
      W +
      ' M0,80 H' +
      W +
      ' M0,120 H' +
      W +
      '" style="stroke:var(--border);stroke-width:1;fill:none;stroke-dasharray:3 5"/>' +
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

const $ = (id) => document.getElementById(id),
  app = $('app'),
  overlay = $('overlay');
const call = (m, ...a) => Bridge.call(m, ...a);
const nav = {
  home: ['首页', 'home'],
  nodes: ['节点管理', 'globe'],
  subs: ['订阅管理', 'link'],
  conns: ['活动连接', 'pulse'],
  rules: ['分流规则', 'shield'],
  logs: ['运行日志', 'log'],
  settings: ['设置', 'gear'],
  about: ['关于', 'info'],
};
const modes = ['rule', 'global', 'direct'],
  themeKeys = ['light', 'dark', 'system'],
  themeTitles = ['浅色', '深色', '跟随系统'];
let state = {},
  settings = {},
  groups = [],
  profiles = [],
  providers = [],
  rules = [],
  custom = [],
  connections = [],
  closed = [],
  logs = [],
  apps = [];
let page = '',
  generation = 0,
  query = '',
  tab = 0,
  limit = 60,
  paused = false,
  drawer = false,
  groupName = '',
  sort = 'delay',
  busy = false,
  reading = false,
  serial = 0;
let loading = false,
  timer,
  notifyId,
  holding = false,
  hold,
  downPoint,
  appMode,
  appSelection,
  expand = '',
  clock = 0;
const attr = (op, v = '', label = '') =>
  ` data-do="${op}" data-v="${esc(v)}" role="button" tabindex="0" ${label ? 'aria-label="' + esc(label) + '"' : ''}`;
const btn = (op, html, v = '', cl = 'btn', label = '') =>
  `<div class="${cl}"${attr(op, v, label)}>${html}</div>`;
const icon = (op, n, label, v = '') => btn(op, i(n, 22), v, 'icon', label);
const empty = (s = '暂无内容') => `<div class="empty">${esc(s)}</div>`;
const item = (op, n, title, t = '', v = '', sub = '', color = blue) =>
  btn(
    op,
    (n ? tile(n, color) : '') +
      left(esc(title), esc(sub)) +
      (typeof t === 'boolean' ? sw(t) : '<span class="mut">' + esc(t) + '</span>' + next),
    v,
    'row',
  );
const box = (html) => block(html, 'group');
const searchBar = (s, op = 'query') =>
  `<div class="search">${i('search', 19)}<input type="search" aria-label="${s}" placeholder="${s}" id="${op}" value="${op === 'query' ? esc(query) : ''}" autocomplete="off"></div>`;
function tabs(labels, current, op = 'tab') {
  return (
    '<div class="seg">' +
    labels.map((x, k) => `<b class="${current === k ? 'active' : ''}"${attr(op, k)}>${x}</b>`).join('') +
    '</div>'
  );
}
function notify(s, err = false) {
  let el = $('toast');
  clearTimeout(notifyId);
  el.className = err ? 'error' : '';
  el.textContent = String(s)
    .replace(/(?:private-key|password|secret|token)\s*[:=].*/gi, '[敏感内容已隐藏]')
    .replace(/(?:https?|ss|vmess|trojan|vless|wireguard):\/\/[^\s]+/gi, '[链接已隐藏]')
    .slice(0, 170);
  notifyId = setTimeout(() => (el.textContent = ''), err ? 4500 : 2400);
}
function closeSheet() {
  overlay.innerHTML = '';
  drawer = false;
  app.removeAttribute('inert');
}
function modal(title, body) {
  app.setAttribute('inert', '');
  overlay.innerHTML =
    btn('dismiss', '', '', 'shade', '关闭') +
    `<div role="dialog" aria-modal="true" class="sheet"><div class="between"><b class="stitle">${esc(title)}</b>${icon('dismiss', 'close', '关闭')}</div>${body}</div>`;
}
function back() {
  if (busy) return true;
  if (overlay.childElementCount) closeSheet();
  else if (page !== 'home') {
    go('home');
    menu();
  } else return false;
  return true;
}
window.mobileBack = back;
const sysTheme = matchMedia('(prefers-color-scheme: dark)');
function theme() {
  document.documentElement.classList.toggle(
    'dark',
    settings.theme === 'dark' || (settings.theme === 'system' && sysTheme.matches),
  );
}
sysTheme.addListener(theme);
function menu() {
  drawer = true;
  app.setAttribute('inert', '');
  const counts = { nodes: state.profile?.node_count, subs: profiles.length, conns: state.conn_count };
  const links = Object.entries(nav)
    .map(
      ([k, [t, n]]) =>
        (['conns', 'settings'].includes(k) ? '<div class="sep"></div>' : '') +
        btn(
          'page',
          i(n, 21, k === page ? blue : '#60708c') +
            left(t) +
            (counts[k] != null ? tag(+counts[k], 'gray') : ''),
          k,
          'row ' + (page === k ? 'active' : ''),
        ),
    )
    .join('');
  const status = state.system_proxy ? linkLabel() + ' · ' + esc(currentName()) : '未连接';
  overlay.innerHTML =
    btn('dismiss', '', '', 'shade', '关闭') +
    `<div class="drawer"><div class="between" style="margin:6px 10px">${brand}${icon('dismiss', 'close', '关闭')}</div><div class="flex green" style="margin:9px 15px 20px"><span class="truncate">${status}</span></div>${links}<div class="theme"><div class="mut">外观主题</div>${tabs(
      ['sun', 'moon', 'auto'].map((v, k) => i(v, 16) + ['浅色', '深色', '自动'][k]),
      themeKeys.indexOf(settings.theme),
      'theme',
    )}<div class="subfoot">Clash Lite　v${esc(state.app_version)}</div></div></div>`;
}
function shell(body, right = '') {
  const top =
    page === 'home'
      ? icon('menu', 'menu', '打开菜单') + brand + icon('page', 'gear', '设置', 'settings')
      : icon('back', 'back', '返回') + '<b>' + nav[page][0] + '</b><div class="grow"></div>' + right;
  const scroll = $('main')?.scrollTop || 0;
  app.className = 'screen' + (page === 'home' ? ' hero' : '');
  app.innerHTML = `<div class="head between">${top}</div><main class="main" id="main">${body}</main>`;
  $('main').scrollTop = scroll;
}
function currentName() {
  return state.mode === 'direct' ? '直连' : state.current_node?.name || '选择节点';
}
function country(n) {
  let c = regionOf(n).toLowerCase();
  if (/^(jp|hk|us|sg|de)$/.test(c)) return flag(c);
  if (c === '··') return tile('globe');
  return '<div class="flag" style="color:#365ccb;font-weight:600">' + esc(c.toUpperCase()) + '</div>';
}
function latency(ms) {
  return ms > 0
    ? `<div class="flex" style="white-space:nowrap;gap:4px;color:${ms < 140 ? teal : ms < 350 ? '#c98713' : '#ea5656'};font-size:13px;font-weight:600"><svg width="15" height="15">${rep(4, (k) => '<rect x="' + k * 4 + '" y="' + (10 - k * 3) + '" width="2.7" height="' + (4 + k * 3) + '" rx="1" fill="currentColor" opacity="' + (ms > 140 && k > 1 ? 0.25 : 1) + '"/>')}</svg>${+ms} ms</div>`
    : tag(ms === 0 ? '超时' : '测速', ms === 0 ? 'red' : 'gray');
}
function validQuota(q) {
  return (
    q &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month) &&
    typeof q.month === 'string' &&
    ['used', 'warning_at', 'limit', 'updated'].every((k) => Number.isSafeInteger(q[k]) && q[k] >= 0) &&
    q.warning_at > 0 &&
    q.limit > q.warning_at &&
    q.updated > 0 &&
    q.updated * 1000 < Date.now() + 120000 &&
    new Date(q.updated * 1000).toISOString().slice(0, 7) === q.month
  );
}
function quotaMenu() {
  modal(
    '流量统计',
    '<p class="note">本机统计从本版首次连接起按 UTC 月累计，包含内核处理的直连与代理流量。服务器统计包含所有设备，需手动更新。导入只更新当前订阅的显示，不改变分流或停用线。</p>' +
      box(
        item('readQuota', 'qr', '扫描用量二维码', '', 'scan') +
          item('readQuota', 'folder', '导入流量记录', '', 'quota', '选择 quota.json') +
          (saved('quota').length ? item('clearQuota', 'close', '移除服务器记录') : ''),
      ),
  );
}
function serverQuota(q) {
  if (!q || !(q.limit > 0 && q.used >= 0 && q.updated > 0 && q.warning_at > 0 && q.warning_at < q.limit))
    return '';
  const gb = (n) => (n / 1e9).toFixed(2).replace(/\.00$/, '') + ' GB';
  const stale = Date.now() - q.updated * 1000 > 900000 || new Date().toISOString().slice(0, 7) !== q.month;
  const stop = q.used >= q.limit;
  const color = stop ? '#e74f56' : stale || q.used >= q.warning_at ? '#c58012' : 'var(--accent)';
  const title = stop ? '已达停用线' : '距停用还剩 ' + gb(q.limit - q.used);
  return `<div class="between quotaTitle"><b style="color:${color}">${stale ? '上次记录 · ' : ''}${title}</b>
    <span class="mut">${fmtTime(q.updated).slice(5).replace('-', '/')} ${stale ? '待更新' : '快照'}</span></div>
    <div class="progress"><div style="width:${Math.min(100, (100 * q.used) / q.limit)}%;background:${color}"></div></div>
    <div class="note">${esc(q.month)} 服务器收发合计 <b>${gb(q.used)}</b><br>${gb(q.warning_at)} 预警 · ${gb(q.limit)} 停用</div>`;
}
function quota(p, large = false) {
  const q = p?.userinfo;
  if (!(q?.total > 0)) return '';
  const used = (+q.download || 0) + (+q.upload || 0),
    remain = Math.max(0, q.total - used);
  return `<div class="between"><b>剩余流量</b><b style="font-size:16px">${fmtBytes(remain)} <span class="mut">/ ${fmtBytes(q.total)}</span></b></div><div class="progress"><div style="width:${Math.min(100, (used * 100) / q.total)}%"></div></div><div class="between note"><span>已使用 ${fmtBytes(used)}</span><span>${large && q.expire ? fmtDate(q.expire) + ' 到期' : fmtTime(p.updated_at) + ' 更新'}</span></div>`;
}
function home() {
  shell(
    wave +
      `<div id="switch"${attr('power', '', '连接或断开')}>${orbit}</div><div id="summary" class="center"></div><div id="timer" class="center gray"></div><div id="mode"></div><div id="homeNode"></div>` +
      block(
        '<div class="flex numrow">' +
          ['down', 'up']
            .map(
              (d, k) =>
                `<div><div class="label">${i(k ? 'up' : 'dl', 16, k ? teal : blue)}${k ? '上传' : '下载'}</div><div class="num" id="${d}"></div></div>`,
            )
            .join('') +
          '</div><div id="chartBox"></div><div class="between mut" id="totals"></div>',
      ) +
      '<div id="quota"></div>',
  );
  paintHome();
}
const setHtml = (id, html) => {
  const e = $(id);
  if (e && e._html !== html) {
    e.innerHTML = html;
    e._html = html;
  }
};
function linkLabel() {
  const labels = {ok:'外网可用',checking:'正在检测',recovering:'正在重连',failed:'外网检测失败',
    unselected:'请检查代理出口',offline:'等待网络',disabled:'VPN 已开启',direct:'直连模式'};
  const key = state.mode === 'direct' ? 'direct' : state.link_state;
  const warn = ['failed','unselected','offline'].includes(key);
  const tag = warn ? '<i class="dot" style="background:#e58922"></i>' :
    ['checking','recovering'].includes(key) ? '<i class="dot" style="background:#5588ee"></i>' : dot;
  return tag + (labels[key] || 'VPN 已开启');
}
function paintHome() {
  if (!$('homeNode')) return;
  const on = state.system_proxy,
    n = state.current_node,
    p = state.profile,
    tr = state.traffic || {},
    direct = state.mode === 'direct',
    changing = busy === 'power';
  $('switch').className = changing ? 'loading' : on ? 'online' : 'offline';
  setHtml('summary', changing ? '处理中…' : on ? linkLabel() : p ? '未连接' : '添加订阅');
  const t = Math.max(0, Math.floor(state.connected_seconds || 0));
  setHtml(
    'timer',
    on
      ? [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60]
          .map((v) => String(v).padStart(2, '0'))
          .join(':')
      : p
        ? '点击上方按钮连接'
        : '导入配置后即可连接',
  );
  setHtml('mode', tabs(['规则', '全局', '直连'], modes.indexOf(state.mode), 'mode'));
  setHtml(
    'homeNode',
    block(
      btn(
        p ? 'page' : 'addSub',
        (direct ? tile('arrow') : p ? country(currentName()) : tile('plus')) +
          left(
            '<span class="truncate">' + esc(p ? currentName() : '添加订阅') + '</span>',
            esc(direct ? '全部流量直连' : p ? n?.type || p.name : '链接、文件或二维码'),
          ) +
          (p && !direct && n ? btn('test', latency(n.delay), n.name, 'icon', '重新测速') : '') +
          next,
        p ? 'nodes' : '',
        'node',
      ),
    ),
  );
  for (const d of ['up', 'down']) {
    const [v, u] = fmtRate(tr[d + '_rate']).split(' ');
    setHtml(d, v + '<span class="unit">' + u + '</span>');
  }
  paintChart(on ? tr.points || [] : []);
  setHtml(
    'totals',
    '<span>本次下载　<b>' +
      fmtBytes(tr.down) +
      '</b></span><span>本次上传　<b>' +
      fmtBytes(tr.up) +
      '</b></span>',
  );
  const snap = saved('quota')[0];
  const q = serverQuota(validQuota(snap) ? snap : null) || quota(p);
  const local =
    '<div class="between"><span>本机本月收发 <b>' +
    fmtBytes(state.mobile_bytes || 0) +
    '</b></span><span class="blue">' +
    (q ? '管理' : '导入服务器用量') +
    ' ›</span></div>';
  setHtml(
    'quota',
    p ? block(btn('quotaMenu', (q ? q + '<div class="sep"></div>' : '') + local, '', 'quotaAction')) : '',
  );
}
function pref(k) {
  return 'mobile.' + state.profile?.id + '.' + k;
}
function saved(k) {
  try {
    return JSON.parse(localStorage.getItem(pref(k)) || '[]');
  } catch {
    return [];
  }
}
function remember(k, a) {
  localStorage.setItem(pref(k), JSON.stringify(a.slice(0, 500)));
}
function group() {
  return (
    groups.find((x) => x.name === groupName) ||
    groups.find((x) => x.name === state.current_node?.group) ||
    groups.find((x) => !x.is_global) ||
    groups[0]
  );
}
const builtin = (n) => /^(DIRECT|REJECT|REJECT-DROP|PASS|COMPATIBLE|GLOBAL)$/i.test(n);
function nodeRow(n) {
  const fav = saved('fav').includes(n.name);
  return btn(
    'pick',
    country(n.name) +
      left(
        '<span class="truncate">' + esc(n.name) + '</span>',
        esc(n.type) + (n.selected ? '　<span class="blue">✓ 当前</span>' : ''),
      ) +
      btn('test', latency(n.delay), n.name, 'icon', '单独测速') +
      btn(
        'fav',
        i('heart', 19, fav ? '#fa6985' : '#a2adc1', fav ? '#fa6985' : 'none'),
        n.name,
        'icon',
        fav ? '取消收藏' : '收藏',
      ),
    n.name,
    'row',
  );
}
const matches = (...a) => a.join(' ').toLowerCase().includes(query.toLowerCase().trim());
function nodes() {
  const g = group();
  if (!g) return shell(empty('暂无节点') + btn('page', '管理订阅', 'subs'));
  const groupTabs =
    groups.length > 1
      ? '<div class="chips">' +
        groups
          .map((x) =>
            btn('group', tag(esc(x.is_global ? '全局出口' : x.name), x === g ? '' : 'gray'), x.name, ''),
          )
          .join('') +
        '</div>'
      : '';
  shell(
    searchBar('搜索节点名称、地区或协议') +
      groupTabs +
      '<div id="tabs" class="tabs"></div><div id="list"></div>',
    btn('batch', i('speed', 17) + '全部测速', '', 'mini'),
  );
  drawNodes();
}
function drawNodes() {
  const g = group();
  if (!g) return;
  const fav = saved('fav'),
    recent = saved('recent'),
    selected = g.items.find((n) => n.selected);
  let list = g.items.filter(
    (n) => matches(n.name, n.type, regionOf(n.name)) && (!tab || (tab === 1 ? fav : recent).includes(n.name)),
  );
  if (tab === 2) list.sort((a, b) => recent.indexOf(a.name) - recent.indexOf(b.name));
  else if (sort === 'delay') list.sort((a, b) => (a.delay || Infinity) - (b.delay || Infinity));
  const show = selected && !tab && !query;
  if (show) list = list.filter((n) => !n.selected);
  setHtml('tabs', tabs(['全部', '收藏', '最近使用'], tab));
  setHtml(
    'list',
    (show
      ? h(
          '当前节点',
          g.selectable
            ? btn('auto', '自动选择最快节点 ' + sw(saved('auto').includes(g.name)), '', 'flex')
            : '自动分组',
        ) + block(nodeRow(selected), 'group nlist current')
      : '') +
      h(
        (show ? '其他节点' : '节点') + ' · ' + list.length,
        tab === 2
          ? '最近使用优先'
          : btn('sort', i('sort', 16) + (sort === 'delay' ? '延迟从低到高' : '订阅顺序'), '', 'flex'),
      ) +
      block(list.slice(0, limit).map(nodeRow).join('') || empty('没有匹配的节点'), 'group nlist') +
      more(list) +
      (providers.length
        ? h('节点提供方') +
          box(
            providers
              .map((p) => item('provider', 'sync', p.name, '更新', p.name, p.count + ' 个节点'))
              .join(''),
          )
        : '') +
      '<div class="subfoot">长按节点查看详情 · 点击延迟单独测速</div>',
  );
}
const more = (a) => (a.length > limit ? btn('more', '显示更多', '', 'mini center') : '');
function nodeInfo(n) {
  modal(
    '节点详情',
    box(row('globe', esc(n.name)) + row('link', esc(n.type)) + row('pin', esc(group().name))) +
      btn('test', '单独测速', n.name),
  );
}
async function pick(n, g = group()) {
  if (!g?.selectable) return notify('该分组由内核自动选择', true);
  await request('select_proxy', g.name, n);
  remember('recent', [n, ...saved('recent').filter((v) => v !== n)].slice(0, 30));
  notify('已选择 ' + n);
}
async function batch(fast, g = group()) {
  const id = state.profile?.id;
  notify('正在测速…');
  await request('test_delay', g.name);
  const fresh = (await request('get_proxies')).groups.find((x) => x.name === g.name);
  if (fast && id === state.profile?.id && fresh) {
    const best = fresh.items
      .filter((n) => n.leaf && n.delay > 0 && !builtin(n.name))
      .sort((a, b) => a.delay - b.delay)[0];
    if (!best) throw Error('没有测得可用节点，保留原选择');
    if (!best.selected) await pick(best.name, fresh);
    else notify('当前已是最快节点');
  } else notify('测速完成');
}

function subscriptions() {
  const cards = profiles
    .slice()
    .sort((a, b) => +b.active - +a.active)
    .map((p) => {
      const status = p.active ? tag(dot + '使用中') : '';
      const info = esc(p.node_count) + ' 个节点 · ' + (p.source === 'url' ? '在线订阅' : '本地文件');
      const q = quota(p, true);
      return block(
        (p.active ? net : '') +
          `<div class="flex">${p.active ? '' : tile('folder')}<div class="grow"><div class="flex"><b class="stitle truncate">${esc(p.name)}</b>${status}</div><small>${info}</small></div>${icon('profile', 'more', '管理订阅', p.id)}</div>` +
          (q ? '<div style="margin-top:24px">' + q + '</div>' : '') +
          '<div class="sep"></div><div class="between"><span class="mut">' +
          fmtTime(p.updated_at) +
          '</span>' +
          (!p.active
            ? btn('activate', '使用', p.id, 'action')
            : p.source === 'url'
              ? btn('update', i('sync', 16) + '更新', p.id, 'flex')
              : btn('page', '查看节点 →', 'nodes', 'flex')) +
          '</div>',
        p.active ? 'geo' : '',
      );
    })
    .join('');
  shell(
    cards +
      h('添加订阅') +
      importActions() +
      box(
        item('toggle', 'sync', '自动更新订阅', settings.auto_update, 'auto_update') +
          item(
            'interval',
            'time',
            '更新间隔',
            settings.interval ? '每 ' + settings.interval + ' 小时' : '跟随订阅',
          ),
      ) +
      '<div class="subfoot">' +
      i('lock', 14) +
      '地址默认隐藏 · 仅自动更新当前在线订阅</div>',
    icon('addSub', 'plus', '添加订阅'),
  );
}
function importActions() {
  return block(
    item('url', 'link', '输入订阅链接') +
      item('file', 'folder', '导入本地文件') +
      item('paste', 'copy', '从剪贴板导入') +
      item('scan', 'qr', '扫描二维码'),
    'group compact',
  );
}
const input = (id, placeholder = '', v = '', type = 'text') =>
  `<input id="${id}" type="${type}" value="${esc(v)}" placeholder="${esc(placeholder)}" autocomplete="off" autocapitalize="off" spellcheck="false">`;
function urlForm(p, raw = '') {
  modal(
    p ? '编辑订阅' : '添加订阅',
    input('subName', '订阅名称', p?.name) +
      input('subUrl', p ? '新链接（留空则不修改）' : 'https://…', raw, 'password') +
      '<div class="between">' +
      btn('eye', '显示或隐藏链接', '', 'mini') +
      (!p ? '<label><input type="checkbox" id="via"> 优先走代理</label>' : '') +
      '</div><p class="note">仅使用可信来源。' +
      (p ? '更换链接后请手动更新。' : '导入后将启用该订阅。') +
      '</p>' +
      btn('saveUrl', p ? '保存' : '导入', p?.id),
  );
}
function profileSheet(id) {
  const p = profiles.find((x) => x.id === id);
  if (!p) return;
  modal(
    p.name,
    box(
      (!p.active ? item('activate', 'circle', '使用此订阅', '', id) : '') +
        (p.source === 'url'
          ? item('update', 'sync', '更新订阅', '', id) + item('proxyUpdate', 'globe', '通过代理更新', '', id)
          : '') +
        item('edit', 'filter', '编辑名称和链接', '', id) +
        item('remove', 'close', '删除订阅', '', id, '', '#e14550'),
    ),
  );
}
async function importRaw(raw) {
  const s = raw?.trim();
  if (!s) throw Error('未读取到内容');
  if (/^clash:\/\/install-config\?/i.test(s)) return urlForm(null, new URL(s).searchParams.get('url') || '');
  if (/^https?:\/\/\S+$/i.test(s)) return urlForm(null, s);
  if (s.length > 524288) throw Error('配置太大，请使用文件导入');
  modal(
    '导入配置',
    `<p>识别到 ${s.length} 个字符。请确认来源可信，导入后将切换订阅。</p>` + btn('confirmText', '确认导入'),
  );
  $('overlay').querySelector('.sheet')._text = s;
}
function toolbar(keys) {
  return '<div class="flex">' + keys.map(([o, n, t]) => icon(o, n, t)).join('') + '</div>';
}
function liveShell() {
  const log = page === 'logs';
  shell(
    (log ? '' : '<div id="counts"></div>') +
      searchBar(log ? '搜索日志内容' : '搜索应用、域名或 IP') +
      '<div class="tabs" id="tabs"></div><div id="list"></div>',
    toolbar([
      ['pause', paused ? 'arrow' : 'pause', paused ? '继续' : '暂停'],
      ['options', 'more', '更多操作'],
    ]),
  );
  drawLive();
}
function route(c) {
  const chain = c.chains || [];
  if (chain.some((x) => /^REJECT/.test(x))) return 3;
  return chain.includes('DIRECT') ? 2 : chain.length ? 1 : 0;
}
const routeLabels = ['未知', '代理', '直连', '拦截'];
function target(c) {
  return c.metadata?.host || c.metadata?.destinationIP || '未知地址';
}
function appName(c) {
  return c.appLabel || c.metadata?.process || '';
}
function drawLive() {
  if (page === 'logs') {
    setHtml('tabs', tabs(['全部', '信息', '警告', '错误'], tab));
    const list = logs
      .map((line, k) => ({ k, line, type: classifyLogLine(line) }))
      .filter((x) => (!tab || x.type === ['', 'info', 'warn', 'err'][tab]) && matches(x.line))
      .reverse();
    setHtml(
      'list',
      h('最近日志 · ' + list.length, paused ? '已暂停' : dot + ' 实时更新') +
        box(
          list
            .slice(0, limit)
            .map(({ k, line, type }) => {
              const msg = line.match(/msg="(.*)"/)?.[1] || line;
              const reason = /timeout|timed out/i.test(msg)
                ? '连接超时，建议重测节点'
                : /refused/i.test(msg)
                  ? '连接被拒绝，请核对地址和端口'
                  : /reset/i.test(msg)
                    ? '连接重置，检查网络切换'
                    : /dns/i.test(msg)
                      ? 'DNS 解析记录'
                      : '';
              return btn(
                'logDetail',
                tag(
                  type === 'err' ? '错误' : type === 'warn' ? '警告' : '信息',
                  type === 'err' ? 'red' : type === 'warn' ? 'orange' : '',
                ) +
                  left(esc(reason || msg.slice(0, 70)), reason ? esc(msg.slice(0, 85)) : '') +
                  '<time>' +
                  esc(line.match(/\d\d:\d\d:\d\d/)?.[0]) +
                  '</time>',
                k,
                'logline',
              );
            })
            .join('') || empty('没有匹配的日志'),
        ) +
        more(list) +
        '<div class="subfoot">导出仅包含时间、级别和事件类型</div>',
    );
    return;
  }
  const direct = connections.filter((c) => route(c) === 2).length,
    prox = connections.filter((c) => route(c) === 1).length;
  setHtml(
    'counts',
    block(
      `<div class="between"><div><div class="mut">当前连接</div><div class="num">${connections.length} <span class="unit">条</span></div></div><div style="width:62%"><div class="between"><b class="blue">代理 ${prox}</b><b class="green">直连 ${direct}</b></div><div class="progress" style="background:${direct + prox ? '#22b59b' : 'var(--soft)'}"><div style="width:${(100 * prox) / Math.max(direct + prox, 1)}%"></div></div></div></div>`,
    ),
  );
  setHtml('tabs', tabs(['全部', '代理', '直连', '拦截', '已关闭'], tab));
  const list = (tab === 4 ? closed : connections).filter(
    (c) =>
      (!tab || tab === 4 || tab === route(c)) && matches(target(c), appName(c), c.metadata?.destinationIP),
  );
  if (tab !== 4) list.sort((a, b) => (b.rate || 0) - (a.rate || 0));
  setHtml(
    'list',
    h(
      (tab === 4 ? '最近关闭' : '实时连接') + ' · ' + list.length,
      paused ? '已暂停' : tab === 4 ? '最近 100 条' : '按下载速度排序',
    ) +
      box(
        list
          .slice(0, limit)
          .map((c) => {
            const name = appName(c),
              host = target(c),
              t = route(c);
            const sub = name
              ? host
              : (c.metadata?.network || '').toUpperCase() + ' · ' + (c.metadata?.destinationPort || '—');
            return (
              btn(
                'conn',
                `<div class="appicon">${name ? esc(Array.from(name)[0]) : i('globe', 20)}</div>` +
                  left(
                    '<span class="truncate">' + esc(name || host) + '</span>',
                    '<span class="truncate">' + esc(sub) + '</span>',
                  ) +
                  '<div style="text-align:right">' +
                  tag(routeLabels[t], ['gray', '', 'green', 'red'][t]) +
                  '<small>↓ ' +
                  (tab === 4 ? fmtBytes(c.download) : fmtRate(c.rate)) +
                  '</small></div>' +
                  next,
                c.id,
                'row',
              ) +
              (expand === c.id
                ? `<div style="background:var(--soft);padding:12px;border-radius:12px;margin-bottom:12px;overflow-wrap:anywhere" class="note selectable">目标　${esc(c.metadata?.destinationIP)}:${esc(c.metadata?.destinationPort)}<br>命中规则　${esc(c.rule)} ${esc(c.rulePayload)}<br>代理链路　${esc((c.chains || []).slice().reverse().join(' → '))}<br>时长　${fmtDur(c.start)}　↓ ${fmtBytes(c.download)}　↑ ${fmtBytes(c.upload)}${tab === 4 ? '' : btn('closeConn', '关闭连接', c.id, 'mini center danger')}</div>`
                : '')
            );
          })
          .join('') || empty('没有匹配的连接'),
      ) +
      more(list),
  );
}
function rulesPage() {
  const k = state.mode === 'global' ? 2 : state.mode === 'direct' ? 3 : settings.simple_rules ? 1 : 0;
  shell(
    h('当前分流方案') +
      block(
        ['使用订阅规则', '国内直连，国外代理', '全部代理', '全部直连']
          .map((t, n) =>
            btn(
              'policy',
              `<div class="radio ${k === n ? 'selected' : ''}"></div><span class="grow">${t}</span>${k === n ? tag('生效中', 'green') : ''}`,
              n,
              'row',
            ),
          )
          .join(''),
        'group compact',
      ) +
      h('规则查询') +
      block(
        '<div class="flex">' +
          input('domain', '输入域名或网址') +
          btn('lookup', '查询', '', 'mini') +
          '</div><div id="result" class="note selectable"></div>',
      ) +
      h('自定义规则', btn('newRule', i('plus', 15) + '新增', '', 'action')) +
      block(
        custom
          .map((s, k) => {
            let a = s.split(',');
            return btn(
              'editRule',
              i('globe', 16) +
                left(esc(a[1]), esc(a[0])) +
                tag(esc(a[2]), a[2] === 'DIRECT' ? 'green' : '') +
                next,
              k,
              'row',
            );
          })
          .join('') || empty('暂无自定义规则'),
        'group compact',
      ) +
      box(
        item('domestic', 'bolt', '国内常用应用绕过', quickSummary()) +
          item('apps', 'apps', '分应用代理', appSummary()) +
          item('dns', 'globe', 'DNS 设置', dnsTitle()) +
          item('advanced', 'filter', '高级规则', rules.length + ' 条'),
      ),
    icon('ruleHelp', 'info', '规则说明'),
  );
}
function lookup() {
  let s = $('domain').value.trim(),
    host;
  try {
    host = new URL(s.includes('://') ? s : 'https://' + s).hostname.toLowerCase().replace(/\.$/, '');
    if (!host) throw Error();
  } catch {
    return notify('请输入有效域名', true);
  }
  let detail = '';
  if (state.mode !== 'rule')
    detail = '当前为' + (state.mode === 'direct' ? '全直连' : '全局 · ' + currentName()) + '，未执行分流规则';
  else {
    const c = connections.find((x) => target(x).toLowerCase() === host);
    if (c) detail = '已有连接 · ' + [c.rule, c.rulePayload, (c.chains || []).join(' ← ')].join(' ');
    else {
      let uncertain = false;
      for (const r of rules) {
        const t = String(r.type).replaceAll('-', '').toLowerCase(),
          p = String(r.payload || '').toLowerCase();
        if (
          t === 'domain'
            ? host === p
            : t === 'domainsuffix'
              ? host === p || host.endsWith('.' + p)
              : t === 'domainkeyword'
                ? host.includes(p)
                : t === 'match'
        ) {
          detail =
            (uncertain ? '前置规则需实际连接确认，候选' : '预计') +
            ' → ' +
            r.proxy +
            ' · ' +
            r.type +
            ' ' +
            p;
          break;
        }
        if (!['domain', 'domainsuffix', 'domainkeyword'].includes(t)) uncertain = true;
      }
    }
  }
  $('result').textContent = detail || '暂无可判定的规则，请访问后在活动连接中查看';
}
function ruleForm(k) {
  const a = (custom[k] || 'DOMAIN-SUFFIX,,DIRECT').split(',');
  if (!['DOMAIN', 'DOMAIN-SUFFIX', 'DOMAIN-KEYWORD'].includes(a[0]) || a.length !== 3) return advanced();
  const options = (l, x) => l.map((v) => `<option ${v === x ? 'selected' : ''}>${esc(v)}</option>`).join('');
  modal(
    k == null ? '新增规则' : '编辑规则',
    '<label>类型<select id="kind">' +
      options(['DOMAIN-SUFFIX', 'DOMAIN', 'DOMAIN-KEYWORD'], a[0]) +
      '</select></label>' +
      input('pattern', '例如 example.com', a[1]) +
      '<label>目标<select id="dest">' +
      options(
        [...new Set(['DIRECT', 'REJECT', ...groups.filter((g) => !g.is_global).map((g) => g.name), a[2]])],
        a[2],
      ) +
      '</select></label>' +
      btn('saveRule', '保存并应用', k ?? '') +
      (k == null ? '' : btn('delRule', '删除规则', k, 'mini center danger')),
  );
}
function advanced() {
  modal(
    '高级规则',
    '<p class="note">自定义规则优先于规则模式下的订阅规则，每行一条。</p><textarea id="ruleText" rows="5">' +
      esc(custom.join('\n')) +
      '</textarea>' +
      btn('saveRules', '保存并应用') +
      h('内核规则 · ' + rules.length) +
      searchBar('按内容、类型或策略过滤', 'ruleQuery') +
      '<div id="filtered"></div>',
  );
  filterRules('');
}
function filterRules(q) {
  const l = rules.filter((r) =>
    [r.type, r.payload, r.proxy].join(' ').toLowerCase().includes(q.toLowerCase()),
  );
  $('filtered').innerHTML =
    l
      .slice(0, 120)
      .map(
        (r) =>
          '<div class="row">' + left(esc(r.payload || r.type), esc(r.type)) + tag(esc(r.proxy)) + '</div>',
      )
      .join('') + (l.length > 120 ? empty('仅显示前 120 条，请缩小范围') : '');
}

const dnsNames = { auto: '自动', cloudflare: 'Cloudflare', google: 'Google' };
const appModes = { all: '全部应用', blacklist: '绕过所选', whitelist: '仅代理所选' };
const quickList = () => settings.domestic_bypass || [];
const quickSummary = () => (quickList().length ? '已选 ' + quickList().length + ' 个' : '未开启');
const appSummary = () =>
  quickList().length && settings.app_proxy_mode === 'all'
    ? '已设绕过'
    : appModes[settings.app_proxy_mode] || '全部应用';
const dnsTitle = () => dnsNames[settings.dns_mode] || '自动';
const coreTag = () => state.core_tag || state.core_bundled || state.core_version || '—';
function settingsPage() {
  shell('<div id="find"></div><div class="compact" id="prefs"></div>', icon('find', 'search', '搜索设置'));
  drawSettings();
}
function drawSettings() {
  const blocks = [
    [
      '常规',
      [
        ['themes', 'sun', '外观主题', themeTitles[themeKeys.indexOf(settings.theme)]],
        ['toggle', 'power', '启动时自动连接', !!settings.auto_start, 'auto_start'],
        ['toggle', 'sync', '断线自动重连', !!settings.reconnect, 'reconnect'],
        ['toggle', 'pulse', '外网可用性检测', settings.health_check !== false, 'health_check'],
      ],
    ],
    [
      '网络',
      [
        ['domestic', 'bolt', '国内常用应用绕过', quickSummary()],
        ['apps', 'apps', '分应用代理', appSummary()],
        ['dns', 'globe', 'DNS 设置', dnsTitle()],
        ['toggle', 'globe', 'Google Play 下载兼容', settings.play_assist !== false, 'play_assist'],
        ['toggle', 'wifi', 'IPv6', !!settings.ipv6, 'ipv6'],
        ['toggle', 'link', '允许局域网访问', !!settings.allow_lan, 'allow_lan'],
      ],
    ],
    [
      '高级',
      [
        ['core', 'chip', '内核管理', coreTag()],
        ['port', 'filter', '代理端口', state.mixed_port],
        ['diag', 'pulse', '网络诊断', '', '', '', teal],
        ['backup', 'cloud', '配置备份与恢复'],
      ],
    ],
    ['', [['page', 'info', '关于 Clash Lite', 'v' + state.app_version, 'about']]],
  ];
  setHtml(
    'prefs',
    blocks
      .map(([s, a]) => {
        let l = a.filter((r) => matches(s, r[2], r[3]));
        return l.length ? (s ? h(s) : '') + box(l.map((r) => item(...r)).join('')) : '';
      })
      .join('') || empty('没有匹配的设置'),
  );
}
function about() {
  shell(
    '<div style="position:relative;height:240px;text-align:center;padding-top:22px">' +
      wave +
      '<div style="position:relative"><div class="center">' +
      logo(86) +
      '</div><div style="font-size:29px;font-weight:700;letter-spacing:-1px;margin:15px 0 4px">Clash Lite</div><div class="mut" style="letter-spacing:3px">轻量 · 简洁 · 高效</div></div></div>' +
      box(
        row('apps', '应用版本', tag('v' + esc(state.app_version))) +
          row('chip', '内核版本', 'mihomo ' + esc(coreTag())) +
          '<div style="padding:10px 0 17px">' +
          btn('check', i('sync', 17) + '检查更新') +
          '</div>',
      ) +
      box(
        item('open', 'out', 'GitHub 项目主页', '', 'repo') +
          item('open', 'log', '更新日志', '', 'releases') +
          item('license', 'info', '开源许可') +
          item('privacy', 'lock', '隐私说明'),
      ) +
      '<div class="subfoot">Clash Lite · Android arm64</div>',
  );
}
function choose(title, options, op, cur) {
  modal(
    title,
    box(
      Object.entries(options)
        .map(([k, v]) => btn(op, left(v) + (k === String(cur) ? i('ok', 20, blue) : ''), k, 'row'))
        .join(''),
    ),
  );
}
let quickDraft, candidates;
async function domesticPicker() {
  apps = (await request('get_installed_apps')).apps;
  candidates = apps
    .filter((a) => a.domestic)
    .sort((a, b) => Number(b.domestic.startsWith('抖音')) - Number(a.domestic.startsWith('抖音')));
  quickDraft = new Set(quickList());
  modal(
    '国内常用应用绕过',
    '<p class="note">选中的应用直接使用手机网络，全局模式也不经过 VPN。保存时若已连接，手机 VPN 会短暂重连。</p>' +
      (settings.app_proxy_mode === 'whitelist'
        ? '<p class="note">仅代理所选已开启。未在代理名单中的应用已直连。</p>'
        : '') +
      (candidates.length
        ? '<div class="between">' +
          btn('quickAll', '一键绕过全部 ' + candidates.length + ' 个', '', 'mini') +
          (candidates.some((a) => a.domestic.startsWith('抖音'))
            ? btn('quickDouyin', '只添加抖音', '', 'mini')
            : '') +
          '</div>'
        : '') +
      '<div id="quickRows" style="max-height:36vh;overflow:auto"></div><div id="quickSave"></div>' +
      '<p class="note">只列出已识别的已安装应用。清除快捷名单不影响手动名单。未列出的应用可在分应用代理中手动设置。</p>',
  );
  drawQuick();
}
function drawQuick() {
  setHtml(
    'quickRows',
    candidates
      .map((a) =>
        btn('quickPkg', left(esc(a.domestic), esc(a.pkg)) + sw(quickDraft.has(a.pkg)), a.pkg, 'row'),
      )
      .join('') || empty('没有识别到支持的应用'),
  );
  const changed = quickList().length !== quickDraft.size || quickList().some((p) => !quickDraft.has(p));
  setHtml(
    'quickSave',
    (changed ? btn('quickApply', '应用选择 · ' + quickDraft.size + ' 个') : '') +
      (quickList().length ? btn('quickClear', '清除快捷绕过', '', 'mini center danger') : ''),
  );
}
async function saveProxy(mode, manual, quick) {
  if (mode === 'whitelist' && !apps.some((a) => manual.includes(a.pkg) && !quick.includes(a.pkg)))
    throw Error('请在「仅代理所选」中保留至少一个未绕过的应用');
  try {
    await request('set_app_proxy', mode, manual, quick);
  } catch (err) {
    const st = await request('get_state').catch(() => null);
    if (st) {
      state = st;
      settings = st.settings;
      if (page === 'settings') drawSettings();
      else if (page === 'rules') rulesPage();
    }
    throw err;
  }
}
function drawApps() {
  const q = $('appQuery').value.toLowerCase();
  setHtml('appTabs', tabs(Object.values(appModes), Object.keys(appModes).indexOf(appMode), 'appMode'));
  const list = apps.filter((a) => (a.name + ' ' + a.pkg).toLowerCase().includes(q));
  setHtml(
    'appList',
    appMode === 'all'
      ? empty(
          quickList().length
            ? '除快捷绕过的应用外，其余应用按当前模式分流'
            : '全部应用进入 VPN，由当前模式决定分流',
        )
      : list
          .slice(0, appLimit)
          .map((a) =>
            btn(
              'pkg',
              left(esc(a.name), quickList().includes(a.pkg) ? '快捷绕过优先' : esc(a.pkg)) +
                sw(appSelection.has(a.pkg)),
              a.pkg,
              'row',
            ),
          )
          .join('') + (list.length > appLimit ? btn('moreApps', '更多应用', '', 'mini center') : '') ||
          empty(),
  );
  $('appQuery').parentElement.hidden = appMode === 'all';
  setHtml('appSave', btn('saveApps', '应用设置' + (appMode === 'all' ? '' : ' · 已选 ' + appSelection.size)));
}
let appLimit = 80;
async function appPicker() {
  apps = (await request('get_installed_apps')).apps;
  appMode = settings.app_proxy_mode || 'all';
  appLimit = 80;
  appSelection = new Set(settings.app_proxy_list || []);
  apps.sort((a, b) => +appSelection.has(b.pkg) - +appSelection.has(a.pkg));
  modal(
    '分应用代理',
    '<div id="appTabs"></div><p class="note">更改后会重建 VPN。未进入 VPN 的应用将直接使用本机网络。</p>' +
      searchBar('搜索应用或包名', 'appQuery') +
      '<div style="max-height:44vh;overflow:auto" id="appList"></div><div id="appSave"></div>',
  );
  drawApps();
}
function backupForm(k) {
  modal(
    k === 'backup' ? '加密备份' : '恢复备份',
    '<p class="note">包含订阅、密钥和自定义规则。请妥善保管密码与文件。恢复时新增订阅，不覆盖现有配置。</p>' +
      input('pass', '密码，至少 10 个字符', '', 'password') +
      (k === 'backup' ? input('repeat', '再次输入密码', '', 'password') : '') +
      btn('document', k === 'backup' ? '选择保存位置' : '打开备份文件', k),
  );
}
async function coreSheet() {
  const files = (await request('get_geodata_status')).files;
  modal(
    '内核管理',
    box(
      row('chip', 'mihomo', esc(coreTag())) +
        item('coreCheck', 'sync', '检查独立内核') +
        (state.core_tag ? item('useCore', 'chip', '切回内置内核', state.core_bundled) : '') +
        item('restart', 'power', '重启内核'),
    ) +
      h('地理数据库') +
      box(
        files.map((f) => row('globe', esc(f.name), f.exists ? fmtBytes(f.size) : '未下载')).join('') +
          item('geo', 'sync', '更新数据库'),
      ),
  );
}
async function diagnostics() {
  const checks = {
    dns: '域名解析',
    node: '节点延迟',
    cn: '国内直连',
    web: '外网访问',
    play: 'Google 下载站',
    ip: '出口 IP',
  };
  modal(
    '网络诊断',
    (state.play_direct ? '<p class="note danger">Play 出口为直连或不可用，请进入节点页检查分组选择。</p>' : '') +
      (state.link_checked ? '<p class="note">最近外网检测 · '+new Date(state.link_checked).toLocaleTimeString()+'</p>' : '') +
    box(
      Object.entries(checks)
        .map(([k, v]) => row('pulse', v, '<span id="diag-' + k + '">等待</span>'))
        .join(''),
    ) + '<p class="note">下载站响应不能代表商店队列。请确认商店、Play 服务及下载管理器未被绕过。关闭后停止后续检测。</p>',
  );
  const el = overlay.lastChild;
  for (const k of Object.keys(checks)) {
    if (!el.isConnected) return;
    const e = $('diag-' + k);
    e.textContent = '检测中…';
    try {
      const r = await request('diagnose', k);
      e.textContent = r.pass ? r.ip || (r.ms != null ? r.ms + ' ms' : '通过') : '未通过';
      e.className = r.pass ? 'green' : 'danger';
    } catch {
      e.textContent = '无法检测';
    }
  }
}
async function request(method, ...args) {
  const r = await call(method, ...args);
  if (r?.canceled) throw Object.assign(Error('已取消'), { cancel: true });
  if (!r || r.ok === false || r.__err || r.error) throw Error(r?.error || r?.__err || '操作失败');
  return r;
}
const renderers = {
  home,
  nodes,
  subs: subscriptions,
  logs: liveShell,
  conns: liveShell,
  rules: rulesPage,
  settings: settingsPage,
  about,
};
async function refresh(full = false) {
  const id = ++serial,
    p = page;
  const st = await request('get_state');
  if (id !== serial || (!full && busy && busy !== 'pause')) return;
  if (st.profile?.id !== state.profile?.id || state.core_running !== st.core_running) {
    groupName = '';
    full = true;
  }
  state = st;
  settings = st.settings || {};
  theme();
  if (full) {
    const [ps, gs, pr] = await Promise.all([
      ['subs', 'home'].includes(p) ? request('get_profiles') : { profiles },
      ['home', 'nodes', 'rules'].includes(p) ? request('get_proxies') : { groups },
      p === 'nodes' ? request('get_providers') : { providers: [] },
    ]);
    if (id !== serial) return;
    profiles = ps.profiles || [];
    groups = gs.groups || [];
    providers = pr.providers || [];
  }
  if (p === 'rules') {
    const [r, c] = await Promise.all([request('get_rules'), request('get_custom_rules')]);
    if (id !== serial) return;
    rules = r.rules || [];
    custom = c.rules || [];
  }
  if (p === 'rules' || p === 'conns') {
    const r = await request('get_connections');
    if (id !== serial || (!full && paused)) return;
    connections = r.connections || [];
    closed = r.closed || [];
  } else if (p === 'logs') {
    const r = await request('get_logs', 300);
    if (id !== serial || (!full && paused)) return;
    logs = r.lines || [];
  }
  if (full) {
    if (p === 'settings') query = '';
    renderers[p]();
  } else if (p === 'home') paintHome();
  else if (!paused) drawLive();
}
function report(e) {
  if (!e.cancel) notify(e.message || '操作失败', true);
}
function go(p) {
  if (!Object.hasOwnProperty.call(renderers, p)) return;
  closeSheet();
  page = p;
  generation++;
  query = '';
  tab = 0;
  limit = 60;
  paused = false;
  expand = '';
  app.innerHTML = '';
  shell(empty('加载中…'));
  const gen = generation;
  loading = true;
  refresh(true)
    .catch((e) => {
      if (generation === gen) {
        shell(empty('暂时无法读取状态') + btn('page', '重试', p));
        report(e);
      }
    })
    .finally(() => {
      if (generation === gen) {
        loading = false;
        if (drawer) menu();
      }
    });
}
async function mode(m, simple = null) {
  if (m === state.mode && (simple == null || simple === !!settings.simple_rules)) return true;
  let restore = null;
  if (!state.core_running) throw Error('请先导入订阅并启动内核');
  if (m === 'global') {
    groups = (await request('get_proxies')).groups;
    const g = groups.find((x) => x.is_global);
    if (!g?.items.some((n) => n.selected && !builtin(n.name))) {
      const n = state.current_node?.name;
      if (!g || !n || builtin(n) || !g.items.some((x) => x.name === n)) {
        groupName = g?.name;
        go('nodes');
        notify('请先在全局出口选择代理节点');
        return false;
      }
      if (!confirm('全局出口未选代理，使用 ' + n + ' 作为全局出口？')) return false;
      restore = g.now;
      await request('select_proxy', g.name, n);
    }
  }
  try {
    await request('set_mode', m, simple);
  } catch (e) {
    if (restore) await request('select_proxy','GLOBAL',restore).catch(()=>{});
    throw e;
  }
  groupName = '';
  return true;
}

async function act(op, v) {
  const p = profiles.find((x) => x.id === v);
  let msg = '已保存';
  switch (op) {
    case 'dismiss':
      return closeSheet();
    case 'page':
      return go(v);
    case 'menu':
      return menu();
    case 'power':
      state = await request('get_state');
      if (!state.profile && !state.system_proxy) return modal('添加订阅', importActions());
      paintHome();
      if (!state.core_running && !state.system_proxy) await request('restart_core');
      await request('set_system_proxy', !state.system_proxy);
      msg = '';
      break;
    case 'mode':
      if (!(await mode(modes[+v]))) return;
      msg = '';
      break;
    case 'tab':
      tab = +v;
      limit = 60;
      expand = '';
      return page === 'nodes' ? drawNodes() : drawLive();
    case 'group':
      groupName = v;
      tab = 0;
      limit = 60;
      return nodes();
    case 'more':
      limit += 60;
      return page === 'nodes' ? drawNodes() : drawLive();
    case 'sort':
      sort = sort === 'delay' ? 'original' : 'delay';
      return drawNodes();
    case 'fav': {
      const a = saved('fav');
      remember('fav', a.includes(v) ? a.filter((x) => x !== v) : [v, ...a]);
      return drawNodes();
    }
    case 'auto': {
      const name = group().name,
        on = !saved('auto').includes(name);
      if (on) {
        if (!confirm('启用后将在应用前台每 5 分钟测速并选择该组最快节点，可能消耗少量流量。')) return;
        await batch(true);
        clock = Date.now();
      }
      remember('auto', on ? [name] : []);
      msg = on ? '已启用自动选择' : '已恢复手动选择';
      break;
    }
    case 'batch':
      await batch(saved('auto').includes(group().name));
      msg = '';
      break;
    case 'pick':
      await pick(v);
      if (group().selectable)
        remember(
          'auto',
          saved('auto').filter((x) => x !== group().name),
        );
      msg = '';
      break;
    case 'test':
      await request('test_node_delay', v);
      msg = '测速完成';
      break;
    case 'provider':
      await request('update_provider', v);
      msg = '已更新';
      break;
    case 'addSub':
      return modal('添加订阅', importActions());
    case 'profile':
      return profileSheet(v);
    case 'activate':
      await request('select_profile', v);
      msg = '订阅已切换';
      break;
    case 'edit':
      return urlForm(p);
    case 'remove':
      if (!confirm('确认删除订阅「' + p.name + '」？')) return;
      await request('delete_profile', v);
      localStorage.removeItem('mobile.' + v + '.quota');
      msg = '订阅已删除';
      break;
    case 'update':
    case 'proxyUpdate':
      await request('update_profile', v, op === 'proxyUpdate' ? true : null);
      msg = '更新成功';
      break;
    case 'url':
      return urlForm();
    case 'eye':
      $('subUrl').type = $('subUrl').type === 'password' ? 'text' : 'password';
      return;
    case 'saveUrl': {
      const url = $('subUrl').value.trim(),
        name = $('subName').value.trim();
      if ((!v || url) && !/^https?:\/\/\S+$/i.test(url)) throw Error('请输入有效订阅链接');
      if (/^http:/i.test(url) && !confirm('HTTP 链接未加密，仍然继续？')) return;
      if (v) await request('edit_profile', v, name, url);
      else await request('import_profile_url', url, name, $('via').checked ? true : null);
      break;
    }
    case 'file':
      if (state.profile && !confirm('导入后会启用新配置，仅选择可信来源的文件。继续？')) return;
      await request('import_profile_file');
      msg = '导入成功';
      break;
    case 'paste':
    case 'scan':
      return importRaw((await (op === 'paste' ? request('paste') : request('document', 'scan', ''))).text);
    case 'confirmText':
      await request('import_text', overlay.lastChild._text);
      msg = '导入成功';
      break;
    case 'interval':
      return choose(
        '自动更新间隔',
        { 0: '跟随订阅', 1: '1 小时', 6: '6 小时', 12: '12 小时', 24: '24 小时', 48: '48 小时' },
        'setInterval',
        settings.interval,
      );
    case 'setInterval':
      await request('set_option', 'interval', v);
      break;
    case 'conn':
      expand = expand === v ? '' : v;
      return drawLive();
    case 'closeConn':
      await request('close_connection', v);
      expand = '';
      msg = '已关闭';
      break;
    case 'pause':
      paused = !paused;
      liveShell();
      if (!paused) await refresh();
      return;
    case 'options':
      return modal(
        '更多操作',
        box(
          page === 'logs'
            ? item('export', 'out', '导出脱敏日志') + item('clear', 'close', '清空日志')
            : item('closeAll', 'close', '关闭全部活动连接') + item('clearClosed', 'log', '清空已关闭记录'),
        ),
      );
    case 'logDetail':
      return modal(
        '日志详情',
        '<p class="selectable" style="overflow-wrap:anywhere">' +
          esc(logs[+v]) +
          '</p><p class="note">长按可选择复制。原始日志可能包含敏感信息，请勿直接分享。</p>',
      );
    case 'export':
      await request('document', 'logs', '');
      msg = '已导出脱敏日志';
      break;
    case 'clear':
    case 'closeAll':
    case 'clearClosed':
      if (!confirm(op === 'closeAll' ? '将中断所有活动连接，确定继续？' : '确定清空记录？')) return;
      await request(
        { clear: 'clear_logs', closeAll: 'close_all_connections', clearClosed: 'clear_closed_connections' }[
          op
        ],
      );
      msg = '已完成';
      break;
    case 'policy':
      if (+v < 2 && settings.simple_rules !== (v === '1')) {
        if (!confirm('应用新的规则会重新加载内核，继续？')) return;
      }
      if (!(await mode(['rule', 'rule', 'global', 'direct'][+v], +v < 2 ? v === '1' : null))) return;
      msg = '已切换方案';
      break;
    case 'lookup':
      return lookup();
    case 'ruleHelp':
      return modal(
        '分流规则',
        '<p>自定义规则优先，按从上到下的顺序匹配。全局和直连模式不使用分流规则。查询结果仅供参考，实际命中请查看活动连接。</p>',
      );
    case 'advanced':
      return advanced();
    case 'newRule':
      return ruleForm();
    case 'editRule':
      return ruleForm(+v);
    case 'delRule':
    case 'saveRule':
    case 'saveRules': {
      let a = custom.slice();
      if (op === 'delRule') {
        if (!confirm('删除这条规则？')) return;
        a.splice(+v, 1);
      } else if (op === 'saveRule') {
        const x = $('pattern').value.trim();
        if (!x || /[\s,\/]/.test(x) || $('dest').value.includes(',')) throw Error('请检查规则内容');
        a[v === '' ? a.length : +v] = [$('kind').value, x, $('dest').value].join(',');
      }
      await request('set_custom_rules', op === 'saveRules' ? $('ruleText').value : a.join('\n'));
      break;
    }
    case 'domestic':
      return domesticPicker();
    case 'quickPkg':
      if (!quickDraft.delete(v)) quickDraft.add(v);
      return drawQuick();
    case 'quickAll':
    case 'quickDouyin':
    case 'quickApply':
    case 'quickClear': {
      const choice =
        op === 'quickClear'
          ? []
          : op === 'quickApply'
            ? [...quickDraft]
            : [
                ...new Set([
                  ...quickList(),
                  ...candidates
                    .filter((a) => op === 'quickAll' || a.domestic.startsWith('抖音'))
                    .map((a) => a.pkg),
                ]),
              ];
      if (choice.length === quickList().length && choice.every((p) => quickList().includes(p)))
        return notify('当前已应用该选择');
      if (op === 'quickClear' && !confirm('清除快捷绕过，恢复原有分应用设置？')) return;
      await saveProxy(settings.app_proxy_mode || 'all', settings.app_proxy_list || [], choice);
      msg = choice.length ? '已设置绕过，请完全退出并重开相关应用' : '已恢复原有分应用设置';
      break;
    }
    case 'apps':
      return appPicker();
    case 'appMode':
      appMode = Object.keys(appModes)[+v];
      return drawApps();
    case 'pkg':
      if (!appSelection.delete(v)) appSelection.add(v);
      return drawApps();
    case 'moreApps':
      appLimit += 80;
      return drawApps();
    case 'saveApps':
      if (appMode === 'whitelist' && !apps.some((a) => appSelection.has(a.pkg)))
        throw Error('请至少选择一个已安装的应用');
      await saveProxy(appMode, [...appSelection], quickList());
      break;
    case 'dns':
      return choose('DNS 设置', dnsNames, 'setDns', settings.dns_mode);
    case 'setDns':
      await request('set_option', 'dns_mode', v);
      break;
    case 'toggle':
      if (v === 'play_assist' && !confirm('仅在规则模式补充 Google Play 域名，自动 DNS 会尝试通过所选代理解析下载站。应用设置将重载内核，继续？')) return;
      if (v === 'health_check' && !settings.health_check && !confirm('连接期间会通过当前分流定期访问 Google 或 Cloudflare 检测地址，产生少量流量。继续？')) return;
      if (
        v === 'allow_lan' &&
        !settings[v] &&
        !confirm('同一局域网内的其他设备将能使用此代理端口，仅建议在可信网络开启。继续？')
      )
        return;
      await request('set_setting', v, !settings[v]);
      msg = '';
      break;
    case 'find':
      if (!$('query')) {
        $('find').innerHTML = searchBar('搜索设置');
        $('query').focus();
      } else {
        $('find').innerHTML = '';
        query = '';
        drawSettings();
      }
      return;
    case 'themes':
      return choose('外观主题', themeTitles, 'theme', themeKeys.indexOf(settings.theme));
    case 'theme':
      await request('set_theme', themeKeys[+v]);
      settings.theme = themeKeys[+v];
      theme();
      if (drawer) return menu();
      break;
    case 'port':
      return modal(
        '代理端口',
        input('port', '代理端口', state.mixed_port, 'number') + btn('savePort', '保存并应用'),
      );
    case 'savePort': {
      const port = Number($('port').value);
      if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === state.controller_port)
        throw Error('请选择 1024–65535 之间未占用的端口');
      await request('set_port', port);
      break;
    }
    case 'quotaMenu':
      return quotaMenu();
    case 'readQuota': {
      const id = state.profile?.id;
      const r = await request('document', v, '');
      let q = r.quota;
      if (v === 'scan') {
        try {
          q = JSON.parse(r.text);
        } catch {
          throw Error('请扫描流量记录二维码');
        }
      }
      if (!id || !validQuota(q)) throw Error('无效的服务器流量记录');
      if ((await request('get_state')).profile?.id !== id) throw Error('订阅已改变，请重新导入');
      if ((saved('quota')[0]?.updated || 0) > q.updated) throw Error('已有更新的流量记录');
      const { month, used, warning_at, limit, updated } = q;
      remember('quota', [{ month, used, warning_at, limit, updated }]);
      msg = '已导入服务器用量快照';
      break;
    }
    case 'clearQuota':
      remember('quota', []);
      msg = '已移除流量快照';
      break;
    case 'backup':
      return modal(
        '配置备份与恢复',
        box(
          item('form', 'lock', '加密备份', '', 'backup') + item('form', 'folder', '恢复备份', '', 'restore'),
        ),
      );
    case 'form':
      return backupForm(v);
    case 'document': {
      const pass = $('pass').value;
      if (pass.length < 10 || pass.length > 256) throw Error('请输入 10 至 256 个字符的密码');
      if (v === 'backup' && pass !== $('repeat').value) throw Error('两次输入的密码不同');
      const r = await request('document', v, pass);
      msg = v === 'backup' ? '备份成功' : '已恢复 ' + r.count + ' 个订阅';
      if (v === 'restore' && r.rules?.length && confirm(msg + '。是否合并并应用备份中的自定义规则？')) {
        const a = (await request('get_custom_rules')).rules;
        closeSheet();
        await request('set_custom_rules', [...new Set([...a, ...r.rules])].join('\n'));
      }
      break;
    }
    case 'core':
      return coreSheet();
    case 'coreCheck': {
      const r = await request('check_core_update');
      return modal(
        '独立内核',
        box(
          row('chip', '当前版本', esc(coreTag())) +
            row('apps', '已安装', esc(r.installed || '无')) +
            row('cloud', '发布版本', esc(r.version || '—')),
        ) +
          (r.installed && r.installed !== state.core_tag
            ? btn('useCore', '切换到已安装版本', r.installed)
            : '') +
          (r.available ? btn('download', '前往下载内核包', r.url) : empty('暂无可下载的更新')),
      );
    }
    case 'download':
      await request('download_core', v);
      msg = '安装后请回到内核管理切换';
      break;
    case 'useCore':
      if (!confirm('切换内核会重新连接，确定继续？')) return;
      await request('switch_core', v);
      break;
    case 'geo': {
      const r = await request('update_geodata');
      msg = r.errors?.length ? '已更新部分数据库，' + r.errors.length + ' 项失败' : '数据库已更新';
      break;
    }
    case 'restart':
      if (!confirm('确认重启内核？')) return;
      await request('restart_core');
      msg = '内核已重启';
      break;
    case 'diag':
      return modal(
        '网络诊断',
        '<p class="note">将访问百度、Google 和 ipify 等检测站点，站点会看到对应的出口 IP。</p>' +
          btn('runDiag', '开始检测'),
      );
    case 'runDiag':
      diagnostics().catch(report);
      return;
    case 'check': {
      const r = await request('check_app');
      return r.available
        ? modal('发现新版本 ' + r.version, btn('open', '查看发布页', 'releases'))
        : notify('没有更新的正式版本');
    }
    case 'open':
      return request('open_page', v);
    case 'license':
      return modal(
        '开源许可',
        '<p>mihomo · GPL-3.0</p><p>ZXing Core、SnakeYAML · Apache-2.0</p>' +
          btn('open', '查看项目源码', 'repo'),
      );
    case 'privacy':
      return modal(
        '隐私说明',
        '<p>配置保存在本机。仅在主动扫码时打开相机，图像在设备上识别。剪贴板仅在选择导入时读取。</p><p>订阅更新、节点测速、诊断与版本检查会访问相应服务。备份包含敏感配置，请妥善保管。</p>',
      );
    default:
      throw Error('未知操作');
  }
  closeSheet();
  await refresh(true);
  if (msg) notify(msg);
}

function cancelHold() {
  clearTimeout(hold);
  downPoint = null;
}
document.addEventListener('pointerdown', (e) => {
  holding = false;
  const el = e.target.closest('[data-do]');
  if (busy || el?.dataset.do !== 'pick') return;
  downPoint = [e.clientX, e.clientY];
  hold = setTimeout(() => {
    const n = group()?.items.find((x) => x.name === el.dataset.v);
    if (el.isConnected && n) {
      holding = true;
      nodeInfo(n);
    }
  }, 530);
});
document.addEventListener('pointermove', (e) => {
  if (downPoint && Math.hypot(e.clientX - downPoint[0], e.clientY - downPoint[1]) > 10) cancelHold();
});
for (const k of ['pointerup', 'pointercancel']) document.addEventListener(k, cancelHold);
document.addEventListener('input', (e) => {
  const { id, value } = e.target;
  if (id === 'query') {
    query = value;
    limit = 60;
    if (page === 'nodes') drawNodes();
    else if (page === 'settings') drawSettings();
    else drawLive();
  } else if (id === 'ruleQuery') filterRules(value);
  else if (id === 'appQuery') {
    appLimit = 80;
    drawApps();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return back();
  if (e.key === 'Enter' && !e.isComposing) {
    if (e.target.id === 'domain') lookup();
    else if (e.target.dataset.do) e.target.click();
  }
});
document.addEventListener('click', async (e) => {
  if (holding) {
    holding = false;
    return;
  }
  const el = e.target.closest('[data-do]');
  if (!el || busy || (loading && !drawer && el.dataset.do !== 'back')) return;
  const { do: op, v } = el.dataset;
  if (op === 'back') return back();
  busy = op;
  const progress = setTimeout(() => {
    if (busy === op) document.body.classList.add('working');
  }, 350);
  try {
    await act(op, v);
  } catch (err) {
    report(err);
    if (['mode', 'power', 'policy', 'useCore', 'restart'].includes(op)) await refresh(true).catch(report);
  } finally {
    busy = false;
    clearTimeout(progress);
    document.body.classList.remove('working');
    if (page === 'home') paintHome();
  }
});
async function tick() {
  clearTimeout(timer);
  if (document.hidden || reading) return;
  reading = true;
  try {
    if (!busy && !loading && !paused && !overlay.childElementCount) {
      if (['home', 'logs', 'conns'].includes(page)) await refresh();
      const auto = saved('auto')[0];
      if (
        !busy &&
        !loading &&
        !overlay.childElementCount &&
        ['home', 'nodes'].includes(page) &&
        state.system_proxy &&
        state.mode !== 'direct' &&
        auto &&
        Date.now() - clock >= 300000 &&
        groups.some((x) => x.name === auto)
      ) {
        clock = Date.now();
        busy = 'auto';
        try {
          await batch(
            true,
            groups.find((x) => x.name === auto),
          );
          if (page === 'nodes' || page === 'home') await refresh(true);
        } finally {
          busy = false;
        }
      }
    }
  } catch (e) {
    report(e);
  } finally {
    reading = false;
    if (!document.hidden) timer = setTimeout(tick, page === 'home' || page === 'conns' ? 1000 : 2200);
  }
}
document.addEventListener('visibilitychange', () => {
  clearTimeout(timer);
  if (!document.hidden) timer = setTimeout(tick, 300);
});
go('home');
timer = setTimeout(tick, 1500);
