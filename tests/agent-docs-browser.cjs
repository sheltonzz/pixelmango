const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try {
 const page=await browser.newPage({viewport:{width:1600,height:1000}});const errors=[];
 page.on('pageerror',e=>errors.push(e.message));const root=path.resolve(__dirname,'../public');
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/builtin-skills.json')return route.fulfill({json:[]});
  if(url.pathname.startsWith('/api/'))return route.fulfill({status:401,json:{success:false,error:'请先登录'}});
  const file=path.resolve(root,'.'+(url.pathname==='/'?'/agents.html':url.pathname));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
  return route.fulfill({path:file});
 });
 await page.goto('http://pixel.test/#about-register');await page.locator('#about-register:visible').waitFor();
 assert.match(await page.locator('#about-register').innerText(),/邮箱/);
 await page.locator('[data-doc-link=about-ip]').click();await page.locator('#about-ip:visible').waitFor();
 await page.goBack();await page.locator('#about-register:visible').waitFor();
 await page.reload();await page.locator('#about-register:visible').waitFor();
 await page.locator('#docs-search').fill('配对码');assert.equal(await page.locator('[data-doc-link=about-publish]').isVisible(),true);assert.equal(await page.locator('[data-doc-link=about-ip]').isVisible(),false);
 await page.locator('#docs-search').fill('zzzz无匹配');assert.match(await page.locator('#docs-search-status').innerText(),/没有匹配/);
 await page.locator('#docs-search').fill('');await page.locator('[data-doc-link=about-publish]').click();await page.locator('#about-publish:visible').waitFor();
 assert.equal(await page.locator('.docs-download').count(),0);const download=page.locator('#about-publish a[download]');assert.equal(await download.getAttribute('href'),'/downloads/pixel-mango-browser-extension.zip');assert.ok(fs.statSync(path.join(root,'downloads/pixel-mango-browser-extension.zip')).size>0);
 await page.locator('[data-doc-link=about-start]').click();await page.locator('#about-start:visible').waitFor();
 fs.mkdirSync(path.resolve(__dirname,'../test-results'),{recursive:true});
 await page.screenshot({path:path.resolve(__dirname,'../test-results/docs-desktop.png'),fullPage:true});
 const scrollStyle=await page.locator('.docs-sidebar').evaluate(el=>({width:getComputedStyle(el,'::-webkit-scrollbar').width,button:getComputedStyle(el,'::-webkit-scrollbar-button').display}));assert.equal(scrollStyle.width,'5px');assert.equal(scrollStyle.button,'none');
 await page.locator('.docs-sidebar').evaluate(el=>el.scrollTop=160);assert.ok(await page.locator('.docs-sidebar').evaluate(el=>el.scrollTop>0));
 // All documentation links point to existing pages, local routes or sections.
 const broken=await page.locator('#about-view').evaluate(el=>[...el.querySelectorAll('a[href^="#about-"]')].map(a=>a.hash.slice(1).split('~')[0]).filter(id=>!document.getElementById(id)));assert.deepEqual(broken,[]);
 await page.locator('.docs-pagination a').last().click();await page.locator('#about-register:visible').waitFor();
 await page.locator('.sidebar [data-view=team]').click();assert.equal(await page.locator('#about-view').isVisible(),false);assert.ok(!new URL(page.url()).hash.startsWith('#about'));
 await page.locator('.sidebar [data-view=about]').click();await page.locator('#about-start:visible').waitFor();
 for(const width of [390,768,1200]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 await page.setViewportSize({width:390,height:844});await page.locator('[data-doc-link=about-publish]').click();await page.locator('#about-publish:visible').waitFor();await page.screenshot({path:path.resolve(__dirname,'../test-results/docs-mobile.png'),fullPage:true});
 await page.evaluate(()=>document.documentElement.dataset.theme='dark');await page.setViewportSize({width:1600,height:1000});await page.screenshot({path:path.resolve(__dirname,'../test-results/docs-dark.png'),fullPage:true});
 assert.deepEqual(errors,[]);console.log('Docs: deep links, back/reload, search, pagination, download, navigation and responsive layout passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
