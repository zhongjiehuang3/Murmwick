const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const web = path.join(__dirname, '../../main/webapp'),
  source = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
test('only the configured chat and voice models are offered and creation controls are gone', () => {
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  const catalog = JSON.parse(fs.readFileSync(path.join(web, '../resources/catalog.json'), 'utf8'));
  const config = require('../../../research/official-models.json');
  const models = config.integrations[config.activeProvider].models;
  assert.deepEqual(catalog.providers.map(p => p.id), [config.activeProvider]);
  assert.deepEqual(catalog.models.map(m => m.id), models.map(m => m.id));
  assert.equal(models.length, 2);
  assert.ok(catalog.models[0].categories.includes('chat'));
  assert.deepEqual(catalog.models[1].categories, ['realtime']);
  assert.deepEqual(Object.keys(catalog.chatModes), ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.doesNotMatch(
    html,
    /id="(?:quickModel|modelDirection|libraryDirection|suggestionPrompts|suggestedPrompts|dictation|createImage)"/
  );
  assert.doesNotMatch(html, /<select id="task"/);
  assert.match(html, /id="startVoice"/);
});
test('homepage keeps advanced connection and pricing controls off the sidebar', () => {
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  for (const id of ['currentApi', 'viewCallSource', 'sourceDialog'])
    assert(!html.includes('id="' + id + '"'));
  assert(!html.includes('src="source-viewer.js'));
  for (const id of ['accountSaveKey', 'apiKey', 'detailDialog', 'connectProvider'])
    assert(html.includes('id="' + id + '"'));
  const sidebar = html.match(/<aside class="sidebar"[\s\S]*?<\/aside>/)[0];
  assert.match(sidebar, /<select id="provider" hidden/);
  assert.match(sidebar, /<input id="apiKey"[^>]* hidden>/);
  assert.doesNotMatch(sidebar, /Official provider|API Key|Request history|Model details|Flagship picks/i);
  assert.match(html.match(/<dialog id="setupDialog"[\s\S]*?<\/dialog>/)[0], /id="providerRequestHistory"/);
  assert.match(
    html,
    /<details id="passwordSettings" class="account-disclosure"><summary>Change password<\/summary><form id="passwordForm">/
  );
  assert.match(html, /<details id="keyVault" class="account-disclosure"><summary>API key vault<\/summary>/);
  const api = vm.createContext({ $: () => null });
  const links = fs.readFileSync(path.join(web, 'api-links.js'), 'utf8');
  vm.runInContext(
    links.slice(
      links.indexOf('function refreshCurrentApi(){'),
      links.indexOf('function showApiDirectory(){')
    ),
    api
  );
  assert.doesNotThrow(() => vm.runInContext('refreshCurrentApi()', api));
});
test('pointer feedback has one pending frame and cancels on hidden or reduced motion', () => {
  const handlers = {},
    media = [],
    calls = [];
  let hidden = false;
  const target = { style: { setProperty: (...x) => calls.push(x), removeProperty: () => {} } };
  const ctx = vm.createContext({
    matchMedia: () => {
      const m = { matches: media.length === 1, addEventListener: (name, fn) => (m.change = fn) };
      media.push(m);
      return m;
    },
    document: {
      get hidden() {
        return hidden;
      },
      addEventListener: (name, fn) => (handlers[name] = fn),
    },
    requestAnimationFrame: fn => {
      calls.push('frame');
      return 1;
    },
    cancelAnimationFrame: () => calls.push('cancel'),
  });
  vm.runInContext(fs.readFileSync(path.join(web, 'gentle-motion.js'), 'utf8'), ctx);
  const event = { target: { closest: () => target }, clientX: 10, clientY: 20 };
  handlers.pointermove(event);
  handlers.pointermove(event);
  assert.equal(calls.filter(x => x === 'frame').length, 1);
  hidden = true;
  handlers.visibilitychange();
  assert(calls.includes('cancel'));
  hidden = false;
  media[0].matches = true;
  handlers.pointermove(event);
  assert.equal(calls.filter(x => x === 'frame').length, 1);
});
test('batch has no user-facing creation or recovery controls', () => {
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8'),
    advanced = fs.readFileSync(path.join(web, 'advanced.js'), 'utf8');
  assert.doesNotMatch(
    html,
    /Batch jobs|Asynchronous batch|id="batch(?:Panel|Inputs|JobId|Jobs|Recovery)"|id="(?:submitBatch|loadBatches|recoverBatch|moreBatches)"/i
  );
  assert.doesNotMatch(advanced, /batchCall|batchJobs|submitBatch|loadBatches|recoverBatch|batchPollCursor/);
  assert.match(advanced, /function downloadJson\(/);
});
test('encrypted Kimi context is bounded and only follows the same provider and model', () => {
  const ctx = vm.createContext({});
  vm.runInContext(
    source.slice(
      source.indexOf('function validatedProviderContext('),
      source.indexOf('function primaryDirection(')
    ),
    ctx
  );
  const run = js => JSON.parse(vm.runInContext(`JSON.stringify(${js})`, ctx));
  const message =
    "{role:'assistant',content:'answer',provider:'moonshot',model:'kimi-k3',providerContext:{provider:'moonshot',model:'kimi-k3',token:'sealed_context-123'}}";
  assert.equal(
    run(`outgoingHistoryMessage(${message},'moonshot','kimi-k3')`).providerContext.token,
    'sealed_context-123'
  );
  assert.equal(
    run(`outgoingHistoryMessage(${message},'moonshot','kimi-k3.1-pro')`).providerContext,
    undefined
  );
  assert.equal(run(`outgoingHistoryMessage(${message},'openai','gpt-6.2-sol')`).providerContext, undefined);
  assert.equal(
    run(`outgoingHistoryMessage({...${message},role:'user'},'moonshot','kimi-k3')`).providerContext,
    undefined
  );
  assert.equal(
    run(
      `outgoingHistoryMessage({...${message},providerContext:{provider:'moonshot',model:'kimi-k3',token:'x'.repeat(140001)}},'moonshot','kimi-k3')`
    ).providerContext,
    undefined
  );
  assert.equal(
    run(
      `outgoingHistoryMessage({...${message},providerContext:{provider:'moonshot',model:'kimi-k3',token:'wrong='}},'moonshot','kimi-k3')`
    ).providerContext,
    undefined
  );
});
