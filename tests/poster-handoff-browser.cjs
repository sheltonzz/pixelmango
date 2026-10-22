const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../public');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],paid=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.dismiss());
 const input={category:'产品分享',topic:'咖啡产品',copy:'手工烘焙\n价格：99元',style:'自然风',ratio:'3:4'},plan={title:'手工咖啡',subtitle:'分享风味',sellingPoints:['手工烘焙'],details:['价格：99元'],backgroundPrompt:'植物与柔光',category:'产品分享',style:'自然风'};
 await page.route('**/*',async route=>{const url=new URL(route.request().url());
  if(url.pathname==='/api/chats/owned-chat/artifacts/owned-asset')return route.fulfill({json:{success:true,data:{input,plan}}});
  if(url.pathname.startsWith('/api/')){if(route.request().method()==='POST')paid.push(url.pathname);return route.fulfill({status:401,json:{success:false,error:'请登录'}});}
  const target=path.resolve(root,'.'+(url.pathname==='/studio'?'/index.html':url.pathname));if(!target.startsWith(root+path.sep)||!fs.existsSync(target))return route.fulfill({status:404,body:''});return route.fulfill({path:target});
 });
 await page.goto('http://pixel.test/studio#poster-from='+encodeURIComponent('/api/chats/owned-chat/artifacts/owned-asset'));
 await page.evaluate(async()=>{document.querySelector('#auth-overlay').style.display='none';await importExpertPoster();});
 assert.equal(await page.locator('#poster-plan-title').inputValue(),'手工咖啡');assert.equal(await page.locator('#poster-copy').inputValue(),input.copy);assert.equal(await page.locator('#poster-style').inputValue(),'自然风');assert.equal(await page.locator('#poster-plan').isVisible(),true);assert.equal(await page.locator('#poster-product-group').isVisible(),true);assert.deepEqual(paid,[]);assert.deepEqual(errors,[]);
 await page.screenshot({path:path.resolve(__dirname,'../test-results/poster-handoff.png'),fullPage:true});console.log('Poster handoff passed: saved plan, editable fields, product upload, no automatic paid request.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
