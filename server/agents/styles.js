const {loadGeneralThemes}=require('./layout-themes');
const {cleanArticle}=require('./article');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '../../templates');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function catalog() {
  const general = loadGeneralThemes(), custom = read(path.join(root, 'outdoor-themes.json'));
  return {
    layouts: [
      ...Object.entries(general).filter(([, t]) => !t.templateFile).map(([id,t]) => ({id:`general:${id}`,name:t.name,group:'通用排版',color:t.accent})),
      ...Object.entries(custom).map(([id,t]) => ({id:`custom:${id}`,name:t.name,group:'定制排版',color:t.accent}))
    ],
    covers: read(path.join(__dirname,'../../skills/image-gen/config/styles.json')).styles.filter(s => s.applicableTo.includes('cover')).map(({id,name,description}) => ({id,name,description}))
  };
}
function validateStyle(kind, id) {
  const style = catalog()[kind].find(s => s.id === id);
  if (!style) throw new Error('请选择现有的有效风格');
  return style;
}
// Split only direct children of a trusted local template. Nested component markup is preserved.
function components(source) {
  const html = source.replace(/<!--[\s\S]*?-->/g,'').trim();
  const open = html.match(/^<section\b[^>]*>/)?.[0];
  if (!open || !html.endsWith('</section>')) throw new Error('排版模板结构不完整');
  const inner = html.slice(open.length, -10), chunks = [];
  let depth=0,start=0;
  for (const token of inner.matchAll(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi)) {
    const full=token[0],tag=token[1].toLowerCase();
    if (/^<\//.test(full)) { depth--; if (depth===0) chunks.push(inner.slice(start,token.index+full.length)); }
    else if (!['br','hr','img','input','meta','link','source'].includes(tag) && !/\/>$/.test(full)) { if(depth===0)start=token.index;depth++; }
  }
  return {open,chunks};
}
function paragraph(component, value) {
  // Replace sample paragraph contents, keeping the original component's outer HTML and CSS.
  let replaced=false;
  const output=component.replace(/(<p\b[^>]*>)[\s\S]*?<\/p>/gi, (all,open) => {
    if(replaced)return '';
    replaced=true;return `${open}${escape(value).replace(/\r\n|\r|\n/g,'<br>')}</p>`;
  });
  if(!replaced)throw new Error('模板缺少段落组件');
  return output;
}
function renderImported(article, open, chunks) {
  const heading=chunks.find(c=>c.includes('章节标题'));
  const body=chunks.find(c=>/^<p\b/.test(c)&&c.includes('正文'))||chunks.find(c=>c.includes('普通正文段落'));
  const summary=chunks.find(c=>/引言|编者按：|开场摘要|摘要不使用/.test(c));
  const quote=chunks.find(c=>/^<blockquote\b/.test(c));
  const list=chunks.find(c=>/^<ul\b/.test(c));
  const ticketList=chunks.find(c=>/^<div\b/.test(c)&&c.includes('条目一'));
  const highlight=chunks.find(c=>/重点提示|核心结论|关键结论/.test(c)&&!/^<p\b/.test(c));
  if(!heading||!body)throw new Error('组件模板缺少章节、正文或摘要');
  const strong=body.match(/<strong\b[^>]*>/)?.[0]||'<strong>';
  const inline=value=>escape(value).replace(/\*\*([^*]+)\*\*/g,(_,v)=>strong+v+'</strong>').replace(/\r\n|\r|\n/g,'<br>');
  const fill=(component,value)=>{const ps=[...component.matchAll(/<p\b[^>]*>[\s\S]*?<\/p>/gi)];const chosen=ps.find(p=>/引言|编者按：|开场摘要|摘要不使用|引用|补充说明/.test(p[0]))||ps[0];return component.replace(/(<p\b[^>]*>)[\s\S]*?<\/p>/gi,(_,tag,offset)=>offset===chosen?.index?tag+inline(value)+'</p>':'');};
  const ordinary=value=>fill(body,value);
  const paragraphBlock=value=>{
    if(/^>\s?/.test(value)&&quote)return fill(quote,value.replace(/^>\s?/gm,''));
    const lines=value.split(/\r?\n/);
    if(list&&lines.every(line=>/^\s*[-*]\s+/.test(line))){const outer=list.match(/^<ul\b[^>]*>/)[0];const item=list.match(/<li\b[^>]*>/)?.[0]||'<li>';return outer+lines.map(line=>item+inline(line.replace(/^\s*[-*]\s+/,''))+'</li>').join('')+'</ul>';}
    if(ticketList&&lines.every(line=>/^\s*[-*]\s+/.test(line))){return ticketList.match(/^<div\b[^>]*>/)[0]+lines.map(line=>fill(ticketList.match(/<p\b[^>]*>[\s\S]*?<\/p>/)[0],line.replace(/^\s*[-*]\s+/,''))).join('')+'</div>';}
    if(highlight&&/^(重点|提示|结论)[：:]/.test(value)){const ps=[...highlight.matchAll(/<p\b[^>]*>[\s\S]*?<\/p>/gi)];return highlight.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi,(p,offset)=>offset===ps[ps.length-1]?.index?fill(p,value):'');}
    return ordinary(value);
  };
  const lead=article.digest?fill(summary||body,article.digest):'';
  const cn=['壹','贰','叁','肆','伍','陆','柒','捌','玖','拾'];let number=0;
  return open+lead+article.sections.map(section=>{
    let h='';if(section.heading){number++;h=heading.replace(/>ITEM 01</g,'>ITEM '+String(number).padStart(2,'0')+'<').replace(/>SECTION 01</g,'>SECTION '+String(number).padStart(2,'0')+'<').replace(/>01</g,'>'+String(number).padStart(2,'0')+'<').replace(/>壹</g,'>'+(cn[number-1]||String(number))+'<').replace('章节标题',()=>escape(section.heading));}
    return h+section.paragraphs.map(paragraphBlock).join('');
  }).join('')+'</section>';
}
function renderCustom(article, theme) {
  const source=fs.readFileSync(path.join(root,theme.templateFile),'utf8').replace(/\{\{(\w+)\}\}/g,(_,key)=>theme[key]??'');
  const {open,chunks}=components(source);
  return renderImported(article,open,chunks);
}
function renderLayout(article, sources, id, renderGeneralFormat) {
  article=cleanArticle(article);
  validateStyle('layouts',id);
  const [kind,key]=id.split(':');
  let html;
  if(kind==='general') {
    const theme=loadGeneralThemes()[key];
    const structure={title:article.title,lead:article.digest,blocks:article.sections.flatMap(s=>[
      ...(s.heading?[{type:'heading',content:s.heading}]:[]),...s.paragraphs.map(content=>/^>\s?/.test(content)?{type:'quote',content:content.replace(/^>\s?/gm,'')}:content.split(/\r?\n/).every(line=>/^\s*[-*]\s+/.test(line))?{type:'list',items:content.split(/\r?\n/).map(line=>line.replace(/^\s*[-*]\s+/,''))}:{type:/^(重点|提示|结论)[：:]/.test(content)?'highlight':'paragraph',content})
    ])};
    html=renderGeneralFormat(structure,theme);
  } else html=renderCustom(article,read(path.join(root,'outdoor-themes.json'))[key]);

  return html;
}
function imageFrame(id) {
  const [kind,key]=id.split(':');
  if(kind==='general'){const t=loadGeneralThemes()[key];return '<section style="'+t.imgPlaceholder.replace(/height:[^;]+;/g,'').replace(/display:flex;/g,'')+'">{{image}}</section>';}
  const theme=read(path.join(root,'outdoor-themes.json'))[key];
  const source=fs.readFileSync(path.join(root,theme.templateFile),'utf8').replace(/\{\{(\w+)\}\}/g,(_,key)=>theme[key]??'');
  const c=components(source).chunks.find(c=>c.includes('data-image-slot'));
  return c?c.replace(/data-image-slot="[^"]*"|data-image-label="[^"]*"/g,'').replace(/(<section\b[^>]*>)[\s\S]*<\/section>$/,(_,open)=>open+'{{image}}</section>'):'<section>{{image}}</section>';
}
function coverPrompt(id) {
  validateStyle('covers',id);
  const style=read(path.join(__dirname,'../../skills/image-gen/config/styles.json')).styles.find(s=>s.id===id);
  return style.prompt.replace(/\{size\}/g,'2.35:1 ultra-wide landscape, 1800x766 pixels');
}
module.exports={catalog,validateStyle,renderLayout,coverPrompt,imageFrame};
