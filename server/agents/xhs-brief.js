// Preserve user instructions separately from the expert's proposed page content.
function syncBrief(task){
 const previous=task.creationBrief||{};
 const changes=[...new Set([...(previous.changes||[]),...(task.briefAdjustments||[])])];
 if(task.revision?.feedback&&changes.at(-1)!==task.revision.feedback)changes.push(task.revision.feedback);
 const request=[task.coachBrief?.brief||task.selectedBrief||task.brief,...changes].filter(Boolean).join('\n');
 const counts=[...[task.selectedBrief||task.brief,...changes].filter(Boolean).join('\n').matchAll(/(?:共|总共|一共|制作|生成|做|需要|改为|改成)\s*([1-9一二三四五六七八九])\s*(?:张(?:图|图片)?|页)/g)];
 const value=counts.at(-1)?.[1];
 const pageCount=task.creationMode==='poster'?1:value?Number(value)||'一二三四五六七八九'.indexOf(value)+1:null;
 task.creationBrief={version:1,request,changes,audience:task.profile?.audience||task.intake?.guidance||'',pageCount,imageTextMode:task.imageTextMode||null,productionType:task.productionType||null,materialSource:task.materialSource||null,source:task.materialSource==='both'?'已有图文':task.creationMode==='draft'?'已有文案':task.creationMode==='photos'?'已有图片':'从零创作',pageTopics:(task.note?.pages||[]).map(p=>p.heading)};
 return task.creationBrief;
}
module.exports={syncBrief};
