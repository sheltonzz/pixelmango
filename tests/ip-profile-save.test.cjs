const test=require('node:test'),assert=require('node:assert/strict');
const {fields,toMarkdown,fromMarkdown}=require('../server/agents/ip-profile');
const {DatabaseSync}=require('node:sqlite');
const {createXhs}=require('../server/agents/xiaohongshu');
const card=Object.fromEntries(fields.map(([key,title])=>[key,key==='name'?'测试定位':title+'第一段\n\n第二段\n- 保留条目']));
test('profile markdown preserves every field and multiline paragraphs',()=>{
 assert.deepEqual(fromMarkdown(toMarkdown(card)),card);
 assert.deepEqual(fromMarkdown(toMarkdown(card).replace('## 我是谁','## 人设').replace('## 内容方向','## 方向与栏目')),card);
});
test('confirm profile persists full card and version without model calls',()=>{
 const db=new DatabaseSync(':memory:');try{
 const service=createXhs({db,tools:{},billing:{}}),user={id:'fixture-user'};
 const p=service.createProfile(user);p.status='awaiting_confirmation';p.draft=card;
 db.prepare('UPDATE xhs_records SET payload=? WHERE id=?').run(JSON.stringify(p),p.id);
 const saved=service.confirmProfile(user,p.id,{confirmed:true,markdown:toMarkdown(card)});
 assert.equal(saved.status,'confirmed');assert.equal(saved.draft,null);assert.deepEqual(saved.card,card);assert.equal(saved.versions.length,1);
 const stored=JSON.parse(db.prepare('SELECT payload FROM xhs_records WHERE id=?').get(p.id).payload);
 assert.deepEqual(stored.card,card);assert.deepEqual(fromMarkdown(stored.profileMarkdown),card);
 }finally{db.close();}
});
