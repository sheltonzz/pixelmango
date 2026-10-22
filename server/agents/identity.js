const fs=require('node:fs');
const path=require('node:path');
const {EXPERT_TOOLS}=require('./registry');

// Load all identities at startup so missing files fail before a paid model request.
const identities=Object.fromEntries(Object.keys(EXPERT_TOOLS).map(expert=>{
  const content=fs.readFileSync(path.join(__dirname,'identities',expert,'identity.md'),'utf8').trim();
  if(!content)throw new Error(`专家身份文件为空：${expert}`);
  return [expert,content];
}));
function expertIdentity(expert){
  if(!Object.hasOwn(identities,expert))throw new Error('无效的专家身份');
  return identities[expert];
}
module.exports={expertIdentity};
