function scope(feedback,count){
 const s=String(feedback||'');
 const protects=/正文不(?:用)?改|不改(?:写|动)?正文|保留(?:全部|完整)?原文|只改.*标题|仅.*标题/.test(s);
 if(!protects&&/(改写|重写|精简|补充|扩写|润色|修改正文|调整正文|修改内容|删减|删除.*内容|修改后的标题、正文)/.test(s))return {kind:'body'};
 if(/分页|拆页|合并.*页|页数|分成.*页/.test(s))return {kind:'pagination'};
 if(/标题/.test(s)){
  const ids=[...s.matchAll(/第\s*(\d+)\s*页/g)].map(m=>Number(m[1])-1);
  if(ids.some(i=>i<0||i>=count))throw Error('指定的页码不存在，请检查后重试。');
  const publication=!ids.length&&!/每页|各页|逐页|页标题/.test(s);
  return {kind:'titles',publication,indices:publication?[]:ids.length?[...new Set(ids)]:Array.from({length:count},(_,i)=>i)};
 }
 return {kind:'unknown'};
}
module.exports={scope};
