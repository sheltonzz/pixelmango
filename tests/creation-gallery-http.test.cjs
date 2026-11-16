const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const {spawn}=require('node:child_process');
const {once}=require('node:events');

test('gallery serves small versioned thumbnails, caches public assets only and opens HD on demand',async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'mango-gallery-'));
 const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
 const child=spawn(process.execPath,['--require',path.join(__dirname,'agent-provider-fixture.cjs'),path.join(root,'server/server.js')],{cwd:root,windowsHide:true,env:{...process.env,PORT:String(port),APP_BIND_HOST:'127.0.0.1',APP_DB_PATH:path.join(dir,'app.db'),APP_DATA_DIR:dir,APP_CONFIG_DIR:path.join(dir,'config'),CONFIG_ENCRYPTION_KEY:'fixture-key',AGENT_FIXTURE:'1'},stdio:['ignore','pipe','pipe']});
 let logs='';child.stdout.on('data',s=>logs+=s);child.stderr.on('data',s=>logs+=s);
 const base=`http://127.0.0.1:${port}`;let browser;
 try{
  let ready=false;for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(ready,logs);
  const response=await fetch(base+'/creation-center/catalog.json');assert.match(response.headers.get('cache-control'),/no-store/);
  const works=await response.json();let bytes=0;
  for(const work of works){
   if (!work.image) { assert.ok(work.prompt && work.variables.length); continue; }
   assert.match(work.thumbnail,/-thumb-[a-f0-9]{12}\.webp$/);
   const res=await fetch(base+work.thumbnail);assert.equal(res.status,200);
   assert.equal(res.headers.get('cache-control'),'public, max-age=31536000, immutable');assert.equal(res.headers.get('pragma'),null);
   bytes+=(await res.arrayBuffer()).byteLength;
   const hd=await fetch(base+work.image,{method:'HEAD'});assert.equal(hd.status,200);assert.match(hd.headers.get('cache-control'),/immutable/);
   assert.ok(fs.existsSync(path.join(root,'public',work.originalImage)));
  }
  assert.ok(bytes<1000000,`thumbnail total ${bytes}`);
  const api=await fetch(base+'/api/billing/orders');assert.equal(api.status,401);assert.match(api.headers.get('cache-control'),/no-store/);
  if(process.env.PLAYWRIGHT_MODULE){
   const {chromium}=require(process.env.PLAYWRIGHT_MODULE);browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
   const page=await browser.newPage({viewport:{width:1280,height:900}}),requests=[];page.on('request',r=>requests.push(new URL(r.url()).pathname));
   await page.goto(base+'/creation-center/gallery.html');await page.locator('.card').first().waitFor();
   assert.equal(await page.locator('.card img').first().getAttribute('src'),works[0].thumbnail);
   assert.ok(!requests.some(url=>url.includes('-preview-')||url.endsWith('.png')));
   await page.locator('[data-open-prompt]').first().click();assert.equal(await page.locator('#detailImg').getAttribute('src'),works[0].thumbnail);
   await page.locator('#detail .close').click();await page.locator('[data-open-image]').first().click();
   await page.waitForFunction(()=>document.querySelector('.creation-lightbox img')?.naturalWidth>0);
   assert.equal(await page.locator('.creation-lightbox img').getAttribute('src'),works[0].image);
   assert.ok(requests.includes(works[0].image));
   await page.locator('.creation-lightbox [data-close]').click();
   if (works.some(work=>!work.image)) {
    await page.locator('.image-pending').first().click();
    assert.ok(await page.locator('#detail-image-pending').isVisible());
    assert.equal(await page.locator('#detailImg').getAttribute('src'),null);
    assert.ok(await page.locator('#use').isEnabled());
   }
   console.log(`Browser verified: thumbnail list and on-demand HD; total thumbnails ${bytes} bytes`);
  }
 }finally{if(browser)await browser.close();if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}}
});
