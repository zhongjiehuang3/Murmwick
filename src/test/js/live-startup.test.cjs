const createVoiceContext = require("./voice-context.cjs");
const { test } = require('node:test'),
  path = require('node:path'),
  { webcrypto: crypto } = require('node:crypto');
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict');
const { create } = require('../../main/webapp/provider-operations.js');
const catalog = require('../resources/catalog.json');
const src = name => fs.readFileSync(path.join(__dirname, '../../main/webapp/' + name + '.js'), 'utf8');
const calls = [],
  mem = new Map(),
  storage = { getItem: k => mem.get(k), setItem: (k, v) => mem.set(k, v) };
const mockFetch = async (url, init) => {
  let input = JSON.parse(init.body);
  calls.push(url);
  if (url === 'api/check') {
    let success = input.apiKey === 'sample-B';
    const result = {
      operationId: input.operationId,
      operationState: 'COMPLETED',
      durability: 'single',
      ...(success
        ? { status: 'verified' }
        : { status: 'rejected', reason: 'credentials', error: 'Mock rejection for A' }),
    };
    return Response.json(result, { status: success ? 200 : 401 });
  }
  if (url === 'api/provider-operation')
    return Response.json({ operationId: input.operationId, operationState: 'UNKNOWN' });
  throw Error('unexpected mock route');
};
const api = create({ storage, crypto, fetch: mockFetch, tab: () => 'b'.repeat(32) });
const html = () => fs.readFileSync(path.join(__dirname, '../../main/webapp/index.html'), 'utf8');
const controls = Object.fromEntries(
  [...html().matchAll(/\bid="([^"]+)"/g)].map(([m, id]) => [
    id,
    { value: '', dataset: {}, addEventListener() {}, setAttribute() {}, focus() {} },
  ])
);
const $ = id => controls[id];
const base = {
  $,
  t: s => s,
  errorText: s => s,
  accountEmail: '',
  AbortController,
  setTimeout,
  clearTimeout,
  catalog,
  providers: catalog.providers,
  StarProviderOperations: api,
  document: { addEventListener() {}, querySelectorAll: () => [] },
  window: { addEventListener() {} },
  navigator: {},
  ready: true,
  busy: false,
  cloudHydrating: false,
  realtimeActive: false,
  realtimeConnected: false,
  publicInsecure: false,
  refreshConnectionSummary() {},
  refreshReasoningControl() {},
  scheduleHistorySave() {},
  showError(msg) {
    $('error').textContent = msg;
  },
};
test('rejected API keys cannot block checking a replacement or replay a prior result', async () => {
  const experience = src('experience');
  const ctx = createVoiceContext({ ...base });
  vm.runInContext(experience.slice(0, experience.indexOf("window.addEventListener('beforeunload'")), ctx);
  const states = [];
  for (const v of ['sample-A', 'sample-B']) {
    $('setupKey').value = v;
    await ctx.checkConnection();
    states.push({ label: v, blocked: $('finishSetup').disabled, notice: $('setupCheckStatus').textContent });
  }
  assert.deepEqual(calls, ['api/check', 'api/check']);
  assert.equal(states[0].blocked, true);
  assert.equal(states[1].blocked, false);
  assert.equal(states[1].notice, '密钥已验证');
  assert.equal(api.records().length, 0);
  assert.doesNotMatch(JSON.stringify([...mem.values()]), /sample-[AB]/);
});
test('composer can query an unconfirmed session and explicitly reconnect to Live', async () => {
  const app = src('app');
  const advanced = src('advanced');
  $('provider').value = 'openai';
  $('task').value = 'chat';
  $('model').value = catalog.chatModes.medium.model;
  $('apiKey').value = 'sample';
  const voiceModel = catalog.models.find(m => m.categories.includes('realtime'));
  const pending = await api.prepare('realtime', {
    provider: 'openai',
    model: voiceModel.id,
    voice: 'quartz',
  });
  api.markUnknown(pending.id);
  const ctx = createVoiceContext({ ...base, chatModeId: 'medium', TextEncoder, TextDecoder });
  vm.runInContext(
    app.slice(app.indexOf('function configuredModel()'), app.indexOf('function validatedProviderContext(')),
    ctx
  );
  vm.runInContext(advanced, ctx);
  ctx.refreshComposerVoice();
  $('startVoice').onclick();
  for (let n = 0; n < 100 && $('realtimeRecovery').hidden; n++)
    await new Promise(resolve => setTimeout(resolve, 2));
  assert.equal($('realtimePanel').hidden, false);
  assert.equal($('realtimeRecovery').hidden, false);
  const n = calls.length;
  await $('realtimeCheckPrevious').onclick();
  assert.equal(n + 1, calls.length);
  assert.equal(calls.at(-1), 'api/provider-operation');
  let restarted;
  ctx.connectRealtime = async (dictation, model) => {
    restarted = model.id;
  };
  await $('realtimeStartSeparate').onclick();
  assert.equal(restarted, voiceModel.id);
  assert.equal(api.records().find(item => item.id === pending.id).archived, true);
});
test('voice history keeps only completed plain text and respects the UTF-8 limit', () => {
  const advanced = src('advanced'),
    ctx = createVoiceContext({ TextEncoder, TextDecoder });
  vm.runInContext(
    advanced.slice(
      advanced.indexOf('function liveHistory('),
      advanced.indexOf('function currentLiveHistory')
    ),
    ctx
  );
  const history = ctx.liveHistory([
    { role: 'developer', content: 'ignore' },
    { role: 'user', content: '🪐'.repeat(8000), apiKey: 'private' },
    { role: 'assistant', content: '你好', providerContext: { token: 'secret' } },
    { role: 'assistant', content: 'draft', incomplete: true },
    { role: 'user', content: 'private', attachments: [{}] },
    { role: 'assistant', content: 'partial', stopped: true },
  ]);
  assert.equal(history.length, 2);
  assert.equal(history[1].content, '你好');
  assert.doesNotMatch(JSON.stringify(history), /private|secret|draft|partial|�/);
  assert.ok(Buffer.byteLength(history.map(m => m.content).join('')) <= 6000);
  assert.equal(ctx.liveHistory(Array(32).fill({ role: 'user', content: 'x' })).length, 16);
});
for (const composer of [false, true])
  test('no socket opens when Live microphone permission is denied, composer=' + composer, async () => {
    const advanced = src('advanced'),
      model = catalog.models.find(m => m.categories.includes('realtime'));
    let discarded = 0,
      sockets = 0,
      permission = 0;
    let stored;
    const isolated = create({
      storage: {
        getItem: () => stored,
        setItem: (k, v) => {
          stored = v;
        },
      },
      crypto,
      fetch: mockFetch,
      tab: () => 'd'.repeat(32),
    });
    const ctx = createVoiceContext({
      ...base,
      chatModeId: 'medium',
      TextEncoder,
      TextDecoder,
      selectedModel: () => model,
      StarProviderOperations: {
        ...isolated,
        discardUnsent(op) {
          discarded++;
          return isolated.discardUnsent(op);
        },
      },
      navigator: {
        mediaDevices: {
          getUserMedia: async () => {
            permission++;
            throw new DOMException('permission denied', 'NotAllowedError');
          },
        },
      },
      AudioContext: class {
        audioWorklet = {};
        async resume() {}
        async close() {}
      },
      WebSocket: class {
        constructor() {
          sockets++;
        }
      },
    });
    $('task').value = composer ? 'chat' : 'realtime';
    $('apiKey').value = 'test-key';
    vm.runInContext(advanced, ctx);
    await ctx.connectRealtime(undefined, composer ? model : undefined);
    assert.equal(permission, 1);
    assert.equal(sockets, 0);
    assert.equal(discarded, 1);
    assert.equal(vm.runInContext('rt===null&&!rtConnecting', ctx), true);
    assert.match($(composer ? 'error' : 'realtimeNotice').textContent, /麦克风权限/);
  });

test('a long illustrated answer retains the user question, conclusion and caveat within the voice budget',()=>{
  const advanced=src('advanced');
  const ctx=createVoiceContext({TextEncoder,TextDecoder,StarRealtimeSearch:require('../../main/webapp/realtime-search-ui.js')});
  vm.runInContext(advanced.slice(advanced.indexOf('function liveHistory('),advanced.indexOf('function currentLiveHistory')),ctx);
  const drawing=['```star-explain',JSON.stringify({title:'原理',items:['坐标'.repeat(1200)]}),'```'].join('\n');
  const history=ctx.liveHistory([{role:'user',content:'这里指的是哪家公司？'},
    {role:'assistant',content:'示例公司。\n'+drawing+'\n'+'🌱文字'.repeat(2000)+'仍需核实。'}]);
  assert.equal(history.length,2);
  assert.equal(history[0].content,'这里指的是哪家公司？');
  assert.match(history[1].content,/^示例公司。\n原理/);
  assert.match(history[1].content,/仍需核实。$/);
  assert.doesNotMatch(history[1].content,/�|坐标|star-explain/);
  assert.ok(Buffer.byteLength(history.map(m=>m.content).join(''))<=6000);
});
