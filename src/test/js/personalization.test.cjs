const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../../main/webapp/personalization.js'), 'utf8');
const owner = 'owner@example.test';
const textFile = {
  id: 'guide',
  name: 'Radiomics protocol.txt',
  mime: 'text/plain',
  size: 300,
  trashed: false,
};
function fixture(files = [], stored = new Map()) {
  const nodes = new Map(),
    calls = [];
  function $(id) {
    if (!nodes.has(id)) {
      const children = { strong: {}, small: {} };
      nodes.set(id, {
        dataset: {},
        addEventListener(name, fn) {
          this[name] = fn;
        },
        querySelector: tag => children[tag],
      });
    }
    return nodes.get(id);
  }
  const context = vm.createContext({
    $,
    document: { addEventListener() {} },
    setTimeout,
    clearTimeout,
    TextDecoder,
    Uint8Array,
    atob,
    t: (key, topic) => (topic ? key.replace('{0}', topic) : key),
    refreshSearchControls() {},
    cloudReady: true,
    busy: false,
    accountEmail: owner,
    accountIdentityRevision: 4,
    chats: [{ title: 'Radiomics project', messages: [{}] }],
    StarStore: {
      preference: (key, fallback) => stored.get(key) ?? fallback,
      write(key, value) {
        stored.set(key, value);
        return true;
      },
    },
    async sendWorkspaceRequest(body, email, revision, quiet) {
      calls.push({ body, email, revision, quiet });
      if (body.action === 'listFiles') return { files };
      return {
        mime: 'text/plain',
        data: Buffer.from(
          body.id === 'guide' ? 'Radiomics protocol calls for consistent scan settings.' : 'Unrelated notes.'
        ).toString('base64'),
      };
    },
  });
  const api = vm.runInContext(source + '\nStarPersonalization', context);
  return { api, context, calls, $ };
}

test('new choices default on and an off choice survives a new page', () => {
  const stored = new Map(),
    f = fixture([], stored);
  for (const id of ['webSearch', 'librarySearch']) assert.equal(f.$(id).checked, true);
  for (const id of ['webSearch', 'librarySearch']) {
    f.$(id).checked = false;
    f.$(id).change();
  }

  const next = fixture([], stored);
  for (const id of ['webSearch', 'librarySearch']) assert.equal(next.$(id).checked, false);
  assert.equal(fixture([], new Map([['webSearch', false]])).$('webSearch').checked, false);
});

test('opening the homepage no longer loads files for suggestions', () => {
  assert.doesNotMatch(source, /renderSuggestions|setSuggestion|suggestedPrompts/);
});
test('Library search resolves only pertinent active text excerpts for the original account', async () => {
  const f = fixture([
    { ...textFile, id: 'other', name: 'other.txt' },
    textFile,
    { ...textFile, id: 'trash', trashed: true },
    { ...textFile, id: 'pdf', mime: 'application/pdf' },
  ]);
  const result = await f.api.libraryExcerpts('What does the radiomics protocol say?', owner, 4, () => true);
  assert.equal(result.length, 1);
  assert.equal(result[0].file, textFile.name);
  assert.match(result[0].excerpt, /consistent scan settings/);
  assert(f.calls.every(call => call.email === owner && call.revision === 4 && call.quiet));
  assert.deepEqual(f.calls.map(call => call.body.id).filter(Boolean), ['guide', 'other']);
  f.$('librarySearch').checked = false;
  assert.equal((await f.api.libraryExcerpts('Radiomics protocol', owner, 4, () => true)).length, 0);
  assert.equal(f.calls.length, 3);
});

test('an account change while fetching Library metadata prevents file reads', async () => {
  const f = fixture([textFile]);
  const lookup = f.api.libraryExcerpts('Radiomics protocol', owner, 4, () => true);
  f.context.accountIdentityRevision++;
  assert.equal((await lookup).length, 0);
  assert.deepEqual(
    f.calls.map(call => call.body.action),
    ['listFiles']
  );
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const live = (role,content) => ({role,content,model:'gpt-live-1.2'});
function call(f, messages = [], library = false) {
  const sent=[];
  let active=true;
  const ctx=f.api.liveContext({messages},owner,4,()=>active,packet=>sent.push(packet),library);
  function say(role,content,input){
    const message={...live(role,content),liveInput:input};
    messages.push(message);ctx.transcript(message);return message;
  }
  return {sent,ctx,messages,say,leave(){active=false;}};
}
test('a camera description survives a long topic change, a language switch and a correction',async()=>{
  const f=fixture(), c=call(f);
  c.ctx.camera(true);
  const prompt=c.say('user','请描述一下这幅画。');
  const answer=c.say('assistant','左边有六只天鹅，右边有一座小桥。',prompt);
  c.ctx.camera(false);
  assert.equal(c.sent.length,1);
  assert.equal(c.sent[0].scope,'camera');
  assert.match(JSON.stringify(c.sent[0]),/六只天鹅/);
  assert.equal(answer.liveCamera,true);
  c.say('user','更正一下，其实是七只天鹅。');
  for(let n=0;n<67;n++)c.messages.push(live(n%2?'assistant':'user','另外的话题'));
  c.say('user','What did I show you before?');
  await wait(90);
  const last=c.sent.at(-1);
  assert.equal(last.scope,'history');
  assert.match(JSON.stringify(last.entries),/六只天鹅.*七只天鹅/);
  assert(!JSON.stringify(last).includes('另外的话题'));
  assert.deepEqual(f.calls,[]);
  assert.equal(last.entries.length<=3,true);
  f.context.current={messages:c.messages};
  Object.assign(f.context,{TextEncoder,TextDecoder});
  const advanced=fs.readFileSync(path.join(__dirname,'../../main/webapp/advanced.js'),'utf8');
  const initial=vm.runInContext(advanced.slice(advanced.indexOf('function liveHistory('),advanced.indexOf('function bindLiveContext('))+'\ncurrentLiveHistory()',f.context);
  assert.ok(initial.length<=16);
  assert.match(JSON.stringify(initial),/六只天鹅.*七只天鹅/);
  assert.equal(initial.at(-1).content,'What did I show you before?');
  c.ctx.close();
});
test('an older unmarked session can recall a quantity across languages and ignores private or incomplete content',()=>{
  const {api}=fixture();
  const history=Array.from({length:67},(_,i)=>live(i%2?'assistant':'user','新话题'));
  history[13]=live('assistant','我看到六个圆形杯垫和一盆绿植。');
  for(const [i,flag] of ['attachments','images','mediaRefs','fileIds','incomplete','stopped','providerSavePending','realtimeReplyPending'].entries())
    history[i]={...live('assistant','private six'),liveCamera:true,[flag]:[{}]};
  history[12]={...live('assistant','data:image/jpeg;base64,secret'),liveCamera:true};
  history[18]={role:'system',content:'private',liveCamera:true};
  history[20]={...live('assistant','I cannot see the camera now.'),providerContext:{token:'private'}};
  const selection=api.recall(history,'What was on the table?',{before:49});
  assert.match(JSON.stringify(selection),/六个圆形杯垫/);
  assert.doesNotMatch(JSON.stringify(selection),/private|secret|cannot see/);
  assert.equal(api.recall(history,'Explain orbital mechanics.').length,0);
});
test('late spoken descriptions are recalled without leaving capture on',async()=>{
  const c=call(fixture());
  c.ctx.camera(true);
  const input=c.say('user','看看这个。');
  c.ctx.camera(false);
  c.say('assistant','深蓝色的帆船。',input);
  c.say('user','What was it?');
  await wait(90);
  assert.match(JSON.stringify(c.sent.at(-1)),/深蓝色的帆船/);
  c.ctx.close();
});
test('a spoken question sends only matching text from the original account to the same live call',async()=>{
  const f=fixture([textFile]),c=call(f,[],true);
  const q=c.say('user','What does the radiomics');
  q.content+=' protocol say?';c.ctx.transcript(q);
  await wait(100);
  assert.equal(f.calls.length,2);
  assert.equal(c.sent.length,1);
  assert.equal(c.sent[0].scope,'library');
  assert.deepEqual(Object.keys(c.sent[0].entries[0]),['file','excerpt']);
  assert.match(c.sent[0].entries[0].excerpt,/consistent scan settings/);
  assert(!JSON.stringify(c.sent).includes(owner));
  c.ctx.close();
});
test('old Library results cannot enter a changed turn, workspace, account or call',async()=>{
  for(const action of ['switch','leave','disable','new-turn','hangup']){
    const f=fixture([textFile]),c=call(f,[],true);
    let release;
    f.context.sendWorkspaceRequest=async body=>body.action==='listFiles'?{files:[textFile]}:new Promise(resolve=>{release=resolve;});
    c.say('user','Radiomics protocol?');
    await wait(95);
    assert.equal(typeof release,'function');
    if(action==='switch')f.context.accountIdentityRevision++;
    if(action==='leave')c.leave();
    if(action==='disable')f.$('librarySearch').checked=false;
    if(action==='new-turn')c.say('user','Wait.');
    if(action==='hangup')c.ctx.close();
    release({mime:'text/plain',data:Buffer.from('Radiomics protocol should not leak').toString('base64')});
    await wait(10);
    assert.deepEqual(c.sent,[]);
    c.ctx.close();
  }
});
