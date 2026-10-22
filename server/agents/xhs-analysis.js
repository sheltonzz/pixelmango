const TITLES={xhs_me:'我的小红书主页数据分析',xhs_search:'小红书对标内容数据分析',xhs_profile:'小红书对标账号主页分析',xhs_feed:'小红书笔记数据分析'};
const SOURCES={xhs_me:'当前用户已登录账号的公开主页',xhs_search:'小红书关键词搜索结果',xhs_profile:'指定对标账号的公开主页',xhs_feed:'指定公开笔记详情'};
const METRIC=/(fans|followers?|following|follow_count|liked|likes?|liked_count|collected|collects?|comments?|notes?|note_count|粉丝|关注|获赞|点赞|收藏|评论|笔记)/i;
const IGNORE=/(^|_)(id|time|timestamp|token|code|status)($|_)/i;
const LABELS={fans:'粉丝',followers:'粉丝',following:'关注',follow:'关注',liked:'获赞',likes:'点赞',collected:'收藏',collects:'收藏',collect:'收藏',comments:'评论',comment:'评论',notes:'笔记',note:'笔记'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function number(value){
  if(typeof value==='number'&&Number.isFinite(value))return value;
  if(typeof value!=='string')return null;
  const match=value.replace(/,/g,'').trim().match(/^(-?\d+(?:\.\d+)?)\s*([万亿]?)$/);
  if(!match)return null;
  return Number(match[1])*(match[2]==='亿'?1e8:match[2]==='万'?1e4:1);
}
function label(path){const key=path.at(-1)||'';const known=Object.entries(LABELS).find(([name])=>key.toLowerCase().includes(name));return known?known[1]:key.replace(/[_-]+/g,' ');}
function descriptor(value){if(!value||typeof value!=='object'||Array.isArray(value))return '';for(const key of ['nickname','nickName','name','title','displayTitle'])if(typeof value[key]==='string'&&value[key].trim())return value[key].trim().slice(0,24);return value.noteCard&&descriptor(value.noteCard);}
function feedRefs(value,out=[]){
  if(out.length>=12||!value)return out;
  if(Array.isArray(value)){for(const item of value)feedRefs(item,out);return out;}
  if(typeof value!=='object')return out;
  const id=value.feedId||value.feed_id||value.noteId||value.note_id||value.id;
  const token=value.xsecToken||value.xsec_token;
  if(id&&token&&!out.some(item=>item.feedId===String(id)))out.push({feedId:String(id),xsecToken:String(token),title:descriptor(value)||`笔记 ${out.length+1}`});
  for(const item of Object.values(value))if(item&&typeof item==='object')feedRefs(item,out);
  return out;
}
async function enrichAccountData(publisher,account){
  if(typeof publisher?.feed!=='function')return account;
  const refs=feedRefs(account).slice(0,10);if(!refs.length)return account;
  const settled=await Promise.allSettled(refs.map(ref=>publisher.feed(ref.feedId,ref.xsecToken)));
  const analyzedFeeds=settled.flatMap((result,index)=>result.status==='fulfilled'?[{title:refs[index].title,feedId:refs[index].feedId,data:result.value}]:[]);
  return analyzedFeeds.length?{...account,analyzedFeeds}:account;
}
function collect(value,path=[],out=[],scope=''){
  if(out.length>=24)return out;
  if(Array.isArray(value)){value.slice(0,12).forEach((item,index)=>collect(item,[...path,String(index+1)],out,descriptor(item)||scope));return out;}
  if(value&&typeof value==='object'){const current=descriptor(value)||scope;for(const [key,item] of Object.entries(value)){if(out.length>=24)break;const n=number(item);if(n!==null&&METRIC.test(key)&&!IGNORE.test(key)){const metric=label([...path,key]);out.push({label:current||metric,scope:current,metric,value:n,path:[...path,key].join(' / ')});}else if(item&&typeof item==='object')collect(item,[...path,key],out,current);}return out;}
  return out;
}
function bounded(value,depth=0){
  if(depth>5)return '[内容已折叠]';
  if(typeof value==='string')return value.slice(0,1200);
  if(Array.isArray(value))return value.slice(0,20).map(item=>bounded(item,depth+1));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).slice(0,50).map(([key,item])=>[key,bounded(item,depth+1)]));
  return value;
}
function dedupe(metrics){const seen=new Set();return metrics.filter(item=>{const key=item.scope+':'+item.metric+':'+item.value;if(seen.has(key))return false;seen.add(key);return true;}).slice(0,20);}
function format(value){return value>=1e8?(value/1e8).toFixed(1)+'亿':value>=1e4?(value/1e4).toFixed(1)+'万':new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(value);}
function chartHtml(kind,title,metrics){
  const grouped=new Map();for(const item of metrics){if(!grouped.has(item.metric))grouped.set(item.metric,[]);grouped.get(item.metric).push(item);}const groups=[...grouped.entries()].slice(0,6);
  const charts=groups.map(([metric,items])=>{const max=Math.max(...items.map(item=>Math.abs(item.value)),1),objects=[...new Set(items.map(item=>item.scope).filter(Boolean))],chartTitle=items.length>1?`${metric}对比`:`${objects[0]||'当前分析对象'} · ${metric}`;const rows=items.slice(0,10).map(item=>{const width=Math.max(2,Math.round(Math.abs(item.value)/max*100));return `<div class="row"><div class="name" title="${esc(item.scope||item.path)}">${esc(item.scope||'当前对象')}</div><div class="track" role="img" aria-label="${esc(`${item.scope||'当前对象'}${metric}${format(item.value)}`)}"><div class="bar" style="width:${width}%"></div></div><strong>${esc(format(item.value))}</strong></div>`;}).join('');return `<section><h2>${esc(chartTitle)}</h2><p class="scope">分析数据：${esc(metric)} · 分析对象：${esc(objects.join('、')||'当前对象')}</p>${rows}</section>`;}).join('');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>*{box-sizing:border-box}body{margin:0;padding:24px;background:#fff;color:#27231f;font:14px/1.5 system-ui,-apple-system,"Microsoft YaHei",sans-serif}.card{max-width:800px;margin:auto}header{border:1px solid #e8e2da;border-radius:18px;padding:22px;margin-bottom:14px}h1{font-size:22px;margin:0 0 7px}h2{font-size:16px;margin:0 0 4px}.note,.scope{color:#766f66;margin:0}.meta{margin-top:10px;font-size:12px;color:#8b8379}section{border:1px solid #e8e2da;border-radius:16px;padding:18px 20px;margin:12px 0}.scope{font-size:12px;margin-bottom:14px}.row{display:grid;grid-template-columns:140px minmax(120px,1fr) 76px;align-items:center;gap:12px;margin:12px 0}.name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.track{height:14px;background:#f3efe9;border-radius:999px;overflow:hidden}.bar{height:100%;border-radius:999px;background:#d04b40}strong{text-align:right;font-variant-numeric:tabular-nums}@media(max-width:520px){body{padding:12px}header,section{padding:16px}.row{grid-template-columns:92px 1fr 58px;gap:8px}}</style><main class="card"><header><h1>${esc(title)}</h1><p class="note">每张图仅使用本次工具读取到的真实公开数据。</p><p class="meta">数据来源：${esc(SOURCES[kind]||'小红书公开数据')} · 采集时间：${esc(new Date().toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}))}</p></header>${charts}</main></html>`;
}
function decorateXhsResult(kind,result){
  const data=bounded(result),metrics=dedupe(collect(result));
  if(!metrics.length)return {data,summary:'已读取真实公开数据；当前响应没有可安全识别的数值指标，因此未生成图表。'};
  const title=TITLES[kind]||'小红书数据概览';
  return {kind:'chart',title,html:chartHtml(kind,title,metrics),data,summary:{source:SOURCES[kind],metrics}};
}
module.exports={decorateXhsResult,enrichAccountData,feedRefs,collect,bounded};
