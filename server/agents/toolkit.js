const {EXPERT_TOOLS,TOOL_CATALOG,safeModel}=require('./registry');
function mountToolkit(app,{deps,engine,memory,tools,route}) {
  const check=user=>{if(user.isGuest)throw new Error('请登录正式账户后配置专家与长期记忆');};
  app.get('/api/agents/toolkit',route(req=>({guest:Boolean(req.authUser.isGuest),toolReadiness:tools?.skillReadiness(req.authUser)||{},experts:[...engine.experts,...require('./xhs-prompts').experts].map(expert=>({...expert,model:safeModel(deps.currentConfig().expertModels?.[expert.id]),tools:EXPERT_TOOLS[expert.id].map(id=>({id,...TOOL_CATALOG[id]}))}))})));
  app.post('/api/agents/experts/:expert/model',route(req=>{
    check(req.authUser);const id=req.params.expert;if(!Object.hasOwn(EXPERT_TOOLS,id))throw new Error('专家不存在');
    const body=req.body||{},config=deps.currentConfig(),old=config.expertModels?.[id]||{};
    const model={enabled:body.enabled===true,provider:String(body.provider||'custom'),billingMode:String(body.billingMode||'custom'),apiUrl:String(body.apiUrl||'').trim(),model:String(body.model||'').trim(),apiKey:body.clearApiKey===true?'':String(body.apiKey||'').trim()||old.apiKey||''};
    if(model.apiUrl){const url=new URL(model.apiUrl);if(!['https:','http:'].includes(url.protocol))throw new Error('接口地址必须为 HTTP 或 HTTPS');}
    if(model.apiUrl.length>2000||model.model.length>300||model.apiKey.length>10000)throw new Error('模型配置过长');
    if(model.enabled&&(!model.apiUrl||!model.model||!model.apiKey))throw new Error('请补全独立模型的接口、密钥与模型名称，或选择沿用默认模型');
    deps.updateCurrentConfig({expertModels:{...config.expertModels,[id]:model}});return safeModel(model);
  }));
  const testing=new Set();
  app.post('/api/agents/experts/:expert/test',route(async req=>{
    check(req.authUser);const id=req.params.expert;if(!Object.hasOwn(EXPERT_TOOLS,id))throw new Error('专家不存在');
    const model=deps.currentConfig().expertModels?.[id];if(!model?.enabled||!model.apiKey)throw new Error('请先保存完整的独立模型配置');
    const lock=`${req.authUser.id}:${id}`;if(testing.has(lock))throw new Error('该专家正在测试');testing.add(lock);
    try {const response=await fetch(model.apiUrl,{method:'POST',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json',Authorization:`Bearer ${model.apiKey}`},body:JSON.stringify({model:model.model,messages:[{role:'user',content:'Reply with OK.'}],max_tokens:64})});
      if(!response.ok)throw new Error(`独立模型测试失败（HTTP ${response.status}），请检查配置和权限`);
      const result=await response.json();if(!result.choices?.[0]?.message?.content)throw new Error('模型未返回有效文本');return {message:'独立模型测试通过'};
    }catch(error){if(String(error.message).includes(model.apiKey))throw new Error('模型测试失败，请检查接口配置');throw error;}finally{testing.delete(lock);}
  }));
  app.get('/api/agents/memories',route(req=>{check(req.authUser);return memory.list(req.authUser.id);}));
  app.post('/api/agents/memories',route(req=>{check(req.authUser);memory.save(req.authUser.id,req.body||{});return memory.list(req.authUser.id);}));
  app.post('/api/agents/memories/:id/delete',route(req=>{check(req.authUser);memory.remove(req.authUser.id,req.params.id);return memory.list(req.authUser.id);}));
  app.get('/api/agents/memory-suggestions',route(req=>{check(req.authUser);return memory.candidates(req.authUser.id);}));
  app.post('/api/agents/memory-suggestions/:id/resolve',route(req=>{check(req.authUser);return memory.resolve(req.authUser.id,req.params.id,req.body?.accept===true);}));
}
module.exports={mountToolkit};
