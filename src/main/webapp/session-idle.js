'use strict';
// Session activity comes only from visible, trusted user input or detected speech.
const StarSessionIdle=(()=>{
  function create({owner,revision,visible,now,requestActivity,requestStatus,onExpired,onCountdown=()=>{},onRecovered=async()=>false,schedule=setTimeout,cancel=clearTimeout}){
    const throttleMs=2000;let token=0,timer=null,trailing=null,inflight=null,lastSent=-Infinity,lastInput=0,lastInputSpeech=false,activitySerial=0,expired=false,available=null;
    let deadline=null,countdownTimer=null;
    function renderCountdown(){
      if(countdownTimer!==null)cancel(countdownTimer);
      countdownTimer=null;
      if(available===false||!owner()||(!expired&&deadline===null)){onCountdown(null);return;}
      if(!expired&&deadline===Infinity){onCountdown({state:'unlimited'});return;}
      const remaining=expired?0:Math.max(0,deadline-now());
      const seconds=Math.ceil(remaining/1000);
      onCountdown({seconds,state:expired?'expired':seconds?'active':'checking'});
      if(remaining>0)countdownTimer=schedule(renderCountdown,Math.max(16,remaining-(seconds-1)*1000));
    }
    function confirmRemaining(remaining,unlimited){
      deadline=unlimited===true?Infinity:now()+remaining;
      renderCountdown();
      arm(remaining,unlimited===true);
    }
    function disable(){available=false;deadline=null;clearTimers();renderCountdown();}
    function clearTimers(){if(timer!==null)cancel(timer);if(trailing!==null)cancel(trailing);timer=trailing=null;}
    function identity(){return {email:owner(),revision:revision(),token};}
    function current(id){return Boolean(id.email)&&id.email===owner()&&id.revision===revision()&&id.token===token&&!expired;}
    function arm(remaining,unlimited=false){
      if(timer!==null)cancel(timer);
      // An untimed session can still be signed out from another device.
      const delay=unlimited?60000:Math.max(100,Math.min(600000,remaining+100));
      timer=schedule(()=>{timer=null;check();},delay);
    }
    function expire(id){if(!current(id))return;expired=true;clearTimers();renderCountdown();onExpired(id.email);}
    async function check(){
      if(available===false)return;
      const id=identity(),serial=activitySerial;
      if(expired){
        if(!id.email)return;
        try{const result=await requestStatus();if(!expired||id.token!==token||id.email!==owner()||id.revision!==revision())return;if(result?.disabled===true){disable();return;}
          if(result?.signedIn===true&&result.email===id.email&&Number.isFinite(result.remainingMs)&&result.remainingMs>0)await onRecovered(id.email);
        }catch{}return;
      }
      if(!current(id))return;
      try{const result=await requestStatus();if(!current(id)||serial!==activitySerial)return;if(result?.disabled===true){disable();return;}
        if(result?.signedIn===false){available=true;expire(id);return;}
        if(result?.signedIn!==true||typeof result.email!=='string'||!result.email||!Number.isFinite(result.remainingMs)||result.remainingMs<=0)throw Error('Invalid session state');
        available=true;if(inflight||trailing!==null){arm(2500);return;}
        if(result.email!==id.email){expire(id);return;}
        confirmRemaining(result.remainingMs,result.unlimited);
      }catch{if(current(id)&&serial===activitySerial)arm(15000);}
    }
    async function send(){
      if(inflight||(!visible()&&!lastInputSpeech)||!owner()||expired)return;
      const id=identity(),serial=activitySerial,age=Math.max(0,Math.min(5000,Math.floor(now()-lastInput)));
      if(age>=5000){check();return;}
      const flight={};inflight=flight;lastSent=now();
      try{const result=await requestActivity(id.email,age);if(!current(id))return;
        if(result?.signedIn===false){expire(id);return;}
        if(result?.signedIn!==true||result.email!==id.email||!Number.isFinite(result.remainingMs)||result.remainingMs<=0)throw Error('Invalid activity response');
        if(serial===activitySerial)confirmRemaining(result.remainingMs,result.unlimited);
      }catch{if(current(id))check();}
      finally{if(inflight===flight)inflight=null;if(current(id)&&serial!==activitySerial)queue();}
    }
    function queue(){if((!visible()&&!lastInputSpeech)||!owner()||expired)return;if(trailing!==null)cancel(trailing);const delay=Math.max(0,throttleMs-(now()-lastSent));const id=identity();trailing=schedule(()=>{trailing=null;if(current(id))send();},delay);}
    function activity(trusted,speech=false){if(available!==true||!trusted||(!visible()&&!speech)||!owner()||expired)return;lastInput=now();lastInputSpeech=speech;activitySerial++;queue();}
    function sync(){token++;expired=false;deadline=null;clearTimers();renderCountdown();lastSent=-Infinity;inflight=null;if(owner())check();}
    function onVisibility(){if(visible()&&owner()){renderCountdown();check();}else if(!lastInputSpeech&&trailing!==null){cancel(trailing);trailing=null;}}
    return {activity,check,sync,onVisibility};
  }
  if(typeof document==='undefined')return {create};
  let noticeTimer=null;
  function notice(message){const element=document.getElementById('sessionNotice');if(!element)return;clearTimeout(noticeTimer);element.textContent=t(message);element.hidden=false;noticeTimer=setTimeout(()=>{element.hidden=true;},5000);}
  async function activityRequest(email,age){const response=await sendAccountPost('api/account',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Murmwick-Client':'web'},body:JSON.stringify({action:'userActivity',expectedEmail:email,activityAgeMs:age})});if(!response.ok){const error=Error('Session activity failed');error.status=response.status;throw error;}return response.json();}
  async function statusRequest(){const response=await fetch('api/account?sessionStatus=1',{cache:'no-store',credentials:'same-origin'});if(response.status===404)return {disabled:true};if(!response.ok)throw Error('Session status unavailable');return response.json();}
  let countdown=null;
  function displayCountdown(value){
    countdown=value;
    const badge=document.getElementById('accountSessionBadge');
    if(!badge)return;
    badge.hidden=!value;
    if(!value)return;
    badge.dataset.state=value.state;
    const seconds=value.seconds;
    badge.querySelector('.session-countdown').textContent=value.state==='unlimited'?'∞':String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
    const status=badge.querySelector('.session-state');
    const label=t({active:'生效中',unlimited:'不限时',expired:'已过期',checking:'确认中'}[value.state]);
    if(status.textContent!==label)status.textContent=label;
  }
  document.addEventListener('murmwick:languagechanged',()=>displayCountdown(countdown));
  const manager=create({onCountdown:displayCountdown,owner:()=>accountEmail,revision:()=>accountIdentityRevision,visible:()=>!document.hidden,now:()=>performance.now(),requestActivity:activityRequest,requestStatus:statusRequest,onExpired:email=>{const voiceInterrupted=typeof expireRealtime==='function'&&expireRealtime();requestReauthentication(email,voiceInterrupted);},onRecovered:async email=>{
    if(reauthEmail!==email||!await restoreAccount()||accountEmail!==email)return false;
    cloudFailed=false;await saveCloudChats();reauthEmail='';if($('accountDialog').open)$('accountDialog').close();showError('');notice('登录成功');return true;
  }});
  const actions=document.getElementById('workspaceActions');
  // Pointer events include touch. A second touchstart can arrive after the
  // pointerdown handler has already dismissed the menu.
  const pressEvents=typeof PointerEvent==='undefined'?['touchstart','mousedown']:['pointerdown'];
  for(const name of [...pressEvents,'keydown','wheel']){
    document.addEventListener(name,event=>{
      const target=event.target?.closest?event.target:event.target?.parentElement;
      if(target?.closest('#accountLogout, #accountSessionBadge'))return;
      // Reading status and opening/closing the menu leave the deadline alone.
      // Its buttons and layout selector still represent real actions.
      if(target?.closest('#workspaceActions')&&!target.closest('button, select'))return;
      if(actions?.open){
        if(name==='keydown'&&event.key==='Escape')return;
        // Capture precedes workspace-ui's outside-press dismissal.
        if(pressEvents.includes(name)&&!target?.closest('a[href], button, input, textarea, select, label, summary, [contenteditable="true"], [role="button"], [role="link"]'))return;
      }
      manager.activity(event.isTrusted);
    },{capture:true,passive:true});
  }
  document.addEventListener('visibilitychange',manager.onVisibility);
  document.addEventListener('DOMContentLoaded',()=>manager.sync(),{once:true});
  let channel=null;try{if(typeof BroadcastChannel!=='undefined'){channel=new BroadcastChannel('murmwick.account-session');channel.onmessage=event=>{if(event.data?.type==='changed')manager.check();};}}catch{}
  function changed(){try{channel?.postMessage({type:'changed'});}catch{}}
  return {...manager,notice,changed,create};
})();
if(typeof module!=='undefined')module.exports=StarSessionIdle;

// The list contains opaque management IDs, never cookies or login operation IDs.
if(typeof document!=='undefined')(()=>{
  const panel=document.getElementById('loginSettings');
  if(!panel?.addEventListener)return;
  const duration=document.getElementById('loginDuration'),refresh=document.getElementById('refreshLogins');
  const status=document.getElementById('loginStatus'),list=document.getElementById('loginList');
  const recent=document.getElementById('recentLogins'),history=document.getElementById('loginHistory');
  let serial=0,data=null;
  function date(ms){
    return new Date(ms).toLocaleString(document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'});
  }
  function row(item,ended=false){
    const row=document.createElement('div'),info=document.createElement('div'),title=document.createElement('strong');
    row.className='login-row';
    const current=item.id===data.current;
    title.textContent=(item.device||t('已信任的浏览器'))+(current?' · '+t('当前设备'):'');
    info.append(title);
    const detail=document.createElement('small');
    if(item.started){detail.textContent=t('登录于 {0}',date(item.started));info.append(detail);}
    const mode=document.createElement('small');
    mode.textContent=ended?t('结束于 {0}',date(item.ended)):t(item.unlimited?'不限时':'闲置 10 分钟后退出');
    info.append(mode);
    row.append(info);
    if(!ended){
      const activity=document.createElement('small'),button=document.createElement('button');
      activity.textContent=t('最近活动 {0}',date(item.lastActivity));
      info.append(activity);
      button.type='button';
      button.textContent=t('退出登录');
      button.setAttribute('aria-label',t('退出 {0} 的登录',title.textContent));
      button.onclick=()=>{
        if(current){document.getElementById('accountLogout').click();return;}
        if(confirm(t('要退出 {0} 上的这次登录吗？',item.device)))load({action:'revokeSession',id:item.id});
      };
      row.append(button);
    }
    return row;
  }
  function render(){
    duration.value=data.unlimited?'unlimited':'timed';
    const sorted=[...data.sessions].sort((a,b)=>Number(b.id===data.current)-Number(a.id===data.current));
    list.replaceChildren(...sorted.map(item=>row(item)));
    history.replaceChildren(...data.recent.map(item=>row(item,true)));
    recent.hidden=!data.recent.length;
  }
  function reset(){
    serial++;data=null;refresh.disabled=false;status.textContent='';duration.disabled=true;duration.value='timed';
    list.replaceChildren();history.replaceChildren();recent.hidden=true;recent.open=false;
  }
  async function load(change=null){
    const token=++serial,epoch=accountIdentityRevision,owner=accountEmail;
    const current=()=>token===serial&&panel.open&&epoch===accountIdentityRevision&&owner===accountEmail;
    if(!owner||!current())return;
    const login=data?.current;
    duration.disabled=refresh.disabled=true;
    for(const button of list.querySelectorAll('button'))button.disabled=true;
    status.textContent=t(change?'正在保存更改…':'正在加载登录记录…');
    try{
      if(change){
        await accountRequest({...change,current:login});
        if(!current())return;
        StarSessionIdle.sync();StarSessionIdle.changed();
      }
      const response=await fetch('api/account?sessions=1',{cache:'no-store',credentials:'same-origin'});
      const value=await response.json();
      if(!current())return;
      if(!response.ok||!value.current||!value.sessions?.some(item=>item.id===value.current))
        throw Error(value.error||t('登录状态已结束，请重新登录原账户。'));
      data=value;
      render();
      status.textContent=change?t(change.action==='revokeSession'?'已退出该设备。':'已更新本次登录时长。'):'';
      duration.disabled=false;
    }catch(error){
      if(!current())return;
      if(data)duration.value=data.unlimited?'unlimited':'timed';
      status.textContent=errorText(error.message);
      StarSessionIdle.check();
    }finally{if(current())refresh.disabled=false;}
  }
  panel.addEventListener('toggle',()=>{if(panel.open)load();else reset();});
  refresh.onclick=()=>load();
  duration.onchange=()=>load({action:'sessionTimeout',unlimited:duration.value==='unlimited'});
  document.getElementById('accountSettings').addEventListener('close',()=>{panel.open=false;reset();});
  document.addEventListener('murmwick:account-changed',()=>{panel.open=false;reset();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&panel.open&&!refresh.disabled)load();});
  document.addEventListener('murmwick:languagechanged',()=>{if(data&&panel.open&&!duration.disabled)render();});
})();
