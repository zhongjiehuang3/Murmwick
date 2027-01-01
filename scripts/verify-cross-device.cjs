'use strict';
// An isolated phone session has no local provider identifiers. All network
// requests are intercepted. The desktop's cloud operation is synthetic.
const {chromium} = require('playwright');
const path = require('node:path'), assert = require('node:assert/strict');
const web = path.resolve(__dirname, '../src/main/webapp'),
      catalog = require('../src/main/resources/catalog.json');
const origin = 'http://127.0.0.1:34132';
async function verify(browser, initialLogin) {
  const page = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const id = crypto.randomUUID(), tab = 'a'.repeat(32), email = 'owner@example.test';
  let loggedIn = initialLogin, reads = 0, finished = false;
  const errors = [], offsets = [], writes = [];
  page.on('pageerror', err => errors.push(err.stack));
  page.setDefaultTimeout(12000);
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({path: path.join(web, url.pathname === '/' ? 'index.html' : url.pathname)});
    const input = JSON.parse(request.postData() || '{}'), headers = {'X-Four-Project-Durability': 'single'};
    const send = json => route.fulfill({json, headers});
    if (url.pathname === '/api/guest-session' && !finished)
      return route.fulfill({status: 429, json: {code: 'MEMORY_BUSY'}, headers: {'Retry-After': '1'}});
    if (url.pathname === '/api/account') {
      if (input.action === 'login') {
        loggedIn = true;
        return send({ok: true, operationId: input.operationId, operationState: 'COMMITTED'});
      }
      if (!loggedIn) return send({signedIn: false});
      const answer = {
        role: 'assistant',
        provider: 'openai',
        model: 'gpt-5',
        providerOwnerTab: tab,
        providerOperationId: id,
        incomplete: !finished,
        content: finished ? 'Start 🌊 continuing. Done.' : '',
        reasoningSummary: finished ? 'Earlier and later' : ''
      };
      const item = {
        id: 'chat1',
        title: 'Example',
        revision: finished ? 2 : 1,
        data: {messages: [{role: 'user', content: 'Question'}, answer]}
      };
      return send({
        signedIn: true,
        email,
        keys: {},
        workspaceBootstrap:
          {paginationProtocol: 1, snapshot: 'b'.repeat(64), total: 1, nextOffset: null, chats: [item]}
      });
    }
    if (url.pathname === '/api/provider-operation') {
      assert.deepEqual(input, {operationId: id, ownerTab: tab, expectedEmail: email});
      assert.equal(request.headers()['x-murmwick-progress'], 'summary-v1');
      const offset = Number(request.headers()['x-murmwick-reply-offset']);
      offsets.push(offset);
      if (++reads === (initialLogin ? 3 : 4)) {
        finished = true;
        return route.fulfill({status: 204});
      }
      return send({
        operationId: id,
        operationState: 'SENT',
        reasoningSummary: reads === 1 ? 'Earlier' : 'Earlier and later',
        textOffset: offset,
        textDelta: reads === 1 && !initialLogin
          ? ''
          : offset === 0 ? 'Start 🌊' : ' continuing.',
        moreText: false
      });
    }
    if (['/api/run', '/api/provider-stop'].includes(url.pathname) || input.action === 'saveChat')
      writes.push(url.pathname);
    return send(({
      '/api/catalog': catalog,
      '/api/server': {serverId: 4},
      '/api/cluster-health': {status: 'ready'},
      '/api/guest-session': {keys: {}}
    })[url.pathname]
      || {});
  });
  try {
    await page.goto(origin);
    await page.locator('#necessaryCookies').click();
    if (!initialLogin) {
      await page.locator('#accountButton').click();
      await page.locator('#accountEmail').fill(email);
      await page.locator('#accountPassword').fill('fixture-password');
      await page.locator('#accountSubmit').click();
      await page.getByText('Earlier', {exact: true}).first().waitFor();
      await page.locator('.reasoning-block summary').click();
    }
    await page.getByText('Start 🌊', {exact: true}).first().waitFor();
    assert.equal(await page.locator('.reasoning-text').isVisible(), false);
    await page.locator('.reasoning-block summary').click();
    await page.getByText('Earlier and later', {exact: true}).first().waitFor();
    await page.getByText('Start 🌊 continuing.', {exact: true}).first().waitFor();
    assert.equal(finished, false);
    await page.getByText('Start 🌊 continuing. Done.', {exact: true}).first().waitFor();
    assert.deepEqual(offsets, initialLogin ? [0, 8, 20] : [0, 0, 8, 20]);
    await page.waitForFunction(() => ready && cloudReady);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    console.log(initialLogin ? 'existing session' : 'new phone login', 'passed', offsets);
  } catch (e) {
    console.log(errors, offsets, writes, (await page.locator('body').innerText()).slice(0, 500));
    throw e;
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    for (const initial of [false, true])
      await verify(browser, initial);
  } finally {
    await browser.close();
  }
})()
  .catch(e => {
    console.error(e);
    process.exitCode = 1;
  });
