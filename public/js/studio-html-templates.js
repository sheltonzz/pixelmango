/* Imported files are parsed in an inert template. Rebuild only article markup. */
const studioHtmlTemplates = (() => {
 const tags = new Set('section article header footer div p h1 h2 h3 h4 h5 h6 span strong b em i u br hr ul ol li blockquote figure figcaption img table tbody thead tr td th'.split(' '));
 const skip = new Set(['script','style','link','meta','iframe','object','embed','form','svg','math','head','template','noscript']);
 function imageName(path) {
  let name=path.split(/[?#]/)[0].split(/[\\/]/).pop()||'未命名图片';
  try{name=decodeURIComponent(name);}catch{}
  return name;
 }
 function clean(html, files=new Map(), missing=new Set()) {
  const input=document.createElement('template'), root=document.createElement('div');
  input.innerHTML=html;
  // Resolve embedded CSS in an inert document; keep only the existing safe inline allowlist below.
  const styled=document.createElement('div');styled.append(input.content.cloneNode(true));
  const rules=[];
  for(const style of styled.querySelectorAll('style')){
   try{const sheet=new CSSStyleSheet();sheet.replaceSync(style.textContent);
    for(const rule of sheet.cssRules){if(rule.type===1)rules.push(rule);}
   }catch{}
  }
  const applied=new Map();
  for(const rule of rules){
   try{for(const el of styled.querySelectorAll(rule.selectorText)){
    if(!applied.has(el))applied.set(el,[]);
    applied.get(el).push(rule);
   }}catch{}
  }
  const specificity=selector=>{const ids=(selector.match(/#[\w-]+/g)||[]).length,classes=(selector.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g)||[]).length,tags=(selector.match(/(?:^|[\s>+~])([a-z][\w-]*)/gi)||[]).length;return ids*10000+classes*100+tags;};
  for(const [el,list] of applied){
   const original=el.style.cssText,merged=document.createElement('span').style;
   list.sort((a,b)=>specificity(a.selectorText)-specificity(b.selectorText));
   for(const rule of list)for(const prop of rule.style){if(merged.getPropertyPriority(prop)!=='important'||rule.style.getPropertyPriority(prop)==='important')merged.setProperty(prop,rule.style.getPropertyValue(prop),rule.style.getPropertyPriority(prop));}
   const inline=document.createElement('span').style;inline.cssText=original;
   for(const prop of inline)if(merged.getPropertyPriority(prop)!=='important'||inline.getPropertyPriority(prop)==='important')merged.setProperty(prop,inline.getPropertyValue(prop),inline.getPropertyPriority(prop));
   el.style.cssText=merged.cssText;
  }
  input.content.replaceChildren(...styled.childNodes);
  function copy(node,parent) {
   if(node.nodeType===3){parent.append(node.textContent);return;}
   const tag=node.localName;
   if(tag==='br' && node.classList.contains('ProseMirror-trailingBreak'))return;
   // WeChat templates use an empty SVG as a zero-width layout spacer.
   const spacer=tag==='svg' && !node.hasChildNodes() && node.getAttribute('viewBox')==='0 0 1 1';
   if(!tag || (skip.has(tag) && !spacer))return;
   const el=spacer?document.createElementNS('http://www.w3.org/2000/svg','svg'):tags.has(tag)?document.createElement(tag):parent;
   if(spacer)el.setAttribute('viewBox','0 0 1 1');
   if(el!==parent){
    if(tag==='img'){
     const candidates=['data-src','src'].map(key=>(node.getAttribute(key)||'').trim()).filter(Boolean);
     if(!candidates.length && !node.hasAttribute('data-missing-image'))return;
     let url;
     for(const candidate of candidates){
      const normalized=candidate.startsWith('//')?'https:'+candidate:candidate;
      if(/^https:\/\//i.test(normalized)||/^data:image\/(png|jpeg|gif|webp);base64,/i.test(normalized)){url=normalized;break;}
      if(files.has(imageName(candidate))){url=files.get(imageName(candidate));break;}
     }
     if(url){el.referrerPolicy='no-referrer';el.src=url;}
     else {
      const name=node.getAttribute('data-missing-image')||imageName(candidates[0]||'');
      missing.add(name);el.dataset.missingImage=name;
      el.style.cssText='display:block;min-height:44px;max-width:100%;background-color:#f4f3ef';
     }
     el.alt=node.getAttribute('alt')||(url?'':'待替换图片 · '+el.dataset.missingImage);
    }
    for(const key of Array.from(node.style||[])){
     const value=node.style.getPropertyValue(key);
     if(key==='background-image'){
      const match=/^url\(["']?([^"'()\\\s]+)["']?\)$/i.exec(value);
      if(match){
       const src=match[1].replace(/^\/\//,'https://');
       const resolved=/^https:\/\//i.test(src)||/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(src)?src:files.get(imageName(src));
       if(resolved)el.style.backgroundImage='url("'+resolved+'")';
       else missing.add(imageName(src));
      }
      continue;
     }
     if(key==='position' && !['static','relative'].includes(value))continue;
     if(!/^(?:grid-(?:template-(?:rows|columns)|(?:row|column)(?:-start|-end)?)|align-self|overflow(?:-x|-y)?|transform(?:-origin|-style)?|position|float|z-index|min-height|max-height|text-shadow|background-(?:size|repeat|position(?:-x|-y)?|attachment)|color|background-color|font(?:-size|-weight|-style|-family)?|line-height|letter-spacing|text-align|text-decoration|white-space|word-break|overflow-wrap|border(?:-[a-z-]+)?|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?|display|width|height|max-width|min-width|text-indent|vertical-align|box-sizing|align-items|justify-content|gap|flex(?:-[a-z]+)?|grid-template-columns)$/.test(key))continue;
     if(!/[\\@]|url\s*\(|var\s*\(|expression\s*\(/i.test(value))el.style.setProperty(key,value);
    }
    parent.append(el);
   }
   for(const child of node.childNodes)copy(child,el);
  }
  for(const node of input.content.childNodes){if(node.localName==='head')continue;copy(node,root);}
  if(!root.textContent.trim())throw Error('没有找到可替换的文章文字，请导入含文字段落的 HTML。');
  return root;
 }
 function inspect(html) {
  const root=clean(html);
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const groups=new Map();
  while(walker.nextNode()){
   const node=walker.currentNode;
   if(!node.textContent.trim())continue;
   const owner=node.parentElement.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,td,th,section,div,article')||root;
   if(!groups.has(owner))groups.set(owner,[]);
   groups.get(owner).push(node);
  }
  const slots=[...groups].map(([owner,nodes],index)=>{
   const path=[];
   for(let el=owner;el && el!==root;el=el.parentElement){
    path.unshift(Array.prototype.indexOf.call(el.parentElement.children,el)+1);
   }
   const typography={};
   for(let el=nodes[0].parentElement;el && el!==root;el=el.parentElement){
    for(const prop of ['fontSize','fontWeight','textAlign','textIndent']){
     if(!typography[prop] && el.style[prop])typography[prop]=el.style[prop];
    }
   }
   return {id:index+1,owner,nodes,typography,path:path.join('.'),tag:owner.tagName,
    bold:!!nodes[0].parentElement.closest('b,strong'),images:(owner.parentElement||root).querySelectorAll('img').length,
    sample:nodes.map(node=>node.textContent).join('').trim().slice(0,400),textLength:nodes.map(node=>node.textContent).join('').trim().length};
  });
  return {root,slots};
 }
 function renderPlan({root,slots},plan){
  const components=[...plan.components];
  if(plan.extraBody){
   const owner=document.createElement('p'),node=document.createTextNode('');
   owner.append(node);root.append(owner);
   slots.push({id:slots.length+1,owner,nodes:[node],sample:''});
   components.push({end:slots.length,label:'正文'});
  }
  const assigned=new Map(plan.rows.map(row=>[row.slot,row]));
  const memberships=new Map();
  let group=0;
  slots.forEach(slot=>{
   while(slot.id>components[group].end)group++;
   for(let el=slot.owner;el && el!==root;el=el.parentElement){
    if(!memberships.has(el))memberships.set(el,new Set());
    memberships.get(el).add(group);
   }
  });
  let decorative=0;
  function mark(el){
   const members=memberships.get(el);
   if(members?.size===1){
    const index=[...members][0];
    const from=index?components[index-1].end:0;
    const used=slots.slice(from,components[index].end).some(slot=>assigned.has(slot.id)||plan.slotRoles?.[slot.id-1]==='decoration'||/^[-—\s]*END[-—\s]*$/i.test(slot.sample));
    if(!used){el.remove();return;}
    el.dataset.formatComponent='group-'+index;
    el.dataset.componentLabel=components[index].label;
   }else if(members){
    [...el.children].forEach(mark);
   }else if(el.matches('img')||el.querySelector('img')||el.style.backgroundImage){
    el.dataset.formatComponent='decoration-'+(++decorative);
    el.dataset.componentLabel='装饰图组';
   }
  }
  [...root.children].forEach(mark);
  for(const slot of slots){
   const row=assigned.get(slot.id);
   if(!row && (plan.slotRoles?.[slot.id-1]==='decoration'||/^[-—\s]*END[-—\s]*$/i.test(slot.sample)))continue;
   const content=document.createDocumentFragment();
   let previous=slot.owner;
   (row?.parts||[]).forEach((part,index)=>{
    const isTitle=['title','section','subheading'].includes(part.role);
    const value=isTitle?document.createElement('strong'):document.createTextNode(part.text);
    if(isTitle)value.textContent=part.text;
    if(index && slot.owner.tagName==='P'){
     const paragraph=slot.owner.cloneNode(false);
     let inner=paragraph;
     const wrappers=[];
     for(let el=slot.nodes[0].parentElement;el!==slot.owner;el=el.parentElement)wrappers.unshift(el);
     for(const wrapper of wrappers){
      const clone=wrapper.cloneNode(false);inner.append(clone);inner=clone;
     }
     inner.append(value);previous.after(paragraph);previous=paragraph;
    }else{
     if(index)content.append(document.createElement('br'),document.createElement('br'));
     content.append(value);
    }
   });
   if(!row && root.contains(slot.owner)){
    const empty=document.createElement('span');empty.dataset.formatEmpty='';content.append(empty);
   }
   slot.nodes[0].replaceWith(content);
   slot.nodes.slice(1).forEach(node=>node.remove());
  }
  return root.innerHTML;
 }
 return {clean,inspect,renderPlan};
})();
