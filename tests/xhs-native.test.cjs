const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createNativePublisher}=require('../server/agents/xhs-native');
test('native instances persist independent ports and tokens without launching for config',()=>{
 const db=new DatabaseSync(':memory:');
 const manager=createNativePublisher({db,binary:'missing',root:'.'});
 const a=manager.config('alice'),b=manager.config('bob');
 assert.notEqual(a.port,b.port);assert.notEqual(a.authToken,b.authToken);
 assert.deepEqual(manager.config('alice'),a);assert.throws(()=>manager.config(''),/登录/);
 db.close();
});
test('an unauthenticated health response cannot masquerade as the user service',async()=>{
 const db=new DatabaseSync(':memory:');let request;
 const manager=createNativePublisher({db,binary:'missing-binary',root:'.',fetchImpl:async(url,options)=>{request={url,options};return new Response('{"status":"ok"}');}});
 await assert.rejects(manager.ensure('alice'),/尚未安装/);
 assert.match(request.url,/\/mcp$/);assert.match(request.options.headers.Authorization,/Bearer /);db.close();
});
