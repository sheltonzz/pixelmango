const test=require('node:test'),assert=require('node:assert/strict');
const {splitDraft}=require('../server/agents/xhs-pages');
const style=require('../public/templates/xiaohongshu/styles');
test('numbered sections preserve original text and order without an extra cover',()=>{
 for(const body of ['1. 提前预约\n建议工作日出发。\n2. 规划路线\n从车站开始。','开场介绍\n一、预约\n正文\n二、路线\n正文','（1）准备资料\n正文\n（2）核实时间\n正文']){const pages=splitDraft(body,'full');assert.equal(pages.length,2);assert.equal(pages.map(p=>p.body).join(''),body);assert.ok(pages.every(p=>p.body.trim()));assert.equal(splitDraft(body,'summary').length,2);}
 assert.equal(splitDraft('没有编号的短文','summary'),null);assert.equal(splitDraft('1. 正文\n2. 正文','none'),null);
});
test('long numbered sections create continuation pages and expose over-limit counts',()=>{
 const body='1. 较长内容\n'+('文'.repeat(170)+'。\n\n').repeat(4)+'\n2. 第二段\n真实正文',pages=splitDraft(body,'full');assert.equal(pages.length,3);assert.equal(pages[1].continuation,true);assert.equal(pages.map(p=>p.body).join(''),body);
 assert.ok(splitDraft(Array.from({length:10},(_,i)=>(i+1)+'. 实际内容').join('\n'),'summary').length<=9);
});
test('visual style changes replace only the style suffix and retain page subjects',()=>{
 const original='北京胡同骑行，清晨阳光，竖版';const first=style.apply(original,'notion'),second=style.apply(first,'bold');assert.ok(second.startsWith(original));assert.equal(second.split('【所选视觉风格】').length,2);assert.match(second,/醒目强调/);assert.doesNotMatch(second,/极简线稿/);assert.equal(style.base(style.apply(original,'bold')),original);
});

const {selectVisualReferences}=require('../server/agents/skills/xhs_designer--design/scripts/visual-references');
const renderer=require('../public/templates/xiaohongshu/renderer');
const textLayout=require('../public/templates/xiaohongshu/shared/text-layout');
test('visual references reuse canonical guide and select only relevant bounded domains',()=>{
 const travel=selectVisualReferences('北京胡同旅游一日游');assert.equal(travel[0].id,'image-guide');assert.ok(travel.some(x=>x.id==='travel'));assert.equal(selectVisualReferences('未分类主题').length,1);
 assert.equal(selectVisualReferences('宠物 养猫 穿搭 服装 美妆 化妆',false).length,2);
 for(const term of ['职场','读书','穿搭','美妆','美食','旅行','家居','健身','宠物','数码'])assert.equal(selectVisualReferences(term,false).length,1);
});
function context(){return {font:'',beginPath(){},moveTo(){},lineTo(){},stroke(){},save(){},restore(){},strokeText(){},fillRect(){},fillText(){},measureText(t){const size=Number(this.font.match(/(\d+)px/)?.[1]||42);return {width:Array.from(t).length*size};}};}
test('journal cover retains the lower image and parallel reading keeps each language in its column',()=>{
 const c=context(),rects=[],draws=[];c.fillRect=(...args)=>rects.push(args);c.fillText=(t,x)=>draws.push({t,x,font:c.font});
 assert.equal(renderer.render(c,{style:'bilingual-journal',layout:'journal-cover',mode:'ai',page:{heading:'阅读与成长',body:'摘要'},index:0,total:2}).ok,true);
 assert.deepEqual(rects,[[0,0,1080,790],[0,0,1080,60]]);assert.match(draws.find(x=>x.t==='阅读与成长').font,/Georgia/);
 draws.length=0;assert.equal(renderer.render(c,{style:'bilingual-journal',layout:'parallel-reading',page:{heading:'对照阅读',body:'Source\n---\n对应译文'},index:1,total:2}).ok,true);
 assert.ok(draws.find(x=>x.t==='Source').x<540);assert.ok(draws.find(x=>x.t==='对应译文').x>540);assert.ok(!draws.some(x=>x.t==='---'));
 assert.equal(renderer.render(c,{layout:'parallel-reading',page:{heading:'标题',body:'未提供译文'}}).ok,false);
});
test('unified columns support comparisons and explicit bilingual columns without duplicate choices',()=>{
 assert.equal(renderer.activeLayouts.comparison.name,'双栏对照');assert.ok(!renderer.activeLayouts['parallel-reading']);
 for(const style of ['paper','bilingual-journal']){
  const c=context(),draws=[];c.fillText=(t,x)=>draws.push({t,x});
  assert.equal(renderer.render(c,{style,layout:'comparison',page:{heading:'对照',body:'Left\n---\n右栏'},index:0,total:1}).ok,true);
  assert.ok(draws.find(x=>x.t==='Left').x<540);assert.ok(draws.find(x=>x.t==='右栏').x>540);assert.ok(!draws.some(x=>x.t.includes('---')));
 }
 assert.equal(renderer.render(context(),{style:'bilingual-journal',layout:'comparison',page:{heading:'标题',body:'未分栏'}}).ok,false);
 assert.equal(renderer.render(context(),{style:'paper',layout:'comparison',page:{heading:'标题',body:'第一点。第二点。'}}).ok,true);
});
test('all layouts fit normal content, retain full text, and reject overflowing text instead of truncating',()=>{
 const body='第一步：准备资料。\n第二步：核实信息。\n第三步：整理内容。\n第四步：确认结果。';
 for(const layout of Object.keys(renderer.activeLayouts)){assert.equal(textLayout.groups(body,4).join(''),body);assert.equal(renderer.render(context(),{page:{heading:'整理工作的方法',body:layout==='parallel-reading'?'Source\n---\n对应译文':body},index:0,total:1,layout}).ok,true);}
 assert.equal(renderer.render(context(),{page:{heading:'全文',body:'原文'.repeat(200)},index:0,total:1,imageTextMode:'full',layout:'dense'}).ok,true);
 assert.equal(renderer.render(context(),{page:{heading:'过长',body:'长'.repeat(20000)},index:0,total:1}).ok,false);
 const c=context(),seen=[];c.fillText=t=>seen.push(t);assert.equal(renderer.render(c,{page:{heading:'标题',body:'文字'},imageTextMode:'none'}).ok,true);assert.equal(seen.length,0);
});

test('all visual styles can be recommended and rendered with validated IDs',()=>{
 const {parse,prompts}=require('../server/agents/xhs-prompts');assert.equal(Object.keys(style.activeStyles).length,12);
 for(const [id,s] of Object.entries(style.activeStyles)){assert.equal(parse('xhs_style',{templateStyle:id,reason:'依据用户偏好'}).templateStyle,id);assert.ok(prompts.xhs_design.includes(id+'='+s.name));assert.match(style.apply('实际内容',id),new RegExp(s.name));assert.equal(renderer.render(context(),{style:id,page:{heading:'清晰的主题',body:'真实内容'},index:0,total:1}).ok,true);}
 assert.throws(()=>parse('xhs_style',{templateStyle:'toString',reason:'非法ID'}));
});

test('full bleed draws no text, panels or borders and replaces layout hints',()=>{const c=context();c.fillRect=()=>assert.fail('must preserve original image');c.fillText=()=>assert.fail('must not draw text');assert.equal(renderer.render(c,{layout:'full-bleed',page:{heading:'标题',body:'正文'}}).ok,true);const p=style.withLayout(style.withLayout('主题','comparison'),'full-bleed');assert.match(p,/无任何文字/);assert.doesNotMatch(p,/两栏对比|中文由程序叠加/);});

test('creator subtitles are bold white text without panels or outlines while headline stays outlined',()=>{
 for(const layout of Object.keys(renderer.layouts).filter(id=>!['full-bleed','journal-cover','parallel-reading'].includes(id))){
  const c=context(),rects=[],strokes=[],draws=[];
  c.fillRect=(...args)=>rects.push(args);c.strokeText=t=>strokes.push(t);
  c.fillText=t=>draws.push({text:t,font:c.font,color:c.fillStyle,align:c.textAlign,shadow:c.shadowBlur});
  assert.equal(renderer.render(c,{style:'creator-talk',mode:'ai',layout,page:{heading:'标题',body:'正文字幕'},index:0,total:1}).ok,true);
  assert.deepEqual(rects,[[80,70,72,8]]);assert.deepEqual(strokes,['标题']);
  const body=draws.find(x=>x.text==='正文字幕');assert.ok(body);assert.match(body.font,/^bold /);assert.equal(body.color,'#ffffff');assert.equal(body.align,'center');assert.equal(body.shadow,5);
 }
});

test('whole paragraphs move to next page instead of being cut',()=>{
 const a='甲'.repeat(300)+'。\n\n',b='乙'.repeat(220)+'。';const pages=splitDraft(a+b,'full');assert.deepEqual(pages.map(p=>p.body),[a,b]);
});
test('long paragraphs remain whole, including CRLF and emoji',()=>{
 const sentences=Array.from({length:3},(_,i)=>'主题'+i+'🙂'.repeat(60)+'正文'.repeat(40)+'。');const body=sentences.join('')+'\r\n';const pages=splitDraft(body,'full');assert.equal(pages.length,1);assert.equal(pages[0].body,body);
});
test('headings stay with following paragraphs; oversized unbroken sentences are not chopped',()=>{
 const body='介绍'.repeat(150)+'。\n## 操作方法\n\n'+'操作'.repeat(120)+'。';const pages=splitDraft(body,'full');assert.equal(pages.length,2);assert.match(pages[1].body,/## 操作方法\n\n操作/);assert.equal(pages.map(p=>p.body).join(''),body);assert.throws(()=>splitDraft('字'.repeat(801),'full'),/单个连续内容/);
});
