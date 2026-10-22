// UI checks use synthetic API responses and never invoke paid models or WeChat.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { formatArticle } = require('../server/agents/tools');
const {EXPERT_TOOLS,TOOL_CATALOG}=require('../server/agents/registry');
const {EXPERTS}=require('../server/agents/engine');
const {catalog,renderLayout}=require('../server/agents/styles');
const output = path.resolve(__dirname, '../test-results');
fs.mkdirSync(path.join(output,'browser-temp'),{recursive:true});
process.env.TEMP = process.env.TMP = path.join(output,'browser-temp');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.TEST_BASE_URL || 'http://localhost:3001';
(async () => {
  const browser = await chromium.launch({ executablePath:process.env.CHROME_PATH || undefined, headless:true });
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base);await page.locator('#core-status').waitFor();await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:path.join(output,'agents-desktop.png'),fullPage:true});
    assert.equal(await page.locator('h1').first().innerText(),'一个想法，一支专家团队。');
    assert.equal(await page.locator('.expert-node').count(),6);
    await page.locator('.sidebar [data-view="team"]').click();
    assert.equal(await page.locator('.expert-card:visible').count(),6);
    await page.locator('[data-action="new"]').first().click();
    await page.locator('[data-prompt]').first().click();
    assert.match(await page.locator('#brief').inputValue(),/秋季露营/);
    await page.locator('#start-button').click();assert.equal(await page.locator('#auth-dialog').evaluate(el=>el.open),true);
    await page.locator('[data-close="auth-dialog"]').click();
    let loggedIn=false, task=null, published=0, topicCalls=0;
    let testCalls=0, saveCalls=[], expertModels={}, memories=[], accountBalance=100, logoutCalls=0;
    const settings={text:{provider:'custom',billingMode:'custom',apiUrl:'https://example.com/chat/completions',model:'demo-model',apiKeyConfigured:true},image:{provider:'aliyun',billingMode:'pay_as_you_go',apiUrl:'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',model:'demo-image',apiKeyConfigured:true},wechatAppId:'wx-demo',wechatAppSecretConfigured:true,tavilyApiKeyConfigured:true};
    const pixel='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
    const article={title:'周末，去山野找回自己的节奏',digest:'一份面向城市读者的秋季露营指南。',sections:[{heading:'把准备做在出发之前',paragraphs:['提前了解目的地天气与营地规则，选择合适的装备。','把安全与环境保护放在计划的第一位。']}]};
    await page.route('**/api/**', async route=>{
      const req=route.request(),url=new URL(req.url()),p=url.pathname;
      let data={};
      if(p==='/api/account')data={user:{username:'测试账户',isGuest:false},wallet:{balance:accountBalance},transactions:[{type:'refund',feature:'agent_writer',amount:1,created_at:new Date().toISOString()}]};
      else if(p==='/api/billing/products')data={products:[{id:'demo',name:'创作套餐',credits:100,price_cents:1000}]};
      else if(p==='/api/billing/redeem'){if(req.postDataJSON().code==='bad')return route.fulfill({status:400,json:{success:false,error:'兑换码无效'}});accountBalance+=50;data={credits:50};}
      else if(p==='/api/auth/change-password')data={};
      else if(p==='/api/auth/logout'){logoutCalls++;data={};}
      else if(p==='/api/agents/toolkit')data={guest:false,experts:EXPERTS.map(e=>({...e,model:expertModels[e.id]||{enabled:false,provider:'custom',billingMode:'custom',apiUrl:'',model:'',apiKeyConfigured:false},tools:EXPERT_TOOLS[e.id].map(id=>({id,...TOOL_CATALOG[id]}))}))};
      else if(p.match(/^\/api\/agents\/experts\/[^/]+\/model$/)){const id=p.split('/')[4],body=req.postDataJSON();expertModels[id]={...body,apiKeyConfigured:body.apiKey?true:expertModels[id]?.apiKeyConfigured||false};delete expertModels[id].apiKey;data=expertModels[id];}
      else if(p.match(/^\/api\/agents\/experts\/[^/]+\/test$/))data={message:'独立模型测试通过'};
      else if(p==='/api/agents/memories'){if(req.method()==='POST'){const body=req.postDataJSON();if(body.id)memories=memories.map(m=>m.id===body.id?{...m,...body}:m);else memories.push({...body,id:'memory-1',source:'用户手动保存',updatedAt:new Date().toISOString()});}data=memories;}
      else if(p.startsWith('/api/agents/memories/')&&p.endsWith('/delete')){memories=[];data=memories;}
      else if(p==='/api/settings') {
        if(req.method()==='POST'){const body=req.postDataJSON();saveCalls.push(body);for(const type of ['text','image'])if(body[type]){settings[type]={...settings[type],...body[type],apiKeyConfigured:body[type].clearApiKey?false:body[type].apiKey?true:settings[type].apiKeyConfigured};delete settings[type].apiKey;delete settings[type].clearApiKey;}}
        data=settings;
      } else if(p.startsWith('/api/settings/test/')) {testCalls++;if(p.endsWith('/search'))return route.fulfill({status:400,json:{success:false,error:'搜索服务 HTTP 403：请检查密钥与服务额度'}});data={message:'实际请求成功',durationMs:120,url:p.endsWith('/image')?'data:image/png;base64,'+pixel:undefined};}
      else if(p==='/api/auth/me'){if(!loggedIn)return route.fulfill({status:401,json:{success:false,error:'请先登录'}});return route.fulfill({json:{success:true,user:{id:'ui-fixture',username:'测试账户',isGuest:false}}});}
      if(p==='/api/auth/login')loggedIn=true;
      else if(p==='/api/agents/config')data={credits:100,styles:catalog(),services:{text:true,image:true,search:true,wechat:true,guest:false}};
      else if(p==='/api/wechat/materials')data={images:[{media_id:'test-material-id',name:'品牌素材'}],total_count:1};
      else if(p.startsWith('/api/wechat/material/'))return route.fulfill({contentType:'image/png',body:Buffer.from(pixel,'base64')});
      else if(p.endsWith('/layout-preview'))data={html:renderLayout(article,[],url.searchParams.get('style'),()=>formatArticle(article))};
      else if(p==='/api/agents/tasks'&&req.method()==='GET')data=task?[{...task,title:task.brief}]:[];
      else if(p==='/api/agents/tasks'&&req.method()==='POST'){
        task={intakeRound:0,intake:{kind:'knowledge',objective:'秋季露营实用指南',brief:'为城市年轻读者创作秋季露营指南，强调安全准备与环境保护，不写成宣传文案。',questions:['有哪些必须纳入的资料？'],missing:[]},id:'ui-task',brief:'秋日露营内容创作测试',status:'awaiting_details',budget:20,spent:3,revision:0,updatedAt:new Date().toISOString(),steps:{},events:[{id:'e1',expert:'chief',message:'三个选题已准备就绪',at:new Date().toISOString()}],artifacts:{research:{summary:'测试资料已整理，请选择方向。',topics:[1,2,3].map(i=>({title:`秋日露营选题 ${i}`,angle:'从城市生活切入周末户外体验',reason:'贴近目标读者'}))},sources:[{title:'测试参考资料',url:'https://example.com',content:'用于界面验证的资料。'}]}};data=task;
      } else if(p.endsWith('/intake')){task.status='awaiting_brief';task.intake.questions=[];data=task;}
      else if(p.endsWith('/confirm-brief')){task.status='awaiting_topic';task.steps.search={expert:'research',label:'检索相关资料与来源',tool:'Tavily · 联网检索',status:'done',cost:1,startedAt:new Date().toISOString(),completedAt:new Date().toISOString(),durationMs:300,result:[{title:'秋季露营安全准备',url:'https://example.com/camping',content:'不应展示的长正文摘要'}]};data=task;}
      else if(p.endsWith('/topic')){
        topicCalls++;
        task={...task,status:'awaiting_cover',spent:6,steps:{layout:{expert:'publisher',label:'选择排版',tool:'文本模型 · 排版发布专员',status:'done',cost:1,startedAt:new Date(Date.now()-1000).toISOString(),completedAt:new Date().toISOString(),durationMs:1000}},artifacts:{...task.artifacts,topic:task.artifacts.research.topics[0],article,html:formatArticle(article),layout:{styleId:'general:business',name:'简约商务风',reason:'适合文章结构'},review:{approved:true,summary:'测试审核通过',issues:[]}}};data=task;
      } else if(p.endsWith('/delivery')) {
        const input=req.postDataJSON();
        if(input.type==='layout'){task.artifacts.html=renderLayout(article,[],input.styleId,()=>formatArticle(article));task.artifacts.layout={styleId:input.styleId,name:catalog().layouts.find(s=>s.id===input.styleId).name,reason:'用户选择'};}
        else if(input.source==='ai'){task.artifacts.cover={source:'ai',url:`data:image/png;base64,${pixel}`};task.artifacts.visual={name:'极简专业',styleId:'clean-professional',reason:'专家根据文章选择',concept:'测试画面'};task.spent+=4;}
        else task.artifacts.cover={source:'material',media_id:input.mediaId,url:'/api/wechat/material/test-material-id'};
        task.status=task.artifacts.cover?'awaiting_review':'awaiting_cover';task.draftOutdated=!!task.artifacts.draft;
        if(input.source==='ai'){
          task.status='running';task.steps.cover={expert:'visual',label:'生成封面',tool:'生图 API · 封面生成',status:'running',cost:3,startedAt:new Date().toISOString()};
        }
        data=task;
      } else if(p.endsWith('/publish')){published++;task={...task,status:'published',artifacts:{...task.artifacts,draft:{media_id:'test-draft-id'}}};data=task;}
      else if(p==='/api/agents/tasks/ui-task'){
        if(task.status==='running'){task.status='awaiting_review';task.steps.cover.status='done';task.steps.cover.completedAt=new Date().toISOString();task.steps.cover.durationMs=Date.now()-Date.parse(task.steps.cover.startedAt);}
        data=task;
      }
      return route.fulfill({json:{success:true,data}});
    });
    await page.locator('#start-button').click();
    await page.locator('#username').fill('testuser');await page.locator('#password').fill('testpassword');await page.locator('#login-form [type="submit"]').click();
    await page.waitForFunction(()=>!document.getElementById('auth-dialog').open);
    await page.locator('#start-button').click();await page.locator('#intake-form').waitFor();
    assert.equal(topicCalls,0);assert.equal(await page.locator('[data-topic]').count(),0);
    await page.screenshot({path:path.join(output,'agents-intake.png'),fullPage:true,animations:'disabled'});
    await page.locator('#intake-answer').fill('强调安全准备、天气和环境保护，其他没有补充');await page.locator('#intake-form [type="submit"]').click();
    await page.locator('#brief-confirm-form').waitFor();assert.equal(topicCalls,0);
    assert.equal(await page.locator('#brief-kind').inputValue(),'knowledge');
    await page.screenshot({path:path.join(output,'agents-brief-confirm.png'),fullPage:true,animations:'disabled'});
    await page.locator('.intent-correction summary').click();
    await page.locator('#confirmed-brief').fill('为城市年轻读者创作秋季露营实用指南，强调安全准备、天气和环境保护。');
    await page.locator('#brief-confirm-form [type="submit"]').click();await page.locator('[data-topic="0"]').waitFor();
    const searchCard=page.locator('[data-entry="step-search"]');assert.match(await searchCard.innerText(),/联网搜索 · 选题研究员/);
    await searchCard.locator('summary').click();assert.equal(await searchCard.locator('.search-result-link').getAttribute('href'),'https://example.com/camping');assert.doesNotMatch(await searchCard.innerText(),/不应展示的长正文摘要/);
    await page.locator('[data-topic="0"]').click();await page.locator('.article-frame').waitFor();
    await page.evaluate(()=>{window.originalPreviewFrame=document.querySelector('.article-frame');});
    await page.locator('[data-preview="article"]').click();
    assert.equal(await page.evaluate(()=>window.originalPreviewFrame===document.querySelector('.article-frame')),true,'unchanged preview must retain its iframe instead of reloading');
    assert.equal(await page.locator('#recent-tasks').count(),0);
    await page.getByRole('heading',{name:'视觉设计师：这次封面用哪一种？'}).waitFor();
    assert.match(await page.locator('#task-timeline').innerText(),/文本模型 · 排版发布专员/);
    assert.equal(await page.locator('.team-canvas.compact').count(),1);
    await page.locator('#network-toggle').click();assert.equal(await page.locator('.team-canvas.compact').count(),0);
    await page.locator('#network-toggle').click();
    assert.match(await page.locator('#decision-jump').innerText(),/需要你确认/);
    await page.locator('#preview-expand').click();assert.match(await page.locator('#expanded-content iframe').getAttribute('srcdoc'),/准备/);
    await page.locator('[data-close="preview-dialog"]').click();
    await page.locator('[data-delivery="layout"]').click();
    const initialLayout=await page.locator('.layout-choice.selected').getAttribute('data-layout');
    await page.locator('[data-layout="custom:cyberpunk"]').hover();
    assert.equal(await page.locator('.layout-choice.selected').getAttribute('data-layout'),initialLayout,'hover must not select a template');
    await page.locator('[data-layout="custom:cyberpunk"]').click();
    assert.equal(await page.locator('[data-layout="custom:cyberpunk"]').getAttribute('aria-pressed'),'true');
    await page.locator('[data-layout="custom:popArt"]').hover();
    assert.equal(await page.locator('.layout-choice.selected').getAttribute('data-layout'),'custom:cyberpunk','selection must persist after pointer moves');
    await page.waitForFunction(()=>document.getElementById('layout-preview-frame').srcdoc.includes('#0b0d15'));
    assert.match(await page.locator('#layout-preview-frame').getAttribute('srcdoc'),/把准备做在出发之前/);
    await page.screenshot({path:path.join(output,'agents-layout-picker.png'),fullPage:true,animations:'disabled'});
    await page.locator('#apply-layout').click();await page.waitForFunction(()=>!document.getElementById('layout-dialog').open);
    await page.locator('[data-cover-ask="ai"]').click();
    assert.equal(await page.locator('[name="cover-style"]').count(),5);
    await page.locator('#generate-cover').click();await page.locator('.expert-node.pink.is-running').waitFor();
    assert.equal(await page.locator('#task-timeline .tool-spinner').count(),1);
    assert.match(await page.locator('[data-start]').innerText(),/秒/);
    await page.locator('[data-action="publish"]').waitFor();
    assert.match(await page.locator('.article-heading').innerText(),/山野/);
    await page.locator('[data-preview="sources"]').click();assert.equal(await page.locator('.source-card').count(),1);
    await page.locator('[data-preview="article"]').click();
    await page.screenshot({path:path.join(output,'agents-task.png'),fullPage:true});
    await page.locator('[data-action="publish"]').click();assert.equal(published,0);
    await page.locator('#confirm-publish').click();await page.getByRole('heading',{name:'草稿已送达，创作任务完成。'}).waitFor();assert.equal(published,1);
    await page.reload();await page.getByRole('heading',{name:'草稿已送达，创作任务完成。'}).waitFor();assert.equal(published,1);
    await page.locator('[data-preview="cover"]').click();await page.locator('[data-delivery="cover"]').click();
    await page.locator('[data-cover-source="material"]').click();await page.locator('[data-media="test-material-id"]').click();
    await page.locator('#apply-material').click();await page.getByText('本地成果已修改，尚未同步到公众号。原草稿保持不变；再次确认提交将创建一篇新草稿。').waitFor();
    assert.equal(topicCalls,1);assert.equal(published,1);
    await page.setViewportSize({width:390,height:844});
    await page.locator('[data-preview="article"]').click();await page.locator('[data-delivery="layout"]').click();
    await page.locator('[data-layout="custom:popArt"]').click();await page.waitForFunction(()=>document.getElementById('layout-preview-frame').srcdoc.includes('#fff8f0'));
    await page.screenshot({path:path.join(output,'agents-mobile-layout.png'),fullPage:true,animations:'disabled'});
    assert.equal(await page.locator('#layout-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'mobile style dialog must not overflow');
    await page.locator('[data-close="layout-dialog"]').click();
    await page.locator('[data-action="menu"]').click();
    assert.equal(await page.locator('.sidebar [data-action="new"]').count(),0,'sidebar must not duplicate the new-task entry');
    await page.locator('.sidebar [data-view="team"]').click();await page.locator('#team-view [data-action="new"]').click();
    await page.screenshot({path:path.join(output,'agents-mobile.png'),fullPage:true,animations:'disabled'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile must not overflow');

    await page.setViewportSize({width:1440,height:1000});
    await page.locator('.sidebar [data-view="settings"]').click();
    await page.locator('.service-card').first().waitFor();
    assert.equal(await page.locator('.service-card').count(),4);
    const textForm=page.locator('[data-service="text"]');
    assert.equal(await textForm.locator('[name="apiKey"]').inputValue(),'');
    await textForm.locator('[data-test-service]').click();await page.waitForFunction(()=>document.querySelector('[data-service="text"] .service-state').textContent.includes('测试通过'));
    await textForm.locator('[name="model"]').fill('changed-model');
    await textForm.locator('[data-test-service]').click();assert.equal(testCalls,1);
    page.once('dialog',dialog=>dialog.dismiss());await page.locator('.sidebar .nav[data-view="work"]').click();assert.equal(await page.locator('#settings-view').isVisible(),true);
    await textForm.locator('[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('[data-service="text"] .service-result').textContent.includes('已加密保存'));
    assert.equal(saveCalls.length,1);assert.equal(Object.keys(saveCalls[0]).join(','),'text');
    assert.equal(saveCalls[0].text.apiKey,'');
    await textForm.locator('[name="clearApiKey"]').check();await textForm.locator('[type="submit"]').click();
    await page.waitForFunction(()=>document.querySelector('[data-service="text"] .service-result').textContent.includes('已加密保存'));
    assert.equal(saveCalls[1].text.clearApiKey,true);
    await page.locator('[data-test-service="search"]').click();await page.getByText('搜索服务 HTTP 403：请检查密钥与服务额度').waitFor();
    await page.locator('[data-test-service="image"]').click();await page.locator('.service-test-image img').waitFor();
    await page.screenshot({path:path.join(output,'agents-settings-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'agents-settings-mobile.png'),fullPage:true,animations:'disabled'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile settings must not overflow');
    await page.evaluate(()=>localStorage.setItem('pm-task-ui-fixture','ui-task'));
    await page.reload();await page.locator('.service-card').first().waitFor();assert.equal(await page.locator('#settings-view').isVisible(),true);

    await page.setViewportSize({width:1440,height:1000});await page.locator('.sidebar [data-view="toolkit"]').click();
    await page.locator('.expert-tool-card').first().waitFor();assert.equal(await page.locator('.expert-tool-card').count(),6);
    const reviewer=page.locator('.expert-tool-card').filter({has:page.getByRole('heading',{name:'审稿编辑',exact:true})});
    assert.match(await reviewer.innerText(),/联网搜索/);assert.equal(await page.locator('#toolkit-content #memory-editor').count(),0);assert.equal(await page.locator('.expert-tool-list').getByText('长期记忆',{exact:true}).count(),0);await reviewer.locator('summary').click();
    await reviewer.locator('form').evaluate(form=>{form.elements.model.value='saved-login-name';form.elements.apiKey.value='saved-login-password';form.elements.apiKey.dispatchEvent(new Event('input',{bubbles:true}));});
    const autofillDialogs=[];const autoHandler=d=>{autofillDialogs.push(d.message());d.dismiss();};page.on('dialog',autoHandler);
    await page.locator('.sidebar [data-view="team"]').click();assert.equal(await page.locator('#team-view').isVisible(),true);assert.deepEqual(autofillDialogs,[]);page.off('dialog',autoHandler);
    await page.locator('.sidebar [data-view="toolkit"]').click();await reviewer.locator('[data-edit-model]').click();assert.equal(await reviewer.locator('[name="apiKey"]').inputValue(),'');assert.notEqual(await reviewer.locator('[name="model"]').inputValue(),'saved-login-name');
    await reviewer.locator('[name="enabled"]').selectOption('true');await reviewer.locator('[name="apiUrl"]').fill('https://example.com/review');await reviewer.locator('[name="model"]').fill('independent-reviewer');await reviewer.locator('[name="apiKey"]').fill('test-key');
    page.once('dialog',d=>d.dismiss());await page.locator('.sidebar .nav[data-view="work"]').click();assert.equal(await page.locator('#toolkit-view').isVisible(),true);
    await reviewer.locator('[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('[data-expert="reviewer"] .service-result').textContent.includes('已加密保存'));
    assert.equal(expertModels.reviewer.model,'independent-reviewer');assert.equal(await reviewer.locator('[name="apiKey"]').inputValue(),'');
    await reviewer.locator('[data-expert-test]').click();await page.getByText('独立模型测试通过',{exact:true}).waitFor();
    await reviewer.locator('summary').click();await page.screenshot({path:path.join(output,'agents-toolkit-desktop.png'),fullPage:true,animations:'disabled'});
    await page.locator('.sidebar [data-view="memory"]').click();await page.locator('#memory-editor').waitFor();
    await page.locator('#memory-editor textarea').fill('尚未保存');page.once('dialog',d=>d.dismiss());await page.locator('.sidebar [data-view="toolkit"]').click();assert.equal(await page.locator('#memory-view').isVisible(),true);await page.locator('#memory-cancel').click();
    await page.locator('#memory-editor [name="expert"]').selectOption('writer');await page.locator('#memory-editor textarea').fill('品牌语气自然克制');await page.locator('#memory-editor [type="submit"]').click();await page.locator('.memory-item').waitFor();
    await page.locator('[data-memory-edit]').click();await page.locator('#memory-editor textarea').fill('品牌语气自然克制，避免夸张用词');await page.locator('#memory-editor [type="submit"]').click();await page.getByText('品牌语气自然克制，避免夸张用词',{exact:true}).waitFor();
    await page.screenshot({path:path.join(output,'agents-memory-desktop.png'),fullPage:true,animations:'disabled'});
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'agents-memory-mobile.png'),fullPage:true,animations:'disabled'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile toolkit must not overflow');
    page.once('dialog',d=>d.accept());await page.locator('[data-memory-delete]').click();await page.waitForFunction(()=>!document.querySelector('.memory-item'));
    await page.reload();await page.locator('#memory-editor').waitFor();assert.equal(await page.locator('#memory-view').isVisible(),true);

    await page.locator('[data-action="menu"]').click();
    await page.locator('#account-button').click();await page.getByText('测试账户 · 正式账户',{exact:true}).waitFor();
    assert.equal(logoutCalls,0,'opening account must not log out');
    await page.locator('#ac-buy').click();await page.getByText('创作套餐',{exact:true}).waitFor();
    await page.locator('#ac-redeem input').fill('bad');await page.locator('#ac-redeem button').click();await page.getByText('兑换码无效',{exact:true}).waitFor();
    await page.locator('#ac-redeem input').fill('valid');await page.locator('#ac-redeem button').click();await page.waitForFunction(()=>document.querySelector('#ac-balance').textContent==='150');
    await page.locator('#ac-password summary').click();await page.locator('#ac-password input[name="oldPassword"]').fill('old-password');await page.locator('#ac-password input[name="newPassword"]').fill('new-password');await page.locator('#ac-password input[name="confirmPassword"]').fill('different-password');await page.locator('#ac-password button').click();await page.getByText('两次输入的新密码不一致',{exact:true}).waitFor();
    await page.locator('#ac-password input[name="confirmPassword"]').fill('new-password');await page.locator('#ac-password button').click();await page.getByText('密码修改成功',{exact:true}).waitFor();
    await page.locator('#agent-account').evaluate(el=>el.scrollTop=0);
    assert.equal(await page.locator('#agent-account').evaluate(el=>el.scrollWidth<=el.clientWidth),true,'mobile account should not overflow horizontally');
    await page.screenshot({path:path.join(output,'agents-account-mobile.png')});
    await page.setViewportSize({width:1440,height:1000});await page.locator('#agent-account').evaluate(el=>el.scrollTop=0);await page.screenshot({path:path.join(output,'agents-account-desktop.png')});
    await page.locator('[data-account-close]').click();
    await page.setViewportSize({width:1100,height:360});
    assert.equal(await page.locator('#sidebar').evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop>0&&getComputedStyle(el).overflowY==='auto';}),true,'short/zoomed layout navigation must scroll');
    await page.locator('#account-button').scrollIntoViewIfNeeded();assert.equal(await page.locator('#account-button').isVisible(),true);
    assert.deepEqual(errors,[]);
    console.log('PASS: desktop/mobile, six experts, original HTML hover preview, layout switching, cover source question, AI style choice, material selection, no duplicate navigation, tool activity, publication approval, unsynced warning, reload recovery, new settings save/clear/test/error, unsaved guard, compact experts, large preview, settings reload, no page errors.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
