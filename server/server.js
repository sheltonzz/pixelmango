const {loadGeneralThemes}=require('./agents/layout-themes');
const express = require('express');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { AsyncLocalStorage } = require('async_hooks');
const { detectImageProvider, detectImageBillingMode, generateWithImageAdapter } = require('./adapters/image');
const { detectTextProvider, detectTextBillingMode, requestTextModel, directOutputOptions } = require('./adapters/text');
const billing = require('./billing');
const {defaultModelConfig,personalModelForm}=require('./model-defaults');

const app = express();
// Only the local Nginx proxy may supply forwarded client addresses.
app.set('trust proxy', 'loopback');
const requestContext = new AsyncLocalStorage();
const DATA_DIR = process.env.APP_DATA_DIR ? path.resolve(process.env.APP_DATA_DIR) : path.join(__dirname, 'data');
const USER_DB_PATH = path.join(DATA_DIR, 'users.json');
const CREATION_DB_PATH = path.join(DATA_DIR, 'creation-records.json');
const CREATION_ASSET_DIR = path.join(DATA_DIR, 'creation-assets');
const LEGACY_CREATION_ASSET_DIR = path.join(__dirname, '../public/generated');
const WECHAT_MATERIAL_CACHE_DIR = path.join(DATA_DIR, 'material-cache');
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const sessions = new Map();
const TRENDING_INSIGHT_CACHE_TTL = 30 * 60 * 1000;
const trendingInsightCache = new Map();
const trendingInsightTasks = new Map();
const TRENDING_DATE_CACHE_TTL = 24 * 60 * 60 * 1000;
const trendingDateCache = new Map();
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(WECHAT_MATERIAL_CACHE_DIR)) fs.mkdirSync(WECHAT_MATERIAL_CACHE_DIR, { recursive: true });

const securityAudit = require('./security-audit').createSecurityAudit({
 directory: process.env.APP_AUDIT_DIR ? path.resolve(process.env.APP_AUDIT_DIR) : path.join(DATA_DIR,'security-logs'),
 identityHash: securityHash
});
app.use(securityAudit.middleware);
securityAudit.write('service_start');
const auditHeartbeat=setInterval(()=>securityAudit.write('service_heartbeat'),60000);
auditHeartbeat.unref();
process.on('exit',()=>securityAudit.write('service_exit'));
process.on('uncaughtExceptionMonitor',()=>securityAudit.write('uncaught_exception'));

const alipayPayment=require('./alipay-payment').createAlipayPayment({billing,audit:securityAudit.write});
// Alipay calls this endpoint without a browser session. Parse the original form,
// before the generic JSON envelope middleware, and authenticate it by RSA2 signature.
app.post('/api/payments/alipay/notify',express.urlencoded({extended:false,limit:'32kb'}),(req,res)=>{
 res.set('Cache-Control','no-store');
 try{alipayPayment.notify(req.body);res.type('text/plain').send('success');}
 catch{securityAudit.write('payment_notification_rejected',{outcome:'failure'});res.status(400).type('text/plain').send('failure');}
});

// Some public HTTP paths can truncate or rewrite application/json bodies.
// Accept a URL-encoded JSON envelope as a transport-compatible alternative.
const jsonEnvelopeParser = express.urlencoded({ extended: false, limit: '100mb' });
app.use((req, res, next) => {
 if (!req.is('application/x-www-form-urlencoded')) return next();
 jsonEnvelopeParser(req, res, err => {
  if (err) return next(err);
  if (typeof req.body?.__json !== 'string') return next();
  try { req.body = JSON.parse(req.body.__json); return next(); }
  catch (parseError) { parseError.status = 400; parseError.body = req.body.__json; return next(parseError); }
 });
});

function legacyUsers() { try { return JSON.parse(fs.readFileSync(USER_DB_PATH, 'utf8')).users || []; } catch { return []; } }
billing.migrateUsers(legacyUsers());
function readUsers() { return { users: billing.listUsers() }; }
function writeUsers(data) { billing.saveUsers(Array.isArray(data?.users) ? data.users : []); }
function readCreations() { try { return JSON.parse(fs.readFileSync(CREATION_DB_PATH, 'utf8')); } catch { return { latest: {}, favorites: [] }; } }
function writeCreations(db) { const tmp = CREATION_DB_PATH + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db, null, 2)); fs.renameSync(tmp, CREATION_DB_PATH); }
function creationPayload(body = {}) {
 const allowed = ['writing','trending','trending_search','trending_insight','trending_report','revise','format','image','poster'];
 const type = allowed.includes(body.type) ? body.type : '';
 if (!type) throw new Error('不支持的创作记录类型');
 const slot = /^[a-z0-9_-]{1,80}$/i.test(String(body.slot || '')) ? String(body.slot) : type;
 return { type, slot, title: String(body.title || '未命名记录').trim().slice(0, 100), input: body.input || {}, options: body.options || {}, output: body.output || {} };
}
function persistCreationDataImage(record, userId) {
 const value = record.output?.imageData || record.output?.imageUrl || '';
 const match = typeof value === 'string' ? value.match(/^data:image\/(png|jpeg|jpg|webp);base64,([\s\S]+)$/i) : null;
 if (!match) return record;
 const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
 const dir = path.join(CREATION_ASSET_DIR, userId);
 fs.mkdirSync(dir, { recursive: true });
 const name = `${record.id}.${ext}`;
 fs.writeFileSync(path.join(dir, name), Buffer.from(match[2], 'base64'));
 record.output = { ...record.output, imageUrl: `/generated/${userId}/${name}` };
 delete record.output.imageData;
 return record;
}
function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) { return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') }; }
function verifyPassword(password, user) { const a = Buffer.from(passwordHash(password, user.passwordSalt).hash, 'hex'); const b = Buffer.from(user.passwordHash, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); }
function encryptionKey() {
 const configured = process.env.CONFIG_ENCRYPTION_KEY || process.env.SESSION_SECRET;
 if (configured) return crypto.createHash('sha256').update(configured).digest();
 const keyPath = path.join(DATA_DIR, 'master.key');
 if (!fs.existsSync(keyPath)) fs.writeFileSync(keyPath, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
 return crypto.createHash('sha256').update(fs.readFileSync(keyPath, 'utf8')).digest();
}
function encryptConfig(value) { const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv); const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]); return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }; }
function decryptConfig(value) { if (!value) return {}; const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(value.iv, 'base64')); decipher.setAuthTag(Buffer.from(value.tag, 'base64')); return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data, 'base64')), decipher.final()]).toString('utf8')); }
function cookies(req) { return Object.fromEntries((req.headers.cookie || '').split(';').filter(Boolean).map(v => { const i = v.indexOf('='); return [v.slice(0, i).trim(), decodeURIComponent(v.slice(i + 1))]; })); }
function securityHash(value) { return crypto.createHmac('sha256',encryptionKey()).update(String(value||'')).digest('hex'); }
function registrationIpHash(req) { return securityHash(req.ip||req.socket?.remoteAddress||''); }
function deviceCookieSignature(id) { return crypto.createHmac('sha256',encryptionKey()).update(id).digest('base64url'); }
function registrationDevice(req,res) {
 const raw=String(cookies(req).registration_device||''),[id,signature]=raw.split('.');
 let deviceId=id;
 if(!id||!signature||signature!==deviceCookieSignature(id)){deviceId=crypto.randomBytes(24).toString('base64url');const value=`${deviceId}.${deviceCookieSignature(deviceId)}`;res.append('Set-Cookie',`registration_device=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${365*86400}${process.env.NODE_ENV==='production'?'; Secure':''}`);}
 return securityHash(deviceId);
}
function currentUser() { return requestContext.getStore()?.user || null; }
function isAdminUser(user=currentUser()) {
 const names=String(process.env.ADMIN_USERNAMES||'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
 return Boolean(user&&!user.isGuest&&names.includes(String(user.username||'').toLowerCase()));
}
function currentConfig() { const user = currentUser(); return user && !user.isGuest ? decryptConfig(user.encryptedConfig) : {}; }
function updateCurrentConfig(patch) { const user = currentUser(); if (!user) throw new Error('未登录'); if (user.isGuest) throw new Error('访客不能保存敏感配置，请先注册或登录'); const db = readUsers(); const stored = db.users.find(item => item.id === user.id); stored.encryptedConfig = encryptConfig({ ...decryptConfig(stored.encryptedConfig), ...patch }); stored.updatedAt = new Date().toISOString(); writeUsers(db); user.encryptedConfig = stored.encryptedConfig; }

function createSession(res, userId) {
 res.locals.auditUserId = userId;
 const token = crypto.randomBytes(32).toString('base64url'); sessions.set(token, { userId, expiresAt: Date.now() + SESSION_TTL });
 res.append('Set-Cookie', `pixel_mango_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
 return token;
}
function migrateCreationOwner(fromUserId, toUserId) {
 if (!fromUserId || fromUserId === toUserId) return;
 const data=readCreations();
 if(data.latest?.[fromUserId]){data.latest[toUserId]={...(data.latest[toUserId]||{}),...data.latest[fromUserId]};delete data.latest[fromUserId];Object.values(data.latest[toUserId]).forEach(item=>item.userId=toUserId);}
 if(Array.isArray(data.favorites))data.favorites.forEach(item=>{if(item.userId===fromUserId)item.userId=toUserId;});
 writeCreations(data);
}

const verificationThrottle=new Map();
function normalizeEmail(value){return String(value||'').trim().toLowerCase();}
function smtpTransport(){
 const host=String(process.env.SMTP_HOST||'').trim(),user=String(process.env.SMTP_USER||'').trim(),pass=String(process.env.SMTP_PASS||'');
 if(!host||!user||!pass)throw new Error('邮箱验证服务尚未配置，请联系开发者');
 return nodemailer.createTransport({host,port:Number(process.env.SMTP_PORT)||465,secure:String(process.env.SMTP_SECURE||'true').toLowerCase()!=='false',auth:{user,pass}});
}
function renderEmailTemplate(fileName, values) {
 const template=fs.readFileSync(path.join(__dirname,'templates',fileName),'utf8');
 return Object.entries(values).reduce((content,[key,value])=>content.replaceAll(`{{${key}}}`,String(value)),template);
}
app.post('/api/auth/email-code',express.json(),async(req,res)=>{
 try{
  const email=normalizeEmail(req.body?.email);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({success:false,error:'请输入有效的邮箱地址'});
  if(billing.listUsers().some(user=>!user.isGuest&&user.email.toLowerCase()===email))return res.status(409).json({success:false,error:'该邮箱已注册'});
  const ipStatus=billing.registrationIpStatus(registrationIpHash(req));if(!ipStatus.allowed)return res.status(429).json({success:false,error:ipStatus.error});
  const throttleKey=`${registrationIpHash(req)}:${email}`,last=verificationThrottle.get(throttleKey)||0;
  if(Date.now()-last<60000)return res.status(429).json({success:false,error:'验证码发送过于频繁，请稍后再试'});
  const code=String(crypto.randomInt(100000,1000000)),codeHash=securityHash(`${email}:${code}`),expiresAt=new Date(Date.now()+10*60000).toISOString();
  const mailValues={code,expiresMinutes:10};
  await smtpTransport().sendMail({from:process.env.SMTP_FROM||process.env.SMTP_USER,to:email,subject:'像素芒果注册验证码',text:renderEmailTemplate('verification-email.txt',mailValues),html:renderEmailTemplate('verification-email.html',mailValues)});
  billing.createEmailVerification(email,codeHash,expiresAt);verificationThrottle.set(throttleKey,Date.now());registrationDevice(req,res);
  res.json({success:true,message:'验证码已发送'});
 }catch(error){console.error('邮箱验证码发送失败:',error);res.status(500).json({success:false,error:error.message||'验证码发送失败'});}
});

app.post('/api/auth/register', express.json(), (req, res) => {
 const username = String(req.body.username || '').trim(); const password = String(req.body.password || '');
 const email=normalizeEmail(req.body.email),phone=String(req.body.phone||'').trim(),emailCode=String(req.body.emailCode||'').trim();
 if (!/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{3,32}$/.test(username)) return res.status(400).json({ success: false, error: '用户名需为 3-32 位英文字母与数字组合，且必须同时包含字母和数字' });
 if (password.length < 8) return res.status(400).json({ success: false, error: '密码至少 8 位' });
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({success:false,error:'请输入有效的邮箱地址'});
 if(!/^1[3-9]\d{9}$/.test(phone))return res.status(400).json({success:false,error:'请输入有效的中国大陆手机号'});
 const db = readUsers(); if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase())) return res.status(409).json({ success: false, error: '用户名已存在' });
 if(db.users.some(u=>!u.isGuest&&u.email.toLowerCase()===email))return res.status(409).json({success:false,error:'该邮箱已注册'});
 if(db.users.some(u=>!u.isGuest&&u.phone===phone))return res.status(409).json({success:false,error:'该手机号已注册'});
 const ipHash=registrationIpHash(req),ipStatus=billing.registrationIpStatus(ipHash);if(!ipStatus.allowed)return res.status(429).json({success:false,error:ipStatus.error});
 try{billing.consumeEmailVerification(email,securityHash(`${email}:${emailCode}`));}catch(error){return res.status(400).json({success:false,error:error.message});}
 const deviceHash=registrationDevice(req,res);
 const guestSession=sessions.get(cookies(req).pixel_mango_session); const guestUser=guestSession ? billing.getUser(guestSession.userId) : null;
 const p = passwordHash(password); const user={ id: crypto.randomUUID(), username, email, phone, registrationIpHash:ipHash,registrationDeviceHash:deviceHash,passwordSalt: p.salt, passwordHash: p.hash, encryptedConfig: encryptConfig({}), createdAt: new Date().toISOString() };
 db.users.push(user); writeUsers(db); const bonus=billing.claimRegistrationBonus(user.id,deviceHash);
 if(guestUser?.isGuest){billing.transferGuest(guestUser.id,user.id);migrateCreationOwner(guestUser.id,user.id);guestSession.userId=user.id;guestSession.expiresAt=Date.now()+SESSION_TTL;}
 else createSession(res,user.id);
 res.locals.auditUserId=user.id;
 res.json({ success: true, user:{id:user.id,username:user.username}, autoLogin:true,registrationBonusGranted:bonus.granted,message:bonus.granted?'注册成功，已获得100积分（永久有效）':'注册成功；该设备已领取过注册奖励，本次不再赠送积分' });
});
app.post('/api/auth/login', express.json(), (req, res) => {
 const user = readUsers().users.find(u => u.username.toLowerCase() === String(req.body.username || '').trim().toLowerCase());
 if (!user || !verifyPassword(String(req.body.password || ''), user)) return res.status(401).json({ success: false, error: '用户名或密码错误' });
 createSession(res,user.id); res.json({ success: true, user: { id: user.id, username: user.username } });
});
app.post('/api/auth/guest', (req,res)=>{
 const existing=sessions.get(cookies(req).pixel_mango_session); const existingUser=existing?billing.getUser(existing.userId):null;
 if(existingUser?.isGuest)return res.json({success:true,user:{id:existingUser.id,username:existingUser.username,isGuest:true}});
 const fingerprint=crypto.createHash('sha256').update(`${req.ip}|${req.headers['user-agent']||''}`).digest('hex');
 const user=billing.createGuest(fingerprint); createSession(res,user.id); res.json({success:true,user:{id:user.id,username:user.username,isGuest:true}});
});
app.post('/api/auth/logout', (req, res) => { res.locals.auditUserId=sessions.get(cookies(req).pixel_mango_session)?.userId; sessions.delete(cookies(req).pixel_mango_session); res.setHeader('Set-Cookie', 'pixel_mango_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); res.json({ success: true }); });
app.use('/api', (req, res, next) => { res.set('Cache-Control','private, no-store'); if (['/auth/register','/auth/login','/auth/logout','/auth/guest','/auth/email-code'].includes(req.path)||req.path.startsWith('/browser-agent/')) return next(); const s = sessions.get(cookies(req).pixel_mango_session); if (!s || s.expiresAt < Date.now()) return res.status(401).json({ success: false, error: '请先登录' }); const user = billing.getUser(s.userId); if (!user) return res.status(401).json({ success: false, error: '用户不存在' }); req.authUser = user; requestContext.run({ user }, next); });
app.post('/api/auth/change-password',express.json(),(req,res)=>{
 try{
  const user=currentUser(),oldPassword=String(req.body?.oldPassword||''),newPassword=String(req.body?.newPassword||'');
  if(user?.isGuest)return res.status(403).json({success:false,error:'访客请先注册正式账户'});
  if(!verifyPassword(oldPassword,user))return res.status(400).json({success:false,error:'当前密码不正确'});
  if(newPassword.length<8)return res.status(400).json({success:false,error:'新密码至少8位'});
  if(oldPassword===newPassword)return res.status(400).json({success:false,error:'新密码不能与当前密码相同'});
  const p=passwordHash(newPassword),db=readUsers(),stored=db.users.find(item=>item.id===user.id);
  stored.passwordSalt=p.salt;stored.passwordHash=p.hash;stored.updatedAt=new Date().toISOString();writeUsers(db);
  res.json({success:true});
 }catch(error){res.status(400).json({success:false,error:error.message||'修改密码失败'});}
});
app.get('/api/auth/me', (req, res) => {const user=currentUser(),w=billing.ensureWallet(user.id,user.isGuest?10:0);res.json({ success: true, user: { id:user.id,username:user.username,isGuest:Boolean(user.isGuest),credits:w.balance } });});
app.get('/api/account', (req,res)=>{const user=currentUser(),w=billing.ensureWallet(user.id,user.isGuest?10:0);res.json({success:true,data:{user:{id:user.id,username:user.username,isGuest:Boolean(user.isGuest),isAdmin:isAdminUser(user)},wallet:w,transactions:billing.transactions(user.id,12),simulationEnabled:process.env.NODE_ENV!=='production'}});});
app.get('/api/billing/products',(req,res)=>res.json({success:true,data:{products:billing.products(),paymentEnabled:alipayPayment.enabled,simulationEnabled:process.env.NODE_ENV!=='production'}}));
app.get('/api/billing/orders',(req,res)=>res.json({success:true,data:{orders:billing.paymentOrders(currentUser().id)}}));
app.post('/api/billing/orders/:id/alipay',express.json(),(req,res)=>{
 try{
  if(currentUser().isGuest)return res.status(403).json({success:false,error:'请先注册正式账户'});
  const order=billing.paymentOrder(currentUser().id,req.params.id);
  if(!order)return res.status(404).json({success:false,error:'订单不存在'});
  res.json({success:true,data:{paymentUrl:alipayPayment.checkout(order)}});
 }catch{res.status(400).json({success:false,error:'暂时无法发起付款，请确认支付已开放且订单未超过30分钟'});}
});
app.post('/api/billing/orders/:id/check',express.json(),async(req,res)=>{
 const order=billing.paymentOrder(currentUser().id,req.params.id);
 if(!order)return res.status(404).json({success:false,error:'订单不存在'});
 try{const result=await alipayPayment.reconcile(order);res.json({success:true,data:{order:result,wallet:billing.wallet(currentUser().id)}});}
 catch{res.status(502).json({success:false,error:'支付结果暂未确认，请稍后重试；请勿重复付款'});}
});
app.post('/api/billing/orders',express.json(),(req,res)=>{try{if(currentUser().isGuest)return res.status(403).json({success:false,error:'访客请先注册后月度会员'});res.json({success:true,data:{order:billing.createOrder(currentUser().id,String(req.body.productId||''))}});}catch(error){res.status(400).json({success:false,error:error.message});}});
app.post('/api/billing/orders/:id/simulate-pay',(req,res)=>{try{if(process.env.NODE_ENV==='production')return res.status(403).json({success:false,error:'生产环境已禁用模拟支付'});const order=billing.simulatePay(currentUser().id,req.params.id);res.json({success:true,data:{order,wallet:billing.wallet(currentUser().id)}});}catch(error){res.status(400).json({success:false,error:error.message});}});
app.post('/api/billing/redeem',express.json(),(req,res)=>{try{if(currentUser().isGuest)return res.status(403).json({success:false,error:'请先注册正式账户再使用兑换码'});const result=billing.redeemCode(currentUser().id,req.body?.code);res.json({success:true,data:{...result,wallet:billing.wallet(currentUser().id)}});}catch(error){res.status(400).json({success:false,error:error.message});}});
app.get('/api/admin/stats',(req,res)=>{try{if(!isAdminUser())return res.status(403).json({success:false,error:'无管理员权限'});res.json({success:true,data:{...billing.adminStats(req.query.days),operations:require('./admin-operations').report(billing.db,req.query.days)}});}catch(error){console.error('管理员统计加载失败:',error);res.status(500).json({success:false,error:'统计数据加载失败'});}});
app.get('/api/admin/users',(req,res)=>{try{if(!isAdminUser())return res.status(403).json({success:false,error:'无管理员权限'});res.json({success:true,data:billing.adminUsers(req.query)});}catch(error){console.error('管理员用户明细加载失败:',error);res.status(500).json({success:false,error:'用户明细加载失败'});}});
app.get('/api/settings', (req, res) => {
 const user=currentUser();
 if(user?.isGuest){
  const text=getTextConfig(),image=getImageConfig();
  return res.json({success:true,data:{platformManaged:true,platformProvider:{text:`${detectTextProvider(text)}_${detectTextBillingMode(text)}`,image:`${detectImageProvider(image)}_${detectImageBillingMode(image)}`},tavilyApiKeyConfigured:Boolean(getPlatformTavilyApiKey())}});
 }
 const c=currentConfig(),personalText=personalModelForm('text',c.text||{}),personalImage=personalModelForm('image',c.image||{});
 res.json({success:true,data:{
  platformManaged:false,
  text:{provider:detectTextProvider(personalText),billingMode:detectTextBillingMode(personalText),apiUrl:personalText.apiUrl||'',model:personalText.model||'',apiKeyConfigured:Boolean(personalText.apiKey),usingPlatform:!isCompleteModelConfig(personalText)},
  image:{provider:detectImageProvider(personalImage),billingMode:detectImageBillingMode(personalImage),apiUrl:personalImage.apiUrl||'',model:personalImage.model||'',apiKeyConfigured:Boolean(personalImage.apiKey),usingPlatform:!isCompleteModelConfig(personalImage)},
  wechatAppId:c.wechatAppId||'',wechatAppSecretConfigured:Boolean(c.wechatAppSecret),tavilyApiKeyConfigured:Boolean(c.tavilyApiKey),tavilyUsingPlatform:!c.tavilyApiKey&&Boolean(getPlatformTavilyApiKey()),tikhubApiTokenConfigured:Boolean(c.tikhubApiToken),
  xiaohongshuPublisher:{managed:Boolean(xhsNative),baseUrl:c.xiaohongshuPublisher?.baseUrl||'',authTokenConfigured:Boolean(c.xiaohongshuPublisher?.authToken)}
 }});
});
app.post('/api/settings', express.json(), (req, res) => { try { updateCurrentConfig(require('./settings-service').mergeSettings(currentConfig(),req.body||{})); accessTokenCache.delete(currentUser().id); res.json({success:true}); } catch(err) { res.status(400).json({success:false,error:err.message}); } });

app.post('/api/creations/latest', express.json({ limit: '100mb' }), (req, res) => {
 try {
 const payload = creationPayload(req.body);
 const db = readCreations();
 if (!db.latest || typeof db.latest !== 'object') db.latest = {};
 if (!Array.isArray(db.favorites)) db.favorites = [];
 const userLatest = db.latest[currentUser().id] || {};
 const existing = userLatest[payload.slot];
 userLatest[payload.slot] = persistCreationDataImage({ ...payload, id: crypto.randomUUID(), userId: currentUser().id, updatedAt: new Date().toISOString() },currentUser().id);
 db.latest[currentUser().id] = userLatest;
 writeCreations(db);
 res.json({ success: true, data: userLatest[payload.slot] });
 } catch (err) { res.status(400).json({ success: false, error: err.message }); }
});

app.get('/api/creations/latest', (req, res) => {
 const db = readCreations();
 const latest = db.latest && typeof db.latest === 'object' ? db.latest[currentUser().id] || {} : {};
 res.json({ success: true, data: { latest } });
});

app.post('/api/creations/favorite', express.json({ limit: '100mb' }), (req, res) => {
 try {
 const type = String(req.body?.type || '');
 const slot = /^[a-z0-9_-]{1,80}$/i.test(String(req.body?.slot || '')) ? String(req.body.slot) : type;
 const db = readCreations();
 if (!db.latest || typeof db.latest !== 'object') db.latest = {};
 if (!Array.isArray(db.favorites)) db.favorites = [];
 const latest = db.latest[currentUser().id]?.[slot] || db.latest[currentUser().id]?.[type];
 if (!latest) return res.status(404).json({ success: false, error: '没有可收藏的最新结果' });
 let record = { ...latest, output: { ...(latest.output || {}) }, id: crypto.randomUUID(), favorite: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
 record = persistCreationDataImage(record, currentUser().id);
 db.favorites.unshift(record);
 db.favorites = db.favorites.filter(item => item.userId !== currentUser().id).concat(db.favorites.filter(item => item.userId === currentUser().id).slice(0, 200));
 writeCreations(db);
 res.json({ success: true, data: record });
 } catch (err) { res.status(400).json({ success: false, error: err.message }); }
});

app.get('/api/creations', (req, res) => {
 const favorites = readCreations().favorites;
 const records = (Array.isArray(favorites) ? favorites : []).filter(item => item.userId === currentUser().id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
 res.json({ success: true, data: { records } });
});

app.delete('/api/creations/:id', (req, res) => {
 const db = readCreations();
 if (!Array.isArray(db.favorites)) db.favorites = [];
 const index = db.favorites.findIndex(item => item.id === req.params.id && item.userId === currentUser().id);
 if (index < 0) return res.status(404).json({ success: false, error: '记录不存在' });
 const [record] = db.favorites.splice(index, 1);
 const localUrl = record.output?.imageUrl;
 if (typeof localUrl === 'string' && localUrl.startsWith(`/generated/${currentUser().id}/`)) {
 const referenced=[...Object.values(db.latest?.[currentUser().id]||{}),...db.favorites].some(r=>r.output?.imageUrl===localUrl);
 if(!referenced && /^\/generated\/[a-zA-Z0-9-]+\/[a-zA-Z0-9-]+\.(png|jpg|webp)$/.test(localUrl))for(const base of [CREATION_ASSET_DIR,LEGACY_CREATION_ASSET_DIR]){
 const file=path.join(base,currentUser().id,path.basename(localUrl));try{fs.rmSync(file,{force:true});}catch{}
 }
 }
 writeCreations(db);
 res.json({ success: true });
});

// ========== 启动服务 ==========
const PORT = process.env.PORT || 3001;
const APP_BIND_HOST = String(process.env.APP_BIND_HOST || '127.0.0.1').trim() || '127.0.0.1';
app.listen(PORT, APP_BIND_HOST, () => {
 console.log(`🚀 服务已启动: http://${APP_BIND_HOST}:${PORT}`);
});

// ========== 1. 中间件配置 ==========

// 强制禁止浏览器缓存所有响应
app.use((req, res, next) => {
 res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
 res.setHeader('Pragma', 'no-cache');
 res.setHeader('Expires', '0');
 next();
});

// JSON 解析错误处理 - 需要在 express.json 之后
app.use(express.json({ limit: '100mb', strict: false, extended: true }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));

// 新增：专门捕获 JSON 解析错误
app.use((err, req, res, next) => {
 if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
 console.error('❌ JSON 解析错误:', err.message);
 return res.status(400).json({
 success: false,
 error: `请求体格式错误: ${err.message}`
 });
 }
 next();
});

// CORS
app.use((req, res, next) => {
 res.header('Access-Control-Allow-Origin', '*');
 res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
 res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
 if (req.method === 'OPTIONS') return res.sendStatus(200);
 next();
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, '../public/agents.html')));
// Keep bookmarks compatible; browsers inherit the original fragment on redirect.
app.get(['/agents', '/agents.html'], (req, res) => {
 const queryIndex = req.originalUrl.indexOf('?');
 res.redirect(308, '/' + (queryIndex === -1 ? '' : req.originalUrl.slice(queryIndex)));
});
app.get('/builtin-skills.json',(req,res)=>res.json(require('./agents/skills').listBuiltins().map(({id,name,description,experts,tools})=>({id,name,description,experts,tools,toolNames:tools.map(t=>require('./agents/registry').TOOL_CATALOG[t]?.name||t)}))));
app.get('/studio', (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));
// Legacy URLs remain usable, but must never fall through to public static serving.
app.use('/generated',(req,res)=>{
 res.set('Cache-Control','private, no-store').set('X-Content-Type-Options','nosniff');
 const session=sessions.get(cookies(req).pixel_mango_session);
 if(!session||session.expiresAt<Date.now()||!billing.getUser(session.userId))return res.status(401).end();
 let parts;try{parts=decodeURIComponent(req.path).split('/').filter(Boolean);}catch{return res.status(404).end();}
 const [owner,name]=parts;
 if(parts.length!==2||owner!==session.userId||!/^[a-zA-Z0-9-]+$/.test(owner)||!/^[a-zA-Z0-9-]+\.(png|jpg|webp)$/.test(name))return res.status(404).end();
 const db=readCreations(),url='/generated/'+owner+'/'+name;
 const records=[...Object.values(db.latest?.[owner]||{}),...(db.favorites||[]).filter(r=>r.userId===owner)];
 if(!records.some(r=>r.output?.imageUrl===url))return res.status(404).end();
 const dest=path.join(CREATION_ASSET_DIR,owner,name),legacy=path.join(LEGACY_CREATION_ASSET_DIR,owner,name);
 try{if(!fs.existsSync(dest)&&fs.existsSync(legacy)){fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(legacy,dest);}if(!fs.existsSync(dest))return res.status(404).end();res.sendFile(dest);}catch{res.status(404).end();}
});
app.use(express.static(path.join(__dirname, '../public')));

const { createRequestBilling, insightCreditCost } = require('./request-billing');
app.use(createRequestBilling(billing, currentUser));

// ========== 2. 配置读写 ==========
const CONFIG_DIR = process.env.APP_CONFIG_DIR ? path.resolve(process.env.APP_CONFIG_DIR) : path.join(__dirname, 'config');
if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });

function isCompleteModelConfig(config) {
 return Boolean(config?.apiUrl && config?.apiKey && config?.model);
}

function readDefaultModelConfig(fileName, fallback) {
 // Explicit server credentials take priority over legacy platform JSON files.
 if (isCompleteModelConfig(fallback)) return fallback;
 const configPath = path.join(CONFIG_DIR, fileName);
 try {
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (isCompleteModelConfig(config)) return config;
  console.warn(`平台模型配置不完整: ${fileName}`);
 } catch (error) {
  console.warn(`平台模型配置读取失败: ${fileName} (${error.message})`);
 }
 return fallback;
}

function getTextConfig() {
 const userConfig = currentConfig().text;
 if (isCompleteModelConfig(userConfig)) return userConfig;
 const fileName = currentUser()?.isGuest ? 'guest-text.json' : 'member-text.json';
 return readDefaultModelConfig(fileName, defaultModelConfig('text'));
}
function saveTextConfig(config) {
 updateCurrentConfig({ text: config });
}

function getPlatformTavilyApiKey() {
 const envKey = String(process.env.TAVILY_API_KEY || '').trim();
 if (envKey) return envKey;
 const configPath = path.join(__dirname, 'tavilyConfig.json');
 try {
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  return String(config.apiKey || '').trim();
 } catch {
  return '';
 }
}

function getTavilyApiKey() {
 return String(currentConfig().tavilyApiKey || '').trim() || getPlatformTavilyApiKey();
}

function generateTopicHtml(data) {
 const topics = Array.isArray(data?.topics) ? data.topics.slice(0, 4) : [];
 if (topics.length < 3) throw new Error('模型返回的选题数量不足');
 const list = value => (Array.isArray(value) ? value : []).filter(Boolean);
 return `<section class="topic-generation" style="display:grid;gap:18px;">${topics.map((topic, index) => {
 const advantages = list(topic.advantages).map(item => `<li style="margin:6px 0;">${formatEscape(item)}</li>`).join('');
 const disadvantages = list(topic.disadvantages).map(item => `<li style="margin:6px 0;">${formatEscape(item)}</li>`).join('');
 const outline = list(topic.outline).map(item => `<li style="margin:7px 0;">${formatEscape(item)}</li>`).join('');
 return `<article style="padding:20px;background:var(--bg-input);border:1px solid var(--border);border-radius:10px;color:var(--text-primary);">
 <h2 style="margin:0 0 14px;font-size:20px;color:var(--text-primary);">选题${index + 1}：${formatEscape(topic.title || '未命名选题')}</h2>
 <p style="margin:8px 0;line-height:1.8;"><strong>核心角度：</strong>${formatEscape(topic.coreAngle || '')}</p>
 <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0;"><span class="tag">工作量：${formatEscape(topic.workload || '')}</span><span class="tag">真实测试：${formatEscape(topic.needsRealTest || '')}</span><span class="tag">预计字数：${formatEscape(topic.estimatedWords || '')}</span></div>
 <h3 style="margin:16px 0 8px;font-size:16px;">大纲</h3><ol style="margin:0;padding-left:20px;line-height:1.8;">${outline}</ol>
 <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-top:16px;">
 <section style="padding:12px;background:rgba(101,193,140,.10);border-radius:8px;"><strong>优势</strong><ul style="margin:8px 0 0;padding-left:20px;">${advantages}</ul></section>
 <section style="padding:12px;background:rgba(224,116,106,.10);border-radius:8px;"><strong>劣势</strong><ul style="margin:8px 0 0;padding-left:20px;">${disadvantages}</ul></section>
 </div></article>`;
 }).join('')}</section>`;
}

// 活动通知 JSON 转 HTML
function generateEventHtml(data, eventInfo = {}) {
 const clean = value => formatEscape(String(value ?? '').replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').trim());
 const heading = text => `<h2 style="font-size:22px;font-weight:700;margin:32px 0 16px;text-align:center;color:#333;">${text}</h2>`;
 const paragraph = (text, size = 16) => `<p style="font-size:${size}px;line-height:1.9;margin:14px 20px;text-align:center;color:#555;">${clean(text)}</p>`;
 let html = data.title ? `<h1 style="font-size:28px;font-weight:700;margin:30px 0 24px;text-align:center;color:#222;">${clean(data.title)}</h1>` : '';

 html += heading('关于活动');
 (Array.isArray(data.about) ? data.about : [data.about]).filter(Boolean).forEach(item => { html += paragraph(item); });

 html += heading('活动亮点');
 const generatedHighlights = Array.isArray(data.highlights) ? data.highlights : [];
 const confirmedTitles = Array.isArray(eventInfo.highlights) && eventInfo.highlights.length
 ? eventInfo.highlights
 : generatedHighlights.map(item => typeof item === 'string' ? item : item.title).filter(Boolean);
 confirmedTitles.forEach((title, index) => {
 if (title) html += `<h3 style="font-size:18px;font-weight:650;margin:22px 0 10px;text-align:center;color:#333;">${clean(title)}</h3>`;
 const generated = generatedHighlights[index];
 const content = typeof generated === 'object' && Array.isArray(generated.content) ? generated.content : [];
 content.forEach(line => { html += paragraph(line, 15); });
 });

 html += heading('活动流程');
 html += `<section style="padding:0 20px;">`;
 const scheduleItems = Array.isArray(data.schedule) && data.schedule.length
 ? data.schedule
 : (Array.isArray(eventInfo.schedule)
 ? eventInfo.schedule.map(item => ({ time: item.time, activity: item.content, detail: '' }))
 : []);
 scheduleItems.forEach(item => {
 html += `<section style="margin-bottom:15px;padding:15px;background:#f9f9f9;border-radius:8px;text-align:center;">`;
 if (item.time) html += `<p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#333;text-align:center;">${clean(item.time)}</p>`;
 if (item.activity) html += `<p style="margin:0 0 6px;font-size:15px;font-weight:600;color:#555;text-align:center;">${clean(item.activity)}</p>`;
 if (item.detail) html += `<p style="margin:0;font-size:14px;line-height:1.8;color:#777;text-align:center;">${clean(item.detail)}</p>`;
 html += `</section>`;
 });
 html += `</section>`;

 const formatEventRange = value => String(value || '').replace(/(\d{4}年\d{1,2}月\d{1,2}日)\s+(\d{1,2}:\d{2})\s*(?:至|到|—|–|-)\s*(\d{4}年\d{1,2}月\d{1,2}日)\s+(\d{1,2}:\d{2})/, (all,startDate,startTime,endDate,endTime) => startDate===endDate ? `${startDate} ${startTime}-${endTime}` : `${startDate} ${startTime}-${endDate} ${endTime}`);
 const info = [
  ['活动时间', formatEventRange(eventInfo.time)], ['活动地点', eventInfo.location], ['活动费用', eventInfo.price || '免费'], ['面向人群', eventInfo.target || '不限']
 ].filter(([, value]) => value);
 html += heading('活动信息');
 html += `<section class="event-info-block" style="margin:0 20px 28px;text-align:center;">`;
 info.forEach(([label, value]) => {
  html += `<p style="margin:8px 0;color:#555;font-size:15px;line-height:1.8;text-align:center;"><strong style="color:#333;font-weight:650;">${clean(label)}｜</strong>${clean(value)}</p>`;
 });
 html += `</section>`;

 html += heading('温馨提示') + paragraph(data.tips || '请根据活动安排提前做好准备。', 15);
 html += heading('报名方式') + paragraph(data.registerInfo || '请联系活动主办方了解报名方式。');
 return html;
}

function extractFirstJsonObject(value) {
 const text=String(value || '');
 const start=text.indexOf('{');
 if(start<0)return '';
 let depth=0,inString=false,escaped=false;
 for(let index=start;index<text.length;index+=1){
  const char=text[index];
  if(inString){
   if(escaped)escaped=false;
   else if(char==='\\')escaped=true;
   else if(char==='"')inString=false;
   continue;
  }
  if(char==='"'){inString=true;continue;}
  if(char==='{')depth+=1;
  else if(char==='}'){
   depth-=1;
   if(depth===0)return text.slice(start,index+1);
  }
 }
 return '';
}
function getImageConfig() {
 const userConfig = currentConfig().image;
 if (isCompleteModelConfig(userConfig)) return userConfig;
 const fileName = currentUser()?.isGuest ? 'guest-image.json' : 'member-image.json';
 return readDefaultModelConfig(fileName, defaultModelConfig('image'));
}
function saveImageConfig(config) {
 updateCurrentConfig({ image: config });
}

// 风格列表（从 skills 读取）
function getImageStyleList(type) {
 const stylesFile = path.join(__dirname, '../skills/image-gen/config/styles.json');
 try {
 const data = JSON.parse(fs.readFileSync(stylesFile, 'utf8'));
 // 过滤出适用于当前类型的风格
 return data.styles.filter(s => s.applicableTo.includes(type)).map(s => ({
 id: s.id,
 name: s.name,
 description: s.description
 }));
 } catch {
 return [];
 }
}

function getImageStyle(styleId, type) {
 const stylesFile = path.join(__dirname, '../skills/image-gen/config/styles.json');
 try {
 const data = JSON.parse(fs.readFileSync(stylesFile, 'utf8'));
 return data.styles.find(style => style.id === styleId && style.applicableTo.includes(type)) || null;
 } catch {
 return null;
 }
}

// ========== 3. AI 调用通用函数（带超时和重试） ==========
function callAIWithTimeout(prompt, config, timeout = 30000) {
 return new Promise((resolve, reject) => {
 const timer = setTimeout(() => {
 reject(new Error('AI 响应超时，请稍后重试'));
 }, timeout);

 // 实际调用（非流式）
 const cfg = config.apiUrl ? config : getTextConfig();
 const { apiUrl, apiKey, model } = cfg;

 if (!apiUrl || !apiKey || !model) {
 clearTimeout(timer);
 reject(new Error('文本生成配置不完整'));
 return;
 }

 requestTextModel(cfg, { messages: [{ role: 'user', content: prompt }] })
 .then(async res => {
 const text = await res.text();
 if (!res.ok) {
 let detail = text.slice(0, 300);
 try { const parsed = JSON.parse(text); detail = parsed.error?.message || parsed.message || detail; } catch {}
 throw new Error(`文本模型 API 请求失败（${res.status}）：${detail}`);
 }
 return text;
 })
 .then(text => {
 clearTimeout(timer);
 resolve(text);
 })
 .catch(err => {
 clearTimeout(timer);
 const cause = err.cause?.code || err.cause?.message;
 reject(new Error(cause ? `无法连接文本模型 API：${cause}` : err.message));
 });
 });
}

// ========== 4. AI 生图核心函数 ==========
async function generateImage(prompt, config = {}, size = '2K', planSize = '2048*2048') {
 const cfg = config.apiUrl ? config : getImageConfig();
 const { apiUrl, apiKey, model } = cfg;

 if (!apiUrl || !apiKey || !model) {
 throw new Error('生图配置不完整');
 }

 const adaptedImageUrl = await generateWithImageAdapter({
  ...cfg,
  provider: detectImageProvider(cfg),
  prompt,
  size: planSize,
  resolution: size
 });
 return adaptedImageUrl;
}

// ========== 5. 路由：生成提示词（修复版） ==========
app.post('/api/ai/image/prompts', async (req, res) => {
 console.log('=== 收到生成提示词请求 ===');
 try {
 const { article, type, styleId, apiConfig } = req.body;
 if (!article) {
 return res.json({ success: false, error: '请提供文章内容' });
 }

 const cfg = apiConfig ? { ...getTextConfig(), ...apiConfig } : getTextConfig();
 const selectedStyle = getImageStyle(styleId, type);
 if (!selectedStyle) {
 return res.json({ success: false, error: '请选择有效的生成风格' });
 }

 // 构建 prompt
 const size = type === 'cover'
 ? '2.35:1 ultra-wide landscape, 1800x766 pixels'
 : '16:9 landscape, 1920x1080 pixels';

 // 从外部文件读取 prompt 模板
 const promptFile = path.join(__dirname, '../skills/image-gen/references/prompts.md');
 let promptTemplate = '';
 try {
 const content = fs.readFileSync(promptFile, 'utf8');
 // 根据 type 选择对应的模板
 if (type === 'cover') {
 const match = content.match(/## 生成封面提示词[\s\S]*?```\n([\s\S]*?)```/);
 promptTemplate = match ? match[1] : '';
 } else {
 const match = content.match(/## 生成正文配图提示词[\s\S]*?```\n([\s\S]*?)```/);
 promptTemplate = match ? match[1] : '';
 }
 } catch (e) {
 console.error('读取 prompts.md 失败:', e);
 }

 if (!promptTemplate) {
 promptTemplate = '请根据文章内容生成 2 个 AI 绘画提示词';
 }

 // 封面与专家工作台共用同一份设计规范，保持原有输出格式和选定风格。
 const coverReference = type === 'cover'
 ? '\n\n'+require('./agents/skills/visual--cover/scripts/design-guide').coverDesignGuide()
 : '';
 // 替换占位符
 const prompt = (promptTemplate + coverReference)
 .replace(/\{\{article\}\}/g, article)
 .replace(/2\.35:1 ultra-wide landscape, 1800x766 pixels/g, size)
 .replace(/16:9 landscape, 1920x1080 pixels/g, size)
 + `\n\n已选择视觉风格：${selectedStyle.name}（${selectedStyle.description}）。生成的两条提示词都必须明显体现该风格，但构图方案应不同。提示词以自然、具体的中文为主；尺寸、比例、色值、品牌名和必要的视觉设计术语可以保留英文。只返回原模板要求的 JSON，不要添加解释。`;

 // 调用 AI（带超时）
 const aiResponse = await callAIWithTimeout(prompt, cfg, 60000);

 console.log('AI返回:', aiResponse.substring(0, 500));

 // 尝试从响应中提取 JSON
 let jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
 if (!jsonMatch) {
 console.error('AI 响应不含 JSON:', aiResponse);
 return res.json({ success: false, error: 'AI 返回格式异常，未找到 JSON' });
 }

 let result;
 try {
 result = JSON.parse(jsonMatch[0]);
 } catch (e) {
 console.error('JSON 解析失败:', jsonMatch[0]);
 return res.json({ success: false, error: 'AI 返回的 JSON 格式错误' });
 }

 // 如果返回的是 {choices: [...]} 格式，说明AI把整个响应包了一层
 if (result.choices && result.choices[0] && result.choices[0].message) {
 const content = result.choices[0].message.content;
 // 再次提取 JSON
 const innerMatch = content.match(/\{[\s\S]*\}/);
 if (innerMatch) {
 try {
 result = JSON.parse(innerMatch[0]);
 } catch (e) {
 return res.json({ success: false, error: 'AI 返回的 JSON 格式错误' });
 }
 }
 }

 if (result.prompts && Array.isArray(result.prompts) && result.prompts.length >= 2) {
 res.json({ success: true, data: { prompts: result.prompts } });
 } else {
 res.json({ success: false, error: 'AI 未返回有效的提示词数组' });
 }
 } catch (err) {
 console.error('生成提示词错误:', err);
 res.json({ success: false, error: err.message || '服务器内部错误' });
 }
});

// ========== 6. 路由：生成图片（已有） ==========
app.post('/api/ai/image/generate-with-style', async (req, res) => {
 console.log('=== 收到生图请求 ===');
 try {
 const { prompt, styleId, type, apiConfig } = req.body;
 if (!prompt || !styleId) {
 return res.json({ success: false, error: '请提供提示词和风格' });
 }

 const sizeMap = { cover: '2K', body: '2K' };
 const planSizeMap = { cover: '2560*1088', body: '2560*1440' };
 const size = sizeMap[type] || '2K';

 const selectedStyle = getImageStyle(styleId, type);
 if (!selectedStyle) {
 return res.json({ success: false, error: '生成风格不存在或不适用于当前类型' });
 }
 const stylePrompt = selectedStyle.prompt.replace(/\{size\}/g, type === 'cover'
 ? '2.35:1 ultra-wide landscape, 1800x766 pixels'
 : '16:9 landscape, 1920x1080 pixels');
 const finalPrompt = `${prompt}\n\n必须严格采用以下视觉风格，并让风格特征清晰可辨：\n${stylePrompt}`;
 const imageUrl = await generateImage(finalPrompt, apiConfig || {}, size, planSizeMap[type] || '2048*2048');
 res.json({ success: true, data: { url: imageUrl, revisedPrompt: finalPrompt } });
 } catch (err) {
 console.error('生图错误:', err);
 res.json({ success: false, error: err.message });
 }
});

app.post('/api/ai/poster/plan', async (req, res) => {
 try {
 const plan=await require('./agents/skills/visual--activity-poster/scripts/plan').planPoster(req.body||{},{config:getTextConfig(),callAIWithTimeout});
 res.json({ success: true, data: { plan } });
 } catch (err) {
 console.error('生成海报方案失败:', err);
 res.json({ success: false, error: err.message });
 }
});

app.post('/api/ai/poster/background', async (req, res) => {
 try {
 const { backgroundPrompt, style, ratio, design, category, useTextVisual } = req.body || {};
 if (!backgroundPrompt) return res.json({ success: false, error: '缺少背景描述' });
 const ratioText = ratio === '1:1' ? '1:1 square' : ratio === '9:16' ? '9:16 vertical' : '3:4 vertical';
 let posterStyle = {};
 try { posterStyle = JSON.parse(fs.readFileSync(path.join(__dirname, '../skills/poster-gen/styles.json'), 'utf8')).styles?.[style] || {}; } catch {}
 const backgroundPromptName = category === '产品分享' ? 'product-background-prompt.md' : 'activity-background-prompt.md';
 const backgroundTemplate = fs.readFileSync(path.join(__dirname, `../skills/poster-gen/${backgroundPromptName}`), 'utf8');
 const prompt = backgroundTemplate
   .replaceAll('{{ratio}}', ratioText)
   .replaceAll('{{backgroundPrompt}}', String(backgroundPrompt))
   .replaceAll('{{style}}', String(style || ''))
   .replaceAll('{{styleDescription}}', String(posterStyle.background || ''));
 const posterSizeMap = { '1:1': '2048*2048', '9:16': '1440*2560', '3:4': '1536*2048' };
 const imageUrl = await generateImage(prompt, {}, '2K', posterSizeMap[ratio] || '1536*2048');
 const imageResponse = await fetch(imageUrl);
 if (!imageResponse.ok) throw new Error(`背景图片下载失败 (${imageResponse.status})`);
 const contentType = imageResponse.headers.get('content-type') || 'image/png';
 if (!contentType.startsWith('image/')) throw new Error('生图接口返回的不是图片');
 const arrayBuffer = await imageResponse.arrayBuffer();
 const buffer = Buffer.from(arrayBuffer);
 if (buffer.length > 15 * 1024 * 1024) throw new Error('背景图片过大');
 res.json({ success: true, data: { imageData: `data:${contentType};base64,${buffer.toString('base64')}` } });
 } catch (err) {
 console.error('生成海报背景失败:', err);
 res.json({ success: false, error: err.message });
 }
});

// ========== 7. 其他路由（写作、排版等）==========
// ========== 流式写作接口 ==========
app.post('/api/ai/write', async (req, res) => {
 console.log('=== 收到写作请求 ===');

 const { topic, type, eventInfo, reference } = req.body || {};
 console.log('topic:', topic, 'type:', type);

 if (!topic) {
 return res.send(JSON.stringify({ success: false, error: '请输入文章主题' }));
 }

 const cfg = getTextConfig();


 if (!cfg.apiUrl || !cfg.apiKey || !cfg.model) {
 return res.send(JSON.stringify({ success: false, error: '请先配置 API' }));
 }

 // 构建 prompt
 let prompt = '';
 if (type === 'topic_gen') {
 const promptFile = path.join(__dirname, '../skills/topic-gen/prompts.md');
 let promptTemplate = '';
 try {
 promptTemplate = fs.readFileSync(promptFile, 'utf8');
 } catch (e) {
 console.error('读取选题生成 prompt 文件失败:', e);
 return res.send(JSON.stringify({ success: false, error: '选题生成模板读取失败' }));
 }
 prompt = `${promptTemplate}\n\n## 本次用户提供的主题或 brief\n${topic}\n\n请严格按照以上要求生成 3-4 个明显不同的公众号选题方向，只返回模板规定的合法 JSON，不要 Markdown，不要先写文章，也不要替用户做选择。`;
 } else if (type === 'title_gen') {
 const promptFile = path.join(__dirname, '../skills/writing/title-prompts.md');
 try {
  prompt = fs.readFileSync(promptFile, 'utf8').replace(/\{\{content\}\}/g, topic);
 } catch (e) {
  console.error('读取标题生成 prompt 文件失败:', e);
  return res.send(JSON.stringify({ success: false, error: '标题生成模板读取失败' }));
 }
 } else if (type === 'event_highlights' && eventInfo) {
 const promptFile = path.join(__dirname, '../skills/event-notice/highlights-prompt.md');
 let promptTemplate = '';
 try {
 promptTemplate = fs.readFileSync(promptFile, 'utf8');
 } catch (e) {
 console.error('读取活动亮点 prompt 文件失败:', e);
 return res.send(JSON.stringify({ success: false, error: '活动亮点模板读取失败' }));
 }
 prompt = promptTemplate
 .replace(/\{\{topic\}\}/g, eventInfo.title || topic)
 .replace(/\{\{time\}\}/g, eventInfo.time || '待定')
 .replace(/\{\{startTime\}\}/g, eventInfo.startTime || '待定')
 .replace(/\{\{endTime\}\}/g, eventInfo.endTime || '待定')
 .replace(/\{\{location\}\}/g, eventInfo.location || '待定')
 .replace(/\{\{price\}\}/g, eventInfo.price || '待定')
 .replace(/\{\{target\}\}/g, eventInfo.target || '待定')
 .replace(/\{\{schedule\}\}/g, eventInfo.schedule ? JSON.stringify(eventInfo.schedule) : '');
 } else if (type === 'event' && eventInfo) {
 // 活动发布：从外部文件读取 prompt 模板
 const promptFile = path.join(__dirname, '../skills/event-notice/prompt.md');
 let promptTemplate = '';
 try {
 promptTemplate = fs.readFileSync(promptFile, 'utf8');
 } catch (e) {
 console.error('读取活动 prompt 文件失败:', e);
 promptTemplate = '请根据以下活动信息创作一篇公众号活动通知：主题：{{topic}}，时间：{{time}}，地点：{{location}}。参考资料：{{reference}}';
 }

 // 替换占位符
 prompt = promptTemplate
 .replace(/\{\{topic\}\}/g, eventInfo.title || topic)
 .replace(/\{\{time\}\}/g, eventInfo.time || '待定')
 .replace(/\{\{startTime\}\}/g, eventInfo.startTime || '待定')
 .replace(/\{\{endTime\}\}/g, eventInfo.endTime || '待定')
 .replace(/\{\{location\}\}/g, eventInfo.location || '待定')
 .replace(/\{\{price\}\}/g, eventInfo.price || '待定')
 .replace(/\{\{target\}\}/g, eventInfo.target || '待定')
 .replace(/\{\{schedule\}\}/g, eventInfo.schedule ? JSON.stringify(eventInfo.schedule) : '')
 .replace(/\{\{highlights\}\}/g, JSON.stringify(eventInfo.highlights || []))
 .replace(/\{\{reference\}\}/g, String(reference || '').trim() || '无');
 } else {
 const promptFile = path.join(__dirname, '../skills/writing/general-prompts.md');
 try {
  prompt = fs.readFileSync(promptFile, 'utf8').replace(/\{\{topic\}\}/g, topic);
 } catch (e) {
  console.error('读取通用写作 prompt 文件失败:', e);
  return res.send(JSON.stringify({ success: false, error: '通用写作模板读取失败' }));
 }
 }

 if (type !== 'event' && String(reference || '').trim()) {
  prompt += `\n\n## 用户提供的参考资料\n${String(reference).trim()}\n\n请以这些资料为参考，不要虚构资料中没有的事实、数字、政策或来源；如果资料存在不确定内容，请使用审慎表达。`;
 }

 console.log('开始调用AI...');

 try {
 const response = await requestTextModel(cfg, { messages: [{ role: 'user', content: prompt }] });

 console.log('AI响应状态:', response.status);

 const text = await response.text();
 console.log('AI响应:', text.substring(0, 200));

 if (!text || text.trim() === '') {
 return res.send(JSON.stringify({ success: false, error: 'API 返回为空，请检查配置或重启服务' }));
 }

 let result;
 try {
 result = JSON.parse(text);
 } catch {
 return res.send(JSON.stringify({ success: false, error: 'API返回格式错误: ' + text.substring(0, 100) }));
 }

 if (result.choices && result.choices[0] && result.choices[0].message) {
 console.log('AI生成成功');
 const content = result.choices[0].message.content;

 if (type === 'topic_gen') {
 try {
 const jsonMatch = content.match(/\{[\s\S]*\}/);
 if (!jsonMatch) throw new Error('模型未返回 JSON');
 const topicData = JSON.parse(jsonMatch[0]);
 const html = generateTopicHtml(topicData);
 return res.send(JSON.stringify({ success: true, data: { content: html, topics: topicData.topics } }));
 } catch (e) {
 console.error('解析选题 JSON 失败:', e);
 return res.send(JSON.stringify({ success: false, error: '选题结果格式不正确，请重新生成' }));
 }
 }

 if (type === 'title_gen') {
 try {
  const jsonText=extractFirstJsonObject(content);
  if(!jsonText)throw new Error('模型未返回 JSON');
  const parsed=JSON.parse(jsonText);
  const titles=(Array.isArray(parsed?.titles)?parsed.titles:[]).map(value=>String(value||'').trim()).filter(Boolean).slice(0,3);
  if(titles.length!==3)throw new Error('模型未返回 3 个标题');
  return res.send(JSON.stringify({success:true,data:{titles}}));
 } catch(e) {
  console.error('解析标题生成结果失败:',e);
  return res.send(JSON.stringify({success:false,error:'标题结果格式不正确，请重新生成'}));
 }
 }

 if (type === 'event_highlights') {
 try {
 const jsonMatch = content.match(/\{[\s\S]*\}/);
 const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
 const highlights = Array.isArray(parsed?.highlights) ? parsed.highlights.map(item => String(item).trim()).filter(Boolean).slice(0, 6) : [];
 if (!highlights.length) throw new Error('模型未返回有效亮点');
 return res.send(JSON.stringify({ success: true, data: { highlights } }));
 } catch (e) {
 console.error('解析活动亮点失败:', e);
 return res.send(JSON.stringify({ success: false, error: '活动亮点解析失败，请重试' }));
 }
 }

 // 活动发布类型：解析 JSON 并转换成 HTML
 if (type === 'event') {
 try {
 // 提取第一个完整 JSON 对象，忽略模型偶尔追加的代码块或多余右括号。
 const jsonText = extractFirstJsonObject(content);
 if (jsonText) {
 const eventData = JSON.parse(jsonText);
 const html = generateEventHtml(eventData, eventInfo);
 res.send(JSON.stringify({ success: true, data: { content: html } }));
 return;
 }
 } catch (e) {
 console.error('解析活动 JSON 失败:', e);
 }
 }

 res.send(JSON.stringify({ success: true, data: { content } }));
 } else if (result.error) {
 console.log('AI错误:', result.error);
 res.send(JSON.stringify({ success: false, error: result.error.message || 'API错误' }));
 } else {
 console.log('AI返回格式异常');
 res.send(JSON.stringify({ success: false, error: '生成失败' }));
 }
 } catch (err) {
 console.error('写作错误:', err);
 res.send(JSON.stringify({ success: false, error: err.message }));
 }
});

function formatEscape(value) {
 return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function getGeneralTheme(style) {
 const themes = loadGeneralThemes();
 return themes[style] || themes.business;
}

function getOutdoorTheme(style) {
 const themes = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/outdoor-themes.json'), 'utf8'));
 return themes[style] || themes.efficient;
}

function applyOutdoorTheme(template, theme) {
 return Object.entries(theme).reduce((html, [key, value]) => html.replaceAll(`{{${key}}}`, String(value)), template);
}

function extractFormatStructure(content, originalText) {
 const cleaned = String(content || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
 try {
 const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
 if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
 } catch (error) { console.warn('排版结构 JSON 解析失败，使用本地结构识别:', error.message); }
 const parts = String(originalText || '').split(/\n\s*\n/).map(item => item.trim()).filter(Boolean);
 let title = '文章标题';
 if (parts[0] && parts[0].length < 50 && !/[。！？]$/.test(parts[0])) title = parts.shift().replace(/^#+\s*/, '');
 return { title, lead: '', blocks: parts.map(item => item.length < 30 && !/[。！？]$/.test(item) ? { type: 'heading', content: item.replace(/^#+\s*/, '') } : { type: 'paragraph', content: item }) };
}

function renderGeneralFormat(structure, theme) {
 const lead = String(structure?.lead || '').trim();
 const wrapperStyle = `margin:0;padding:26px 20px 38px;background:${theme.pageBackground};color:${theme.bodyText};font-family:${theme.fontFamily};box-sizing:border-box;word-break:break-word;`;
 const leadHtml = lead ? `<section style="margin:0 0 26px;padding:17px 20px;background:${theme.cardBackground};color:${theme.cardText};border:1px solid ${theme.border};border-radius:${theme.radius};box-sizing:border-box;${theme.leadStyle || ''}"><p style="margin:0;font-size:16px;line-height:1.95;text-align:justify;">${formatEscape(lead)}</p></section>` : '';
 let headingIndex = 0;
 const heading = content => {
  headingIndex += 1;
  const marker = theme.headingMarker === 'number'
   ? `<span style="display:inline-block;min-width:38px;margin-right:8px;color:${theme.accent};font-family:Consolas,monospace;font-size:${theme.headingNumberSize || '14px'};font-weight:700;line-height:1;vertical-align:baseline;">${formatEscape(theme.headingPrefix || '')}${String(headingIndex).padStart(2, '0')}</span>`
   : theme.headingMarker === 'dot' ? `<span style="display:inline-block;margin-right:10px;color:${theme.accent};font-size:16px;vertical-align:baseline;">●</span>` : '';
  return `<h2 style="${theme.h2}">${marker}${formatEscape(content)}</h2>`;
 };
 const blocks = Array.isArray(structure?.blocks) ? structure.blocks : [];
 const blocksHtml = blocks.map(block => {
 const type = block?.type, content = formatEscape(block?.content || '').replace(/\r\n|\r|\n/g, '<br>');
 if (type === 'heading') return heading(block.content || '');
 if (type === 'highlight') return `<section style="${theme.quote}">${content}</section>`;
 if (type === 'quote') return `<blockquote style="${theme.quote}">${content}</blockquote>`;
 if (type === 'list') return `<ul style="margin:18px 0;padding-left:25px;color:${theme.bodyText};font-size:16px;line-height:1.95;">${(Array.isArray(block.items) ? block.items : []).map(item => `<li style="margin:7px 0;">${formatEscape(item)}</li>`).join('')}</ul>`;
 if (type === 'image' && block.src) return `<section style="margin:24px 0;text-align:center;"><img src="${formatEscape(block.src)}" alt="${formatEscape(block.alt || '')}" style="${theme.imgPlaceholder};height:auto;object-fit:contain;" />${block.caption ? `<p style="margin:8px 0 0;color:${theme.mutedText};font-size:13px;line-height:1.6;text-align:center;">${formatEscape(block.caption)}</p>` : ''}</section>`;
 if (type === 'divider') return `<hr style="${theme.hr}" />`;
 return content ? `<p style="${theme.p}">${content.replace(/&lt;strong&gt;([\s\S]*?)&lt;\/strong&gt;/g, `<strong style="${theme.strong}">$1</strong>`)}</p>` : '';
 }).join('');
 const template = fs.readFileSync(path.join(__dirname, '../templates/general.html'), 'utf8').replace(/^<!--[\s\S]*?-->\s*/, '');
 return template.replace('{{wrapperStyle}}', () => wrapperStyle).replace('{{leadHtml}}', () => leadHtml).replace('{{blocksHtml}}', () => blocksHtml);
}

function finalizeGeneralThemeHtml(value, theme) {
 let headingIndex = 0;
 const withoutTitle = String(value || '').replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi, '');
 const decorated = withoutTitle.replace(/<h2\b([^>]*)>/gi, (tag, attributes) => {
  headingIndex += 1;
  const marker = theme.headingMarker === 'number'
   ? `<span style="display:inline-block;min-width:38px;margin-right:8px;color:${theme.accent};font-family:Consolas,monospace;font-size:${theme.headingNumberSize || '14px'};font-weight:700;line-height:1;vertical-align:baseline;">${formatEscape(theme.headingPrefix || '')}${String(headingIndex).padStart(2, '0')}</span>`
   : theme.headingMarker === 'dot'
    ? `<span style="display:inline-block;margin-right:10px;color:${theme.accent};font-size:16px;vertical-align:baseline;">●</span>`
    : '';
  return `<h2${attributes}>${marker}`;
 });
 return `<section style="display:block;width:100%;margin:0;padding:28px 20px 40px;background:${theme.pageBackground};background-color:${theme.pageBackground};color:${theme.bodyText};font-family:${theme.fontFamily};box-sizing:border-box;word-break:break-word;">${decorated}</section>`;
}

function cleanFormatModelHtml(value) {
 return String(value || '')
  .replace(/^\s*```(?:html)?\s*/i, '')
  .replace(/\s*```\s*$/i, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
}

function formatComparableText(value) {
 return String(value || '')
  .replace(/<[^>]+>/g, '')
  .replace(/&(?:#\d+|#x[\da-f]+|[a-z]+);/gi, '')
  .replace(/[\s\p{P}\p{S}]/gu, '')
  .toLowerCase();
}

function hasBalancedFormatHtml(value) {
 const voidTags = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
 const stack = [];
 for (const match of String(value || '').matchAll(/<\/?([a-z][\w-]*)\b[^>]*>/gi)) {
  const token = match[0], tag = match[1].toLowerCase();
  if (voidTags.has(tag) || /\/>$/.test(token)) continue;
  if (!token.startsWith('</')) stack.push(tag);
  else if (stack.pop() !== tag) return false;
 }
 return stack.length === 0;
}

function repairFormatHtmlBalance(value) {
 const html = String(value || '');
 const voidTags = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
 const stack = [];
 let result = '';
 let cursor = 0;
 for (const match of html.matchAll(/<\/?([a-z][\w-]*)\b[^>]*>/gi)) {
  const token = match[0], tag = match[1].toLowerCase(), index = match.index || 0;
  result += html.slice(cursor, index);
  cursor = index + token.length;
  if (voidTags.has(tag) || /\/>$/.test(token)) {
   result += token;
   continue;
  }
  if (!token.startsWith('</')) {
   stack.push(tag);
   result += token;
   continue;
  }
  const openIndex = stack.lastIndexOf(tag);
  if (openIndex < 0) continue;
  while (stack.length - 1 > openIndex) result += `</${stack.pop()}>`;
  stack.pop();
  result += token;
 }
 result += html.slice(cursor);
 while (stack.length) result += `</${stack.pop()}>`;
 return result;
}

function getFormatOutputDiagnostics(sourceText, html) {
 const source = formatComparableText(sourceText);
 const output = formatComparableText(html);
 const balanced = hasBalancedFormatHtml(html);
 const marker = /<span\b[^>]*data-format-complete\s*=\s*["']?true["']?[^>]*>\s*<\/span>/i.test(String(html || ''));
 if (!source || !output) return { complete:false,balanced,marker,coverage:0,tailCoverage:0 };
 const chunkCoverage = (value, size) => {
  const chunks=[];
  for(let index=0;index<value.length;index+=size){const chunk=value.slice(index,index+size);if(chunk.length>=Math.min(6,size))chunks.push(chunk);}
  if(!chunks.length)return output.includes(value)?1:0;
  return chunks.filter(chunk=>output.includes(chunk)).length/chunks.length;
 };
 const tailWindow=source.slice(-Math.min(120,source.length));
 const exactTail=source.slice(-Math.min(12,source.length));
 const coverage=chunkCoverage(source,14),tailCoverage=chunkCoverage(tailWindow,10);
 // 完成标记与末尾覆盖用于判断内容是否写完；标签问题交给返回前的修复流程处理。
 const markerComplete=marker&&coverage>=.65&&tailCoverage>=.75;
 const fallbackComplete=balanced&&(output.includes(exactTail)||(coverage>=.78&&tailCoverage>=.5));
 const complete=markerComplete||fallbackComplete;
 return { complete,balanced,marker,coverage,tailCoverage };
}

function removeFormatCompletionMarker(value){
 return String(value||'').replace(/<span\b[^>]*data-format-complete\s*=\s*["']?true["']?[^>]*>\s*<\/span>/gi,'');
}

async function requestFormatCompletion(cfg, messages, retryEmpty = true) {
 const response = await requestTextModel(cfg, { messages, max_tokens: 8192, ...directOutputOptions(cfg) });
 const responseText = await response.text();
 if (!response.ok) throw new Error(`API错误 (${response.status}): ${responseText.slice(0, 300)}`);
 let result;
 try { result = JSON.parse(responseText); }
 catch { throw new Error('API返回格式错误: ' + responseText.slice(0, 100)); }
 if (result.error) throw new Error(result.error.message || 'API错误');
 const choice = result?.choices?.[0];
 const finishReason = choice?.finish_reason || '';
 const raw = choice?.message?.content;
 const content = Array.isArray(raw) ? raw.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('') : raw;
 if (typeof content === 'string' && content.trim()) return { content: cleanFormatModelHtml(content), finishReason };
 console.warn('排版模型未返回正文', {model:cfg.model, finishReason, completionTokens:result?.usage?.completion_tokens,
  reasoningTokens:result?.usage?.completion_tokens_details?.reasoning_tokens, retried:!retryEmpty});
 if (choice?.message?.refusal || finishReason === 'content_filter') throw new Error('模型拒绝输出排版内容');
 if (retryEmpty && choice && ['', 'length', 'stop'].includes(finishReason)) return requestFormatCompletion(cfg, messages, false);
 throw new Error('排版模型未返回正文（结束原因 '+(finishReason || '未提供')+'）');
}

async function formatContent(input,options={}) {
 const {text,style,template,theme}=input;
 if(!text)throw new Error('请输入需要排版的文本内容');
 const cfg = getTextConfig();
 if(template==='imported')return require('./format-imported-plan').planImportedFormat(input, messages=>requestFormatCompletion(cfg,messages));

 // 从外部文件读取排版样式配置
 if (template === 'outdoor' && theme === 'xiumiBusinessBlue') {
  return require('./format-business-blue').formatBusinessBlue(text, messages => requestFormatCompletion(cfg, messages));
 }
 const stylesFile = path.join(__dirname, '../templates/styles.json');
 let styles = {};
 try {
 styles = loadGeneralThemes();
 } catch (e) {
 console.error('读取样式配置文件失败:', e);
 // 使用内联备用样式
 styles = {
 business: { h1: '', h2: '', p: '', strong: '', hr: '', quote: '', imgPlaceholder: '' },
 geek: { h1: '', h2: '', p: '', strong: '', hr: '', quote: '', imgPlaceholder: '' },
 wenyi: { h1: '', h2: '', p: '', strong: '', hr: '', quote: '', imgPlaceholder: '' }
 };
 }

 const isOutdoor = template === 'outdoor' || style === 'outdoor';
 // 兼容 '文艺' 和 'wenyi' 两种key
 const normalizedStyle = isOutdoor ? (theme || (style !== 'outdoor' ? style : 'efficient')) : (style === '文艺' ? 'wenyi' : style);
 const currentStyle = isOutdoor ? styles.outdoor : (styles[normalizedStyle] || styles.business);
 const styleName = currentStyle.name || '简约商务风';
 const outdoorTheme = isOutdoor ? getOutdoorTheme(normalizedStyle) : null;

 // 从外部文件读取排版 prompt；特殊模板可指定独立 prompt 和参考 HTML
 const promptName = isOutdoor ? (outdoorTheme?.promptFile || currentStyle.promptFile || 'outdoor-prompts.md') : 'format-prompts.md';
 const promptFile = path.join(__dirname, `../skills/format/${promptName}`);
 let promptTemplate = '';
 try {
 promptTemplate = fs.readFileSync(promptFile, 'utf8');
 } catch (e) {
 console.error('读取排版 prompt 文件失败:', e);
 promptTemplate = '请将以下文本转换成带行内样式的HTML：{{text}}';
 }

 let templateReference = '';
 if (isOutdoor && currentStyle.templateFile) {
 try {
 const templateFile = outdoorTheme?.templateFile || currentStyle.templateFile;
 templateReference = fs.readFileSync(path.join(__dirname, `../templates/${templateFile}`), 'utf8');
 templateReference = applyOutdoorTheme(templateReference, outdoorTheme);
 } catch (e) {
 console.error('读取排版参考模板失败:', e);
 }
 }

 // 替换占位符
 let prompt = promptTemplate
 .replace(/\{\{styleName\}\}/g, styleName)
 .replace(/\{\{h1\}\}/g, currentStyle.h1)
 .replace(/\{\{h2\}\}/g, currentStyle.h2)
 .replace(/\{\{p\}\}/g, currentStyle.p)
 .replace(/\{\{strong\}\}/g, currentStyle.strong)
 .replace(/\{\{hr\}\}/g, currentStyle.hr)
 .replace(/\{\{quote\}\}/g, currentStyle.quote)
 .replace(/\{\{imgPlaceholder\}\}/g, currentStyle.imgPlaceholder)
 .replace(/\{\{templateReference\}\}/g, templateReference)
 .replace(/\{\{themeName\}\}/g, outdoorTheme?.name || styleName)
 .replace(/\{\{text\}\}/g, text);
 if (isOutdoor && outdoorTheme) {
 prompt = Object.entries(outdoorTheme).reduce((value, [key, item]) => value.replaceAll(`{{${key}}}`, String(item)), prompt);
 }

 // 大模型偶尔会因输出上限停在文章中途。最多续写 3 次，并用原文末尾校验完整性。
 if (options.preserve) prompt += '\n【已确认内容】输入不含文章主标题，首段及所有小标题必须保留。只排版，不改写、不删减。输入中的 PMIMAGE数字END 是图片位置标记，逐个原样保留在原位置且只出现一次，不生成 img 或图片占位，不增加标题、摘要、日期、来源等原文没有的内容。不要将编号与项目符号视为需要删除的正文。';
 const messages = [{ role: 'user', content: `${prompt}\n\n【完整性硬性要求】必须排版至原文最后一段，不得省略任何正文。完成最后一段并闭合全部 HTML 标签后，必须在输出末尾追加 <span data-format-complete="true"></span>，该标记前不能遗漏正文。` }];
 let htmlContent = '';
 let finishReason = '';
 for (let attempt = 0; attempt < 4; attempt += 1) {
  options.progress?.(attempt?'正在补全排版内容，不重复扣积分':'正在按模板组件排版');
  const completion = await requestFormatCompletion(cfg, messages);
  htmlContent += completion.content;
  finishReason = completion.finishReason;
  const diagnostics = getFormatOutputDiagnostics(text, htmlContent);
  console.log(`排版 - 第 ${attempt + 1} 段，finish_reason=${finishReason || '未提供'}，完整性=${diagnostics.complete ? '通过' : '未通过'}，标记=${diagnostics.marker?'有':'无'}，标签=${diagnostics.balanced?'闭合':'未闭合'}，正文覆盖=${Math.round(diagnostics.coverage*100)}%，末尾覆盖=${Math.round(diagnostics.tailCoverage*100)}%`);
  if (diagnostics.complete && finishReason !== 'length') break;
  if (attempt === 3) throw new Error('排版结果未完整，已自动续写 3 次，请缩短文章后重试');
  messages.push({ role: 'assistant', content: completion.content });
  messages.push({ role: 'user', content: '上一段 HTML 尚未通过完整性校验。请从刚才的断点继续输出剩余原文，不要重复已输出内容；完成最后一段并闭合标签后追加 <span data-format-complete="true"></span>，不要加 Markdown 代码栏。' });
 }

 htmlContent = repairFormatHtmlBalance(removeFormatCompletionMarker(htmlContent));

 // AI 偶尔会照抄参考模板中的占位符；返回前再次替换，确保背景、边框和文字颜色始终有效。
 if (isOutdoor && outdoorTheme) {
  htmlContent = applyOutdoorTheme(htmlContent, outdoorTheme);
  if (['efficient', 'redEditorial', 'graphite'].includes(normalizedStyle)) {
   htmlContent = htmlContent.replace(/border-left\s*:[^;"']+;?/i, 'border-left:none;');
  }
 }
 if (!isOutdoor) htmlContent = finalizeGeneralThemeHtml(htmlContent, currentStyle);
 if(options.preserve){
  try{htmlContent=require('./agents/layout-content').finishLayout(htmlContent,options.preserve);}
  catch(error){if(options.repaired)throw error;options.progress?.('正在修复内容或图片位置，不重复扣积分');return formatContent({text,style,template,theme},{...options,repaired:true});}
 }
 return {html:htmlContent,style:normalizedStyle,template:isOutdoor?'outdoor':'general'};
}

app.post('/api/format', async (req,res)=>{
 try {res.json({success:true,data:await formatContent(req.body)});}
 catch(error){console.error('排版失败:',error);res.json({success:false,error:error.message});}
});

const formatSamples = new Map();
app.get('/api/format/sample/:theme', async (req,res)=>{
 const theme = req.params.theme;
 try {
  if (!formatSamples.has(theme)) {
   const article = {title:'周末，去山里走走',digest:'清晨出发，沿着竹林走到山顶。给周末留出半天，看看山的另一面。',
    sections:[{heading:'从山脚出发',paragraphs:['沿着石阶向上，过了小桥就能看见第一片茶园。']},
     {heading:'在山顶停一会儿',paragraphs:['带上一杯热茶','找一块背风的石头坐下，看云从山谷里慢慢升起来。']}]};
   let html;
   if (theme === 'xiumiBusinessBlue') {
    const lines=[article.title,article.digest,...article.sections.flatMap(s=>[s.heading,...s.paragraphs])];
    html=require('./format-business-blue').renderBusinessBlue(lines,{title:1,lead:2,headings:[3,5],subheadings:[6]}).html;
   } else {
    const styles=require('./agents/styles');
    const style=styles.catalog().layouts.find(item=>item.id.split(':')[1]===theme);
    if(!style)return res.status(404).json({success:false,error:'模板不存在'});
    html=styles.renderLayout(article,[],style.id,renderGeneralFormat);
   }
   formatSamples.set(theme,html);
  }
  res.json({success:true,html:formatSamples.get(theme)});
 }catch(error){res.status(500).json({success:false,error:'样张加载失败'});}
});

function loadTrendingSourceConfig() {
 try { return JSON.parse(fs.readFileSync(path.join(__dirname, '../skills/trending-insight/source-domains.json'), 'utf8')); }
 catch (error) { console.error('读取热点来源配置失败:', error); return {}; }
}

function normalizeSourceSelection(value) {
 const values = Array.isArray(value) ? value.map(String) : [];
 return !values.length || values.includes('all') ? ['all'] : [...new Set(values.filter(item => ['authoritative','industry','social','international','research'].includes(item)))];
}

function getTrendingDomains(sourceSelection) {
 if (sourceSelection.includes('all')) return [];
 const config = loadTrendingSourceConfig();
 return [...new Set(sourceSelection.flatMap(key => config[key]?.domains || []))];
}

function classifyTrendingSource(url) {
 try {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const config = loadTrendingSourceConfig();
  for (const [key, group] of Object.entries(config)) {
   if ((group.domains || []).some(domain => host === domain || host.endsWith(`.${domain}`))) return key;
  }
 } catch {}
 return 'other';
}

function cleanTrendingString(value) {
 return String(value || '').replace(/[\x00-\x1F\x7F-\x9F]/g, '').replace(/\s+/g, ' ').trim();
}

function trendingSummary(value, maxLength = 180) {
 const text = cleanTrendingString(value).replace(/<[^>]+>/g, ' ').replace(/\[\.\.\.\]/g, '');
 return text.length > maxLength ? `${text.slice(0, maxLength).replace(/[，、；：\s]+$/, '')}…` : text;
}

async function tavilyTrendingSearch({ query, timeRange, maxResults, sourceSelection, includeRawContent = false, topic }) {
 const apiKey = getTavilyApiKey();
 if (!apiKey) throw new Error('热点搜索服务尚未配置，请联系管理员');
 const domains = getTrendingDomains(sourceSelection);
 const controller = new AbortController();
 const timeoutMs = includeRawContent ? 45000 : 25000;
 let timedOut = false;
 const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
 try {
  const response = await fetch('https://api.tavily.com/search', {
   method:'POST', signal:controller.signal, headers:{ Authorization:`Bearer ${apiKey}`, 'Content-Type':'application/json' },
   body:JSON.stringify({ query, max_results:Math.min(20, Math.max(1, maxResults)), search_depth:'basic', topic:topic || (sourceSelection.includes('social') && !sourceSelection.includes('all') ? 'general' : 'news'), time_range:timeRange, include_raw_content:includeRawContent ? 'text' : false, ...(domains.length ? { include_domains:domains } : {}) })
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { throw new Error(`Tavily 返回了无效响应（HTTP ${response.status}）`); }
  if (!response.ok) throw Object.assign(new Error(data.detail?.error || data.message || data.error || `Tavily 请求失败（HTTP ${response.status}）`),{httpStatus:response.status});
  return Array.isArray(data.results) ? data.results : [];
 } catch (error) {
  if (timedOut || error?.name === 'AbortError') throw new Error(`热点搜索响应超时（${Math.round(timeoutMs / 1000)}秒），请缩小返回条目或稍后重试`);
  throw error;
 } finally { clearTimeout(timer); }
}

function normalizeTrendingResult(result, keyword) {
 const rawDate = result.published_date || result.publishedDate || result.publish_date || result.date;
 const tavilyDate = normalizePublishDate(rawDate);
 const urlDate = extractDateFromUrl(result.url || '');
 const contentDate = extractDateFromText(`${result.title || ''} ${result.content || ''}`);
 return {
  title:cleanTrendingString(result.title) || '无标题', content:cleanTrendingString(result.content), rawContent:cleanTrendingString(result.raw_content).slice(0, 12000), summary:trendingSummary(result.content),
  source:extractDomain(result.url), sourceCategory:classifyTrendingSource(result.url), url:String(result.url || ''),
  date:tavilyDate || urlDate || contentDate,
  modifiedDate:'', dateKind:'published', dateSource:tavilyDate ? 'Tavily' : (urlDate ? 'URL' : (contentDate ? '摘要' : '')),
  timeConfidence:tavilyDate ? 'high' : ((urlDate || contentDate) ? 'low' : 'unknown'), timeVerified:false,
  keywords:[keyword].filter(Boolean), score:Number(result.score) || 0
 };
}

function deduplicateTrendingResults(results) {
 const seenUrls = new Set(); const seenTitles = new Set();
 return results.filter(item => {
  let urlKey = item.url;
  try { const url = new URL(item.url); url.hash=''; ['utm_source','utm_medium','utm_campaign','from'].forEach(key => url.searchParams.delete(key)); urlKey=url.toString(); } catch {}
  const titleKey = item.title.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  if (!titleKey || seenUrls.has(urlKey) || seenTitles.has(titleKey)) return false;
  seenUrls.add(urlKey); seenTitles.add(titleKey); return true;
 });
}

app.post('/api/trending/search', async (req, res) => {
 try {
  const keyword = String(req.body?.keyword || '').trim();
  if (!keyword) return res.status(400).json({ success:false, error:'请输入搜索关键词' });
  const requestedRange = req.body?.timeRange || req.body?.time || 'week';
  const timeRange = ['day','week','month'].includes(requestedRange) ? requestedRange : 'week';
  const sourceSelection = normalizeSourceSelection(req.body?.sources);
  const limit = Math.min(30, Math.max(10, Number.parseInt(req.body?.limit, 10) || 10));
  const queries = limit > 20 ? [keyword, `${keyword} 最新动态 讨论`] : [keyword];
  const settled = await Promise.allSettled(queries.map(query => tavilyTrendingSearch({ query, timeRange, maxResults:limit > 20 ? 20 : limit, sourceSelection, includeRawContent:true })));
  const raw = settled.flatMap(item => item.status === 'fulfilled' ? item.value : []);
  if (!raw.length && settled.some(item => item.status === 'rejected')) throw settled.find(item => item.status === 'rejected').reason;
  const candidates = deduplicateTrendingResults(raw.map(item => normalizeTrendingResult(item, keyword))).sort((a,b) => b.score-a.score).slice(0, limit);
  const verified = await enrichTrendingResultDates(candidates);
  const results = filterAndSortTrendingByTime(verified, timeRange).slice(0, limit);
  res.json({ success:true, data:{ results, method:'Tavily', sources:sourceSelection, requestedLimit:limit } });
 } catch (err) {
  console.error('搜索热点失败:', err); res.status(502).json({ success:false, error:err.message });
 }
});

app.post('/api/trending/report', async (req, res) => {
 try {
  const {report,articleCount,keyword}=await require('./agents/skills/research--report/scripts/report').generateReport(req.body||{},getTextConfig());
  res.json({ success:true, data:{ report, articleCount, keyword } });
 } catch (error) {
  console.error('生成热点报告失败:', error);
  res.status(502).json({ success:false, error:error.message });
 }
});

function buildInsightQueries(question, analysisMode = 'quick') {
 const value = String(question || '').trim();
 const queries = analysisMode === 'deep'
  ? [value, `${value} 最新消息`, `${value} 政策 数据`, `${value} 社会讨论`, `${value} 行业趋势`]
  : [value, `${value} 最新消息 政策 数据`, `${value} 行业趋势 社会讨论`];
 return [...new Set(queries)].slice(0, analysisMode === 'deep' ? 5 : 3);
}

async function callTrendingInsightModel(prompt, cfg = getTextConfig()) {
 if (!cfg.apiUrl || !cfg.apiKey || !cfg.model) throw new Error('请先配置文本模型 API');
 const response = await requestTextModel(cfg, { messages:[{ role:'user', content:prompt }] });
 const text = await response.text();
 let data;
 try { data = text ? JSON.parse(text) : {}; } catch { throw new Error(`文本模型返回了无效响应（HTTP ${response.status}）`); }
 if (!response.ok || data.error) throw new Error(data.error?.message || `文本模型请求失败（HTTP ${response.status}）`);
 const content = data.choices?.[0]?.message?.content || '';
 const match = content.match(/\{[\s\S]*\}/);
 if (!match) throw new Error('文本模型未返回规定的洞察 JSON');
 return JSON.parse(match[0]);
}

function normalizeTrendingInsightNumbering(insight, topicCount) {
 const normalized = insight && typeof insight === 'object' ? insight : {};
 const decodeNumericEntities = value => String(value || '')
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)));
 let recommendation = decodeNumericEntities(normalized.recommendation).replace(/\*\*/g, '').trim();
 recommendation = recommendation.replace(/^优先建议\s*[：:]\s*/, '');
 if (/方向\s*0\b/.test(recommendation)) {
  recommendation = recommendation.replace(/方向\s*(\d+)/g, (_, value) => `方向${Number(value) + 1}`);
 }
 const rawIndexes = Array.isArray(normalized.recommendedTopicIndexes) ? normalized.recommendedTopicIndexes.map(Number).filter(Number.isInteger) : [];
 const zeroBased = rawIndexes.includes(0);
 normalized.recommendedTopicIndexes = [...new Set(rawIndexes.map(value => zeroBased ? value + 1 : value).filter(value => value >= 1 && value <= topicCount))].slice(0, 3);
 normalized.recommendation = recommendation;
 return normalized;
}

async function generateTrendingInsightData({ userId, question, timeRange, sourceSelection, topicCount, analysisMode, modelConfig }, updateProgress = () => {}) {
 const searchLimit = analysisMode === 'deep' ? 50 : 18;
 const perSearchLimit = analysisMode === 'deep' ? 12 : 6;
 const cacheKey = crypto.createHash('sha256').update(JSON.stringify([userId, question, timeRange, sourceSelection, topicCount, analysisMode, modelConfig])).digest('hex');
 const cached = trendingInsightCache.get(cacheKey);
 if (cached && Date.now()-cached.createdAt < TRENDING_INSIGHT_CACHE_TTL) {
  updateProgress('complete', 100, '生成完成');
  return { ...cached.data, insight:normalizeTrendingInsightNumbering(cached.data.insight, topicCount), cached:true };
 }
 updateProgress('preparing', 5, 'AI 正在准备');
 const categoryQueries = [
  { category:'authoritative', query:`${question} 官方 数据 最新消息` },
  { category:'industry', query:`${question} 行业趋势 专业分析` },
  { category:'social', query:`${question} 社会讨论 用户关注` },
  { category:'international', query:`${question} 国际报道 海外趋势` }
 ];
 const selectedCategories = sourceSelection.includes('all') ? categoryQueries : categoryQueries.filter(item => sourceSelection.includes(item.category));
 const searchJobs = analysisMode === 'deep'
  ? [{ query:question, sources:sourceSelection }, ...selectedCategories.map(item => ({ query:item.query, sources:[item.category] }))].slice(0,5)
  : buildInsightQueries(question,'quick').map(query => ({ query,sources:sourceSelection }));
 const queries = searchJobs.map(item => item.query);
 let completedSearches = 0;
 let foundResults = 0;
 const searches = searchJobs.map(async job => {
  try {
   const results = await tavilyTrendingSearch({ query:job.query, timeRange, maxResults:perSearchLimit, sourceSelection:job.sources });
   foundResults += results.length;
   return results;
  } finally {
   completedSearches += 1;
   updateProgress('searching', 10 + Math.round(completedSearches / queries.length * 38), 'AI 正在搜索');
  }
 });
 const settled = await Promise.allSettled(searches);
 const raw = settled.flatMap(item => item.status === 'fulfilled' ? item.value : []);
 if (!raw.length) throw new Error('没有搜索到可用于生成洞察的资料');
 updateProgress('organizing', 55, 'AI 正在整理');
 const sources = deduplicateTrendingResults(raw.map(item => normalizeTrendingResult(item, question))).slice(0, searchLimit).map((item,index) => ({ ...item, id:`S${String(index+1).padStart(2,'0')}` }));
 const promptTemplate = fs.readFileSync(path.join(__dirname, '../skills/trending-insight/prompts.md'), 'utf8');
 const sourceText = sources.map(item => `[${item.id}] 标题：${item.title}\n来源：${item.source}\n时间：${item.date || '待确认'}\n网址：${item.url}\n摘要：${item.summary}`).join('\n\n');
 updateProgress('analyzing', 65, 'AI 正在分析');
 const validationInstruction = analysisMode === 'deep' ? '\n\n## 深度模式交叉验证\n同一话题应尽量分别引用权威媒体、行业报道、社交社区和海外媒体的资料，并在 sourceIds 中保留这些来源；不要把同一域名的多篇文章当成多类来源。' : '';
 const insight = normalizeTrendingInsightNumbering(await callTrendingInsightModel(`${promptTemplate}${validationInstruction}\n\n## 用户问题\n${question}\n\n## 需要返回的话题数量\n${topicCount}\n\n## 搜索资料\n${sourceText}`, modelConfig), topicCount);
 updateProgress('validating', 92, 'AI 正在校验');
 const validIds = new Set(sources.map(item => item.id));
 const validationCategories = ['authoritative','industry','social','international'];
 const selectedValidationCategories = sourceSelection.includes('all') ? validationCategories : validationCategories.filter(category => sourceSelection.includes(category));
 const sourceMap = new Map(sources.map(item => [item.id,item]));
 insight.topics = (Array.isArray(insight.topics) ? insight.topics : []).slice(0, topicCount).map(topic => {
  const sourceIds=(Array.isArray(topic.sourceIds) ? topic.sourceIds : []).filter(id => validIds.has(id)).slice(0,analysisMode==='deep'?4:3);
  const coveredCategories=[...new Set(sourceIds.map(id=>sourceMap.get(id)?.sourceCategory).filter(category=>selectedValidationCategories.includes(category)))];
  const coverageCount=coveredCategories.length;
  const heatLevel=coverageCount>=3?'高':coverageCount===2?'中':coverageCount===1?'低':'资料不足';
  return { ...topic,sourceIds,heatLevel,coverage:{ coveredCategories,checkedCategories:selectedValidationCategories,count:coverageCount } };
 });
 const data = { insight, sources, queries, analysisMode, method:'AI热点洞察', createdAt:new Date().toISOString(), cached:false };
 trendingInsightCache.set(cacheKey, { createdAt:Date.now(), data });
 for (const [key,value] of trendingInsightCache) if (Date.now()-value.createdAt > TRENDING_INSIGHT_CACHE_TTL) trendingInsightCache.delete(key);
 updateProgress('complete', 100, '生成完成');
 return data;
}

app.post('/api/trending/insight', async (req, res) => {
 try {
  const question = String(req.body?.question || '').trim();
  if (!question) return res.status(400).json({ success:false, error:'请输入想了解的热点问题' });
  const timeRange = ['day','week','month'].includes(req.body?.timeRange) ? req.body.timeRange : 'week';
  const sourceSelection = normalizeSourceSelection(req.body?.sources);
  const topicCount = Math.min(8, Math.max(3, Number.parseInt(req.body?.topicCount, 10) || 5));
  const analysisMode = req.body?.analysisMode === 'deep' ? 'deep' : 'quick';
  const data = await generateTrendingInsightData({ userId:currentUser().id, question, timeRange, sourceSelection, topicCount, analysisMode });
  res.json({ success:true, data });
 } catch (err) {
  console.error('生成热点洞察失败:', err); res.status(502).json({ success:false, error:err.message });
 }
});

app.post('/api/trending/insight-tasks', (req, res) => {
 try {
  const question = String(req.body?.question || '').trim();
  if (!question) return res.status(400).json({ success:false, error:'请输入想了解的热点问题' });
  const timeRange = ['day','week','month'].includes(req.body?.timeRange) ? req.body.timeRange : 'week';
  const sourceSelection = normalizeSourceSelection(req.body?.sources);
  const topicCount = Math.min(8, Math.max(3, Number.parseInt(req.body?.topicCount, 10) || 5));
  const analysisMode = req.body?.analysisMode === 'deep' ? 'deep' : 'quick';
  const user = currentUser();
  const reservation = billing.reserveCredits(user.id, insightCreditCost(analysisMode), 'trending_insight');
  res.setHeader('X-Credit-Cost',String(insightCreditCost(analysisMode)));
  res.setHeader('X-Credit-Balance',String(billing.wallet(user.id).balance));
  const taskId = crypto.randomUUID();
  const task = { id:taskId, userId:user.id, status:'running', stage:'queued', progress:0, message:'AI 正在准备', createdAt:Date.now(), updatedAt:Date.now(), data:null, error:'' };
  trendingInsightTasks.set(taskId, task);
  const updateProgress = (stage, progress, message) => Object.assign(task, { stage, progress, message, updatedAt:Date.now() });
  setImmediate(() => requestContext.run({ user }, async () => {
   try {
    task.data = await generateTrendingInsightData({ userId:user.id, question, timeRange, sourceSelection, topicCount, analysisMode }, updateProgress);
    billing.settleCredits(reservation,true);
    Object.assign(task, { status:'complete', stage:'complete', progress:100, message:'生成完成', updatedAt:Date.now() });
   } catch (error) {
    billing.settleCredits(reservation,false);
    Object.assign(task, { status:'failed', stage:'failed', error:error.message, message:'生成失败', updatedAt:Date.now() });
   }
  }));
  res.status(202).json({ success:true, data:{ taskId, status:task.status } });
 } catch (error) { res.status(error.status||400).json({ success:false, error:error.message,code:error.code }); }
});

app.get('/api/trending/insight-tasks/:taskId', (req, res) => {
 const task = trendingInsightTasks.get(req.params.taskId);
 if (!task || task.userId !== currentUser().id) return res.status(404).json({ success:false, error:'热点洞察任务不存在或已过期' });
 for (const [id,item] of trendingInsightTasks) if (Date.now()-item.updatedAt > 60*60*1000) trendingInsightTasks.delete(id);
 res.json({ success:true, data:{ status:task.status, stage:task.stage, progress:task.progress, message:task.message, error:task.error, ...(task.status==='complete'?{ result:task.data }:{}) } });
});

// 从 URL 提取域名
function extractDomain(url) {
 try {
 const u = new URL(url);
 let domain = u.hostname.replace(/^www\./, '');
 const domainMap = {
 'people.com.cn': '人民网',
 'news.cn': '新华网',
 'baidu.com': '百度',
 'qq.com': '腾讯',
 'sina.com.cn': '新浪',
 '163.com': '网易',
 'sohu.com': '搜狐',
 'ifeng.com': '凤凰网',
 'csdn.net': 'CSDN',
 'jianshu.com': '简书',
 'zhihu.com': '知乎'
 };
 return domainMap[domain] || domain;
 } catch {
 return '未知';
 }
}

// 从 URL 提取日期
function extractDateFromUrl(url) {
 try {
 const datePatterns = [
 /(\d{4})-(\d{1,2})-(\d{1,2})/,
 /(\d{4})\/(\d{1,2})\/(\d{1,2})/
 ];
 for (const pattern of datePatterns) {
 const match = url.match(pattern);
 if (match) {
 const [, year, month, day] = match;
 return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
 }
 }
 return '';
 } catch {
 return '';
 }
}

function extractDateFromText(text) {
 try {
  const numeric = text.match(/(20\d{2})\s*[-年/.]\s*(\d{1,2})\s*[-月/.]\s*(\d{1,2})\s*日?/);
  if (numeric) return `${numeric[1]}-${String(numeric[2]).padStart(2, '0')}-${String(numeric[3]).padStart(2, '0')}`;
  const chineseShort = text.match(/(?<!\d)(\d{1,2})月(\d{1,2})日/);
  if (chineseShort) return `${new Date().getFullYear()}-${String(chineseShort[1]).padStart(2, '0')}-${String(chineseShort[2]).padStart(2, '0')}`;
  const english = text.match(/(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),?\s+(20\d{2})/i);
  if (english) return new Date(`${english[0]} UTC`).toISOString();
  const relative = text.match(/(?:发布于|更新于|发表于)?\s*(刚刚|今天|昨天|前天|\d+\s*(?:分钟|小时|天|周)前)/);
  if (relative) return relative[1].replace(/\s+/g, '');
  return '';
 } catch { return ''; }
}

function normalizePublishDate(value) {
 if (value == null || value === '') return '';
 if (typeof value === 'number' || /^\d{10,13}$/.test(String(value))) {
  const number = Number(value);
  const date = new Date(number < 1e12 ? number * 1000 : number);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
 }
 const text = String(value).trim();
 const parsed = new Date(text);
 if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
 return extractDateFromText(text) || text;
}

function normalizePageDate(value) {
 const normalized = normalizePublishDate(value);
 if (!normalized || /^(刚刚|今天|昨天|前天|\d+(?:分钟|小时|天|周)前)$/.test(normalized)) return normalized;
 const date = new Date(normalized);
 return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function relativeDateToTime(value, now = Date.now()) {
 const text = String(value || '').trim();
 if (!text) return NaN;
 const absolute = new Date(text).getTime();
 if (!Number.isNaN(absolute)) return absolute;
 if (text === '刚刚' || text === '今天') return now;
 if (text === '昨天') return now - 86400000;
 if (text === '前天') return now - 2 * 86400000;
 const match = text.match(/(\d+)(分钟|小时|天|周)前/);
 if (!match) return NaN;
 const unit = { 分钟:60000, 小时:3600000, 天:86400000, 周:7*86400000 }[match[2]];
 return now - Number(match[1]) * unit;
}

function decodeHtmlEntities(value) {
 return String(value || '')
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
  .replace(/&(nbsp|amp|quot|apos|lt|gt);/gi, (_, name) => ({nbsp:' ',amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'})[name.toLowerCase()]);
}

function cleanPageText(value) {
 return cleanTrendingString(decodeHtmlEntities(String(value || '').replace(/<[^>]*>/g, ' ')));
}

function decodeWebPage(buffer, contentType = '', url = '') {
 const probe = buffer.subarray(0, Math.min(buffer.length, 12000)).toString('latin1');
 const declared = `${contentType} ${probe.match(/<meta[^>]+charset\s*=\s*["']?([^\s"'/>;]+)/i)?.[1] || ''} ${probe.match(/<meta[^>]+content=["'][^"']*charset=([^\s"';>]+)/i)?.[1] || ''}`.toLowerCase();
 let encoding = 'utf-8';
 if (/gb18030/.test(declared)) encoding = 'gb18030';
 else if (/gbk|gb2312|x-gbk/.test(declared)) encoding = 'gbk';
 else if (/big5/.test(declared)) encoding = 'big5';
 else if (/stockstar\.com/i.test(url)) encoding = 'gb18030';
 let decoded;
 try { decoded = new TextDecoder(encoding).decode(buffer); }
 catch { decoded = new TextDecoder('utf-8').decode(buffer); }
 if (encoding === 'utf-8' && (decoded.match(/\uFFFD/g) || []).length > 4) {
  const gb = new TextDecoder('gb18030').decode(buffer);
  if ((gb.match(/[\u4e00-\u9fff]/g) || []).length > (decoded.match(/[\u4e00-\u9fff]/g) || []).length) decoded = gb;
 }
 return decoded;
}

function extractPageMeta(html) {
 const title = cleanPageText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
 const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
 let description = '';
 for (const tag of metaTags) {
  if (!/(?:name|property)\s*=\s*["'](?:description|og:description)["']/i.test(tag)) continue;
  description = cleanPageText(tag.match(/content\s*=\s*["']([\s\S]*?)["']/i)?.[1]);
  if (description) break;
 }
 return { pageTitle:title, pageSummary:description };
}

function looksLikeMojibake(value) {
 const text = String(value || '');
 if (!text) return false;
 if (/\uFFFD|Ã.|Â.|â(?:€|™|€œ|€œ)|(?:æ|å|ç|ð)[\x80-\xBF]/.test(text)) return true;
 const oddLatin = (text.match(/[\u00C0-\u024F]/g) || []).length;
 const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
 return oddLatin >= 3 && oddLatin > cjk;
}

async function extractPublishDateFromPage(url) {
 const cached = trendingDateCache.get(url);
 if (cached && Date.now() - cached.createdAt < TRENDING_DATE_CACHE_TTL) return cached.data;
 const empty = { publishedAt:'', modifiedAt:'', dateSource:'', confidence:'unknown' };
 try {
  // B 站从公开动态详情接口读取真实发布时间，不根据 ID 猜测。
  const bili = url.match(/bilibili\.com\/(?:opus|dynamic)\/(\d+)/);
  if (bili) {
   try {
    const detail = await fetch(`https://api.bilibili.com/x/polymer/web-dynamic/v1/detail?id=${bili[1]}`, { headers:{ 'User-Agent':'Mozilla/5.0', 'Referer':'https://www.bilibili.com/' } });
    const json = await detail.json();
    const pubTs = json?.data?.item?.modules?.module_author?.pub_ts;
    if (pubTs) {
     const data = { publishedAt:new Date(Number(pubTs) * 1000).toISOString(), modifiedAt:'', dateSource:'B站页面数据', confidence:'high' };
     trendingDateCache.set(url,{ createdAt:Date.now(),data }); return data;
    }
   } catch {}
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  const response = await fetch(url, {
   signal: controller.signal,
   headers: { 'User-Agent':'Mozilla/5.0 (compatible; WeChatHelper/1.0)', 'Accept':'text/html,application/xhtml+xml' }
  });
  clearTimeout(timer);
  if (!response.ok) return empty;
  const pageBuffer = Buffer.from(await response.arrayBuffer());
  const html = decodeWebPage(pageBuffer.subarray(0, 600000), response.headers.get('content-type') || '', url);
  const pageMeta = extractPageMeta(html);
  const sitePublishedPatterns = [];
  if (/mp\.weixin\.qq\.com/i.test(url)) {
   sitePublishedPatterns.push(/\bct\s*=\s*["'](\d{10})["']/i, /["']publish_time["']\s*:\s*["']?(\d{10})/i);
  }
  if (/(?:^|\.)ifeng\.com/i.test(new URL(url).hostname)) {
   sitePublishedPatterns.push(/["'](?:newsTime|publishTime|publish_time)["']\s*:\s*["']([^"']+)/i);
  }
  const publishedPatterns = [
   ...sitePublishedPatterns,
   /<meta[^>]+(?:property|name)=["'](?:article:published_time|og:published_time|publishdate|pubdate|datePublished|date)["'][^>]+content=["']([^"']+)/i,
   /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:article:published_time|og:published_time|publishdate|pubdate|datePublished|date)["']/i,
   /["'](?:datePublished|publishDate|publishedTime|publish_time|created_at|createTime|pubtime)["']\s*:\s*["']([^"']+)/i,
   /["'](?:publish_time|created_at|createTime|pubtime)["']\s*:\s*(\d{10,13})/i,
   /(?:发布时间|发布于|发表于)\s*[：:]?\s*((?:20\d{2}[-年/.]\d{1,2}[-月/.]\d{1,2}日?)(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?)/i
  ];
  const modifiedPatterns = [
   /<meta[^>]+(?:property|name)=["'](?:article:modified_time|og:updated_time|last-modified|dateModified)["'][^>]+content=["']([^"']+)/i,
   /["'](?:dateModified|modifiedTime|update_time|updated_at|lastModified)["']\s*:\s*["']([^"']+)/i,
   /["'](?:update_time|updated_at|lastModified)["']\s*:\s*(\d{10,13})/i
  ];
  let publishedAt = '';
  let modifiedAt = '';
  for (const pattern of publishedPatterns) {
   const match = html.match(pattern);
   if (!match) continue;
   publishedAt = normalizePageDate(match[1]);
   if (publishedAt) break;
  }
  for (const pattern of modifiedPatterns) {
   const match = html.match(pattern);
   if (!match) continue;
   modifiedAt = normalizePageDate(match[1]);
   if (modifiedAt) break;
  }
  const data = { publishedAt, modifiedAt, dateSource:publishedAt?'网页结构化数据':'', confidence:publishedAt?'high':'unknown', ...pageMeta };
  trendingDateCache.set(url,{ createdAt:Date.now(),data });
  return data;
 } catch {
  trendingDateCache.set(url,{ createdAt:Date.now(),data:empty });
  return empty;
 }
}

async function enrichTrendingResultDates(results) {
 const enriched = new Array(results.length);
 let cursor = 0;
 const worker = async () => {
  while (cursor < results.length) {
   const index = cursor++;
   const item = results[index];
   const page = await extractPublishDateFromPage(item.url);
   const preferPageMeta = /(?:^|\.)stockstar\.com/i.test((() => { try { return new URL(item.url).hostname; } catch { return ''; } })());
   const replaceTitle = page.pageTitle && (preferPageMeta || looksLikeMojibake(item.title) || (!/[\u4e00-\u9fff]/.test(item.title) && /[\u4e00-\u9fff]/.test(page.pageTitle)));
   const replaceSummary = page.pageSummary && (preferPageMeta || looksLikeMojibake(item.summary || item.content));
   const repaired = {
    ...item,
    title:replaceTitle ? page.pageTitle.replace(/[_\-｜|]\s*(?:股票频道[_\-｜|]\s*)?(?:证券之星|stockstar).*$/i, '').trim() : item.title,
    summary:replaceSummary ? trendingSummary(page.pageSummary) : item.summary,
    content:replaceSummary ? page.pageSummary : item.content
   };
   if (page.publishedAt) {
    const tavilyTime = relativeDateToTime(repaired.date);
    const pageTime = relativeDateToTime(page.publishedAt);
    const agrees = !Number.isNaN(tavilyTime) && !Number.isNaN(pageTime) && Math.abs(tavilyTime-pageTime) <= 36*3600000;
   enriched[index] = { ...repaired,date:page.publishedAt,modifiedDate:page.modifiedAt,dateSource:agrees?'Tavily + 网页':page.dateSource,timeConfidence:'high',timeVerified:true };
   } else if (!repaired.date && page.modifiedAt) {
    enriched[index] = { ...repaired,date:page.modifiedAt,modifiedDate:page.modifiedAt,dateKind:'modified',dateSource:'网页更新时间',timeConfidence:'medium',timeVerified:true };
   } else {
    enriched[index] = { ...repaired,modifiedDate:page.modifiedAt || '',timeVerified:false };
   }
  }
 };
 await Promise.all(Array.from({ length:Math.min(6,results.length) },worker));
 return enriched;
}

function filterAndSortTrendingByTime(results, timeRange) {
 const rangeMs = { day:24*3600000,week:7*86400000,month:31*86400000 }[timeRange] || 7*86400000;
 const now = Date.now();
 return results.filter(item => {
  const time = relativeDateToTime(item.date,now);
  if (Number.isNaN(time)) return true;
  if (['high','medium'].includes(item.timeConfidence) && now-time > rangeMs) return false;
  return time <= now + 6*3600000;
 }).sort((a,b) => {
  const confidenceRank = { high:3,medium:2,low:1,unknown:0 };
  const aRank = confidenceRank[a.timeConfidence] || 0;
  const bRank = confidenceRank[b.timeConfidence] || 0;
  return bRank-aRank || b.score-a.score;
 });
}

// 生图（原有功能）
app.post('/api/ai/image', async (req, res) => {
 try {
 const { prompt, apiConfig } = req.body;
 if (!prompt) {
 return res.json({ success: false, error: '请提供生图提示词' });
 }
 const imageUrl = await generateImage(prompt, apiConfig);
 res.json({ success: true, data: { url: imageUrl } });
 } catch (err) {
 res.json({ success: false, error: err.message });
 }
});

// 获取风格列表
app.get('/api/ai/image/styles', (req, res) => {
 const type = req.query.type || 'cover';
 const styles = getImageStyleList(type);
 res.json({ success: true, data: { styles } });
});

// 配置接口
app.get('/api/config/text', (req, res) => {
 const cfg = getTextConfig();
 res.json({ success: true, data: { provider: detectTextProvider(cfg), billingMode: detectTextBillingMode(cfg), apiUrl: cfg.apiUrl, model: cfg.model, apiKeyConfigured: Boolean(cfg.apiKey) } });
});
app.post('/api/config/text', (req, res) => {
 try {
 const old = getTextConfig();
 saveTextConfig({ ...old, ...req.body, apiKey: req.body.apiKey || old.apiKey || '' });
 res.json({ success: true });
 } catch (err) {
 res.json({ success: false, error: err.message });
 }
});
app.get('/api/config/image', (req, res) => {
 const cfg = getImageConfig();
 res.json({ success: true, data: { provider: detectImageProvider(cfg), billingMode: detectImageBillingMode(cfg), apiUrl: cfg.apiUrl, model: cfg.model, apiKeyConfigured: Boolean(cfg.apiKey) } });
});
app.post('/api/config/image', (req, res) => {
 try {
 const old = getImageConfig();
 saveImageConfig({ ...old, ...req.body, apiKey: req.body.apiKey || old.apiKey || '' });
 res.json({ success: true });
 } catch (err) {
 res.json({ success: false, error: err.message });
 }
});

// 测试接口
const xhsPublisherModule=require('./agents/xhs-publisher');
const directXhsBinary=path.resolve(__dirname,'../tools/xhs/v2.5.5/xiaohongshu-mcp-windows-direct.exe');
const bundledXhsBinary=fs.existsSync(directXhsBinary)?directXhsBinary:path.resolve(__dirname,'../tools/xhs/v2.5.5/xiaohongshu-mcp-windows-amd64.exe');
const nativeXhsBinary=process.env.XHS_NATIVE_BINARY||(process.env.NODE_ENV!=='test'&&process.platform==='win32'&&fs.existsSync(bundledXhsBinary)?bundledXhsBinary:'');
const xhsNative = nativeXhsBinary&&process.env.XHS_PUBLISHER_MODE!=='external' ? require('./agents/xhs-native').createNativePublisher({db:billing.db,binary:nativeXhsBinary,root:path.resolve(DATA_DIR,'xhs-native')}) : null;
if(xhsNative) process.on('exit',()=>xhsNative.close());
const xhsPublisher=xhsPublisherModule.createXhsPublisher(currentConfig,fetch,{native:xhsNative,getUserId:()=>currentUser()?.id,sessionRegistry:xhsPublisherModule.createSessionRegistry(billing.db)});
require('./settings-service').mountSettingsTests(app,{currentUser,currentConfig,generateImage,testXhsPublisher:()=>xhsPublisher.status()});

// ========== 8. 健康检查 & 全局错误 ==========
app.get('/health', (req, res) => {
 const audit=securityAudit.health();
 res.status(audit.healthy?200:503).json({ status:audit.healthy?'ok':'degraded',securityLog:audit.healthy?'ok':'unavailable' });
});

// ========== 9. 微信素材库路由 ==========
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });

// 微信配置
function getWechatConfig() {
 const cfg = currentConfig();
 if (!cfg.wechatAppId || !cfg.wechatAppSecret) throw new Error('请先在设置中配置微信 AppID 和 AppSecret');
 return { appId: cfg.wechatAppId, appSecret: cfg.wechatAppSecret };
}

// Access Token 缓存
const accessTokenCache = new Map();
const wechatMaterialUrlCache = new Map();

// 获取 Access Token
async function getAccessToken(authUser = currentUser(), options = {}) {
 if (!authUser) throw new Error('登录状态已失效，请重新登录');
 const userId = authUser.id;
 const cfg = decryptConfig(authUser.encryptedConfig);
 if (!cfg.wechatAppId || !cfg.wechatAppSecret) throw new Error('请先在设置中配置微信 AppID 和 AppSecret');
 const wx = { appId: cfg.wechatAppId, appSecret: cfg.wechatAppSecret };
 const now = Date.now();
 const cached = accessTokenCache.get(userId);
 if (cached && cached.expiresAt > now) {
 return cached.token;
 }

 const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(wx.appId)}&secret=${encodeURIComponent(wx.appSecret)}`;
 const response = await fetch(url, { signal: options.signal });
 const data = await response.json();

 if (data.access_token) {
 accessTokenCache.set(userId, { token: data.access_token, expiresAt: now + (data.expires_in - 300) * 1000 });
 console.log('✅ Access Token 获取成功');
 return data.access_token;
 } else {
 throw new Error(data.errcode ? `${data.errmsg} (${data.errcode})` : (data.errmsg || '获取 Access Token 失败'));
 }
}

// 获取素材库列表
app.get('/api/wechat/materials', async (req, res) => {
 console.log('=== 获取素材库列表 ===');
 try {
 const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
 const count = Math.min(20, Math.max(1, Number.parseInt(req.query.count, 10) || 20));
 const token = await getAccessToken(req.authUser);
 const url = `https://api.weixin.qq.com/cgi-bin/material/batchget_material?access_token=${token}`;

 const response = await fetch(url, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 type: 'image',
 offset,
 count
 })
 });

 const data = await response.json();

 if (data.item) {
 const images = data.item.map(item => ({
 media_id: item.media_id,
 url: item.url,
 name: item.name || '未命名',
 created_at: item.created_at
 }));
 images.forEach(item => {
  if (item.url) wechatMaterialUrlCache.set(`${req.authUser.id}:${item.media_id}`, String(item.url).replace(/^http:/i, 'https:'));
 });
 res.json({ success: true, data: { images, total_count: data.total_count, offset, count } });
 } else if (data.errcode) {
 res.json({ success: false, error: `微信API错误: ${data.errmsg}` });
 } else {
 res.json({ success: true, data: { images: [], total_count: 0 } });
 }
 } catch (err) {
 console.error('获取素材库失败:', err);
 res.json({ success: false, error: err.message });
 }
});

// 上传图片到永久素材库（支持 FormData 和 Base64 两种方式）
// 微信素材 URL 有防盗链，图片必须由后端使用 Access Token 代理读取。
app.get('/api/wechat/material/:mediaId', async (req, res) => {
 try {
  const mediaId = String(req.params.mediaId || '');
  if (!/^[A-Za-z0-9_-]{10,256}$/.test(mediaId)) return res.status(400).json({ success:false, error:'无效的素材 ID' });
  const cacheName = crypto.createHash('sha256').update(`${req.authUser.id}:${mediaId}`).digest('hex');
  const cacheFile = path.join(WECHAT_MATERIAL_CACHE_DIR, `${cacheName}.bin`);
  const metaFile = path.join(WECHAT_MATERIAL_CACHE_DIR, `${cacheName}.json`);
  if (fs.existsSync(cacheFile) && fs.existsSync(metaFile)) {
   const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
   const cachedBuffer = fs.readFileSync(cacheFile);
   res.setHeader('Content-Type', meta.contentType || 'image/jpeg');
   res.setHeader('Content-Length', cachedBuffer.length);
   res.setHeader('Cache-Control', 'private, no-store');
   return res.send(cachedBuffer);
  }

  const materialUrl = wechatMaterialUrlCache.get(`${req.authUser.id}:${mediaId}`);
  let response;
  if (materialUrl) {
   response = await fetch(materialUrl, { headers:{ 'Referer':'https://mp.weixin.qq.com/', 'User-Agent':'Mozilla/5.0' } });
   const directType = response.headers.get('content-type') || '';
   if (!response.ok || !directType.startsWith('image/')) response = null;
  }
  if (!response) {
   const token = await getAccessToken(req.authUser);
   response = await fetch(`https://api.weixin.qq.com/cgi-bin/material/get_material?access_token=${token}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ media_id:mediaId }) });
  }
  const contentType = response.headers.get('content-type') || 'application/octet-stream';
  const buffer = Buffer.from(await response.arrayBuffer());
  const leadingText = buffer.subarray(0, 64).toString('utf8').trimStart();
  if (contentType.includes('application/json') || leadingText.startsWith('{')) {
   let error; try { error = JSON.parse(buffer.toString('utf8')); } catch { error = {}; }
   console.error('获取微信素材失败:', { mediaId, status:response.status, errcode:error.errcode, error:error.errmsg || '微信返回了错误响应' });
   return res.status(400).json({ success:false, error:error.errmsg || '获取微信素材失败', errcode:error.errcode });
  }
  if (!response.ok) {
   console.error('获取微信素材失败:', { mediaId, status:response.status, contentType });
   return res.status(502).json({ success:false, error:`微信素材接口返回 HTTP ${response.status}` });
  }
  let imageType = contentType;
  if (imageType === 'application/octet-stream' || !imageType.startsWith('image/')) {
   if (buffer[0] === 0xff && buffer[1] === 0xd8) imageType = 'image/jpeg';
   else if (buffer.slice(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) imageType = 'image/png';
   else if (buffer.slice(0, 6).toString('ascii').startsWith('GIF')) imageType = 'image/gif';
   else if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') imageType = 'image/webp';
  }
  if (!imageType.startsWith('image/')) {
   console.error('微信素材不是有效图片:', { mediaId, status:response.status, contentType, bytes:buffer.length });
   return res.status(502).json({ success:false, error:'微信返回的素材不是有效图片' });
  }
  fs.writeFileSync(cacheFile, buffer);
  fs.writeFileSync(metaFile, JSON.stringify({ contentType:imageType, cachedAt:new Date().toISOString() }));
  res.setHeader('Content-Type', imageType);
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(buffer);
 } catch (err) {
  console.error('代理微信素材异常:', req.params.mediaId, err);
  res.status(500).json({ success:false, error:err.message });
 }
});

async function uploadImageBufferToWechat(buffer, fileName, mimeType, user, options = {}) {
 const token = await getAccessToken(user, options);
 const url = `https://api.weixin.qq.com/cgi-bin/material/add_material?access_token=${token}&type=image`;
 const boundary = '----WechatHelperBoundary' + Math.random().toString(36).substring(2);
 const requestBody = Buffer.concat([
  Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="media"; filename="${String(fileName || 'image.png').replace(/["\r\n]/g, '')}"\r\nContent-Type: ${mimeType || 'image/png'}\r\n\r\n`),
  buffer,
  Buffer.from(`\r\n--${boundary}--\r\n`)
 ]);
 const response = await fetch(url, { method:'POST', signal:options.signal, headers:{ 'Content-Type':`multipart/form-data; boundary=${boundary}` }, body:requestBody });
 const text = await response.text();
 console.log('微信返回:', text.substring(0, 200));
 let wxData; try { wxData=JSON.parse(text); } catch { throw new Error('微信API返回格式错误'); }
 if (!wxData.media_id) throw new Error(wxData.errcode ? `微信API错误: ${wxData.errmsg} (${wxData.errcode})` : '上传失败');
 return { media_id:wxData.media_id, url:wxData.url };
}

app.post('/api/wechat/upload', upload.single('media'), async (req, res) => {
 console.log('=== 上传图片到素材库 ===');
 try {
 let buffer, fileName, mimeType;

 // 方式1: FormData 上传 (multer)
 if (req.file) {
 buffer = req.file.buffer;
 fileName = req.file.originalname;
 mimeType = req.file.mimetype;
 console.log('FormData 上传:', fileName, mimeType);
 }
 // 方式2: Base64 上传 (兼容旧版)
 else if (req.body.imageBase64) {
 const { imageBase64, fileName: fn, mimeType: mt } = req.body;
 // 移除 data:image/xxx;base64, 前缀
 const base64Data = imageBase64.replace(/^data:[^;]+;base64,/, '');
 buffer = Buffer.from(base64Data, 'base64');
 fileName = fn || 'image.png';
 mimeType = mt || 'image/png';
 console.log('Base64 上传:', fileName, mimeType);
 }
 else {
 return res.json({ success: false, error: '请提供图片文件或 Base64 数据' });
 }

 const data = await uploadImageBufferToWechat(buffer, fileName, mimeType, req.authUser);
 res.json({ success:true, data });
 } catch (err) {
 console.error('上传图片失败:', err);
 res.json({ success: false, error: err.message });
 }
});

app.post('/api/wechat/upload-generated', async (req, res) => {
 try {
  const imageSource = String(req.body?.imageSource || '');
  const fileName = String(req.body?.fileName || `AI图片-${Date.now()}.png`);
  let buffer, mimeType='image/png';
  const dataMatch=imageSource.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([\s\S]+)$/i);
  if(dataMatch){ mimeType=dataMatch[1].toLowerCase(); buffer=Buffer.from(dataMatch[2],'base64'); }
  else {
   let target; try { target=new URL(imageSource); } catch { return res.status(400).json({success:false,error:'生成图片地址无效'}); }
   if(target.protocol!=='https:' || /^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?$)/i.test(target.hostname)) return res.status(400).json({success:false,error:'只允许上传安全的 HTTPS 图片地址'});
   const response=await fetch(target,{signal:AbortSignal.timeout(30000)});
   if(!response.ok)throw new Error(`读取生成图片失败（HTTP ${response.status}）`);
   mimeType=(response.headers.get('content-type')||'').split(';')[0].toLowerCase();
   if(!mimeType.startsWith('image/'))throw new Error('生成结果不是有效图片');
   buffer=Buffer.from(await response.arrayBuffer());
  }
  if(!buffer?.length)throw new Error('生成图片为空');
  if(buffer.length>20*1024*1024)throw new Error('图片不能超过 20MB');
  const data=await uploadImageBufferToWechat(buffer,fileName,mimeType,req.authUser);
  res.json({success:true,data});
 } catch(error){ console.error('上传生成图片失败:',error);res.status(502).json({success:false,error:error.message}); }
});

// 微信 Access Token 刷新接口（用于测试）
app.get('/api/wechat/token', async (req, res) => {
 try {
 const token = await getAccessToken(req.authUser);
 res.json({ success: true, data: { configured: Boolean(token) } });
 } catch (err) {
 res.json({ success: false, error: err.message });
 }
});

app.get('/api/wechat/diagnose', async (req, res) => {
 try {
  const cfg = decryptConfig(req.authUser.encryptedConfig);
  if (!cfg.wechatAppId || !cfg.wechatAppSecret) return res.status(400).json({ success:false, stage:'config', error:'AppID 或 AppSecret 未配置' });
  const token = await getAccessToken(req.authUser);
  const response = await fetch(`https://api.weixin.qq.com/cgi-bin/material/get_materialcount?access_token=${token}`);
  const data = await response.json();
  if (data.errcode) return res.status(400).json({ success:false, stage:'materials', error:`${data.errmsg} (${data.errcode})`, hint:data.errcode===40164?'请将服务器公网出口 IP 加入公众号 IP 白名单':'' });
  res.json({ success:true, message:'微信连接、IP 白名单和素材库权限均正常', data:{ imageCount:data.image_count || 0, newsCount:data.news_count || 0 } });
 } catch (err) {
  const match = String(err.message).match(/(\d{5})/);
  res.status(400).json({ success:false, stage:'token', error:err.message, hint:match?.[1]==='40164'?'请将服务器公网出口 IP 加入公众号 IP 白名单':'' });
 }
});

// ========== 公众号草稿箱 ==========

async function getWechatMaterialImage(mediaId, token, options = {}) {
 const response = await fetch(`https://api.weixin.qq.com/cgi-bin/material/get_material?access_token=${token}`, {
  method:'POST', signal:options.signal, headers:{'Content-Type':'application/json'}, body:JSON.stringify({ media_id:mediaId })
 });
 const contentType = response.headers.get('content-type') || 'application/octet-stream';
 const buffer = Buffer.from(await response.arrayBuffer());
 const leadingText = buffer.subarray(0, 64).toString('utf8').trimStart();
 if (contentType.includes('application/json') || leadingText.startsWith('{')) {
  let error; try { error = JSON.parse(buffer.toString('utf8')); } catch { error = {}; }
  throw new Error(`读取正文图片失败：${error.errmsg || `HTTP ${response.status}`}${error.errcode ? ` (${error.errcode})` : ''}`);
 }
 if (!response.ok) throw new Error(`读取正文图片失败（HTTP ${response.status}）`);
 let mimeType = contentType;
 if (!mimeType.startsWith('image/')) {
  if (buffer[0] === 0xff && buffer[1] === 0xd8) mimeType = 'image/jpeg';
  else if (buffer.slice(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) mimeType = 'image/png';
  else if (buffer.slice(0, 6).toString('ascii').startsWith('GIF')) mimeType = 'image/gif';
  else if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') mimeType = 'image/webp';
 }
 if (!mimeType.startsWith('image/')) throw new Error('读取正文图片失败：素材不是有效图片');
 return { buffer, mimeType };
}

async function uploadWechatContentImage(mediaId, token) {
 const { buffer, mimeType } = await getWechatMaterialImage(mediaId, token, {signal:AbortSignal.timeout(60000)});
 const extension = ({'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp'})[mimeType.split(';')[0].toLowerCase()] || 'png';
 const boundary = '----WechatContentImage' + Math.random().toString(36).slice(2);
 const requestBody = Buffer.concat([
  Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="media"; filename="article.${extension}"\r\nContent-Type: ${mimeType}\r\n\r\n`),
  buffer,
  Buffer.from(`\r\n--${boundary}--\r\n`)
 ]);
 const response = await fetch(`https://api.weixin.qq.com/cgi-bin/media/uploadimg?access_token=${token}`, {
  method:'POST', signal:AbortSignal.timeout(60000), headers:{'Content-Type':`multipart/form-data; boundary=${boundary}`}, body:requestBody
 });
 const text = await response.text();
 let data; try { data = JSON.parse(text); } catch { throw new Error('上传正文图片失败：微信返回格式错误'); }
 if (!response.ok || data.errcode || !data.url) throw new Error(`上传正文图片失败：${data.errmsg || `HTTP ${response.status}`}${data.errcode ? ` (${data.errcode})` : ''}`);
 return String(data.url).replace(/^http:/i, 'https:');
}

async function prepareWechatDraftImages(value, token) {
 const html = String(value || '');
 const imageTags = html.match(/<img\b[^>]*>/gi) || [];
 const urlByMediaId = new Map();
 for (const tag of imageTags) {
  const mediaMatch = tag.match(/\bdata-media-id\s*=\s*(["'])([A-Za-z0-9_-]{10,256})\1/i)
   || tag.match(/\bsrc\s*=\s*(["'])[^"']*\/api\/wechat\/material\/([A-Za-z0-9_-]{10,256})[^"']*\1/i);
  const mediaId = mediaMatch?.[2];
  if (mediaId && !urlByMediaId.has(mediaId)) urlByMediaId.set(mediaId, await uploadWechatContentImage(mediaId, token));
 }
 if (!urlByMediaId.size) return html;
 return html.replace(/<img\b[^>]*>/gi, tag => {
  const mediaMatch = tag.match(/\bdata-media-id\s*=\s*(["'])([A-Za-z0-9_-]{10,256})\1/i)
   || tag.match(/\bsrc\s*=\s*(["'])[^"']*\/api\/wechat\/material\/([A-Za-z0-9_-]{10,256})[^"']*\1/i);
  const imageUrl = mediaMatch && urlByMediaId.get(mediaMatch[2]);
  if (!imageUrl) return tag;
  let nextTag = tag.replace(/\s+data-preview-src\s*=\s*(["'])[^"']*\1/gi, '').replace(/\s+data-media-id\s*=\s*(["'])[^"']*\1/gi, '');
  if (/\bsrc\s*=\s*(["'])[^"']*\1/i.test(nextTag)) return nextTag.replace(/\bsrc\s*=\s*(["'])[^"']*\1/i, `src="${imageUrl}"`);
  return nextTag.replace(/\s*\/>$/, ` src="${imageUrl}" />`);
 });
}

app.post('/api/wechat/create-draft', async (req, res) => {
 console.log('=== 创建草稿箱 ===');
 try {
 const { title, content, author, thumb_media_id, show_cover_pic, isHtml } = req.body;

 if (!title || !content) {
 return res.json({ success: false, error: '请填写标题和内容' });
 }

 const token = await getAccessToken(req.authUser);
 const htmlContent = isHtml ? await prepareWechatDraftImages(content, token) : content.replace(/\n/g, '<br>');
 const url = `https://api.weixin.qq.com/cgi-bin/draft/add?access_token=${token}`;

 // 构建文章内容（只有有封面时才传thumb_media_id）
 const article = {
 title,
 author: author || '',
 content: htmlContent,
 content_source_url: '',
 digest: ''
 };
 if (thumb_media_id && thumb_media_id.trim()) {
 article.thumb_media_id = thumb_media_id;
 article.show_cover_pic = 1;
 }
 const articles = [article];

 const response = await fetch(url, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ articles })
 });

 const text = await response.text();
 console.log('微信草稿返回:', text.substring(0, 300));

 let wxData;
 try {
 wxData = JSON.parse(text);
 } catch {
 return res.json({ success: false, error: '微信API返回格式错误: ' + text.substring(0, 100) });
 }

 if (wxData.media_id) {
 res.json({ success: true, data: { media_id: wxData.media_id } });
 } else if (wxData.errcode) {
 res.json({ success: false, error: `微信API错误: ${wxData.errmsg} (${wxData.errcode})` });
 } else {
 res.json({ success: false, error: '创建草稿失败' });
 }
 } catch (err) {
 console.error('创建草稿失败:', err);
 res.json({ success: false, error: err.message });
 }
});

// ========== 观点写作助手（保留 khazix 接口名兼容现有客户端） ==========
const { cleanOpinionArticle } = require('./opinion-writing');
const khazixSessions = {};

// 读取卡兹克 prompts 模板
function getKhazixPrompt(type, params = {}) {
 const promptsFile = path.join(__dirname, '../skills/khazix-writer/prompts.md');
 let content = '';
 try {
 content = fs.readFileSync(promptsFile, 'utf8');
 } catch (e) {
 console.error('读取khazix prompts失败:', e);
 return '';
 }

 // 只按带序号的主章节分割，保留章节内部的二级标题和完整写作上下文
 const sections = content.split(/(?=^## \d+\. )/m);
 let template = '';

 const sectionMap = {
 'start': '## 1. 开始对话',
 'chat': '## 2. 继续对话',
 'finish': '## 3. 完成写作',
 'review': '## 4. 四层自检'
 };

 const targetTitle = sectionMap[type];
 for (const section of sections) {
 if (section.startsWith(targetTitle)) {
 template = section;
 break;
 }
 }

 if (!template) {
 console.error('未找到对应的 prompt section:', type);
 return '';
 }

 // 移除标题行
 template = template.replace(/^## \d+\. .*\n/, '');

 // 替换占位符
 return template
 .replace(/\{\{topic\}\}/g, params.topic || '')
 .replace(/\{\{materials\}\}/g, params.materials || '')
 .replace(/\{\{userReply\}\}/g, params.userReply || '')
 .replace(/\{\{skill\}\}/g, params.skill || '')
 .replace(/\{\{context\}\}/g, params.context || '')
 .replace(/\{\{article\}\}/g, params.article || '');
}

// 开始卡兹克写作对话
app.post('/api/khazix/start', async (req, res) => {
 try {
 const { topic, materials } = req.body;

 if (!topic) {
 return res.json({ success: false, error: '请输入写作主题或素材' });
 }

 const sessionId = Date.now().toString();
 khazixSessions[sessionId] = {
 topic,
 materials: materials || '',
 history: [],
 step: 'initial',
 createdAt: new Date().toISOString()
 };

 const prompt = getKhazixPrompt('start', { topic, materials });

 const cfg = getTextConfig();
 const response = await requestTextModel(cfg, { messages: [{ role: 'user', content: prompt }] });

 if (!response.ok) throw new Error(`文本模型请求失败（HTTP ${response.status}）`);
 const responseText = await response.text();
 let result;
 try {
 const data = JSON.parse(responseText);
 result = JSON.parse(data.choices[0].message.content);
 } catch {
 throw new Error('模型返回格式无效，请重试；本次积分将退回');
 }

 khazixSessions[sessionId].aiResponse = result;

 if (result.type === 'ask') {
 res.json({
 success: true,
 data: { sessionId, step: 'clarifying', message: result.question, analysis: result.analysis || '' }
 });
 } else {
 khazixSessions[sessionId].step = 'writing';
 res.json({
 success: true,
 data: { sessionId, step: 'writing', message: '好的，信息足够了。我现在根据你的素材和观点撰写文章。', analysis: result.analysis || '' }
 });
 }
 } catch (err) {
 console.error('khazix start失败:', err);
 res.json({ success: false, error: err.message });
 }
});

// 继续对话（用户补充信息）
app.post('/api/khazix/chat', async (req, res) => {
 try {
 const { sessionId, userReply } = req.body;

 const session = khazixSessions[sessionId];
 if (!session) {
 return res.json({ success: false, error: '会话已过期，请重新开始' });
 }

 session.history.push({ role: 'user', content: userReply });

 const prompt = getKhazixPrompt('chat', {
 topic: session.topic,
 materials: session.materials,
 userReply
 });

 const cfg = getTextConfig();
 const response = await requestTextModel(cfg, { messages: [{ role: 'user', content: prompt }] });

 if (!response.ok) throw new Error(`文本模型请求失败（HTTP ${response.status}）`);
 const responseText = await response.text();
 let result;
 try {
 const data = JSON.parse(responseText);
 result = JSON.parse(data.choices[0].message.content);
 } catch {
 throw new Error('模型返回格式无效，请重试；本次积分将退回');
 }

 if (result.type === 'ask') {
 session.step = 'clarifying';
 res.json({ success: true, data: { sessionId, step: 'clarifying', message: result.question } });
 } else {
 session.step = 'writing';
 res.json({ success: true, data: { sessionId, step: 'writing', message: result.message || '好的，信息足够了，开始写作。' } });
 }
 } catch (err) {
 console.error('khazix chat失败:', err);
 res.json({ success: false, error: err.message });
 }
});

// 完成写作（生成最终文章）
app.post('/api/khazix/finish', async (req, res) => {
 try {
 const { sessionId } = req.body;

 const session = khazixSessions[sessionId];
 if (!session) {
 return res.json({ success: false, error: '会话已过期，请重新开始' });
 }

 const context = session.history.map(h => `${h.role === 'user' ? '用户' : 'AI'}: ${h.content}`).join('\n');

 const prompt = getKhazixPrompt('finish', {
 topic: session.topic,
 materials: session.materials,
 context
 });

 const cfg = getTextConfig();
 const response = await requestTextModel(cfg, { messages: [{ role: 'user', content: prompt }] });

 if (!response.ok) throw new Error(`文本模型请求失败（HTTP ${response.status}）`);
 const responseText = await response.text();
 const data = JSON.parse(responseText);
 const article = cleanOpinionArticle(data.choices[0].message.content);

 session.article = article;
 session.step = 'finished';

 res.json({
 success: true,
 data: { sessionId, article, message: '文章已完成，是否需要跑一遍质检？' }
 });
 } catch (err) {
 console.error('khazix finish失败:', err);
 res.json({ success: false, error: err.message });
 }
});

// 四层自检
app.post('/api/khazix/review', async (req, res) => {
 try {
 const { sessionId } = req.body;

 const session = khazixSessions[sessionId];
 if (!session || !session.article) {
 return res.json({ success: false, error: '没有找到文章，请先完成写作' });
 }

 const prompt = getKhazixPrompt('review', { article: session.article });

 const cfg = getTextConfig();
 const response = await requestTextModel(cfg, { messages: [{ role: 'user', content: prompt }] });

 if (!response.ok) throw new Error(`文本模型请求失败（HTTP ${response.status}）`);
 const responseText = await response.text();
 const data = JSON.parse(responseText);
 const review = data.choices[0].message.content;

 res.json({ success: true, data: { sessionId, review } });
 } catch (err) {
 console.error('khazix review失败:', err);
 res.json({ success: false, error: err.message });
 }
});

// 获取会话状态
app.get('/api/khazix/status/:sessionId', (req, res) => {
 const session = khazixSessions[req.params.sessionId];
 if (!session) {
 return res.json({ success: false, error: '会话不存在' });
 }
 res.json({
 success: true,
 data: { step: session.step, topic: session.topic, history: session.history, hasArticle: !!session.article }
 });
});

// ========== 风格改写 (前端调用 /api/ai/revise) ==========
app.post('/api/ai/revise', async (req, res) => {
 try {
 const { content, style } = req.body;

 if (!content) {
 return res.json({ success: false, error: '请输入需要改写的文本' });
 }

 const promptFiles = {
 humanize: path.join(__dirname, '../skills/revise/humanizer-prompts.md'),
 plain: path.join(__dirname, '../skills/revise/plain-prompts.md')
 };
 const promptFile = promptFiles[style];
 if (!promptFile) {
 return res.json({ success: false, error: '不支持的改写风格' });
 }

 let promptTemplate = '';
 try {
 promptTemplate = fs.readFileSync(promptFile, 'utf8');
 } catch (e) {
 console.error('读取改写 prompt 文件失败:', e);
 return res.json({ success: false, error: '改写提示词文件读取失败' });
 }

 const prompt = `${promptTemplate}\n\n---\n\n## 待改写原文\n\n${content}\n\n请严格遵守上述规则，只输出改写后的完整文章。`;

 const cfg = getTextConfig();

 const response = await requestTextModel(cfg, { messages: [{ role: 'user', content: prompt }] });

 const responseText = await response.text();
 console.log('风格改写 - API响应:', responseText.substring(0, 300));

 if (!responseText || responseText.trim() === '') {
 return res.json({ success: false, error: 'API 返回为空，请检查配置或重启服务' });
 }

 let data;
 try {
 data = JSON.parse(responseText);
 } catch (e) {
 return res.json({ success: false, error: 'API 返回格式错误: ' + responseText.substring(0, 100) });
 }

 // 调试：打印 API 返回结果
 console.log('🤖 AI API 返回:', JSON.stringify(data).slice(0, 500));

 if (!data.choices) {
 return res.json({ success: false, error: 'API 调用失败: ' + JSON.stringify(data).slice(0, 200) });
 }

 const result = data.choices[0].message.content;

 res.json({ success: true, data: { content: result } });
 } catch (err) {
 console.error('风格改写失败:', err);
 res.json({ success: false, error: err.message });
 }
});

// ========== JSON 解析错误处理 ==========
app.use((err, req, res, next) => {
 if (err instanceof SyntaxError) {
 console.error('JSON解析错误:', err.message);
 return res.status(400).json({ success: false, error: '请求体格式错误，请检查输入内容' });
 }
 next();
});

// ========== 全局错误处理 ==========
app.use((err, req, res, next) => {
 console.error('全局错误:', err);
 res.status(500).json({ success: false, error: err.message });
});

require('./agents').mountAgents(app, { billing, getTextConfig, getImageConfig, getTavilyApiKey, currentConfig, xhsPublisher,
 requestContext, updateCurrentConfig, generateImage, generateTrendingInsightData, callAIWithTimeout, tavilyTrendingSearch, getAccessToken, uploadImageBufferToWechat, getWechatMaterialImage, renderGeneralFormat, formatContent, uploadWechatContentImage, dataDir: DATA_DIR });

module.exports = app;
