const test=require('node:test');
const assert=require('node:assert/strict');
const {defaultModelConfig,personalModelForm}=require('../server/model-defaults');

test('new model forms default to Volcengine Token Plan without exposing platform secrets',()=>{
 for(const [type,model] of [['text','doubao-seed-2.1-lite'],['image','doubao-seedream-5.0-pro']]) {
  const env={[`PLATFORM_${type.toUpperCase()}_API_KEY`]:'server-only-secret'};
  const runtime=defaultModelConfig(type,env);
  assert.equal(runtime.provider,'volcengine');
  assert.equal(runtime.billingMode,'token_plan');
  assert.equal(runtime.model,model);
  assert.equal(runtime.apiKey,'server-only-secret');
  assert.match(runtime.apiUrl,/\/api\/plan\/v3\//);
  assert.equal(personalModelForm(type).apiKey,'');
  assert.equal(personalModelForm(type).model,model);
  assert.equal(defaultModelConfig(type,{}).apiKey,'');
 }
});

test('saved personal choices, including incomplete custom configurations, remain unchanged',()=>{
 const saved={provider:'custom',apiUrl:'https://example.com/v1/chat/completions',model:'my-model',apiKey:'personal-secret'};
 assert.deepEqual(personalModelForm('text',saved),saved);
 assert.deepEqual(personalModelForm('image',{provider:'aliyun'}),{provider:'aliyun'});
 assert.equal(defaultModelConfig('text',{PLATFORM_TEXT_MODEL:'custom-model'}).model,'custom-model');
});
