const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createBrowserPublisher,prepareDirectPublish}=require('../server/agents/browser-publisher');

test('pairing binds a device to one user and only returns that user tasks',async()=>{
 const db=new DatabaseSync(':memory:'),publisher=createBrowserPublisher(db,{taskTimeoutMs:1000,onlineMs:5000});
 const pairing=publisher.pairing('alice'),paired=publisher.pair(pairing.code,'Chrome A'),device=publisher.authenticate('Bearer '+paired.token);
 assert.equal(device.userId,'alice');assert.equal(publisher.status('alice').connected,true);assert.equal(publisher.status('bob').connected,false);
 const publishing=publisher.publish('alice','note-a',{title:'标题',body:'正文',tags:[],images:[]});
 assert.equal(publisher.next({id:'other',userId:'bob'}),null);
 const task=publisher.next(device);assert.equal(task.input.title,'标题');
 publisher.progress(device,task.requestId,'正在填写内容','filling');
 assert.equal(publisher.status('alice').task.stage,'filling');
 publisher.complete(device,task.requestId,{ok:true,data:{url:'https://example.invalid/note'}});
 assert.equal((await publishing).channel,'browser-extension');db.close();
});

test('pairing codes are one-time and task failures stay explicit',async()=>{
 const db=new DatabaseSync(':memory:'),publisher=createBrowserPublisher(db,{taskTimeoutMs:1000,onlineMs:5000});
 const pairing=publisher.pairing('alice'),paired=publisher.pair(pairing.code,'Chrome'),device=publisher.authenticate('Bearer '+paired.token);
 assert.throws(()=>publisher.pair(pairing.code,'Other'),/无效|使用/);
 const pending=publisher.publish('alice','note-b',{title:'标题',body:'正文',tags:[],images:[]});const task=publisher.next(device);
 publisher.complete(device,task.requestId,{ok:false,error:'页面校验未通过'});
 await assert.rejects(pending,/页面校验未通过/);db.close();
});

test('a retryable pre-submit failure pauses and resumes the same task',async()=>{
 const db=new DatabaseSync(':memory:'),publisher=createBrowserPublisher(db,{taskTimeoutMs:1000,onlineMs:5000});
 const paired=publisher.pair(publisher.pairing('alice').code,'Chrome'),device=publisher.authenticate('Bearer '+paired.token);
 const pending=publisher.publish('alice','note-retry',{title:'标题',body:'正文',tags:[],images:[]});let task=publisher.next(device);
 assert.equal(publisher.complete(device,task.requestId,{ok:false,retryable:true,error:'请处理页面'}).status,'paused');
 assert.equal(publisher.status('alice').task.stage,'paused');
 publisher.resume(device,task.requestId);task=publisher.next(device);assert.equal(task.requestId,publisher.status('alice').task.id);
 publisher.complete(device,task.requestId,{ok:true,data:{url:'https://example.invalid/note'}});
 assert.equal((await pending).channel,'browser-extension');db.close();
});

test('pairing a new browser revokes the previous device for the same account',()=>{
 const db=new DatabaseSync(':memory:'),publisher=createBrowserPublisher(db,{onlineMs:5000});
 const first=publisher.pair(publisher.pairing('alice').code,'Old Chrome');
 const second=publisher.pair(publisher.pairing('alice').code,'New Chrome');
 assert.throws(()=>publisher.authenticate('Bearer '+first.token),/撤销/);
 assert.equal(publisher.authenticate('Bearer '+second.token).name,'New Chrome');db.close();
});

test('expired paused tasks cannot be resumed',async()=>{
 const db=new DatabaseSync(':memory:'),publisher=createBrowserPublisher(db,{taskTimeoutMs:30,onlineMs:5000});
 const paired=publisher.pair(publisher.pairing('alice').code,'Chrome'),device=publisher.authenticate('Bearer '+paired.token);
 const pending=publisher.publish('alice','note-expire',{title:'标题',body:'正文',tags:[],images:[]});
 const rejected=assert.rejects(pending,/超时/),task=publisher.next(device);
 publisher.complete(device,task.requestId,{ok:false,retryable:true,error:'等待处理'});
 await rejected;
 assert.equal(publisher.status('alice').task.status,'unknown');
 assert.throws(()=>publisher.resume(device,task.requestId),/没有可继续/);
 db.close();
});

test('direct studio publishing validates copy and persists ordered image files',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pixel-mango-studio-xhs-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const png='data:image/png;base64,'+Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]).toString('base64');
 const prepared=prepareDirectPublish({title:'测试标题',body:'测试正文',tags:'AI,效率,#AI',images:[{data:png}],confirmed:true},root,'studio-test');
 assert.equal(prepared.payload.tags.join(','),'AI,效率');assert.equal(prepared.payload.images.length,1);assert.ok(fs.existsSync(prepared.payload.images[0].path));
 assert.throws(()=>prepareDirectPublish({title:'测试',body:'正文',images:[{data:png}]},root,'unconfirmed'),/确认/);
 assert.throws(()=>prepareDirectPublish({title:'超过二十个字的标题超过二十个字的标题超过二十个字',body:'正文',images:[{data:png}],confirmed:true},root,'long'),/20/);
});
