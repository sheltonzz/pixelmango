const DEFAULT_API_URL = 'https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation';

function normalizeAliyunImageApiUrl(value) {
 const apiUrl = String(value || DEFAULT_API_URL).trim();
 try {
  const url = new URL(apiUrl);
  if (/\/compatible-mode\/v1\/images\/generations\/?$/i.test(url.pathname)) {
   url.pathname = '/api/v1/services/aigc/multimodal-generation/generation';
   return url.toString().replace(/\/$/, '');
  }
 } catch {}
 return apiUrl;
}

function extractAliyunError(data, fallback = '') {
 const message = data?.message || data?.error?.message || fallback || '阿里生图接口请求失败';
 const requestId = data?.request_id || data?.requestId;
 return requestId ? `${message}（request_id: ${requestId}）` : message;
}

function extractAliyunImage(data) {
 const contents = data?.output?.choices?.flatMap(choice => choice?.message?.content || []) || [];
 const item = contents.find(content => content?.image || content?.image_url || content?.url);
 return item?.image || item?.image_url || item?.url || '';
}

async function generateWithAliyun({ apiUrl, apiKey, model, prompt, size, referenceImages, signal }) {
 const response = await fetch(normalizeAliyunImageApiUrl(apiUrl), {
  method: 'POST',
  signal,
  headers: {
   Authorization: `Bearer ${apiKey}`,
   'Content-Type': 'application/json'
  },
  body: JSON.stringify({
   model,
   input: {
    messages: [{ role: 'user', content: [...(referenceImages||[]).map(image=>({image})),{ text: prompt }] }]
   },
   parameters: {
    size,
    n: 1,
    watermark: false
   }
  })
 });

 const text = await response.text();
 if (!text) throw new Error(`阿里生图接口返回空响应（HTTP ${response.status}）`);

 let data;
 try { data = JSON.parse(text); }
 catch { throw new Error(`阿里生图接口返回的不是 JSON：${text.slice(0, 200)}`); }

 if (!response.ok || data?.code) {
  throw new Error(`阿里生图失败（HTTP ${response.status}）：${extractAliyunError(data, text.slice(0, 200))}`);
 }

 const imageUrl = extractAliyunImage(data);
 if (!imageUrl) throw new Error(extractAliyunError(data, '阿里生图成功，但响应中没有图片地址'));
 return imageUrl;
}

module.exports = { DEFAULT_API_URL, normalizeAliyunImageApiUrl, generateWithAliyun };
