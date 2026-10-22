const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const express=require('express'),{DatabaseSync}=require('node:sqlite');
const {createChat,mountChat}=require('../server/agents/chat');
test('chat downloads preserve images and reports and enforce account ownership',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mango-download-')),file=path.join(root,'sample.png');
 const bytes=Buffer.from('89504e470d0a1a0a','hex');fs.writeFileSync(file,bytes);
 const db=new DatabaseSync(':memory:');
 const chat=createChat({db,tools:{assetPath:()=>file}}),room=chat.create('owner');
 room.messages=[{artifacts:[{id:'image',kind:'image',mime:'image/png',name:'sample.png'},{id:'chart',kind:'chart',title:'点赞对比',html:'<!doctype html><h1>点赞对比</h1>'},{id:'report',kind:'html',title:'热点报告',html:'<h1>热点报告</h1>'}]}];
 db.prepare('UPDATE agent_chats SET payload=? WHERE id=?').run(JSON.stringify(room),room.id);
 const app=express();app.use((req,res,next)=>{req.authUser={id:req.headers['x-test-user']||'owner'};next();});mountChat(app,{chat,route:fn=>(req,res)=>res.json(fn(req))});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const url=id=>`http://127.0.0.1:${server.address().port}/api/chats/${room.id}/artifacts/${id}`;
 try{
  let response=await fetch(url('image')+'?download=1');assert.equal(response.status,200);assert.match(response.headers.get('content-disposition'),/^attachment;.*\.png/);assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  for(const id of ['chart','report']){response=await fetch(url(id)+'?download=1');assert.equal(response.status,200);assert.match(response.headers.get('content-disposition'),/^attachment;.*\.html/);assert.match(response.headers.get('content-type'),/text\/html/);assert.equal(await response.text(),room.messages[0].artifacts.find(a=>a.id===id).html);}
  response=await fetch(url('chart'));assert.equal(response.headers.get('content-disposition'),null);assert.match(response.headers.get('content-security-policy'),/sandbox/);await response.text();
  for(const id of ['image','chart','report']){response=await fetch(url(id)+'?download=1',{headers:{'x-test-user':'other'}});assert.equal(response.status,404);assert.equal(response.headers.get('content-disposition'),null);await response.text();}
  response=await fetch(url('missing')+'?download=1');assert.equal(response.status,404);await response.text();
 }finally{await new Promise(r=>server.close(r));db.close();fs.rmSync(root,{recursive:true,force:true});}
});
