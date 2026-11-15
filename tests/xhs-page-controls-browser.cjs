// Synthetic UI checks; no model requests, real accounts, or publishing.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..'),output=path.join(root,'test-results');
fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('http://mango.test/**',route=>{
   const pathname=new URL(route.request().url()).pathname;
   const file=path.resolve(root,'public','.'+pathname);
   if(file.startsWith(path.join(root,'public')+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.css')?'text/css':file.endsWith('.woff2')?'font/woff2':'application/octet-stream'});
   return route.fulfill({contentType:'text/html',body:'<html><body></body></html>'});
  });
  await page.route('**/api/xhs/tasks/fixture/images/*',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII=','base64')}));
  await page.goto('http://mango.test/');
  await page.setContent('<html><head><base href="http://mango.test/"></head><body><main></main><div id="xhs-ip-list"></div><div id="xhs-ip-detail"></div><div id="xhs-history-list"></div><button id="xhs-new-ip"></button></body></html>');
  for(const css of ['agents.css','agent-workspace.css','agent-theme.css','agent-xhs.css','agent-polish.css'])await page.addStyleTag({content:fs.readFileSync(path.join(root,'public/css',css),'utf8')});
  await page.addScriptTag({content:'window.agentExpertLabels={badge:()=>"<span class=expert-platform-badge>小红书</span>"};'});
  for(const js of ['agent-records.js','agent-image-download.js','agent-xhs-poster.js','../templates/xiaohongshu/font-options.js','../templates/xiaohongshu/invitation.js','../templates/xiaohongshu/styles.js','../templates/xiaohongshu/plan-impact.js','../templates/xiaohongshu/shared/text-layout.js','../templates/xiaohongshu/layouts/knowledge-card.js','../templates/xiaohongshu/layouts/comparison.js','../templates/xiaohongshu/layouts/steps.js','../templates/xiaohongshu/layouts/photo-caption.js','../templates/xiaohongshu/layouts/grid.js','../templates/xiaohongshu/layouts/full-bleed.js',...['talk-subtitle','cosmic-cover','cosmic-focus','journal-cover','parallel-reading'].map(id=>'../templates/xiaohongshu/layouts/'+id+'.js'),'../templates/xiaohongshu/renderer.js','../templates/xiaohongshu/reflow.js','agent-task-status.js','agent-xhs-presentation.js','agent-xhs-flow.js','agent-xhs-capacity.js','agent-xhs.js'])await page.addScriptTag({content:fs.readFileSync(path.join(root,'public/js',js),'utf8')});
  await page.evaluate(async()=>{
   const body='这是用户提供的真实文案。',note={title:'测试笔记',body,tags:['真实'],pages:Array.from({length:3},(_,i)=>({heading:'第'+(i+1)+'页',body:'正文重点'}))};
   window.fixture={id:'fixture',visualVersion:2,creationMode:'draft',sourceNote:{title:'',body,tags:[]},brief:body,budget:30,spent:1,status:'awaiting_image_text',events:[],images:{},publishPages:{}};window.calls=[];window.messages=[];window.note=note;
   const api=async(url,input)=>{
    window.calls.push({url,input});if(url==='/xhs/tasks')return [{id:fixture.id,updatedAt:'2026-10-18T00:00:00Z'}];if(url==='/xhs/tasks/slow')return new Promise(resolve=>{window.resolveSlow=resolve;});if(url==='/xhs/analysis/status')return {loggedIn:window.analysisConnected||false};if(url.endsWith('/budget'))window.fixture={...fixture,budget:input.budget};if(url==='/xhs/profiles')return [];if(url.includes('/publisher/'))return {connected:Boolean(window.browserConnected)};
    if(url.endsWith('/image-text')){window.fixture={...fixture,images:{0:{name:'one.png'},1:{name:'two.png'},2:{name:'three.png'}},status:'awaiting_revision',imageTextMode:input.productionType==='images'?'none':'full',note:structuredClone(note),design:{reason:'已制定方案',recommendedMode:'ai',pages:note.pages.map(()=>({prompt:'卡片',layout:'balanced'}))},mode:'ai',review:{summary:'请删除多余说明',blockingIssues:['删除内部备注'],suggestions:['语气更简洁'],fingerprint:'review-1'}};}
    if(url.endsWith('/revise')){window.fixture={...fixture,status:'awaiting_plan',styleRecommendation:{templateStyle:'minimal',reason:'突出正文层次'},templateStyle:'minimal',note:{...note,body:'修改后的真实文案'},review:{summary:'审核通过',blockingIssues:[],suggestions:[],approved:true,fingerprint:'review-2'}};}
    if(url.endsWith('/confirm')&&fixture.creationMode==='photos'){window.fixture={...fixture,note:{...input.note,pages:input.photoOrder.map(i=>({heading:'原图 '+i,body:'原图'}))},photoOrder:input.photoOrder,review:null,images:Object.fromEntries(input.photoOrder.map((id,i)=>[i,fixture.originalPhotos[id]]))};return structuredClone(fixture);}
    if(url.endsWith('/confirm'))window.fixture={...fixture,design:{...fixture.design,pages:fixture.design.pages.map((p,i)=>({...p,fontFamily:input.fontFamilies?.[i]||p.fontFamily,fontSize:input.fontSizes?.[i]??p.fontSize,layout:input.layouts?.[i]||p.layout,textPosition:input.overlayPositions?.[i]||p.textPosition,prompt:input.prompts?.[i]||p.prompt}))},invitationVariables:input.invitationVariables||fixture.invitationVariables,note:input.note,mode:input.mode,templateStyle:input.templateStyle,confirmedPlan:true,palette:input.palette,status:fixture.note.pages.every((_,i)=>fixture.images[i])?'done':'awaiting_images'};
    return structuredClone(window.fixture);
   };
   const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   window.ui=window.createXhsUI({api,esc,isSignedIn:()=>true,avatar:e=>'<span class="expert-avatar">'+e.mark+'</span>',setView:()=>{document.getElementById('xhs-view').hidden=false;void window.ui.open('xhs');},toast:m=>messages.push(m)});await ui.load('fixture');
  });

  await page.evaluate(async()=>{
   fixture={...fixture,creationMode:'idea',productionType:'mixed',mode:'ai-full',imageTextMode:'full',templateStyle:'notion',status:'awaiting_plan',note:structuredClone(note),design:{reason:'测试',pages:note.pages.map(()=>({prompt:'杯子近景，无文字，无页码',layout:'balanced',placement:'top'}))}};
   await ui.load('fixture');
  });
  await page.locator('[data-xhs-tab="images"]').click();
  assert.equal(await page.locator('select[name=mode]').isVisible(),true);
  assert.equal(await page.locator('select[name=mode]').inputValue(),'ai-full');
  for(const name of ['placement','fontFamily','fontSize','overlayPosition','textColor','density','layout'])assert.equal(await page.locator('[name="'+name+'_0"]').isVisible(),false,name);
  assert.equal(await page.locator('[name^=bodyFrame_]').count(),0);
  assert.equal(await page.locator('[data-xhs-rewrite-prompts]').count(),3);
  assert.match(await page.locator('[name=prompt_1]').inputValue(),/2\/3/);
  assert.doesNotMatch(await page.locator('[name=prompt_1]').inputValue(),/无文字|无页码/);
  assert.equal(await page.locator('[data-xhs-review]').count(),0);

  await page.locator('select[name=mode]').selectOption('ai');
  for(const name of ['placement','fontFamily','fontSize','overlayPosition','textColor','density','layout'])assert.equal(await page.locator('[name="'+name+'_0"]').isVisible(),true,name);
  const labels=await page.locator('.xhs-page').first().locator('.xhs-poster-option-grid>label').allTextContents();
  assert.equal(labels.length,6);
  assert.ok(labels[0].startsWith('字体'));assert.ok(labels[1].startsWith('正文字号'));
  assert.match(await page.locator('[name=prompt_1]').inputValue(),/无文字、无页码/);
  await page.locator('[name=fontSize_0]').selectOption('32');
  await page.locator('[name=layout_0]').selectOption('comparison');
  await page.locator('[name=fontFamily_0]').selectOption('wenkai');
  await page.locator('button[form=xhs-plan]').last().click();
  const saved=await page.evaluate(()=>calls.filter(c=>c.url.endsWith('/confirm')).at(-1).input);
  assert.equal(saved.fontSizes[0],32);assert.equal(saved.fontFamilies[0],'wenkai');assert.equal(saved.layouts[0],'comparison');
  assert.equal(saved.fontSizes[1],0);
  assert.equal(await page.locator('[name=fontSize_0]').inputValue(),'32');
  assert.equal(await page.locator('[name=fontFamily_0]').inputValue(),'wenkai');
  await page.locator('.xhs-plan-details>summary').click();
  await page.locator('.xhs-page-confirmation>summary').nth(1).click();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('[data-xhs-rewrite-prompts="1"]').click();
  assert.equal(await page.evaluate(()=>calls.filter(c=>c.url.endsWith('/rewrite-prompts')).at(-1).input.index),1);
  await page.setViewportSize({width:680,height:1000});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.setViewportSize({width:1440,height:1000});
  await page.screenshot({path:path.join(output,'xhs-page-controls.png'),fullPage:true});

  await page.evaluate(async()=>{fixture={...fixture,status:'done',confirmedPlan:true,images:{0:{name:'one.png'},1:{name:'two.png'}}};await ui.load('fixture');});
  assert.equal(await page.locator('[data-xhs-review]').count(),0);
  await page.evaluate(async()=>{fixture.images[2]={name:'three.png'};await ui.load('fixture');});
  assert.equal(await page.locator('[data-xhs-review] .expert-avatar').count(),1);
  assert.equal(await page.locator('[data-xhs-review] .xhs-question-author>.expert-platform-badge').count(),1);
  await page.locator('[data-xhs-review]').screenshot({path:path.join(output,'xhs-review-ready.png')});
  await page.evaluate(async()=>{
   fixture={...fixture,status:'failed',confirmedPlan:false,images:{},error:'图片风格无效',events:[{label:'配图专家 · 制定逐页方案与推荐风格',status:'failed',error:'图片风格无效',at:new Date().toISOString()}]};
   await ui.load('fixture');
  });
  assert.equal(await page.locator('[data-xhs-resume]').count(),0);
  assert.equal(await page.locator('[data-xhs-retry]').count(),1);
  await page.locator('[data-xhs-retry]').click();
  assert.deepEqual(await page.evaluate(()=>calls.filter(c=>c.url.endsWith('/resume')).at(-1).input),{});
  await page.evaluate(async()=>{
   fixture={...fixture,status:'awaiting_plan',creationMode:'poster',posterLayout:'invitation',mode:'ai',events:[],error:'',note:{...note,pages:[note.pages[0]]},design:{reason:'请柬',pages:[{layout:'balanced',prompt:'不会用于邀请函生图的旧提示词'}]}};
   await ui.load('fixture');
  });
  assert.equal(await page.locator('#xhs-team-decisions [data-xhs-invitation]').isVisible(),true);
  assert.equal(await page.locator('[name=prompt_0]').isVisible(),false);
  assert.equal(await page.locator('[data-xhs-rewrite-prompts]').isVisible(),false);
  assert.equal(await page.getByText('查看完整提示词模板').count(),0);
  await page.locator('[data-example=changsha]').click();
  assert.equal(await page.locator('[name=main_text]').inputValue(),'第1页');
  assert.equal(await page.locator('[name=invitation_brief]').inputValue(),'这是用户提供的真实文案。');
  assert.match(await page.locator('[name=visual_style]').inputValue(),/黑色手绘线条/);
  await page.locator('[data-example=lantern]').click();
  assert.equal(await page.locator('[name=main_text]').inputValue(),'第1页');
  assert.match(await page.locator('[name=visual_style]').inputValue(),/金色细线/);
  await page.locator('[data-example=garden]').click();
  assert.equal(await page.locator('[name=main_text]').inputValue(),'第1页');
  await page.locator('[name=main_text]').fill('朋友小聚');
  await page.locator('button[form=xhs-plan]').last().click();
  assert.equal(await page.evaluate(()=>calls.filter(c=>c.url.endsWith('/confirm')).at(-1).input.invitationVariables.main_text),'朋友小聚');
  await page.locator('#xhs-team-decisions').screenshot({path:path.join(output,'xhs-invitation-variables.png')});
  await page.locator('[data-xhs-poster-option=layout]').selectOption('photo');
  assert.equal(await page.locator('[data-xhs-invitation]').isVisible(),false);
  await page.locator('[data-xhs-poster-option=layout]').selectOption('invitation');
  assert.equal(await page.locator('[data-xhs-invitation]').isVisible(),true);


  await page.route('**/api/xhs/tasks/fixture/poster-assets/*',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII=','base64')}));
  await page.evaluate(async()=>{fixture.posterLayout='invitation';fixture.posterAssets={logo:{name:'logo.png'},qr:{name:'qr.png'}};await ui.load('fixture');});
  await page.locator('[data-xhs-asset-position=logo]').selectOption('top-right');
  await page.waitForFunction(()=>calls.some(c=>c.input?.assetPositions?.logo==='top-right'));
  await page.locator('[data-xhs-asset-position=qr]').selectOption('bottom-left');
  await page.waitForFunction(()=>calls.some(c=>c.input?.assetPositions?.qr==='bottom-left'));
  assert.equal(await page.locator('[data-xhs-asset-position=qr]').inputValue(),'bottom-left');
  assert.deepEqual(errors,[]);

  console.log('PASS: mode selection, single-page prompts, page typography controls, reviewer placement and saved per-page settings');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
