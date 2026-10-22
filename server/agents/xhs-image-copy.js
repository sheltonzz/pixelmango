const {createHash}=require('node:crypto');
const length=s=>[...s].length;
function prepare(task){
 if(task.productionType!=='images'||task.creationMode==='photos'||!task.note)return null;
 const pages=task.note.pages||[],key=createHash('sha256').update(JSON.stringify(pages)).digest('hex');
 if(task.imageOnlyCopy?.key===key)return null;
 const previous=task.imageOnlyCopy;
 const intro=previous&&task.note.body===previous.output?previous.originalBody:task.note.body;
 // Existing supplied copy is already complete; do not append it a second time.
 const complete=task.creationMode==='draft'&&task.sourceNote?.body;
 const parts=complete?[complete]:[intro,...pages.map(p=>[p.heading,p.body].filter(Boolean).join('\n'))];
 const body=[...new Set(parts.map(s=>String(s||'').trim()).filter(Boolean))].join('\n\n');
 const tags=(task.note.tags||[]).map(t=>'#'+t.replace(/^#+/, '')).join(' ');
 return {key,originalBody:intro,body,pages:structuredClone(pages),limit:Math.max(1,1000-length(tags)-2)};
}
async function arrange(task,compress){
 const source=prepare(task);if(!source)return false;
 const body=length(source.body)<=source.limit?source.body:await compress(source);
 if(typeof body!=='string'||!body.trim()||length(body)>source.limit)throw new Error('完整介绍整理后仍过长，请重试整理文案；原文已保留');
 task.imageOnlyCopy={...source,output:body,compressed:body!==source.body};task.note.body=body;
 task.copyConfirmed=JSON.stringify(task.note);delete task.review;
 return true;
}
module.exports={prepare,arrange};
