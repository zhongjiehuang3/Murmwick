// Offline browser acceptance check: real WebRTC between two local peers, simulated provider events.
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const catalog = require('../src/main/resources/catalog.json');
const web = path.resolve(__dirname, '../src/main/webapp');
// Chromium fetches worklet modules outside Playwright's page routes.
const worklet = require('node:fs').readFileSync(path.join(web, 'audio-capture.js'));
const server = require('node:http').createServer((req, res) => {
  if (!req.url.startsWith('/audio-capture.js?')) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(worklet);
});

// Managed browsers can forbid UDP entirely. Exercise native SDP, tracks and preview with
// a simulated data channel in that mode, without claiming receipt of network frames.
const simulate = process.argv.includes('--simulate-channel');
async function run(browser, width, height) {
  const origin = 'http://127.0.0.1:' + server.address().port;
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(10000);
  const errors = [], requests = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) {
      const file = path.join(web, url.pathname === '/' ? 'index.html' : url.pathname);
      return route.fulfill({ path: file, headers: { 'Permissions-Policy': 'camera=(self), microphone=(self)' } });
    }
    const input = JSON.parse(route.request().postData() || '{}');
    if (url.pathname === '/api/run') requests.push(input);
    const json = {
      '/api/run': { operationState: 'COMPLETED', operationId: input.operationId, durability: 'single', text: 'Reviewed fixture.' },
      '/api/catalog': catalog, '/api/server': { serverId: 1 }, '/api/cluster-health': { status: 'ready' },
      '/api/account': { signedIn: false },
      '/api/guest-session': input.action === 'get' ? { keys: { openai: 'local-fixture' } } :
        { state: 'COMMITTED', action: input.action, transactionId: input.tx, operationId: crypto.randomUUID() },
      '/api/provider-operation': { operationState: 'COMPLETED', operationId: input.operationId, durability: 'single' }
    }[url.pathname] || {};
    return route.fulfill({ json, headers: { 'X-Four-Project-Durability': 'single' } });
  });
  await page.addInitScript(simulate => {
    const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.testCall = { video: [], audio: [], offers: 0, pcm: 0, reports: [], references: [] };
    const call = window.testCall;
    navigator.mediaDevices.getUserMedia = async options => {
      if (options.video && call.deny) throw new DOMException('Denied', 'NotAllowedError');
      const stream = await getMedia(options);
      call.video.push(...stream.getVideoTracks());
      call.audio.push(...stream.getAudioTracks());
      return stream;
    };
    if (simulate) {
      const create = RTCPeerConnection.prototype.createDataChannel;
      RTCPeerConnection.prototype.createDataChannel = function (label) {
        create.call(this, label);
        call.local = this;
        // A placeholder only for the local feature check. Never give it to the other peer.
        const read = Object.getOwnPropertyDescriptor(RTCPeerConnection.prototype, 'localDescription').get;
        Object.defineProperty(this, 'localDescription', { get() {
          const offer = read.call(this);
          return { sdp: offer.sdp + 'a=candidate:fixture\r\n' };
        } });
        return call.events = { readyState: 'open', close() {}, send(text) { call.reports.push(JSON.parse(text)); } };
      };
    }
    window.WebSocket = class {
      static OPEN = 1;
      readyState = 1;
      bufferedAmount = 0;
      constructor() {
        setTimeout(() => this.onopen(), 0);
      }
      emit(event) { this.onmessage({ data: JSON.stringify(event) }); }
      async send(text) {
        const message = JSON.parse(text);
        if (message.type === 'murmwick.connect') {
          call.offers++;
          if (message.accent !== 'british') throw Error('Expected British English by default');
          if (message.model !== 'gpt-live-1.2' || !message.sdp?.includes('m=video') || !message.sdp.includes('H264/'))
            throw Error('Expected Live 1.2 with H.264');
          const remote = call.remote = new RTCPeerConnection();
          remote.ondatachannel = ({ channel }) => {
            channel.onmessage = event => call.reports.push(JSON.parse(event.data));
            channel.send(JSON.stringify({ type: 'session.started' }));
          };
          await remote.setRemoteDescription({ type: 'offer', sdp: message.sdp.replace('a=candidate:fixture\r\n', '') });
          await remote.setLocalDescription(await remote.createAnswer());
          if (remote.iceGatheringState !== 'complete') await new Promise(resolve => {
            remote.onicegatheringstatechange = () => { if (remote.iceGatheringState === 'complete') resolve(); };
          });
          this.emit({ type: 'murmwick.webrtc.answer', sdp: remote.localDescription.sdp });
          if (simulate) {
            while (!call.local.remoteDescription) await new Promise(resolve => setTimeout(resolve, 10));
            call.events.onmessage({ data: JSON.stringify({ type: 'session.started' }) });
          }
        } else if (message.type === 'murmwick.webrtc.started') {
          this.emit({ type: 'murmwick.ready' });
        } else if (message.type === 'murmwick.context') call.references.push(message);
        else if (message.type === 'input_audio_buffer.append') call.pcm++;
        else if (message.type.startsWith('murmwick.input_audio.')) {
          this.emit({ type: message.type.replace('murmwick.', 'session.') + 'd', client_event_id: message.event_id });
        } else if (message.type === 'murmwick.close') {
          this.close();
        }
      }
      close() {
        this.readyState = 3;
        call.remote?.close();
        this.onclose();
      }
    };
  }, simulate);
  try {
    await page.goto(origin);
    await page.locator('#necessaryCookies').click();
    await page.locator('#startVoice').click();
    await page.waitForFunction(() => rt?.recording && !document.getElementById('videoRealtime').disabled);
    await page.evaluate(() => rt.socket.emit({ type: 'murmwick.turn_declined' }));
    assert.match(await page.locator('#realtimeNotice').innerText(), /sensitive/);
    assert.equal(await page.evaluate(() => rt.recording && rt.ready && !rt.failureMessage), true);
    assert.equal(await page.evaluate(() => testCall.video.length), 0);
    const video = page.locator('#videoRealtime');
    await page.evaluate(() => { testCall.deny = true; });
    await video.click();
    await page.waitForFunction(() => document.getElementById('liveVideoStatus').textContent.includes('denied'));
    await page.evaluate(() => { testCall.deny = false; });
    await video.click();
    await page.waitForFunction(() => document.getElementById('livePreview').videoWidth > 0);
    if (simulate) {
      assert.equal(await page.evaluate(() => testCall.local.getSenders().some(s => s.track === testCall.video[0])), true);
    } else await page.waitForFunction(async () => [...(await testCall.remote.getStats()).values()]
      .some(r => r.type === 'inbound-rtp' && r.kind === 'video' && r.framesDecoded > 1));
    assert.equal(await page.locator('#liveVideoHelp').count(), 0);
    const preview = page.locator('#livePreview');
    const compact = await preview.boundingBox();
    await page.locator('#liveExpand').click();
    assert.ok((await preview.boundingBox()).height > compact.height);
    await page.locator('#liveZoomIn').click();
    assert.equal(await page.locator('#liveZoomReset').textContent(), '1.5×');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#liveExpand').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#liveZoomReset').textContent(), '1×');
    await page.evaluate(() => {
      rt.socket.emit({type:'session.input_transcript.delta',delta:'What is this?',start_ms:150,end_ms:1000});
      rt.socket.emit({type:'murmwick.live_reasoning',delegationId:'leaf',status:'thinking'});
      rt.socket.emit({type:'session.output_transcript.delta',delta:'Checking now.',start_ms:1100,end_ms:1500});
      for (const delegationId of ['older','leaf','leaf']) rt.socket.emit({
        type:'murmwick.live_citation',delegationId,url:'https://example.org/'+delegationId,title:'Leaf guide'
      });
    });
    assert.equal(await page.locator('#liveThinking').innerText(), 'Thinking…');
    await page.evaluate(() => {
      rt.socket.emit({type:'murmwick.live_reasoning',delegationId:'leaf',status:'completed',answer:'A maple leaf.'});
      rt.socket.emit({type:'session.output_transcript.delta',delta:'It looks like a maple',start_ms:4900,end_ms:5700});
    });
    await page.getByText('A maple leaf.', {exact:true}).waitFor();
    const sources=page.locator('#messages .message.assistant:last-child .web-citations a');
    assert.equal(await sources.count(),1);
    assert.equal(await sources.getAttribute('href'),'https://example.org/leaf');
    const transcript=await page.locator('#messages').innerText();
    assert.doesNotMatch(transcript,/Checking now|It looks like a maple|Web search sources/);
    assert.equal(await page.locator('#liveThinking').isVisible(), false);
    await page.locator('#recordRealtime').click();
    await page.waitForFunction(() => !rt.recording && !rt.stopping);
    assert.equal(await page.evaluate(() => testCall.video[0].readyState), 'live');
    await page.locator('#recordRealtime').click();
    await page.waitForFunction(() => rt.recording);
    await video.click();
    await page.waitForFunction(() => testCall.reports.length === 2);
    await page.waitForFunction(() => testCall.references.some(r => r.scope==='camera' &&
      r.entries.some(m=>m.role==='assistant'&&m.content==='A maple leaf.')));
    assert.deepEqual(await page.evaluate(() => [testCall.video[0].readyState, testCall.audio.at(-1).readyState]),
      ['ended', 'live']);
    await page.evaluate(() => {
      for(let i=0;i<52;i++)current.messages.push({role:i%2?'assistant':'user',content:'Another topic.'});
      rt.socket.emit({type:'session.input_transcript.delta',delta:'刚才给你看的是什么？',start_ms:88000,end_ms:89800});
    });
    await page.waitForFunction(() => testCall.references.some(r => r.scope==='history' &&
      r.entries.some(m=>m.role==='assistant'&&m.content==='A maple leaf.')));
    assert.equal(await page.evaluate(()=>testCall.offers),1);
    await page.evaluate(() => setLanguage('zh'));
    assert.equal((await video.innerText()).trim(), '视频');
    await video.click();
    await page.waitForFunction(() => testCall.reports.length === 3 &&
      document.getElementById('livePreview').currentTime > 0.1);
    assert.equal((await video.innerText()).trim(), '关闭视频');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.evaluate(() => rt.socket.emit({type:'murmwick.live_reasoning',delegationId:'next',status:'thinking'}));
    assert.equal(await page.locator('#liveThinking').innerText(), '正在思考…');
    if (process.env.MURMWICK_SCREENSHOTS)
      await page.screenshot({path: path.join(process.env.MURMWICK_SCREENSHOTS, 'live-' + width + '.png')});
    const original = await page.evaluate(() => {
      while (current.messages.length < 86) {
        const n = current.messages.length;
        current.messages.push({ role: n%2 ? 'assistant' : 'user', content: 'Fixture turn ' + n, model: 'gpt-live-1.2' });
      }
      render();
      return current.id;
    });
    assert.equal(await page.locator('#attachLiveFile').innerText(), '发文件');
    await page.locator('#attachLiveFile').click();
    await page.locator('#liveFileInput').setInputFiles({name:'empty.bin', mimeType:'application/octet-stream', buffer:Buffer.alloc(0)});
    await page.locator('#liveFileError').waitFor();
    await page.locator('#cancelLiveFile').click();
    assert.equal(await page.evaluate(() => rt.recording), true);
    await page.locator('#attachLiveFile').click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),page.locator('#chooseLiveFile').click()]);
    await chooser.setFiles({ name:'example.pdf', mimeType:'application/pdf', buffer:Buffer.from('%PDF-1.7\n%%EOF') });
    await page.locator('#chatAttachments .attachment-name').waitFor();
    assert.equal(await page.locator('#chatAttachments .attachment-name').innerText(), 'example.pdf');
    assert.equal(await page.evaluate(() => current.id), original);
    assert.equal(await page.locator('#prompt').inputValue(), '请结合之前的对话分析附件，并给出具体建议。');
    assert.equal(requests.length, 0);
    assert.deepEqual(await page.evaluate(() => [testCall.offers, testCall.pcm,
      [...testCall.audio, ...testCall.video].every(track => track.readyState === 'ended')]), [1, 0, true]);
    assert.equal(await page.locator('#liveThinking').evaluate(el => el.hidden), true);
    await page.locator('#send').click();
    await page.getByText('Reviewed fixture.', {exact:true}).waitFor();
    assert.equal(requests.length, 1);
    const turns=requests[0].messages;
    assert.ok(turns.length<=60 && turns.length>=55);
    assert.equal(turns[0].role, 'user');
    assert.match(turns[0].content,/A maple leaf\./);
    assert.equal(turns.at(-2).content, 'Fixture turn 85');
    assert.match(turns.at(-1).document, /^data:application\/pdf;base64,JVBER/);
    assert.equal(turns.at(-1).images, undefined);
    assert.deepEqual(await page.evaluate(() => [current.id,current.messages.length]), [original,88]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    console.log(simulate ? 'Simulated channel, native media controls' : 'Local peer received video', width, height);
  } catch (error) {
    console.error(errors, await page.locator('body').innerText().then(s => s.slice(-850)));
    throw error;
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    await run(browser, 1280, 800);
    await run(browser, 390, 844);
  } finally { server.close(); await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
