'use strict';
// Originals travel to the account library separately. Only bounded, inline
// copies of readable content enter a provider request or a guest snapshot.
const StarAttachments = (() => {
  const inline = 4 * 1024 * 1024, chunk = 2 * 1024 * 1024;
  const libraryTypes = new Set([
    'image/png', 'image/jpeg', 'image/webp', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4',
    'audio/webm', 'application/pdf', 'text/plain', 'application/zip'
  ]);
  const office = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  };
  const unreadable = new WeakSet(), previews = new Map(), uploaded = new WeakMap(), pasted = new WeakMap();
  const pasteThreshold = 5000;
  function textFile(text) {
    const names = new Set(Array.from($('inputFile').files, f => f.name));
    let name = 'Pasted text.txt';
    for (let i = 2; names.has(name); i++)
      name = 'Pasted text (' + i + ').txt';
    return new File([text], name, {type: 'text/plain'});
  }

  function pasteText(text) {
    const prompt = $('prompt'), from = prompt.selectionStart, to = prompt.selectionEnd;
    if (!text
      || text.length <= pasteThreshold
        && (prompt.maxLength < 0 || text.length + prompt.value.length - (to - from) <= prompt.maxLength))
      return false;
    const file = textFile(text);
    try {
      validateChatFiles([...$('inputFile').files, file]);
    } catch (error) {
      showError(error.message);
      return true;
    }
    if (from !== to) {
      prompt.setRangeText('', from, to, 'end');
      prompt.dispatchEvent(new Event('input', {bubbles: true}));
    }
    pasted.set(file, {text, from, draft: prompt.value});
    append([file]);
    return true;
  }

  function expandText(file, index) {
    if (busy) return;
    const prompt = $('prompt'), entry = pasted.get(file);
    const at = entry.draft === prompt.value ? entry.from : prompt.selectionStart;
    // Insert without overwriting text typed after the paste. Keep the full text
    // editable even when it exceeds the model's ordinary prompt limit.
    if (prompt.value.length + entry.text.length > 30000) prompt.removeAttribute('maxlength');
    prompt.setRangeText(entry.text, at, at, 'end');
    prompt.dispatchEvent(new Event('input', {bubbles: true}));
    replace([...$('inputFile').files].filter((_, i) => i !== index));
    showError('');
    prompt.focus({preventScroll: true});
    prompt.scrollTop = prompt.scrollHeight;
  }

  function libraryType(file) {
    const mime = chatFileMime(file);
    return libraryTypes.has(mime) ? mime : 'application/octet-stream';
  }

  function kind(file) {
    const mime = chatFileMime(file);
    if (/^image\/(png|jpeg|webp|gif|avif|heic|heif|bmp|tiff)$/.test(mime)) return 'image';
    if (mime.startsWith('video/') && !/\.ts$/i.test(file.name) || mime === 'application/mp4') return 'video';
    if (mime === 'application/pdf' || Object.values(office).includes(mime)) return 'document';
    if (mime.startsWith('text/')
      || /\.(md|log|csv|tsv|jsonl?|ya?ml|xml|toml|ini|srt|vtt|js|jsx|ts|tsx|py|java|cs|swift|sql|go|rs|rb|php|c|h|cpp|hpp|kt|sh|vue|css|html?)$/i
        .test(file.name))
      return 'text';
    return 'file';
  }

  function sizeLabel(size) {
    return size >= 1e6 ? Number((size / 1e6).toFixed(2)) + ' MB'
      : size >= 1000   ? Math.ceil(size / 1000) + ' KB'
                       : size + ' B';
  }
  // Photos take priority. Share the remaining image slots among videos, then
  // budget bytes across stills, sampled frames and documents together.
  function plan(files) {
    const items = files.map(file => ({file, kind: kind(file), limit: 0}));
    let left = inline;
    const images = items.filter(i => i.kind === 'image').sort((a, b) => a.file.size - b.file.size);
    const videos = items.filter(i => i.kind === 'video');
    const slots = Math.max(0, Math.min(20 - images.length, 12 * videos.length));
    for (const [index, i] of videos.entries()) {
      i.slots = Math.floor(slots / videos.length) + (index < slots % videos.length ? 1 : 0);
    }
    const reserve = images.reduce((n, i) => n + Math.min(i.file.size, 96 * 1024), slots * 64 * 1024);
    for (const i of items) {
      if (i.kind === 'document' && i.file.size <= left - reserve) i.limit = i.file.size;
      if (i.kind === 'text') i.limit = Math.min(i.file.size, Math.max(0, left - reserve));
      left -= i.limit;
    }
    for (const [index, i] of images.entries()) {
      const direct = /^image\/(png|jpeg|webp)$/.test(chatFileMime(i.file));
      i.limit = Math.min(direct ? i.file.size : Infinity, Math.floor(left / (images.length - index + slots)));
      left -= i.limit;
    }
    if (slots)
      for (const i of videos)
        i.limit = i.slots * Math.floor(left / slots);
    return items;
  }

  async function jpeg(source, w, h, canvas, edge, limit) {
    let scale = Math.min(1, edge / Math.max(w, h));
    for (let attempt = 0; attempt < 10; attempt++) {
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', attempt ? 0.82 : 0.9));
      if (!blob) return null;
      if (blob.size <= limit) return blob;
      scale *= Math.min(.85, Math.sqrt(limit / blob.size) * .9);
    }
    return null;
  }

  async function imageCopy(file, limit) {
    const mime = chatFileMime(file);
    if (file.size <= limit && /^image\/(png|jpeg|webp)$/.test(mime)) return file.slice(0, file.size, mime);
    const url = URL.createObjectURL(file), picture = new Image(), canvas = document.createElement('canvas');
    try {
      picture.src = url;
      await picture.decode();
      return await jpeg(picture, picture.naturalWidth, picture.naturalHeight, canvas, 2400, limit);
    } finally {
      canvas.width = canvas.height = 0;
      picture.removeAttribute('src');
      URL.revokeObjectURL(url);
    }
  }
  // Some decoders never fire an error on a corrupt seek. Bound each wait and
  // keep Stop and the account/turn guard responsive even in that case.
  function videoEvent(video, event, start, check, deadline) {
    return new Promise((resolve, reject) => {
      function finish(error) {
        clearTimeout(timeout);
        clearInterval(guard);
        video.removeEventListener(event, ready);
        video.removeEventListener('error', failed);
        if (error)
          reject(error);
        else
          resolve();
      }
      const ready = () => finish(), failed = () => finish(Error('Video decode failed'));
      const timeout = setTimeout(failed, Math.min(5000, deadline - performance.now()));
      const guard = setInterval(() => {
        try {
          check();
        } catch (error) {
          finish(error);
        }
      }, 150);
      video.addEventListener(event, ready);
      video.addEventListener('error', failed);
      try {
        start();
      } catch (error) {
        finish(error);
      }
    });
  }

  async function sampleVideo(file, slots, limit, check, deadline) {
    const sample = {frames: [], timesSeconds: [], captions: []};
    if (!slots || performance.now() >= deadline) return sample;
    const video = document.createElement('video'), canvas = document.createElement('canvas');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.disableRemotePlayback = true;
    const url = URL.createObjectURL(file.slice(0, file.size, chatFileMime(file)));
    try {
      $('busyStatus').textContent = t('正在提取视频画面…');
      await videoEvent(video, 'loadedmetadata', () => {
        video.src = url;
      }, check, deadline);
      check();
      const duration = video.duration, w = video.videoWidth, h = video.videoHeight;
      if (!Number.isFinite(duration) || duration <= 0 || !w || !h) return sample;
      // A browser may expose an embedded subtitle track separately from the
      // pixels. Read only cues at sampled times, without playing the video.
      const track =
        Array.from(video.textTracks || []).find(t => t.kind === 'subtitles' || t.kind === 'captions');
      if (track) track.mode = 'hidden';
      sample.durationSeconds = Number(duration.toFixed(3));
      const count = Math.min(slots, Math.max(1, Math.ceil(duration * 1.5)));
      const inset = Math.min(.4, duration / (2 * count));
      for (let i = 0; i < count && performance.now() < deadline; i++) {
        check();
        const time = count === 1 ? duration / 2 : inset + (duration - 2 * inset) * i / (count - 1);
        await videoEvent(video, 'seeked', () => {
          video.currentTime = time;
        }, check, deadline);
        check();
        if (video.readyState < 2) break;
        const caption = track?.activeCues?.[0]?.text?.slice(0, 240).trim() || '';
        const frame = await jpeg(video, w, h, canvas, 1024, Math.floor(limit / count) - (caption ? 1024 : 0));
        if (!frame) break;
        sample.frames.push(await readFileData(frame));
        sample.timesSeconds.push(Number(video.currentTime.toFixed(3)));
        sample.captions.push(caption);
      }
    } catch {
      // Keep a partial sample on decode failure, but never treat Stop or an
      // account change as a successful preparation.
      check();
    } finally {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      canvas.width = canvas.height = 0;
    }
    return sample;
  }

  async function modelCopies(files, check = () => {}) {
    const copies = [];
    let deadline;
    for (const {file, kind, limit, slots} of plan(files)) {
      check();
      if (kind === 'video') {
        deadline ??= performance.now() + 25000;
        copies.push(await sampleVideo(file, slots, limit, check, deadline));
        check();
        continue;
      }
      let copy = null;
      if (limit && kind === 'image' && !unreadable.has(file)) {
        try {
          copy = await imageCopy(file, limit);
        } catch { /* Unsupported codecs still travel as downloadable originals. */
        }
      } else if (limit && kind === 'document') {
        const mime = chatFileMime(file);
        const prefix = await file.slice(0, 5).text();
        if (mime === 'application/pdf' ? prefix === '%PDF-' : prefix.startsWith('PK\u0003\u0004'))
          copy = file.slice(0, file.size, mime);
      } else if (limit && kind === 'text') {
        const bytes = new Uint8Array(await file.slice(0, limit).arrayBuffer());
        try {
          const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes, {stream: limit < file.size});
          if (text.trim() && !text.includes('\0')) copy = new Blob([text], {type: 'text/plain'});
        } catch { /* Preserve non-UTF-8 data as an opaque file. */
        }
      }
      check();
      copies.push(copy ? await readFileData(copy) : '');
    }
    return copies;
  }

  function describe(files, copies, photoCount) {
    const frames = [];
    const manifest = plan(files).map(({file, kind, limit}, i) => {
      const item = {name: file.name.slice(0, 255), size: file.size}, copy = copies[i];
      if (kind === 'video') {
        if (!copy.frames.length)
          return {...item, content: 'not available', reason: limit ? 'video unreadable' : 'image limit'};
        const firstImage = photoCount + frames.length + 1;
        frames.push(...copy.frames);
        return {
          ...item,
          content: 'sampled video frames',
          audio: false,
          firstImage,
          durationSeconds: copy.durationSeconds,
          timesSeconds: copy.timesSeconds,
          ...(copy.captions.some(Boolean) ? {frameCaptions: copy.captions} : {})
        };
      }
      return {
        ...item,
        content: !copy
          ? 'not available'
          : kind === 'text' && limit < file.size ? 'excerpt' : kind
      };
    });
    return {manifest, frames};
  }

  function replace(files) {
    const transfer = new DataTransfer();
    for (const file of files)
      transfer.items.add(file);
    const input = $('inputFile');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', {bubbles: true}));
  }

  function canAttach() {
    return $('task').value === 'chat' && !$('chatForm').hidden && !$('attachChatFile').hidden && !busy
      && !realtimeActive && !cloudHydrating;
  }

  function append(files) {
    if (!canAttach() || !files.length) return;
    const next = [...$('inputFile').files], errors = new Set();
    for (const file of files) {
      try {
        validateChatFiles([...next, file]);
        next.push(file);
      } catch (e) {
        errors.add(e.message);
      }
    }
    if (next.length !== $('inputFile').files.length) replace(next);
    if (errors.size) showError([...errors].join(' '));
    $('prompt').focus({preventScroll: true});
  }

  function transferFiles(data) {
    const files = Array.from(data?.files || []);
    if (files.length) return files;
    return Array.from(data?.items || [])
      .filter(item => item.kind === 'file')
      .map(item => item.getAsFile())
      .filter(Boolean);
  }

  function mount() {
    const form = $('chatForm'), picker = $('chatFilePicker');
    $('prompt').addEventListener('input', syncPromptLimit);
    let selection;
    $('attachChatFile').addEventListener('click', () => {
      if ($('task').value !== 'chat') return $('inputFile').click();
      selection = {chat: current, epoch: accountIdentityRevision};
      picker.value = '';
      picker.click();
    });
    picker.addEventListener('change', () => {
      if (selection?.chat === current && selection.epoch === accountIdentityRevision)
        append([...picker.files]);
      picker.value = '';
      selection = null;
    });
    form.addEventListener('paste', event => {
      if (!canAttach()) return;
      const files = transferFiles(event.clipboardData);
      if (files.length) {
        event.preventDefault();
        append(files);
      } else if (pasteText(event.clipboardData?.getData('text/plain') || ''))
        event.preventDefault();
    });
    const dragging = event => Array.from(event.dataTransfer?.types || []).includes('Files')
      || Array.from(event.dataTransfer?.items || []).some(item => item.kind === 'file');
    const clear = () => form.classList.remove('file-drag');
    for (const name of ['dragenter', 'dragover'])
      form.addEventListener(name, event => {
        if (!dragging(event)) return;
        event.preventDefault();
        if (!canAttach()) {
          event.dataTransfer.dropEffect = 'none';
          return;
        }
        event.dataTransfer.dropEffect = 'copy';
        form.dataset.dropLabel = t('松开即可添加文件');
        form.classList.add('file-drag');
      });
    form.addEventListener('dragleave', event => {
      if (!form.contains(event.relatedTarget)) clear();
    });
    form.addEventListener('drop', event => {
      clear();
      const files = transferFiles(event.dataTransfer);
      if (!files.length && !dragging(event)) return;
      event.preventDefault();
      if (canAttach()) append(files);
    });
    // A near miss must not navigate away from an unsent conversation.
    for (const name of ['dragover', 'drop'])
      document.addEventListener(name, event => {
        if (name === 'drop') clear();
        if (dragging(event) && !event.defaultPrevented && !event.target.closest?.('input[type=file]'))
          event.preventDefault();
      });
    window.addEventListener('dragend', clear);
    window.addEventListener('blur', clear);
  }

  function syncPromptLimit() {
    const prompt = $('prompt');
    if (prompt.value.length > 30000 && $('task').value === 'chat')
      prompt.removeAttribute('maxlength');
    else if (prompt.maxLength !== 30000)
      prompt.maxLength = 30000;
  }

  function render() {
    syncPromptLimit();
    const files = [...$('inputFile').files], container = $('chatAttachments'),
          chat = $('task').value === 'chat';
    if (chat) $('prompt').required = !files.length;
    for (const [file, url] of previews)
      if (!files.includes(file)) {
        URL.revokeObjectURL(url);
        previews.delete(file);
      }
    if (typeof librarySelection !== 'undefined')
      for (const file of librarySelection.keys())
        if (!files.includes(file)) librarySelection.delete(file);
    const previous = container.querySelector('.attachment-list'), position = previous?.scrollLeft || 0;
    const added = files.length > (previous?.childElementCount || 0);
    container.replaceChildren();
    if (typeof StarChatFiles !== 'undefined') StarChatFiles.checkViewer();
    container.hidden = !files.length || (!chat && $('task').value !== 'image');
    if (container.hidden) return;
    const list = element('div', undefined, 'attachment-list');
    container.append(list);
    const notes = new Set(), photos = [];
    for (const [index, {file, kind, limit}] of plan(files).entries()) {
      const chip = element('div', undefined, 'attachment-chip');
      const name = element('span', undefined, 'attachment-name');
      name.textContent = file.name;
      chip.title = file.name + ' · ' + sizeLabel(file.size);
      if (kind === 'image') {
        if (!previews.has(file)) previews.set(file, URL.createObjectURL(file));
        const photo = {file, url: previews.get(file)};
        photos.push(photo);
        const preview = element('button', undefined, 'attachment-preview');
        preview.type = 'button';
        preview.setAttribute('aria-label', t('查看图片 {0}', photos.length) + ' · ' + file.name);
        preview.onclick = () => {
          const draft = current, epoch = accountIdentityRevision;
          StarChatFiles.previewDraft(photos.filter(p => !unreadable.has(p.file)), photo,
            () => list.isConnected && current === draft && epoch === accountIdentityRevision);
        };
        const img = element('img');
        img.alt = '';
        img.draggable = false;
        img.decoding = 'async';
        chip.classList.add('attachment-photo');
        img.onerror = () => {
          if (!chip.isConnected || previews.get(file) !== img.src) return;
          unreadable.add(file);
          preview.remove();
          chip.classList.remove('attachment-photo');
          if (chat) {
            notes.add(t('仅附加原件，模型无法读取内容：{0}', file.name));
            renderNotes();
          }
        };
        img.src = photo.url;
        preview.append(img);
        chip.append(preview);
      }
      const info = element('span', undefined, 'attachment-info');
      info.append(name, element('small', sizeLabel(file.size)));
      if (pasted.has(file)) {
        const expand = element('button', t('放回输入框'), 'expand-pasted-text');
        expand.type = 'button';
        expand.disabled = busy;
        expand.addEventListener('click', () => expandText(file, index));
        info.append(expand);
      }
      const remove = element('button', '×', 'remove-attachment');
      remove.type = 'button';
      remove.disabled = busy;
      remove.setAttribute('aria-label', t('移除附件：{0}', file.name));
      remove.addEventListener('click', () => {
        if (busy) return;
        replace(files.filter((_, i) => i !== index));
        $('prompt').focus({preventScroll: true});
      });
      chip.append(info, remove);
      list.append(chip);
      if (chat && kind === 'video' && limit)
        notes.add(t('发送时会抽取视频画面，不含音频。需要分析对白时，请一并附上字幕。'));
      else if (chat && kind === 'video')
        notes.add(t('图片和视频画面已达 20 张上限，无法提取画面：{0}', file.name));
      else if (chat && !limit)
        notes.add(t('仅附加原件，模型无法读取内容：{0}', file.name));
      else if (chat && kind === 'text' && limit < file.size)
        notes.add(t('长文本只向模型发送开头部分。'));
      else if (chat && kind === 'image' && limit < file.size)
        notes.add(t('大图将缩小后发给模型。'));
      else if (chat && kind === 'document')
        notes.add(t('点击发送后，文档仅随本条消息发给模型。'));
    }
    if (chat && !accountEmail
      && (files.reduce((n, f) => n + f.size, 0) > inline
        || files.some(f => ['file', 'video'].includes(kind(f)))))
      notes.add(t('访客的原件仅在本页可用，登录后发送可保存到文件库。'));
    if (chat && current?.messages.length >= 60) notes.add(t('通话记录已保留，模型会参考最近的消息。'));
    function renderNotes() {
      container.querySelector('.attachment-hint')?.remove();
      if (notes.size) container.append(element('small', [...notes].join(' '), 'attachment-hint'));
    }
    renderNotes();
    list.scrollLeft = added ? list.scrollWidth : position;
  }

  async function upload(file, owner, epoch, check, progress = () => {}) {
    const guard = () => {
      workspaceOwner(owner, epoch);
      check();
    };
    guard();
    validateChatFiles([file]);
    const previous = uploaded.get(file);
    if (previous?.owner === owner && previous.epoch === epoch) return previous.id;
    const mime = libraryType(file);
    let id;
    if (file.size <= inline) {
      const data = await readFileData(file.slice(0, file.size, mime));
      guard();
      id = await cloudUpload(data, file.name);
    } else {
      // File.slice plus an incremental digest keeps RAM independent of file size.
      const digest = sha256.create();
      for (let start = 0; start < file.size; start += chunk) {
        guard();
        digest.update(await file.slice(start, start + chunk).arrayBuffer());
        progress(
          t('正在校验 {0} · {1}%', file.name, Math.min(100, Math.round(100 * (start + chunk) / file.size))));
      }
      guard();
      const meta =
        {name: file.name, mime, size: file.size, sha256: btoa(String.fromCharCode(...digest.array()))};
      const key = 'murmwick.file-operation.' + sha256(JSON.stringify(['segmented-v1', owner, meta]));
      const operationId = workspaceOperation(key);
      const send = async data => {
        guard();
        const reply = await sendWorkspaceRequest({...data, operationId}, owner, epoch, true);
        guard();
        if (reply.operationId !== operationId || !['single', 'dual'].includes(reply.confirmedDurability)
          || !/^[a-f0-9-]{36}$/.test(reply.id) || id && reply.id !== id)
          throw Error(t('上传预留尚未确认，请使用原操作重试。'));
        return reply;
      };
      try {
        let reply = await send({action: 'reserveUpload', files: [meta]});
        id = reply.id;
        for (let start = 0; start < file.size && reply.state === 'RESERVED'; start += chunk) {
          const index = start / chunk;
          const data = (await readFileData(file.slice(start, start + chunk))).split(',')[1];
          reply = await send({action: 'uploadChunk', index, data});
          if (reply.state === 'RESERVED' && reply.index !== index)
            throw Error(t('上传预留尚未确认，请使用原操作重试。'));
          progress(t(
            '正在上传 {0} · {1}%', file.name, Math.min(100, Math.floor(100 * (start + chunk) / file.size))));
        }
        if (reply.state === 'RESERVED') reply = await send({action: 'completeUpload'});
        if (reply.state !== 'COMMITTED') throw Error(t('上传预留尚未确认，请使用原操作重试。'));
        completeWorkspaceOperation(key, operationId);
      } catch (error) {
        if (error.code === 'OPERATION_ABORTED') completeWorkspaceOperation(key, operationId);
        throw error;
      }
    }
    guard();
    uploaded.set(file, {id, owner, epoch});
    return id;
  }

  async function storedFile(id, size, active) {
    const owner = accountEmail, epoch = accountIdentityRevision;
    function guard() {
      workspaceOwner(owner, epoch);
      if (!active()) throw Error(t('账户已更改，请在原账户中查询未完成操作。'));
    }
    guard();
    if (!(size > inline)) {
      const f = await readCloudFile(id);
      guard();
      return new File([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], f.name, {type: f.mime});
    }
    if (!Number.isSafeInteger(size) || size > 500_000_000) throw Error(t('文件读取失败。'));
    const digest = sha256.create(), parts = [], chunks = Math.ceil(size / chunk);
    let meta;
    for (let index = 0; index < chunks; index++) {
      const reply = await sendWorkspaceRequest({action: 'readFileChunk', id, index}, owner, epoch, true);
      guard();
      if (index === 0) meta = {name: reply.name, mime: reply.mime, sha256: reply.sha256};
      if (reply.id !== id || reply.index !== index || reply.size !== size || reply.chunks !== chunks
        || meta.sha256 !== reply.sha256)
        throw Error(t('文件读取失败。'));
      const raw = atob(reply.data), bytes = new Uint8Array(raw.length);
      if (bytes.length !== Math.min(chunk, size - index * chunk)) throw Error(t('文件读取失败。'));
      for (let i = 0; i < raw.length; i++)
        bytes[i] = raw.charCodeAt(i);
      digest.update(bytes);
      parts.push(new Blob([bytes]));
    }
    if (btoa(String.fromCharCode(...digest.array())) !== meta.sha256) throw Error(t('文件读取失败。'));
    return new File(parts, meta.name, {type: meta.mime});
  }

  function restorePaste(file, offset, bytes) {
    if (file.type === 'text/plain' && Number.isSafeInteger(offset) && offset >= 0) {
      pasted.set(file, {
        text: new TextDecoder('utf-8', {ignoreBOM: true}).decode(bytes),
        from: offset,
        draft: $('prompt').value
      });
    }
  }
  return {
    pasteOffset: file => pasted.get(file)?.from,
    restorePaste,
    append,
    replace,
    mount,
    render,
    modelCopies,
    describe,
    upload,
    storedFile,
    office,
    textFile
  };
})();
