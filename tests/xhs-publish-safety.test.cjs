const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createXhs}=require('../server/agents/xiaohongshu');
function setup(t,browserPublisher){
 const db=new DatabaseSync(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'xhs-test-'));
 fs.writeFileSync(path.join(dir,'page.png'),Buffer.from([137,80,78,71,13,10,26,10]));
 const deps={db,browserPublisher,publisher:{configured:()=>true,status:()=>{throw new Error('MCP must not be called for publishing');},publish:()=>{throw new Error('MCP must not publish');}},billing:{},tools:{assetPath:p=>path.join(dir,p.name),withUser:(u,f)=>f()}};
 const service=createXhs(deps);
 const add=(id,userId='alice',attempt)=>{const r={id,userId,kind:'task',status:'done',confirmedPlan:true,note:{title:'测试',body:'正文',pages:[{}],tags:[]},publishPages:{0:{name:'page.png'}},events:[],publishAttempt:attempt};r.review={kind:'final',approved:true,blockingIssues:[],fingerprint:require('../server/agents/xhs-review').reviewFingerprint(r)};db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(id,userId,'task',JSON.stringify(r));};
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});return {service,add,deps};
}
test('duplicate requests share one publish; account queue serializes different tasks',async t=>{
 let release,calls=0;const gate=new Promise(r=>release=r);
 const f=setup(t,{status:()=>({connected:true}),publish:async(userId,taskId,payload)=>{assert.equal(userId,'alice');assert.equal(payload.body,'正文');assert.ok(payload.images[0].path.endsWith('page.png'));calls++;await gate;return {status:'发布成功'};}});
 f.add('a');f.add('b');const u={id:'alice'},input={confirmed:true};
 const first=f.service.publish(u,'a',input),duplicate=f.service.publish(u,'a',input),second=f.service.publish(u,'b',input);
 await new Promise(r=>setImmediate(r));assert.equal(calls,1);
 assert.throws(()=>f.service.trash(u,'a'),/等待/);release();
 await Promise.all([first,duplicate,second]);assert.equal(calls,2);
 await f.service.publish(u,'a',input);assert.equal(calls,2);
});
test('offline extension never falls back to MCP; uncertain results require explicit retry',async t=>{
 let loggedIn=false,calls=0;
 const f=setup(t,{status:()=>({connected:loggedIn}),publish:async()=>{calls++;throw Object.assign(new Error('timeout'),{unknown:true});}});f.add('a');
 await assert.rejects(f.service.publish({id:'alice'},'a',{confirmed:true}),/浏览器助手未连接/);assert.equal(calls,0);
 loggedIn=true;await assert.rejects(f.service.publish({id:'alice'},'a',{confirmed:true}),/未能确认/);
 await assert.rejects(f.service.publish({id:'alice'},'a',{confirmed:true}),/结果不确定/);assert.equal(calls,1);
});
test('restart conservatively recovers a publish even when creation status is done',t=>{
 const f=setup(t,{});f.add('a','alice',{status:'running'});
 const recovered=createXhs(f.deps);assert.equal(recovered.owned('alice','a').publishAttempt.status,'unknown');
 assert.throws(()=>recovered.resolvePublish({id:'bob'},'a',{confirmed:true,published:true}),/不存在/);
 const resolved=recovered.resolvePublish({id:'alice'},'a',{confirmed:true,published:true});
 assert.equal(resolved.publishAttempt.status,'done');assert.ok(resolved.published);
});
test('publishing never dispatches unreviewed, changed, or rejected content',async t=>{
 let calls=0;const f=setup(t,{status:()=>({connected:true}),publish:async()=>{calls++;}});f.add('a');
 for(const kind of ['missing','changed','rejected']){
  const r=f.service.owned('alice','a');
  r.review={kind:'final',approved:true,blockingIssues:[],fingerprint:require('../server/agents/xhs-review').reviewFingerprint(r)};
  if(kind==='missing')delete r.review;
  if(kind==='changed')r.note.body+='变更';
  if(kind==='rejected')r.review={...r.review,approved:false,blockingIssues:['关键事实缺少依据']};
  f.deps.db.prepare('UPDATE xhs_records SET payload=? WHERE id=?').run(JSON.stringify(r),'a');
  await assert.rejects(f.service.publish({id:'alice'},'a',{confirmed:true}),/审核|必须修改/);
 }
 assert.equal(calls,0);
});
