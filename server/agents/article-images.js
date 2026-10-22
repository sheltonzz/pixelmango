const {createHash,randomUUID}=require('node:crypto');
const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// A paragraph/heading inside a horizontal component is not a standalone insertion boundary.
function blockSlots(html){
 const stack=[],rows=[],ends=[];
 const tokens=/<!--[\s\S]*?-->|<\/?([a-z][\w:-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
 for(const m of html.matchAll(tokens)){
  if(!m[1])continue;
  const name=m[1].toLowerCase(),end=m.index+m[0].length;
  if(m[0].startsWith('</')){
   const index=stack.map(n=>n.name).lastIndexOf(name);
   if(index>=0){const node=stack[index];node.end=end;stack.length=index;}
   if(/^(p|h[1-6]|blockquote|li)$/.test(name))ends.push(end);
  }else if(!/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(name)&&!m[0].endsWith('/>')){
   const style=m[0].match(/\bstyle\s*=\s*(["'])([\s\S]*?)\1/i)?.[2]||'';
   const row=/display\s*:\s*(?:inline-)?(?:flex|grid)\b/i.test(style)&&!/(?:flex-direction\s*:\s*column|flex-flow\s*:\s*column)/i.test(style);
   const node={name,start:m.index,end:null};stack.push(node);if(row)rows.push(node);
  }
 }
 return ends.map(pos=>rows.filter(n=>n.end&&n.start<pos&&n.end>pos).reduce((last,n)=>Math.max(last,n.end),pos));
}
function inspect(html){
 const images=[...html.matchAll(/<figure\b[^>]*data-pm-image="[^"]+"[^>]*>[\s\S]*?<\/figure>/gi)].map(m=>({start:m.index,end:m.index+m[0].length,html:m[0],id:m[0].match(/data-pm-image="([^"]+)"/)[1]}));
 const slots=[0,...blockSlots(html).filter(pos=>!images.some(i=>pos>i.start&&pos<i.end)),html.length];
 return {version:createHash('sha256').update(html).digest('hex'),slots:[...new Set(slots)].sort((a,b)=>a-b),images};
}
function edit(html,input,url,frame){
 const state=inspect(html);if(input.version!==state.version)throw new Error('文章已更新，请重新打开插图窗口');
 if(!['insert','replace','delete','caption'].includes(input.action))throw new Error('无效的图片操作');
 let start,end,id=randomUUID(),old;
 if(input.action==='insert'){if(!Number.isInteger(input.slot)||!Number.isInteger(state.slots[input.slot]))throw new Error('请选择有效的插入位置');start=end=state.slots[input.slot];}
 else{old=state.images.find(i=>i.id===input.imageId);if(!old)throw new Error('图片已改变，请重新打开插图窗口');({start,end,id}=old);}
 if(input.action==='delete')return html.slice(0,start)+html.slice(end);
 const caption=String(input.caption||'').trim();if(caption.length>300)throw new Error('图片说明最多 300 字');
 if(input.action==='caption')url=old.html.match(/\bsrc="([^"]+)"/)?.[1]?.replace(/&amp;/g,'&');
 if(!/^https:\/\/(?:[a-z0-9-]+\.)*(?:qpic.cn|qlogo.cn)\//i.test(url||''))throw new Error('图片未成功转换为微信正文图片');
 const img='<img data-pm-image-id="'+id+'" src="'+esc(url)+'" alt="'+esc(caption)+'" style="display:block;width:100%;max-width:100%;height:auto;">';
 const figure='<figure data-pm-image="'+id+'" style="margin:22px 0;">'+(frame?frame.replace('{{image}}',()=>img):img)+(caption?'<figcaption style="font-size:13px;line-height:1.8;text-align:center;margin-top:8px;">'+esc(caption)+'</figcaption>':'')+'</figure>';
 return html.slice(0,start)+figure+html.slice(end);
}
module.exports={inspect,edit};
