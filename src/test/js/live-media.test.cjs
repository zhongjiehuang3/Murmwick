'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../../main/webapp/live-media.js'), 'utf8');

function harness(sdp = 'v=0\r\na=candidate:fixture\r\nm=video 9\r\na=rtpmap:102 H264/90000\r\n') {
  const handlers = {}, nodes = {}, sent = [], requests = [];
  const $ = id => nodes[id] ??= { classList: { toggle(k, on) { this[k] = on; } }, clientWidth: 400, clientHeight: 200,
    style: { setProperty(k, v) { this[k] = v; } }, setPointerCapture() {}, setAttribute(k, v) { this[k] = v; },
    async play() {}, pause() {} };
  const makeTrack = () => ({ readyState: 'live', stop() { this.readyState = 'ended'; },
    addEventListener(name, fn) { this[name] = fn; } });
  const mic = makeTrack();
  const sender = { async replaceTrack(track) { this.track = track; } };
  const channel = { readyState: 'open', send(data) { sent.push(JSON.parse(data)); }, close() {} };
  const peer = {
    iceGatheringState: 'complete',
    addTrack(track) { return { track }; },
    addTransceiver(kind, options) {
      assert.equal(kind, 'video');
      assert.equal(options.direction, 'sendonly');
      return { sender, currentDirection: 'sendonly' };
    },
    createDataChannel(name) { assert.equal(name, 'oai-events'); return channel; },
    async createOffer() { return { sdp }; },
    async setLocalDescription(offer) { this.localDescription = offer; },
    close() { this.closed = true; }
  };
  const document = { hidden: false, addEventListener(k, fn) { handlers[k] = fn; },
    removeEventListener(k) { delete handlers[k]; } };
  const context = {
    $, document, t: x => x, crypto: require('node:crypto').webcrypto, setTimeout, clearTimeout,
    MediaStream: class { constructor(tracks){ this.tracks=tracks; } },
    RTCPeerConnection: function () { return peer; },
    navigator: { mediaDevices: { getUserMedia(options) {
      assert.equal(options.audio, false);
      return new Promise(resolve => requests.push(() => {
        const track = makeTrack();
        resolve({ getVideoTracks: () => [track], getTracks: () => [track] });
        return track;
      }));
    } } }
  };
  const media = vm.runInNewContext(source + '\nLiveMedia', context);
  const rtc = media.create({ getAudioTracks: () => [mic] }, { started() {}, failed: assert.fail });
  const start = () => {
    channel.onmessage({ data: '{"type":"session.started"}' });
    rtc.enable();
  };
  return { rtc, start, peer, sender, mic, document, handlers, requests, sent, $,
    click: () => $('videoRealtime').onclick() };
}

test('a blocked speaker recovers on tap, camera changes and return to the foreground without a second track',async()=>{
  const h=harness(), speaker=h.$('liveSpeaker'), track={kind:'audio',addEventListener(k,fn){this[k]=fn;}};
  h.start();
  speaker.play=async()=>{throw Error('autoplay blocked');};
  h.peer.ontrack({track});
  await new Promise(resolve=>setImmediate(resolve));
  const stream=speaker.srcObject;
  assert.equal(speaker.hidden,false);
  speaker.paused=speaker.muted=true;
  speaker.play=async()=>{speaker.paused=false;};
  assert.equal(await h.rtc.restoreSound(),true);
  assert.equal(speaker.muted,false);
  speaker.paused=true;
  const start=h.click();
  h.requests.shift()();
  await start;
  assert.equal(speaker.paused,false);
  speaker.paused=true;
  await h.click();
  assert.equal(speaker.paused,false);
  speaker.paused=true;
  h.handlers.visibilitychange();
  assert.equal(speaker.paused,false);
  assert.equal(speaker.srcObject,stream);
  h.rtc.close();
  track.unmute();
  assert.equal(speaker.srcObject,null);
  assert.equal(await h.rtc.restoreSound(),false);
});

test('permission prompt cannot share after cancellation, hiding the page or ending a call', async () => {
  for (const action of ['cancel', 'hide', 'end']) {
    const h = harness();
    await h.rtc.offer();
    await h.click();
    assert.equal(h.requests.length, 0);
    h.start();
    const pending = h.click();
    if (action === 'cancel') h.click();
    if (action === 'hide') { h.document.hidden = true; h.handlers.visibilitychange(); }
    if (action === 'end') h.rtc.close();
    const track = h.requests[0]();
    await pending;
    assert.equal(track.readyState, 'ended');
    assert.equal(h.sender.track, null);
    assert.equal(h.sent.length, 0);
    assert.equal(h.mic.readyState, action === 'end' ? 'ended' : 'live');
    h.rtc.close();
    assert.equal(h.handlers.visibilitychange, undefined);
  }
});

test('device removal, preview failure and hidden pages leave voice connected', async () => {
  const h = harness();
  h.start();
  for (const event of ['ended', 'playback', 'hide']) {
    if (event === 'playback') h.$('livePreview').play = async () => { throw Error('Playback'); };
    else h.$('livePreview').play = async () => {};
    const pending = h.click();
    const track = h.requests.at(-1)();
    await pending;
    if (event === 'ended') track.ended();
    if (event === 'hide') { h.document.hidden = true; h.handlers.visibilitychange(); }
    assert.equal(h.$('livePreview').srcObject, null);
    assert.equal(h.$('videoRealtime')['aria-pressed'], 'false');
    assert.equal(track.readyState, 'ended');
    assert.equal(h.mic.readyState, 'live');
    assert.match(h.sent.at(-1).content, /no live view/);
  }
  h.rtc.finish();
  assert.equal(h.mic.readyState, 'ended');
  assert.equal(h.peer.closed, undefined);
  h.rtc.close();
  assert.equal(h.peer.closed, true);
});

test('missing H.264 or ICE candidates allows voice fallback without losing microphone permission', async () => {
  for (const sdp of ['v=0\r\na=candidate:fixture\r\n', 'v=0\r\na=rtpmap:102 H264/90000\r\n']) {
    const h = harness(sdp);
    assert.equal(await h.rtc.offer(), null);
    h.rtc.close(true);
    assert.equal(h.mic.readyState, 'live');
    assert.equal(h.requests.length, 0);
  }
});

test('preview zoom, pinch, expand and reset never replace the shared track', async () => {
  const h = harness(), el = h.$, preview = el('livePreview');
  h.start();
  const pending = h.click(), track = h.requests[0]();
  await pending;
  assert.equal(h.sent[0].type, 'session.thinking.append');
  assert.equal(h.sent[0].delegation_id, null);
  el('liveZoomIn').onclick();
  assert.equal(el('liveZoomReset').textContent, '1.5×');
  el('liveZoomOut').onclick();
  assert.equal(el('liveZoomOut').disabled, true);
  preview.onpointerdown({button:0, pointerId:1, clientX:0, clientY:0});
  preview.onpointerdown({button:0, pointerId:2, clientX:100, clientY:0});
  preview.onpointermove({pointerId:2, clientX:200, clientY:0});
  assert.equal(el('liveZoomReset').textContent, '2×');
  preview.onlostpointercapture({pointerId:2});
  preview.onpointermove({pointerId:1, clientX:300, clientY:20});
  assert.equal(preview.style['--pan-x'], '200px');
  el('liveExpand').onclick();
  assert.equal(el('liveExpand')['aria-expanded'], 'true');
  h.handlers.keydown({key:'Escape', preventDefault() {}});
  assert.equal(el('liveZoomReset').textContent, '1×');
  assert.equal(el('liveExpand')['aria-expanded'], 'false');
  for (let i=0;i<9;i++) el('liveZoomIn').onclick();
  assert.equal(el('liveZoomIn').disabled, true);
  assert.equal(h.sender.track, track);
  assert.equal(h.sent.length, 1);
  h.rtc.close();
  assert.equal(h.handlers.keydown, undefined);
  assert.equal(el('liveZoomReset').textContent, '1×');
  assert.equal(preview.onpointermove, null);
});
