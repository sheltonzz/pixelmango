// Isolated local application: real upload/parser/storage routes, synthetic experts, no paid calls.
const assert=require('node:assert/strict');
const fs=require('fs');const path=require('path');const {AsyncLocalStorage}=require('async_hooks');
const express=require('express');const {DatabaseSync}=require('node:sqlite');
const {createKnowledge,mountKnowledge}=require('../server/agents/knowledge');
const {createChat,mountChat}=require('../server/agents/chat');
const {catalog}=require('../server/agents/styles');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
  const db=new DatabaseSync(':memory:'),knowledge=createKnowledge(db),app=express();let balance=50,tasks=[];
  app.use(express.json());app.use((req,res,next)=>{req.authUser={id:req.headers['x-test-user']||'browser',username:'演示用户',isGuest:false};next();});
  const route=handler=>async(req,res)=>{try{res.json({success:true,data:await handler(req)});}catch(e){res.status(400).json({success:false,error:e.message});}};
  const billing={reserveCredits:(id,cost)=>{if(balance<cost)throw new Error('余额不足');balance-=cost;return {cost};},settleCredits:(r,ok)=>{if(!ok)balance+=r.cost;}};
  const sources=new AsyncLocalStorage(),activity=new AsyncLocalStorage();
  const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>sources.run(n,f),withProgress:(n,f)=>activity.run(n,f),text:async(role,input)=>{const hits=knowledge.search('browser',role.slice(5),input.query,input.knowledgeIds);sources.getStore()?.(hits);activity.getStore()?.('知识库检索 · '+hits.length+' 段');await new Promise(r=>setTimeout(r,350));return {reply:role==='chat_writer'?'作者根据品牌资料给出宣传标题。':'品牌资料已经找到，我们可以整理活动宣传文案。',invite:[],brief:role==='chat_chief'?'依据品牌资料撰写公众号活动宣传文案，时间和地点待用户补充。':''};}};
  const engine={create:(u,input)=>{const t={id:'task-fixture',...input,status:'ready',revision:0,spent:0,artifacts:{},steps:{},events:[],createdAt:new Date().toISOString()};tasks=[t];return t;},owned:()=>tasks[0]};
  const chat=createChat({db,knowledge,billing,tools,engine});mountKnowledge(app,{knowledge,route});mountChat(app,{chat,route});
  app.get('/api/auth/me',(req,res)=>res.json({success:true,user:req.authUser}));
  app.get('/api/agents/config',route(()=>({styles:catalog(),credits:balance,services:{text:true,image:true,search:true,wechat:true}})));
  app.get('/api/agents/tasks',route(()=>tasks));app.get('/api/agents/tasks/:id',route(()=>tasks[0]));app.get('/api/account',route(()=>({wallet:{balance}})));
  app.get('/',(req,res)=>res.sendFile(path.resolve(__dirname,'../public/agents.html')));app.use(express.static(path.resolve(__dirname,'../public')));
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});const errors=[];
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));const base='http://127.0.0.1:'+server.address().port;
    await page.emulateMedia({colorScheme:'light'});
    await page.goto(base);await page.getByText('模型已配置',{exact:true}).waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    await page.locator('[data-theme-choice="dark"]').click();
    await page.reload();await page.getByText('模型已配置',{exact:true}).waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    assert.equal(await page.locator('[data-theme-choice="dark"]').getAttribute('aria-checked'),'true');
    await page.locator('[data-theme-choice="system"]').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    await page.emulateMedia({colorScheme:'dark'});
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
    fs.mkdirSync(path.resolve(__dirname,'../test-results'),{recursive:true});
    await page.screenshot({path:path.resolve(__dirname,'../test-results/theme-dark.png'),fullPage:true});
    await page.locator('[data-theme-choice="light"]').click();
    await page.screenshot({path:path.resolve(__dirname,'../test-results/theme-light.png'),fullPage:true});
    await page.locator('[data-view="knowledge"]').click();
    assert.equal(await page.locator('#kb-tab-manage').getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('#kb-upload').isVisible(),false);
    await page.locator('#kb-tab-upload').click();assert.equal(await page.locator('#kb-upload').isVisible(),true);
    assert.equal(await page.locator('#kb-upload [name=replaceId]').count(),0);
    const picker=page.waitForEvent('filechooser');await page.locator('#kb-dropzone').click();await (await picker).setFiles({name:'brand.md',mimeType:'text/markdown',buffer:Buffer.from('# 品牌资料\n活动宣传报名费用为99元。<script>window.bad=1</script>')});
    await page.locator('#kb-upload [value=shared]').check();await page.locator('#kb-upload button.primary').click();await page.getByText('可使用',{exact:true}).waitFor();assert.equal(await page.locator('#kb-tab-manage').getAttribute('aria-selected'),'true');
    await page.locator('[data-doc]').first().click();await page.locator('#kb-edit').waitFor();assert.equal(await page.locator('#kb-remove').count(),0);assert.equal(await page.locator('[data-doc]').first().innerText(),'查看');assert.match(await page.locator('.knowledge-text').textContent(),/99元/);assert.equal(await page.evaluate(()=>window.bad),undefined);
    const id=knowledge.all('browser')[0].id;const foreign=await page.request.get(base+'/api/knowledge/'+id,{headers:{'x-test-user':'other'}});assert.equal(foreign.status(),400);
    await page.locator('.knowledge-dialog .dialog-close').click();
    fs.mkdirSync(path.resolve(__dirname,'../test-results'),{recursive:true});await page.screenshot({path:path.resolve(__dirname,'../test-results/knowledge-desktop.png')});
    if(process.env.KNOWLEDGE_ONLY==='1'){
      await page.reload();await page.getByText('模型已配置',{exact:true}).waitFor();await page.locator('[data-view="knowledge"]').click();
      await page.locator('#kb-list').getByText('brand.md',{exact:true}).waitFor();
      assert.equal(await page.locator('#kb-banner').count(),1);assert.deepEqual(errors,[]);
      page.once('dialog',dialog=>dialog.dismiss());await page.locator('[data-kb-delete]').click();assert.equal(knowledge.all('browser').length,1);
      page.once('dialog',dialog=>dialog.accept());await page.locator('[data-kb-delete]').click();await page.getByText('文档已删除',{exact:true}).waitFor();assert.equal(knowledge.all('browser').length,0);assert.equal(await page.locator('[data-kb-delete]').count(),0);
      console.log('Knowledge upload, detail, isolation, reload and confirmed deletion passed');return;
    }
    await page.locator('[data-view="chat"]').click();await page.locator('#chat-new').click();await page.locator('#chat-name').waitFor();
    await page.locator('#chat-input').fill('@');assert.equal(await page.locator('.mention-option').count(),6);
    await page.locator('#chat-input').press('Escape');assert.equal(await page.locator('#chat-mention-menu').isVisible(),false);
    await page.locator('#chat-input').fill('@作者');assert.equal(await page.locator('.mention-option').count(),1);
    await page.locator('#chat-input').press('Enter');await page.locator('[data-unmention=writer]').waitFor();assert.equal(await page.locator('#chat-input').inputValue(),'');
    await page.locator('#chat-input').fill('品牌资料的活动宣传报名费用是多少？');await page.locator('#chat-send-button').click();await page.getByText('内容作者正在输入…',{exact:true}).waitFor();assert.equal(await page.locator('.typing-dots i').count(),3);await page.getByText('作者根据品牌资料给出宣传标题。',{exact:true}).waitFor();assert.equal(await page.locator('.chat-typing').count(),0);
    await page.waitForFunction(()=>!document.querySelector('#chat-send-button').disabled);assert.equal(balance,49);await page.locator('.chat-message details').last().locator('summary').click();await page.getByText('brand.md · V1 · 第 1 段 · 品牌资料 ↗',{exact:true}).waitFor();
    await page.locator('[data-unmention=writer]').click();await page.locator('#chat-input').fill('请根据品牌资料整理公众号活动宣传文案简报');await page.locator('#chat-send-button').click();await page.locator('.chat-brief').waitFor();await page.waitForFunction(()=>!document.querySelector('#chat-send-button').disabled);assert.equal(balance,48);
    await page.reload();await page.locator('.chat-brief').waitFor();assert.equal(await page.locator('.from-user').count(),2,'chat survives refresh');
    await page.screenshot({path:path.resolve(__dirname,'../test-results/chat-desktop.png')});await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>document.querySelector('#sidebar').getBoundingClientRect().right<=1);await page.screenshot({path:path.resolve(__dirname,'../test-results/chat-mobile.png')});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('.chat-brief summary').click();await page.locator('[data-brief-form] button').click();await page.waitForFunction(()=>!document.querySelector('#work-view').hidden);assert.equal(tasks.length,1);
    // Deleted documents stop retrieval without changing saved chat history.
    knowledge.remove('browser',id);assert.equal(knowledge.search('browser','writer','品牌资料').length,0);
    assert.deepEqual(errors,[]);console.log('PASS: real Markdown upload/parser, protected document detail, safe text rendering, @ expert, knowledge citations, credit settlement, refresh persistence, mobile layout, chat-to-task confirmation.');
  }finally{await browser.close();await new Promise(r=>server.close(r));db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
