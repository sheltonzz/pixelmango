const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {AsyncLocalStorage}=require('node:async_hooks');
const {createMemoryStore}=require('../server/agents/memory');
const {createTools}=require('../server/agents/tools');
test('memories are owned by account, scoped to expert, editable, removable and deduplicated',()=>{
 const db=new DatabaseSync(':memory:'),memory=createMemoryStore(db);
 const shared=memory.save('alice',{expert:'shared',content:'品牌语气克制'}),own=memory.save('alice',{expert:'writer',content:'短句优先'});
 memory.save('bob',{expert:'shared',content:'其他账号的资料'});
 assert.equal(memory.save('alice',{expert:'shared',content:'品牌语气克制'}),shared);
 assert.equal(memory.recall('alice','writer').length,2);assert.equal(memory.recall('alice','reviewer').length,1);
 assert.throws(()=>memory.save('bob',{id:own,content:'越权修改'}),/不存在/);assert.throws(()=>memory.remove('bob',shared),/不存在/);
 memory.save('alice',{id:own,expert:'reviewer',content:'检查数据年份'});assert.equal(memory.recall('alice','writer').length,1);
 memory.remove('alice',shared);assert.equal(memory.recall('alice','writer').length,0);assert.equal(memory.list('bob').length,1);
 assert.throws(()=>memory.save('alice',{expert:'__proto__',content:'invalid'}),/无效/);db.close();
});
test('subtasks select their expert model and receive only account/shared/expert memories',async()=>{
 const db=new DatabaseSync(':memory:'),memory=createMemoryStore(db),requestContext=new AsyncLocalStorage();
 const config={expertModels:{writer:{enabled:true,apiUrl:'https://writer.invalid',apiKey:'writer-key',model:'writer-own'},reviewer:{enabled:true,apiUrl:'https://reviewer.invalid',apiKey:'review-key',model:'review-own'}}};
 const tools=createTools({dataDir:path.resolve(__dirname,'../test-results/experts'),requestContext,memory,currentConfig:()=>config,getTextConfig:()=>({apiUrl:'https://default.invalid',apiKey:'default-key',model:'default'})});
 memory.save('alice',{expert:'shared',content:'共同偏好'});memory.save('alice',{expert:'writer',content:'作者专属'});memory.save('bob',{expert:'shared',content:'不可泄漏'});
 const requests=[],original=global.fetch;
 global.fetch=async(url,options)=>{const body=JSON.parse(options.body);requests.push({url,body});const output=body.model==='writer-own'?{title:'独立作者标题'}:body.model==='review-own'?{approved:true,summary:'通过',issues:[]}:{styleId:'general:business',reason:'结构清楚'};return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(output)}}]}));};
 try{
  await tools.withUser({id:'alice'},async()=>{await tools.text('title_editor',{});await tools.text('reviewer',{});await tools.text('publisher',{});});
  assert.deepEqual(requests.map(r=>r.url),['https://writer.invalid','https://reviewer.invalid','https://default.invalid']);
  const prefs=requests.map(r=>JSON.parse(r.body.messages[1].content).longTermPreferences);
  assert.equal(prefs[0].length,2);assert.equal(prefs[1].length,1);assert.ok(!JSON.stringify(prefs).includes('不可泄漏'));
  config.expertModels.writer.enabled=false;await tools.withUser({id:'bob'},()=>tools.text('publisher',{}));
  assert.equal(JSON.parse(requests.at(-1).body.messages[1].content).longTermPreferences[0].content,'不可泄漏');
  assert.equal(tools.remember({id:'alice'},{feedback:'只修改这次的标题'},'feedback'),false);
  assert.equal(tools.remember({id:'alice'},{feedback:'以后标题不要使用感叹号'},'feedback'),true);
  assert.equal(tools.remember({id:'guest',isGuest:true},{brand:'不保存访客'},'brand'),false);
 }finally{global.fetch=original;db.close();}
});
