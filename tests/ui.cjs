// Run with playwright-core and Chrome. Never attach to a running browser or proxy.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const web = path.resolve(__dirname, '../web');

async function check(browser, platform, width, height, theme) {
  const page = await browser.newPage({ viewport: { width, height } });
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
    for (const args of [['win', 1120, 740, 'light'], ['win', 890, 600, 'dark'],
      ['android', 390, 844, 'light'], ['android', 360, 760, 'dark'], ['android', 320, 640, 'light']]) {
      await check(browser, ...args);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
