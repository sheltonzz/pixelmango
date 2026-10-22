const fs=require('fs');
const path=require('path');
const root=path.join(__dirname,'../../templates');
const labels={h1:'# 标题',h2:'## 标题',p:'段落',quote:'引用',strong:'加粗',hr:'分隔线',imgPlaceholder:'图片占位'};
function loadGeneralThemes(){
 const themes=JSON.parse(fs.readFileSync(path.join(root,'styles.json'),'utf8'));
 for(const theme of Object.values(themes)){
  if(!theme.styleRulesFile)continue;
  const lines=fs.readFileSync(path.join(root,theme.styleRulesFile),'utf8').split('\n');
  for(const [key,label] of Object.entries(labels)){
   const line=lines.find(line=>line.startsWith(label+' →'));
   const style=line?.match(/style="([^"]+)"/)?.[1];
   if(!style)throw new Error('排版规则缺失：'+theme.styleRulesFile+' / '+label);
   theme[key]=style;
  }
 }
 return themes;
}
module.exports={loadGeneralThemes};
