const BASE='https://api.tikhub.io/api/v1/xiaohongshu/app_v2/';
const SORT={综合:'general',最新:'time_descending',最多点赞:'popularity_descending',最多评论:'comment_descending',最多收藏:'collect_descending'};
const str=(v,n=300)=>String(v??'').trim().slice(0,n);
const count=v=>{if(typeof v==='number')return Number.isFinite(v)?v:null;const m=str(v).replace(/,/g,'').match(/^(\d+(?:\.\d+)?)\s*([万亿wW]?)$/);return m?Number(m[1])*({万:1e4,亿:1e8,w:1e4,W:1e4}[m[2]]||1):null;};
function validate(input={}){
 const keyword=str(input.keyword,101),kind=input.kind||'notes',sort=input.sort||'综合',limit=input.limit??10;
 if(!keyword||keyword.length>100)throw new Error('TikHub 搜索关键词须为 1–100 字');
 if(!['notes','users'].includes(kind))throw new Error('TikHub 仅支持笔记或对标账号搜索');
 if(!Object.hasOwn(SORT,sort))throw new Error('不支持的 TikHub 排序方式');
 if(!Number.isInteger(limit)||limit<1||limit>20)throw new Error('TikHub 搜索数量须为 1–20');
 return {keyword,kind,sort,limit};
}
function rows(data,kind){
 const root=data?.data??data;
 for(const value of [root?.items,root?.notes,root?.users,root?.user_list,root?.feeds,root?.result,root?.list,root?.data?.items,root?.data?.notes,root?.data?.users,root?.data?.user_list,root?.data?.feeds,root?.data?.result,root?.data?.list,root?.data])if(Array.isArray(value))return value;
 if(Array.isArray(root))return root;
 throw new Error(`TikHub ${kind==='users'?'用户':'笔记'}搜索响应格式无法识别，请检查接口版本`);
}
function normalizeNote(item){
 const card=item.note_card||item.noteCard||item.note||item,info=card.interact_info||card.interactInfo||card.interaction_info||{},user=card.user||item.user||{};
 const id=str(item.id||card.note_id||card.noteId||card.id,150);
 return {noteId:id,title:str(card.display_title||card.displayTitle||card.title,300),author:str(user.nickname||user.nick_name||user.name,100),userId:str(user.user_id||user.userId||user.id,150),likes:count(info.liked_count??info.likedCount??card.liked_count??card.likes),collects:count(info.collected_count??info.collectedCount??card.collected_count??card.collects),comments:count(info.comment_count??info.commentCount??card.comment_count??card.comments),publishedAt:str(card.create_time||card.createTime||card.publish_time,80),url:id?`https://www.xiaohongshu.com/explore/${encodeURIComponent(id)}`:''};
}
function normalizeUser(item){const user=item.user_info||item.userInfo||item.user||item;return {userId:str(user.user_id??user.userId??user.id,150),nickname:str(user.nickname??user.nick_name??user.name,100),description:str(user.desc??user.description??user.signature,500),followers:count(user.fans??user.follower_count??user.fans_count??user.fansCount??user.followerCount),notes:count(user.note_count??user.notes_count??user.noteCount)};}
function normalizeToken(token){return String(token??'').trim().replace(/^Bearer\s+/i,'').trim();}
async function call(token,url,fetcher=fetch,options={}){
 token=normalizeToken(token);
 if(!token)throw new Error('请先在服务设置中保存 TikHub API Token');
 if(/\s/.test(token))throw new Error('TikHub API Key 含有空格或换行，请重新复制完整密钥');
 let response;
 try{response=await fetcher(url,{method:options.body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,Accept:'application/json',...(options.body?{'Content-Type':'application/json'}:{})},...(options.body?{body:JSON.stringify(options.body)}:{}),signal:AbortSignal.timeout(25000)});}
 catch(error){throw new Error(error.name==='TimeoutError'?'TikHub 请求超时，请检查服务器到 api.tikhub.io 的网络连接':'无法连接 TikHub，请检查服务器网络连接');}
 let body;try{body=await response.json();}catch{}
 if(!response.ok||Number(body?.code)!==200){
  const status=response.ok?Number(body?.code):response.status;
  const hint={401:'API Key 无效、已过期或未启用，请检查 TikHub 控制台',402:'TikHub 账户额度不足，请检查余额',403:'访问被拒绝，请检查 API Key 接口权限、邮箱是否验证以及账户是否启用',429:'请求过于频繁，请稍后重试'}[status]||'请稍后重试或联系 TikHub 支持';
  const detail=body?.detail??body?.message_zh??body?.message??body?.error?.message;
  const raw=typeof detail==='string'?detail:typeof detail?.message==='string'?detail.message:'';
  const safe=raw.split(token).join('[密钥已隐藏]').replace(/Bearer\s+\S+/gi,'Bearer [密钥已隐藏]').slice(0,350);
  throw new Error(`TikHub 请求失败（HTTP ${response.status}${body?.code!=null?`，代码 ${str(body.code,30)}`:''}）：${hint}${safe?`。服务返回：${safe}`:''}`);
 }
 return body;
}
async function verify(token,fetcher=fetch){
 const body=await call(token,new URL('https://api.tikhub.io/api/v1/tikhub/user/get_user_info'),fetcher);
 const user=body.user_data??body.data?.user_data;
 if(!user||typeof user!=='object')throw new Error('TikHub 账户验证响应格式无法识别');
 if(user.email_verified===false)throw new Error('TikHub 邮箱尚未验证，请在 TikHub 控制台完成邮箱验证');
 if(user.account_disabled===true||user.is_active===false)throw new Error('TikHub 账户未启用或已禁用，请联系 TikHub 支持');
 return {verified:true};
}
async function request(token,kind,params,fetcher=fetch){
 const endpoint=kind==='users'?'search_users':'search_notes',url=new URL(endpoint,BASE);
 for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
 return call(token,url,fetcher);
}
async function search(token,input,fetcher=fetch){
 const a=validate(input),params={keyword:a.keyword,page:1};
 if(a.kind==='notes')Object.assign(params,{sort_type:SORT[a.sort],note_type:'普通笔记',time_filter:'不限'});
 const body=await request(token,a.kind,params,fetcher),items=rows(body.data,a.kind).slice(0,a.limit).map(a.kind==='notes'?normalizeNote:normalizeUser);
 return {source:'TikHub · 小红书 App V2',sourceUrl:`${BASE}${a.kind==='users'?'search_users':'search_notes'}`,collectedAt:new Date().toISOString(),keyword:a.keyword,searchKind:a.kind,sort:a.kind==='notes'?a.sort:null,requestedCount:a.limit,returnedCount:items.length,requestId:str(body.request_id,100),limitation:'仅代表本次关键词搜索返回的公开样本；排序由上游执行，非全站热榜。缺失指标不按零计算。',items};
}
const TIKHUB_TOOLS=['tikhub_search','tikhub_blogger','tikhub_user','tikhub_hot','tikhub_note'];
const BLOGGER_SORT={'粉丝最多':'fansCount','图文互动最多':'pictureInterMidNum','图文千赞比例最高':'pictureThousandLikePercent30','综合':'comprehensiverank'};
const HOT_SORT={'最热':'premium_imp_num','最多点赞':'premium_like_num','最多收藏':'premium_fav_num','最多评论':'premium_cmt_num'};
function requiredText(value,label,max=100){if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw new Error(`${label}须为 1–${max} 字`);return value.trim();}
function limited(value,defaultValue,max=20){const n=value??defaultValue;if(!Number.isInteger(n)||n<1||n>max)throw new Error(`返回数量须为 1–${max}`);return n;}
function identifier(value,label){const id=requiredText(value,label,100);if(!/^[\w-]+$/.test(id))throw new Error(`${label}格式无效，请使用工具返回的真实 ID`);return id;}
function validateTool(name,input={}){
 if(name==='tikhub_search')return validate(input);
 if(name==='tikhub_blogger'){
  const keyword=requiredText(input.keyword,'对标领域关键词'),sort=input.sort??'粉丝最多',limit=limited(input.limit,10);
  if(!BLOGGER_SORT[sort])throw new Error('不支持的博主排序');
  return {keyword,sort,limit};
 }
 if(name==='tikhub_hot'){
  const sort=input.sort??'最多点赞',days=input.days??7,limit=limited(input.limit,10,20);
  if(!HOT_SORT[sort]||![3,7,14,30].includes(days))throw new Error('热门榜仅支持近 3、7、14、30 天及指定排序');
  const keyword=input.keyword===undefined?'':String(input.keyword).trim();
  if(keyword.length>100)throw new Error('热门榜关键词不能超过 100 字');
  return {keyword,sort,days,limit};
 }
 if(name==='tikhub_user')return {userId:identifier(input.userId,'用户 ID')};
 if(name==='tikhub_note')return {noteId:identifier(input.noteId,'笔记 ID')};
 throw new Error('未知 TikHub 工具');
}
function businessData(body){
 const envelope=body?.data;
 if(envelope?.success===false||envelope?.code&&Number(envelope.code)!==200)throw new Error(`TikHub 上游业务未成功：${str(envelope.msg||envelope.message||envelope.code,160)}`);
 return envelope?.data??envelope;
}
function listFrom(data,names){
 if(Array.isArray(data))return data;
 for(const root of [data,data?.data,data?.result])for(const key of names)if(Array.isArray(root?.[key]))return root[key];
 return null;
}
function normalizeBlogger(item){
 const user=item.bloggerInfo??item.blogger_info??item.blogger??item.userInfo??item.user??item;
 return {userId:str(user.userId??user.user_id??item.userId??item.user_id,100),nickname:str(user.nickName??user.nickname??user.name??item.nickName??item.nickname,100),followers:count(user.fansNum??user.fansCount??user.fans_count??user.followerCount??user.fans??item.fansNum??item.fansCount),pictureInteractionMedian:count(item.pictureInterMidNum??user.pictureInterMidNum),pictureThousandLikePercent:count(item.pictureThousandLikePercent30??user.pictureThousandLikePercent30)};
}
function normalizeHot(item){
 const note=item.noteInfo??item.note_info??item;
 return {noteId:str(note.noteId??note.note_id??note.id,100),title:str(note.title,300),url:str(note.noteLink??note.note_link,500),author:str(item.bloggerInfo?.nickName??item.bloggerInfo?.nickname??note.nickname,100),userId:str(item.bloggerInfo?.userId??note.userId,100),likes:count(note.likeNum),collects:count(note.favNum),comments:count(note.cmtNum),reads:count(note.readNum),publishedAt:str(note.notePublishTime,80)};
}
async function runTool(token,name,input,fetcher=fetch){
 const a=validateTool(name,input),collectedAt=new Date().toISOString();
 if(name==='tikhub_search')return search(token,a,fetcher);
 let url,options={};
 if(name==='tikhub_blogger'){
  url=new URL('https://api.tikhub.io/api/v1/xiaohongshu/pgy/get_blogger_list');
  options.body={page_num:1,page_size:a.limit,keyword:a.keyword,search_type:1,column:BLOGGER_SORT[a.sort],sort:'desc',note:{note_type:1}};
 }else if(name==='tikhub_hot'){
  url=new URL('https://api.tikhub.io/api/v1/xiaohongshu/pgy/get_content_square');
  options.body={biz_type:1,page_num:1,page_size:a.limit,search_word:a.keyword,order_by:HOT_SORT[a.sort],date_range:a.days,note_type:1};
 }else{
  url=new URL(name==='tikhub_user'?'get_user_info':'get_image_note_detail',BASE);
  url.searchParams.set(name==='tikhub_user'?'user_id':'note_id',name==='tikhub_user'?a.userId:a.noteId);
 }
 const body=await call(token,url,fetcher,options),data=businessData(body);
 if(data==null||typeof data!=='object')throw new Error('TikHub 返回空数据或上游服务异常；本次请求可能已计费，请勿自动重试');
 const common={source:'TikHub · 小红书',sourceUrl:url.origin+url.pathname,collectedAt,requestId:str(body.request_id,100)};
 if(name==='tikhub_blogger'||name==='tikhub_hot'){
  const list=listFrom(data,name==='tikhub_blogger'?['kols','bloggerList','blogger_list','bloggers','bloggerInfoList','userList','list','items','records']:['noteList','note_list','list','items']);
  if(!list)throw new Error('TikHub 列表响应格式无法识别；本次请求可能已计费，请勿自动重试');
  const items=list.slice(0,a.limit).map(name==='tikhub_blogger'?normalizeBlogger:normalizeHot);
  return {...common,keyword:a.keyword,sort:a.sort,requestedCount:a.limit,returnedCount:items.length,scope:name==='tikhub_hot'?`蒲公英热门榜 · 近 ${a.days} 天 · 图文`:'蒲公英博主广场 · 按笔记关键词找博主 · 图文为主',limitation:name==='tikhub_blogger'?'仅为本次筛选返回的博主样本。图文互动中位数及千赞比例不等于账号累计获赞；缺失字段不按零计算。':'仅为本次榜单范围的图文笔记，阅读、点赞与账号累计指标不可混用。',items};
 }
 const item=data.userInfo??data.user_info??data.noteInfo??data.note_info??data.user??data.note??data;
 if(typeof item!=='object'||!Object.keys(item).length||item.success===false||item.code&&Number(item.code)!==200)throw new Error('TikHub 详情返回上游服务异常；请核对 ID，本次请求可能已计费');
 if(name==='tikhub_user'){
  const profile=normalizeUser(item);
  return {...common,userId:a.userId,profile,limitation:'粉丝数等仅取本次公开主页可见字段；未返回账号累计获赞时不推断。'};
 }
 const note=normalizeNote(item);
 return {...common,noteId:a.noteId,note:{...note,description:str(item.desc??item.description??item.content,4000),type:str(item.type,40),imageCount:Array.isArray(item.image_list??item.images)?(item.image_list??item.images).length:null},limitation:'仅为指定图文笔记的公开详情；缺失指标不按零计算。'};
}
module.exports={validate,search,request,verify,normalizeToken,validateTool,runTool,TIKHUB_TOOLS};
