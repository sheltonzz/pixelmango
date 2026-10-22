const test=require('node:test'),assert=require('node:assert/strict');
const {blocks,resolve}=require('../server/agents/xhs-text-pagination');
const {prepare,fits}=require('../server/agents/xhs-layout-preflight');
const {parse}=require('../server/agents/xhs-prompts');
test('long paragraph splits only between complete sentences without losing original characters',()=>{
 const body='保留原文，完整解释这一条方法。'.repeat(90)+'\n\n最后一段。';const units=blocks(body);
 assert.ok(units.length>2);assert.equal(units.join(''),require('../server/agents/xhs-copy-format').clean(body));
 for(const unit of units.slice(0,-1))assert.match(unit.trim(),/[。！？!?]$/);
 const out={pages:units.map((_,i)=>({end:i+1,heading:'方法'+i}))};
 assert.equal(resolve(out,units).map(p=>p.body).join(''),require('../server/agents/xhs-copy-format').clean(body));
 assert.deepEqual(parse('xhs_text_pagination',out,{blocks:units.map(body=>({body}))}),out);
 assert.throws(()=>resolve({pages:[{end:1,heading:'遗漏'}]},units),/遗漏/);
 assert.throws(()=>resolve({pages:[{end:2,heading:'第一页'},{end:1,heading:'倒退'}]},units),/顺序|容量/);
});
test('sentence fallback preserves text for draft and generated copy',()=>{
 const body='完整说明这一项操作的过程。'.repeat(90);
 const task={creationMode:'draft',mode:'template',productionType:'text',imageTextMode:'full',note:{pages:[{heading:'操作',body}]},design:{pages:[{layout:'balanced'}]}};
 const result=prepare(task);assert.ok(result.pages.length>1);assert.equal(result.pages.map(p=>p.body).join(''),body);
 result.pages.forEach((page,i)=>assert.ok(fits(task,page,result.designs[i])));
 assert.equal(prepare({...task,creationMode:'idea'}).pages.map(p=>p.body).join(''),body);
 assert.equal(prepare({...task,mode:'ai',productionType:'mixed'}).pages.map(p=>p.body).join(''),body);
});

test('long existing draft reaches text selection and produces a confirmable plan without image generation',async t=>{
 const {DatabaseSync}=require('node:sqlite'),{createXhs}=require('../server/agents/xiaohongshu');const db=new DatabaseSync(':memory:');t.after(()=>db.close());const calls=[];
 const service=createXhs({db,billing:{reserveCredits:()=>({}),settleCredits:()=>{}},tools:{withUser:(u,f)=>f(),image:()=>assert.fail('no image generation'),text:async(role,input)=>{calls.push(role);if(role==='xhs_text_pagination')return parse(role,{pages:input.blocks.map((_,i)=>({end:i+1,heading:'完整操作方法'+i}))},input);if(role==='xhs_draft_summary')return {title:'操作方法',body:'完整方法见图片',tags:[]};if(role==='xhs_design')return {reason:'原文排版',recommendedMode:'ai',templateStyle:'notion',pages:input.note.pages.map(()=>({layout:'dense',prompt:'文字层级清晰'}))};if(role==='xhs_reflow')return {pages:input.imagePages.map((_,i)=>({heading:'步骤'+i,prompt:'文字清晰分段'}))};throw Error(role);}}});
 const body='完整说明这一项操作的过程。'.repeat(90),r={id:'long',userId:'u',kind:'task',creationMode:'draft',briefConfirmed:true,materialSource:'copy',status:'failed',sourceNote:{title:'操作方法',body,tags:[]},brief:'原文仅文字展示',spent:0,budget:30,events:[],images:{},publishPages:{}};
 db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(r.id,r.userId,r.kind,JSON.stringify(r));
 async function wait(){for(let i=0;i<100;i++){const r=service.owned('u','long');if(r.status!=='running')return r;await new Promise(r=>setTimeout(r,2));}throw Error('timeout');}
 service.resume({id:'u'},'long',{});let done=await wait();assert.equal(done.status,'awaiting_image_text',done.error);
 service.confirmImageText({id:'u'},'long',{confirmed:true,productionType:'text'});done=await wait();assert.equal(done.status,'awaiting_copy',done.error);
 service.confirmCopy({id:'u'},'long',{confirmed:true});done=await wait();assert.equal(done.status,'awaiting_plan',done.error);assert.equal(done.note.pages.map(p=>p.body).join(''),body);assert.ok(done.note.pages.length>1);assert.notEqual(done.confirmedPlan,true);assert.equal(calls.filter(x=>x==='xhs_text_pagination').length,1);
});
