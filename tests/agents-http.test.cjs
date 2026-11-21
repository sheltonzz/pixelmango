const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { once } = require('events');
const root = path.resolve(__dirname,'..');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
test('isolated HTTP flow: login, two teams, charged checkpoints, protected assets, publication and restart', {timeout:30000}, async () => {
  const dir=path.join(root,'test-results',`http-${Date.now()}`),config=path.join(dir,'config');
  fs.mkdirSync(config,{recursive:true});
  for(const kind of ['member'])for(const modality of ['text','image'])fs.writeFileSync(path.join(config,`${kind}-${modality}.json`),JSON.stringify({provider:'custom',apiUrl:`https://fixture.invalid/${modality}`,apiKey:'fixture',model:'fixture-model'}));
  const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(resolve=>socket.close(resolve));
  const base=`http://127.0.0.1:${port}`;
  let child, logs='';
  async function start() {
    child=spawn(process.execPath,['--require',path.join(__dirname,'agent-provider-fixture.cjs'),path.join(root,'server/server.js')],{cwd:root,windowsHide:true,env:{...process.env,NODE_ENV:'test',PORT:String(port),APP_DB_PATH:path.join(dir,'app.db'),APP_DATA_DIR:dir,APP_CONFIG_DIR:config,CONFIG_ENCRYPTION_KEY:'fixture-key',TAVILY_API_KEY:'fixture',AGENT_FIXTURE:'1'},stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',s=>logs+=s);child.stderr.on('data',s=>logs+=s);
    for(let i=0;i<100;i++){if(child.exitCode!==null)throw new Error(logs);try{const r=await fetch(base+'/health');if(r.ok)return;}catch{}await sleep(60);}
    throw new Error('Fixture server did not start: '+logs);
  }
  async function stop(){if(child&&child.exitCode===null){const exit=once(child,'exit');child.kill();await exit;}}
  async function request(url,body,cookie) {
    const response=await fetch(base+url,{headers:{...(cookie?{cookie}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
    return {response,payload:await response.json()};
  }
  async function login(username){const {response,payload}=await request('/api/auth/login',{username,password:'fixture-password'});assert.equal(payload.success,true);return response.headers.get('set-cookie').split(';')[0];}
  async function waitTask(id,cookie,status){for(let i=0;i<100;i++){const {payload}=await request(`/api/agents/tasks/${id}`,undefined,cookie);if(payload.data.status===status)return payload.data;if(payload.data.status==='failed')throw new Error(payload.data.error);await sleep(50);}throw new Error('Task did not reach '+status);}
  try {
    await start();
    assert.equal((await request('/api/agents/tasks')).response.status,401);
    assert.equal((await request('/api/auth/guest',{})).response.status,401);
    const historicalDb=new (require('node:sqlite').DatabaseSync)(path.join(dir,'app.db'));
    const oldCookie=await login('fixture1');
    historicalDb.prepare('UPDATE users SET is_guest=1 WHERE username=?').run('fixture1');
    assert.equal((await request('/api/auth/login',{username:'fixture1',password:'fixture-password'})).response.status,401);
    assert.equal((await request('/api/auth/me',undefined,oldCookie)).response.status,401);
    historicalDb.prepare('UPDATE users SET is_guest=0 WHERE username=?').run('fixture1');
    assert.equal((await request('/api/auth/me',undefined,oldCookie)).response.status,401);
    historicalDb.close();
    const cookie=await login('fixture1');assert.match(cookie,/^pixel_mango_session=/);

    const toolkit=(await request('/api/agents/toolkit',undefined,cookie)).payload.data;assert.equal(toolkit.experts.length,11);assert.ok(toolkit.experts.find(e=>e.id==='reviewer').tools.some(t=>t.id==='review_search'));
    const builtins=(await request('/api/agents/skills',undefined,cookie)).payload.data;assert.ok(builtins.length>=16);assert.ok(builtins.some(s=>s.id==='xhs_analyst--tikhub'));
    const skill=(await request('/api/agents/skills',{markdown:'---\nname: HTTP 写作技能\ndescription: 写作与修改时使用\ntools: [knowledge]\n---\n\n## 步骤\n保留可核实的事实。',experts:['writer']},cookie)).payload.data;
    assert.ok(skill.id);assert.equal((await request('/api/agents/skills/'+skill.id,{version:skill.version,enabled:false},cookie)).payload.success,true);
    assert.equal((await request('/api/agents/skills/'+skill.id,{version:skill.version,enabled:true},cookie)).payload.success,false);
    const ownModel={enabled:true,provider:'custom',billingMode:'custom',apiUrl:'https://fixture.invalid/text',model:'fixture-reviewer',apiKey:'expert-secret'};
    assert.equal((await request('/api/agents/experts/reviewer/model',ownModel,cookie)).payload.success,true);
    assert.ok(!JSON.stringify((await request('/api/agents/toolkit',undefined,cookie)).payload).includes('expert-secret'));
    assert.equal((await request('/api/agents/experts/reviewer/test',{},cookie)).payload.success,true);
    await request('/api/agents/experts/reviewer/model',{...ownModel,apiKey:''},cookie);
    assert.equal((await request('/api/agents/experts/reviewer/test',{},cookie)).payload.success,true);
    const memoryResult=(await request('/api/agents/memories',{expert:'shared',content:'品牌表达克制自然'},cookie)).payload.data;
    const memoryId=memoryResult[0].id;
    const isolated=await login('fixture2');assert.equal((await request('/api/agents/memories',undefined,isolated)).payload.data.length,0);
    assert.equal((await request('/api/agents/skills',undefined,isolated)).payload.data.length,builtins.length);
    assert.equal((await request('/api/agents/skills/'+skill.id+'/delete',{},isolated)).payload.success,false);
    assert.equal((await request('/api/agents/memories',{id:memoryId,content:'越权'},isolated)).payload.success,false);
    assert.equal((await request(`/api/agents/memories/${memoryId}/delete`,{},isolated)).payload.success,false);
    const cfg=(await request('/api/agents/config',undefined,cookie)).payload.data;assert.equal(cfg.experts.length,6);assert.equal(cfg.services.wechat,true);
    const created=await request('/api/agents/tasks',{brief:'写一篇给年轻读者的秋日露营公众号文章',budget:20},cookie);assert.equal(created.payload.success,true);
    const id=created.payload.data.id;const intake=await waitTask(id,cookie,'awaiting_brief');
    assert.equal(Object.keys(intake.steps).length,1);
    assert.equal((await request(`/api/agents/tasks/${id}/topic`,{index:0},cookie)).payload.success,false);
    await request(`/api/agents/tasks/${id}/confirm-brief`,{confirmed:true,briefText:intake.intake.brief,useSearch:true},cookie);
    await waitTask(id,cookie,'awaiting_topic');
    assert.equal((await request(`/api/agents/tasks/${id}/publish`,{confirmed:true},cookie)).response.status,409);
    await request(`/api/agents/tasks/${id}/topic`,{index:0},cookie);
    const waiting=await waitTask(id,cookie,'awaiting_cover');assert.equal(waiting.spent,7);assert.ok(!waiting.artifacts.cover);
    assert.equal(cfg.styles.layouts.length,require('../server/agents/styles').catalog().layouts.length);assert.equal(cfg.styles.covers.length,4);
    const preview=(await request(`/api/agents/tasks/${id}/layout-preview?style=custom:cyberpunk`,undefined,cookie)).payload.data;
    assert.match(preview.html,/#0b0d15/);assert.match(preview.html,/测试文章段落/);
    await request(`/api/agents/tasks/${id}/delivery`,{type:'cover',source:'ai',confirmed:true},cookie);
    const ready=await waitTask(id,cookie,'awaiting_review');assert.equal(ready.spent,11);assert.doesNotMatch(ready.artifacts.html,/参考资料|\[1\]/);
    const imageView=(await request('/api/agents/tasks/'+id+'/image-editor',undefined,cookie)).payload.data;
    const inserted=(await request('/api/agents/tasks/'+id+'/images',{action:'insert',version:imageView.version,slot:1,source:'material',mediaId:'fixture-material',caption:'测试正文配图'},cookie)).payload;
    assert.equal(inserted.success,true,inserted.error);assert.equal(inserted.data.spent,ready.spent);assert.ok(inserted.data.artifacts.html.includes('https://mmbiz.qpic.cn'));
    const imageState=(await request('/api/agents/tasks/'+id+'/image-editor',undefined,cookie)).payload.data;
    const imagePath='/api/agents/tasks/'+id+'/body-images/'+imageState.images[0].id;
    const imageResponse=await fetch(base+imagePath,{headers:{cookie}});assert.equal(imageResponse.status,200);assert.match(imageResponse.headers.get('content-type'),/image\/png/);
    assert.equal((await fetch(base+imagePath,{headers:{cookie:isolated}})).status,404);
    assert.ok(inserted.data.artifacts.html.includes('https://mmbiz.qpic.cn'));assert.ok(!inserted.data.artifacts.html.includes('/body-images/'));
    assert.equal((await request('/api/agents/tasks/'+id+'/images',{action:'delete',version:imageState.version,imageId:imageState.images[0].id},cookie)).payload.success,true);
    assert.ok(Object.values(ready.steps).every(s=>s.tool&&typeof s.durationMs==='number'));
    const cover=await fetch(base+ready.artifacts.cover.url,{headers:{cookie}});assert.equal(cover.status,200);assert.match(cover.headers.get('content-type'),/image\/png/);
    const other=await login('fixture2');assert.equal((await request(`/api/agents/tasks/${id}`,undefined,other)).response.status,404);
    assert.equal((await fetch(base+ready.artifacts.cover.url,{headers:{cookie:other}})).status,404);
    await request(`/api/agents/tasks/${id}/revise`,{feedback:'只改标题，更直接一些'},cookie);
    const revised=await waitTask(id,cookie,'awaiting_review');assert.equal(revised.artifacts.article.title,'局部修改后的标题');
    assert.deepEqual(revised.artifacts.article.sections,ready.artifacts.article.sections);assert.deepEqual(revised.artifacts.cover,ready.artifacts.cover);assert.equal(revised.spent,14);
    const noConfirm=await request(`/api/agents/tasks/${id}/publish`,{},cookie);assert.equal(noConfirm.response.status,409);
    const published=(await request(`/api/agents/tasks/${id}/publish`,{confirmed:true},cookie)).payload.data;
    assert.equal(published.status,'published');assert.equal(published.artifacts.draft.media_id,'fixture-draft-1');
    const again=(await request(`/api/agents/tasks/${id}/publish`,{confirmed:true},cookie)).payload.data;assert.equal(again.artifacts.draft.media_id,'fixture-draft-1');
    const credits=(await request('/api/agents/config',undefined,cookie)).payload.data.credits;assert.equal(credits,86);
    await request(`/api/agents/tasks/${id}/delivery`,{type:'cover',source:'material',mediaId:'fixture-material'},cookie);
    const replaced=await waitTask(id,cookie,'awaiting_review');assert.equal(replaced.artifacts.cover.media_id,'fixture-material');assert.equal(replaced.draftOutdated,true);
    await request(`/api/agents/tasks/${id}/publish`,{confirmed:true},cookie);
    await stop();await start();
    const resumedCookie=await login('fixture1');const restored=(await request(`/api/agents/tasks/${id}`,undefined,resumedCookie)).payload.data;
    assert.equal((await request('/api/agents/memories',undefined,resumedCookie)).payload.data.length,1);
    assert.equal((await request('/api/agents/toolkit',undefined,resumedCookie)).payload.data.experts.find(e=>e.id==='reviewer').model.model,'fixture-reviewer');
    assert.equal((await request(`/api/agents/memories/${memoryId}/delete`,{},resumedCookie)).payload.success,true);
    assert.equal((await request('/api/agents/memories',undefined,resumedCookie)).payload.data.length,0);
    assert.equal(restored.status,'published');assert.equal(restored.spent,14);
    assert.equal((await request('/api/agents/config',undefined,resumedCookie)).payload.data.credits,86);
    // Settings tests use isolated users and blocked external network only.
    assert.equal((await request('/api/settings/test/text',{})).response.status,401);
    const personal={provider:'custom',apiUrl:'https://fixture.invalid/text',apiKey:'private-fixture-key',model:'fixture-model'};
    assert.equal((await request('/api/settings',{text:personal},resumedCookie)).payload.success,true);
    assert.equal((await request('/api/settings/test/text',{},resumedCookie)).payload.success,true);
    assert.equal((await request('/api/test/text',{},resumedCookie)).payload.success,true);
    await request('/api/settings',{image:{...personal,apiUrl:'https://fixture.invalid/image'},tavilyApiKey:'private-search'},resumedCookie);
    const saved=(await request('/api/settings',undefined,resumedCookie)).payload.data;
    assert.equal(saved.text.apiKeyConfigured,true);assert.equal(saved.wechatAppId,'fixture-app');
    assert.ok(!JSON.stringify(saved).includes('private-fixture-key'));
    assert.equal((await request('/api/settings/test/image',{},resumedCookie)).payload.success,false);
    assert.equal((await request('/api/settings/test/image',{confirmed:true},resumedCookie)).payload.success,true);
    assert.equal((await request('/api/settings/test/wechat',{},resumedCookie)).payload.success,true);
    assert.equal((await request('/api/settings/test/search',{},resumedCookie)).payload.success,true);
    await request('/api/settings',{text:{apiKey:''}},resumedCookie);
    assert.equal((await request('/api/settings/test/text',{},resumedCookie)).payload.success,true);
    await request('/api/settings',{text:{clearApiKey:true}},resumedCookie);
    const cleared=(await request('/api/settings',undefined,resumedCookie)).payload.data;
    assert.equal(cleared.text.apiKeyConfigured,false);assert.equal(cleared.image.apiKeyConfigured,true);
    assert.equal((await request('/api/settings/test/text',{},resumedCookie)).payload.success,false);
    assert.equal((await request('/api/settings',undefined,other)).response.status,401); // previous session ended at restart
    const otherCookie=await login('fixture2');
    assert.equal((await request('/api/settings',undefined,otherCookie)).payload.data.image.apiKeyConfigured,false);
    assert.equal((await request('/api/agents/config',undefined,resumedCookie)).payload.data.credits,86);

    if(process.env.AGENT_HTTP_SCOPE==='wechat')return;
    assert.equal((await request('/api/xhs/profiles')).response.status,401);
    const browserPairing=(await request('/api/xhs/publisher/browser/pairing',{},otherCookie)).payload.data;
    const pairedResponse=await fetch(base+'/api/browser-agent/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:browserPairing.code,deviceName:'HTTP Test Chrome'})});
    const paired=(await pairedResponse.json()).data;assert.equal(pairedResponse.status,200);
    const browserStatus=(await request('/api/xhs/publisher/browser/status',undefined,otherCookie)).payload.data;assert.equal(browserStatus.connected,true);assert.equal(browserStatus.device.name,'HTTP Test Chrome');
    assert.equal((await request('/api/xhs/publisher/browser/status',undefined,resumedCookie)).payload.data.connected,false);
    const heartbeat=await fetch(base+'/api/browser-agent/heartbeat',{method:'POST',headers:{Authorization:'Bearer '+paired.token}});assert.equal(heartbeat.status,200);
    await request('/api/xhs/publisher/browser/devices/'+paired.device.id+'/revoke',{},otherCookie);
    const ip=(await request('/api/xhs/profiles',{},otherCookie)).payload.data;
    assert.equal((await request('/api/xhs/profiles/'+ip.id,undefined,resumedCookie)).payload.success,false);
    assert.equal((await request('/api/xhs/profiles/'+ip.id+'/confirm',{confirmed:true},otherCookie)).payload.success,false);
    async function waitXhs(kind,id,status){for(let i=0;i<100;i++){const r=(await request('/api/xhs/'+kind+'/'+id,undefined,otherCookie)).payload.data;if(r.status===status)return r;if(r.status==='failed')throw new Error(r.error);await sleep(40);}throw new Error('XHS timeout');}
    await request('/api/xhs/profiles/'+ip.id+'/talk',{message:'我是咖啡爱好者，为上班族分享真实品尝经历，每周两篇图文',confirmedCost:1},otherCookie);
    await waitXhs('profiles',ip.id,'awaiting_confirmation');
    const savedIp=(await request('/api/xhs/profiles/'+ip.id+'/confirm',{confirmed:true},otherCookie)).payload.data;
    assert.equal(savedIp.versions.length,1);
    const xhsTask=(await request('/api/xhs/tasks',{profileId:ip.id,brief:'做三页秋日咖啡笔记',budget:20,confirmed:true},otherCookie)).payload.data;
    await waitXhs('tasks',xhsTask.id,'awaiting_image_text');
    assert.equal((await request('/api/xhs/tasks/'+xhsTask.id+'/image-text',{confirmed:true,imageTextMode:'summary'},otherCookie)).payload.success,true);
    const planned=await waitXhs('tasks',xhsTask.id,'awaiting_plan');assert.equal(planned.note.pages.length,3);assert.equal(planned.spent,4);
    const confirmed=(await request('/api/xhs/tasks/'+xhsTask.id+'/confirm',{confirmed:true,mode:'ai',templateStyle:'minimal'},otherCookie)).payload.data;
    assert.equal(confirmed.templateStyle,'minimal');
    await request('/api/xhs/tasks/'+xhsTask.id+'/image',{index:0,confirmedCost:3},otherCookie);
    await waitXhs('tasks',xhsTask.id,'awaiting_images');
    assert.equal((await fetch(base+'/api/xhs/tasks/'+xhsTask.id+'/images/0',{headers:{cookie:otherCookie}})).status,200);
    assert.equal((await fetch(base+'/api/xhs/tasks/'+xhsTask.id+'/images/0',{headers:{cookie:resumedCookie}})).status,404);
    await request('/api/xhs/profiles/'+ip.id+'/review',{data:'统计期一周：阅读100 收藏5',confirmedCost:1},otherCookie);
    assert.equal((await waitXhs('profiles',ip.id,'confirmed')).reports.length,1);
    assert.equal((await request('/api/knowledge',undefined,otherCookie)).payload.data.length,0);
    const room=(await request('/api/chats',{platform:'xiaohongshu'},otherCookie)).payload.data;
    assert.equal((await request('/api/chats/'+room.id+'/messages',{text:'给我建议',experts:['chief'],confirmedCost:1,requestId:'xhs-invalid-expert'},otherCookie)).payload.success,false);
    assert.equal((await request('/api/chats/'+room.id+'/messages',{text:'给我定位建议',experts:['xhs_coach'],confirmedCost:1,requestId:'xhs-valid-expert'},otherCookie)).payload.success,true);

  } finally { await stop(); }
});
