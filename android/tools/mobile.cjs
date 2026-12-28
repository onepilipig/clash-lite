// Run from repository root using playwright-core and Chrome. No Android device or network required.
const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  { pathToFileURL } = require('node:url');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.stack);
    });
    p.on('dialog', (d) => d.accept());
    await p.route(/^https?:/, (r) => r.abort());
    await p.addInitScript({ path: 'web/mock.js' });
    await p.addInitScript(() => {
      window.calls = [];
      window.AndroidBridge = {
        callAsync: async (id, m, args) => {
          const a = JSON.parse(args);
          calls.push([m, ...a]);
          let r;
          if (window.fail === m) r = { ok: false, error: '模拟失败' };
          else if (m === 'set_option') r = { ok: true };
          else if (m === 'set_setting') {
            window.options = { ...window.options, [a[0]]: a[1] };
            r = { ok: true };
          }
          else if (m === 'set_app_proxy') {
            window.selection = { app_proxy_mode: a[0], app_proxy_list: a[1], domestic_bypass: a[2] };
            r = { ok: true };
          } else if (m === 'get_installed_apps')
            r = {
              apps: [
                { name: '应用', pkg: 'example.app' },
                { name: '抖音', pkg: 'com.ss.android.ugc.aweme', domestic: '抖音' },
                { name: '微信', pkg: 'com.tencent.mm', domestic: '微信' },
                { name: '抖音', pkg: 'example.fake' },
                { name: 'Google Play', pkg: 'com.android.vending' },
              ],
            };
          else if (m === 'document' && a[0] === 'quota')
            r = {
              quota: {
                month: new Date().toISOString().slice(0, 7),
                used: 10940000000,
                limit: 1800e9,
                warning_at: 1500e9,
                updated: Math.floor(Date.now() / 1000),
              },
            };
          else if (m === 'paste' || m === 'document') r = { text: 'https://example.invalid/sub' };
          else if (m === 'diagnose') r = { pass: true, ms: 92 };
          else r = await Mock.call(m, a);
          if (m === 'set_mode' && r.ok && typeof a[1] === 'boolean') window.simpleRules = a[1];
          if (m === 'get_state') {
            Object.assign(r, {
              app_version: '1.1.4',
              core_bundled: 'v1.19.35',
              connected_seconds: 3601,
              core_running: true,
            });
            Object.assign(
              r.settings,
              { ipv6: true, reconnect: true, simple_rules: !!window.simpleRules, app_proxy_mode: 'all' },
              { health_check: true, play_assist: true },
              window.options || {},
              window.selection || {},
            );
            if (window.emptyProfile) r.profile = null;
          }
          window.__onAndroidResult(id, JSON.stringify(r));
        },
      };
    });
    await p.goto(pathToFileURL(path.resolve('android/app/src/main/assets/web/index.html')).href);
    const click = async (op, v) => {
      await p
        .locator('[data-do="' + op + '"]' + (v == null ? '' : '[data-v="' + v + '"]'))
        .and(p.locator(':not(.shade)'))
        .first()
        .click();
      await p.waitForFunction(() => !busy);
    };
    const page = async (k) => {
      await p.evaluate((k) => go(k), k);
      await p.waitForFunction(() => !document.body.innerText.includes('加载中'));
      assert(!/暂时无法|操作失败/.test(await p.innerText('body')), await p.innerText('body'));
    };
    await p.waitForSelector('#switch');
    for (const k of ['nodes', 'subs', 'conns', 'rules', 'logs', 'settings', 'about']) {
      for (const hardware of [false, true]) {
        await page(k);
        if (hardware) assert.equal(await p.evaluate(() => window.mobileBack()), true);
        else await click('back');
        await p.waitForSelector('.drawer');
        await p.waitForFunction(() => !loading);
        assert.equal(await p.evaluate(() => page), 'home');
        assert.equal(await p.evaluate(() => window.mobileBack()), true);
        assert.equal(await p.locator('.drawer').count(), 0);
        assert.equal(await p.evaluate(() => window.mobileBack()), false);
      }
    }
    const quotaTest = await p.evaluate(() => {
      const data = {
        used: 10940000000,
        limit: 1800e9,
        warning_at: 1500e9,
        updated: Math.floor(Date.now() / 1000),
        month: new Date().toISOString().slice(0, 7),
      };
      return [
        serverQuota(data),
        serverQuota({ ...data, used: 1800e9 }),
        serverQuota({ ...data, updated: 1 }),
        serverQuota(null),
      ];
    });
    assert.match(quotaTest[0], /1789.06 GB/);
    assert.match(quotaTest[0], /10.94 GB/);
    assert.match(quotaTest[1], /已达停用线/);
    assert.match(quotaTest[2], /上次记录/);
    assert.equal(quotaTest[3], '');
    await click('quotaMenu');
    await click('readQuota', 'quota');
    assert.match(await p.innerText('#quota'), /1789.06 GB/);
    await click('power');
    await p.waitForFunction(() => !document.getElementById('toast').textContent);
    for (const [width, height, top, bottom] of [
      [400, 890, 45, 24],
      [390, 844, 40, 24],
      [360, 740, 34, 22],
      [320, 640, 24, 32],
      [320, 568, 24, 24],
      [412, 915, 42, 36],
      [360, 720, 44, 48],
      [320, 640, 32, 48],
      [400, 823, 45, 24],
    ]) {
      await p.setViewportSize({ width, height });
      await p.evaluate(
        ([top, bottom]) => {
          document.documentElement.style.setProperty('--safe-top', top + 'px');
          document.documentElement.style.setProperty('--safe-bottom', bottom + 'px');
        },
        [top, bottom],
      );
      const layout = await p.evaluate(() => {
        const main = document.querySelector('main');
        const rect = (s) => document.querySelector(s).getBoundingClientRect();
        return [
          main.scrollHeight - main.clientHeight,
          main.scrollWidth - main.clientWidth,
          rect('.orbit').height,
          rect('.orbit').width,
          rect('#chartBox').height,
          rect('main').bottom - rect('#quota').bottom,
        ];
      });
      await p.evaluate(() => {
        const main = document.querySelector('main');
        const title = document.querySelector('#quota .quotaTitle b');
        const text = title.textContent;
        title.textContent = '上次记录 · 距停用还剩 1789.06 GB';
        const extra = main.scrollHeight - main.clientHeight;
        title.textContent = text;
        if (extra > 1) throw Error('stale quota overflow ' + innerHeight + ' ' + extra);
      });
      console.log(width, height, layout);
      if (process.env.CAPTURE)
        await p.screenshot({ path: path.join(process.env.CAPTURE, 'home-' + height + '.png') });
      assert(
        layout[0] <= 1 &&
          layout[1] <= 1 &&
          Math.abs(layout[2] - layout[3]) < 1 &&
          layout[4] > 20 &&
          layout[5] >= 0,
        'home overflow or distortion',
      );
    }
    await p.evaluate(() => document.documentElement.removeAttribute('style'));
    await click('power');
    await click('quotaMenu');
    await click('clearQuota');
    assert.doesNotMatch(await p.innerText('#quota'), /1789.06 GB/);
    await click('power');
    for (const width of [390, 320, 412]) {
      await p.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      for (const k of ['home', 'menu', 'nodes', 'subs', 'conns', 'rules', 'logs', 'settings', 'about']) {
        if (k === 'menu') await click('menu');
        else await page(k);
        const overflow = await p.evaluate(() =>
          [...document.querySelectorAll('main,.drawer')]
            .filter((e) => e.scrollWidth > e.clientWidth + 2)
            .map((e) => e.scrollWidth),
        );
        assert(!overflow.length, k + ' layout overflow ' + width + ' ' + overflow);
        if (process.env.CAPTURE && width === 390)
          await p.screenshot({ path: path.join(process.env.CAPTURE, 'v110-' + k + '.png') });
        if (k === 'menu') {
          await click('theme', width === 320 ? 1 : 0);
          await click('dismiss');
        }
      }
    }
    await page('home');
    const labels = await p.evaluate(() => {
      const old = state;
      state = { ...old, system_proxy: true, mode: 'rule' };
      const result = ['offline', 'failed', 'recovering', 'ok', 'unselected'].map((status) => {
        state.link_state = status;
        paintHome();
        return $('summary').innerText.trim();
      });
      state = old;
      paintHome();
      return result;
    });
    assert.deepEqual(labels, ['等待网络','外网检测失败','正在重连','外网可用','请检查代理出口']);
    await page('rules');
    for (const k of [1, 0]) {
      await click('policy', k);
      assert.deepEqual(await p.evaluate(() => calls.filter((x) => x[0] === 'set_mode').at(-1)), ['set_mode','rule',k === 1]);
    }
    await page('home');
    for (const k of [2, 1, 0]) {
      await click('mode', k);
      assert.equal(await p.evaluate(() => state.mode), ['rule', 'global', 'direct'][k]);
    }
    await p.evaluate(() => (window.fail = 'set_mode'));
    await click('mode', 2);
    assert.equal(await p.evaluate(() => state.mode), 'rule');
    await p.evaluate(() => (window.fail = ''));
    await page('nodes');
    await click('fav');
    await click('tab', 1);
    await click('test');
    await click('tab', 0);
    await click('sort');
    await click('batch');
    await page('subs');
    await click('scan');
    assert.equal(await p.inputValue('#subUrl'), 'https://example.invalid/sub');
    await click('dismiss');
    await click('interval');
    await click('setInterval', 6);
    await page('conns');
    await click('conn');
    await click('pause');
    await click('tab', 2);
    await click('pause');
    await page('logs');
    await click('logDetail');
    await click('dismiss');
    await click('options');
    await click('export');
    await page('rules');
    await p.fill('#domain', 'www.google.com');
    await click('lookup');
    assert((await p.innerText('#result')).length > 0);
    await click('newRule');
    await p.fill('#pattern', 'example.invalid');
    await click('saveRule');
    await click('advanced');
    await p.fill('#ruleQuery', 'google');
    await click('dismiss');
    await page('settings');
    const dy = 'com.ss.android.ugc.aweme';
    const wx = 'com.tencent.mm';
    await click('domestic');
    assert.equal(await p.locator('[data-do="quickPkg"]').count(), 2);
    assert.equal(await p.locator('[data-v="example.fake"]').count(), 0);
    await click('dismiss');
    assert.equal(await p.evaluate(() => window.selection), undefined);
    await click('domestic');
    if (process.env.CAPTURE) await p.screenshot({ path: path.join(process.env.CAPTURE, 'quick.png') });
    await click('quickDouyin');
    assert.deepEqual(await p.evaluate(() => window.selection.domestic_bypass), [dy]);
    await click('domestic');
    await click('quickAll');
    assert.deepEqual(await p.evaluate(() => window.selection.domestic_bypass), [dy, wx]);
    await page('rules');
    await click('domestic');
    await click('quickPkg', wx);
    await click('quickApply');
    assert.deepEqual(await p.evaluate(() => window.selection.domestic_bypass), [dy]);
    await page('settings');
    await click('apps');
    await click('appMode', 2);
    await click('pkg', dy);
    await click('saveApps');
    assert.match(await p.innerText('#toast'), /至少/);
    await click('pkg', dy);
    await click('dismiss');
    await click('domestic');
    await click('quickClear');
    assert.deepEqual(await p.evaluate(() => window.selection.domestic_bypass), []);
    await click('apps');
    await click('appMode', 2);
    await click('pkg');
    await click('saveApps');
    await click('domestic');
    await click('quickAll');
    await click('domestic');
    await click('quickClear');
    assert.deepEqual(await p.evaluate(() => window.selection), {
      app_proxy_mode: 'whitelist',
      app_proxy_list: ['example.app'],
      domestic_bypass: [],
    });
    await click('dns');
    await click('setDns', 'google');
    for (const key of ['health_check','play_assist']) {
      await click('toggle', key);
      assert.equal(await p.evaluate((key) => settings[key], key), false);
      await click('toggle', key);
      assert.equal(await p.evaluate((key) => settings[key], key), true);
    }
    await click('core');
    await click('dismiss');
    await click('backup');
    await click('form', 'backup');
    await p.fill('#pass', 'sample-password');
    await p.fill('#repeat', 'sample-password');
    await click('document');
    await click('diag');
    await click('runDiag');
    await p.waitForFunction(() => document.getElementById('diag-ip')?.textContent === '92 ms');
    await click('dismiss');
    await page('about');
    await click('privacy');
    await click('dismiss');
    await p.evaluate(() => {
      window.emptyProfile = true;
      Mock.sys = false;
    });
    await page('home');
    await click('power');
    await p.waitForSelector('[data-do="file"]');
    const c = await p.evaluate(() => calls.map((x) => x[0]));
    for (const key of [
      'set_custom_rules',
      'set_app_proxy',
      'set_option',
      'set_mode',
      'test_delay',
      'test_node_delay',
      'set_system_proxy',
      'document',
      'diagnose',
    ])
      assert(c.includes(key), key);
    assert.deepEqual(errors, []);
    console.log('Mobile screens and interactions OK', new Set(c).size, 'bridge methods');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
