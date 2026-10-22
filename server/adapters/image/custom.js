const { parseJsonResponse, extractStandardImage, dataUrlFromBase64, errorMessage } = require('./shared');

function extractCompatibleImage(data) {
 const messageContent = data?.output?.choices?.flatMap?.(choice => choice?.message?.content || []) || [];
 const messageImage = messageContent.find(item => item?.image || item?.image_url || item?.url);
 return extractStandardImage(data)
  || messageImage?.image
  || messageImage?.image_url
  || messageImage?.url
  || data?.output?.results?.[0]?.url
  || data?.output?.images?.[0]?.url
  || data?.output?.find?.(item => item?.url)?.url
  || data?.output?.flatMap?.(item => item?.content || []).find?.(item => item?.url || item?.image_url)?.url
  || data?.output?.flatMap?.(item => item?.content || []).find?.(item => item?.url || item?.image_url)?.image_url
  || dataUrlFromBase64(data?.output?.images?.[0]?.b64_json || '');
}

async function request(apiUrl, apiKey, body, signal) {
 const response = await fetch(apiUrl, {
  method: 'POST',
  signal,
  headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
 });
 return { response, text: await response.text() };
}

async function generateWithCustom({ apiUrl, apiKey, model, prompt, size, resolution = '2K', signal }) {
 let result = await request(apiUrl, apiKey, {
  model,
  prompt,
  size: resolution,
  output_format: 'png',
  watermark: false
 }, signal);

 if (!result.response.ok && result.response.status === 400 && /(input\.messages|width.*height|<width>.*<height>|Expected format)/i.test(result.text)) {
  result = await request(apiUrl, apiKey, {
   model,
   input: { messages: [{ role: 'user', content: [{ text: prompt }] }] },
   parameters: { size, n: 1, output_format: 'png', watermark: false }
  }, signal);
 }

 const data = parseJsonResponse(result.text, '自定义');
 if (!result.response.ok || data?.error) {
  throw new Error(`生图 API 错误（HTTP ${result.response.status}）：${errorMessage(data, result.text.slice(0, 200))}`);
 }
 const image = extractCompatibleImage(data);
 if (!image) throw new Error('生图 API 调用成功，但响应中没有图片数据');
 return image;
}

module.exports = { generateWithCustom };
