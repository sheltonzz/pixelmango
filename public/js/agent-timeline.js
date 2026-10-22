window.createAgentTimeline = ({ experts, esc, avatar, readable }) => {
  const root = document.getElementById('task-timeline');
  const decisions = document.getElementById('task-decisions');
  const more = document.getElementById('timeline-more');
  let taskId, signature;
  const bottom = () => { root.scrollTop = root.scrollHeight; more.hidden = true; };
  more.addEventListener('click', bottom);
  root.addEventListener('scroll', () => {
    if (root.scrollHeight - root.clientHeight - root.scrollTop < 60) more.hidden = true;
  });
  return task => {
    const follow = taskId !== task.id || root.scrollHeight - root.clientHeight - root.scrollTop < 60;
    const oldTop = root.scrollTop;
    const steps = Object.entries(task.steps || {});
    const entries = (task.events || []).filter(event => !event.stepKey && !steps.some(([,s]) => event.message === s.label || event.message === `${s.label} · 已完成` || event.message.startsWith(`${s.label} · 失败：`)))
      .map(event => ({ key:`event-${event.id}`, expert:event.expert, at:event.at, message:event.message }));
    for (const [key, step] of steps) entries.push({ key:`step-${key}`, expert:step.expert, at:step.startedAt, step });
    entries.sort((a,b) => Date.parse(a.at) - Date.parse(b.at));
    const nextSignature = JSON.stringify([task.id, task.status, entries, decisions.innerHTML]);
    const changed = signature !== nextSignature;
    signature = nextSignature;
    if (taskId !== task.id) { decisions.remove(); root.replaceChildren(); }
    taskId = task.id;
    const keep = new Set();
    for (const entry of entries) {
      keep.add(entry.key);
      const expert = experts.find(e => e.id === entry.expert) || experts[0];
      const s = entry.step;
      const searchStep=entry.key==='step-search'||entry.key.startsWith('step-review_search_');
      const toolName=searchStep?`联网搜索 · ${expert.name}`:s?.tool;
      const searchResult=searchStep&&Array.isArray(s?.result)?s.result.map(source=>{
        const url=/^https?:\/\//i.test(source.url||'')?source.url:'';
        return url?`<a class="search-result-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><b>${esc(source.title||'未命名文章')} ↗</b><span>${esc(url)}</span></a>`:`<p>${esc(source.title||'未命名文章')}</p>`;
      }).join(''):null;
      const running = s?.status === 'running', done = s?.status === 'done', failed = s?.status === 'failed';
      const elapsed = s ? Math.max(0, Math.round((s.durationMs ?? (Date.parse(s.completedAt || s.startedAt) - Date.parse(s.startedAt))) / 1000)) : 0;
      const tool = s ? `<div class="tool-run ${esc(s.status)}"><span class="${running?'tool-spinner':'tool-state'}">${running?'':done?'✓':failed?'!':'·'}</span><div><b>${esc(toolName || expert.name)}</b><small>${esc(s.progress || (done?'已完成':running?'正在执行':failed?'执行失败':'已中断'))}</small></div><span class="tool-duration" ${running?`data-start="${esc(s.startedAt)}"`:''}>${elapsed} 秒<small>${done?`${s.cost} 积分`:failed?(s.cost?'积分已退回':'未扣积分'):running?'执行中':'已停止'}</small></span></div>${s.error?`<p class="tool-error">${esc(s.error)}</p>`:''}${s.recovery?`<p class="tool-error">${esc(s.recovery.message)}</p>${s.recovery.kind==='configuration'?'<button class="secondary" data-view="settings">检查服务设置 ↗</button>':''}`:''}${s.activity?.length?`<details class="tool-recovery-history"><summary>自动恢复记录 · ${s.activity.length} 条</summary>${s.activity.map(a=>`<p>${esc(a.message)}</p>`).join('')}</details>`:''}${failed && task.status==='failed' && s === steps.filter(([,v])=>v.status==='failed').at(-1)?.[1]?'<button class="secondary" data-action="resume">重试并继续 ↗</button>':''}${done?`${s.result?.url&&!entry.key.startsWith('step-upload_')?`<button class="timeline-cover-button" data-preview="cover"><img class="timeline-cover" src="${esc(s.result.url)}" alt="专家准备的封面" loading="lazy"><span>查看封面 ↗</span></button>`:''}<details class="step-output" data-step="${esc(entry.key)}"><summary>查看执行结果</summary>${searchResult!==null?`<div class="search-results">${searchResult||'未找到结果'}</div>`:`<pre>${esc(readable(s.result))}</pre>`}</details>`:''}` : '';
      const knowledge=s?.knowledgeSources?.length?`<details class="knowledge-sources"><summary>知识库检索 · ${expert.name}</summary>${s.knowledgeSources.map(k=>`<button class="text-button" data-doc="${esc(k.documentId)}">${esc(k.name)} · V${k.version} · 第 ${k.chunk} 段${k.headingPath?.length?' · '+esc(k.headingPath.join(' / ')):''}${k.page?' · 第 '+k.page+' 页':''} ↗</button><p>${esc(k.text)}</p>`).join('')}</details>`:'';
      const html = `${avatar(expert)}<div><div class="event-header"><b>${expert.name}</b>${window.agentExpertLabels.badge(expert)}<time>${new Date(entry.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})}</time></div><p>${esc(s?.label || entry.message)}</p>${tool}${knowledge}</div>`;
      let card = [...root.children].find(el => el.dataset.entry === entry.key);
      if (!card) { card = document.createElement('div'); card.className = 'timeline-event'; card.dataset.entry = entry.key; }
      if (card._markup !== html) {
        const open = new Set([...card.querySelectorAll('details[open]')].map(el=>el.className));
        card.innerHTML = html; card._markup = html;
        card.querySelectorAll('details').forEach(el=>{el.open=open.has(el.className);});
      }
      root.append(card);
    }
    const decisionExpert = experts.find(e => e.id === ({awaiting_topic:'research',awaiting_cover:'visual',published:'publisher',publish_unknown:'publisher'}[task.status] || 'chief'));
    let decisionCard = root.querySelector('[data-decision-card]');
    if (!decisionCard) { decisionCard = document.createElement('div'); decisionCard.className='timeline-event'; decisionCard.dataset.decisionCard=''; }
    decisionCard.hidden = !decisions.innerHTML;
    if (decisionCard.dataset.expert !== decisionExpert.id) {
      decisions.remove();
      decisionCard.innerHTML = `${avatar(decisionExpert)}<div><div class="event-header"><b>${decisionExpert.name}</b><span>交付与确认</span></div></div>`;
      decisionCard.lastElementChild.append(decisions); decisionCard.dataset.expert = decisionExpert.id;
    }
    root.append(decisionCard);
    for (const card of [...root.children]) if (card.dataset.entry && !keep.has(card.dataset.entry)) card.remove();
    if (follow) bottom(); else { root.scrollTop = oldTop; if (changed) more.hidden = false; }
  };
};
