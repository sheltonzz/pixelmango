// Isolated presentation regression. No production APIs, generation, billing or publishing.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const app = express();
  const root = path.resolve(__dirname, '../public');
  app.get('/', (_, res) => res.sendFile(path.join(root, 'agents.html')));
  app.get('/studio', (_, res) => res.sendFile(path.join(root, 'index.html')));
  app.use('/api', (req, res) => {
    const p = req.path;
    if (p === '/auth/me') return res.json({success:true,user:{id:'ui-review',username:'UI Review',isGuest:false}});
    let data = [];
    if (p === '/agents/config') data = {credits:950,styles:[],services:{text:true,image:true,search:true,wechat:false,guest:false}};
    if (p === '/account') data = {user:{id:'ui-review',username:'UI Review',isGuest:false},wallet:{balance:950},transactions:[]};
    if (p === '/settings') data = {text:{},image:{}};
    if (p.includes('materials')) data = {images:[],total_count:0};
    res.json({success:true,data});
  });
  app.use(express.static(root));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
  const output = path.resolve(__dirname,'../test-results/ui-edition');fs.mkdirSync(output,{recursive:true});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    // A returning user with an old classic preference must still see the sole current UI.
    await page.addInitScript(()=>{try{localStorage.setItem('pixel-mango-ui-edition','classic');}catch{/* Preview iframes intentionally have no storage access. */}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const base = `http://127.0.0.1:${server.address().port}`;
    await page.goto(base);await page.locator('#network-experts .expert-node').first().waitFor();
    await page.locator('#brief').fill('UI 回归检查：这个输入必须在切换版本后保留。');
    assert.equal(await page.locator('[data-ui-edition]').count(),0);
    assert.equal(await page.locator('html').getAttribute('data-ui'),'modern');
    assert.match(await page.locator('#brief').inputValue(),/必须/);
    assert.equal(await page.evaluate(()=>document.getElementById('ui-modern-styles').disabled),false);
    await page.locator('#network-toggle').click();await page.locator('#wechat-flow-diagram').waitFor();
    await page.locator('#network-toggle').click();
    for (const theme of ['light','dark']) {
      await page.locator(`[data-theme-choice=${theme}]`).click();
      await page.screenshot({path:path.join(output,`workspace-${theme}.png`),fullPage:true});
    }
    for (const view of ['history','chat','knowledge','memory','team','settings','about','work']) {
      await page.locator(`.sidebar [data-view=${view}]`).first().click();
      await page.waitForTimeout(100);
      assert.equal(await page.locator(`#${view}-view`).isVisible(),true,view);
    }
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:path.join(output,'workspace-mobile.png'),fullPage:true});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'workspace overflow');
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(base+'/studio');
    assert.equal(await page.locator('[data-ui-edition]').count(),0);
    await page.waitForTimeout(300);
    const secondaryStyle = await page.locator('button[onclick="diagnoseWechat()"]').evaluate(el=>{
      const style=getComputedStyle(el);return {border:style.borderTopWidth,shadow:style.boxShadow,background:style.backgroundColor};
    });
    assert.deepEqual(secondaryStyle,{border:'0px',shadow:'none',background:'rgb(79, 138, 85)'});
    for(const tab of ['write','revise','format','image','creations','publish','xhs-publish','settings','trending']){
      await page.locator(`[data-tab="${tab}"]`).click();
      assert(await page.locator(`#${tab}-panel`).isVisible(),tab);
    }
    await page.screenshot({path:path.join(output,'studio-desktop.png'),fullPage:true});
    await page.reload();assert.equal(await page.locator('html').getAttribute('data-ui'),'modern');
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--ui-radius').trim()==='12px');
    await page.waitForTimeout(350);
    await page.screenshot({path:path.join(output,'studio-mobile.png'),fullPage:true});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'studio overflow');
    assert.deepEqual(errors,[]);
    console.log('PASS: modern-only UI despite old preference, no edition controls, theme/network toggles, 8 workspace views, 9 tools, mobile overflow, no JS errors.');
  } finally {await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
