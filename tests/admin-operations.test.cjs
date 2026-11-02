const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const ops=require('../server/admin-operations');
const {createStore}=require('../server/agents/store');
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE users(id TEXT,username TEXT,is_guest INTEGER,created_at TEXT);
 CREATE TABLE usage_records(reservation_id TEXT,status TEXT,feature TEXT,created_at TEXT,completed_at TEXT);`);
 ops.report(db);
 db.prepare("UPDATE admin_ops_meta SET value=? WHERE key='trackingSince'").run('2026-10-01T00:00:00.000Z');
 db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u','alice',0,'2026-10-02T00:00:00.000Z');
 return db;
}
const now=Date.parse('2026-10-26T00:00:00.000Z');
const task=(id='t')=>({id,userId:'u',createdAt:'2026-10-03T00:00:00.000Z',updatedAt:'2026-10-03T00:01:00.000Z',status:'awaiting_brief',steps:{},events:[]});
test('conversion is a registered cohort with delivery then a separate new task; retry does not erase delivery',()=>{
 const db=fixture(),t=task();ops.observe(db,t,'wechat');
 let r=ops.report(db,30,now);assert.deepEqual(r.funnel,{since:'2026-10-01T00:00:00.000Z',registered:1,started:1,delivered:0,returned:0});
 t.status='awaiting_review';t.updatedAt='2026-10-03T00:10:00.000Z';ops.observe(db,t,'wechat');
 t.status='running';ops.observe(db,t,'wechat');
 ops.observe(db,{...task('t2'),createdAt:'2026-10-04T00:00:00.000Z'},'xiaohongshu');
 r=ops.report(db,30,now);assert.equal(r.funnel.returned,1);assert.equal(r.funnel.delivered,1);assert.equal(r.speed.task.count,1);assert.equal(r.speed.task.p50,600000);assert.equal(r.platforms[0].everDelivered,1);db.close();
});
test('waits are not failures; anomalies redact errors and use actual refund records',()=>{
 const db=fixture(),t=task();
 ops.observe(db,t,'wechat');
 t.status='failed';t.error='timeout secret api_key=private user content';
 t.steps.s={expert:'writer',status:'failed',startedAt:'2026-10-03T00:00:00.000Z',completedAt:'2026-10-03T00:01:00.000Z',tool:'文本模型',durationMs:60000,error:t.error,reservation:{reservationId:'r'}};
 db.prepare('INSERT INTO usage_records VALUES(?,?,?,?,?)').run('r','refunded','agent_writer',t.createdAt,t.updatedAt);
 ops.observe(db,t,'wechat');ops.observe(db,t,'wechat');
 const r=ops.report(db,30,now);assert.equal(r.speed.text.count,1);assert.equal(r.speed.text.timeouts,1);assert.equal(r.anomalies[0].refund,'失败步骤已退回');assert.equal(r.anomalies[0].reason,'请求超时');assert.ok(!JSON.stringify(r).includes('private'));
 t.status='awaiting_brief';t.error='';ops.observe(db,t,'wechat');
 assert.equal(ops.report(db,30,now).platforms[0].failed,0);assert.equal(ops.report(db,30,now).platforms[0].waiting,1);db.close();
});
test('a later budget failure must not inherit an earlier refunded failure',()=>{
 const db=fixture(),t=task();t.status='failed';t.error='预算不足';t.steps.s={expert:'writer',status:'failed',error:'timeout',reservation:{reservationId:'old'}};
 db.prepare('INSERT INTO usage_records VALUES(?,?,?,?,?)').run('old','refunded','agent_writer',t.createdAt,t.updatedAt);
 ops.observe(db,t,'wechat');const r=ops.report(db,30,now);assert.equal(r.anomalies[0].reason,'预算或积分不足');assert.equal(r.anomalies[0].refund,'无法核实');db.close();
});
test('historical missing timestamps are excluded, future samples survive retries, deleted anomalies are hidden',()=>{
 const db=fixture();ops.observe(db,{id:'old',userId:'u',status:'done',events:[]},'xiaohongshu',{historical:true});
 let r=ops.report(db,30,now);assert.equal(r.unknownCreated,1);assert.equal(r.funnel.delivered,0);assert.equal(r.speed.task.count,0);
 const t=task();t.status='failed';t.steps.s={status:'failed',label:'生图',startedAt:'2026-10-03T00:00:00.000Z',completedAt:'2026-10-03T00:00:01.000Z',durationMs:1000,reservation:{reservationId:'one'}};ops.observe(db,t,'wechat');
 t.steps.s={...t.steps.s,status:'done',durationMs:2000,reservation:{reservationId:'two'}};t.deletedAt=t.updatedAt;ops.observe(db,t,'wechat');
 r=ops.report(db,30,now);assert.equal(r.speed.image.count,2);assert.equal(r.speed.image.p95,2000);assert.equal(r.anomalyTotal,0);db.close();
});
test('store persists metrics and backfill is idempotent without creating phantom delivery timestamps',()=>{
 const db=fixture();const store=createStore(db);const t=store.create('u',{brief:'private prompt'});t.status='awaiting_review';store.save(t);
 const first=JSON.parse(db.prepare('SELECT payload FROM admin_task_metrics WHERE id=?').get(t.id).payload).firstDeliveredAt;
 createStore(db);assert.equal(JSON.parse(db.prepare('SELECT payload FROM admin_task_metrics WHERE id=?').get(t.id).payload).firstDeliveredAt,first);
 assert.ok(!db.prepare('SELECT payload FROM admin_task_metrics WHERE id=?').get(t.id).payload.includes('private prompt'));db.close();
});
test('studio calls contribute duration but unknown timeout classifications do not dilute timeout rate',()=>{
 const db=fixture();db.prepare('INSERT INTO usage_records VALUES(?,?,?,?,?)').run('r','settled','image_generation','2026-10-03T00:00:00.000Z','2026-10-03T00:00:04.000Z');
 const r=ops.report(db,30,now);assert.equal(r.speed.image.count,1);assert.equal(r.speed.image.timeoutKnown,0);assert.equal(r.speed.image.p50,4000);db.close();
});
test('XHS publication failure is visible and image prompt writing is a text step',()=>{
 const db=fixture(),t={...task(),status:'done',publishAttempt:{status:'failed',error:'timeout'},events:[{label:'配图专家 · 生图提示词',status:'done',at:'2026-10-03T00:00:00.000Z',durationMs:1000}]};
 ops.observe(db,t,'xiaohongshu');const r=ops.report(db,30,now);assert.equal(r.anomalyTotal,1);assert.equal(r.anomalies[0].reason,'请求超时');assert.equal(r.speed.text.count,1);assert.equal(r.speed.image.count,0);db.close();
});
