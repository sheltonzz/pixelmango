(function(root){
 const sizes={'1:1':'2048*2048','3:4':'1728*2304','4:3':'2304*1728','9:16':'1440*2560','16:9':'2560*1440','2:1':'2880*1440','1:2':'1440*2880','2.35:1':'3008*1280'};
 function detect(prompt){
  const found=new Set(),unsupported=new Set();
  for(const match of prompt.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*[:：]\s*(\d+(?:\.\d+)?)(?![\d.])/g)){
   const value=Number(match[1])/Number(match[2]);
   const ratio=Object.keys(sizes).find(key=>{const [w,h]=key.split(':').map(Number);return Math.abs(w/h-value)<0.00001;});
   if(ratio)found.add(ratio);
   else if(/比例|画布|横版|竖版|aspect\s*ratio|canvas\s*(?:format)?/i.test(prompt.slice(Math.max(0,match.index-25),match.index)))unsupported.add(match[0]);
  }
  return {ratios:[...found],unsupported:[...unsupported]};
 }
 function resolve(prompt,fallback,override){
  if(override&&sizes[override])return {ratio:override};
  const {ratios,unsupported}=detect(prompt);
  if(unsupported.length)return {error:'提示词包含暂不支持的比例 '+unsupported.join('、')+'，请修改提示词或选择本次生成比例。'};
  if(ratios.length>1)return {error:'提示词出现多个比例（'+ratios.join('、')+'），请统一提示词或选择本次生成比例。'};
  return {ratio:ratios[0]||fallback||'1:1'};
 }
 const api={sizes,detect,resolve};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.TemplateImageRatio=api;
})(typeof globalThis==='object'?globalThis:this);
