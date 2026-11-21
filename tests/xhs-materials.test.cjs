const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createXhs}=require('../server/agents/xiaohongshu');
const visual=require('../public/templates/xiaohongshu/styles');
const renderer=require('../public/templates/xiaohongshu/renderer');
const photo={data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='};
for(const source of ['none','copy','photos','both'])for(const productionType of (['none','copy'].includes(source)?['text','images','mixed']:['original']))test(source+' → '+productionType,async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'xhs-materials-')),db=new DatabaseSync(':memory:');t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const calls=[],charges=[];const note={title:'保存版本的方法',body:'1. 先保存当前版本。\n2. 验证修改结果。',tags:[],pages:[{heading:'保存版本',body:'先保存当前版本。'},{heading:'验证修改',body:'验证修改结果。'}]};
 const tools={assetPath:x=>path.join(dir,x.name),withUser:(u,f)=>f(),text:async(role,input)=>{calls.push({role,input});switch(role){
  case 'xhs_intake':return {route:'direct',creationType:'note',guidance:'操作方法',keyword:'保存',needsResearch:false};
  case 'xhs_writer_fact_plan':case 'xhs_fact_plan':return {needsSearch:false,reason:'用户提供事实',focus:[]};
  case 'xhs_brief':return {brief:'介绍保存与验证方法'};
  case 'xhs_text_pagination':return {pages:input.blocks.map((p,i)=>({end:i+1,heading:'方法'+(i+1)}))};
  case 'xhs_page_titles':return {titles:input.imagePages.map((p,index)=>({index,heading:'步骤'+(index+1)}))};
  case 'xhs_draft_summary':return {title:note.title,body:'查看图片中的完整步骤。',tags:[]};
  case 'xhs_note':case 'xhs_page_copy':case 'xhs_photo_note':return structuredClone(note);
  case 'xhs_photo_read':return {observations:['一张用户提供的图片'],question:''};
  case 'xhs_review':return {summary:'通过',blockingIssues:[],suggestions:[]};
  case 'xhs_prompt_rewrite':return {pages:input.note.pages.map((p,i)=>({prompt:i?'放大镜观察电脑屏幕中的验证结果，侧面近景':'手指按下保存按钮，键盘与文件夹，俯视特写'}))};
  case 'xhs_design':return {reason:'按现有两页制作',recommendedMode:input.productionType==='text'?'template':'ai',templateStyle:'notion',pages:input.note.pages.map(()=>({prompt:'保存节点通过箭头连接，单一蓝色线稿主体',layout:'balanced'}))};
  default:throw Error(role);
 }},image:async()=>{throw Error('测试不能调用付费生图');}};
 const service=createXhs({db,tools,billing:{reserveCredits:(u,n)=>{charges.push(n);return {};},settleCredits:()=>{}}}),user={id:'test'};
 async function done(id){for(let i=0;i<100;i++){const r=service.owned(user.id,id);if(r.status!=='running')return r;await new Promise(resolve=>setTimeout(resolve,2));}throw Error('timeout');}
 let r=service.createTask(user,{brief:'介绍保存与验证方法',budget:40,confirmed:true});r=await done(r.id);assert.equal(r.status,'awaiting_brief');
 assert.throws(()=>service.selectMaterials(user,r.id,{confirmed:true,source}));service.confirmBrief(user,r.id,{confirmed:true});r=await done(r.id);assert.equal(r.status,'awaiting_materials');assert.ok(!calls.some(x=>x.role==='xhs_note'));
 service.selectMaterials(user,r.id,{confirmed:true,source,note,photos:['photos','both'].includes(source)?[photo]:undefined});r=await done(r.id);if(source==='copy'){assert.equal(r.status,'awaiting_image_text');assert.ok(!calls.some(c=>c.role==='xhs_page_titles'||c.role==='xhs_text_pagination'));service.confirmImageText(user,r.id,{confirmed:true,productionType});r=await done(r.id);}assert.equal(r.status,'awaiting_copy',r.error);
 if(source==='copy'){assert.equal(calls.filter(c=>c.role==='xhs_page_titles').length,productionType==='text'?0:1);assert.equal(r.note.pages.map(p=>p.body).join(''),note.body);}
 if(['copy','both'].includes(source)){assert.equal(r.note.body,note.body);assert.ok(!calls.some(x=>['xhs_note','xhs_photo_note'].includes(x.role)));}
 service.confirmCopy(user,r.id,{confirmed:true});r=await done(r.id);
 if(productionType==='original'){assert.equal(r.status,'done',r.error);assert.ok(!calls.some(x=>x.role==='xhs_design'));assert.equal(r.images[0].name,r.originalPhotos[0].name);return;}
 if(source!=='copy'){assert.equal(r.status,'awaiting_image_text');service.confirmImageText(user,r.id,{confirmed:true,productionType});r=await done(r.id);}assert.equal(r.status,'awaiting_plan',r.error);assert.equal(calls.find(x=>x.role==='xhs_design').input.visualExamples.length,5);
 assert.equal(calls.some(c=>c.role==='xhs_text_pagination'),source==='copy'&&productionType==='text');
 if(source==='none'&&productionType==='images'){assert.ok(r.note.body.includes('先保存当前版本。'));assert.ok(r.note.body.includes('验证修改结果。'));assert.equal(r.copyConfirmed,JSON.stringify(r.note));assert.ok(r.imageOnlyCopy);}
 const before=r.spent;service.confirmPlan(user,r.id,{confirmed:true,mode:r.mode});r=service.owned(user.id,r.id);assert.equal(r.spent,before);assert.equal(r.status,productionType==='text'?'done':'awaiting_images');assert.equal(charges.includes(3),false);
 if(productionType==='text'){service.uploadPage(user,r.id,0,Buffer.from(photo.data.split(',')[1],'base64'));assert.ok(service.owned(user.id,r.id).publishPages[0]);}
 if(productionType==='text')assert.throws(()=>service.generate(user,r.id,{index:0,confirmedCost:3}),/确认/);
 if(productionType==='images'){assert.equal(r.imageTextMode,'none');assert.ok(r.design.pages.every(p=>p.layout==='full-bleed'));}
});
test('mixed regions keep all text panels outside art; long copy fails rather than truncates',()=>{
 for(const length of [40,100,160]){const page={heading:'具体方法',body:'做'.repeat(length)},art=visual.regionPlan(page,'balanced').art,rects=[];
  const c={measureText:t=>({width:Array.from(t).length*20}),save(){},restore(){},fillRect(...r){rects.push(r);},fillText(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}};
  const out=renderer.render(c,{page,mode:'ai',productionType:'mixed',style:'notion',layout:'balanced',version:2,imageTextMode:'full'});assert.equal(out.ok,true);
  for(const [x,y,w,h] of rects)assert.ok(x+w<=art[0]||art[0]+art[2]<=x||y+h<=art[1]||art[1]+art[3]<=y,'panel overlaps illustration');
 }
 const c={measureText:t=>({width:Array.from(t).length*20})};assert.equal(renderer.render(c,{page:{heading:'标题',body:'长'.repeat(4000)},mode:'ai',productionType:'mixed',style:'notion',layout:'dense',version:2,imageTextMode:'full'}).ok,false);
 const prompt=visual.compile({productionType:'mixed',page:{body:'具体步骤'},prompt:'节点连接图'});assert.match(prompt,/无字视觉素材/);assert.match(prompt,/不画任何文字/);assert.ok(!prompt.includes('顶部80至340'));
});
