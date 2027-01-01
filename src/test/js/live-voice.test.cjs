const createVoiceContext = require('./voice-context.cjs');
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../../main/webapp/advanced.js'), 'utf8');
function section(start, end) {
  const a = source.indexOf(start),
    b = source.indexOf(end, a);
  assert(a >= 0 && b > a);
  return source.slice(a, b);
}
test('Live audio and interleaved transcripts are handled without Realtime response events', () => {
  const messages = [],
    played = [],
    state = {
      model: { id: 'gpt-live-1' },
      transcription: false,
      ready: true,
      playing: new Set(),
      ignoredResponses: new Set(),
    };
  const ctx = createVoiceContext({
    rt: state,
    current: { messages },
    t: x => x,
    queueRender() {},
    realtimeState() {},
    realtimeNotice() {},
    realtimeUi() {},
    endRealtime() {},
    playAudio: data => played.push(data),
    addRtMessage: (role, content) => {
      const m = { role, content };
      messages.push(m);
      return m;
    },
  });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  for (const event of [
    { type: 'session.output_audio.delta', delta: 'AAAA' },
    { type: 'session.input_transcript.delta', delta: '你好', start_ms: 0, end_ms: 500 },
    { type: 'session.output_transcript.delta', delta: '您好', start_ms: 400, end_ms: 700 },
    { type: 'session.input_transcript.delta', delta: '呀', start_ms: 500, end_ms: 800 },
    { type: 'session.input_transcript.delta', delta: '再见', start_ms: 4000, end_ms: 4300 },
  ])
    ctx.rtEvent(event);
  assert.deepEqual(played, ['AAAA']);
  assert.deepEqual(
    messages.map(m => [m.role, m.content]),
    [
      ['user', '你好呀'],
      ['assistant', '您好'],
      ['user', '再见'],
    ]
  );
  assert.equal(messages[0].mapTranscriptFailed, true);
  assert.deepEqual(JSON.parse(JSON.stringify(messages[0].liveFragments)), [
    { text: '你好', start_ms: 0, end_ms: 500 },
    { text: '呀', start_ms: 500, end_ms: 800 },
  ]);
});
test('an unmatched citation never creates a reply or interrupts an input fragment', () => {
  const search = require('../../main/webapp/realtime-search-ui.js'),
    messages = [],
    state = { model: { id: 'gpt-live-1' }, webSearch: true };
  const ctx = createVoiceContext({
    rt: state,
    current: { messages },
    StarRealtimeSearch: search,
    t: x => x,
    queueRender() {},
    realtimeNotice() {},
    endRealtime() {},
    addRtMessage: (role, content) => {
      const m = { role, content };
      messages.push(m);
      return m;
    },
  });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  for (const event of [
    { type: 'session.input_transcript.delta', delta: '第一句', start_ms: 0, end_ms: 500 },
    { type: 'session.output_transcript.delta', delta: '回应', start_ms: 600, end_ms: 900 },
    { type: 'session.input_transcript.delta', delta: '第二句', start_ms: 4300, end_ms: 4500 },
    {
      type: 'murmwick.live_citation',
      delegationId: 'search1',
      url: 'https://example.com/source',
      title: 'Source',
    },
    { type: 'session.input_transcript.delta', delta: '继续', start_ms: 4600, end_ms: 4700 },
  ])
    ctx.rtEvent(event);
  assert.deepEqual(
    messages.map(m => [m.role, m.content]),
    [
      ['user', '第一句'],
      ['assistant', '回应'],
      ['user', '第二句继续'],
    ]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(messages[2].liveFragments)), [
    { text: '第二句', start_ms: 4300, end_ms: 4500 },
    { text: '继续', start_ms: 4600, end_ms: 4700 },
  ]);
});
test('Live clears a cancelled reasoning notice without clearing a newer one', () => {
  const notices = [],
    state = { model: { id: 'gpt-live-1.2' } };
  const indicator = {};
  const ctx = createVoiceContext({ rt: state, $: () => indicator, t: x => x, setTimeout: () => 1, clearTimeout() {},
    realtimeNotice: value => notices.push(value) });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  const reasoning = (delegationId, status) =>
    ctx.rtEvent({ type: 'murmwick.live_reasoning', delegationId, status });
  reasoning('old', 'thinking');
  reasoning('new', 'thinking');
  reasoning('old', 'cancelled');
  assert.equal(state.reasoningDelegation, 'new');
  assert.equal(indicator.hidden, false);
  assert.equal(indicator.textContent, '正在思考…');
  reasoning('new', 'cancelled');
  assert.equal(state.reasoningDelegation, null);
  assert.equal(indicator.hidden, true);
  assert.deepEqual(notices, []);
});
test('Live keeps a pause for reasoning in the same answer and splits on an overlapping correction', () => {
  const messages = [],
    state = { model: { id: 'gpt-live-1.2' } };
  const ctx = createVoiceContext({
    rt: state,
    current: { messages },
    t: x => x,
    queueRender() {},
    addRtMessage: (role, content) => {
      const item = { role, content };
      messages.push(item);
      return item;
    },
  });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  const say = (role, delta, start_ms, end_ms) =>
    ctx.rtEvent({
      type: 'session.' + (role === 'user' ? 'input' : 'output') + '_transcript.delta',
      delta,
      start_ms,
      end_ms,
    });
  say('user', 'Explain the queue.', 0, 700);
  say('assistant', 'I will check.', 900, 1600);
  say('assistant', 'A long explanation.', 5900, 9400);
  say('user', 'Correction about the queue.', 8300, 11000);
  say('assistant', 'Here is the corrected answer.', 10500, 11200);
  assert.deepEqual(
    messages.map(m => m.content),
    [
      'Explain the queue.',
      'I will check.\n\nA long explanation.',
      'Correction about the queue.',
      'Here is the corrected answer.',
    ]
  );
});
test('Live backend validation error is clear without changing other errors', () => {
  const notices = [],
    state = { model: { id: 'gpt-live-1' }, ready: true, webSearch: true };
  const ctx = createVoiceContext({
    rt: state,
    t: x => x,
    realtimeNotice: x => notices.push(x),
    endRealtime() {},
  });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  ctx.rtEvent({
    type: 'murmwick.error',
    errorCode: 'responses_validation_failed',
    message: 'generic backend error',
  });
  ctx.rtEvent({ type: 'murmwick.error', errorCode: 'audio_error', message: 'audio problem' });
  assert.doesNotThrow(() => ctx.rtEvent({ type: 'session.input_audio.muted' }));
  assert.deepEqual(notices, [
    '联网后台配置失败，请检查账户的模型和搜索权限，或关闭联网后重新连接。',
    'audio problem',
  ]);
});
test('Live search reports status and keeps safe sources separate by delegation', () => {
  const search = require('../../main/webapp/realtime-search-ui.js'),
    messages = [],
    notices = [],
    state = { model: { id: 'gpt-live-1' }, webSearch: true };
  const ctx = createVoiceContext({
    rt: state,
    StarRealtimeSearch: search, $:()=>({}), setTimeout:()=>1, clearTimeout(){},
    t: x => x,
    queueRender() {},
    realtimeNotice: s => notices.push(s),
    endRealtime() {},
    addRtMessage: (role, content) => {
      const message = { role, content, realtimeReplyPending: true };
      messages.push(message);
      return message;
    },
  });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  ctx.rtEvent({ type: 'murmwick.live_search', status: 'searching', delegationId: 'd1' });
  ctx.rtEvent({ type: 'murmwick.live_search', status: 'completed', delegationId: 'd1' });
  const reasoning=(delegationId,status,answer)=>ctx.rtEvent({type:'murmwick.live_reasoning',delegationId,status,answer});
  const ask=delta=>ctx.rtEvent({type:'session.input_transcript.delta',delta});
  ask('First question');
  reasoning('d1','thinking');
  for (const event of [
    { type: 'murmwick.live_citation', delegationId: 'd1', url: 'https://example.com/a', title: 'First' },
    { type: 'murmwick.live_citation', delegationId: 'd1', url: 'https://example.com/a', title: 'Duplicate' },
    { type: 'murmwick.live_citation', delegationId: 'd2', url: 'https://example.org/b', title: 'Second' },
    { type: 'murmwick.live_citation', delegationId: 'd1', url: 'javascript:alert(1)', title: 'Unsafe' },
  ])
    ctx.rtEvent(event);
  assert.deepEqual(notices, ['正在联网搜索…', '联网搜索完成，正在整理回答。']);
  assert.equal(messages.length,1);
  reasoning('d1','completed','First answer');
  ask('Second question');
  reasoning('d2','thinking');
  reasoning('d2','completed','Second answer');
  ctx.rtEvent({type:'murmwick.live_citation',delegationId:'d2',url:'https://example.org/b',title:'Second'});
  ctx.rtEvent({type:'murmwick.live_citation',delegationId:'d1',url:'https://example.org/stale',title:'Stale'});
  assert.deepEqual(messages.map(m=>m.content),['First question','First answer','Second question','Second answer']);
  assert.deepEqual(
    messages.filter(m=>m.role==='assistant').map(m => m.details.webCitations.length),
    [1, 1]
  );
  assert.equal(messages[1].details.webCitations[0].url, 'https://example.com/a');
  assert.equal(messages[1].realtimeReplyPending, undefined);
});
test('Live microphone resumes and mutes without sending Realtime turn controls', async () => {
  const sent = [],
    track = { readyState: 'live', addEventListener() {}, stop() {} },
    stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const audio = {
    state: 'running',
    audioWorklet: { addModule: async () => {} },
    resume: async () => {},
    destination: {},
    createMediaStreamSource: () => ({ connect() {}, disconnect() {} }),
  };
  const state = {
    model: { id: 'gpt-live-1' },
    ready: true,
    transcription: false,
    recording: false,
    stopping: false,
    audio,
    speechActive: true,
  };
  class Worklet {
    constructor() {
      this.port = { postMessage: () => this.port.onmessage({ data: { flushed: true } }) };
    }
    connect() {}
    disconnect() {}
  }
  const ctx = createVoiceContext({
    rt: state,
    navigator: { mediaDevices: { getUserMedia: async () => stream } },
    AudioWorkletNode: Worklet,
    performance: { now: () => 1 },
    Uint8Array,
    btoa: value => Buffer.from(value, 'binary').toString('base64'),
    t: x => x,
    realtimeUi() {},
    realtimeNotice() {},
    realtimeState() {},
    realtimeMicStatus() {},
    rtSend: event => {
      sent.push(event.type);
      if (event.event_id)
        queueMicrotask(() =>
          ctx.rtEvent({
            type: event.type.endsWith('unmute') ? 'session.input_audio.unmuted' : 'session.input_audio.muted',
            client_event_id: event.event_id,
          })
        );
    },
    interruptRealtime() {
      throw new Error('must not interrupt Live');
    },
    endRealtime() {},
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  vm.runInContext(section('function liveAudioControl(action){', "$('recordRealtime').onclick"), ctx);
  await ctx.beginRecording();
  state.capture.port.onmessage({ data: { audio: new Uint8Array(4).buffer } });
  await ctx.finishRecording();
  await ctx.beginRecording();
  assert.deepEqual(sent, [
    'input_audio_buffer.append',
    'murmwick.input_audio.mute',
    'murmwick.input_audio.unmute',
  ]);
  state.recording = false;
  clearTimeout(state.micTimer);
});
test('Live orderly close waits for socket closure before reconciling the receipt', () => {
  const sent = [],
    calls = [],
    socket = { readyState: 1, send: x => sent.push(JSON.parse(x)), close: () => calls.push('close') };
  const state = {
    model: { id: 'gpt-live-1' },
    ready: true,
    recording: true,
    playing: new Set(),
    transcripts: new Map(),
    socket,
    operationId: 'op',
    audio: { close: async () => {} },
    dispatched: true,
  };
  const ctx = createVoiceContext({
    rt: state,
    rtGeneration: 0,
    rtConnecting: false,
    t: x => x,
    finishRealtimeMapReply() {},
    clearTimeout() {},
    setTimeout: () => 1,
    realtimeMicStatus() {},
    stopPlayback() {},
    WebSocket: { OPEN: 1 },
    StarProviderOperations: { ownerGuard: () => () => true, markUnknown: () => calls.push('unknown') },
    settleRealtimeReceipt: () => calls.push('settle'),
    realtimeState() {},
    realtimeNotice() {},
    realtimeUi() {},
    scheduleHistorySave() {},
  });
  vm.runInContext(section('function endRealtime(', "$('endRealtime').onclick"), ctx);
  ctx.endRealtime('done', true);
  assert.deepEqual(sent, [{ type: 'murmwick.close' }]);
  assert.deepEqual(calls, []);
  socket.onclose();
  assert.deepEqual(calls, ['settle']);
});
test('Live microphone control waits for its matching confirmation and reports rejection', async () => {
  const sent = [],
    timers = new Map(),
    state = { model: { id: 'gpt-live-1' }, ready: true };
  let next = 0;
  const ctx = createVoiceContext({
    rt: state,
    t: x => x,
    rtSend: event => sent.push(event),
    setTimeout: fn => {
      timers.set(++next, fn);
      return next;
    },
    clearTimeout: id => timers.delete(id),
    realtimeNotice() {},
    endRealtime() {},
  });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  vm.runInContext(section('function liveAudioControl(action){', 'async function beginRecording(){'), ctx);
  let settled = false;
  const muted = ctx.liveAudioControl('mute').then(() => {
    settled = true;
  });
  ctx.rtEvent({ type: 'session.input_audio.muted', client_event_id: 'different' });
  await Promise.resolve();
  assert.equal(settled, false);
  ctx.rtEvent({ type: 'session.input_audio.muted', client_event_id: sent[0].event_id });
  await muted;
  assert.equal(settled, true);
  const unmuted = ctx.liveAudioControl('unmute');
  ctx.rtEvent({ type: 'murmwick.error', client_event_id: sent[1].event_id, message: 'control rejected' });
  await assert.rejects(unmuted, /control rejected/);
  assert.equal(timers.size, 0);
  const timed = ctx.liveAudioControl('mute');
  [...timers.values()][0]();
  await assert.rejects(timed, /超时/);
});
test('Live microphone remains busy until the mute acknowledgement arrives', async () => {
  let acknowledge;
  const muted = new Promise(resolve => {
    acknowledge = resolve;
  });
  const calls = [];
  const state = {
    model: { id: 'gpt-live-1' },
    recording: true,
    stopping: false,
    transcription: false,
    source: { disconnect() {} },
    stream: { getTracks: () => [{ stop() {} }] },
    capture: {
      disconnect() {},
      port: {
        postMessage() {
          state.flushDone();
        },
      },
    },
  };
  const ctx = createVoiceContext({
    rt: state,
    t: x => x,
    clearTimeout,
    setTimeout,
    realtimeMicStatus() {},
    realtimeState() {},
    realtimeUi() {},
    liveAudioControl: action => {
      calls.push(action);
      return muted;
    },
    endRealtime() {
      throw new Error('unexpected disconnect');
    },
  });
  vm.runInContext(section('async function finishRecording(){', "$('recordRealtime').onclick"), ctx);
  const completion = ctx.finishRecording();
  await Promise.resolve();
  assert.deepEqual(calls, ['mute']);
  assert.equal(state.recording, false);
  assert.equal(state.stopping, true);
  assert.equal(state.liveMuted, undefined);
  acknowledge();
  await completion;
  assert.equal(state.stopping, false);
  assert.equal(state.liveMuted, true);
});

test('the verified answer is visible before speech and late transcripts do not duplicate it', () => {
  const messages = [], ui = {}, timers = new Map();
  const state = { model: {id: 'gpt-live-1.2'}, ready:true };
  const ctx = createVoiceContext({
    rt: state, current:{messages}, $: k => ui[k] ??= {}, t:v=>v, realtimeNotice() {},
    setTimeout(fn) { timers.set(fn,fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
    queueRender() {}, addRtMessage(role, content) {
      const m = {role,content,realtimeReplyPending:true}; messages.push(m); return m;
    }
  });
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  const reasoning = (status,answer) => ctx.rtEvent({type:'murmwick.live_reasoning',delegationId:'d1',status,answer});
  ctx.rtEvent({type:'session.input_transcript.delta',delta:'What is this?',start_ms:500,end_ms:950});
  reasoning('thinking');
  ctx.rtEvent({type:'session.output_transcript.delta',delta:'Let me check.',start_ms:950,end_ms:1500});
  assert.equal(ui.liveThinking.hidden,false);
  reasoning('completed','A maple leaf.');
  reasoning('completed','A maple leaf.');
  assert.equal(messages.length,2);
  assert.equal(messages[1].content,'A maple leaf.');
  assert.equal(messages[1].realtimeReplyPending,undefined);
  assert.equal(ui.liveThinking.hidden,true);
  assert.equal(timers.size,0);
  ctx.rtEvent({type:'session.output_transcript.delta',delta:'A maple ',start_ms:3000,end_ms:3400});
  ctx.rtEvent({type:'session.output_transcript.delta',delta:'leaf.',start_ms:3400,end_ms:3700});
  assert.equal(messages.length,2);
  assert.equal(messages[1].content,'A maple leaf.');
  ctx.rtEvent({type:'session.input_transcript.delta',delta:'Why?',start_ms:3900,end_ms:4300});
  assert.equal(messages.at(-1).content,'Why?');
  reasoning('thinking');
  const complete='The entire answer, including all of the follow-up steps.';
  reasoning('completed',complete);
  ctx.rtEvent({type:'session.output_transcript.delta',delta:'A spoken summary that differs from the written text and then gets interrupted.',start_ms:4400,end_ms:6500});
  assert.equal(messages.at(-1).content,complete);
  reasoning('thinking');
  reasoning('failed');
  assert.equal(ui.liveThinking.hidden,true);
  assert.equal(timers.size,0);
});

test('a rejected in-call command expires and never poisons the session close receipt', () => {
  const notice = {}, timers = [], state = { model: { id:'gpt-live-1.2' }, ready:true };
  const ctx = createVoiceContext({rt:state,$:()=>notice, t:x=>x, setTimeout:fn=>timers.push(fn),clearTimeout(){},
    realtimeNotice:value=>notice.textContent=value});
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"), ctx);
  const event={type:'murmwick.error',errorCode:'invalid_request_error',message:'Action declined'};
  ctx.rtEvent(event);
  ctx.rtEvent(event);
  assert.equal(notice.textContent,'Action declined');
  assert.equal(timers.length,1);
  assert.equal(state.failureMessage,undefined);
  timers[0]();
  assert.equal(notice.textContent,'');
  ctx.rtEvent({type:'murmwick.error',errorCode:'access_denied',message:'Access denied'});
  assert.equal(state.failureMessage,'Access denied');
});

test('a safety refusal clears only the pending turn and leaves the microphone connected', () => {
  const ui={realtimeNotice:{},liveThinking:{}},timers=[];
  const state={model:{id:'gpt-live-1.2'},ready:true,recording:true,reasoningDelegation:'first',awaitingSpeech:true};
  const ctx=createVoiceContext({rt:state,$:id=>ui[id],t:x=>x,clearTimeout(){},setTimeout:fn=>timers.push(fn),
    realtimeNotice:text=>ui.realtimeNotice.textContent=text,endRealtime:assert.fail});
  vm.runInContext(section('function rtEvent(event){', "$('connectRealtime').onclick"),ctx);
  ctx.rtEvent({type:'murmwick.turn_declined'});
  assert.match(ui.realtimeNotice.textContent,/敏感内容/);
  assert.equal(state.reasoningDelegation,null);
  assert.equal(state.failureMessage,undefined);
  assert.equal(state.recording,true);
  assert.equal(ui.liveThinking.hidden,true);
  ctx.rtEvent({type:'murmwick.live_reasoning',delegationId:'second',status:'thinking'});
  assert.equal(state.reasoningDelegation,'second');
  assert.equal(ui.liveThinking.hidden,false);
  timers[0]();
  assert.equal(ui.realtimeNotice.textContent,'');
});

test('a late delegated answer retains its original question, sources and diagram across an interruption',()=>{
  const messages=[],state={model:{id:'gpt-live-1.2'},ready:true,webSearch:true};
  const ctx=createVoiceContext({
    rt:state,current:{messages},StarRealtimeSearch:require('../../main/webapp/realtime-search-ui.js'),
    StarVisuals:require('../../main/webapp/visuals.js'),$:()=>({}),t:v=>v,setTimeout:()=>1,clearTimeout(){},
    queueRender(){},render(){},realtimeUi(){},realtimeNotice(){}
  });
  vm.runInContext(section('function addRtMessage(', "$('connectRealtime').onclick"),ctx);
  const ask=(delta,start_ms)=>ctx.rtEvent({type:'session.input_transcript.delta',delta,start_ms,end_ms:start_ms+500});
  const step=(delegationId,status,answer)=>ctx.rtEvent({type:'murmwick.live_reasoning',delegationId,status,answer});
  const cite=delegationId=>ctx.rtEvent({type:'murmwick.live_citation',delegationId,url:'https://example.org/terms',title:'Terms'});
  ask('What is confirmed?',0);
  step('one','thinking');
  ctx.rtEvent({type:'session.output_transcript.delta',delta:'Checking.',start_ms:600,end_ms:1200});
  ctx.rtEvent({type:'murmwick.explanation',spec:JSON.stringify({version:1,kind:'bars',title:'Costs',items:[{label:'A',value:1},{label:'B',value:2}]})});
  cite('one');
  ask('What else?',5000);
  step('one','completed','The published price.');
  assert.equal(messages.length,3);
  assert.equal(messages[1].voiceTranscript,'The published price.');
  assert.match(messages[1].content,/Costs/);
  assert.doesNotMatch(messages[1].content,/Checking/);
  assert.equal(messages[1].details.webCitations.length,1);
  assert.equal(messages[2].content,'What else?');
  step('two','thinking');
  cite('two');
  step('two','failed');
  ctx.rtEvent({type:'session.output_transcript.delta',delta:'The terms are unclear.',start_ms:5800,end_ms:6500});
  assert.equal(messages[3].content,'The terms are unclear.');
  assert.equal(messages[3].details,undefined);
  ask('And the address?',9000);
  step('three','thinking');
  ask('On file?',13000);
  step('three','completed','The listed address.');
  assert.deepEqual(messages.slice(-3).map(m=>m.content),['And the address?','The listed address.','On file?']);
  assert.equal(state.liveTranscripts.user,messages.at(-1));
});

test('Live sidetone gate yields on sustained speech, recovers, and respects existing mute',()=>{
  let release, stopped=0;
  const state={rtc:{}},speaker={muted:false};
  const ctx=createVoiceContext({rt:state,$:()=>speaker,stopPlayback:()=>stopped++,
    setTimeout:(fn,ms)=>{assert.equal(ms,430);release=fn;return 1;},clearTimeout(){}});
  vm.runInContext(section('function liveInterruption(state){','function microphoneError('),ctx);
  const gate=ctx.liveInterruption(state);
  for(const v of [0.004,0.005,0.09,0,0.08])gate.sample(v);
  assert.equal(speaker.muted,false);
  gate.sample(0.08);
  assert.equal(speaker.muted,true);
  release();
  assert.equal(speaker.muted,false);
  speaker.muted=true;
  gate.sample(.12);gate.sample(.12);gate.release();
  assert.equal(speaker.muted,true);
  state.rtc=null;gate.sample(.16);gate.sample(.16);gate.sample(.12);
  assert.equal(stopped,1);assert.equal(state.barging,true);
  gate.release();assert.equal(state.barging,false);
});
