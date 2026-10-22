const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createKnowledge,parseFile}=require('../server/agents/knowledge');
const {createChat}=require('../server/agents/chat');
const {createTools}=require('../server/agents/tools');
const {AsyncLocalStorage}=require('async_hooks');
const path=require('node:path');
function fixture(){const db=new DatabaseSync(':memory:');const kb=createKnowledge(db);const doc=kb.add('owner',{name:'活动方案',experts:['writer']});doc.status='ready';doc.text='匹克球活动的报名费用为99元，时间周四，地点朝阳公园。';kb.save(doc);return {db,kb,doc};}
test('knowledge retrieval enforces owner, assignment, enabled state, selected scope and replacement',()=>{
  const {db,kb,doc}=fixture();assert.equal(kb.search('owner','writer','报名费用').length,1);assert.equal(kb.search('other','writer','报名费用').length,0);assert.equal(kb.search('owner','chief','报名费用').length,0);assert.equal(kb.search('owner','writer','报名费用',[]).length,0);
  assert.throws(()=>kb.update('other',doc.id,{enabled:false}));assert.throws(()=>kb.remove('other',doc.id));
  kb.update('owner',doc.id,{enabled:false});assert.equal(kb.search('owner','writer','报名费用').length,0);
  kb.update('owner',doc.id,{enabled:true,experts:['shared']});assert.equal(kb.search('owner','chief','报名费用').length,1);
  const next=kb.owned('owner',doc.id);next.version++;next.text='新活动报名费用为免费。';kb.save(next);assert.match(kb.search('owner','writer','报名费用')[0].text,/免费/);kb.remove('owner',doc.id);assert.equal(kb.search('owner','writer','报名费用').length,0);db.close();
});
test('real text adapter supplies only assigned snippets and uses chat expert model',async()=>{
  const {db,kb}=fixture(),context=new AsyncLocalStorage(),original=global.fetch;const calls=[];
  const tools=createTools({knowledge:kb,requestContext:context,dataDir:path.resolve(__dirname,'../test-results/knowledge'),currentConfig:()=>({expertModels:{writer:{enabled:true,apiKey:'fake',apiUrl:'https://fixture.invalid',model:'writer-model'}}}),getTextConfig:()=>({apiKey:'fake',apiUrl:'https://fixture.invalid',model:'default-model'})});
  global.fetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push(body);return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:'已回答',invite:[],brief:''})}}]}));};
  try{await tools.withUser({id:'owner'},()=>tools.text('chat_writer',{query:'活动报名费用'}));await tools.withUser({id:'owner'},()=>tools.text('chat_reviewer',{query:'活动报名费用'}));assert.equal(calls[0].model,'writer-model');assert.equal(JSON.parse(calls[0].messages[1].content).knowledge.length,1);assert.equal(JSON.parse(calls[1].messages[1].content).knowledge.length,0);}
  finally{global.fetch=original;db.close();}
});
test('document worker parses UTF8 and DOCX and rejects invalid encoding/corrupt PDF',async()=>{
  assert.match(await parseFile({originalname:'a.txt',buffer:Buffer.from('活动报名费用99元')}),/99元/);
  const JSZip=require('jszip'),zip=new JSZip();zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>DOCX活动方案</w:t></w:r></w:p></w:body></w:document>');
  assert.match(await parseFile({originalname:'a.docx',buffer:await zip.generateAsync({type:'nodebuffer'})}),/DOCX活动方案/);
  const stream='BT /F1 18 Tf 50 700 Td (Knowledge PDF fixture) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let pdf='%PDF-1.4\n',offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n ').join('\n')}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  assert.match(await parseFile({originalname:'valid.pdf',buffer:Buffer.from(pdf)}),/Knowledge PDF fixture/);
  await assert.rejects(parseFile({originalname:'a.txt',buffer:Buffer.from([0xff,0xfe,0xff])}));await assert.rejects(parseFile({originalname:'a.pdf',buffer:Buffer.from('invalid')}));
});
const done=async(chat,id)=>{for(let i=0;i<200;i++){const c=chat.owned('owner',id);if(c.status!=='running')return c;await new Promise(r=>setTimeout(r,5));}throw new Error('chat timeout');};
test('chat search covers messages, renamed titles persist, and old document scopes become automatic',async()=>{
  const {db,kb}=fixture();
  db.exec('CREATE TABLE agent_chats(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,updated_at TEXT NOT NULL,payload TEXT NOT NULL)');
  const old={id:'old-chat',userId:'owner',platform:'wechat',name:'旧会话',status:'idle',knowledgeIds:[],messages:[{id:'old-message',expert:'user',at:new Date().toISOString(),text:'讨论品牌定位',status:'done'}]};
  db.prepare('INSERT INTO agent_chats VALUES(?,?,?,?)').run(old.id,old.userId,new Date().toISOString(),JSON.stringify(old));
  const billing={reserveCredits:()=>({}),settleCredits:()=>{}};
  const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>f(),withProgress:(n,f)=>f(),text:async()=>({reply:'收到',invite:[],brief:''})};
  const chat=createChat({db,knowledge:kb,billing,tools});
  assert.equal(chat.owned('owner','old-chat').knowledgeIds,null);
  assert.equal(chat.list('owner','品牌')[0].matchMessageId,'old-message');
  assert.equal(chat.list('other','品牌').length,0);
  const room=chat.create('owner');chat.update('owner',room.id,{name:'我的专属讨论'});
  chat.send({id:'owner'},room.id,{text:'首条消息',experts:[],requestId:'first-message-001'});await done(chat,room.id);
  assert.equal(chat.owned('owner',room.id).name,'我的专属讨论');
  assert.equal(chat.list('owner','专属').length,1);
  db.close();
});
test('stopping chat aborts active text, refunds unused experts and permits another turn',async()=>{
  const {db,kb}=fixture(),context=new AsyncLocalStorage(),settled=[];let calls=0;
  const billing={reserveCredits:()=>({}),settleCredits:(r,ok)=>settled.push(ok)};
  const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>f(),withProgress:(n,f)=>f(),withCancellation:(s,f)=>context.run(s,f),text:async()=>{calls++;if(calls>1)return {reply:'继续',invite:[],brief:''};const signal=context.getStore();await new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});}};
  const chat=createChat({db,knowledge:kb,billing,tools,engine:{}}),user={id:'owner'},c=chat.create(user.id);
  chat.send(user,c.id,{text:'测试停止',experts:['writer','reviewer'],requestId:'stop-test-001'});
  assert.throws(()=>chat.stop({id:'other'},c.id));chat.stop(user,c.id);
  const stopped=await done(chat,c.id);assert.equal(stopped.messages.at(-1).status,'stopped');assert.equal(calls,1);assert.deepEqual(settled,[false,false]);
  chat.send(user,c.id,{text:'继续',experts:['writer'],requestId:'stop-test-002'});
  assert.equal((await done(chat,c.id)).messages.at(-1).text,'继续');db.close();
});
test('chat invokes mentioned experts in order, deduplicates sends and refunds failures',async()=>{
  const {db,kb}=fixture(),calls=[],inputs=[],settled=[];let available=20;
  const billing={reserveCredits:(u,c)=>{if(available<c)throw new Error('余额不足');available-=c;return {id:Math.random(),cost:c};},settleCredits:(r,ok)=>{settled.push(ok);if(!ok)available+=r.cost;}};
  const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>f(),withProgress:(n,f)=>f(),catalog:()=>({covers:[],layouts:[]}),text:async(role,input)=>{calls.push(role);inputs.push(input);if(role==='chat_reviewer')throw new Error('模拟失败');return {reply:'回答',invite:['writer','visual'],brief:role==='chat_chief'?'按照活动方案撰写实际宣传文案':''};}};
  const chat=createChat({db,knowledge:kb,billing,tools,engine:{create:(u,i)=>({id:'task',...i}),owned:()=>({id:'task'})}});const user={id:'owner'};let c=chat.create('owner');
  const input={text:'@内容作者 @审稿编辑 检查活动文案',experts:['writer','reviewer'],confirmedCost:2,requestId:'request-001'};
  chat.send(user,c.id,input);chat.send(user,c.id,input);c=await done(chat,c.id);assert.deepEqual(calls,['chat_writer','chat_reviewer']);assert.equal(available,19);assert.equal(c.messages.filter(m=>m.expert==='user').length,1);assert.equal(c.messages.at(-1).status,'failed');assert.throws(()=>chat.owned('other',c.id));
  calls.length=0;chat.send(user,c.id,{text:'写活动宣传文案',experts:[],confirmedCost:3,requestId:'request-002'});c=await done(chat,c.id);assert.deepEqual(calls,['chat_chief','chat_writer','chat_visual']);const brief=c.messages.find(m=>m.brief);assert.equal(chat.createTask(user,c.id,{messageId:brief.id,confirmed:true,budget:20}).id,'task');assert.equal(chat.createTask(user,c.id,{messageId:brief.id,confirmed:true}).id,'task');
  assert.deepEqual(inputs[0].peerReplies,[]);
  assert.deepEqual(inputs[1].peerReplies,[{expert:'writer',text:'回答'}]);
  assert.deepEqual(inputs[2].peerReplies,[],'new user turn must not treat old replies as current-turn peers');
  assert.deepEqual(inputs[4].peerReplies.map(p=>p.expert),['chief','writer']);
  assert.doesNotThrow(()=>chat.send(user,c.id,{...input,requestId:'request-003',confirmedCost:1}));await done(chat,c.id);db.close();
});
test('body image publishes its plan before generation, stops after one call, and resets on a new message',async()=>{
 const {db,kb}=fixture();let balance=30,imageCalls=0,textCalls=0,chat,room;
 const billing={reserveCredits:(u,c)=>{balance-=c;return {cost:c};},settleCredits:(r,ok)=>{if(!ok)balance+=r.cost;}};
 const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>f(),withProgress:(n,f)=>f(),catalog:()=>({covers:[]}),text:async()=>{textCalls++;return {reply:'我会按照水彩风格生成一张森林步道图。',toolCall:{name:'body_image',arguments:{prompt:'水彩风格，森林步道，横版'}},invite:[],brief:''};},image:async()=>{imageCalls++;const current=chat.owned('owner',room.id).messages.at(-1);assert.equal(current.status,'running');assert.match(current.text,/水彩风格/);assert.match(current.text,/本次只生成 1 张/);return {name:'fixture.png',mime:'image/png'};}};
 chat=createChat({db,knowledge:kb,billing,tools});room=chat.create('owner');
 for(let i=0;i<2;i++){chat.send({id:'owner'},room.id,{text:'生成正文配图',experts:['visual'],requestId:'single-image-'+i});const result=await done(chat,room.id);assert.equal(result.messages.at(-1).artifacts.length,1);assert.match(result.messages.at(-1).text,/已生成 1 张/);}
 assert.equal(imageCalls,2);assert.equal(textCalls,2,'no paid model continuation after successful image');assert.equal(balance,22);db.close();
});

test('failed image is refunded and never retried automatically',async()=>{
 const {db,kb}=fixture();let balance=10,imageCalls=0,textCalls=0;
 const billing={reserveCredits:(u,c)=>{balance-=c;return {cost:c};},settleCredits:(r,ok)=>{if(!ok)balance+=r.cost;}};
 const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>f(),withProgress:(n,f)=>f(),catalog:()=>({covers:[]}),text:async()=>{textCalls++;return {reply:'我会按水彩风格生成树林。',toolCall:{name:'body_image',arguments:{prompt:'水彩树林'}},invite:[],brief:''};},image:async()=>{imageCalls++;throw new Error('模型拒绝请求');}};
 const chat=createChat({db,knowledge:kb,billing,tools}),room=chat.create('owner');chat.send({id:'owner'},room.id,{text:'生成正文配图',experts:['visual'],requestId:'failed-image-01'});const result=await done(chat,room.id);
 assert.equal(imageCalls,1);assert.equal(textCalls,1);assert.equal(balance,9);assert.match(result.messages.at(-1).text,/本轮不会自动重试/);assert.equal(result.messages.at(-1).artifacts,undefined);db.close();
});

test('chief without delegates charges one credit',async()=>{
  const {db,kb}=fixture();let balance=3;
  const billing={reserveCredits:(u,c)=>{balance-=c;return {cost:c};},settleCredits:(r,ok)=>{if(!ok)balance+=r.cost;}};
  const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>f(),withProgress:(n,f)=>f(),text:async()=>({reply:'需要什么帮助？',invite:[],brief:''})};
  const c=createChat({db,knowledge:kb,billing,tools});const room=c.create('owner');c.send({id:'owner'},room.id,{text:'你好',experts:[],confirmedCost:3,requestId:'hello-001'});await done(c,room.id);assert.equal(balance,2);db.close();
});
