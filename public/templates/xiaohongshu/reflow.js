(function(root){
 function sentences(body){return (body.match(/[\s\S]*?[。！？!?]+[”’」』）)]*|[\s\S]+$/g)||[]).filter(Boolean);}
 function paginate(body,fits,options={}){
  if(fits(body))return [body];
  const paragraphs=(body.match(/[\s\S]*?(?:\r?\n[ \t]*\r?\n|$)/g)||[]).filter(Boolean),blocks=[];
  for(let i=0;i<paragraphs.length;i++){let block=paragraphs[i];while(i+1<paragraphs.length&&(/^[#]{1,4}[^\r\n]+$/.test(block.trim())||/[：:]\s*$/.test(block)||/弱提示[：:]/.test(block)&&!/强提示[：:]/.test(block)))block+=paragraphs[++i];blocks.push(block);}
  const units=blocks.flatMap(block=>!fits(block)&&options.allowSentences?sentences(block):[block]);
  const pages=[];let current='';for(const block of units){if(!block.trim()){if(current)current+=block;else if(pages.length)pages[pages.length-1]+=block;else current=block;continue;}if(!fits(block))throw new Error('这一段内容较长，完整放在一页会影响阅读。请确认是否允许精简这一段，原文会保留。');if(current&& !fits(current+block)){pages.push(current);current='';}current+=block;}if(current)pages.push(current);
  if(pages.join('')!==body)throw new Error('自动整理没有完成，原文已保留，请重试。');return pages;
 }
 const api={paginate,sentences};if(typeof module==='object'&&module.exports)module.exports=api;else root.xhsReflow=api;
})(typeof window==='object'?window:globalThis);
