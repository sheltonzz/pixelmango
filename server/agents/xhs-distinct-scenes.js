// Compare the scene descriptions, before the shared style and production rules are appended.
function grams(value){
 const chars=Array.from(value.toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,''));
 return new Set(chars.length<2?chars:chars.slice(1).map((c,i)=>chars[i]+c));
}
function alike(a,b){
 const x=grams(a),y=grams(b);
 let common=0;for(const pair of x)if(y.has(pair))common++;
 return common>0 && 2*common/(x.size+y.size)>=0.78;
}
async function repair(pages,rewrite,copy){
 const indices=[],kept=[];
 pages.forEach((page,i)=>{if(kept.some(p=>alike(p,page.prompt)))indices.push(i);else kept.push(page.prompt);});
 if(!indices.length)return;
 const replacements=await rewrite(indices);
 indices.forEach((i,k)=>{
  const candidate=replacements[k].prompt;
  const prompt=kept.some(p=>alike(p,candidate))
   ? '围绕本页内容设计独立画面：'+copy[i].heading+'。正文依据：'+copy[i].body+'。提取最能解释本页的一处动作或物件关系，作为画面焦点；不绘制正文。'
   : candidate;
  pages[i].prompt=prompt;kept.push(prompt);
 });
}
module.exports={repair};
