const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createXhs}=require('../server/agents/xiaohongshu');
const {roleOwner}=require('../server/agents/registry');
for(const proposedCount of [3,4])test('confirmation gates and visual proposal '+proposedCount,async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());const calls=[];
 const note={title:'旅行介绍',body:'发布正文',tags:[],pages:[1,2,3].map(i=>({heading:'景点'+i,body:'真实内容'+i}))};
 const tools={withUser:(u,f)=>f(),text:async(role,input)=>{calls.push({role,input});switch(role){case 'xhs_writer_fact_plan':case 'xhs_fact_plan':return {needsSearch:false,query:'',reason:'用户已提供必要事实',focus:[]};case 'xhs_intake':return {route:'direct',creationType:'note',guidance:'面向旅行者',keyword:'旅行',needsResearch:false};case 'xhs_brief':return {question:input.feedback?'':'这篇介绍面向哪类读者？',brief:input.feedback?'调整为初学者可理解的旅行介绍':'制作三页旅行介绍，保留真实信息'};case 'xhs_note':return structuredClone(note);case 'xhs_review':return {summary:'通过',blockingIssues:[],suggestions:[]};case 'xhs_revision':return {...structuredClone(note),pages:input.feedback.includes('改为4页')?[...note.pages,{heading:'景点4',body:'真实内容4'}]:note.pages,body:'按要求修改后的正文'};case 'xhs_design':return {reason:'三处景点适合三页，各页一个重点',recommendedMode:'ai',templateStyle:'notion',pages:Array.from({length:Math.max(proposedCount,input.note.pages.length)},(_,i)=>({prompt:'第'+(i+1)+'页景点示意',layout:'balanced',coreMessage:'景点'+(i+1)}))};default:throw Error(role);}}};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}}),user={id:'alice'};
 async function settle(id){for(let i=0;i<100;i++){const r=service.owned(user.id,id);if(r.status!=='running')return r;await new Promise(r=>setTimeout(r,2));}throw Error('timeout');}
 let r=service.createTask(user,{brief:'制作旅行介绍',budget:30,confirmed:true});r=await settle(r.id);
 assert.equal(r.status,'awaiting_brief');assert.ok(!calls.some(c=>c.role==='xhs_note'));assert.equal(roleOwner('xhs_brief'),'xhs_coach');
 assert.throws(()=>service.confirmBrief(user,r.id,{confirmed:false}));
 service.adjustBrief(user,r.id,{feedback:'面向初学者'});r=await settle(r.id);assert.equal(r.status,'awaiting_brief');assert.match(r.coachBrief.brief,/初学者/);assert.equal(r.coachBrief.question,'');assert.equal(calls.find(c=>c.role==='xhs_brief'&&c.input.feedback).input.previousQuestion,'这篇介绍面向哪类读者？');
 service.confirmBrief(user,r.id,{confirmed:true});r=await settle(r.id);assert.equal(r.status,'awaiting_materials');
 service.selectMaterials(user,r.id,{confirmed:true,source:'none'});r=await settle(r.id);assert.equal(r.status,'awaiting_copy');assert.equal(r.design,undefined);assert.match(calls.find(c=>c.role==='xhs_note').input.creationBrief.request,/初学者/);
 service.adjustCopy(user,r.id,{feedback:'正文语气自然一些'});r=await settle(r.id);assert.equal(r.status,'awaiting_copy');assert.match(r.note.body,/修改后/);assert.ok(!calls.some(c=>c.role==='xhs_design'));
 service.confirmCopy(user,r.id,{confirmed:true});r=await settle(r.id);assert.equal(r.status,'awaiting_image_text');service.confirmImageText(user,r.id,{confirmed:true,productionType:'mixed'});r=await settle(r.id);if(proposedCount===4){assert.equal(r.status,'awaiting_visual_pages');assert.equal(r.visualProposal.pages.length,4);assert.throws(()=>service.confirmPlan(user,r.id,{confirmed:true,mode:'ai'}));service.confirmVisualPages(user,r.id,{confirmed:true});r=await settle(r.id);assert.equal(r.status,'awaiting_copy');assert.equal(r.note.pages.length,4);service.confirmCopy(user,r.id,{confirmed:true});r=await settle(r.id);}assert.equal(r.status,'awaiting_plan');assert.equal(r.design.pages.length,proposedCount);
 assert.throws(()=>service.generate(user,r.id,{index:1,confirmedCost:3}),/确认/);
 service.confirmPlan(user,r.id,{confirmed:true,mode:'ai'});assert.equal(service.owned(user.id,r.id).confirmedPlan,true);
});
