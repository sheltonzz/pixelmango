const {fits}=require('./xhs-layout-preflight');
const {paginate}=require('../../public/templates/xiaohongshu/reflow');
const design={layout:'dense',density:'dense',placement:'auto'};
function blocks(body){
 body=String(body||''); // Pagination must preserve source text, including paragraph boundaries.
 const task={mode:'template',productionType:'text',imageTextMode:'full',templateStyle:'notion'};
 return (body.match(/[\s\S]*?(?:\r?\n[ \t]*\r?\n|$)/g)||[]).filter(Boolean).flatMap(part=>paginate(part,text=>fits(task,{heading:'标题'.repeat(15),body:text},design),{allowSentences:true}));
}
function describe(units){
 const task={mode:'template',productionType:'text',imageTextMode:'full',templateStyle:'notion'};
 return units.map((body,i)=>{let end=i+1;while(end<units.length&&fits(task,{heading:'标题'.repeat(15),body:units.slice(i,end+1).join('')},design))end++;return {index:i+1,body,maxEnd:end};});
}
function resolve(result,units){
 if(!Array.isArray(result?.pages)||!result.pages.length||result.pages.length>9)throw Error('分页方案不完整，请重试，原文已保留。');
 const limits=describe(units);let cursor=0;
 const pages=result.pages.map(p=>{
  if(!Number.isInteger(p.end)||p.end<=cursor||p.end>units.length||typeof p.heading!=='string'||!p.heading.trim()||p.heading.length>30)throw Error('分页方案顺序或标题不正确，请重试。');
  if(p.end>limits[cursor].maxEnd)throw Error('本页内容超出版面容量，请在maxEnd以内按完整主题分组。');
  const body=units.slice(cursor,p.end).join('');cursor=p.end;return {heading:p.heading.trim(),body};
 });
 if(cursor!==units.length)throw Error('分页方案遗漏了原文，请重试。');return pages;
}
module.exports={blocks,resolve,describe};
