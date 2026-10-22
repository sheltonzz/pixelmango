const {cleanArticle}=require('./article');
const { reviewWithEvidence } = require('./review');
// Each revision keeps its original delivery as a stable base for retries/restarts.
async function reviseDelivery(task,{step,tools,context,event,save,checkStop}) {
  const request=task.revisionRequest,base=request.base,suffix=`r${task.revision}`;
  const plan=await step(task,`revision_plan_${suffix}`,'chief','判断修改范围并安排专家',1,()=>tools.text('revision_planner',{...context(task),feedback:request.feedback,article:base.article,layout:base.layout,coverSource:base.cover?.source}));
  if(!base.review?.approved)plan.articleScope='full';
  request.plan=plan;save(task);
  if(!request.announced){event(task,'chief',`修改分工：${plan.reason}；正文范围：${{none:'保留正文',title:'仅标题',sections:'指定章节',full:'整篇文章'}[plan.articleScope]}${plan.changeLayout?'；重新选择排版':'；沿用当前排版'}${plan.changeCover?'；重新确认封面来源':'；保留当前封面'}`);request.announced=true;save(task);}
  let article=structuredClone(base.article), review=base.review;
  if(plan.articleScope!=='none') {
    for(let round=0;round<=2;round++) {
      const feedback=request.feedback+(round?`\n审稿意见：${review.issues.join('\n')}`:'');
      const input={...context(task),article,previous:article,feedback,requestedIndexes:plan.sectionIndexes};
      const role={title:'title_editor',sections:'section_editor',full:'writer'}[plan.articleScope];
      const output=await step(task,`revision_write_${suffix}_${round}`,'writer',`${round?'按审稿意见修订':'执行局部修改'} · ${{title:'标题',sections:'指定章节',full:'正文'}[plan.articleScope]}`,1,()=>tools.text(role,input));
      if(plan.articleScope==='title')article={...article,title:output.title};
      else if(plan.articleScope==='sections') {
        // Enforce scope even if a provider or adapter returns unrelated sections.
        if(!Array.isArray(output.sections)||output.sections.length!==plan.sectionIndexes.length||new Set(output.sections.map(s=>s.index)).size!==output.sections.length||output.sections.some(s=>!plan.sectionIndexes.includes(s.index)))throw new Error('章节修改超出已批准范围，请重试');
        article={...article,sections:article.sections.map((section,index)=>{const replacement=output.sections.find(s=>s.index===index);return replacement?{heading:replacement.heading,paragraphs:replacement.paragraphs}:section;})};
      } else article=output;
      article=cleanArticle(article);
      review=await reviewWithEvidence(task,`revision_review_${suffix}_${round}`,'检查修改内容与全文一致性',{...context(task),article,feedback:request.feedback,scope:plan.articleScope},{step,tools,save});
      if(review.approved)break;
      if(round===2){
        task.artifacts.article=article;task.artifacts.review=review;
        task.artifacts.html=tools.format(article,task.artifacts.sources,base.layout?.styleId||'general:business');
        task.draftOutdated=Boolean(task.artifacts.draft);task.status='needs_revision';task.revisionRequest=null;
        event(task,'chief','修改后仍存在审稿问题，已停止自动返工，请补充要求。');return;
      }
    }
  }
  let layout=base.layout;
  if(plan.changeLayout||!layout) {
    const selected=await step(task,`revision_layout_${suffix}`,'publisher','按修改要求选择排版',1,()=>tools.text('publisher',{...context(task),article,feedback:request.feedback,layoutStyles:tools.catalog().layouts}));
    layout={...selected,name:tools.validateStyle('layouts',selected.styleId).name};
  }
  const html=plan.articleScope!=='none'||plan.changeLayout||!base.html
    ? await step(task,`revision_format_${suffix}`,'publisher','更新修改后的 HTML 排版',0,()=>tools.format(article,task.artifacts.sources,layout.styleId)) : base.html;
  checkStop(task);
  task.artifacts={...task.artifacts,article,review,html,layout};
  task.assetVersion=(task.assetVersion||0)+1;
  task.draftOutdated=Boolean(task.artifacts.draft);
  task.coverChangeRequested=Boolean(plan.changeCover||task.coverChangeRequested);
  task.coverFeedback=plan.changeCover?request.feedback:(task.coverFeedback||'');
  task.status=task.coverChangeRequested||!task.artifacts.cover?'awaiting_cover':'awaiting_review';
  task.revisionRequest=null;
  event(task,plan.changeCover?'visual':'chief',plan.changeCover?'封面修改要求已收到，请选择素材库图片或 AI 生成；新封面成功前保留旧图。':'修改已完成，未受影响的内容与封面已保留。');
}
module.exports={reviseDelivery};
