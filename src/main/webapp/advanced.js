'use strict';
function downloadJson(value,name){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=element('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

let rt=null,rtGeneration=0,rtConnecting=false,realtimePreparation=Promise.resolve(),composerVoice=false;
function realtimeState(text){$('realtimeState').textContent=text;}
function realtimeNotice(text){$('realtimeNotice').textContent=errorText(text);}
function realtimeMicStatus(text){const indicator=$('realtimeMicLevel');if(!indicator)return;indicator.hidden=!text;const value=text?t(text):'';if(indicator.textContent!==value)indicator.textContent=value;}
let realtimeRecoveryToken=0;
function clearRealtimeRecovery(){
  realtimeRecoveryToken++;
  const box=$('realtimeRecovery'),panel=$('realtimePanel');
  if(box)box.hidden=true;
  if(panel?.dataset?.recovery==='composer'){
    delete panel.dataset.recovery;
    panel.hidden=$('task').value!=='realtime';
  }
}
function showRealtimeRecovery(error,model,fromComposer=false){
  if(error?.code!=='PROVIDER_OPERATION_UNKNOWN'||!error.operationId)return;
  const box=$('realtimeRecovery'),check=$('realtimeCheckPrevious'),separate=$('realtimeStartSeparate'),status=$('realtimeRecoveryStatus');if(!box||!check||!separate||!status)return;
  const id=error.operationId,owner=StarProviderOperations.ownerGuard(),token=++realtimeRecoveryToken;
  const selection=fromComposer?selectedModel():model,chat=typeof current==='undefined'?null:current;
  const valid=()=>token===realtimeRecoveryToken&&owner()&&selectedModel()?.id===selection?.id&&
    selectedModel()?.provider===selection?.provider&&(!chat||current===chat)&&(!fromComposer||$('task').value==='chat');
  if(fromComposer){
    const panel=$('realtimePanel');
    panel.hidden=false;panel.dataset.recovery='composer';
    $('realtimeDetails').open=true;
  }
  box.hidden=false;status.textContent='';check.disabled=false;separate.disabled=false;
  check.onclick=async()=>{
    if(!valid()){clearRealtimeRecovery();realtimeNotice(t('账户或模型已改变，请重新点击连接。'));return;}
    check.disabled=true;try{const result=await StarProviderOperations.query(id);if(valid())status.textContent=t('当前请求状态：{0}',result.operationState);}
    catch(e){if(valid())status.textContent=errorText(e.message);}finally{if(valid())check.disabled=false;}
  };
  separate.onclick=async()=>{
    if(!valid()){clearRealtimeRecovery();realtimeNotice(t('账户或模型已改变，请重新点击连接。'));return;}
    separate.disabled=true;check.disabled=true;
    try{
      const records=await StarProviderOperations.visible();if(!valid())return;
      if(!records.some(item=>item.id===id&&item.kind==='realtime'&&!item.archived)){clearRealtimeRecovery();realtimeNotice(t('账户或模型已改变，请重新点击连接。'));return;}
      StarProviderOperations.separate(id);clearRealtimeRecovery();
      if(fromComposer){showError('');await connectRealtime(undefined,model);}
      else $('connectRealtime').onclick();
    }catch(e){if(valid())status.textContent=errorText(e.message);}finally{if(valid()){separate.disabled=false;check.disabled=false;}}
  };
}
document.addEventListener('murmwick:account-changed',()=>{clearRealtimeRecovery();if(rt||rtConnecting)endRealtime(t('账户已改变，实时连接已结束。'));});
document.addEventListener('murmwick:modelchanged',clearRealtimeRecovery);
let realtimeMicDevicesRevision=0;
function selectedRealtimeMicrophone(){return $('realtimeMicrophone')?.value||'';}
async function refreshRealtimeMicrophones(){
  const select=$('realtimeMicrophone'),media=navigator.mediaDevices;if(!select||!media?.enumerateDevices)return;
  const revision=++realtimeMicDevicesRevision;
  try{
    const devices=await media.enumerateDevices();if(revision!==realtimeMicDevicesRevision)return;
    const chosen=select.value,inputs=devices.filter(device=>device.kind==='audioinput'&&device.deviceId&&device.deviceId!=='default');
    const options=[],option=(value,label)=>{const node=document.createElement('option');node.value=value;node.textContent=label;return node;};
    options.push(option('',t('系统默认麦克风')));
    inputs.forEach((device,index)=>options.push(option(device.deviceId,device.label||t('麦克风 {0}',index+1))));
    select.replaceChildren(...options);
    if(chosen&&inputs.some(device=>device.deviceId===chosen))select.value=chosen;
    else if(chosen){select.value='';realtimeNotice(t('所选麦克风不可用，请选择其他设备后重试。'));}
  }catch{/* Unsupported enumeration must not block the default input. */}
}
$('realtimeDetails')?.addEventListener('toggle',()=>{if($('realtimeDetails').open)refreshRealtimeMicrophones();});
navigator.mediaDevices?.addEventListener?.('devicechange',refreshRealtimeMicrophones);
document.addEventListener('murmwick:languagechanged',refreshRealtimeMicrophones);
function realtimeUi(){
  const active=Boolean(rt)||rtConnecting; realtimeActive=active;refreshConnectionSummary(); realtimeConnected=Boolean(rt?.ready);for(const id of ['provider','model','browseModels','task','apiKey','newChat'])$(id).disabled=active||busy;
  if(typeof refreshSearchControls==='function')refreshSearchControls();
  if($('voice'))$('voice').disabled=active;
  if($('accent'))$('accent').disabled=active;
  if($('recognitionLanguage'))$('recognitionLanguage').disabled=active;
  if($('realtimeMicrophone'))$('realtimeMicrophone').disabled=Boolean(rt?.stopping);
  $('connectRealtime').disabled=active||busy||publicInsecure;$('endRealtime').disabled=!active;
  $('recordRealtime').disabled=!rt?.ready||rt?.stopping||rt?.idleEnded;$('interruptRealtime').disabled=!rt?.ready||rt.transcription||rt?.idleEnded||rt?.model?.id?.startsWith('gpt-live-1');
  $('recordRealtime').textContent=rt?.recording?t('暂停麦克风'):t('开启麦克风');
  $('send').disabled=busy||!ready||publicInsecure||($('task').value==='realtime'&&(!rt?.ready||rt.transcription||rt.idleEnded||rt.model?.id?.startsWith('gpt-live-1')));
  document.querySelectorAll('.history button').forEach(b=>b.disabled=active||busy);
  if(typeof refreshLiveTools==='function')refreshLiveTools();
  if(typeof refreshComposerVoice==='function')refreshComposerVoice();
}
function rtSend(event){if(rt?.idleEnded)throw new Error(t('登录状态已结束，请重新登录原账户。'));if(!rt?.socket||rt.socket.readyState!==WebSocket.OPEN)throw new Error(t("实时连接尚未就绪。"));if(rt.socket.bufferedAmount>(event.type==='input_audio_buffer.append'?512000:8*1024*1024)){endRealtime(t("网络发送拥堵，已停止连接。"));throw new Error(t("网络发送拥堵。"));}rt.socket.send(JSON.stringify(event));}
function expireRealtime(){
  const state=rt;if(!state)return false;if(state.idleEnded)return true;state.idleEnded=true;if(state.rtcPing)clearInterval(state.rtcPing);state.rtc?.close();state.recording=false;state.stopping=false;state.speechActive=false;state.acceptAudio=false;stopPlayback(state);
  if(state.progressTimer)liveProgress(state,'');
  if(state.rejectionTimer)clearTimeout(state.rejectionTimer);
  if(state.declineTimer)clearTimeout(state.declineTimer);
  state.barge?.release();clearTimeout(state.micTimer);state.source?.disconnect();state.capture?.disconnect();state.stream?.getTracks().forEach(track=>track.stop());
  if(state.dictation){endRealtime(t('登录状态已结束，听写已停止。'));return true;}
  realtimeMicStatus('');realtimeNotice(t('登录状态已结束，实时语音可能中断；请重新登录原账户。'));realtimeUi();return true;
}
function stopPlayback(state=rt){if(!state)return;for(const node of state.playing){try{node.stop();}catch{}}state.playing.clear();state.nextPlay=state.audio.currentTime;}
function playAudio(base64,event){
  if(!rt||rt.barging)return;const responseId=event.response_id||rt.currentResponse||'unknown';
  if(rt.skippedAudioResponse===responseId){
    if(!rt.model?.id?.startsWith('gpt-live-1')||rt.nextPlay-rt.audio.currentTime>5||rt.playing.size>=8192)return;
    rt.skippedAudioResponse=null;
  }
  const raw=atob(base64);if(!raw.length||raw.length%2)return;
  const duration=raw.length/2/24000, playbackLead=0.12;
  // Generation can legitimately run ahead of real-time playback. Bound both
  // queued samples and nodes, but keep the live session usable on overflow.
  if(Math.max(0,rt.nextPlay-rt.audio.currentTime)+duration>120+playbackLead||rt.playing.size>=8192){
    rt.skippedAudioResponse=responseId;realtimeNotice(t('语音过长，后续语音已省略；完整内容可查看文字。'));return;
  }
  const array=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)array[i]=raw.charCodeAt(i);
  const view=new DataView(array.buffer),buffer=rt.audio.createBuffer(1,array.length/2,24000),channel=buffer.getChannelData(0);
  for(let i=0;i<channel.length;i++)channel[i]=view.getInt16(i*2,true)/32768;
  // Leave room for the next network chunks when playback starts or underruns.
  const now=rt.audio.currentTime;
  const start=rt.nextPlay>now?rt.nextPlay:now+playbackLead;
  if(!Number.isFinite(rt.audioStart)||rt.audioItem!==event.item_id){rt.audioItem=event.item_id;rt.audioStart=start;rt.audioDuration=0;}
  else if(start>rt.nextPlay)rt.audioStart+=start-rt.nextPlay;
  rt.audioDuration+=buffer.duration;rt.contentIndex=event.content_index||0;
  const node=rt.audio.createBufferSource();node.buffer=buffer;node.connect(rt.audio.destination);const state=rt;state.playing.add(node);node.onended=()=>state.playing.delete(node);
  node.start(start);rt.nextPlay=start+buffer.duration;
}
function truncateRtAudio(){
  if(!rt?.audioItem)return;
  const ms=Math.floor(Math.max(0,Math.min(rt.audioDuration,rt.audio.currentTime-rt.audioStart))*1000);
  rtSend({type:'conversation.item.truncate',item_id:rt.audioItem,content_index:rt.contentIndex,audio_end_ms:ms});
}
function finishRealtimeMapReply(state){
  if(state?.assistant?.realtimeReplyPending){delete state.assistant.realtimeReplyPending;queueRender();}
}
function interruptRealtime(){
  if(!rt?.ready||rt.transcription||rt.model?.id?.startsWith('gpt-live-1'))return;
  if(rt.webSearch||rt.visualExplanations)rtSend({type:'murmwick.cancel_search'});
  if(typeof StarRealtimeSearch!=='undefined')StarRealtimeSearch.clear(rt);
  if(rt.currentResponse)rt.ignoredResponses.add(rt.currentResponse);if(rt.responding)rtSend({type:'response.cancel'});
  finishRealtimeMapReply(rt);
  if(rt.playing.size)truncateRtAudio();
  stopPlayback();rt.audioItem=null;rt.responding=false;rt.acceptAudio=false;realtimeState(t("已打断，等待输入"));
}
function addRtMessage(role,text,responseId,afterInput){
  if(!rt)return;const message={role,content:text,providerName:rt.model.providerName,model:rt.model.id,seconds:'realtime'};
  if(role==='assistant'&&!rt.transcription)message.realtimeReplyPending=true;
  if(role==='assistant'&&typeof StarRealtimeSearch!=='undefined')StarRealtimeSearch.attach(message,rt,responseId);
  if(!current.messages.length)current.title=t("实时语音 · ")+rt.model.name;
  const position=afterInput?current.messages.indexOf(afterInput):-1;
  if(position>=0)current.messages.splice(position+1,0,message);
  else current.messages.push(message);
  render();realtimeUi();return message;
}
function rtEvent(event){
  if(!rt||rt.idleEnded)return;
  if(rt.dictation?.event(event))return;
  function currentLiveVisual(entry,user){
    const timed=entry.offset!==null&&Number.isFinite(user?.liveStart);
    if(timed&&entry.offset<user.liveStart)return false;
    return entry.user===user||(timed&&entry.user==null);
  }
  if(event.type==='murmwick.explanation'){
    if(rt.transcription||typeof StarVisuals==='undefined'||(event.response_id&&(rt.ignoredResponses.has(event.response_id)||rt.currentResponse!==event.response_id)))return;
    const visual=StarVisuals.voiceVisual(event.spec);
    if(!visual)return;
    if(rt.model?.id?.startsWith('gpt-live-1')){
      const streams=rt.liveTranscripts;
      const assistant=streams?.assistant,user=streams?.user;
      const offset=Number.isFinite(event.offset_ms)?event.offset_ms:null;
      if(offset!==null&&Number.isFinite(user?.liveStart)&&user.liveStart>offset){
        // Delegation can finish after an interruption. Keep its figure with
        // the earlier answer when the offset still identifies that turn.
        const earlier=streams.turns?.findLast(({input})=>Number.isFinite(input.liveStart)&&input.liveStart<=offset);
        if(!earlier?.answer||earlier.answer.liveInput!==earlier.input||!Number.isFinite(earlier.answer.liveEnd)||earlier.answer.liveEnd<offset)return;
        StarVisuals.addToVoiceReply(earlier.answer,visual);
      }else if(assistant&&assistant.liveInput===user&&Number.isFinite(assistant.liveEnd)&&
          (offset===null||assistant.liveEnd>=offset)){
        StarVisuals.addToVoiceReply(assistant,visual);
      }else{
        const pending=rt.pendingLiveVisuals||(rt.pendingLiveVisuals=[]);
        if(pending.length<StarVisuals.maxVisuals)pending.push({visual,offset,user});
      }
    }else{
      if(!rt.assistant)rt.assistant=addRtMessage('assistant','',event.response_id);
      StarVisuals.addToVoiceReply(rt.assistant,visual);
    }
    queueRender();
    return;
  }
  if(event.type==='murmwick.web_search'){if(typeof StarRealtimeSearch!=='undefined')StarRealtimeSearch.handle(event,rt,{notice:realtimeNotice,t});return;}
  if(event.type==='murmwick.voice_idle'){rt.idleNotice=t('连续 30 分钟无对话，语音已结束。');realtimeNotice(rt.idleNotice);return;}
  if(event.type==='murmwick.closed'){
    rt.providerClosed=true;
    endRealtime(rt.failureMessage||rt.idleNotice||t('语音服务已结束本次通话。可以在此对话中重新连接。'));
    return;
  }
  if(event.type==='murmwick.session_ended'){expireRealtime();if(typeof StarSessionIdle!=='undefined')StarSessionIdle.check();return;}
  if(event.type==='murmwick.webrtc.answer'&&rt.rtc){
    const state=rt;
    state.rtc.answer(event.sdp).catch(()=>{if(rt===state)endRealtime(t('实时连接失败，请检查 Key、余额、模型权限及网络。'));});
    return;
  }
  if(event.type==='murmwick.ready'){if(rt.ready)return;rt.ready=true;
    if(rt.rtc){
      rt.rtc.enable();
      // A quiet WebRTC call otherwise has no traffic on the browser control socket.
      const state=rt;
      state.rtcPing=setInterval(()=>{
        if(rt!==state||state.idleEnded)return;
        try{rtSend({type:'murmwick.ping'});}catch(error){if(rt===state)endRealtime(error.message);}
      },30000);
      $('realtimeDetails').open=false;
    }else if(typeof $==='function'&&$('liveVideoStatus'))$('liveVideoStatus').textContent=t('当前连接不支持视频，语音仍可继续。');
    clearTimeout(rt.connectTimer);realtimeState(rt.transcription?t("转写已连接"):t("语音已连接"));realtimeNotice(t('正在开启麦克风。连续 30 分钟无对话会自动挂断。'));realtimeUi();beginRecording();return;}
  if(event.type==='murmwick.turn_declined'){
    if(!rt.ready||rt.dictation||rt.failureMessage)return;
    const state=rt,notice=$('realtimeNotice'),now=Date.now();
    if(now-state.lastDeclined<1000)return;
    state.lastDeclined=now;
    state.clearRejection?.();
    state.reasoningDelegation=null;
    state.liveRequest=null;
    state.awaitingSpeech=false;
    liveProgress(state,'');
    const text=t('这个问题可能涉及敏感内容，助手无法回答。语音仍已连接，可以换个问题。');
    realtimeNotice(text);
    clearTimeout(state.declineTimer);
    state.declineTimer=setTimeout(()=>{
      if(rt===state&&notice.textContent===text)realtimeNotice('');
    },7000);
    return;
  }
  if(event.type==='murmwick.error'){
    if(rt.liveControl&&rt.liveControl.id===event.client_event_id){const control=rt.liveControl;clearTimeout(control.timer);rt.liveControl=null;control.reject(new Error(event.message));return;}
    if(rt.ready&&!rt.dictation&&event.errorCode==='invalid_request_error'){
      // A declined in-call command must not mark the whole session as failed.
      // Keep the real failure path for startup, microphone controls and access errors.
      const state=rt, now=Date.now(), notice=$('realtimeNotice');
      if(state.failureMessage||now-state.lastLiveRejection<30000)return;
      state.lastLiveRejection=now;
      realtimeNotice(event.message);
      const text=notice.textContent;
      state.clearRejection=()=>{
        clearTimeout(state.rejectionTimer);
        if(rt===state&&notice.textContent===text)realtimeNotice('');
        state.clearRejection=null;
      };
      state.rejectionTimer=setTimeout(state.clearRejection,4500);
      return;
    }
    const message=rt.model?.id?.startsWith('gpt-live-1')&&rt.webSearch&&event.errorCode==='responses_validation_failed'?t('联网后台配置失败，请检查账户的模型和搜索权限，或关闭联网后重新连接。'):event.message;
    rt.failureMessage=message;realtimeNotice(message);if(!rt.ready||rt.dictation)endRealtime(message);return;
  }
  if(rt.model?.id?.startsWith('gpt-live-1')){
    if(event.type==='murmwick.live_reasoning'){
      const state=rt, id=event.delegationId;
      if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,150}$/.test(id))return;
      if(event.status==='thinking'){
        if(state.reasoningDelegation===id)return;
        state.clearRejection?.();
        state.awaitingSpeech=false;
        state.reasoningDelegation=id;
        state.liveRequest={id,input:state.liveTranscripts?.user,citations:[]};
        liveProgress(state,'正在思考…',180000);
      }else if(state.reasoningDelegation===id){
        state.reasoningDelegation=null;
        liveProgress(state,'');
        if(event.status==='completed'){
          const request=state.liveRequest;
          request.completed=true;
          if(typeof event.answer==='string'&&event.answer.trim()){
            displayLiveAnswer(state,event.answer.trim(),request);
          }else if(request.input===state.liveTranscripts?.user){
            const spoken=state.liveTranscripts?.assistant;
            if(spoken&&spoken.liveInput===request.input)attachLiveSources(request,spoken);
            if(!request.message){
              state.awaitingSpeech=true;
              liveProgress(state,'正在准备回答…',12000);
            }
          }
        }else{
          state.liveRequest=null;
          if(event.status==='failed')realtimeNotice(t('本次深入推理未完成。'));
        }
      }
      return;
    }
    if(event.type==='murmwick.live_search'){
      const request=rt.liveRequest;
      if(request&&event.delegationId===request.id&&event.status==='completed'){
        request.searched=true;
        if(request.message)attachLiveSources(request,request.message);
      }
      if(rt.reasoningDelegation){
        if(event.delegationId&&event.delegationId!==rt.reasoningDelegation)return;
        if(event.status==='searching')liveProgress(rt,'正在联网搜索…',180000);
        else liveProgress(rt,'正在思考…',180000);
        if(event.status==='failed')realtimeNotice(t('联网搜索暂时失败，请稍后重试。'));
        return;
      }
      if(event.status==='searching')realtimeNotice(t('正在联网搜索…'));
      else if(event.status==='completed')realtimeNotice(t('联网搜索完成，正在整理回答。'));
      else if(event.status==='failed')realtimeNotice(t('联网搜索暂时失败，请稍后重试。'));
      return;
    }
    if(event.type==='murmwick.live_citation'){
      const request=rt.liveRequest;
      if(!request||event.delegationId!==request.id||typeof StarRealtimeSearch==='undefined')return;
      const citation=StarRealtimeSearch.safeCitation(event);
      if(!citation||request.citations.length>=10||request.citations.some(item=>item.url===citation.url))return;
      request.citations.push(citation);
      if(request.message)attachLiveSources(request,request.message);
      return;
    }
    if(event.type==='session.output_audio.delta'&&typeof event.delta==='string'){playAudio(event.delta,event);return;}
    if(['session.input_audio.muted','session.input_audio.unmuted'].includes(event.type)){if(rt.liveControl&&rt.liveControl.id===event.client_event_id&&rt.liveControl.expected===event.type){const control=rt.liveControl;clearTimeout(control.timer);rt.liveControl=null;control.resolve();}return;}
    if(['session.input_transcript.delta','session.output_transcript.delta'].includes(event.type)&&typeof event.delta==='string'&&event.delta){
      const role=event.type==='session.input_transcript.delta'?'user':'assistant';
      if(role==='assistant'){
        rt.clearRejection?.();
        if(rt.awaitingSpeech)liveProgress(rt,'');
      }
      if(role==='user'&&typeof StarSessionIdle!=='undefined')StarSessionIdle.activity(true,true);
      const start=Number.isFinite(event.start_ms)?event.start_ms:null,end=Number.isFinite(event.end_ms)?event.end_ms:null;
      const streams=rt.liveTranscripts||(rt.liveTranscripts={turns:[]});let message=streams[role];
      const assistant=streams.assistant;
      // The timeline is approximate and the provider does not send turn IDs.
      // A pause for reasoning does not end spoken output.
      const gap=message&&start!==null&&message.liveEnd!==null?start-message.liveEnd:null;
      const answered=role==='user'&&message&&assistant?.liveInput===message;
      const afterAnswer=answered&&gap!==null&&gap>=1000&&Number.isFinite(assistant.liveStart)&&
        Number.isFinite(assistant.liveEnd)&&assistant.liveStart>=message.liveEnd&&start-assistant.liveEnd>=200;
      const interjection=answered&&gap!==null&&gap>=650&&Number.isFinite(assistant.liveStart)&&
        Number.isFinite(assistant.liveEnd)&&assistant.liveEnd-assistant.liveStart>=1400&&
        assistant.liveEnd>=message.liveEnd-500&&/[.!?。！？][”’"')）]*$/.test(message.content.trimEnd());
      const nextUserTurn=role==='user'&&((answered&&assistant.liveFinal)||
        (gap!==null?gap>=3200||afterAnswer||interjection:streams.lastRole==='assistant'));
      const user=streams.user;
      const turn=streams.turns.at(-1);
      const newInput=role==='assistant'&&message&&user&&message.liveInput!==user;
      const lateInput=newInput&&!message.liveFinal&&Number.isFinite(user.liveStart)&&Number.isFinite(message.liveStart)&&user.liveStart<=message.liveStart;
      if(lateInput){
        message.liveInput=user;
        if(turn&&turn.input===user)turn.answer=message;
      }
      // An interjection can overlap a running answer. Start the next answer
      // when the assistant takes a fresh speaking turn after the interjection.
      const nextAnswer=newInput&&!lateInput&&(start===null||user.liveStart===null||
        (start>=user.liveStart&&(message.liveFinal||gap===null||gap>=800||message.liveEnd<=user.liveStart)));
      const paragraph=role==='assistant'&&gap!==null&&gap>2500&&!nextAnswer;
      if(role==='assistant'&&(!message||nextAnswer)&&/^[\s—…。，！？]+$/u.test(event.delta))return;
      if(!message||nextUserTurn||nextAnswer){
        message=streams[role]=addRtMessage(role,'');message.liveFragments=[];message.liveStart=start;message.liveEnd=null;
        streams.lastRole=role;
        if(role==='user'){
          if(rt.liveRequest&&!rt.liveRequest.input&&!rt.liveRequest.completed)rt.liveRequest.input=message;
          streams.turns.push({input:message,answer:null});
          if(streams.turns.length>8)streams.turns.shift();
          message.mapTranscriptFailed=true;
          if(rt.pendingLiveVisuals?.length)rt.pendingLiveVisuals=rt.pendingLiveVisuals.filter(entry=>currentLiveVisual(entry,message));
        }else{
          message.liveInput=user;
          if(turn&&turn.input===user)turn.answer=message;
          delete message.realtimeReplyPending;
        }
      }
      if(message.liveStart===null)message.liveStart=start;
      message.liveFragments.push({text:event.delta,start_ms:start,end_ms:end});if(end!==null)message.liveEnd=message.liveEnd===null?end:Math.max(message.liveEnd,end);if(role==='assistant'&&rt.pendingLiveVisuals?.length){
        const remaining=[];
        for(const entry of rt.pendingLiveVisuals){
          if(!currentLiveVisual(entry,message.liveInput))continue;
          if(entry.offset!==null&&Number.isFinite(end)&&end<entry.offset){remaining.push(entry);continue;}
          StarVisuals.addToVoiceReply(message,entry.visual);
        }
        rt.pendingLiveVisuals=remaining;
      }
      // The speaker can paraphrase, repeat or be interrupted. Preserve the
      // timing above but never append the narration to a completed answer.
      if(message.liveFinal){queueRender();return;}
      const text=paragraph?'\n\n'+event.delta:event.delta;
      if(message.voiceVisuals)StarVisuals.appendVoiceTranscript(message,text);
      else message.content+=text;
      if(role==='assistant'&&rt.liveRequest?.completed&&!rt.liveRequest.message&&rt.liveRequest.input===message.liveInput)
        attachLiveSources(rt.liveRequest,message);
      rt.context?.transcript(message);
      queueRender();return;
    }
    return;
  }
  if(event.type==='input_audio_buffer.speech_started'){
    rt.speechActive=true;
    if(typeof StarSessionIdle!=='undefined')StarSessionIdle.activity(true,true);
    if(typeof StarRealtimeSearch!=='undefined')StarRealtimeSearch.clear(rt);
    if(rt.currentResponse&&(rt.responding||rt.playing.size))rt.ignoredResponses.add(rt.currentResponse);
    if(rt.responding||rt.playing.size){finishRealtimeMapReply(rt);if(rt.playing.size)truncateRtAudio();stopPlayback();rt.responding=false;rt.acceptAudio=false;rt.audioItem=null;}
    if(!rt.transcription){const key=event.item_id||'current';if(!rt.transcripts.has(key)){const message=addRtMessage('user',t('正在识别语音'));message.transcriptPending=true;message.mapTranscriptPending=true;rt.transcripts.set(key,message);}}
    realtimeState(t('正在听你说话'));return;
  }
  if(event.type==='input_audio_buffer.speech_stopped'){rt.speechActive=false;if(typeof StarSessionIdle!=='undefined')StarSessionIdle.activity(true,true);realtimeState(t('正在识别语音'));return;}
  if(event.response_id&&rt.ignoredResponses.has(event.response_id))return;
  if(event.type==='response.created'){
    const continued=event.visual_parent_response_id&&event.visual_parent_response_id===rt.currentResponse&&
      !rt.ignoredResponses.has(rt.currentResponse)&&rt.assistant?.voiceVisuals;
    finishRealtimeMapReply(rt);
    rt.currentResponse=event.response?.id;rt.skippedAudioResponse=null;rt.responding=true;rt.acceptAudio=true;
    if(continued){
      rt.assistant.realtimeReplyPending=true;
      if(rt.assistant.voiceTranscript&&!/\s$/.test(rt.assistant.voiceTranscript))StarVisuals.appendVoiceTranscript(rt.assistant,' ');
    }else rt.assistant=null;
    realtimeState(t("模型正在回复"));return;
  }
  // Events from a prior response can arrive after a newer response begins.
  // Never mix their text or audio with the newer response or its sources.
  if(event.response_id&&rt.currentResponse&&event.response_id!==rt.currentResponse)return;
  if(['response.output_audio.delta','response.audio.delta'].includes(event.type)&&rt.acceptAudio){playAudio(event.delta,event);return;}
  if(['response.output_audio_transcript.delta','response.audio_transcript.delta','response.output_text.delta','response.text.delta'].includes(event.type)){
    if(!rt.assistant)rt.assistant=addRtMessage('assistant','',event.response_id||rt.currentResponse);
    if(rt.assistant.voiceVisuals)StarVisuals.appendVoiceTranscript(rt.assistant,event.delta||'');
    else rt.assistant.content+=event.delta||'';
    queueRender();return;
  }
  if(event.type.startsWith('conversation.item.input_audio_transcription.')){
    const kind=event.type.split('.').pop();if(!['delta','intermediate','completed','failed'].includes(kind)||kind==='delta'&&!event.delta)return;
    const key=event.item_id||'current';let message=rt.transcripts.get(key);if(!message){message=addRtMessage(rt.transcription?'assistant':'user','');message.mapTranscriptPending=true;rt.transcripts.set(key,message);}if(kind==='completed'||kind==='failed'){delete message.mapTranscriptPending;if(kind==='failed')message.mapTranscriptFailed=true;else delete message.mapTranscriptFailed;}
    if(kind==='completed'&&!event.transcript&&!event.text&&(!message.content||message.transcriptPending)){message.content=t('这段语音没有识别出文字。');delete message.transcriptPending;queueRender();return;}
    if(message.transcriptPending){message.content='';delete message.transcriptPending;}
    if(kind==='completed')message.content=event.transcript||event.text||message.content;
    else if(kind==='intermediate')message.content=event.transcript||event.text||event.delta||message.content;
    else if(kind==='delta')message.content+=event.delta||'';
    else if(kind==='failed'&&!message.content)message.content=t(event.error_code==='audio_unintelligible'?'没有听清这句话。':'语音转写暂时不可用，请稍后重试。');
    queueRender();return;
  }
  if(event.type==='response.done'){if(rt.ignoredResponses.has(event.response?.id)||(event.response?.id&&rt.currentResponse&&event.response.id!==rt.currentResponse))return;rt.responding=false;if(rt.assistant){delete rt.assistant.realtimeReplyPending;queueRender();}realtimeState(event.response?.status==='failed'?t("本次回复失败"):(rt.recording?t('● 正在听'):t("等待输入")));}
}
function liveProgress(state,label,timeout){
  clearTimeout(state.progressTimer);
  const indicator=$('liveThinking');
  indicator.hidden=!label;
  indicator.textContent=label?t(label):'';
  if(!label){state.progressTimer=null;state.awaitingSpeech=false;return;}
  state.progressTimer=setTimeout(()=>{
    if(rt!==state||state.idleEnded)return;
    liveProgress(state,'');
    realtimeNotice(t('暂时没有收到回答，可以继续交谈。'));
  },timeout);
}
function attachLiveSources(request,message){
  request.message=message;
  if(!request.citations.length&&!request.searched)return;
  message.details={...message.details,webSearchUsed:true,webCitations:request.citations.slice()};
  queueRender();
}
function displayLiveAnswer(state,text,request){
  const streams=state.liveTranscripts||(state.liveTranscripts={turns:[]});
  const input=request.input??streams.user;
  const turn=streams.turns.find(entry=>entry.input===input);
  const earlier=input!==streams.user;
  if(earlier&&!turn)return;
  // The speaker may already have said "let me check" or part of the answer.
  // Commit one canonical answer in its original turn, preserving visual cues.
  const existing=turn?.answer;
  const reuse=existing&&!existing.liveFinal;
  const message=reuse?existing:addRtMessage('assistant',text,undefined,earlier?input:null);
  delete message.realtimeReplyPending;
  message.liveInput=input;
  message.liveFinal=true;
  if(!reuse){
    message.liveFragments=[];
    message.liveStart=message.liveEnd=null;
  }else if(message.voiceVisuals){
    message.voiceTranscript=text;
    message.content=StarVisuals.placeVoiceVisuals(text,message.voiceVisuals);
  }else message.content=text;
  if(turn)turn.answer=message;
  attachLiveSources(request,message);
  if(earlier){queueRender();return;}
  streams.assistant=message;
  streams.lastRole='assistant';
  state.context?.transcript(message);
  for(const entry of state.pendingLiveVisuals||[]){
    if(!entry.user||entry.user===streams.user)StarVisuals.addToVoiceReply(message,entry.visual);
  }
  state.pendingLiveVisuals=[];
  queueRender();
}
// Pass only finished text from this conversation. Keep the initial history
// small enough for Live even with multi-byte scripts, and never slice UTF-8.
function liveHistory(messages){
  const turns=[],encoder=new TextEncoder(),decoder=new TextDecoder();
  if(typeof StarRealtimeSearch!=='undefined')messages=StarRealtimeSearch.history(messages);
  let remaining=6000;
  for(let i=messages.length-1;i>=0&&turns.length<16&&remaining>0;i--){
    const m=messages[i];
    if(!['user','assistant'].includes(m?.role)||typeof m.content!=='string'||m.startedAt!=null||
       m.incomplete||m.stopped||m.outputLimited||m.providerSavePending||m.transcriptPending||m.mapTranscriptPending||
       m.realtimeReplyPending||m.image||m.images?.length||m.artifact||m.attachments?.length||m.fileIds?.length||m.media?.length||m.mediaRefs?.length)continue;
    let content=m.content.trim();
    if(!content||content.includes('data:')&&content.includes(';base64,'))continue;
    // Retain the question and opening conclusion even after a very long,
    // illustrated reply. Drawing coordinates consume budget without helping Live.
    if(m.role==='assistant'){
      content=content.replace(/^```star-(?:visual|explain)[ \t]*\r?\n([\s\S]{1,32000}?)\r?\n```[ \t]*$/gm,(_,json)=>{
        try{
          const figure=JSON.parse(json);
          return [figure.title,figure.description].filter(s=>typeof s==='string').join(' ').slice(0,300);
        }catch{return '';}
      }).trim();
      if(!content)continue;
    }
    const limit=m.role==='assistant'&&i>0?Math.min(3000,remaining):remaining;
    if(limit<8)break;
    const bytes=encoder.encode(content);
    if(bytes.length>limit){
      let head=Math.floor((limit-7)*.65),tail=bytes.length-(limit-7-head);
      while(head>0&&(bytes[head]&0xc0)===0x80)head--;
      while(tail<bytes.length&&(bytes[tail]&0xc0)===0x80)tail++;
      content=decoder.decode(bytes.subarray(0,head))+' […] '+decoder.decode(bytes.subarray(tail));
    }
    turns.unshift({role:m.role,content});
    remaining-=encoder.encode(content).length;
  }
  return turns;
}
function currentLiveHistory(){
  if(typeof current==='undefined'||!current?.messages?.length)return [];
  const messages=current.messages,history=liveHistory(messages);
  if(history.length>=messages.length||typeof StarPersonalization==='undefined')return history;
  const last=history.findLast(m=>m.role==='user');
  const earlier=StarPersonalization.recall(messages,last?.content||'',{rejoining:true})
    .filter(m=>!history.some(t=>t.content===m.content));
  if(!earlier.length)return history;
  // On rejoining a long call, reserve space for older camera descriptions.
  // Keep their original roles and chronological order ahead of recent turns.
  const encoder=new TextEncoder();
  let room=6000;
  const cost=m=>encoder.encode(m.content).length;
  const highlights=earlier.filter(m=>cost(m)<=850);
  for(const item of highlights)room-=cost(item);
  const tail=[];
  for(let i=history.length-1;i>=0&&tail.length+highlights.length<16;i--){
    room-=cost(history[i]);
    if(room<0)break;
    tail.unshift(history[i]);
  }
  return tail.length?[...highlights,...tail]:history;
}
function bindLiveContext(state,owns,library){
  if(typeof StarPersonalization==='undefined'||typeof current==='undefined'||!current)return;
  const chat=current;
  state.context=StarPersonalization.liveContext(chat,accountEmail,accountIdentityRevision,
    ()=>rt===state&&current===chat&&state.ready&&!state.idleEnded&&owns(),rtSend,library);
}
$('connectRealtime').onclick=()=>connectRealtime();
async function connectRealtime(dictation, voiceModel){
  if(rt||rtConnecting||busy||publicInsecure)return;const model=dictation?.model||voiceModel||selectedModel();if(!model?.categories.includes('realtime'))return;
  const chatMode=model.id==='gpt-live-1.2'?(Object.hasOwn(catalog.chatModes??{},chatModeId)?chatModeId:'medium'):undefined;
  if(typeof clearRealtimeRecovery==='function')clearRealtimeRecovery();
  const key=$('apiKey').value.trim();if(!key){realtimeNotice(t("请填写 OpenAI API Key。"));openSetup();return;}
  const search=$('webSearch'),visualExplanations=model.outputs.includes('audio');
  const webSearch=Boolean(visualExplanations&&search&&!search.disabled&&search.checked);
  const selectedLanguage=$('recognitionLanguage')?.value,transcriptionLanguage=model.outputs.includes('audio')&&['zh','en'].includes(selectedLanguage)?selectedLanguage:'auto';
  const generation=++rtGeneration,previousPreparation=realtimePreparation,expectedEmail=accountEmail;
  let releasePreparation;realtimePreparation=new Promise(resolve=>{releasePreparation=resolve;});
  if(voiceModel){
    composerVoice=true;
    $('realtimePanel').hidden=false;
    $('realtimeDetails').open=true;
    $('realtimeTitle').textContent=t("实时语音对话");
  }
  const current=()=>rtGeneration===generation;
  let operation;rtConnecting=true;realtimeUi();
  try{
    // Wait for an earlier cancelled preparation to release any unsent identity.
    await previousPreparation;if(!current())return;
    const history=model.id==='gpt-live-1.2'?currentLiveHistory():[];
    const librarySearch=Boolean(expectedEmail&&model.id==='gpt-live-1.2'&&$('librarySearch')?.checked);
    operation=await StarProviderOperations.prepare('realtime',{...(history.length?{history}:{}),librarySearch,provider:model.provider,model:model.id,apiKey:key,chatMode,voice:$('voice')?.value||'',accent:$('accent')?.value||'british',transcriptMode:model.outputs.includes('audio')?'conversation':undefined,transcriptionLanguage:model.outputs.includes('audio')?transcriptionLanguage:undefined,visualExplanations,webSearch,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',parameters:{},expectedEmail});
    if(!current()){if(operation.fresh)StarProviderOperations.discardUnsent(operation);return;}
    if(!operation.fresh){const previous=await StarProviderOperations.query(operation.id);if(!current())return;if(!['ABSENT','CLAIMED'].includes(previous.operationState))throw new StarProviderOperations.Pending(operation.id,previous.operationState,'The previous live session may already have been opened. Check its result or explicitly allow a separate session; audio will not be replayed.');}
    const audio=dictation?.audio||new AudioContext({sampleRate:24000});rt={model,audio,dictation,generation,ready:false,recording:false,playing:new Set(),nextPlay:0,transcripts:new Map(),ignoredResponses:new Set(),transcription:!model.outputs.includes('audio'),acceptAudio:true,visualExplanations,webSearch};
    rt.operationId=operation.id;rt.operation=operation;rt.dispatched=false;
    realtimeState(t("正在连接"));realtimeNotice('');realtimeUi();await audio.resume();
    if(!current()||rt?.generation!==generation)return;
    // Finish pending account work before the relay starts its handshake timer.
    const ownsOperation=StarProviderOperations.ownerGuard();
    if(model.id==='gpt-live-1.2'&&!dictation){
      // The operation is now owned by rt. Cancelling the browser prompt must
      // not keep a later connection waiting for an answer to this one.
      releasePreparation();
      const state=rt;
      bindLiveContext(state,ownsOperation,librarySearch);
      const stream=await openMicrophone(state).catch(error=>{throw new Error(microphoneError(error));});
      if(rt!==state||!current()){stream.getTracks().forEach(track=>track.stop());return;}
      state.stream=stream;
      stream.getAudioTracks()[0].addEventListener?.('ended',()=>{
        if(rt===state&&!state.ready)endRealtime(t('麦克风连接已中断，请重新开启。'));
      },{once:true});
      await audio.audioWorklet.addModule('audio-capture.js?v=20261230-live4');
      if(rt!==state||!current())return;
      state.workletLoaded=true;
      if(typeof RTCPeerConnection==='function'&&typeof LiveMedia!=='undefined'){
        try{
          state.rtc=LiveMedia.create(stream,{
            cameraChanged:on=>state.context?.camera(on),
            started:()=>{if(rt===state&&!state.idleEnded)rtSend({type:'murmwick.webrtc.started'});},
            failed:message=>{if(rt===state)endRealtime(message);}
          });
          state.sdp=await state.rtc.offer();
        }catch{
          // WebRTC can be blocked by browser policy. No provider dispatch has happened yet.
          state.sdp=null;
        }
        if(rt!==state||!current())return;
        if(!state.sdp){state.rtc?.close(true);state.rtc=null;}
      }
    }
    await StarProviderOperations.beforeDispatch(operation);
    if(!current()||rt?.generation!==generation)return;
    if(rt.stream&&rt.stream.getAudioTracks()[0]?.readyState==='ended')throw new Error(t('麦克风连接已中断，请重新开启。'));
    const url=new URL('realtime',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';
    const socket=new WebSocket(url);rt.socket=socket;
    socket.onopen=()=>{
      if(!current()||rt?.generation!==generation)return;
      if(!ownsOperation()){endRealtime(t('账户已改变，实时连接已结束。'));return;}
      try{
        rtSend({type:'murmwick.connect',...operation.body,...(rt.sdp?{sdp:rt.sdp}:{})});
        delete rt.sdp;
        rt.dispatched=true;operation.fresh=false;
      }catch(error){endRealtime(error.message);}
    };
    socket.onmessage=e=>{if(rt?.generation!==generation)return;try{rtEvent(JSON.parse(e.data));}catch{endRealtime(t("无法处理实时数据，连接已结束。"));}};
    socket.onerror=()=>{if(rt?.generation===generation)endRealtime(t("实时连接失败，请检查 Key、余额、模型权限及网络。"));};
    socket.onclose=()=>{if(rt?.generation===generation)endRealtime(rt.failureMessage||(rt.idleEnded?t('登录状态已结束，实时语音可能中断；请重新登录原账户。'):t("实时连接已结束。")));};
    rt.connectTimer=setTimeout(()=>{if(rt?.generation===generation&&!rt.ready)endRealtime(t("实时连接超时，请检查网络或账户权限。"));},20000);
  }catch(e){
    if(!current()){if(operation?.fresh)StarProviderOperations.discardUnsent(operation);return;}
    if(operation?.fresh&&!rt)StarProviderOperations.discardUnsent(operation);
    const message=e.message||t("浏览器无法建立实时音频连接。");
    endRealtime(message);if(dictation)dictation.complete(message);else if(typeof showRealtimeRecovery==='function')showRealtimeRecovery(e,model,Boolean(voiceModel));
  }finally{releasePreparation();if(current()){rtConnecting=false;realtimeUi();}}
}
function liveAudioControl(action){
  const state=rt,id='mic_'+(state.liveControlSequence=(state.liveControlSequence||0)+1);
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{if(rt===state&&state.liveControl?.id===id){state.liveControl=null;reject(new Error(t('麦克风控制超时，请重新连接。')));}},8000);
    state.liveControl={id,expected:action==='mute'?'session.input_audio.muted':'session.input_audio.unmuted',timer,resolve,reject};
    try{rtSend({type:'murmwick.input_audio.'+action,event_id:id});}catch(error){clearTimeout(timer);state.liveControl=null;reject(error);}
  });
}
async function beginRecording(){
  if(!rt?.ready||rt.idleEnded||rt.recording||rt.stopping)return;const state=rt;state.stopping=true;realtimeUi();
  try{
    const stream=state.dictation?.stream||state.stream||await openMicrophone(state);
    if(rt!==state||state.idleEnded){stream.getTracks().forEach(t=>t.stop());return;}
    if(typeof refreshRealtimeMicrophones==='function')refreshRealtimeMicrophones();
    const track=stream.getAudioTracks()[0];if(!track||track.readyState==='ended'){stream.getTracks().forEach(t=>t.stop());throw new Error(t('音频设备未能启动，请检查系统音频设置。'));}state.micInputMuted=Boolean(track.muted);
    state.stream=stream;if(!state.workletLoaded){await state.audio.audioWorklet.addModule('audio-capture.js?v=20261230-live4');state.workletLoaded=true;}
    if(rt!==state||state.idleEnded){stream.getTracks().forEach(t=>t.stop());return;}
    await state.audio.resume();if(rt!==state||state.idleEnded){stream.getTracks().forEach(t=>t.stop());return;}
    if(state.audio.state&&state.audio.state!=='running')throw new Error(t('音频设备未能启动，请检查系统音频设置。'));
    if(!state.transcription&&!state.model?.id?.startsWith('gpt-live-1'))interruptRealtime();
    state.source=state.audio.createMediaStreamSource(stream);const capture=state.capture=new AudioWorkletNode(state.audio,'murmwick-capture',{processorOptions:{live:!!state.model?.id?.startsWith('gpt-live-1')}});state.sentBytes=0;
    // These transcription models use manual turn detection. Commit bounded
    // segments while recording and the final segment when pausing.
    state.manualTranscription=false;
    state.uncommittedBytes=0;
    const showMicTrouble=message=>{realtimeMicStatus(message);const details=typeof $==='function'?$('realtimeDetails'):null;if(details)details.open=true;};
    const failed=()=>{
      if(rt!==state||state.capture!==capture||!state.recording||state.stopping)return;
      if(state.dictation||state.model?.id?.startsWith('gpt-live-1')){
        const message=t('麦克风连接已中断，请重新开启。');
        if(typeof composerVoice!=='undefined'&&composerVoice)showError(message);
        endRealtime(message,true);return;
      }
      clearTimeout(state.micTimer);state.stopping=true;state.source?.disconnect();capture.disconnect();state.stream?.getTracks().forEach(t=>t.stop());
      state.recording=false;state.stopping=false;state.speechActive=false;
      if(state.manualTranscription&&state.uncommittedBytes>=4800)try{rtSend({type:'input_audio_buffer.commit'});state.uncommittedBytes=0;}catch(error){endRealtime(error.message);return;}
      realtimeMicStatus('麦克风连接已中断，请重新开启。');realtimeState(t('麦克风已暂停'));realtimeUi();
    };
    track.addEventListener('ended',failed,{once:true});
    track.addEventListener('mute',()=>{if(rt===state&&state.capture===capture){state.micInputMuted=true;showMicTrouble('麦克风输入暂不可用，请检查系统设置或切换麦克风。');}});
    track.addEventListener('unmute',()=>{if(rt===state&&state.capture===capture){state.micInputMuted=false;realtimeMicStatus('');}});
    capture.onprocessorerror=failed;
    if(state.model?.id?.startsWith('gpt-live-1'))state.barge=liveInterruption(state);
    capture.port.onmessage=e=>{
      if(rt!==state||state.capture!==capture)return;
      if(e.data.bargeLevel!==undefined){
        if(state.recording&&!state.stopping&&!state.micInputMuted)state.barge?.sample(e.data.bargeLevel);
        return;
      }
      if(e.data.audio&&(state.recording||state.stopping)){
        const level=Number(e.data.level),now=performance.now();state.lastMicFrame=now;state.micRecoveryAttempted=false;if(Number.isFinite(level)&&level>=0.008)state.lastMicSignal=now;
        state.dictation?.audioLevel(level);
        realtimeMicStatus(state.micInputMuted?'麦克风输入暂不可用，请检查系统设置或切换麦克风。':state.lastMicSignal&&now-state.lastMicSignal<2000?'麦克风输入正常':'');
        // WebRTC sends the microphone track directly. The worklet only meters it.
        if(!state.rtc){
          const bytes=new Uint8Array(e.data.audio);let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
          // A standalone partial worklet flush below 100 ms cannot be committed.
          if(!state.manualTranscription||state.uncommittedBytes||bytes.length>=4800)try{
            rtSend({type:'input_audio_buffer.append',audio:btoa(binary)});state.sentBytes+=bytes.length;
            if(state.manualTranscription){state.uncommittedBytes+=bytes.length;if(state.uncommittedBytes>=60*48000){rtSend({type:'input_audio_buffer.commit'});state.dictation?.committed();state.uncommittedBytes=0;}}
          }catch(error){endRealtime(error.message);}
        }
      }
      if(e.data.flushed&&state.flushDone){state.flushDone();state.flushDone=null;}
    };
    if(state.rtc){
      await state.rtc.setMicrophone(track);
      if(rt!==state||state.idleEnded)return;
    }
    state.source.connect(state.capture);state.capture.connect(state.audio.destination);if(state.model?.id?.startsWith('gpt-live-1')&&state.liveMuted){await liveAudioControl('unmute');if(rt!==state||state.idleEnded)return;state.liveMuted=false;}state.recording=true;state.stopping=false;state.recordStart=performance.now();
    state.dictation?.started();
    state.lastMicSignal=0;state.lastMicFrame=null;realtimeMicStatus(state.micInputMuted?'麦克风输入暂不可用，请检查系统设置或切换麦克风。':'');
    const watchMic=()=>{if(rt!==state||!state.recording||state.stopping)return;const now=performance.now();if(state.audio.state&&state.audio.state!=='running'){if(!state.micRecoveryAttempted){state.micRecoveryAttempted=true;try{Promise.resolve(state.audio.resume()).catch(()=>{});}catch{}}showMicTrouble('音频处理已暂停，请暂停并重新开启麦克风。');}else if(state.micInputMuted)showMicTrouble('麦克风输入暂不可用，请检查系统设置或切换麦克风。');else if(state.lastMicFrame===null||now-state.lastMicFrame>=4000)showMicTrouble('麦克风无音频数据，请检查浏览器或系统输入设备。');state.micTimer=setTimeout(watchMic,4000);};
    state.micTimer=setTimeout(watchMic,4000);
    realtimeState(t('● 正在听'));realtimeNotice(state.model?.id?.startsWith('gpt-live-1')?t('语音会持续发送；GPT Live 按会话时长计费，后台模型和工具另计费。'):t('语音会持续发送，停顿后自动回复；每段语音结束后显示识别文字，转写可能产生额外费用。')+(state.manualTranscription?' '+t('此转写模式请操作页面以保持登录；连续 10 分钟无操作后会话结束。'):''));realtimeUi();
  }catch(e){state.stream?.getTracks().forEach(t=>t.stop());state.source?.disconnect();state.capture?.disconnect();if(rt===state&&!state.idleEnded){if(state.dictation){endRealtime(e.message,true);return;}const message=microphoneError(e);
    if(typeof composerVoice!=='undefined'&&composerVoice)showError(message);
    if(state.model?.id?.startsWith('gpt-live-1')||typeof composerVoice!=='undefined'&&composerVoice){endRealtime(message,true);return;}
    state.stopping=false;realtimeNotice(message);realtimeUi();}}
}
// Silence incoming sound locally while the user speaks. The live service still
// hears the entire turn and controls cancellation. Never mute the microphone.
function liveInterruption(state){
  let hits=0,floor=0.003,timer,ownedSpeaker=null;
  function release(){
    clearTimeout(timer);hits=0;state.barging=false;
    if(ownedSpeaker){ownedSpeaker.muted=false;ownedSpeaker=null;}
  }
  function sample(level){
    if(!Number.isFinite(level)||state!==rt||state.idleEnded)return;
    const threshold=Math.max(state.barging?0.011:0.018,floor*2.6);
    // Track steady noise slowly on attack and quickly through speech gaps.
    floor+=(level-floor)*(level<floor?0.32:0.008);
    if(level<threshold){hits=0;return;}
    if(!state.barging&&++hits<2)return;
    if(state.rtc){
      const speaker=$('liveSpeaker');
      if(speaker&&!speaker.muted){ownedSpeaker=speaker;speaker.muted=true;}
    }else if(!state.barging)stopPlayback(state);
    state.barging=true;
    // A timer also restores the speaker if a device stops producing frames.
    clearTimeout(timer);timer=setTimeout(release,430);
  }
  return {sample,release};
}
function microphoneError(e){return e.name==='NotAllowedError'?t("麦克风权限未开启，请在浏览器地址栏允许本站使用麦克风。"):['NotFoundError','OverconstrainedError'].includes(e.name)?t('所选麦克风不可用，请选择其他设备后重试。'):e.message;}
async function openMicrophone(state){
    if(!navigator.mediaDevices?.getUserMedia||!state.audio.audioWorklet)throw new Error(t('音频设备未能启动，请检查系统音频设置。'));
    const device=typeof selectedRealtimeMicrophone==='function'?selectedRealtimeMicrophone():'';
    const audioConstraints={channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true};if(device)audioConstraints.deviceId={exact:device};
    const stream=await navigator.mediaDevices.getUserMedia({audio:audioConstraints,video:false});
    const track=stream.getAudioTracks()[0];
    if(!track||track.readyState==='ended'){
      stream.getTracks().forEach(track=>track.stop());
      throw new Error(t('音频设备未能启动，请检查系统音频设置。'));
    }
    return stream;
}
async function finishRecording(){
  const state=rt;if(!state?.recording||state.stopping)return;state.stopping=true;realtimeUi();
  state.barge?.release();clearTimeout(state.micTimer);realtimeMicStatus('');
  state.source?.disconnect();state.stream?.getTracks().forEach(t=>t.stop());state.stream=null;
  try{
    if(state.rtc)await state.rtc.setMicrophone(null);
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(t("音频处理超时，请重新连接。"))),2000);state.flushDone=()=>{clearTimeout(timer);resolve();};state.capture.port.postMessage('flush');});
    if(rt!==state||state.idleEnded)return;
    state.capture.disconnect();state.recording=false;
    if(state.model?.id?.startsWith('gpt-live-1')){await liveAudioControl('mute');if(rt!==state||state.idleEnded)return;state.liveMuted=true;}
    state.stopping=false;
    // Finish the current turn when the microphone is paused during speech.
    if(state.manualTranscription&&state.uncommittedBytes>=4800){rtSend({type:'input_audio_buffer.commit'});state.dictation?.committed();state.uncommittedBytes=0;}
    else if(state.speechActive&&!state.transcription&&!state.model?.id?.startsWith('gpt-live-1')){state.speechActive=false;rtSend({type:'input_audio_buffer.commit'});rtSend({type:'response.create'});}
    realtimeState(t('麦克风已暂停'));realtimeUi();
  }catch(e){endRealtime(e.message);}
}
$('recordRealtime').onclick=()=>rt?.recording?finishRecording():beginRecording();$('interruptRealtime').onclick=interruptRealtime;
$('realtimeMicrophone')?.addEventListener('change',async()=>{const state=rt;if(!state?.recording||state.stopping)return;await finishRecording();if(rt===state&&state.ready&&!state.idleEnded&&!state.recording&&!state.stopping)await beginRecording();});
async function settleRealtimeReceipt(id,owner){
  for(let attempt=0;attempt<6;attempt++){
    if(!owner())return;
    try{const result=await StarProviderOperations.query(id);if(!owner())return;if(['COMPLETED','COMPLETED_NO_RESULT'].includes(result.operationState)){StarProviderOperations.acknowledge(id);return;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  if(owner())StarProviderOperations.markUnknown(id);
}
function endRealtime(message=t("实时连接已结束。"),normal=false){
  const state=rt;
  state?.barge?.release();state?.context?.close();
  if(state?.progressTimer)liveProgress(state,'');
  if(state?.rejectionTimer)clearTimeout(state.rejectionTimer);
  if(state?.declineTimer)clearTimeout(state.declineTimer);
  finishRealtimeMapReply(state);rt=null;rtGeneration++;rtConnecting=false;
  if(typeof composerVoice!=='undefined'&&composerVoice){
    composerVoice=false;
    $('realtimePanel').hidden=$('task').value!=='realtime';
    if(!normal&&message)showError(message);
  }
  if(state?.liveControl){const control=state.liveControl;state.liveControl=null;clearTimeout(control.timer);control.reject(new Error(message));}
  if(state){clearTimeout(state.recordTimer);clearTimeout(state.connectTimer);clearTimeout(state.micTimer);realtimeMicStatus('');state.stream?.getTracks().forEach(t=>t.stop());state.source?.disconnect();state.capture?.disconnect();stopPlayback(state);
    const orderly=normal&&state.ready&&state.socket?.readyState===WebSocket.OPEN&&!state.failureMessage;
    for(const message of state.transcripts.values()){if(message.mapTranscriptPending){delete message.mapTranscriptPending;message.mapTranscriptFailed=true;}if(message.transcriptPending){message.content=t('语音转写尚未完成。');delete message.transcriptPending;}}
    if(state.rtcPing)clearInterval(state.rtcPing);
    if(orderly)state.rtc?.finish();else state.rtc?.close();
    if(typeof $==='function'&&$('liveVideoStatus'))$('liveVideoStatus').textContent='';
    if(state.providerClosed){
      const owner=StarProviderOperations.ownerGuard();
      state.socket.onclose=()=>settleRealtimeReceipt(state.operationId,owner);
      state.socket.close(1000,'Session ended');
    }else if(orderly){const owner=StarProviderOperations.ownerGuard();
      if(state.model?.id?.startsWith('gpt-live-1')){
        // Live reports final usage asynchronously; keep the socket open until
        // the bridge observes session.closed, then reconcile the receipt.
        let closed=false;const timer=setTimeout(()=>{if(closed)return;closed=true;state.rtc?.close();if(owner())StarProviderOperations.markUnknown(state.operationId);state.socket.close();},20000);
        state.socket.onmessage=()=>{};state.socket.onclose=()=>{if(closed)return;closed=true;state.rtc?.close();clearTimeout(timer);settleRealtimeReceipt(state.operationId,owner);};
        try{state.socket.send(JSON.stringify({type:'murmwick.close'}));}catch{closed=true;state.rtc?.close();clearTimeout(timer);if(owner())StarProviderOperations.markUnknown(state.operationId);state.socket.close();}
      }else{state.socket.close(1000,'Session ended');settleRealtimeReceipt(state.operationId,owner);}
    }
    else{if(!state.dispatched&&state.operation){if(state.operation.fresh)StarProviderOperations.discardUnsent(state.operation);}else if(state.operationId)StarProviderOperations.markUnknown(state.operationId);state.socket?.close();}
    if(!state.dictation)state.audio.close().catch(()=>{});
    state.dictation?.complete(message);
  }
  realtimeState(t("未连接"));realtimeNotice(message);realtimeUi();scheduleHistorySave();
}
$('endRealtime').onclick=()=>endRealtime(t('实时连接已结束。'),true);window.addEventListener('pagehide',()=>endRealtime());
document.addEventListener('murmwick:realtime-text',async()=>{
  if(!rt?.ready||rt.transcription||rt.model?.id?.startsWith('gpt-live-1')){realtimeNotice(t("请先连接语音对话模型；转写模型只接收语音。"));return;}
  if(rt.stopping||rt.textPending){realtimeNotice(t('请等待当前输入处理完成。'));return;}
  const text=$('prompt').value.trim();if(!text)return;const state=rt;state.textPending=true;
  try{const image=await readInputFile();if(rt!==state)return;interruptRealtime();const content=[{type:'input_text',text}];if(image)content.push({type:'input_image',image_url:image});rtSend({type:'conversation.item.create',item:{type:'message',role:'user',content}});rt.acceptAudio=true;rtSend({type:'response.create'});addRtMessage('user',text);$('prompt').value='';if(typeof resetMemoryInputTracking==='function')resetMemoryInputTracking();realtimeState(t("等待回复"));}catch(e){realtimeNotice(e.message);}finally{state.textPending=false;}
});
document.addEventListener('murmwick:modelchanged',()=>{
  if(rt||rtConnecting)endRealtime();const m=selectedModel();
  $('realtimeTitle').textContent=m?.outputs.includes('audio')?t("实时语音对话"):t("实时语音转写");
  if(m?.categories.includes('realtime')){$('prompt').disabled=!m.outputs.includes('audio')||m.id?.startsWith('gpt-live-1');realtimeUi();}
});
function refreshComposerVoice() {
  const button=$('startVoice'), chat=$('task').value==='chat'&&$('provider').value==='openai';
  button.hidden=!chat||!catalog?.models.some(model=>model.provider==='openai'&&model.id==='gpt-live-1.2');
  button.disabled=!composerVoice&&(!ready||busy||cloudHydrating||realtimeActive||publicInsecure||
    (typeof activeDictation!=='undefined'&&Boolean(activeDictation)));
  const label=t(composerVoice?'结束语音对话':'开始语音对话');
  button.setAttribute('aria-label',label);
  button.title=label;
  button.setAttribute('aria-pressed',String(composerVoice));
  $('realtimePanel').dataset.composerVoice=String(composerVoice);
  $('attachChatFile').disabled=busy||composerVoice;
  $('prompt').readOnly=composerVoice;
  if(composerVoice)$('send').disabled=true;
  refreshReasoningControl();
}
$('startVoice').onclick=()=>{
  if(composerVoice){endRealtime('',true);return;}
  if($('startVoice').disabled)return;
  if(!$('apiKey').value.trim()){openSetup();return;}
  const model=catalog.models.find(item=>item.provider==='openai'&&item.id==='gpt-live-1.2');
  if(model){showError('');connectRealtime(undefined,model);}
};

// Live accepts microphone and camera input, not file messages. Keep the
// original chat and its draft, and only leave the call after a valid choice.
let liveFileRequest=null;
function refreshLiveTools(){
  const connected=rt?.ready&&!rt.idleEnded&&!rt.transcription;
  $('restoreLiveAudio').hidden=!connected;
  if(!connected)$('liveAudioNotice').hidden=true;
  $('attachLiveFile').disabled=busy||cloudHydrating||rtConnecting||Boolean(rt&&!connected);
  if(liveFileRequest&&rt!==liveFileRequest.call)$('liveFileDialog').close();
}
$('attachLiveFile').onclick=()=>{
  if($('attachLiveFile').disabled)return;
  liveFileRequest={call:rt,chat:current,owner:accountEmail,revision:accountIdentityRevision};
  $('liveFileInput').value='';
  $('liveFileError').hidden=true;
  $('liveFileHelp').textContent=rt?t('选好文件后会结束通话，回到这段对话。确认内容并点击发送后，Astra 才会收到附件。'):t('选好文件后会切换到文字对话。确认内容并点击发送后，Astra 才会收到附件。');
  $('liveFileDialog').showModal();
};
$('cancelLiveFile').onclick=()=>$('liveFileDialog').close();
$('liveFileDialog').onclose=()=>{
  liveFileRequest=null;
  $('liveFileInput').value='';
};
$('chooseLiveFile').onclick=()=>$('liveFileInput').click();
$('liveFileInput').onchange=async()=>{
  const req=liveFileRequest, picker=$('liveFileInput'), dialog=$('liveFileDialog');
  if(!req||!dialog.open||!picker.files.length)return;
  if(req.call!==rt||rt?.idleEnded||req.chat!==current||req.owner!==accountEmail||
     req.revision!==accountIdentityRevision||busy||cloudHydrating||rtConnecting){
    dialog.close();
    return;
  }
  const target=catalog.models.find(m=>m.provider==='openai'&&m.categories.includes('chat'));
  const input=$('inputFile'), combined=[...input.files,...picker.files];
  try{
    if(!target)throw Error(t('请先选择支持图片的聊天模型。'));
    validateChatFiles(combined);
    if(!dialog.open||req!==liveFileRequest||req.call!==rt||rt?.idleEnded||req.chat!==current||
       req.owner!==accountEmail||req.revision!==accountIdentityRevision||busy||cloudHydrating||rtConnecting)return;
    const transfer=new DataTransfer();
    combined.forEach(file=>transfer.items.add(file));
    liveFileRequest=null;
    dialog.close();
    if(rt)endRealtime(t('实时连接已结束。'),true);
    if($('task').value!=='chat')chooseModel(target);
    input.files=transfer.files;
    input.dispatchEvent(new Event('change'));
    const prompt=$('prompt');
    const suggest=!prompt.value.trim();
    if(suggest){
      prompt.value=t('请结合之前的对话分析附件，并给出具体建议。');
      prompt.dispatchEvent(new Event('input',{bubbles:true}));
    }
    prompt.focus();
    if(suggest)prompt.select();
  }catch(error){
    picker.value='';
    if(!dialog.open){showError(error.message);return;}
    $('liveFileError').textContent=errorText(error.message);
    $('liveFileError').hidden=false;
  }
};
$('restoreLiveAudio').onclick=async()=>{
  const state=rt;
  if(!state?.ready||state.idleEnded)return;
  let playing=false;
  try{
    if(state.rtc)playing=await state.rtc.restoreSound();
    else{
      await state.audio.resume();
      playing=state.audio.state==='running';
    }
  }catch{}
  if(rt!==state||state.idleEnded)return;
  const notice=$('liveAudioNotice');
  notice.textContent=playing?t('播放已开启。如果仍听不到，请检查媒体音量和蓝牙输出。'):t('暂时无法播放。请检查设备的声音输出，再点恢复声音。');
  notice.hidden=false;
};
