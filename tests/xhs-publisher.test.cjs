const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createXhsPublisher,createSessionRegistry,normalizeBaseUrl}=require('../server/agents/xhs-publisher');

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
 revision='new';assert.equal((await p.loginProgress()).is_logged_in,true);assert.equal(calls.length,2);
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
