(function(root){
 const base=value=>String(value||'').split(/\n【(?:所选视觉风格|页面布局|制作规则|配色方案)】/)[0];
 function impact(task,input){
  const note=input.note||task.note;
  const all=task.visualVersion!==2||task.mode!==input.mode||task.templateStyle!==(input.templateStyle||task.templateStyle)||(task.palette||'default')!==(input.palette||task.palette||'default');
  const pages=[];
  (task.note?.pages||[]).forEach((page,i)=>{
   const design=task.design?.pages[i]||{};
   const reuseOverlay=input.mode==='ai'&&task.productionType==='mixed'&&input.placements?.[i]==='overlay';
   if(all||!reuseOverlay&&(input.placements?.[i]??design.placement??'auto')!==(design.placement||'auto')||(input.mode==='ai-full'&&(input.densities?.[i]??design.density??'standard')!==(design.density||'standard'))||(input.layouts?.[i]??design.layout)!==design.layout||(input.prompts&&base(input.prompts[i])!==base(design.prompt))||(input.mode==='ai-full'&&JSON.stringify(page)!==JSON.stringify(note.pages[i])))pages.push(i);
  });
  const generated=pages.filter(i=>task.images?.[i]);
  return {pages,generated,cost:generated.length*3,all,copyChanged:JSON.stringify(note)!==JSON.stringify(task.note)};
 }
 if(typeof module==='object'&&module.exports)module.exports={impact};else root.xhsPlanImpact={impact};
})(typeof window==='undefined'?globalThis:window);
