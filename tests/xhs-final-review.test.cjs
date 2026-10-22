const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite'),{createXhs}=require('../server/agents/xiaohongshu'),{reviewFingerprint}=require('../server/agents/xhs-review');
test('text review does not require or read images; later upload preserves approval',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'xhs-final-')),db=new DatabaseSync(':memory:'),calls=[];t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 const bytes=Buffer.from([137,80,78,71,13,10,26,10,1]);
 const tools={assetPath:x=>path.join(dir,x.name),withUser:(u,f)=>f(),text:async(role,input)=>{calls.push({role,input});return {summary:'图片和文字一致',blockingIssues:[],suggestions:['可选：标题可以更有吸引力']};}};
 const service=createXhs({db,tools,billing:{reserveCredits:()=>({}),settleCredits:()=>{}},browserPublisher:{status:()=>({connected:true}),publish:async()=>{throw Error('no real publish');}}});
 const r={id:'a',userId:'u',kind:'task',status:'awaiting_images',mode:'template',productionType:'text',confirmedPlan:true,budget:30,spent:0,brief:'测试',note:{title:'测试标题',body:'发布简介',tags:[],pages:[{heading:'第一步',body:'完整正文'}]},design:{pages:[{layout:'dense',prompt:'纯文字'}]},events:[],images:{},publishPages:{}};
 r.review={kind:'preflight',approved:true,blockingIssues:[],fingerprint:reviewFingerprint(r)};db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(r.id,r.userId,r.kind,JSON.stringify(r));
 await assert.rejects(service.publish({id:'u'},'a',{confirmed:true}),/成品尚未审核|请先完成图文并确认本次发布/);
 service.audit({id:'u'},'a',{confirmedCost:1});
 for(let i=0;i<100&&service.owned('u','a').status==='running';i++)await new Promise(r=>setTimeout(r,2));
 const reviewed=service.owned('u','a');assert.equal(reviewed.review.kind,'final');assert.equal(reviewed.review.approved,true);assert.deepEqual(reviewed.review.suggestions,['可选：标题可以更有吸引力']);assert.equal(calls.length,1);assert.equal(calls[0].input.visionImages,undefined);assert.deepEqual(reviewed.publishPages,{});assert.equal(calls[0].input.note.pages[0].body,'完整正文');
 const same=service.uploadPage({id:'u'},'a',0,bytes);assert.equal(same.review.fingerprint,reviewed.review.fingerprint);
 const changed=service.uploadPage({id:'u'},'a',0,Buffer.concat([bytes,Buffer.from([2])]));assert.equal(changed.review.fingerprint,reviewed.review.fingerprint);assert.equal(require('../server/agents/xhs-review').currentReview(changed),true);changed.note.body+='新内容';assert.equal(require('../server/agents/xhs-review').currentReview(changed),false);
});

test('resume text-only failure returns to done, not awaiting images',()=>{const db=new DatabaseSync(':memory:');try{const service=createXhs({db,tools:{},billing:{}});const r={id:'resume',userId:'u',kind:'task',status:'failed',confirmedPlan:true,mode:'template',creationMode:'draft',error:'上次审核失败',note:{pages:[{heading:'标题',body:'正文'}]},events:[]};db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(r.id,r.userId,r.kind,JSON.stringify(r));const done=service.resume({id:'u'},r.id,{});assert.equal(done.status,'done');assert.equal(done.error,'');}finally{db.close();}});
