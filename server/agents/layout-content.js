const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const decode=s=>String(s||'').replace(/&#x([\da-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&amp;/g,'&');
const plain=s=>decode(String(s||'').replace(/<[^>]+>/g,''));
const comparable=s=>plain(s).replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase();
function prepareLayoutSource(article,oldHtml='') {
 const entries=[{text:article.digest,kind:'digest'},...(article.sections||[]).flatMap(s=>[{text:s.heading,kind:'heading'},...s.paragraphs.map(text=>({text,kind:'paragraph'}))])].filter(e=>e.text).map(e=>({...e,text:String(e.text)}));
 const blocks=entries.map(e=>e.text);
 const full=comparable(oldHtml);let seek=0;const positions=blocks.map(text=>{const needle=comparable(text),start=needle?full.indexOf(needle,seek):-1;if(start<0)return -1;seek=start+needle.length;return seek;});
 const images=[];
 for(const match of oldHtml.matchAll(/<img\b[^>]*>/gi)){
  const attr=name=>match[0].match(new RegExp('\\b'+name+'\\s*=\\s*["\']([^"\']*)["\']','i'))?.[1]||'';
  const src=decode(attr('src'));if(!/^(https?:\/\/|\/(?!\/)|data:image\/(png|jpeg|webp|gif);base64,)/i.test(src))throw new Error('原图片地址无效，请先检查图片');
  const before=comparable(oldHtml.slice(0,match.index));let after=-1;
  positions.forEach((end,i)=>{if(end>=0&&end<=before.length)after=i;});
  const following=oldHtml.slice(match.index+match[0].length).match(/^(?:\s|<\/[^>]+>)*<(figcaption|p)\b([^>]*)>([\s\S]*?)<\/\1>/i);
  const caption=following&&(following[1].toLowerCase()==='figcaption'||/font-size:\s*(?:1[0-3]|[89])px/i.test(following[2]))?plain(following[3]).trim():'';
  const token='PMIMAGE'+images.length+'END';images.push({id:attr('data-pm-image-id'),after,token,src,alt:decode(attr('alt')),caption:blocks.some(b=>comparable(b)===comparable(caption))?'':caption});
 }
 const events=[];const addImages=after=>images.filter(i=>i.after===after).forEach(i=>events.push({token:i.token}));addImages(-1);
 blocks.forEach((text,i)=>{events.push({...entries[i]});addImages(i);});
 return {events,images,text:events.map(e=>e.token||e.text).join('\n\n')};
}
function finishLayout(html,source){
 if(/<\s*(script|iframe|object|embed|form)\b|\son[a-z]+\s*=|javascript:/i.test(html))throw new Error('排版结果包含不支持的内容，请重试');
 // Images are reinserted by the program; the model must retain only ordered markers.
 if(/<img\b/i.test(html))throw new Error('排版结果更改了图片，请重试');
 let cursor=0;const normalized=comparable(html);
 for(const event of source.events){const value=event.token||event.text;const needle=comparable(value);if(!needle)continue;const pos=normalized.indexOf(needle,cursor);if(pos<0)throw new Error('排版结果遗漏、改写或打乱了原文，原排版已保留，请重试');cursor=pos+needle.length;}
 for(const image of source.images){if(html.split(image.token).length!==2)throw new Error('图片位置未完整保留，原排版已保留');const tag='<img '+(image.id?'data-pm-image-id="'+escape(image.id)+'" ':'')+'src="'+escape(image.src)+'" alt="'+escape(image.alt)+'" style="display:block;width:100%;max-width:100%;height:auto;margin:22px 0;">';const framed=source.imageFrame?source.imageFrame.replace('{{image}}',()=>tag):tag;const caption=image.caption?'<p style="font-size:13px;line-height:1.8;text-align:center;margin:8px 0 22px;">'+escape(image.caption)+'</p>':'';const combined=image.id?'<figure data-pm-image="'+escape(image.id)+'" style="margin:22px 0;">'+framed+(image.caption?'<figcaption style="font-size:13px;text-align:center;">'+escape(image.caption)+'</figcaption>':'')+'</figure>':framed+caption;const markerParagraph=new RegExp('<p\\b[^>]*>\\s*'+image.token+'\\s*</p>','i');html=markerParagraph.test(html)?html.replace(markerParagraph,()=>'<section>'+combined+'</section>'):html.replace(image.token,()=>combined);}
 return html;
}
function articleForPreview(article,source){const result={...article,digest:"",sections:[]};let section;for(const event of source.events){if(event.kind==="digest"){result.digest=event.text;continue;}if(event.kind==="heading"){section={heading:event.text,paragraphs:[]};result.sections.push(section);continue;}if(!section){section={heading:"",paragraphs:[]};result.sections.push(section);}section.paragraphs.push(event.token||event.text);}return result;}
module.exports={prepareLayoutSource,finishLayout,comparable,articleForPreview};
