'use strict';
// Own one peer per Live session. Only explicit camera actions may acquire a video track.
const LiveMedia = (() => {
  function iceReady(peer) {
    if (peer.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(false), 10000);
      function finish(ok) {
        clearTimeout(timer);
        peer.removeEventListener('icegatheringstatechange', check);
        if (ok) resolve();
        else reject(new Error(t('实时连接超时，请检查网络或账户权限。')));
      }
      function check() {
        if (peer.iceGatheringState === 'complete') finish(true);
      }
      peer.addEventListener('icegatheringstatechange', check);
      check();
    });
  }

  // Transform the preview only. The media sender always gets the original camera track.
  function previewControls(preview) {
    const view = $('liveVideoView'), expand = $('liveExpand');
    const less = $('liveZoomOut'), more = $('liveZoomIn'), reset = $('liveZoomReset');
    const pointers = new Map();
    let zoom = 1, x = 0, y = 0, expanded = false;
    const clamp = (value, bound) => Math.max(-bound, Math.min(bound, value));
    function scale(value) {
      zoom = Math.min(4, Math.max(1, value));
      x = clamp(x, (zoom - 1) * preview.clientWidth / 2);
      y = clamp(y, (zoom - 1) * preview.clientHeight / 2);
      preview.style.setProperty('--magnification', zoom);
      preview.style.setProperty('--pan-x', x + 'px');
      preview.style.setProperty('--pan-y', y + 'px');
      preview.classList.toggle('magnified', zoom > 1);
      reset.textContent = Number(zoom.toFixed(1)) + '×';
      less.disabled = zoom === 1;
      more.disabled = zoom === 4;
    }
    function label() {
      const text = t(expanded ? '收起预览' : '放大预览');
      expand.setAttribute('aria-label', text);
      expand.title = text;
    }
    function layout(open) {
      expanded = open;
      view.classList.toggle('expanded', open);
      expand.setAttribute('aria-expanded', String(open));
      label();
      scale(zoom);
    }
    function restore() {
      pointers.clear();
      zoom = 1;
      layout(false);
    }
    function escape(event) {
      if (event.key !== 'Escape' || view.hidden || (!expanded && zoom === 1)) return;
      event.preventDefault();
      restore();
    }
    function distance() {
      const [a, b] = pointers.values();
      return Math.hypot(a.x - b.x, a.y - b.y);
    }
    expand.onclick = () => layout(!expanded);
    more.onclick = () => scale(zoom + 0.5);
    less.onclick = () => scale(zoom - 0.5);
    reset.onclick = () => scale(1);
    preview.ondblclick = () => scale(zoom === 1 ? 2 : 1);
    preview.onwheel = event => {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      scale(zoom - Math.sign(event.deltaY) * 0.25);
    };
    preview.onpointerdown = event => {
      if (event.button !== 0 || pointers.size >= 2) return;
      preview.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    };
    preview.onpointermove = event => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const before = pointers.size === 2 ? distance() : 0;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (before) scale(zoom * distance() / before);
      else {
        x += event.clientX - previous.x;
        y += event.clientY - previous.y;
        scale(zoom);
      }
    };
    preview.onlostpointercapture = event => pointers.delete(event.pointerId);
    document.addEventListener('keydown', escape);
    restore();
    return { label, restore, close() {
      document.removeEventListener('keydown', escape);
      expand.onclick = less.onclick = more.onclick = reset.onclick = null;
      preview.ondblclick = preview.onwheel = preview.onpointerdown = preview.onpointermove = preview.onlostpointercapture = null;
    } };
  }

  function create(stream, { started, failed, cameraChanged }) {
    const peer = new RTCPeerConnection();
    const microphone = peer.addTrack(stream.getAudioTracks()[0], stream);
    const video = peer.addTransceiver('video', { direction: 'sendonly' });
    const events = peer.createDataChannel('oai-events');
    const speaker = $('liveSpeaker'), preview = $('livePreview'), button = $('videoRealtime');
    const flip = $('flipRealtime'), status = $('liveVideoStatus');
    const controls = previewControls(preview);
    let ready = false, enabled = false, closed = false, finishing = false, request = 0, pending = false;
    let camera = null, sharing = false, facing = 'environment', disconnectTimer;
    const active = () => !closed && !finishing;
    // Mobile browsers may pause remote playback when the camera changes.
    // Keep a single audio sink and allow an explicit user gesture to resume it.
    async function restoreSound(manual = true) {
      const stream = speaker.srcObject;
      if (!active() || !stream) return false;
      if (manual) {
        speaker.muted = false;
        if (speaker.volume === 0) speaker.volume = 1;
        // A route change can leave a visibly playing element silent.
        // Rebind the existing remote stream without requesting a new call.
        speaker.srcObject = null;
        speaker.srcObject = stream;
      }
      try {
        await speaker.play();
        if (!active() || speaker.srcObject !== stream) return false;
        speaker.hidden = true;
        $('liveAudioNotice').hidden = true;
        return !speaker.paused && !speaker.muted;
      } catch {
        if (active() && speaker.srcObject === stream) {
          speaker.hidden = false;
          $('liveAudioNotice').textContent = t('声音播放已暂停，点恢复声音继续。');
          $('liveAudioNotice').hidden = false;
        }
        return false;
      }
    }
    function resumeIfPaused() {
      if (active() && !document.hidden && speaker.paused && speaker.srcObject) void restoreSound(false);
    }
    const available = () => enabled && ready && active() && video.currentDirection === 'sendonly'
      && !['failed', 'disconnected', 'closed'].includes(peer.connectionState);

    function update(message) {
      button.disabled = !available();
      button.setAttribute('aria-pressed', String(sharing));
      $('liveVideoLabel').textContent = t(pending ? '取消开启' : sharing ? '关闭视频' : '视频');
      $('liveVideoView').hidden = !sharing;
      if (message !== undefined) status.textContent = message ? t(message) : '';
    }

    function report(on) {
      cameraChanged?.(on);
      if (events.readyState !== 'open') return;
      const content = on
        ? 'The caller is sharing the camera. New frames show the current view.'
        : 'Camera off. You have no live view. Keep using the descriptions and quantities from our conversation as past observations when asked.';
      try {
        events.send(JSON.stringify({ type: 'session.thinking.append', event_id: 'camera_' + crypto.randomUUID(),
          delegation_id: null, content }));
      } catch {
        lost();
      }
    }

    function stopVideo(message = '') {
      ++request;
      pending = false;
      const wasSharing = sharing;
      sharing = false;
      camera?.stop();
      camera = null;
      preview.srcObject = null;
      controls.restore();
      flip.hidden = true;
      // Stopping capture is synchronous, even when the sender is shutting down.
      video.sender.replaceTrack(null).catch(() => {});
      update(message);
      if (wasSharing && active()) report(false);
      resumeIfPaused();
    }

    async function startVideo(side) {
      if (!available() || document.hidden) return;
      const generation = ++request;
      pending = true;
      update('正在开启摄像头…');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: side }, width: { ideal: 1280 },
            height: { ideal: 720 }, frameRate: { ideal: 15, max: 30 } }
        });
        if (request !== generation || !available() || document.hidden) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        const track = camera = stream.getVideoTracks()[0];
        if (!track || track.readyState !== 'live') throw Error();
        track.addEventListener('ended', () => {
          if (camera === track) stopVideo('摄像头已断开，语音仍可继续。');
        }, { once: true });
        await video.sender.replaceTrack(track);
        if (request !== generation) return;
        if (!available() || document.hidden || track.readyState !== 'live') return stopVideo();
        pending = false;
        sharing = true;
        facing = track.getSettings?.().facingMode || side;
        preview.classList.toggle('mirror', facing === 'user');
        preview.muted = true;
        preview.srcObject = stream;
        update('正在向 OpenAI 共享实时画面');
        report(true);
        await preview.play();
        if (request !== generation) return;
        resumeIfPaused();
        navigator.mediaDevices.enumerateDevices?.().then(devices => {
          if (camera === track) flip.hidden = devices.filter(d => d.kind === 'videoinput').length < 2;
        }).catch(() => {});
      } catch (error) {
        if (request !== generation) return;
        stopVideo(error.name === 'NotAllowedError' ? '摄像头权限未开启，语音仍可继续。' : '无法开启摄像头，语音仍可继续。');
      }
    }

    button.onclick = () => pending || camera ? stopVideo() : startVideo(facing);
    flip.onclick = () => {
      if (!sharing) return;
      stopVideo();
      return startVideo(facing === 'user' ? 'environment' : 'user');
    };
    function visibility() {
      if (document.hidden && (pending || camera)) stopVideo('页面已隐藏，视频已关闭。');
      else resumeIfPaused();
    }
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('murmwick:languagechanged', updateLabels);
    function updateLabels() { update(); controls.label(); }

    peer.ontrack = ({ track }) => {
      if (!active() || track.kind !== 'audio') return;
      speaker.srcObject = new MediaStream([track]);
      track.addEventListener('unmute', resumeIfPaused);
      void restoreSound(false);
    };
    function lost() {
      if (active()) failed(t('实时连接已结束。'));
    }
    peer.onconnectionstatechange = () => {
      clearTimeout(disconnectTimer);
      if (!active()) return;
      if (peer.connectionState === 'connected' && enabled) {
        if (status.textContent === t('网络暂时不稳定，正在恢复语音…')) status.textContent = '';
        update();
        resumeIfPaused();
      }
      if (peer.connectionState === 'failed' || peer.connectionState === 'closed') lost();
      if (peer.connectionState === 'disconnected') {
        stopVideo('网络暂时不稳定，正在恢复语音…');
        disconnectTimer = setTimeout(() => {
          if (peer.connectionState === 'disconnected') lost();
        }, 20000);
      }
    };
    // Once started, media flows on the peer and the server sideband owns
    // control and final receipts. A data-channel close alone need not kill audio.
    events.onclose = () => { if (!ready) lost(); };
    events.onmessage = ({ data }) => {
      if (!active()) return;
      try {
        // Transcripts, delegation and close receipts come from the server sideband.
        const event = JSON.parse(data);
        if (event.type === 'session.started' && !ready) {
          ready = true;
          started();
        } else if (event.type === 'session.closed') {
          finish();
        } else if (event.type === 'error' && !ready) {
          failed(t('实时连接失败，请检查 Key、余额、模型权限及网络。'));
        }
      } catch {
        failed(t('无法处理实时数据，连接已结束。'));
      }
    };

    // Free hardware immediately. Keep the peer alive until the sideband receives session.closed.
    function finish(keepMicrophone = false) {
      if (!active()) return;
      finishing = true;
      clearTimeout(disconnectTimer);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('murmwick:languagechanged', updateLabels);
      stopVideo();
      controls.close();
      button.onclick = flip.onclick = null;
      if (!keepMicrophone) microphone.track?.stop();
      speaker.pause();
      speaker.srcObject = null;
      speaker.hidden = true;
      $('liveAudioNotice').hidden = true;
    }
    function close(keepMicrophone = false) {
      if (closed) return;
      finish(keepMicrophone);
      closed = true;
      events.close();
      peer.close();
    }

    return {
      async offer() {
        await peer.setLocalDescription(await peer.createOffer());
        await iceReady(peer);
        const sdp = peer.localDescription.sdp;
        // Fall back before dispatch only. A second offer could start another billable session.
        return /^a=candidate:/m.test(sdp) && /^a=rtpmap:\d+ H264\//im.test(sdp) ? sdp : null;
      },
      answer(sdp) { return peer.setRemoteDescription({ type: 'answer', sdp }); },
      enable() { enabled = true; update(available() ? '' : '当前连接不支持视频，语音仍可继续。'); },
      async setMicrophone(track) {
        if (microphone.track !== track) await microphone.replaceTrack(track);
      },
      restoreSound,
      finish,
      close
    };
  }
  return { create };
})();
