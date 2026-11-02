window.createServiceSettings = ({api,esc,onSaved}) => {
  const root=document.getElementById('settings-content');
  const services=[['text','文本模型','默认模型 · 专家可在专家团队中独立配置'],['image','生图模型','视觉设计师 · AI 封面生成'],['wechat','微信公众号','素材库 · 创建公众号草稿'],['xiaohongshu','小红书数据分析','MCP · 主页读取、热门搜索与笔记分析'],['tikhub','TikHub 小红书搜索','公开图文笔记与对标账号 · 数据分析师'],['search','联网搜索','选题研究、审稿补查、IP 孵化与图文设计 · Tavily']];
  let loaded=false,loading=false;
  const snapshots=new Map(),edited=new Set();
  const analysisVerifications=new WeakMap();
  const dirty=()=>[...root.querySelectorAll('form')].some(form=>edited.has(form.dataset.service)&&snapshot(form)!==snapshots.get(form.dataset.service));
  const snapshot=form=>JSON.stringify([...form.elements].filter(el=>el.name).map(el=>[el.name,el.type==='checkbox'?el.checked:el.type==='password'&&el.dataset.secretEdited!=='true'?'':el.value]));
  const field=(name,label,value='',secret=false,configured=false)=>`<label>${label}${secret?`<span class="secret-input"><input name="${name}" type="password" value="" autocomplete="new-password" data-lpignore="true" data-1p-ignore data-secret-field readonly placeholder="${configured?'已配置，点击右侧替换':'点击右侧填写'}"><button type="button" class="secondary" data-unlock-secret>${configured?'替换':'填写'}</button></span>`:`<input name="${name}" type="text" value="${esc(value)}" autocomplete="off" spellcheck="false">`}</label>`;
  const presets=type=>window.servicePresets[type];
  function paint(type,data) {
    const [,title,description]=services.find(s=>s[0]===type), model=(type==='xiaohongshu'?data.xiaohongshuPublisher:data[type])||{};
    let form=root.querySelector(`[data-service="${type}"]`);
    if(!form){form=document.createElement('form');form.dataset.service=type;form.className='service-card';form.autocomplete='off';form.setAttribute('data-lpignore','true');form.setAttribute('data-1p-ignore','');root.append(form);}
    if(data.platformManaged){
      form.classList.add('guest-service-card');
      form.innerHTML=`<div class="service-card-heading"><span class="service-symbol">${{text:'Aa',image:'◈',wechat:'◉',xiaohongshu:'小',tikhub:'T',search:'⌕'}[type]}</span><div><h2>${title}</h2><p>${description}</p></div></div><span class="service-state">访客预览</span>`;
      snapshots.delete(type);edited.delete(type);return;
    }
    form.classList.remove('guest-service-card');
    if(type==='xiaohongshu'&&model.managed){
     form.innerHTML='<div class="service-card-heading"><span class="service-symbol" aria-hidden="true">小</span><div><h2>小红书数据分析</h2><p>独立账号 · MCP 数据服务</p></div></div><span class="service-state">由网站管理</span><fieldset><p class="service-help">无需填写地址和令牌。在此连接供数据分析师使用的小红书账号。发布任务在工作台通过浏览器助手完成。</p><div class="service-actions"><button class="secondary" type="button" data-test-service="xiaohongshu">检查状态</button><button class="primary" type="button" data-analysis-login>扫码连接</button><button class="secondary" type="button" data-analysis-account="replace" hidden>更换账号</button><button class="secondary" type="button" data-analysis-account="logout" hidden>退出账号</button></div></fieldset><p class="service-result" role="status"></p><div class="service-test-image"></div>';
     form.dataset.savedState=form.querySelector('.service-state').textContent;snapshots.set(type,snapshot(form));edited.delete(type);return;
    }
    let inputs,configured,platform;
    if(['text','image'].includes(type)) {
      let provider=model.provider||'custom';if(model.billingMode==='token_plan')provider+='_token_plan';
      configured=Boolean(model.apiUrl&&model.model&&model.apiKeyConfigured);platform=model.usingPlatform;
      inputs=`<label>服务供应商<select name="provider">${[['volcengine','火山方舟'],['volcengine_token_plan','火山方舟 Token Plan'],['aliyun','阿里云百炼'],['aliyun_token_plan','阿里云百炼 Token Plan'],['custom','自定义兼容接口']].map(([id,name])=>`<option value="${id}" ${provider===id?'selected':''}>${name}</option>`).join('')}</select></label>${field('apiUrl','API URL',model.apiUrl)}${field('model','模型名称 / Endpoint ID',model.model)}${field('apiKey','API Key','',true,model.apiKeyConfigured)}<label class="clear-secret"><input type="checkbox" name="clearApiKey">清除已保存的个人密钥</label>`;
    }else if(type==='wechat') {
      configured=Boolean(data.wechatAppId&&data.wechatAppSecretConfigured);
      inputs=field('wechatAppId','AppID',data.wechatAppId)+field('wechatAppSecret','AppSecret','',true,data.wechatAppSecretConfigured)+'<label class="clear-secret"><input type="checkbox" name="clearWechatAppSecret">清除已保存的 AppSecret</label>';
    }else if(type==='xiaohongshu') {
      configured=Boolean(model.baseUrl);
      inputs=field('baseUrl','数据分析服务地址（由网站服务器访问）',model.baseUrl||'')+field('authToken','访问令牌（可选）','',true,model.authTokenConfigured)+'<label class="clear-secret"><input type="checkbox" name="clearAuthToken">清除已保存的访问令牌</label>';
    }else if(type==='tikhub') {
      configured=data.tikhubApiTokenConfigured;
      inputs=field('tikhubApiToken','TikHub API Token','',true,configured)+'<label class="clear-secret"><input type="checkbox" name="clearTikhubApiToken">清除已保存的 Token</label>';
    }else {
      configured=data.tavilyApiKeyConfigured;platform=data.tavilyUsingPlatform;
      inputs=field('tavilyApiKey','Tavily API Key','',true,configured)+'<label class="clear-secret"><input type="checkbox" name="clearTavilyApiKey">清除已保存的个人密钥</label>';
    }
    form.innerHTML=`<div class="service-card-heading"><span class="service-symbol">${{text:'Aa',image:'◈',wechat:'◉',xiaohongshu:'小',tikhub:'T',search:'⌕'}[type]}</span><div><h2>${title}</h2><p>${description}</p></div></div><span class="service-state">${configured?'已配置 · 未验证':platform?'使用平台服务 · 未配置个人凭据':'未配置完整'}</span><fieldset ${data.platformManaged?'disabled':''}>${inputs}<p class="service-help">${platform?'当前沿用平台服务；保存完整的个人配置后使用你自己的服务。清除个人密钥后将回退到可用的平台服务。 ':''}${type==='image'?'测试会真实生成一张图片，可能产生供应商费用。':type==='text'?'测试会发送一条短文本，可能产生供应商费用。':type==='search'?'测试会执行一次检索，可能消耗 Tavily 额度。':type==='tikhub'?'API Key 按用户加密保存。先验证密钥与账户，再测试小红书搜索权限；搜索测试会消耗 TikHub 额度。':type==='xiaohongshu'?'填写已部署的小红书数据分析服务根地址，不是像素芒果网站地址，也不需要加 /mcp。127.0.0.1 指网站服务器自身；只有该机器已运行独立分析服务时，才能使用 http://127.0.0.1:18060。保存配置不会安装或启动服务。每位用户需使用独立分析实例；发布使用浏览器助手。':'测试验证 AppID 与 AppSecret，不创建素材或草稿。'}</p><div class="service-actions"><button class="primary" type="submit">保存配置</button><button class="secondary" type="button" data-test-service="${type}">${type==='xiaohongshu'?'检查状态':type==='image'?'生成测试图（可能收费）':type==='tikhub'?'验证密钥':'测试已保存配置'}</button>${type==='tikhub'?'<button class="secondary" type="button" data-test-service="tikhub" data-test-mode="search">测试搜索（消耗额度）</button>':''}${type==='xiaohongshu'?'<button class="primary" type="button" data-analysis-login>扫码连接</button><button class="secondary" type="button" data-analysis-account="replace" hidden>更换账号</button><button class="secondary" type="button" data-analysis-account="logout" hidden>退出账号</button>':''}</div></fieldset><p class="service-result" role="status"></p><div class="service-test-image"></div>`;
    form.dataset.savedState=form.querySelector('.service-state').textContent;snapshots.set(type,snapshot(form));edited.delete(type);
  }
  function showAuthGate(){
    root.classList.remove('guest-settings');snapshots.clear();edited.clear();
    root.innerHTML='<div class="auth-gate"><span class="auth-gate-mark">✦</span><h2>登录后配置服务</h2><p>连接模型、公众号与数据服务，为专家团队配置创作能力。</p><button type="button" class="primary" data-action="auth">登录工作台 ↗</button><a href="/studio">注册账户</a></div>';
  }
  async function open() {
    if(loaded||loading)return;
    loading=true;root.textContent='正在读取已保存的配置…';
    try {const data=await api('/settings');if(data.platformManaged){showAuthGate();return;}root.replaceChildren();root.classList.remove('guest-settings');services.forEach(([type])=>paint(type,data));loaded=true;}
    catch(error){if(error.status===401){showAuthGate();return;}root.textContent=error.message;const retry=document.createElement('button');retry.className='secondary';retry.textContent='重新加载';retry.onclick=open;root.append(retry);}
    finally{loading=false;}
  }
  root.addEventListener('change',event=>{
    const form=event.target.closest('form');if(!form)return;
    if(document.activeElement===event.target)edited.add(form.dataset.service);
    if(event.target.name==='provider') {const preset=presets(form.dataset.service)[event.target.value];form.elements.apiUrl.value=preset.apiUrl;form.elements.model.placeholder=preset.modelPlaceholder;}
    if(event.target.name.startsWith('clear')) {const input=form.querySelector('input[type="password"]');input.disabled=event.target.checked;if(event.target.checked)input.value='';}
  });
  root.addEventListener('input',event=>{const form=event.target.closest('form');if(form){if(document.activeElement===event.target)edited.add(form.dataset.service);const changed=edited.has(form.dataset.service)&&snapshot(form)!==snapshots.get(form.dataset.service);form.querySelector('.service-state').textContent=changed?'有未保存的修改':form.dataset.savedState;form.querySelector('.service-test-image').replaceChildren();}});
  root.addEventListener('submit',async event=>{
    event.preventDefault();const form=event.target,type=form.dataset.service;
    const values=Object.fromEntries(new FormData(form));
    for(const input of form.querySelectorAll('[data-secret-field]'))if(input.dataset.secretEdited!=='true')delete values[input.name];
    for(const key of Object.keys(values))values[key]=key.startsWith('clear')?true:values[key].trim();
    let body=type==='xiaohongshu'?{xiaohongshuPublisher:values}:values;
    if(['text','image'].includes(type)) {
      const preset=presets(type)[values.provider];
      if(values.apiUrl){try{const url=new URL(values.apiUrl);if(!['https:','http:'].includes(url.protocol))throw Error();}catch{return form.querySelector('.service-result').textContent='请填写完整的 HTTP 或 HTTPS API URL';}}
      body={[type]:{...values,provider:preset.provider,billingMode:preset.billingMode}};
    }
    if(type==='xiaohongshu'){for(const [name,label] of [['baseUrl','服务地址']])if(values[name]){try{const url=new URL(values[name]);if(!['https:','http:'].includes(url.protocol))throw Error();}catch{return form.querySelector('.service-result').textContent=`请填写完整的 HTTP 或 HTTPS ${label}`;}}}
    const fieldset=form.querySelector('fieldset');fieldset.disabled=true;
    const result=form.querySelector('.service-result');result.textContent='正在保存…';
    try {await api('/settings',body);const data=await api('/settings');paint(type,data);root.querySelector(`[data-service="${type}"] .service-result`).textContent='已加密保存。可测试已保存的配置。';await onSaved();}
    catch(error){result.textContent=error.message;}
    finally{fieldset.disabled=false;}
  });
 function paintAnalysisState(form,loggedIn){
  const state=form.querySelector('.service-state');
  state.textContent=loggedIn?'● 账号已连接':'服务正常 · 账号未连接';
  state.classList.toggle('is-connected',loggedIn);
  const login=form.querySelector('[data-analysis-login]');
  const check=form.querySelector('[data-test-service="xiaohongshu"]');
  if(login){login.textContent='扫码连接';login.hidden=loggedIn;login.disabled=false;}
  if(check)check.textContent=loggedIn?'重新检查':'检查状态';
  form.querySelectorAll('[data-analysis-account]').forEach(account=>{account.hidden=!loggedIn;account.disabled=false;});
 }
 function loginFlag(value){const flag=value?.is_logged_in??value?.loggedIn??value?.isLoggedIn??value?.logged_in??value?.loginStatus;return flag===true||flag==='true'||value?.status==='logged_in';}
 function qrImage(value){const seen=new Set();const walk=v=>{if(!v||typeof v!=='object'||seen.has(v))return '';seen.add(v);for(const [key,item] of Object.entries(v)){if(typeof item==='string'&&/(qr|image|img|base64|url)/i.test(key)){if(/^data:image\//i.test(item))return item;if(/^[A-Za-z0-9+/=\r\n]{100,}$/.test(item))return 'data:image/png;base64,'+item;if(/^https?:\/\//i.test(item))return item;}const found=walk(item);if(found)return found;}return '';};return walk(value);}
 async function verifyAnalysisInBackground(form,until,token){
  const result=form.querySelector('.service-result');
  while(Date.now()<until){
   await new Promise(resolve=>setTimeout(resolve,2500));
   if(analysisVerifications.get(form)!==token)return;
   try{
    const latest=await api('/xhs/analysis/login-progress');
    if(analysisVerifications.get(form)!==token)return;
    if(loginFlag(latest)){paintAnalysisState(form,true);result.textContent='扫码成功';return;}
    if(latest.verification_failed){paintAnalysisState(form,false);result.textContent='扫码成功，但账号验证未通过，请重新扫码';return;}
   }catch(error){form.querySelector('.service-state').textContent='后台验证暂时失败';result.textContent='扫码成功，可稍后点击“检查状态”确认连接';return;}
  }
  paintAnalysisState(form,false);result.textContent='扫码成功，但账号验证超时，请重新扫码';
  if(analysisVerifications.get(form)===token){analysisVerifications.delete(form);const login=form.querySelector('[data-analysis-login]');if(login&&!login.hidden)login.disabled=false;}
 }
 async function connectAnalysis(button){
  const form=button.closest('form'),report=message=>form.querySelector('.service-result').textContent=message;
  report('正在连接数据分析服务…');
  button.disabled=true;
  document.getElementById('xhs-analysis-login-dialog')?.close();
  const dialog=document.createElement('dialog');dialog.id='xhs-analysis-login-dialog';
  dialog.innerHTML='<div class="dialog-content"><button type="button" class="dialog-close" aria-label="关闭">×</button><span class="eyebrow">XIAOHONGSHU ACCOUNT</span><h2>连接小红书分析账号</h2><p>请使用小红书 App 扫码。此登录供数据分析师读取账号数据，与发布助手的登录独立。</p><img alt="小红书登录二维码" hidden><p class="service-result" role="status">正在获取二维码…</p><p data-qr-clock></p><button type="button" class="secondary" data-refresh-qr>刷新二维码</button><p class="service-help">扫码后请在手机上确认，等待期间不要刷新。若手机提示二维码失效或登录失败，再刷新并扫描新码。</p></div>';
  document.body.append(dialog);
  const image=dialog.querySelector('img'),status=dialog.querySelector('.service-result'),clock=dialog.querySelector('[data-qr-clock]'),refreshButton=dialog.querySelector('[data-refresh-qr]');
  let epoch=0,deadline=0,pollTimer,tickTimer,closed=false,connected=false,scanAccepted=false;
  const current=id=>!closed&&dialog.open&&id===epoch;
  const stop=()=>{clearTimeout(pollTimer);clearInterval(tickTimer);};
  const finish=()=>{connected=true;paintAnalysisState(form,true);report('扫码成功');dialog.close();};
  function tick(id){
   if(!current(id))return;
   const seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));
   clock.textContent=seconds?'本轮登录等待剩余 '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'本轮扫码已超时，请刷新二维码';
   if(!seconds){++epoch;stop();image.hidden=true;image.removeAttribute('src');status.textContent='请刷新二维码后重新扫码';}
  }
  async function poll(id){
   if(!current(id))return;
   try{
    const latest=await api('/xhs/analysis/login-progress');
    if(!current(id))return;
    if(loginFlag(latest)){finish();return;}
    if(latest.verification_failed){stop();image.hidden=true;clock.textContent='';status.textContent='账号验证未通过，请刷新二维码重新扫码';report('账号验证未通过，请重新扫码');return;}
    if(latest.scan_confirmed){scanAccepted=true;stop();form.querySelector('.service-state').textContent='扫码成功';report('扫码成功');const token={};analysisVerifications.set(form,token);button.disabled=true;dialog.close();void verifyAnalysisInBackground(form,Math.max(deadline,Date.now()+120000),token).finally(()=>{if(analysisVerifications.get(form)===token){analysisVerifications.delete(form);const login=form.querySelector('[data-analysis-login]');if(login&&!login.hidden)login.disabled=false;}});return;}else status.textContent='等待扫码并在手机上确认';
   }catch(error){if(current(id)){stop();image.hidden=true;clock.textContent='';status.textContent='登录检查失败：'+error.message+'。请刷新二维码重试。';}return;}
   if(current(id))pollTimer=setTimeout(()=>poll(id),3000);
  }
  async function refresh(){
   const id=++epoch;stop();deadline=0;refreshButton.disabled=true;image.hidden=true;image.removeAttribute('src');clock.textContent='';status.textContent='正在获取新的二维码…';
   try{
    if(!current(id))return;
    const qr=await api('/xhs/analysis/qrcode');
    if(!current(id))return;
    if(loginFlag(qr)){finish();return;}
    const src=qrImage(qr);if(!src)throw new Error('服务未返回二维码，请刷新重试');
    image.src=src;image.hidden=false;deadline=Date.now()+(Number(qr.waitMs)||120000);
    status.textContent='等待扫码并在手机上确认';report('等待扫码登录…');tick(id);tickTimer=setInterval(()=>tick(id),1000);pollTimer=setTimeout(()=>poll(id),3000);
   }catch(error){if(current(id)){status.textContent='获取二维码失败：'+error.message;report('获取二维码失败，可在窗口中刷新重试');}}
   finally{if(current(id))refreshButton.disabled=false;}
  }
  const done=new Promise(resolve=>dialog.addEventListener('close',()=>{closed=true;++epoch;stop();if(!connected&&!scanAccepted)report('尚未连接分析账号，可重新扫码连接');resolve(connected||scanAccepted);dialog.remove();},{once:true}));
  dialog.querySelector('.dialog-close').onclick=()=>dialog.close();refreshButton.onclick=()=>{if(!refreshButton.disabled)void refresh();};
  dialog.showModal();void refresh();return done;
 }
 async function manageAnalysisAccount(button){
  const form=button.closest('form');
  const replace=button.dataset.analysisAccount==='replace';
  document.getElementById('xhs-analysis-account-dialog')?.close();
  const dialog=document.createElement('dialog');dialog.id='xhs-analysis-account-dialog';
  dialog.innerHTML=`<div class="dialog-content"><button type="button" class="dialog-close" aria-label="关闭">×</button><span class="eyebrow">ANALYSIS ACCOUNT</span><h2>${replace?'更换小红书分析账号？':'退出当前分析账号？'}</h2><p>${replace?'将退出当前分析账号，并打开新账号二维码。浏览器发布助手不受影响，也不会影响其他用户。':'退出后，数据分析师将无法读取该账号数据，直到重新扫码连接。浏览器发布助手不受影响，也不会影响其他用户。'}</p><div class="dialog-actions"><button type="button" class="secondary" data-cancel>取消</button><button type="button" class="${replace?'primary':'secondary'}" data-confirm-account>${replace?'退出并更换':'确认退出'}</button></div><p class="service-result" role="status"></p></div>`;
  document.body.append(dialog);
  const result=dialog.querySelector('.service-result');let busy=false;
  const close=()=>{if(!busy)dialog.close();};
  async function execute(){
   if(busy)return;busy=true;dialog.querySelectorAll('button').forEach(item=>item.disabled=true);result.textContent='正在安全退出当前分析账号…';
   try{
    analysisVerifications.delete(form);
    await api('/xhs/analysis/logout',{confirmed:true});paintAnalysisState(form,false);form.querySelector('.service-result').textContent='已退出当前分析账号';
    dialog.close();if(replace)await connectAnalysis(form.querySelector('[data-analysis-login]'));
   }catch(error){result.textContent='退出失败：'+error.message;dialog.querySelectorAll('button').forEach(item=>item.disabled=false);busy=false;}
  }
  dialog.querySelector('.dialog-close').onclick=close;dialog.querySelector('[data-cancel]').onclick=close;dialog.querySelector('[data-confirm-account]').onclick=()=>void execute();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
 }
  root.addEventListener('click',async event=>{
    const account=event.target.closest('[data-analysis-account]');if(account){if(dirty()){account.closest('form').querySelector('.service-result').textContent='请先保存修改';return;}await manageAnalysisAccount(account);return;}
    const login=event.target.closest('[data-analysis-login]');if(login){if(dirty()){login.closest('form').querySelector('.service-result').textContent='请先保存修改';return;}login.disabled=true;let accepted=false;try{accepted=await connectAnalysis(login);}catch(error){login.closest('form').querySelector('.service-result').textContent=error.message;}finally{if(!accepted)login.disabled=false;}return;}
    const unlock=event.target.closest('[data-unlock-secret]');
    if(unlock){const input=unlock.parentElement.querySelector('[data-secret-field]');input.value='';input.readOnly=false;input.dataset.secretEdited='true';unlock.hidden=true;input.focus();return;}
    const button=event.target.closest('[data-test-service]');if(!button)return;
    const type=button.dataset.testService,form=button.closest('form');
    const result=form.querySelector('.service-result'),state=form.querySelector('.service-state');
    if(snapshot(form)!==snapshots.get(type)){result.textContent='请先保存当前修改，再测试。';return;}
    // The dedicated, explicitly labelled image button is the user's generation confirmation.
    const fieldset=form.querySelector('fieldset');fieldset.disabled=true;
    state.textContent=type==='xiaohongshu'?'正在检查状态':'正在测试';const started=Date.now();
    const tick=()=>{result.textContent=`正在发送真实请求 · ${Math.floor((Date.now()-started)/1000)} 秒`;};tick();const timer=setInterval(tick,1000);
    try {const data=await api(`/settings/test/${type}`,{confirmed:type==='image',mode:button.dataset.testMode});state.textContent=type==='tikhub'&&!button.dataset.testMode?'密钥已验证 · 搜索未验证':'测试通过 · 本次会话';result.textContent=`${data.message} · ${(data.durationMs/1000).toFixed(1)} 秒`;
      if(type==='xiaohongshu'){const loggedIn=loginFlag(data);paintAnalysisState(form,loggedIn);result.textContent=(loggedIn?'服务正常，账号已连接':'服务正常，账号未连接，请点击“扫码连接”')+' · '+(data.durationMs/1000).toFixed(1)+' 秒';}
      if(data.url&&/^(https?:\/\/|data:image\/(png|jpeg|webp);base64,)/i.test(data.url)){const img=document.createElement('img');img.src=data.url;img.alt='服务连接测试生成的图片';img.referrerPolicy='no-referrer';form.querySelector('.service-test-image').replaceChildren(img);}
    }catch(error){state.textContent=type==='xiaohongshu'?'状态检查失败':'测试失败';result.textContent=error.message;if(type==='xiaohongshu'){const login=form.querySelector('[data-analysis-login]');login.textContent='扫码连接';login.disabled=false;}}
    finally{clearInterval(timer);fieldset.disabled=false;}
  });
  window.addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
  return {open,invalidate:()=>{loaded=false;edited.clear();snapshots.clear();},canLeave:()=>!dirty()||confirm('服务设置有未保存的修改，仍要离开吗？')};
};
