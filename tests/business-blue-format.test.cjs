const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { spawn } = require('node:child_process');

test('创作工具简约商务企业蓝色从主题选择到排版接口', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-blue-'));
  fs.writeFileSync(path.join(dir,'member-text.json'), JSON.stringify({
    provider:'custom', apiUrl:'https://fixture.invalid/text', apiKey:'fixture', model:'fixture-model'
  }));
  const socket = net.createServer().listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const child = spawn(process.execPath, ['--require',require.resolve('./agent-provider-fixture.cjs'),require.resolve('../server/server.js')], {
    windowsHide:true, stdio:['ignore','pipe','pipe'], env:{...process.env, NODE_ENV:'test', AGENT_FIXTURE:'1', PORT:String(port),
      APP_CONFIG_DIR:dir, APP_DATA_DIR:dir, APP_DB_PATH:path.join(dir,'app.db'), CONFIG_ENCRYPTION_KEY:'fixture-key'}
  });
  let logs='';
  child.stdout.on('data',data=>logs+=data);
  child.stderr.on('data',data=>logs+=data);
  t.after(async () => {
    if (child.exitCode === null && child.pid) { const exit = once(child,'exit'); child.kill(); await exit; }
    fs.rmSync(dir, { recursive:true, force:true });
  });
  const base = 'http://127.0.0.1:' + port;
  for (let i=0; i<100; i++) {
    if (child.exitCode !== null) throw new Error('测试服务启动失败 '+logs);
    if (await fetch(base+'/health').then(r=>r.ok,()=>false)) break;
    await new Promise(resolve=>setTimeout(resolve,80));
  }
  const page = await (await fetch(base+'/studio')).text();
  assert.match(page,/name="format-theme-outdoor" value="xiumiBusinessBlue"/);
  const post = (route, data, cookie='') => fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify(data)});
  const login = await post('/api/auth/login',{username:'fixture1',password:'fixture-password'});
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const themes=[...page.matchAll(/name="format-theme-(?:general|outdoor)" value="(\w+)"/g)].map(match=>match[1]);
  for(const theme of themes) {
    const sample=await (await fetch(base+'/api/format/sample/'+theme,{headers:{cookie}})).json();
    assert.equal(sample.success,true,theme);
    assert.ok(sample.html.includes('从山脚出发'),theme);
  }
  const lines = ['社区观鸟记录','清晨在河边集合。','观察地点','在入口记录 <鸟类>。','记录方法','### 辨认叫声','原样保留 $& 以及末段。','-END-'];
  const result = await (await post('/api/format',{text:lines.join('\n'),style:'outdoor',template:'outdoor',theme:'xiumiBusinessBlue'},cookie)).json();
  assert.equal(result.success,true,result.error);
  const { html,style } = result.data;
  assert.equal(style,'xiumiBusinessBlue');
  assert.match(html,/<h1\b/);
  assert.match(html,/data:image\//);
  assert.equal((html.match(/<h2\b/g)||[]).length,2);
  assert.match(html,/<h3\b[^>]*>[\s\S]*?辨认叫声[\s\S]*?<\/h3>/);
  assert.equal((html.match(/-END-/g)||[]).length,1);
  assert.doesNotMatch(html,/米米公司|坚守初心|科技驱动发展|{{\w+}}/);
  const plain = html.replace(/<[^>]+>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
  let offset=0;
  for(const line of lines.map(text=>text.replace(/^### /,''))) {
    const start=plain.indexOf(line,offset);
    assert.ok(start>=offset,line);
    assert.equal(plain.indexOf(line,start+line.length),-1,line);
    offset=start+line.length;
  }
});
