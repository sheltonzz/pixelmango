const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createXhsPublisher,createSessionRegistry,normalizeBaseUrl}=require('../server/agents/xhs-publisher');

test('notification reader uses mentions REST route, keeps session scope and reports unsupported HTTP status',async()=>{
 let user='alice',unsupported=false;
 const adapter=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18070',authToken:'private'}}),async(url,options)=>{
   assert.equal(url,'http://127.0.0.1:18070/api/v1/notifications/list?tab=mentions&limit=20');
   assert.equal(options.headers.Authorization,'Bearer private');
   return unsupported?new Response('404 page not found',{status:404}):Response.json({success:true,data:{data:{items:[]}}});
 },{getUserId:()=>user});
 const read=adapter.scopedNotificationReader();
 assert.deepEqual(await read(),{data:{items:[]}});
 unsupported=true;await assert.rejects(read(),e=>e.upstreamStatus===404);
 user='bob';assert.throws(()=>read(),/连接分析账号/);
});

test('concurrent login checks share a request and subsequent checks refresh',async()=>{
 let calls=0,release;
 const gate=new Promise(resolve=>release=resolve);
 const adapter=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18070'}}),async()=>{calls++;await gate;return new Response('{"success":true,"data":{"is_logged_in":true}}');});
 const a=adapter.status(),b=adapter.status();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls,1);release();await Promise.all([a,b]);await adapter.status();assert.equal(calls,2);
});

test('login timeout reports the failed stage and can be retried',async()=>{
 const adapter=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18070'}}),async()=>{throw Object.assign(new Error('timeout'),{name:'TimeoutError'});});
 await assert.rejects(adapter.status(),/登录检查超时/);
 await assert.rejects(adapter.status(),/登录检查超时/);
});

test('native mode uses managed configuration and prepares service before request',async()=>{
 let ready=false;
 const adapter=createXhsPublisher(()=>({}),async(url,options)=>{assert.equal(ready,true);assert.equal(options.headers.Authorization,'Bearer managed');return new Response('{"success":true,"data":{}}');},{getUserId:()=> 'alice',native:{config:id=>{assert.equal(id,'alice');return {baseUrl:'http://127.0.0.1:18070',authToken:'managed'};},ensure:async()=>{ready=true;}}});
 assert.equal(adapter.configured(),true);await adapter.status();
});

test('publisher adapter uses bearer auth and expected REST endpoints',async()=>{
  const calls=[];
  const fakeFetch=async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify({success:true,data:{loggedIn:true}}));};
  const publisher=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060/',assetBaseUrl:'http://host.docker.internal:3001',authToken:'secret'}}),fakeFetch);
  assert.equal(publisher.configured(),true);
  assert.deepEqual(await publisher.status(),{loggedIn:true});
  await publisher.qrcode();
  assert.equal(publisher.publish,undefined);
  assert.equal(publisher.imageInput,undefined);
  await publisher.me();await publisher.search('咖啡');await publisher.profile('user-1','token');await publisher.feed('feed-1','token');
  assert.deepEqual(calls.map(c=>c.url),['http://127.0.0.1:18060/api/v1/login/status','http://127.0.0.1:18060/api/v1/login/qrcode','http://127.0.0.1:18060/api/v1/login/status','http://127.0.0.1:18060/api/v1/user/me','http://127.0.0.1:18060/api/v1/feeds/search','http://127.0.0.1:18060/api/v1/user/profile','http://127.0.0.1:18060/api/v1/feeds/detail']);
  assert.equal(calls[0].options.headers.Authorization,'Bearer secret');
  assert.equal(JSON.parse(calls[4].options.body).keyword,'咖啡');
});

test('analysis logout deletes current cookies and invalidates cached readiness',async()=>{
 let online=true,statusCalls=0;const calls=[];
 const publisher=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060'}}),async(url,options)=>{
  const path=new URL(url).pathname;calls.push({path,method:options.method});
  if(path==='/api/v1/login/cookies'){assert.equal(options.method,'DELETE');online=false;return Response.json({success:true,data:{message:'cookies deleted'}});}
  if(path==='/api/v1/login/status')statusCalls++;
  return Response.json({success:true,data:{is_logged_in:online}});
 });
 await publisher.ensureConnected();await publisher.me();assert.equal(statusCalls,1);
 assert.equal((await publisher.logout()).loggedOut,true);
 await assert.rejects(publisher.me(),/连接分析账号/);
 assert.equal(statusCalls,2);assert.deepEqual(calls.filter(call=>call.path==='/api/v1/login/cookies').map(call=>call.method),['DELETE']);
});

test('managed analysis logout is isolated to the active product user',async()=>{
 let user='alice';const online={alice:true,bob:true},deleted=[];
 const native={config:id=>({baseUrl:id==='alice'?'http://127.0.0.1:18070':'http://127.0.0.1:18071'}),ensure:async()=>{}};
 const publisher=createXhsPublisher(()=>({}),async(url,options)=>{
  const account=new URL(url).port==='18070'?'alice':'bob',path=new URL(url).pathname;
  if(path==='/api/v1/login/cookies'){deleted.push(account);online[account]=false;return Response.json({success:true});}
  return Response.json({success:true,data:{is_logged_in:online[account]}});
 },{getUserId:()=>user,native});
 assert.equal((await publisher.status()).is_logged_in,true);user='bob';assert.equal((await publisher.status()).is_logged_in,true);
 user='alice';await publisher.logout();assert.deepEqual(deleted,['alice']);assert.equal((await publisher.status()).is_logged_in,false);
 user='bob';assert.equal((await publisher.status()).is_logged_in,true);
});

test('one publisher endpoint cannot be shared by different product users',async()=>{
  const db=new DatabaseSync(':memory:'),registry=createSessionRegistry(db),config=()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060'}});
  const fetcher=async()=>new Response(JSON.stringify({success:true,data:{loggedIn:true}}));
  await createXhsPublisher(config,fetcher,{getUserId:()=> 'alice',sessionRegistry:registry}).status();
  await assert.rejects(()=>createXhsPublisher(config,fetcher,{getUserId:()=> 'bob',sessionRegistry:registry}).status(),/独立分析实例/);
  db.close();
});

test('publisher adapter validates configuration and hides transport details',async()=>{
  assert.equal(normalizeBaseUrl('https://publisher.example.com/'),'https://publisher.example.com');
  assert.throws(()=>normalizeBaseUrl('file:///tmp/service'));
  const missing=createXhsPublisher(()=>({}),async()=>new Response('{}'));
  await assert.rejects(()=>missing.status(),/配置小红书数据分析服务/);
  const failed=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060'}}),async()=>{throw new Error('socket secret');});
  await assert.rejects(()=>failed.status(),/无法连接小红书数据分析服务/);
});

test('disconnected analysis accounts never issue data requests and expose an actionable connection error',async()=>{
 for(const state of [{is_logged_in:false},{loggedIn:'false'},{}]){const paths=[];const p=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060'}}),async url=>{paths.push(new URL(url).pathname);return new Response(JSON.stringify({success:true,data:state}));});await assert.rejects(p.search('旅行'),e=>e.code==='XHS_CONNECTION_REQUIRED'&&e.status===409&&/连接分析账号/.test(e.message));assert.deepEqual(paths,['/api/v1/login/status']);}
 const p=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060'}}),async()=>{throw Error('socket');});await assert.rejects(p.me(),e=>e.code==='XHS_CONNECTION_REQUIRED'&&!e.message.includes('socket'));
});
test('login preflight is isolated per user and explicit logout invalidates readiness',async()=>{
 let user='alice',online=true;const calls=[];const p=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060'}}),async url=>{calls.push(new URL(url).pathname);return new Response(JSON.stringify({success:true,data:{is_logged_in:online}}));},{getUserId:()=>user});await p.ensureConnected();await p.me();assert.equal(calls.length,2);user='bob';online=false;await assert.rejects(p.me(),/连接分析账号/);user='alice';await p.status();await assert.rejects(p.me(),/连接分析账号/);
});

test('QR acquisition is shared and native scan polling waits for cookie write before verification',async()=>{
 let revision='old',calls=[],release;
 const gate=new Promise(r=>release=r);
 const p=createXhsPublisher(()=>({}),async url=>{
  const route=new URL(url).pathname;calls.push(route);
  if(route.endsWith('qrcode')){await gate;return Response.json({data:{img:'qr',timeout:'4m0s',is_logged_in:false}});}
  return Response.json({data:{is_logged_in:true}});
 },{getUserId:()=> 'alice',native:{config:()=>({baseUrl:'http://localhost:18070'}),ensure:async()=>{},loginRevision:()=>revision}});
 const a=p.qrcode(),b=p.qrcode();await new Promise(r=>setImmediate(r));assert.equal(calls.length,1);release();
 const [qr]=await Promise.all([a,b]);assert.equal(qr.waitMs,240000);
 for(let i=0;i<5;i++)assert.equal((await p.loginProgress()).waiting_for_scan,true);
 assert.equal(calls.length,1);
 revision='new';assert.equal((await p.loginProgress()).scan_confirmed,true);await new Promise(r=>setImmediate(r));assert.equal((await p.loginProgress()).is_logged_in,true);assert.equal(calls.length,2);
});

test('remote login progress verifies with upstream; failed QR can be retried',async()=>{
 let fail=true,calls=0;
 const p=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://localhost:18070'}}),async()=>{
  calls++;if(fail)throw Error('offline');return Response.json({data:{is_logged_in:false,timeout:'bad'}});
 });
 await assert.rejects(p.qrcode(),/无法连接/);fail=false;
 assert.equal((await p.qrcode()).waitMs,120000);
 await p.loginProgress();assert.equal(calls,3);
});

test('loopback connection failure explains server-side service deployment',async()=>{
 const adapter=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060',authToken:'private-test-key'}}),async()=>{throw new TypeError('fetch failed');});
 await assert.rejects(adapter.qrcode(),error=>error.message.includes('网站服务器自身')&&error.message.includes('二维码')&&!error.message.includes('private-test-key'));
});
test('remote connection failure does not describe endpoint as loopback',async()=>{
 const adapter=createXhsPublisher(()=>({xiaohongshuPublisher:{baseUrl:'https://analysis.example.test'}}),async()=>{throw new TypeError('fetch failed');});
 await assert.rejects(adapter.status(),error=>error.message.includes('网站服务器能访问')&&!error.message.includes('服务器自身'));
});

test('scan confirmation returns before slow verification and never marks failure logged in',async()=>{
 let revision='old',rejectCheck,calls=0;
 const p=createXhsPublisher(()=>({}),async url=>{
  if(url.endsWith('qrcode'))return Response.json({data:{timeout:'4m0s'}});
  calls++;return await new Promise((resolve,reject)=>{rejectCheck=reject;});
 },{getUserId:()=> 'alice',native:{config:()=>({baseUrl:'http://localhost:18070'}),ensure:async()=>{},loginRevision:()=>revision}});
 await p.qrcode();revision='saved';
 assert.deepEqual(await p.loginProgress(),{is_logged_in:false,scan_confirmed:true,verifying:true});
 await new Promise(r=>setImmediate(r));
 assert.equal((await p.loginProgress()).verifying,true);assert.equal(calls,1);
 rejectCheck(Error('offline'));await new Promise(r=>setImmediate(r));
 await assert.rejects(p.loginProgress(),/无法连接/);
});
