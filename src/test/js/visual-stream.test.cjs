'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const web = path.join(__dirname, '../../main/webapp');
const visuals = require(path.join(web, 'visuals.js'));
const header = { version: 1, title: 'Fields', description: 'A } and a "quoted" bracket ]', duration: 5 };
const wave = { type: 'wave', y: 100, amplitude: 20, cycles: 2, speed: 1, label: 'E' };
const marker = {
  type: 'circle',
  x: 30,
  y: 50,
  r: 12,
  motion: { dx: 15, dy: 0, phase: 0 },
  label: 'a } "b" { c',
};
const begin = JSON.stringify(header).slice(0, -1) + ',"objects":[';
const one = begin + JSON.stringify(wave);
const two = one + ',' + JSON.stringify(marker);
const block = '```star-visual\n' + two + ']}\n```\n';
function reveal() {
  let now = 0,
    serial = 0;
  const tasks = new Map(),
    message = {},
    paints = [];
  const ctx = vm.createContext({
    message,
    document: { hidden: false },
    performance: { now: () => now },
    queueRender() {
      paints.push(message.displayText ?? message.content);
    },
    setTimeout(fn, ms) {
      tasks.set(++serial, { fn, ms });
      return serial;
    },
    clearTimeout(id) {
      tasks.delete(id);
    },
  });
  vm.runInContext(fs.readFileSync(path.join(web, 'replies.js'), 'utf8'), ctx);
  const instance = vm.runInContext('new ReplyReveal(message)', ctx);
  function tick() {
    assert.equal(tasks.size, 1);
    const [id, { fn, ms }] = tasks.entries().next().value;
    tasks.delete(id);
    now += ms;
    fn();
  }
  return { instance, message, tick, tasks, paints, ctx };
}
test('streaming geometry only accepts complete, validated shapes, including nested motion', () => {
  for (let n = 0; n < one.length; n++) assert.equal(visuals.previewScene(one.slice(0, n)), null);
  for (let n = one.length; n < two.length; n++)
    assert.deepEqual(visuals.previewScene(two.slice(0, n)), { ...header, objects: [wave] });
  assert.deepEqual(visuals.previewScene(two), { ...header, objects: [wave, marker] });
  assert.equal(visuals.previewScene(two + ']}'), null);
});
test('preview cannot bypass number, color, object count or length limits', () => {
  for (const shape of [
    { ...wave, color: 'url(example)' },
    { ...wave, y: 1e60 },
    { ...wave, cycles: -1 },
    { ...marker, motion: { dx: 900 } },
    { type: 'script' },
  ]) {
    assert.equal(visuals.previewScene(one + ',' + JSON.stringify(shape)), null);
  }
  assert.equal(visuals.previewScene(begin + Array(25).fill(JSON.stringify(wave)).join(',')), null);
  assert.equal(visuals.previewScene(one + ' '.repeat(32000)), null);
  assert.equal(visuals.previewScene('{"objects":[' + JSON.stringify(marker)), null);
});
test('diagram JSON bypasses the typewriter, even with a split fence and CRLF', async () => {
  for (const ending of ['\n', '\r\n']) {
    const { instance: r, message: m, tick, tasks } = reveal();
    const opening = '```star-visual';
    r.append(opening);
    while (tasks.size) tick();
    r.append(ending + one);
    tick();
    assert.equal(m.displayText, m.content);
    r.append(', ' + JSON.stringify(marker) + ']}' + ending + '``');
    tick();
    assert.equal(m.displayText, m.content);
    r.append('`' + ending + 'after');
    tick();
    assert.ok(!m.displayText.includes('after'));
    const completed = r.finish();
    while (tasks.size) tick();
    await completed;
    assert.equal(
      m.content,
      opening + ending + one + ', ' + JSON.stringify(marker) + ']}' + ending + '```' + ending + 'after'
    );
    assert.equal(m.revealing, false);
  }
});
test('a single buffered response with two figures gets separate paints and retains the full source', async () => {
  const { instance: r, message: m, tick, tasks, paints } = reveal();
  const text = 'Introduction\n\n' + block + '\nBetween figures\n\n' + block + '\nConclusion';
  r.append(text);
  const done = r.finish();
  assert.equal(m.content, text);
  tick();
  assert.equal(m.displayText, 'Introduction\n\n' + block);
  assert.equal(m.revealing, true);
  tick();
  assert.ok(m.displayText.endsWith(block));
  assert.ok(m.displayText.includes('Between figures'));
  while (tasks.size) tick();
  await done;
  assert.equal(paints.at(-1), text);
  assert.equal(m.revealing, false);
});
test('stopping or hiding a reply immediately drains pending graphics without losing text', async () => {
  for (const hidden of [false, true]) {
    const { instance: r, message: m, tasks, ctx } = reveal();
    r.append(block + block);
    ctx.document.hidden = hidden;
    if (!hidden) r.showAll();
    await r.finish();
    assert.equal(tasks.size, 0);
    assert.equal(m.revealing, false);
    assert.equal(m.content, block + block);
  }
});
test('complete Markdown image links also get their own paint in a mixed response', async () => {
  const { instance: r, message: m, tick, tasks } = reveal();
  const link = '![diagram](https://assets.example.com/diagram.png)';
  r.append(link + '\n\n' + block + link);
  const done = r.finish();
  tick();
  assert.equal(m.displayText, link);
  tick();
  assert.equal(m.displayText, link + '\n\n' + block);
  tick();
  assert.equal(m.displayText, m.content);
  while (tasks.size) tick();
  await done;
});
