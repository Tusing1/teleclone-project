// Optional offline UI regression test after an isolated npm run mobile:build.
// Requires playwright-core and Chrome or Edge. Never connect to a live backend.
const { chromium } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  assert = require('node:assert/strict');
async function run(b, width, height, reducedMotion) {
  const p = await b.newPage({ reducedMotion, viewport: { width, height }, serviceWorkers: 'block' });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.hostname !== 'localhost') return r.abort();
    const file = path.resolve('dist-native', '.' + (u.pathname === '/' ? '/index.html' : u.pathname));
    if (!file.startsWith(path.resolve('dist-native') + path.sep) || !fs.existsSync(file)) return r.abort();
    return r.fulfill({ path: file });
  });
  await p.addInitScript({
    content:
      'window.studyGramScene="inbox"; window.webkit={messageHandlers:{bridge:{},studyGramReady:{postMessage:(x)=>window.finished=x}}};' +
      fs.readFileSync('scripts/apple-preview.js', 'utf8'),
  });
  await p.addInitScript(() => {
    window.trace = [];
    window.q = [];
    window.events = {};
    window.mics = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.mics++;
      throw Error('Unexpected media');
    };
    const header = (name) => ({
      name,
      methods: [
        'status',
        'enroll',
        'consume',
        'system',
        'appLock',
        'onWifi',
        'removeListener',
        'addListener',
        'getInfo',
        'getLaunchUrl',
        'getState',
        'playback',
        'audio',
        'dismiss',
        'disable',
        'protectChatKey',
      ].map((name) => ({ name, rtype: name === 'addListener' ? 'callback' : 'promise' })),
    });
    window.Capacitor = {
      PluginHeaders: ['StudyApple', 'StudyDevice', 'App', 'StudyFiles'].map(header),
      nativeCallback(n, m, o, cb) {
        if (n === 'StudyApple') window.events[o.eventName] = cb;
        return 1;
      },
      async nativePromise(n, m, o) {
        if (n === 'StudyApple') window.trace.push([n, m, o?.op]);
        if (m === 'system' && o.op === 'next') return window.q.shift() || {};
        if (m === 'system') return { ok: window.allow !== false };
        if (m === 'status') return { configured: false, allowed: false };
        if (m === 'consume') return;
        return {};
      },
    };
    window.sendProbe = (action) => {
      const id = (n) => '20000000-0000-4000-8000-' + String(n).padStart(12, '0');
      window.q.push({ action, owner: id(1), event: id(888), chat: id(101) });
      window.events.systemCall({});
    };
  });
  await p.goto('http://localhost/');
  try {
    await p.waitForFunction(() => window.finished === 'inbox' && window.events.systemCall, null, {
      timeout: 11000,
    });
    await p.evaluate(() => window.sendProbe('recover'));
    await p.waitForFunction(() => window.finished === 'fallback', null, { timeout: 6500 });
    const accept = p.getByRole('button', { name: 'Accept call' });
    const decline = p.getByRole('button', { name: 'Decline call' });
    const show = async () => {
      await p.evaluate(() => window.sendProbe('recover'));
      await accept.waitFor({ timeout: 3000 });
    };
    const gone = async () => {
      await accept.waitFor({ state: 'detached', timeout: 3000 });
      assert.equal(await p.evaluate(() => window.mics), 0);
    };
    await p.getByRole('dialog').evaluate((e) => Promise.all(e.getAnimations().map((x) => x.finished)));
    console.log(
      'screen',
      [width, height, reducedMotion],
      'bounds',
      await accept.boundingBox(),
      await p.getByRole('dialog').boundingBox(),
    );
    for (const button of [accept, decline]) {
      const box = await button.boundingBox();
      const rect = await p.getByRole('dialog').boundingBox();
      assert(
        box && rect && box.y >= rect.y && box.y + box.height <= rect.y + rect.height,
        'clipped controls',
      );
      await button.click({ trial: true, timeout: 3000 });
      assert(
        box &&
          box.x >= 0 &&
          box.y >= 0 &&
          box.width >= 44 &&
          box.height >= 44 &&
          box.x + box.width <= width &&
          box.y + box.height <= height,
        JSON.stringify(box),
      );
    }
    await p.evaluate(() => window.sendProbe('recover'));
    await p.waitForFunction(() => window.trace.filter((v) => v[2] === 'recover').length >= 2, null, {
      timeout: 3000,
    });
    assert.equal(await accept.count(), 1);
    await p.keyboard.press('Escape');
    await gone();
    await show();
    await p.evaluate(() => (window.allow = false));
    await accept.click();
    await gone();
    await p.evaluate(() => (window.allow = true));
    await show();
    await p.evaluate(() => {
      const orig = window.Capacitor.nativePromise;
      window.Capacitor.nativePromise = async (n, m, o) =>
        m === 'system' && o.op === 'recover'
          ? await new Promise((res) => (window.release = () => res({ ok: true })))
          : orig(n, m, o);
    });
    await accept.click();
    await p.waitForFunction(() => !!window.release, null, { timeout: 3000 });
    await p.evaluate(() => window.sendProbe('cancel'));
    await gone();
    await p.evaluate(() => window.release());
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    assert.equal(await p.evaluate(() => window.mics), 0);
    assert.equal(await accept.count(), 0);
    assert(!(await p.evaluate(() => history.state?.usr?.autoJoin)));
    console.log(
      'Passed',
      [width, height, reducedMotion],
      'visible touch targets, duplicate, dismiss, lock during answer and caller cancellation during Answer',
    );
    assert.deepEqual(errors, []);
  } finally {
    await p.close();
  }
}
(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
  try {
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [320, 568],
      [568, 320],
      [834, 1194],
      [1194, 834],
      [375, 667],
      [667, 375],
    ]) {
      await run(browser, width, height, width === 375 || height === 375 ? 'reduce' : 'no-preference');
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
