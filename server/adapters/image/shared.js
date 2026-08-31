function parseJsonResponse(text, providerName) {
 if (!text) throw new Error(`${providerName}生图接口返回空响应`);
 try { return JSON.parse(text); }
 catch { throw new Error(`${providerName}生图接口返回的不是 JSON：${text.slice(0, 200)}`); }
}

function dataUrlFromBase64(value, format = 'png') {
 if (!value) return '';
 if (String(value).startsWith('data:image/')) return value;
 const mime = format === 'jpg' ? 'jpeg' : format;
 return `data:image/${mime};base64,${value}`;
}

function extractStandardImage(data, format = 'png') {
 const item = data?.data?.find?.(entry => entry?.url || entry?.b64_json);
 if (item?.url) return item.url;
 if (item?.b64_json) return dataUrlFromBase64(item.b64_json, data?.output_format || format);
 return '';
}

function errorMessage(data, fallback, requestIdKeys = ['request_id', 'requestId']) {
 const message = data?.error?.message || data?.message || fallback || '生图接口请求失败';
 const requestId = requestIdKeys.map(key => data?.[key]).find(Boolean);
 return requestId ? `${message}（request_id: ${requestId}）` : message;
}

module.exports = { parseJsonResponse, dataUrlFromBase64, extractStandardImage, errorMessage };
