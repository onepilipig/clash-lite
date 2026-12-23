/* 开发预览专用（index.html?plat=mock），正式包不含此文件。 */
window.Mock = {
  nodes: [
    { name: 'Japan-TY-3-Rate:1.0', delay: 86 }, { name: 'Japan-TY-1-Rate:1.0', delay: 88 }, { name: 'Japan-TY-2-Rate:1.0', delay: 92 },
    { name: 'Japan-TY-4-Rate:1.0', delay: 95 }, { name: 'Japan-OS-1-Rate:1.0', delay: null }, { name: 'HongKong-HK-1-Rate:0.5', delay: 42 },
    { name: 'HongKong-HK-2-Rate:0.5', delay: 45 }, { name: 'HongKong-IPLC-HK-BETA1-Rate:1.0', delay: 38 }, { name: 'HongKong-IPLC-HK-BETA2-Rate:1.0', delay: 41 },
    { name: 'HongKong-IPLC-HK-BETA3-Rate:1.0', delay: 40 }, { name: 'HongKong-IPLC-HK-BETA4-Rate:1.0', delay: 44 }, { name: 'Singapore-SG-1-Rate:1.0', delay: 103 },
    { name: 'Singapore-SG-2-Rate:1.0', delay: 108 }, { name: 'UnitedStates-US-1-Rate:1.5', delay: 182 }, { name: 'UnitedStates-US-2-Rate:1.0', delay: 176 },
    { name: 'Australia-AU-1-Rate:0.5', delay: 0 }, { name: 'Germany-DE-1-Rate:1.0', delay: 241 }, { name: 'Estonia-EE-1-Rate:0.1', delay: 298 }
  ],
  now: 'Japan-TY-3-Rate:1.0',
  mode: 'rule', sys: false, autoUpdate: true, allowLan: false, simpleRules: false,
  points: [],
  _seed() {
    let up = 300000, dn = 2400000;
    for (let i = 0; i < 48; i++) {
      up = Math.max(80000, up + (Math.random() - 0.48) * 220000);
      dn = Math.max(400000, dn + (Math.random() - 0.46) * 1900000);
      this.points.push([Math.round(up), Math.round(dn)]);
    }
  },
  conns: [
    ['api.openai.com:443', 'tcp', 'DomainSuffix', ['Proxy', 'Japan-TY-3-Rate:1.0'], 64000, 2100000, '2026-12-23T05:08:00Z'],
    ['github.com:443', 'tcp', 'DomainSuffix', ['Proxy', 'Japan-TY-3-Rate:1.0'], 46000, 3200000, '2026-12-23T05:04:00Z'],
    ['www.google.com:443', 'tcp', 'DomainKeyword', ['Proxy', 'Japan-TY-3-Rate:1.0'], 12000, 864000, '2026-12-23T05:15:00Z'],
    ['api.telegram.org:443', 'tcp', 'DomainSuffix', ['Proxy', 'Singapore-SG-1-Rate:1.0'], 28000, 512000, '2026-12-23T05:11:00Z'],
    ['www.baidu.com:443', 'tcp', 'GeoIP', ['DIRECT'], 4000, 96000, '2026-12-23T05:19:00Z']
  ],
  rules: [
    ['RuleSet', 'reject', 'REJECT'], ['DomainKeyword', 'google', 'Proxy'], ['DomainSuffix', 'github.com', 'Proxy'],
    ['DomainSuffix', 'githubusercontent.com', 'Proxy'], ['DomainSuffix', 'openai.com', 'Proxy'], ['DomainKeyword', 'youtube', 'Proxy'],
    ['GeoSite', 'private', 'DIRECT'], ['IPCIDR', '8.8.8.8/32', 'Proxy'], ['GeoIP', 'CN', 'DIRECT'], ['DomainSuffix', 'cn', 'DIRECT'], ['Match', '', 'Proxy']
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
        const nd = this.nodes.find(n => n.name === this.now);
        return {
          core_running: true, core_version: 'v1.19.35', mode: this.mode, system_proxy: this.sys, mixed_port: 7897,
          profile: { id: 'p1', name: 'demo-profile', source: 'file', node_count: 40, rule_count: 478, group_count: 2, groups: ['Proxy', 'Auto'], updated_at: 1765948020 },
          current_node: { group: 'Proxy', name: this.now, type: 'Trojan', delay: nd ? nd.delay : null },
          traffic: { up: 168000000, down: 1240000000, up_rate: last[0], down_rate: last[1], points: pts },
          conn_count: this.conns.length, tcp: 4, udp: 1,
          settings: { allow_lan: this.allowLan, auto_start: true, close_to_tray: true, start_hidden: false, auto_update: this.autoUpdate, simple_rules: this.simpleRules, data_dir: 'D:\\data\\clash-lite\\data' }
        };
      }
      case 'get_proxies': {
        const items = this.nodes.map(n => ({ name: n.name, type: 'Trojan', delay: n.delay, selected: n.name === this.now }));
        return { groups: [
          { name: 'Proxy', type: 'Selector', selectable: true, now: this.now, items },
          { name: 'Auto', type: 'URLTest', selectable: false, now: 'HongKong-IPLC-HK-BETA1-Rate:1.0', items: this.nodes.map(n => ({ name: n.name, type: 'Trojan', delay: n.delay, selected: n.name === 'HongKong-IPLC-HK-BETA1-Rate:1.0' })) }
        ] };
      }
      case 'select_proxy': this.now = args[1]; return { ok: true };
      case 'set_mode': this.mode = args[0]; return { ok: true };
      case 'set_system_proxy': this.sys = !!args[0]; return { ok: true, system_proxy: this.sys };
      case 'test_delay': return { ok: true, delays: {} };
      case 'get_connections': {
        return { downloadTotal: 28400000, uploadTotal: 434000, connections: this.conns.map((c, i) => ({ id: 'c' + i, metadata: { network: c[1], host: c[0].split(':')[0], destinationPort: c[0].split(':')[1] }, rule: c[2], chains: c[3], upload: c[4], download: c[5], start: c[6] })) };
      }
      case 'close_all_connections': this.conns = []; return { ok: true };
      case 'close_connection': this.conns.splice(parseInt(args[0].slice(1), 10), 1); return { ok: true };
      case 'get_rules': return { rules: (this.simpleRules ? this.simpleRuleList : this.rules).map(r => ({ type: r[0], payload: r[1], proxy: r[2] })) };
      case 'get_profiles': return { profiles: [{ id: 'p1', name: 'demo-profile', source: 'file', url: '', node_count: 40, rule_count: 478, updated_at: 1765948020, active: true }] };
      case 'set_setting': if (args[0] === 'auto_update') this.autoUpdate = !!args[1]; if (args[0] === 'allow_lan') this.allowLan = !!args[1]; if (args[0] === 'simple_rules') this.simpleRules = !!args[1]; return { ok: true };
      case 'set_port': return { ok: true };
      case 'restart_core': return { ok: true };
      case 'import_profile_url': return { ok: false, error: '预览模式不支持导入' };
      case 'import_profile_file': return { canceled: true };
      case 'update_profile': return { ok: true };
      case 'select_profile': return { ok: true };
      case 'delete_profile': return { ok: false, error: '预览模式不支持删除' };
      default: return { ok: false, error: 'mock: unknown ' + method };
    }
  }
};
