// All bodies are slices of the original, including whitespace and Markdown.
const numbered=/^(?:\d{1,2}[.、．)）]|[（(]\d{1,2}[）)]|[一二三四五六七八九十]+[、.．]|[❶❷❸❹❺❻❼❽❾①②③④⑤⑥⑦⑧⑨])/;
function isHeading(line){const t=line.trim();if(/[\r\n]/.test(t))return false;return /^#{1,4}\s+/.test(t)||numbered.test(t)||t.length>=8&&t.length<=45&&!/[。！？!?：:，,；;]$/.test(t)&&!/^[-*>]|^(弱提示|强提示|问题|答案)[：:]/.test(t);}
function splitDraft(body,mode){
 if(mode==='none')return null;
 const lines=body.match(/[^\r\n]*(?:\r?\n|$)/g).filter(Boolean);
 if(mode==='summary'&&!lines.some(l=>numbered.test(l.trim())))return null;
 const sections=[];let section='',hasNumber=false;
 for(const line of lines){if(isHeading(line)&&section.trim()&&(/^#{1,4}\s+/.test(line.trim())||numbered.test(line.trim())?(/^#{1,4}\s+/.test(line.trim())||hasNumber):section.trim().split(/\r?\n/).length>1)){sections.push(section);section='';}section+=line;if(numbered.test(line.trim()))hasNumber=true;}
 if(section)sections.push(section);
 let pages=[];
 for(const section of sections){
  // Keep a whole semantic section whenever it fits at readable dense size.
  if(section.length<=500){pages.push({body:section});continue;}
  const paras=section.match(/[\s\S]*?(?:\r?\n[ \t]*\r?\n|$)/g).filter(Boolean),blocks=[];
  for(let i=0;i<paras.length;i++){
   let block=paras[i];
   // Bind standalone headings, lead-ins, and weak/strong examples to their explanation.
   while(i+1<paras.length&&(isHeading(block.trim())||/[：:]\s*$/.test(block)||/弱提示[：:]/.test(block)&&!/强提示[：:]/.test(block)))block+=paras[++i];
   blocks.push(block);
  }
  let current='';const flush=()=>{if(current.trim())pages.push({body:current});else if(current&&pages.length)pages.at(-1).body+=current;current='';};
  for(const block of blocks){
   const units=[block];
   for(const unit of units){if(unit.length>800)throw new Error('单个连续内容超过可读容量，系统保留完整段落，不会截断或删减；请通过修改要求精简这一段后重新确认');if(current.trim()&&current.length+unit.length>500)flush();current+=unit;}
  }
  flush();
 }
 // Many short sections may share a page, but no section is split merely to fill it.
 if(pages.length>9){const packed=[];for(const page of pages){const prev=packed.at(-1);if(prev&&prev.body.length+page.body.length<=500)prev.body+=page.body;else packed.push({...page});}pages=packed;}
 pages=pages.map((p,i)=>({...p,headingHint:p.body.trim().split('\n')[0].slice(0,30),continuation:i>0}));
 if(pages.map(p=>p.body).join('')!==body)throw new Error('分页完整性校验失败，原文未修改');
 return pages;
}
module.exports={splitDraft};
