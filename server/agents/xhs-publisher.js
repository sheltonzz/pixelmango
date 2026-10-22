const connectionError=(detail='')=>Object.assign(new Error('小红书 MCP 尚未连接或登录已失效，请前往「服务设置 → 小红书数据分析」连接分析账号，连接成功后再重试。'+(detail?'（'+detail+'）':'')),{status:409,code:'XHS_CONNECTION_REQUIRED'});
const loggedIn=value=>{const flag=value?.is_logged_in??value?.loggedIn??value?.isLoggedIn??value?.logged_in??value?.loginStatus;return flag===true||flag==='true'||value?.status==='logged_in';};
function configured(config) {
  return Boolean(config?.baseUrl);
}

function normalizeBaseUrl(value) {
  const url = new URL(String(value || '').trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('小红书数据分析服务地址无效');
  return url.href.replace(/\/$/, '');
}

function createSessionRegistry(db){
  db.exec('CREATE TABLE IF NOT EXISTS xhs_publisher_sessions(user_id TEXT PRIMARY KEY,endpoint TEXT NOT NULL UNIQUE,updated_at TEXT NOT NULL)');
  return {claim(userId,endpoint){
    if(!userId)return;
    const owner=db.prepare('SELECT user_id FROM xhs_publisher_sessions WHERE endpoint=?').get(endpoint);
    if(owner&&owner.user_id!==userId)throw new Error('该小红书分析实例已绑定其他用户，请使用当前账号的独立分析实例');
    db.prepare('INSERT INTO xhs_publisher_sessions VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET endpoint=excluded.endpoint,updated_at=excluded.updated_at').run(userId,endpoint,new Date().toISOString());
  }};
}

function createXhsPublisher(getConfig, fetchImpl = fetch, options={}) {
  const loginChecks = new Map();
  const qrRequests=new Map(), scanSessions=new Map();
  const connectedChecks=new Map();
  const accountKey=()=>{const cfg=config();return JSON.stringify([options.getUserId?.(),cfg.baseUrl,cfg.authToken]);};
  const ensureNative = () => options.native?.ensure(options.getUserId?.());
  const config = () => {
    const value = options.native ? options.native.config(options.getUserId?.()) : getConfig()?.xiaohongshuPublisher || {};
    if (!configured(value)) throw new Error('请先在服务设置中配置小红书数据分析服务');
    const baseUrl=normalizeBaseUrl(value.baseUrl);
    options.sessionRegistry?.claim(options.getUserId?.(),baseUrl);
    return { baseUrl, authToken: String(value.authToken || '').trim() };
  };
  async function request(path, options = {}) {
    const cfg = config();
    await ensureNative();
    const headers = { Accept: 'application/json', ...options.headers };
    if (cfg.authToken) headers.Authorization = `Bearer ${cfg.authToken}`;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetchImpl(cfg.baseUrl + path, { method: options.method || 'GET', headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: AbortSignal.timeout(options.timeout || 120000), redirect: 'error' });
    } catch (error) {
      if (error.name === 'TimeoutError') throw new Error(path === '/api/v1/login/status' ? '小红书登录检查超时，请稍后重新检查' : path === '/api/v1/login/qrcode' ? '获取小红书登录二维码超时，请稍后重试' : '小红书数据分析服务响应超时');
      throw new Error('无法连接小红书数据分析服务，请检查服务地址和运行状态');
    }
    const text = await response.text();
    let result;
    try { result = text ? JSON.parse(text) : {}; } catch { throw new Error(`小红书数据分析服务返回了无效响应（HTTP ${response.status}）`); }
    if (!response.ok || result.success === false) {
      const detail=JSON.stringify(result);
      if(/leakless/i.test(detail)&&/virus|unwanted|病毒/i.test(detail))throw new Error('Windows 安全软件拦截了上游浏览器辅助程序，原生服务暂时无法登录或读取数据；请使用不依赖该辅助程序的构建版本。');
      throw new Error(String(result.error || result.message || `小红书数据分析服务请求失败（HTTP ${response.status}）`).slice(0, 500));
    }
    return result.data ?? result;
  }
  async function status() {
    const cfg = config();
    const key = JSON.stringify([options.getUserId?.(),cfg.baseUrl,cfg.authToken]);
    if (!loginChecks.has(key)) {
      const pending = request('/api/v1/login/status', {timeout:90000}).then(state=>{if(!loggedIn(state))connectedChecks.delete(key);return state;}).catch(error=>{connectedChecks.delete(key);throw error;}).finally(()=>loginChecks.delete(key));
      loginChecks.set(key,pending);
    }
    return loginChecks.get(key);
  }
  async function qrcode(){
    const key=accountKey(),userId=options.getUserId?.();
    if(!qrRequests.has(key)) {
      const revision=options.native?.loginRevision?.(userId);
      const pending=request('/api/v1/login/qrcode',{timeout:90000}).then(qr=>{
        const parts=String(qr.timeout||'').match(/^(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/);
        const duration=parts?(Number(parts[1]||0)*60+Number(parts[2]||0))*1000:0;
        const waitMs=duration>0?Math.min(duration,600000):120000;
        if(!loggedIn(qr))scanSessions.set(key,{revision,until:Date.now()+waitMs});
        else scanSessions.delete(key);
        return {...qr,waitMs};
      }).finally(()=>qrRequests.delete(key));
      qrRequests.set(key,pending);
    }
    return qrRequests.get(key);
  }
  async function loginProgress(){
    const key=accountKey(),session=scanSessions.get(key);
    // The native QR browser writes cookies only after successful mobile confirmation.
    // Until then, opening a second browser to check login adds latency and load.
    if(session&&Date.now()<session.until&&session.revision!==undefined&&options.native?.loginRevision?.(options.getUserId?.())===session.revision)
      return {is_logged_in:false,waiting_for_scan:true};
    const state=await status();
    if(loggedIn(state)||session&&Date.now()>=session.until)scanSessions.delete(key);
    return state;
  }
  async function ensureConnected(){
    if(!options.native&&!configured(getConfig()?.xiaohongshuPublisher))throw connectionError();
    let key;try{key=accountKey();}catch{throw connectionError();}const cached=connectedChecks.get(key);if(cached&&Date.now()-cached.at<3000)return cached.state;
    let state;try{state=await status();}catch(error){throw connectionError(error.message.includes('超时')?'登录状态检查超时':'分析服务不可用');}
    if(!loggedIn(state))throw connectionError();
    connectedChecks.set(key,{state,at:Date.now()});return state;
  }
  async function read(path,input){await ensureConnected();try{return await request(path,input);}catch(error){if(/登录|未连接|无法连接|login|unauthori[sz]ed|401|403/i.test(error.message)){connectedChecks.delete(accountKey());throw connectionError();}throw error;}}
  return {
    ensureConnected,
    configured: () => Boolean(options.native) || configured(getConfig()?.xiaohongshuPublisher),
    status,
    qrcode,
    loginProgress,
    me: () => read('/api/v1/user/me', { timeout: 120000 }),
    search: (keyword,filters={}) => read('/api/v1/feeds/search', { method:'POST',body:{keyword,filters},timeout:120000 }),
    profile: (userId,xsecToken,tab='') => read('/api/v1/user/profile', { method:'POST',body:{user_id:userId,xsec_token:xsecToken,...(tab?{tab}:{})},timeout:120000 }),
    feed: (feedId,xsecToken) => read('/api/v1/feeds/detail', { method:'POST',body:{feed_id:feedId,xsec_token:xsecToken,load_all_comments:false},timeout:120000 })
  };
}

module.exports = { createXhsPublisher, createSessionRegistry, normalizeBaseUrl };
