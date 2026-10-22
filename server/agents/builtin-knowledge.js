const fs=require('node:fs');
const path=require('node:path');
const {chunks,terms}=require('./knowledge-chunks');
const root=path.join(__dirname,'builtin/xiaohongshu');
const manifest=require('./builtin/xiaohongshu/manifest.json');
const experts=[...new Set(manifest.documents.flatMap(d=>d.experts))];
const documents=manifest.documents.filter(d=>d.kind==='reference').map(d=>{
  const text=fs.readFileSync(path.join(root,d.file),'utf8');
  return {...d,text,parts:chunks(text).map(c=>({...c,tokens:new Set(terms(c.headingPath.join(' ')+' '+c.text))}))};
});
// Server-only reference context; never register these documents in the user document store.
function builtinKnowledge(expert,query){
  const assigned=documents.filter(d=>d.experts.includes(expert));
  if(!assigned.length)return [];
  const required=assigned.filter(d=>(expert==='xhs_designer'&&d.id==='image-guide')||(expert==='xhs_coach'&&d.id==='ip-card')||(['xhs_writer','xhs_publisher'].includes(expert)&&d.id==='operations-basics'));
  const tokens=terms(query).slice(0,100);
  const matches=assigned.filter(d=>!required.includes(d)).flatMap(d=>d.parts.map(c=>({d,c,score:tokens.filter(t=>c.tokens.has(t)).length})))
    .filter(r=>r.score>0).sort((a,b)=>b.score-a.score).slice(0,4);
  return [...required.map(d=>({name:d.name,text:d.text})),...matches.map(({d,c})=>({name:d.name,headingPath:c.headingPath,text:c.text}))];
}
module.exports={builtinKnowledge,experts};
