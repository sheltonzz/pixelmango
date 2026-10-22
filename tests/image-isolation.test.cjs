const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { once } = require('events');
const root = path.resolve(__dirname,'..');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
test('image isolation: private storage, two users, logout, legacy and task ownership', {timeout:30000}, async () => {
  const dir=path.join(root,'test-results',`http-${Date.now()}`),config=path.join(dir,'config');
  fs.mkdirSync(config,{recursive:true});
  for(const kind of ['member','guest'])for(const modality of ['text','image'])fs.writeFileSync(path.join(config,`${kind}-${modality}.json`),JSON.stringify({provider:'custom',apiUrl:`https://fixture.invalid/${modality}`,apiKey:'fixture',model:'fixture-model'}));
  const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
  const base=`http://127.0.0.1:${port}`;
  let child, logs='';
  async function start() {
    child=spawn(process.execPath,['--require',path.join(__dirname,'agent-provider-fixture.cjs'),path.join(root,'server/server.js')],{cwd:root,windowsHide:true,env:{...process.env,NODE_ENV:'test',PORT:String(port),APP_DB_PATH:path.join(dir,'app.db'),APP_DATA_DIR:dir,APP_CONFIG_DIR:config,CONFIG_ENCRYPTION_KEY:'fixture-key',TAVILY_API_KEY:'fixture',AGENT_FIXTURE:'1'},stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',s=>logs+=s);child.stderr.on('data',s=>logs+=s);
    for(let i=0;i<100;i++){if(child.exitCode!==null)throw new Error(logs);try{const r=await fetch(base+'/health');if(r.ok)return;}catch{}await sleep(60);}
    throw new Error('Fixture server did not start: '+logs);
  }
  async function stop(){if(child&&child.exitCode===null){const exit=once(child,'exit');child.kill();await exit;}}
  async function request(url,body,cookie) {
    const response=await fetch(base+url,{headers:{...(cookie?{cookie}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
    return {response,payload:await response.json()};
  }
  async function login(username){const {response,payload}=await request('/api/auth/login',{username,password:'fixture-password'});assert.equal(payload.success,true);return response.headers.get('set-cookie').split(';')[0];}
  async function waitTask(id,cookie,status){for(let i=0;i<100;i++){const {payload}=await request(`/api/agents/tasks/${id}`,undefined,cookie);if(payload.data.status===status)return payload.data;if(payload.data.status==='failed')throw new Error(payload.data.error);await sleep(50);}throw new Error('Task did not reach '+status);}
  try {
    await start();
    const a=await login('fixture1'),b=await login('fixture2');
    const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
    const saved=await request('/api/creations/latest',{type:'image',output:{imageData:png}},a);
    assert.equal(saved.payload.success,true);const url=saved.payload.data.output.imageUrl;
    assert.ok(fs.existsSync(path.join(dir,'creation-assets','fixture1',path.basename(url))));
    for(const [cookie,status] of [[a,200],[b,404],[undefined,401]]){
      const r=await fetch(base+url,{headers:cookie?{cookie}:{}});assert.equal(r.status,status);assert.match(r.headers.get('cache-control'),/no-store/);
    }
    // An attacker copying a URL into their own record still cannot read the owner's bytes.
    await request('/api/creations/latest',{type:'image',output:{imageUrl:url}},b);
    assert.equal((await fetch(base+url,{headers:{cookie:b}})).status,404);
    const favorite=(await request('/api/creations/favorite',{type:'image'},a)).payload.data;
    assert.equal((await fetch(base+'/api/creations/'+favorite.id,{method:'DELETE',headers:{cookie:b}})).status,404);
    assert.equal((await fetch(base+'/api/creations/'+favorite.id,{method:'DELETE',headers:{cookie:a}})).status,200);
    assert.equal((await fetch(base+url,{headers:{cookie:a}})).status,200); // latest still references image
    const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(path.join(dir,'app.db'));
    const taskId=require('crypto').randomUUID(),name=taskId+'_r0_a0.png';
    const image={name,mime:'image/png',ownerId:'fixture1'};
    const asset=path.join(dir,'agent-assets','fixture1',taskId);fs.mkdirSync(asset,{recursive:true});fs.writeFileSync(path.join(asset,name),Buffer.from(png.split(',')[1],'base64'));
    const task={id:taskId,userId:'fixture1',kind:'task',status:'done',images:{0:image},note:{title:'测试',body:'测试',tags:[],pages:[]}};
    db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(taskId,'fixture1','task',JSON.stringify(task));// Old flat files retain task ownership checks.
    const legacyId=require('crypto').randomUUID(),legacyName=legacyId+'_r0_a0.png';
    fs.writeFileSync(path.join(dir,'agent-assets',legacyName),Buffer.from(png.split(',')[1],'base64'));
    db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(legacyId,'fixture1','task',JSON.stringify({...task,id:legacyId,images:{0:{name:legacyName,mime:'image/png'}}}));db.close();
    assert.equal((await fetch(base+'/api/xhs/tasks/'+legacyId+'/images/0',{headers:{cookie:a}})).status,200);
    assert.equal((await fetch(base+'/api/xhs/tasks/'+legacyId+'/images/0',{headers:{cookie:b}})).status,404);
    for(const [cookie,status] of [[a,200],[b,404],[undefined,401]])assert.equal((await fetch(base+'/api/xhs/tasks/'+taskId+'/images/0',{headers:cookie?{cookie}:{}})).status,status);
    assert.equal((await request('/api/xhs/tasks/'+taskId+'/delete',{confirmed:true},b)).payload.success,false);
    assert.equal((await fetch(base+'/api/xhs/tasks/'+taskId+'/pages/0',{method:'POST',headers:{cookie:b,'Content-Type':'image/png'},body:Buffer.from(png.split(',')[1],'base64')})).ok,false);
    await request('/api/auth/logout',{},a);
    assert.equal((await fetch(base+url,{headers:{cookie:a}})).status,401);
  } finally { await stop(); }
});
