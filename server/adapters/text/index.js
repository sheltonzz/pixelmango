const PROVIDERS = new Set(['aliyun', 'volcengine', 'custom']);
const BILLING_MODES = new Set(['token_plan', 'pay_as_you_go', 'custom']);

function detectTextProvider(config = {}) {
 const explicit = String(config.provider || '').toLowerCase();
 if (PROVIDERS.has(explicit)) return explicit;
 const apiUrl = String(config.apiUrl || '').toLowerCase();
 if (apiUrl.includes('aliyuncs.com') || apiUrl.includes('dashscope.aliyuncs.com')) return 'aliyun';
 if (apiUrl.includes('volces.com')) return 'volcengine';
 return 'custom';
}

function detectTextBillingMode(config = {}) {
 const explicit = String(config.billingMode || '').toLowerCase();
 if (BILLING_MODES.has(explicit)) return explicit;
 const provider = detectTextProvider(config);
 const apiUrl = String(config.apiUrl || '').toLowerCase();
 if (provider === 'aliyun' && apiUrl.includes('token-plan.')) return 'token_plan';
 if (provider === 'volcengine' && apiUrl.includes('/api/plan/')) return 'token_plan';
 if (provider === 'custom') return 'custom';
 return 'pay_as_you_go';
}

function directOutputOptions(config) {
 let hostname;
 try { hostname = new URL(config.apiUrl).hostname; } catch { return {}; }
 if (hostname !== 'ark.cn-beijing.volces.com' || !/^deepseek-v4(?:\.1|-1)-flash(?:-|$)/i.test(config.model || '')) return {};
 return { thinking: { type: 'disabled' } };
}

function requestTextModel(config, payload = {}) {
 const { apiUrl, apiKey, model } = config || {};
 if (!apiUrl || !apiKey || !model) throw new Error('文本生成配置不完整');
 const body = { model, ...payload };
 return fetch(apiUrl, {
  method: 'POST',
  headers: {
   'Content-Type': 'application/json',
   Authorization: `Bearer ${apiKey}`
  },
  body: JSON.stringify(body)
 });
}

module.exports = { detectTextProvider, detectTextBillingMode, requestTextModel, directOutputOptions };
