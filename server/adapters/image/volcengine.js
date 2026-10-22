const { parseJsonResponse, extractStandardImage, errorMessage } = require('./shared');

const DEFAULT_API_URL = 'https://ark.cn-beijing.volces.com/api/v3/images/generations';

async function generateWithVolcengine({ apiUrl, apiKey, model, prompt, resolution = '2K', outputSize, referenceImages, signal }) {
 const response = await fetch(apiUrl || DEFAULT_API_URL, {
  method: 'POST',
  signal,
  headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
   model,
   prompt,
   size: outputSize || resolution || '2K',
   // Pro/Flash reject sequential_image_generation, even "disabled".
   // Other Seedream versions default to disabled (one image), so omit it
   // for all models, including opaque ep-* deployment IDs.
   ...(referenceImages?.length ? {image:referenceImages} : {}),
   output_format: 'png',
   response_format: 'url',
   watermark: false
  })
 });
 const text = await response.text();
 const data = parseJsonResponse(text, '火山引擎');
 if (!response.ok || data?.error) {
  throw new Error(`火山引擎生图失败（HTTP ${response.status}）：${errorMessage(data, text.slice(0, 200))}`);
 }
 const image = extractStandardImage(data, 'png');
 if (!image) throw new Error('火山引擎生图成功，但响应中没有图片数据');
 return image;
}

module.exports = { DEFAULT_API_URL, generateWithVolcengine };
