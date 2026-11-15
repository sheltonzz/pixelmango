const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
module.exports=function registerWechatMaterials(app,{upload,fetch,getAccessToken,wechatMaterialUrlCache,WECHAT_MATERIAL_CACHE_DIR}){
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

return uploadImageBufferToWechat;
};
