const test=require('node:test');
const assert=require('node:assert/strict');
const {mergeSettings,mountSettingsTests}=require('../server/settings-service');
test('partial settings preserve unrelated services and blank secrets; explicit clear removes only selected secret',()=>{
  const old={text:{apiKey:'text-key',model:'model'},image:{apiKey:'image-key'},wechatAppId:'app',wechatAppSecret:'secret',tavilyApiKey:'search-key',tikhubApiToken:'tikhub-key',xiaohongshuPublisher:{baseUrl:'http://127.0.0.1:18060',authToken:'publisher-key'}};
  const saved=mergeSettings(old,{text:{model:'changed',apiKey:''}});
  assert.equal(saved.text.apiKey,'text-key');assert.equal(saved.text.model,'changed');assert.equal(saved.image.apiKey,'image-key');assert.equal(saved.tikhubApiToken,'tikhub-key');
  const cleared=mergeSettings(saved,{image:{clearApiKey:true},clearWechatAppSecret:true,clearTavilyApiKey:true});
  assert.equal(cleared.image.apiKey,'');assert.equal(cleared.wechatAppSecret,'');assert.equal(cleared.tavilyApiKey,'');assert.equal(cleared.text.apiKey,'text-key');assert.equal(cleared.xiaohongshuPublisher.authToken,'publisher-key');
  assert.equal(mergeSettings(cleared,{clearTikhubApiToken:true}).tikhubApiToken,'');
  assert.equal(mergeSettings(cleared,{tikhubApiToken:' Bearer copied-key '}).tikhubApiToken,'copied-key');
  const publisherCleared=mergeSettings(cleared,{xiaohongshuPublisher:{clearAuthToken:true}});assert.equal(publisherCleared.xiaohongshuPublisher.authToken,'');assert.equal(publisherCleared.xiaohongshuPublisher.baseUrl,'http://127.0.0.1:18060');
});
test('real test handler blocks guests/unconfirmed image requests, redacts secrets and rejects empty model output',async()=>{
  const routes={},app={post:(path,fn)=>routes[path]=fn};
  let user={id:'user'},generated=0;
  const config={text:{apiKey:'never-expose-this',model:'test',apiUrl:'https://fixture.invalid/text'},image:{apiKey:'image-key',model:'test',apiUrl:'https://fixture.invalid/image'}};
  mountSettingsTests(app,{currentUser:()=>user,currentConfig:()=>config,generateImage:async()=>{generated++;return 'https://fixture.invalid/image.png';}});
  async function request(service,body={}){const res={code:200,status(n){this.code=n;return this;},json(value){this.value=value;}};await routes['/api/settings/test/:service']({params:{service},body},res);return res;}
  assert.equal((await request('image')).value.success,false);assert.equal(generated,0);
  assert.equal((await request('image',{confirmed:true})).value.success,true);assert.equal(generated,1);
  user.isGuest=true;assert.equal((await request('image',{confirmed:true})).code,403);assert.equal(generated,1);user.isGuest=false;
  const original=global.fetch;
  try{
    global.fetch=async()=>new Response(JSON.stringify({error:{message:'denied never-expose-this'}}),{status:403});
    const denied=await request('text');assert.match(denied.value.error,/HTTP 403/);assert.ok(!denied.value.error.includes('never-expose-this'));
    global.fetch=async()=>new Response(JSON.stringify({choices:[]}));assert.equal((await request('text')).value.success,false);
    let release;global.fetch=()=>new Promise(resolve=>release=resolve);
    const pending=request('text');assert.equal((await request('text')).code,409);
    release(new Response(JSON.stringify({choices:[{message:{content:'OK'}}]})));assert.equal((await pending).value.success,true);
  }finally{global.fetch=original;}
});
