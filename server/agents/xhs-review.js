const {createHash}=require('node:crypto');
function reviewFingerprint(task,textOnly=task.review?.scope==='发布文案与逐页文字'){return createHash('sha256').update(JSON.stringify([task.note,task.design,task.profileMarkdown||task.profile,task.creationBrief?.request||task.selectedBrief||task.brief||'',task.creationBrief?.pageCount||null,textOnly?null:task.publishPages||{}])).digest('hex');}
function currentReview(task){return Boolean(task.review&&task.review.fingerprint===reviewFingerprint(task));}
function reviewIssues(note,brief){
 const issues=[];
 if(!note.title?.trim())issues.push('笔记标题不能为空。');
 if(!note.body?.trim())issues.push('笔记正文不能为空。');
 if([...(note.title||'')].length>20)issues.push('标题超过20字，请缩短后发布。');
 if([...(note.body||'')].length>1000)issues.push('正文超过1000字，请精简后发布。');
 if(!Array.isArray(note.pages)||!note.pages.length||note.pages.length>9)issues.push('图文页数须为1至9页。');
 if(brief?.pageCount&&note.pages?.length!==brief.pageCount)issues.push(`用户要求${brief.pageCount}页，当前为${note.pages?.length||0}页，请补齐或按要求调整。`);
 for(const [i,page] of (note.pages||[]).entries()){
  if(!page.heading?.trim())issues.push(`第${i+1}页缺少标题。`);
  if(brief?.imageTextMode!=='none'&&!page.body?.trim())issues.push(`第${i+1}页缺少正文。`);
 }
 return issues;
}
function publicationMetrics(note){return {titleLength:[...(note?.title||'')].length,bodyLength:[...(note?.body||'')].length,titleLimit:20,bodyLimit:1000,pageTextIncluded:false};}
function normalizeReview(task){
 const review=task.review;if(!review||review.kind!=='final'||!currentReview(task))return task;
 const metrics=publicationMetrics(task.note),removed=[];
 review.blockingIssues=(review.blockingIssues||[]).filter(issue=>{
  // Only discard standalone length claims, never mixed factual findings.
  const match=String(issue).match(/^(?:发布)?(标题|正文)(?:总字数|字数)?(?:已)?(?:超出|超过|超限)[^。；\n]*(?:。)?$/);
  const pure=match&&!/事实|缺失|错误|依据|数据|遗漏|矛盾/.test(issue);
  if(pure&&metrics[match[1]==='标题'?'titleLength':'bodyLength']<=metrics[match[1]==='标题'?'titleLimit':'bodyLimit']){removed.push(issue);return false;}return true;
 });
 review.publicationMetrics=metrics;
 if(removed.length){review.correctedLengthIssues=[...new Set([...(review.correctedLengthIssues||[]),...removed])];review.programChecks=reviewIssues(task.note,task.creationBrief);review.blockingIssues=[...new Set([...review.blockingIssues,...review.programChecks])];review.approved=!review.blockingIssues.length&&!review.verificationNeeded;review.summary=review.approved?'文字审核通过，发布字数符合要求。':'仍有内容需要确认，发布字数符合要求，请查看下方具体意见。';}
 return task;
}
module.exports={reviewFingerprint,currentReview,reviewIssues,publicationMetrics,normalizeReview};
