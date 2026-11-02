const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const {once}=require('node:events');
const {spawn}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const ops=require('../server/admin-operations');
test('administrator metrics are protected and render without exposing task content', {timeout:60000},async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(root,'test-results','admin-http-'));
 fs.mkdirSync(path.join(dir,'config'));
 const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
 const base=`http://127.0.0.1:${port}`;
 let logs='';
 const child=spawn(process.execPath,['--require',path.join(__dirname,'agent-provider-fixture.cjs'),path.join(root,'server/server.js')],{cwd:root,windowsHide:true,env:{...process.env,NODE_ENV:'test',PORT:String(port),APP_BIND_HOST:'127.0.0.1',APP_DB_PATH:path.join(dir,'app.db'),APP_DATA_DIR:dir,APP_CONFIG_DIR:path.join(dir,'config'),CONFIG_ENCRYPTION_KEY:'fixture-key',AGENT_FIXTURE:'1',ADMIN_USERNAMES:'fixture1'},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',s=>logs+=s);child.stderr.on('data',s=>logs+=s);
 let browser;
 try {
  let ready=false;for(let i=0;i<150;i++){if(child.exitCode!==null)throw Error(logs);try{if((await fetch(base+'/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(ready,logs);
  const login=async username=>{const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:'fixture-password'})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];};
  assert.equal((await fetch(base+'/api/admin/stats')).status,401);
  const regular=await login('fixture2'),admin=await login('fixture1');
  assert.equal((await fetch(base+'/api/admin/stats',{headers:{cookie:regular}})).status,403);
  const db=new DatabaseSync(path.join(dir,'app.db'));
  const at=new Date().toISOString();
  ops.observe(db,{id:'fixture-private-task',userId:'fixture1',createdAt:at,updatedAt:at,status:'failed',brief:'PRIVATE CONTENT',error:'timeout SECRET KEY',steps:{s:{expert:'writer',tool:'文本模型',status:'failed',startedAt:at,durationMs:60000,error:'timeout SECRET KEY'}}},'wechat');
  ops.observe(db,{id:'fixture-profile',userId:'fixture1',kind:'profile',createdAt:at,updatedAt:at,status:'confirmed',events:[{label:'IP 孵化教练 · 沟通定位',status:'failed',at,durationMs:3000,error:'小红书输出 card.resources 缺失或为空'}]},'xiaohongshu');db.close();
  const response=await fetch(base+'/api/admin/stats',{headers:{cookie:admin}});assert.equal(response.status,200);
  const payload=await response.json();assert.equal(payload.data.operations.platforms[0].failed,1);assert.equal(payload.data.operations.anomalies[0].reason,'请求超时');assert.ok(!JSON.stringify(payload).includes('SECRET KEY'));assert.ok(!JSON.stringify(payload).includes('PRIVATE CONTENT'));
  if(process.env.PLAYWRIGHT_MODULE){
   const {chromium}=require(process.env.PLAYWRIGHT_MODULE);browser=await chromium.launch({channel:'msedge',headless:true});
   const context=await browser.newContext();await context.addCookies([{name:'pixel_mango_session',value:admin.split('=')[1],url:base}]);
   const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/studio');await page.locator('.nav-item[data-tab="admin"]').click();await page.locator('#ops-anomaly-rows').getByText('请求超时').waitFor();
   await page.locator('#ops-profile-rows').getByText('模型输出字段不完整').waitFor();
   assert.match(await page.locator('#ops-profile-rows').innerText(),/已确认保存/);
   for(const [name,width,theme] of [['desktop',1440,'light'],['mobile',390,'light'],['dark',1440,'dark']]){
    await page.setViewportSize({width,height:1000});await page.evaluate(t=>document.documentElement.setAttribute('data-theme',t),theme);await page.locator('#admin-operations').screenshot({path:path.join(dir,name+'.png')});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page must not overflow horizontally');
   }
   await page.selectOption('#ops-platform','xiaohongshu');assert.match(await page.locator('#ops-anomaly-rows').innerText(),/没有异常/);
   await page.selectOption('#ops-platform','wechat');assert.match(await page.locator('#ops-anomaly-rows').innerText(),/请求超时/);
   assert.deepEqual(errors,[]);console.log('UI screenshots:',dir);
  }
 } finally {if(browser)await browser.close();if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}}
});
