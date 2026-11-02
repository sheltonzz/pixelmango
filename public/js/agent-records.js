window.agentRecordUI=(()=>{
  const formatter=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  function formatTime(value){
    if(!value)return '时间未记录';
    const date=new Date(value);if(!Number.isFinite(date.getTime()))return '时间未记录';
    const parts=Object.fromEntries(formatter.formatToParts(date).map(p=>[p.type,p.value]));
    return `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}:${parts.second}`;
  }
  function activity(items,esc,key){
    const rows=(items||[]).map(item=>typeof item==='string'?{message:item}:item).filter(item=>item&&typeof item.message==='string'&&item.message);
    return `<details class="tool-recovery-history"${key?` data-step="${esc(key)}"`:''}><summary>工具调用记录 · ${rows.length?rows.length+' 条':'历史明细未留存'}</summary>${rows.length?'<ol>'+rows.map(item=>`<li>${item.at?`<time datetime="${esc(item.at)}">${esc(formatTime(item.at))}</time> `:''}<span>${esc(item.message)}</span></li>`).join('')+'</ol>':'<p>该历史步骤未保存工具调用明细，请查看执行结果；新的执行步骤会记录实际调用过程。</p>'}</details>`;
  }
  return {formatTime,activity};
})();
