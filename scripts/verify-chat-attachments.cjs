'use strict';
// Offline browser check. No provider calls, real credentials, or remote files.
const {chromium}=require('playwright');
const path=require('node:path'),assert=require('node:assert/strict');
const web=path.resolve(__dirname,'../src/main/webapp'),catalog=require('../src/main/resources/catalog.json');
const origin='http://127.0.0.1:34132';
async function check(browser,width){
 const page=await browser.newPage({viewport:{width,height:850},permissions:['clipboard-read','clipboard-write']});
 const errors=[],requests=[];
 let reply;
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
   '/api/guest-session':input.action==='get'?{keys:{openai:'local-fixture'}}:{state:'COMMITTED',action:input.action,transactionId:input.tx,operationId:crypto.randomUUID()},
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
  await prompt.fill('left-right');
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
  await remove.nth(1).click();
  assert.deepEqual(await page.evaluate(()=>[...$('inputFile').files].slice(1).map(f=>f.name)),['report.md','archive.bin','readme.txt']);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(process.env.MURMWICK_SCREENSHOTS)await page.screenshot({path:path.join(process.env.MURMWICK_SCREENSHOTS,'files-'+width+'.png')});
  await page.evaluate(()=>{
   const dt=new DataTransfer();
   for(let i=0;i<20;i++)dt.items.add(new File([testPhoto],i+'.png',{type:'image/png'}));
   $('prompt').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
  });
  assert.equal(await page.locator('.attachment-photo').count(),20);
  assert.match(await page.locator('#error').textContent(),/20/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(requests.length,0);
  await page.waitForFunction(()=>StarStore.loadPending().length===23);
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
  assert.equal(await page.locator('.message.user .chat-file').count(),23);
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
  await page.evaluate(()=>{StarAttachments.replace([]);accountEmail='';});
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
  assert.deepEqual(errors,[]);
  console.log('Passed paste, drop, picker, expansion, immediate clearing, library reuse, upload and reply failures, 20/21 images and 500 MB boundary at width',width);
 }catch(e){console.error(errors,await page.locator('#error').textContent());throw e;}
 finally{reply();await page.close();}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
 try{for(const width of [1280,390])await check(browser,width);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
