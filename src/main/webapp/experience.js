'use strict';
let historySaveTimer,historySaveFailed=false,experienceReady=false;
let showCheckStep=false,wizardGeneration=0,wizardChecking=false,wizardVerified=false,wizardBlocked=false,wizardController;
const verifiedKeys=new Map();
function persistHistory(){
  clearTimeout(historySaveTimer);if(!experienceReady)return;
  if(current)current.draft=$('prompt').value;
  if(accountEmail){
    const owner=accountEmail,revision=accountIdentityRevision,chat=current;
    const active=()=>accountEmail===owner&&accountIdentityRevision===revision&&current===chat;
    const pending=t('聊天暂未同步，内容仍保留在当前页面。');
    saveCloudChats().then(()=>{if(active()&&$('error').textContent===pending)showError('');}).catch(error=>{
      if(!active()||error.status===401)return;
      if(isChatSaveBusy(error)){
        if($('error').hidden)showError(pending);
      }else if(!chat?.messages.some(message=>message.providerSavePending)){
        showError(error.message||t('云端保存失败。刷新前请导出此对话。'));
      }
    });
    return;
  }
  try{const saved=StarStore.saveHistory(chats,current?.id);if(!saved&&!historySaveFailed)showError(t('无法保存临时会话，请检查浏览器存储空间。'));historySaveFailed=!saved;}catch(error){historySaveFailed=true;showError(error.message||t('无法保存临时会话，请检查浏览器存储空间。'));}
}
function scheduleHistorySave(){
  if(!experienceReady||busy||realtimeActive)return;
  clearTimeout(historySaveTimer);historySaveTimer=setTimeout(persistHistory,400);
}
async function persistProviderHistory(expectedEmail,chatId){
  clearTimeout(historySaveTimer);
  if(String(accountEmail||'')!==String(expectedEmail||''))throw new Error('The account changed. The original request identity is retained.');
  if(!chats.some(chat=>chat.id===chatId))throw new Error('The original conversation is unavailable. Keep its request identity.');
  if(expectedEmail)await saveCloudChatsConfirmed(expectedEmail,chatId);
  else{
    if(!StarStore.saveHistory(chats,current?.id))throw new Error('Conversation storage is full. The provider request will not be sent or retired.');
    await StarStore.flushConfirmed();
  }
  if(String(accountEmail||'')!==String(expectedEmail||''))throw new Error('The account changed before conversation storage was confirmed.');
}
function refreshConnectionSummary(){
  if(!catalog)return;const p=providers.find(p=>p.id===$('provider').value);
  $('connectProvider').textContent=$('apiKey').value.trim()?t('管理连接'):t('连接服务');
  $('connectionState').textContent=verifiedKeys.get(p?.id)===$('apiKey').value.trim()&&$('apiKey').value.trim()?t('密钥已验证'):$('apiKey').value.trim()?t('已填写'):t('待配置');
  $('connectProvider').disabled=busy||realtimeActive||!ready;
}
function setupProvider(){return providers.find(p=>p.id==='openai');}
function setupModel(){const p=setupProvider(),current=configuredModel();if(current?.provider===p.id)return current;const models=directionModels('general').filter(m=>m.provider===p.id);const chosen=preferredModelId(p.id,'general',models,directionSettings.get(`${p.id}|general`)||settings.get(p.id));return models.find(m=>m.id===chosen);}
function refreshSetup(){
  if(!catalog)return;
  $('setupKeyStep').hidden=showCheckStep;$('setupCheckStep').hidden=!showCheckStep;
  $('setupBack').hidden=!showCheckStep;$('setupNext').hidden=showCheckStep;$('finishSetup').hidden=!showCheckStep;
  $('finishSetup').disabled=wizardChecking||wizardBlocked;$('setupBack').disabled=wizardChecking;$('checkConnection').disabled=wizardChecking;
  $('finishSetup').textContent=wizardVerified?t('开始聊天'):t('暂不验证，继续使用');
  $('setupKeyLink').href=setupProvider().keyUrl;
}
function setupError(message){$('setupError').hidden=!message;$('setupError').textContent=errorText(message);}
function openSetup(){
  if(!ready||busy||realtimeActive||publicInsecure)return;
  showCheckStep=false;wizardVerified=false;wizardBlocked=false;setupError('');
  const key=keys.get(setupProvider().id)||'';
  $('setupKey').value=key;$('setupKey').type='password';$('setupToggleKey').textContent=t('显示');
  $('setupToggleKey').setAttribute('aria-label',t('显示 API Key'));
  $('setupKeyLabel').textContent=key?t('当前 API 密钥'):t('API 密钥');
  $('skipSetup').textContent=key?t('关闭窗口'):t('稍后设置');
  $('setupTitle').textContent=key||StarStore.preference('setupDone',false)?t('管理连接'):t('连接你的第一个模型');
  refreshSetup();
  if(!$('setupDialog').open)$('setupDialog').showModal();
  $('setupKey').focus();
}
async function checkConnection(){
  if(wizardChecking)return;wizardVerified=false;wizardBlocked=false;wizardChecking=true;
  const generation=++wizardGeneration,p=setupProvider(),key=$('setupKey').value.trim();
  const controller=wizardController=new AbortController();const timeout=setTimeout(()=>controller.abort(),25000);
  $('setupCheckStatus').textContent=t('正在检查官方 API…');refreshSetup();
  try{
    const {response,operationId}=await StarProviderOperations.request('check',{provider:p.id,apiKey:key,expectedEmail:accountEmail},{signal:controller.signal,readOnly:true});
    let result;
    try{
      result=await response.json();StarProviderOperations.observe(operationId,result);
      StarProviderOperations.acknowledge(operationId);
    }catch(error){StarProviderOperations.markUnknown(operationId);throw error;}
    if(generation!==wizardGeneration)return;
    if(!response.ok){if(verifiedKeys.get(p.id)===key)verifiedKeys.delete(p.id);wizardBlocked=response.status===400||result.reason==='credentials';throw new Error(result.error||t('连接检查失败，请重试。'));}
    wizardVerified=result.status==='verified';
    $('setupCheckStatus').textContent=wizardVerified?t('密钥已验证'):t('暂时无法验证密钥。');
  }catch(e){if(generation===wizardGeneration)$('setupCheckStatus').textContent=e.name==='AbortError'?t('连接检查超时。可以稍后重试，或暂不验证继续使用。'):errorText(e.message);}
  finally{clearTimeout(timeout);if(generation===wizardGeneration){wizardChecking=false;refreshSetup();}}
}
$('connectProvider').onclick=openSetup;
$('closeSetup').onclick=()=>$('setupDialog').close();
$('skipSetup').onclick=()=>$('setupDialog').close();
$('setupDialog').addEventListener('close',()=>{wizardGeneration++;wizardController?.abort();wizardChecking=false;$('setupKey').value='';StarStore.write('setupDone',true);});
$('setupKey').oninput=()=>{$('setupKeyLabel').textContent=t('API 密钥');wizardVerified=false;wizardBlocked=false;setupError('');};
$('setupToggleKey').onclick=()=>{const show=$('setupKey').type==='password';$('setupKey').type=show?'text':'password';$('setupToggleKey').textContent=show?t('隐藏'):t('显示');$('setupToggleKey').setAttribute('aria-label',show?t('隐藏 API Key'):t('显示 API Key'));};
$('setupNext').onclick=()=>{
  if(!/^[\x21-\x7e]{1,4096}$/.test($('setupKey').value.trim())){setupError(t('请粘贴完整的有效 API Key。'));return;}
  setupError('');showCheckStep=true;checkConnection();
};
$('setupBack').onclick=()=>{showCheckStep=false;setupError('');refreshSetup();$('setupKey').focus();};
$('checkConnection').onclick=checkConnection;
$('finishSetup').onclick=()=>{
  if(wizardChecking||wizardBlocked)return;const p=setupProvider(),m=setupModel(),key=$('setupKey').value.trim();
  keys.set(p.id,key);if(!StarStore.saveKeys(keys))showError(t('无法保存临时会话，请检查浏览器存储空间。'));if(wizardVerified)verifiedKeys.set(p.id,key);
  $('provider').value=p.id;selectProvider(m?.id);
  $('connectionSettings').open=false;StarStore.write('settingsOpen',false);$('setupDialog').close();refreshConnectionSummary();$('prompt').focus({preventScroll:true});
};
$('connectionSettings').addEventListener('toggle',()=>{if(experienceReady)StarStore.write('settingsOpen',$('connectionSettings').open);});
$('prompt').addEventListener('input',scheduleHistorySave);
$('inputFile').addEventListener('change',async()=>{
  renderChatAttachments();
  const files=[...$('inputFile').files];if(!files.length){StarStore.savePending(null);return;}
  if($('task').value==='chat'){
    try{validateChatFiles(files);}
    catch(error){StarStore.savePending(null);showError(error.message);return;}
    showError('');
    // Account attachments belong to the account, not the guest tab's draft.
    if(accountEmail)return;
    // Guest storage is bounded. Larger originals remain in the live draft.
    if(files.reduce((n,f)=>n+f.size,0)>4*1024*1024){StarStore.savePending(null);return;}
  }
  try{if(files.reduce((n,f)=>n+f.size,0)>4*1024*1024)throw new Error(t('本次上传的附件合计最多 4 MB。'));const saved=await Promise.all(files.map(async f=>({name:f.name,type:f.type,pasteOffset:StarAttachments.pasteOffset(f),data:await readFileData(f)})));const currentFiles=[...$('inputFile').files];if(currentFiles.length!==files.length||currentFiles.some((file,i)=>file!==files[i]))return;if(!StarStore.savePending(saved)){StarStore.savePending(null);showError(t('无法保存临时会话，请检查浏览器存储空间。'));}}catch(e){showError(e.message);}
});
function restorePendingFile(){
  if(accountEmail)return;
  const saved=StarStore.loadPending();if(!saved.length)return;
  try{const transfer=new DataTransfer();for(const item of saved){const [meta,body]=item.data.split(',');const raw=atob(body),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));const file=new File([bytes],item.name,{type:item.type||meta.slice(5).split(';')[0]});StarAttachments.restorePaste(file,item.pasteOffset,bytes);transfer.items.add(file);}$('inputFile').files=transfer.files;renderChatAttachments();}catch{showError(t('无法恢复临时附件，请重新选择文件。'));}
}
document.addEventListener('murmwick:account-changed',()=>{
  $('inputFile').value='';
  renderChatAttachments();
  if($('liveFileDialog').open)$('liveFileDialog').close();
});
window.addEventListener('beforeunload',event=>{if(!accountEmail){persistHistory();if(StarStore.unloadNeedsWait()){event.preventDefault();event.returnValue='';}}});
window.addEventListener('pagehide',()=>{persistHistory();StarStore.flushOnPagehide();});
window.addEventListener('murmwick:guest-storage-error',()=>showError(t('临时会话保存失败，请检查网络后重试。')));
window.addEventListener('online',()=>StarStore.flush());
document.addEventListener('visibilitychange',()=>{if(document.hidden)persistHistory();});
function startExperience(){
  if(experienceReady||!ready)return;
  $('connectionSettings').open=StarStore.preference('settingsOpen',false)===true;
  experienceReady=true;restorePendingFile();refreshConnectionSummary();
  // Keep the homepage and sign-in entry accessible to first-time visitors.
}
document.addEventListener('murmwick:ready',startExperience);
document.addEventListener('murmwick:modelchanged',refreshConnectionSummary);
document.addEventListener('murmwick:languagechanged',()=>{
  if(!ready)return;
  catalog=localizedCatalog(rawCatalog);providers=catalog.providers;
  // Localize catalog labels without replacing controls containing user input.
  for(const option of $('provider').options)option.textContent=providers.find(p=>p.id===option.value)?.name||option.textContent;
  for(const option of $('effort').options)option.textContent=activeChatMode()?catalog.chatModes[option.value].label:option.value==='default'?t('平台默认'):(uiText(effortNames[option.value])||option.value);
  refreshReasoningControl();
  setupLibrary();
  updateConnection();refreshCurrentApi();
  // Translate labels in place: files, keys, prompts and unsent settings remain untouched.
  translateInterface();refreshConnectionSummary();historySignature='';render();
  if($('modelLibrary').open)renderLibrary();if($('detailDialog').open)showDetails(catalog.models.find(m=>m.uid===detailModel.uid));
  if($('setupDialog').open)refreshSetup();
});
if(ready)startExperience();
