const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createXhs,mountXhs}=require('../server/agents/xiaohongshu');

test('analysis account logout requires confirmation, rejects guests and is mounted as POST',async()=>{
 const db=new DatabaseSync(':memory:');let calls=0,activeUser='';
 try{
  const service=createXhs({db,billing:{},tools:{withUser:(user,work)=>{activeUser=user.id;return work();}},publisher:{configured:()=>true,logout:async()=>{calls++;return {loggedOut:true};}}});
  const user={id:'alice',isGuest:false};
  assert.throws(()=>service.analysisLogout(user,{}),/请确认退出/);
  assert.throws(()=>service.analysisLogout({id:'guest',isGuest:true},{confirmed:true}),/正式账户/);
  assert.deepEqual(await service.analysisLogout(user,{confirmed:true}),{loggedOut:true});
  assert.equal(calls,1);assert.equal(activeUser,'alice');

  const posts=new Map(),app={get(){},delete(){},post(path,handler){posts.set(path,handler);}};
  mountXhs(app,{service,route:handler=>handler});
  assert.equal(typeof posts.get('/api/xhs/analysis/logout'),'function');
 }finally{db.close();}
});
