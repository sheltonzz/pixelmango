window.createDeliveryUI = ({api,getTask,getConfig,runAction,esc,toast}) => {
  const $=id=>document.getElementById(id);
  const cache=new Map();let selectedLayout='',ticket=0,materialOffset=0,selectedMaterial='',materialTicket=0,dialogTask='',applying=false;
  const frameDoc=html=>`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0;overflow-wrap:anywhere}*{box-sizing:border-box}</style>${window.articlePreviewHtml?window.articlePreviewHtml(html,getTask()?.id,getTask()?.assetVersion||0):html}`;
  const usable=()=>{const t=getTask();return t?.artifacts?.review?.approved&&t.artifacts.html&&['awaiting_cover','awaiting_review','published','failed','paused'].includes(t.status);};
  function controls(type) {
    const t=getTask();if(!t)return '';
    const a=t.artifacts,can=usable();
    if(type==='article')return `<div class="delivery-controls"><span>${esc(a.layout?.name||'文章排版')}</span><div class="delivery-actions"><button class="secondary" data-delivery="layout" ${can?'':'disabled'}>更换排版</button><button class="secondary" data-delivery="images" ${can?'':'disabled'}>插入图片</button></div>${a.layout?.reason?`<p>${esc(a.layout.reason)}</p>`:''}</div>`;
    return `<div class="delivery-controls"><span>${esc(a.cover?.source==='material'?'微信素材库':a.visual?.name||'文章封面')}</span><button class="secondary" data-delivery="cover" ${can?'':'disabled'}>${a.cover?'更换封面':'选择封面来源'}</button>${a.visual?.reason?`<p>${esc(a.visual.reason)}</p>`:''}</div>`;
  }
  async function previewLayout(id) {
    const t=getTask(),seq=++ticket;if(!t||t.id!==dialogTask)return;
    selectedLayout=id;$('apply-layout').disabled=true;
    $('layout-preview-status').textContent='正在免费预览模板组件…';
    document.querySelectorAll('[data-layout]').forEach(b=>{const active=b.dataset.layout===id;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));});
    const name=getConfig()?.styles?.layouts.find(s=>s.id===id)?.name||id;$('layout-preview-name').textContent=name;
    const key=`${t.id}:${t.revision}:${t.assetVersion||0}:${id}`;
    try {
      if(!cache.has(key))cache.set(key,await api(`/agents/tasks/${t.id}/layout-preview?style=${encodeURIComponent(id)}`));
      if(seq!==ticket||!$('layout-dialog').open||getTask()?.id!==t.id)return;
      $('layout-preview-frame').srcdoc=frameDoc(cache.get(key).html);$('layout-preview-status').textContent='免费程序预览 · 应用后由 AI 按相同模板排版，组件位置可能微调';$('apply-layout').disabled=false;
    }catch(error){if(seq===ticket){$('layout-preview-status').textContent=error.message;$('layout-preview-frame').srcdoc='';}}
  }
  function openLayout() {
    if(!usable())return toast('请等待正文与排版完成');
    dialogTask=getTask().id;
    const styles=getConfig()?.styles?.layouts||[];
    $('layout-options').innerHTML=styles.map(s=>`<button type="button" aria-pressed="false" class="layout-choice" data-layout="${esc(s.id)}"><span class="style-swatch" style="--swatch:${/^#[0-9a-f]{3,8}$/i.test(s.color)?s.color:'#8cbaa6'}">Aa<span>━━━━<br>━━━</span></span><b>${esc(s.name)}</b><small>${esc(s.group)}</small><span class="layout-selected-label" aria-hidden="true">✓ 已选中</span></button>`).join('');
    $('layout-dialog').showModal();if(styles.length)previewLayout(styles.find(s=>s.id===getTask().artifacts.layout?.styleId)?.id||styles[0].id);
  }
  async function loadMaterials() {
    const seq=++materialTicket,started=Date.now();selectedMaterial='';$('apply-material').disabled=true;
    $('material-grid').innerHTML='';$('material-status').innerHTML='<span class="tool-spinner"></span>视觉设计师 · 正在调用微信公众号素材库…';
    $('material-prev').disabled=true;$('material-next').disabled=true;
    try {
      const data=await api(`/wechat/materials?offset=${materialOffset}&count=12`);
      if(seq!==materialTicket||!$('cover-dialog').open)return;
      const images=data.images||[];
      $('material-grid').innerHTML=images.map(m=>`<button class="material-choice" data-media="${esc(m.media_id)}"><img loading="lazy" src="/api/wechat/material/${encodeURIComponent(m.media_id)}" alt="${esc(m.name)}"><span>${esc(m.name)}</span></button>`).join('');
      $('material-status').textContent=`微信公众号素材库 · ${(Date.now()-started)/1000} 秒 · ${images.length?'请选择一张图片':'当前页没有图片'}`;
      $('material-page').textContent=`第 ${Math.floor(materialOffset/12)+1} 页`;
      $('material-prev').disabled=materialOffset===0;$('material-next').disabled=materialOffset+images.length>=(data.total_count??data.total??(images.length<12?materialOffset+images.length:Infinity));
    }catch(error){if(seq===materialTicket){$('material-status').textContent=error.message+'；配置好公众号后可以重新选择素材库。';$('material-prev').disabled=materialOffset===0;}}
  }
  function setSource(source) {
    document.querySelectorAll('[data-cover-source]').forEach(b=>b.classList.toggle('selected',b.dataset.coverSource===source));
    $('ai-cover-options').hidden=source!=='ai';$('material-cover-options').hidden=source!=='material';
    if(source==='material'){materialOffset=0;loadMaterials();}else materialTicket++;
  }
  function openCover(source='ai') {
    if(!usable())return toast('请等待正文与排版完成');
    dialogTask=getTask().id;
    const styles=getConfig()?.styles?.covers||[];
    $('cover-styles').innerHTML=[{id:'',name:'让视觉设计师自主选择',description:'根据文章内容，选择最合适的原有风格并说明理由。'},...styles].map((s,i)=>`<label class="cover-style"><input type="radio" name="cover-style" value="${esc(s.id)}" ${i===0?'checked':''}><span><b>${esc(s.name)}</b><small>${esc(s.description)}</small></span></label>`).join('');
    $('cover-dialog').showModal();setSource(source);
  }
  document.addEventListener('click',event=>{
    const el=event.target.closest('button');if(!el||el.disabled)return;
    if(el.dataset.delivery==='layout')openLayout();
    if(el.dataset.delivery==='cover')openCover();
    if(el.dataset.coverAsk)openCover(el.dataset.coverAsk);
    if(el.dataset.layout)previewLayout(el.dataset.layout);
    if(el.dataset.coverSource)setSource(el.dataset.coverSource);
    if(el.dataset.media){selectedMaterial=el.dataset.media;document.querySelectorAll('[data-media]').forEach(b=>b.classList.toggle('selected',b===el));$('apply-material').disabled=false;}
  });
  async function apply(input,dialog) {
    if(applying||!$(dialog).open)return;
    if(dialogTask!==getTask()?.id)return toast('当前任务已改变，请重新选择');
    applying=true;$(dialog).close();try{await runAction('delivery',input);}finally{applying=false;}
  }
  $('apply-layout').addEventListener('click',()=>apply({type:'layout',styleId:selectedLayout,confirmed:true},'layout-dialog'));
  $('generate-cover').addEventListener('click',()=>apply({type:'cover',source:'ai',styleId:document.querySelector('[name="cover-style"]:checked')?.value||'',confirmed:true},'cover-dialog'));
  $('apply-material').addEventListener('click',()=>apply({type:'cover',source:'material',mediaId:selectedMaterial},'cover-dialog'));
  $('material-prev').addEventListener('click',()=>{materialOffset=Math.max(0,materialOffset-12);loadMaterials();});
  $('material-next').addEventListener('click',()=>{materialOffset+=12;loadMaterials();});
  return {controls};
};
