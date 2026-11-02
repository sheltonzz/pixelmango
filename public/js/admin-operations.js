/* Administrator-only operational summaries; no user content is rendered here. */
(() => {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const platforms={wechat:'公众号',xiaohongshu:'小红书'};
  const states={ready:'未开始',running:'运行中',waiting:'待确认',paused:'已暂停',failed:'失败',unknown:'发布待核实',delivered:'已交付'};
  const experts={chief:'总编',research:'选题研究员',researcher:'选题研究员',writer:'内容作者',reviewer:'审稿编辑',visual:'视觉设计师',publisher:'排版发布专员'};
  const time = ms => ms == null || !Number.isFinite(ms) ? '—' : ms < 1000 ? `${Math.round(ms)}毫秒` : ms < 60000 ? `${(ms/1000).toFixed(1)}秒` : ms < 3600000 ? `${(ms/60000).toFixed(1)}分钟` : `${(ms/3600000).toFixed(1)}小时`;
  const percent = (n,d) => d ? `${(n/d*100).toFixed(1)}%` : '—';
  let data;
  function renderAnomalies() {
    if(!data)return;
    const platform=document.getElementById('ops-platform').value;
    const status=document.getElementById('ops-status').value;
    const rows=data.anomalies.filter(t=>(!platform||t.platform===platform)&&(!status||t.bucket===status));
    document.getElementById('ops-anomaly-rows').innerHTML=rows.map(t=>`<tr><td><code>${escape(t.id)}</code><br>${escape(t.username)} · ${escape(platforms[t.platform])}${t.kind==='profile'?' · IP 定位':''}</td><td>${escape(states[t.bucket])}<br><small>${escape(experts[t.step]||t.step)}</small></td><td>${escape(t.reason)}</td><td>${time(t.elapsedMs)}</td><td>${escape(t.refund)}</td></tr>`).join('')||'<tr><td colspan="5">当前筛选下没有异常或长时间等待的任务</td></tr>';
    document.getElementById('ops-anomaly-count').textContent=`共 ${data.anomalyTotal} 项，展示最近更新的 ${data.anomalies.length} 项；筛选结果 ${rows.length} 项`;
  }
  window.renderAdminOperations = incoming => {
    const root=document.getElementById('admin-operations');
    if(!incoming){root.hidden=true;return;}
    data=incoming;root.hidden=false;
    document.getElementById('ops-task-rows').innerHTML=data.platforms.map(p=>`<tr><td>${platforms[p.platform]}</td><td>${p.total}</td><td>${p.delivered}</td><td>${percent(p.everDelivered,p.total)}</td><td>${p.running}</td><td>${p.waiting}</td><td>${p.failed}</td><td>${p.paused}</td><td>${p.unknown}</td><td>${p.ready}</td></tr>`).join('');
    document.getElementById('ops-task-note').textContent=`按所选周期内创建的工作台任务统计；交付率＝曾交付任务／创建任务，交付后修改不抹去首次交付。公众号待审核即作品已交付，不代表已发布。${data.unknownCreated} 项旧任务缺少创建时间，未计入本表。`;
    const f=data.funnel, stages=[['注册',f.registered],['首次创作',f.started],['首次交付',f.delivered],['交付后再次创作',f.returned]];
    document.getElementById('ops-funnel').innerHTML=stages.map(([label,count],i)=>`<div class="ops-stage"><span>${label}</span><strong>${count}</strong><small>${i?`相对上一步 ${percent(count,stages[i-1][1])}`:'正式用户'}</small></div>`).join('');
    document.getElementById('ops-funnel-note').textContent=`仅统计 ${new Date(f.since).toLocaleString('zh-CN')} 起注册的正式用户及其工作台任务。再次创作指首次交付后新建另一任务；不包含创作工具单次调用。历史转化不补造，近期用户仍在转化中。`;
    document.getElementById('ops-speed-rows').innerHTML=Object.entries(data.speed).map(([kind,s])=>`<tr><td>${({text:'文本处理步骤',image:'生图步骤',task:'首次交付总耗时'})[kind]}</td><td>${s.count}</td><td>${time(s.p50)}</td><td>${time(s.p95)}</td><td>${kind==='task'?'不适用':`${percent(s.timeouts,s.timeoutKnown)}<br><small>${s.timeouts} / ${s.timeoutKnown} 个可识别样本</small>`}</td></tr>`).join('');
    renderAnomalies();
    const failures=data.profileFailures||[];
    document.getElementById('ops-profile-count').textContent=`本周期失败 ${data.profileFailureTotal||0} 轮，展示最近 ${failures.length} 轮`;
    const profileStates={confirmed:'已确认保存',idle:'继续沟通',awaiting_confirmation:'待确认草稿',running:'整理中',failed:'仍待处理'};
    document.getElementById('ops-profile-rows').innerHTML=failures.map(t=>`<tr><td><code>${escape(t.id)}</code><br>${escape(t.username)}</td><td>${escape(new Date(t.at).toLocaleString('zh-CN'))}</td><td>${time(t.duration)}</td><td>${escape(t.reason)}</td><td>${escape(t.refund)}</td><td>${escape(profileStates[t.currentStatus]||t.currentStatus)}</td></tr>`).join('')||'<tr><td colspan="6">本周期没有 IP 定位对话失败记录</td></tr>';
  };
  document.getElementById('ops-platform')?.addEventListener('change',renderAnomalies);
  document.getElementById('ops-status')?.addEventListener('change',renderAnomalies);
})();
