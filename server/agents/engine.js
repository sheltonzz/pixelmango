const {clarifyTask}=require('./intake');
const {cleanArticle}=require('./article');
const { reviewWithEvidence } = require('./review');
const { recoveryFor } = require('./recovery');
const { reviseDelivery } = require('./revision');
const { randomUUID } = require('crypto');

const EXPERTS = [
  { id: 'chief', name: '总编', en: 'ORCHESTRATOR', mark: 'O', description: '理解目标 · 调度团队', color: 'mint' },
  { id: 'research', name: '选题研究员', en: 'RESEARCHER', mark: 'R', description: '检索来源 · 发现角度', color: 'blue' },
  { id: 'writer', name: '内容作者', en: 'WRITER', mark: 'W', description: '组织叙事 · 打磨表达', color: 'violet' },
  { id: 'reviewer', name: '审稿编辑', en: 'REVIEWER', mark: 'E', description: '核查依据 · 审阅质量', color: 'amber' },
  { id: 'visual', name: '视觉设计师', en: 'VISUAL DESIGNER', mark: 'V', description: '视觉策划 · 生成封面', color: 'pink' },
  { id: 'publisher', name: '排版发布专员', en: 'PUBLISHER', mark: 'P', description: '排版预览 · 交付草稿', color: 'cyan' }
];
const fail = (message, status = 409) => Object.assign(new Error(message), { status });
function toolFor(key,expert) {
  if(key.startsWith('review_search_'))return '联网搜索 · 审稿编辑';
  if(key==='search')return '联网搜索 · 选题研究员';
  if(key.startsWith('cover_'))return '生图 API · 封面生成';
  if(key.startsWith('material_'))return '微信公众号 · 素材校验';
  if(key.startsWith('layout_ai_'))return '文本模型 · 排版发布专员';
  if(key.startsWith('format_'))return '原站模板 · HTML 组件渲染';
  if(key.startsWith('upload_'))return '微信公众号 · 封面素材';
  if(key.startsWith('draft_'))return '微信公众号 · 创建草稿';
  return `文本模型 · ${EXPERTS.find(e=>e.id===expert)?.name || expert}`;
}

function createEngine({ store, billing, tools, memoryAdvisor, intakeRequired=true }) {
  const active = new Map();
  function event(task, expert, message, stepKey) {
    task.events.push({ id: randomUUID(), expert, message, stepKey, at: new Date().toISOString() });
    task.events = task.events.slice(-150);
    store.save(task);
  }
  // A saved result is authoritative on recovery; unfinished reservations are refunded.
  for (const task of store.all()) {
    for (const step of Object.values(task.steps)) {
      if (step.reservation) billing.settleCredits(step.reservation, step.status === 'done');
      if (step.status === 'running') step.status = 'interrupted';
    }
    if (['running', 'stopping', 'publishing'].includes(task.status)) {
      task.status = task.publishDispatched ? 'publish_unknown' : 'paused';
      task.error = task.publishDispatched ? '服务重启，微信草稿提交结果待核实。请先检查公众号草稿箱。' : '服务已重启，可从已保存的步骤继续。';
    }
    store.save(task);
  }
  function owned(id, userId) {
    const task = store.get(id, userId);
    if (!task || task.deletedAt) throw fail('任务不存在', 404);
    if(task.artifacts.article&&!['running','stopping','publishing'].includes(task.status)){
      const clean=cleanArticle(task.artifacts.article);
      const needsLineBreakRepair=task.artifacts.html&&clean.sections.some(s=>s.paragraphs.some(p=>/[\r\n]/.test(p)&&task.artifacts.html.includes(p.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])))));
      if((needsLineBreakRepair&&task.artifacts.layout?.renderMode!=='ai')||JSON.stringify(clean)!==JSON.stringify(task.artifacts.article)||/参考资料<\/p>|参考文献<\/p>/.test(task.artifacts.html||'')){
        task.artifacts.article=clean;
        task.assetVersion=(task.assetVersion||0)+1;
        if(task.artifacts.html)task.artifacts.html=tools.previewFormat&&/<img\b/i.test(task.artifacts.html)?tools.previewFormat(clean,task.artifacts.html,task.artifacts.layout?.styleId||'general:business'):tools.format(clean,[],task.artifacts.layout?.styleId||'general:business');
        if(task.artifacts.draft){task.draftOutdated=true;if(task.status==='published')task.status='awaiting_review';}
        store.save(task);
      }
    }
    return task;
  }
  function editable(id, userId) {
    const task = owned(id, userId);
    if (active.has(id)) throw fail('任务正在执行，请等待当前步骤完成');
    return task;
  }
  function checkStop(task) {
    if (active.get(task.id)?.stop) throw fail('任务已暂停，已完成的成果已保留');
  }
  async function step(task, key, expert, label, cost, work) {
    checkStop(task);
    if (task.steps[key]?.status === 'done') return task.steps[key].result;
    const reserved = Object.values(task.steps).filter(s => s.status === 'running').reduce((sum, s) => sum + s.cost, 0);
    if (task.spent + reserved + cost > task.budget) throw fail(`已达到任务预算 ${task.budget} 积分，请调整预算后继续`, 402);
    const reservation = billing.reserveCredits(task.userId, cost, `agent_${expert}`);
    const record = task.steps[key] = { expert, label, tool:toolFor(key,expert), status: 'running', cost, reservation, startedAt: new Date().toISOString() };
    event(task, expert, label, key);
    try {
      const notify=message=>{checkStop(task);record.progress=message;(record.activity ||= []).push({message,at:new Date().toISOString()});store.save(task);};
      notify('开始执行工具 · '+record.tool);
      const withSources=()=>tools.withKnowledge?tools.withKnowledge(sources=>{record.knowledgeSources=sources;store.save(task);},work):work();
      const execute=()=>tools.withProgress?tools.withProgress(notify,withSources):withSources();
      let result;
      try{result=await execute();}catch(error){
        if((key!=='search'&&!key.startsWith('review_search_'))||!recoveryFor(error).retryable)throw error;
        notify('检索服务暂时不可用，正在准备自动重试（1/1）；不额外扣平台积分，供应商可能计费');
        await new Promise(resolve=>setTimeout(resolve,1200));checkStop(task);
        result=await execute();
      }
      (record.activity ||= []).push({message:'工具执行完成 · '+record.tool,at:new Date().toISOString()});
      record.progress='';
      record.result = result;
      record.status = 'done';
      record.completedAt = new Date().toISOString();
      record.durationMs = Date.parse(record.completedAt)-Date.parse(record.startedAt);
      task.spent += cost;
      store.save(task);
      billing.settleCredits(reservation, true);
      event(task, expert, `${label} · 已完成`, key);
      return result;
    } catch (error) {
      if (record.status !== 'done') {
        record.status = 'failed';
        (record.activity ||= []).push({message:'工具执行失败 · '+record.tool,at:new Date().toISOString()});
        record.error = error.message;
        record.recovery = recoveryFor(error);
        record.progress = '';
        record.completedAt = new Date().toISOString();
        record.durationMs = Date.parse(record.completedAt)-Date.parse(record.startedAt);
        billing.settleCredits(reservation, false);
        event(task,expert,`${label} · 失败：${error.message}`,key);
      }
      throw error;
    }
  }
  const context = task => ({ brief: task.confirmedBrief||task.researchRequest||task.brief, audience: task.audience, brand: task.brand,
    knowledgeIds:task.knowledgeIds,insight:task.artifacts.insight?.insight,plan: task.artifacts.plan, sources: task.artifacts.sources || [], topic: task.artifacts.topic });
  async function research(task) {
    task.artifacts.plan = await step(task, 'plan', 'chief', '制定本次内容任务方案', 1, () => tools.text('chief', context(task)));
    store.save(task);
    const researchSkills=task.useSearch&&tools.trendingInsight&&tools.useSkills?await tools.useSkills('research',context(task)):[];
    if(task.useSearch&&researchSkills.some(s=>s.id==='research--trending-insight')){
      const analysisMode=/深度(?:研究|洞察|分析)|深入(?:研究|分析)/.test(task.confirmedBrief||task.brief)?'deep':'quick';
      task.artifacts.insight=await step(task,'hot_insight','research','热点洞察 · '+(analysisMode==='deep'?'深度':'快速'),analysisMode==='deep'?2:1,()=>tools.trendingInsight({question:(task.confirmedBrief||task.brief).slice(0,500),analysisMode,timeRange:'week'}));
      task.artifacts.sources=task.artifacts.insight.sources.map(s=>({...s,content:s.content||s.summary,date:s.date||s.published_date}));
    }else{
      task.artifacts.sources = task.useSearch
        ? await step(task, 'search', 'research', '检索相关资料与来源', 1, () => tools.search(task.artifacts.plan.query || task.brief, task.routing?.needsTopicChoice ? {purpose:'professional',timeRange:'all'} : undefined)) : [];
    }
    store.save(task);
    if(task.routing?.needsTopicChoice===false){
      task.artifacts.topic={title:task.intake.objective,angle:task.confirmedBrief,reason:'总编判断目标已明确，研究后直接写作'};
      task.phase='produce';store.save(task);
      event(task,'chief',task.useSearch?'资料已准备好，目标已明确，直接交给作者写作。':'本任务未开启联网，将依据已确认简报与现有资料直接写作。');
      return produce(task);
    }
    task.artifacts.research = await step(task, 'research', 'chief', '根据研究资料推荐三个选题', 1, () => tools.text('chief_topics', context(task)));
    task.status = 'awaiting_topic';
    event(task, 'chief', '选题已准备好。请选择一个方向，团队将继续写作。');
  }
  async function draftTopicBrief(task) {
    const topic = task.artifacts.topic;
    const candidates = task.useSearch ? await step(task,'selected_topic_search','research','核实已选题目的具体资料',1,
      () => tools.search(topic.searchQuery || topic.title,{purpose:'professional',timeRange:'all'})) : [];
    const result = await step(task, 'topic_brief', 'chief', '根据已选方向拟定写作简报', 1,
      () => tools.text('topic_brief', {
        topic, researchRequest: task.researchRequest || task.confirmedBrief || task.brief,
        audience: task.audience, brand: task.brand, sources: candidates
      }));
    const usable = new Set(result.sourceNumbers || []);
    task.artifacts.sources = candidates.filter(source => usable.has(source.number));
    task.topicBrief = result.brief;
    task.status = 'awaiting_brief';
    store.save(task);
    event(task, 'chief', '请核对这个选题的写作简报，确认后交给内容作者。');
  }
  function writingContext(task) {
    const input = context(task);
    if (task.topicBrief && task.confirmedBrief) {
      const {plan, insight, ...assignment} = input;
      return assignment;
    }
    if (!task.artifacts.research?.topics?.length || !input.topic) return input;
    // The earlier brief commissioned topic discovery. Keep its factual constraints,
    // but hand the writer only the selected direction as the current assignment.
    const { brief: planningBrief, plan, ...details } = input;
    return {
      ...details,
      brief: `围绕用户已选定的选题《${input.topic.title}》写一篇给目标读者阅读的完整公众号文章。切入角度：${input.topic.angle}`,
      planningBackground: planningBrief,
      tone: plan?.tone
    };
  }
  async function produce(task) {
    const suffix = `r${task.revision}`;
    let article = await step(task, `write_${suffix}`, 'writer', task.revision ? '根据修改意见更新文章' : '撰写文章初稿', 1,
      () => tools.text('writer', { ...writingContext(task), previous: task.artifacts.article, feedback: task.feedback || '' }));
    article=cleanArticle(article);
    task.artifacts.article = article;
    store.save(task);
    let review;
    for (let round = 0; round <= 2; round++) {
      review = await reviewWithEvidence(task, `review_${suffix}_${round}`, `审核文章${round ? ` · 第 ${round + 1} 轮` : ''}`,{...writingContext(task),article},{step,tools,save:store.save});
      task.artifacts.review = review;
      store.save(task);
      if (review.approved) break;
      if (round === 2) {
        task.status = 'needs_revision';
        event(task, 'chief', '文章仍有待解决的问题，已停止自动返工。请补充修改要求后再继续。');
        return;
      }
      article = await step(task, `rewrite_${suffix}_${round}`, 'writer', '根据审稿意见修订文章', 1,
        () => tools.text('writer', { ...writingContext(task), previous: article, feedback: review.issues.join('\n') }));
      task.artifacts.article = article;
      store.save(task);
    }
    const layout=await step(task,`layout_${suffix}`,'publisher','根据文章选择排版风格',1,
      ()=>tools.text('publisher',{...context(task),article,layoutStyles:tools.catalog().layouts}));
    const style=tools.validateStyle('layouts',layout.styleId);
    task.artifacts.layout={...layout,name:style.name};
    task.artifacts.html=await step(task,`format_${suffix}_${style.id}`,'publisher',`应用「${style.name}」排版组件`,0,
      ()=>tools.format(article,task.artifacts.sources,style.id));
    store.save(task);
    checkStop(task);
    task.status = task.artifacts.cover?'awaiting_review':'awaiting_cover';
    event(task,'publisher',`选择「${style.name}」：${layout.reason}`);
    event(task,'publisher','排版已完成，可在交付预览点击“插入图片”，选择段落位置后上传图片或从公众号素材库选图，不扣创作积分。');
    if(!task.artifacts.cover)event(task,'visual','正文已完成。这次封面要用公众号素材库的图片，还是由我根据文章选择风格并用 AI 生成？');
  }
  const imageEdits=new Set();
  function changed(task) {
    task.assetVersion=(task.assetVersion||0)+1;
    task.draftOutdated=Boolean(task.artifacts.draft);
    task.status=task.artifacts.cover&&!task.coverChangeRequested?'awaiting_review':'awaiting_cover';
  }
  async function delivery(task,user) {
    const op=task.pendingOp,article=task.artifacts.article,key=`r${task.revision}_a${op.id}`;
    if(op.type==='layout') {
      const style=tools.validateStyle('layouts',op.styleId);
      const oldHtml=task.artifacts.html;
      const html=await step(task,`layout_ai_${key}`,'publisher',`AI 排版 · ${style.name}`,1,async()=>{const result=await tools.formatAI(article,oldHtml,style.id);checkStop(task);return result;});
      task.artifacts.html=html;task.artifacts.layout={styleId:style.id,name:style.name,reason:'用户选择模板 · AI 组件排版',renderMode:'ai'};
    } else if(op.source==='material') {
      const cover=await step(task,`material_${key}`,'visual','从当前公众号素材库选用封面',0,()=>tools.material(op.mediaId,user));
      task.artifacts.cover={...cover,source:'material'};
      task.artifacts.visual={concept:'使用你选择的公众号素材库图片',reason:'用户选择已有图片'};
    } else {
      const visual=await step(task,`visual_${key}`,'visual',op.styleId?'按指定风格制定封面方案':'根据文章选择封面风格',1,
        ()=>tools.text('visual',{...context(task),article,feedback:task.coverFeedback||'',coverStyles:tools.catalog().covers,requestedStyle:op.styleId||''}));
      const style=tools.validateStyle('covers',visual.styleId);
      event(task,'visual',`选择「${style.name}」：${visual.reason}`);
      const cover=await step(task,`cover_${key}`,'visual',`生成「${style.name}」封面`,3,
        ()=>tools.image(visual.prompt,task.id,task.userId,key,style.id));
      task.artifacts.visual={...visual,name:style.name};task.artifacts.cover={...cover,source:'ai'};
    }
    if(op.type==='cover'){task.coverChangeRequested=false;task.coverFeedback='';}
    changed(task);task.pendingOp=null;
    event(task,op.type==='layout'?'publisher':'visual',task.draftOutdated?'本地成果已更新，尚未同步到公众号。再次提交将创建新草稿。':'成果已更新，可在交付预览中检查。');
  }
  function launch(task, user) {
    if (active.has(task.id)) throw fail('任务已在执行');
    if ([...active.values()].some(run => run.userId === user.id)) throw fail('请先完成或暂停当前运行的任务');
    const run = { userId: user.id, stop: false, task };
    active.set(task.id, run);
    task.status = 'running';
    task.error = '';
    store.save(task);
    run.promise = (async () => {
      try {
        await tools.withUser(user, () => task.pendingOp ? delivery(task,user) : task.revisionRequest ? reviseDelivery(task,{step,tools,context,event,save:store.save,checkStop}) : task.phase === 'intake' ? clarifyTask(task,{step,tools,save:store.save,event}) : task.phase === 'topic_brief' ? draftTopicBrief(task) : task.phase === 'research' ? research(task) : produce(task));
        if (run.stop && ['running','stopping'].includes(task.status)) task.status = 'paused';
      } catch (error) {
        task.status = run.stop ? 'paused' : 'failed';
        task.error = error.message;
        event(task, 'chief', error.message);
      } finally { store.save(task); active.delete(task.id); }
    })();
    return task;
  }
  return {
    experts: EXPERTS, owned,
    imageEditor(user,id) {
      const task=owned(id,user.id);if(!task.artifacts.html)throw fail('请等待排版完成');
      return {html:task.artifacts.html,...require('./article-images').inspect(task.artifacts.html)};
    },
    async editImage(user,id,input) {
      const task=editable(id,user.id);
      if(!['awaiting_cover','awaiting_review','published','failed','paused'].includes(task.status)||!task.artifacts.html||task.pendingOp||task.revisionRequest)throw fail('请等待当前任务完成后插图');
      if(imageEdits.has(id))throw fail('图片正在保存，请稍候');
      const old=task.artifacts.html,images=require('./article-images');
      // Validate position and content version before uploading anything.
      images.edit(old,input,'https://mmbiz.qpic.cn/validation');
      imageEdits.add(id);
      try{
        const url=['insert','replace'].includes(input.action)?await tools.withUser(user,()=>tools.bodyImage(input,user)):null;
        const current=editable(id,user.id);
        if(current.artifacts.html!==old||current.pendingOp||current.revisionRequest)throw fail('文章已更新，请重新选择插入位置');
        let frame='';try{frame=require('./styles').imageFrame(current.artifacts.layout?.styleId||'general:business');}catch{}
        current.artifacts.html=images.edit(old,input,url,frame);
        changed(current);event(current,'publisher',({insert:'已在你指定的位置插入正文图片',replace:'已替换正文图片',delete:'已删除正文图片',caption:'已更新图片说明'})[input.action]+' · 不扣创作积分'+(current.draftOutdated?'；请重新提交以更新公众号草稿。':''));store.save(current);return current;
      }finally{imageEdits.delete(id);}
    },
    previewLayout(user,id,styleId) {
      const task=owned(id,user.id);
      if(!task.artifacts.article)throw fail('正文尚未生成');
      tools.validateStyle('layouts',styleId);
      return {styleId,html:tools.previewFormat?tools.previewFormat(task.artifacts.article,task.artifacts.html,styleId):tools.format(task.artifacts.article,task.artifacts.sources,styleId)};
    },
    changeDelivery(user,id,input) {
      const task=editable(id,user.id);
      if(!['awaiting_cover','awaiting_review','published','failed','paused'].includes(task.status)||!task.artifacts.review?.approved||!task.artifacts.html)throw fail('请等待正文审核与排版完成后再调整成果');
      if(task.revisionRequest)throw fail('请先完成或继续当前修改任务，再调整交付成果');
      if(input.type!=='layout'&&input.type!=='cover')throw fail('无效的修改类型',400);
      if(input.type==='layout'){
        tools.validateStyle('layouts',input.styleId);
        if(input.confirmed!==true)throw fail('请确认应用此排版需要 1 积分');
        if(task.spent+1>task.budget)throw fail('任务预算不足，请增加预算后更换排版',402);
      }
      else {
        if(!['ai','material'].includes(input.source))throw fail('请选择素材库或 AI 生成',400);
        if(input.source==='ai') {
          if(input.confirmed!==true)throw fail('请确认本次生成需要 4 积分');
          if(!tools.availability(user).image)throw fail('请先配置生图模型');
          if(input.styleId)tools.validateStyle('covers',input.styleId);
        } else {tools.preflightPublish(user);if(!/^[A-Za-z0-9_-]{10,256}$/.test(input.mediaId||''))throw fail('请选择素材库图片',400);}
      }
      if([...active.values()].some(run=>run.userId===user.id))throw fail('请先完成或暂停当前运行的任务');
      task.deliverySeq=(task.deliverySeq||0)+1;
      task.pendingOp={id:task.deliverySeq,type:input.type,source:input.source,styleId:input.styleId,mediaId:input.mediaId};
      event(task,input.type==='layout'?'publisher':'visual',input.type==='layout'?'收到用户更换排版的指令':`用户选择${input.source==='ai'?' AI 生成封面':'微信素材库图片'}`);
      return launch(task,user);
    },
    create(user, input) {
      const brief = String(input.brief || '').trim();
      if (brief.length < 8 || brief.length > 4000) throw fail('请填写 8–4000 字的创作需求', 400);
      const budget = Number(input.budget ?? 20);
      if (!Number.isInteger(budget) || budget < 10 || budget > 100) throw fail('任务预算须为 10–100 积分', 400);
      tools.preflight(user, intakeRequired?false:input.useSearch !== false);
      if ([...active.values()].some(run => run.userId === user.id)) throw fail('已有任务正在执行');
      const task = store.create(user.id, { brief, audience: String(input.audience || '公众号读者').slice(0, 300),
        brand: String(input.brand || '').slice(0, 6000), knowledgeIds:Array.isArray(input.knowledgeIds)?input.knowledgeIds.slice(0,100):undefined,useSearch: input.useSearch !== false, budget });
      if(intakeRequired){task.phase='intake';task.intakeRound=0;task.intakeConversation=[];store.save(task);}
      if(memoryAdvisor)void memoryAdvisor.consider(user,{text:task.brand,force:true,platform:'wechat',source:'公众号任务品牌资料',sourceRef:`task:${task.id}:brand`}).then(result=>{if(['saved','updated','suggested'].includes(result.action)&&store.get(task.id,user.id))event(task,'chief',result.action==='suggested'?'发现可能适合长期保存的品牌偏好，可到记忆页面确认。':'已整理品牌偏好并保存到记忆，可在记忆页面编辑或删除。');}).catch(error=>console.warn('[记忆判断失败]',error.message));
      else try{if(tools.remember?.(user,task,'brand'))event(task,'chief','已将你填写的品牌资料保存为当前账号的团队共享记忆，可在记忆页面编辑或删除。');}catch(error){event(task,'chief','记忆未保存：'+error.message);}
      return launch(task, user);
    },
    intake(user,id,input) {
      const task=editable(id,user.id);
      if(!['awaiting_details','awaiting_brief'].includes(task.status))throw fail('当前任务不在需求确认阶段');
      const answer=String(input.answer||'').trim();if(answer.length<2||answer.length>8000)throw fail('请输入 2–8000 字的补充信息',400);
      if((task.intakeRound||0)>=6)throw fail('已完成六轮补充，请直接编辑创作简报后确认');
      task.intakeConversation.push({questions:task.intake.questions,answer});task.intakeRound++;
      event(task,'chief','收到补充信息：'+answer);
      return launch(task,user);
    },
    briefPreview(user,id) {
      const task=editable(id,user.id);if(task.status!=='awaiting_details')throw fail('当前无需预览简报');
      task.status='awaiting_brief';store.save(task);return task;
    },
    briefBack(user,id) {
      const task=editable(id,user.id);if(task.status!=='awaiting_brief')throw fail('当前不在简报确认阶段');
      if((task.intakeRound||0)>=6)throw fail('已完成六轮补充，请直接编辑简报');
      task.status='awaiting_details';store.save(task);return task;
    },
    confirmBrief(user,id,input) {
      const task=editable(id,user.id);if(task.status!=='awaiting_brief'||input.confirmed!==true)throw fail('请先检查并确认创作简报');
      const brief=String(input.briefText||'').trim();if(brief.length<10||brief.length>10000)throw fail('创作简报须为 10–10000 字',400);
      if(task.phase==='topic_brief' && task.topicBrief){
        task.confirmedBrief=brief;
        task.phase='produce';
        event(task,'chief','已确认写作简报，交给内容作者。');
        return launch(task,user);
      }
      const exploring=task.intake.nextAction==='research' && task.intake.needsTopicChoice;
      if(!exploring&&task.intake.missing.length&&input.usePlaceholders!==true)throw fail('请确认缺失内容保留占位，或返回补充信息');
      const kind=input.kind||task.intake.kind;if(!['event','product','story','knowledge','general'].includes(kind))throw fail('请选择有效的内容类型',400);
      const objective=String(input.objective||task.intake.objective).trim();if(objective.length<3||objective.length>500)throw fail('请填写 3–500 字的交付目标',400);
      if(kind!==task.intake.kind||objective!==task.intake.objective||brief!==task.intake.brief){
        if((task.intakeRound||0)>=6)throw fail('已达到本任务的六轮识别上限，请新建任务表达调整后的目标');
        task.intakeConversation.push({questions:[],answer:'用户纠正了创作目标，请重新识别并更新简报：'+JSON.stringify({kind,objective,brief})});task.intakeRound++;
        event(task,'chief','收到你对简报的修改，我会重新判断意图与执行路径，再请你确认。');
        return launch(task,user);
      }
      const useSearch=input.useSearch===true;tools.preflight(user,useSearch);
      task.intake.kind=kind;task.intake.objective=objective;
      if(exploring)task.researchRequest=brief;else task.confirmedBrief=brief;task.useSearch=useSearch;task.allowPlaceholders=input.usePlaceholders===true;
      const action=task.intake.nextAction||(task.intake.kind==='knowledge'||task.intake.kind==='general'?'research':'write');
      task.routing={nextAction:action,needsTopicChoice:task.intake.needsTopicChoice??(action==='research'),reason:task.intake.reason||'沿用已确认简报'};
      // Clarification can only be bypassed by the user's explicit placeholder confirmation.
      if(action==='clarify'&&input.usePlaceholders!==true)throw fail('总编仍需确认关键信息，请补充说明，或明确选择按已有信息起草');
      task.phase=action==='research'?'research':'produce';
      if(task.phase==='produce'){
        task.artifacts.plan={goal:task.intake.objective,query:task.intake.objective,outline:['依据用户确认的真实信息，完成可直接发布的文案'],tone:'遵循创作简报'};
        task.artifacts.topic={title:task.intake.objective,angle:brief,reason:'用户已确认的创作任务，无需泛化选题'};
        task.artifacts.sources=[];
      }
      event(task,'chief',(exploring?'研究需求已确认。':'创作简报已确认。')+(task.phase==='produce'?'直接进入实际文案创作。':(task.routing.needsTopicChoice?'研究后提供选题。':'补充研究后直接写作。')));
      return launch(task,user);
    },
    topic(user, id, index) {
      const task = editable(id, user.id);
      if (task.status !== 'awaiting_topic') throw fail('当前任务不在选题确认阶段');
      const topic = Number.isInteger(index) && task.artifacts.research?.topics?.[index];
      if (!topic) throw fail('请选择有效选题', 400);
      task.artifacts.topic = topic; task.phase = task.intake ? 'topic_brief' : 'produce';
      event(task, 'chief', `已确认选题：${topic.title}`);
      return launch(task, user);
    },
    resume(user, id, budget) {
      const task = editable(id, user.id);
      if (!['failed', 'paused', 'ready'].includes(task.status)) throw fail('当前任务无需继续');
      if (budget !== undefined) {
        if (!Number.isInteger(budget) || budget < task.spent || budget < 10 || budget > 100) throw fail('预算须为 10–100 积分且不低于已使用积分', 400);
        task.budget = budget;
      }
      return launch(task, user);
    },
    stop(user, id) {
      const task = owned(id, user.id), run = active.get(id);
      if (!run || task.status === 'publishing') throw fail('当前任务无法暂停');
      run.stop = true;
      run.task.status = 'stopping';
      store.save(run.task);
      return run.task;
    },
    revise(user, id, feedback) {
      const task = editable(id, user.id);
      if (!['awaiting_review', 'awaiting_cover', 'needs_revision'].includes(task.status)) throw fail('请等待文章完成后再提出修改');
      if (typeof feedback !== 'string' || feedback.trim().length < 3 || feedback.length > 2000) throw fail('请输入 3–2000 字的修改要求', 400);
      if (task.revision >= 5) throw fail('已达到本任务的 5 次修改上限，请新建任务');
      task.revision++; task.feedback = feedback.trim();
      task.pendingOp=null;
      task.revisionRequest={feedback:task.feedback,base:structuredClone(task.artifacts)};
      if(memoryAdvisor)void memoryAdvisor.consider(user,{text:task.feedback,platform:'wechat',source:'公众号任务修改意见',sourceRef:`task:${task.id}:revision:${task.revision}`}).then(result=>{if(['saved','updated','suggested'].includes(result.action)&&store.get(task.id,user.id))event(task,'chief',result.action==='suggested'?'发现可能适合长期保存的修改偏好，可到记忆页面确认。':'已记住长期修改偏好，可在记忆页面编辑或删除。');}).catch(error=>console.warn('[记忆判断失败]',error.message));
      else try{if(tools.remember?.(user,task,'feedback'))event(task,'chief','已保存你明确提出的长期偏好，可在记忆页面管理。');}catch(error){event(task,'chief','记忆未保存：'+error.message);}
      event(task, 'chief', `修改要求：${task.feedback}`);
      return launch(task, user);
    },
    async publish(user, id, confirmed) {
      const task = editable(id, user.id);
      if (task.status === 'published') return task;
      if (task.status !== 'awaiting_review' || confirmed !== true) throw fail('请先预览文章并明确确认提交草稿');
      if (user.isGuest) throw fail('请登录正式账户并配置公众号后提交草稿', 403);
      tools.preflightPublish(user);
      task.status = 'publishing'; task.error = '';
      active.set(id, { userId: user.id }); store.save(task);
      try {
        await tools.withUser(user, async () => {
          task.artifacts.upload = await step(task, `upload_r${task.revision}_v${task.assetVersion||0}`, 'publisher', task.artifacts.cover.source==='material'?'使用已选公众号封面素材':'上传封面到公众号素材库', 0,
            () => tools.upload(task.artifacts.cover, user));
          task.publishDispatched = true; store.save(task);
          const result = await step(task,`draft_r${task.revision}_v${task.assetVersion||0}`,'publisher','创建公众号草稿',0,
            ()=>tools.draft(task.artifacts.article, task.artifacts.html, task.artifacts.upload.media_id, user));
          if(task.artifacts.draft)(task.draftHistory ||= []).push(task.artifacts.draft);
          task.artifacts.draft = result; task.status = 'published'; task.publishDispatched = false;
          task.draftOutdated=false;
          event(task, 'publisher', '已成功创建公众号草稿。可前往微信公众平台完成最终发布。');
        });
      } catch (error) {
        task.status = task.publishDispatched && !error.definite ? 'publish_unknown' : 'awaiting_review';
        task.error = task.status === 'publish_unknown' ? '微信提交结果暂时无法确认，请先检查公众号草稿箱，避免重复提交。' : error.message;
        if (error.definite) task.publishDispatched = false;
        event(task, 'publisher', task.error);
      } finally { store.save(task); active.delete(id); }
      return task;
    },
    reconcile(user, id, input) {
      const task = editable(id, user.id);
      if (task.status !== 'publish_unknown') throw fail('该任务不需要核实发布结果');
      if (input.checked !== true) throw fail('请先在公众号草稿箱核实结果');
      if (input.exists === true) {
        task.artifacts.draft = { verifiedManually: true }; task.status = 'published';
      } else if (input.exists === false) task.status = 'awaiting_review';
      else throw fail('请选择核实结果', 400);
      task.publishDispatched = false; task.error = '';
      event(task, 'publisher', input.exists ? '用户已确认草稿创建成功' : '用户已确认未创建草稿，可以重新提交');
      return task;
    },
    async idle(id) { await active.get(id)?.promise; }
  };
}
module.exports = { createEngine, EXPERTS };
