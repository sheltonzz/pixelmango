(function(){
  const people={chief:'总编',research:'选题研究员',writer:'内容作者',reviewer:'审稿编辑',visual:'视觉设计师',publisher:'排版发布专员'};
  const state=(status,owner,title,detail,target='',action='前往处理')=>({status,owner,title,detail,target,action});
  function describe(platform,t,options={}){
    const xhs=platform==='xhs',events=xhs?(t.events||[]):Object.values(t.steps||{}),active=events.findLast(e=>e.status==='running');
    const owner=xhs?(active?.label?.split(' · ')[0]||'专家团队'):(people[active?.expert]||'专家团队');
    if(options.publishState)return state(options.publishState.status==='running'?'发布中':'待处理','审核发布专员',options.publishState.label,options.publishState.detail||'正在处理发布，请等待结果。','[data-xhs-review]','查看发布进度');
    if(t.status==='running'||t.status==='publishing'||t.status==='stopping')return state(t.status==='stopping'?'暂停中':t.status==='publishing'?'发布中':'制作中',t.status==='publishing'?'排版发布专员':owner,active?.label||'团队正在处理任务',t.status==='stopping'?'当前步骤结束后暂停。':'团队会继续执行，需要你确认时会在这里提醒。',xhs?'.xhs-events':'#task-timeline','查看执行进度');
    if(xhs&&(t.status==='awaiting_capacity'||t.status==='failed'&&(/超过9页|这一段内容较长/.test(t.error||'')||t.events?.at(-1)?.label==='笔记文案师 · 精简入图文字')))return state('待调整分页','配图专家','文字需要重新安排分页','保留全文重新整理，或选择精简文字、仅文字、自行修改后继续。','[data-xhs-capacity]','调整分页');
    if(t.status==='failed')return state('待处理',owner,'任务已暂停，需要处理',t.error||'查看失败原因后继续当前任务。',xhs?(t.errorCode==='XHS_CONNECTION_REQUIRED'?'.xhs-connection-required':'[data-xhs-retry]'):'#task-controls',xhs&&t.errorCode==='XHS_CONNECTION_REQUIRED'?'连接账号并重试':'处理并继续');
    if(!xhs){
      const choices={awaiting_details:['待补充','总编','补充创作信息'],awaiting_brief:['待确认','总编',t.intake?.needsTopicChoice&&t.phase!=='topic_brief'?'确认选题研究需求':'确认创作简报'],awaiting_topic:['待确认','总编','选择创作方向'],awaiting_cover:['待确认','视觉设计师','选择封面来源'],awaiting_review:['待确认','排版发布专员','确认成稿并提交草稿'],needs_revision:['待修改','审稿编辑','补充修改意见'],publish_unknown:['待核实','排版发布专员','核实公众号草稿']};
      if(choices[t.status]){const [s,o,title]=choices[t.status];return state(s,o,title,'等待你的确认，完成后团队继续下一步。','[data-decision-card]','前往确认');}
      if(t.status==='published')return state('已完成','排版发布专员','公众号草稿已创建','可前往公众号后台查看草稿并安排正式发布。','[data-decision-card]','查看交付结果');
      return state(t.status==='paused'?'已暂停':'待开始','总编',t.status==='paused'?'任务已暂停':'准备开始创作','确认预算后，团队继续执行。','#task-controls','继续任务');
    }
    const choices={awaiting_materials:['待选择','IP 孵化教练','选择已有文案和图片','#xhs-materials'],awaiting_visual_pages:['待确认','配图专家','确认视觉分页建议','#xhs-visual-pages-confirmation'],awaiting_brief:['待确认','IP 孵化教练','确认创作简报','#xhs-brief-confirmation'],awaiting_copy:['待确认','笔记文案师','确认笔记与逐页文案','#xhs-copy-confirmation'],awaiting_input:['待补充','IP 孵化教练','补充创作信息','#xhs-brief-answer'],awaiting_topic:['待确认','IP 孵化教练','选择创作方向','.xhs-topic-decision'],awaiting_image_text:['待确认','配图专家','选择仅文字、仅图片或文字配图','#xhs-image-text-choice'],awaiting_pagination:['待确认','笔记文案师','确认分页调整','#xhs-pagination'],awaiting_revision:['待修改','审核发布专员','处理审核建议','[data-xhs-review]']};
    if(choices[t.status]){const [s,o,title,target]=choices[t.status];return state(s,t.creationMode==='photos'&&t.status==='awaiting_input'?'笔记文案师':o,title,'等待你的选择，确认后团队继续下一步。',target,'前往确认');}
    if(t.publishAttempt?.status==='unknown')return state('待核实','审核发布专员','核实小红书发布结果','请先检查是否已发布，避免重复提交。','[data-xhs-review]','查看发布结果');
    if(t.published)return state('已完成','审核发布专员','笔记已发布到小红书','本次创作已完成，可以查看和下载交付内容。','#xhs-delivery','查看成品');
    if(t.review&&!t.review.approved)return state('待修改','审核发布专员','处理审核建议','选择按建议修改或自行修改，之后交回审核。','[data-xhs-review]','查看审核意见');
    if(options.dirty&&t.creationMode==='photos')return state('待确认','笔记文案师','保存文案和图片顺序','保存后请重新审核，再确认发布。','#xhs-original-plan','前往保存');
    if(options.dirty)return state('待确认','配图专家','保存本次修改','保存后将按最新内容更新审核与制作状态。','[data-xhs-plan-buttons]','查看并保存');
    if(!t.confirmedPlan)return state('待确认','配图专家','确认分页、提示词和制作方式','检查每页内容与配图方案，确认后开始制作。','#xhs-team-decisions','前往确认方案');
    const total=t.note?.pages?.length||0,complete=['ai','ai-full'].includes(t.mode)?(t.note?.pages||[]).filter((_,i)=>t.images?.[i]).length:total;
    if(complete<total)return state('待制作','配图专家','完成剩余图片',`已完成 ${complete} / ${total} 页，可以批量制作或逐页生成。`,'[data-xhs-plan-buttons]','前往制作图片');
    if(!t.review?.approved||t.review.kind!=='final')return state('待审核','审核发布专员','提交文字审核','审核发布文案与逐页文字，不上传图片；通过后由你最终确认发布。','[data-xhs-review]','前往审核');
    return state('可发布','审核发布专员','审核通过，可以发布',`共 ${total} 页已准备完成。可重新审核，或点击发布并在弹窗中最终确认。`,'[data-xhs-review]','前往发布');
  }
  function render(host,info,esc){
    host.className='task-next-step';host.hidden=false;
    const html=`<div class="task-next-copy"><div class="task-next-meta"><span class="status-pill">${esc(info.status)}</span><span>当前负责：${esc(info.owner)}</span></div><strong>${esc(info.title)}</strong><p>${esc(info.detail)}</p></div>${info.target?`<button type="button" class="primary" data-task-next-target="${esc(info.target)}">${esc(info.action)} ↓</button>`:''}`;
    if(host.innerHTML!==html)host.innerHTML=html;
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-task-next-target]');if(!button)return;
    const view=button.closest('.view'),target=view?.querySelector(button.dataset.taskNextTarget);if(!target)return;
    for(let el=target;el&&el!==view;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;
    target.scrollIntoView({behavior:'smooth',block:'center'});
    const field=target.matches('button,input,textarea,a,select')?target:[...target.querySelectorAll('button:not([disabled]),textarea,input,select,a')].find(el=>el.getClientRects().length);
    if(field)field.focus({preventScroll:true});else{target.tabIndex=-1;target.focus({preventScroll:true});}
  });
  function expertState(task, events, name, next){
    if(!task)return '就绪';
    if(events.some(e=>e.status==='running'))return '执行中';
    if(next?.owner===name && ['待确认','待补充','待选题'].includes(next.status))return '等待你的确认';
    if(next?.owner===name && ['待审核','待修改','待制作','可发布','待核实','发布中'].includes(next.status))return next.status;
    const last=events.at(-1);
    if(last?.status==='failed')return '执行失败';
    return last?.status==='done'?'已交付':'等待中';
  }
  window.agentTaskStatus={describe,render,expertState};
})();
