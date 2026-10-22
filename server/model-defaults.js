const DEFAULTS = {
 text: {provider:'volcengine',billingMode:'token_plan',apiUrl:'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions',model:'doubao-seed-2.1-lite'},
 image: {provider:'volcengine',billingMode:'token_plan',apiUrl:'https://ark.cn-beijing.volces.com/api/plan/v3/images/generations',model:'doubao-seedream-5.0-pro'}
};

function defaultModelConfig(type, env=process.env) {
 if (!DEFAULTS[type]) throw new Error('Unknown model service');
 const prefix=`PLATFORM_${type.toUpperCase()}`;
 return {...DEFAULTS[type], model:env[`${prefix}_MODEL`]?.trim()||DEFAULTS[type].model, apiKey:env[`${prefix}_API_KEY`]?.trim()||''};
}

// Only seed untouched personal forms; never replace a user's saved provider or URL.
function personalModelForm(type, config={}) {
 return Object.values(config).some(value=>value!==''&&value!==null&&value!==undefined)
  ? config : {...DEFAULTS[type],apiKey:''};
}

module.exports={defaultModelConfig,personalModelForm};
