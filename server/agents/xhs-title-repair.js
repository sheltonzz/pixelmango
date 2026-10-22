const roles=new Set(['xhs_note','xhs_revision','xhs_photo_note','xhs_draft_summary']);
async function repairTitle({role,content,input,parseResult,request,progress}){
 if(!roles.has(role))return null;
 let raw;try{raw=JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{return null;}
 if(typeof raw.title!=='string'||[...raw.title.trim()].length<=20)return null;
 // Validate every other field before spending a call on the title alone.
 let note;try{note=parseResult(role,JSON.stringify({...raw,title:'标题待修改'}),input);}catch{return null;}
 note.title=raw.title.trim();
 progress('标题超过20字，正在单独生成短标题候选；正文和分页保持不变');
 try{
  const result=await request({originalTitle:note.title,body:note.body,pages:note.pages?.map(p=>({heading:p.heading,body:p.body})),instruction:'只缩短发布标题，保留核心主题与事实，不新增承诺或数据。按推荐顺序返回3个候选，目标14–18个字符，中文、英文字母、数字、标点、空格均计1个字符。只输出JSON {"titles":["候选1","候选2","候选3"]}。不得返回正文或分页。'});
  const data=JSON.parse(result.replace(/^```(?:json)?\s*|\s*```$/g,''));
  const title=Array.isArray(data.titles)&&data.titles.find(t=>typeof t==='string'&&t.trim()&&[...t.trim()].length<=20);
  if(title){note.title=title.trim();return note;}
 }catch(error){if(error.name==='AbortError')throw error;}
 progress('未得到合格短标题，已保留完整文案，请在审核修改中调整标题');
 return {...note,titleRepairNeeded:true};
}
module.exports={repairTitle};
