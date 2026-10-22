(()=>{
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

window.servicePresets={text:TEXT_PROVIDER_PRESETS,image:IMAGE_PROVIDER_PRESETS};
})();
