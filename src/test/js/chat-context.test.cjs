'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const app = fs.readFileSync(require.resolve('../../main/webapp/app.js'), 'utf8');
const ctx = vm.createContext({t: label => label});
vm.runInContext(
  app.slice(app.indexOf('function outgoingHistoryMessage'), app.indexOf('function replyResultDetails')), ctx);

test('long calls keep every message locally and retain the newest complete turns on the wire', () => {
  const full = Array.from({length: 87}, (_, i) => ({role: i % 2 ? 'assistant' : 'user', content: String(i)}));
  const short = ctx.recentChatContext(full);
  assert.equal(short.length, 59);
  assert.equal(short[0].role, 'user');
  assert.equal(short.at(-1).content, '86');
  assert.equal(full.length, 87);
  full[84].content = 'x'.repeat(91000);
  assert.deepEqual(ctx.recentChatContext(full), full.slice(-1));
  full[84].content = 'hello';
  full[84].images = ['a'.repeat(3300000)];
  full[86].document = 'b'.repeat(3300000);
  assert.deepEqual(ctx.recentChatContext(full), full.slice(-1));
});

test('document input is explicit and old documents never become images or repeat charges', () => {
  const file = {type: 'application/pdf', size: 2048, name: 'example.pdf'};
  const photo = {type: 'image/jpeg', size: 100};
  ctx.validateChatFiles([file]);
  ctx.validateChatFiles([photo, photo, photo, photo]);
  ctx.validateChatFiles([{name: 'notes.TXT', size: 8, type: ''}]);
  ctx.validateChatFiles([file, photo, file]);
  ctx.validateChatFiles([...Array(20).fill(photo), {name: 'mac.dmg', size: 500_000_000}]);
  assert.throws(() => ctx.validateChatFiles(Array(21).fill(photo)), /20/);
  assert.throws(() => ctx.validateChatFiles([{...file, size: 500_000_001}]), /500 MB/);
  assert.throws(() => ctx.validateChatFiles([{...file, size: 0}]));
  const wire = ctx.outgoingHistoryMessage(
    {role: 'user', content: 'Review', attachments: ['data:application/pdf;base64,...']});
  assert.deepEqual(Object.keys(wire), ['role', 'content']);
});
