const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {once}=require('node:events');
const {spawn}=require('node:child_process');
test('payment HTTP routes protect ownership and production simulation; callback is public but verified',{timeout:60000},async()=>{
 const root=path.resolve(__dirname,'..');fs.mkdirSync(path.join(root,'test-results'),{recursive:true});
 const dir=fs.mkdtempSync(path.join(root,'test-results','payment-http-'));fs.mkdirSync(path.join(dir,'config'));
 const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
 let logs='';const child=spawn(process.execPath,['--require',path.join(__dirname,'agent-provider-fixture.cjs'),path.join(root,'server/server.js')],{cwd:root,windowsHide:true,env:{...process.env,NODE_ENV:'production',ALIPAY_ENABLED:'false',PORT:String(port),APP_BIND_HOST:'127.0.0.1',APP_DB_PATH:path.join(dir,'app.db'),APP_DATA_DIR:dir,APP_CONFIG_DIR:path.join(dir,'config'),CONFIG_ENCRYPTION_KEY:'fixture-key',AGENT_FIXTURE:'1'},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',s=>logs+=s);child.stderr.on('data',s=>logs+=s);const base=`http://127.0.0.1:${port}`;
 const post=(route,body,cookie)=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 let browser;
 try{
  let ready=false;for(let i=0;i<150;i++){if(child.exitCode!==null)throw Error(logs);try{if((await fetch(base+'/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(ready,logs);
  assert.equal((await fetch(base+'/api/billing/orders')).status,401);
  const login=async username=>{const r=await post('/api/auth/login',{username,password:'fixture-password'});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];};
  const owner=await login('fixture1'),other=await login('fixture2');
  const catalog=await fetch(base+'/api/billing/products',{headers:{cookie:owner}});
  assert.ok((await catalog.json()).data.products.some(p=>p.id==='monthly_500'&&p.price_cents===4900&&p.credits===500));
  const starterResponse=await post('/api/billing/orders',{productId:'monthly_500',amount_cents:1,credits:999999},owner);
  assert.equal(starterResponse.status,200);
  const starter=(await starterResponse.json()).data.order;
  assert.equal(starter.amount_cents,4900);assert.equal(starter.credits,500);
  const created=await post('/api/billing/orders',{productId:'monthly_1000',amount_cents:1,credits:999999},owner);assert.equal(created.status,200);const {data:{order}}=await created.json();assert.equal(order.amount_cents,9900);assert.equal(order.credits,1000);
  for(const suffix of ['alipay','check'])assert.equal((await post(`/api/billing/orders/${order.id}/${suffix}`,{},other)).status,404);
  assert.equal((await post(`/api/billing/orders/${order.id}/simulate-pay`,{},owner)).status,403);
  assert.equal((await post(`/api/billing/orders/${order.id}/alipay`,{},owner)).status,400);
  const callback=await fetch(base+'/api/payments/alipay/notify',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'sign_type=RSA2&sign=forged&__json=%7B%7D'});assert.equal(callback.status,400);assert.equal(await callback.text(),'failure');
  const listed=await fetch(base+'/api/billing/orders',{headers:{cookie:other}});assert.equal((await listed.json()).data.orders.length,0);
  assert.equal((await fetch(base+'/payment-result.html')).status,200);
  if(process.env.PLAYWRIGHT_MODULE){
   const {chromium}=require(process.env.PLAYWRIGHT_MODULE);browser=await chromium.launch({channel:'msedge',headless:true});
   const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   // Mock only billing responses for visual QA; no real external payment.
   await page.route('**/api/billing/**',async route=>{
    const url=new URL(route.request().url());let data;
    if(url.pathname.endsWith('/products'))data={paymentEnabled:true,products:[{id:'monthly_1000',name:'月度会员',credits:1000,price_cents:9900,validity_days:30}]};
    else data={orders:[order]};
    await route.fulfill({contentType:'application/json',body:JSON.stringify({success:true,data})});
   });
   await page.goto(base+'/payment-result.html');await page.locator('.pm-payment-order').waitFor();
   for(const width of [390,1440]){await page.setViewportSize({width,height:900});await page.screenshot({path:path.join(dir,`orders-${width}.png`)});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
   await page.evaluate(()=>PixelMangoPayments.start('monthly_1000'));await page.getByText('确认并前往支付宝',{exact:true}).waitFor();
   await page.screenshot({path:path.join(dir,'confirm.png')});assert.deepEqual(errors,[]);console.log('Payment UI screenshots: '+dir);
  }
 }finally{if(browser)await browser.close();if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}}
});
