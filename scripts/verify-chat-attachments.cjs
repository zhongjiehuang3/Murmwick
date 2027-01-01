'use strict';
// Offline browser check. No provider calls, real credentials, or remote files.
const {chromium}=require('playwright');
const path=require('node:path'),assert=require('node:assert/strict');
const web=path.resolve(__dirname,'../src/main/webapp'),catalog=require('../src/main/resources/catalog.json');
const origin='http://127.0.0.1:34132';
async function checkTrackpad(page,viewer,checkCurrent){
 const stage=viewer.locator('.photo-stage'),img=stage.locator('img'),reset=viewer.locator('.photo-reset');
 const rest=()=>page.waitForTimeout(260); // Separate two deliberate swipes.
 const wheel=async(...samples)=>{
  const canceled=await stage.evaluate((el,samples)=>{
   const rect=el.getBoundingClientRect();
   return samples.map(([deltaX,deltaY,ctrlKey=false])=>{
    const target=el.querySelector('img')||el;
    return !target.dispatchEvent(new WheelEvent('wheel',{deltaX,deltaY,ctrlKey,bubbles:true,cancelable:true,
     clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2}));
   });
  },samples);
  assert.ok(canceled.every(Boolean),'The viewer must consume the whole scroll gesture');
 };
 await reset.click();
 await rest();
 const frame=await stage.boundingBox();
 await page.mouse.move(frame.x+frame.width/2,frame.y+frame.height/2);
 await page.mouse.wheel(80,-3);
 await page.waitForFunction(()=>document.querySelector('.photo-count').textContent==='4 / 20');
 await checkCurrent(3);
 await rest();
 // Several small deltas cross the threshold once. Momentum after replacing
 // the image must neither advance again nor zoom the new photo.
 await wheel([-14,1],[-20,-2],[-21,2],[-84,-2],[-70,0],[0,-120]);
 await checkCurrent(2);
 assert.equal(await reset.textContent(),'100%');
 await rest();
 await wheel([12,-24],[30,-24],[13,-18]); // Mostly vertical.
 await checkCurrent(2);
 assert.equal(await reset.textContent(),'100%');
 await rest();
 await wheel([0,-100*Math.log(4),true]);
 const original=await img.boundingBox();
 await wheel([25,12],[-4,-19],[0,-17]);
 const moved=await img.boundingBox();
 assert.ok(Math.abs(moved.x-original.x+21)<1&&Math.abs(moved.y-original.y-24)<1);
 await rest();
 await wheel([0,17]);
 assert.ok(Math.abs((await img.boundingBox()).y-moved.y+17)<1);
 await wheel([2000,2000],[2000,0]);
 const edge=await img.boundingBox();
 assert.ok(Math.abs(edge.x+edge.width-frame.x-frame.width)<1);
 assert.ok(Math.abs(edge.y+edge.height-frame.y-frame.height)<1);
 await rest();
 await wheel([110,0],[90,0]);
 await checkCurrent(2);
 assert.deepEqual(await img.boundingBox(),edge);
 assert.equal(await reset.textContent(),'400%');
 // Keep the reset and both parts of the same gesture in one browser task.
 await stage.evaluate(el=>{
  const pan=()=>el.dispatchEvent(new WheelEvent('wheel',{deltaX:80,bubbles:true,cancelable:true}));
  pan();
  el.closest('dialog').querySelector('.photo-reset').click();
  pan();
 });
 await checkCurrent(2);
 assert.equal(await reset.textContent(),'100%');
 await rest();
 await reset.focus();
 await wheel([65,0]);
 await checkCurrent(3);
 assert.ok(await viewer.evaluate(el=>el.contains(document.activeElement)));
 await page.keyboard.press('ArrowLeft');
 await checkCurrent(2);
 await viewer.locator('.photo-plus').click();
}
async function checkPhotoZoom(page,viewer,screenshot,name){
 const stage=viewer.locator('.photo-stage'),img=stage.locator('img'),reset=viewer.locator('.photo-reset');
 const percent=async value=>assert.equal(await reset.textContent(),value+'%');
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1,'Expected '+a+' to be close to '+b);
 await page.waitForFunction(()=>document.querySelector('.photo-reset')?.disabled===false);
 const base=await img.boundingBox(),frame=await stage.boundingBox();
 const cx=Math.round(base.x+base.width/2),cy=Math.round(base.y+base.height/2);
 const viewport=()=>page.evaluate(()=>[visualViewport.scale,scrollX,scrollY]);
 const before=await viewport();
 await percent(100);
 await page.mouse.move(cx,cy);
 await page.mouse.wheel(0,-120);
 await page.waitForFunction(()=>parseInt(document.querySelector('.photo-reset').textContent)>100);
 assert.ok((await img.boundingBox()).width>base.width);
 await page.mouse.wheel(0,600);
 await page.waitForFunction(()=>document.querySelector('.photo-reset').textContent==='100%');
 assert.ok(await viewer.locator('.photo-minus').isDisabled());

 // Chromium trackpad pinch. The point at the cursor should stay put.
 const pinch=async factor=>stage.evaluate((el,[factor,clientX,clientY])=>
  !el.dispatchEvent(new WheelEvent('wheel',{deltaY:-100*Math.log(factor),ctrlKey:true,
   clientX,clientY,bubbles:true,cancelable:true})),[factor,cx+15,cy+20]);
 assert.ok(await pinch(4));
 await percent(400);
 const enlarged=await img.boundingBox();
 near(enlarged.width,base.width*4);
 near(cx+15-enlarged.x,4*(cx+15-base.x));
 near(cy+20-enlarged.y,4*(cy+20-base.y));
 await page.mouse.down();
 await page.mouse.move(cx+43,cy-32,{steps:5});
 const moved=await img.boundingBox();
 near(moved.x,enlarged.x+43);near(moved.y,enlarged.y-32);
 await screenshot(name+'-zoom');
 await page.mouse.move(1,1,{steps:5});
 await page.mouse.up();
 const edge=await img.boundingBox();
 assert.ok(edge.x+edge.width>=frame.x+frame.width-1&&edge.y+edge.height>=frame.y+frame.height-1);
 assert.equal(await viewer.locator('.dragging').count(),0);
 assert.ok(await pinch(4));
 await percent(800);
 assert.ok(await viewer.locator('.photo-plus').isDisabled());
 await reset.click();
 assert.deepEqual(await img.boundingBox(),base);
 await viewer.locator('.photo-plus').click();await percent(125);
 await viewer.locator('.photo-minus').click();await percent(100);
 await page.mouse.dblclick(cx,cy);await percent(200);
 await page.mouse.down();await page.mouse.move(cx,1,{steps:4});await page.mouse.up();
 const bottom=await img.boundingBox();
 near(bottom.y+bottom.height,frame.y+frame.height);
 await page.mouse.dblclick(cx,cy);await percent(100);

 // Safari sends cumulative gesture scales. Two updates must not compound.
 const canceled=await stage.evaluate((el,[clientX,clientY])=>{
  const gesture=(type,scale)=>!el.dispatchEvent(Object.assign(new Event(type,{cancelable:true,bubbles:true}),
   {scale,clientX,clientY}));
  return [gesture('gesturestart',1),gesture('gesturechange',1.5),gesture('gesturechange',2),gesture('gestureend',2)];
 },[cx,cy]);
 assert.deepEqual(canceled,[true,true,true,true]);
 await percent(200);await reset.click();
 // Releasing one finger after a pinch and then dragging must not switch photos.
 await stage.evaluate((el,[x,y])=>{
  const point=(identifier,dx)=>new Touch({identifier,target:el,clientX:x+dx,clientY:y});
  const fire=(type,touches,changedTouches=touches)=>el.dispatchEvent(
   new TouchEvent(type,{touches,changedTouches,bubbles:true,cancelable:true}));
  fire('touchstart',[point(1,-30)]);
  fire('touchstart',[point(1,-30),point(2,30)]);
  fire('touchmove',[point(1,-60),point(2,60)]);
  fire('touchend',[point(1,-60)],[point(2,60)]);
  fire('touchmove',[point(1,50)]);
  fire('touchend',[],[point(1,50)]);
 },[cx,cy]);
 await percent(200);
 assert.equal(await viewer.locator('.photo-count').textContent(),'3 / 20');
 assert.deepEqual(await viewport(),before);
}
async function checkVideo(page,requests){
 // Real H.264 decoding, with a free MP4 box to exercise the >4 MiB path.
 // Three colours make a decoder stuck on the poster frame fail this test.
 await page.evaluate(async()=>{
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  canvas.width=640;canvas.height=360;
  const stream=canvas.captureStream(20),parts=[];
  const recorder=new MediaRecorder(stream,{mimeType:'video/mp4;codecs=avc1.42001E',videoKeyFrameIntervalDuration:400});
  recorder.ondataavailable=e=>parts.push(e.data);
  const end=new Promise(resolve=>recorder.onstop=resolve);
  recorder.start();
  for(const colour of ['red','lime','blue']){
   for(let i=0;i<7;i++){
    ctx.fillStyle=colour;ctx.fillRect(0,0,640,360);
    ctx.fillStyle='white';ctx.fillText(String(i),20,40);
    await new Promise(resolve=>setTimeout(resolve,100));
   }
  }
  recorder.stop();await end;stream.getTracks().forEach(t=>t.stop());
  const clip=new Blob(parts),padding=new Uint8Array(11_300_000-clip.size);
  new DataView(padding.buffer).setUint32(0,padding.length);
  padding.set(new TextEncoder().encode('free'),4);
  window.clip=new File([clip,padding],'视频.MP4',{type:'video/mp4'});
  StarAttachments.append([window.clip]);
 });
 const prompt=page.locator('#prompt');
 await prompt.fill('讲的什么');
 assert.match(await page.locator('.attachment-hint').textContent(),/without audio/);
 assert.equal(requests.length,0);
 // Stop while waiting for metadata. The original draft must survive and the
 // temporary URL must be revoked, even though no request was dispatched.
 const stopped=await page.evaluate(async()=>{
  const create=URL.createObjectURL,revoke=URL.revokeObjectURL;
  let url,released=false;
  URL.createObjectURL=blob=>{url=create(blob);queueMicrotask(stopTextReply);return url;};
  URL.revokeObjectURL=value=>{if(value===url)released=true;revoke(value);};
  try{
   $('chatForm').requestSubmit();
   while(busy)await new Promise(resolve=>setTimeout(resolve,20));
   return [released,$('inputFile').files[0]===clip,$('prompt').value];
  }finally{URL.createObjectURL=create;URL.revokeObjectURL=revoke;}
 });
 assert.deepEqual(stopped,[true,true,'讲的什么']);
 assert.equal(requests.length,0);
 const send=async()=>{
  const dispatched=page.waitForRequest(request=>request.url()===origin+'/api/run');
  await page.locator('#send').click();await dispatched;
  await page.waitForFunction(()=>!busy);
  return requests.at(-1).messages.at(-1);
 };
 const turn=await send(),[info]=JSON.parse(turn.content.split('in selection order): ')[1]);
 assert.equal(info.size,11_300_000);assert.equal(info.firstImage,1);assert.equal(info.audio,false);
 assert.equal(info.timesSeconds.length,turn.images.length);
 assert.ok(turn.images.length>=3&&turn.images.length<=12);
 assert.ok(info.timesSeconds.every((t,i,a)=>t>0&&t<info.durationSeconds&&(!i||t>a[i-1])));
 assert.ok(turn.images.every(url=>url.startsWith('data:image/jpeg;base64,')));
 assert.ok(!turn.document&&!turn.documents&&!JSON.stringify(requests[0]).includes('data:video/'));
 const colours=await page.evaluate(async images=>{
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const indices=[];
  for(const src of images){
   const img=new Image();img.src=src;await img.decode();
   ctx.drawImage(img,0,0);
   const rgb=Array.from(ctx.getImageData(90,90,1,1).data).slice(0,3);
   indices.push(rgb.indexOf(Math.max(...rgb)));
  }
  return [...new Set(indices)];
 },turn.images);
 assert.deepEqual(colours,[0,1,2]);
 assert.equal(await page.locator('.message.user .sent-photo,.message.user .reply-warning').count(),0);
 assert.equal(await page.locator('.message.user .chat-file strong').textContent(),'视频.MP4');
 assert.equal(await page.evaluate(()=>current.messages[0].localFiles[0]===clip),true);
 await prompt.fill('再简短些');await send();
 assert.ok(requests.at(-1).messages.every(m=>!m.images&&!m.image&&!m.content.includes('timesSeconds')));
 // Library originals have an opaque MIME type. Two same-name videos share
 // the last three image slots, and a large subtitle file takes the rest.
 const mixed=await page.evaluate(async()=>{
  const video=new File([clip],clip.name,{type:'application/octet-stream'});
  const photo=new File([await new Promise(r=>document.createElement('canvas').toBlob(r))],'still.png',{type:'image/png'});
  const text=new File(['x'.repeat(4*1024*1024)],'dialogue.vtt');
  const files=[video,...Array(17).fill(photo),text,video];
  // Simulate a decoder exposing the first video's embedded text track.
  const create=document.createElement;
  document.createElement=function(name,...args){
   const el=create.call(this,name,...args);
   if(name==='video'){
    document.createElement=create;
    el.addEventListener('loadedmetadata',()=>{
     const track=el.addTextTrack('subtitles','中文','zh');
     track.addCue(new VTTCue(0,30,'这是字幕'));
    },{once:true});
   }
   return el;
  };
  const copies=await StarAttachments.modelCopies(files);
  const {frames,manifest}=StarAttachments.describe(files,copies,17);
  const bytes=[...frames,...copies.filter(x=>typeof x==='string')].reduce((n,x)=>n+atob(x.split(',')[1]).length,0);
  const [broken,valid]=await StarAttachments.modelCopies([new File(['bad'],'bad.mp4'),photo]);
  return {counts:[copies[0].frames.length,copies.at(-1).frames.length],starts:[manifest[0].firstImage,manifest.at(-1).firstImage],
   size:bytes,text:manifest[18].content,captions:manifest[0].frameCaptions,broken:broken.frames.length,valid:valid.startsWith('data:image/png')};
 });
 assert.deepEqual(mixed.counts,[2,1]);assert.deepEqual(mixed.starts,[18,20]);
 assert.deepEqual(mixed.captions,['这是字幕','这是字幕']);
 assert.ok(mixed.size<=4*1024*1024);assert.equal(mixed.text,'excerpt');
 assert.equal(mixed.broken,0);assert.equal(mixed.valid,true);
 console.log('Passed 11.3 MB MP4 sampling, stop, original, timeline, follow-up, library MIME, mixed budget and corrupt video.');
}
async function check(browser,width,video=false){
 const page=await browser.newPage({viewport:{width,height:850},permissions:['clipboard-read','clipboard-write']});
 const errors=[],requests=[];
 let reply,restoredHistory;
 const responseGate=new Promise(resolve=>{reply=resolve;});
 page.on('pageerror',err=>errors.push(err.message));
 page.setDefaultTimeout(9000);
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.abort();
  if(!url.pathname.startsWith('/api/'))return route.fulfill({path:path.join(web,url.pathname==='/'?'index.html':url.pathname)});
  const input=JSON.parse(route.request().postData()||'{}');
  if(url.pathname==='/api/run'){requests.push(input);await responseGate;}
  const json={
   '/api/catalog':catalog,'/api/server':{serverId:1},'/api/cluster-health':{status:'ready'},'/api/account':{signedIn:false},
   '/api/guest-session':input.action==='get'?{keys:{openai:'local-fixture'},history:restoredHistory}:{state:'COMMITTED',action:input.action,transactionId:input.tx,operationId:crypto.randomUUID()},
   '/api/run':{operationState:'COMPLETED',operationId:input.operationId,durability:'single',text:'Test complete.'},
   '/api/provider-operation':{operationState:'COMPLETED',operationId:input.operationId,durability:'single'}
  }[url.pathname]||{};
  return route.fulfill({json,headers:{'X-Four-Project-Durability':'single'}});
 });
 try{
  await page.goto(origin);
  await page.locator('#necessaryCookies').click();
  const prompt=page.locator('#prompt'),list=page.locator('.attachment-chip'),remove=page.locator('.remove-attachment');
  await page.locator('#attachChatFile').waitFor();
  if(video){
   reply();await checkVideo(page,requests);assert.deepEqual(errors,[]);return;
  }
  await prompt.fill('left-right');
  const tiles=page.locator('.message.user .sent-photos .sent-photo'),viewer=page.locator('dialog.photo-viewer');
  const screenshot=async name=>{
   if(process.env.MURMWICK_SCREENSHOTS)await page.screenshot({path:path.join(process.env.MURMWICK_SCREENSHOTS,name+'-'+width+'.png')});
  };
  const checkPhoto=async(index,total=20,source=tiles)=>{
   const img=viewer.locator('.photo-stage img');
   await img.evaluate(el=>el.decode());
   assert.equal(await viewer.locator('.photo-count').textContent(),total>1?(index+1)+' / '+total:'');
   assert.ok(await img.getAttribute('src')===await source.nth(index).locator('img').getAttribute('src'),'Incorrect photo at index '+index);
  };
  const draft=page.locator('#chatAttachments .attachment-preview');
  // Both surfaces use the same viewer, including swipe, wraparound, focus
  // restoration, arrow keys, and selecting a picture from the strip.
  const browseGallery=async(source,name)=>{
   const checkCurrent=index=>checkPhoto(index,20,source);
   await source.nth(2).click();
   await checkCurrent(2);
   const prev=await viewer.locator('.photo-prev').boundingBox(),next=await viewer.locator('.photo-next').boundingBox();
   assert.ok(prev.x<width/4&&next.x>width*0.75&&prev.y===next.y);
   if(width<600){
    const stage=await viewer.locator('.photo-stage').boundingBox();
    assert.ok(prev.y>=stage.y+stage.height);
   }
   await screenshot(name);
   await checkPhotoZoom(page,viewer,screenshot,name);
   await checkTrackpad(page,viewer,checkCurrent);
   await viewer.locator('.photo-next').click();
   await checkCurrent(3);
   assert.equal(await viewer.locator('.photo-reset').textContent(),'100%');
   await page.keyboard.press('ArrowLeft');
   await checkCurrent(2);
   await viewer.locator('.photo-strip button').last().click();
   await checkCurrent(19);
   await page.keyboard.press('ArrowRight');
   await checkCurrent(0);
   await viewer.locator('.photo-prev').click();
   await checkCurrent(19);
   const swipe=async(dx,dy=0)=>viewer.locator('.photo-stage').evaluate((el,[dx,dy])=>{
    const touch=(x,y)=>new Touch({identifier:1,target:el,clientX:x,clientY:y});
    el.dispatchEvent(new TouchEvent('touchstart',{touches:[touch(160,220)],bubbles:true}));
    el.dispatchEvent(new TouchEvent('touchend',{changedTouches:[touch(160+dx,220+dy)],bubbles:true,cancelable:true}));
   },[dx,dy]);
   await swipe(-95);
   await checkCurrent(0);
   await swipe(80,134);
   await checkCurrent(0);
   await swipe(100);
   await checkCurrent(19);
   await page.keyboard.press('Escape');
   await viewer.waitFor({state:'detached'});
   assert.equal(await source.nth(2).evaluate(el=>el===document.activeElement),true);
  };
  async function paste(text){
   await prompt.focus();
   await page.evaluate(text=>navigator.clipboard.writeText(text),text);
   await page.keyboard.press(process.platform==='darwin'?'Meta+v':'Control+v');
  }
  await prompt.evaluate(el=>el.setSelectionRange(4,4));
  await paste('!');
  assert.equal(await prompt.inputValue(),'left!-right');
  for(const n of [5010,31000]){
   const text='x'.repeat(n)+'\n你好';
   await prompt.fill('left-right');
   await prompt.evaluate(el=>el.setSelectionRange(4,4));
   await paste(text);
   await page.locator('.expand-pasted-text').waitFor();
   assert.equal(await page.evaluate(()=>$('inputFile').files[0].text()),text);
   await page.locator('.expand-pasted-text').click();
   assert.equal(await prompt.inputValue(),'left'+text+'-right');
   assert.equal(await list.count(),0);
  }
  await prompt.fill('Describe these.');
  await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');
   canvas.width=480;canvas.height=320;
   const ctx=canvas.getContext('2d');ctx.fillStyle='#AF6C7C';ctx.fillRect(0,0,480,320);
   ctx.fillStyle='#FFE2A1';ctx.beginPath();ctx.arc(240,160,98,0,2*Math.PI);ctx.fill();
   window.testPhoto=await new Promise(resolve=>canvas.toBlob(resolve));
   await navigator.clipboard.write([new ClipboardItem({'image/png':testPhoto})]);
  });
  await prompt.focus();await page.keyboard.press(process.platform==='darwin'?'Meta+v':'Control+v');
  await page.waitForFunction(()=>document.querySelector('.attachment-photo img')?.naturalWidth>0);
  assert.equal(await prompt.inputValue(),'Describe these.');
  const drag=await page.evaluateHandle(()=>{
   const dt=new DataTransfer();
   dt.items.add(new File([testPhoto],'finder.png',{type:'image/png'}));
   dt.items.add(new File(['hello'],'report.md',{type:'text/markdown'}));
   dt.items.add(new File([new Uint8Array([0,1,2])],'archive.bin'));
   return dt;
  });
  await prompt.dispatchEvent('dragover',{dataTransfer:drag});
  await page.locator('#chatForm.file-drag').waitFor();
  await prompt.dispatchEvent('drop',{dataTransfer:drag});
  assert.equal(await page.locator('.file-drag').count(),0);
  assert.equal(await list.count(),4);
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#attachChatFile').click()]);
  await chooser.setFiles({name:'readme.txt',mimeType:'text/plain',buffer:Buffer.from('More notes.')});
  assert.equal(await list.count(),5);
  await draft.nth(1).click();
  await checkPhoto(1,2,draft);
  assert.equal(await viewer.locator('.photo-header strong').textContent(),'finder.png');
  const draftDownload=page.waitForEvent('download');
  await viewer.locator('.photo-save').click();
  assert.equal((await draftDownload).suggestedFilename(),'finder.png');
  await viewer.locator('.photo-close').click();
  await viewer.waitFor({state:'detached'});
  await remove.nth(1).click();
  assert.equal(await viewer.count(),0);
  await draft.first().press('Enter');
  await checkPhoto(0,1,draft);
  assert.equal(await viewer.locator('.photo-prev,.photo-next,.photo-strip,.photo-trash').count(),0);
  await page.keyboard.press('Escape');
  await viewer.waitFor({state:'detached'});
  assert.equal(await prompt.inputValue(),'Describe these.');
  assert.equal(requests.length,0);
  assert.deepEqual(await page.evaluate(()=>[...$('inputFile').files].slice(1).map(f=>f.name)),['report.md','archive.bin','readme.txt']);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(process.env.MURMWICK_SCREENSHOTS)await page.screenshot({path:path.join(process.env.MURMWICK_SCREENSHOTS,'files-'+width+'.png')});
  await page.evaluate(async()=>{
   const dt=new DataTransfer();
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   for(let i=0;i<20;i++){
    canvas.width=i%2?360:580;canvas.height=i%2?520:320;
    ctx.fillStyle='hsl('+(i*25)+' 30% 45%)';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='white';ctx.font='46px sans-serif';ctx.textAlign='center';
    ctx.fillText(i+2,canvas.width/2,canvas.height/2+16);
    dt.items.add(new File([await new Promise(resolve=>canvas.toBlob(resolve))],i+'.png',{type:'image/png'}));
   }
   $('prompt').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
  });
  assert.equal(await page.locator('.attachment-photo').count(),20);
  assert.match(await page.locator('#error').textContent(),/20/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(requests.length,0);
  await page.waitForFunction(()=>StarStore.loadPending().length===23);
  const draftFiles=()=>page.evaluate(()=>Array.from($('inputFile').files,f=>[f.name,f.size]));
  const submitted=await draftFiles();
  await browseGallery(draft,'draft-preview');
  assert.deepEqual(await draftFiles(),submitted);
  assert.equal(await prompt.inputValue(),'Describe these.');
  assert.equal(await page.evaluate(()=>StarStore.loadPending().length),23);
  assert.equal(requests.length,0);
  // Keep file reading and the network response pending independently. A check
  // after a fast successful response alone misses stale composer thumbnails.
  await page.evaluate(()=>{
   const read=readInputFiles;
   readInputFiles=async(...args)=>{
    readInputFiles=read;
    await new Promise(resolve=>{window.continueReading=resolve;});
    return read(...args);
   };
  });
  await page.locator('#send').click();
  await page.waitForFunction(()=>typeof window.continueReading==='function');
  assert.equal(await list.count(),0,'Attachments must leave the composer on submit');
  assert.equal(await page.evaluate(()=>$('inputFile').files.length),0);
  assert.equal(await page.locator('#chatAttachments').isHidden(),true);
  const dispatched=page.waitForRequest(request=>request.url()===origin+'/api/run');
  await page.evaluate(()=>window.continueReading());
  await dispatched;
  assert.equal(await list.count(),0,'No draft thumbnails while waiting for the model');
  assert.equal(await page.evaluate(()=>current.messages.at(-2).images.length),20);
  assert.equal(await tiles.count(),20);
  assert.equal(await page.locator('.message.user .generated-media').count(),0);
  assert.equal(await page.locator('.message.user .chat-file').count(),3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await tiles.first().scrollIntoViewIfNeeded();
  await screenshot('sent');
  await browseGallery(tiles,'preview');
  await prompt.fill('Next draft');
  reply();
  await page.getByText('Test complete.',{exact:true}).waitFor();
  await page.waitForFunction(()=>!busy);
  assert.equal(await prompt.inputValue(),'Next draft');
  assert.equal(requests.length,1);
  const turn=requests[0].messages.at(-1);
  assert.equal(turn.images.length,20);assert.equal(turn.documents.length,2);
  assert.match(turn.content,/archive.bin/);assert.match(turn.content,/not available/);
  assert.equal(await list.count(),0);
  assert.equal(await page.evaluate(()=>StarStore.loadPending().length),0);
  // Simulate a signed-in user with one borrowed photo and one local file.
  // A failed upload must restore the selection and its library ownership.
  await page.evaluate(async()=>{
   await StarStore.flushConfirmed();
   accountEmail='upload@example.invalid';
   window.borrowed=crypto.randomUUID();
   const original=new File([testPhoto],'library.png',{type:'image/png'});
   librarySelection.set(original,borrowed);
   StarAttachments.append([original,new File(['payload'],'retry.txt',{type:'text/plain'})]);
   window.attempts=[];
   const upload=StarAttachments.upload;
   StarAttachments.upload=async file=>{
    attempts.push(file.name);
    StarAttachments.upload=upload;
    throw Error('Synthetic upload failure');
   };
  });
  await prompt.press('Enter');
  await page.waitForFunction(()=>!busy&&$('error').textContent.includes('Synthetic upload failure'));
  assert.deepEqual(await page.evaluate(()=>attempts),['retry.txt']);
  assert.equal(await list.count(),2);
  assert.equal(await page.evaluate(()=>librarySelection.get($('inputFile').files[0])===borrowed),true);
  assert.equal(await prompt.inputValue(),'Next draft');
  assert.equal(requests.length,1);
  await draft.first().click();
  await checkPhoto(0,1,draft);
  assert.equal(await viewer.locator('.photo-trash').count(),0);
  assert.equal(await page.evaluate(()=>librarySelection.get($('inputFile').files[0])===borrowed),true);
  await page.evaluate(()=>{StarAttachments.replace([]);accountEmail='';});
  await viewer.waitFor({state:'detached'});
  // An image-only message also leaves the draft immediately and stays in the
  // submitted message if a provider request fails after dispatch.
  await prompt.fill('');
  await page.evaluate(()=>{
   StarAttachments.append([new File([testPhoto],'solo.png',{type:'image/png'})]);
   StarProviderOperations.requestPrepared=async()=>{
    window.failedAfterDispatch=true;
    throw Error('Synthetic response failure');
   };
  });
  await page.locator('#send').click();
  await page.waitForFunction(()=>window.failedAfterDispatch&&!busy);
  assert.equal(await list.count(),0);
  assert.equal(await page.evaluate(()=>$('inputFile').files.length),0);
  assert.deepEqual(await page.evaluate(()=>current.messages.at(-2).fileNames),['solo.png']);
  assert.equal(await tiles.count(),21);
  await screenshot('single');
  await tiles.last().click();
  assert.equal(await viewer.locator('.photo-prev,.photo-next,.photo-strip').count(),0);
  assert.equal(await viewer.locator('.photo-header strong').textContent(),'solo.png');
  await page.keyboard.press('ArrowRight');
  await checkPhoto(20,1);
  await viewer.locator('.photo-plus').click();
  assert.equal(await viewer.locator('.photo-reset').textContent(),'125%');
  const download=page.waitForEvent('download');
  await viewer.locator('.photo-save').click();
  assert.equal((await download).suggestedFilename(),'solo.png');
  await viewer.locator('.photo-close').click();
  await viewer.waitFor({state:'detached'});
  // The filenames are identical. A corrupt image between them should fall
  // back to a regular file, and clicking the last tile opens that exact file.
  await page.evaluate(()=>{
   const name='duplicate.png',options={type:'image/png'};
   StarAttachments.append([new File([testPhoto],name,options),new File(['broken'],name,options),new File([testPhoto],name,options)]);
  });
  await page.waitForFunction(()=>document.querySelectorAll('.attachment-preview').length===2);
  assert.equal(await list.count(),3);
  await draft.last().click();
  await checkPhoto(1,2,draft);
  await page.keyboard.press('ArrowLeft');
  await checkPhoto(0,2,draft);
  await page.keyboard.press('Escape');
  await viewer.waitFor({state:'detached'});
  await page.evaluate(()=>StarAttachments.replace([]));
  await page.evaluate(()=>{
   const huge=new Blob([new Uint8Array(1_000_000)]);
   const exact=new File(Array(500).fill(huge),'exact.dmg');
   StarAttachments.append([exact,new File([exact,'x'],'oversize.dmg')]);
  });
  assert.match(await page.locator('#error').textContent(),/500 MB/);
  assert.equal(await list.count(),1);
  assert.equal(await page.evaluate(()=>$('inputFile').files[0].size),500_000_000);
  if(width===1280&&process.argv.includes('--full-size')){
   const result=await page.evaluate(async()=>{
    const saved=window.fetch,owner=accountEmail='upload@example.invalid';
    const id=crypto.randomUUID();
    let digest,bytes=0,count=0,op;
    window.fetch=async(url,options)=>{
     if(url!=='api/workspace')return saved(url,options);
     const request=JSON.parse(options.body);
     if(request.action==='reserveUpload'){op=request.operationId;digest=request.files[0].sha256;}
     if(!op||op!==request.operationId||request.expectedEmail!==owner)throw Error('Wrong owner or operation');
     const reply={id,operationId:op,state:'RESERVED',index:request.index};
     if(request.action==='uploadChunk'){
      if(request.index!==count++||options.body.length>=6*1024*1024)throw Error('Unexpected chunk');
      bytes+=atob(request.data).length;
     }
     if(request.action==='completeUpload')reply.state='COMMITTED';
     return Response.json(reply,{headers:{'X-Four-Project-Durability':'single'}});
    };
    try{
     const file=$('inputFile').files[0];
     if((await StarAttachments.upload(file,owner,accountIdentityRevision,()=>{}))!==id)throw Error('Missing ID');
     return {digest,bytes,count};
    }finally{window.fetch=saved;accountEmail='';}
   });
   assert.deepEqual(result,{digest:'OPfAZIVT2BrZQC690bJ1oAKWRMW37vfJY9+n257wuiM=',bytes:500000000,count:239});
   console.log('Full 500 MB hashed and submitted to 239 bounded, simulated HTTP requests.');
  }
  await remove.first().click();
  // Reopen a tab-scoped snapshot without access to the original File objects.
  restoredHistory=await page.evaluate(()=>StarStore.snapshot([{...current,messages:current.messages.slice(0,2)}],current.id,true));
  await page.reload();
  await tiles.first().waitFor();
  assert.equal(await tiles.count(),20);
  await tiles.nth(3).click();
  await checkPhoto(3);
  await viewer.locator('.photo-stage').click({position:{x:6,y:6}});
  await viewer.waitFor({state:'detached'});

  // Simulate a signed-in chat with duplicate names, a document, a missing
  // image and a large original. Never fetch the latter on chat activation.
  const account=await page.evaluate(async()=>{
   const [first,last]=current.messages[0].images;
   const fileIds=Array.from({length:5},()=>crypto.randomUUID());
   const message={role:'user',content:'Screenshots',imageSlots:[0,2,3,4],imageCount:4,fileIds,
    fileSizes:[12000,1024,3000,500000000,11500],fileNames:['shot.png','report.txt','missing.png','large.png','shot.png']};
   const chat={id:crypto.randomUUID(),title:'Saved',messages:[message]};
   const reads=[];
   accountEmail='gallery@example.invalid';
   readCloudFile=async id=>{
    const i=fileIds.indexOf(id);reads.push(i);
    if(i!==0&&i!==4)throw Error('Not available');
    return {mime:'image/png',url:i===0?first:last};
   };
   window.galleryActions=[];
   StarAttachments.storedFile=async(id,size,active)=>{
    const i=fileIds.indexOf(id);
    galleryActions.push(['read',i]);
    if(i===3)await new Promise(resolve=>{window.resumePhoto=resolve;});
    return new File([Uint8Array.from(atob(last.split(',')[1]),s=>s.charCodeAt(0))],message.fileNames[i],{type:'image/png'});
   };
   workspaceRequest=async request=>{galleryActions.push([request.action,fileIds.indexOf(request.id)]);return {};};
   const saved=JSON.stringify(chatData(chat));
   await hydrateChat(chat);
   chats=[chat];activateChat(chat);
   return {reads,unchanged:saved===JSON.stringify(chatData(chat)),count:message.images.length};
  });
  assert.deepEqual(account,{reads:[0,2,4],unchanged:true,count:2});
  assert.equal(await tiles.count(),4);
  assert.deepEqual(await page.locator('.message.user .chat-file strong').allTextContents(),['report.txt']);
  await tiles.last().click();
  await checkPhoto(3,4);
  const originalDownload=page.waitForEvent('download');
  await viewer.locator('.photo-save').click();
  assert.equal((await originalDownload).suggestedFilename(),'shot.png');
  assert.deepEqual(await page.evaluate(()=>galleryActions),[['read',4]]);
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(()=>typeof window.resumePhoto==='function');
  await page.keyboard.press('ArrowRight');
  await page.evaluate(()=>resumePhoto());
  await checkPhoto(3,4);
  page.once('dialog',d=>d.accept());
  await viewer.locator('.photo-trash').click();
  await viewer.waitFor({state:'detached'});
  await page.waitForFunction(()=>document.querySelectorAll('.sent-photos .sent-photo').length===3);
  assert.deepEqual(await page.evaluate(()=>galleryActions),[['read',4],['read',3],['trashFile',4]]);
  await tiles.last().click();
  await page.waitForFunction(()=>galleryActions.length===4);
  await page.evaluate(()=>resumePhoto());
  await viewer.locator('.photo-stage img').evaluate(el=>el.decode());
  await viewer.locator('.photo-plus').click();
  assert.equal(await viewer.locator('.photo-reset').textContent(),'125%');
  const url=await viewer.locator('.photo-stage img').getAttribute('src');
  assert.match(url,/^blob:/);
  await tiles.last().locator('img').waitFor();
  await page.evaluate(()=>document.dispatchEvent(new CustomEvent('murmwick:account-changed')));
  await viewer.waitFor({state:'detached'});
  assert.equal(await page.evaluate(url=>fetch(url).then(()=>true,()=>false),url),false);
  // A second small image may be outside the model history budget. Its tile
  // should still load when visible, without changing the model input.
  await page.evaluate(async()=>{
   const first=current.messages[0],message={...first,fileIds:[first.fileIds[0],first.fileIds[4]],imageSlots:[0,1],
    fileNames:['a.png','b.png'],fileSizes:[3700000,1600000],imageCount:2,attachmentOmitted:false};
   const chat={id:crypto.randomUUID(),title:'Deferred',messages:[message]};
   await hydrateChat(chat);
   chats.unshift(chat);activateChat(chat);
  });
  await tiles.nth(1).locator('img').waitFor();
  assert.equal(await page.evaluate(()=>current.messages[0].images.length),1);
  await tiles.first().click();
  await checkPhoto(0,2);
  await page.evaluate(()=>newChat());
  await viewer.waitFor({state:'detached'});
  assert.equal(requests.length,1);
  assert.deepEqual(errors,[]);
  console.log('Passed attachments, draft and sent galleries, zoom, pan, trackpad, swipe, keyboard, guest reload, cloud history, owner changes, 20/21 images and 500 MB boundary at width',width);
 }catch(e){console.error(errors,await page.locator('#error').textContent());throw e;}
 finally{reply();await page.close();}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
 try{
  if(process.argv.includes('--video'))await check(browser,1280,true);
  for(const width of [1280,390])await check(browser,width);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
