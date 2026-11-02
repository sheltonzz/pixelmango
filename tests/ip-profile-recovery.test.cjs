const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {parse}=require('../server/agents/xhs-prompts');
const {createXhs}=require('../server/agents/xiaohongshu');
const ops=require('../server/admin-operations');
const core={persona:'有产品经验的技术爱好者',audience:'刚接触AI的普通读者',value:'讲解实际操作方法'};
test('optional profile facts get explicit placeholders; core omissions prompt instead of inventing a card',()=>{
 const result=parse('xhs_profile',{reply:'请确认',ready:true,card:core});
 assert.equal(result.ready,true);assert.equal(result.card.resources,'待补充');assert.equal(result.card.hypotheses,'待补充');assert.equal(result.card.name,'未命名 IP');
 const missing=parse('xhs_profile',{reply:'信息足够',ready:true,card:{}});
 assert.equal(missing.ready,false);assert.equal(missing.card,null);assert.equal(missing.reply.split('\n').length,3);
 assert.equal(parse('xhs_profile',{reply:'请确认',ready:true,card:{...core,persona:'【待补充：经历】'}}).ready,false);
});
test('schema repair receives exact invalid field names',()=>{
 assert.throws(()=>parse('xhs_profile',{ready:true,card:core}),/reply/);
 assert.throws(()=>parse('xhs_profile',{reply:'请确认',ready:true,card:{...core,resources:[]}}),/card.resources/);
 assert.throws(()=>parse('xhs_profile',{reply:'请确认',ready:true,card:null}),/card/);
 assert.throws(()=>parse('xhs_profile',{reply:'请确认',ready:'true',card:core}),/ready/);
});
test('failed followup preserves draft and confirmed versions, refunds, and is reported after recovery',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE users(id TEXT,username TEXT,is_guest INTEGER,created_at TEXT); CREATE TABLE usage_records(reservation_id TEXT,status TEXT,feature TEXT,created_at TEXT,completed_at TEXT);');
 db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u','alice',0,new Date().toISOString());
 let failing=false,count=0,lastInput;
 const billing={reserveCredits(){const reservationId='r'+(++count);db.prepare('INSERT INTO usage_records VALUES(?,?,?,?,?)').run(reservationId,'reserved','xhs_coach',new Date().toISOString(),null);return {reservationId};},settleCredits(r,success){db.prepare('UPDATE usage_records SET status=?,completed_at=? WHERE reservation_id=?').run(success?'settled':'refunded',new Date().toISOString(),r.reservationId);}};
 const tools={withUser:(u,fn)=>fn(),text:async(role,input)=>{lastInput=input;if(failing)throw Error('专家输出自动修复后仍不完整：小红书输出 card.resources 缺失或为空');return parse(role,{reply:'请确认',ready:true,card:core});}};
 const service=createXhs({db,tools,billing}),user={id:'u'},p=service.createProfile(user);
 async function wait(){for(let i=0;i<100;i++){const r=service.owned('u',p.id);if(r.status!=='running')return r;await new Promise(r=>setTimeout(r,2));}throw Error('timeout');}
 service.talk(user,p.id,{message:'我的背景',confirmedCost:1});let r=await wait();assert.equal(r.status,'awaiting_confirmation');const draft=structuredClone(r.draft);
 failing=true;service.talk(user,p.id,{message:'请调整',confirmedCost:1});r=await wait();assert.equal(r.status,'failed');assert.deepEqual(r.draft,draft);assert.deepEqual(lastInput.previousDraft,draft);assert.equal(r.versions.length,0);assert.equal(r.spent,1);
 assert.throws(()=>service.confirmProfile(user,p.id,{confirmed:true,card:{...draft,audience:''}}),/读者/);
 r=service.confirmProfile(user,p.id,{confirmed:true});assert.equal(r.status,'confirmed');assert.equal(r.error,'');assert.equal(r.versions.length,1);
 const report=ops.report(db);assert.equal(report.profileFailureTotal,1);assert.equal(report.profileFailures[0].refund,'已退回');assert.equal(report.profileFailures[0].currentStatus,'confirmed');assert.equal(report.profileFailures[0].reason,'模型输出字段不完整');assert.equal(report.platforms[1].total,0);assert.equal(report.funnel.started,0);assert.equal(report.anomalyTotal,0);
 failing=false;service.talk(user,p.id,{message:'再调整一次',confirmedCost:1});r=await wait();assert.equal(r.status,'awaiting_confirmation');assert.equal(r.versions.length,1);assert.equal(ops.report(db).profileFailureTotal,1);db.close();
});
test('startup imports previous profile failures without fabricating task counts',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE users(id TEXT,username TEXT,is_guest INTEGER,created_at TEXT); CREATE TABLE usage_records(reservation_id TEXT,status TEXT,feature TEXT,created_at TEXT,completed_at TEXT); CREATE TABLE xhs_records(id TEXT,user_id TEXT,kind TEXT,payload TEXT);');
 const p={id:'p',userId:'u',kind:'profile',status:'confirmed',updatedAt:new Date().toISOString(),events:[{status:'failed',label:'IP 孵化教练 · 沟通定位',at:new Date().toISOString(),durationMs:100,error:'小红书输出 字段 缺失或为空'}]};
 db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(p.id,p.userId,p.kind,JSON.stringify(p));ops.backfill(db,'xhs_records','xiaohongshu');ops.backfill(db,'xhs_records','xiaohongshu');const r=ops.report(db);assert.equal(r.profileFailureTotal,1);assert.equal(r.unknownCreated,0);assert.equal(r.platforms[1].total,0);assert.equal(r.profileFailures[0].refund,'无法核实');db.close();
});
