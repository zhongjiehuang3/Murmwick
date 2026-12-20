'use strict';
const StarPersonalization=(()=>{
 const controls={
  webSearch:'personalizationWebSearch',
  librarySearch:'personalizationLibrarySearch'
 };
 const enabled=id=>$(id).checked;
 const normalize=text=>text.normalize('NFKC').toLowerCase();
 const termsToIgnore=new Set('what which when where how why who can could would should does about please help show tell give find look search library file text summarize summary explain review list and the for are with from this that have into want some information was were did you your had remember earlier again before just 资料 料库 文件 搜索 请问 回答 概括 要点 主要 问题 什么 如何 帮我 分析 总结 刚才 刚刚 之前 记得 我的 还是 能不 不能 是什'.split(' '));
 const isCurrent=(owner,revision)=>owner&&owner===accountEmail&&revision===accountIdentityRevision;
 const maxTextBytes=128*1024;


 async function listTextFiles(owner,revision){
  const result=await sendWorkspaceRequest({action:'listFiles',view:'all',pageSize:40},owner,revision,true);
  return (result.files||[]).filter(file=>file.trashed===false&&file.mime==='text/plain'&&
   typeof file.name==='string'&&typeof file.id==='string'&&file.size>0&&file.size<=maxTextBytes);
 }
 function searchTerms(query){
  const words=new Set();
  for(const match of query.matchAll(/\p{Script=Han}+|[\p{L}\p{N}]+/gu)){
   const part=match[0];
   if(/^\p{Script=Han}/u.test(part)){
    for(let i=0;i<part.length-1&&words.size<18;i++){
     const pair=part.slice(i,i+2);
     if(!termsToIgnore.has(pair))words.add(pair);
    }
   }else if(part.length>=3&&!termsToIgnore.has(part))words.add(part);
   if(words.size>=18)break;
  }
  return [...words];
 }
 async function libraryExcerpts(question,owner,revision,inConversation){
  let expired=false;
  const active=()=>!expired&&isCurrent(owner,revision)&&inConversation()&&enabled('librarySearch');
  if(!active())return [];
  const query=normalize(question.slice(0,1200)),terms=searchTerms(query);
  if(!terms.length)return [];
  let timeout;
  const deadline=new Promise(resolve=>{timeout=setTimeout(()=>{expired=true;resolve([]);},2400);});
  const search=async()=>{
   const files=await listTextFiles(owner,revision);
   const ranked=files.map(file=>{
    const name=normalize(file.name);const stem=name.replace(/\.[a-z0-9]{1,6}$/i,'');
    const named=query.includes(name)||(stem.length>=4&&query.includes(stem));
    return {file,named,score:(named?50:0)+terms.filter(term=>name.includes(term)).length};
   }).sort((left,right)=>right.score-left.score).slice(0,3);
   const excerpts=[];
   for(const {file,named,score} of ranked){
    if(!active())return [];
    if(excerpts.length>=2)break;
    let content;
    try{
     const result=await sendWorkspaceRequest({action:'readFile',id:file.id},owner,revision,true);
     if(!active())return [];
     if(result.mime!=='text/plain'||typeof result.data!=='string'||result.data.length>Math.ceil(maxTextBytes/3)*4)continue;
     content=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(result.data),char=>char.charCodeAt(0)));
    }catch{continue;}
    if(!content.trim())continue;
    const normalized=normalize(content);
    const matching=terms.filter(term=>normalized.includes(term));
    if(!named&&matching.length<Math.min(2,terms.length)&&!(score&&matching.length))continue;
    const lower=content.toLowerCase();
    const match=matching.map(term=>lower.indexOf(term));
    const position=match.filter(index=>index>=0).sort((a,b)=>a-b)[0]??0;
    const start=named?0:Math.max(0,position-140);
    excerpts.push({file:file.name,excerpt:content.slice(start,start+850).trim()});
   }
   return active()?excerpts:[];
  };
  try{return await Promise.race([search().catch(()=>[]),deadline]);}
  finally{clearTimeout(timeout);}
 }

 // Select quotes, never an invented summary. A camera flag is provenance for
 // spoken text only. No image, file, token or unfinished answer enters a quote.
 const recallCue=/之前|刚才|刚刚|还记|记得|回忆|前面|上次|看到|看过|给你看|当时|说过|提过|多少个|几个|我的.{1,12}是|\b(remember|recall|earlier|before|showed|saw|was|were|did i|have i|how many|mentioned|again)\b/iu;
 const quantity=/\p{N}|[零〇两一二三四五六七八九十百]+(?:个|只|份|件|颗|张|条|本|把|杯|碗|台|盒|对|块|点|克|斤|袋|瓶|枚)|\b(one|two|three|four|five|six|seven|eight|nine|ten|dozen)\b/iu;
 const correction=/其实|说错|纠正|不是.+是|应该是|数错|更正|\b(actually|correction|i meant|i said|instead|rather)\b/iu;
 function quotedText(m){
  if(!['user','assistant'].includes(m?.role)||typeof m.content!=='string'||m.startedAt!=null||
     m.incomplete||m.stopped||m.outputLimited||m.providerSavePending||m.transcriptPending||m.mapTranscriptPending||
     m.realtimeReplyPending||m.artifact||m.attachments?.length||m.fileIds?.length||m.media?.length||
     m.mediaRefs?.length||m.image||m.images?.length||m.jobId||m.content.includes(';base64,'))return '';
  return m.content.trim();
 }
 function recall(messages,question,{before=messages.length,from=0,cameraOnly=false,rejoining=false}={}){
  const query=normalize(question.slice(-1200)),terms=searchTerms(query);
  const followUp=cameraOnly||rejoining||recallCue.test(query);
  if(!terms.length&&!followUp)return [];
  const ranked=[];
  for(let i=before-1;i>=from;i--){
   const m=messages[i],camera=m.liveCamera===true;
   if(cameraOnly&&!camera)continue;
   const text=quotedText(m).slice(0,2400);
   if(!text)continue;
   const value=normalize(text);
   const hits=terms.filter(term=>value.includes(term));
   const corrected=m.role==='user'&&correction.test(text);
   const measured=quantity.test(text);
   // Old calls predate the camera marker. Retain concrete spoken descriptions
   // even when the follow-up is in a different language.
   const described=m.role==='assistant'&&measured&&m.model?.startsWith('gpt-live-');
   if(!hits.length&&!(followUp&&(camera||corrected||described)))continue;
   if(rejoining&&!camera&&!corrected&&!described)continue;
   if(!followUp&&(before-i<5||hits.length<Math.min(2,terms.length)))continue;
   const score=hits.length*6+(camera?9:0)+(measured?5:0)+(corrected?12:0)+
    (m.role==='assistant'?2:0)-(/[?？]$/.test(text)?4:0);
   const pos=hits.length?value.indexOf(hits[0]):text.search(quantity);
   let start=Math.max(0,pos-65);
   if(start>0&&/[\udc00-\udfff]/.test(text[start]))start--;
   ranked.push({i,score,role:m.role,content:text.slice(start,start+700).replace(/[\ud800-\udbff]$/,'').trim()});
  }
  const selected=[],seen=new Set();
  for(const item of ranked.sort((a,b)=>b.score-a.score||b.i-a.i)){
   if(!item.content||seen.has(item.content))continue;
   seen.add(item.content);selected.push(item);
   if(selected.length===3)break;
  }
  return selected.sort((a,b)=>a.i-b.i).map(({role,content})=>({role,content}));
 }

 function liveContext(chat,owner,revision,active,send,library){
  let sharing=false,start=0,timer,version=0,closed=false,lastCamera='',pendingCamera=false;
  const valid=()=>!closed&&active()&&owner===accountEmail&&revision===accountIdentityRevision;
  function publish(scope,entries){
   if(!entries.length||!valid())return;
   try{send({type:'murmwick.context',scope,entries});}catch{/* Media can close during a lookup. */}
  }
  function reportCamera(){
   const entries=recall(chat.messages,'',{from:start,cameraOnly:true});
   const serialized=JSON.stringify(entries);
   if(serialized!==lastCamera){publish('camera',entries);lastCamera=serialized;}
   pendingCamera=false;
  }
  function camera(on){
   if(!valid())return;
   sharing=on;
   if(on){start=chat.messages.length;lastCamera='';}
   else reportCamera();
  }
  function transcript(message){
   if(!valid())return;
   if(sharing||message.role==='assistant'&&message.liveInput?.liveCamera){
    message.liveCamera=true;
    if(!sharing)pendingCamera=true;
   }
   if(message.role!=='user')return;
   const token=++version;
   clearTimeout(timer);
   const current=()=>token===version&&valid();
   // Coalesce microphone fragments. A new phrase, tab change or hangup
   // invalidates any outstanding library work before it can send results.
   timer=setTimeout(async()=>{
    if(!current())return;
    const before=chat.messages.indexOf(message),question=message.content.trim();
    if(before<0||!question)return;
    if(pendingCamera)reportCamera();
    publish('history',recall(chat.messages,question,{before}));
    if(!library||!owner||!enabled('librarySearch'))return;
    const excerpts=await libraryExcerpts(question,owner,revision,current);
    if(current()&&enabled('librarySearch'))publish('library',excerpts);
   },/[?？。!！.]$/.test(message.content.trimEnd())?40:260);
  }
  return {camera,transcript,close(){closed=true;version++;clearTimeout(timer);}};
 }

 for(const [id,preference] of Object.entries(controls)){
  const control=$(id);
  const fallback=id==='webSearch'?StarStore.preference('webSearch',true)!==false:true;
  control.checked=StarStore.preference(preference,fallback)!==false;
  control.addEventListener('change',()=>{
   $('personalizationStatus').textContent=StarStore.write(preference,control.checked)?'':t('无法保存设置，请检查浏览器存储空间。');

  });
 }
 document.addEventListener('murmwick:personalization-opening',refreshSearchControls);
 return {libraryExcerpts,recall,liveContext};
})();
