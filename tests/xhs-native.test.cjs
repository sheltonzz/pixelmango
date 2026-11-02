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

test('concurrent users reuse browser files but keep cookies and home private',async()=>{
 const fs=require('fs'),os=require('os'),path=require('path'),{EventEmitter}=require('events');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'xhs-cache-test-')),db=new DatabaseSync(':memory:');
 const binary=path.join(root,'service');fs.writeFileSync(binary,'fixture');
 const running=new Set(),spawned=[];let downloads=0;
 const manager=createNativePublisher({db,binary,root:path.join(root,'users'),fetchImpl:async(url)=>{
  if(!running.has(new URL(url).port))throw Error('not started');
  return Response.json({result:{serverInfo:{name:'fixture'}}});
 },spawnImpl:(file,args,opts)=>{
  const cache=path.join(process.platform==='win32'?opts.env.LOCALAPPDATA:opts.env.XDG_CACHE_HOME,'xiaohongshu-mcp','browser','version');
  if(!fs.existsSync(cache)){downloads++;fs.mkdirSync(cache,{recursive:true});fs.writeFileSync(path.join(cache,'chrome'),'program');}
  fs.writeFileSync(opts.env.COOKIES_PATH,opts.cwd);spawned.push({opts,cache});running.add(args[1].split(':').at(-1));
  const child=new EventEmitter();child.exitCode=null;child.kill=()=>{};return child;
 }});
 try{
  await Promise.all([manager.ensure('a'),manager.ensure('b')]);
  assert.equal(downloads,1);assert.notEqual(spawned[0].opts.env.HOME,spawned[1].opts.env.HOME);
  assert.notEqual(spawned[0].opts.env.COOKIES_PATH,spawned[1].opts.env.COOKIES_PATH);
  assert.equal(fs.statSync(path.join(spawned[0].cache,'chrome')).ino,fs.statSync(path.join(spawned[1].cache,'chrome')).ino);
  const shared=path.join(root,'users','browser-programs');
  function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[e.name]);}
  assert.deepEqual(files(shared),['chrome']);
 }finally{manager.close();db.close();fs.rmSync(root,{recursive:true,force:true});}
});
