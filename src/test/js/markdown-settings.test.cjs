const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const web = path.join(__dirname, '../../main/webapp');

test('only supported HTTPS image addresses can be embedded', () => {
  const source = fs.readFileSync(path.join(web, 'markdown.js'), 'utf8');
  const ctx = vm.createContext({ URL });
  vm.runInContext(
    source.slice(source.indexOf('function markdownImageUrl('), source.indexOf('function renderMarkdown(')),
    ctx
  );
  const validate = value => ctx.markdownImageUrl(value);
  const image = 'https://upload.wikimedia.org/wikipedia/commons/7/70/Wang_Zhi%27an_%28journalist%29.png';
  assert.equal(validate(image), image);
  for (const value of [
    'javascript:alert(1)',
    'data:image/png;base64,AA==',
    'http://example.org/a.png',
    'https://user:password@example.org/a.png',
    'https://localhost/a.png',
    'https://127.0.0.1/a.png',
    'https://[::1]/a.png',
    'https://example.local/a.png',
    'https://example.org:8443/a.png',
    '/relative.png',
  ])
    assert.equal(validate(value), null, value);
});

test('the composer contains the reasoning picker and no advanced parameter controls', () => {
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  const composer = html.match(/<form id="chatForm"[\s\S]*?<\/form>/)[0];
  assert.match(composer, /<span id="reasoningControl"[^>]* hidden>/);
  assert.match(composer, /<select id="effort" aria-label="Reasoning effort"/);
  assert.equal((html.match(/id="effort"/g) || []).length, 1);
  assert.doesNotMatch(html, /id="modelSettings"|id="parameterDialog"|src="parameters\.js/);
});

test('saved effort survives voice use and obsolete choices fall back to the active chat model', () => {
  const source = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
  const catalog = JSON.parse(fs.readFileSync(path.join(web, '../resources/catalog.json'), 'utf8'));
  const controls = {
    provider: { value: catalog.providers[0].id },
    model: {},
    apiKey: {},
    task: {},
    effort: {
      replaceChildren(...options) {
        this.options = options;
      },
    },
  };
  const ctx = vm.createContext({
    catalog,
    settings: new Map(),
    directionSettings: new Map(),
    keys: new Map(),
    chatModeId: 'pro',
    t: x => x,
    $: id => controls[id],
    showError() {},
    configureTask() {},
    saveSettings() {},
    Option: function (label, value) {
      this.label = label;
      this.value = value;
    },
  });
  for (const [start, end] of [
    ['configuredModel', 'validatedProviderContext'],
    ['primaryDirection', 'refreshReasoningControl'],
    ['configureModel', 'webSearchSupported'],
  ])
    vm.runInContext(
      source.slice(source.indexOf('function ' + start + '('), source.indexOf('function ' + end + '(')),
      ctx
    );
  ctx.selectProvider('retired-model');
  assert.equal(controls.model.value, catalog.models[0].id);
  assert.equal(controls.task.value, 'chat');
  assert.equal(controls.effort.value, 'medium');
  assert.deepEqual(
    Array.from(controls.effort.options, o => o.value),
    ['low', 'medium', 'high', 'xhigh', 'max']
  );
  ctx.chatModeId = 'xhigh';
  ctx.selectProvider(catalog.models[1].id);
  assert.equal(controls.task.value, 'realtime');
  ctx.selectProvider(catalog.models[0].id);
  assert.equal(controls.effort.value, 'xhigh');
});
