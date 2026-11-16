const studioFormatPicker = (() => {
 const dialog = document.getElementById('studio-format-dialog');
 const buttons = [...dialog.querySelectorAll('#studio-format-list button')];
 const search = document.getElementById('studio-format-search');
 const scenes = [...dialog.querySelectorAll('#studio-format-scene button')];
 const frame = document.getElementById('studio-format-frame');
 const status = document.getElementById('studio-format-status');
 const retry = status.querySelector('button');
 const apply = document.getElementById('studio-format-apply');
 const removeTemplate=document.getElementById('studio-template-delete');
 const samples = new Map();
 let selected = buttons[0], draft, scene = '', request;

 let ownerKey;
 const imports = new Map();
 function storageKey() {
  const user=currentAccount?.user;
  return user && 'studio.templates.v1.'+(user.id??user.username);
 }
 function addImported(record) {
  const button=document.createElement('button');
  button.dataset.scene='我的模板';button.type='button';button.name='format-theme-general';button.value=record.id;button.textContent=record.name;
  button.onclick=()=>preview(button);
  document.getElementById('studio-format-list').prepend(button);
  buttons.push(button);imports.set(record.id,record);
  return button;
 }
 function syncImports() {
  const key=storageKey();
  if(key===ownerKey)return;
  for(const id of imports.keys()){
   const index=buttons.findIndex(button=>button.value===id);
   buttons[index].remove();buttons.splice(index,1);samples.delete(id);
  }
  imports.clear();ownerKey=key;
  if(!buttons.includes(selected))select(buttons[0]);
  if(!key)return;
  let saved;
  try {saved=JSON.parse(localStorage.getItem(key)||'[]');}catch{return;}
  if(Array.isArray(saved))for(const record of saved){
   if(typeof record?.html==='string' && /^import-/.test(record.id))addImported(record);
  }
 }
 const fileInput=document.getElementById('studio-template-file');
 document.getElementById('studio-template-import').onclick=()=>fileInput.click();
 const resolution=document.getElementById('studio-image-resolution');
 const imagesInput=document.getElementById('studio-template-images');
 let pending;
 function clearImport(){
  pending=null;
  resolution.hidden=true;
 }
 dialog.addEventListener('close',clearImport);
 function importError(error){
  alert(error.name==='QuotaExceededError'?'浏览器存储空间不足，请缩小图片后重新导入。':error.message);
 }
 function finishImport(job, keepMissing=false){
  if(pending!==job || !dialog.open || storageKey()!==job.key)return;
  const missing=new Set();
  const html=studioHtmlTemplates.clean(job.source,job.files,missing).innerHTML;
  job.missing=missing;
  if(missing.size && !keepMissing){
   resolution.hidden=false;
   document.getElementById('studio-image-resolution-note').textContent='需要补充 '+missing.size+' 张图片：'+[...missing].slice(0,4).join('、')+(missing.size>4?' 等':'')+'。请选择同名文件，或保留位置，排版后再换图。';
   return;
  }
  const record={id:'import-'+Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-'),name:job.name,html};
  const records=JSON.parse(localStorage.getItem(job.key)||'[]');
  localStorage.setItem(job.key,JSON.stringify([...records,record]));
  const button=addImported(record);
  clearImport();
  search.value='';setScene('我的模板');draft=button;filter(true);button.scrollIntoView({block:'nearest'});
 }
 fileInput.onchange=async()=>{
  const file=fileInput.files[0];fileInput.value='';if(!file)return;
  clearImport();
  try{
   syncImports();
   if(!ownerKey)throw Error('请先登录后导入模板。');
   if(file.size>2*1024*1024)throw Error('请选择 2 MB 以内的 HTML 文件。');
   const job={key:ownerKey,name:file.name.replace(/\.html?$/i,''),files:new Map()};
   pending=job;
   job.source=await file.text();
   finishImport(job);
  }catch(error){importError(error);}
 };
 document.getElementById('studio-add-images').onclick=()=>imagesInput.click();
 document.getElementById('studio-skip-images').onclick=()=>{
  if(pending)try{finishImport(pending,true);}catch(error){importError(error);}
 };
 imagesInput.onchange=async()=>{
  const files=Array.from(imagesInput.files),job=pending;
  imagesInput.value='';
  if(!job || !files.length)return;
  try{
   const matches=files.filter(file=>job.missing.has(file.name));
   if(!matches.length)throw Error('所选图片的文件名与模板不匹配，请按上方文件名补选。');
   for(const file of matches){
    if(!/^image\/(png|jpeg|gif|webp)$/i.test(file.type))throw Error('请选择 PNG、JPG、GIF 或 WebP 图片。');
    if(file.size>3*1024*1024)throw Error('请将单张图片缩小到 3 MB 以内后再选择。');
    const url=await new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onload=()=>resolve(reader.result);
     reader.onerror=()=>reject(Error('图片读取失败，请重新选择。'));
     reader.readAsDataURL(file);
    });
    job.files.set(file.name,url);
   }
   finishImport(job);
  }catch(error){importError(error);}
 };
 function select(button) {
  selected = button;
  document.getElementById('studio-format-name').textContent = button.textContent;
 }
 const rolePanel=document.createElement('details');rolePanel.hidden=true;rolePanel.style.cssText='padding:12px 18px;border-top:1px solid var(--border,#ddd);max-height:260px;overflow:auto';
 rolePanel.innerHTML='<summary>确认模板文字角色</summary><p>识别不准确时可手动纠正，修改会保存到当前账号。</p><div data-role-fields></div><button type="button" class="btn btn-sm" data-role-reset>重新自动识别</button><label style="display:block;margin-top:12px"><input type="checkbox" data-generate-headings> 允许自动补充章节标题（默认保留原文结构）</label>';
 dialog.querySelector('footer').before(rolePanel);
 const roleNames={title:'主标题',lead:'导语',section:'章节标题',subheading:'小标题',body:'正文',decoration:'固定装饰文字'};
 function saveRoles(record){
  const records=JSON.parse(localStorage.getItem(ownerKey)||'[]');const saved=records.find(r=>r.id===record.id);if(saved){Object.assign(saved,{slotRoles:record.slotRoles,components:record.components,recognitionVersion:2,generateHeadings:record.generateHeadings===true});localStorage.setItem(ownerKey,JSON.stringify(records));}
 }
 function showRoles(record){
  rolePanel.hidden=!record;if(!record)return;
  const fields=rolePanel.querySelector('[data-role-fields]');fields.replaceChildren();
  const structure=studioHtmlTemplates.inspect(record.html);
  structure.slots.forEach((slot,index)=>{
   const label=document.createElement('label');label.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) 140px;gap:12px;align-items:center;margin:8px 0';
   const sample=document.createElement('span');sample.textContent=(index+1)+'. '+slot.sample.slice(0,80);sample.style.overflowWrap='anywhere';
   const select=document.createElement('select');select.setAttribute('aria-label','第'+(index+1)+'处文字角色');select.add(new Option('自动识别',''));
   for(const [value,name] of Object.entries(roleNames))select.add(new Option(name,value));
   select.value=record.slotRoles?.[index]||'';
   select.onchange=()=>{record.slotRoles=Array.from(fields.querySelectorAll('select'),el=>el.value);record.components=[{end:structure.slots.length,label:'模板内容'}];record.recognitionVersion=2;saveRoles(record);};
   label.append(sample,select);fields.append(label);
  });
  rolePanel.querySelector('[data-generate-headings]').checked=record.generateHeadings===true;
 }
 rolePanel.querySelector('[data-generate-headings]').onchange=e=>{const r=imports.get(draft?.value);if(r){r.generateHeadings=e.target.checked;saveRoles(r);}};
 rolePanel.querySelector('[data-role-reset]').onclick=()=>{const r=imports.get(draft?.value);if(r){delete r.slotRoles;delete r.components;saveRoles(r);showRoles(r);}};
 function message(text, canRetry = false) {
  frame.hidden = true;
  status.hidden = false;
  status.querySelector('span').textContent = text;
  retry.hidden = !canRetry;
 }
 async function preview(button) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  draft = button;
  removeTemplate.hidden=!button || !imports.has(button.value);
  showRoles(imports.get(button?.value));
  for (const option of buttons) option.setAttribute('aria-pressed', String(option === draft));
  apply.disabled = !draft;
  if (!draft) { message('没有可预览的模板'); return; }
  message('正在加载样张…');
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
   let html = samples.get(button.value);
   if(imports.has(button.value))html=studioHtmlTemplates.clean(imports.get(button.value).html).innerHTML;
   if (!html) {
    const response = await apiFetch(API_BASE+'/format/sample/'+encodeURIComponent(button.value),{signal:controller.signal});
    const result = await response.json();
    if (!response.ok || !result.success || typeof result.html !== 'string' || !result.html.trim()) throw Error();
    html = result.html;
   }
   if (request !== controller || !dialog.open) return;
   const doc = frame.contentDocument;
   doc.body.style.cssText = 'margin:0;font:16px/1.65 system-ui,sans-serif;color:#222;background:#fff';
   doc.body.innerHTML = html;
   if (!doc.body.textContent.trim() && !doc.body.querySelector('img,svg')) throw Error();
   samples.set(button.value,html);
   frame.hidden = false;
   status.hidden = true;
   frame.contentWindow.scrollTo(0,0);
  } catch {
   if (request === controller && dialog.open) message('样张未能加载',true);
  } finally {
   clearTimeout(timeout);
  }
 }
 function filter(force = false) {
  for (const button of buttons) {
   button.hidden = !button.textContent.includes(search.value.trim()) || Boolean(scene && button.dataset.scene !== scene);
  }
  const first = buttons.find(button => !button.hidden);
  document.getElementById('studio-format-empty').hidden = Boolean(first);
  if (force || !draft || draft.hidden) preview(draft && !draft.hidden ? draft : first);
 }
 function setScene(value) {
  scene = value;
  for (const option of scenes) option.setAttribute('aria-pressed',String(option.value === scene));
 }
 document.getElementById('studio-format-change').onclick = () => {
  syncImports();
  dialog.showModal();
  setScene('');
  search.value = '';
  draft = selected;
  filter(true);
  selected.scrollIntoView({block:'nearest'});
  search.focus({preventScroll:true});
 };
 removeTemplate.onclick=()=>{
  const button=draft;
  if(!button || !imports.has(button.value) || storageKey()!==ownerKey)return;
  if(!confirm('删除模板「'+button.textContent+'」？'))return;
  try{
   const records=JSON.parse(localStorage.getItem(ownerKey)||'[]');
   localStorage.setItem(ownerKey,JSON.stringify(records.filter(record=>record.id!==button.value)));
   imports.delete(button.value);
   samples.delete(button.value);
   buttons.splice(buttons.indexOf(button),1);
   button.remove();
   if(selected===button)select(buttons[0]);
   draft=null;
   filter(true);
  }catch(error){importError(error);}
 };
 search.oninput = () => filter();
 for (const option of scenes) option.onclick = () => {setScene(option.value); filter();};
 for (const button of buttons) button.onclick = () => preview(button);
 retry.onclick = () => preview(draft);
 dialog.addEventListener('close',() => {request?.abort();request=null;});
 apply.onclick = () => { if (draft) select(draft); dialog.close(); };
 return {
  get selection() { return {template:selected.name.slice('format-theme-'.length),theme:selected.value}; },
  async renderImported(theme,text) {
   syncImports();
   const record=imports.get(theme), key=ownerKey;
   if(!record)throw Error('未找到导入模板，请重新导入。');
   const structure=studioHtmlTemplates.inspect(record.html);
   const slots=structure.slots.map(({id,path,tag,bold,images,sample,typography,textLength})=>({id,path,tag,bold,images,sample,typography,textLength}));
   const response=await apiFetch(API_BASE+'/format',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({template:'imported',text,slots,components:record.components,slotRoles:record.recognitionVersion===2?record.slotRoles:undefined,generateHeadings:record.generateHeadings===true})});
   const result=await response.json();
   if(!response.ok||!result.success)throw Error(result.error||'导入模板排版失败');
   if(key!==storageKey())throw Error('账户已切换，请重新排版');
   const html=studioHtmlTemplates.renderPlan(structure,result.data);
   if(!record.slotRoles || record.slotRoles.some(role=>!role) || record.recognitionVersion!==2){
    record.slotRoles=result.data.slotRoles;
    record.components=result.data.components;
    try{
     const records=JSON.parse(localStorage.getItem(key)||'[]');
     const saved=records.find(item=>item.id===theme);
     if(saved){saved.components=record.components;saved.slotRoles=record.slotRoles;saved.recognitionVersion=2;record.recognitionVersion=2;localStorage.setItem(key,JSON.stringify(records));}
    }catch{ /* The current session still has the recognized components. */ }
   }
   return html;
  },
  restore(theme) { syncImports();select(buttons.find(button => button.value === theme) || buttons[0]); }
 };
})();
