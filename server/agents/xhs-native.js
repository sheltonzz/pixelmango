const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomBytes} = require('node:crypto');
const {spawn} = require('node:child_process');

// Each product user owns a process, port, token and persistent browser directory.
function createNativePublisher({db, binary, root, fetchImpl = fetch, spawnImpl = spawn}) {
  db.exec('CREATE TABLE IF NOT EXISTS xhs_native_instances(user_id TEXT PRIMARY KEY, port INTEGER NOT NULL UNIQUE, token TEXT NOT NULL)');
  const children = new Map(), starting = new Map();
  const base = path.resolve(root);
  const {seedBrowser}=require('./xhs-browser-cache');
  let bootQueue=Promise.resolve(),sharedBrowser;
  function sharedPath(){
    // A changed service binary gets a separate distribution cache.
    sharedBrowser ||= path.join(base,'browser-programs',createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),process.platform+'-'+process.arch,'browser');
    return sharedBrowser;
  }
  function config(userId) {
    if (!userId) throw new Error('请先登录后连接小红书');
    let row = db.prepare('SELECT * FROM xhs_native_instances WHERE user_id=?').get(userId);
    if (!row) {
      const port = db.prepare('SELECT COALESCE(MAX(port),18069)+1 AS port FROM xhs_native_instances').get().port;
      if (port > 28069) throw new Error('小红书实例容量已满');
      db.prepare('INSERT INTO xhs_native_instances VALUES(?,?,?)').run(userId, port, randomBytes(32).toString('hex'));
      row = db.prepare('SELECT * FROM xhs_native_instances WHERE user_id=?').get(userId);
    }
    return {baseUrl: `http://127.0.0.1:${row.port}`, authToken: row.token, assetBaseUrl: '', port: row.port};
  }
  async function healthy(cfg) {
    try {
      const response = await fetchImpl(cfg.baseUrl + '/mcp', {method:'POST', headers:{Authorization:'Bearer '+cfg.authToken,'Content-Type':'application/json',Accept:'application/json, text/event-stream'}, body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'pixelmango-health',version:'1'}}}), signal:AbortSignal.timeout(1500)});
      if(!response.ok)return false;
      const result=await response.json();
      return Boolean(result.result?.serverInfo);
    } catch { return false; }
  }
  async function boot(userId) {
    const cfg = config(userId);
    const alreadyHealthy=await healthy(cfg);
    if (!fs.existsSync(binary)) throw new Error('原生小红书服务尚未安装，请先运行 npm run xhs:install');
    const dir = path.join(base, createHash('sha256').update(String(userId)).digest('hex'));
    fs.mkdirSync(dir, {recursive:true, mode:0o700});
    const browserBundle=path.join(path.dirname(path.resolve(binary)),'browser-cache');
    const userCache=path.join(dir,process.platform==='win32'?'local':'cache','xiaohongshu-mcp');
    const userBrowser=path.join(userCache,'browser'),shared=sharedPath();
    fs.mkdirSync(userCache,{recursive:true,mode:0o700});
    fs.mkdirSync(path.dirname(shared),{recursive:true,mode:0o700});
    seedBrowser(shared,userBrowser);
    seedBrowser(path.join(browserBundle,'browser'),userBrowser);
    // Publish only after the upstream service has finished preparing the browser.
    if(alreadyHealthy){seedBrowser(userBrowser,shared);return;}
    const existing = children.get(userId);
    if (!existing || existing.exitCode !== null) {
      const log = fs.openSync(path.join(dir, 'service.log'), 'a', 0o600);
      let child;
      try {
        child = spawnImpl(path.resolve(binary), ['-port', `127.0.0.1:${cfg.port}`], {
          cwd:dir, windowsHide:true, stdio:['ignore',log,log],
          env:{...process.env, AUTH_TOKEN:cfg.authToken, COOKIES_PATH:path.join(dir,'cookies.json'),
            HOME:dir, USERPROFILE:dir, XDG_CONFIG_HOME:path.join(dir,'config'), XDG_CACHE_HOME:path.join(dir,'cache'),
            LOCALAPPDATA:path.join(dir,'local'), APPDATA:path.join(dir,'roaming'), TMP:dir, TEMP:dir}
        });
      } finally { fs.closeSync(log); }
      children.set(userId, child);
      child.on('error', () => children.delete(userId));
      child.on('exit', () => { if(children.get(userId)===child) children.delete(userId); });
    }
    // Retry startup, never replay a browser action or publish request.
    for(let i=0;i<600;i++) {
      if(await healthy(cfg)){seedBrowser(userBrowser,shared);return;}
      if(!children.has(userId)) throw new Error('小红书原生服务启动失败，请检查该用户的 service.log');
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    throw new Error('小红书服务仍在准备浏览器，请稍后重新连接');
  }
  return {
    config,
    // Observe only file metadata; never return cookies to the browser.
    loginRevision(userId) {
      const dir=path.join(base,createHash('sha256').update(String(userId)).digest('hex'));
      try {const stat=fs.statSync(path.join(dir,'cookies.json'));return stat.mtimeMs+':'+stat.ctimeMs+':'+stat.size;} catch {return '';}
    },
    ensure(userId) {
      if(!starting.has(userId)){
        const pending=bootQueue.then(()=>boot(userId));
        bootQueue=pending.catch(()=>{});
        starting.set(userId,pending.finally(()=>starting.delete(userId)));
      }
      return starting.get(userId);
    },
    close() {
      for(const child of children.values()) {
        if(process.platform==='win32'&&child.pid&&child.exitCode===null) {
          // Stop only this managed service's process tree, including its browsers.
          const cleanup=spawnImpl('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
          cleanup.on('error',()=>child.kill());
        } else child.kill();
      }
      children.clear();
    }
  };
}
module.exports={createNativePublisher};
