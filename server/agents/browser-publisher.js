const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');

const now=()=>new Date().toISOString();
const hash=value=>crypto.createHash('sha256').update(String(value||'')).digest('hex');
const fail=(message,status=400)=>Object.assign(new Error(message),{status});

function prepareDirectPublish(input,root,id=crypto.randomUUID()){
 const title=String(input?.title||'').trim(),body=String(input?.body||'').trim();
 if(!title)throw fail('请填写小红书标题');
 if([...title].length>20)throw fail('小红书标题不能超过20个字');
 if(!body)throw fail('请填写小红书正文');
 if(body.length>1000)throw fail('小红书正文不能超过1000个字');
 if(input?.confirmed!==true)throw fail('请先确认文案和图片，再提交发布',409);
 const sourceTags=Array.isArray(input.tags)?input.tags:String(input.tags||'').split(/[,，\s]+/);
 const tags=[...new Set(sourceTags.map(tag=>String(tag).trim().replace(/^#+/,'')).filter(Boolean))];
 if(tags.length>10||tags.some(tag=>tag.length>20))throw fail('话题最多10个，每个不超过20个字');
 if(!Array.isArray(input.images)||!input.images.length)throw fail('请至少上传一张图片');
 if(input.images.length>9)throw fail('小红书图文最多上传9张图片');
 const dir=path.join(root,id);fs.mkdirSync(dir,{recursive:true});
 const files=[];let total=0;
 try{
  for(let index=0;index<input.images.length;index++){
   const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(String(input.images[index]?.data||''));
   if(!match)throw fail(`第${index+1}张图片格式无效，仅支持 PNG、JPEG、WebP`);
   const buffer=Buffer.from(match[2],'base64'),mime=match[1];total+=buffer.length;
   if(buffer.length<16||buffer.length>12*1024*1024)throw fail(`第${index+1}张图片需小于12MB`);
   if(total>60*1024*1024)throw fail('全部图片大小不能超过60MB');
   const valid=mime==='image/png'?buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mime==='image/jpeg'?buffer[0]===0xff&&buffer[1]===0xd8&&buffer[2]===0xff:buffer.subarray(0,4).toString()==='RIFF'&&buffer.subarray(8,12).toString()==='WEBP';
   if(!valid)throw fail(`第${index+1}张图片内容与格式不一致`);
   const ext=mime==='image/jpeg'?'jpg':mime.split('/')[1],file=path.join(dir,`${index+1}.${ext}`);fs.writeFileSync(file,buffer);
   files.push({path:file,name:`page-${index+1}.${ext}`,type:mime});
  }
  return {id,dir,payload:{title,body,tags,images:files}};
 }catch(error){fs.rmSync(dir,{recursive:true,force:true});throw error;}
}

function createBrowserPublisher(db,{taskTimeoutMs=8*60*1000,onlineMs=75*1000}={}){
 db.exec(`
  CREATE TABLE IF NOT EXISTS browser_pairings(
   id TEXT PRIMARY KEY,user_id TEXT NOT NULL,code_hash TEXT NOT NULL UNIQUE,
   expires_at TEXT NOT NULL,used_at TEXT,created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS browser_devices(
   id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,
   created_at TEXT NOT NULL,last_seen_at TEXT NOT NULL,revoked_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_browser_devices_user ON browser_devices(user_id,last_seen_at);
  CREATE TABLE IF NOT EXISTS browser_publish_tasks(
   id TEXT PRIMARY KEY,user_id TEXT NOT NULL,xhs_task_id TEXT NOT NULL,device_id TEXT,
   status TEXT NOT NULL,payload TEXT NOT NULL,progress TEXT,result TEXT,error TEXT,
   created_at TEXT NOT NULL,claimed_at TEXT,completed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_browser_tasks_queue ON browser_publish_tasks(user_id,status,created_at);
 `);
 const taskColumns=db.prepare('PRAGMA table_info(browser_publish_tasks)').all().map(column=>column.name);
 if(!taskColumns.includes('stage'))db.exec('ALTER TABLE browser_publish_tasks ADD COLUMN stage TEXT');
 db.prepare("UPDATE browser_publish_tasks SET status='unknown',stage='unknown',error='服务重启，发布结果待确认',completed_at=? WHERE status IN ('queued','claimed','paused')").run(now());
 const waiters=new Map(),listeners=new Map();
 const cleanName=value=>String(value||'Chrome').trim().slice(0,60)||'Chrome';
 const activeDevice=userId=>db.prepare(`SELECT id,name,last_seen_at lastSeenAt FROM browser_devices
  WHERE user_id=? AND revoked_at IS NULL AND last_seen_at>=? ORDER BY last_seen_at DESC LIMIT 1`).get(userId,new Date(Date.now()-onlineMs).toISOString());
 function status(userId){
  const device=activeDevice(userId),paired=db.prepare('SELECT id,name,last_seen_at lastSeenAt,revoked_at revokedAt FROM browser_devices WHERE user_id=? ORDER BY last_seen_at DESC LIMIT 1').get(userId);
  const task=db.prepare(`SELECT id,status,COALESCE(stage,status) stage,progress,created_at createdAt,completed_at completedAt
   FROM browser_publish_tasks WHERE user_id=? ORDER BY created_at DESC LIMIT 1`).get(userId);
  return {available:true,connected:Boolean(device),device:device||paired||null,task:task||null};
 }
 function pairing(userId){
  db.prepare('DELETE FROM browser_pairings WHERE user_id=? OR expires_at<?').run(userId,now());
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code='';for(let i=0;i<8;i++)code+=alphabet[crypto.randomInt(alphabet.length)];
  const item={id:crypto.randomUUID(),userId,code,expiresAt:new Date(Date.now()+10*60*1000).toISOString(),createdAt:now()};
  db.prepare('INSERT INTO browser_pairings(id,user_id,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)').run(item.id,userId,hash(code),item.expiresAt,item.createdAt);
  return {code:item.code,expiresAt:item.expiresAt};
 }
 function pair(code,name){
  const value=String(code||'').trim().toUpperCase();
  const row=db.prepare('SELECT * FROM browser_pairings WHERE code_hash=? AND used_at IS NULL AND expires_at>?').get(hash(value),now());
  if(!row)throw fail('配对码无效或已过期',401);
  const token=crypto.randomBytes(32).toString('base64url'),device={id:crypto.randomUUID(),userId:row.user_id,name:cleanName(name),createdAt:now()};
  db.exec('BEGIN IMMEDIATE');
  try{
   const used=db.prepare('UPDATE browser_pairings SET used_at=? WHERE id=? AND used_at IS NULL').run(device.createdAt,row.id);
   if(!used.changes)throw fail('配对码已使用',409);
   db.prepare('UPDATE browser_devices SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').run(device.createdAt,device.userId);
   db.prepare('INSERT INTO browser_devices(id,user_id,name,token_hash,created_at,last_seen_at) VALUES(?,?,?,?,?,?)').run(device.id,device.userId,device.name,hash(token),device.createdAt,device.createdAt);
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return {token,device:{id:device.id,name:device.name}};
 }
 function authenticate(header){
  const match=String(header||'').match(/^Bearer\s+(.+)$/i),row=match&&db.prepare('SELECT * FROM browser_devices WHERE token_hash=? AND revoked_at IS NULL').get(hash(match[1]));
  if(!row)throw fail('浏览器助手未配对或授权已撤销',401);
  db.prepare('UPDATE browser_devices SET last_seen_at=? WHERE id=?').run(now(),row.id);
  return {id:row.id,userId:row.user_id,name:row.name};
 }
 function heartbeat(device){db.prepare('UPDATE browser_devices SET last_seen_at=? WHERE id=?').run(now(),device.id);return {connected:true};}
 function revoke(userId,deviceId){const result=db.prepare('UPDATE browser_devices SET revoked_at=? WHERE id=? AND user_id=?').run(now(),deviceId,userId);if(!result.changes)throw fail('设备不存在',404);return {id:deviceId};}
 function publicTask(row){
  const payload=JSON.parse(row.payload);return {requestId:row.id,tool:'xhs_post',input:{expiresAt:new Date(Date.parse(row.created_at)+taskTimeoutMs).toISOString(),title:payload.title,body:payload.body,tags:payload.tags,images:payload.images.map((image,index)=>({index,name:image.name,type:image.type,url:`/api/browser-agent/tasks/${row.id}/images/${index}`}))}};
 }
 function next(device){
  const row=db.prepare("SELECT * FROM browser_publish_tasks WHERE user_id=? AND status='queued' ORDER BY created_at LIMIT 1").get(device.userId);
  if(!row)return null;
  const claimed=db.prepare("UPDATE browser_publish_tasks SET status='claimed',stage='opening',device_id=?,claimed_at=? WHERE id=? AND status='queued'").run(device.id,now(),row.id);
  if(!claimed.changes)return null;
  listeners.get(row.id)?.('浏览器助手已领取任务，正在打开小红书创作页');
  return publicTask(row);
 }
 async function waitNext(device,seconds=20){
  const timeout=Math.min(25,Math.max(0,Number(seconds)||0))*1000,end=Date.now()+timeout;
  do{const task=next(device);if(task)return task;if(Date.now()>=end)return null;await new Promise(resolve=>setTimeout(resolve,500));heartbeat(device);}while(true);
 }
 function image(device,taskId,index){
  const row=db.prepare('SELECT payload FROM browser_publish_tasks WHERE id=? AND user_id=?').get(taskId,device.userId);if(!row)throw fail('发布任务不存在',404);
  const item=JSON.parse(row.payload).images[Number(index)];if(!item||!fs.existsSync(item.path))throw fail('发布图片不存在',404);return item;
 }
 function progress(device,taskId,message,stage='working'){
  const row=db.prepare("SELECT id FROM browser_publish_tasks WHERE id=? AND user_id=? AND device_id=? AND status='claimed'").get(taskId,device.userId,device.id);if(!row)throw fail('发布任务不存在或已结束',404);
  const text=String(message||'').trim().slice(0,200),safeStage=String(stage||'working').trim().slice(0,40)||'working';if(text){db.prepare('UPDATE browser_publish_tasks SET progress=?,stage=? WHERE id=?').run(text,safeStage,taskId);listeners.get(taskId)?.(text);}return {accepted:true,stage:safeStage};
 }
 function complete(device,taskId,output){
  const row=db.prepare("SELECT * FROM browser_publish_tasks WHERE id=? AND user_id=? AND device_id=?").get(taskId,device.userId,device.id);if(!row)throw fail('发布任务不存在',404);
  if(!['claimed','queued'].includes(row.status))return {accepted:false,status:row.status};
  if(output?.retryable===true&&output?.unknown!==true){
   const error=String(output?.error||'请处理小红书页面后继续本次发布').slice(0,1000);
   db.prepare("UPDATE browser_publish_tasks SET status='paused',stage='paused',progress=?,error=? WHERE id=?").run(error,error,taskId);listeners.get(taskId)?.(error);
   return {accepted:true,status:'paused'};
  }
  const ok=output?.ok===true,unknown=output?.unknown===true,status=ok?'done':unknown?'unknown':'failed',completedAt=now(),error=ok?'':String(output?.error||'浏览器自动发布失败').slice(0,1000);
  db.prepare('UPDATE browser_publish_tasks SET status=?,stage=?,result=?,error=?,completed_at=? WHERE id=?').run(status,status,JSON.stringify(output?.data||{}),error,completedAt,taskId);
  const waiter=waiters.get(taskId);if(waiter){waiters.delete(taskId);listeners.delete(taskId);if(ok)waiter.resolve({...(output.data||{}),channel:'browser-extension'});else waiter.reject(Object.assign(new Error(error),{submitted:true,unknown}));}
  return {accepted:true,status};
 }
 function resume(device,taskId){
  const row=db.prepare("SELECT id FROM browser_publish_tasks WHERE id=? AND user_id=? AND device_id=? AND status='paused'").get(taskId,device.userId,device.id);
  if(!row)throw fail('没有可继续的发布任务',404);
  db.prepare("UPDATE browser_publish_tasks SET status='queued',stage='queued',progress='等待浏览器助手继续',device_id=NULL,claimed_at=NULL,error=NULL WHERE id=?").run(taskId);
  listeners.get(taskId)?.('已继续本次发布，正在重新检查页面');return {accepted:true,status:'queued'};
 }
 function publish(userId,xhsTaskId,payload,{onProgress}={}){
  const device=activeDevice(userId);if(!device)throw fail('Pixel Mango 浏览器助手未连接，请先完成配对',409);
  const id=crypto.randomUUID(),createdAt=now();
  db.prepare('INSERT INTO browser_publish_tasks(id,user_id,xhs_task_id,status,stage,payload,created_at) VALUES(?,?,?,?,?,?,?)').run(id,userId,xhsTaskId,'queued','queued',JSON.stringify(payload),createdAt);
  if(onProgress)listeners.set(id,onProgress);onProgress?.('任务已发送到浏览器助手，等待领取');
  return new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>{
    waiters.delete(id);listeners.delete(id);db.prepare("UPDATE browser_publish_tasks SET status='unknown',stage='unknown',error=?,completed_at=? WHERE id=? AND status IN ('queued','claimed','paused')").run('浏览器助手响应超时，发布结果待确认',now(),id);
    reject(Object.assign(new Error('浏览器助手响应超时，请检查小红书页面；结果不明确时不要重复发布'),{submitted:true,unknown:true}));
   },taskTimeoutMs);
   waiters.set(id,{resolve:value=>{clearTimeout(timeout);resolve(value);},reject:error=>{clearTimeout(timeout);reject(error);}});
  });
 }
 return {status,pairing,pair,authenticate,heartbeat,revoke,next,waitNext,image,progress,complete,resume,publish};
}

function mountBrowserPublisher(app,{publisher,route,dataDir}){
 app.get('/api/xhs/publisher/browser/status',route(req=>publisher.status(req.authUser.id)));
 app.post('/api/xhs/publisher/browser/pairing',route(req=>publisher.pairing(req.authUser.id)));
 app.post('/api/xhs/publisher/browser/devices/:id/revoke',route(req=>publisher.revoke(req.authUser.id,req.params.id)));
 const directRoot=path.join(dataDir,'studio-xhs-publish');fs.mkdirSync(directRoot,{recursive:true});
 app.post('/api/xhs/publisher/direct',route(async req=>{
  const prepared=prepareDirectPublish(req.body,directRoot,`studio-${crypto.randomUUID()}`);
  let preserve=false;
  try{
   const result=await publisher.publish(req.authUser.id,prepared.id,prepared.payload);
   return {status:'published',message:'已由浏览器助手提交到小红书',...result};
  }catch(error){
   preserve=Boolean(error.unknown);throw error;
  }finally{
   if(preserve){const timer=setTimeout(()=>fs.rmSync(prepared.dir,{recursive:true,force:true}),30*60*1000);timer.unref?.();}
   else fs.rmSync(prepared.dir,{recursive:true,force:true});
  }
 }));
 const auth=req=>publisher.authenticate(req.headers.authorization);
 app.post('/api/browser-agent/pair',(req,res)=>{try{res.json({success:true,data:publisher.pair(req.body?.code,req.body?.deviceName)});}catch(error){res.status(error.status||400).json({success:false,error:error.message});}});
 app.post('/api/browser-agent/heartbeat',(req,res)=>{try{res.json({success:true,data:publisher.heartbeat(auth(req))});}catch(error){res.status(error.status||401).json({success:false,error:error.message});}});
 app.get('/api/browser-agent/tasks/next',async(req,res)=>{try{const task=await publisher.waitNext(auth(req),req.query.wait);if(!task)return res.status(204).end();res.json({success:true,data:task});}catch(error){res.status(error.status||401).json({success:false,error:error.message});}});
 app.get('/api/browser-agent/tasks/:id/images/:index',(req,res)=>{try{const item=publisher.image(auth(req),req.params.id,req.params.index);res.type(item.type||'image/png').sendFile(item.path);}catch(error){res.status(error.status||404).json({success:false,error:error.message});}});
 app.post('/api/browser-agent/tasks/:id/progress',(req,res)=>{try{res.json({success:true,data:publisher.progress(auth(req),req.params.id,req.body?.message,req.body?.stage)});}catch(error){res.status(error.status||400).json({success:false,error:error.message});}});
 app.post('/api/browser-agent/tasks/:id/resume',(req,res)=>{try{res.json({success:true,data:publisher.resume(auth(req),req.params.id)});}catch(error){res.status(error.status||400).json({success:false,error:error.message});}});
 app.post('/api/browser-agent/tasks/:id/result',(req,res)=>{try{res.json({success:true,data:publisher.complete(auth(req),req.params.id,req.body||{})});}catch(error){res.status(error.status||400).json({success:false,error:error.message});}});
}

module.exports={createBrowserPublisher,mountBrowserPublisher,prepareDirectPublish};
