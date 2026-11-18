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
  assert.ok(bytes<works.filter(work=>work.image).length*180000,`thumbnail total ${bytes}`);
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
   const login=await page.request.post(base+'/api/auth/login',{data:{username:'fixture1',password:'fixture-password'}});assert.ok(login.ok());
   const generated=[];
   await page.route('**/api/ai/image',async route=>{
    const body=route.request().postData();generated.push(JSON.parse(new URLSearchParams(body).get('__json')||body));
    await route.fulfill({json:{success:true,data:{url:works[0].thumbnail}}});
   });
   await page.goto(base+'/studio?creation=torn-paper-cover');
   await page.locator('#creation-template-fields textarea').first().waitFor();
   await page.locator('.creation-prompt-preview').evaluate(e=>e.open=true);
   await page.locator('#creation-template-editor').fill('请生成竖版 9:16 的 {{theme}} 海报。');
   assert.equal(await page.locator('#creation-template-ratio-status').count(),0);
   await page.locator('#creation-template-generate').click();
   await page.waitForFunction(()=>!document.getElementById('creation-template-generate').disabled);
   assert.equal(generated.at(-1).aspectRatio,'9:16');
   await page.locator('#creation-template-editor').fill('请生成横版 2:1，画面比例 3:4 的海报。');
   const before=generated.length;await page.locator('#creation-template-generate').click();assert.equal(generated.length,before);
   await page.locator('#creation-template-ratio').selectOption('4:3');await page.locator('#creation-template-generate').click();
   await page.waitForFunction(()=>!document.getElementById('creation-template-generate').disabled);
   assert.equal(generated.at(-1).aspectRatio,'4:3');assert.match(generated.at(-1).prompt,/最终画布比例：4:3/);
   console.log('Browser verified: edited ratio reaches request; conflicts block; manual choice overrides. No model calls.');
   assert.equal(await page.locator('[onclick="addCurrentGeneratedImageToXhs()"],[onclick="clearStudioXhsImages()"]').count(),0);
   assert.equal(await page.locator('#xhs-direct-images').textContent(),'');
   await page.locator('#xhs-direct-files').setInputFiles(path.join(root,'public',works[0].thumbnail));
   await page.waitForFunction(()=>document.querySelectorAll('.xhs-direct-image').length===1);
   await page.evaluate(()=>removeStudioXhsImage(0));
   assert.equal(await page.locator('#xhs-direct-images').textContent(),'');
   const chat={id:'mention-check',name:'Mention check',platform:'wechat',status:'done',messages:[{id:'question',expert:'user',text:'请帮我检查这段文案',mentions:['writer','reviewer'],at:new Date().toISOString(),status:'done'}]};
   await page.route('**/api/chats*',r=>r.fulfill({json:{success:true,data:[chat]}}));
   await page.route('**/api/chats/mention-check',r=>r.fulfill({json:{success:true,data:chat}}));
   await page.goto(base+'/#chat');
   await page.locator('[data-chat="mention-check"]').first().click();
   await page.locator('.chat-message-mentions').waitFor();
   assert.match(await page.locator('.chat-message-mentions').textContent(),/@公众号 · 内容作者/);
   assert.match(await page.locator('.chat-message-mentions').textContent(),/@公众号 · 审稿编辑/);
   await page.reload();await page.locator('[data-chat="mention-check"]').first().click();await page.locator('.chat-message-mentions').waitFor();
   assert.match(await page.locator('.chat-message-mentions').textContent(),/内容作者/);
   chat.status='running';
   chat.messages.push({id:'answer',expert:'writer',text:'',status:'running',at:new Date().toISOString()});
   await page.locator('[data-chat="mention-check"]').first().click();
   await page.locator('.chat-typing').waitFor();
   chat.messages.at(-1).text='这是回复开头。\n'+('这是一段较长的专家回复，请从上往下阅读。\n'.repeat(80));
   await page.waitForFunction(()=>document.querySelector('[data-message-id="answer"] .chat-text')?.textContent.includes('这是回复开头'));
   const position=()=>page.evaluate(()=>{const box=document.getElementById('chat-messages'),row=box.querySelector('[data-message-id="answer"]');return {top:box.scrollTop,gap:row.getBoundingClientRect().top-box.getBoundingClientRect().top,bottom:box.scrollHeight-box.scrollTop-box.clientHeight};});
   let reading=await position();assert.ok(Math.abs(reading.gap-16)<3,JSON.stringify(reading));assert.ok(reading.bottom>500);
   await page.locator('#chat-messages').evaluate(el=>el.scrollBy({top:200,behavior:'instant'}));
   const savedTop=(await position()).top;
   chat.messages.at(-1).text+='追加内容';chat.messages.at(-1).status='done';chat.status='done';
   await page.waitForFunction(()=>document.querySelector('[data-message-id="answer"] .chat-text')?.textContent.endsWith('追加内容'));
   assert.ok(Math.abs((await position()).top-savedTop)<3,'reply updates preserve reading position');
   await page.locator('[data-view=memory]').first().click();
   await page.locator('#memory-editor textarea').waitFor();
   await page.locator('#memory-editor textarea').fill('文风自然克制，不使用夸张的促销措辞。');
   await page.locator('#memory-editor [type="submit"]').click();
   await page.getByText('记忆已保存',{exact:true}).waitFor();
   assert.ok((await page.locator('#memory-list').textContent()).includes('文风自然克制'));
   await page.locator('[data-memory-edit]').first().click();
   assert.equal(await page.locator('#memory-editor-title').textContent(),'编辑记忆');
   await page.locator('#memory-cancel').click();
   assert.equal(await page.locator('#memory-editor-title').textContent(),'添加记忆');

  }
 }finally{if(browser)await browser.close();if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}}
});
