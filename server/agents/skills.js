const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {EXPERT_TOOLS,TOOL_CATALOG}=require('./registry');
const defaultExperts=id=>['writer--humanize','writer--plain','writer--titles'].includes(id)?['writer','xhs_writer']:['visual--activity-poster','visual--product-poster'].includes(id)?['visual','xhs_designer']:[id.split('--')[0]];
const fail=message=>Object.assign(new Error(message),{status:400});
// Deliberately small frontmatter grammar: strings and inline arrays, no executable YAML.
function parse(markdown){
  if(typeof markdown!=='string'||Buffer.byteLength(markdown,'utf8')>40000)throw fail('技能文档不能超过 40KB');
  const match=markdown.replace(/^\uFEFF/,'').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]+)$/);
  if(!match)throw fail('请保留文档顶部的 --- 元信息区和技能正文');
  const meta={};
  for(const line of match[1].split(/\r?\n/)){if(!line.trim())continue;const m=line.match(/^([a-zA-Z]+):\s*(.*?)\s*$/);if(!m)throw fail('元信息请使用 name、description、tools，每项一行');if(!['name','description','tools'].includes(m[1]))throw fail('不支持的元信息字段：'+m[1]);if(Object.hasOwn(meta,m[1]))throw fail('重复的元信息字段');meta[m[1]]=m[2];}
  const scalar=s=>{if(!s)return '';if(s.startsWith('"')){try{return JSON.parse(s);}catch{throw fail('双引号文本格式错误');}}return s.replace(/^'(.*)'$/,'$1');};
  const name=scalar(meta.name),description=scalar(meta.description);
  if(typeof name!=='string'||!name.trim()||name.length>80||typeof description!=='string'||!description.trim()||description.length>500)throw fail('请填写名称（最多80字）和用途（最多500字）');
  if(!/^\[.*\]$/.test(meta.tools||''))throw fail('tools 请使用行内数组，例如 [knowledge, search]');
  const tools=[...new Set(meta.tools.slice(1,-1).split(',').map(s=>scalar(s.trim())).filter(Boolean))];
  if(tools.length>20||tools.some(t=>typeof t!=='string'||!/^\w{1,60}$/.test(t)))throw fail('工具名称格式无效');
  if(!match[2].trim())throw fail('请填写技能步骤');
  return {name:name.trim(),description:description.trim(),tools,body:match[2].trim()};
}
function builtinReferences(id){
 const manifest=path.join(__dirname,'skills',id,'references.json');if(!fs.existsSync(manifest))return '';
 const root=path.resolve(__dirname,'../../skills');
 return JSON.parse(fs.readFileSync(manifest,'utf8')).map(ref=>{const file=path.resolve(root,ref);if(!file.startsWith(root+path.sep))throw fail('无效参考文件');return '\n\n## 内置参考方法（当前步骤输出格式优先）\n'+fs.readFileSync(file,'utf8');}).join('');
}
function builtinInstructions(id){
 if(!/^[\w-]+$/.test(id))throw fail('技能不存在');
 const markdown=fs.readFileSync(path.join(__dirname,'skills',id,'SKILL.md'),'utf8');
 return parse(markdown).body+builtinReferences(id);
}
function listBuiltins(){return fs.readdirSync(path.join(__dirname,'skills'),{withFileTypes:true}).filter(f=>f.isDirectory()&&fs.existsSync(path.join(path.join(__dirname,'skills'),f.name,'SKILL.md'))).map(f=>{const id=f.name;const markdown=fs.readFileSync(path.join(path.join(__dirname,'skills'),id,'SKILL.md'),'utf8');return {id,builtin:true,enabled:true,experts:defaultExperts(id),version:1,markdown,...parse(markdown)};});}
function createSkills(db,dataDir){
  const builtinDir=path.join(__dirname,'skills');
  const userRoot=path.join(dataDir,'agent-skills');fs.mkdirSync(userRoot,{recursive:true});
  db.exec('CREATE TABLE IF NOT EXISTS agent_skills(user_id TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(user_id,id))');
  const dir=userId=>path.join(userRoot,createHash('sha256').update(String(userId)).digest('hex'));
  const file=(userId,id)=>{if(!/^[\w-]{1,100}$/.test(id))throw fail('技能不存在');return path.join(dir(userId),id,'SKILL.md');};
  // Migrate only recorded user skills; preserve IDs, assignments and versions.
  for(const row of db.prepare('SELECT user_id,id,payload FROM agent_skills').all()){
    if(JSON.parse(row.payload).builtin)continue;
    const target=file(row.user_id,row.id),legacy=path.join(dir(row.user_id),row.id+'.md');
    if(!fs.existsSync(legacy))continue;
    if(fs.existsSync(target)){
      if(!fs.readFileSync(target).equals(fs.readFileSync(legacy)))throw new Error('技能迁移发现不同版本，请保留并核对文件：'+legacy);
      fs.unlinkSync(legacy);
    }else{fs.mkdirSync(path.dirname(target),{recursive:true});fs.renameSync(legacy,target);}
  }
  const builtins=listBuiltins;
  const states=userId=>new Map(db.prepare('SELECT id,payload FROM agent_skills WHERE user_id=?').all(userId).map(r=>[r.id,JSON.parse(r.payload)]));
  function all(userId){const state=states(userId);return [...builtins().map(s=>({...s,...state.get(s.id)})),...[...state].filter(([,s])=>!s.builtin).map(([id,s])=>{const markdown=fs.readFileSync(file(userId,id),'utf8');return {...s,id,markdown,...parse(markdown)};})];}
  const owned=(userId,id)=>{const s=all(userId).find(s=>s.id===id);if(!s)throw fail('技能不存在');return s;};
  const assignments=experts=>{if(!Array.isArray(experts)||experts.some(e=>!Object.hasOwn(EXPERT_TOOLS,e)))throw fail('请选择有效专家');return [...new Set(experts)];};
  const put=(userId,id,state)=>db.prepare('INSERT INTO agent_skills VALUES(?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET payload=excluded.payload').run(userId,id,JSON.stringify(state));
  const cache=new Map();
  return {all,owned,
    save(userId,input,id){
      const old=id?owned(userId,id):null;
      if(!old&&all(userId).filter(s=>!s.builtin).length>=100)throw fail('最多保存100个自定义技能');
      if(old&&input.version!==old.version)throw fail('技能已被修改，请重新打开后再保存');
      if(old?.builtin&&input.markdown!==undefined)throw fail('内置技能请复制后修改');
      const experts=assignments(input.experts??old?.experts??[]),enabled=input.enabled===undefined?(old?.enabled??true):input.enabled===true;
      const key=id||randomUUID();
      if(!old?.builtin){const markdown=input.markdown??old?.markdown;parse(markdown);const target=file(userId,key),temp=target+'.'+randomUUID()+'.tmp';fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(temp,markdown,'utf8');fs.renameSync(temp,target);}
      put(userId,key,{builtin:old?.builtin||false,experts,enabled,version:(old?.version||0)+1,updatedAt:new Date().toISOString()});cache.clear();return owned(userId,key);
    },
    remove(userId,id){const s=owned(userId,id);if(s.builtin)throw fail('内置技能只能停用');const target=file(userId,id);fs.rmSync(target,{force:true});if(fs.readdirSync(path.dirname(target)).length===0)fs.rmdirSync(path.dirname(target));db.prepare('DELETE FROM agent_skills WHERE user_id=? AND id=?').run(userId,id);cache.clear();},
    describe(userId,ready={}){return all(userId).map(s=>{const {body,...out}=s;return {...out,tools:s.tools.map(id=>({id,name:TOOL_CATALOG[id]?.name||id,known:Boolean(TOOL_CATALOG[id]),ready:ready[id]!==false&&Boolean(TOOL_CATALOG[id])})),blockedExperts:s.experts.filter(e=>s.tools.some(t=>!EXPERT_TOOLS[e].includes(t)&&!(t==='search'&&EXPERT_TOOLS[e].includes('review_search'))))};});},
    async select(userId,expert,query,available,choose,progress){
      const assigned=all(userId).filter(s=>s.enabled&&s.experts.includes(expert));
      const eligible=assigned.filter(s=>s.tools.every(t=>available.includes(t)));
      for(const s of assigned.filter(s=>!eligible.includes(s)))progress('技能暂不可用：'+s.name+' · 当前场景缺少所需工具');
      if(!eligible.length)return [];
      const catalog=eligible.map(({id,name,description,version})=>({id,name,description,version}));
      const key=createHash('sha256').update(JSON.stringify([userId,expert,query,catalog])).digest('hex');
      let ids=cache.get(key)?.expires>Date.now()?cache.get(key).ids:null;
      if(!ids){const picked=await choose(catalog);if(!Array.isArray(picked)||picked.some(id=>!catalog.some(s=>s.id===id)))throw fail('技能选择返回了无效结果');ids=[...new Set(picked)].slice(0,3);if(cache.size>=100)cache.clear();cache.set(key,{ids,expires:Date.now()+300000});}
      return ids.map(id=>{const s=eligible.find(s=>s.id===id);progress(`使用技能：${s.name} · V${s.version}`);return {id,name:s.name,version:s.version,instructions:s.body+(s.builtin?builtinReferences(s.id):'')};});
    }
  };
}
function mountSkills(app,{skills,route,ready}){
  const check=req=>{if(!req.authUser||req.authUser.isGuest)throw fail('请登录正式账户后管理技能');return req.authUser.id;};
  app.get('/api/agents/skills',route(req=>skills.describe(check(req),ready(req.authUser))));
  app.post('/api/agents/skills',route(req=>skills.save(check(req),req.body||{})));
  app.post('/api/agents/skills/:id',route(req=>skills.save(check(req),req.body||{},req.params.id)));
  app.post('/api/agents/skills/:id/delete',route(req=>{skills.remove(check(req),req.params.id);return {deleted:true};}));
}
module.exports={listBuiltins,parse,createSkills,mountSkills,builtinInstructions};
