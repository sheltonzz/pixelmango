const {decorateXhsResult}=require('../../../xhs-analysis');
const sorts=['最多点赞','最多收藏','最多评论'];
const times=['一天内','一周内','半年内','不限'];
function validateHot(a){
  if(typeof a.keyword!=='string'||!a.keyword.trim()||a.keyword.length>100)throw new Error('请提供 1–100 字的热门内容关键词');
  const sortBy=a.sortBy??'最多点赞',publishTime=a.publishTime??'一周内',noteType=a.noteType??'图文',limit=a.limit??10;
  if(!sorts.includes(sortBy)||!times.includes(publishTime)||!['图文','视频','不限'].includes(noteType))throw new Error('热门筛选条件不支持；时间可选一天内、一周内、半年内、不限');
  if(!Number.isInteger(limit)||limit<1||limit>20)throw new Error('榜单数量须为 1–20');
  return {keyword:a.keyword.trim(),sortBy,publishTime,noteType,limit};
}
function numeric(value){
  if(typeof value==='number')return Number.isFinite(value)&&value>=0?value:null;
  const m=String(value??'').replace(/,/g,'').match(/^(\d+(?:\.\d+)?)\s*([万亿wW]?)$/);
  return m?Number(m[1])*({万:10000,亿:100000000,w:10000,W:10000}[m[2]]||1):null;
}
async function searchHot(publisher,input){
  const a=validateHot(input),filters={sort_by:a.sortBy,publish_time:a.publishTime,note_type:a.noteType};
  const response=await publisher.search(a.keyword,filters);
  const feeds=Array.isArray(response)?response:response?.feeds??response?.data?.feeds;
  if(!Array.isArray(feeds))throw new Error('搜索服务返回格式无法识别，请检查小红书服务版本');
  const seen=new Set(),notes=[];
  for(const feed of feeds){
    const card=feed.noteCard||feed.note_card;
    if(!card||!feed.id||seen.has(feed.id))continue;
    seen.add(feed.id);
    const info=card.interactInfo||card.interact_info||{};
    notes.push({feedId:feed.id,xsecToken:feed.xsecToken||feed.xsec_token||'',title:card.displayTitle||card.display_title||card.title||'未命名笔记',author:card.user?.nickname||'',userId:card.user?.userId||card.user?.user_id||'',likes:numeric(info.likedCount??info.liked_count),collects:numeric(info.collectedCount??info.collected_count),comments:numeric(info.commentCount??info.comment_count)});
  }
  const metric={'最多点赞':'likes','最多收藏':'collects','最多评论':'comments'}[a.sortBy];
  const ranked=notes.filter(n=>n[metric]!==null).sort((x,y)=>y[metric]-x[metric]).slice(0,a.limit).map((n,i)=>({rank:i+1,...n}));
  const scope={keyword:a.keyword,requestedFilters:filters,requestedCount:a.limit,returnedCount:feeds.length,uniqueNotes:notes.length,rankedCount:ranked.length,missingMetricCount:notes.filter(n=>n[metric]===null).length,collectedAt:new Date().toISOString(),limitation:'仅比较本次搜索返回的样本，不代表全站热榜。筛选条件已请求上游执行，接口未提供筛选生效证明；发布时间未逐条核验。缺失指标不按零计算。'};
  const result=decorateXhsResult('xhs_search',{notes:ranked});
  result.data.scope=scope;
  result.title=`${a.keyword} · ${a.sortBy}样本榜单`;
  if(result.html){const safe=JSON.stringify(scope).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));result.html=result.html.replace('</header>',`<p class="meta">搜索范围与采集说明：${safe}</p></header>`);}
  return {...result,scope};
}
module.exports={validateHot,searchHot};
