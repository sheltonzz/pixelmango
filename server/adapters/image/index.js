const { generateWithAliyun } = require('./aliyun');
const { generateWithVolcengine } = require('./volcengine');
const { generateWithCustom } = require('./custom');

const PROVIDERS = new Set(['aliyun', 'volcengine', 'custom']);
const BILLING_MODES = new Set(['token_plan', 'pay_as_you_go', 'custom']);

function detectImageProvider(config = {}) {
 const explicit = String(config.provider || '').toLowerCase();
 if (PROVIDERS.has(explicit)) return explicit;
 const apiUrl = String(config.apiUrl || '').toLowerCase();
 if (apiUrl.includes('aliyuncs.com')) return 'aliyun';
 if (apiUrl.includes('volces.com')) return 'volcengine';
 return 'custom';
}

function detectImageBillingMode(config = {}) {
 const explicit = String(config.billingMode || '').toLowerCase();
 if (BILLING_MODES.has(explicit)) return explicit;
 const provider = detectImageProvider(config);
 const apiUrl = String(config.apiUrl || '').toLowerCase();
 if (provider === 'aliyun' && apiUrl.includes('token-plan.')) return 'token_plan';
 if (provider === 'volcengine' && apiUrl.includes('/api/plan/')) return 'token_plan';
 if (provider === 'custom') return 'custom';
 return 'pay_as_you_go';
}

async function generateWithImageAdapter(options) {
 const provider = detectImageProvider(options);
 if (provider === 'aliyun') return generateWithAliyun(options);
 if (provider === 'volcengine') return generateWithVolcengine(options);
 return generateWithCustom(options);
}

module.exports = { detectImageProvider, detectImageBillingMode, generateWithImageAdapter };
