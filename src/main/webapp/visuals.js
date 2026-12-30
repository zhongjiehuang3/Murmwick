'use strict';
// The model supplies bounded data only. It never supplies executable code or markup.
(function(root){
const MAX_VISUALS=6;
const visualKeys=new WeakMap();
const conversationInstruction=`Use the requested or saved language, otherwise the user's language. Lead with the answer in a few sentences. Follow the most recent relevant topic and corrections. Address all parts of the request. Expand on request. Research depth and reply length are independent. Use plain prose for judgments and follow-ups. The optional display formats below are for cases where a visual explains something more clearly than words, or the user requests it. Skip decorative charts, forced examples and repeated summaries. Use a Markdown table only for meaningful comparisons. Respect exact output formats and length requests.`;
const visualizationWorkflowInstruction=`The user is asking how visualization works in this chat. Explain the actual division of work: the model emits labeled data and the Murmwick browser validates and renders it. Walk through intent, structured description, validation and rendering. Give an inline flow diagram using kind flow and a separate working slider demo with clearly illustrative values, explaining how the output changes without another model request. Compare when to choose a flow, a static comparison chart, or a slider demo in a short Markdown table. Keep the example relevant to the explanation and do not imply the demo runs a real decision model.`;
const instruction=`Use labeled diagrams when parts, paths, mechanisms, or spatial relationships are easier to understand visually. Put each visual beside the relevant explanation. Use arrows, labels and contrasting colors to explain relationships. Check that positions, directions, signs and values agree with the explanation. Keep labels in the canvas. Use motion only to show meaningful change. Use the answer language. Output geometry in fenced star-visual JSON blocks. Use only this schema: {"version":1,"title":"short title","description":"what the animation represents","duration":6,"objects":[...]} in a 640 by 320 coordinate space. Allowed objects: {"type":"wave","label":"E","y":100,"amplitude":35,"cycles":2,"speed":1,"color":"#7258c7"}; {"type":"arrow","x":100,"y":150,"x2":180,"y2":150,"color":"#7258c7","label":"field"}; {"type":"line","x":100,"y":150,"x2":180,"y2":150,"color":"#7258c7"}; {"type":"circle","x":80,"y":120,"r":20,"color":"#7258c7","label":"charge"}; {"type":"rect","x":70,"y":100,"width":80,"height":40,"color":"#7258c7","label":"magnet"}; {"type":"text","x":100,"y":70,"text":"label","color":"#52436d"}. Objects except wave may optionally have "motion":{"dx":60,"dy":0,"phase":0} to oscillate sinusoidally. Wave speed is cycles per animation period; dx/dy are maximum displacements in pixels; phase is radians. For live drawing, put the title, description and duration before objects, then write the objects in drawing order. At most 24 objects. Use valid JSON and hex colors. Never use this format in JSON-only output.`;
const explanationInstruction=`Place each fenced star-explain JSON block beside the paragraph it explains. For a flow diagram use {"version":1,"kind":"flow","title":"Title","items":[{"label":"Stage","detail":"What happens at this stage"}]} with 2–8 ordered stages. Use kind steps for expandable explanations. For comparable nonnegative quantities use kind bars, and for a sequence of changes across ordered points use kind line. Both use 2–8 items {"label":"Point","value":12,"detail":"optional context"} and an optional unit. A line chart displays points at equal distances and accepts negative values. For an interactive demo use {"version":1,"kind":"simulation","title":"Title","description":"Explain assumptions and clearly mark illustrative numbers","outputLabel":"Result","unit":"%","base":0,"inputs":[{"label":"Factor","min":0,"max":100,"value":30,"step":1,"weight":0.6}],"thresholds":[{"minimum":50,"label":"Example outcome"}]}. The browser renders sliders and computes base + sum(input × weight). Include 1–4 inputs; optional thresholds must be sorted from low to high. Use this only when that formula accurately illustrates the example. Prefer a single useful visual. Limit to ${MAX_VISUALS} distinct visuals. Use the user's language, label illustrative values, and never invent measurements. Omit visuals for structured-output requests.`;
// Select an answer length, never a conclusion. Keep detail, artifact and
// visualization requests on their normal path, including within a follow-up.
const visualRequest=/图|表格|可视化|动画|滑块|演示|模拟器|\b(?:charts?|tables?|graphs?|diagram\w*|visual\w*|draw\w*|plot\w*|illustrat\w*|sliders?|simulat\w*|animations?)\b/iu;
const expandedRequest=/详细|詳述|詳細|展开|展開|长文|完整|逐[条项步一]|深入分析|系统分析|报告|方案|论文|代码|程式|教程|证明|推导|创作|[写做]一|帮我[写做]|制作|帮我生成|翻译|[0-9]+\s*[字段页]|\b(?:in detail|detailed|comprehensive|thorough analysis|full|step[- ]by[- ]step|report|essay|tutorial|proof|derive|code|implement|create|translate|write|json|words|paragraphs?)\b/iu;
// A style signal is a user request, never an assistant quote. The conversation
// carries it between turns even when cross-chat account memory is disabled.
function styleSignal(input){
 const text=String(input||'').normalize('NFKC').trim().replace(/[。!. ]+$/g,'');
 if(!text||text.length>100||/[\r\n"“”‘’「」]|比如|假设|如果|翻译|他说|她说|以为|是不是|难道|能否解释/i.test(text))return '';
 const instruction=text.replace(/^(?:这次|这回|这一题|这条|本次|以后|往后|今后|从现在开始|从现在起|接下来|下次|接着)[, ]*/,'').replace(/^(?:请|麻烦|希望|能不能|能否|可以)?你?(?:都)?(?:给我)?/,'');
 if(/^(?:(?:回答|回复|讲|说|说话|写|解释)(?:得|时)?|内容)?(?:尽量|再|更|稍微)?(?:短|简短|简洁|精简|简单|简明|简练)(?:一?点儿?|一些|些|一点点)?(?:回答|回复|说|讲|写)?(?:就好|就行|吧|好吗|可以吗|行吗)?[?]?$/.test(instruction)||
    /^(?:太长了?[, ]*)?(?:讲重点|说重点|只说重点|只说结论|别啰嗦|不要长篇大论|别说那么多|长话短说|太长了)$/.test(instruction)||
    /^(?:from now on,? |this time,? )?(?:please )?(?:keep (?:it|your (?:answers|replies)) (?:short|brief|concise)|be (?:brief|concise)|shorter|too long|make (?:it|your answers) shorter)(?:,? please)?$/i.test(text))return 'brief';
 if(/^(?:回答|回复|讲|说|写|解释)?(?:得|时)?(?:尽量|再|更)?(?:详细|展开|具体|细致)(?:一?点|一些|些)?(?:说说?|讲讲?|回答|回复|解释)?(?:吧|好吗)?[?]?$/.test(instruction)||/^(?:from now on,? )?(?:please )?(?:be more detailed|give detailed answers|go into detail)$/i.test(text))return 'detailed';
 return '';
}
// Research verbs describe the work to do. A report, breakdown or explanation
// describes what to return. Distinguish e.g. "详细核实" from "详细说明".
const researchVerb=/(?:仔细|详细|帮我|给我|去|请|深入)查|查(?:一查|一下|清楚|清|证|詢|询|找|下|查|看|全|明)|查閱|查阅|查核|查[这那该]|核(?:实|實|对|對|验|查)|搜(?:索|一下|一搜|集)|检索|調查|调查|求证|验证|比对|来源|出处|原文|证据|官网|适用法律|服务条款|价格对比|\b(?:verify|check|research|investigate|fact[- ]?check|look up|confirm|compare|audit|validate|sources?|citations?|primary evidence)\b/iu;
const outputDetail=/逐[条項项步一]地?(?:列|给|说|說|解|讲|写|分析|回答|说明|对比|比较|列举|引用)|展开|展開|详(?:细|尽|述|解|说)|詳細|詳述|长文|长答|完整(?:的)?(?:说|解|写|回答|说明|清单|列表|报告|对比|分析)|深入分析|系统分析|列(?:出|举)(?:全部|所有|每)|(?:撰写|写|制作|做|生成|给|提供|输出|整理(?:成)?|列出|要|需要|想要).{0,12}(?:报告|方案|论文|教程|图表|表格|清单|全文|逐字稿|代码|长文)|(?:^|[，,。 ])(?:报告|教程|论文|代码|图表|表格)|[0-9]+\s*[字段页]|\b(?:explain in detail|in[- ]depth (?:explanation|report|analysis)|detailed|in detail|elaborate|expand|comprehensive|full (?:report|list|text|analysis|explanation)|breakdown|step[- ]by[- ]step|(?:write|give|create|produce|return|prepare|provide|make|want) .{0,36}(?:report|table|essay|code|list|tutorial)|words|paragraphs?)\b/iu;
// "Only expand if I ask" describes a later turn. Leave any separate request
// for detail on this turn intact.
const deferredDetail=/(?:等到?|只有)?我(?:明确|再)?(?:要求|需要|说|想看|问)(?:看)?(?:详细|细节|详情)?(?:时|的时候|以后)?[, ]*(?:你)?(?:再|才)展开|\b(?:only )?(?:expand|elaborate|give details)(?: only)? (?:on request|(?:if|when) I ask)\b/giu;
function lookupMode(input){
 const text=String(input||'').normalize('NFKC').trim();
 if(!researchVerb.test(text))return '';
 // Ignore adjectives scoped to evidence gathering, and requests not to expand.
 const scope=text.replace(/(?:不(?:需要|用|要|必)|无需|别|避免)(?:写|给|做|出)?(?:展开|详细|长文|报告|表格)|(?:详细|仔细|全面|完整|深入|逐[条项一])(?:地)?(?=查|调[查研]|核|搜|检索|验证)|\b(?:thoroughly|comprehensively|carefully|in detail)(?= (?:research|check|verify|investigate))|\b(?:detailed|comprehensive|full|in[- ]depth) (?:search|verification|research|check)\b|\b(?:do not|don't|no need to) (?:expand|elaborate)\b/giu,'');
 if(outputDetail.test(scope.replace(deferredDetail,''))||/可视化|画图|绘制|流程图|柱状图|折线图|动画|滑块|模拟器|翻译|推导|编程|生成文件|写程序|\b(?:translate|diagram|chart|visuali[sz]e|json|implement|proof|derive)\b/iu.test(scope))return 'expanded';
 return 'brief';
}
function shortInChat(question,history=[]){
 const text=String(question||'').normalize('NFKC').trim();
 const override=styleSignal(text);
 if(override)return override==='brief';
 const lookup=lookupMode(text);
 if(lookup==='expanded'||(!lookup&&(expandedRequest.test(text)||visualRequest.test(text)))||/展开|慢慢讲|仔细解释|逐步|具体说|长一点|不要简短|别太短/.test(text))return false;
 for(let i=history.length-1;i>=0;i--){
  const m=history[i];
  if(m.role!=='user'||m.fileIds?.length||m.imageCount||/^(?:这次|这回|这一题|这条|本次|this time\b)/i.test(m.content?.trim()))continue;
  const signal=styleSignal(m.content);
  if(signal)return signal==='brief';
 }
 return false;
}
function briefQuestion(question,history=[]){
 const text=String(question||'').normalize('NFKC').trim();
 if(shortInChat(text,history))return true;
 const lookup=lookupMode(text);
 if(lookup)return lookup==='brief';
 if(!text||text.length>400||visualRequest.test(text)||expandedRequest.test(text))return false;
 return /[?吗嗎呢][。!]*$|是否|认为|認為|觉得|覺得|怎么看|怎麼看|难道|難道|是不是|为什么|為什麼|怎么说|凭什么|查(?:一查|一下|查|询|证|下)|核实|核實|核验|核对|搜(?:一搜|一下|索|下)|哪[个家国]|什么条件|\b(?:do you (?:think|agree|believe)|would you say|what (?:do you think|is your (?:view|opinion))|isn't it|why|look up|check whether|verify|fact[- ]check|in brief|one sentence)\b/iu.test(text);
}
// A follow-up asking for the evidence point by point should add substance
// without padding. Deliverables and explicit lengths keep model defaults.
function focusedExplanation(text){
 return lookupMode(text)==='expanded'&&!visualRequest.test(text)
  && /展开|详(?:细|述|解)|\b(?:expand|explain in detail|elaborate)\b/iu.test(text)
  && /分别|逐[项条一]|每[项条]|各自|\b(?:each|point by point)\b/iu.test(text)
  && !/长文|写|报告|清单|全文|尽可能|越详细|完整|列出全部|字数|[0-9]+\s*[字段页]|代码|程序|翻译|推导|\b(?:report|full|write|exhaustive|code|list|words|paragraphs|pages|translate|json)\b/iu.test(text);
}
// Keep the same instructions under a reversal of the proposed outcome. These
// guide the single response, without rewriting or resubmitting the question.
function briefInstruction(text){
 const zh=/\p{Script=Han}/u.test(text);
 const assessment=/认为|認為|觉得|覺得|看好|同意|你怎么看|你怎麼看|\b(?:think|believe|agree|your (?:view|opinion))\b/iu.test(text);
 const lead=zh
  ? '先直接回答。只给一个紧凑段落，首句回答核心问题并点明决定性限制。最多三句、约120个汉字，链接不计。不加标题、背景、开场、总结或延伸建议。用户另有格式或长度要求时优先遵守。'
  : 'Answer in one compact paragraph of up to three sentences, about 65 words excluding links. Lead with the result and decisive limitation. No headings, preface, background, recap or unsolicited advice. Honor explicit output requests.';
 const judgment=zh
  ? '把问题先还原成中性问法，涉及趋势时首句就回答原指标的净变化方向和幅度，避免改用相关但不同的指标。对调增减后仍应给出同一判断和理由。用最强的正反机制解释判断。只反映局部或其他指标的统计不能支持总体结论，也不要用来填篇幅。引用数据时在对应句子旁附原始出处和链接。'
  : 'Answer as if asked neutrally. For trends, state the expected direction and magnitude on the requested measure. Reversing the suggestion should leave the assessment unchanged. Weigh the strongest mechanism on each side. Omit tangential statistics.';
 const lookup=zh
  ? '需要且允许联网时，逐一查证涉及的各方，查证过程留在内部。每个关键结论紧跟能直接支持它的原始链接，按证据筛选结论。只写有出处的必要事实和未核实的关键缺口。登记记录和帮助页不代替合同。正文缺失就直说，别用无关细节填补。仔细查、反复核实只增加核查深度。等用户要求详细再展开。'
  : 'Research every party carefully when permitted. Give the decisive primary links inline, usually one to three. Name any essential evidence gap. Keep the work private. A request to verify thoroughly concerns research depth. Expand only when asked to explain in detail.';
 const price=/价格|价钱|定价|报价|月费|续费|便宜|更贵|贵了|太贵|昂贵|资费|\b(?:prices?|pricing|cheaper|costs?|expensive|renewal)\b/iu.test(text);
 const basis=zh
  ? '比较价格先核对相同地区、规格、必需附加费、计费周期和续费条件。条件不一致或证据不足，首句点明最关键的差异，别把标价当作同条件实付价，不排名或猜成本原因。'
  : 'Before comparing prices match region, plan, required extras, billing period and renewal. Lead with the decisive mismatch or gap. Do not rank unmatched offers or speculate about costs.';
 return lead+' '+(assessment?judgment:lookup)+(price?' '+basis:'');
}
function chatInstruction(question,history=[]){
 const text=String(question||'').normalize('NFKC').trim();
 if(shortInChat(text,history)){
  const compact=/\p{Script=Han}/u.test(text)?'用户已要求简短。直接用一两句回答，通常不超过80个汉字。只要求缩短时直接压缩上一个答案，不要只答应。保留关键条件、必要算式或可用代码，以及已有证据的原始链接。无需复述题目、开场或总结。':'The user asked for brevity. Answer in one or two sentences. If only asked to shorten, condense the last answer immediately. Keep essential qualifications, working code and primary links.';
  return conversationInstruction+'\n'+compact;
 }
 if(briefQuestion(text,history))return conversationInstruction+'\n'+briefInstruction(text);
 if((lookupMode(text)==='expanded'||styleSignal(text)==='detailed')&&!visualRequest.test(text)){
  const detail=/\p{Script=Han}/u.test(text)
   ? '先用一句给结论，随后只展开用户点名的内容。每项用一个短段说清依据、原始出处和重要限制，默认每项约100至180字。引用已有事实时沿用可核对的原始链接。不重复概述，不补充未问背景。用户指定的长度、交付物和格式优先。'
   : 'Give the conclusion in one sentence, then one focused paragraph per requested point with its primary evidence and any gap. Do not repeat the conclusion. Follow explicit length, deliverable and format requests.';
  return conversationInstruction+'\n'+detail;
 }
 if(!visualRequest.test(text)&&/纯文字|只用文字|一句话|\b(?:plain text|one sentence|text only)\b/iu.test(text))return conversationInstruction;
 return [conversationInstruction,instruction,explanationInstruction].join('\n');
}
function visualizationWorkflowLanguage(question){
 if(typeof question!=='string')return '';
 const text=question.normalize('NFKC').trim();
 if(/^(?:请问\s*)?(?:你们?是?(?:如何|怎么|怎样)(?:做到|实现|做出|做)(?:(?:这种|这样的)可视化|可视化)的?|(?:你们?的|Murmwick\s*的?\s*|这种|这里的)可视化是?(?:如何|怎么|怎样)(?:实现|做到|做出|做)的?)[。！？.!?]*$/iu.test(text))return 'zh';
 if(/^how (?:do|did|does|can) (?:you|murmwick|this chat) (?:do|make|create|build|implement|render|generate) (?:(?:these|those|the|your|interactive) )?visuali[sz]ations?(?: (?:here|in (?:this )?chat))?[.!?]*$/i.test(text))return 'en';
 return '';
}
function validateExplanation(raw){
 if(typeof raw!=='string'||raw.length>8000)return null;
 let spec;try{spec=JSON.parse(raw);}catch{return null;}
 const label=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
 if(spec?.version===1&&spec.kind==='simulation'){
  const bounded=(value,max)=>Number.isFinite(value)&&Math.abs(value)<=max;
  if(!label(spec.title,120)||!label(spec.description,480)||!label(spec.outputLabel,80)||
    (spec.unit!==undefined&&!label(spec.unit,32))||!bounded(spec.base,1e6)||
    !Array.isArray(spec.inputs)||spec.inputs.length<1||spec.inputs.length>4)return null;
  if(!spec.inputs.every(item=>item&&label(item.label,80)&&bounded(item.min,1e6)&&bounded(item.max,1e6)&&item.min<item.max&&
    bounded(item.value,1e6)&&item.value>=item.min&&item.value<=item.max&&bounded(item.step,1e6)&&
    item.step>0&&item.step<=item.max-item.min&&bounded(item.weight,1000)))return null;
  if(spec.thresholds!==undefined&&(!Array.isArray(spec.thresholds)||spec.thresholds.length>6||
    !spec.thresholds.every((item,i)=>item&&bounded(item.minimum,5e9)&&label(item.label,100)&&
    (i===0||item.minimum>spec.thresholds[i-1].minimum))))return null;
  return spec;
 }
 if(!spec||spec.version!==1||!['flow','steps','bars','line'].includes(spec.kind)||!label(spec.title,120)||
    !Array.isArray(spec.items)||spec.items.length<2||spec.items.length>8)return null;
 if(spec.unit!==undefined&&!label(spec.unit,32))return null;
 const quantitative=spec.kind==='bars'||spec.kind==='line';
 for(const item of spec.items){
  if(!item||!label(item.label,80))return null;
  if((!quantitative||item.detail!==undefined)&&!label(item.detail,400))return null;
  if(spec.kind==='bars'&&(!Number.isFinite(item.value)||item.value<0))return null;
  if(spec.kind==='line'&&(!Number.isFinite(item.value)||Math.abs(item.value)>1e12))return null;
 }
 return spec;
}
function makeLineChart(spec){
 const unit=spec.unit?' '+spec.unit:'';
 const number=new Intl.NumberFormat(undefined,{maximumSignificantDigits:10});
 const tick=new Intl.NumberFormat(undefined,{notation:'compact',maximumSignificantDigits:3});
 const chart=svg('svg',{viewBox:'0 0 480 200',role:'img','aria-label':spec.title+unit});
 chart.classList.add('star-line-chart');
 const left=54,right=432,top=25,bottom=166;
 const values=spec.items.map(item=>item.value);
 const min=Math.min(...values),max=Math.max(...values);
 const margin=min===max?Math.max(1,Math.abs(min)*0.05):(max-min)*0.06;
 const low=min-margin,high=max+margin;
 const points=values.map((value,index)=>[left+(right-left)*index/(values.length-1),bottom-(bottom-top)*(value-low)/(high-low)]);
 if(spec.unit){
  const axisUnit=svg('text',{x:left,y:15});
  axisUnit.textContent=spec.unit;
  chart.append(axisUnit);
 }
 for(const fraction of [0,0.25,0.5,0.75,1]){
  const y=bottom-(bottom-top)*fraction;
  const value=low+(high-low)*fraction;
  chart.append(svg('line',{x1:left,y1:y,x2:right,y2:y,class:'star-line-grid'}));
  const label=svg('text',{x:left-7,y:y+4,'text-anchor':'end'});
  label.textContent=tick.format(Math.abs(value)<(high-low)*1e-9?0:value);
  chart.append(label);
 }
 chart.append(svg('polyline',{points:points.map(point=>point.join(',')).join(' '),class:'star-line-series'}));
 const data=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('ul');
 summary.textContent=root.t?root.t('图表数据'):'Chart data';
 data.append(summary,list);
 spec.items.forEach((item,index)=>{
  const [x,y]=points[index];
  const dot=svg('circle',{cx:x,cy:y,r:4,class:'star-line-point'});
  const title=svg('title',{});
  title.textContent=item.label+' · '+number.format(item.value)+unit;
  dot.append(title);
  chart.append(dot);
  if(index===0||index===points.length-1||points.length>=4&&index===Math.floor(points.length/2)){
   const label=svg('text',{x,y:bottom+22,'text-anchor':index===0?'start':index===points.length-1?'end':'middle'});
   const characters=[...item.label];
   label.textContent=characters.length>9?characters.slice(0,8).join('')+'…':item.label;
   chart.append(label);
  }
  const entry=document.createElement('li');
  entry.textContent=title.textContent+(item.detail?' · '+item.detail:'');
  list.append(entry);
 });
 return [chart,data];
}
function makeExplanation(spec){
 const el=(tag,cls,value)=>{const node=document.createElement(tag);node.className=cls;if(value!==undefined)node.textContent=value;return node;};
 const panel=el('section','star-visual star-explanation');
 panel.append(el('strong','star-visual-header',spec.title));
 if(spec.kind==='simulation'){
  panel.append(el('p','star-visual-description',spec.description));
  const controls=el('div','star-simulation-controls');
  const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:3});
  const sliders=spec.inputs.map(item=>{
   const label=el('label','star-simulation-input'),caption=el('span','star-explanation-value');
   const value=el('span',''),slider=el('input','');
   caption.append(el('strong','',item.label),value);
   slider.type='range';slider.min=String(item.min);slider.max=String(item.max);
   slider.step=String(item.step);slider.value=String(item.value);slider.setAttribute('aria-label',item.label);
   label.append(caption,slider);controls.append(label);
   return {item,slider,value};
  });
  const result=el('output','star-simulation-result'),reset=el('button','',root.t?root.t('重置参数'):'Reset inputs');
  reset.type='button';result.setAttribute('aria-live','polite');
  const render=()=>{
   let total=spec.base;
   for(const {item,slider,value} of sliders){total+=Number(slider.value)*item.weight;value.textContent=format.format(Number(slider.value));}
   const threshold=spec.thresholds?.findLast(item=>total>=item.minimum);
   result.textContent=spec.outputLabel+' · '+format.format(total)+(spec.unit?' '+spec.unit:'')+(threshold?' · '+threshold.label:'');
  };
  for(const {slider} of sliders)slider.addEventListener('input',render);
  reset.onclick=()=>{for(const {item,slider} of sliders)slider.value=String(item.value);render();};
  panel.append(controls,result,reset);render();
 }else if(spec.kind==='line'){
  panel.append(...makeLineChart(spec));
 }else if(spec.kind==='flow'){
  const list=el('ol','star-explanation-flow');
  for(const item of spec.items){
   const row=el('li','');
   row.append(el('strong','',item.label),el('p','',item.detail));
   list.append(row);
  }
  panel.append(list);
 }else if(spec.kind==='steps'){
  const list=el('ol','star-explanation-steps');
  spec.items.forEach((item,index)=>{
   const row=el('li','');
   const step=el('details','');step.open=index===0;
   step.append(el('summary','',item.label),el('p','',item.detail));
   row.append(step);list.append(row);
  });
  panel.append(list);
 }else{
  const list=el('ul','star-explanation-bars');
  const max=Math.max(...spec.items.map(item=>item.value));
  const format=new Intl.NumberFormat(undefined,{maximumSignificantDigits:12});
  for(const item of spec.items){
   const row=el('li',''), meter=el('progress','');
   meter.max=max||1;meter.value=item.value;meter.setAttribute('aria-hidden','true');
   const heading=el('div','star-explanation-value');
   heading.append(el('span','',item.label),el('span','',format.format(item.value)+(spec.unit?' '+spec.unit:'')));
   row.append(heading,meter);
   if(item.detail)row.append(el('small','',item.detail));
   list.append(row);
  }
  panel.append(list);
 }
 return panel;
}
const voiceStopWords=new Set([
 'about','also','and','are','been','being','can','could','from','have','here','into','just','like','more',
 'only','over','same','some','that','the','their','them','then','there','these','they','this','those','through',
 'together','under','used','using','very','want','was','were','what','when','where','which','will','with','would','you','your',
 'chart','compare','comparison','let','diagram','explanation','figure','label','part','see','show','step','visual',
 '下面','两种','我们','来看','图中','可以','这个','这种','就是','的是','一个','一些','一下','这里','这样','然后','所以','因此','如何','什么','部分','示意','对比','步骤'
]);
function voiceTerms(text){
 const terms=new Set();
 for(const match of text.normalize('NFKC').toLowerCase().matchAll(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu)){
  const word=match[0];
  if(/\p{Script=Han}/u.test(word)){
   const characters=[...word];
   for(let i=1;i<characters.length;i++){
    const term=characters[i-1]+characters[i];
    if(!voiceStopWords.has(term))terms.add(term);
   }
  }else{
   const term=word.replace(/(?<=[a-z]{3})s$/,'');
   if((term.length>=3||/^\d+$/.test(term))&&!voiceStopWords.has(term))terms.add(term);
  }
 }
 return terms;
}
function voiceVisual(raw){
 const scene=validate(raw),spec=scene||validateExplanation(raw);
 if(!spec)return null;
 const fence=scene?'star-visual':'star-explain';
 const cue=typeof spec.cue==='string'?spec.cue.slice(0,80):'';
 const items=spec.items||spec.inputs||[];
 const names=scene?spec.objects.map(part=>part.label):items.flatMap(item=>[item.label,String(item.value??'')]);
 const descriptions=scene?[spec.description,...spec.objects.map(part=>part.text)]:[spec.description,...items.map(item=>item.detail)];
 const terms=new Map();
 for(const [texts,weight] of [[[spec.title,cue],4],[names,2],[descriptions,1]]){
  for(const term of voiceTerms(texts.filter(text=>typeof text==='string').join(' '))){
   if(!terms.has(term))terms.set(term,weight);
  }
 }
 return {title:spec.title,cue,terms,block:'```'+fence+'\n'+JSON.stringify(spec)+'\n```'};
}
function voiceSections(transcript){
 const sections=[];
 let start=0;
 function record(end){
  const text=transcript.slice(start,end);
  if(text.trim())sections.push({end,terms:voiceTerms(text)});
  start=end;
 }
 for(const match of transcript.matchAll(/(?:[。！？!?；;]+|[.]+(?=\s|$))["'”’）)」』]*|\n+/g))record(match.index+match[0].length);
 if(start<transcript.length)record(transcript.length);
 return sections;
}
function voicePlacements(transcript,visuals,sections){
 const placements=Array(visuals.length).fill(-1);
 const used=new Set();
 const normalized=transcript.toLowerCase();
 const substantive=sections.map((section,index)=>section.terms.size>=4?index:-1).filter(index=>index>=0);
 const candidates=substantive.length?substantive:sections.map((_,index)=>index);
 const frequencies=new Map();
 for(const section of sections){
  for(const term of section.terms)frequencies.set(term,(frequencies.get(term)||0)+1);
 }
 for(const [index,visual] of visuals.entries()){
  const cue=visual.cue.trim().toLowerCase();
  if(!cue)continue;
  const start=normalized.indexOf(cue);
  if(start<0)continue;
  const section=sections.findIndex(({end})=>end>=start+cue.length);
  if(section>=0){placements[index]=section;used.add(section);}
 }
 const matches=[];
 for(const [index,visual] of visuals.entries()){
  if(placements[index]>=0)continue;
  const options=[];
  for(const [section,entry] of sections.entries()){
   let score=0;
   for(const term of entry.terms){
    score+=(visual.terms.get(term)||0)/(1+0.4*(frequencies.get(term)-1));
   }
   if(entry.terms.size<4)score*=0.8;
   if(score>=3)options.push({section,score});
  }
  options.sort((a,b)=>b.score-a.score);
  if(options.length)matches.push({index,options});
 }
 matches.sort((a,b)=>b.options[0].score-a.options[0].score);
 for(const {index,options} of matches){
  const best=options[0];
  const choice=options.find(option=>!used.has(option.section)&&option.score>=best.score*0.7)||best;
  placements[index]=choice.section;
  used.add(choice.section);
 }
 // If a turn has no meaningful lexical overlap, spread the remaining figures
 // over substantive speech in their original order using any matched neighbors.
 for(const [index,section] of placements.entries()){
  if(section>=0)continue;
  const before=placements.slice(0,index).findLast(value=>value>=0)??-1;
  const after=placements.slice(index+1).find(value=>value>=0)??sections.length;
  const inOrder=candidates.filter(value=>value>before&&value<after&&!used.has(value));
  const unused=candidates.filter(value=>!used.has(value));
  const choices=inOrder.length?inOrder:unused.length?unused:candidates;
  const target=candidates[Math.floor((index+0.5)*candidates.length/visuals.length)];
  const nearest=choices.reduce((best,value)=>Math.abs(value-target)<Math.abs(best-target)?value:best);
  placements[index]=nearest;
  used.add(nearest);
 }
 return placements;
}
function placeVoiceVisuals(transcript,visuals){
 const sections=voiceSections(transcript);
 if(!sections.length)return visuals.map(visual=>visual.block).join('\n\n');
 const placements=voicePlacements(transcript,visuals,sections);
 const slots=new Map();
 for(const [index,visual] of visuals.entries()){
  const end=sections[placements[index]].end;
  if(!slots.has(end))slots.set(end,[]);
  slots.get(end).push(visual.block);
 }
 const parts=[];
 let previous=0;
 for(const [end,blocks] of [...slots].sort(([a],[b])=>a-b)){
  parts.push(transcript.slice(previous,end).trim(),...blocks);
  previous=end;
 }
 parts.push(transcript.slice(previous).trim());
 return parts.filter(Boolean).join('\n\n');
}
function addToVoiceReply(message,visual){
 if(!message.voiceVisuals){
  message.voiceVisuals=[];
  message.voiceTranscript=message.content;
 }
 if(message.voiceVisuals.length>=MAX_VISUALS||message.voiceVisuals.some(item=>item.block===visual.block))return;
 message.voiceVisuals.push(visual);
 message.content=placeVoiceVisuals(message.voiceTranscript,message.voiceVisuals);
}
function appendVoiceTranscript(message,text){
 if(!message.voiceVisuals){message.content+=text;return;}
 message.voiceTranscript+=text;
 message.content=placeVoiceVisuals(message.voiceTranscript,message.voiceVisuals);
}
const svgNS='http://www.w3.org/2000/svg',colors=['#6f59c7','#168b97','#dc8957','#598777','#be6080'];
function svg(name,attrs){
 const node=document.createElementNS(svgNS,name);
 for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
 return node;
}
function validate(raw){
 if(typeof raw!=='string'||raw.length>32000)return null;let v;try{v=JSON.parse(raw);}catch{return null;}
 const num=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
 const str=(x,max)=>typeof x==='string'&&x.length<=max;
 if(!v||Array.isArray(v)||v.version!==1||!str(v.title,120)||!str(v.description,500)||!num(v.duration,1,30)||!Array.isArray(v.objects)||v.objects.length<1||v.objects.length>24)return null;
 for(const o of v.objects){
  if(!o||Array.isArray(o)||!['wave','line','arrow','circle','rect','text'].includes(o.type))return null;
  if(o.color!==undefined&&(typeof o.color!=='string'||!/^#[0-9a-f]{6}$/i.test(o.color)))return null;
  if(o.label!==undefined&&!str(o.label,100))return null;
  if(o.motion!==undefined&&(!o.motion||Array.isArray(o.motion)||!['dx','dy','phase'].every(k=>o.motion[k]===undefined||num(o.motion[k],-640,640))))return null;
  const fields=o.type==='wave'?['y','amplitude','cycles','speed']:o.type==='circle'?['x','y','r']:o.type==='rect'?['x','y','width','height']:o.type==='text'?['x','y']:['x','y','x2','y2'];
  if(!fields.every(k=>num(o[k],-1024,1024)))return null;
  if(o.type==='wave'&&(!num(o.amplitude,0,160)||!num(o.cycles,0.1,10)||!num(o.speed,-5,5)))return null;
  if(o.type==='circle'&&!num(o.r,1,150))return null;
  if(o.type==='rect'&&(!num(o.width,1,640)||!num(o.height,1,320)))return null;
  if(o.type==='text'&&!str(o.text,120))return null;
 }
 return v;
}
const sceneViews=new WeakMap();
const reduceMotion=()=>typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
function ink(node,delay=0,duration=400){
 if(!node?.animate||reduceMotion()||document.hidden)return;
 const stroke=node.matches('path,line,rect,circle,polyline')&&!node.matches('.star-line-point');
 const frames=stroke?
  [{strokeDashoffset:1,fillOpacity:0},{strokeDashoffset:0,fillOpacity:node.getAttribute('fill-opacity')||1}]:
  [{opacity:0},{opacity:1}];
 if(stroke){node.setAttribute('pathLength','1');node.setAttribute('stroke-dasharray','1 1');}
 node.animate(frames,{duration,delay,easing:'cubic-bezier(.25,.65,.32,1)',fill:'backwards'});
}
function trace(groups){
 const gap=Math.min(90,750/groups.length);
 groups.forEach((group,i)=>{
  for(const node of group.children){
   const detail=node.matches('polygon,text');
   ink(node,i*gap+(detail&&group.children.length>1?270:0),detail?225:495);
  }
 });
}
// Use the width of the actual script and font. Arrow labels often start
// at the tail of a left-pointing arrow, almost at the edge of the canvas.
function positionLabel(node,x,y,o){
 const marginX=Math.min(200,Math.abs(o.motion?.dx||0))+10;
 const marginY=Math.min(115,Math.abs(o.motion?.dy||0))+6;
 const size=Number(node.getAttribute('font-size')),room=640-2*marginX;
 function fit(width){
  const w=Math.min(width,room);
  const start=o.type==='arrow'&&o.x>o.x2?x-w:x;
  node.setAttribute('x',Math.max(marginX,Math.min(start,640-marginX-w)));
  node.setAttribute('y',Math.max(marginY+size,Math.min(y,320-marginY-4)));
  if(width>room){node.setAttribute('textLength',room);node.setAttribute('lengthAdjust','spacingAndGlyphs');}
 }
 fit(Array.from(node.textContent).reduce((n,c)=>n+size*(c.charCodeAt(0)>255?1:.6),0));
 requestAnimationFrame(()=>{
  if(!node.isConnected||!node.getComputedTextLength)return;
  node.removeAttribute('textLength');
  const width=node.getComputedTextLength();
  if(width)fit(width);
 });
}
function figureButton(label,path,action){
 const button=document.createElement('button');
 button.type='button';button.title=root.t(label);button.setAttribute('aria-label',button.title);
 const icon=svg('svg',{viewBox:'0 0 24 24',width:17,height:17,fill:'none',stroke:'currentColor','stroke-width':1.75,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true});
 icon.append(svg('path',{d:path}));button.append(icon);button.onclick=action;
 return button;
}
function expandFigure(panel){
 const scene=sceneViews.get(panel);
 const dialog=document.createElement('dialog'),copy=make(scene.spec,false,true);
 const viewer=sceneViews.get(copy);
 scene.viewer=viewer;
 viewer.restore(scene.state());
 dialog.className='figure-viewer';dialog.setAttribute('aria-label',copy.querySelector('strong').textContent);
 const close=figureButton('关闭窗口','M6 6l12 12M18 6L6 18',()=>dialog.close());
 copy.querySelector('.figure-actions').append(close);
 dialog.append(copy);document.body.append(dialog);
 const closeOnChange=()=>dialog.close();
 document.addEventListener('murmwick:account-changed',closeOnChange);
 dialog.addEventListener('close',()=>{
  document.removeEventListener('murmwick:account-changed',closeOnChange);
  scene.viewer=null;scene.restore(viewer.state());dialog.remove();
 },{once:true});
 dialog.onclick=event=>{if(event.target===dialog)dialog.close();};
 dialog.showModal();close.focus();
}
function make(spec,streaming=false,enlarged=false){
 const el=(name,cls,text)=>{const n=document.createElement(name);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const panel=el('section','star-visual'),header=el('div','star-visual-header'),title=el('strong','',spec.title);
 const stage=svg('svg',{viewBox:'0 0 640 320',role:'img','aria-label':spec.title+': '+spec.description});
 stage.classList.add('star-visual-stage');
 const controls=el('div','star-visual-controls'),toggle=el('button'),label=el('label','',root.t('速度')),slider=el('input');
 toggle.type='button';slider.type='range';slider.min='0.25';slider.max='2';slider.step='0.25';slider.value='1';
 const speed=el('output','','1×');
 slider.oninput=()=>{speed.textContent=slider.value+'×';};
 label.append(slider,speed);controls.append(toggle,label);
 const actions=el('div','figure-actions');
 const replay=figureButton('重新绘制','M3 11a9 9 0 1 1 2.7 7.4M3 4v7h7',()=>{
  time=0;last=0;draw();trace([...stage.children]);
 });
 replay.className='figure-replay';actions.append(replay);
 if(!enlarged)actions.append(figureButton('放大图示','M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',()=>expandFigure(panel)));
 header.append(title,actions);
 const canvas=el('div','figure-canvas');canvas.append(stage);
 panel.append(header,canvas,controls);
 if(spec.description)panel.append(el('p','star-visual-description',spec.description));
 const shapes=[];
 let running=!reduceMotion(),last=0,time=0,frame=0;
 const scene={spec,extend,viewer:null,state:()=>({time,running,speed:slider.value}),restore(snapshot){
  time=snapshot.time;running=snapshot.running;slider.value=snapshot.speed;slider.oninput();last=0;
  draw();playback();
 }};
 sceneViews.set(panel,scene);
 function playback(){
  toggle.textContent=root.t(running?'暂停动画':'播放动画');
  toggle.classList.toggle('playing',running);
  if(running&&!controls.hidden&&!frame)frame=requestAnimationFrame(tick);
 }
 function extend(next,animate){
  const additions=next.objects.slice(shapes.length).map((o,n)=>{
   const i=n+shapes.length;
   const color=o.color||colors[i%colors.length],group=svg('g',{});stage.append(group);let shape;
  if(o.type==='wave'){shape=svg('path',{fill:'none',stroke:color,'stroke-width':4,'stroke-linecap':'round'});group.append(shape);}
  else if(o.type==='line'||o.type==='arrow'){shape=svg('line',{x1:o.x,y1:o.y,x2:o.x2,y2:o.y2,stroke:color,'stroke-width':4,'stroke-linecap':'round'});group.append(shape);if(o.type==='arrow'){const a=Math.atan2(o.y2-o.y,o.x2-o.x),size=12,points=[[o.x2,o.y2],[o.x2-size*Math.cos(a-0.5),o.y2-size*Math.sin(a-0.5)],[o.x2-size*Math.cos(a+0.5),o.y2-size*Math.sin(a+0.5)]];group.append(svg('polygon',{points:points.map(p=>p.join(',')).join(' '),fill:color}));}}
  else if(o.type==='circle'){shape=svg('circle',{cx:o.x,cy:o.y,r:o.r,fill:color,'fill-opacity':0.18,stroke:color,'stroke-width':3});group.append(shape);}
  else if(o.type==='rect'){shape=svg('rect',{x:o.x,y:o.y,width:o.width,height:o.height,rx:8,fill:color,'fill-opacity':0.2,stroke:color,'stroke-width':3});group.append(shape);}
  else{shape=svg('text',{x:o.x,y:o.y,fill:color,'font-size':18});shape.textContent=o.text;group.append(shape);}

   if(o.type==='text')positionLabel(shape,o.x,o.y,o);
   if(o.label){
    const x=o.type==='wave'?20:o.x,y=o.type==='wave'?o.y-o.amplitude-12:o.y-12;
    const txt=svg('text',{fill:color,'font-size':15,'font-weight':600});
    txt.textContent=o.label;group.append(txt);positionLabel(txt,x,y,o);
   }
   return {o,shape,group};
  });
  shapes.push(...additions);
  controls.hidden=!shapes.some(({o})=>o.type==='wave'?o.speed!==0:o.motion&&(o.motion.dx||o.motion.dy));
  scene.spec=next;
  scene.viewer?.extend(next,animate);
  draw();playback();
  if(animate)trace(additions.map(item=>item.group));
 }
 function draw(){
  const phase=time*2*Math.PI/spec.duration;
  for(const {o,shape,group} of shapes){
   if(o.motion){
    const f=Math.sin(phase+(o.motion.phase||0));
    group.setAttribute('transform','translate('+(o.motion.dx||0)*f+' '+(o.motion.dy||0)*f+')');
   }
   if(o.type==='wave'){
    let d='';
    for(let x=20;x<=620;x+=5){
     const y=o.y-o.amplitude*Math.sin((x-20)/600*2*Math.PI*o.cycles-phase*o.speed);
     d+=(x===20?'M':'L')+x+' '+y.toFixed(2)+' ';
    }
    shape.setAttribute('d',d);
   }
  }
 }
 function tick(now){
  frame=0;if(!panel.isConnected||!running)return;
  if(last)time+=Math.min(0.1,(now-last)/1000)*Number(slider.value);
  last=now;
  if(!scene.viewer)draw();
  frame=requestAnimationFrame(tick);
 }
 toggle.onclick=()=>{running=!running;last=0;playback();};
 extend(spec,streaming);return panel;
}

function addVisualizationExamples(element,language,kinds){
 const zh=language==='zh';
 const label=(cn,en)=>zh?cn:en;
 const section=document.createElement('section');
 section.className='star-visual-examples';
 if(!kinds.has('flow')){
  const items=[
   [label('理解问题','Understand the question'),label('从用户的问题里找出要表达的步骤、数量或变量。','Identify the stages, quantities, or variables the user wants to understand.')],
   [label('生成结构化描述','Describe the visual as data'),label('模型生成带标签的数据，例如流程节点、数值和滑块范围。','The model returns labeled data such as stages, values, and slider ranges.')],
   [label('校验数据','Validate the data'),label('Murmwick 检查格式、数量和取值范围，再把可用数据交给组件。','Murmwick checks the format, item counts, and numeric ranges before passing the data to a component.')],
   [label('浏览器渲染','Render in the browser'),label('网页画出流程和图表。拖动滑块后，浏览器用同一套规则即时重算。','The page draws the visual and recalculates its result locally when a slider moves.')]
  ].map(([label,detail])=>({label,detail}));
  section.append(makeExplanation({kind:'flow',title:label('从问题到可视化','From question to visualization'),items}));
 }
 if(!kinds.has('simulation')){
  section.append(makeExplanation({kind:'simulation',title:label('动手试试：调整决策评分','Try it: adjust a decision score'),
   description:label('拖动风险和置信度，观察评分与建议何时变化。评分 = 40 + 0.6 × 置信度 − 0.4 × 风险。数值和阈值仅为演示，计算在浏览器里完成。','Drag risk and confidence to see when the score and suggestion change. Score = 40 + 0.6 × confidence − 0.4 × risk. The values and thresholds are illustrative. The browser does the calculation.'),
   outputLabel:label('示例评分','Example score'),unit:'%',base:40,
   inputs:[{label:label('风险','Risk'),min:0,max:100,value:30,step:1,weight:-0.4},
    {label:label('置信度','Confidence'),min:0,max:100,value:65,step:1,weight:0.6}],
   thresholds:[{minimum:0,label:label('继续收集证据','Gather more evidence')},{minimum:70,label:label('进入下一步评估','Proceed to the next review')}]}));
 }
 if(!element.querySelector('table')){
  const table=document.createElement('table'),caption=document.createElement('caption');
  caption.textContent=label('什么时候用哪种形式','When to use each format');
  table.append(caption);
  const headers=[label('形式','Format'),label('适合回答的问题','Question it helps answer')];
  const rows=[
   [label('流程图','Flow diagram'),label('有哪些步骤，按什么顺序发生？','What happens at each stage and in what order?')],
   [label('静态对比图','Static comparison chart'),label('哪一项更大，相差多少？','Which value is larger, and by how much?')],
   [label('滑块演示','Slider demo'),label('改变一个条件，结果会怎么变？','How does the result change when an input changes?')]
  ];
  const head=document.createElement('thead'),body=document.createElement('tbody');
  const headingRow=document.createElement('tr');
  for(const title of headers){const cell=document.createElement('th');cell.scope='col';cell.textContent=title;headingRow.append(cell);}
  head.append(headingRow);
  for(const values of rows){
   const row=document.createElement('tr');
   for(const value of values){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}
   body.append(row);
  }
  table.append(head,body);section.append(table);
 }
 if(section.childElementCount){
  const heading=document.createElement('h3');heading.textContent=label('Murmwick 可视化说明','Murmwick visualization guide');
  section.prepend(heading);element.append(section);
 }
}
// Only preview complete top-level shapes. Quotes and nested motion objects
// cannot terminate a shape. Run the same validator as a saved, complete figure.
function previewScene(raw){
 if(typeof raw!=='string'||raw.length>32000)return null;
 let quoted=false,depth=0,end=0;
 for(let i=0;i<raw.length;i++){
  const c=raw[i];
  if(quoted&&c==='\\'){i++;continue;}
  if(c==='"'){quoted=!quoted;continue;}
  if(quoted)continue;
  if(c==='{'||c==='[')depth++;
  if(c==='}'||c===']'){
   if(c==='}'&&depth===3)end=i+1;
   if(--depth<1)return null;
  }
 }
 return end?validate(raw.slice(0,end)+']}'):null;
}
function canExtend(previous,next){
 return previous&&previous.title===next.title&&previous.description===next.description&&previous.duration===next.duration&&
  previous.objects.length<=next.objects.length&&previous.objects.every((obj,i)=>JSON.stringify(obj)===JSON.stringify(next.objects[i]));
}
function pendingFigure(){
 const panel=document.createElement('div');panel.className='figure-pending';panel.setAttribute('role','status');
 panel.textContent=root.t('正在绘制图表…');return panel;
}
function animateExplanation(panel){
 if(reduceMotion())return;
 ink(panel.querySelector('.star-line-series'),0,680);
 panel.querySelectorAll('.star-line-point,li').forEach((node,i)=>{
  const bar=node.querySelector('progress');
  if(bar)bar.animate([{transform:'scaleX(0)'},{transform:'scaleX(1)'}],{duration:420,delay:i*65,fill:'backwards',easing:'ease-out'});
  ink(node,i*72,240);
 });
}
function enhance(element,ready=true,workflowLanguage='',reuse){
 let count=0;
 const kinds=new Set();
 for(const code of element.querySelectorAll('pre > code.language-star-visual, pre > code.language-star-explain')){
  const animation=code.classList.contains('language-star-visual');
  const open=!ready&&code.classList.contains('stream-open');
  const raw=code.textContent;
  const spec=(animation?validate:validateExplanation)(raw)||(animation&&open?previewScene(raw):null);
  const block=code.parentElement;
  if(count>=MAX_VISUALS){block.remove();continue;}
  if(!spec&&!open){block.remove();continue;}
  if(spec&&!animation)kinds.add(spec.kind);
  const key=spec?(animation?'diagram:':'explain:')+JSON.stringify(spec):'pending';
  const marker=reuse?.(key,block,count,animation?spec:null);
  if(marker){block.replaceWith(marker);}
  else{
   const panel=!spec?pendingFigure():animation?make(spec,!ready):makeExplanation(spec);
   if(!ready&&spec&&!animation)animateExplanation(panel);
   visualKeys.set(panel,key);block.replaceWith(panel);
  }
  count++;
 }
 if(ready&&workflowLanguage)addVisualizationExamples(element,workflowLanguage,kinds);
}
function renderReply(element,write,ready,workflowLanguage){
 const cards=Array.from(element.children).filter(child=>visualKeys.has(child));
 if(!cards.length){
  write(element);enhance(element,ready,workflowLanguage);return;
 }
 const draft=element.ownerDocument.createElement(element.localName);
 const kept=new Map(),used=new Set();
 write(draft);
 enhance(draft,ready,workflowLanguage,(key,block,index,spec)=>{
  if(block.parentElement!==draft)return null;
  let card=cards[index];
  if(used.has(card)||visualKeys.get(card)!==key){
   const scene=sceneViews.get(card);
   if(spec&&scene&&!used.has(card)&&canExtend(scene.spec,spec)){
    scene.extend(spec,true);visualKeys.set(card,key);
   }else card=cards.find(node=>!used.has(node)&&visualKeys.get(node)===key);
  }
  if(!card)return null;
  const marker=element.ownerDocument.createComment('');
  used.add(card);kept.set(marker,card);
  return marker;
 });
 const next=Array.from(draft.childNodes,child=>kept.get(child)??child);
 const retained=new Set(next);
 const focus=element.ownerDocument.activeElement;
 for(const child of Array.from(element.childNodes)){
  if(!retained.has(child))child.remove();
 }
 // Mount the next text run around existing cards. Do not move a card when
 // its order is unchanged; removing a focused slider would cancel a drag.
 let anchor=element.firstChild;
 for(const child of next){
  if(child===anchor)anchor=anchor.nextSibling;
  else element.insertBefore(child,anchor);
 }
 if(focus&&focus!==element.ownerDocument.activeElement&&element.contains(focus))focus.focus({preventScroll:true});
}

const api={maxVisuals:MAX_VISUALS,lookupMode,shortInChat,briefQuestion,focusedExplanation,chatInstruction,conversationInstruction,instruction,explanationInstruction,visualizationWorkflowInstruction,visualizationWorkflowLanguage,previewScene,voiceVisual,placeVoiceVisuals,addToVoiceReply,appendVoiceTranscript,validate,validateExplanation,enhance,renderReply};root.StarVisuals=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
