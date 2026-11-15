window.xhsCapacity={
 blocked(task){return task?.note?.pages && task?.design?.pages && (task?.status==='awaiting_capacity'||task?.status==='failed'&&(/超过9页|这一段内容较长/.test(task?.error||'')||task.events?.at(-1)?.label==='笔记文案师 · 精简入图文字'));},
 render(task,esc){
   const canRetry=!task.layoutHandoff?.attempts&&!/超过9页|内容较多|这一段内容较长/.test(task.error||'');
   return '<section class="xhs-team-card"><h3>入图文字放不下</h3><p>原文已保留。可以只把重点放进图片，发布正文保持不变。</p><div class="xhs-team-buttons"><button type="button" class="primary" data-xhs-capacity="shorten">精简入图文字 · 最高3积分</button>'+(canRetry?'<button type="button" class="secondary" data-xhs-capacity="retry">保留全文，重新分页 · 最高2积分</button>':'')+'<button type="button" class="secondary" data-xhs-capacity="text">改用纯文字卡片 · 最高1积分</button></div><details><summary>自行修改文案</summary><label>入图文字<textarea data-capacity-body maxlength="12000">'+esc(task.note.pages.map(p=>p.body).join('\n\n'))+'</textarea></label><button type="button" class="secondary" data-xhs-capacity="edit">保存文案并继续</button></details><p class="service-help">格式整理免费；文案师整理页标题1积分，配图专家更新提示词1积分，允许精简另需1积分。按实际调用计费，不自动生图。</p></section>';
},
 bind(xhs,{guard,getTask,adjustBudget,api,updated}){
 xhs.addEventListener('click',e=>{const button=e.target.closest('[data-xhs-capacity]');if(!button)return;void guard(async()=>{const task=getTask();const action=button.dataset.xhsCapacity,maxCost=action==='shorten'?3:action==='text'?1:2;if(!confirm('将交给笔记文案师整理文字分页，必要时由配图专家更新提示词。最高'+maxCost+'积分，按实际调用计费，不自动生图。是否继续？'))return;if(task.spent+maxCost>task.budget&&!await adjustBudget(maxCost))return;const result=await api('/xhs/tasks/'+task.id+'/capacity',{action,confirmed:true,confirmedCost:1,maxCost,body:document.querySelector('[data-capacity-body]')?.value});updated(result);});});
}
};
