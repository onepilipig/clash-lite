// Run with playwright-core and Chrome. Never attach to a running browser or proxy.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const web = path.resolve(__dirname, '../web');

async function check(browser, platform, width, height, theme) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https?:/, route => route.abort());
  await page.addInitScript({ path: path.join(web, 'mock.js') });
  await page.addInitScript(theme => {
    window.pywebview = { api: new Proxy({}, {
      get: (_, name) => (...args) => Mock.call(name, args)
    }) };
    window.AndroidBridge = {
      async callAsync(id, name, data) {
        const result = await Mock.call(name, JSON.parse(data));
        window.__onAndroidResult(id, JSON.stringify(result));
      }
    };
    window.addEventListener('DOMContentLoaded', () => { Mock.theme = theme; }, true);
  }, theme);
  await page.goto(pathToFileURL(path.join(web, 'index.html')).href + '#plat=' + platform);
  await page.waitForSelector('#heroTitle');
  for (const name of ['overview', 'nodes', 'subs', 'conns', 'rules', 'logs', 'settings']) {
    await page.evaluate(name => navigate(name), name);
    await page.waitForFunction(() => document.querySelector('#content').innerText.trim().length > 0);
    const overflow = await page.evaluate(() => {
      const c = document.querySelector('#content');
      return Math.max(c.scrollWidth - c.clientWidth, document.body.scrollWidth - innerWidth);
    });
    assert.ok(overflow <= 1, platform + width + name);
  }
  await page.evaluate(() => navigate('overview'));
  if (platform === 'win') {
    const message = await page.evaluate(() => {
      const saved = S.state;
      try {
        S.state = {...saved, profile: {}, system_proxy:false, core_running:true,
          settings:{...saved.settings,tun_mode:true}, tun_recovering:true};
        paintOverview();
        return ['heroTitle','quickTun','routeAlert'].map(id=>document.getElementById(id).textContent);
      } finally { S.state = saved; paintOverview(); }
    });
    assert.deepEqual(message.slice(0,2), ['TUN 恢复中','TUN 恢复中']);
    assert.match(message[2], /流量可能直连/);
    await page.evaluate(async()=>{
      const orig=Mock.call.bind(Mock);
      Mock.selected=[];
      Mock.call=async(key,args)=>{
        if(key==='bypass_options')return {ok:true,presets:{'微信':['WeChat.exe'],'QQ':['QQ.exe']},selected:Mock.selected};
        if(key==='set_bypass'){Mock.selected=args[0];return {ok:true};}
        if(key==='check_network')return {ok:true,results:{'内核':args[0]?'联网检查':'运行中'}};
        if(key==='query_route')return {ok:true,label:'规则预测 · DIRECT'};
        if(key==='manage_backup')return {canceled:true};
        const r=await orig(key,args);
        if(key==='get_state')r.node_quota={used:1e10,limit:18e11,warning_at:15e11,updated:Date.now()/1000,month:new Date().toISOString().slice(0,7)};
        return r;
      };
      await refreshState();
    });
    const h=await page.evaluate(()=>{const c=document.querySelector('#content');return c.scrollHeight-c.clientHeight;});
    console.log('home overflow',width,h);
    assert.ok(h<=1);
    const open=async key=>page.click('[data-tool="'+key+'"]');
    const close=async()=>page.click('dialog header button');
    const submit=async()=>page.click('dialog footer button');
    await open('apps');
    await page.click('#selectDomestic');
    await page.fill('dialog textarea','Demo.exe');
    await submit();
    await page.waitForSelector('dialog',{state:'detached'});
    assert.deepEqual(await page.evaluate(()=>Mock.selected),['WeChat.exe','QQ.exe','Demo.exe']);
    await open('apps');
    await page.click('#clearDomestic');
    await submit();
    await page.waitForSelector('dialog',{state:'detached'});
    assert.deepEqual(await page.evaluate(()=>Mock.selected),[]);
    await open('diag');
    await submit();
    await page.waitForSelector('dialog b:text("联网检查")');
    await close();
    await open('lookup');
    await page.fill('dialog input','example.com');
    await submit();
    await page.waitForSelector('dialog .desk-result:text("DIRECT")');
    await close();
    await page.evaluate(()=>navigate('rules'));
    await page.click('#toggleCustomRules');
    await open('rule');
    await page.fill('dialog input','example.com');
    await submit();
    assert.match(await page.inputValue('#customRulesInput'),/^DOMAIN-SUFFIX,example.com,DIRECT/);
    await page.evaluate(()=>navigate('settings'));
    await open('backup');
    await page.locator('dialog input').first().fill('local-password');
    await page.locator('dialog input').last().fill('another-password');
    await submit();
    await page.waitForSelector('dialog .desk-result:text("不一致")');
    await close();
    await open('restore');
    await page.fill('dialog input','local-password');
    await submit();
    await page.waitForSelector('dialog .desk-result:text("已取消")');
    assert.equal(await page.inputValue('dialog input'),'');
    await close();
    await page.evaluate(()=>navigate('overview'));
  }
  if (platform === 'android' || platform === 'win') {
    await page.evaluate(() => { Mock.globalNow = 'DIRECT'; });
    page.once('dialog', dialog => dialog.dismiss());
    await page.evaluate(() => setMode('global'));
    assert.equal(await page.evaluate(() => Mock.mode), 'rule');
    page.once('dialog', dialog => dialog.accept());
    await page.evaluate(() => setMode('global'));
    assert.ok(await page.evaluate(() => Mock.mode === 'global' && Mock.globalNow === Mock.now));
  }
  for (const mode of ['direct', 'rule', 'global', 'rule']) {
    await page.evaluate(m => setMode(m), mode);
    assert.equal(await page.evaluate(() => S.state.mode), mode);
  }
  const draft = await page.evaluate(async () => {
    const orig = Bridge.call;
    let finish;
    Bridge.call = (key, ...args) => key === 'get_geodata_status'
      ? new Promise(resolve => { finish = resolve; }) : orig.call(Bridge, key, ...args);
    navigate('settings');
    const port = document.querySelector('#portInput');
    port.focus();
    port.value = '9012';
    finish({ files: [{ name: 'probe.mmdb', exists: false }] });
    await Promise.resolve();
    Bridge.call = orig;
    return [document.querySelector('#portInput').value, document.activeElement === port,
      document.body.innerText.includes('probe.mmdb')];
  });
  assert.deepEqual(draft, ['9012', true, true]);
  await page.evaluate(() => navigate('subs'));
  await page.fill('#subName', 'draft');
  await page.check('#importViaProxy');
  await page.evaluate(async () => {
    S.state.profile.updated_at = 0;
    await refreshState();
  });
  assert.equal(await page.inputValue('#subName'), 'draft');
  assert.ok(await page.isChecked('#importViaProxy'));
  await page.evaluate(() => {
    navigate('settings');
    navigate('rules');
    navigate('subs');
    navigate('overview');
  });
  await page.waitForSelector('#heroTitle');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS', platform, width, theme);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const args of [['win', 1120, 740, 'light'], ['win',1366,768,'dark'], ['win', 890, 600, 'dark'],
      ['android', 390, 844, 'light'], ['android', 360, 760, 'dark'], ['android', 320, 640, 'light']]) {
      await check(browser, ...args);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
