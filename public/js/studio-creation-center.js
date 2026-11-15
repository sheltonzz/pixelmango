(() => {
 const $ = id => document.getElementById(id);
 let catalogPromise, selected = null, busy = false;
 const drafts = new Map();
 const promptDrafts = new Map();
 function catalog() {
  if (!catalogPromise) catalogPromise = fetch('/creation-center/catalog.json', {cache:'no-cache'})
   .then(response => {if (!response.ok) throw Error('模板加载失败，请重新选择模板创作重试');return response.json();})
   .catch(error => {catalogPromise = null;throw error;});
  return catalogPromise;
 }
 function values() {
  return Object.fromEntries([...$('creation-template-fields').querySelectorAll('textarea')].map(field => [field.dataset.key, field.value]));
 }
 function expand(work, input) {
  return (promptDrafts.get(work.id) ?? work.prompt).replace(/\{\{(\w+)\}\}/g, (match, key) => input[key] ?? match);
 }
 function refresh() {
  if (!selected) return;
  const input = values();
  drafts.set(selected.id, input);
  $('creation-template-preview').textContent = expand(selected, input);
  $('creation-template-status').textContent = '';
 }
 function select(work) {
  selected = work;
  $('creation-template-select').value = work.id;
  $('creation-template-note').textContent = work.usage + (work.aspectRatio ? ' · 图片比例 '+work.aspectRatio : ' · 默认图片比例');
  const root = $('creation-template-fields');
  root.replaceChildren();
  const input = drafts.get(work.id);
  for (const variable of work.variables || []) {
   const group = document.createElement('div');
   group.className = 'form-group';
   const label = document.createElement('label');
   label.htmlFor = 'creation-var-'+variable.key;
   label.textContent = variable.label + (variable.required ? '' : '（可选）');
   const field = document.createElement('textarea');
   field.id = label.htmlFor;
   field.dataset.key = variable.key;
   field.rows = ['main_text','city','city_name','poster_caption','final_name','article_title','color_pair','content_domain'].includes(variable.key) ? 2 : 3;
   field.value = input?.[variable.key] ?? variable.default ?? '';
   field.required = Boolean(variable.required);
   field.maxLength = 12000;
   field.addEventListener('input', refresh);
   group.append(label, field);
   root.append(group);
  }
  $('creation-template-editor').value = promptDrafts.get(work.id) ?? work.prompt;
  refresh();
 }
 async function load(id) {
  const works = await catalog();
  const picker = $('creation-template-select');
  picker.replaceChildren(...works.map(work => new Option(work.title, work.id)));
  const work = id ? works.find(item => item.id === id) : selected || works[0];
  if (!work) throw Error('该模板已下架，请选择其他模板');
  select(work);
 }
 async function tab(template) {
  if (busy) return;
  for (const [name, active] of [['standard',!template],['template',template]]) {
   $('image-'+name+'-pane').hidden = !active;
   $('image-'+name+'-tab').setAttribute('aria-selected', String(active));
   $('image-'+name+'-tab').tabIndex = active ? 0 : -1;
  }
  if (template && !selected) {
   try {await load();} catch (error) {$('creation-template-status').textContent = error.message;}
  }
 }
 document.addEventListener('DOMContentLoaded', () => {
  $('creation-template-editor').oninput = () => {if(selected){promptDrafts.set(selected.id, $('creation-template-editor').value);refresh();}};
  $('creation-template-reset').onclick = () => {if(selected){promptDrafts.delete(selected.id);$('creation-template-editor').value=selected.prompt;refresh();}};
  $('image-standard-tab').onclick = () => tab(false);
  $('image-template-tab').onclick = () => tab(true);
  for (const name of ['standard','template']) {
   $('image-'+name+'-tab').onkeydown = event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const target = event.key === 'Home' ? 'standard' : event.key === 'End' ? 'template' : name === 'standard' ? 'template' : 'standard';
    tab(target === 'template');
    $('image-'+target+'-tab').focus();
   };
  }
  $('creation-template-select').onchange = async event => {
   try {select((await catalog()).find(work => work.id === event.target.value));}
   catch (error) {$('creation-template-status').textContent = error.message;}
  };
  $('creation-template-generate').onclick = async () => {
   if (busy || !selected) return;
   if (!currentAccount?.user || currentAccount.user.isGuest) {
    const url = new URL(location.href);url.searchParams.set('creation', selected.id);
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    $('auth-overlay').style.display = 'flex';
    $('auth-subtitle').textContent = '登录正式账户后使用模板创作';
    return;
   }
   for (const field of $('creation-template-fields').querySelectorAll('textarea')) {
    if (field.required && !field.value.trim()) {field.setCustomValidity('请填写'+field.previousElementSibling.textContent);field.reportValidity();field.setCustomValidity('');field.focus();return;}
   }
   const input = values();
   const prompt = expand(selected,input);
   if(!prompt.trim()){$('creation-template-status').textContent='请填写生图提示词';$('creation-template-editor').focus();return;}
   if(/\{\{\w+\}\}/.test(prompt)){$('creation-template-status').textContent='提示词中有未填写的变量，请检查';return;}
   busy = true;
   const controls = [...$('image-template-pane').querySelectorAll('button,select,textarea'), $('image-standard-tab'), $('image-template-tab')];
   controls.forEach(control => control.disabled = true);
   try {
    await generateImageFromPrompt({prompt,aspectRatio:selected.aspectRatio,templateId:selected.id,variables:input});
   } finally {
    busy = false;
    controls.forEach(control => control.disabled = false);
   }
  };
 });
 window.importCreationCenterPrompt = async function () {
  const id = new URLSearchParams(location.search).get('creation');
  if (!id) return;
  if (currentAccount?.user?.isGuest) {
   $('auth-overlay').style.display = 'flex';
   $('auth-subtitle').textContent = '登录正式账户后使用模板创作';
   return;
  }
  openPanel('image');
  try {
   await load(id);
   await tab(true);
   $('creation-template-fields').querySelector('textarea')?.focus();
   const url = new URL(location.href);
   url.searchParams.delete('creation');url.hash = 'image';
   history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch (error) {
   await tab(true);
   $('creation-template-status').textContent = error.message;
  }
 };
})();
