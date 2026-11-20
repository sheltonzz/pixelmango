(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const experts = [
    { id:'chief', name:'总编', en:'统筹与决策', mark:'O', color:'mint', description:'自主识别目标与信息缺口，选择追问、研究或写作，统筹专家交接。', output:'内容方案 · 团队调度' },
    { id:'research', name:'选题研究员', en:'资料研究', mark:'R', color:'blue', description:'检索相关资料，标注来源，为内容找到值得展开的角度。', output:'参考资料 · 三个选题' },
    { id:'writer', name:'内容作者', en:'写作与修改', mark:'W', color:'violet', description:'围绕确认的选题组织叙事，结合品牌语气完成初稿与修改。', output:'文章标题 · 摘要 · 正文' },
    { id:'reviewer', name:'审稿编辑', en:'审核与校对', mark:'E', color:'amber', description:'审查事实、逻辑与表达，必要时联网补查依据，再向作者提出具体修改意见。', output:'审核结论 · 修改建议' },
    { id:'visual', name:'视觉设计师', en:'封面与视觉', mark:'V', color:'pink', description:'从文章提炼视觉概念，调用生图工具制作适合公众号的封面。', output:'视觉方案 · 文章封面' },
    { id:'publisher', name:'排版发布专员', en:'排版与发布', mark:'P', color:'cyan', description:'完成公众号排版，等待你确认后上传素材并创建公众号草稿。', output:'排版预览 · 公众号草稿' }
  ];
  const states = { awaiting_details:'待补充创作信息',awaiting_brief:'待确认创作简报',ready:'待开始', running:'专家协作中', stopping:'正在暂停', paused:'已暂停', failed:'等待处理', awaiting_topic:'待确认选题', awaiting_cover:'待选择封面来源', awaiting_review:'待审核成稿', needs_revision:'需要修改', publishing:'提交草稿中', published:'已创建草稿', publish_unknown:'待核实草稿' };
  let deliveryUI, timelineUI, settingsUI, toolkitUI, accountUI, workspaceUI, xhsUI;
  let activePlatform=localStorage.getItem('pm-platform')==='xhs'?'xhs':'work',memoryTab='long',historyTrash=false;
  let user = null, config = null, tasks = [], task = null, preview = 'article', pollTimer, toastTimer, busy = false, view = 'work', loadingTask = 0;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const authGate = (title,description) => `<div class="auth-gate"><span class="auth-gate-mark">✦</span><h2>${esc(title)}</h2><p>${esc(description)}</p><button type="button" class="primary" data-action="login">登录工作台 ↗</button><a href="/studio?auth=register">注册账户</a></div>`;
  const avatar = (expert, extraClass = '') => `<span class="expert-avatar ${extraClass} ${expert.color} expert-${expert.id}"><img class="team-portrait" alt="" src="/assets/experts/${expert.id==='chief'?'greeting-editor':expert.id==='xhs_coach'?'greeting-coach':'portrait-'+expert.id}.svg"></span>`;
  function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 6500); }
  async function api(endpoint, body) {
    const response = await fetch(`/api${endpoint}`, { credentials:'same-origin', cache:'no-store', ...(body === undefined ? {} : { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) }) });
    let payload; try { payload = await response.json(); } catch { throw new Error(`服务器暂时不可用（HTTP ${response.status}）`); }
    if (!response.ok || !payload.success) throw Object.assign(new Error(payload.error || '请求失败'), { status:response.status });
    return payload.data ?? payload;
  }
  function canLeaveView(){if((view==='xhs'||(view==='memory'&&memoryTab==='ip'))&&!xhsUI.canLeave())return false;return view==='settings'?settingsUI.canLeave():['toolkit','memory'].includes(view)?toolkitUI.canLeave():true;}
  function selectMemoryTab(tab){memoryTab=tab==='ip'?'ip':'long';$('memory-content').hidden=memoryTab!=='long';$('ip-memory-content').hidden=memoryTab!=='ip';document.querySelectorAll('[data-memory-tab]').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.memoryTab===memoryTab)));}
  function setSidebarOpen(open) {
    $('sidebar').classList.toggle('open', open);
    $('workspace-nav-backdrop').hidden = !open;
    const toggle = document.querySelector('[data-action="menu"]');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '收起导航' : '展开导航');
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('sidebar').classList.contains('open')) {
      setSidebarOpen(false);
      document.querySelector('[data-action="menu"]').focus();
    }
  });
  window.matchMedia('(max-width:700px)').addEventListener('change', () => setSidebarOpen(false));
  function setView(next, openConversation=false) {
    if(next==='toolkit')next='team';
    if(next!==view&&!canLeaveView())return false;
    const requested=next;if(next==='ips'){next='memory';memoryTab='ip';}else if(next==='memory'&&view!=='memory')memoryTab='long';
    view = next;
    if(['work','xhs'].includes(next)){activePlatform=next;localStorage.setItem('pm-platform',next);}
    $('workspace-platform').hidden=!['work','xhs'].includes(next);document.querySelectorAll('[data-platform]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.platform===activePlatform)));
    workspaceUI?.close();xhsUI?.close();
    ['work','team','history','settings','toolkit','knowledge','chat','memory','xhs','about','creation-center'].forEach(name => $(`${name}-view`).hidden = name !== next);
    document.querySelectorAll('.nav[data-view]').forEach(button => { button.classList.toggle('active', (button.dataset.view === next || (next==='xhs'&&button.dataset.view==='work'))); button.setAttribute('aria-current', button.dataset.view === next ? 'page' : 'false'); });
    $('view-name').textContent = { 'creation-center':'创作中心', work:'公众号创作', team:'专家团队', history:'任务记录', settings:'服务设置',toolkit:'专家配置',knowledge:'知识库',chat:'工作群聊',memory:'记忆',xhs:'小红书创作',about:'关于' }[next];
    setSidebarOpen(false);
    if(['settings','toolkit','memory'].includes(next)) {(next==='settings'?settingsUI:toolkitUI).open();if(next==='memory'){selectMemoryTab(memoryTab);if(memoryTab==='ip')xhsUI?.open('ips',false,openConversation);}history.replaceState(null,'','#'+(requested==='ips'?'memory':next));}
    else if(next!=='about'&&(location.hash.startsWith('#about')||['#creation-center','#history','#team','#ips','#xhs','#settings','#toolkit','#knowledge','#chat','#memory','#about'].includes(location.hash)))history.replaceState(null,'',location.pathname);
    if(next==='creation-center'){const frame=$('creation-center-frame');if(!frame.getAttribute('src'))frame.src='/creation-center/gallery.html';history.replaceState(null,'','#creation-center');}
    if(next==='about'){if(!location.hash.startsWith('#about'))history.replaceState(null,'','#about');window.agentDocs.open();renderAboutSkills();}
    if (next === 'history') {refreshList().catch(error => toast(error.message));if(user)xhsUI?.open('history',historyTrash);}
    if(next==='xhs'){xhsUI?.open(next);history.replaceState(null,'','#'+next);}
    if(next==='knowledge'||next==='chat'){workspaceUI.open(next,Boolean(user&&!user.isGuest));history.replaceState(null,'','#'+next);}
  }
  async function renderAboutSkills(){
    const target=$('about-skill-list');
    try{const response=await fetch('/builtin-skills.json',{cache:'no-store'});if(!response.ok)throw new Error();const list=await response.json();
      const owners=[...new Set(list.flatMap(s=>s.experts))];
      target.innerHTML='<p class="service-help">共 '+list.length+' 个内置技能 · 支持在专家团队中查看详情和启停</p>'+owners.map(id=>'<details open><summary>'+esc(window.agentExpertLabels.fullName({id,name:({chief:'总编',research:'选题研究员',writer:'内容作者',reviewer:'审稿编辑',visual:'视觉设计师',publisher:'排版发布专员',xhs_coach:'IP 孵化教练',xhs_writer:'笔记文案师',xhs_publisher:'审核发布专员'}[id]||id)}))+'</summary><ul>'+list.filter(s=>s.experts.includes(id)).map(s=>'<li><strong>'+esc(s.name)+'</strong><p>'+esc(s.description)+'</p><small>依赖：'+esc((s.toolNames||s.tools).join('、'))+'</small></li>').join('')+'</ul></details>').join('');
    }catch{target.textContent='技能列表暂时无法读取，请稍后重新打开关于页面。';}
  }
  function newTask() {
    if(!canLeaveView())return;
    if(activePlatform==='xhs'){xhsUI.newTask();setView('xhs');return;}
    if(view==='settings'||view==='toolkit')view='work';
    loadingTask++; clearTimeout(pollTimer); task = null; preview = 'article';
    if (user) localStorage.removeItem(`pm-task-${user.id}`);
    setView('work'); render(); $('brief').focus();
  }
  document.addEventListener('click', event=>{
    const fold=event.target.closest('.network-fold');
    if(fold){
      const collapsed=fold.closest('.team-canvas').classList.toggle('network-folded');
      fold.setAttribute('aria-expanded',String(!collapsed));
    }
  });
  let networkExpanded=false;
  $('network-toggle').addEventListener('click',()=>{networkExpanded=!networkExpanded;renderNetwork();});
  function renderNetwork() {
    const canvas=document.querySelector('#work-view .team-canvas');canvas.classList.remove('compact');
    $('network-toggle').hidden=false;$('network-toggle').setAttribute('aria-expanded',String(networkExpanded));$('network-toggle').setAttribute('aria-controls','wechat-flow-diagram');$('network-toggle').textContent=networkExpanded?'收起流程 ↑':'展开流程 ↗';
    let flow=$('wechat-process-host');if(!flow){flow=document.createElement('div');flow.id='wechat-process-host';canvas.insertBefore(flow,canvas.querySelector('.canvas-bottom'));}
    canvas.querySelector('.network-stage').hidden=networkExpanded;
    const steps=Object.values(task?.steps||{});
    const next=task&&window.agentTaskStatus.describe('wechat',task);
    $('network-experts').innerHTML=experts.map(expert=>{
      const own=steps.filter(s=>s.expert===expert.id);
      const state=window.agentTaskStatus.expertState(task,own,expert.name,next);
      return `<button type="button" class="expert-node ${expert.color} ${state==='执行中'?'is-running':state==='已交付'?'is-done':''}" data-view="team">${avatar(expert)}<span><b>${esc(expert.name)}</b>${window.agentExpertLabels.badge(expert)}<small class="network-expert-status">${state}</small></span></button>`;
    }).join('');
    flow.hidden=!networkExpanded;flow.innerHTML=networkExpanded?window.renderWechatFlow({task,esc}):'';
    $('team-caption').textContent=networkExpanded?'虚线：按需参与 · 高亮：当前步骤 · 确认后创建公众号草稿':task?`${steps.filter(s=>s.status==='done').length} 个步骤已完成 · 每一步都有迹可循`:'六位专家各司其职，协作完成公众号内容。';
  }
  let previewContentKey, expandedContentKey;
  function renderPreview() {
    const a = task?.artifacts || {};
    $('delivery-meta').textContent = task ? `排版：${a.layout?.name||'待生成'} · 封面：${a.cover?(a.cover.source==='material'?'素材库':'AI 生成 / '+(a.visual?.name||'默认风格')):'待选择'} · ${task.draftOutdated?'修改尚未同步':task.status==='published'?'已提交公众号草稿':task.status==='publish_unknown'?'草稿结果待核实':task.status==='publishing'?'正在提交草稿':'尚未提交草稿'}` : '';
    $('preview-expand').hidden=preview==='cover'?!a.cover:preview==='sources'?!a.sources?.length:!a.article;
    document.querySelectorAll('[data-preview]').forEach(button => { button.classList.toggle('active', button.dataset.preview === preview); button.setAttribute('aria-selected', String(button.dataset.preview === preview)); });
    const empty = (heading, description) => `<div class="empty-preview"><div class="paper-ghost" aria-hidden="true"><div class="ghost-heading"></div><div class="ghost-image"></div><div class="ghost-line"></div><div class="ghost-line"></div><div class="ghost-line"></div></div><h3>${heading}</h3><p>${description}</p></div>`;
    const draftStatus=a.review?.approved?'审稿通过，正在准备排版':task?.status==='running'?'初稿可阅读 · 审稿中':'初稿可阅读 · 待审定';
    const contentKey=JSON.stringify([task?.id,preview,preview==='article'?[a.article,a.html,a.html?null:draftStatus]:preview==='cover'?[a.cover?.url,a.visual?.concept]:[a.sources,task?.useSearch]]);
    if(contentKey!==previewContentKey){
    previewContentKey=contentKey;
    if (preview === 'article') {
      if (a.article) {
        $('preview-body').innerHTML = `${a.html?'':'<p class="cover-description" role="status">'+draftStatus+'</p>'}<h3 class="article-heading">${esc(a.article.title)}</h3><iframe class="article-frame" sandbox="allow-same-origin" title="公众号文章预览"></iframe>${a.html ? '<button class="secondary download-button" data-action="download">下载排版 HTML ↗</button>' : ''}`;
        const fallback = `<h3>${esc(a.article.digest)}</h3>${a.article.sections.map(s => `<h3>${esc(s.heading)}</h3>${s.paragraphs.map(p => `<p>${esc(p).replace(/\r\n|\r|\n/g,'<br>')}</p>`).join('')}`).join('')}`;
        document.querySelector('.article-frame').srcdoc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:10px;color:#293b33;font:14px/1.9 system-ui,sans-serif;overflow-wrap:anywhere}h3{font-size:16px}a{color:#297358}</style>${window.articlePreviewHtml(a.html || fallback,task.id,task.assetVersion||0)}`;
      } else $('preview-body').innerHTML = empty('好内容，正在等待发生', '启动一个任务，团队会把你的想法<br>变成可预览、可修改的完整作品。');
    } else if (preview === 'cover') {
      $('preview-body').innerHTML = a.cover ? `<img class="cover-image" src="${esc(a.cover.url)}" alt="本次任务生成的公众号封面"><p class="cover-description">${esc(a.visual?.concept)}</p><button type="button" class="secondary download-button" data-action="download-cover" data-image-url="${esc(a.cover.url)}">下载封面 ↗</button>` : empty('为好内容，找到好画面', a.visual ? esc(a.visual.concept) : '正文审核通过后，视觉设计师会为文章生成封面。');
    } else {
      $('preview-body').innerHTML = a.sources?.length ? a.sources.map((s,i) => `<a class="source-card" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${i+1}. ${esc(s.title)} ↗<small>${esc(s.date || '来源未提供发布日期')}</small><small>${esc(s.content.slice(0,180))}</small></a>`).join('') : empty('有来源，才有说服力', task && !task.useSearch ? '本任务关闭了联网研究，内容依据你提供的资料创作。' : '研究员检索到的参考资料将在这里汇总。');
    }
    $('preview-body').insertAdjacentHTML('beforeend','<div id="preview-controls"></div>');
    }
    const controls=preview==='article'&&a.article?deliveryUI?.controls('article')||'':preview==='cover'?deliveryUI?.controls('cover')||'':'';
    if($('preview-controls').innerHTML!==controls)$('preview-controls').innerHTML=controls;
    const checks = [['文章与摘要',!!a.article],['独立审稿',!!a.review?.approved],['文章封面',!!a.cover],['公众号排版',!!a.html]];
    if($('preview-dialog').open)renderExpandedPreview();
    $('delivery-checks').innerHTML = checks.map(([label,done]) => `<span class="delivery-item ${done?'done':''}"><i>${done?'✓':'·'}</i>${label}</span>`).join('');
  }
  function readable(result) {
    if (result == null) return '';
    if (typeof result === 'string') return result.startsWith('<') ? '公众号 HTML 排版已生成，请在右侧预览。' : result;
    if (Array.isArray(result)) return result.map(r => `${r.title}\n${r.url}\n${r.content || ''}`).join('\n\n');
    if (result.sections) return `${result.title}\n\n${result.digest}\n\n${result.sections.map(s=>`${s.heading}\n${s.paragraphs.join('\n\n')}`).join('\n\n')}`;
    if (result.topics) return result.summary;
    if ('approved' in result) return `${result.approved?'审核通过':'需要修改'}\n${result.summary}\n${result.issues.join('\n')}`;
    if (result.goal) return `${result.goal}\n${result.outline.join('\n')}\n文风：${result.tone}`;
    if (result.concept) return `${result.concept}\n\n${result.prompt}`;
    if (result.url) return '图片已准备好，可在封面预览中查看。';
    return JSON.stringify(result,null,2);
  }
  function renderTask() {
    if (!task) return;
    $('task-title').textContent = task.artifacts.topic?.title || task.brief.slice(0,60);
    $('task-status').textContent = states[task.status] || task.status;
    $('task-spend').textContent = `已使用 ${task.spent} / ${task.budget} 积分 · 修改 ${task.revision} 次`;
    $('task-error').hidden = !task.error; $('task-error').textContent = task.error || '';
    $('task-controls').innerHTML = task.status === 'running' ? '<button class="secondary" data-action="stop">暂停任务</button>' : ['paused','failed','ready'].includes(task.status) ? '<button class="secondary" data-action="resume">调整预算并继续 ↗</button>' : '';
    const previousDecisionHTML = $('task-decisions').innerHTML;
    const previousDecisionNodes = [...$('task-decisions').childNodes];
    const a = task.artifacts;
    if(task.status==='awaiting_details') {
      const intake=task.intake;
      $('task-decisions').innerHTML=`<div class="decision-card"><h2>先确认你真正要发布的内容。</h2><p>我理解的目标：${esc(intake.objective)}</p><ol class="intake-questions">${intake.questions.map(q=>`<li>${esc(q)}</li>`).join('')}</ol><form id="intake-form" class="revision-form"><label for="intake-answer">补充信息</label><textarea id="intake-answer" required minlength="2" maxlength="8000" placeholder="按问题补充即可；尚未确定的信息可以直接说明，不需要编造。"></textarea><p class="service-help">每轮总编整理 1 积分，计入任务预算；确认简报前不会启动研究、写作或生图。</p><button type="submit" class="primary">交给总编整理</button></form><button class="secondary" data-action="brief-preview">先看简报，缺失内容可留占位 ↗</button></div>`;
    } else if(task.status==='awaiting_brief' && task.phase==='topic_brief'){
      $('task-decisions').innerHTML=`<div class="decision-card"><h2>确认写作简报</h2><p>已选方向：${esc(a.topic.title)}</p><form id="topic-brief-confirm" class="revision-form"><label>写作简报（可修改）<textarea name="brief" required minlength="10" maxlength="10000">${esc(task.topicBrief)}</textarea></label><button class="primary">确认简报，开始写作</button></form></div>`;
    } else if(task.status==='awaiting_brief' && task.intake?.needsTopicChoice){
      $('task-decisions').innerHTML=`<div class="decision-card"><h2>确认选题研究需求</h2><p class="chat-text">${esc(task.intake.brief)}</p><form id="research-confirm" class="revision-form"><label><input type="checkbox" name="search" ${task.useSearch?'checked':''}>允许联网搜索资料</label><button class="primary">确认需求，推荐选题</button><button type="button" class="secondary" data-action="brief-back">补充需求</button></form></div>`;
    } else if(task.status==='awaiting_brief') {
      const intake=task.intake;
      $('task-decisions').innerHTML=`<div class="decision-card"><h2>我理解你要的是：${esc(intake.objective)}</h2><p>下一步：${{write:'直接写作',research:intake.needsTopicChoice?'研究后提供选题':'研究后直接写作',clarify:'仍有待确认信息，可补充或明确选择留占位'}[intake.nextAction]||'按已确认简报执行'}</p>${intake.reason?`<p>${esc(intake.reason)}</p>`:''}<form id="brief-confirm-form" class="revision-form"><details class="intent-correction"><summary>纠正识别结果 / 编辑简报（可选）</summary><p class="service-help">修改后，总编会重新判断执行路径并请你复核，每轮 1 积分。</p><label for="brief-kind">内容类型<select id="brief-kind">${[['event','实际活动宣传 / 招募'],['product','产品推广'],['story','品牌故事'],['knowledge','知识 / 方法文章'],['general','其他选题文章']].map(([id,name])=>`<option value="${id}" ${intake.kind===id?'selected':''}>${name}</option>`).join('')}</select></label><label for="brief-objective">要交付什么<input id="brief-objective" value="${esc(intake.objective)}" required minlength="3" maxlength="500"></label><label for="confirmed-brief">创作简报（可直接修改）</label><textarea id="confirmed-brief" required minlength="10" maxlength="10000">${esc(intake.brief)}</textarea></details>${intake.missing.length||intake.nextAction==='clarify'?`<p>待补充：${intake.missing.length?intake.missing.map(esc).join('、'):'创作方向仍待确认'}</p><label class="intake-check"><input id="brief-placeholders" type="checkbox" required>我已补齐信息，或确认剩余缺失内容留占位，不由模型编造</label>`:''}<label class="intake-check"><input id="brief-search" type="checkbox" ${task.useSearch&&(intake.recommendedSearch??['knowledge','general'].includes(intake.kind))?'checked':''}>允许联网研究或审稿补查（不代替本次活动的真实信息）</label><button type="submit" class="primary">确认，开始创作 ↗</button><button type="button" class="secondary" data-action="brief-back" ${task.intakeRound>=6?'disabled':''}>不是这个意思，重新说明</button></form></div>`;
    } else if (task.status === 'awaiting_topic') {
      $('task-decisions').innerHTML = `<div class="decision-card"><h2>总编推荐的选题</h2><p>${esc(a.research.summary)}</p></div><div class="topic-options">${a.research.topics.map((t,i)=>`<button class="topic-option" data-topic="${i}"><b><span class="mono">0${i+1} / </span>${esc(t.title)} ↗</b><p>${esc(t.angle)}</p><small>${esc(t.reason)}</small></button>`).join('')}</div>`;
    } else if (task.status==='awaiting_cover') {
      $('task-decisions').innerHTML='<div class="decision-card"><h2>视觉设计师：这次封面用哪一种？</h2><p>选择已有公众号图片，或让我根据文章自主选择原有风格并生成封面。</p><div class="decision-actions"><button class="secondary" data-cover-ask="material">从微信素材库选择 · 不扣积分</button><button class="primary" data-cover-ask="ai">AI 生成 · 4 积分</button></div></div>';
    } else if (['awaiting_review','needs_revision'].includes(task.status)) {
      $('task-decisions').innerHTML = `<div class="decision-card"><h2>${task.status==='needs_revision'?'还有问题需要你指引':'作品已就绪，等你做最后决定。'}</h2><p>${esc(a.review?.summary || '')}</p>${a.review?.issues?.length?`<p>${a.review.issues.map(esc).join('<br>')}</p>`:''}<div class="decision-actions">${task.status==='awaiting_review'?'<button class="primary" data-action="publish">审核并提交公众号草稿 ↗</button>':''}</div><form class="revision-form" id="revision-form"><label for="feedback">交给团队的修改意见</label><textarea id="feedback" minlength="3" maxlength="2000" required placeholder="例如：只改标题，或只修改第二部分。总编先判断范围（1 积分），相关专家按步骤计费，未受影响的成果保留。"></textarea><button class="secondary" type="submit">让团队修改</button></form></div>`;
    } else if (task.status === 'published') {
      $('task-decisions').innerHTML = `<div class="decision-card"><h2>草稿已送达，创作任务完成。</h2><p>${a.draft?.media_id ? `草稿 ID：${esc(a.draft.media_id)}` : '你已确认公众号草稿箱收到这篇文章。'}</p><a class="primary" href="https://mp.weixin.qq.com/" target="_blank" rel="noopener noreferrer">打开微信公众平台 ↗</a></div>`;
    } else if (task.status === 'publish_unknown') {
      $('task-decisions').innerHTML = `<div class="decision-card"><h2>请核实公众号草稿箱</h2><p>确认有没有本次文章后，再选择结果。</p><a class="text-button" href="https://mp.weixin.qq.com/" target="_blank" rel="noopener noreferrer">打开微信公众平台 ↗</a><p><label><input id="reconcile-checked" type="checkbox"> 我已经检查了公众号草稿箱</label></p><div class="decision-actions"><button class="secondary" data-reconcile="yes">已经收到草稿</button><button class="secondary" data-reconcile="no">确认没有草稿，允许重试</button></div></div>`;
    } else $('task-decisions').innerHTML = '';
    if(task.draftOutdated)$('task-decisions').insertAdjacentHTML('afterbegin','<div class="notice">本地成果已修改，尚未同步到公众号。原草稿保持不变；再次确认提交将创建一篇新草稿。</div>');
    if ($('task-decisions').innerHTML === previousDecisionHTML) $('task-decisions').replaceChildren(...previousDecisionNodes);
    timelineUI(task);
    const next=window.agentTaskStatus.describe('wechat',task);
    $('task-status').textContent=next.status;
    $('task-spend').closest('.task-meta').after($('decision-jump'));
    window.agentTaskStatus.render($('decision-jump'),next,esc);
  }
  function render() {
    $('composer-section').hidden = !!task; $('task-section').hidden = !task;
    renderNetwork(); renderTask(); renderPreview();
  }
  const daysLeft=deletedAt=>Math.max(1,Math.ceil((Date.parse(deletedAt)+30*86400000-Date.now())/86400000));
  async function refreshList() {
    if (!user) { tasks = []; } else tasks = await api('/agents/tasks'+(historyTrash?'?trash=true':''));
    $('history-list').innerHTML = tasks.length ? tasks.map(t=>historyTrash?`<article class="history-row"><span class="platform-badge">公众号</span><div><b title="${esc(t.title)}">${esc(t.title)}</b><small>${new Date(t.deletedAt).toLocaleString('zh-CN')} 移入 · ${daysLeft(t.deletedAt)} 天后删除</small></div><div class="history-actions"><button type="button" data-task-restore="${esc(t.id)}">恢复</button><button type="button" class="danger-link" data-task-delete="${esc(t.id)}">永久删除</button></div></article>`:`<article class="history-row"><span class="platform-badge">公众号</span><button type="button" class="history-main" data-task="${esc(t.id)}"><b title="${esc(t.title)}">${esc(t.title)}</b><small>${new Date(t.updatedAt).toLocaleString('zh-CN')} · ${t.spent} 积分</small></button><span class="status-pill">${states[t.status]||esc(t.status)}</span><button type="button" class="history-remove" data-task-trash="${esc(t.id)}" aria-label="将公众号任务移入回收站">删除</button></article>`).join('') : user?`<div class="empty-history">${historyTrash?'回收站中没有公众号任务。':'还没有公众号任务。'}</div>`:authGate('登录后查看创作记录','继续未完成任务，回看团队过程和交付成果。');
  }
  async function refreshHistory(){const results=await Promise.allSettled([refreshList(),user?xhsUI?.open('history',historyTrash):undefined]);for(const result of results)if(result.status==='rejected')toast(result.reason.message);}
  async function refreshConfig() {
    config = await api('/agents/config');
    $('credits').textContent = config.credits;
    const ready = config.services.text;
    $('system-status').innerHTML = `<i></i>${ready?'模型已配置':'请完善模型配置'}`;
    $('wechat-status').textContent = config.services.wechat ? '已配置' : '待配置';
  }
  async function initialize() {
    const previousIdentity=user?`${user.id}:${Boolean(user.isGuest)}`:null;
    try {
      const auth = await api('/auth/me'); user = auth.user;
      const identity=`${user.id}:${Boolean(user.isGuest)}`;
      if(previousIdentity!==identity){settingsUI?.invalidate();toolkitUI?.invalidate();xhsUI?.invalidate();}
      $('topbar-login').textContent=user.isGuest?'登录正式账户':user.username;$('topbar-login').dataset.action=user.isGuest?'login':'auth';
      $('account-label').innerHTML = `${esc(user.isGuest?'访客账户':user.username)}<small>${user.isGuest?'体验工作空间':'我的创作空间'} · 账户中心</small>`;
      const results = await Promise.allSettled([refreshConfig(), view==='history'?refreshHistory():refreshList()]);
      results.forEach(r=>{if(r.status==='rejected')toast(r.reason.message);});
      const saved = localStorage.getItem(`pm-task-${user.id}`);
      if (saved) {
        try { await loadTask(saved); }
        catch (error) { localStorage.removeItem(`pm-task-${user.id}`); toast(error.message); }
      }
      if(previousIdentity!==identity){if(view==='settings')await settingsUI.open();else if(['toolkit','memory'].includes(view))await toolkitUI.open();else if(view==='xhs')await xhsUI.open('xhs');}
    } catch (error) {
      if (error.status !== 401) toast(error.message);
      xhsUI?.invalidate();user = null; config = null;$('topbar-login').textContent='登录';$('topbar-login').dataset.action='login';
      $('system-status').innerHTML = '<i></i>登录后连接服务';
      refreshList();
      if(['knowledge','chat'].includes(view))workspaceUI?.open(view,false);
      if(['toolkit','memory'].includes(view))toolkitUI?.open();
    }
  }
  async function loadTask(id) {
    const ticket = ++loadingTask;
    clearTimeout(pollTimer);
    const loaded = await api(`/agents/tasks/${id}`);
    if (ticket !== loadingTask) return;
    task = loaded; localStorage.setItem(`pm-task-${user.id}`, id);
    setView('work'); render(); schedulePoll();
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!task || !['running','stopping','publishing'].includes(task.status)) return;
    const id = task.id;
    pollTimer = setTimeout(async () => {
      try {
        const latest = await api(`/agents/tasks/${id}`);
        if (task?.id !== id) return;
        task = latest; render();
        await refreshConfig();
        if (!['running','stopping','publishing'].includes(task.status)) await refreshList();
      } catch (error) { toast(error.message); if(error.status===401){$('auth-dialog').showModal();return;} }
      schedulePoll();
    }, 2400);
  }
  window.createArticleImageUI({api,getTask:()=>task,runAction:taskAction,toast});
  async function taskAction(action, body = {}) {
    if (busy) return;
    const id = task?.id;
    if (!id) return;
    busy = true;
    document.querySelectorAll('#task-section button').forEach(b=>b.disabled=true);
    try {
      const updated = await api(`/agents/tasks/${id}/${action}`, body);
      if (task?.id === id) { task = updated; render(); schedulePoll(); }
      await Promise.allSettled([refreshList(), refreshConfig()]);
      return updated;
    } catch (error) { toast(error.message); }
    finally { busy = false; document.querySelectorAll('#task-section button').forEach(b=>b.disabled=false); }
  }
  document.addEventListener('click', async event => {
    const button = event.target.closest('button,a'); if (!button || button.disabled) return;
    if(button.dataset.platform){return setView(button.dataset.platform);}
    if(button.dataset.memoryTab){if(button.dataset.memoryTab===memoryTab)return;if(!canLeaveView())return;memoryTab=button.dataset.memoryTab;selectMemoryTab(memoryTab);if(memoryTab==='ip')xhsUI?.open('ips');else xhsUI?.close();return;}
    if(button.dataset.historyFilter){const f=button.dataset.historyFilter;$('history-list').hidden=f==='xhs';$('xhs-history-list').hidden=f==='work';document.querySelectorAll('[data-history-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));return;}
    if(button.hasAttribute('data-history-trash')){historyTrash=!historyTrash;button.setAttribute('aria-pressed',String(historyTrash));button.textContent=historyTrash?'返回任务':'回收站';$('history-trash-note').hidden=!historyTrash;await refreshHistory();return;}
    if(button.dataset.taskTrash){if(!confirm('将这条公众号任务移入回收站？30 天内可以恢复。'))return;try{await api(`/agents/tasks/${button.dataset.taskTrash}/trash`,{});if(task?.id===button.dataset.taskTrash){task=null;localStorage.removeItem(`pm-task-${user.id}`);render();}await refreshHistory();}catch(error){toast(error.message);}return;}
    if(button.dataset.xhsTaskTrash){if(!confirm('将这条小红书任务移入回收站？30 天内可以恢复。'))return;try{await api(`/xhs/tasks/${button.dataset.xhsTaskTrash}/trash`,{});xhsUI.forget(button.dataset.xhsTaskTrash);await refreshHistory();}catch(error){toast(error.message);}return;}
    if(button.dataset.taskRestore||button.dataset.xhsTaskRestore){const id=button.dataset.taskRestore||button.dataset.xhsTaskRestore,base=button.dataset.taskRestore?'/agents/tasks/':'/xhs/tasks/';try{await api(base+id+'/restore',{});await refreshHistory();}catch(error){toast(error.message);}return;}
    if(button.dataset.taskDelete||button.dataset.xhsTaskDelete){if(!confirm('永久删除后无法恢复，确认继续？'))return;const id=button.dataset.taskDelete||button.dataset.xhsTaskDelete,base=button.dataset.taskDelete?'/agents/tasks/':'/xhs/tasks/';try{await api(base+id+'/delete',{confirmed:true});await refreshHistory();}catch(error){toast(error.message);}return;}
    if (button.dataset.view) {event.preventDefault();return setView(button.classList.contains('nav')&&button.dataset.view==='work'?activePlatform:button.dataset.view,button.matches('#xhs-create [data-view="ips"]'));}
    if (button.dataset.close) return $(button.dataset.close).close();
    if (button.dataset.task) { try { await loadTask(button.dataset.task); } catch(error){toast(error.message);} return; }
    if (button.dataset.preview) { preview = button.dataset.preview; renderPreview(); return; }
    if (button.dataset.prompt) { $('brief').value = button.dataset.prompt; $('brief').focus(); return; }
    if (button.dataset.topic !== undefined) return taskAction('topic', { index:Number(button.dataset.topic) });
    if (button.dataset.reconcile) {
      if (!$('reconcile-checked').checked) return toast('请先检查公众号草稿箱并勾选确认');
      return taskAction('reconcile',{ checked:true, exists:button.dataset.reconcile==='yes' });
    }
    try {
      switch (button.dataset.action) {
        case 'new': newTask(); break;
        case 'brief-preview': await taskAction('brief-preview');break;
        case 'brief-back': await taskAction('brief-back');break;
        case 'menu': setSidebarOpen(!$('sidebar').classList.contains('open')); break;
        case 'close-menu': setSidebarOpen(false); break;
        case 'login': $('auth-dialog').showModal(); break;
        case 'xhs-new-task': setView('xhs');document.querySelector('[data-xhs-new]').click();break;
        case 'recharge':
          if(user) await accountUI.open({recharge:true});
          else $('auth-dialog').showModal();
          break;
        case 'auth':
          if (user) { await accountUI.open(); }
          else $('auth-dialog').showModal();
          break;
        case 'guest':
          button.disabled=true;
          await api('/auth/guest',{}); $('auth-dialog').close(); await initialize();
          toast('已进入访客工作空间，可以开始创作。'); break;
        case 'stop': await taskAction('stop'); toast('正在暂停：当前已发出的步骤完成后停止，成果将保留。'); break;
        case 'resume': {
          const value = prompt('本任务的总积分预算（10–100，包含已用积分）：', String(task.budget));
          if (value !== null) await taskAction('resume',{budget:Number(value)}); break;
        }
        case 'publish':
          if (!config?.services.wechat || user?.isGuest) { toast('请先登录正式账户，并在服务设置中配置公众号。'); break; }
          $('publish-summary').textContent = task.artifacts.article.title; $('publish-dialog').showModal(); break;
        case 'download-cover': {
          await window.agentImageDownload.downloadImage(button.dataset.imageUrl,'公众号封面');break;
        }
        case 'download': {
          const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${esc(task.artifacts.article.title)}</title><h1>${esc(task.artifacts.article.title)}</h1>${task.artifacts.html}</html>`;
          const url = URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'})), a = document.createElement('a');
          a.href=url;a.download='公众号文章.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); break;
        }
      }
    } catch (error) { if ($('auth-dialog').open) $('auth-error').textContent = error.message; else toast(error.message); }
    finally { button.disabled=false; }
  });
  $('mission-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!user) { $('auth-dialog').showModal(); return; }
    if (busy) return;
    busy = true; $('start-button').disabled = true;
    try {
      task = await api('/agents/tasks',{ brief:$('brief').value, audience:$('audience').value, brand:$('brand-context').value, budget:Number($('budget').value), useSearch:$('use-search').checked });
      localStorage.setItem(`pm-task-${user.id}`,task.id); render(); schedulePoll(); await refreshList();
    } catch (error) { toast(error.message); }
    finally { busy=false; $('start-button').disabled=false; }
  });
  document.addEventListener('input',event=>{
    if(event.target.closest('#brief-confirm-form')&&task?.intake){const changed=$('brief-kind').value!==task.intake.kind||$('brief-objective').value!==task.intake.objective||$('confirmed-brief').value!==task.intake.brief;document.querySelector('#brief-confirm-form [type="submit"]').textContent=changed?'重新识别并更新简报 ↗':'确认，开始创作 ↗';}
  });
  document.addEventListener('submit', event => {
    if(event.target.id==='intake-form'){event.preventDefault();taskAction('intake',{answer:$('intake-answer').value});}
    if(event.target.id==='research-confirm'){
      event.preventDefault();taskAction('confirm-brief',{confirmed:true,briefText:task.intake.brief,useSearch:event.target.elements.search.checked});return;
    }
    if(event.target.id==='topic-brief-confirm'){
      event.preventDefault();taskAction('confirm-brief',{confirmed:true,briefText:event.target.elements.brief.value});return;
    }
    if(event.target.id==='brief-confirm-form'){event.preventDefault();taskAction('confirm-brief',{confirmed:true,kind:$('brief-kind').value,objective:$('brief-objective').value,briefText:$('confirmed-brief').value,useSearch:$('brief-search').checked,usePlaceholders:Boolean($('brief-placeholders')?.checked)});}
    if(event.target.id==='revision-form'){event.preventDefault();taskAction('revise',{feedback:$('feedback').value});}
  });
  $('login-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = event.target.querySelector('[type="submit"]');button.disabled=true;$('auth-error').textContent='';
    try { await api('/auth/login',{ username:$('username').value.trim(),password:$('password').value });$('password').value='';$('auth-dialog').close();await initialize(); }
    catch(error){$('auth-error').textContent=error.message;}finally{button.disabled=false;}
  });
  $('confirm-publish').addEventListener('click', async () => {
    $('publish-dialog').close(); const id=task?.id;
    // Show the long-running external action immediately, then poll its persisted state.
    const pending=taskAction('publish',{confirmed:true});
    if(task?.id===id){task={...task,status:'publishing'};render();schedulePoll();}
    await pending;
  });
  const renderTeam=team=>{$('expert-cards').innerHTML=(team==='xiaohongshu'?window.xhsExperts:experts).map(e=>`<article class="expert-card ${e.color}"><div class="expert-card-copy"><span class="mono">${e.en}</span><h2 class="team-expert-name">${avatar(e)}${e.name}${window.agentExpertLabels.badge(e)}</h2><p>${e.description}</p><small>${e.output}</small><button class="text-button expert-detail-entry" data-expert-detail="${e.id}">查看专家与技能 ↗</button></div></article>`).join('');const intro=document.querySelector('.team-explanation');intro.hidden=false;intro.querySelector('h2').textContent=team==='xiaohongshu'?'理解需求，审核文案，设计组图，你来确认发布。':'总编统筹，专家接力，你来定稿。';intro.querySelector('p').textContent=team==='xiaohongshu'?'从想法开始时，IP 孵化教练梳理需求，必要时由数据分析师研究热点，笔记文案师完成正文。已有文案直接交给配图专家拆页。审核发布专员审核文字，通过后配图专家推荐风格；你确认每页标题、文字和视觉提示词，再制作图片，最终确认发布。':'研究员交付选题，作者完成初稿，审稿编辑提出修改意见。正文审核通过后，发布专员选择排版；视觉设计师询问封面来源，再执行选图或生成。每一步的成果与积分都保存在任务中，失败后可以继续。';intro.querySelector('button').dataset.action=team==='xiaohongshu'?'xhs-new-task':'new';};
  renderTeam('wechat');
  document.querySelectorAll('[data-team]').forEach(b=>b.onclick=()=>{renderTeam(b.dataset.team);document.querySelectorAll('[data-team]').forEach(x=>x.setAttribute('aria-selected',String(x===b)));});
  deliveryUI=window.createDeliveryUI({api,getTask:()=>task,getConfig:()=>config,runAction:taskAction,esc,toast});
  setInterval(()=>{document.querySelectorAll('[data-start]').forEach(el=>{el.firstChild.textContent=`${Math.max(0,Math.floor((Date.now()-Date.parse(el.dataset.start))/1000))} 秒`;});},1000);
  timelineUI=window.createAgentTimeline({experts,esc,avatar,readable});
  settingsUI=window.createServiceSettings({api,esc,onSaved:refreshConfig});
  function renderExpandedPreview(){
    const a=task?.artifacts||{}; $('expanded-meta').textContent=$('delivery-meta').textContent;
    if(expandedContentKey===previewContentKey)return;
    expandedContentKey=previewContentKey;
    if(preview==='cover'&&a.cover){$('expanded-content').innerHTML=`<img class="expanded-cover" src="${esc(a.cover.url)}" alt="公众号封面">`;}
    else if(preview==='sources'){$('expanded-content').innerHTML=$('preview-body').innerHTML;}
    else if(a.article){$('expanded-content').innerHTML='<iframe sandbox="allow-same-origin" title="公众号文章大屏预览"></iframe>';const frame=$('expanded-content').querySelector('iframe');frame.srcdoc=document.querySelector('.article-frame')?.srcdoc||a.html||'';}
  }
  $('preview-expand').addEventListener('click',()=>{renderExpandedPreview();$('preview-dialog').showModal();});
  document.addEventListener('click',event=>{const link=event.target.closest('a[href]');if(link&&!link.dataset.view&&!link.hasAttribute('data-xhs-download')&&!canLeaveView())event.preventDefault();});
  toolkitUI=window.createAgentToolkit({api,esc,onSaved:refreshConfig,isAuthenticated:()=>Boolean(user&&!user.isGuest)});
  window.createAgentSkills({api,esc,navigate:name=>{if(name==='new-xhs'){setView('xhs');document.querySelector('[data-xhs-new]').click();document.querySelector('#xhs-create textarea').focus();}else if(name==='new-wechat'){newTask();$('brief').focus();}else setView(name);}});
  accountUI=window.createAgentAccount({api,esc,onBalance:balance=>{$('credits').textContent=balance;if(config)config.credits=balance;},onRegistered:initialize,canLogout:canLeaveView});
  workspaceUI=window.createKnowledgeChat({api,esc,avatar,experts:[...experts,...window.xhsExperts],onTask:loadTask,onBalance:balance=>{$('credits').textContent=balance;if(config)config.credits=balance;},isAuthenticated:()=>Boolean(user&&!user.isGuest)});
  xhsUI=window.createXhsUI({isSignedIn:()=>Boolean(user),api,esc,avatar,setView,toast,onBalance:async()=>{if(user)await refreshConfig();}});

  function mountConversation(heading, examples, input, expert, questions) {
    const greeting = document.createElement('div');
    greeting.className = 'work-greeting';
    const portrait = new Image(54, 54);
    portrait.alt = '';
    portrait.src = expert.id === 'chief'
      ? '/assets/experts/greeting-editor.svg'
      : '/assets/experts/greeting-coach.svg';
    const title = document.createElement('h2');
    const question = '今天想要创作什么？';
    title.setAttribute('aria-label', question);
    for (const character of question) {
      const letter = document.createElement('span');
      letter.setAttribute('aria-hidden', 'true');
      letter.textContent = character;
      title.append(letter);
    }
    const byline = document.createElement('small');
    byline.textContent = expert.name;
    const text = document.createElement('div');
    text.append(byline, title);
    greeting.append(portrait, text);
    heading.replaceWith(greeting);
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      Array.from(title.children).forEach((letter, index) => letter.animate(
        [{opacity: 0, transform: 'translateY(3px)'}, {opacity: 1, transform: 'translateY(0)'}],
        {duration: 220, delay: index * 60, fill: 'backwards'}
      ));
    });
    observer.observe(greeting);
    examples.className = 'work-question-list';
    const label = document.createElement('span');
    label.textContent = '试试这些问题';
    examples.replaceChildren(label);
    for (const question of questions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = question;
      button.addEventListener('click', () => {
        input.value = question;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.focus();
      });
      examples.append(button);
    }
  }
  mountConversation(document.querySelector('#composer-section .section-title'),
    document.querySelector('#composer-section .suggestions'), $('brief'), experts[0], [
      '城市里的周末露营，哪些角度值得写成公众号文章？',
      '我有一段主理人采访，能帮我整理成品牌故事吗？',
      '想给普通职场读者写一篇 AI 指南，怎么开头更吸引人？'
    ]);
  const xhsQuestions = document.createElement('div');
  document.querySelector('#xhs-create .xhs-composer-footer').after(xhsQuestions);
  mountConversation(document.querySelector('#xhs-create .xhs-create-intro h2'),
    xhsQuestions, $('xhs-create').elements.brief, window.xhsExperts[0], [
      '做一篇两款数码产品的对比测评：对比大疆Pocket4和影石Luna Ultra的拍照、续航和日常使用体验，用三页图展示差异。',
      '做一篇手冲咖啡入门教程，分三页图解折滤纸、润湿滤纸和注水。',
      '为周六的咖啡试饮做一张招募海报，主标题用「来喝一杯」。',
      '写一篇周末徒步随记，从林间石阶写到山顶休息，用温暖的手绘风格。'
    ]);
  document.addEventListener('click',e=>{const b=e.target.closest('[data-xhs-task]');if(b)xhsUI.load(b.dataset.xhsTask).catch(error=>toast(error.message));});
  window.addEventListener('hashchange',()=>{if(location.hash.startsWith('#about'))setView('about');});
  const initialSettings=location.hash.startsWith('#about')?'about':['#creation-center','#history','#team','#ips','#xhs','#settings','#toolkit','#knowledge','#chat','#memory','#about'].includes(location.hash)?location.hash.slice(1):'';
  render(); initialize().then(()=>{setView(initialSettings||activePlatform);
    const draftKey='pixelmango-new-xhs-brief';
    const brief=initialSettings==='xhs' && user && sessionStorage.getItem(draftKey);
    if(brief){
      sessionStorage.removeItem(draftKey);
      xhsUI.newTask();
      const input=document.querySelector('#xhs-create textarea[name="brief"]');
      if(input){input.value=brief.slice(0,6000);input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();}
    }});
})();
