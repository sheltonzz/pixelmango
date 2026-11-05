const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const sandbox={window:{},Path2D:class{}};vm.runInNewContext(fs.readFileSync('public/js/poster-renderer.js','utf8'),sandbox);const renderer=sandbox.window.PosterRenderer;
const fonts=require('../skills/poster-gen/font-styles.json').styles,frames=require('../skills/poster-gen/frame-styles.json').styles;
function context(){const stack=[],draws=[];return {font:'24px sans-serif',letterSpacing:'0px',draws,translate(){},scale(){},setLineDash(){},save(){stack.push({font:this.font,letterSpacing:this.letterSpacing});},restore(){Object.assign(this,stack.pop());},measureText(t){const size=Number(this.font.match(/([\d.]+)px/)?.[1]||24),chars=[...t];return {width:chars.reduce((n,c)=>n+size*(c.charCodeAt(0)<128?.53:1),0)+Math.max(0,chars.length-1)*parseFloat(this.letterSpacing)};},fillText(...v){draws.push(v);},strokeText(...v){draws.push(v);},beginPath(){},roundRect(){},fill(){},stroke(){},moveTo(){},lineTo(){},closePath(){},quadraticCurveTo(){},bezierCurveTo(){},fillRect(){},drawImage(){},createLinearGradient(){return {addColorStop(){}};}};}
function plan(style='编辑杂志',extra={}){return {title:'秋日生活与灵感',subtitle:'周末相聚，发现新的可能',category:'活动宣传',details:['时间：2026年11月14日 15:00–18:00','地址：杭州市西湖区创意园二号楼','费用：99元/人'],style,typography:fonts[style],frames:frames[style],design:{textColor:frames[style].palette.text,accentColor:frames[style].palette.primary},...extra};}
const asset={width:400,height:400};
test('all styles and aspect ratios share safe measured component bounds',()=>{
 for(const style of Object.keys(frames))for(const [w,h] of [[1200,1200],[1200,1600],[1080,1920]]){
  const result=renderer.render(context(),plan(style),w,h,{logo:asset,qr:asset});assert.equal(result.ok,true);
  const {nodes,regions}=result.layout;assert.ok(regions.visualBottom-regions.visualTop>=h*.26,style);
  for(const n of nodes){assert.ok(n.x>=0&&n.y>=0,style+':'+n.role);assert.ok(n.x+n.w<=w+.01&&n.y+n.h<=h+.01,style+':'+n.role);}
  const values=nodes.filter(n=>n.role==='value');assert.ok(values.every(n=>n.x===values[0].x));assert.ok(values.every(n=>n.fitted.size===values[0].fitted.size));
  const qr=nodes.find(n=>n.role==='qr');assert.ok(values.every(n=>n.x+n.w<qr.x));
 }
});
test('manual line breaks, numbers and tracking are preserved; no ellipsis fallback',()=>{
 const ctx=context(),layout=renderer.measure(ctx,plan('编辑杂志',{title:'Creative 2026\n新的可能'}),1200,1600);
 const title=layout.nodes.find(n=>n.role==='title');assert.deepEqual(Array.from(title.fitted.lines),['Creative 2026','新的可能']);assert.ok(title.fitted.tracking!==0);
 assert.equal(layout.nodes.find(n=>n.role==='value').value,'2026年11月14日 15:00–18:00');assert.equal(ctx.letterSpacing,'0px');
 const draws=context();assert.throws(()=>renderer.render(draws,plan('编辑杂志',{details:['地址：'+('长地址'.repeat(100))]}),1200,1600),/事实信息/);assert.equal(draws.draws.length,0);
});
test('information height responds to content and handles one fact without a QR',()=>{
 const small=renderer.measure(context(),plan('极简专业',{details:['费用：99元/人']}),1200,1600),large=renderer.measure(context(),plan('极简专业'),1200,1600);
 assert.ok(small.regions.panelH<large.regions.panelH);assert.ok(!small.nodes.some(n=>n.role==='qr'));
 assert.throws(()=>renderer.measure(context(),plan('极简专业',{details:Array(6).fill('时间：周末')}),1200,1600),/最多/);
});
test('product assets and badges stay in separate columns between heading and facts',()=>{
 for(const dims of [[1200,1200],[1200,1600],[1080,1920]]){
 const layout=renderer.measure(context(),plan('自然风',{category:'产品分享',sellingPoints:['手工制作','甄选原料','轻巧便携','自然风味']}),...dims,{logo:asset,qr:asset,product:asset});
 const product=layout.nodes.find(n=>n.role==='product');for(const badge of layout.nodes.filter(n=>n.role==='badge-surface')){assert.ok(badge.x+badge.w<=product.x||badge.x>=product.x+product.w);assert.ok(badge.y>=layout.regions.visualTop&&badge.y+badge.h<=layout.regions.visualBottom);}
 }
});
test('title effects follow style and HTML consumes the same component geometry',()=>{
 for(const style of Object.keys(frames)){
 const p=plan(style),layout=renderer.measure(context(),p,1200,1600,{qr:asset});const html=renderer.buildHtml(p,{layout,qr:'data:image/png;base64,test',background:'data:image/png;base64,bg',fontBaseUrl:'https://example.invalid/fonts'});
 assert.match(html,/contenteditable="true"/);assert.match(html,/15:00–18:00/);assert.match(html,/<svg class="box"/);assert.ok(html.includes('left:'+layout.nodes.find(n=>n.role==='value').x+'px'));
 assert.equal(layout.nodes.find(n=>n.role==='title').effect,frames[style].title.effect);
 }
});

test('overflow is rejected before the paid background request',async()=>{
 const app=fs.readFileSync('public/js/app.js','utf8'),source=app.slice(app.indexOf('async function generateFinalPoster()'),app.indexOf('async function reflowCurrentPoster()'));
 let requests=0;const messages=[],controls={'poster-style':{value:'编辑杂志'},'poster-ratio':{value:'3:4'},'image-loading':{style:{}}};
 const env={API_BASE:"/api",posterGenerating:false,currentPosterExport:null,readPosterPlanFromForm:()=>plan('编辑杂志',{backgroundPrompt:'纯环境背景',details:['地址：'+'完整地址'.repeat(100)]}),document:{getElementById:id=>controls[id],fonts:{load:async()=>[],ready:Promise.resolve()},createElement:()=>({getContext:()=>context()})},loadPosterAsset:async()=>null,loadProductAsset:async()=>null,window:{PosterRenderer:renderer},loadCreationPosterFonts:async()=>{},apiFetch:async()=>{requests++;throw Error('must not request background');},alert:message=>messages.push(message)};
 vm.runInNewContext(source+'\nglobalThis.execute=generateFinalPoster;',env);await env.execute();assert.equal(requests,0);assert.ok(messages.some(m=>m.includes('事实信息')));assert.equal(controls['image-loading'].style.display,'none');
});
test('planning preserves long factual values instead of truncating them',async()=>{
 const {planPoster}=require('../server/agents/skills/visual--activity-poster/scripts/plan'),address='地址：'+('用户确认的完整门牌信息'.repeat(12));
 const result=await planPoster({topic:'活动',category:'活动宣传',copy:address,style:'编辑杂志',ratio:'3:4'},{config:{},callAIWithTimeout:async()=>JSON.stringify({choices:[{message:{content:JSON.stringify({title:'活动',details:[address],backgroundPrompt:'环境'})}}]})});
 assert.equal(result.details[0],address);
});
test('regeneration confirmation preserves old result on cancel and hides it after acceptance',async()=>{
 const app=fs.readFileSync('public/js/app.js','utf8'),source=app.slice(app.indexOf('async function generateFinalPoster()'),app.indexOf('async function reflowCurrentPoster()'));
 for(const accepted of [false,true]){
  let requests=0,cleared=0,hidden=false,statusHidden=true;const messages=[];
  const controls={'poster-style':{value:'编辑杂志'},'poster-ratio':{value:'3:4'},'image-loading':{style:{}},'poster-result':{classList:{contains:()=>hidden,add:()=>{hidden=true;},remove:()=>{hidden=false;}}},'poster-generation-status':{textContent:'',classList:{add:()=>{statusHidden=true;},remove:()=>{statusHidden=false;}}},'poster-canvas':{width:1200,height:1600,getContext:()=>({clearRect(){cleared++;}})}};
  const previous={background:'previous'};
  const env={API_BASE:"/api",posterGenerating:false,currentPosterExport:previous,readPosterPlanFromForm:()=>plan('编辑杂志',{backgroundPrompt:'背景'}),document:{getElementById:id=>controls[id],fonts:{load:async()=>[],ready:Promise.resolve()},createElement:()=>({getContext:()=>context()})},loadPosterAsset:async()=>null,loadProductAsset:async()=>null,window:{PosterRenderer:renderer},loadCreationPosterFonts:async()=>{},confirm:()=>accepted,apiFetch:async()=>{requests++;throw new Error('测试生成失败');},alert:m=>messages.push(m)};
  vm.runInNewContext(source+'\nglobalThis.execute=generateFinalPoster;',env);await env.execute();
  assert.equal(requests,accepted?1:0,messages.join(" | "));assert.equal(cleared,accepted?1:0);assert.equal(hidden,accepted);assert.equal(statusHidden,!accepted);assert.equal(env.currentPosterExport,accepted?null:previous);assert.equal(env.posterGenerating,false);
  if(accepted)assert.match(controls['poster-generation-status'].textContent,/本次生成失败/);
 }
});
test('independent font selections persist and reverting to style restores original typography',()=>{
 const original=plan('编辑杂志');for(const [id,font] of Object.entries(renderer.fonts)){
  const configured=renderer.configure(original,{title:id,body:'sans',componentStyle:'ticket'}),layout=renderer.measure(context(),configured,1200,1600,{qr:asset});
  assert.equal(configured.typography.titleFamily,font.family);assert.equal(configured.typography.bodyFamily,'Noto Sans SC');assert.equal(configured.fontChoices.title,id);assert.equal(configured.componentStyle,'ticket');
  assert.ok(layout.nodes.find(n=>n.role==='title').fitted.font.includes(font.family));assert.ok(layout.nodes.find(n=>n.role==='value').fitted.font.includes('Noto Sans SC'));
  const restored=renderer.configure(configured,{title:'',body:''});assert.equal(restored.typography.titleFamily,original.typography.titleFamily);assert.equal(restored.typography.title.weight,original.typography.title.weight);
 }
});
test('ABC components produce distinct subtitle, information and separator styles across ratios',()=>{
 for(const variant of ['editorial','ticket','brand'])for(const [w,h] of [[1200,1200],[1200,1600],[1080,1920]]){
  const configured=renderer.configure(plan('自然风'),{componentStyle:variant}),ctx=context();const {layout}=renderer.render(ctx,configured,w,h,{qr:asset});
  const info=layout.nodes.find(n=>n.role==='info'),sub=layout.nodes.find(n=>n.role==='subtitle-surface'),icons=layout.nodes.filter(n=>n.type==='icon');assert.equal(icons.length,3);
  const values=layout.nodes.filter(n=>n.role==='value');assert.ok(values.every(n=>n.x===values[0].x));
  if(variant==='editorial'){assert.equal(sub.fill,'transparent');assert.ok(layout.nodes.some(n=>n.role==='subtitle-accent'));}
  if(variant==='ticket'){assert.equal(sub.shape,'soft');assert.equal(info.dash,null);assert.ok(layout.nodes.find(n=>n.role==='qr-divider').dash);}
  if(variant==='brand')assert.equal(info.fill,configured.frames.palette.primary);
  const html=renderer.buildHtml(configured,{layout});assert.match(html,/stroke-dasharray/);assert.match(html,/viewBox="0 0 24 24"/);
  const five=renderer.measure(context(),renderer.configure(plan('极简专业',{details:['时间：周六','地点：杭州','费用：99元','主办：示例团队','对象：成年人']}),{componentStyle:variant}),w,h);assert.ok(five.regions.panelH<h*.34);
 }
});
test('existing confirmation form reads and restores both fonts and ABC choices',()=>{
 const app=fs.readFileSync('public/js/app.js','utf8'),elements={};for(const [id,value] of Object.entries({'poster-plan-title':'多行\n标题','poster-plan-subtitle':'副标题','poster-plan-selling-points':'','poster-plan-details':'地点：杭州','poster-plan-background':'背景','poster-title-font':'smiley','poster-body-font':'sans','poster-component-style':'ticket'}))elements[id]={value,options:[{value:''}],add(option){this.options.push(option);}};
 const env={window:{PosterRenderer:renderer},currentPosterPlan:plan('编辑杂志'),document:{getElementById:id=>elements[id]},Option:class{constructor(label,value){this.label=label;this.value=value;}}};
 const sync=app.slice(app.indexOf('function syncPosterOptions('),app.indexOf('const posterFontSheets=')),read=app.slice(app.indexOf('function readPosterPlanFromForm('),app.indexOf('async function loadPosterAsset('));vm.runInNewContext(sync+read+'\nglobalThis.read=readPosterPlanFromForm;globalThis.sync=syncPosterOptions;',env);
 const result=env.read();assert.equal(result.typography.titleFamily,'Smiley Sans');assert.equal(result.typography.bodyFamily,'Noto Sans SC');assert.equal(result.componentStyle,'ticket');assert.equal(result.title,'多行\n标题');
 const persisted=JSON.parse(JSON.stringify(result));env.sync(persisted);assert.equal(elements['poster-title-font'].value,'smiley');assert.equal(elements['poster-body-font'].value,'sans');assert.equal(elements['poster-component-style'].value,'ticket');assert.equal(elements['poster-title-font'].options.length,11);
 env.sync({});assert.equal(elements['poster-title-font'].value,'');assert.equal(elements['poster-body-font'].value,'');assert.equal(elements['poster-component-style'].value,'editorial');assert.equal(elements['poster-title-font'].options.length,11);
});

test('editorial rows and ticket columns reduce unused space and keep subtitles centered',()=>{
 for(const variant of ['editorial','ticket'])for(const [w,h] of [[1200,1200],[1200,1600],[1080,1920]]){
  const layout=renderer.measure(context(),renderer.configure(plan('自然风',{details:['活动时间：2026年10月26日 14:00–17:00','活动地点：杭州莫干山','面向人群：单身青年']}),{componentStyle:variant}),w,h);
  const values=layout.nodes.filter(n=>n.role==='value'),labels=layout.nodes.filter(n=>n.role==='label');
  assert.ok(layout.regions.panelH<250*w/1200);
  if(variant==='editorial')values.forEach((value,index)=>{assert.equal(value.y,labels[index].y);assert.ok(value.x>labels[index].x+labels[index].w);});
  else assert.equal(new Set(values.map(value=>value.x)).size,3);
  const sub=layout.nodes.find(n=>n.role==='subtitle'),plate=layout.nodes.find(n=>n.role==='subtitle-surface');
  assert.ok(Math.abs(sub.x+sub.w/2-(plate.x+plate.w/2))<.01);
  for(const n of layout.nodes)assert.ok(n.x>=0&&n.y>=0&&n.x+n.w<=w+.01&&n.y+n.h<=h+.01);
 }
 const html=fs.readFileSync('public/index.html','utf8');
 assert.doesNotMatch(html,/>[ABC] · (细线编辑|轻量票券|品牌色块)</);
});
test('warm brand panel fits short facts across a single strip and reserves space for longer copy and QR',()=>{
 const p=plan('温暖生活',{componentStyle:'brand',details:['活动时间：2026年10月26日 14:00-17:00','活动地点：杭州莫干山','面向人群：单身青年']});
 for(const [w,h] of [[1200,1200],[1200,1600],[1080,1920]]){
  const measured=renderer.measure(context(),p,w,h);
  const values=measured.nodes.filter(n=>n.role==='value');
  assert.equal(new Set(values.map(n=>n.y)).size,1);
  assert.ok(values[0].w>values[1].w);
  assert.ok(measured.regions.panelH<h*.13);
  assert.equal(measured.nodes.find(n=>n.role==='info').fill,'#E6CEB9');
  assert.equal(measured.nodes.find(n=>n.role==='subtitle-surface').fill,'#CEA788');
  const long=renderer.measure(context(),{...p,details:['活动地点：'+'杭州莫干山'.repeat(6),...p.details.slice(1)]},w,h);
  assert.equal(new Set(long.nodes.filter(n=>n.role==='value').map(n=>n.y)).size,3);
  const withQr=renderer.measure(context(),p,w,h,{qr:asset});
  assert.ok(withQr.nodes.filter(n=>n.role==='value').every(n=>n.x+n.w<withQr.nodes.find(n=>n.role==='qr').x));
 }
});
