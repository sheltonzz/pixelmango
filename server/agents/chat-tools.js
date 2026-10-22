const {randomUUID}=require('node:crypto');
const {parseResult}=require('./tools');
const {decorateXhsResult,enrichAccountData}=require('./xhs-analysis');
const {validateHot,searchHot}=require('./xhs-hot');
const {TIKHUB_TOOLS,validateTool}=require('./tikhub');
const RIGHTS={xhs_coach:['knowledge','search'],xhs_writer:['knowledge','search'],xhs_publisher:['knowledge'],xhs_designer:['knowledge','image','search'],xhs_analyst:['knowledge',...TIKHUB_TOOLS,'xhs_me','xhs_hot','xhs_search','xhs_profile','xhs_feed'],chief:['knowledge'],research:['knowledge','search'],writer:['knowledge'],reviewer:['knowledge','search'],visual:['knowledge','image'],publisher:['knowledge','format']};
RIGHTS.research.push('trending_insight','trending_report');RIGHTS.visual.push('poster_plan','body_image');RIGHTS.xhs_designer.push('poster_plan');
const COST={knowledge:0,search:1,tikhub_search:1,tikhub_blogger:1,tikhub_user:1,tikhub_hot:1,tikhub_note:1,image:3,format:0,xhs_hot:1,xhs_me:1,xhs_search:1,xhs_profile:1,xhs_feed:1};
Object.assign(COST,{trending_insight:1,trending_report:1,poster_plan:1,body_image:3});
const LABEL={tikhub_search:'TikHub 搜索公开图文与账号',tikhub_blogger:'TikHub 筛选对标博主',tikhub_user:'TikHub 读取账号详情',tikhub_hot:'TikHub 图文热门榜',tikhub_note:'TikHub 读取图文笔记详情',xhs_hot:'小红书 MCP · 搜索热门内容',knowledge:'知识库检索',search:'联网搜索',image:'生成封面',format:'公众号排版',xhs_me:'小红书 MCP · 读取我的主页',xhs_search:'小红书 MCP · 搜索对标内容',xhs_profile:'小红书 MCP · 读取对标账号主页',xhs_feed:'小红书 MCP · 读取笔记数据'};
Object.assign(LABEL,{trending_insight:'热点洞察',trending_report:'热点摘要报告',poster_plan:'海报方案',body_image:'生成正文配图'});
function cost(name,args){return name==='trending_insight'&&args.analysisMode==='deep'?2:COST[name];}
function allowed(expert,options){return options.enabled?RIGHTS[expert].filter(t=>!['image','body_image'].includes(t)||options.images):[];}
function required(expert,query,availableTools,round){
  if(expert!=='xhs_analyst'||round!==0||!availableTools.includes('xhs_me'))return null;
  const text=String(query||'');
  if(/(?:我的|当前)(?:小红书)?(?:主页|账号)|(?:生成|制作|更新|补充).{0,8}(?:可视化|图表)|(?:可视化|图表).{0,8}(?:生成|制作|更新|补充)|除了.{0,12}(?:指标|数据)|还有(?:哪些|什么).{0,8}(?:指标|数据)/.test(text))return {name:'xhs_me',arguments:{}};
  return null;
}
function validate(expert,call,options){
  if(!call||!allowed(expert,options).includes(call.name))throw new Error('当前专家无权调用该工具');
  const a=call.arguments;
  if(!a||typeof a!=='object'||Array.isArray(a))throw new Error('工具参数无效');
  if(['search','knowledge'].includes(call.name)&& (typeof a.query!=='string'||!a.query.trim()||a.query.length>500))throw new Error('检索词须为 1–500 字');
  if(call.name==='trending_insight'){
    if(typeof a.question!=='string'||!a.question.trim()||a.question.length>500)throw new Error('请提供1–500字热点问题');
    if(a.analysisMode&&!['quick','deep'].includes(a.analysisMode))throw new Error('请选择快速或深度模式');
    if(a.timeRange&&!['day','week','month'].includes(a.timeRange))throw new Error('时间范围无效');
    return {question:a.question.trim(),analysisMode:a.analysisMode||'quick',timeRange:a.timeRange||'week'};
  }
  if(call.name==='trending_report'){
    if(!Array.isArray(a.articles)||a.articles.length<2||a.articles.length>8||a.articles.some(s=>!s||typeof s.title!=='string'||typeof s.url!=='string'||!/^https?:\/\//.test(s.url)||!String(s.content||s.summary||'').trim()))throw new Error('请提供2–8篇带标题、来源链接和正文或摘要的文章');
    if(JSON.stringify(a).length>90000)throw new Error('报告资料过长');return a;
  }
  if(call.name==='poster_plan'){
    if(typeof a.topic!=='string'||!a.topic.trim()||a.topic.length>500||typeof a.copy!=='string'||!a.copy.trim()||a.copy.length>8000)throw new Error('请提供海报主题和文案');
    if(!['活动宣传','产品分享'].includes(a.category))throw new Error('海报类型无效');
    if(a.ratio&&!['3:4','1:1','9:16'].includes(a.ratio))throw new Error('海报比例无效');
    const styles=Object.keys(require('../../skills/poster-gen/styles.json').styles);
    if(a.style&&!styles.includes(a.style))throw new Error('海报风格无效');
    return {topic:a.topic,copy:a.copy,category:a.category,style:a.style||(a.category==='产品分享'?'自然风':'极简专业'),ratio:a.ratio||'3:4'};
  }
  if(TIKHUB_TOOLS.includes(call.name))return validateTool(call.name,a);
  if(call.name==='xhs_hot')return validateHot(a);
  if(call.name==='xhs_search'&&(typeof a.keyword!=='string'||!a.keyword.trim()||a.keyword.length>100))throw new Error('搜索关键词须为 1–100 字');
  if(call.name==='xhs_profile'&&(!/^[\w-]{1,200}$/.test(String(a.userId||''))||typeof a.xsecToken!=='string'||!a.xsecToken||a.xsecToken.length>1000))throw new Error('对标账号参数无效');
  if(call.name==='xhs_feed'&&(!/^[\w-]{1,200}$/.test(String(a.feedId||''))||typeof a.xsecToken!=='string'||!a.xsecToken||a.xsecToken.length>1000))throw new Error('笔记参数无效');
  if(['image','body_image'].includes(call.name)&&(typeof a.prompt!=='string'||!a.prompt.trim()||a.prompt.length>4000))throw new Error('生图描述须为 1–4000 字');
  if(call.name==='format')return {...a,article:parseResult('writer',JSON.stringify(a.article))};
  return a;
}
async function execute({tools,knowledge,publisher,user,chat,expert,call,args}){
  if(call.name==='knowledge')return knowledge.search(user.id,expert,args.query,chat.knowledgeIds);
  if(call.name==='search')return tools.search(args.query);
  if(call.name==='trending_insight')return tools.trendingInsight(args);
  if(call.name==='trending_report')return tools.trendingReport(args);
  if(call.name==='poster_plan')return tools.posterPlan(args,expert);
  if(call.name==='body_image')return {...await tools.image(args.prompt,randomUUID(),user.id,'r1',null,{body:true}),kind:'image'};
  if(TIKHUB_TOOLS.includes(call.name))return tools.tikhubSearch(args,call.name);
  if(['xhs_me','xhs_hot','xhs_search','xhs_profile','xhs_feed'].includes(call.name)){
    if(!publisher?.configured())throw Object.assign(new Error('小红书 MCP 尚未连接，请前往「服务设置 → 小红书数据分析」连接分析账号后重试'),{code:'XHS_CONNECTION_REQUIRED',status:409});
    if(call.name==='xhs_hot')return searchHot(publisher,args);
    let result;
    if(call.name==='xhs_me')result=await enrichAccountData(publisher,await publisher.me());
    else if(call.name==='xhs_search')result=await publisher.search(args.keyword,args.filters||{});
    else if(call.name==='xhs_profile')result=await publisher.profile(args.userId,args.xsecToken,args.tab||'');
    else result=await publisher.feed(args.feedId,args.xsecToken);
    return decorateXhsResult(call.name,result);
  }
  if(call.name==='format'){
    tools.validateStyle('layouts',args.styleId);
    return {kind:'html',html:tools.format(args.article,[],args.styleId),styleId:args.styleId};
  }
  if(expert!=='xhs_designer')tools.validateStyle('covers',args.styleId);
  const cover=await tools.image(args.prompt,randomUUID(),user.id,'r1',expert==='xhs_designer'?null:args.styleId,expert==='xhs_designer'?{portrait:true}:{});
  return {...cover,kind:'image'};
}
module.exports={allowed,required,validate,execute,cost,COST,LABEL};
