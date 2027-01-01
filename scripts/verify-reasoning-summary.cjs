'use strict';
// Offline browser fixture. Only synthetic public summary events enter the reply stream.
const {chromium} = require('playwright');
const assert = require('node:assert/strict'), path = require('node:path');
const web = path.resolve(__dirname, '../src/main/webapp'),
      catalog = require('../src/main/resources/catalog.json');
const origin = 'http://127.0.0.1:34132';
async function check(browser, width, manual) {
  const page = await browser.newPage({viewport: {width, height: 820}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({path: path.join(web, url.pathname === '/' ? 'index.html' : url.pathname)});
    const input = JSON.parse(route.request().postData() || '{}');
    const json = {
      '/api/catalog': catalog,
      '/api/server': {serverId: 1},
      '/api/cluster-health': {status: 'ready'},
      '/api/account': {signedIn: false},
      '/api/guest-session': input.action === 'get' ? {keys: {openai: 'local-fixture'}} : {
        state: 'COMMITTED',
        action: input.action,
        transactionId: input.tx,
        operationId: crypto.randomUUID()
      }
    }[url.pathname]
      || {};
    return route.fulfill({json, headers: {'X-Four-Project-Durability': 'single'}});
  });
  await page.addInitScript(() => {
    const original = window.fetch;
    window.fetch = (url, init) => {
      if (new URL(url, location.href).pathname !== '/api/run') return original(url, init);
      const {operationId} = JSON.parse(init.body);
      const stream = new ReadableStream({
        start(controller) {
          window.emitSummaryFixture = (type, text) => {
            const done = type === 'done';
            const payload =
              {text, operationId, operationState: done ? 'COMPLETED' : 'SENT', durability: 'single'};
            controller.enqueue(
              new TextEncoder().encode('event: ' + type + '\ndata: ' + JSON.stringify(payload) + '\n\n'));
            if (done) controller.close();
          };
        }
      });
      return Promise.resolve(new Response(stream, {headers: {'Content-Type': 'text/event-stream'}}));
    };
  });
  try {
    await page.goto(origin);
    await page.locator('#necessaryCookies').click();
    await page.locator('#prompt').fill('Test question');
    await page.locator('#send').click();
    await page.waitForFunction(() => typeof window.emitSummaryFixture === 'function');
    const block = page.locator('.reasoning-block'), header = block.locator('summary'),
          body = block.locator('.reasoning-text');
    assert.equal(await block.count(), 0);
    const emit = (type, text) =>
      page.evaluate(([type, text]) => window.emitSummaryFixture(type, text), [type, text]);
    await emit('reasoning', 'First summary.');
    await body.waitFor({state: 'visible'});
    assert.match(await header.innerText(), /Reasoning summary/);
    if (manual) await header.click();
    await emit('reasoning', ' Second summary.');
    await page.waitForFunction(
      () => document.querySelector('.reasoning-text').textContent.includes('Second summary.'));
    assert.equal(await body.isVisible(), !manual);
    if (manual) {
      await header.press('Enter');
      await body.waitFor({state: 'visible'});
    }
    await emit('delta', 'Final answer.');
    await page.locator('.message.assistant .message-content').getByText('Final answer.').waitFor();
    await emit('done', '');
    await page.waitForFunction(() => !busy);
    assert.equal(await body.isVisible(), manual);
    await header.click();
    assert.equal(await body.isVisible(), !manual);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    console.log(
      width, manual ? 'manual keyboard and pointer state preserved' : 'auto disclosure and collapse passed');
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    await check(browser, 1280, false);
    await check(browser, 390, true);
  } finally {
    await browser.close();
  }
})()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
