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

  function create(stream, { started, failed }) {
    const peer = new RTCPeerConnection();
    const microphone = peer.addTrack(stream.getAudioTracks()[0], stream);
    const video = peer.addTransceiver('video', { direction: 'sendonly' });
    const events = peer.createDataChannel('oai-events');
    const speaker = $('liveSpeaker'), preview = $('livePreview'), button = $('videoRealtime');
    const flip = $('flipRealtime'), status = $('liveVideoStatus');
    let ready = false, enabled = false, closed = false, finishing = false, request = 0, pending = false;
    let camera = null, sharing = false, facing = 'environment', disconnectTimer;
    const active = () => !closed && !finishing;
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
      if (events.readyState !== 'open') return;
      const content = on
        ? 'The camera is on. Use new frames for the current view. Do not announce this change.'
        : 'The camera is off. Treat previous frames as history. You have no live view. Do not announce this change.';
      try {
        events.send(JSON.stringify({ type: 'session.instructions.append', event_id: crypto.randomUUID(),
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
      flip.hidden = true;
      // Stopping capture is synchronous, even when the sender is shutting down.
      video.sender.replaceTrack(null).catch(() => {});
      update(message);
      if (wasSharing && active()) report(false);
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
    }
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('murmwick:languagechanged', updateLabels);
    function updateLabels() { update(); }

    peer.ontrack = ({ track }) => {
      if (!active() || track.kind !== 'audio') return;
      speaker.srcObject = new MediaStream([track]);
      speaker.play().catch(() => {
        if (active()) speaker.hidden = false;
      });
    };
    function lost() {
      if (active()) failed(t('实时连接已结束。'));
    }
    peer.onconnectionstatechange = () => {
      clearTimeout(disconnectTimer);
      if (!active()) return;
      if (peer.connectionState === 'connected' && enabled) update();
      if (peer.connectionState === 'failed' || peer.connectionState === 'closed') lost();
      if (peer.connectionState === 'disconnected') {
        stopVideo();
        disconnectTimer = setTimeout(lost, 8000);
      }
    };
    events.onclose = lost;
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
      button.onclick = flip.onclick = null;
      if (!keepMicrophone) microphone.track?.stop();
      speaker.pause();
      speaker.srcObject = null;
      speaker.hidden = true;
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
      finish,
      close
    };
  }
  return { create };
})();
