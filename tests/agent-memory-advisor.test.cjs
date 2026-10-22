const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createMemoryStore}=require('../server/agents/memory');
const {createMemoryAdvisor}=require('../server/agents/memory-advisor');

function fixture(){
  const db=new DatabaseSync(':memory:'),memory=createMemoryStore(db);
  const advisor=createMemoryAdvisor({memory,tools:{withUser:(_user,work)=>work()},getTextConfig:()=>({apiUrl:'https://example.invalid/chat',apiKey:'test',model:'test'})});
  return {db,memory,advisor};
}
test('existing memory rows migrate without losing content',()=>{
  const db=new DatabaseSync(':memory:');
  try{db.exec('CREATE TABLE agent_memories (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,expert TEXT NOT NULL,content TEXT NOT NULL,source TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)');db.prepare('INSERT INTO agent_memories VALUES(?,?,?,?,?,?,?)').run('old','alice','shared','文风克制','原有记忆','2026-01-01','2026-01-01');const memory=createMemoryStore(db);assert.equal(memory.list('alice')[0].content,'文风克制');assert.equal(memory.list('alice')[0].platform,'shared');}finally{db.close();}
});
async function withDecision(decision,work){const previous=global.fetch;global.fetch=async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(decision)}}]})});try{return await work();}finally{global.fetch=previous;}}

test('memory advisor saves explicit stable preference with platform and source; one-off changes remain local',async()=>{
  const {db,memory,advisor}=fixture(),user={id:'alice'};
  try{
    const saved=await withDecision({action:'save',content:'公众号标题避免感叹号',expert:'writer',platform:'wechat',confidence:'high',reason:'长期要求'},()=>advisor.consider(user,{text:'以后公众号标题不要使用感叹号',platform:'wechat',sourceRef:'task:1:revision:1'}));
    assert.equal(saved.action,'saved');assert.equal(memory.list('alice')[0].sourceRef,'task:1:revision:1');
    assert.equal(memory.recall('alice','writer',{platform:'wechat'}).length,1);
    assert.equal(memory.recall('alice','xhs_writer',{platform:'xiaohongshu'}).length,0);
    const oneOff=await withDecision({action:'save',content:'本次标题改成问句',expert:'writer',platform:'wechat',confidence:'high'},()=>advisor.consider(user,{text:'这篇标题改成问句',platform:'wechat'}));
    assert.equal(oneOff.action,'skip');assert.equal(memory.list('alice').length,1);
  }finally{db.close();}
});

test('memory advisor suggests uncertain preferences and can replace a conflicting entry only for its owner',async()=>{
  const {db,memory,advisor}=fixture(),user={id:'alice'};
  try{
    const suggested=await withDecision({action:'suggest',content:'小红书笔记少用营销话术',expert:'xhs_writer',platform:'xiaohongshu',confidence:'medium'},()=>advisor.consider(user,{text:'笔记少用营销话术',platform:'xiaohongshu',sourceRef:'chat:1:message:1'}));
    assert.equal(suggested.action,'suggested');assert.equal(memory.list('alice').length,0);
    assert.equal(memory.candidates('alice').length,1);memory.resolve('alice',suggested.id,true);
    assert.equal(memory.list('alice').length,1);assert.equal(memory.candidates('alice').length,0);
    const old=memory.list('alice')[0];
    const updated=await withDecision({action:'save',content:'小红书笔记可以适度使用营销话术',expert:'xhs_writer',platform:'xiaohongshu',replaceId:old.id,confidence:'high'},()=>advisor.consider(user,{text:'以后可以适度使用营销话术',platform:'xiaohongshu',sourceRef:'chat:2:message:1'}));
    assert.equal(updated.action,'updated');assert.equal(memory.list('alice').length,1);
    assert.match(memory.list('alice')[0].content,/可以适度/);
    assert.equal(memory.list('bob').length,0);
    assert.throws(()=>memory.resolve('bob',suggested.id,true),/不存在/);
  }finally{db.close();}
});

test('memory advisor excludes guests and sensitive text; model outage keeps explicit instructions available',async()=>{
  const {db,memory,advisor}=fixture(),previous=global.fetch;
  try{
    assert.equal((await advisor.consider({id:'guest',isGuest:true},{text:'以后都用短句'})).action,'skip');
    assert.equal((await advisor.consider({id:'alice'},{text:'记住我的 API Key 是 12345'})).action,'skip');
    global.fetch=async()=>{throw new Error('offline');};
    const result=await advisor.consider({id:'alice'},{text:'以后写作使用短句',platform:'wechat',sourceRef:'task:3:revision:1'});
    assert.equal(result.action,'saved');assert.equal(memory.list('alice').length,1);
  }finally{global.fetch=previous;db.close();}
});
