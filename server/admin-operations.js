'use strict';
// Operational projections deliberately exclude prompts, outputs and raw error messages.
const initialized = new WeakSet();
function init(db) {
  if (initialized.has(db)) return;
  db.exec(`CREATE TABLE IF NOT EXISTS admin_ops_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS admin_task_metrics(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,platform TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS admin_task_metrics_owner ON admin_task_metrics(user_id);`);
  db.prepare('INSERT OR IGNORE INTO admin_ops_meta VALUES(?,?)').run('trackingSince', new Date().toISOString());
  initialized.add(db);
}
function reason(value) {
  const s=String(value||'');
  if (/timeout|timed out|超时|ETIMEDOUT|AbortError/i.test(s)) return '请求超时';
  if (/预算|积分不足/.test(s)) return '预算或积分不足';
  if (/401|403|api.?key|鉴权|未配置|whitelist|白名单/i.test(s)) return '服务配置或权限异常';
  if (/429|限流|rate.limit/i.test(s)) return '供应商限流';
  if (/容量|分页|放不下|字数/.test(s)) return '内容容量超限';
  if (/重启|interrupted/i.test(s)) return '服务中断';
  if (/字段|输出.*不完整|输出.*为空|定位卡对象|必须为布尔值/.test(s)) return '模型输出字段不完整';
  return s ? '执行异常（请凭任务编号排查）' : '未记录原因';
}
function group(status) {
  if (['done','published','awaiting_review'].includes(status)) return 'delivered';
  if (['running','publishing','stopping'].includes(status)) return 'running';
  if (status==='failed') return 'failed';
  if (status==='publish_unknown') return 'unknown';
  if (String(status).startsWith('awaiting_')) return 'waiting';
  if (status==='paused') return 'paused';
  return 'ready';
}
function observe(db,task,platform,{historical=false}={}) {
  init(db);
  const oldRow=db.prepare('SELECT payload FROM admin_task_metrics WHERE id=?').get(task.id);
  const old=oldRow?JSON.parse(oldRow.payload):{};
  const at=task.updatedAt||new Date().toISOString();
  // XHS legacy tasks have no creation timestamp; never substitute their last update.
  const createdAt=old.createdAt||task.createdAt||null;
  const publishState=task.publishAttempt?.status;
  const status=publishState==='unknown'?'publish_unknown':publishState==='failed'?'failed':['running','queued'].includes(publishState)?'publishing':task.status;
  const error=publishState==='failed'||publishState==='unknown'?task.publishAttempt?.error:task.error;
  const bucket=group(status);
  const steps=platform==='wechat'?Object.values(task.steps||{}):(task.events||[]);
  const samples={...(old.samples||{})};
  for(const s of steps) {
    const start=s.startedAt||s.at;
    if(!start || !['done','failed','interrupted'].includes(s.status)) continue;
    const duration=Number.isFinite(s.durationMs)?s.durationMs:Date.parse(s.completedAt)-Date.parse(start);
    if(!Number.isFinite(duration)||duration<0) continue;
    const label=String(s.label||'');
    const kind=/text|文本/i.test(s.tool||'')||/提示词/.test(label)?'text':/生图|image/i.test(label+' '+(s.tool||''))?'image':/文案|教练|写作|审核|方案/.test(label)?'text':'other';
    const key=s.reservation?.reservationId||`${start}:${label}`;
    samples[key]={start,end:s.completedAt||null,duration,kind,timeout:reason(s.error)==='请求超时',failed:s.status!=='done',reason:reason(s.error),reservationId:s.reservation?.reservationId||null};
  }
  const failed=[...steps].reverse().find(s=>['failed','interrupted'].includes(s.status)&&(!error||error===s.error));
  const isProblem=['failed','unknown'].includes(bucket);
  const errorReason=isProblem?reason(error||failed?.error):null;
  const metric={kind:task.kind==='profile'?'profile':'task',createdAt,status,bucket,updatedAt:at,deleted:Boolean(task.deletedAt),samples,
    statusSince:old.status===status?old.statusSince:at,
    firstDeliveredAt:task.kind==='profile'?null:old.firstDeliveredAt||(!historical&&bucket==='delivered'?at:null),
    historical:old.historical??historical,
    errorReason,
    // Expert identifiers are controlled by the application. Do not persist free-form step labels.
    failedStep:isProblem?(failed?.expert||['审核发布专员','笔记文案师','配图专家','数据分析师','IP 孵化教练'].find(name=>String(failed?.label||'').startsWith(name))|| (platform==='wechat'?'公众号执行步骤':'小红书执行步骤')):null,
    failedReservation:isProblem?(failed?.reservation?.reservationId||null):null};
  db.prepare('INSERT INTO admin_task_metrics VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(task.id,task.userId,platform,JSON.stringify(metric));
}
function backfill(db,table,platform) {
  init(db);
  const rows=db.prepare(`SELECT payload FROM ${table}${table==='xhs_records'?" WHERE kind IN ('task','profile')":''}`).all();
  for(const row of rows){const task=JSON.parse(row.payload);if(!db.prepare('SELECT 1 FROM admin_task_metrics WHERE id=?').get(task.id))observe(db,task,platform,{historical:true});}
}
function distribution(samples) {
  const values=samples.map(s=>s.duration).sort((a,b)=>a-b);
  const percentile=p=>values.length?values[Math.ceil(values.length*p)-1]:null;
  return {count:values.length,p50:percentile(.5),p95:percentile(.95),timeouts:samples.filter(s=>s.timeout).length};
}
function report(db,days=7,nowMs=Date.now()) {
  init(db);
  const since=new Date(nowMs-Math.min(90,Math.max(1,parseInt(days,10)||7))*86400000).toISOString();
  const trackingSince=db.prepare("SELECT value FROM admin_ops_meta WHERE key='trackingSince'").get().value;
  const all=db.prepare('SELECT m.*,u.username FROM admin_task_metrics m LEFT JOIN users u ON u.id=m.user_id').all().map(r=>({...JSON.parse(r.payload),id:r.id,userId:r.user_id,platform:r.platform,username:r.username||'已删除用户'}));
  const tasks=all.filter(t=>t.kind!=='profile');
  const selected=tasks.filter(t=>t.createdAt&&t.createdAt>=since);
  const platforms=['wechat','xiaohongshu'].map(platform=>{
    const ts=selected.filter(t=>t.platform===platform),counts={ready:0,running:0,waiting:0,paused:0,failed:0,unknown:0,delivered:0};
    for(const t of ts)counts[t.bucket]++;
    return {platform,total:ts.length,...counts,everDelivered:ts.filter(t=>t.firstDeliveredAt||t.bucket==='delivered').length};
  });
  const anomalies=all.filter(t=>!t.deleted&&(['failed','unknown'].includes(t.bucket)||(['running','waiting','paused'].includes(t.bucket)&&nowMs-Date.parse(t.statusSince)> (t.bucket==='running'?30*60000:86400000)))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  const anomalyRows=anomalies.slice(0,100).map(t=>{
    const refund=t.failedReservation?db.prepare('SELECT status FROM usage_records WHERE reservation_id=?').get(t.failedReservation)?.status:null;
    return {id:t.id,kind:t.kind||'task',platform:t.platform,username:t.username,bucket:t.bucket,step:t.failedStep||'—',reason:t.errorReason||(t.bucket==='running'?'运行超过30分钟，请核查':'等待用户操作超过24小时'),elapsedMs:Math.max(0,nowMs-Date.parse(t.statusSince)),refund:refund==='refunded'?'失败步骤已退回':refund==='reserved'?'待结算':refund==='settled'?'步骤已结算':'无法核实',updatedAt:t.updatedAt};
  });
  const cohortSince=since>trackingSince?since:trackingSince;
  const users=db.prepare('SELECT id FROM users WHERE is_guest=0 AND created_at>=?').all(cohortSince);
  let started=0,delivered=0,returned=0;
  for(const u of users){const ts=tasks.filter(t=>t.userId===u.id&&!t.historical);if(ts.length)started++;const first=ts.map(t=>t.firstDeliveredAt).filter(Boolean).sort()[0];if(first){delivered++;if(ts.some(t=>t.createdAt>first))returned++;}}
  const speed={text:[],image:[],task:[]};
  for(const t of all){for(const s of Object.values(t.samples||{})){if(s.start>=since&&speed[s.kind])speed[s.kind].push(s);}if(t.firstDeliveredAt>=since&&t.createdAt&&!t.historical){speed.task.push({duration:Date.parse(t.firstDeliveredAt)-Date.parse(t.createdAt),timeout:false});}}
  // Standalone studio calls have reliable reservation/completion times but no historical error category.
  for(const r of db.prepare("SELECT feature,created_at,completed_at FROM usage_records WHERE created_at>=? AND completed_at IS NOT NULL AND feature NOT LIKE 'agent_%' AND feature NOT LIKE 'xhs_%'").all(since)){
    const kind=['image_generation','poster_generation'].includes(r.feature)?'image':['ai_writing','format','revise','image_prompt','poster_plan','khazix_writing'].includes(r.feature)?'text':null;
    const duration=Date.parse(r.completed_at)-Date.parse(r.created_at);if(kind&&duration>=0)speed[kind].push({duration,timeout:null});
  }
  const profileFailures=all.filter(t=>t.kind==='profile').flatMap(t=>Object.values(t.samples||{}).filter(s=>s.failed&&s.start>=since).map(s=>{
    const refund=s.reservationId?db.prepare('SELECT status FROM usage_records WHERE reservation_id=?').get(s.reservationId)?.status:null;
    return {id:t.id,username:t.username,at:s.start,duration:s.duration,reason:s.reason||'未记录原因',refund:refund==='refunded'?'已退回':refund==='reserved'?'待结算':'无法核实',currentStatus:t.status};
  })).sort((a,b)=>b.at.localeCompare(a.at));
  return {since,trackingSince,platforms,unknownCreated:tasks.filter(t=>!t.createdAt).length,anomalies:anomalyRows,anomalyTotal:anomalies.length,profileFailures:profileFailures.slice(0,100),profileFailureTotal:profileFailures.length,
    funnel:{since:cohortSince,registered:users.length,started,delivered,returned},
    speed:Object.fromEntries(Object.entries(speed).map(([k,v])=>[k,{...distribution(v),timeoutKnown:v.filter(s=>s.timeout!==null).length}]))};
}
module.exports={observe,backfill,report,group,reason};
