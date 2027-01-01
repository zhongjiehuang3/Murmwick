'use strict';
// Local browser with synthetic guest storage and receipts. No upstream traffic.
const {chromium} = require('playwright');
const path = require('node:path'), assert = require('node:assert/strict');
const web = path.resolve(__dirname, '../src/main/webapp'),
      catalog = require('../src/main/resources/catalog.json');
const origin = 'http://127.0.0.1:34132';
async function check(browser, state) {
  const page = await browser.newPage();
  const errors = [], requests = [], offsets = [];
  const first = '已输出 🌊', second = '，接着回答。';
  let reply, restoredHistory, reads = 0, progress = 0;
  const responseGate = new Promise(resolve => {
    reply = resolve;
  });
  page.on('pageerror', err => errors.push(err.message));
  page.setDefaultTimeout(10000);
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({path: path.join(web, url.pathname === '/' ? 'index.html' : url.pathname)});
    const input = JSON.parse(route.request().postData() || '{}');
    if (url.pathname === '/api/run') {
      requests.push(input);
      await responseGate;
      return route.abort();
    }
    if (url.pathname === '/api/provider-operation') {
      assert.equal(input.operationId, requests[0].operationId);
      if (route.request().headers()['x-murmwick-progress'] === 'summary-v1') {
        const offset = Number(route.request().headers()['x-murmwick-reply-offset']);
        offsets.push(offset);
        if (state === 'TEXT') {
          progress++;
          if (progress === 2) return route.fulfill({status: 503});
          if (progress === 5) return route.fulfill({status: 204});
          const textDelta = progress === 1 ? first : progress === 3 ? second : '';
          return route.fulfill({
            json: {
              operationId: input.operationId,
              operationState: 'SENT',
              reasoningSummary: 'Earlier summary',
              textOffset: offset,
              textDelta,
              moreText: false
            }
          });
        }
        if (state !== 'SENT' || ++progress > 2) return route.fulfill({status: 204});
        return route.fulfill({
          json: {
            operationId: input.operationId,
            operationState: 'SENT',
            reasoningSummary: progress === 1 ? 'Earlier summary' : 'Earlier summary and live update'
          }
        });
      }
      const done = ++reads > 1 && state !== 'UNKNOWN';
      return route.fulfill({
        json: {
          operationState: done ? 'COMPLETED' : state === 'TEXT' ? 'SENT' : state,
          operationId: input.operationId,
          durability: 'single',
          result: done ? {
            text: state === 'TEXT' ? first + second + ' 完成。' : 'Recovered response',
            reasoningSummary: 'Earlier summary and live update'
          } : undefined
        }
      });
    }
    if (url.pathname === '/api/guest-session' && restoredHistory && state === 'SENT'
      && input.action === 'get')
      assert.ok(progress > 2, 'heavy guest history must wait for the active stream');
    const json = {
      '/api/catalog': catalog,
      '/api/server': {serverId: 1},
      '/api/cluster-health': {status: 'ready'},
      '/api/account': {signedIn: false},
      '/api/guest-session':
        input.action === 'get' ? {keys: {openai: 'local-fixture'}, history: restoredHistory} : {
          state: 'COMMITTED',
          action: input.action,
          transactionId: input.tx,
          operationId: crypto.randomUUID()
        }
    }[url.pathname]
      || {};
    return route.fulfill({json, headers: {'X-Four-Project-Durability': 'single'}});
  });
  try {
    await page.goto(origin);
    await page.locator('#necessaryCookies').click();
    if (state === 'TEXT')
      await page.evaluate(() => {
        const original = window.fetch;
        window.fetch = (url, init) => {
          if (new URL(url, location.href).pathname !== '/api/run') return original(url, init);
          // Record dispatch through the intercepted route and hold the stream open.
          original(url, init).catch(() => {});
          const {operationId} = JSON.parse(init.body);
          return Promise.resolve(new Response(new ReadableStream({
            start(controller) {
              window.emitFirst = text => controller.enqueue(new TextEncoder().encode('event: delta\ndata: '
                + JSON.stringify({operationId, operationState: 'SENT', text}) + '\n\n'));
            }
          }),
            {headers: {'Content-Type': 'text/event-stream'}}));
        };
      });
    await page.locator('#prompt').fill('Synthetic question');
    const dispatched = page.waitForRequest(request => request.url() === origin + '/api/run');
    await page.locator('#send').click();
    await dispatched;
    restoredHistory = await page.evaluate(() => StarStore.snapshot(chats, current.id, true));
    if (state === 'TEXT') {
      await page.evaluate(value => window.emitFirst(value), first);
      await page.getByText(first, {exact: true}).first().waitFor();
    }
    await page.reload();
    reply();
    if (state === 'TEXT') {
      const content = page.locator('.message.assistant .message-content');
      await page.getByText(first, {exact: true}).first().waitFor();
      assert.equal(reads, 0);
      await page.getByText(first + second, {exact: true}).first().waitFor();
      assert.equal(reads, 0);
      assert.equal(await page.locator('.reasoning-text').isVisible(), false);
      assert.equal(await page.evaluate(() => JSON.stringify(sessionStorage).includes('已输出')), false);
      await page.getByText(/Waiting for a reply/).waitFor();
      assert.equal((await content.innerText()).trim(), first + second);
      await page.waitForFunction(() => !StarProviderOperations.records().length);
      assert.equal((await content.innerText()).trim(), first + second + ' 完成。');
      assert.deepEqual(
        offsets, [0, first.length, first.length, (first + second).length, (first + second).length]);
    } else if (state === 'SENT') {
      await page.getByText('Earlier summary', {exact: true}).first().waitFor();
      await page.locator('.reasoning-block summary').click();
      await page.waitForFunction(
        () => document.querySelector('.reasoning-text')?.textContent.includes('and live update'));
      assert.equal(await page.locator('.reasoning-text').isVisible(), false);
      await page.locator('.reasoning-block summary').click();
      await page.getByText('Earlier summary and live update', {exact: true}).first().waitFor();
      await page.getByText(/Waiting for a reply/).waitFor();
      await page.getByText('Recovered response', {exact: true}).first().waitFor();
      await page.waitForFunction(() => !StarProviderOperations.records().length);
    } else {
      await page.locator('.message-tools').getByText(/Allow a separate request/).click();
      await page.getByText(/You can send a new message/).waitFor();
      assert.equal(await page.evaluate(() => StarProviderOperations.records()[0].archived), true);
    }
    if (state === 'SENT') {
      assert.equal(await page.evaluate(() => current.messages.at(-1).reasoningSummary),
        'Earlier summary and live update');
      assert.equal(
        await page.evaluate(() => JSON.stringify(sessionStorage).includes('Earlier summary')), false);
    }
    assert.equal(requests.length, 1);
    assert.deepEqual(errors, []);
    console.log(state, 'passed browser reload, dispatches', requests.length, 'status reads', reads);
  } finally {
    reply();
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    for (const state of ['TEXT', 'SENT', 'UNKNOWN'])
      await check(browser, state);
  } finally {
    await browser.close();
  }
})()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
