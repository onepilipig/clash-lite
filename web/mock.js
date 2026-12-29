/* 开发预览专用（index.html?plat=mock），正式包不含此文件。 */
window.Mock = {
  nodes: [
    { name: '🇯🇵 日本 东京 01', delay: 86 }, { name: 'Japan-TY-1-Rate:1.0', delay: 88 }, { name: 'Japan-TY-2-Rate:1.0', delay: 92 },
    { name: 'Japan-TY-4-Rate:1.0', delay: 95 }, { name: 'Japan-OS-1-Rate:1.0', delay: null }, { name: '🇭🇰 香港 IEPL 01', delay: 42 },
    { name: 'HongKong-HK-2-Rate:0.5', delay: 45 }, { name: 'HongKong-IPLC-HK-BETA1-Rate:1.0', delay: 38 }, { name: 'HongKong-IPLC-HK-BETA2-Rate:1.0', delay: 41 },
    { name: '新加坡 SG-01', delay: 103 }, { name: 'Singapore-SG-2-Rate:1.0', delay: 108 },
    { name: '🇺🇸 美国 洛杉矶 01', delay: 182 }, { name: 'Australia-AU-1-Rate:0.5', delay: 0 }, { name: 'Germany-DE-1-Rate:1.0', delay: 241 }
  ],
  now: '🇯🇵 日本 东京 01',
  globalNow: '🇭🇰 香港 IEPL 01',
  mode: 'rule', sys: false, autoUpdate: true, allowLan: false, simpleRules: false, tunMode: false, autoSys: false, theme: 'light',
  customRules: ['DOMAIN-SUFFIX,internal.corp,DIRECT'],
  points: [],
  logs: [
    'time="2026-12-23T16:30:01+08:00" level=info msg="Start initial configuration in progress"',
    'time="2026-12-23T16:30:01+08:00" level=info msg="Mixed(http+socks) proxy listening at: 127.0.0.1:7897"',
    'time="2026-12-23T16:30:02+08:00" level=info msg="[TCP] 127.0.0.1:52140 --> api.openai.com:443 match DomainSuffix(openai.com) using Proxy[🇯🇵 日本 东京 01]"',
    'time="2026-12-23T16:30:05+08:00" level=warning msg="[DNS] lookup example.local timeout"'
  ],
  _seed() {
    let up = 300000, dn = 2400000;
    for (let i = 0; i < 48; i++) {
      up = Math.max(80000, up + (Math.random() - 0.48) * 220000);
      dn = Math.max(400000, dn + (Math.random() - 0.46) * 1900000);
      this.points.push([Math.round(up), Math.round(dn)]);
    }
  },
  conns: [
    ['api.openai.com:443', 'tcp', 'DomainSuffix', 'openai.com', ['🇯🇵 日本 东京 01', 'Proxy'], 64000, 2100000, '2026-12-23T05:08:00Z', 'chrome.exe'],
    ['github.com:443', 'tcp', 'DomainSuffix', 'github.com', ['🇯🇵 日本 东京 01', 'Proxy'], 46000, 3200000, '2026-12-23T05:04:00Z', 'git.exe'],
    ['www.google.com:443', 'tcp', 'DomainKeyword', 'google', ['🇯🇵 日本 东京 01', 'Proxy'], 12000, 864000, '2026-12-23T05:15:00Z', 'chrome.exe'],
    ['www.baidu.com:443', 'tcp', 'GeoIP', 'CN', ['DIRECT'], 4000, 96000, '2026-12-23T05:19:00Z', 'edge.exe']
  ],
  rules: [
    ['RuleSet', 'reject', 'REJECT'], ['DomainKeyword', 'google', 'Proxy'], ['DomainSuffix', 'github.com', 'Proxy'],
    ['DomainSuffix', 'openai.com', 'Proxy'], ['GeoSite', 'private', 'DIRECT'], ['GeoIP', 'CN', 'DIRECT'], ['Match', '', 'Proxy']
  ],
  simpleRuleList: [
    ['IPCIDR', '127.0.0.0/8', 'DIRECT'], ['IPCIDR', '10.0.0.0/8', 'DIRECT'], ['IPCIDR', '172.16.0.0/12', 'DIRECT'],
    ['IPCIDR', '192.168.0.0/16', 'DIRECT'], ['DomainSuffix', 'cn', 'DIRECT'], ['GeoIP', 'CN', 'DIRECT'], ['Match', '', 'Proxy']
  ],
  async call(method, args) {
    if (!this.points.length) this._seed();
    switch (method) {
      case 'get_state': {
        const pts = this.points.slice(-60);
        const last = pts[pts.length - 1] || [0, 0];
        const curName = this.mode === 'global' ? this.globalNow : this.now;
        const nd = this.nodes.find(n => n.name === curName);
        return {
          core_running: true, core_version: 'v1.19.35', mode: this.mode, system_proxy: this.sys, mixed_port: 7897, controller_port: 9097, is_admin: false,
          profile: { id: 'p1', name: 'demo-profile', source: 'url', node_count: this.nodes.length, provider_count: 0, rule_count: 478, group_count: 2, groups: ['Proxy', 'Auto'], updated_at: 1765948020, userinfo: { upload: 12 * 1073741824, download: 68 * 1073741824, total: 200 * 1073741824, expire: 1798761600 } },
          current_node: { group: this.mode === 'global' ? 'GLOBAL' : 'Proxy', name: curName, type: 'Trojan', delay: nd ? nd.delay : null },
          traffic: { up: 168000000, down: 1240000000, up_rate: last[0], down_rate: last[1], points: pts },
          conn_count: this.conns.length, tcp: 4, udp: 0,
          settings: { allow_lan: this.allowLan, auto_start: true, auto_system_proxy: this.autoSys, close_to_tray: true, start_hidden: false, auto_update: this.autoUpdate, simple_rules: this.simpleRules, block_quic: this.blockQuic !== false, tun_mode: this.tunMode, theme: this.theme, custom_rule_count: this.customRules.length, data_dir: '.\\data' }
        };
      }
      case 'get_proxies': {
        const items = this.nodes.map(n => ({ name: n.name, type: 'Trojan', delay: n.delay, selected: n.name === this.now, leaf: true }));
        const gItems = this.nodes.map(n => ({ name: n.name, type: 'Trojan', delay: n.delay, selected: n.name === this.globalNow, leaf: true }));
        return { groups: [
          { name: 'Proxy', type: 'Selector', selectable: true, is_global: false, now: this.now, items },
          { name: 'Auto', type: 'URLTest', selectable: false, is_global: false, now: 'HongKong-IPLC-HK-BETA1-Rate:1.0', items: this.nodes.map(n => ({ name: n.name, type: 'Trojan', delay: n.delay, selected: n.name === 'HongKong-IPLC-HK-BETA1-Rate:1.0', leaf: true })) },
          { name: 'GLOBAL', type: 'Selector', selectable: true, is_global: true, now: this.globalNow, items: gItems }
        ] };
      }
      case 'get_providers': return { providers: [] };
      case 'select_proxy': if (args[0] === 'GLOBAL') this.globalNow = args[1]; else this.now = args[1]; return { ok: true };
      case 'set_mode': this.mode = args[0]; return { ok: true };
      case 'set_system_proxy': this.sys = !!args[0]; return { ok: true, system_proxy: this.sys };
      case 'test_delay': return { ok: true, delays: {} };
      case 'test_node_delay': return { ok: true, delay: 65 };
      case 'get_connections': {
        return { downloadTotal: 28400000, uploadTotal: 434000, connections: this.conns.map((c, i) => ({ id: 'c' + i, metadata: { network: c[1], host: c[0].split(':')[0], destinationPort: c[0].split(':')[1], process: c[8] }, rule: c[2], rulePayload: c[3], chains: c[4], upload: c[5], download: c[6], start: c[7] })), closed: [] };
      }
      case 'clear_closed_connections': return { ok: true };
      case 'get_geodata_status': return { files: [{ name: 'Country.mmdb', exists: true, size: 4156834, updated_at: 1765948020 }, { name: 'geoip.metadb', exists: false, size: 0, updated_at: 0 }, { name: 'geosite.dat', exists: false, size: 0, updated_at: 0 }] };
      case 'update_geodata': return { ok: true, updated: ['geoip.metadb', 'geosite.dat'] };
      case 'close_all_connections': this.conns = []; return { ok: true };
      case 'close_connection': this.conns.splice(parseInt(args[0].slice(1), 10), 1); return { ok: true };
      case 'get_rules': return { rules: (this.simpleRules ? this.simpleRuleList : this.rules).map(r => ({ type: r[0], payload: r[1], proxy: r[2] })) };
      case 'get_custom_rules': return { rules: this.customRules };
      case 'set_custom_rules': this.customRules = String(args[0] || '').split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#') && s.includes(',')); return { ok: true, count: this.customRules.length };
      case 'get_logs': return { lines: this.logs };
      case 'clear_logs': this.logs = []; return { ok: true };
      case 'get_profiles': return { profiles: [{ id: 'p1', name: 'demo-profile', source: 'url', url: 'https://example.com/sub', node_count: this.nodes.length, provider_count: 0, rule_count: 478, updated_at: 1765948020, userinfo: { upload: 12 * 1073741824, download: 68 * 1073741824, total: 200 * 1073741824, expire: 1798761600 }, active: true }] };
      case 'set_theme': this.theme = args[0]; return { ok: true, theme: this.theme };
      case 'set_setting':
        if (args[0] === 'auto_update') this.autoUpdate = !!args[1];
        if (args[0] === 'allow_lan') this.allowLan = !!args[1];
        if (args[0] === 'simple_rules') this.simpleRules = !!args[1];
        if (args[0] === 'block_quic') this.blockQuic = !!args[1];
        if (args[0] === 'tun_mode') this.tunMode = !!args[1];
        if (args[0] === 'auto_system_proxy') this.autoSys = !!args[1];
        return { ok: true };
      case 'set_ui_visible': return { ok: true };
      case 'set_port': return { ok: true };
      case 'restart_core': return { ok: true };
      case 'edit_profile': return { ok: true };
      case 'import_profile_url': return { ok: false, error: '预览模式不支持导入' };
      case 'import_profile_file': return { canceled: true };
      case 'update_profile': return { ok: true };
      case 'select_profile': return { ok: true };
      case 'delete_profile': return { ok: false, error: '预览模式不支持删除' };
      default: return { ok: false, error: 'mock: unknown ' + method };
    }
  }
};
