const {randomUUID}=require('crypto');
const {EXPERT_TOOLS}=require('./registry');
const PLATFORMS=new Set(['shared','wechat','xiaohongshu']);
function createMemoryStore(db){
  db.exec('CREATE TABLE IF NOT EXISTS agent_memories (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,expert TEXT NOT NULL,content TEXT NOT NULL,source TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS agent_memories_owner ON agent_memories(user_id,expert);');
  const columns=new Set(db.prepare('PRAGMA table_info(agent_memories)').all().map(c=>c.name));
  for(const [name,definition] of [['platform',"TEXT NOT NULL DEFAULT 'shared'"],['source_ref',"TEXT NOT NULL DEFAULT ''"],['reason',"TEXT NOT NULL DEFAULT ''"]])if(!columns.has(name))db.exec(`ALTER TABLE agent_memories ADD COLUMN ${name} ${definition}`);
  db.exec("CREATE TABLE IF NOT EXISTS agent_memory_candidates (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,expert TEXT NOT NULL,platform TEXT NOT NULL,content TEXT NOT NULL,source TEXT NOT NULL,source_ref TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS agent_memory_candidates_owner ON agent_memory_candidates(user_id,status);");
  const validExpert=expert=>{if(expert!=='shared'&&!Object.hasOwn(EXPERT_TOOLS,expert))throw new Error('无效的专家');};
  const validPlatform=platform=>{if(!PLATFORMS.has(platform))throw new Error('无效的适用范围');};
  const normalize=value=>String(value||'').toLocaleLowerCase().replace(/[\s，。！？、,.!?：:；;“”"'‘’（）()\-]/g,'');
  const list=(userId,expert)=>expert?db.prepare('SELECT id,expert,platform,content,source,source_ref sourceRef,reason,created_at createdAt,updated_at updatedAt FROM agent_memories WHERE user_id=? AND (expert=? OR expert=?) ORDER BY updated_at DESC LIMIT 100').all(userId,expert,'shared'):db.prepare('SELECT id,expert,platform,content,source,source_ref sourceRef,reason,created_at createdAt,updated_at updatedAt FROM agent_memories WHERE user_id=? ORDER BY updated_at DESC LIMIT 100').all(userId);
  function save(userId,input,source='用户手动保存'){
    const expert=input.expert||'shared',platform=input.platform||'shared',content=String(input.content||'').trim();validExpert(expert);validPlatform(platform);
    if(!content||content.length>6000)throw new Error('记忆内容须为 1–6000 字');
    const now=new Date().toISOString(),sourceRef=String(input.sourceRef||'').slice(0,200),reason=String(input.reason||'').slice(0,300);
    if(input.id){const result=db.prepare('UPDATE agent_memories SET expert=?,platform=?,content=?,source=?,source_ref=?,reason=?,updated_at=? WHERE id=? AND user_id=?').run(expert,platform,content,source==='用户手动保存'?'用户编辑':source,sourceRef,reason,now,input.id,userId);if(!result.changes)throw new Error('记忆不存在');return input.id;}
    const duplicate=list(userId).find(m=>m.expert===expert&&m.platform===platform&&normalize(m.content)===normalize(content));if(duplicate)return duplicate.id;
    if(db.prepare('SELECT COUNT(*) count FROM agent_memories WHERE user_id=?').get(userId).count>=100)throw new Error('记忆已达 100 条，请整理后再保存');
    const id=randomUUID();db.prepare('INSERT INTO agent_memories(id,user_id,expert,platform,content,source,source_ref,reason,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,userId,expert,platform,content,source,sourceRef,reason,now,now);return id;
  }
  function candidates(userId,status='pending'){return db.prepare('SELECT id,expert,platform,content,source,source_ref sourceRef,status,created_at createdAt FROM agent_memory_candidates WHERE user_id=? AND status=? ORDER BY updated_at DESC LIMIT 30').all(userId,status);}
  function observe(userId,input){
    const expert=input.expert||'shared',platform=input.platform||'shared',content=String(input.content||'').trim().slice(0,500);validExpert(expert);validPlatform(platform);if(!content)return null;
    const existing=db.prepare("SELECT * FROM agent_memory_candidates WHERE user_id=? AND status IN ('observed','pending') AND expert=? AND platform=? ORDER BY updated_at DESC LIMIT 50").all(userId,expert,platform).find(row=>normalize(row.content)===normalize(content));
    const now=new Date().toISOString();if(existing){if(existing.source_ref!==input.sourceRef&&existing.status==='observed'){db.prepare("UPDATE agent_memory_candidates SET status='pending',updated_at=? WHERE id=?").run(now,existing.id);return {...existing,status:'pending'};}return existing;}
    const id=randomUUID();db.prepare('INSERT INTO agent_memory_candidates VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,userId,expert,platform,content,String(input.source||'用户反馈').slice(0,100),String(input.sourceRef||'').slice(0,200),input.status==='pending'?'pending':'observed',now,now);
    db.prepare("DELETE FROM agent_memory_candidates WHERE id IN (SELECT id FROM agent_memory_candidates WHERE user_id=? AND status='observed' ORDER BY updated_at DESC LIMIT -1 OFFSET 100)").run(userId);
    return {id,status:input.status==='pending'?'pending':'observed'};
  }
  function resolve(userId,id,accept){const row=db.prepare('SELECT * FROM agent_memory_candidates WHERE id=? AND user_id=? AND status=?').get(id,userId,'pending');if(!row)throw new Error('记忆建议不存在');if(accept)save(userId,{expert:row.expert,platform:row.platform,content:row.content,sourceRef:row.source_ref},'用户确认的反馈偏好');db.prepare('UPDATE agent_memory_candidates SET status=?,updated_at=? WHERE id=? AND user_id=?').run(accept?'accepted':'dismissed',new Date().toISOString(),id,userId);return candidates(userId);}
  function recall(userId,expert,options={}){
    const platform=options.platform||'shared',query=normalize(options.query||'');let remaining=6000;
    return list(userId,expert).filter(m=>m.platform==='shared'||m.platform===platform).map((m,index)=>{const value=normalize(m.content),pairs=new Set(Array.from({length:Math.max(0,value.length-1)},(_,i)=>value.slice(i,i+2)));let match=0;for(const pair of pairs)if(query.includes(pair))match++;return {m,score:Math.min(match,12)+(m.expert===expert?2:0)+(m.platform===platform?1:0)-index/100};}).sort((a,b)=>b.score-a.score).slice(0,24).map(({m})=>{const content=m.content.slice(0,remaining);remaining-=content.length;return {expert:m.expert,content};}).filter(m=>m.content);
  }
  return {list,save,candidates,observe,resolve,remove(userId,id){if(!db.prepare('DELETE FROM agent_memories WHERE user_id=? AND id=?').run(userId,id).changes)throw new Error('记忆不存在');},recall};
}
module.exports={createMemoryStore};
