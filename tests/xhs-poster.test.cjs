const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createXhs}=require('../server/agents/xiaohongshu');
const {parse}=require('../server/agents/xhs-prompts');



test('invitation variables survive reload and drive first generation and regeneration',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const spec=require('../public/templates/xiaohongshu/invitation');
 const prompts=[];
 const tools={withUser:(u,fn)=>fn(),image:async prompt=>{prompts.push(prompt);return {name:'card-'+prompts.length+'.png',mime:'image/png'};}};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}});
 const user={id:'alice'},id='invitation-test';
 const row={id,userId:user.id,kind:'task',status:'awaiting_plan',brief:spec.exampleRequest,events:[],images:{},budget:20,spent:0,visualVersion:2,templateStyle:'notion',mode:'ai',creationMode:'poster',posterLayout:'invitation',note:{title:'邀请',body:'分享会邀约',tags:[],pages:[{heading:'灵感小聚',body:'线上分享会'}]},design:{pages:[{prompt:'分享会',layout:'balanced'}]}};
 db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(id,user.id,'task',JSON.stringify(row));
 for(const variables of [spec.example,{invitation_brief:'同学聚餐',main_text:'一起吃饭',visual_style:''}]){
  const saved=await service.confirmPlan(user,id,{confirmed:true,mode:'ai',invitationVariables:variables});
  assert.equal(saved.status,'awaiting_images');
  assert.deepEqual(service.owned(user.id,id).invitationVariables,variables);
  service.generateAll(user,id,{confirmedCost:3});
  for(let i=0;i<100&&service.owned(user.id,id).status==='running';i++)await new Promise(resolve=>setTimeout(resolve,2));
  assert.equal(service.owned(user.id,id).images[0].posterVisualMode,'invitation-card');
  assert.equal(prompts.at(-1),spec.compile(variables));
 }
});


test('single poster keeps one page through brief, copy and visual confirmation',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const calls=[],images=[];
 const tools={withUser:(user,work)=>work(),image:async(prompt,taskId,userId,suffix,style,options)=>{images.push({prompt,options});return {name:`${taskId}_r1_a0.png`,mime:'image/png',ownerId:userId};},text:async(role,input)=>{
  calls.push({role,input});
  if(role==='xhs_fact_plan'||role==='xhs_writer_fact_plan')return {needsSearch:false,query:'',reason:'不需要检索',focus:[]};
  if(role==='xhs_brief')return {brief:'为咖啡店做一张新品海报，时间待补充'};
  if(role==='xhs_note')return {title:'新品试饮预告',body:'本周来看看新品。时间和地点待补充。',tags:['咖啡'],pages:[{heading:'新品试饮',body:'新口味上市\n时间：待补充\n地点：待补充'}]};
  if(role==='xhs_design')return {reason:'单张海报突出新品和行动信息',recommendedMode:'ai',templateStyle:'notion',pages:[{prompt:'咖啡杯与暖色光影',layout:'balanced'}]};
  throw new Error('不应调用 '+role);
 }};
 const user={id:'alice'};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}});
 async function settled(id){for(let i=0;i<100;i++){const row=service.owned(user.id,id);if(row.status!=='running')return row;await new Promise(resolve=>setTimeout(resolve,2));}throw new Error('等待任务超时');}
 let row=service.createTask(user,{creationMode:'poster',posterLayout:'photo',brief:'为咖啡店制作新品试饮海报',budget:20,confirmed:true});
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
 assert.match(images[0].prompt,/1080×1440/);assert.match(images[0].prompt,/无字主视觉/);assert.equal(row.posterLayout,'photo');
 assert.equal(calls.find(x=>x.role==='xhs_note').input.creationMode,'poster');
 assert.equal(calls.find(x=>x.role==='xhs_note').input.posterLayout,'photo');
 assert.equal(calls.find(x=>x.role==='xhs_design').input.creationMode,'poster');
 assert.equal(calls.find(x=>x.role==='xhs_design').input.posterLayout,'photo');
 const changed=service.posterSettings(user,row.id,{layout:'photo',font:'serif'});
 assert.equal(changed.posterLayout,'photo');assert.equal(changed.posterFont,'serif');
 assert.throws(()=>service.posterSettings(user,row.id,{layout:'invalid',font:'serif'}),/无效/);
});

test('coach asks for the delivery type when unclear, then confirms poster in the brief',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const calls=[];
 const tools={withUser:(user,work)=>work(),text:async(role,input)=>{
  calls.push({role,input});
  if(role==='xhs_intake')return /用户补充：单张海报/.test(input.brief)
   ?{route:'direct',creationType:'poster',guidance:'制作单张海报',keyword:'咖啡',needsResearch:false}
   :{route:'clarify',guidance:'需要确认交付形式',keyword:'咖啡',needsResearch:false,question:'想制作图文笔记，还是单张海报？'};
  if(role==='xhs_fact_plan')return {needsSearch:false,query:'',reason:'无需检索',focus:[]};
  if(role==='xhs_brief')return {brief:'交付形式：单张海报。制作咖啡新品海报。',creationType:'poster',question:''};
  throw Error(role);
 }};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}}),user={id:'alice'};
 async function settled(id){for(let i=0;i<100;i++){const row=service.owned(user.id,id);if(row.status!=='running')return row;await new Promise(resolve=>setTimeout(resolve,2));}throw Error('等待任务超时');}
 let row=service.createTask(user,{brief:'为咖啡店做新品宣传',budget:20,confirmed:true});row=await settled(row.id);
 assert.equal(row.status,'awaiting_input');assert.match(row.intake.question,/图文笔记.*单张海报/);assert.equal(row.note,undefined);
 service.answerBrief(user,row.id,{confirmed:true,answer:'单张海报'});row=await settled(row.id);
 assert.equal(row.status,'awaiting_brief');assert.equal(row.creationMode,'poster');assert.equal(row.creationBrief.pageCount,1);
 assert.equal(row.coachBrief.creationType,'poster');assert.equal(row.materialSource,'none');
 assert.equal(calls.filter(call=>call.role==='xhs_intake').length,2);
 assert.equal(calls.find(call=>call.role==='xhs_brief').input.creationType,'poster');
});

test('explicit poster request is routed by the coach without a start-page choice',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const tools={withUser:(user,work)=>work(),text:async(role,input)=>{
  if(role==='xhs_intake')return {route:'direct',creationType:'poster',guidance:'单张海报',keyword:'咖啡',needsResearch:false};
  if(role==='xhs_fact_plan')return {needsSearch:false,query:'',reason:'无需检索',focus:[]};
  if(role==='xhs_brief')return input.feedback?{brief:'交付形式：图文笔记。制作新品试饮笔记。',creationType:'note',question:''}:{brief:'交付形式：单张海报。制作新品试饮海报。',creationType:'poster',question:''};
  throw Error(role);
 }};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}}),user={id:'alice'};
 let row=service.createTask(user,{brief:'为咖啡店制作单张新品试饮海报',budget:20,confirmed:true});
 for(let i=0;i<100&&service.owned(user.id,row.id).status==='running';i++)await new Promise(resolve=>setTimeout(resolve,2));
 row=service.owned(user.id,row.id);
 assert.equal(row.status,'awaiting_brief');assert.equal(row.creationMode,'poster');assert.equal(row.creationBrief.pageCount,1);
 service.adjustBrief(user,row.id,{feedback:'改为图文笔记'});
 for(let i=0;i<100&&service.owned(user.id,row.id).status==='running';i++)await new Promise(resolve=>setTimeout(resolve,2));
 row=service.owned(user.id,row.id);
 assert.equal(row.status,'awaiting_brief');assert.equal(row.creationMode,'idea');assert.equal(row.coachBrief.creationType,'note');
});

test('inferred poster reaches the generated image after all confirmations',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const calls=[];
 const tools={withUser:(user,work)=>work(),image:async(prompt,id,userId)=>({name:`${id}_poster.png`,mime:'image/png',ownerId:userId}),text:async(role,input)=>{
  calls.push(role);
  if(role==='xhs_intake')return {route:'direct',creationType:'poster',guidance:'制作试饮海报',keyword:'咖啡',needsResearch:false};
  if(role==='xhs_fact_plan'||role==='xhs_writer_fact_plan')return {needsSearch:false,query:'',reason:'无须检索',focus:[]};
  if(role==='xhs_brief')return {brief:'交付形式：单张海报。突出咖啡新品试饮。',creationType:'poster',question:''};
  if(role==='xhs_note')return {title:'新品试饮',body:'咖啡新品试饮，时间和地点待补充。',tags:['咖啡'],pages:[{heading:'新品试饮',body:'欢迎体验\n时间：待补充\n地点：待补充'}]};
  if(role==='xhs_design')return {reason:'单张海报突出新品',recommendedMode:'ai',templateStyle:'notion',pages:[{prompt:'咖啡杯与暖光',layout:'balanced'}]};
  throw Error(role);
 }};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}}),user={id:'alice'};
 async function settled(id){for(let i=0;i<100;i++){const row=service.owned(user.id,id);if(row.status!=='running')return row;await new Promise(resolve=>setTimeout(resolve,2));}throw Error('等待任务超时');}
 let row=service.createTask(user,{brief:'制作一张咖啡新品试饮海报',budget:20,confirmed:true});row=await settled(row.id);
 assert.equal(row.status,'awaiting_brief');
 service.confirmBrief(user,row.id,{confirmed:true});row=await settled(row.id);
 assert.equal(row.status,'awaiting_copy');assert.equal(row.note.pages.length,1);
 service.confirmCopy(user,row.id,{confirmed:true});row=await settled(row.id);
 assert.equal(row.status,'awaiting_plan');assert.equal(row.design.pages.length,1);
 row=service.confirmPlan(user,row.id,{confirmed:true,mode:'ai'});assert.equal(row.status,'awaiting_images');
 service.generate(user,row.id,{index:0,confirmedCost:3});row=await settled(row.id);
 assert.equal(row.status,'done');assert.ok(row.images[0]);assert.ok(calls.includes('xhs_intake'));
});

test('inferred note continues through materials, copy and visual plan',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 let running=0,peak=0,attempts=0;
 const tools={withUser:(user,work)=>work(),image:async(prompt,id,userId,suffix)=>{
  const attempt=++attempts;
  peak=Math.max(peak,++running);
  await new Promise(resolve=>setTimeout(resolve,5));
  running--;
  if(attempt===2)throw Error('测试单页失败');
  return {name:id+'_'+suffix+'.png',mime:'image/png',ownerId:userId};
 },text:async role=>{
  if(role==='xhs_intake')return {route:'direct',creationType:'note',guidance:'英语学习方法',keyword:'英语学习',needsResearch:false};
  if(role==='xhs_fact_plan'||role==='xhs_writer_fact_plan')return {needsSearch:false,query:'',reason:'无须检索',focus:[]};
  if(role==='xhs_brief')return {brief:'交付形式：图文笔记。三页英语学习方法。',creationType:'note',question:''};
  if(role==='xhs_note')return {title:'英语学习方法',body:'分享三种学习方法。',tags:['英语'],pages:[1,2,3].map(i=>({heading:'方法'+i,body:'每天练习并记录反馈。'}))};
  if(role==='xhs_prompt_rewrite')return {pages:[1,2,3].map(i=>({prompt:'粗轮廓学习场景'+i}))};
  if(role==='xhs_design')return {reason:'三页各讲一个方法',recommendedMode:'ai',templateStyle:'notion',pages:[1,2,3].map(i=>({prompt:'学习场景'+i,layout:'balanced'}))};
  if(role==='xhs_review')return {summary:'通过',blockingIssues:[],suggestions:[]};
  throw Error(role);
 }};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}}),user={id:'alice'};
 async function settled(id){for(let i=0;i<100;i++){const row=service.owned(user.id,id);if(row.status!=='running')return row;await new Promise(resolve=>setTimeout(resolve,2));}throw Error('等待任务超时');}
 let row=service.createTask(user,{brief:'做三页英语学习方法图文笔记',budget:30,confirmed:true,useHot:false});row=await settled(row.id);
 assert.equal(row.status,'awaiting_brief');assert.equal(row.creationMode,'idea');
 service.confirmBrief(user,row.id,{confirmed:true});row=await settled(row.id);
 assert.equal(row.status,'awaiting_materials');
 service.selectMaterials(user,row.id,{confirmed:true,source:'none'});row=await settled(row.id);
 assert.equal(row.status,'awaiting_copy');assert.equal(row.note.pages.length,3);
 service.confirmCopy(user,row.id,{confirmed:true});row=await settled(row.id);
 assert.equal(row.status,'awaiting_image_text');
 service.confirmImageText(user,row.id,{confirmed:true,productionType:'mixed'});row=await settled(row.id);
 assert.equal(row.status,'awaiting_plan');assert.equal(row.design.pages.length,3);assert.equal(row.mode,'ai-full');
 row=await service.confirmPlan(user,row.id,{confirmed:true,mode:'ai',templateStyle:'pop',palette:'coffee'});assert.match(row.design.pages[0].prompt,/粗轮廓学习场景/);assert.equal(row.status,'awaiting_images');
 const before=row.spent;
 service.generateAll(user,row.id,{confirmedCost:9});row=await settled(row.id);
 assert.equal(row.status,'failed');assert.equal(peak,3);assert.deepEqual(Object.keys(row.images),['0','2']);assert.equal(row.spent,before+6);
 service.generateAll(user,row.id,{confirmedCost:3});row=await settled(row.id);
 assert.equal(attempts,4);assert.equal(row.spent,before+9);
 assert.equal(row.status,'done');assert.equal(Object.keys(row.images).length,3);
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
 service.posterSettings(owner,row.id,{layout:'photo',font:'system',assetPositions:{qr:'bottom-left'}});
 service.posterSettings(owner,row.id,{layout:'photo',font:'system',assetPositions:{logo:'top-right'}});
 assert.deepEqual(service.owned(owner.id,row.id).posterAssetPositions,{qr:'bottom-left',logo:'top-right'});
 assert.throws(()=>service.posterSettings(owner,row.id,{layout:'photo',font:'system',assetPositions:{qr:'outside'}}),/素材位置无效/);
 assert.equal(fs.readFileSync(service.posterAsset(owner,row.id,'qr').path).length,png.length);
 assert.throws(()=>service.posterAsset(stranger,row.id,'qr'),/记录不存在/);
 assert.throws(()=>service.uploadPosterAsset(stranger,row.id,'qr',png,'image/png'),/记录不存在/);
 service.removePosterAsset(owner,row.id,'qr');
 assert.throws(()=>service.posterAsset(owner,row.id,'qr'),/海报素材不存在/);
});
