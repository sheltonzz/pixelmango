const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createXhs}=require('../server/agents/xiaohongshu');
function fixture(t,{searchFails=false,wrongBrief=false,verify=false}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());const calls=[],searches=[];
 const source={title:'官方概念介绍',url:'https://example.com/official',content:'自然语言驱动 AI 生成与迭代代码'};
 const note={title:'Vibe Coding操作技巧',body:'说明定义、使用场景和限制',tags:[],pages:[1,2,3].map(i=>({heading:'方法'+i,body:'具体操作与例子'}))};
 const tools={withUser:(u,f)=>f(),skillEnabled:()=>true,search:async query=>{searches.push(query);if(searchFails)throw Error('搜索暂不可用');return [source];},text:async(role,input)=>{
  calls.push({role,input});switch(role){
   case 'xhs_intake':return {route:'direct',creationType:'note',guidance:'技术方法',keyword:'Vibe Coding',needsResearch:false};
   case 'xhs_writer_fact_plan':case 'xhs_fact_plan':return {needsSearch:!input.feedback?.includes('语气'),query:'Vibe Coding 原始定义与实际流程',reason:'专业概念须核实',focus:['定义与适用条件']};
   case 'xhs_brief':return {brief:input.briefCorrection?'纠正后的简报：自然语言驱动AI编程':'简报：Vibe Coding定义与可执行技巧'};
   case 'xhs_note':return structuredClone(note);
   case 'xhs_revision':return {...structuredClone(note),body:'增加了具体示例'};
   case 'xhs_review':if(wrongBrief&&!input.creationBrief.request.includes('纠正后'))return {summary:'简报概念错误',briefIssues:['不能把AI编程误认为调节工作氛围'],blockingIssues:[],suggestions:[]};if(verify&&!input.verificationAttempted)return {summary:'需补查',blockingIssues:[],suggestions:[],verificationNeeded:true,verificationQuery:'官方概念定义核实'};return {summary:'准确',blockingIssues:[],suggestions:[]};
   case 'xhs_design':return {reason:'三页三重点',recommendedMode:'ai',templateStyle:'notion',pages:note.pages.map(()=>({prompt:'具体视觉',layout:'balanced'}))};
   default:throw Error(role);
  }
 }};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}}}),user={id:'alice'};
 async function done(id){for(let i=0;i<100;i++){const r=service.owned(user.id,id);if(r.status!=='running')return r;await new Promise(r=>setTimeout(r,2));}throw Error('timeout');}
 async function start(budget=60){let r=service.createTask(user,{brief:'写Vibe Coding技巧',budget,confirmed:true});r=await done(r.id);return r;}
 async function write(r){service.confirmBrief(user,r.id,{confirmed:true});r=await done(r.id);service.selectMaterials(user,r.id,{confirmed:true,source:'none'});return done(r.id);}
 async function audit(r){r.confirmedPlan=true;r.mode='template';r.status='done';delete r.review;db.prepare('UPDATE xhs_records SET payload=? WHERE id=?').run(JSON.stringify(r),r.id);service.audit(user,r.id,{confirmedCost:1});return done(r.id);}
 return {service,user,calls,searches,done,start,write,audit};
}
test('technical terms trigger real research before brief; sources reach writer and reviewer; revisions re-evaluate',async t=>{
 const f=fixture(t);let r=await f.start();assert.equal(r.status,'awaiting_brief');assert.equal(f.searches.length,1);
 assert.equal(f.calls.find(c=>c.role==='xhs_brief').input.externalReferences.length,1);
 r=await f.write(r);assert.equal(r.status,'awaiting_copy');assert.equal(f.searches.length,1);assert.equal(f.calls.find(c=>c.role==='xhs_note').input.externalReferences.length,1);
 f.service.adjustCopy(f.user,r.id,{feedback:'增加新的实操技巧'});r=await f.done(r.id);assert.equal(f.searches.length,1);assert.equal(r.status,'awaiting_copy');assert.ok(f.calls.some(c=>c.role==='xhs_writer_fact_plan'&&c.input.sharedSources.length));
 f.service.adjustCopy(f.user,r.id,{feedback:'只改语气'});await f.done(r.id);assert.equal(f.searches.length,1);
});
test('failed research is explicitly passed into brief and never recorded as successful sources',async t=>{
 const f=fixture(t,{searchFails:true}),r=await f.start();assert.equal(r.factResearch.sources.length,0);assert.match(r.writerReferencesWarning,/失败/);assert.match(f.calls.find(c=>c.role==='xhs_brief').input.referenceWarning,/失败/);
});
test('final review keeps unsupported brief claims blocked rather than inventing evidence',async t=>{
 const f=fixture(t,{wrongBrief:true});let r=await f.write(await f.start());r=await f.audit(r);assert.equal(r.review.approved,false);assert.ok(r.review.blockingIssues.some(x=>x.includes('概念错误')||x.includes('工作氛围')));
});

test('review requests execute one real supplemental search before re-review',async t=>{
 const f=fixture(t,{verify:true});let r=await f.write(await f.start());r=await f.audit(r);assert.equal(r.status,'done');assert.equal(f.searches.length,2);assert.ok(f.calls.some(c=>c.role==='xhs_review'&&c.input.verificationAttempted));
});

test('budget pause preserves completed research decision and resumes without charging it again',async t=>{
 const f=fixture(t);let r=await f.start(3);assert.equal(r.status,'failed');assert.match(r.error,/预算不足/);assert.equal(r.spent,3);assert.equal(f.searches.length,1);
 f.service.updateBudget(f.user,r.id,{budget:30,confirmed:true});f.service.resume(f.user,r.id,{});r=await f.done(r.id);assert.equal(r.status,'awaiting_brief');assert.equal(f.calls.filter(c=>c.role==='xhs_fact_plan').length,1);assert.equal(f.searches.length,1);assert.equal(r.spent,4);
});
