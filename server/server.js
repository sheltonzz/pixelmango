const express = require('express');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');

const app = express();
const requestContext = new AsyncLocalStorage();
const DATA_DIR = path.join(__dirname, 'data');
const USER_DB_PATH = path.join(DATA_DIR, 'users.json');
const CREATION_DB_PATH = path.join(DATA_DIR, 'creation-records.json');
const CREATION_ASSET_DIR = path.join(__dirname, '../public/generated');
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

function readUsers() { try { return JSON.parse(fs.readFileSync(USER_DB_PATH, 'utf8')); } catch { return { users: [] }; } }
function writeUsers(db) { const tmp = USER_DB_PATH + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db, null, 2)); fs.renameSync(tmp, USER_DB_PATH); }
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
function currentUser() { return requestContext.getStore()?.user || null; }
function currentConfig() { const user = currentUser(); return user ? decryptConfig(user.encryptedConfig) : {}; }
function updateCurrentConfig(patch) { const user = currentUser(); if (!user) throw new Error('未登录'); const db = readUsers(); const stored = db.users.find(item => item.id === user.id); stored.encryptedConfig = encryptConfig({ ...decryptConfig(stored.encryptedConfig), ...patch }); stored.updatedAt = new Date().toISOString(); writeUsers(db); user.encryptedConfig = stored.encryptedConfig; }

app.post('/api/auth/register', express.json(), (req, res) => {
 const username = String(req.body.username || '').trim(); const password = String(req.body.password || '');
 if (!/^[\w\u4e00-\u9fa5.-]{3,32}$/.test(username)) return res.status(400).json({ success: false, error: '用户名需为 3-32 个字符' });
 if (password.length < 8) return res.status(400).json({ success: false, error: '密码至少 8 位' });
 const db = readUsers(); if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase())) return res.status(409).json({ success: false, error: '用户名已存在' });
 const p = passwordHash(password); db.users.push({ id: crypto.randomUUID(), username, passwordSalt: p.salt, passwordHash: p.hash, encryptedConfig: encryptConfig({}), createdAt: new Date().toISOString() }); writeUsers(db); res.json({ success: true });
});
app.post('/api/auth/login', express.json(), (req, res) => {
 const user = readUsers().users.find(u => u.username.toLowerCase() === String(req.body.username || '').trim().toLowerCase());
 if (!user || !verifyPassword(String(req.body.password || ''), user)) return res.status(401).json({ success: false, error: '用户名或密码错误' });
 const token = crypto.randomBytes(32).toString('base64url'); sessions.set(token, { userId: user.id, expiresAt: Date.now() + SESSION_TTL });
 res.setHeader('Set-Cookie', `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`); res.json({ success: true, user: { id: user.id, username: user.username } });
});
app.post('/api/auth/logout', (req, res) => { sessions.delete(cookies(req).session); res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); res.json({ success: true }); });
app.use('/api', (req, res, next) => { if (['/auth/register','/auth/login','/auth/logout'].includes(req.path)) return next(); const s = sessions.get(cookies(req).session); if (!s || s.expiresAt < Date.now()) return res.status(401).json({ success: false, error: '请先登录' }); const user = readUsers().users.find(u => u.id === s.userId); if (!user) return res.status(401).json({ success: false, error: '用户不存在' }); req.authUser = user; requestContext.run({ user }, next); });
app.get('/api/auth/me', (req, res) => res.json({ success: true, user: { id: currentUser().id, username: currentUser().username } }));
app.get('/api/settings', (req, res) => { const c = currentConfig(); res.json({ success: true, data: { text: { apiUrl:c.text?.apiUrl||'', model:c.text?.model||'', apiKeyConfigured:Boolean(c.text?.apiKey) }, image: { apiUrl:c.image?.apiUrl||'', model:c.image?.model||'', apiKeyConfigured:Boolean(c.image?.apiKey) }, wechatAppId:c.wechatAppId||'', wechatAppSecretConfigured:Boolean(c.wechatAppSecret), tavilyApiKeyConfigured:Boolean(c.tavilyApiKey) } }); });
app.post('/api/settings', express.json(), (req, res) => { try { const o=currentConfig(), b=req.body||{}; updateCurrentConfig({ text:{...(o.text||{}),...(b.text||{}),apiKey:b.text?.apiKey||o.text?.apiKey||''}, image:{...(o.image||{}),...(b.image||{}),apiKey:b.image?.apiKey||o.image?.apiKey||''}, wechatAppId:b.wechatAppId??o.wechatAppId??'', wechatAppSecret:b.wechatAppSecret||o.wechatAppSecret||'', tavilyApiKey:b.tavilyApiKey||o.tavilyApiKey||'' }); res.json({success:true}); } catch(err) { res.status(400).json({success:false,error:err.message}); } });

app.post('/api/creations/latest', express.json({ limit: '100mb' }), (req, res) => {
 try {
 const payload = creationPayload(req.body);
 const db = readCreations();
 if (!db.latest || typeof db.latest !== 'object') db.latest = {};
 if (!Array.isArray(db.favorites)) db.favorites = [];
 const userLatest = db.latest[currentUser().id] || {};
 const existing = userLatest[payload.slot];
 userLatest[payload.slot] = { ...payload, id: existing?.id || crypto.randomUUID(), userId: currentUser().id, updatedAt: new Date().toISOString() };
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
 const file = path.join(__dirname, '../public', localUrl.replace(/^\//, ''));
 try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch {}
 }
 writeCreations(db);
 res.json({ success: true });
});

// ========== 启动服务 ==========
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
 console.log(`🚀 服务已启动: http://0.0.0.0:${PORT}`);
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

app.use(express.static(path.join(__dirname, '../public')));

// ========== 2. 配置读写 ==========
const CONFIG_DIR = path.join(__dirname, 'config');
if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });

function getTextConfig() {
 const userConfig = currentConfig().text;
 if (userConfig) return userConfig;
 if (currentUser()) return { apiUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions', apiKey: '', model: '' };
 // 先检查 config 目录
 const configPath = path.join(CONFIG_DIR, 'text.json');
 if (fs.existsSync(configPath)) {
 try {
 return JSON.parse(fs.readFileSync(configPath, 'utf8'));
 } catch {}
 }
 // 再检查根目录
 const rootPath = path.join(__dirname, 'textConfig.json');
 if (fs.existsSync(rootPath)) {
 try {
 return JSON.parse(fs.readFileSync(rootPath, 'utf8'));
 } catch {}
 }
 return { apiUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions', apiKey: '', model: '' };
}
function saveTextConfig(config) {
 updateCurrentConfig({ text: config });
}

function generateTopicHtml(data) {
 const topics = Array.isArray(data?.topics) ? data.topics.slice(0, 4) : [];
 if (topics.length < 3) throw new Error('模型返回的选题数量不足');
 const list = value => (Array.isArray(value) ? value : []).filter(Boolean);
 return `<section class="topic-generation" style="display:grid;gap:18px;">${topics.map((topic, index) => {
 const advantages = list(topic.advantages).map(item => `<li style="margin:6px 0;">${formatEscape(item)}</li>`).join('');
 const disadvantages = list(topic.disadvantages).map(item => `<li style="margin:6px 0;">${formatEscape(item)}</li>`).join('');
 const outline = list(topic.outline).map((item, itemIndex) => `<li style="margin:7px 0;">${itemIndex + 1}. ${formatEscape(item)}</li>`).join('');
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
 html += `<section style="margin:0 20px 28px;text-align:center;">`;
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
 if (userConfig) return userConfig;
 if (currentUser()) return { apiUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3/images/generations', apiKey: '', model: '' };
 // 先检查 config 目录
 const configPath = path.join(CONFIG_DIR, 'image.json');
 if (fs.existsSync(configPath)) {
 try {
 return JSON.parse(fs.readFileSync(configPath, 'utf8'));
 } catch {}
 }
 // 再检查根目录
 const rootPath = path.join(__dirname, 'imageConfig.json');
 if (fs.existsSync(rootPath)) {
 try {
 return JSON.parse(fs.readFileSync(rootPath, 'utf8'));
 } catch {}
 }
 return { apiUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3/images/generations', apiKey: '', model: '' };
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
// 认证头处理：Ark Key 不需要 Bearer 前缀
function getAuthHeader(apiKey) {
 if (!apiKey) return '';
 // 所有 API Key 都需要 Bearer 前缀
 return 'Bearer ' + apiKey;
}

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

 fetch(apiUrl, {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': getAuthHeader(apiKey)
 },
 body: JSON.stringify({
 model: model,
 messages: [{ role: 'user', content: prompt }]
 })
 })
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

 const headers = {
  'Authorization': getAuthHeader(apiKey),
  'Content-Type': 'application/json'
 };
 const standardBody = {
  model,
  prompt,
  size,
  output_format: 'png',
  watermark: false
 };
 let response = await fetch(apiUrl, {
  method: 'POST',
  headers,
  body: JSON.stringify(standardBody)
 });
 let text = await response.text();

 // 部分 Ark Plan 生图网关使用消息式输入。仅在网关明确要求时重试，
 // 保持与标准 /images/generations 接口的 prompt 请求格式兼容。
 if (!response.ok && response.status === 400 && /input\.messages/i.test(text)) {
  const planBody = {
   model,
   input: {
    messages: [{
     role: 'user',
     content: [{ text: prompt }]
    }]
   },
   parameters: {
    size: planSize,
    n: 1,
    output_format: 'png',
    watermark: false
   }
  };
  response = await fetch(apiUrl, {
   method: 'POST',
   headers,
   body: JSON.stringify(planBody)
  });
  text = await response.text();
 }

 if (!response.ok) {
  throw new Error(`API错误 (${response.status}): ${text.substring(0, 200)}`);
 }

 if (!text) throw new Error('API返回空响应');
 let data;
 try {
 data = JSON.parse(text);
 } catch {
 throw new Error(`JSON解析失败: ${text.substring(0, 200)}`);
 }

 const imageUrl = data.data?.[0]?.url
  || data.output?.results?.[0]?.url
  || data.output?.images?.[0]?.url
  || data.output?.find?.(item => item?.url)?.url
  || data.output?.flatMap?.(item => item?.content || []).find?.(item => item?.url || item?.image_url)?.url
  || data.output?.flatMap?.(item => item?.content || []).find?.(item => item?.url || item?.image_url)?.image_url;
 if (imageUrl) return imageUrl;
 throw new Error(data.error?.message || '生图API调用成功，但没有返回图片地址');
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

 // 替换占位符
 const prompt = promptTemplate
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
 const { topic, category, copy, style, ratio } = req.body || {};
 if (!topic || !copy) return res.json({ success: false, error: '请填写海报主题和海报文案' });
 if (!['活动宣传', '产品分享'].includes(category)) return res.json({ success: false, error: '当前仅支持活动宣传和产品分享海报' });
 const planPromptName = category === '产品分享' ? 'product-plan-prompt.md' : 'activity-plan-prompt.md';
 const template = fs.readFileSync(path.join(__dirname, `../skills/poster-gen/${planPromptName}`), 'utf8');
 const guideName = category === '产品分享' ? 'product-poster-design.md' : 'activity-poster-design.md';
 const designGuide = fs.readFileSync(path.join(__dirname, `../skills/poster-gen/${guideName}`), 'utf8');
 const styles = JSON.parse(fs.readFileSync(path.join(__dirname, '../skills/poster-gen/styles.json'), 'utf8')).styles || {};
 const posterStyle = styles[style] || styles['极简专业'];
 const fontStyles = JSON.parse(fs.readFileSync(path.join(__dirname, '../skills/poster-gen/font-styles.json'), 'utf8')).styles || {};
 const frameStyles = JSON.parse(fs.readFileSync(path.join(__dirname, '../skills/poster-gen/frame-styles.json'), 'utf8')).styles || {};
 const fontConfig = fontStyles[style] || fontStyles['极简专业'];
 const frameConfig = frameStyles[style] || frameStyles['极简专业'];
 const prompt = `${template}\n\n${designGuide}\n\n## 本次风格规范\n${posterStyle.background}\n字体系统：${JSON.stringify(fontConfig)}\n背景框系统：${JSON.stringify(frameConfig)}\n\n## 用户输入\n主题：${topic}\n类型：${category}\n视觉风格：${style}\n比例：${ratio}\n文案：\n${copy}`;
 const aiResponse = await callAIWithTimeout(prompt, getTextConfig(), 60000);
 let payload = JSON.parse(aiResponse);
 let content = payload.choices?.[0]?.message?.content || aiResponse;
 const match = content.match(/\{[\s\S]*\}/);
 if (!match) throw new Error('文本模型没有返回有效的海报方案');
 const plan = JSON.parse(match[0]);
 plan.title = String(plan.title || topic).slice(0, 40);
 plan.subtitle = String(plan.subtitle || '').slice(0, 80);
 const inputLines = String(copy).split(/\r?\n/).map(v => v.trim()).filter(v => v && v !== plan.title && v !== plan.subtitle);
 const extracted = Array.isArray(plan.details) ? plan.details.map(v => String(v).slice(0, 100)) : [];
 let verifiedDetails = extracted.filter(item => {
   const value = item.includes('：') ? item.split('：').slice(1).join('：').trim() : item.trim();
   return value.length >= 2 && String(copy).includes(value);
 }).slice(0, 5);
 if (category === '产品分享') {
   const factPattern = /(价格|售价|优惠|电话|手机|联系|地址|门店|购买|规格|容量)/;
   verifiedDetails = verifiedDetails.filter(item => factPattern.test(item));
   for (const line of inputLines.filter(item => factPattern.test(item))) {
     if (verifiedDetails.length >= 5) break;
     if (!verifiedDetails.some(item => item.includes(line))) verifiedDetails.push(line.slice(0, 100));
   }
   const proposedPoints = Array.isArray(plan.sellingPoints) ? plan.sellingPoints.map(v => String(v).slice(0, 40)) : [];
   plan.sellingPoints = proposedPoints.filter(item => String(copy).includes(item) && !factPattern.test(item)).slice(0, 4);
   const pointCandidates = inputLines.filter(item => !factPattern.test(item) && item !== plan.subtitle);
   for (const line of pointCandidates) {
     if (plan.sellingPoints.length >= 4) break;
     const value = line.includes('：') ? line.split('：').slice(1).join('：').trim() : line;
     if (value && !plan.sellingPoints.includes(value)) plan.sellingPoints.push(value.slice(0, 40));
   }
 } else {
   const activityFactPattern = /(时间|日期|地点|地址|亮点|费用|价格|对象|人群|内容|流程|主办|承办|活动)/;
   verifiedDetails = verifiedDetails.filter(item => activityFactPattern.test(item));
   for (const line of inputLines.filter(item => activityFactPattern.test(item))) {
     if (verifiedDetails.length >= 5) break;
     if (!verifiedDetails.some(item => item.includes(line))) verifiedDetails.push(line.slice(0, 100));
   }
   plan.sellingPoints = [];
 }
 plan.details = verifiedDetails.slice(0, 5);
 delete plan.cta;
 plan.backgroundPrompt = String(plan.backgroundPrompt || `${style}风格的海报背景`).slice(0, 1200);
 plan.category = category;
 plan.style = style;
 plan.design = plan.design || {};
 plan.design.template = category === '产品分享' ? 'product' : 'event';
 if (!/^#[0-9a-f]{6}$/i.test(plan.design.textColor || '')) plan.design.textColor = '#FFFFFF';
 if (!/^#[0-9a-f]{6}$/i.test(plan.design.accentColor || '')) plan.design.accentColor = '#D4A357';
 if (![700, 800, 900].includes(Number(plan.design.titleWeight))) plan.design.titleWeight = 900;
 plan.typography = fontConfig;
 plan.frames = frameConfig;
 plan.design.accentColor = frameConfig.palette?.primary || plan.design.accentColor;
 plan.design.textColor = frameConfig.palette?.text || plan.design.textColor;
 plan.styleDescription = posterStyle.background;
 plan.visualKeyword = '';
 plan.useTextVisual = false;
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
 console.log('cfg:', cfg);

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
 const response = await fetch(cfg.apiUrl, {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': getAuthHeader(cfg.apiKey)
 },
 body: JSON.stringify({
 model: cfg.model,
 messages: [{ role: 'user', content: prompt }]
 })
 });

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
 const themes = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/styles.json'), 'utf8'));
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
   ? `<span style="display:inline-block;min-width:38px;margin-right:8px;color:${theme.accent};font-family:Consolas,monospace;font-size:${theme.headingNumberSize || '14px'};font-weight:700;line-height:1;vertical-align:baseline;">${String(headingIndex).padStart(2, '0')}</span>`
   : theme.headingMarker === 'dot' ? `<span style="display:inline-block;margin-right:10px;color:${theme.accent};font-size:16px;vertical-align:baseline;">●</span>` : '';
  return `<h2 style="${theme.h2}">${marker}${formatEscape(content)}</h2>`;
 };
 const blocks = Array.isArray(structure?.blocks) ? structure.blocks : [];
 const blocksHtml = blocks.map(block => {
 const type = block?.type, content = formatEscape(block?.content || '');
 if (type === 'heading') return heading(block.content || '');
 if (type === 'highlight') return `<section style="${theme.quote}">${content}</section>`;
 if (type === 'quote') return `<blockquote style="${theme.quote}">${content}</blockquote>`;
 if (type === 'list') return `<ul style="margin:18px 0;padding-left:25px;color:${theme.bodyText};font-size:16px;line-height:1.95;">${(Array.isArray(block.items) ? block.items : []).map(item => `<li style="margin:7px 0;">${formatEscape(item)}</li>`).join('')}</ul>`;
 if (type === 'image' && block.src) return `<section style="margin:24px 0;text-align:center;"><img src="${formatEscape(block.src)}" alt="${formatEscape(block.alt || '')}" style="${theme.imgPlaceholder};height:auto;object-fit:contain;" />${block.caption ? `<p style="margin:8px 0 0;color:${theme.mutedText};font-size:13px;line-height:1.6;text-align:center;">${formatEscape(block.caption)}</p>` : ''}</section>`;
 if (type === 'divider') return `<hr style="${theme.hr}" />`;
 return content ? `<p style="${theme.p}">${content.replace(/&lt;strong&gt;([\s\S]*?)&lt;\/strong&gt;/g, `<strong style="${theme.strong}">$1</strong>`)}</p>` : '';
 }).join('');
 const template = fs.readFileSync(path.join(__dirname, '../templates/general.html'), 'utf8').replace(/^<!--[\s\S]*?-->\s*/, '');
 return template.replace('{{wrapperStyle}}', wrapperStyle).replace('{{leadHtml}}', leadHtml).replace('{{blocksHtml}}', blocksHtml);
}

function finalizeGeneralThemeHtml(value, theme) {
 let headingIndex = 0;
 const withoutTitle = String(value || '').replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi, '');
 const decorated = withoutTitle.replace(/<h2\b([^>]*)>/gi, (tag, attributes) => {
  headingIndex += 1;
  const marker = theme.headingMarker === 'number'
   ? `<span style="display:inline-block;min-width:38px;margin-right:8px;color:${theme.accent};font-family:Consolas,monospace;font-size:${theme.headingNumberSize || '14px'};font-weight:700;line-height:1;vertical-align:baseline;">${String(headingIndex).padStart(2, '0')}</span>`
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

function isFormatOutputComplete(sourceText, html) {
 const source = formatComparableText(sourceText);
 const output = formatComparableText(html);
 if (!source || !output) return false;
 // 主标题允许被省略，所以用原文末尾作为完整性锚点。
 const tail = source.slice(-Math.min(28, source.length));
 return output.includes(tail) && hasBalancedFormatHtml(html);
}

async function requestFormatCompletion(cfg, messages) {
 const response = await fetch(cfg.apiUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Authorization': getAuthHeader(cfg.apiKey) },
  body: JSON.stringify({ model: cfg.model, messages, max_tokens: 8192 })
 });
 const responseText = await response.text();
 if (!response.ok) throw new Error(`API错误 (${response.status}): ${responseText.slice(0, 300)}`);
 let result;
 try { result = JSON.parse(responseText); }
 catch { throw new Error('API返回格式错误: ' + responseText.slice(0, 100)); }
 if (result.error) throw new Error(result.error.message || 'API错误');
 const choice = result.choices?.[0];
 if (!choice?.message?.content) throw new Error('API 返回为空');
 return { content: cleanFormatModelHtml(choice.message.content), finishReason: choice.finish_reason || '' };
}

app.post('/api/format', async (req, res) => {
 try {
 const { text, style, template, theme } = req.body;

 if (!text) {
 return res.json({ success: false, error: '请输入需要排版的文本内容' });
 }

 const cfg = getTextConfig();

 // 从外部文件读取排版样式配置
 const stylesFile = path.join(__dirname, '../templates/styles.json');
 let styles = {};
 try {
 styles = JSON.parse(fs.readFileSync(stylesFile, 'utf8'));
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
 const messages = [{ role: 'user', content: `${prompt}\n\n【完整性硬性要求】必须排版至原文最后一段，不得省略任何正文。` }];
 let htmlContent = '';
 let finishReason = '';
 for (let attempt = 0; attempt < 4; attempt += 1) {
  const completion = await requestFormatCompletion(cfg, messages);
  htmlContent += completion.content;
  finishReason = completion.finishReason;
  const complete = isFormatOutputComplete(text, htmlContent);
  console.log(`排版 - 第 ${attempt + 1} 段，finish_reason=${finishReason || '未提供'}，末尾校验=${complete ? '通过' : '未通过'}`);
  if (complete && finishReason !== 'length') break;
  if (attempt === 3) throw new Error('排版结果未完整，已自动续写 3 次，请缩短文章后重试');
  messages.push({ role: 'assistant', content: completion.content });
  messages.push({ role: 'user', content: '上一段 HTML 在原文尚未排完时结束了。请从刚才的断点继续输出剩余 HTML，不要重复已输出内容，不要加 Markdown 代码栏。' });
 }

 // AI 偶尔会照抄参考模板中的占位符；返回前再次替换，确保背景、边框和文字颜色始终有效。
 if (isOutdoor && outdoorTheme) {
  htmlContent = applyOutdoorTheme(htmlContent, outdoorTheme);
  if (['efficient', 'redEditorial', 'graphite'].includes(normalizedStyle)) {
   htmlContent = htmlContent.replace(/border-left\s*:[^;"']+;?/i, 'border-left:none;');
  }
 }
 if (!isOutdoor) htmlContent = finalizeGeneralThemeHtml(htmlContent, currentStyle);
 res.json({ success: true, data: { html: htmlContent, style: normalizedStyle, template: isOutdoor ? 'outdoor' : 'general' } });
 } catch (err) {
 console.error('排版失败:', err);
 res.json({ success: false, error: err.message });
 }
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

async function tavilyTrendingSearch({ query, timeRange, maxResults, sourceSelection, includeRawContent = false }) {
 const apiKey = currentConfig().tavilyApiKey;
 if (!apiKey) throw new Error('请先在设置中配置 Tavily API Key');
 const domains = getTrendingDomains(sourceSelection);
 const controller = new AbortController();
 const timer = setTimeout(() => controller.abort(), 12000);
 try {
  const response = await fetch('https://api.tavily.com/search', {
   method:'POST', signal:controller.signal, headers:{ 'Content-Type':'application/json' },
   body:JSON.stringify({ api_key:apiKey, query, max_results:Math.min(20, Math.max(1, maxResults)), search_depth:'basic', topic:sourceSelection.includes('social') && !sourceSelection.includes('all') ? 'general' : 'news', time_range:timeRange, include_raw_content:includeRawContent ? 'text' : false, ...(domains.length ? { include_domains:domains } : {}) })
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { throw new Error(`Tavily 返回了无效响应（HTTP ${response.status}）`); }
  if (!response.ok) throw new Error(data.detail?.error || data.message || data.error || `Tavily 请求失败（HTTP ${response.status}）`);
  return Array.isArray(data.results) ? data.results : [];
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
  const keyword = cleanTrendingString(req.body?.keyword);
  const articles = Array.isArray(req.body?.articles) ? req.body.articles.slice(0, 8) : [];
  if (articles.length < 2) return res.status(400).json({ success:false, error:'请至少选择 2 篇文章' });
  const sourceText = articles.map((item,index) => {
   const body = cleanTrendingString(item.rawContent || item.content || item.summary).slice(0, 10000);
   return `[文章${index+1}]
标题：${cleanTrendingString(item.title)}
来源：${cleanTrendingString(item.source)}
时间：${cleanTrendingString(item.date) || '时间待确认'}
链接：${String(item.url || '').slice(0, 2000)}
摘要：${cleanTrendingString(item.summary)}
正文：${body}`;
  }).join('\n\n');
  const template = fs.readFileSync(path.join(__dirname, '../skills/trending-insight/report-prompt.md'), 'utf8');
  const cfg = getTextConfig();
  if (!cfg.apiUrl || !cfg.apiKey || !cfg.model) throw new Error('请先配置文本模型 API');
  const prompt = template.replace(/\{\{keyword\}\}/g, keyword || '未命名主题').replace(/\{\{articles\}\}/g, sourceText);
  const response = await fetch(cfg.apiUrl, { method:'POST', headers:{ 'Content-Type':'application/json', 'Authorization':getAuthHeader(cfg.apiKey) }, body:JSON.stringify({ model:cfg.model, messages:[{ role:'user', content:prompt }] }) });
  const text = await response.text();
  let data; try { data=text?JSON.parse(text):{}; } catch { throw new Error(`文本模型返回了无效响应（HTTP ${response.status}）`); }
  if (!response.ok || data.error) throw new Error(data.error?.message || `文本模型请求失败（HTTP ${response.status}）`);
  const report = String(data.choices?.[0]?.message?.content || '').replace(/^\s*```(?:html)?\s*/i,'').replace(/\s*```\s*$/,'').trim();
  if (!report) throw new Error('文本模型没有返回报告内容');
  res.json({ success:true, data:{ report, articleCount:articles.length, keyword } });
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

async function callTrendingInsightModel(prompt) {
 const cfg = getTextConfig();
 if (!cfg.apiUrl || !cfg.apiKey || !cfg.model) throw new Error('请先配置文本模型 API');
 const response = await fetch(cfg.apiUrl, { method:'POST', headers:{ 'Content-Type':'application/json', 'Authorization':getAuthHeader(cfg.apiKey) }, body:JSON.stringify({ model:cfg.model, messages:[{ role:'user', content:prompt }] }) });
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

async function generateTrendingInsightData({ userId, question, timeRange, sourceSelection, topicCount, analysisMode }, updateProgress = () => {}) {
 const searchLimit = analysisMode === 'deep' ? 50 : 18;
 const perSearchLimit = analysisMode === 'deep' ? 12 : 6;
 const cacheKey = crypto.createHash('sha256').update(JSON.stringify([userId, question, timeRange, sourceSelection, topicCount, analysisMode])).digest('hex');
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
 const insight = normalizeTrendingInsightNumbering(await callTrendingInsightModel(`${promptTemplate}${validationInstruction}\n\n## 用户问题\n${question}\n\n## 需要返回的话题数量\n${topicCount}\n\n## 搜索资料\n${sourceText}`), topicCount);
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
  const taskId = crypto.randomUUID();
  const task = { id:taskId, userId:user.id, status:'running', stage:'queued', progress:0, message:'AI 正在准备', createdAt:Date.now(), updatedAt:Date.now(), data:null, error:'' };
  trendingInsightTasks.set(taskId, task);
  const updateProgress = (stage, progress, message) => Object.assign(task, { stage, progress, message, updatedAt:Date.now() });
  setImmediate(() => requestContext.run({ user }, async () => {
   try {
    task.data = await generateTrendingInsightData({ userId:user.id, question, timeRange, sourceSelection, topicCount, analysisMode }, updateProgress);
    Object.assign(task, { status:'complete', stage:'complete', progress:100, message:'生成完成', updatedAt:Date.now() });
   } catch (error) {
    Object.assign(task, { status:'failed', stage:'failed', error:error.message, message:'生成失败', updatedAt:Date.now() });
   }
  }));
  res.status(202).json({ success:true, data:{ taskId, status:task.status } });
 } catch (error) { res.status(400).json({ success:false, error:error.message }); }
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
  const html = (await response.text()).slice(0, 600000);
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
  const data = { publishedAt, modifiedAt, dateSource:publishedAt?'网页结构化数据':'', confidence:publishedAt?'high':'unknown' };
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
   if (page.publishedAt) {
    const tavilyTime = relativeDateToTime(item.date);
    const pageTime = relativeDateToTime(page.publishedAt);
    const agrees = !Number.isNaN(tavilyTime) && !Number.isNaN(pageTime) && Math.abs(tavilyTime-pageTime) <= 36*3600000;
   enriched[index] = { ...item,date:page.publishedAt,modifiedDate:page.modifiedAt,dateSource:agrees?'Tavily + 网页':page.dateSource,timeConfidence:'high',timeVerified:true };
   } else if (!item.date && page.modifiedAt) {
    enriched[index] = { ...item,date:page.modifiedAt,modifiedDate:page.modifiedAt,dateKind:'modified',dateSource:'网页更新时间',timeConfidence:'medium',timeVerified:true };
   } else {
    enriched[index] = { ...item,modifiedDate:page.modifiedAt || '',timeVerified:false };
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
 res.json({ success: true, data: { apiUrl: cfg.apiUrl, model: cfg.model, apiKeyConfigured: Boolean(cfg.apiKey) } });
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
 res.json({ success: true, data: { apiUrl: cfg.apiUrl, model: cfg.model, apiKeyConfigured: Boolean(cfg.apiKey) } });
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
app.post('/api/test/text', async (req, res) => {
 res.json({ success: true, message: '连接成功' });
});
app.post('/api/test/image', async (req, res) => {
 res.json({ success: true, message: '连接成功' });
});

// ========== 8. 健康检查 & 全局错误 ==========
app.get('/health', (req, res) => {
 res.json({ status: 'ok' });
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
async function getAccessToken(authUser = currentUser()) {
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
 const response = await fetch(url);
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
   res.setHeader('Cache-Control', 'private, max-age=86400');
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
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.send(buffer);
 } catch (err) {
  console.error('代理微信素材异常:', req.params.mediaId, err);
  res.status(500).json({ success:false, error:err.message });
 }
});

async function uploadImageBufferToWechat(buffer, fileName, mimeType, user) {
 const token = await getAccessToken(user);
 const url = `https://api.weixin.qq.com/cgi-bin/material/add_material?access_token=${token}&type=image`;
 const boundary = '----WechatHelperBoundary' + Math.random().toString(36).substring(2);
 const requestBody = Buffer.concat([
  Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="media"; filename="${String(fileName || 'image.png').replace(/["\r\n]/g, '')}"\r\nContent-Type: ${mimeType || 'image/png'}\r\n\r\n`),
  buffer,
  Buffer.from(`\r\n--${boundary}--\r\n`)
 ]);
 const response = await fetch(url, { method:'POST', headers:{ 'Content-Type':`multipart/form-data; boundary=${boundary}` }, body:requestBody });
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

async function getWechatMaterialImage(mediaId, token) {
 const response = await fetch(`https://api.weixin.qq.com/cgi-bin/material/get_material?access_token=${token}`, {
  method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ media_id:mediaId })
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
 const { buffer, mimeType } = await getWechatMaterialImage(mediaId, token);
 const extension = ({'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp'})[mimeType.split(';')[0].toLowerCase()] || 'png';
 const boundary = '----WechatContentImage' + Math.random().toString(36).slice(2);
 const requestBody = Buffer.concat([
  Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="media"; filename="article.${extension}"\r\nContent-Type: ${mimeType}\r\n\r\n`),
  buffer,
  Buffer.from(`\r\n--${boundary}--\r\n`)
 ]);
 const response = await fetch(`https://api.weixin.qq.com/cgi-bin/media/uploadimg?access_token=${token}`, {
  method:'POST', headers:{'Content-Type':`multipart/form-data; boundary=${boundary}`}, body:requestBody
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

// ========== 卡兹克写作助手 ==========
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

 const skill = getKhazixPrompt('start', { topic, materials });

 const prompt = getKhazixPrompt('start', { topic, materials, skill });

 const cfg = getTextConfig();
 const response = await fetch(cfg.apiUrl, {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': getAuthHeader(cfg.apiKey)
 },
 body: JSON.stringify({
 model: cfg.model,
 messages: [{ role: 'user', content: prompt }]
 })
 });

 const responseText = await response.text();
 let result;
 try {
 const data = JSON.parse(responseText);
 result = JSON.parse(data.choices[0].message.content);
 } catch {
 result = { type: 'ready', analysis: '信息足够，开始写作' };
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
 data: { sessionId, step: 'writing', message: '好的，信息足够了。我现在为你写一篇卡兹克风格的文章。', analysis: result.analysis || '' }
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
 const response = await fetch(cfg.apiUrl, {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': getAuthHeader(cfg.apiKey)
 },
 body: JSON.stringify({
 model: cfg.model,
 messages: [{ role: 'user', content: prompt }]
 })
 });

 const responseText = await response.text();
 let result;
 try {
 const data = JSON.parse(responseText);
 result = JSON.parse(data.choices[0].message.content);
 } catch {
 result = { type: 'ready', message: '好的，我们开始写作。' };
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

 const skill = getKhazixPrompt('start', { topic: session.topic, materials: session.materials }).split('\n')[0] || '';
 const context = session.history.map(h => `${h.role === 'user' ? '用户' : 'AI'}: ${h.content}`).join('\n');

 const prompt = getKhazixPrompt('finish', {
 topic: session.topic,
 materials: session.materials,
 skill,
 context
 });

 const cfg = getTextConfig();
 const response = await fetch(cfg.apiUrl, {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': getAuthHeader(cfg.apiKey)
 },
 body: JSON.stringify({
 model: cfg.model,
 messages: [{ role: 'user', content: prompt }]
 })
 });

 const responseText = await response.text();
 const data = JSON.parse(responseText);
 const article = data.choices[0].message.content;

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
 const response = await fetch(cfg.apiUrl, {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': getAuthHeader(cfg.apiKey)
 },
 body: JSON.stringify({
 model: cfg.model,
 messages: [{ role: 'user', content: prompt }]
 })
 });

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
 console.log('风格改写 - cfg:', cfg);
 const response = await fetch(cfg.apiUrl, {
 method: 'POST',
 headers: {
 'Content-Type': 'application/json',
 'Authorization': getAuthHeader(cfg.apiKey)
 },
 body: JSON.stringify({
 model: cfg.model,
 messages: [{ role: 'user', content: prompt }]
 })
 });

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

module.exports = app;
