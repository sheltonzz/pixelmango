async function clarifyTask(task,{step,tools,save,event}){
  const round=task.intakeRound||0;
  const result=await step(task,`intake_${round}`,'chief',round?'整理补充信息并更新创作简报':'确认创作意图并检查关键信息',1,()=>tools.text('intake',{request:task.brief,knowledgeIds:task.knowledgeIds,audience:task.audience,brandPreferences:task.brand,conversation:task.intakeConversation||[],previousBrief:task.intake?.brief||'',previousDecision:task.intake?{nextAction:task.intake.nextAction,objective:task.intake.objective}:null,networkAllowed:task.useSearch}));
  task.intake=result;
  task.status=(result.nextAction==='clarify'||result.questions.length)&&round<6?'awaiting_details':'awaiting_brief';
  if(result.reason)event(task,'chief',`我理解你要的是：${result.objective}。下一步：${{clarify:'确认关键信息',research:result.needsTopicChoice?'研究并提供选题':'补充研究后直接写作',write:'直接写作'}[result.nextAction]||'确认简报'}。${result.reason}`);
  save(task);
  event(task,'chief',task.status==='awaiting_details'?'我需要先确认以下信息，避免把你的实际文案写成方法教程。':result.needsTopicChoice?'请确认研究范围，选定方向后我会据此拟定写作简报。':'创作简报已整理，请确认或修改后再开始写作。');
}
module.exports={clarifyTask};
