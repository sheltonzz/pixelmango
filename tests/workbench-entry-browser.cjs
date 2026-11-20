const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../public');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.pathname==='/builtin-skills.json')return route.fulfill({json:require('../server/agents/skills').listBuiltins().map(({id,name,description,experts,tools})=>({id,name,description,experts,tools}))});if(url.pathname.startsWith('/api/'))return route.fulfill({status:401,json:{success:false,error:'请先登录'}});const target=path.resolve(root,'.'+(url.pathname==='/'?'/agents.html':url.pathname));if(!target.startsWith(root+path.sep)||!fs.existsSync(target))return route.fulfill({status:404,body:''});return route.fulfill({path:target});});
 await page.goto('http://pixel.test/');await page.locator('#network-experts .expert-node').first().waitFor();
 assert.equal(await page.locator('#topbar-login').innerText(),'登录');await page.locator('#topbar-login').click();assert.equal(await page.locator('#auth-dialog').evaluate(el=>el.open),true);await page.locator('[data-close=auth-dialog]').click();
 await page.locator('.sidebar [data-view=team]').click();await page.locator('[data-team=xiaohongshu]').click();assert.equal(await page.locator('.expert-card:visible').count(),5);assert.equal(await page.locator('.team-explanation').isVisible(),true);assert.match(await page.locator('.team-explanation').innerText(),/已有文案/);
 await page.locator('.team-explanation [data-action=xhs-new-task]').click();assert.equal(await page.locator('#xhs-create').isVisible(),true);assert.deepEqual(errors,[]);
 // Guest pages use the same card geometry and keep authenticated controls hidden.
 const gateBoxes=[];
 for(const view of ['history','knowledge','chat','memory','settings']){
  await page.locator('.sidebar [data-view='+view+']').click();
  const gate=page.locator('#'+view+'-view .auth-gate:visible');await gate.waitFor();
  assert.equal(await gate.count(),1);gateBoxes.push(await gate.boundingBox());
  await gate.locator('[data-action=auth],[data-action=login]').click();assert.equal(await page.locator('#auth-dialog').evaluate(el=>el.open),true);await page.locator('[data-close=auth-dialog]').click();
  if(view==='history'){assert.equal(await page.locator('.history-filter-row').isVisible(),false);assert.equal(await page.locator('#xhs-history-list').isVisible(),false);}
 }
 for(const box of gateBoxes)for(const key of ['x','y','width','height'])assert.ok(Math.abs(box[key]-gateBoxes[0][key])<1,JSON.stringify(gateBoxes));
 await page.locator('.sidebar [data-view=about]').click();assert.equal(await page.locator('#about-view').isVisible(),true);assert.equal(await page.locator('#view-name').innerText(),'关于');await page.locator('[data-doc-link=about-billing]').click();await page.locator('#about-billing:visible').waitFor();assert.match(await page.locator('#about-view').innerText(),/快速 1.*深度 2/);assert.match(await page.locator('#about-view').innerText(),/第三方服务费用/);await page.locator('[data-doc-link=about-skills]').click();await page.locator('#about-skills:visible').waitFor();await page.locator('#about-skill-list details').first().waitFor();assert.match(await page.locator('#about-skill-list').innerText(),new RegExp('共 '+require('../server/agents/skills').listBuiltins().length+' 个内置技能'));assert.match(await page.locator('#about-skill-list').innerText(),/产品分享海报/);assert.doesNotMatch(await page.locator('#about-skill-list').innerText(),/卡兹克/);await page.reload();await page.locator('#about-view').waitFor();await page.locator('#about-skill-list details').first().waitFor();assert.equal(await page.locator('#work-view').isVisible(),false);await page.screenshot({path:path.resolve(__dirname,'../test-results/about-desktop.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>document.querySelector('#sidebar').getBoundingClientRect().right<=1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.screenshot({path:path.resolve(__dirname,'../test-results/about-mobile.png'),fullPage:true});
 const mobileGateBoxes=[];
 for(const view of ['history','knowledge','chat','memory','settings']){
  await page.locator('.sidebar [data-view='+view+']').evaluate(el=>el.click());
  const gate=page.locator('#'+view+'-view .auth-gate:visible');await gate.waitFor();mobileGateBoxes.push(await gate.boundingBox());
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 for(const box of mobileGateBoxes)for(const key of ['x','y','width','height'])assert.ok(Math.abs(box[key]-mobileGateBoxes[0][key])<1,JSON.stringify(mobileGateBoxes));
 await page.setViewportSize({width:680,height:900});assert.equal(await page.locator('#topbar-login').isVisible(),true);await page.screenshot({path:path.resolve(__dirname,'../test-results/workbench-login-mobile.png'),fullPage:true});console.log('Workbench entry UI passed: top-right login modal, XHS collaboration guide and new task, narrow viewport.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
