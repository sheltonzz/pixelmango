// Shared presentation metadata; expert IDs remain unchanged.
window.agentExpertLabels=(()=>{
  const wechat=new Set(['chief','research','writer','reviewer','visual','publisher']);
  const xhs=new Set(['xhs_coach','xhs_designer','xhs_writer','xhs_analyst','xhs_publisher']);
  const currentNames={xhs_designer:'配图专家',xhs_analyst:'数据分析师'};
  const name=expert=>currentNames[expert?.id]||expert?.name||expert?.id||'';
  const normalize=expert=>({...expert,name:name(expert)});
  const platform=expert=>{
    if(!expert)return '';
    const team=expert.team||expert.platform;
    if(team==='xiaohongshu'||xhs.has(expert.id))return '小红书';
    if(team==='wechat'||wechat.has(expert.id))return '公众号';
    return '';
  };
  const fullName=expert=>{
    const displayName=name(expert),label=platform(expert);
    return label&&!displayName.startsWith(label)?`${label} · ${displayName}`:displayName;
  };
  const badge=expert=>{
    const label=platform(expert);
    return label?`<span class="expert-platform-badge">${label}</span>`:'';
  };
  return Object.freeze({platform,fullName,badge,name,normalize});
})();
