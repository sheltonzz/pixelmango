const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createXhs}=require('../server/agents/xiaohongshu');
const {parse}=require('../server/agents/xhs-prompts');
const {campaignPrompt}=require('../server/agents/xhs-poster-composition');

test('campaign icons follow known facts and ignore placeholders',()=>{
 const prompt=campaignPrompt({subject:'语言工作坊',heading:'商务英语工作坊',body:'线下交流｜3小时\n时间：11月14日\n地点：待补充\n费用：99元/人\n行动：扫码报名',style:{name:'清新',prompt:'柔和光影'},palette:['#fff','#132','#f90'],componentStyle:'layered-editorial'});
 assert.match(prompt,/三枚完整可辨识的主题图标/);
 assert.match(prompt,/图标的全部轮廓必须位于 y=1045–1115/);
 assert.match(prompt,/1160–1244 像素由程序叠加三列文字卡片/);
 assert.match(prompt,/不生成任何文字/);
 assert.doesNotMatch(prompt,/抽象短线/);
 assert.match(prompt,/图标表达[^。]*时间：11月14日/);
 assert.match(prompt,/图标表达[^。]*费用：99元\/人/);
 assert.doesNotMatch(prompt,/图标表达[^。]*待补充/);
 assert.doesNotMatch(prompt,/图标表达[^。]*扫码报名/);
});

test('campaign image prompt removes lettering instructions from selected style',()=>{
 const prompt=campaignPrompt({subject:'英语课堂',heading:'英语工作坊',body:'课程体验\n地点：教室',style:{name:'粉笔黑板',prompt:'深绿黑板、彩色粉笔线、浅色文字高对比'},palette:['#123','#fff'],componentStyle:'layered-editorial'});
 assert.match(prompt,/浅色图形高对比/);
 assert.doesNotMatch(prompt,/浅色文字高对比|抽象短线/);
 assert.match(prompt,/纸页、屏幕和黑板只放图片、插画、抽象图形、色块或纯留白/);
});

test('single poster keeps one page through brief, copy and visual confirmation',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const calls=[],images=[];
 const tools={withUser:(user,work)=>work(),image:async(prompt,taskId,userId,suffix,style,options)=>{images.push({prompt,options});return {name:`${taskId}_r1_a0.png`,mime:'image/png',ownerId:userId};},text:async(role,input)=>{
  calls.push({role,input});
  if(role==='xhs_fact_plan'||role==='xhs_writer_fact_plan')return {needsSearch:false,query:'',reason:'不需要检索',focus:[]};
  if(role==='xhs_brief')return {brief:'为咖啡店做一张新品海报，时间待补充'};
  if(role==='xhs_note')return {title:'新品试饮预告',body:'本周来看看新品。时间和地点待补充。',tags:['咖啡'],pages:[{heading:'新品试饮',body:'新口味上市\n时间：待补充\n地点：待补充'}]};
  if(role==='xhs_design')return {reason:'单张海报突出新品和行动信息',recommendedMode:'ai',templateStyle:'notion',pages:[{prompt:'咖啡杯与暖色光影',layout:'balanced',componentStyle:'floating-screens'}]};
  throw new Error('不应调用 '+role);
 }};
 const user={id:'alice'};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}});
 async function settled(id){for(let i=0;i<100;i++){const row=service.owned(user.id,id);if(row.status!=='running')return row;await new Promise(resolve=>setTimeout(resolve,2));}throw new Error('等待任务超时');}
 let row=service.createTask(user,{creationMode:'poster',posterLayout:'brand',brief:'为咖啡店制作新品试饮海报',budget:20,confirmed:true});
 row=await settled(row.id);assert.equal(row.status,'awaiting_brief');
 service.confirmBrief(user,row.id,{confirmed:true});row=await settled(row.id);
 assert.equal(row.status,'awaiting_copy');assert.equal(row.note.pages.length,1);assert.equal(row.creationBrief.pageCount,1);
 assert.equal(row.materialSource,'none');assert.ok(!calls.some(x=>x.role==='xhs_intake'));
 service.confirmCopy(user,row.id,{confirmed:true});row=await settled(row.id);
 assert.equal(row.status,'awaiting_plan');assert.equal(row.design.pages.length,1);assert.equal(row.mode,'ai');
 assert.throws(()=>service.confirmPlan(user,row.id,{confirmed:true,mode:'ai-full'}),/海报使用/);
 row=service.confirmPlan(user,row.id,{confirmed:true,mode:'ai'});assert.equal(row.status,'awaiting_images');
 service.generate(user,row.id,{index:0,confirmedCost:3});row=await settled(row.id);
 assert.equal(row.status,'done');assert.equal(images.length,1);
 assert.match(images[0].prompt,/3:4 竖版品牌宣传海报视觉底图/);assert.match(images[0].prompt,/1080×1440 为基准/);assert.equal(images[0].options.portrait,true);assert.equal(images[0].options.outputSize,undefined);
 assert.match(images[0].prompt,/悬浮内容屏幕/);assert.match(images[0].prompt,/两列文字卡片/);assert.equal(row.posterLayout,'brand');
 assert.doesNotMatch(images[0].prompt,/图标表达[^。]*待补充/);
 assert.equal(row.generationPrompts[0].posterVisualMode,'campaign');
 assert.equal(row.design.pages[0].componentStyle,'floating-screens');
 assert.equal(calls.find(x=>x.role==='xhs_note').input.creationMode,'poster');
 assert.equal(calls.find(x=>x.role==='xhs_note').input.posterLayout,'brand');
 assert.equal(calls.find(x=>x.role==='xhs_design').input.creationMode,'poster');
 assert.equal(calls.find(x=>x.role==='xhs_design').input.posterLayout,'brand');
 const changed=service.posterSettings(user,row.id,{layout:'photo',font:'serif'});
 assert.equal(changed.posterLayout,'photo');assert.equal(changed.posterFont,'serif');
 assert.throws(()=>service.posterSettings(user,row.id,{layout:'invalid',font:'serif'}),/无效/);
});

test('poster copy parser rejects multiple pages and long copy',()=>{
 const valid={title:'海报',body:'发布文案',tags:[],pages:[{heading:'主标题',body:'短文案'}]};
 assert.equal(parse('xhs_note',valid,{creationMode:'poster',imageTextMode:'full'}).pages.length,1);
 assert.throws(()=>parse('xhs_note',{...valid,pages:[...valid.pages,...valid.pages]},{creationMode:'poster',imageTextMode:'full'}),/海报须为1页/);
 assert.throws(()=>parse('xhs_note',{...valid,pages:[{heading:'主标题',body:'字'.repeat(161)}]},{creationMode:'poster',imageTextMode:'full'}));
});

test('poster logo and QR are stored for the owning user only',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'xhs-poster-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const tools={withUser:(user,work)=>work(),assetPath:asset=>path.join(dir,asset.ownerId,asset.name),text:async(role)=>{
  if(role==='xhs_fact_plan')return {needsSearch:false,query:'',reason:'无须检索',focus:[]};
  if(role==='xhs_brief')return {brief:'制作海报'};
  throw new Error(role);
 }};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}});
 const owner={id:'alice'},stranger={id:'bob'};
 const row=service.createTask(owner,{creationMode:'poster',brief:'制作门店海报',budget:20,confirmed:true});
 for(let i=0;i<50&&service.owned(owner.id,row.id).status==='running';i++)await new Promise(resolve=>setTimeout(resolve,2));
 fs.mkdirSync(path.join(dir,owner.id));
 const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(16)]);
 const saved=service.uploadPosterAsset(owner,row.id,'qr',png,'image/png');
 assert.equal(saved.posterAssets.qr.ownerId,owner.id);
 assert.equal(fs.readFileSync(service.posterAsset(owner,row.id,'qr').path).length,png.length);
 assert.throws(()=>service.posterAsset(stranger,row.id,'qr'),/记录不存在/);
 assert.throws(()=>service.uploadPosterAsset(stranger,row.id,'qr',png,'image/png'),/记录不存在/);
 service.removePosterAsset(owner,row.id,'qr');
 assert.throws(()=>service.posterAsset(owner,row.id,'qr'),/海报素材不存在/);
});
