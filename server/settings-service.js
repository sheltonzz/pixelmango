function mergeSettings(old, body) {
  const secret = (value, previous, clear) => clear === true ? '' : value || previous || '';
  return {
    text:{...old.text,...body.text,apiKey:secret(body.text?.apiKey,old.text?.apiKey,body.text?.clearApiKey)},
    image:{...old.image,...body.image,apiKey:secret(body.image?.apiKey,old.image?.apiKey,body.image?.clearApiKey)},
    wechatAppId:body.wechatAppId ?? old.wechatAppId ?? '',
    wechatAppSecret:secret(body.wechatAppSecret,old.wechatAppSecret,body.clearWechatAppSecret),
    tavilyApiKey:secret(body.tavilyApiKey,old.tavilyApiKey,body.clearTavilyApiKey),
    tikhubApiToken:require('./agents/tikhub').normalizeToken(secret(body.tikhubApiToken,old.tikhubApiToken,body.clearTikhubApiToken)),
    xiaohongshuPublisher:{
      baseUrl:body.xiaohongshuPublisher?.baseUrl ?? old.xiaohongshuPublisher?.baseUrl ?? '',
      authToken:secret(body.xiaohongshuPublisher?.authToken,old.xiaohongshuPublisher?.authToken,body.xiaohongshuPublisher?.clearAuthToken)
    }
  };
}

function mountSettingsTests(app, deps) {
  const active = new Set();
  async function test(req,res) {
    const service=req.params.service || req.path.split('/').pop(), user=deps.currentUser();
    if(user.isGuest)return res.status(403).json({success:false,error:'请登录正式账户后配置并测试服务'});
    if(!['text','image','wechat','search','xiaohongshu','tikhub'].includes(service))return res.status(400).json({success:false,error:'未知服务'});
    const lock=`${user.id}:${service}`;
    if(active.has(lock))return res.status(409).json({success:false,error:'该服务正在测试，请等待结果'});
    const cfg=deps.currentConfig();
    const started=Date.now();
    active.add(lock);
    try {
      const signal=AbortSignal.timeout(service==='image'?240000:30000);
      let data={};
      if(service==='text'||service==='image') {
        const model=cfg[service];
        if(!model?.apiUrl||!model?.apiKey||!model?.model)throw new Error('请先完整保存个人模型配置，再执行测试');
        if(service==='image') {
          if(req.body?.confirmed!==true)throw new Error('生成测试图可能产生供应商费用，请明确确认');
          const url=await deps.generateImage('A single green leaf on a plain dark background, minimal illustration, no text',{...model,signal},'2K','1024*1024');
          if(typeof url!=='string'||!(/^(https?:\/\/|data:image\/(png|jpeg|webp);base64,)/i.test(url)))throw new Error('生图服务未返回有效图片地址');
          data.url=url;
        } else {
          const response=await fetch(model.apiUrl,{method:'POST',signal,headers:{'Content-Type':'application/json',Authorization:`Bearer ${model.apiKey}`},body:JSON.stringify({model:model.model,messages:[{role:'user',content:'Reply with OK.'}],max_tokens:64})});
          const result=await response.json();
          if(!response.ok)throw new Error(`文本服务 HTTP ${response.status}：${result.error?.message||'请检查密钥、接口地址与模型权限'}`);
          if(!result.choices?.[0]?.message?.content)throw new Error('模型未返回文本，请检查模型是否支持文本输出');
        }
      } else if(service==='wechat') {
        if(!cfg.wechatAppId||!cfg.wechatAppSecret)throw new Error('请先保存 AppID 和 AppSecret');
        const response=await fetch(`https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(cfg.wechatAppId)}&secret=${encodeURIComponent(cfg.wechatAppSecret)}`,{signal});
        const result=await response.json();
        if(!response.ok||!result.access_token)throw new Error(`公众号验证失败：${result.errmsg||response.status}${result.errcode?` (${result.errcode})`:''}`);
      } else if(service==='search') {
        if(!cfg.tavilyApiKey)throw new Error('请先保存个人 Tavily API Key');
        const response=await fetch('https://api.tavily.com/search',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({api_key:cfg.tavilyApiKey,query:'content writing',max_results:1,search_depth:'basic'})});
        const result=await response.json();
        if(!response.ok||!Array.isArray(result.results))throw new Error(`搜索服务 HTTP ${response.status}：请检查密钥与服务额度`);
      } else if(service==='tikhub') {
        if(!cfg.tikhubApiToken)throw new Error('请先保存个人 TikHub API Token');
        // Account validation and the explicitly selected billable search are separate checks.
        const tikhub=require('./agents/tikhub');
        data=req.body?.mode==='search'?await tikhub.search(cfg.tikhubApiToken,{keyword:'图文',kind:'notes',limit:1}):await tikhub.verify(cfg.tikhubApiToken);
      } else {
        data=await deps.testXhsPublisher();
      }
      res.json({success:true,data:{...data,durationMs:Date.now()-started,message:service==='tikhub'?(req.body?.mode==='search'?'小红书搜索测试通过':'密钥与账户验证通过；搜索权限请通过测试搜索确认'):service==='wechat'?'凭据验证通过；素材和草稿权限在实际操作时校验':service==='xiaohongshu'?'数据分析服务连接正常；可在服务设置中连接分析账号':'实际请求成功'}});
    } catch(error) {
      let message=error.name==='TimeoutError'?'测试超时，请稍后重试':String(error.message);
      for(const key of [cfg.text?.apiKey,cfg.image?.apiKey,cfg.wechatAppSecret,cfg.tavilyApiKey,cfg.tikhubApiToken,cfg.xiaohongshuPublisher?.authToken].filter(Boolean))message=message.split(key).join('[密钥已隐藏]');
      res.status(400).json({success:false,error:message.slice(0,1000)});
    } finally {active.delete(lock);}
  }
  app.post('/api/settings/test/:service',test);
  app.post('/api/test/text',test);
  app.post('/api/test/image',test);
}
module.exports={mergeSettings,mountSettingsTests};
