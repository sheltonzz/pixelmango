async function reviewWithEvidence(task,key,label,input,{step,tools,save}) {
  const first=await step(task,key,'reviewer',label,1,()=>tools.text('reviewer',{...input,canSearch:Boolean(task.useSearch)}));
  const queries=(first.verificationQueries||[]).slice(0,3);
  if(!queries.length)return first;
  if(!task.useSearch)return {...first,approved:false,issues:[...first.issues,'本任务已关闭联网，待核实内容须补充依据或删除。']};
  for(let i=0;i<queries.length;i++){
    const found=await step(task,`review_search_${key}_${i}`,'reviewer',`补查事实依据 ${i+1}/${queries.length}：${queries[i]}`,1,()=>tools.search(queries[i]));
    const sources=task.artifacts.sources ||= [];
    for(const source of found)if(!sources.some(s=>s.url===source.url))sources.push({...source,number:sources.length+1,verifiedBy:'reviewer'});
    save(task);
  }
  const checked=await step(task,`evidence_${key}`,'reviewer','结合补查来源重新审核',1,()=>tools.text('reviewer',{...input,sources:task.artifacts.sources,previousReview:first,canSearch:false,verificationComplete:true}));
  if(checked.verificationQueries?.length)return {...checked,approved:false,issues:[...checked.issues,'本轮补查已结束，仍未核实的表述须删除或补充可靠依据。']};
  return checked;
}
module.exports={reviewWithEvidence};
