const renderer=require('../../public/templates/xiaohongshu/renderer');
const {paginate}=require('../../public/templates/xiaohongshu/reflow');
// Conservative font widths reserve room for client fonts; browser rendering remains the final check.
function context(){return {font:'',measureText(value){const size=Number(this.font.match(/(\d+)px/)?.[1]||36);return {width:Array.from(value).reduce((sum,ch)=>sum+(ch.codePointAt(0)>0xffff?2.1:1.12)*size,0)};},save(){},restore(){},fillRect(){},fillText(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}};}
function fits(task,page,design){return renderer.render(context(),{page,fontSize:design.fontSize,layout:design.layout||'balanced',density:design.density,placement:design.placement,mode:task.mode,productionType:task.productionType,style:task.templateStyle||'notion',palette:task.palette||'default',imageTextMode:task.imageTextMode,version:2}).ok;}
function calculate(task){
 const pages=[],designs=[],sources=[],changed=new Set(),retitle=[];
 for(const [i,page] of task.note.pages.entries()){
  const design=task.design.pages[i];if(fits(task,page,design)){pages.push({...page});designs.push({...design});sources.push(i);continue;}
  const dense={...design,layout:'dense',density:'dense',placement:design.placement||'top'};changed.add(i);
  if(fits(task,page,dense)){pages.push({...page});designs.push(dense);sources.push(i);continue;}
  const parts=paginate(page.body,body=>fits(task,{heading:'标题'.repeat(15),body},dense),{allowSentences:['text','mixed'].includes(task.productionType)});
  for(const body of parts){retitle.push(pages.length);pages.push({heading:page.heading,body});designs.push({...dense});sources.push(i);}
 }
 if(pages.length>9)throw Object.assign(new Error('内容较多，请选择精简文字、改为仅文字，或自行修改后继续。原文已保留。'),{code:'XHS_PAGE_CAPACITY',requiredPages:pages.length});
 if(pages.map(p=>p.body).join('')!==task.note.pages.map(p=>p.body).join(''))throw new Error('分页整理未完成，原文已保留。');
 return {pages,designs,sources,changed:[...changed],retitle};
}
function prepare(task){
 const clean=structuredClone(task);clean.note.pages=clean.note.pages.map(p=>({...p,body:require('./xhs-copy-format').clean(p.body)}));
 try{const result=calculate(clean);result.changed=[...new Set([...result.changed,...clean.note.pages.flatMap((p,i)=>p.body!==task.note.pages[i].body?[i]:[])])];return result;}catch(error){if(error.code==='XHS_PAGE_CAPACITY'||/这一段内容较长/.test(error.message))error.code='XHS_PAGE_CAPACITY';throw error;}
}
module.exports={prepare,fits};
