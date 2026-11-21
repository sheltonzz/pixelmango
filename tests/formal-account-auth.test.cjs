const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { once } = require('events');
const root = path.resolve(__dirname,'..');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
test('formal accounts only: retired endpoint, old identity rejection, session revocation and login', {timeout:30000}, async () => {
  const dir=path.join(root,'test-results',`http-${Date.now()}`),config=path.join(dir,'config');
  fs.mkdirSync(config,{recursive:true});
  for(const kind of ['member'])for(const modality of ['text','image'])fs.writeFileSync(path.join(config,`${kind}-${modality}.json`),JSON.stringify({provider:'custom',apiUrl:`https://fixture.invalid/${modality}`,apiKey:'fixture',model:'fixture-model'}));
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
    assert.equal((await request('/api/agents/tasks')).response.status,401);
    assert.equal((await request('/api/auth/guest',{})).response.status,401);
    const historicalDb=new (require('node:sqlite').DatabaseSync)(path.join(dir,'app.db'));
    const oldCookie=await login('fixture1');
    historicalDb.prepare('UPDATE users SET is_guest=1 WHERE username=?').run('fixture1');
    assert.equal((await request('/api/auth/login',{username:'fixture1',password:'fixture-password'})).response.status,401);
    assert.equal((await request('/api/auth/me',undefined,oldCookie)).response.status,401);
    historicalDb.prepare('UPDATE users SET is_guest=0 WHERE username=?').run('fixture1');
    assert.equal((await request('/api/auth/me',undefined,oldCookie)).response.status,401);
    historicalDb.close();
    const cookie=await login('fixture1');assert.match(cookie,/^pixel_mango_session=/);

    assert.equal((await request('/api/auth/me',undefined,cookie)).payload.user.username,'fixture1');
    assert.equal((await request('/api/account',undefined,cookie)).response.status,200);
    await request('/api/auth/logout',{},cookie);
    assert.equal((await request('/api/auth/me',undefined,cookie)).response.status,401);
  } finally {await stop();}
});
