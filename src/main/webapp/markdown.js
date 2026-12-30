'use strict';
// Each message owns its decoded images. Never share them across conversations.
const markdownMedia=new WeakMap();
// Model output is untrusted: Markdown is sanitized before trusted local KaTeX renders math.
function markdownImageUrl(value) {
  if(typeof value!=='string'||value.length>4096||!/^https:\/\//i.test(value))return null;
  try {
    const url=new URL(value),host=url.hostname.toLowerCase();
    if(url.protocol!=='https:'||url.username||url.password||url.port||host.includes(':')||!host.includes('.')||/^(?:\d+\.){3}\d+$/.test(host)||/(?:^|\.)(?:localhost|local|internal|test|invalid|onion)\.?$/.test(host))return null;
    return url.href;
  } catch { return null; }
}
// Treat model-written SVG as an image, never as active markup in the page.
function markdownSvgImage(value) {
  if(typeof value!=='string'||value.length>200000||!/^\s*<svg(?:\s|>)/i.test(value)||!/<\/svg>\s*$/i.test(value)||/<!DOCTYPE|<!ENTITY/i.test(value))return null;
  try {
    const clean=DOMPurify.sanitize(value,{USE_PROFILES:{svg:true},FORBID_TAGS:['script','style','foreignObject','image','use','a','animate','animateMotion','animateTransform','set','filter','feImage'],FORBID_ATTR:['style','href','xlink:href']});
    const parsed=new DOMParser().parseFromString(clean,'image/svg+xml'),root=parsed.documentElement;
    if(root.localName!=='svg'||parsed.querySelector('parsererror'))return null;
    root.setAttribute('xmlns','http://www.w3.org/2000/svg');
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(root));
  } catch { return null; }
}
function renderMarkdown(element, text, citations = [], options = {}) {
  let source=String(text||'');
  const owner=options.owner||element,previous=markdownMedia.get(owner)||[],media=[];
  let openDiagram=false;
  // Provider offsets can be relative to a text part or count Unicode code
  // points. Inserting Markdown at those offsets can split a URL, code or JSON.
  // Keep the author's inline links intact and render unique sources below.
  const links=[],seen=new Set();
  for(const c of citations) {
    if(!c||typeof c.url!=='string'||c.url.length>4096)continue;
    let url;
    try { url=new URL(c.url); } catch { continue; }
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||seen.has(url.href))continue;
    seen.add(url.href);
    const number=links.length+1;
    links.push({number,url:url.href,title:String(c.title||url.hostname)});
    if(links.length===50)break;
  }
  const formulas=new Map(),images=new Map(),nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  const token=(raw,math,display)=>({type:display?'starMathBlock':'starMathInline',raw,math,display});
  const placeholder=value=>{
    const id=`${nonce}-${formulas.size}`;formulas.set(id,value);
    return `<span data-star-math="${id}"></span>`;
  };
  const block={name:'starMathBlock',level:'block',start(src){const n=src.search(/(?:^|\n)\s{0,3}(?:\\\[|\$\$)/);return n<0?undefined:n;},tokenizer(src){
    const found=/^ {0,3}(?:\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$)[ \t]*(?:\n|$)/.exec(src);
    if(found)return token(found[0],found[1]??found[2],true);
  },renderer(value){return `<div class="math-block">${placeholder(value)}</div>\n`;}};
  const inline={name:'starMathInline',level:'inline',start(src){const n=src.search(/\\\(|\$(?!\$|\s)/);return n<0?undefined:n;},tokenizer(src){
    const found=/^\\\(([\s\S]*?)\\\)/.exec(src)||/^\$(?!\$|\s)((?:\\.|[^$\n])+?)(?<!\s)\$(?!\$)/.exec(src);
    if(found)return token(found[0],found[1],false);
  },renderer:placeholder};
  // Handle punctuation-adjacent CJK emphasis and padded heading labels.
  // Inline tokenization leaves code spans, fenced code and URLs intact.
  const cjkStrong={name:'starCjkStrong',level:'inline',start(src){const n=src.indexOf('**');return n<0?undefined:n;},tokenizer(src){
    const found=/^\*\*(?=\S)([^\n*]*[）】」』］])\*\*(?=[\u3400-\u9fff])/.exec(src)
      || /^\*\*[ \t]*([\p{Script=Han}][^\n*]{0,39}[：:])[ \t]*\*\*(?!\*)/u.exec(src);
    if(found)return {type:'starCjkStrong',raw:found[0],tokens:this.lexer.inlineTokens(found[1])};
  },renderer(value){return '<strong>'+this.parser.parseInline(value.tokens)+'</strong>';}};
  const parser=new marked.Marked({gfm:true,breaks:true});parser.use({extensions:[block,inline,cjkStrong],renderer:{code(value){
    if(options.streaming){
      const lang=String(value.lang||'').trim();
      const fence=/^ {0,3}(\x60{3,}|~{3,})/.exec(value.raw)?.[1];
      const closed=fence&&/\n {0,3}(\x60{3,}|~{3,})\s*$/.exec(value.raw)?.[1].startsWith(fence);
      if(!closed&&!value.text&&!value.raw.includes('\n'))return '';
      if(!closed&&/^star-(visual|explain)$/.test(lang))openDiagram=true;
      if(!closed&&(lang==='svg'||(!lang||lang==='xml')&&/^\s*<svg[\s>]/i.test(value.text)))return '';
    }
    if(options.images===false||images.size>=12||!['','svg','xml','html'].includes(String(value.lang||'').trim().toLowerCase()))return false;
    const url=markdownSvgImage(value.text);if(!url)return false;
    const id=`${nonce}-${images.size}`;images.set(id,{url,svgSource:value.text,alt:t('模型生成的图片')});return `<span data-star-image="${id}"></span>`;
  },image(value){
    const alt=String(value.text||'').slice(0,1000);
    if(images.size>=12)return alt.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const id=`${nonce}-${images.size}`;images.set(id,{url:markdownImageUrl(value.href),alt});return `<span data-star-image="${id}"></span>`;
  }}});
  element.innerHTML=DOMPurify.sanitize(parser.parse(source),{FORBID_TAGS:['img','style','iframe','form'],FORBID_ATTR:['style'],ALLOWED_URI_REGEXP:/^(?:(?:https?):|#)/i});
  if(openDiagram){
    const diagrams=element.querySelectorAll('pre > code.language-star-visual, pre > code.language-star-explain');
    const tail=diagrams[diagrams.length-1];
    if(tail){
      // A closing fence may itself be split between provider events.
      tail.textContent=tail.textContent.replace(/\n {0,3}(?:\x60{1,2}|~{1,2})\s*$/,'');
      tail.classList.add('stream-open');
    }
  }
  for(const table of element.querySelectorAll('table')){
    const scroller=document.createElement('div');scroller.className='table-scroll';
    table.replaceWith(scroller);scroller.append(table);
  }
  for(const node of element.querySelectorAll('[data-star-image]')){
    const item=images.get(node.getAttribute('data-star-image'));
    if(!item){node.remove();continue;}
    if(!item.url||options.images===false){node.replaceWith(document.createTextNode(item.alt));continue;}
    const old=previous[media.length];
    if(old&&old.url===item.url&&old.alt===item.alt){
      media.push(old);node.replaceWith(old.node);continue;
    }
    if(item.svgSource){
      const container=document.createElement('div'),img=document.createElement('img'),details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre'),code=document.createElement('code');
      media.push({url:item.url,alt:item.alt,node:container});
      img.className='markdown-image';img.alt=item.alt;img.loading='lazy';img.decoding='async';img.src=item.url;
      summary.textContent=t('查看 SVG 源代码');code.textContent=item.svgSource;pre.append(code);details.append(summary,pre);container.append(img,details);node.replaceWith(container);continue;
    }
    const a=document.createElement('a'),img=document.createElement('img');
    media.push({url:item.url,alt:item.alt,node:a});
    a.href=item.url;a.target='_blank';a.rel='noopener noreferrer';
    img.className='markdown-image';img.alt=item.alt||t('图片');img.loading='lazy';img.decoding='async';img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';
    img.addEventListener('error',()=>{a.textContent=`${img.alt} — ${t('图片无法加载，打开原图 ↗')}`;},{once:true});
    a.append(img);node.replaceWith(a);img.src=item.url;
  }
  markdownMedia.set(owner,media);
  for(const node of element.querySelectorAll('[data-star-math]')){
    const item=formulas.get(node.getAttribute('data-star-math'));node.removeAttribute('data-star-math');
    if(!item)continue;
    if(typeof katex==='undefined'||item.math.length>10000){node.textContent=item.math;continue;}
    try{katex.render(item.math,node,{displayMode:item.display,throwOnError:false,trust:false,maxExpand:1000,maxSize:20,strict:'ignore'});}catch{node.textContent=item.math;}
  }
  const inlineUrls=new Set();
  for(const a of element.querySelectorAll('a')){
    a.target='_blank';a.rel='noopener noreferrer';
    if(options.compactSources&&a.textContent?.trim())inlineUrls.add(a.href);
  }
  if(links.length){
    const list=document.createElement('div');list.className='web-citations';
    const extra=[];
    for(const link of links){
      const a=document.createElement('a');
      a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='['+link.number+'] '+link.title;
      // Keep every citation and its original index. Fold duplicates only when
      // the same destination is already linked in the visible answer.
      if(inlineUrls.has(link.url))extra.push(a);
      else list.append(a);
    }
    if(extra.length){
      const block=document.createElement('details'),heading=document.createElement('summary');
      heading.textContent=t('查看正文引用的出处（{0}）',extra.length);
      const items=document.createElement('div');items.className='web-citations';
      for(const item of extra)items.append(item);
      block.append(heading,items);list.append(block);
    }
    element.append(list);
  }
}
