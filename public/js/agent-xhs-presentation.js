window.createXhsPresentation=({esc,avatar,experts})=>{
  const message=(expert,text,at)=>`<div class="timeline-event">${expert?avatar(expert):'<span class="expert-avatar"><span class="avatar-fallback">你</span></span>'}<div><div class="event-header"><b>${expert?esc(expert.name):'你'}</b>${window.agentExpertLabels.badge(expert)}${at?`<time>${esc(window.agentRecordUI.formatTime(at))}</time>`:''}</div><p class="chat-text">${esc(text)}</p></div></div>`;
  function readable(result){
    if(!result)return '该历史步骤未保存独立执行结果，请查看右侧当前交付。';
    if(Array.isArray(result.blockingIssues))return result.summary+'\n\n审核范围：'+(result.scope||'文案与设计方案')+'（不包含成品图片视觉检查）\n'+(result.blockingIssues.length?'必须修改：\n'+result.blockingIssues.join('\n'):'未发现必须修改的问题。')+(result.suggestions.length?'\n\n优化建议：\n'+result.suggestions.join('\n'):'');
    if(result.guidance)return result.guidance+(result.question?'\n'+result.question:'');
    if(result.recommendation)return result.recommendation+'\n\n'+result.topics.map(t=>t.title+'\n'+t.angle+'\n'+t.evidence).join('\n\n');
    if(result.scope)return '搜索关键词：'+result.scope.keyword+'\n筛选：'+Object.values(result.scope.requestedFilters).join(' · ')+'\n有效榜单样本：'+result.scope.rankedCount+'\n采集时间：'+result.scope.collectedAt+'\n'+result.scope.limitation+'\n\n'+(result.data?.notes||[]).map(n=>n.title+' · 点赞 '+(n.likes??'缺失')+' · 收藏 '+(n.collects??'缺失')+' · 评论 '+(n.comments??'缺失')).join('\n');
    if(result.message)return result.message;
    if(result.report)return result.report;
    if(result.reply)return result.reply+(result.card?'\n\n定位卡已生成，可在交付预览查看。':'');
    if(result.title)return [result.title,result.body,(result.tags||[]).map(t=>'#'+t).join(' '),...(result.pages||[]).map((p,i)=>`第${i+1}页 · ${p.heading}\n${p.body}`)].join('\n\n');
    if(result.reason)return [result.reason,...(result.pages||[]).map((p,i)=>`第${i+1}页画面方案\n${p.prompt}`)].join('\n\n');
    return '本步骤已完成，请查看交付预览。';
  }
  function events(record){
    return '<div class="timeline collaboration-feed xhs-events" role="region" aria-label="小红书团队协作记录" tabindex="0">'+(record.events||[]).map((event,index)=>({event,index})).map(({event,index})=>{
      const expert=experts.find(e=>event.label.replace(/^(?:图文设计师|小红书视觉设计师)(?= · |$)/,'配图专家').replace(/^内容数据分析师(?= · |$)/,'数据分析师').startsWith(e.name))||experts[0];
      const running=event.status==='running',done=event.status==='done',failed=event.status==='failed';
      const elapsed=running?`${Math.max(0,Math.floor((Date.now()-Date.parse(event.at))/1000))} 秒`:Number.isFinite(event.durationMs)?`${Math.max(0,Math.round(event.durationMs/1000))} 秒`:'—';
      const action=event.label.split(' · ').slice(1).join(' · ');
      const isPublish=!/审核|复核|简介|文案|标题/.test(action)&&/浏览器自动化|发布/.test(action);
      const tool=/搜索近期热门/.test(action)?'小红书 MCP':isPublish?'浏览器自动化':/生图/.test(action)?'AI 生图':/数据复盘|分析/.test(action)?'数据分析模型':'文本模型';
      const started=window.agentRecordUI.formatTime(event.at);
      const activity=(event.activity||[]).map(item=>typeof item==='string'?item:item.message).filter(Boolean),model=activity.find(item=>/^使用(?:默认|独立)模型 /.test(item));
      const detail=model||(/搜索近期热门/.test(action)?'小红书搜索 · 最近一周图文 · 最多点赞':isPublish?'调用小红书发布服务':/生图/.test(action)?'调用已配置的图片生成模型':'历史记录未保存模型名称');
      const knowledge=event.knowledgeSources?.length?`<details class="knowledge-sources" data-step="${index}:knowledge"><summary>知识库检索 · ${event.knowledgeSources.length} 段</summary>${event.knowledgeSources.map(source=>`<p>${esc(source.name)} · 第 ${source.chunk} 段</p>`).join('')}</details>`:'';
      const retry=failed&&record.status==='failed'&&!record.events.slice(index+1).some(next=>next.label===event.label);
      const retryButton=retry?'<button type="button" class="secondary xhs-step-retry" data-xhs-retry="'+index+'" title="重试此步骤" aria-label="重试此步骤">↻</button>':'';
      return `<div class="timeline-event" data-event-index="${index}">${avatar(expert)}<div><div class="event-header"><b>${esc(expert.name)}</b>${window.agentExpertLabels.badge(expert)}<time title="开始时间">${esc(started)}</time></div><p>${esc(event.label.split(' · ').slice(1).join(' · ')||event.label)}</p><div class="tool-run ${esc(event.status)}"><span class="${running?'tool-spinner':'tool-state'}">${running?'':done?'✓':failed?'!':'·'}</span><div><b>${tool} · ${esc(expert.name)}</b><small>${esc(detail)}</small></div><span class="tool-duration" ${running?`data-start="${esc(event.at)}"`:''}>${elapsed}<small>${done?`${event.cost} 积分`:failed?'本步未计费':running?'执行中':'已停止'}</small></span></div>${window.agentRecordUI.activity(event.activity,esc,`${index}:tools`)}${knowledge}${event.error||retry?`<div class="xhs-step-error"><p class="tool-error">${esc(event.error||record.error||'本步骤失败')}</p>${retryButton}</div>`:''}${done?`<details class="step-output" data-step="${index}"><summary>查看执行结果</summary><pre>${esc(readable(event.result))}</pre></details>`:''}</div></div>`;
    }).join('')+(record.status==='failed'&&!(record.events||[]).some(e=>e.status==='failed')?'<div class="xhs-step-error"><p class="tool-error">'+esc(record.error||'任务失败')+'</p><button type="button" class="secondary xhs-step-retry" data-xhs-retry="-1" title="重试此步骤" aria-label="重试此步骤">↻</button></div>':'')+'</div><button type="button" class="secondary timeline-more" data-xhs-progress hidden>有新进展 ↓</button>';
  }
  return {message,events};
};
