'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'),
      fs = require('node:fs');
const source = file => fs.readFileSync(__dirname + '/../../main/webapp/' + file, 'utf8');
const context = vm.createContext({TextDecoder});
vm.runInContext(source('app.js').match(/function chatTimeoutNotice[^]*?\n}/)[0] + '\n'
    + source('replies.js').slice(source('replies.js').indexOf('async function readReplyEvents'))
    + '\nfunction t(s){return s}',
  context);
const hint = context.chatTimeoutNotice;
test('stream deadlines suggest checking quota without diagnosing a billing failure', async () => {
  const response =
    new Response('event: error\ndata: {"operationState":"UNKNOWN","code":"PROVIDER_OPERATION_UNKNOWN"}\n\n');
  await assert.rejects(context.readReplyEvents(response), error => {
    for (const limit of [180000, 300000]) {
      assert.equal(hint(error, limit - 1, limit, false), '');
      assert.match(hint(error, limit, limit, false), /可能.*OpenAI API.*每月.*重复计费/);
    }
    return true;
  });
});

test('browser and gateway timeout vs ordinary failure', () => {
  for (const httpStatus of [408, 504])
    assert.match(hint({httpStatus}, 1000, 180000, false), /超时/);
  assert.match(hint({name: 'AbortError'}, 190000, 180000, true), /超时/);
  for (const error of [{httpStatus: 429}, {code: 'CLUSTER_UNAVAILABLE'}, {name: 'AbortError'}])
    assert.equal(hint(error, 301000, 300000, false), '');
});
