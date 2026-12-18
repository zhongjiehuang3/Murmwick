'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm');
const path = require.resolve('../../main/webapp/chat-files.js'),
  { make } = require(path);
const fence = (name, value) => '```' + name + '\n' + value + '\n```';
const html = fence('html', '<!doctype html><html><title>Example</title></html>');
test('complete files download as text and incomplete or explanatory snippets stay in chat', () => {
  const value = make(html, '写个小游戏给我');
  assert.equal(value.name, 'index.html');
  assert.equal(value.mime, 'text/plain');
  assert.equal(make(html, 'Explain this tag'), null);
  assert.equal(make(html.slice(0, -1), 'write a game'), null);
  assert.equal(make(fence('file:readme.md', 'Notes'), '不要生成文件'), null);
  assert.equal(make(fence('file:文档.md', '第一行')).name, '文档.md');
});
test('only safe relative paths, unique text files and bounded packages are accepted', () => {
  for (const name of [
    '../page.html',
    './x.js',
    'con.txt',
    '/etc/file.md',
    'page.png',
    'a\\b.txt',
    'x.exe',
    'a/../../../b.md',
    'a\u202eb.txt',
    'x.html.',
  ]) {
    assert.equal(make(fence('file:' + name, 'abc')), null, name);
  }
  assert.equal(make([fence('file:a.js', 'alert(1)'), fence('file:A.js', 'again')].join('\n')), null);
  assert.equal(make(fence('file:test.txt', 'x'.repeat(4194305))), null);
});
test('project archive has a standard directory, UTF-8 paths, valid CRC and deterministic bytes', () => {
  const input = fence('file:src/主页.html', '<html/>') + '\n' + fence('file:src/app.js', 'const x=42;');
  const file = make(input);
  assert.equal(file.mime, 'application/zip');
  assert.deepEqual(file.bytes, make(input).bytes);
  const data = Buffer.from(file.bytes);
  assert.equal(data.readUInt32LE(0), 0x04034b50);
  assert.equal(data.readUInt32LE(data.length - 22), 0x06054b50);
  assert.equal(data.readUInt16LE(data.length - 12), 2);
  assert.equal(data.readUInt32LE(data.readUInt32LE(data.length - 6)), 0x02014b50);
  const first = data.subarray(30, 30 + data.readUInt16LE(26)).toString();
  assert.equal(first, 'src/主页.html');
  assert.equal(data.readUInt32LE(14), require('node:zlib').crc32(Buffer.from('<html/>\n')));
  assert.equal(make(html, 'ZIP').name, 'project.zip');
});
test('receipt recovery reuses one upload ID, stops on account change and never saves partial replies', async () => {
  const calls = [],
    owner = 'test',
    epoch = 1,
    op = '00000000-0000-4000-a000-000000000000';
  let active = true;
  const ctx = {
    TextEncoder,
    crypto: require('node:crypto').webcrypto,
    btoa,
    module: {},
    workspaceOwner() {
      if (!active) throw Error('changed');
    },
    async sendWorkspaceRequest(request) {
      calls.push(request);
      return {
        confirmedDurability: 'dual',
        operationId: request.operationId,
        id: op,
        state: calls.length === 1 ? 'RESERVED' : 'COMMITTED',
      };
    },
  };
  vm.runInNewContext(fs.readFileSync(path, 'utf8'), ctx);
  const { save } = ctx.module.exports,
    message = { content: html, providerOperationId: op };
  for (const field of ['stopped', 'incomplete', 'outputLimited'])
    await save({ ...message, [field]: true }, 'build a site', owner, epoch);
  assert.equal(calls.length, 0);
  const result = { ...message };
  await save(result, 'build a site', owner, epoch);
  assert.equal(result.artifact.id, op);
  await save({ ...message }, 'build a site', owner, epoch);
  assert.deepEqual(
    calls.map(r => r.action),
    ['reserveUpload', 'upload', 'reserveUpload']
  );
  assert.equal(new Set(calls.map(r => r.operationId)).size, 1);
  active = false;
  await assert.rejects(save(message, 'build a site', owner, epoch), /changed/);
  assert.equal(calls.length, 3);
});
