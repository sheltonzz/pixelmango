const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../references/visual-design');
const catalog=require('../references/visual-design/index.json');
function selectVisualReferences(query,includeGuide=true){
 const matched=catalog.map(item=>({...item,score:(String(query||'').match(new RegExp(item.keywords,'gi'))||[]).length})).filter(x=>x.score).sort((a,b)=>b.score-a.score).slice(0,2);
 return [...(includeGuide?[{id:'image-guide',name:'通用图片生成规范',content:fs.readFileSync(path.join(__dirname,'../../../builtin/xiaohongshu/image-guide.md'),'utf8')}]:[]),...matched.map(item=>({id:item.id,name:item.name+'视觉参考',content:fs.readFileSync(path.join(root,item.id+'.md'),'utf8')}))];
}
module.exports={selectVisualReferences};
