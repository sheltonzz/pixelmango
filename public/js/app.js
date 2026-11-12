// ============================================================
// API 基础地址（修改为你的实际服务器地址）
// ============================================================
const API_BASE = '/api';

// Wrap JSON in a URL-encoded envelope. This avoids malformed JSON bodies on
// public HTTP paths while preserving the original request object server-side.
function apiFetch(resource, config = {}) {
 const headers = new Headers(config.headers || {});
 const contentType = headers.get('Content-Type') || '';
 if (typeof config.body === 'string' && contentType.includes('application/json')) {
  headers.set('Content-Type', 'application/x-www-form-urlencoded;charset=UTF-8');
  return fetch(resource, { ...config, headers, body: new URLSearchParams({ __json: config.body }).toString() }).then(trackCreditResponse);
 }
 return fetch(resource, { ...config, headers }).then(trackCreditResponse);
}

let accountRefreshTimer=null;
function trackCreditResponse(response){
 if(response.headers.get('X-Credit-Cost')){clearTimeout(accountRefreshTimer);accountRefreshTimer=setTimeout(()=>loadAccountSummary(false),400);}
 return response;
}

async function authRequest(path, body) {
 const response = await apiFetch(API_BASE + path, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body || {}) });
 const text = await response.text();
 let data;
 try { data = text ? JSON.parse(text) : null; }
 catch { throw new Error(`服务器返回了无效响应（HTTP ${response.status}）`); }
 if (!data) throw new Error(`服务器未返回内容（HTTP ${response.status}）`);
 if (!response.ok || !data.success) throw new Error(data.error || '请求失败');
 return data;
}
async function initializeAccountSession(){document.getElementById('auth-overlay').style.display='none';await loadAccountSummary(false);applyAccountMode();if(!currentAccount?.user?.isGuest)await loadSettings();await loadLatestCreations();if(!currentAccount?.user?.isGuest)await loadMaterials(true);await importExpertPoster();}
function showAuthError(message){const status=document.getElementById('auth-status');status.textContent=message;status.classList.remove('shake');void status.offsetWidth;status.classList.add('shake');}
async function login() { try { await authRequest('/auth/login', { username:document.getElementById('auth-username').value.trim(), password:document.getElementById('auth-password').value }); await initializeAccountSession(); } catch(e) { showAuthError(e.message); } }
function showForgotPasswordHelp(){showAuthError('请联系开发者重置密码，获得临时密码后登录并立即修改。');}
let registrationMode=false,emailCodeCountdown=null;
function showRegistrationForm(){registrationMode=true;document.getElementById('auth-card').classList.add('registering');document.getElementById('auth-title').textContent='注册正式账户';document.getElementById('auth-subtitle').textContent='完成邮箱验证后创建账户';document.getElementById('auth-username-hint')?.classList.remove('hidden');document.getElementById('auth-register-fields').classList.remove('hidden');document.getElementById('auth-login-actions').classList.add('hidden');document.getElementById('auth-register-actions').classList.remove('hidden');document.getElementById('auth-register-actions').style.display='flex';document.getElementById('auth-status').textContent='';}
function hideRegistrationForm(){registrationMode=false;document.getElementById('auth-card').classList.remove('registering');document.getElementById('auth-title').textContent='登录像素芒果';document.getElementById('auth-subtitle').textContent='配置将按用户独立加密保存';document.getElementById('auth-username-hint')?.classList.add('hidden');document.getElementById('auth-register-fields').classList.add('hidden');document.getElementById('auth-login-actions').classList.remove('hidden');document.getElementById('auth-register-actions').classList.add('hidden');document.getElementById('auth-register-actions').style.display='none';document.getElementById('auth-status').textContent='';}
async function sendRegistrationEmailCode(){const email=document.getElementById('auth-email').value.trim(),button=document.getElementById('send-email-code-btn');if(!email){showAuthError('请先输入邮箱');return;}try{button.disabled=true;const data=await authRequest('/auth/email-code',{email});document.getElementById('auth-status').style.color='#65c18c';document.getElementById('auth-status').textContent=data.message||'验证码已发送';let seconds=60;clearInterval(emailCodeCountdown);button.textContent=`${seconds}秒后重发`;emailCodeCountdown=setInterval(()=>{seconds-=1;if(seconds<=0){clearInterval(emailCodeCountdown);button.disabled=false;button.textContent='发送验证码';}else button.textContent=`${seconds}秒后重发`;},1000);}catch(error){button.disabled=false;button.textContent='发送验证码';showAuthError(error.message);}}
async function register() { try { const username=document.getElementById('auth-username').value.trim();if(!/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{3,32}$/.test(username)){showAuthError('用户名需为 3-32 位英文字母与数字组合，且必须同时包含字母和数字');return;}const data=await authRequest('/auth/register', { username, password:document.getElementById('auth-password').value,email:document.getElementById('auth-email').value.trim(),emailCode:document.getElementById('auth-email-code').value.trim(),phone:document.getElementById('auth-phone').value.trim() }); if(data.autoLogin){if(!data.registrationBonusGranted)alert(data.message);await initializeAccountSession();return;} document.getElementById('auth-status').style.color='#65c18c';document.getElementById('auth-status').textContent=data.message||'注册成功，请登录'; } catch(e) { showAuthError(e.message); } }
async function enterGuestMode(){try{await authRequest('/auth/guest');await initializeAccountSession();}catch(e){document.getElementById('auth-status').textContent=e.message;}}
async function logout() { await authRequest('/auth/logout'); location.reload(); }
async function checkAuth() { try { const r=await apiFetch(API_BASE+'/auth/me'); if (!r.ok) throw new Error(); await initializeAccountSession(); } catch { document.getElementById('auth-overlay').style.display='flex'; }
 const requestedAuth=new URLSearchParams(location.search).get('auth');
 if(requestedAuth==='register'||requestedAuth==='recover'){
  document.getElementById('auth-overlay').style.display='flex';showRegistrationForm();
  if(requestedAuth==='recover')showForgotPasswordHelp();
 }
}

let currentAccount=null;
async function loadAccountSummary(renderPanel=true){
 try{const response=await apiFetch(API_BASE+'/account',{cache:'no-store'});const data=await response.json();if(!response.ok||!data.success)throw new Error(data.error||'账户加载失败');currentAccount=data.data;
  const user=data.data.user,wallet=data.data.wallet;document.getElementById('sidebar-account-name').textContent=user.isGuest?'访客':user.username;document.getElementById('sidebar-account-role').textContent=`${wallet.balance} 积分`;
  if(renderPanel)renderAccountPanel(data.data);
 }catch(error){if(renderPanel)alert(error.message);}
}
function applyAccountMode(){
 const isGuest=Boolean(currentAccount?.user?.isGuest);
 const settingsNav=document.querySelector('.nav-item[data-tab="settings"]');
 const adminNav=document.querySelector('.nav-item[data-tab="admin"]');
 if(settingsNav)settingsNav.style.display=isGuest?'none':'';
 if(adminNav)adminNav.style.display=currentAccount?.user?.isAdmin?'':'none';
 if(isGuest&&document.getElementById('settings-panel')?.classList.contains('active'))openPanel('write');
 if(!currentAccount?.user?.isAdmin&&document.getElementById('admin-panel')?.classList.contains('active'))openPanel('write');
}

function setAdminRange(days){
 const value=[7,30,90].includes(Number(days))?Number(days):7;
 const range=document.getElementById('admin-range');if(range)range.value=String(value);
 document.querySelectorAll('.admin-range-btn').forEach(button=>button.classList.toggle('active',Number(button.dataset.days)===value));
 loadAdminDashboard();
}
window.setAdminRange=setAdminRange;
async function loadAdminDashboard(){
 if(!currentAccount?.user?.isAdmin)return;
 const range=document.getElementById('admin-range');
 const days=Number(range?.value)||7;
 document.querySelectorAll('.admin-range-btn').forEach(button=>button.classList.toggle('active',Number(button.dataset.days)===days));
 const loading=document.getElementById('admin-loading'),content=document.getElementById('admin-content');
 loading.style.display='block';loading.textContent='正在加载用户数据';content.classList.add('hidden');
 try{
  const response=await apiFetch(`${API_BASE}/admin/stats?days=${days}`,{cache:'no-store'}),payload=await response.json();
  if(!response.ok||!payload.success)throw new Error(payload.error||'用户数据加载失败');
  const data=payload.data||{},summary=data.summary||{},previous=data.previous||{},audience=data.audience||{};
  window.renderAdminOperations?.(data.operations);
  const set=(id,value)=>{const node=document.getElementById(id);if(node)node.textContent=String(value??0);};
  set('admin-registered',summary.registeredUsers);set('admin-new-users',summary.newUsers);set('admin-active',summary.activeUsers);
  set('admin-calls',summary.totalCalls);set('admin-consumed',summary.creditsConsumed);set('admin-failed',summary.failedCalls);
  set('admin-redeemed',summary.redeemedCredits);set('admin-redeemed-codes',summary.redeemedCodes);
  const total=Number(summary.totalCalls)||0,successful=Number(summary.successfulCalls)||0;set('admin-success-rate',total?`${Math.round(successful/total*100)}%`:'0%');
  document.getElementById('admin-range-note').textContent=`最近${days}天数据`;
  document.getElementById('admin-updated-at').textContent=`更新于 ${new Date(data.generatedAt||Date.now()).toLocaleString('zh-CN')}`;
  const change=(id,current,old)=>{const node=document.getElementById(id),a=Number(current)||0,b=Number(old)||0;if(!node)return;if(!b){node.className='admin-change flat';node.textContent=a?'本周期新增':'— 较上一周期';return;}const rate=Math.round((a-b)/b*100);node.className=`admin-change ${rate>0?'up':rate<0?'down':'flat'}`;node.textContent=`${rate>0?'↑':rate<0?'↓':'—'} ${Math.abs(rate)}% 较上一周期`;};
  change('admin-active-change',summary.activeUsers,previous.activeUsers);change('admin-calls-change',summary.totalCalls,previous.totalCalls);change('admin-consumed-change',summary.creditsConsumed,previous.creditsConsumed);
  document.getElementById('admin-overview').innerHTML=`最近${days}天共有 <strong>${Number(summary.activeUsers)||0}</strong> 位活跃用户，完成 <strong>${total}</strong> 次功能调用，消耗 <strong>${Number(summary.creditsConsumed)||0}</strong> 积分，整体成功率为 <strong>${total?Math.round(successful/total*100):0}%</strong>。`;
  const dailySource=data.daily||[],dailyMap=new Map(dailySource.map(item=>[item.date,Number(item.calls)||0])),daily=[];
  for(let offset=days-1;offset>=0;offset--){const date=new Date(Date.now()-offset*86400000).toISOString().slice(0,10);daily.push({date,calls:dailyMap.get(date)||0});}
  const chart=days===90?Array.from({length:13},(_,index)=>{const slice=daily.slice(index*7,index*7+7);return {date:slice[0]?.date||'',calls:slice.reduce((sum,item)=>sum+item.calls,0)};}):daily;
  const max=Math.max(1,...chart.map(item=>item.calls));
  document.getElementById('admin-daily').innerHTML=chart.map((item,index)=>{const label=days===90?`周${index+1}`:(days===7||index%5===0||index===chart.length-1?escapeHtml(item.date.slice(5)):'');return `<div class="admin-bar-item"><div class="admin-bar" style="height:${item.calls?Math.max(5,Math.round(item.calls/max*100)):2}%" title="${item.calls} 次"></div><b>${item.calls}</b><span>${label||'·'}</span></div>`;}).join('');
  const activeRegistered=Number(audience.activeRegistered)||0,activeGuests=Number(audience.activeGuests)||0,newRegistered=Number(audience.newRegistered)||0,newGuests=Number(audience.newGuests)||0,activeTotal=activeRegistered+activeGuests;
  const registeredRate=activeTotal?Math.round(activeRegistered/activeTotal*100):0,guestRate=activeTotal?100-registeredRate:0;
  document.getElementById('admin-audience').innerHTML=`<div class="admin-audience-total"><div><strong>${activeTotal}</strong><span> 周期内活跃账户</span></div><span>正式 ${registeredRate}% · 访客 ${guestRate}%</span></div><div class="admin-audience-track" aria-label="正式用户占${registeredRate}%，访客占${guestRate}%"><i class="admin-audience-segment registered" style="width:${registeredRate}%"></i><i class="admin-audience-segment guest" style="width:${guestRate}%"></i></div><div class="admin-audience-legend"><div class="admin-audience-stat">正式活跃<b>${activeRegistered}</b></div><div class="admin-audience-stat">访客活跃<b>${activeGuests}</b></div><div class="admin-audience-stat">新增正式<b>${newRegistered}</b></div><div class="admin-audience-stat">新增访客<b>${newGuests}</b></div></div>`;
  const labels={ai_writing:'AI写作',format:'排版助手',revise:'风格改写',trending_report:'热点报告',trending_insight:'热点洞察',trending_search:'关键词搜索',image_generation:'AI生图',image_prompt:'生图提示词',poster_generation:'海报生成',poster_plan:'海报方案',khazix_writing:'观点评论'};
  const features=data.features||[],featureMax=Math.max(1,...features.map(item=>Number(item.calls)||0));
  document.getElementById('admin-feature-rows').innerHTML=features.map((item,index)=>{const calls=Number(item.calls)||0,rate=calls?Math.round((Number(item.successful)||0)/calls*100):0,name=escapeHtml(labels[item.feature]||item.feature||'其他');return `<tr><td class="admin-feature-name"><div class="admin-feature-title"><span class="admin-feature-rank ${index<3?'top':''}">${String(index+1).padStart(2,'0')}</span><span>${name}</span></div><span class="admin-feature-bar"><i style="width:${Math.round(calls/featureMax*100)}%"></i></span></td><td>${calls}</td><td>${Number(item.users)||0}</td><td><span class="admin-status ${rate>=90?'ok':'warn'}">${rate}%</span></td><td>${Number(item.credits)||0}</td></tr>`;}).join('')||'<tr><td colspan="5">暂无使用记录</td></tr>';
  document.getElementById('admin-recent-rows').innerHTML=(data.recent||[]).map(item=>`<tr><td data-label="用户">${escapeHtml(item.username||'-')}</td><td data-label="类型">${item.isGuest?'访客':'正式'}</td><td data-label="调用">${Number(item.calls)||0}</td><td data-label="消耗">${Number(item.credits)||0}</td><td data-label="余额">${Number(item.balance)||0}</td><td data-label="最后使用">${item.lastActive?new Date(item.lastActive).toLocaleString('zh-CN'):'-'}</td></tr>`).join('')||'<tr><td colspan="6">暂无活跃用户</td></tr>';
  content.classList.remove('hidden');loading.style.display='none';await loadAdminUsers(adminUsersPage);
 }catch(error){loading.style.display='block';loading.textContent=error.message;}
}
window.loadAdminDashboard=loadAdminDashboard;
let adminUsersPage=1;
async function loadAdminUsers(page=1){
 if(!currentAccount?.user?.isAdmin)return;const query=document.getElementById('admin-user-search')?.value.trim()||'';
 try{
  const response=await apiFetch(`${API_BASE}/admin/users?page=${Math.max(1,page)}&limit=20&query=${encodeURIComponent(query)}`,{cache:'no-store'}),payload=await response.json();
  if(!response.ok||!payload.success)throw new Error(payload.error||'用户明细加载失败');
  const data=payload.data,labels={ai_writing:'AI写作',format:'排版',revise:'改写',trending_report:'热点报告',trending_insight:'热点洞察',trending_search:'关键词搜索',image_generation:'生图',image_prompt:'提示词',poster_generation:'海报',poster_plan:'海报方案',khazix_writing:'观点评论'};
  adminUsersPage=data.page;
  const maskPhone=value=>value?value.replace(/^(\d{3})\d{4}(\d{4})$/,'$1****$2'):'-';
  document.getElementById('admin-user-rows').innerHTML=(data.users||[]).map(user=>{
   const features=(user.features||[]).map(item=>`${labels[item.feature]||item.feature} ${item.calls}次`).join(' · ')||'暂无使用';
   return `<tr><td data-label="用户">${escapeHtml(user.username)}</td><td data-label="联系方式">${escapeHtml(user.email||'-')}<br><small>${escapeHtml(maskPhone(user.phone))}</small></td><td data-label="注册时间">${new Date(user.createdAt).toLocaleDateString('zh-CN')}</td><td data-label="兑换积分">${Number(user.redeemedCredits)||0}</td><td data-label="累计获得">${Number(user.totalGranted)||0}</td><td data-label="累计消耗">${Number(user.consumedCredits)||0}</td><td data-label="余额">${Number(user.balance)||0}</td><td data-label="使用功能" class="admin-user-features">${escapeHtml(features)}</td><td data-label="最后活跃">${user.lastActive?new Date(user.lastActive).toLocaleString('zh-CN'):'-'}</td></tr>`;
  }).join('')||'<tr><td colspan="9">没有找到正式用户</td></tr>';
  document.getElementById('admin-users-page').textContent=`第 ${data.page} / ${data.pages} 页 · 共 ${data.total} 位`;
  document.getElementById('admin-users-prev').disabled=data.page<=1;document.getElementById('admin-users-next').disabled=data.page>=data.pages;
 }catch(error){document.getElementById('admin-user-rows').innerHTML=`<tr><td colspan="9">${escapeHtml(error.message)}</td></tr>`;}
}
window.loadAdminUsers=loadAdminUsers;
function renderAccountPanel(account){
 document.getElementById('account-name').textContent=account.user.isGuest?'访客账户':account.user.username;
 document.getElementById('account-type').textContent=account.user.isGuest?'免费试用账户 · 平台提供模型服务':'正式账户';
 document.getElementById('account-credits').textContent=account.wallet.balance;
 document.getElementById('account-expiry').textContent=`永久积分 ${account.wallet.permanent_balance??account.wallet.balance}；`+(account.wallet.memberships||[]).map(lot=>`${lot.remaining} 积分于 ${new Date(lot.expires_at).toLocaleString('zh-CN')} 到期`).join('；');
 document.getElementById('account-register-btn').style.display=account.user.isGuest?'inline-flex':'none';
 document.getElementById('account-password-btn').style.display=account.user.isGuest?'none':'inline-flex';
 document.getElementById('account-redeem-wrap').style.display=account.user.isGuest?'none':'';
 const labels={guest_trial:'访客体验积分',registration_bonus:'注册赠送积分',consume:'功能消耗',refund:'失败退回',purchase:'月度会员',expire:'会员积分到期',membership_expiry:'会员积分到期',redeem:'兑换码赠送'};
 document.getElementById('credit-history').innerHTML=(account.transactions||[]).length?(account.transactions||[]).map(item=>`<div class="credit-row"><span>${escapeHtml(labels[item.feature]||labels[item.type]||'积分变动')}</span><span style="color:${item.amount>=0?'#65c18c':'#e0746a'}">${item.amount>0?'+':''}${item.amount}</span></div>`).join(''):'<p style="color:var(--text-muted);font-size:12px">暂无积分记录</p>';
}
async function openAccountPanel(){document.getElementById('account-overlay').classList.add('open');await loadAccountSummary(true);}
function closeAccountPanel(){document.getElementById('account-overlay').classList.remove('open');togglePasswordForm(false);}
async function toggleCreditProducts(){
 const wrap=document.getElementById('credit-products-wrap');wrap.classList.toggle('hidden');if(wrap.classList.contains('hidden'))return;
 try{const response=await apiFetch(API_BASE+'/billing/products');const data=await response.json();if(!response.ok||!data.success)throw new Error(data.error||'套餐加载失败');
  document.getElementById('credit-products').innerHTML=data.data.products.map(product=>`<button class="credit-product" onclick="purchaseCredits('${product.id}')"><strong>${escapeHtml(product.name)} · ${product.credits}积分</strong><span>¥${product.price_cents/100}</span></button>`).join('');
  document.getElementById('credit-products').insertAdjacentHTML('beforeend','<button type="button" onclick="PixelMangoPayments.orders()">查看购买订单</button>');
  document.getElementById('payment-note').textContent=currentAccount?.user?.isGuest?'请先注册正式账户。':`每笔积分到账后独立有效30天，到期清零，不自动续费。${data.data.paymentEnabled?'使用支付宝付款。':'在线支付暂未开放。'}`;
 }catch(error){document.getElementById('payment-note').textContent=error.message;}
}
async function purchaseCredits(productId){
 if(currentAccount?.user?.isGuest){showRegistrationFromGuest();return;}
 await window.PixelMangoPayments.start(productId);
}
window.addEventListener('pixelmango-payment-updated',()=>loadAccountSummary(true).catch(()=>{}));
function togglePasswordForm(show){const form=document.getElementById('password-form');form.classList.toggle('hidden',!show);document.getElementById('password-status').textContent='';if(show)document.getElementById('current-password').focus();}
async function changePassword(){
 const oldPassword=document.getElementById('current-password').value,newPassword=document.getElementById('new-password').value,confirmPassword=document.getElementById('confirm-password').value,status=document.getElementById('password-status');
 if(newPassword!==confirmPassword){status.style.color='#e0746a';status.textContent='两次输入的新密码不一致';return;}
 try{await authRequest('/auth/change-password',{oldPassword,newPassword});status.style.color='#65c18c';status.textContent='密码修改成功';['current-password','new-password','confirm-password'].forEach(id=>document.getElementById(id).value='');setTimeout(()=>togglePasswordForm(false),1000);}catch(error){status.style.color='#e0746a';status.textContent=error.message;}
}
function toggleMobileSidebar(){document.querySelector('.sidebar')?.classList.toggle('mobile-open');document.getElementById('mobile-sidebar-backdrop')?.classList.toggle('open');}
function closeMobileSidebar(){document.querySelector('.sidebar')?.classList.remove('mobile-open');document.getElementById('mobile-sidebar-backdrop')?.classList.remove('open');}
async function redeemCredits(){
 const input=document.getElementById('redemption-code'),button=document.getElementById('redeem-code-btn'),status=document.getElementById('redeem-status');
 const code=input?.value.trim();
 if(!code){status.className='redeem-status error';status.textContent='请先输入兑换码';input?.focus();return;}
 const original=button.textContent;button.disabled=true;button.textContent='兑换中…';status.className='redeem-status';status.textContent='正在验证兑换码，请稍候';
 try{
  const response=await apiFetch(API_BASE+'/billing/redeem',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});
  const data=await response.json();
  if(!response.ok||!data.success)throw new Error(data.error||'兑换失败');
  input.value='';await loadAccountSummary(true);const refreshedStatus=document.getElementById('redeem-status');refreshedStatus.className='redeem-status success';refreshedStatus.textContent=`兑换成功，${data.data.credits} 积分已到账`;
 }catch(error){status.className='redeem-status error';status.textContent=error.message;}
 finally{button.disabled=false;button.textContent=original;}
}
function showRegistrationFromGuest(){closeAccountPanel();document.getElementById('auth-overlay').style.display='flex';showRegistrationForm();document.getElementById('auth-status').style.color='#e0746a';document.getElementById('auth-status').textContent='注册后将保留当前剩余积分和创作记录';}

let creationRecordsCache = [];
let latestCreationsCache = {};
let creationRecordsVisibleCount = 10;
const CREATION_RECORDS_PAGE_SIZE = 10;
function latestCreationSlot(type, options = {}) {
 if(type==='writing')return `writing_${options.articleType||'opinion'}`;
 if(type==='revise')return `revise_${options.style||'humanize'}`;
 if(type==='format')return `format_${options.template||'general'}`;
 if(type==='image')return `image_${options.imageType||'prompt'}`;
 if(type==='poster')return `poster_${options.category==='产品分享'?'product':'activity'}`;
 return type;
}
function getLatestCreation(type, options = {}) {
 const slot=latestCreationSlot(type,options);
 const exact=latestCreationsCache[slot];
 if(exact)return exact;
 const legacy=latestCreationsCache[type];
 if(!legacy)return null;
 return latestCreationSlot(type,legacy.options||{})===slot ? legacy : null;
}
async function saveLatestCreation(type, title, input, options, output) {
 try {
 const slot=latestCreationSlot(type,options);
 const response = await apiFetch(API_BASE + '/creations/latest', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ type, slot, title, input, options, output }) });
 const data=await response.json().catch(()=>null);
 if(response.ok&&data?.success)latestCreationsCache[slot]=data.data;
 if (!response.ok) console.warn('自动保存最新结果失败:', data?.error || response.statusText);
 } catch (error) { console.warn('自动保存最新结果失败:', error); }
}
async function loadLatestCreations() {
 try {
 const response = await apiFetch(API_BASE + '/creations/latest', { cache:'no-store' });
 const data = await response.json();
 if (!response.ok || !data.success) throw new Error(data.error || '加载失败');
 latestCreationsCache=data.data?.latest || {};
 await restoreLatestCreations(data.data?.latest || {});
 } catch (error) { console.warn('恢复上一次生成结果失败:', error); }
}
function setCheckedValue(name, value) {
 if (!value) return;
 const option = document.querySelector(`input[name="${name}"][value="${CSS.escape(String(value))}"]`);
 if (option) option.checked = true;
}
function restorePosterCanvas(record) {
 const source = record?.output?.imageData || record?.output?.imageUrl;
 const canvas = document.getElementById('poster-canvas');
 currentPosterPlan = record?.output?.plan || null;
 if(currentPosterPlan){
  syncPosterOptions(currentPosterPlan);
  const values={
   'poster-plan-title':currentPosterPlan.title||'',
   'poster-plan-subtitle':currentPosterPlan.subtitle||'',
   'poster-plan-selling-points':(currentPosterPlan.sellingPoints||[]).join('\n'),
   'poster-plan-details':(currentPosterPlan.details||[]).join('\n'),
   'poster-plan-background':currentPosterPlan.backgroundPrompt||''
  };
  Object.entries(values).forEach(([id,value])=>{const element=document.getElementById(id);if(element)element.value=value;});
  document.getElementById('poster-plan')?.classList.remove('hidden');
 }
 if (!source || !canvas) return;
 const img = new Image();
 img.onload = () => { canvas.width=img.naturalWidth; canvas.height=img.naturalHeight; canvas.getContext('2d')?.drawImage(img,0,0); };
 img.src = source;
 document.getElementById('poster-result')?.classList.remove('hidden');
}

function restoreSavedImagePrompt(prompt) {
 const value=String(prompt||'').trim();
 if(!value)return;
 selectedPromptText=value;
 const selection=document.getElementById('prompt-selection');
 const options=document.getElementById('prompt-options');
 if(!selection||!options)return;
 const item=document.createElement('div');
 item.className='style-option prompt-option';
 item.style.cssText='padding:10px;margin:5px 0;border:1px solid var(--gold);border-radius:6px;cursor:pointer;background:var(--bg-input);color:var(--text-primary);';
 item.innerHTML=`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0"><input type="radio" name="generated-image-prompt" value="0" checked style="width:auto"><strong>上次使用的提示词</strong></label><button type="button" class="btn btn-sm btn-ghost prompt-edit-btn" style="padding:4px 9px">编辑</button></div><textarea class="generated-prompt-editor" rows="5" readonly style="width:100%;resize:vertical;background:transparent;border:0;box-shadow:none;outline:none;border-radius:0;padding:9px;color:var(--text-primary);caret-color:transparent">${escapeHtml(value)}</textarea>`;
 const editor=item.querySelector('.generated-prompt-editor');
 const editButton=item.querySelector('.prompt-edit-btn');
 item.addEventListener('click',()=>{const radio=item.querySelector('input');if(radio)radio.checked=true;selectedPromptText=editor?.value.trim()||'';});
 editButton?.addEventListener('click',event=>{
  event.stopPropagation();
  const editing=editor?.hasAttribute('readonly');
  if(editing){editor.removeAttribute('readonly');editor.style.caretColor='auto';editor.focus();editButton.textContent='完成';}
  else{editor.setAttribute('readonly','');editor.style.caretColor='transparent';selectedPromptText=editor.value.trim();editButton.textContent='编辑';}
 });
 editor?.addEventListener('input',()=>{selectedPromptText=editor.value.trim();});
 options.innerHTML='';
 options.appendChild(item);
 selection.style.display='block';
}
async function restoreLatestCreations(latest) {
 const legacyTrending=latest.trending;
 const trendingSearch=latest.trending_search || (legacyTrending?.options?.mode !== 'insight' ? legacyTrending : null);
 const trendingInsight=latest.trending_insight || (legacyTrending?.options?.mode === 'insight' ? legacyTrending : null);
 const trendingReport=latest.trending_report;
 if (trendingSearch) restoreTrendingSearchRecord(trendingSearch, false);
 if (trendingInsight) restoreTrendingInsightRecord(trendingInsight, false);
 if (trendingReport) currentTrendingReport=trendingReport.output?.content||'';
 const newestTrending=[trendingSearch,trendingInsight].filter(Boolean).sort((a,b)=>new Date(b.updatedAt||0)-new Date(a.updatedAt||0))[0];
 if (newestTrending) setTrendingMode(newestTrending.options?.mode === 'insight' ? 'insight' : 'search');
 restoreCurrentWritingResult();
 restoreCurrentReviseResult();
 restoreCurrentFormatResult();
 await restoreCurrentImageResult();
}

function restoreCurrentWritingResult() {
 const articleType=document.getElementById('article-type')?.value||'opinion';
 const record=getLatestCreation('writing',{articleType});
 document.getElementById('article-result')?.classList.add('hidden');
 const khazixResult=document.getElementById('khazix-result');
 if(khazixResult)khazixResult.style.display='none';
 if(!record)return;
 if(articleType==='opinion_khazix'){
  const article=document.getElementById('khazix-article');
  if(article)article.innerHTML=record.output?.html||'';
  if(khazixResult)khazixResult.style.display='block';
 }else{
  const content=document.getElementById('article-content');
  if(articleType==='title_gen'){
   const input=document.getElementById('title-content');if(input)input.value=record.input?.content||record.input?.topic||'';
   renderGeneratedTitles(record.output?.titles||[]);
  }else if(content)content.innerHTML=record.output?.html||'';
  document.getElementById('article-result')?.classList.remove('hidden');
 }
}
function restoreCurrentReviseResult() {
 const style=document.getElementById('revise-style')?.value||'humanize';
 const record=getLatestCreation('revise',{style});
 const result=document.getElementById('revise-result');
 if(!record){result?.classList.add('hidden');return;}
 const input=document.getElementById('revise-input');
 if(input)input.value=record.input?.content||'';
 document.getElementById('revise-output').innerHTML=record.output?.content||'';
 result?.classList.remove('hidden');
}
function restoreCurrentFormatResult() {
 const record=['general','outdoor'].map(template=>getLatestCreation('format',{template})).filter(Boolean)
  .sort((a,b)=>Date.parse(b.updatedAt||0)-Date.parse(a.updatedAt||0))[0];
 const result=document.getElementById('format-result');
 if(!record){result?.classList.add('hidden');currentFormatHtml='';currentFormatBaseHtml='';formatArticleImages={opening:null,ending:null};return;}
 const input=document.getElementById('format-input');
 if(input && !input.value)input.value=record.input?.text||'';
 currentFormatSelection={template:record.options?.template||'general',theme:record.options?.theme||record.options?.style||'business'};
 studioFormatPicker.restore(currentFormatSelection.theme);
 formatArticleImages={opening:record.options?.articleImages?.opening||null,ending:record.options?.articleImages?.ending||null};
 Object.assign(formatArticleImages,record.options?.articleImages||{});
 currentFormatBaseHtml=record.output?.baseHtml||record.output?.html||'';
 currentFormatHtml=record.output?.html||'';
 document.getElementById('format-output').textContent=currentFormatHtml;
 result?.classList.remove('hidden');
 renderFormatPreview(currentFormatHtml);
}
async function restoreCurrentImageResult() {
 const type=document.getElementById('image-type')?.value||'prompt';
 document.getElementById('image-result').style.display='none';
 document.getElementById('poster-result')?.classList.add('hidden');
 if(type==='poster'){
  const category=document.getElementById('poster-category')?.value||'活动宣传';
  const record=getLatestCreation('poster',{category});
  ['poster-product','poster-logo','poster-qr'].forEach(id=>{const input=document.getElementById(id);if(input)input.value='';});
  if(record){
   const topic=document.getElementById('poster-topic');if(topic)topic.value=record.input?.topic||'';
   const copy=document.getElementById('poster-copy');if(copy)copy.value=record.input?.copy||'';
   const style=document.getElementById('poster-style');if(style&&record.options?.style)style.value=record.options.style;
   const ratio=document.getElementById('poster-ratio');if(ratio&&record.options?.ratio)ratio.value=record.options.ratio;
   restorePosterCanvas(record);
  }
  return;
 }
 const record=getLatestCreation('image',{imageType:type});
 if(!record)return;
 if(type==='prompt'){
  const prompt=document.getElementById('image-prompt');if(prompt)prompt.value=record.input?.prompt||'';
 }else{
  const article=document.getElementById('image-article');if(article)article.value=record.input?.article||'';
  const style=document.getElementById('image-style');if(style&&record.options?.styleId)style.value=record.options.styleId;
  restoreSavedImagePrompt(record.input?.prompt);
 }
 currentImageUrl=record.output?.imageUrl||'';
 const img=document.getElementById('generated-image');if(img)img.src=currentImageUrl;
 if(currentImageUrl)document.getElementById('image-result').style.display='block';
}
async function favoriteLatestCreation(type) {
 try {
 let options={};
 if(type==='writing')options.articleType=document.getElementById('article-type')?.value||'opinion';
 if(type==='revise')options.style=document.getElementById('revise-style')?.value||'humanize';
 if(type==='format')options.template=currentFormatSelection.template;
 if(type==='image')options.imageType=document.getElementById('image-type')?.value||'prompt';
 if(type==='poster')options.category=document.getElementById('poster-category')?.value||'活动宣传';
 const response = await apiFetch(API_BASE + '/creations/favorite', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ type,slot:latestCreationSlot(type,options) }) });
 const data = await response.json();
 if (!response.ok || !data.success) throw new Error(data.error || '收藏失败');
 alert('已添加到创作记录');
 } catch (error) { alert('收藏失败：' + error.message); }
}
function creationTypeName(type) { return ({ writing:'AI写作', trending:'热点追踪', trending_search:'关键词搜索', trending_insight:'AI热点洞察', trending_report:'热点摘要报告', revise:'风格改写', format:'排版助手', image:'AI生图', poster:'AI海报' })[type] || type; }
async function loadCreationRecords() {
 const container = document.getElementById('creation-records');
 if (!container) return;
 container.innerHTML = '<div class="loading">正在加载创作记录</div>';
 try {
 const response = await apiFetch(API_BASE + '/creations', { cache:'no-store' });
 const data = await response.json();
 if (!response.ok || !data.success) throw new Error(data.error || '加载失败');
 creationRecordsCache = data.data.records || [];
 creationRecordsVisibleCount = CREATION_RECORDS_PAGE_SIZE;
 renderCreationRecords();
 } catch (error) { container.innerHTML = `<div class="message message-error">加载失败：${escapeHtml(error.message)}</div>`; }
}
function creationRecordSearchText(record) {
 const output=record.output || {};
 return [record.title,creationTypeName(record.type),record.input?.topic,record.input?.text,record.input?.content,record.input?.reference,output.content,output.html]
  .filter(Boolean).join(' ').replace(/<[^>]*>/g,' ').toLowerCase();
}
function getFilteredCreationRecords() {
 const query=document.getElementById('creation-search')?.value.trim().toLowerCase() || '';
 return query ? creationRecordsCache.filter(record=>creationRecordSearchText(record).includes(query)) : creationRecordsCache;
}
function renderCreationRecords() {
 const container=document.getElementById('creation-records');
 const loadMore=document.getElementById('creation-load-more');
 const pageInfo=document.getElementById('creation-page-info');
 if(!container)return;
 const filtered=getFilteredCreationRecords();
 const visible=filtered.slice(0,creationRecordsVisibleCount);
 if(!filtered.length){
  container.innerHTML=`<div class="message">${creationRecordsCache.length?'没有匹配的创作记录':'暂无收藏记录'}</div>`;
  if(loadMore)loadMore.style.display='none';
  return;
 }
 container.innerHTML = visible.map(record => `<article class="creation-card">
 <div class="creation-card-head"><div><h3>${escapeHtml(record.title || '未命名记录')}</h3><div class="creation-card-meta">${escapeHtml(creationTypeName(record.type))} · ${escapeHtml(new Date(record.createdAt).toLocaleString('zh-CN'))}</div></div><span class="tag">${escapeHtml(creationTypeName(record.type))}</span></div>
 <div class="creation-card-actions"><button class="btn btn-sm btn-primary" onclick="restoreCreationRecord('${record.id}')">打开</button><button class="btn btn-sm btn-ghost" onclick="deleteCreationRecord('${record.id}')">删除</button></div>
 </article>`).join('');
 const hasMore=visible.length<filtered.length;
 if(loadMore)loadMore.style.display=hasMore?'block':'none';
 if(pageInfo)pageInfo.textContent=`已显示 ${visible.length} / ${filtered.length} 条`;
}
function searchCreationRecords() {
 creationRecordsVisibleCount=CREATION_RECORDS_PAGE_SIZE;
 renderCreationRecords();
}
function loadMoreCreationRecords() {
 creationRecordsVisibleCount+=CREATION_RECORDS_PAGE_SIZE;
 renderCreationRecords();
}
function openPanel(tab) { document.querySelector(`.nav-item[data-tab="${tab}"]`)?.click(); }
function restoreCreationRecord(id) {
 const record = creationRecordsCache.find(item => item.id === id);
 if (!record) return;
 if (record.type === 'writing') {
 openPanel('write');
 document.getElementById('article-topic').value = record.input?.topic || '';
 document.getElementById('article-reference').value = record.input?.reference || '';
 document.getElementById('article-type').value = record.options?.articleType || 'opinion'; toggleArticleType();
 if (record.options?.articleType === 'event') {
 document.getElementById('event-location').value = record.input?.location || '';
 document.getElementById('event-price').value = record.input?.price || '';
 document.getElementById('event-target').value = record.input?.target || '';
 if (Array.isArray(record.input?.schedule)) renderScheduleItems(record.input.schedule);
 if (Array.isArray(record.input?.highlights)) renderEventHighlights(record.input.highlights);
 }
 document.getElementById('article-content').innerHTML = record.output?.html || '';
 document.getElementById('article-result').classList.remove('hidden');
 } else if (['trending','trending_search','trending_insight'].includes(record.type)) {
 openPanel('trending');
 const mode=record.type==='trending_insight'||record.options?.mode==='insight'?'insight':'search';
 if(mode==='insight')restoreTrendingInsightRecord(record,false);else restoreTrendingSearchRecord(record,false);
 setTrendingMode(mode);
 } else if (record.type === 'revise') {
 openPanel('revise'); document.getElementById('revise-input').value = record.input?.content || ''; document.getElementById('revise-style').value = record.options?.style || 'humanize'; toggleReviseStyle(); document.getElementById('revise-output').innerHTML = record.output?.content || ''; document.getElementById('revise-result').classList.remove('hidden');
 } else if (record.type === 'format') {
 openPanel('format');
 currentFormatSelection={template:record.options?.template||'general',theme:record.options?.theme||record.options?.style||'business'};
 studioFormatPicker.restore(currentFormatSelection.theme);
 currentFormatBaseHtml=record.output?.baseHtml||record.output?.html||'';
 formatArticleImages=record.output?.baseHtml?{...record.options?.articleImages}:{};
 document.getElementById('format-input').value = record.input?.text || ''; currentFormatHtml = record.output?.html || ''; document.getElementById('format-output').textContent = currentFormatHtml; document.getElementById('format-result').classList.remove('hidden'); renderFormatPreview(currentFormatHtml);
 } else if (record.type === 'image' || record.type === 'poster') {
 openPanel('image'); currentImageUrl = record.output?.imageUrl || ''; const img=document.getElementById('generated-image'); if(img) img.src=currentImageUrl; document.getElementById('image-result').style.display='block';
 }
}
async function deleteCreationRecord(id) {
 if (!confirm('确定删除这条创作记录吗？')) return;
 try { const response=await apiFetch(API_BASE+'/creations/'+encodeURIComponent(id),{method:'DELETE'}); const data=await response.json(); if(!response.ok||!data.success) throw new Error(data.error||'删除失败'); await loadCreationRecords(); } catch(error) { alert('删除失败：'+error.message); }
}

// ============================================================
// ★ 改动 1：移除重复的导航切换事件绑定（已在 HTML 中实现）
// ============================================================
// 原代码中的以下部分已移除：
// - document.querySelectorAll('.tab-btn').forEach(...)
// - document.querySelectorAll('.sidebar .nav-item[data-tab]').forEach(...)
// - window.addEventListener('scroll', debounce(updateNavOnScroll, 100))
// - updateNavOnScroll 函数
// - debounce 函数（如果其他地方有用到则保留，否则移除）

// ============================================================
// ★ 改动 2：移除 window.onload，统一在 DOMContentLoaded 中初始化
// ============================================================
// 原代码：window.onload = function() { toggleArticleType(); };
// 已移除，改为在 DOMContentLoaded 中统一处理

let selectedMaterial = null;
let materialOffset = 0;
let materialTotal = 0;
let materialLoading = false;
const MATERIAL_PAGE_SIZE = 20;
let currentSelectedTitle = null;
let currentEventInfo = null;
let khazixSessionId = null;
let currentTrendingMode = 'search';
let currentTrendingResults = [];
let currentTrendingInsight = null;
let hasTrendingSearchResult = false;
let trendingSelectionMode = false;
let selectedTrendingArticles = new Set();
let currentTrendingReport = '';
let hasTrendingInsightResult = false;

const TEXT_PROVIDER_PRESETS = {
 aliyun: {
  provider: 'aliyun', billingMode: 'pay_as_you_go', apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  modelPlaceholder: '例如 qwen3.5-plus'
 },
 aliyun_token_plan: {
  provider: 'aliyun', billingMode: 'token_plan', apiUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions',
  modelPlaceholder: '例如 qwen3.5-plus'
 },
 volcengine: {
  provider: 'volcengine', billingMode: 'pay_as_you_go', apiUrl: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
  modelPlaceholder: '输入模型或 Endpoint ID'
 },
 volcengine_token_plan: {
  provider: 'volcengine', billingMode: 'token_plan', apiUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions',
  modelPlaceholder: '输入模型或 Endpoint ID'
 },
 custom: { provider: 'custom', billingMode: 'custom', apiUrl: '', modelPlaceholder: '输入模型名称' }
};

const IMAGE_PROVIDER_PRESETS = {
 aliyun: {
  provider: 'aliyun', billingMode: 'pay_as_you_go', apiUrl: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
  modelPlaceholder: '例如 qwen-image-2.0'
 },
 aliyun_token_plan: {
  provider: 'aliyun', billingMode: 'token_plan', apiUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
  modelPlaceholder: '例如 qwen-image-2.0'
 },
 volcengine: {
  provider: 'volcengine', billingMode: 'pay_as_you_go', apiUrl: 'https://ark.cn-beijing.volces.com/api/v3/images/generations',
  modelPlaceholder: '例如 doubao-seedream-5.0-lite'
 },
 volcengine_token_plan: {
  provider: 'volcengine', billingMode: 'token_plan', apiUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3/images/generations',
  modelPlaceholder: '例如 doubao-seedream-5.0-lite'
 },
 custom: { provider: 'custom', billingMode: 'custom', apiUrl: '', modelPlaceholder: '输入模型名称' }
};

function inferTextProvider(apiUrl = '') {
 const value = apiUrl.toLowerCase();
 if (value.includes('aliyuncs.com')) return value.includes('token-plan.') ? 'aliyun_token_plan' : 'aliyun';
 if (value.includes('volces.com')) return value.includes('/api/plan/') ? 'volcengine_token_plan' : 'volcengine';
 return 'custom';
}

function handleTextProviderChange(applyDefault = false) {
 const provider = document.getElementById('text-provider')?.value || 'custom';
 const preset = TEXT_PROVIDER_PRESETS[provider] || TEXT_PROVIDER_PRESETS.custom;
 if (applyDefault) document.getElementById('text-api-url').value = preset.apiUrl || '';
 document.getElementById('text-model-name').placeholder = preset.modelPlaceholder;
 const hint = document.getElementById('text-provider-hint');
 if (hint) {
  hint.textContent = provider === 'custom'
   ? '支持 DeepSeek、MiniMax、Kimi、智谱 GLM 等兼容 Chat Completions 的接口，请填写完整 API URL。'
   : '';
 }
}

function restoreTextProviderControls(provider, billingMode, apiUrl) {
 const resolvedProvider = apiUrl ? inferTextProvider(apiUrl) : (billingMode === 'token_plan' ? `${provider}_token_plan` : provider) || 'custom';
 document.getElementById('text-provider').value = resolvedProvider;
 document.getElementById('text-model-name').placeholder = (TEXT_PROVIDER_PRESETS[resolvedProvider] || TEXT_PROVIDER_PRESETS.custom).modelPlaceholder;
 handleTextProviderChange(false);
}

function inferImageProvider(apiUrl = '') {
 const value = apiUrl.toLowerCase();
 if (value.includes('aliyuncs.com')) return value.includes('token-plan.') ? 'aliyun_token_plan' : 'aliyun';
 if (value.includes('volces.com')) return value.includes('/api/plan/') ? 'volcengine_token_plan' : 'volcengine';
 return 'custom';
}

function handleImageProviderChange(applyDefault = false) {
 const provider = document.getElementById('image-provider')?.value || 'custom';
 const preset = IMAGE_PROVIDER_PRESETS[provider] || IMAGE_PROVIDER_PRESETS.custom;
 const urlInput = document.getElementById('image-api-url');
 const modelInput = document.getElementById('image-model-name');
 if (applyDefault && urlInput) urlInput.value = preset.apiUrl || '';
 if (modelInput) modelInput.placeholder = preset.modelPlaceholder;
}

function restoreImageProviderControls(provider, billingMode, apiUrl) {
 const resolvedProvider = apiUrl ? inferImageProvider(apiUrl) : (billingMode === 'token_plan' ? `${provider}_token_plan` : provider) || 'custom';
 document.getElementById('image-provider').value = resolvedProvider;
 const preset = IMAGE_PROVIDER_PRESETS[resolvedProvider] || IMAGE_PROVIDER_PRESETS.custom;
 document.getElementById('image-model-name').placeholder = preset.modelPlaceholder;
}

// 设置管理（保存到 localStorage + 后端）
const SETTINGS_KEY = 'wechat_assistant_settings';
localStorage.removeItem(SETTINGS_KEY); // 密钥不再保存在浏览器

/**
 * ★ 改动 3：增加 localStorage fallback，优先使用本地缓存
 * 加载设置
 */
async function loadSettings() {
 try {
 const response = await apiFetch(API_BASE + '/settings');
 if (response.status === 401) return;
 const result = await response.json(); const data = result.data || {};
 document.getElementById('text-api-url').value = data.text?.apiUrl || '';
 restoreTextProviderControls(data.text?.provider, data.text?.billingMode, data.text?.apiUrl);
 document.getElementById('text-api-key').value = '';
 document.getElementById('text-api-key').placeholder = data.text?.apiKeyConfigured ? '已配置，留空表示保留' : '输入 API Key';
 document.getElementById('text-model-name').value = data.text?.model || '';
 if(data.text?.usingPlatform)document.getElementById('text-provider-hint').textContent='未配置个人 API，当前使用平台模型服务。';
 document.getElementById('image-api-url').value = data.image?.apiUrl || '';
 restoreImageProviderControls(data.image?.provider, data.image?.billingMode, data.image?.apiUrl);
 document.getElementById('image-api-key').value = '';
 document.getElementById('image-api-key').placeholder = data.image?.apiKeyConfigured ? '已配置，留空表示保留' : '输入 API Key';
 document.getElementById('image-model-name').value = data.image?.model || '';
 if(document.getElementById('image-provider-hint'))document.getElementById('image-provider-hint').textContent=data.image?.usingPlatform?'未配置个人 API，当前使用平台模型服务。':'';
 document.getElementById('wechat-app-id').value = data.wechatAppId || '';
 document.getElementById('wechat-app-secret').placeholder = data.wechatAppSecretConfigured ? '已配置，留空表示保留' : '输入 AppSecret';
 document.getElementById('tavily-api-key').placeholder = data.tavilyApiKeyConfigured ? '已配置，留空表示保留' : '输入 Tavily API Key';
 return;
 } catch (error) { console.error('加载用户配置失败', error); }
 // 先从 localStorage 读取
 const localSettings = getSettings();
 if (localSettings) {
 document.getElementById('text-api-url').value = localSettings.textApiUrl || '';
 document.getElementById('text-api-key').value = localSettings.textApiKey || '';
 document.getElementById('text-model-name').value = localSettings.textModelName || '';
 restoreTextProviderControls(localSettings.textProvider, localSettings.textBillingMode, localSettings.textApiUrl);
 document.getElementById('image-api-url').value = localSettings.imageApiUrl || '';
 document.getElementById('image-api-key').value = localSettings.imageApiKey || '';
 document.getElementById('image-model-name').value = localSettings.imageModelName || '';
 restoreImageProviderControls(localSettings.imageProvider, localSettings.imageBillingMode, localSettings.imageApiUrl);
 }

 try {
 // 并行获取文本和生图配置（从后端）
 const [textRes, imageRes] = await Promise.all([
 apiFetch(API_BASE + '/config/text'),
 apiFetch(API_BASE + '/config/image')
 ]);

 const textData = await textRes.json();
 const imageData = await imageRes.json();

 if (textData.success && textData.data) {
 document.getElementById('text-api-url').value = textData.data.apiUrl || '';
 document.getElementById('text-api-key').value = textData.data.apiKey || '';
 document.getElementById('text-model-name').value = textData.data.model || '';
 restoreTextProviderControls(textData.data.provider, textData.data.billingMode, textData.data.apiUrl);
 }

 if (imageData.success && imageData.data) {
 document.getElementById('image-api-url').value = imageData.data.apiUrl || '';
 document.getElementById('image-api-key').value = imageData.data.apiKey || '';
 document.getElementById('image-model-name').value = imageData.data.model || '';
 restoreImageProviderControls(imageData.data.provider, imageData.data.billingMode, imageData.data.apiUrl);
 }

 console.log('✅ 配置已从后端加载');
 } catch (error) {
 console.log('ℹ️ 后端不可用，使用本地配置', error);
 // 如果后端不可用，localStorage 的数据已经填充了
 }
}

/**
 * 保存所有设置（同时保存到后端和 localStorage）
 */
async function saveAllSettings() {
 const textUrl = document.getElementById('text-api-url').value.trim();
 const textKey = document.getElementById('text-api-key').value.trim();
 const textModel = document.getElementById('text-model-name').value.trim();
 const textSelection = TEXT_PROVIDER_PRESETS[document.getElementById('text-provider').value] || TEXT_PROVIDER_PRESETS.custom;
 const textProvider = textSelection.provider;
 const textBillingMode = textSelection.billingMode;

 const imageUrl = document.getElementById('image-api-url').value.trim();
 const imageKey = document.getElementById('image-api-key').value.trim();
 const imageModel = document.getElementById('image-model-name').value.trim();
 const imageSelection = IMAGE_PROVIDER_PRESETS[document.getElementById('image-provider').value] || IMAGE_PROVIDER_PRESETS.custom;
 const imageProvider = imageSelection.provider;
 const imageBillingMode = imageSelection.billingMode;

 const wechatAppId = document.getElementById('wechat-app-id').value.trim();
 const wechatAppSecret = document.getElementById('wechat-app-secret').value.trim();
 const tavilyApiKey = document.getElementById('tavily-api-key').value.trim();
 try {
  const response = await apiFetch(API_BASE + '/settings', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ text:{provider:textProvider,billingMode:textBillingMode,apiUrl:textUrl,apiKey:textKey,model:textModel}, image:{provider:imageProvider,billingMode:imageBillingMode,apiUrl:imageUrl,apiKey:imageKey,model:imageModel}, wechatAppId, wechatAppSecret, tavilyApiKey }) });
  const data = await response.json(); if (!response.ok || !data.success) throw new Error(data.error || '保存失败');
  showSettingsStatus('配置已按当前用户加密保存', 'success'); await loadSettings(); return;
 } catch (error) { showSettingsStatus(error.message, 'warning'); return; }

 // ★ 改动 4：先保存到 localStorage
 const settings = {
 textApiUrl: textUrl,
 textApiKey: textKey,
 textModelName: textModel,
 textProvider,
 textBillingMode,
 imageApiUrl: imageUrl,
 imageApiKey: imageKey,
 imageModelName: imageModel,
 imageProvider,
 imageBillingMode
 };
 localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

 try {
 // 保存文本配置到后端
 const textRes = await apiFetch(API_BASE + '/config/text', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ apiUrl: textUrl, apiKey: textKey, model: textModel })
 });
 const textData = await textRes.json();

 if (!textData.success) {
 throw new Error('文本配置保存失败: ' + textData.error);
 }

 // 保存生图配置到后端
 const imageRes = await apiFetch(API_BASE + '/config/image', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ apiUrl: imageUrl, apiKey: imageKey, model: imageModel })
 });
 const imageData = await imageRes.json();

 if (!imageData.success) {
 throw new Error('生图配置保存失败: ' + imageData.error);
 }

 showSettingsStatus('✅ 配置保存成功！(已同步到后端)', 'success');
 console.log('✅ 配置已保存到后端和本地');

 } catch (error) {
 console.error('❌ 保存到后端失败:', error);
 // 即使后端保存失败，localStorage 已经保存了
 showSettingsStatus('⚠️ 已保存到本地，但同步到后端失败: ' + error.message, 'warning');
 }
}

/**
 * 获取设置（从 localStorage）
 */
function getSettings() {
 try {
 const saved = localStorage.getItem(SETTINGS_KEY);
 if (saved) {
 return JSON.parse(saved);
 }
 } catch (error) {
 console.error('❌ 读取设置失败:', error);
 }
 return null;
}

/**
 * 获取文本模型配置
 */
function getTextModelConfig() {
 const settings = getSettings();
 if (settings) {
 return {
 apiUrl: settings.textApiUrl || 'https://api.minimax.chat/v1',
 apiKey: settings.textApiKey || '',
 model: settings.textModelName || 'MiniMax-M4'
 };
 }
 return {
 apiUrl: 'https://api.minimax.chat/v1',
 apiKey: '',
 model: 'MiniMax-M4'
 };
}

/**
 * 获取生图模型配置
 */
function getImageModelConfig() {
 const settings = getSettings();
 if (settings) {
 return {
 apiUrl: settings.imageApiUrl || 'https://ark.cn-beijing.volces.com/api/plan/v3',
 apiKey: settings.imageApiKey || '',
 model: settings.imageModelName || 'doubao-seedream-5.0-lite'
 };
 }
 return {
 apiUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3',
 apiKey: '',
 model: 'doubao-seedream-5.0-lite'
 };
}

/**
 * 切换密码显示/隐藏
 */
function togglePassword(inputId, btn) {
 const input = document.getElementById(inputId);
 if (input.type === 'password') {
 input.type = 'text';
 btn.textContent = '隐藏';
 } else {
 input.type = 'password';
 btn.textContent = '显示';
 }
}

/**
 * 显示设置状态消息
 */
function showSettingsStatus(message, type = 'info') {
 const statusEl = document.getElementById('settings-status');
 if (!statusEl) return;
 statusEl.textContent = message;
 statusEl.style.display = 'block';

 const colors = {
 success: '#d4edda',
 error: '#f8d7da',
 warning: '#fff3cd',
 info: '#d1ecf1'
 };
 const textColors = {
 success: '#155724',
 error: '#721c24',
 warning: '#856404',
 info: '#0c5460'
 };

 statusEl.style.background = colors[type] || colors.info;
 statusEl.style.color = textColors[type] || textColors.info;
 statusEl.style.border = '1px solid ' + (colors[type] || colors.info);

 clearTimeout(window.statusTimer);
 window.statusTimer = setTimeout(() => {
 statusEl.style.display = 'none';
 }, 3000);
}

/**
 * 测试文本模型连接
 */
async function testTextAPI() {
 const apiUrl = document.getElementById('text-api-url').value.trim();
 const apiKey = document.getElementById('text-api-key').value.trim();
 const model = document.getElementById('text-model-name').value.trim();

 if (!apiUrl || !apiKey || !model) {
 showSettingsStatus('⚠️ 请填写完整的文本模型配置', 'warning');
 return;
 }

 showSettingsStatus('🔄 测试中...', 'info');

 try {
 const response = await apiFetch(API_BASE + '/test/text', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ apiUrl, apiKey, model })
 });

 const data = await response.json();

 if (data.success) {
 showSettingsStatus('✅ 文本模型连接成功！', 'success');
 } else {
 showSettingsStatus('❌ 连接失败: ' + data.error, 'error');
 }
 } catch (error) {
 showSettingsStatus('❌ 连接失败: ' + error.message, 'error');
 }
}

/**
 * 测试生图模型连接
 */
async function testImageAPI() {
 const apiUrl = document.getElementById('image-api-url').value.trim();
 const apiKey = document.getElementById('image-api-key').value.trim();
 const model = document.getElementById('image-model-name').value.trim();

 if (!apiUrl || !apiKey || !model) {
 showSettingsStatus('⚠️ 请填写完整的生图模型配置', 'warning');
 return;
 }

 showSettingsStatus('🔄 测试中...', 'info');

 try {
 const response = await apiFetch(API_BASE + '/test/image', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ apiUrl, apiKey, model })
 });

 const data = await response.json();

 if (data.success) {
 showSettingsStatus('✅ 生图模型连接成功！', 'success');
 } else {
 showSettingsStatus('❌ 连接失败: ' + data.error, 'error');
 }
 } catch (error) {
 showSettingsStatus('❌ 连接失败: ' + error.message, 'error');
 }
}

// 切换文章类型
function toggleArticleType() {
 const type = document.getElementById('article-type').value;
 const eventFields = document.getElementById('event-fields');
 const khazixPanel = document.getElementById('khazix-panel');
 const generateBtn = document.getElementById('generate-btn');
 const topicGroup = document.getElementById('article-topic-group');
 const referenceGroup = document.getElementById('article-reference-group');
 const articleResult = document.getElementById('article-result');
 const titleSelection = document.getElementById('title-selection');
 const topicLabel = document.getElementById('article-topic-label');
 const topicInput = document.getElementById('article-topic');
 const titleContentGroup = document.getElementById('title-content-group');
 if(titleContentGroup)titleContentGroup.classList.toggle('hidden',type!=='title_gen');
 const articleActions=document.querySelector('#article-result .result-header > div');
 if(articleActions)articleActions.style.display=type==='title_gen'?'none':'flex';

 if (topicLabel) topicLabel.textContent = type === 'topic_gen' ? '选题方向' : '文章主题';
 if (topicInput) topicInput.placeholder = type === 'topic_gen'
 ? '例如：面向职场人的 AI 效率工具，可补充受众、目标和已有素材'
 : '例如：AI 技术发展趋势';

 if (type === 'event') {
 if (topicGroup) topicGroup.style.display = 'block';
 if (eventFields) eventFields.style.display = 'block';
 if (khazixPanel) khazixPanel.style.display = 'none';
 if (generateBtn) generateBtn.style.display = 'none';
 } else if (type === 'title_gen') {
 if(topicGroup)topicGroup.style.display='none';
 if(referenceGroup)referenceGroup.style.display='none';
 if(eventFields)eventFields.style.display='none';
 if(khazixPanel)khazixPanel.style.display='none';
 if(generateBtn)generateBtn.style.display='inline-block';
 } else if (type === 'opinion_khazix') {
 if (topicGroup) topicGroup.style.display = 'none';
 if (referenceGroup) referenceGroup.style.display = 'none';
 if (eventFields) eventFields.style.display = 'none';
 if (khazixPanel) khazixPanel.style.display = 'block';
 if (generateBtn) generateBtn.style.display = 'none';
 if (articleResult) articleResult.classList.add('hidden');
 if (titleSelection) titleSelection.classList.add('hidden');
 } else {
 if (topicGroup) topicGroup.style.display = 'block';
 if (referenceGroup) referenceGroup.style.display = 'block';
 if (eventFields) eventFields.style.display = 'none';
 if (khazixPanel) khazixPanel.style.display = 'none';
 if (generateBtn) generateBtn.style.display = 'inline-block';
 }
 if (generateBtn && type !== 'opinion_khazix') {
 generateBtn.disabled = false;
 generateBtn.textContent = type === 'topic_gen' ? '生成选题' : (type === 'title_gen' ? '生成标题' : (type === 'event' ? '生成活动亮点' : '生成文章'));
 }
 if (type === 'event' && referenceGroup) referenceGroup.style.display = 'block';
 restoreCurrentWritingResult();
}

// ★ 改动 5：移除 window.onload，改为在 DOMContentLoaded 中统一初始化
// 原代码：window.onload = function() { toggleArticleType(); };
// 已移除

// 切换活动发布字段显示（兼容旧代码）
function toggleEventFields() {
 document.getElementById('article-type').value = 'event';
 toggleArticleType();
}

// ==================== 卡兹克写作助手 ====================

function updateKhazixProgress(progress, status, detail = '', active = true) {
 const card=document.getElementById('khazix-progress');
 const statusEl=document.getElementById('khazix-progress-status');
 const valueEl=document.getElementById('khazix-progress-value');
 const bar=document.getElementById('khazix-progress-bar');
 const detailEl=document.getElementById('khazix-progress-detail');
 if(!card)return;
 const value=Math.min(100,Math.max(0,Number(progress)||0));
 card.style.display='block';
 if(statusEl){statusEl.textContent=status;statusEl.classList.toggle('loading',active);}
 if(valueEl)valueEl.textContent=`${value}%`;
 if(bar)bar.style.width=`${value}%`;
 if(detailEl)detailEl.textContent=detail || '根据真实写作阶段更新';
}

async function khazixStart() {
 const topic = document.getElementById('khazix-topic').value.trim();
 if (!topic) {
 alert('请输入写作主题或素材');
 return;
 }

 document.getElementById('khazix-step1').style.display = 'none';
 document.getElementById('khazix-chat').style.display = 'block';

 const messagesEl = document.getElementById('khazix-messages');
 messagesEl.innerHTML = '';
 updateKhazixProgress(20,'AI正在分析素材','判断主题和素材是否足够');

 try {
 const response = await apiFetch(API_BASE + '/khazix/start', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ topic })
 });

 const data = await response.json();

 if (data.success) {
 khazixSessionId = data.data.sessionId;

 messagesEl.innerHTML = `
 <div class="khazix-message user">
 <strong>你：</strong>${topic}
 </div>
 `;

 if (data.data.step === 'clarifying') {
 updateKhazixProgress(40,'等待补充信息','请回答下方问题后继续',false);
 addKhazixMessage('', data.data.message);
 } else if (data.data.step === 'writing') {
 updateKhazixProgress(65,'素材整理完成','即将生成完整文章');
 addKhazixMessage('', data.data.message + ' 正在写作中...');
 await khazixFinish();
 }
 } else {
 updateKhazixProgress(0,'处理失败',data.error || '请重新开始',false);
 alert('出错: ' + data.error);
 khazixRestart();
 }
 } catch (err) {
 updateKhazixProgress(0,'处理失败',err.message,false);
 alert('请求失败: ' + err.message);
 khazixRestart();
 }
}

async function khazixContinue() {
 const input = document.getElementById('khazix-user-input');
 const userMsg = input.value.trim();
 if (!userMsg) return;

 const messagesEl = document.getElementById('khazix-messages');
 messagesEl.innerHTML += `
 <div class="khazix-message user">
 <strong>你：</strong>${userMsg}
 </div>
 `;
 messagesEl.scrollTop = messagesEl.scrollHeight;

 input.value = '';
 updateKhazixProgress(50,'AI正在分析补充信息','判断是否可以开始写作');

 try {
 const response = await apiFetch(API_BASE + '/khazix/chat', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ sessionId: khazixSessionId, userReply: userMsg })
 });

 const data = await response.json();

 if (data.success) {
 if (data.data.step === 'clarifying') {
 updateKhazixProgress(50,'等待补充信息','请继续回答下方问题',false);
 addKhazixMessage('', data.data.message);
 } else if (data.data.step === 'writing') {
 updateKhazixProgress(65,'素材整理完成','即将生成完整文章');
 addKhazixMessage('', '好的，信息足够了。正在写作中...');
 await khazixFinish();
 }
 } else {
 updateKhazixProgress(0,'处理失败',data.error || '请重试',false);
 alert('出错: ' + data.error);
 }
 } catch (err) {
 updateKhazixProgress(0,'处理失败',err.message,false);
 alert('请求失败: ' + err.message);
 }
}

function addKhazixMessage(prefix, text) {
 const messagesEl = document.getElementById('khazix-messages');
 messagesEl.innerHTML += `
 <div class="khazix-message ai">
 <strong>${prefix === '🦂' ? '' : prefix}</strong>${text}
 </div>
 `;
 messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function khazixFinish() {
 const messagesEl = document.getElementById('khazix-messages');
 updateKhazixProgress(75,'AI正在生成文章','正在组织观点和完整正文');

 try {
 const response = await apiFetch(API_BASE + '/khazix/finish', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ sessionId: khazixSessionId })
 });

 const data = await response.json();

 if (data.success) {
 document.getElementById('khazix-chat').style.display = 'block';
 document.getElementById('khazix-result').style.display = 'block';
 updateKhazixProgress(100,'文章生成完成','可在下方查看、复制或收藏',false);
 document.getElementById('khazix-article').innerHTML = data.data.article.replace(/\n/g, '<br>');
 await saveLatestCreation('writing', document.getElementById('khazix-topic')?.value.trim() || '观点评论', { topic:document.getElementById('khazix-topic')?.value.trim() || '' }, { articleType:'opinion_khazix' }, { html:data.data.article.replace(/\n/g, '<br>') });
 } else {
 updateKhazixProgress(0,'生成失败',data.error || '请重试',false);
 alert('写作失败: ' + data.error);
 }
 } catch (err) {
 updateKhazixProgress(0,'生成失败',err.message,false);
 alert('请求失败: ' + err.message);
 }
}

async function khazixReview() {
 const resultEl = document.getElementById('khazix-review-result');
 const button=document.getElementById('khazix-review-btn');
 resultEl.style.display = 'block';
 resultEl.innerHTML = '<div class="khazix-review-loading"><span>AI正在质检</span><div class="khazix-loader"><span class="khazix-loader-dot"></span><span class="khazix-loader-dot"></span><span class="khazix-loader-dot"></span></div></div>';
 if(button)button.disabled=true;

 try {
 const response = await apiFetch(API_BASE + '/khazix/review', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ sessionId: khazixSessionId })
 });

 const data = await response.json();

 if (data.success) {
 resultEl.innerHTML = renderKhazixReview(data.data.review);
 } else {
 resultEl.innerHTML = '质检失败: ' + data.error;
 }
 } catch (err) {
 resultEl.innerHTML = '请求失败: ' + err.message;
 } finally {
 if(button)button.disabled=false;
 }
}

function copyKhazixArticle() {
 const article = document.getElementById('khazix-article').innerText;
 navigator.clipboard.writeText(article).then(() => {
 alert('已复制到剪贴板');
 });
}

function khazixRestart() {
 khazixSessionId = null;
 document.getElementById('khazix-step1').style.display = 'block';
 document.getElementById('khazix-chat').style.display = 'none';
 document.getElementById('khazix-result').style.display = 'none';
 document.getElementById('khazix-topic').value = '';
 document.getElementById('khazix-user-input').value = '';
 document.getElementById('khazix-messages').innerHTML = '';
 document.getElementById('khazix-review-result').style.display = 'none';
 document.getElementById('khazix-progress').style.display = 'none';
}

function renderKhazixReview(review) {
 const lines=String(review||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const html=['<h4 class="khazix-review-title">质检报告</h4>'];
 lines.forEach(line=>{
  if(line==='质检报告')return;
  const safe=escapeHtml(line.replace(/^[-•]\s*/,''));
  if(/^L[1-4]\b/i.test(line)){
   const state=/不通过/.test(line)?'fail':(/通过/.test(line)?'pass':'');
   html.push(`<h5 class="khazix-review-section ${state}">${safe}</h5>`);
  }else if(/^修复建议[：:]/.test(line)){
   html.push(`<div class="khazix-review-advice"><strong>修复建议</strong><br>${escapeHtml(line.replace(/^修复建议[：:]\s*/,''))}</div>`);
  }else{
   html.push(`<div class="khazix-review-line">${safe}</div>`);
  }
 });
 return html.join('');
}

// ★ 改动 6：移除重复的导航切换事件（已在 HTML 中实现）

// ==================== 素材库 ====================

// 加载素材库
async function loadMaterials(force = false, append = false) {
 const container = document.getElementById('material-list');
 if (!container) return;
 if (materialLoading) return;
 materialLoading = true;
 const loadMoreButton = document.getElementById('material-load-more-btn');
 if (loadMoreButton) { loadMoreButton.disabled = true; loadMoreButton.textContent = '加载中…'; }

 if (!append) {
  materialOffset = 0;
  materialTotal = 0;
  container.innerHTML = '<div class="loading">加载素材库...</div>';
 }

 try {
 const params = new URLSearchParams({ offset:String(materialOffset), count:String(MATERIAL_PAGE_SIZE) });
 if (force) params.set('t', String(Date.now()));
 const response = await apiFetch(API_BASE + '/wechat/materials?' + params.toString(), { cache: 'no-store' });
 if (!response.ok) {
 if (!append) container.innerHTML = '<div class="message message-error">加载失败：服务器错误 ' + response.status + '</div>';
 return;
 }
 const data = await response.json();

 if (data.success && data.data.images && data.data.images.length > 0) {
 let html = '';
 data.data.images.forEach(img => {
 const proxyUrl = API_BASE + '/wechat/material/' + encodeURIComponent(img.media_id);
 html += '<div class="material-item" data-id="' + escapeHtml(img.media_id) + '" data-url="' + proxyUrl + '" onclick="selectMaterial(this)">' +
 '<img src="' + proxyUrl + '" alt="' + escapeHtml(img.name) + '" loading="lazy">' +
 '<span>' + escapeHtml(img.name) + '</span></div>';
 });
 if (append) container.insertAdjacentHTML('beforeend', html);
 else container.innerHTML = html;
 materialOffset += data.data.images.length;
 materialTotal = Number(data.data.total_count) || materialOffset;
 } else {
 if (!append) container.innerHTML = '<div class="message">素材库为空，请先在公众号后台上传图片</div>';
 materialTotal = Number(data.data?.total_count) || materialOffset;
 }
 } catch (err) {
 if (!append) container.innerHTML = '<div class="message message-error">加载失败：' + err.message + '</div>';
 } finally {
 materialLoading = false;
 const wrap = document.getElementById('material-load-more-wrap');
 const pageInfo = document.getElementById('material-page-info');
 const hasMore = materialOffset < materialTotal;
 if (wrap) wrap.style.display = materialTotal > 0 ? 'block' : 'none';
 if (loadMoreButton) { loadMoreButton.disabled = !hasMore; loadMoreButton.textContent = hasMore ? '加载更多' : '已加载全部'; }
 if (pageInfo) pageInfo.textContent = materialTotal > 0 ? `已显示 ${materialOffset} / ${materialTotal} 张` : '';
 }
}

function loadMoreMaterials() {
 return loadMaterials(false, true);
}

// 选择封面图
function selectMaterial(el) {
 selectedMaterial = {
 id: el.getAttribute('data-id'),
 url: el.getAttribute('data-url')
 };

 document.querySelectorAll('.material-item').forEach(item => item.classList.remove('selected'));
 el.classList.add('selected');

 const selectedDiv = document.getElementById('selected-cover');
 selectedDiv.innerHTML = '<img src="' + selectedMaterial.url + '" alt="封面">';
 selectedDiv.style.display = 'block';
}

// 上传本地图片
async function uploadCover(input) {
 const file = input.files[0];
 if (!file) return;

 const resultBox = document.getElementById('publish-result');
 if (resultBox) {
 resultBox.innerHTML = '<div class="loading">上传图片中...</div>';
 resultBox.classList.remove('hidden');
 }

 try {
 const formData = new FormData();
 formData.append('media', file, file.name);

 const response = await apiFetch(API_BASE + '/wechat/upload', {
 method: 'POST',
 body: formData
 });

 if (!response.ok) {
 const errorText = await response.text();
 throw new Error(`上传失败 (${response.status}): ${errorText || '无详细信息'}`);
 }

 const data = await response.json();

 if (data.success) {
 selectedMaterial = {
 id: data.data.media_id,
 url: API_BASE + '/wechat/material/' + encodeURIComponent(data.data.media_id)
 };

 const selectedDiv = document.getElementById('selected-cover');
 selectedDiv.innerHTML = '<img src="' + selectedMaterial.url + '" alt="封面">';
 selectedDiv.style.display = 'block';

 if (resultBox) {
 resultBox.classList.add('hidden');
 }

 await loadMaterials(true);
 alert('封面上传成功！已自动选为封面');
 } else {
 if (resultBox) {
 resultBox.innerHTML = '<div class="message message-error">上传失败：' + data.error + '</div>';
 }
 }
 } catch (err) {
 if (resultBox) {
 resultBox.innerHTML = '<div class="message message-error">请求失败：' + err.message + '</div>';
 }
 }
}

// 添加活动流程项
function addScheduleItem(item = {}) {
 const container = document.getElementById('schedule-container');
 if (!container) return;
 const div = document.createElement('div');
 div.className = 'schedule-item';
 div.innerHTML = `
 <div><label class="schedule-field-label">开始日期时间</label><input type="datetime-local" class="schedule-start" style="background:var(--bg-input);border:1px solid var(--border);border-radius:6px;padding:8px;color:var(--text-primary);"></div>
 <div><label class="schedule-field-label">结束日期时间</label><input type="datetime-local" class="schedule-end" style="background:var(--bg-input);border:1px solid var(--border);border-radius:6px;padding:8px;color:var(--text-primary);"></div>
 <div><label class="schedule-field-label">活动内容</label><input type="text" class="schedule-content" placeholder="例如：签到入场" style="background:var(--bg-input);border:1px solid var(--border);border-radius:6px;padding:8px;color:var(--text-primary);"></div>
 <button type="button" class="btn btn-sm" onclick="removeScheduleItem(this)" style="background:var(--bg-input);color:var(--text-secondary);">删除</button>
 `;
 div.querySelector('.schedule-start').value = toDateTimeLocalValue(item.startTime || item.start || '');
 div.querySelector('.schedule-end').value = toDateTimeLocalValue(item.endTime || item.end || '');
 div.querySelector('.schedule-content').value = item.content || item.activity || '';
 container.appendChild(div);
}

function renderScheduleItems(schedule = []) {
 const container = document.getElementById('schedule-container');
 if (!container) return;
 container.innerHTML = '';
 const items = schedule.length ? schedule : [{}];
 items.forEach(item => addScheduleItem(item));
}

// 移除活动流程项
function removeScheduleItem(btn) {
 const container = document.getElementById('schedule-container');
 if (container && container.children.length > 1) {
 btn.parentElement.remove();
 }
}

// 获取活动流程数据
function getScheduleData() {
 const items = document.querySelectorAll('.schedule-item');
 const schedule = [];
 items.forEach(item => {
 const startTime = item.querySelector('.schedule-start')?.value || '';
 const endTime = item.querySelector('.schedule-end')?.value || '';
 const content = item.querySelector('.schedule-content')?.value.trim() || '';
 if (startTime || endTime || content) {
 schedule.push({ startTime, endTime, time:formatScheduleRange(startTime,endTime), content });
 }
 });
 return schedule;
}

function toDateTimeLocalValue(value) {
 if (!value) return '';
 const normalized = String(value).trim().replace(/\//g,'-').replace(/\s+/,'T');
 const match = normalized.match(/^(\d{4}-\d{1,2}-\d{1,2})T(\d{1,2}:\d{2})/);
 if (!match) return '';
 const [year,month,day] = match[1].split('-');
 return `${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}T${match[2].padStart(5,'0')}`;
}

function formatScheduleDateTime(value) {
 if (!value) return '';
 const date = new Date(value);
 if (Number.isNaN(date.getTime())) return value;
 return date.toLocaleString('zh-CN',{year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
}

function formatScheduleRange(startTime,endTime) {
 if (!startTime || !endTime) return '';
 const start = new Date(startTime); const end = new Date(endTime);
 if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
 const sameDay = start.toDateString() === end.toDateString();
 const startText = formatScheduleDateTime(startTime);
 const endText = sameDay ? end.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}) : formatScheduleDateTime(endTime);
 return `${startText}-${endText}`;
}

function toggleSchedulePaste(show) {
 const panel = document.getElementById('schedule-paste-panel');
 if (!panel) return;
 const shouldShow = typeof show === 'boolean' ? show : panel.classList.contains('hidden');
 panel.classList.toggle('hidden',!shouldShow);
 if (shouldShow) {
  const input=document.getElementById('schedule-paste-input');
  const schedule=getScheduleData().filter(item=>item.startTime||item.endTime||item.content);
  if(input){
   input.value=schedule.map(item=>`${String(item.startTime||'').replace('T',' ')} | ${String(item.endTime||'').replace('T',' ')} | ${item.content||''}`).join('\n');
   input.focus();
  }
 }
}

function parseSchedulePaste() {
 const input = document.getElementById('schedule-paste-input');
 const errorEl = document.getElementById('schedule-paste-error');
 const lines = String(input?.value || '').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const parsed=[]; const errors=[];
 lines.forEach((line,index)=>{
  const parts = line.includes('|') ? line.split('|') : line.split(/\t+/);
  const values=parts.map(value=>value.trim()).filter((value,partIndex)=>partIndex<2||value);
  if(values.length<3){errors.push(`第${index+1}行需要包含开始时间、结束时间和活动内容`);return;}
  const startTime=toDateTimeLocalValue(values[0]);
  const endTime=toDateTimeLocalValue(values[1]);
  const content=values.slice(2).join(' | ').trim();
  if(!startTime||!endTime||!content){errors.push(`第${index+1}行格式无法识别`);return;}
  if(new Date(endTime)<=new Date(startTime)){errors.push(`第${index+1}行结束时间必须晚于开始时间`);return;}
  parsed.push({startTime,endTime,content});
 });
 if(errorEl){errorEl.style.display=errors.length?'block':'none';errorEl.textContent=errors.join('；');}
 if(errors.length||!parsed.length)return;
 renderScheduleItems(parsed);
 toggleSchedulePaste(false);
 saveDraft();
}

async function copyScheduleText() {
 const input=document.getElementById('schedule-paste-input');
 if(!input)return;
 try {
  await navigator.clipboard.writeText(input.value);
 } catch (_) {
  input.focus(); input.select(); document.execCommand('copy');
 }
}

// ==================== 草稿自动保存 ====================
const DRAFT_KEY = 'wechat_ai_write_draft';
let saveTimeout = null;

// 保存草稿
function saveDraft() {
 const draft = {
 topic: document.getElementById('article-topic')?.value || '',
 titleContent: document.getElementById('title-content')?.value || '',
 reference: document.getElementById('article-reference')?.value || '',
 type: document.getElementById('article-type')?.value || 'opinion',
 eventLocation: document.getElementById('event-location')?.value || '',
 eventPrice: document.getElementById('event-price')?.value || '',
 eventTarget: document.getElementById('event-target')?.value || '',
 eventHighlights: getConfirmedEventHighlights(),
 schedule: getScheduleData(),
 output: document.getElementById('article-content')?.innerHTML || '',
 savedAt: new Date().toISOString()
 };
 localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

// 恢复草稿
function loadDraft() {
 const saved = localStorage.getItem(DRAFT_KEY);
 if (!saved) return false;

 try {
 const draft = JSON.parse(saved);

 if (document.getElementById('article-topic')) {
 document.getElementById('article-topic').value = draft.topic || '';
 }
 if(document.getElementById('title-content'))document.getElementById('title-content').value=draft.titleContent||'';
 if (document.getElementById('article-reference')) document.getElementById('article-reference').value = draft.reference || '';
 if (document.getElementById('article-type')) {
 document.getElementById('article-type').value = draft.type || 'opinion';
 toggleArticleType();
 }
 if (document.getElementById('event-location')) {
 document.getElementById('event-location').value = draft.eventLocation || '';
 }
 if (document.getElementById('event-price')) {
 document.getElementById('event-price').value = draft.eventPrice || '';
 }
 if (document.getElementById('event-target')) {
 document.getElementById('event-target').value = draft.eventTarget || '';
 }

 if (Array.isArray(draft.schedule)) renderScheduleItems(draft.schedule);

 if (Array.isArray(draft.eventHighlights) && draft.eventHighlights.length) {
 renderEventHighlights(draft.eventHighlights);
 }

 if (draft.output && document.getElementById('article-content')) {
 document.getElementById('article-content').innerHTML = draft.output;
 const text = document.getElementById('article-content').innerText || '';
 const count = text.replace(/\s/g, '').length;
 const wordCountSpan = document.getElementById('word-count');
 if (wordCountSpan) wordCountSpan.textContent = `（${count}字）`;
 const resultBox = document.getElementById('article-result');
 if (resultBox) resultBox.classList.remove('hidden');
 }

 return true;
 } catch (e) {
 console.error('恢复草稿失败:', e);
 return false;
 }
}

// 清除草稿
function clearDraft() {
 localStorage.removeItem(DRAFT_KEY);
}

// 输入监听 - 防抖保存
function setupAutoSave() {
 const inputs = ['article-topic', 'title-content', 'article-reference', 'article-type', 'event-location', 'event-price', 'event-target'];
 const queueDraftSave = () => {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(saveDraft, 1500);
 };

 inputs.forEach(id => {
 const el = document.getElementById(id);
 if (el) {
 el.addEventListener('input', queueDraftSave);
 }
 });

 document.getElementById('schedule-container')?.addEventListener('input', queueDraftSave);

 const scheduleContainer = document.getElementById('schedule-container');
 if (scheduleContainer) {
 scheduleContainer.addEventListener('input', () => {
 if (saveTimeout) clearTimeout(saveTimeout);
 saveTimeout = setTimeout(() => {
 saveDraft();
 }, 5000);
 });
 }

 const highlightsList = document.getElementById('event-highlights-list');
 if (highlightsList) {
 highlightsList.addEventListener('input', () => {
 if (saveTimeout) clearTimeout(saveTimeout);
 saveTimeout = setTimeout(saveDraft, 1000);
 });
 }
}

// ==================== AI写作 ====================

function getEventFormInfo() {
 const topic = document.getElementById('article-topic')?.value.trim() || '';
 const schedule = getScheduleData();
 const startTime = schedule[0]?.startTime || '';
 const endTime = schedule[schedule.length-1]?.endTime || '';
 return {
 topic,
 title: topic,
 startTime,
 endTime,
 time: startTime && endTime ? `${formatScheduleDateTime(startTime)}至${formatScheduleDateTime(endTime)}` : '',
 location: document.getElementById('event-location')?.value.trim() || '',
 price: document.getElementById('event-price')?.value.trim() || '免费',
 target: document.getElementById('event-target')?.value.trim() || '',
 schedule
 };
}

function validateEventSchedule(schedule) {
 if (!Array.isArray(schedule) || !schedule.length) return '请至少填写一个活动流程';
 for (let index=0; index<schedule.length; index++) {
  const item=schedule[index];
  if(!item.startTime||!item.endTime||!item.content)return `请完整填写第${index+1}个环节的开始时间、结束时间和活动内容`;
  const start=new Date(item.startTime); const end=new Date(item.endTime);
  if(Number.isNaN(start.getTime())||Number.isNaN(end.getTime()))return `第${index+1}个环节的日期时间格式不正确`;
  if(end<=start)return `第${index+1}个环节的结束时间必须晚于开始时间`;
  if(index>0&&start<new Date(schedule[index-1].startTime))return `第${index+1}个环节不能早于上一个环节开始`;
 }
 return '';
}

function createEventHighlightRow(value = '') {
 const row = document.createElement('div');
 row.className = 'event-highlight-item';
 row.style.cssText = 'display:grid;grid-template-columns:1fr auto;gap:10px;margin-bottom:10px;';
 const input = document.createElement('input');
 input.type = 'text'; input.className = 'event-highlight-title'; input.value = value;
 input.placeholder = '输入一个活动亮点标题';
 const remove = document.createElement('button');
 remove.type = 'button'; remove.className = 'btn btn-sm'; remove.textContent = '删除';
 remove.onclick = () => { row.remove(); saveDraft(); };
 row.append(input, remove);
 return row;
}

function renderEventHighlights(items) {
 const list = document.getElementById('event-highlights-list');
 const editor = document.getElementById('event-highlights-editor');
 const actions = document.getElementById('confirm-event-highlights-actions');
 if (!list || !editor) return;
 list.innerHTML = '';
 (items || []).forEach(item => list.appendChild(createEventHighlightRow(typeof item === 'string' ? item : item.title || '')));
 editor.classList.remove('hidden');
 if (actions) actions.classList.remove('hidden');
}

function addEventHighlight() {
 const list = document.getElementById('event-highlights-list');
 if (list) { list.appendChild(createEventHighlightRow('')); saveDraft(); }
}

function getConfirmedEventHighlights() {
 const markers = ['①','②','③','④','⑤','⑥','⑦','⑧','⑨','⑩','⑪','⑫','⑬','⑭','⑮','⑯','⑰','⑱','⑲','⑳'];
 return Array.from(document.querySelectorAll('.event-highlight-title'))
 .map(input => input.value.trim().replace(/^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]\s*/, ''))
 .filter(Boolean)
 .map((title, index) => `${markers[index] || `${index + 1}.`} ${title}`);
}

async function generateEventHighlights() {
 const eventInfo = getEventFormInfo();
 const reference = document.getElementById('article-reference')?.value.trim() || '';
 if (!eventInfo.topic) return alert('请输入文章主题');
 if (!eventInfo.location) return alert('请填写活动地点');
 const scheduleError=validateEventSchedule(eventInfo.schedule);
 if(scheduleError)return alert(scheduleError);
 const editor = document.getElementById('event-highlights-editor');
 const list = document.getElementById('event-highlights-list');
 const btn = document.getElementById('event-highlights-generate-btn');
 if (editor) editor.classList.remove('hidden');
 if (list) list.innerHTML = '<div class="loading">AI 正在生成活动亮点，请稍候...</div>';
 if (btn) { btn.disabled = true; btn.textContent = '生成中...'; }
 try {
 const response = await apiFetch(API_BASE + '/ai/write', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ topic:eventInfo.topic, type:'event_highlights', eventInfo, reference }) });
 const data = await response.json();
 if (!data.success) throw new Error(data.error || '生成亮点失败');
 const highlights = Array.isArray(data.data?.highlights) ? data.data.highlights : [];
 renderEventHighlights(highlights.length ? highlights : ['', '', '']);
 saveDraft();
 } catch (error) {
 if (list) list.innerHTML = `<div class="message message-error">生成亮点失败：${escapeHtml(error.message)}</div>`;
 } finally {
 if (btn) { btn.disabled = false; btn.textContent = '重新生成活动亮点'; }
 }

}

async function confirmEventHighlights() {
 const highlights = getConfirmedEventHighlights();
 if (highlights.length < 3) return alert('请至少保留3个活动亮点');
 const eventInfo = { ...getEventFormInfo(), highlights };
 const scheduleError=validateEventSchedule(eventInfo.schedule);
 if(scheduleError)return alert(scheduleError);
 const reference = document.getElementById('article-reference')?.value.trim() || '';
 const contentDiv = document.getElementById('article-content');
 const resultBox = document.getElementById('article-result');
 const wordCountSpan = document.getElementById('word-count');
 const btn = document.getElementById('confirm-event-highlights-btn');
 if (resultBox) resultBox.classList.remove('hidden');
 if (contentDiv) contentDiv.innerHTML = '<div class="loading">AI 正在生成文章，请稍候...</div>';
 if (btn) { btn.disabled = true; btn.textContent = '生成中...'; }
 try {
 const response = await apiFetch(API_BASE + '/ai/write', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ topic:eventInfo.topic, type:'event', eventInfo, reference }) });
 const data = await response.json();
 if (!data.success) throw new Error(data.error || '生成文章失败');
 if (contentDiv) contentDiv.innerHTML = data.data.content;
 const count = (contentDiv?.innerText || '').replace(/\s/g, '').length;
 if (wordCountSpan) wordCountSpan.textContent = `（${count}字）`;
 currentEventInfo = eventInfo; saveDraft();
 await saveLatestCreation('writing', eventInfo.topic || '活动发布', { ...eventInfo, reference }, { articleType:'event' }, { html:data.data.content });
 } catch (error) {
 if (contentDiv) contentDiv.innerHTML = `<div class="message message-error">生成失败：${escapeHtml(error.message)}</div>`;
 } finally {
 if (btn) { btn.disabled = false; btn.textContent = '确认亮点并生成文章'; }
 }
}

// 生成文章
async function generateArticle() {
 console.log('🟢 generateArticle 被调用（真实API版）');
 const btn = document.getElementById('generate-btn');
 const type = document.getElementById('article-type')?.value || 'opinion';
 const originalText = btn?.textContent || (type === 'topic_gen' ? '生成选题' : '生成文章');
 try {
 const topic = type==='title_gen'
  ? document.getElementById('title-content')?.value.trim()
  : document.getElementById('article-topic')?.value.trim();
 const reference = document.getElementById('article-reference')?.value.trim() || '';
 console.log('📝 主题:', topic, '类型:', type);

 if (!topic) {
 alert(type === 'topic_gen' ? '请输入选题方向' : (type==='title_gen' ? '请粘贴文章内容' : '请输入文章主题'));
 return;
 }

 if (type === 'event') {
 await generateEventHighlights();
 return;
 }

 const resultBox = document.getElementById('article-result');
 const contentDiv = document.getElementById('article-content');
 const titleSelection = document.getElementById('title-selection');
 const wordCountSpan = document.getElementById('word-count');

 if (!resultBox || !contentDiv) {
 alert('❌ 页面元素缺失，请刷新页面');
 return;
 }

 // 显示加载状态
 if (titleSelection) titleSelection.classList.add('hidden');
 resultBox.classList.remove('hidden');
 contentDiv.innerHTML = `<div class="loading">AI 正在${type === 'topic_gen' ? '生成选题' : (type==='title_gen' ? '生成标题' : '生成文章')}，请稍候...</div>`;
 console.log('🔄 加载状态已显示');

 // 获取活动信息（仅当类型为 event 时）
 let eventInfo = null;
 if (type === 'event') {
 const eventInfoFromForm = getEventFormInfo();
 const eventTime = eventInfoFromForm.time;
 const eventLocation = document.getElementById('event-location')?.value.trim();
 const eventPrice = document.getElementById('event-price')?.value.trim();
 const eventTarget = document.getElementById('event-target')?.value.trim();
 const schedule = getScheduleData();

 if (!eventTime || !eventLocation) {
 alert('请填写活动时间和活动地点');
 return;
 }

 eventInfo = {
 topic,
 title: topic,
 time: eventTime,
 location: eventLocation,
 price: eventPrice || '免费',
 target: eventTarget || '',
 schedule: schedule
 };
 }

 // 禁用按钮
 if (btn) { btn.disabled = true; btn.textContent = '生成中...'; }

 // 清除旧草稿
 clearDraft();
 saveDraft();

 // ★★★ 调用后端 API ★★★
 console.log('📤 发送请求到:', API_BASE + '/ai/write');
 const response = await apiFetch(API_BASE + '/ai/write', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ topic, type, eventInfo, reference })
 });
 console.log('📥 响应状态码:', response.status);

 const data = await response.json();
 console.log('📦 响应数据:', data);

 if (data.success) {
 if(type==='title_gen')renderGeneratedTitles(data.data.titles||[]);else contentDiv.innerHTML = data.data.content;
 const text = contentDiv.innerText || '';
 const count = text.replace(/\s/g, '').length;
 if (wordCountSpan) wordCountSpan.textContent = `（${count}字）`;
 saveDraft();
 await saveLatestCreation('writing', type==='title_gen'?'标题生成':(topic || (type === 'topic_gen' ? '选题生成' : 'AI写作')), type==='title_gen'?{content:topic}:{ topic, reference }, { articleType:type }, { html:data.data.content||'', topics:data.data.topics || [], titles:data.data.titles||[] });
 if (type === 'event') currentEventInfo = eventInfo;
 } else {
 contentDiv.innerHTML = `<div class="message message-error">❌ 生成失败：${data.error || '未知错误'}</div>`;
 }
 } catch (err) {
 console.error('❌ 异常:', err);
 const contentDiv = document.getElementById('article-content');
 if (contentDiv) {
 contentDiv.innerHTML = `<div class="message message-error">❌ 请求异常：${err.message}<br>请确认后端服务已启动 (node server/server.js)</div>`;
 }
 } finally {
 if (btn) { btn.disabled = false; btn.textContent = originalText || (type === 'topic_gen' ? '生成选题' : '生成文章'); }
 }
}
async function generateArticleWithTitle(selectedTitle) {
 const topic = document.getElementById('article-topic').value.trim();
 const eventInfoFromForm = getEventFormInfo();
 const eventTime = eventInfoFromForm.time;
 const eventLocation = document.getElementById('event-location').value.trim();
 const eventPrice = document.getElementById('event-price').value.trim();
 const eventTarget = document.getElementById('event-target').value.trim();
 const schedule = getScheduleData();

 const contentDiv = document.getElementById('article-content');
 const wordCountSpan = document.getElementById('word-count');
 const resultBox = document.getElementById('article-result');

 const eventInfo = {
 topic: topic,
 title: selectedTitle,
 time: eventTime,
 startTime:eventInfoFromForm.startTime,
 endTime:eventInfoFromForm.endTime,
 location: eventLocation,
 price: eventPrice || '免费',
 target: eventTarget,
 schedule: schedule
 };

 if (contentDiv) contentDiv.innerHTML = '<div class="loading">AI 正在生成中，请稍候...</div>';
 if (resultBox) resultBox.classList.remove('hidden');

 try {
 const response = await apiFetch(API_BASE + '/ai/write', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 topic,
 type: 'event',
 eventInfo
 })
 });

 const data = await response.json();

 if (data.success) {
 if (contentDiv) contentDiv.innerHTML = data.data.content;
 const text = contentDiv ? contentDiv.innerText || '' : '';
 const count = text.replace(/\s/g, '').length;
 if (wordCountSpan) wordCountSpan.textContent = `（${count}字）`;
 currentEventInfo = eventInfo;
 } else {
 if (contentDiv) contentDiv.innerHTML = '<div class="message message-error">生成失败：' + data.error + '</div>';
 }
 } catch (err) {
 console.error(err);
 if (contentDiv) contentDiv.innerHTML = '<div class="message message-error">生成失败：' + err.message + '</div>';
 }
}

let generatedWritingTitles=[];
function renderGeneratedTitles(titles) {
 generatedWritingTitles=(Array.isArray(titles)?titles:[]).map(value=>String(value||'').trim()).filter(Boolean).slice(0,3);
 const content=document.getElementById('article-content');if(!content)return;
 content.innerHTML=generatedWritingTitles.length?generatedWritingTitles.map((title,index)=>`<div class="title-generation-item" style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:16px 0;border-bottom:1px solid var(--border)"><div style="display:flex;gap:12px;align-items:flex-start"><strong style="color:var(--gold)">${index+1}</strong><span>${escapeHtml(title)}</span></div><div style="display:flex;gap:6px;flex-shrink:0"><button type="button" class="btn btn-sm btn-ghost" onclick="copyGeneratedTitle(${index})">复制</button><button type="button" class="btn btn-sm btn-primary" onclick="useGeneratedTitleForWriting(${index})">用作写作</button></div></div>`).join(''):'<div class="message message-error">未生成有效标题，请重试</div>';
}
function copyGeneratedTitle(index){const title=generatedWritingTitles[index];if(!title)return;copyToClipboard(title).then(()=>alert('标题已复制'));
}
function useGeneratedTitleForWriting(index){
 const title=generatedWritingTitles[index];if(!title)return;
 const original=document.getElementById('title-content')?.value.trim()||'';
 const selector=document.getElementById('article-type');if(selector)selector.value='opinion';toggleArticleType();
 const topic=document.getElementById('article-topic');if(topic)topic.value=title;
 const reference=document.getElementById('article-reference');if(reference&&original)reference.value=original;
 topic?.focus();window.scrollTo({top:0,behavior:'smooth'});
}

// 复制文章
function copyArticle() {
 const content = document.getElementById('article-content').innerText || document.getElementById('article-content').textContent;
 if (!content) {
 alert('没有内容可复制');
 return;
 }
 copyToClipboard(content)
 .then(() => {
 alert('已复制到剪贴板');
 })
 .catch(() => {
 alert('请按 Ctrl+C 复制内容');
 });
}

function copyToClipboard(text) {
 if (navigator.clipboard && window.isSecureContext) {
 return navigator.clipboard.writeText(text);
 } else {
 return fallbackCopy(text);
 }
}

function fallbackCopy(text) {
 return new Promise((resolve, reject) => {
 let textarea = document.getElementById('clipboard-helper');
 if (!textarea) {
 textarea = document.createElement('input');
 textarea.id = 'clipboard-helper';
 textarea.type = 'text';
 textarea.style.position = 'fixed';
 textarea.style.top = '-9999px';
 textarea.style.left = '-9999px';
 document.body.appendChild(textarea);
 }
 textarea.value = text;
 textarea.select();
 textarea.setSelectionRange(0, textarea.value.length);

 let success = false;
 try {
 success = document.execCommand('copy');
 } catch (err) {
 console.error('execCommand 复制失败:', err);
 }

 if (success) {
 resolve();
 } else {
 reject(new Error('复制失败'));
 }
 });
}

function restoreTrendingSearchRecord(record, render = true) {
 document.getElementById('trending-keyword').value=record.input?.keyword||'';
 document.getElementById('trending-time').value=record.options?.timeRange||'week';
 if(record.options?.limit)document.getElementById('trending-search-limit').value=String(record.options.limit);
 setTrendingSourceSelection('search',record.options?.sources);
 currentTrendingResults=Array.isArray(record.output?.results)?record.output.results:[];
 hasTrendingSearchResult=true;
 if(render)renderTrendingList(currentTrendingResults,record.output?.method);
}

function restoreTrendingInsightRecord(record, render = true) {
 document.getElementById('trending-insight-question').value=record.input?.question||'';
 document.getElementById('trending-insight-time').value=record.options?.timeRange||'week';
 if(record.options?.topicCount)document.getElementById('trending-insight-count').value=String(record.options.topicCount);
 if(document.getElementById('trending-insight-depth'))document.getElementById('trending-insight-depth').value=record.options?.analysisMode==='deep'?'deep':'quick';
 updateTrendingInsightModeDescription();
 setTrendingSourceSelection('insight',record.options?.sources);
 currentTrendingInsight=record.output||{};
 hasTrendingInsightResult=true;
 if(render)renderTrendingInsight(currentTrendingInsight);
}

function setTrendingMode(mode, restoreResult = true) {
 currentTrendingMode = mode === 'insight' ? 'insight' : 'search';
 document.getElementById('trending-search-tab')?.classList.toggle('active', currentTrendingMode === 'search');
 document.getElementById('trending-insight-tab')?.classList.toggle('active', currentTrendingMode === 'insight');
 document.getElementById('trending-search-controls')?.classList.toggle('hidden', currentTrendingMode !== 'search');
 document.getElementById('trending-insight-controls')?.classList.toggle('hidden', currentTrendingMode !== 'insight');
 updateTrendingSelectionToolbar();
 if (!restoreResult) return;
 const resultBox=document.getElementById('trending-result');
 if(currentTrendingMode==='search'&&hasTrendingSearchResult){resultBox?.classList.remove('hidden');renderTrendingList(currentTrendingResults);}
 else if(currentTrendingMode==='insight'&&hasTrendingInsightResult){resultBox?.classList.remove('hidden');renderTrendingInsight(currentTrendingInsight||{});}
 else resultBox?.classList.add('hidden');
}

function updateTrendingInsightModeDescription() {
 const mode=document.getElementById('trending-insight-depth')?.value;
 const desc=document.getElementById('trending-insight-depth-desc');
 if(desc)desc.textContent=mode==='deep'
  ?'最多 5 次搜索，分析 50 条资料，并进行多来源交叉验证。'
  :'最多 3 次搜索，分析 18 条资料。';
}

function favoriteCurrentTrending(){return favoriteLatestCreation(currentTrendingMode==='insight'?'trending_insight':'trending_search');}

function getSelectedTrendingSources(group) {
 const checked = [...document.querySelectorAll(`.trending-source-filter[data-source-group="${group}"] input:checked`)].map(input => input.value);
 return !checked.length || checked.includes('all') ? ['all'] : checked;
}

function setTrendingSourceSelection(group, values) {
 const selected=new Set(Array.isArray(values)&&values.length?values:['all']);
 document.querySelectorAll(`.trending-source-filter[data-source-group="${group}"] input`).forEach(input=>{input.checked=selected.has(input.value);});
}

function initTrendingSourceFilters() {
 document.querySelectorAll('.trending-source-filter').forEach(container => {
  container.addEventListener('change', event => {
   const inputs = [...container.querySelectorAll('input')];
   const all = inputs.find(input => input.value === 'all');
   if (event.target.value === 'all' && event.target.checked) inputs.forEach(input => { if (input !== all) input.checked=false; });
   else if (event.target.value !== 'all' && event.target.checked && all) all.checked=false;
   if (!inputs.some(input => input.checked) && all) all.checked=true;
  });
 });
}

// 搜索热点
async function searchTrending() {
 const keyword = document.getElementById('trending-keyword').value.trim();
 const time = document.getElementById('trending-time').value;
 const limit = Number(document.getElementById('trending-search-limit')?.value || 10);
 const sources = getSelectedTrendingSources('search');

 const resultBox = document.getElementById('trending-result');
 const contentDiv = document.getElementById('trending-content');

 if (!keyword) { alert('请输入搜索关键词'); return; }
 if (resultBox) resultBox.classList.remove('hidden');
 if (contentDiv) contentDiv.innerHTML = '<div class="loading">搜索热点中</div>';

 try {
 const response = await apiFetch(API_BASE + '/trending/search', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ keyword, timeRange: time, limit, sources })
 });

 const data = await response.json();

 if (data.success) {
 trendingSelectionMode=false;
 selectedTrendingArticles.clear();
 currentTrendingReport='';
 renderTrendingList(data.data.results, data.data.method, data.data);
 await saveLatestCreation('trending_search', keyword, { keyword }, { mode:'search', timeRange:time, limit, sources }, { results:data.data.results || [], method:data.data.method || '' });
 } else {
 if (contentDiv) contentDiv.innerHTML = '<div class="message message-error">搜索失败：' + data.error + '</div>';
 }
 } catch (err) {
 if (contentDiv) contentDiv.innerHTML = '<div class="message message-error">请求失败：' + err.message + '</div>';
 }
}

// 渲染热点列表
function renderTrendingList(results, method = 'Tavily', meta = {}) {
 const contentDiv = document.getElementById('trending-content');
 const countLabel = document.getElementById('result-count');
 const titleLabel = document.getElementById('trending-result-title');
 const noteLabel = document.getElementById('trending-result-note');
 if (!contentDiv) return;
 currentTrendingResults = Array.isArray(results) ? results : [];
 hasTrendingSearchResult = true;
 if (titleLabel) titleLabel.textContent = '热点搜索结果';
 if (noteLabel) noteLabel.textContent = '按匹配度实时整理';

 if (!results || results.length === 0) {
 contentDiv.innerHTML = '<div class="message">暂无热点内容</div>';
 if (countLabel) countLabel.textContent = '0 条';
 return;
 }

 // 更新统计
 if (countLabel) countLabel.textContent = results.length + ' 条';

 updateTrendingSelectionToolbar();
 let html = `<div class="trending-card-list${trendingSelectionMode?' selecting':''}">`;

 results.forEach((item, index) => {
 const title = escapeHtml(item.title || '无标题');
 const source = escapeHtml(item.source || '未知来源');
 const score = item.score ? Math.round(item.score * 100) : 0;
 const time = escapeHtml((item.dateKind==='modified'?'更新于 ':'') + formatTrendingTime(item.date,item.timeConfidence));
 const url = safeExternalUrl(item.url);
 const summaryText = item.summary || item.content || '暂无摘要';
 const summary = escapeHtml(summaryText);
 const canExpandSummary = summaryText.length > 80;

 // 序号颜色：前3名用不同颜色
 const rankClass = index === 0 ? 'rank-1' : index === 1 ? 'rank-2' : index === 2 ? 'rank-3' : '';

 html += `
 <div class="trending-card">
 ${trendingSelectionMode?`<input class="trending-select-check" type="checkbox" aria-label="选择文章 ${index+1}" ${selectedTrendingArticles.has(index)?'checked':''} onchange="toggleTrendingArticle(${index},this.checked)">`:''}
 <div class="trending-card-rank ${rankClass}">${String(index + 1).padStart(2, '0')}</div>
 <div class="trending-card-body">
 <a href="${url}" target="_blank" rel="noopener noreferrer" class="trending-card-title">${title}</a>
 <div class="trending-card-meta">
 <span class="trending-card-source">${source}</span>
 <span class="trending-card-time">${time}</span>
 </div>
 <div class="trending-card-summary" id="trending-summary-${index}">${summary}</div>
 ${canExpandSummary?`<button class="trending-summary-toggle" type="button" aria-expanded="false" onclick="toggleTrendingSummary(${index},this)">展开摘要</button>`:''}
 </div>
 <div class="trending-card-score">${score}%<small>匹配度</small></div>
 <div class="trending-card-actions"><button class="btn btn-sm btn-ghost" onclick="useTrendingResult(${index},'topic')">用作选题</button><button class="btn btn-sm btn-primary" onclick="useTrendingResult(${index},'article')">生成文章</button></div>
 </div>
 `;
 });

 html += '</div>';

 if(currentTrendingReport){
  html += `<section class="trending-report"><div class="result-header"><h3>摘要报告</h3><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-primary" onclick="useTrendingReport('topic')">用作选题</button><button class="btn btn-sm btn-primary" onclick="useTrendingReport('article')">生成文章</button><button class="btn btn-sm btn-ghost" onclick="favoriteLatestCreation('trending_report')">收藏</button><button class="btn btn-sm btn-ghost" onclick="copyTrendingReport()">复制</button></div></div><div class="trending-report-text">${sanitizeTrendingReportHtml(currentTrendingReport)}</div></section>`;
 }

 contentDiv.innerHTML = html;
}

function updateTrendingSelectionToolbar(){
 const searchMode=currentTrendingMode==='search'&&hasTrendingSearchResult;
 const selectBtn=document.getElementById('trending-select-btn');
 const count=document.getElementById('trending-selected-count');
 const reportBtn=document.getElementById('trending-report-btn');
 if(selectBtn){selectBtn.classList.toggle('hidden',!searchMode);selectBtn.textContent=trendingSelectionMode?'退出筛选':'筛选文章';}
 if(count){count.classList.toggle('hidden',!searchMode||!trendingSelectionMode);count.textContent=`已选 ${selectedTrendingArticles.size} 篇`;}
 if(reportBtn){reportBtn.classList.toggle('hidden',!searchMode||!trendingSelectionMode);reportBtn.disabled=selectedTrendingArticles.size<2;}
}

function toggleTrendingArticleSelection(){
 trendingSelectionMode=!trendingSelectionMode;
 if(!trendingSelectionMode)selectedTrendingArticles.clear();
 renderTrendingList(currentTrendingResults);
}

function toggleTrendingArticle(index,checked){
 if(checked){
  if(selectedTrendingArticles.size>=8){alert('最多选择 8 篇文章');const boxes=document.querySelectorAll('.trending-select-check');if(boxes[index])boxes[index].checked=false;return;}
  selectedTrendingArticles.add(index);
 }else selectedTrendingArticles.delete(index);
 updateTrendingSelectionToolbar();
}

async function generateTrendingReport(){
 const indexes=[...selectedTrendingArticles].sort((a,b)=>a-b);
 if(indexes.length<2)return alert('请至少选择 2 篇文章');
 if(indexes.length>8)return alert('最多选择 8 篇文章');
 const button=document.getElementById('trending-report-btn');
 const original=button?.textContent||'生成报告';
 if(button){button.disabled=true;button.textContent='正在生成';}
 try{
  const articles=indexes.map(index=>currentTrendingResults[index]).filter(Boolean);
  const keyword=document.getElementById('trending-keyword')?.value.trim()||'热点摘要';
  const response=await apiFetch(API_BASE+'/trending/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keyword,articles})});
  const data=await response.json();
  if(!response.ok||!data.success)throw new Error(data.error||'报告生成失败');
  currentTrendingReport=data.data.report||'';
  await saveLatestCreation('trending_report',`${keyword}摘要报告`,{keyword,articles:articles.map(item=>({title:item.title,source:item.source,url:item.url,date:item.date}))},{articleCount:articles.length},{content:currentTrendingReport});
  renderTrendingList(currentTrendingResults);
 }catch(error){alert('生成报告失败：'+error.message);}
 finally{if(button){button.disabled=false;button.textContent=original;}}
}

function useTrendingReport(action){
 if(!currentTrendingReport)return;
 const keyword=document.getElementById('trending-keyword')?.value.trim()||'热点摘要报告';
 openTrendingInWriting(keyword,currentTrendingReport,action);
}

function copyTrendingReport(){
 if(!currentTrendingReport)return;
 copyToClipboard(currentTrendingReport).then(()=>alert('报告已复制')).catch(()=>alert('复制失败'));
}

function toggleTrendingSummary(index, button) {
 const summary=document.getElementById(`trending-summary-${index}`);
 if(!summary)return;
 const expanded=summary.classList.toggle('expanded');
 button.textContent=expanded?'收起摘要':'展开摘要';
 button.setAttribute('aria-expanded',String(expanded));
}

function renderInsightProgress(progress = 0, message = '正在准备热点洞察') {
 if(currentTrendingMode!=='insight')return;
 const contentDiv=document.getElementById('trending-content');
 const value=Math.min(100,Math.max(0,Number(progress)||0));
 if(!contentDiv)return;
 contentDiv.innerHTML=`<div class="insight-progress"><div class="insight-progress-head"><span class="insight-progress-status ${value<100?'loading':''}">${escapeHtml(message)}</span><span>${value}%</span></div><div class="insight-progress-track"><div class="insight-progress-bar" style="width:${value}%"></div></div><div class="insight-progress-detail">任务会在后台继续处理，请稍候</div></div>`;
}

async function waitForInsightTask(taskId) {
 while(true){
  const response=await apiFetch(`${API_BASE}/trending/insight-tasks/${encodeURIComponent(taskId)}`,{cache:'no-store'});
  const data=await response.json();
  if(!response.ok||!data.success)throw new Error(data.error||'查询热点洞察进度失败');
  const task=data.data||{};
  renderInsightProgress(task.progress,task.message);
  if(task.status==='complete'){loadAccountSummary(false);return task.result;}
  if(task.status==='failed'){loadAccountSummary(false);throw new Error(task.error||'热点洞察生成失败');}
  await new Promise(resolve=>setTimeout(resolve,750));
 }
}

async function generateTrendingInsight() {
 const question = document.getElementById('trending-insight-question')?.value.trim() || '';
 const timeRange = document.getElementById('trending-insight-time')?.value || 'week';
 const topicCount = Number(document.getElementById('trending-insight-count')?.value || 5);
 const analysisMode = document.getElementById('trending-insight-depth')?.value === 'deep' ? 'deep' : 'quick';
 const sources = getSelectedTrendingSources('insight');
 const resultBox = document.getElementById('trending-result');
 const contentDiv = document.getElementById('trending-content');
 const button = document.getElementById('generate-insight-btn');
 if (!question) { alert('请输入想了解的热点问题'); return; }
 resultBox?.classList.remove('hidden');
 renderInsightProgress(0,'AI 正在准备');
 if (button) { button.disabled=true; button.textContent='洞察生成中...'; }
 try {
  const response = await apiFetch(API_BASE+'/trending/insight-tasks',{ method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,timeRange,topicCount,sources,analysisMode}) });
  const data = await response.json();
  if (!response.ok || !data.success) throw new Error(data.error || '热点洞察任务创建失败');
  const result=await waitForInsightTask(data.data.taskId);
  currentTrendingInsight=result;
  hasTrendingInsightResult=true;
  if(currentTrendingMode==='insight')renderTrendingInsight(result);
  await saveLatestCreation('trending_insight', question.slice(0,60), {question}, {mode:'insight',timeRange,topicCount,sources,analysisMode}, result);
 } catch(error) {
  if(contentDiv)contentDiv.innerHTML=`<div class="message message-error">生成失败：${escapeHtml(error.message)}</div>`;
 } finally {
  if(button){button.disabled=false;button.textContent='生成热点洞察';}
 }
}

function renderTrendingInsight(payload) {
 const contentDiv=document.getElementById('trending-content');
 const countLabel=document.getElementById('result-count');
 const titleLabel=document.getElementById('trending-result-title');
 const noteLabel=document.getElementById('trending-result-note');
 if(!contentDiv)return;
 currentTrendingInsight=payload;
 hasTrendingInsightResult=true;
 const insight=payload.insight||{};
 const topics=Array.isArray(insight.topics)?insight.topics:[];
 const sources=Array.isArray(payload.sources)?payload.sources:[];
 const sourceMap=new Map(sources.map(source=>[source.id,source]));
 if(titleLabel)titleLabel.textContent='AI 热点洞察';
 if(noteLabel)noteLabel.textContent=`已整理 ${sources.length} 个网页来源${payload.cached?' · 使用缓存':''}`;
 if(countLabel)countLabel.textContent=`${topics.length} 个方向`;
 if(!topics.length){contentDiv.innerHTML='<div class="message">没有生成有效的热点方向</div>';return;}
 const coverageLabels={authoritative:'权威媒体',industry:'行业报道',social:'社交社区',international:'海外媒体',research:'研究资料',other:'其他来源'};
 const topicHtml=topics.map((topic,index)=>{
 const linkedSources=(topic.sourceIds||[]).map(id=>sourceMap.get(id)).filter(Boolean);
 const actualCovered=new Set(linkedSources.map(source=>source.sourceCategory).filter(category=>['authoritative','industry','social','international'].includes(category)));
 const sourceLinks=linkedSources.map(source=>`<a class="insight-source" href="${safeExternalUrl(source.url)}" target="_blank" rel="noopener noreferrer"><span>${escapeHtml(source.source)} · ${escapeHtml(source.title)}</span><span class="insight-source-category">${escapeHtml(coverageLabels[source.sourceCategory]||'其他来源')}</span></a>`).join('');
 const facts=(topic.facts||[]).map(fact=>`<li>${escapeHtml(fact)}</li>`).join('');
  const checked=topic.coverage?.checkedCategories||[];
  const coverage=checked.length?`<div class="insight-coverage">${checked.map(category=>`<span class="${actualCovered.has(category)?'covered':''}">${coverageLabels[category]} ${actualCovered.has(category)?'已覆盖':'未覆盖'}</span>`).join('')}</div>`:'';
  const heatLevel=actualCovered.size>=3?'高':actualCovered.size===2?'中':actualCovered.size===1?'低':'资料不足';
  return `<article class="insight-topic"><div class="insight-topic-head"><span class="insight-topic-index">${String(index+1).padStart(2,'0')}</span><h4>${escapeHtml(topic.title||'未命名方向')}</h4><span class="insight-level">${heatLevel}</span></div><p>${escapeHtml(topic.summary||'')}</p>${coverage}${facts?`<ul class="insight-facts">${facts}</ul>`:''}<p><strong>为什么值得写：</strong>${escapeHtml(topic.whyWorthWriting||'')}</p><div class="insight-sources">${sourceLinks||'<span class="insight-warning">暂无有效来源</span>'}</div>${topic.warning?`<div class="insight-warning">${escapeHtml(topic.warning)}</div>`:''}<div class="trending-card-actions" style="margin-top:12px"><button class="btn btn-sm btn-ghost" onclick="useInsightTopic(${index},'topic')">用作选题</button><button class="btn btn-sm btn-primary insight-generate-article" onclick="useInsightTopic(${index},'article')">生成文章</button></div></article>`;
 }).join('');
 contentDiv.innerHTML=`${insight.overview?`<div class="insight-overview">${escapeHtml(insight.overview)}</div>`:''}<div class="insight-topic-list">${topicHtml}</div>${insight.recommendation?`<div class="insight-recommendation"><strong>优先建议：</strong>${escapeHtml(insight.recommendation)}</div>`:''}`;
}

function safeExternalUrl(value) {
 try {
  const url = new URL(String(value || ''), window.location.origin);
  return /^https?:$/.test(url.protocol) ? escapeHtml(url.href) : '#';
 } catch { return '#'; }
}

function formatTrendingTime(value, confidence = '') {
 if (!value) return '时间未确认';
 const approximate = confidence === 'low' ? '约 ' : '';
 if (/^(刚刚|今天|昨天|前天|\d+(?:分钟|小时|天|周)前)$/.test(String(value))) return approximate + String(value);
 const date = new Date(value);
 if (Number.isNaN(date.getTime())) return approximate + String(value);
 const diff = Date.now() - date.getTime();
 if (diff >= 0 && diff < 3600000) return approximate + Math.max(1, Math.floor(diff / 60000)) + '分钟前';
 if (diff >= 0 && diff < 86400000) return approximate + Math.floor(diff / 3600000) + '小时前';
 if (diff >= 0 && diff < 172800000) return approximate + '昨天';
 return `${approximate}${date.getMonth() + 1}月${date.getDate()}日`;
}

// 打开热点链接
function openTrendingUrl(url) {
 if (url && url !== '#' && url !== 'null') {
 window.open(url, '_blank');
 }
}

// 使用热点话题
function useTrendingTopic(topic) {
 const writeBtn = document.querySelector('[data-tab="write"]');
 if (writeBtn) writeBtn.click();
 const topicInput = document.getElementById('article-topic');
 if (topicInput) topicInput.value = topic;
}

function useTrendingResult(index, action) {
 const item = currentTrendingResults[index];
 if (!item) return;
 openTrendingInWriting(item.title, buildTrendingReference(item), action);
}

function buildTrendingReference(item) {
 return [`摘要：${item.summary || item.content || '暂无摘要'}`,`来源：${item.source || '未知来源'}`,item.url?`链接：${item.url}`:'',item.date?`发布时间：${formatTrendingTime(item.date)}`:''].filter(Boolean).join('\n');
}

function openTrendingInWriting(title, reference, action) {
 openPanel('write');
 const articleType = document.getElementById('article-type');
 if (articleType) articleType.value = action === 'topic' ? 'topic_gen' : 'opinion';
 toggleArticleType();
 const topicInput = document.getElementById('article-topic');
 const referenceInput=document.getElementById('article-reference');
 if (topicInput) topicInput.value = title || '';
 if (referenceInput) referenceInput.value=reference || '';
 topicInput?.focus();
 window.scrollTo({ top:0, behavior:'smooth' });
}

function useInsightTopic(index, action) {
 const topic=currentTrendingInsight?.insight?.topics?.[index];
 if(!topic)return;
 const sourceMap=new Map((currentTrendingInsight.sources||[]).map(source=>[source.id,source]));
 const sourceText=(topic.sourceIds||[]).map(id=>sourceMap.get(id)).filter(Boolean).map(source=>`${source.source}：${source.title}\n${source.url}`).join('\n');
 const reference=[`热点摘要：${topic.summary||''}`,(topic.facts||[]).length?`关键事实：\n${topic.facts.map(fact=>`- ${fact}`).join('\n')}`:'',topic.whyWorthWriting?`创作价值：${topic.whyWorthWriting}`:'',sourceText?`参考来源：\n${sourceText}`:''].filter(Boolean).join('\n\n');
 openTrendingInWriting(topic.title,reference,action);
}

// 转义HTML
function escapeHtml(text) {
 const div = document.createElement('div');
 div.textContent = text;
 return div.innerHTML;
}

function sanitizeTrendingReportHtml(value) {
 const source=String(value||'').trim();
 if(!source)return '';
 if(!/<[a-z][\s\S]*>/i.test(source))return escapeHtml(source).replace(/\n/g,'<br>');
 const template=document.createElement('template');
 template.innerHTML=source;
 const allowed=new Set(['ARTICLE','HEADER','SECTION','H2','H3','P','UL','LI','STRONG','A']);
 [...template.content.querySelectorAll('*')].forEach(node=>{
  if(!allowed.has(node.tagName)){node.replaceWith(...node.childNodes);return;}
  const href=node.tagName==='A'?node.getAttribute('href')||'':'';
  [...node.attributes].forEach(attribute=>node.removeAttribute(attribute.name));
  if(node.tagName==='A'){
   if(/^https?:\/\//i.test(href)){node.setAttribute('href',href);node.setAttribute('target','_blank');node.setAttribute('rel','noopener noreferrer');}
  }
 });
 return template.innerHTML;
}

// 切换改写风格显示
function toggleReviseStyle() {
 const style = document.getElementById('revise-style').value;
 const desc = document.getElementById('revise-style-desc');
 if (desc) desc.textContent = style === 'plain' ? '用更短、更直接、更容易理解的中文重写。' : '减少 AI 痕迹，让表达更自然。';
 restoreCurrentReviseResult();
}

// 拟人化改写
async function reviseArticle() {
 console.log('🟢 reviseArticle 被调用（真实API版）');
 try {
 const content = document.getElementById('revise-input')?.value.trim();
 const style = document.getElementById('revise-style')?.value || 'humanize';

 if (!content) {
 alert('请输入需要改写的文章');
 return;
 }

 const resultBox = document.getElementById('revise-result');
 const outputDiv = document.getElementById('revise-output');

 if (!resultBox || !outputDiv) {
 alert('❌ 页面元素缺失，请刷新页面');
 return;
 }

 // 显示加载状态
 resultBox.classList.remove('hidden');
 outputDiv.innerHTML = '<div class="loading">AI 正在改写中，请稍候...</div>';
 console.log('🔄 改写加载状态已显示');

 // ★★★ 调用后端 API ★★★
 console.log('📤 发送请求到:', API_BASE + '/ai/revise');
 const response = await apiFetch(API_BASE + '/ai/revise', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ content, style })
 });
 console.log('📥 响应状态码:', response.status);

 const data = await response.json();
 console.log('📦 响应数据:', data);

 if (data.success) {
 outputDiv.innerHTML = data.data.content;
 await saveLatestCreation('revise', content.slice(0, 36) || '风格改写', { content }, { style }, { content:data.data.content });
 } else {
 outputDiv.innerHTML = `<div class="message message-error">❌ 改写失败：${data.error || '未知错误'}</div>`;
 }
 } catch (err) {
 console.error('❌ 异常:', err);
 const outputDiv = document.getElementById('revise-output');
 if (outputDiv) {
 outputDiv.innerHTML = `<div class="message message-error">❌ 请求异常：${err.message}<br>请确认后端服务已启动 (node server/server.js)</div>`;
 }
 }
}

// 复制改写结果
function copyReviseResult() {
 const content = document.getElementById('revise-output').innerText || document.getElementById('revise-output').textContent;
 if (!content) {
 alert('没有内容可复制');
 return;
 }
 copyToClipboard(content)
 .then(() => {
 alert('已复制到剪贴板');
 })
 .catch(() => {
 alert('请按 Ctrl+C 复制内容');
 });
}

// 重新改写 - 清除输入和输出

// 发布到公众号
async function publishToWechat() {
 const title = document.getElementById('pub-title').value.trim();
 const content = document.getElementById('pub-content').textContent.trim();
 const author = document.getElementById('pub-author').value.trim();

 if (!title || !content) {
 alert('请填写标题和内容');
 return;
 }

 const resultBox = document.getElementById('publish-result');
 if (resultBox) {
 resultBox.innerHTML = '<div class="loading">发布中，请稍候...</div>';
 resultBox.classList.remove('hidden');
 }

 try {
 const isHtml = /<[a-z][\s\S]*>/i.test(content);

 const response = await apiFetch(API_BASE + '/wechat/create-draft', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 title,
 content,
 author,
 thumb_media_id: selectedMaterial ? selectedMaterial.id : '',
 show_cover_pic: selectedMaterial ? true : false,
 eventInfo: currentEventInfo,
 isHtml: isHtml
 })
 });

 if (!response.ok) {
 const errorText = await response.text();
 throw new Error(`请求失败 (${response.status}): ${errorText || '无错误信息'}`);
 }

 const data = await response.json();

 if (data.success) {
 if (resultBox) {
 resultBox.innerHTML = '<div class="message message-success">' +
 '✅ 发布成功！<br>' +
 '草稿ID：' + data.data.media_id +
 '</div>';
 }
 } else {
 if (resultBox) {
 resultBox.innerHTML = '<div class="message message-error">发布失败：' + data.error + '</div>';
 }
 }
 } catch (err) {
 if (resultBox) {
 resultBox.innerHTML = '<div class="message message-error">请求失败：' + err.message + '</div>';
 }
 }
}

async function diagnoseWechat() {
 const box = document.getElementById('publish-result');
 box.classList.remove('hidden'); box.innerHTML = '<div class="loading">正在检测微信连接...</div>';
 try {
  const response = await apiFetch(API_BASE + '/wechat/diagnose', { cache:'no-store' });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); }
  catch {
   const preview = raw.replace(/\s+/g, ' ').slice(0, 160);
   throw new Error(`服务器返回了非 JSON 内容（HTTP ${response.status}）：${preview || '空响应'}。请重启 Node 服务并强制刷新页面`);
  }
  if (response.status === 401) { document.getElementById('auth-overlay').style.display='flex'; throw new Error('登录已过期，请重新登录'); }
  if (!response.ok || !data.success) throw new Error((data.error || '检测失败') + (data.hint ? '；' + data.hint : ''));
  box.innerHTML = `<div class="message message-success">${escapeHtml(data.message)}；图片素材 ${data.data.imageCount} 个，图文素材 ${data.data.newsCount} 个</div>`;
 } catch (err) { box.innerHTML = `<div class="message message-error">检测失败：${escapeHtml(err.message)}</div>`; }
}

console.log('像素芒果 Pixel Mango 已加载');

// ==================== 排版助手 ====================

let currentFormatHtml = '';
let currentFormatBaseHtml = '';
let currentFormatSelection = {template:'general',theme:'business'};
let isFormatting = false;
let formatArticleImages = { opening:null, ending:null };
let pendingFormatArticleImages = {};
let formatMaterialTarget = 'opening';
let formatMaterialOffset = 0;
let formatMaterialTotal = 0;
let formatMaterialLoading = false;
const FORMAT_DEFAULT_IMAGES_KEY='wechat_format_default_images';

function getFormatDefaultImages(){try{const value=JSON.parse(localStorage.getItem(FORMAT_DEFAULT_IMAGES_KEY)||'{}');return {opening:value.opening||null,ending:value.ending||null};}catch{return {opening:null,ending:null};}}
function setFormatDefaultImage(position) {
 if(!['opening','ending'].includes(position))return;
 const item=pendingFormatArticleImages[position];
 if(!item){alert('请先选择图片');return;}
 const defaults=getFormatDefaultImages();defaults[position]=item;localStorage.setItem(FORMAT_DEFAULT_IMAGES_KEY,JSON.stringify(defaults));renderFormatImageManager();
}

let studioXhsImages=[];
let studioXhsPairTimer=null;
const studioImageData=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({data:reader.result,name:file.name||'image',type:file.type});reader.onerror=()=>reject(new Error('读取图片失败'));reader.readAsDataURL(file);});

function renderStudioXhsImages(){
 const root=document.getElementById('xhs-direct-images');if(!root)return;
 root.innerHTML=studioXhsImages.length?studioXhsImages.map((image,index)=>`<div class="xhs-direct-image"><img src="${image.data}" alt="第${index+1}张发布图片"><button type="button" aria-label="移除第${index+1}张图片" onclick="removeStudioXhsImage(${index})">×</button><span>第${index+1}张 · ${escapeHtml(image.name)}</span></div>`).join(''):'<div class="message">尚未选择图片</div>';
}

async function addStudioXhsImages(files){
 const list=[...(files||[])];if(!list.length)return;
 if(studioXhsImages.length+list.length>9){alert('小红书图文最多上传9张图片');return;}
 try{
  for(const file of list){if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error(`${file.name} 不是支持的图片格式`);if(file.size>12*1024*1024)throw new Error(`${file.name} 超过12MB`);studioXhsImages.push(await studioImageData(file));}
  renderStudioXhsImages();
 }catch(error){alert(error.message);}
 finally{const input=document.getElementById('xhs-direct-files');if(input)input.value='';}
}
function removeStudioXhsImage(index){studioXhsImages.splice(index,1);renderStudioXhsImages();}
function clearStudioXhsImages(){studioXhsImages=[];renderStudioXhsImages();}

async function addCurrentGeneratedImageToXhs(){
 const source=currentImageUrl||document.getElementById('generated-image')?.src;
 if(!source){alert('当前没有已生成的图片，请先在 AI 生图中生成，或上传本地图片');return;}
 if(studioXhsImages.length>=9){alert('小红书图文最多上传9张图片');return;}
 try{const response=await fetch(source);if(!response.ok)throw new Error('无法读取刚生成的图片');const blob=await response.blob();await addStudioXhsImages([new File([blob],`pixel-mango-${Date.now()}.${blob.type==='image/jpeg'?'jpg':blob.type.split('/')[1]||'png'}`,{type:blob.type})]);}
 catch(error){alert(error.message+'，请先下载图片后再从本地上传');}
}

async function loadStudioXhsStatus(){
 const card=document.getElementById('xhs-direct-status');if(!card)return false;const label=card.querySelector('strong span'),help=card.querySelector('small');label.textContent='正在检查浏览器助手…';card.classList.remove('connected');
 try{const response=await apiFetch(API_BASE+'/xhs/publisher/browser/status',{cache:'no-store'}),data=await response.json();if(!response.ok||!data.success)throw new Error(data.error||'检查失败');const status=data.data;if(status.connected){card.classList.add('connected');label.textContent=`浏览器助手已连接 · ${status.device?.name||'Chrome'}`;help.textContent='发布时将复用浏览器中已登录的小红书创作中心账号';return true;}label.textContent='浏览器助手未连接';help.textContent='请先安装并配对浏览器助手，再返回检查连接';return false;}
 catch(error){label.textContent='浏览器助手状态检查失败';help.textContent=error.message;return false;}
}

function openStudioXhsSetup(){
 const setup=document.getElementById('xhs-direct-setup');setup.classList.remove('hidden');document.getElementById('xhs-direct-origin').textContent=location.origin;setup.scrollIntoView({behavior:'smooth',block:'start'});
}

async function copyStudioXhsAddress(){
 try{await copyToClipboard(location.origin);const button=document.querySelector('.xhs-setup-address button');button.textContent='已复制';setTimeout(()=>button.textContent='复制地址',2000);}catch{alert('复制失败，请手动复制网站地址');}
}

async function generateStudioXhsPairing(){
 openStudioXhsSetup();const area=document.getElementById('xhs-direct-pairing'),code=document.getElementById('xhs-direct-pairing-code'),state=document.getElementById('xhs-direct-pairing-state');
 clearTimeout(studioXhsPairTimer);area.classList.remove('hidden');code.textContent='生成中';state.textContent='正在生成配对码…';
 try{
  const response=await apiFetch(API_BASE+'/xhs/publisher/browser/pairing',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),data=await response.json();if(!response.ok||!data.success)throw new Error(data.error||'生成配对码失败');
  code.textContent=data.data.code;state.textContent='配对码10分钟内有效，正在等待浏览器助手连接…';
  const poll=async()=>{if(Date.now()>=Date.parse(data.data.expiresAt)){state.textContent='配对码已过期，请重新生成';return;}if(await loadStudioXhsStatus()){state.textContent='连接成功，可以返回下方提交发布';return;}studioXhsPairTimer=setTimeout(poll,2000);};studioXhsPairTimer=setTimeout(poll,2000);
 }catch(error){code.textContent='';state.textContent=error.message;}
}

async function copyStudioXhsPairing(){
 const code=document.getElementById('xhs-direct-pairing-code').textContent;if(!code||code==='生成中')return;
 try{await copyToClipboard(code);document.getElementById('xhs-direct-pairing-state').textContent='配对码已复制，请粘贴到浏览器助手侧边栏';}catch{alert('复制失败，请手动复制配对码');}
}

async function publishStudioXhs(){
 const title=document.getElementById('xhs-direct-title').value.trim(),body=document.getElementById('xhs-direct-body').value.trim(),tags=document.getElementById('xhs-direct-tags').value.trim(),confirmed=document.getElementById('xhs-direct-confirm').checked;
 if(!title||!body){alert('请填写标题和正文');return;}if(!studioXhsImages.length){alert('请至少上传一张图片');return;}if(!confirmed){alert('请先确认文案和图片');return;}
 const result=document.getElementById('xhs-direct-result'),button=document.getElementById('xhs-direct-publish-button');result.classList.remove('hidden');result.innerHTML='<div class="loading">正在检查浏览器助手并提交任务，请不要重复点击…</div>';button.disabled=true;button.textContent='发布处理中…';
 try{
  if(!await loadStudioXhsStatus())throw new Error('浏览器助手未连接，请先完成配对后重试');
  const response=await apiFetch(API_BASE+'/xhs/publisher/direct',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,body,tags,images:studioXhsImages,confirmed:true})});const data=await response.json();if(!response.ok||!data.success)throw new Error(data.error||'发布失败');
  result.innerHTML='<div class="message message-success">发布完成。请前往小红书创作中心检查最终内容。</div>';document.getElementById('xhs-direct-confirm').checked=false;
 }catch(error){result.innerHTML=`<div class="message message-error">发布未完成：${escapeHtml(error.message)}</div>`;}
 finally{button.disabled=false;button.textContent='确认发布到小红书';await loadStudioXhsStatus();}
}
function clearFormatDefaultImage(position){const defaults=getFormatDefaultImages();defaults[position]=null;localStorage.setItem(FORMAT_DEFAULT_IMAGES_KEY,JSON.stringify(defaults));renderFormatImageManager();}

function normalizeFormatImageSlots(html) {
 const root=document.createElement('div');root.innerHTML=html;
 let index=0;
 [...root.querySelectorAll('div,section')].forEach(element=>{
  if(element.querySelector('img')||element.hasAttribute('data-image-slot'))return;
  if([...element.children].some(child=>child.textContent.trim()==='图片占位'))return;
  if(element.textContent.trim()==='图片占位'){
   index+=1;element.setAttribute('data-image-slot',`body-${index}`);element.setAttribute('data-image-label',`正文图片 ${index}`);
  }
 });
 return root.innerHTML;
}
function formatParagraphAnchors(root) {
 const blocks='p,li,blockquote,div,section';
 return [...root.querySelectorAll(blocks)].filter(element=>
  element.textContent.trim() &&
  !element.closest('header,footer,h1,h2,h3,h4,h5,h6,figure,svg,[data-image-slot],[data-article-image]') &&
  !element.querySelector(blocks+',h1,h2,h3,h4,h5,h6,header,footer,figure,table,ul,ol') &&
  !/^(前言|-\s*END\s*-)$/i.test(element.textContent.trim())
 );
}
let formatImageLabel = '';
let formatPast=[],formatFuture=[],formatSnapshot={},typingGroup='';
function recordEditorChange(group=''){
 const draft=pendingFormatArticleImages;
 if(Object.keys(draft).length===Object.keys(formatSnapshot).length && Object.keys(draft).every(k=>draft[k]===formatSnapshot[k]))return;
 if(!group || typingGroup!==group){formatPast.push(formatSnapshot);if(formatPast.length>60)formatPast.shift();}
 typingGroup=group;formatFuture=[];formatSnapshot={...draft};updateEditorHistory();
}
function updateEditorHistory(){
 document.getElementById('format-undo').disabled=!formatPast.length;
 document.getElementById('format-redo').disabled=!formatFuture.length;
}
function stepEditorHistory(redo){
 const from=redo?formatFuture:formatPast,to=redo?formatPast:formatFuture;
 if(!from.length)return;
 to.push(formatSnapshot);formatSnapshot=from.pop();pendingFormatArticleImages={...formatSnapshot};
 typingGroup='';formatMaterialTarget='';updateEditorHistory();renderFormatImageManager();
}
function removeFormatPart(position,mode){
 pendingFormatArticleImages[position]={removed:mode};
 formatMaterialTarget='';
 renderFormatImageManager();
}
function renderFormatImageActions() {
 const bar=document.getElementById('format-image-manager-list');
 bar.replaceChildren();
 const component=formatMaterialTarget.startsWith('component:')?formatMaterialTarget.slice(10):'';
 const paddingKey=component?'inset:'+component:'inset:article';
 const position=formatMaterialTarget;
 const paragraph=position.startsWith('block:');
 function alignment(scope){
  const label=document.createElement('label'),select=document.createElement('select');
  label.textContent='文字对齐 ';
  for(const [value,name] of [['','跟随版式'],['left','左对齐'],['center','居中'],['right','右对齐']])select.add(new Option(name,value));
  select.value=pendingFormatArticleImages['align:'+scope]||'';
  select.onchange=()=>{
   if(select.value)pendingFormatArticleImages['align:'+scope]=select.value;
   else delete pendingFormatArticleImages['align:'+scope];
   renderFormatImageManager();
  };
  label.append(select);bar.append(label);
 }
 function insertMenu(after){
  const label=document.createElement('label'),select=document.createElement('select');
  label.textContent=after==='end'?'文末插入':'段后插入';
  select.add(new Option('选择组件',''));
  select.dataset.insertMenu='';
  for(const [type,name] of Object.entries(formatInsertTypes))select.add(new Option(name,type));
  select.onchange=()=>{
   const id='insert-'+Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n.toString(36)).join('-');
   pendingFormatArticleImages['insertions']=[...(pendingFormatArticleImages.insertions||[]),{id,type:select.value,after}];
   formatMaterialTarget='component:'+id;formatImageLabel=formatInsertTypes[select.value];
   renderFormatImageManager();
   const frame=document.getElementById('format-edit-preview');
   frame.addEventListener('load',()=>frame.contentDocument.querySelector('[data-format-component="'+id+'"]')?.scrollIntoView({block:'center'}),{once:true});
  };
  label.append(select);bar.append(label);
 }
 function spacing(){
  const label=document.createElement('label'),select=document.createElement('select');
  label.textContent=component?'组件文字左右留白 ':'全文文字左右留白 ';
  for(const value of ['',0,8,12,16,20,24,32]){
   select.add(new Option(value===''?(component?'跟随全文':'模板默认'):value+' px',String(value)));
  }
  select.value=String(pendingFormatArticleImages[paddingKey]??'');
  select.onchange=()=>{
   if(select.value==='')delete pendingFormatArticleImages[paddingKey];
   else pendingFormatArticleImages[paddingKey]=Number(select.value);
   renderFormatImageManager();
  };
  label.append(select);bar.append(label);
 }
 if(!position){spacing();alignment('article');insertMenu('end');return;}
 const title=document.createElement('strong');
 title.textContent=formatImageLabel;
 bar.append(title);
 const reset=document.createElement('button');
 reset.type='button';reset.className='btn btn-sm btn-ghost';reset.textContent='全文设置';
 reset.onclick=()=>{formatMaterialTarget='';document.getElementById('format-edit-preview').contentDocument?.querySelector('[data-active]')?.removeAttribute('data-active');renderFormatImageActions();};
 title.append(reset);
 function action(label, handler, parent=bar) {
  const button=document.createElement('button');
  button.type='button';button.className='btn btn-sm btn-ghost';button.textContent=label;
  button.onclick=handler;parent.append(button);
 }
 if(paragraph || position.startsWith('part:')){
  const doc=document.getElementById('format-edit-preview').contentDocument;
  const block=paragraph?doc.querySelector('[data-block-id="'+CSS.escape(position)+'"]'):doc.querySelector('[data-format-part="'+CSS.escape(position)+'"]');
  const card=block?.closest('[data-format-component]');
  if(paragraph){
   alignment(position);insertMenu(position);
   action('删除当前段落',()=>removeFormatPart(block?.dataset.formatPart||position,'all'));
  }else action('删除选中元素',()=>removeFormatPart(position,'all'));
  const parent=block?.parentElement?.closest('[data-format-part]');
  if(parent && (!card || card.contains(parent))){
   action(paragraph?'选择局部组件':'扩大选区',()=>{
    formatMaterialTarget=parent.dataset.formatPart;formatImageLabel='局部组件';
    markFormatSelection(doc);renderFormatImageActions();
   });
  }
  if(card)action('选择整个卡片',()=>{
   formatMaterialTarget='component:'+card.dataset.formatComponent;formatImageLabel=card.dataset.componentLabel;
   markFormatSelection(doc);renderFormatImageActions();
  });
  return;
 }
 if(position.startsWith('component:')){
  const frame=document.getElementById('format-edit-preview');
  action('编辑文字',()=>{
   bar.querySelector('.component-text-fields')?.remove();
   const fields=document.createElement('div');
   fields.className='component-text-fields';
   const roots=[...frame.contentDocument.querySelectorAll('[data-format-component]')].filter(el=>el.dataset.formatComponent===component);
   const spans=roots.flatMap(el=>[...el.querySelectorAll('[data-edit-text]')]);
   for(const [i,span] of spans.entries()){
    const field=document.createElement('textarea');
    field.rows=span.textContent.length>45?3:1;
    field.setAttribute('aria-label','组件文字 '+(i+1));
    field.placeholder='输入组件文字';
    field.value=span.textContent;
    field.oninput=()=>{
     pendingFormatArticleImages[span.dataset.editText]={text:field.value};
     recordEditorChange(span.dataset.editText);
     span.textContent=field.value;
     span.style.whiteSpace='pre-line';
    };
    fields.append(field);
   }
   bar.append(fields);fields.querySelector('textarea')?.focus();
  });
  spacing();
  alignment(position);
  const more=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='更多操作';more.append(summary);bar.append(more);
  action('复制到下方',()=>{
   const clean=document.createElement('div');
   clean.innerHTML=applyFormatArticleImages(currentFormatBaseHtml||currentFormatHtml,pendingFormatArticleImages);
   const parts=[...clean.querySelectorAll('[data-format-component]')].filter(el=>el.dataset.formatComponent===component && el.parentElement.closest('[data-format-component]')?.dataset.formatComponent!==component);
   if(!parts.length)return;
   const id='copy-'+crypto.getRandomValues(new Uint32Array(2)).join('-');
   pendingFormatArticleImages.copies=[...(pendingFormatArticleImages.copies||[]),{id,source:component,html:parts.map(el=>el.outerHTML).join('')}];
   formatMaterialTarget='component:'+id;renderFormatImageManager();
   frame.addEventListener('load',()=>frame.contentDocument.querySelector('[data-format-component="'+id+'"]')?.scrollIntoView({block:'nearest'}),{once:true});
  },more);
  action('移除样式，保留文字',()=>removeFormatPart(position,'plain'),more);
  action('删除整个组件',()=>removeFormatPart(position,'all'),more);
  return;
 }
 const preview=document.getElementById('format-edit-preview')?.contentDocument;
 const asset=[...(preview?.querySelectorAll('[data-overlay-target]')||[])].find(el=>el.dataset.overlayTarget===position);
 if(asset)action('图上文字',()=>{
  if(bar.querySelector('textarea')){bar.querySelector('textarea').focus();return;}
  const field=document.createElement('textarea'),key='overlay:'+position;
  field.rows=1;field.placeholder='输入显示在图片上的文字';field.setAttribute('aria-label','图上文字');
  field.value=pendingFormatArticleImages[key]?.text||'';
  field.oninput=()=>{
   if(field.value.trim())pendingFormatArticleImages[key]={text:field.value};
   else delete pendingFormatArticleImages[key];
   recordEditorChange(key);
   setFormatImageOverlay(asset,field.value,pendingFormatArticleImages['align:overlay:'+position]);
  };
  bar.append(field);alignment('overlay:'+position);field.focus();
 });
 if(/^template-(image|bg)-/.test(position))action('删除图片',()=>removeFormatPart(position,'all'));
 action('从素材库选择',()=>openFormatMaterialPicker(position));
 action('本地上传',()=>chooseLocalFormatImage(position));
 if(pendingFormatArticleImages[position]){
  action('撤销用图',()=>clearFormatImage(position));
  if(['opening','ending'].includes(position)){
   const isDefault=getFormatDefaultImages()[position]?.id===pendingFormatArticleImages[position].id;
   action(isDefault?'取消默认':'设为默认',()=>isDefault?clearFormatDefaultImage(position):setFormatDefaultImage(position));
  }
 }
}
function markFormatSelection(doc){
 doc.querySelectorAll('[data-active]').forEach(el=>el.removeAttribute('data-active'));
 for(const el of doc.querySelectorAll('[data-edit-position],[data-block-id],[data-format-part]')){
  if([el.dataset.editPosition,el.dataset.blockId,el.dataset.formatPart].includes(formatMaterialTarget))el.setAttribute('data-active','');
 }
}
function renderFormatImageManager() {
 recordEditorChange();
 const frame=document.getElementById('format-edit-preview');
 const scroll=frame.contentDocument?.scrollingElement?.scrollTop||0;
 const html=applyFormatArticleImages(currentFormatBaseHtml||currentFormatHtml,pendingFormatArticleImages,true);
 renderFormatImageActions();
 frame.onload=()=>{
  const doc=frame.contentDocument;
  if(!doc)return;
  renderFormatImageActions();
  doc.scrollingElement.scrollTop=scroll;
  markFormatSelection(doc);
  doc.addEventListener('focusout',()=>{typingGroup='';});
  const plus=doc.createElement('button');
  plus.type='button';plus.textContent='＋';plus.hidden=true;
  plus.style.cssText='position:fixed;z-index:10;width:28px;height:28px;border:1px solid #ad790e;border-radius:50%;color:#654500;background:#fff8df;cursor:pointer';
  plus.setAttribute('aria-label','在此段后插入');doc.body.append(plus);
  let hovered;
  function place(block){
   hovered=block;
   if(!block){plus.hidden=true;return;}
   const rect=block.getBoundingClientRect();
   plus.hidden=rect.bottom<0 || rect.bottom>doc.documentElement.clientHeight+12;
   plus.style.top=Math.max(0,rect.bottom-14)+'px';
   plus.style.left=Math.max(0,Math.min(doc.documentElement.clientWidth-30,rect.right-24))+'px';
  }
  doc.addEventListener('pointerover',e=>{if(e.target!==plus)place(e.target.closest('[data-block-id]'));});
  doc.addEventListener('scroll',()=>place(hovered),{passive:true});
  plus.onclick=()=>{
   if(!hovered)return;
   formatMaterialTarget=hovered.dataset.blockId;formatImageLabel='当前段落';
   markFormatSelection(doc);renderFormatImageActions();
   const menu=document.querySelector('#format-image-manager-list [data-insert-menu]');
   menu?.focus();try{menu?.showPicker();}catch{}
  };
  function select(target) {
   if(!target)return;
   formatMaterialTarget=target.dataset.editPosition;
   formatImageLabel=target.getAttribute('aria-label');
   doc.querySelector('[data-active]')?.removeAttribute('data-active');
   markFormatSelection(doc);
   renderFormatImageActions();
   document.querySelector('#format-image-manager-list button')?.focus({preventScroll:true});
  }
  doc.addEventListener('focusin',event=>{
   if(!event.target.matches('[data-edit-text]'))return;
   formatMaterialTarget=event.target.dataset.editBlock||'';
   formatImageLabel='当前段落';
   place(event.target.closest('[data-block-id]'));markFormatSelection(doc);
   renderFormatImageActions();
  });
  doc.addEventListener('input',event=>{
   const span=event.target.closest('[data-edit-text]');
   if(span)pendingFormatArticleImages[span.dataset.editText]={text:span.innerText.replace(/\r\n/g,'\n')};
   if(span)recordEditorChange(span.dataset.editText);
  });
  doc.addEventListener('click',event=>{
   if(event.target===plus || event.target.closest('[data-edit-text]'))return;
   event.preventDefault();
   const target=event.target.closest('[data-edit-position]');
   const part=event.target.closest('[data-format-part]');
   if(part && (!target || target.dataset.editPosition.startsWith('component:'))){
    formatMaterialTarget=part.dataset.formatPart;formatImageLabel='局部组件';
    markFormatSelection(doc);renderFormatImageActions();
   }else select(target);
  });
  doc.addEventListener('keydown',event=>{
   if(['Enter',' '].includes(event.key)&&event.target.matches('img[data-edit-position],[data-format-component][data-edit-position]')){
    event.preventDefault();select(event.target);
   }
  });
 };
 frame.srcdoc='<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{max-width:560px;margin:0 auto;padding:16px;background:white;color:#222;font:16px/1.65 system-ui,sans-serif}img{max-width:100%}[data-edit-text]{cursor:text}[data-edit-text]:empty::before{content:"输入文字";color:#767676}[data-edit-text]:is(:hover,:focus){outline:2px solid #bd7d0e;outline-offset:2px}[data-edit-position]{cursor:pointer}[data-edit-position]:is(:hover,:focus-visible),[data-active]{outline:3px solid #bd7d0e;outline-offset:-2px}button[data-edit-position]{display:block;position:relative;z-index:1;margin:6px auto;padding:5px 12px;border:1px solid #d3bc85;border-radius:6px;background:#fff9e9;color:#644707;font:13px/1.5 system-ui}</style>'+html;
}
function openFormatImageManager() {
 if(!currentFormatHtml){alert('请先完成排版');return;}
 formatPast=[];formatFuture=[];formatSnapshot={...formatArticleImages};typingGroup='';updateEditorHistory();
 formatMaterialTarget='';formatImageLabel='';pendingFormatArticleImages={...formatArticleImages};
 document.getElementById('format-material-title').textContent='编辑图文';
 document.getElementById('format-image-manager-view').classList.remove('hidden');
 document.getElementById('format-material-library-view').classList.add('hidden');
 renderFormatImageManager();
 document.getElementById('format-material-modal').style.display='flex';
}
function clearFormatImage(position) {pendingFormatArticleImages[position]=null;renderFormatImageManager();}
async function ensureFormatWechatConfigured(){
 try{
  const response=await apiFetch(API_BASE+'/settings',{cache:'no-store'});const data=await response.json();
  if(response.ok&&data.success&&data.data?.wechatAppId&&data.data?.wechatAppSecretConfigured)return true;
 }catch(_){ }
 alert('请先在设置中配置微信公众号 AppID 和 AppSecret');return false;
}
async function chooseLocalFormatImage(position){
 if(!await ensureFormatWechatConfigured())return;
 formatMaterialTarget=position;
 const input=document.getElementById('format-local-upload');if(!input)return;
 input.value='';input.click();
}
async function uploadLocalFormatImage(event){
 const input=event?.target,file=input?.files?.[0];if(!file)return;
 if(file.size>10*1024*1024){alert('上传失败：图片不能超过 10 MB');input.value='';return;}
 const position=formatMaterialTarget;
 const pending=pendingFormatArticleImages;
 const slot={label:formatImageLabel};
 const title=document.getElementById('format-material-title');const previous=title?.textContent||'图片管理';
 if(title)title.textContent=`正在上传${slot?.label||'图片'}…`;
 try{
  const body=new FormData();body.append('media',file,file.name);
  const response=await apiFetch(API_BASE+'/wechat/upload',{method:'POST',body});
  const raw=await response.text();let data;
  try{data=raw?JSON.parse(raw):{};}
  catch(_){
   if(response.status===413||/request entity too large|content too large/i.test(raw))throw new Error('图片超过服务器上传限制，请将 Nginx 的 client_max_body_size 调整为 10m');
   throw new Error(`服务器返回了非 JSON 内容（HTTP ${response.status}），请检查 Nginx 和 Node 服务日志`);
  }
  if(!response.ok||!data.success)throw new Error(data.error||`上传失败（HTTP ${response.status}）`);
  const mediaId=data.data?.media_id;if(!mediaId)throw new Error('公众号素材库未返回图片编号');
  if(pending!==pendingFormatArticleImages)return;
  pending[position]={id:mediaId,url:`${API_BASE}/wechat/material/${encodeURIComponent(mediaId)}`,sourceUrl:data.data?.url||'',name:file.name};
  renderFormatImageManager();
 }catch(error){alert(`上传失败：${error.message}`);}
 finally{if(title)title.textContent=previous;if(input)input.value='';}
}
async function openFormatMaterialPicker(position) {
 if(!await ensureFormatWechatConfigured())return;
 formatMaterialTarget=position;
 const slot={label:formatImageLabel};
 document.getElementById('format-material-title').textContent=`选择${slot?.label||'文章图片'}`;
 document.getElementById('format-image-manager-view').classList.add('hidden');
 document.getElementById('format-material-library-view').classList.remove('hidden');
 await loadFormatMaterials(true,false);
}
function closeFormatMaterialPicker(){document.getElementById('format-material-modal').style.display='none';}
function backToFormatImageManager(){document.getElementById('format-material-title').textContent='编辑图文';document.getElementById('format-material-library-view').classList.add('hidden');document.getElementById('format-image-manager-view').classList.remove('hidden');renderFormatImageManager();}
async function loadFormatMaterials(force=false,append=false) {
 const container=document.getElementById('format-material-list');
 if(!container||formatMaterialLoading)return;
 formatMaterialLoading=true;
 const button=document.getElementById('format-material-load-more-btn');
 if(button){button.disabled=true;button.textContent='加载中…';}
 if(!append){formatMaterialOffset=0;formatMaterialTotal=0;container.innerHTML='<div class="loading">加载素材库...</div>';}
 try{
  const params=new URLSearchParams({offset:String(formatMaterialOffset),count:String(MATERIAL_PAGE_SIZE)});
  if(force)params.set('t',String(Date.now()));
  const response=await apiFetch(`${API_BASE}/wechat/materials?${params}`,{cache:'no-store'});
  const data=await response.json();
  if(!response.ok||!data.success)throw new Error(data.error||`服务器错误 ${response.status}`);
  const images=Array.isArray(data.data?.images)?data.data.images:[];
  const html=images.map(img=>{
   const proxyUrl=`${API_BASE}/wechat/material/${encodeURIComponent(img.media_id)}`;
   return `<div class="material-item" data-id="${escapeHtml(img.media_id)}" data-url="${escapeHtml(proxyUrl)}" data-source-url="${escapeHtml(img.url||'')}" data-name="${escapeHtml(img.name||'未命名')}" onclick="selectFormatMaterial(this)"><img src="${escapeHtml(proxyUrl)}" alt="${escapeHtml(img.name||'未命名')}" loading="lazy"><span>${escapeHtml(img.name||'未命名')}</span></div>`;
  }).join('');
  if(append)container.insertAdjacentHTML('beforeend',html);else container.innerHTML=html||'<div class="message">素材库为空</div>';
  formatMaterialOffset+=images.length;formatMaterialTotal=Number(data.data?.total_count)||formatMaterialOffset;
 }catch(error){if(!append)container.innerHTML=`<div class="message message-error">加载失败：${escapeHtml(error.message)}</div>`;}
 finally{
  formatMaterialLoading=false;
  const hasMore=formatMaterialOffset<formatMaterialTotal;
  const wrap=document.getElementById('format-material-load-more-wrap');
  if(wrap)wrap.style.display=formatMaterialTotal>0?'block':'none';
  if(button){button.disabled=!hasMore;button.textContent=hasMore?'加载更多':'已加载全部';}
  const info=document.getElementById('format-material-page-info');if(info)info.textContent=formatMaterialTotal?`已显示 ${formatMaterialOffset} / ${formatMaterialTotal} 张`:'';
 }
}
function loadMoreFormatMaterials(){return loadFormatMaterials(false,true);}
function selectFormatMaterial(element) {
 pendingFormatArticleImages[formatMaterialTarget]={id:element.dataset.id,url:element.dataset.url,sourceUrl:element.dataset.sourceUrl||'',name:element.dataset.name||'未命名素材'};
 backToFormatImageManager();
}
function setFormatImageOverlay(asset,text,alignment='center'){
 const photo=asset.tagName==='IMG';
 let host=photo?asset.parentElement:asset;
 if(photo && !host.hasAttribute('data-overlay-wrap')){
  if(!text.trim())return;
  host=asset.ownerDocument.createElement('span');
  host.setAttribute('data-overlay-wrap','');
  host.style.cssText='position:relative;display:inline-block;max-width:100%;vertical-align:middle;';
  // Keep percentage sizing and grid placement relative to the original parent.
  for(const prop of ['width','display','margin','gridArea','alignSelf','justifySelf']){
   if(asset.style[prop])host.style[prop]=asset.style[prop];
  }
  if(host.style.display==='inline')host.style.display='inline-block';
  asset.before(host);host.append(asset);
  asset.style.cssText+=';display:block;width:100%;margin:0;';
 }
 let layer=host.querySelector(':scope > [data-overlay-layer]');
 if(!text.trim()){layer?.remove();return;}
 if(!layer){
  if(!host.style.position||host.style.position==='static')host.style.position='relative';
  layer=host.ownerDocument.createElement('span');layer.setAttribute('data-overlay-layer','');
  layer.style.cssText='position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 6%;box-sizing:border-box;pointer-events:none;white-space:pre-line;overflow-wrap:anywhere;line-height:1.25;font-weight:700;'+(photo?'color:white;text-shadow:0 1px 4px #222;':'color:inherit;');
  host.append(layer);
 }
 layer.textContent=text;
 layer.style.textAlign=alignment;
 layer.style.justifyContent=({left:'flex-start',right:'flex-end'})[alignment]||'center';
}
const formatInsertTypes={image:'图片',heading:'小标题',body:'正文',quote:'引用',divider:'分隔线'};
function applyFormatArticleImages(html, images=formatArticleImages, editing=false) {
 const imageSection=(position,item)=>item?`<section data-article-image="${position}" style="margin:20px 0;text-align:center;"><img src="${escapeHtml(item.sourceUrl||item.url)}" data-preview-src="${escapeHtml(item.url)}" data-media-id="${escapeHtml(item.id)}" alt="${escapeHtml(item.name||'文章配图')}" style="display:block;width:100%;max-width:100%;height:auto;margin:0 auto;" /></section>`:'';
 const root=document.createElement('div');root.innerHTML=html;
 // Index copies after original content; moving them later preserves saved edit keys.
 const copies=[];
 for(const copy of images.copies||[]){
  const fragment=document.createElement('template');fragment.innerHTML=copy.html;
  const parts=[...fragment.content.children];
  for(const part of parts){
   for(const el of [part,...part.querySelectorAll('[data-format-component]')])el.dataset.formatComponent=copy.id;
   for(const el of [part,...part.querySelectorAll('[data-image-slot],[data-article-image]')]){
    el.removeAttribute('data-image-slot');el.removeAttribute('data-article-image');
   }
   root.append(part);
  }
  copies.push({source:copy.source,parts});
 }
 // Index before inserting editor controls or applying deletions; saved targets
 // remain the same in preview, export, and when several siblings are removed.
 const parts=[...root.querySelectorAll('section,div,p,h1,h2,h3,h4,h5,h6,blockquote,figure,figcaption,li,hr')];
 if(editing)parts.forEach((el,index)=>{el.dataset.formatPart='part:'+index;});
 const anchors=formatParagraphAnchors(root);
 // Older imported layouts may contain an empty title span beside an illustration.
 const emptyFields=[...root.querySelectorAll('[data-format-component] p:empty,[data-format-component] p span:empty,[data-format-empty]')];
 const textWalker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 const runs=[];
 while(textWalker.nextNode()){
  const node=textWalker.currentNode;
  if(node.textContent.trim() && !node.parentElement.closest('svg,style,script,button,textarea,[data-image-slot]:not(img)'))runs.push(node);
 }
 const blockIds=new Map(),blocksById=new Map();
 function prepareText(node,key){
  const component=node.parentElement.closest('[data-format-component]')?.dataset.formatComponent;
  const block=node.parentElement.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,td,th,section,div');
  const blockId=blockIds.get(block)||'block:'+key;
  if(editing && block && block!==root)block.dataset.blockId=blockId;
  blockIds.set(block,blockId);blocksById.set(blockId,block);
  const align=images['align:'+blockId]||images['align:component:'+component]||images['align:article'];
  if(block && block!==root && ['left','center','right'].includes(align))block.style.textAlign=align;
  const inset=images['inset:'+component]??images['inset:article'];
  if(Number.isInteger(inset)&&inset>=0&&inset<=32){
   const paragraph=node.parentElement.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,td,th,section,div');
   if(paragraph && paragraph!==root){
    paragraph.style.paddingLeft=inset+'px';paragraph.style.paddingRight=inset+'px';
    paragraph.style.boxSizing='border-box';
   }
  }
  const changed=Object.hasOwn(images[key]||{},'text');
  if(!editing && !changed)return;
  const span=document.createElement('span');
  span.textContent=changed?images[key].text:node.textContent;
  if(changed)span.style.whiteSpace='pre-line';
  if(editing){
   span.dataset.editText=key;
   span.dataset.editBlock=blockId;
   span.contentEditable='plaintext-only';
   span.tabIndex=0;span.setAttribute('role','textbox');
   span.setAttribute('aria-label','编辑文章文字');
  }
  node.replaceWith(span);
 }
 runs.forEach((node,index)=>prepareText(node,'text:'+index));
 emptyFields.forEach((el,index)=>{
  const key='empty-text:'+index;
  if(!editing && !images[key])return;
  const node=document.createTextNode('');el.append(node);prepareText(node,key);
 });
 const seenGroups=new Set();
 for(const el of root.querySelectorAll('[data-format-component]')){
  const id=el.dataset.formatComponent;
  if(seenGroups.has(id))continue;
  seenGroups.add(id);
  const key='added-text:'+id;
  const hasFields=[...root.querySelectorAll('[data-format-component]')].some(part=>part.dataset.formatComponent===id && (part.textContent.trim()||part.querySelector('[data-edit-text]')));
  if((editing && !hasFields)||images[key]?.text){
   const p=document.createElement('p'),node=document.createTextNode('');
   p.append(node);
   if(el.matches('img,hr,br,svg,p,h1,h2,h3,h4,h5,h6')){const wrapper=document.createElement('section');wrapper.dataset.formatComponent=id;wrapper.dataset.componentLabel=el.dataset.componentLabel;el.after(wrapper);wrapper.append(p);}
   else el.append(p);
   prepareText(node,key);
  }
 }
 function control(position,label) {
  const button=document.createElement('button');
  button.type='button';button.dataset.editPosition=position;
  button.setAttribute('aria-label',label);button.textContent=label;
  return button;
 }
 function editableImage(img,position,label) {
  img.dataset.editPosition=position;img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label',label);
 }
 const backgrounds=[...root.querySelectorAll('[style]')].filter(el=>el.style.backgroundImage.includes('url('));
 backgrounds.forEach((element,index)=>{
  const key='template-bg-'+(index+1),item=images[key];
  if(item?.removed){element.style.backgroundImage='none';delete element.dataset.previewBg;return;}
  if(item){
   element.style.backgroundImage='url('+JSON.stringify(item.sourceUrl||item.url)+')';
   element.dataset.previewBg=item.url;
  }
  if(editing){
   element.dataset.overlayTarget=key;
   if(!element.style.position||element.style.position==='static')element.style.position='relative';
   const button=control(key,'编辑背景图 '+(index+1));
   button.style.cssText='position:absolute;right:0;top:0;margin:0;';
   element.prepend(button);
  }
  if(images['overlay:'+key]?.text)setFormatImageOverlay(element,images['overlay:'+key].text,images['align:overlay:'+key]);
 });
 const nativeImages=[...root.querySelectorAll('img')];
 nativeImages.forEach((img,index)=>{
  const key=img.dataset.imageSlot||'template-image-'+(index+1);
  const item=images[key];
  if(item?.removed){img.remove();return;}
  if(item){
   img.src=item.sourceUrl||item.url;img.dataset.previewSrc=item.url;img.dataset.mediaId=item.id;
   img.alt=item.name||'文章配图';img.removeAttribute('srcset');img.removeAttribute('data-src');
  }
  if(editing){img.dataset.overlayTarget=key;editableImage(img,key,img.dataset.imageLabel||'更换图片 '+(index+1));}
  if(images['overlay:'+key]?.text)setFormatImageOverlay(img,images['overlay:'+key].text,images['align:overlay:'+key]);
 });
 root.querySelectorAll('[data-image-slot]:not(img)').forEach(element=>{
  const key=element.dataset.imageSlot;
  if(images[key])element.outerHTML=imageSection(key,images[key]);
  else if(editing)element.replaceWith(control(key,element.dataset.imageLabel||'添加图片'));
 });
 anchors.forEach((element,index)=>{
  const key='paragraph-'+(index+1);
  if(images[key])element.insertAdjacentHTML('afterend',imageSection(key,images[key]));
 });
 const insertionTails=new Map();
 for(const {id,type,after} of images.insertions||[]){
  if(!Object.hasOwn(formatInsertTypes,type))continue;
  const section=document.createElement('section');
  section.dataset.formatComponent=id;section.dataset.componentLabel=formatInsertTypes[type];
  const content=document.createElement({image:'section',heading:'h3',body:'p',quote:'blockquote',divider:'hr'}[type]);
  section.append(content);
  section.style.margin='16px 0';
  if(type==='quote')content.style.cssText='margin:0;padding:8px 16px;border-left:3px solid currentColor';
  const anchor=insertionTails.get(after)||blocksById.get(after);
  if(anchor && anchor!==root && root.contains(anchor))anchor.after(section);
  else root.append(section);
  insertionTails.set(after,section);
  if(type==='image'){
   if(images[id])content.innerHTML=imageSection(id,images[id]);
   else if(editing)content.append(control(id,'选择图片'));
   else section.remove();
  }else if(type!=='divider'){
   const node=document.createTextNode(formatInsertTypes[type]);
   content.append(node);prepareText(node,'insert-text:'+id);
  }
 }
 // Apply structural edits last so image and paragraph indices remain stable.
 for(const {source,parts} of copies){
  const originals=[...root.querySelectorAll('[data-format-component]')].filter(el=>el.dataset.formatComponent===source && el.parentElement.closest('[data-format-component]')?.dataset.formatComponent!==source);
  if(originals.length)originals.at(-1).after(...parts);
 }
 parts.forEach((el,index)=>{if(images['part:'+index]?.removed)el.remove();});
 for(const [key,block] of blocksById){
  if(block!==root && images[key]?.removed)block?.remove();
 }
 root.querySelectorAll('[data-format-component]').forEach(element=>{
  const key='component:'+element.dataset.formatComponent;
  const mode=images[key]?.removed;
  if(mode==='all'){element.remove();return;}
  if(mode==='plain'){
   element.querySelectorAll('button[data-edit-position]').forEach(button=>button.remove());
   const block=document.createDocumentFragment();
   const walker=document.createTreeWalker(element,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
   let paragraph=document.createElement('p');
   function flush(){
    if(paragraph.hasChildNodes())block.append(paragraph);
    paragraph=document.createElement('p');
   }
   while(walker.nextNode()){
    const node=walker.currentNode;
    if(node.nodeType===3){
     const editable=node.parentElement.closest('[data-edit-text]');
     if(editable)paragraph.append(editable.cloneNode(true));
     else paragraph.append(node.textContent);
    }else if(node.matches('[data-edit-text]:empty'))paragraph.append(node.cloneNode(true));
    else if(node.matches('p,br,li,section,div,h1,h2,h3,h4,h5,h6'))flush();
   }
   flush();element.replaceWith(block);return;
  }
  if(editing){
   if(!element.dataset.editPosition){
    element.dataset.editPosition=key; element.tabIndex=0;
    element.setAttribute('aria-label',element.dataset.componentLabel);
   }
  }
 });
 root.insertAdjacentHTML('afterbegin',imageSection('opening',images.opening));
 root.insertAdjacentHTML('beforeend',imageSection('ending',images.ending));
 root.querySelectorAll('[data-article-image] img').forEach(img=>{
  const key=img.closest('[data-article-image]').dataset.articleImage;
  if(editing)img.dataset.overlayTarget=key;
  if(images['overlay:'+key]?.text)setFormatImageOverlay(img,images['overlay:'+key].text,images['align:overlay:'+key]);
 });
 if(editing){
  if(!images.opening)root.prepend(control('opening','＋ 开头图片'));
  if(!images.ending)root.append(control('ending','＋ 结尾图片'));
  root.querySelectorAll('[data-article-image] img').forEach(img=>editableImage(img,img.closest('[data-article-image]').dataset.articleImage,'更换配图'));
  root.querySelectorAll('img[data-preview-src]').forEach(img=>img.src=img.dataset.previewSrc);
  root.querySelectorAll('[data-preview-bg]').forEach(el=>el.style.backgroundImage='url('+JSON.stringify(el.dataset.previewBg)+')');
 }
 return root.innerHTML;
}

async function applyFormatImageManagement() {
 formatArticleImages={...pendingFormatArticleImages};
 currentFormatHtml=applyFormatArticleImages(currentFormatBaseHtml||currentFormatHtml);
 document.getElementById('format-output').textContent=currentFormatHtml;
 renderFormatPreview(currentFormatHtml);
 closeFormatMaterialPicker();
 const input=document.getElementById('format-input')?.value||'';
 const {template,theme}=currentFormatSelection;
 await saveLatestCreation('format',input.slice(0,36)||'排版结果',{text:input},{template,theme,style:template==='outdoor'?'outdoor':theme,articleImages:formatArticleImages},{html:currentFormatHtml,baseHtml:currentFormatBaseHtml});
}

// 重新排版 - 清除输入和结果
function resetFormat() {
 const input = document.getElementById('format-input');
 if (input) input.value = '';

 studioFormatPicker.restore('business');

 const resultBox = document.getElementById('format-result');
 if (resultBox) resultBox.classList.add('hidden');

 const outputDiv = document.getElementById('format-output');
 if (outputDiv) outputDiv.innerHTML = '';

 const previewIframe = document.getElementById('format-preview-iframe');
 if (previewIframe) previewIframe.srcdoc = '';

 document.querySelectorAll('.tab-switch .format-tab-btn').forEach(btn => {
 btn.classList.remove('active');
 });
 const previewBtn = document.querySelector('.tab-switch .format-tab-btn[data-tab="preview"]');
 if (previewBtn) previewBtn.classList.add('active');

 currentFormatHtml = '';
 currentFormatBaseHtml = '';
 formatArticleImages={opening:null,ending:null};
 isFormatting = false;
}

/**
 * ★ 改动 7：排版助手增加 fallback 逻辑
 * 优先使用后端 API，失败时使用本地 applyFormat 函数
 */
function formatArticle() {
 if (isFormatting) return;

 const input = document.getElementById('format-input').value.trim();
 const {template,theme:selectedTheme}=studioFormatPicker.selection;
 const style = template === 'outdoor' ? 'outdoor' : selectedTheme;
 const resultBox = document.getElementById('format-result');
 const outputDiv = document.getElementById('format-output');
 const previewContainer = document.getElementById('format-preview');
 const previewIframe = document.getElementById('format-preview-iframe');

 if (!input) {
 alert('请输入需要排版的文本内容');
 return;
 }

 isFormatting = true;

 document.getElementById('format-expand').disabled = true;
 if (resultBox) resultBox.classList.remove('hidden');
 if (outputDiv) {
 outputDiv.style.display = 'none';
 outputDiv.innerHTML = '<div class="loading">AI 排版中...</div>';
 }
 if (previewContainer) previewContainer.style.display = 'block';
 if (previewIframe) previewIframe.srcdoc = `<!DOCTYPE html><html><head><style>
 body{margin:0;background:#fff;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;}
 .loading{text-align:center;padding:40px 20px;color:#64748b;font-size:14px;}
 .loading::after{content:'';display:inline-block;width:7px;height:7px;margin-left:12px;vertical-align:middle;background:#f4b83f;box-shadow:12px 0 0 rgba(244,184,63,.25),24px 0 0 rgba(244,184,63,.25);animation:pixelMangoLoading 1s steps(1,end) infinite;}
 @keyframes pixelMangoLoading{0%{box-shadow:12px 0 0 rgba(244,184,63,.25),24px 0 0 rgba(244,184,63,.25)}33%{box-shadow:12px 0 0 #f4b83f,24px 0 0 rgba(244,184,63,.25)}66%,100%{box-shadow:12px 0 0 #f4b83f,24px 0 0 #f4b83f}}
 </style></head><body><div class="loading">AI 排版中...</div></body></html>`;

 document.querySelectorAll('.tab-switch .format-tab-btn').forEach(btn => {
 btn.classList.remove('active');
 });
 const previewBtn = document.querySelector('.tab-switch .format-tab-btn[data-tab="preview"]');
 if (previewBtn) previewBtn.classList.add('active');

 // 尝试调用后端 API
 console.log('🔄 开始调用排版API:', API_BASE + '/format');
 const imported=selectedTheme.startsWith('import-');
 const formatting=imported ? studioFormatPicker.renderImported(selectedTheme,input).then(html=>({success:true,data:{html}})) : apiFetch(API_BASE + '/format', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ text: input, style, template, theme: selectedTheme })
 })
 .then(res => {
 console.log('📥 响应状态:', res.status);
 if (!res.ok) throw new Error('后端服务不可用 (HTTP ' + res.status + ')');
 return res.json();
 });
 formatting.then(data => {
 console.log('📦 API返回数据:', data);
 if (data.success) {
 currentFormatSelection={template,theme:selectedTheme};
 currentFormatBaseHtml = normalizeFormatImageSlots(data.data.html);
 formatArticleImages=getFormatDefaultImages();
 currentFormatHtml = applyFormatArticleImages(currentFormatBaseHtml);
 if (outputDiv) outputDiv.textContent = currentFormatHtml;
 renderFormatPreview(currentFormatHtml);
 saveLatestCreation('format', input.slice(0, 36) || '排版结果', { text:input }, { template, theme:selectedTheme, style, articleImages:formatArticleImages }, { html:currentFormatHtml,baseHtml:currentFormatBaseHtml });
 } else {
 throw new Error(data.error || '排版失败');
 }
 })
 .catch(err => {
 if(imported){alert(err.message);if(previewIframe)previewIframe.srcdoc='<p>导入模板排版失败，请重新选择模板。</p>';return;}
 console.warn('后端排版失败，使用本地 fallback:', err.message);
 // ★ 使用本地 applyFormat 函数作为 fallback
 try {
 const localHtml = normalizeFormatImageSlots(applyFormat(input, selectedTheme, { template }));
 currentFormatSelection={template,theme:selectedTheme};
 currentFormatBaseHtml=localHtml;formatArticleImages=getFormatDefaultImages();
 currentFormatHtml = applyFormatArticleImages(localHtml);
 if (outputDiv) outputDiv.textContent = currentFormatHtml;
 renderFormatPreview(currentFormatHtml);
 saveLatestCreation('format', input.slice(0, 36) || '排版结果', { text:input }, { template, theme:selectedTheme, style, fallback:true, articleImages:formatArticleImages }, { html:currentFormatHtml,baseHtml:currentFormatBaseHtml });
 // 在结果框提示使用了本地模式
 const resultHeader = resultBox?.querySelector('.result-header h3');
 if (resultHeader) {
 resultHeader.textContent = '排版结果 (本地模式)';
 }
 } catch (localErr) {
 console.error('本地排版也失败了:', localErr);
 if (outputDiv) outputDiv.textContent = '排版失败：' + localErr.message;
 if (previewIframe) previewIframe.srcdoc = '<div style="padding:20px;color:#e74c3c;">排版失败：' + localErr.message + '</div>';
 }
 })
 .finally(() => {
 isFormatting = false;
 });
}

function renderFormatPreview(html) {
 const previewIframe = document.getElementById('format-preview-iframe');
 if (!previewIframe) return;
 document.getElementById('format-expand').disabled = !html;
 previewIframe.srcdoc = formatPreviewDocument(html);
}
function openFormatReader() {
 if (!currentFormatHtml) return;
 const reader=document.getElementById('format-reader');
 const frame=reader.querySelector('iframe');
 frame.srcdoc=formatPreviewDocument(currentFormatHtml,true);
 reader.showModal();
 reader.addEventListener('close',()=>frame.removeAttribute('srcdoc'),{once:true});
}
function formatPreviewDocument(html, mobile=false) {
 const previewRoot=document.createElement('div');
 previewRoot.innerHTML=html;
 previewRoot.querySelectorAll('img[data-preview-src]').forEach(img=>img.setAttribute('src',img.getAttribute('data-preview-src')));
 previewRoot.querySelectorAll('[data-preview-bg]').forEach(el=>el.style.backgroundImage='url('+JSON.stringify(el.dataset.previewBg)+')');
 const previewHtml=previewRoot.innerHTML;
 return `
 <!DOCTYPE html>
 <html>
 <head>
 <meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <style>
 * { box-sizing: border-box; }
 body { 
 margin: 0; 
 padding: 20px; 
 font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
 background: #f5f5f5;
 }
 .preview-wrapper {
 background: white;
 max-width: 100%;
 margin: 0 auto;
 padding: 24px;
 border-radius: 8px;
 box-shadow: 0 2px 8px rgba(0,0,0,0.1);
 }
 ${getTemplateStyles()}
 ${mobile ? "body{padding:0;background:white}.preview-wrapper{padding:16px;border-radius:0;box-shadow:none;overflow-wrap:anywhere}" : ""}
 </style>
 </head>
 <body>
 <div class="preview-wrapper">
 ${previewHtml}
 </div>
 </body>
 </html>
 `;
}

function getTemplateStyles() {
 return `
 h1, h2, h3, p, blockquote, strong { font-family: inherit; }
 h1, h2, h3, p, blockquote, strong { color: inherit; }
 blockquote { margin: 24px 0; padding: 18px 24px; }
 ul, ol { padding-left: 28px; line-height: 1.9; margin-bottom: 20px; }
 li { margin-bottom: 6px; }
 strong { font-weight: 700; }
 img { max-width: 100%; height: auto; }
 .format-wenyi h1 { font-family:serif;font-weight:400;letter-spacing:4px;text-align:center;border:none;color:#6b5b4f; }
 .format-wenyi h2 { font-family:serif;font-weight:400;text-align:center;border:none;border-bottom:1px solid #d4c4b0;color:#8b7355; }
 .format-magazine h1 { text-align:left;border:none;border-bottom:5px solid #68b0ab;color:#16324f; }
 .format-magazine h2 { border:none;background:#eaf6f5;color:#16324f;padding:9px 14px;border-radius:4px; }
 .format-lifestyle h1 { text-align:center;border:none;color:#5d4037;letter-spacing:3px; }
 .format-lifestyle h2 { border:none;border-bottom:2px solid #e7c8a0;color:#8d5b4c;padding-bottom:9px; }
 .format-news h1 { text-align:left;border:none;border-top:7px solid #e63946;color:#151515;padding-top:16px; }
 .format-news h2 { border:none;background:#e63946;color:#fff;padding:8px 13px;display:inline-block; }
 `;
}

function switchFormatTab(tab) {
 const previewContainer = document.getElementById('format-preview');
 const outputDiv = document.getElementById('format-output');
 const tabBtns = document.querySelectorAll('.tab-switch .format-tab-btn');

 tabBtns.forEach(btn => {
 btn.classList.remove('active');
 if (btn.dataset.tab === tab) {
 btn.classList.add('active');
 }
 });

 if (tab === 'preview') {
 if (previewContainer) previewContainer.style.display = 'block';
 if (outputDiv) outputDiv.style.display = 'none';
 if (currentFormatHtml) {
 renderFormatPreview(currentFormatHtml);
 }
 } else {
 if (previewContainer) previewContainer.style.display = 'none';
 if (outputDiv) outputDiv.style.display = 'block';
 }
}

/**
 * ★ 改动 8：applyFormat 函数保留并增强，作为本地 fallback
 */
function localGeneralTheme(style){
 const themes={
 business:{primary:'#17324D',accent:'#2D6FA3',body:'#2F3B46',bg:'#F5F7FA',card:'#E9EFF4',border:'#AAB8C4',variant:'business'},
 geek:{primary:'#EAF6FF',accent:'#19C3E6',body:'#D4E1EC',bg:'#0B1220',card:'#132238',border:'#28506D',variant:'tech'},
 wenyi:{primary:'#496556',accent:'#8FA58F',body:'#4D5952',bg:'#F8FAF6',card:'#F2F5EF',border:'#CAD5C7',font:"'Noto Serif SC','Songti SC',SimSun,serif",variant:'literary'},
 magazine:{primary:'#16324F',accent:'#49A6A1',body:'#334E68',bg:'#FFFFFF',card:'#EAF6F5',border:'#9FD1CE'},
 lifestyle:{primary:'#553A2E',accent:'#D96C3B',body:'#554840',bg:'#FFF9F1',card:'#F8E4CF',border:'#DDBA98',font:"'LXGW WenKai',KaiTi,'Microsoft YaHei',sans-serif",variant:'warm'},
 news:{primary:'#151515',accent:'#E63946',body:'#262626',bg:'#FFFFFF',card:'#F5F5F5',border:'#E3A5AA'}
 };
 return themes[style]||themes.business;
}

function useReviseForFormat() {
 const output=document.getElementById('revise-output');
 const text=(output?.innerText||output?.textContent||'').trim();
 if(!text)return alert('没有可用于排版的改写结果');
 const formatInput=document.getElementById('format-input');
 if(formatInput)formatInput.value=text;
 document.querySelector('.nav-item[data-tab="format"]')?.click();
 formatInput?.focus();
 window.scrollTo({top:0,behavior:'smooth'});
}

function useWritingForRevise(source='article') {
 const output=source==='khazix'?document.getElementById('khazix-article'):document.getElementById('article-content');
 const text=(output?.innerText||output?.textContent||'').trim();
 if(!text)return alert('没有可用于改写的写作结果');
 const reviseInput=document.getElementById('revise-input');if(reviseInput)reviseInput.value=text;
 openPanel('revise');reviseInput?.focus();window.scrollTo({top:0,behavior:'smooth'});
}

function clearFormatInput(){
 const input=document.getElementById('format-input');if(!input||!input.value)return;
 if(!confirm('确定清除输入文本吗？'))return;
 input.value='';input.focus();
}

function useWritingForFormat(source = 'article') {
 const output=source==='khazix'?document.getElementById('khazix-article'):document.getElementById('article-content');
 const text=(output?.innerText||output?.textContent||'').trim();
 if(!text)return alert('没有可用于排版的写作结果');
 const formatInput=document.getElementById('format-input');
 if(formatInput)formatInput.value=text;
 document.querySelector('.nav-item[data-tab="format"]')?.click();
 formatInput?.focus();
 window.scrollTo({top:0,behavior:'smooth'});
}

function applyGeneralFormatLocal(text,style){
 const theme=localGeneralTheme(style),blocks=text.split(/\n\s*\n/).map(v=>v.trim()).filter(Boolean);
 const inlineHtml=value=>escapeHtml(value).replace(/\*\*(.+?)\*\*/g,theme.variant==='tech'?'<strong style="font-weight:700;color:#72E7FF;border-bottom:2px solid #567CFF;padding:0 2px;">$1</strong>':theme.variant==='business'?'<strong style="font-weight:700;color:#17324D;border-bottom:3px solid #A7C8E2;padding:0 2px;">$1</strong>':theme.variant==='warm'?'<strong style="font-weight:700;color:#A84E2B;background:#F3C9A6;padding:1px 4px;">$1</strong>':`<strong style="font-weight:700;color:${theme.accent};">$1</strong>`);
 if(blocks[0]&&blocks[0].length<50&&!/[。！？]$/.test(blocks[0]))blocks.shift();
 const font=theme.font||"-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif";
 let html=`<section style="margin:0;padding:26px 20px 38px;background:${theme.bg};color:${theme.body};font-family:${font};box-sizing:border-box;word-break:break-word;">`;
 let rootHeadingIndex=0;
 blocks.forEach((block,index)=>{
 const markdownImage=block.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
 if(markdownImage){
 const imageStyle=theme.variant==='literary'
 ?'display:block;width:92%;max-width:92%;height:auto;margin:0 4%;border:8px solid #fff;border-radius:0;box-shadow:0 5px 16px rgba(54,76,63,.12);box-sizing:border-box;'
 :theme.variant==='warm'
 ?'display:block;width:calc(100% - 8px);max-width:calc(100% - 8px);height:auto;margin:0 8px 8px 0;border:8px solid #FFFEFB;border-radius:0;box-shadow:8px 8px 0 #E9A56F;box-sizing:border-box;'
 :theme.variant==='business'
 ?'display:block;width:100%;max-width:100%;height:auto;margin:0;border:1px solid #AAB8C4;border-radius:0;box-sizing:border-box;'
 :theme.variant==='tech'
 ?'display:block;width:100%;max-width:100%;height:auto;margin:0;border:1px solid #28506D;border-radius:0;box-shadow:0 0 18px rgba(25,195,230,.12);box-sizing:border-box;'
 :'display:block;width:100%;max-width:100%;height:auto;margin:0;border-radius:8px;';
 html+=`<section style="margin:28px 0;text-align:center;"><img src="${escapeHtml(markdownImage[2])}" alt="${escapeHtml(markdownImage[1])}" style="${imageStyle}" /></section>`;return;
 }
 const plain=block.replace(/^#{1,3}\s*/,'');
 if(/^#{1,3}\s+/.test(block)||(plain.length<30&&!/[。！？]$/.test(plain))){
 const h2Style=theme.variant==='literary'
 ?`margin:36px 0 20px;padding:0 0 9px;color:${theme.primary};font-size:19px;line-height:1.5;font-weight:700;text-align:center;letter-spacing:3px;border-bottom:1px solid ${theme.accent};`
 :theme.variant==='warm'
 ?`margin:32px 0 17px;padding-left:0;color:${theme.primary};font-size:19px;line-height:1.45;font-weight:750;`
 :theme.variant==='business'
 ?`margin:32px 0 17px;padding:0 0 8px;color:${theme.primary};font-size:19px;line-height:1.45;font-weight:750;border-bottom:1px solid ${theme.border};`
 :theme.variant==='tech'
 ?`margin:32px 0 17px;padding:9px 14px;background:${theme.card};color:${theme.primary};font-size:18px;line-height:1.45;font-weight:750;border-left:4px solid ${theme.accent};border-right:4px solid #567CFF;`
 :`margin:30px 0 16px;padding-left:14px;color:${theme.primary};font-size:19px;line-height:1.5;font-weight:750;border-left:4px solid ${theme.accent};`;
 const headingNumber=String(rootHeadingIndex+=1).padStart(2,'0');
 const marker=theme.variant==='business'||theme.variant==='tech'?`<span style="display:inline-block;min-width:38px;margin-right:8px;color:${theme.accent};font-family:Consolas,monospace;font-size:18px;font-weight:700;line-height:1;vertical-align:baseline;">${headingNumber}</span>`:theme.variant==='warm'?`<span style="display:inline-block;margin-right:10px;color:${theme.accent};vertical-align:baseline;">●</span>`:'';
 html+=`<h2 style="${h2Style}">${marker}${escapeHtml(plain)}</h2>`;
 }else if(index===0){
 const leadStyle=theme.variant==='literary'
 ?`margin:0 6px 30px;padding:18px 4px;background:transparent;color:${theme.body};border-top:1px solid ${theme.border};border-bottom:1px solid ${theme.border};box-sizing:border-box;`
 :theme.variant==='warm'
 ?`margin:0 0 28px;padding:19px 21px;background:${theme.card};color:${theme.body};border-left:5px solid ${theme.accent};box-sizing:border-box;`
 :theme.variant==='business'
 ?`margin:0 0 28px;padding:18px 20px;background:${theme.card};color:${theme.body};border-left:5px solid ${theme.accent};box-sizing:border-box;`
 :theme.variant==='tech'
 ?`margin:0 0 28px;padding:18px 20px;background:${theme.card};color:${theme.body};border:1px solid ${theme.border};border-left:4px solid ${theme.accent};box-sizing:border-box;`
 :`margin:0 0 26px;padding:17px 20px;background:${theme.card};color:${theme.body};border:1px solid ${theme.border};border-radius:6px;box-sizing:border-box;`;
 html+=`<section style="${leadStyle}"><p style="margin:0;font-size:16px;line-height:${theme.variant==='literary'?'2.15':'1.95'};text-align:justify;">${inlineHtml(block).replace(/\n/g,'<br>')}</p></section>`;
 }else{
 html+=`<p style="margin:${theme.variant==='literary'?'20px 6px':'16px 0'};color:${theme.body};font-size:16px;line-height:${theme.variant==='literary'?'2.15':'1.95'};text-align:justify;letter-spacing:.3px;">${inlineHtml(block).replace(/\n/g,'<br>')}</p>`;
 }
 });return html+'</section>';
}

function applyOutdoorLocalTheme(html,style){
 const themes={
 efficient:{colors:['#F7FAF8','#263C34','#B9D8C8','#145C43','#168B62','#E1F2E9','#214A3A','#D5F0E3','#164B38'],pbg:'#FFFFFF',ptext:'#263C34',pborder:'#D5E8DE',titleDecoration:'',radius:'4px',transform:'none',clip:'none',font:"-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif"},
 redEditorial:{colors:['#FFFFFF','#292929','#E4B7B7','#191919','#C9363E','#F7F3F2','#3A3030','#C9363E','#FFFFFF'],pbg:'#FFFFFF',ptext:'#292929',pborder:'#E5E5E5',titleDecoration:'',radius:'0',transform:'none',clip:'none',font:"-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif"},
 graphite:{colors:['#F7F6F3','#3E3E3C','#B9B7B1','#292A2C','#64666A','#EAE9E5','#373836','#303236','#F6F5F1'],pbg:'#F7F6F3',ptext:'#3E3E3C',pborder:'#D7D5CF',titleDecoration:'',radius:'0',transform:'none',clip:'none',font:"'Songti SC',SimSun,'Microsoft YaHei',serif"}
 ,moyuGreen:{colors:['#FFFFFF','#374151','#BBF7D0','#111827','#059669','#ECFDF5','#374151','#FFFBEB','#92400E'],pbg:'#FFFFFF',ptext:'#374151',pborder:'#E5E7EB',titleDecoration:'',radius:'12px',transform:'none',clip:'none',font:"-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif"}
 ,redWhite:{colors:['#FFFFFF','#374151','#FECACA','#111827','#DC2626','#FEF2F2','#3F3F46','#DC2626','#FFFFFF'],pbg:'#FFFFFF',ptext:'#374151',pborder:'#E5E7EB',titleDecoration:'',radius:'0',transform:'none',clip:'none',font:"-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif"}
 ,graphiteOriginal:{colors:['#FFFFFF','#3F3F46','#D4D4D8','#18181B','#52525B','#F4F4F5','#3F3F46','#27272A','#FAFAFA'],pbg:'#FFFFFF',ptext:'#3F3F46',pborder:'#E4E4E7',titleDecoration:'',radius:'0',transform:'none',clip:'none',font:"'Songti SC',SimSun,'Microsoft YaHei',serif"}
 };
 const theme=themes[style]||themes.efficient,keys=['#181918','#cfd4d7','#c9a84d','#a9d5e5','#f3cd68','#b8c7cc','#172126','#d8ceb9','#242424'];
 let result=keys.reduce((value,key,index)=>value.replaceAll(key,theme.colors[index]).replaceAll(key.toUpperCase(),theme.colors[index]),html).replaceAll('#e5bf5a',theme.colors[4]).replaceAll('#c8cdd1',theme.colors[1]).replaceAll('#cbd1d5',theme.colors[3]).replaceAll('#f8fbf5',theme.pbg).replaceAll('#cbd9c5',theme.pborder);
 result=result.replaceAll('[[TITLE_DECOR]]',theme.titleDecoration).replaceAll('[[THEME_FONT]]',theme.font).replaceAll('[[PARAGRAPH_TEXT]]',theme.ptext).replace('border-radius:0;transform:none;clip-path:none;',`border-radius:${theme.radius};transform:${theme.transform};clip-path:${theme.clip};`).replace("font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;",`font-family:${theme.font};`);
 return result;
}

function applyFormat(text, style, options={}) {
 if(options.template==='outdoor' && style==='xiumiBusinessBlue') throw new Error('简约商务企业蓝色需要排版服务，请稍后重试。');
 if(options.template==='outdoor'&&['graphitMinimal','sunlightJournal','minimalBlue','midnightGilt','inkScroll','seasaltSoda','oliveJournal','blackTicket'].includes(style))throw new Error('当前组件模板需要连接排版服务，请恢复连接后重试。');
 if (options.template === 'outdoor') return applyOutdoorLocalTheme(applyOutdoorFormat(text),style);
 return applyGeneralFormatLocal(text,style);
 /* 旧版降级逻辑保留在下方，便于回滚。 */
 const paragraphs = text.split(/\n\n+/).filter(p => p.trim());
 const lines = text.split('\n').filter(l => l.trim());

 let html = '';

 const styleClass = {
 'business': 'format-business',
 'geek': 'format-geek',
 'wenyi': 'format-wenyi',
 '文艺': 'format-wenyi',
 'magazine': 'format-magazine',
 'lifestyle': 'format-lifestyle',
 'news': 'format-news',
 'outdoor': 'format-outdoor'
 }[style] || 'format-business';

 html += `<div class="${styleClass}">`;

 if (lines.length > 0 && lines[0].length < 50 && !lines[0].match(/^[\d\.\、\,]/)) {
 html += `<h1>${escapeHtml(lines[0])}</h1>`;
 lines.shift();
 }

 const remainingLines = lines.join('\n');
 const remainingParagraphs = remainingLines.split(/\n\n+/).filter(p => p.trim());

 remainingParagraphs.forEach(p => {
 if (p.match(/^[\d\.\、\,]|^[-*•]/) || p.includes('：') && p.length < 100) {
 const items = p.split(/\n/).filter(l => l.trim());
 if (items.length > 1) {
 html += '<ul>';
 items.forEach(item => {
 html += `<li>${escapeHtml(item.replace(/^[\d\.\、\,\-\*•]\s*/, ''))}</li>`;
 });
 html += '</ul>';
 return;
 }
 }

 if (p.length < 30 && !p.match(/[。！？]$/)) {
 html += `<h2>${escapeHtml(p)}</h2>`;
 } else {
 html += `<p>${escapeHtml(p)}</p>`;
 }
 });

 html += '</div>';
 return html;
}

function applyOutdoorFormat(text) {
 const blocks=text.split(/\n\s*\n/).map(v=>v.trim()).filter(Boolean);
 if(!blocks.length)return '';
 let start=0,imageIndex=0;
 if(blocks[0].length<50&&!/[。！？]$/.test(blocks[0]))start=1;
 const outer='margin:0;padding:26px 16px 40px;background:#181918;color:#cfd4d7;border-left:none;border-right:1px solid #c9a84d;font-family:-apple-system,BlinkMacSystemFont,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;box-sizing:border-box;';
 let html=`<section style="${outer}">`;
 const content=blocks.slice(start);
 content.forEach((block,index)=>{
 const markdownImage=block.match(/^!\[([^\]]*)\]\(([^)]+)\)$/),htmlImage=block.match(/^<img\b[^>]*>$/i);
 if(markdownImage||htmlImage){
 const image=markdownImage?`<img src="${escapeHtml(markdownImage[2])}" alt="${escapeHtml(markdownImage[1])}" style="display:block;width:100%;max-width:100%;height:auto;margin:0;" />`:block.replace(/\sstyle=(['"]).*?\1/i,'').replace(/>$/, ' style="display:block;width:100%;max-width:100%;height:auto;margin:0;" />');
 imageIndex++;
 html+=`<section style="margin:22px 8px 30px;padding:2px;background:#fff;border:7px solid #fff;box-shadow:0 6px 16px rgba(0,0,0,.36);box-sizing:border-box;">${image}</section>`;return;
 }
 const plain=block.replace(/^#{1,3}\s*/,'');
 const isHeading=/^#{1,3}\s+/.test(block)||(plain.length<30&&!/[。！？]$/.test(plain));
 if(isHeading){html+=`<section style="margin:34px 0 15px;"><section style="display:flex;align-items:center;"><span style="display:inline-block;width:20px;height:20px;margin-right:10px;background:#e5bf5a;border-radius:0;transform:none;clip-path:none;flex:none;"></span><span style="display:inline-block;"><strong style="display:block;color:#cbd1d5;font-family:[[THEME_FONT]];font-size:18px;line-height:1.4;font-weight:800;">${escapeHtml(plain)}</strong><span style="display:block;width:112px;max-width:100%;height:7px;margin-top:5px;background:#a9d5e5;"></span></span></section></section>`;return;}
 const paragraph=escapeHtml(block).replace(/\n/g,'<br>');
 if(index===0){html+=`<section style="margin:0 14px 30px;padding:18px 20px;background:#b8c7cc;color:#172126;box-shadow:0 5px 12px rgba(0,0,0,.22);box-sizing:border-box;"><p style="margin:0;font-family:[[THEME_FONT]];font-size:16px;line-height:2;text-align:justify;letter-spacing:.4px;">${paragraph}</p></section>`;}
 else{html+=`<section style="margin:14px 0;padding:14px 16px;background:#f8fbf5;color:[[PARAGRAPH_TEXT]];border:1px solid #cbd9c5;box-sizing:border-box;"><p style="margin:0;font-family:[[THEME_FONT]];font-size:16px;line-height:2;text-align:justify;letter-spacing:.4px;">${paragraph}</p></section>`;}
 });
 if(imageIndex===0)html+=`<section style="margin:22px 8px 30px;padding:2px;background:#fff;border:7px solid #fff;box-shadow:0 6px 16px rgba(0,0,0,.24);box-sizing:border-box;"><section style="height:220px;display:flex;align-items:center;justify-content:center;background:#f8fbf5;color:#c8cdd1;border:1px solid #cbd9c5;box-sizing:border-box;">图片占位</section></section>`;
 return html+'</section>';
}

function copyFormatResult() {
 const html = currentFormatHtml;
 if (!html) {
 alert('没有内容可复制，请先生成排版');
 return;
 }
 copyToClipboard(html)
 .then(() => {
 alert('已复制到剪贴板');
 })
 .catch(() => {
 alert('请按 Ctrl+C 复制内容');
 });
}

// ==================== AI 生图 ====================

let currentImageUrl = '';
let selectedPromptText = '';
let currentPosterPlan = null;
let currentPosterExport = null;
let posterGenerating = false;

// 重新生成（清除所有内容）
function resetImageGeneration() {
 const imageType = document.getElementById('image-type');
 if (imageType) imageType.value = 'prompt';

 const promptInput = document.getElementById('image-prompt');
 if (promptInput) promptInput.value = '';
 const articleInput = document.getElementById('image-article');
 if (articleInput) articleInput.value = '';

 selectedPromptText = '';

 const promptOptions = document.getElementById('prompt-options');
 if (promptOptions) promptOptions.innerHTML = '';
 const promptSelection = document.getElementById('prompt-selection');
 if (promptSelection) promptSelection.style.display = 'none';

 const styleSelect = document.getElementById('image-style');
 if (styleSelect) styleSelect.value = '';

 const imageResult = document.getElementById('image-result');
 if (imageResult) imageResult.style.display = 'none';
 const generatedImg = document.getElementById('generated-image');
 if (generatedImg) generatedImg.src = '';
 currentImageUrl = '';

 toggleImageType();
}

// 切换生图类型
async function toggleImageType() {
 const type = document.getElementById('image-type')?.value || 'prompt';
 const promptSection = document.getElementById('image-prompt-section');
 const articleSection = document.getElementById('image-article-section');
 const posterSection = document.getElementById('poster-section');
 const posterCategoryGroup = document.getElementById('poster-category-group');
 const directPromptGroup = document.getElementById('direct-image-prompt-group');
 const directGenerateBtn = document.getElementById('direct-image-generate-btn');

 if (posterSection) posterSection.style.display = type === 'poster' ? 'block' : 'none';
 if (posterCategoryGroup) posterCategoryGroup.style.display = type === 'poster' ? 'block' : 'none';
 if (directPromptGroup) directPromptGroup.style.display = type === 'prompt' ? 'block' : 'none';
 if (directGenerateBtn) directGenerateBtn.style.display = type === 'prompt' ? 'inline-flex' : 'none';

 if (type === 'prompt') {
 if (promptSection) promptSection.style.display = 'block';
 if (articleSection) articleSection.style.display = 'none';
 } else if (type === 'cover' || type === 'body') {
 if (promptSection) promptSection.style.display = 'none';
 if (articleSection) articleSection.style.display = 'block';
 await loadImageStyles(type);
 } else {
 if (promptSection) promptSection.style.display = 'block';
 if (articleSection) articleSection.style.display = 'none';
 if (type === 'poster') togglePosterCategory();
 }
 resetPromptSelection();
 await restoreCurrentImageResult();
}

function useFormatForPublish() {
 const html=currentFormatHtml||document.getElementById('format-output')?.textContent||'';
 if(!html.trim()){
  alert('没有可发布的排版内容，请先完成排版');
  return;
 }
 openPanel('publish');
 const content=document.getElementById('pub-content');
 if(content){
  content.textContent=html;
  content.focus();
  content.scrollIntoView({behavior:'smooth',block:'center'});
 }
}

function togglePosterCategory() {
 const category = document.getElementById('poster-category')?.value || '活动宣传';
 const isProduct = category === '产品分享';
 const topic = document.getElementById('poster-topic');
 const copy = document.getElementById('poster-copy');
 const style = document.getElementById('poster-style');
 const productGroup = document.getElementById('poster-product-group');
 const sellingGroup = document.getElementById('poster-selling-points-group');
 document.getElementById('poster-topic-label').textContent = isProduct ? '产品名称' : '海报主题';
 document.getElementById('poster-copy-label').textContent = isProduct ? '产品文案与信息' : '海报文案';
 if (topic) topic.placeholder = isProduct ? '例如：植物精华焕亮面霜' : '例如：8月20日北京 AI 产品经理交流会';
 if (copy) copy.placeholder = isProduct ? '第一行填写一句话文案，其余填写价格、电话、地址和产品卖点（每行一条）' : '填写标题、副标题，以及3-5条希望展示的信息（每条一行）';
 if (productGroup) productGroup.style.display = isProduct ? 'block' : 'none';
 if (sellingGroup) sellingGroup.style.display = isProduct ? 'block' : 'none';
 if (style) {
   const activityStyles = ['极简专业','编辑杂志','科技未来','温暖生活','大字视觉','动漫风格'];
   const productStyles = ['自然风','插画风','科技风'];
   style.innerHTML = (isProduct ? productStyles : activityStyles).map(name => `<option value="${name}">${name}</option>`).join('');
 }
 if(document.getElementById('image-type')?.value==='poster')restoreCurrentImageResult();
}

function resetPromptSelection() {
 selectedPromptText = '';
 const promptSelection = document.getElementById('prompt-selection');
 const promptOptions = document.getElementById('prompt-options');
 if (promptSelection) promptSelection.style.display = 'none';
 if (promptOptions) promptOptions.innerHTML = '';
}

async function generatePosterPlan() {
 const topic = document.getElementById('poster-topic')?.value.trim();
 const copy = document.getElementById('poster-copy')?.value.trim();
 const category = document.getElementById('poster-category')?.value;
 const style = document.getElementById('poster-style')?.value;
 const ratio = document.getElementById('poster-ratio')?.value;
 if (!topic || !copy) {
 alert('请填写海报主题和海报文案');
 return;
 }
 if (category === '产品分享' && !document.getElementById('poster-product')?.files?.[0]) {
 alert('请上传带透明背景的产品 PNG 图片');
 return;
 }
 const loading = document.getElementById('image-loading');
 const planBox = document.getElementById('poster-plan');
 const resultBox = document.getElementById('poster-result');
 if (loading) loading.style.display = 'block';
 if (planBox) planBox.classList.add('hidden');
 if (resultBox) resultBox.classList.add('hidden');
 try {
 const response = await apiFetch(API_BASE + '/ai/poster/plan', {
 method: 'POST', headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ topic, category, copy, style, ratio })
 });
 const result = await response.json();
 if (!result.success) throw new Error(result.error || '生成方案失败');
 currentPosterPlan = result.data.plan;
 syncPosterOptions(currentPosterPlan);
 document.getElementById('poster-plan-title').value = currentPosterPlan.title || '';
 document.getElementById('poster-plan-subtitle').value = currentPosterPlan.subtitle || '';
 document.getElementById('poster-plan-selling-points').value = (currentPosterPlan.sellingPoints || []).join('\n');
 document.getElementById('poster-plan-details').value = (currentPosterPlan.details || []).join('\n');
 document.getElementById('poster-plan-background').value = currentPosterPlan.backgroundPrompt || '';
 if (planBox) planBox.classList.remove('hidden');
 } catch (err) {
 alert('生成海报方案失败：' + err.message);
 } finally {
 if (loading) loading.style.display = 'none';
 }
}

function syncPosterOptions(plan){
 for(const [id,role] of [['poster-title-font','title'],['poster-body-font','body']]){
  const select=document.getElementById(id);if(!select)continue;
  if(select.options.length===1)for(const [value,font] of Object.entries(window.PosterRenderer.fonts))select.add(new Option(font.label,value));
  select.value=plan?.fontChoices?.[role]||'';
 }
 const component=document.getElementById('poster-component-style');if(component)component.value=plan?.componentStyle||'editorial';
}
const posterFontSheets=new Map();
async function loadCreationPosterFonts(plan){
 const fonts=window.PosterRenderer.fonts;
 const files=new Set(Object.values(fonts).filter(f=>[plan.typography?.titleFamily,plan.typography?.bodyFamily].includes(f.family)).flatMap(f=>f.files));
 await Promise.all([...files].map(file=>{if(!posterFontSheets.has(file)){const promise=new Promise((resolve,reject)=>{const link=document.createElement('link');link.rel='stylesheet';link.href='/assets/fonts/'+file;link.onload=resolve;link.onerror=()=>{link.remove();posterFontSheets.delete(file);reject(new Error('字体加载失败，请重试'));};document.head.append(link);});posterFontSheets.set(file,promise);}return posterFontSheets.get(file);}));
 const bodyText=plan.subtitle+(plan.sellingPoints||[]).join('')+(plan.details||[]).join('');
 await Promise.all([document.fonts.load((plan.typography?.title?.weight||900)+' 48px "'+(plan.typography?.titleFamily||'Noto Sans SC')+'"',plan.title),document.fonts.load((plan.typography?.subtitle?.weight||700)+' 32px "'+(plan.typography?.bodyFamily||'Noto Sans SC')+'"',bodyText),document.fonts.load((plan.typography?.detail?.weight||400)+' 28px "'+(plan.typography?.bodyFamily||'Noto Sans SC')+'"',bodyText)]);
 await document.fonts.ready;
}
function readPosterPlanFromForm() {
 const base = currentPosterPlan || { design: { template: 'event', textZone: 'bottom', subjectPosition: 'top', overlay: 'bottom-gradient', textColor: '#FFFFFF', accentColor: '#D4A357' } };
 return window.PosterRenderer.configure({
 ...base,
 title: document.getElementById('poster-plan-title').value.trim(),
 subtitle: document.getElementById('poster-plan-subtitle').value.trim(),
 sellingPoints: document.getElementById('poster-plan-selling-points').value.split(/\r?\n/).map(v => v.trim()).filter(Boolean).slice(0, 4),
 details: document.getElementById('poster-plan-details').value.split(/\r?\n/).map(v => v.trim()).filter(Boolean).slice(0, 5),
 backgroundPrompt: document.getElementById('poster-plan-background').value.trim()
 },{title:document.getElementById('poster-title-font')?.value||'',body:document.getElementById('poster-body-font')?.value||'',componentStyle:document.getElementById('poster-component-style')?.value||'editorial'});
}

async function loadPosterAsset(inputId) {
 const file = document.getElementById(inputId)?.files?.[0];
 if (!file) return null;
 if (!file.type.startsWith('image/')) throw new Error('Logo 和二维码必须是图片文件');
 if (file.size > 5 * 1024 * 1024) throw new Error('Logo 或二维码不能超过 5MB');
 const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
 const image = new Image();
 await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('Logo 或二维码读取失败')); image.src = dataUrl; });
 return image;
}

async function loadProductAsset() {
 const input = document.getElementById('poster-product');
 const file = input?.files?.[0];
 if (!file) return null;
 if (file.type !== 'image/png') throw new Error('产品图片必须是 PNG 格式，建议使用透明背景图片');
 if (file.size > 5 * 1024 * 1024) throw new Error('产品图片不能超过 5MB');
 return loadPosterAsset('poster-product');
}

async function generateFinalPoster() {
 if(posterGenerating)return;
 const plan = readPosterPlanFromForm();
 if (!plan.title || !plan.backgroundPrompt) { alert('请填写标题和背景描述'); return; }
 if (!plan.details.length) { alert('请至少保留 1 条真实信息'); return; }
 if (plan.category === '产品分享' && (plan.sellingPoints.length < 2 || plan.sellingPoints.length > 4)) { alert('产品分享需要保留 2-4 条产品卖点'); return; }
 const style = document.getElementById('poster-style').value;
 const ratio = document.getElementById('poster-ratio').value;
 const loading = document.getElementById('image-loading');
 const resultBox=document.getElementById('poster-result'),generationStatus=document.getElementById('poster-generation-status');
 posterGenerating=true;
 let started=false;
 try {
 await loadCreationPosterFonts(plan);
 const [logo, qr, product] = await Promise.all([loadPosterAsset('poster-logo'), loadPosterAsset('poster-qr'), loadProductAsset()]);
 if (plan.category === '产品分享' && !product) throw new Error('请上传产品 PNG 图片');
 const dimensions = ratio === '1:1' ? [1200, 1200] : ratio === '9:16' ? [1080, 1920] : [1200, 1600];
 const measuringCanvas=document.createElement('canvas');
 window.PosterRenderer.measure(measuringCanvas.getContext('2d'),plan,...dimensions,{logo,qr,product});
 const hasPrevious=Boolean(currentPosterExport)||Boolean(resultBox&&!resultBox.classList.contains('hidden'));
 if(hasPrevious&&!confirm('将按当前方案重新生成海报，消耗 3 积分。下方将替换为新结果。仅修改文字或素材可使用“重新排版 · 免费”。是否继续？'))return;
 started=true;
 if(loading)loading.style.display='block';
 resultBox?.classList.add('hidden');
 if(generationStatus){generationStatus.textContent='正在按当前方案生成新海报，请稍候…';generationStatus.classList.remove('hidden');generationStatus.scrollIntoView?.({behavior:'smooth',block:'nearest'});}
 const previousCanvas=document.getElementById('poster-canvas');previousCanvas?.getContext('2d').clearRect(0,0,previousCanvas.width,previousCanvas.height);
 currentPosterExport=null;
 const response = await apiFetch(API_BASE + '/ai/poster/background', {
 method: 'POST', headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ backgroundPrompt: plan.backgroundPrompt, style, ratio, design: plan.design, category: plan.category, useTextVisual: plan.useTextVisual })
 });
 const result = await response.json();
 if (!result.success) throw new Error(result.error || '背景生成失败');
 const canvas = document.getElementById('poster-canvas');
 canvas.width = dimensions[0]; canvas.height = dimensions[1];
 const ctx = canvas.getContext('2d');
 const image = new Image();
 await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = result.data.imageData; });
 const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
 const dw = image.width * scale, dh = image.height * scale;
 ctx.drawImage(image, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
 if (!window.PosterRenderer) throw new Error('海报渲染模块加载失败，请强制刷新页面');
 const rendered=window.PosterRenderer.render(ctx, plan, canvas.width, canvas.height, { logo, qr, product });
 currentPosterPlan = plan;
 currentPosterExport = { layout:rendered.layout, background: result.data.imageData, logo: logo?.src || '', qr: qr?.src || '', product: product?.src || '', ratio, fontBaseUrl: `${location.origin}/assets/fonts` };
 document.getElementById('poster-result').classList.remove('hidden');
 generationStatus?.classList.add('hidden');
 resetGeneratedUploadButtons('poster');
 await saveLatestCreation('poster', plan.title || 'AI海报', { topic:document.getElementById('poster-topic')?.value || '', copy:document.getElementById('poster-copy')?.value || '' }, { category:plan.category, style, ratio }, { imageData:canvas.toDataURL('image/png'), plan });
 } catch (err) {
 if(started&&generationStatus){generationStatus.textContent='本次生成失败：'+err.message+'。请调整方案后重试。';generationStatus.classList.remove('hidden');}
 alert('生成最终海报失败：' + err.message);
 } finally { posterGenerating=false;if (loading) loading.style.display = 'none'; }
}

async function reflowCurrentPoster(){
 if(posterGenerating)return;
 if(!currentPosterExport?.background){alert('请先生成一张海报');return;}
 try{
 const plan=readPosterPlanFromForm(),ratio=currentPosterExport.ratio,dims=ratio==='1:1'?[1200,1200]:ratio==='9:16'?[1080,1920]:[1200,1600];
 const [logo,qr,product]=await Promise.all([loadPosterAsset('poster-logo'),loadPosterAsset('poster-qr'),loadProductAsset()]);
 if(plan.category==='产品分享'&&!product)throw new Error('请上传产品 PNG 图片');
 await loadCreationPosterFonts(plan);
 const buffer=document.createElement('canvas');buffer.width=dims[0];buffer.height=dims[1];const ctx=buffer.getContext('2d');
 const background=new Image();background.src=currentPosterExport.background;await background.decode();const scale=Math.max(buffer.width/background.width,buffer.height/background.height);ctx.drawImage(background,(buffer.width-background.width*scale)/2,(buffer.height-background.height*scale)/2,background.width*scale,background.height*scale);
 const rendered=window.PosterRenderer.render(ctx,plan,...dims,{logo,qr,product});
 const canvas=document.getElementById('poster-canvas');canvas.width=buffer.width;canvas.height=buffer.height;canvas.getContext('2d').drawImage(buffer,0,0);
 currentPosterPlan=plan;currentPosterExport={...currentPosterExport,layout:rendered.layout,logo:logo?.src||'',qr:qr?.src||'',product:product?.src||''};
 await saveLatestCreation('poster',plan.title||'AI海报',{topic:document.getElementById('poster-topic')?.value||'',copy:document.getElementById('poster-copy')?.value||''},{category:plan.category,style:plan.style,ratio},{imageData:canvas.toDataURL('image/png'),plan});
 }catch(error){alert('重新排版失败：'+error.message);}
}
window.reflowCurrentPoster=reflowCurrentPoster;

function downloadPoster() {
 const canvas = document.getElementById('poster-canvas');
 if (!canvas?.width) return;
 const link = document.createElement('a');
 link.download = `AI海报-${Date.now()}.png`;
 link.href = canvas.toDataURL('image/png');
 link.click();
}

function downloadPosterHtml() {
 if (!currentPosterPlan || !currentPosterExport || !window.PosterRenderer?.buildHtml) { alert('请先生成最终海报'); return; }
 const html=window.PosterRenderer.buildHtml(currentPosterPlan,currentPosterExport);
 const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
 const link = document.createElement('a');
 link.download = `AI海报-${Date.now()}.html`;
 link.href = URL.createObjectURL(blob);
 link.click();
 setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// 加载风格列表
async function loadImageStyles(type) {
 try {
 const response = await apiFetch(API_BASE + '/ai/image/styles?type=' + type);
 const result = await response.json();

 if (result.success) {
 const styleSelect = document.getElementById('image-style');
 if (styleSelect) {
 styleSelect.innerHTML = '<option value="">请先选择生成风格</option>';
 result.data.styles.forEach(style => {
 const option = document.createElement('option');
 option.value = style.id;
 option.textContent = style.name;
 styleSelect.appendChild(option);
 });
 }
 }
 } catch (err) {
 console.error('加载风格列表失败:', err);
 }
}

// 根据提示词生成图片
async function generateImageFromPrompt() {
 const prompt = document.getElementById('image-prompt').value.trim();

 if (!prompt) {
 alert('请输入生图提示词');
 return;
 }

 const loadingEl = document.getElementById('image-loading');
 const resultEl = document.getElementById('image-result');
 if (loadingEl) loadingEl.style.display = 'block';
 if (resultEl) resultEl.style.display = 'none';

 try {
 // ★ 改动 9：统一使用 API_BASE
 const response = await apiFetch(API_BASE + '/ai/image', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ prompt })
 });

 const result = await response.json();

 if (loadingEl) loadingEl.style.display = 'none';

 if (result.success) {
 currentImageUrl = result.data.url;
 const img = document.getElementById('generated-image');
 if (img) img.src = currentImageUrl;
 if (resultEl) resultEl.style.display = 'block';
 resetGeneratedUploadButtons('image');
 await saveLatestCreation('image', prompt.slice(0, 36) || 'AI生图', { prompt }, { imageType:'prompt' }, { imageUrl:currentImageUrl });
 } else {
 alert('生图失败: ' + result.error);
 }
 } catch (err) {
 if (loadingEl) loadingEl.style.display = 'none';
 alert('请求失败: ' + err.message);
 }
}

// 生成提示词（根据文章内容）
async function generatePrompts() {
 const article = document.getElementById('image-article').value.trim();
 const type = document.getElementById('image-type').value;
 const styleId = document.getElementById('image-style').value;

 if (!article) {
 alert('请输入文章内容');
 return;
 }
 if (!styleId) {
 alert('请先选择生成风格');
 return;
 }

 const loadingEl = document.getElementById('image-loading');
 const promptSelection = document.getElementById('prompt-selection');
 const promptOptions = document.getElementById('prompt-options');
 const styleSelect = document.getElementById('image-style');

 if (loadingEl) loadingEl.style.display = 'block';
 if (promptSelection) promptSelection.style.display = 'none';
 selectedPromptText = '';
 if (promptOptions) promptOptions.innerHTML = '';

 try {
 // ★ 改动 9：统一使用 API_BASE
 const response = await apiFetch(API_BASE + '/ai/image/prompts', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ article, type, styleId })
 });

 const result = await response.json();

 if (loadingEl) loadingEl.style.display = 'none';

 if (result.success && result.data.prompts) {
 if (promptOptions) {
 promptOptions.innerHTML = '';

 result.data.prompts.forEach((p, index) => {
 const div = document.createElement('div');
 div.className = 'style-option prompt-option';
 div.style.cssText = 'padding:10px; margin:5px 0; border:1px solid var(--border); border-radius:6px; cursor:pointer; background:var(--bg-input); color:var(--text-primary);';
 div.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0"><input type="radio" name="generated-image-prompt" value="${index}" style="width:auto"><strong>提示词 ${index + 1}</strong></label><button type="button" class="btn btn-sm btn-ghost prompt-edit-btn" style="padding:4px 9px">编辑</button></div><textarea class="generated-prompt-editor" rows="5" readonly style="width:100%;resize:vertical;background:transparent;border:0;box-shadow:none;outline:none;border-radius:0;padding:9px;color:var(--text-primary);caret-color:transparent">${escapeHtml(p)}</textarea>`;
 div.onclick = function() {
 document.querySelectorAll('#prompt-options .prompt-option').forEach(el => {
 el.style.borderColor = 'var(--border)';
 });
 this.style.borderColor = 'var(--gold)';
 const radio=this.querySelector('input[type="radio"]');
 if(radio)radio.checked=true;
 selectedPromptText = this.querySelector('.generated-prompt-editor')?.value.trim() || '';
 console.log('选中提示词:', selectedPromptText);
 };
 const editor=div.querySelector('.generated-prompt-editor');
 const editBtn=div.querySelector('.prompt-edit-btn');
 editBtn?.addEventListener('click',event=>{
  event.stopPropagation();
  const radio=div.querySelector('input[type="radio"]');
  if(radio)radio.checked=true;
  selectedPromptText=editor?.value.trim()||'';
  const editing=editor?.hasAttribute('readonly');
  if(editing){
   editor.removeAttribute('readonly');
   editor.style.caretColor='auto';
   editor.focus();
   editBtn.textContent='完成';
  }else{
   editor.setAttribute('readonly','');
   editor.style.caretColor='transparent';
   editBtn.textContent='编辑';
  }
 });
 editor?.addEventListener('input',event=>{if(div.querySelector('input[type="radio"]')?.checked)selectedPromptText=event.target.value.trim();});
 promptOptions.appendChild(div);
 });
 }

 if (promptSelection) promptSelection.style.display = 'block';
 } else {
 alert('生成提示词失败: ' + (result.error || '未知错误'));
 }
 } catch (err) {
 if (loadingEl) loadingEl.style.display = 'none';
 alert('请求失败: ' + err.message);
 }
}

// 根据选择的提示词和风格生成图片
async function generateImageWithStyle() {
 const selectedEditor=document.querySelector('#prompt-options input[name="generated-image-prompt"]:checked')?.closest('.prompt-option')?.querySelector('.generated-prompt-editor');
 if(selectedEditor)selectedPromptText=selectedEditor.value.trim();
 if (!selectedPromptText) {
 alert('请先选择一个提示词');
 return;
 }
 const prompt = selectedPromptText;
 console.log('生成图片的prompt:', prompt);

 const styleId = document.getElementById('image-style').value;
 if (!styleId) {
 alert('请选择一种风格');
 return;
 }

 const type = document.getElementById('image-type').value;
 console.log('type:', type);

 const loadingEl = document.getElementById('image-loading');
 const resultEl = document.getElementById('image-result');
 if (loadingEl) loadingEl.style.display = 'block';
 if (resultEl) resultEl.style.display = 'none';

 try {
 // ★ 改动 9：统一使用 API_BASE
 const response = await apiFetch(API_BASE + '/ai/image/generate-with-style', {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ prompt, styleId, type })
 });

 const text = await response.text();
 let result;
 try {
 result = JSON.parse(text);
 } catch (e) {
 console.error('JSON解析失败:', text);
 alert('返回格式错误: ' + text.substring(0, 100));
 if (loadingEl) loadingEl.style.display = 'none';
 return;
 }

 if (loadingEl) loadingEl.style.display = 'none';

 if (result.success) {
 currentImageUrl = result.data.url;
 const img = document.getElementById('generated-image');
 if (img) img.src = currentImageUrl;
 if (resultEl) resultEl.style.display = 'block';
 resetGeneratedUploadButtons('image');
 await saveLatestCreation('image', prompt.slice(0, 36) || 'AI生图', { prompt, article:document.getElementById('image-article')?.value || '' }, { imageType:type, styleId }, { imageUrl:currentImageUrl });
 } else {
 alert('生图失败: ' + result.error);
 }
 } catch (err) {
 if (loadingEl) loadingEl.style.display = 'none';
 alert('请求失败: ' + err.message);
 }
}

// 兼容旧函数名
async function generateImage() {
 await generateImageFromPrompt();
}

function copyImageUrl() {
 if (currentImageUrl) {
 copyToClipboard(currentImageUrl)
 .then(() => {
 alert('图片链接已复制');
 })
 .catch(() => {
 alert('请手动复制: ' + currentImageUrl);
 });
 }
}

function downloadImage() {
 if (currentImageUrl) {
 const link = document.createElement('a');
 link.href = currentImageUrl;
 link.download = 'ai-image-' + Date.now() + '.jpg';
 link.target = '_blank';
 link.click();
 }
}

async function uploadGeneratedImageToMaterials(kind='image',button){
 let imageSource='';
 if(kind==='poster'){
  const canvas=document.getElementById('poster-canvas');
  if(!canvas?.width)return alert('请先生成海报');
  imageSource=canvas.toDataURL('image/png');
 }else imageSource=currentImageUrl||document.getElementById('generated-image')?.src||'';
 if(!imageSource)return alert('请先生成图片');
 const original=button?.textContent||'上传到素材库';
 if(button){button.disabled=true;button.textContent='上传中';}
 try{
  const response=await apiFetch(API_BASE+'/wechat/upload-generated',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({imageSource,fileName:`${kind==='poster'?'AI海报':'AI图片'}-${Date.now()}.png`})});
  const data=await response.json();
  if(!response.ok||!data.success)throw new Error(data.error||'上传失败');
  if(button){button.textContent='已上传';button.dataset.uploaded='true';}
  await loadMaterials(true);
  alert('已上传到公众号素材库');
 }catch(error){if(button){button.disabled=false;button.textContent=original;}alert('上传素材库失败：'+error.message);return;}
 if(button)button.disabled=true;
}

function resetGeneratedUploadButtons(kind){
 document.querySelectorAll(`button[onclick*="uploadGeneratedImageToMaterials('${kind}'"]`).forEach(button=>{button.disabled=false;button.textContent='上传到素材库';delete button.dataset.uploaded;});
}

// ============================================================
// ★ 改动 10：统一 DOMContentLoaded 初始化
// ============================================================
document.addEventListener('DOMContentLoaded', function() {
 // 1. 初始化文章类型切换
 toggleArticleType();

 // 2. 加载草稿
 loadDraft();
 if (!document.querySelector('#schedule-container .schedule-item')) renderScheduleItems();

 // 3. 设置自动保存
 setupAutoSave();
 toggleReviseStyle();
 initTrendingSourceFilters();

 // 4. 加载设置
 checkAuth();

 // 素材库在登录成功后加载，避免未登录请求失败

 console.log('✅ 所有初始化完成');
});

// ============================================================
// 显式绑定所有 onclick 函数到 window
// ============================================================
window.searchTrending = searchTrending;
window.setTrendingMode = setTrendingMode;
window.generateTrendingInsight = generateTrendingInsight;
window.toggleTrendingSummary = toggleTrendingSummary;
window.favoriteCurrentTrending = favoriteCurrentTrending;
window.generateArticle = generateArticle;
window.reviseArticle = reviseArticle;
window.formatArticle = formatArticle;
window.generateImage = generateImage;
window.publishToWechat = publishToWechat;
window.diagnoseWechat = diagnoseWechat;
window.loadStudioXhsStatus=loadStudioXhsStatus;
window.openStudioXhsSetup=openStudioXhsSetup;
window.copyStudioXhsAddress=copyStudioXhsAddress;
window.generateStudioXhsPairing=generateStudioXhsPairing;
window.copyStudioXhsPairing=copyStudioXhsPairing;
window.addStudioXhsImages=addStudioXhsImages;
window.addCurrentGeneratedImageToXhs=addCurrentGeneratedImageToXhs;
window.removeStudioXhsImage=removeStudioXhsImage;
window.clearStudioXhsImages=clearStudioXhsImages;
window.publishStudioXhs=publishStudioXhs;
window.saveAllSettings = saveAllSettings;
window.copyArticle = copyArticle;
window.copyReviseResult = copyReviseResult;
window.useReviseForFormat = useReviseForFormat;
window.useWritingForFormat = useWritingForFormat;
window.useWritingForRevise = useWritingForRevise;
window.clearFormatInput = clearFormatInput;
window.copyGeneratedTitle = copyGeneratedTitle;
window.useGeneratedTitleForWriting = useGeneratedTitleForWriting;

window.copyFormatResult = copyFormatResult;
window.useFormatForPublish = useFormatForPublish;
window.copyImageUrl = copyImageUrl;
window.downloadImage = downloadImage;
window.togglePassword = togglePassword;
window.testTextAPI = testTextAPI;
window.testImageAPI = testImageAPI;
window.toggleArticleType = toggleArticleType;
window.toggleEventFields = toggleEventFields;
window.toggleReviseStyle = toggleReviseStyle;
window.khazixStart = khazixStart;
window.khazixContinue = khazixContinue;
window.khazixFinish = khazixFinish;
window.khazixReview = khazixReview;
window.copyKhazixArticle = copyKhazixArticle;
window.khazixRestart = khazixRestart;

window.addScheduleItem = addScheduleItem;
window.removeScheduleItem = removeScheduleItem;
window.addEventHighlight = addEventHighlight;
window.confirmEventHighlights = confirmEventHighlights;
window.uploadCover = uploadCover;
window.selectMaterial = selectMaterial;
window.loadMaterials = loadMaterials;
window.resetFormat = resetFormat;
window.switchFormatTab = switchFormatTab;
window.openFormatMaterialPicker = openFormatMaterialPicker;
window.openFormatImageManager = openFormatImageManager;
window.closeFormatMaterialPicker = closeFormatMaterialPicker;
window.backToFormatImageManager = backToFormatImageManager;
window.selectFormatMaterial = selectFormatMaterial;
window.loadMoreFormatMaterials = loadMoreFormatMaterials;
window.clearFormatImage = clearFormatImage;
window.chooseLocalFormatImage = chooseLocalFormatImage;
window.uploadLocalFormatImage = uploadLocalFormatImage;
window.setFormatDefaultImage = setFormatDefaultImage;
window.clearFormatDefaultImage = clearFormatDefaultImage;
window.applyFormatImageManagement = applyFormatImageManagement;
window.resetImageGeneration = resetImageGeneration;
window.toggleImageType = toggleImageType;
window.togglePosterCategory = togglePosterCategory;
window.resetPromptSelection = resetPromptSelection;
window.generatePosterPlan = generatePosterPlan;
window.generateFinalPoster = generateFinalPoster;
window.downloadPosterHtml = downloadPosterHtml;
window.downloadPoster = downloadPoster;
window.generatePrompts = generatePrompts;
window.generateImageWithStyle = generateImageWithStyle;
window.useTrendingTopic = useTrendingTopic;
window.useTrendingResult = useTrendingResult;
window.useInsightTopic = useInsightTopic;
window.toggleTrendingArticleSelection = toggleTrendingArticleSelection;
window.toggleTrendingArticle = toggleTrendingArticle;
window.generateTrendingReport = generateTrendingReport;
window.useTrendingReport = useTrendingReport;
window.copyTrendingReport = copyTrendingReport;
window.uploadGeneratedImageToMaterials = uploadGeneratedImageToMaterials;
window.openTrendingUrl = openTrendingUrl;
window.favoriteLatestCreation = favoriteLatestCreation;
window.loadCreationRecords = loadCreationRecords;
window.searchCreationRecords = searchCreationRecords;
window.loadMoreCreationRecords = loadMoreCreationRecords;
window.restoreCreationRecord = restoreCreationRecord;
window.deleteCreationRecord = deleteCreationRecord;

console.log('✨ 所有函数已显式绑定到 window');

console.log('✨ app.js 已加载 (优化版)');

// Resume a saved, account-owned expert plan; generation still requires a click.
async function importExpertPoster(){
 if(!location.hash.startsWith('#poster-from='))return;
 try{
  const endpoint=decodeURIComponent(location.hash.slice('#poster-from='.length));
  if(!/^\/api\/chats\/[a-zA-Z0-9-]+\/artifacts\/[a-zA-Z0-9-]+$/.test(endpoint))throw new Error('海报方案地址无效');
  const response=await apiFetch(endpoint),result=await response.json();if(!response.ok||!result.success)throw new Error('无法读取海报方案，请使用创建方案的账号登录');
  const {plan,input}=result.data;
  document.querySelector('[data-tab="image"]').click();document.getElementById('image-type').value='poster';toggleImageType();
  document.getElementById('poster-category').value=input.category;togglePosterCategory();
  for(const [id,value] of Object.entries({'poster-topic':input.topic,'poster-copy':input.copy,'poster-style':input.style,'poster-ratio':input.ratio,'poster-plan-title':plan.title,'poster-plan-subtitle':plan.subtitle,'poster-plan-selling-points':(plan.sellingPoints||[]).join('\n'),'poster-plan-details':(plan.details||[]).join('\n'),'poster-plan-background':plan.backgroundPrompt})){const el=document.getElementById(id);if(el){if(el.tagName==='SELECT'&&value&&!Array.from(el.options).some(o=>o.value===value))el.add(new Option(value,value));el.value=value||'';}}
  currentPosterPlan=plan;syncPosterOptions(plan);document.getElementById('poster-plan').classList.remove('hidden');
  document.getElementById('poster-plan').scrollIntoView({block:'start'});history.replaceState(null,'','#image');
 }catch(error){alert(error.message);}
}
