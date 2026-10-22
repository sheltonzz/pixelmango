const {test}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {requestCreditCost,insightCreditCost,createRequestBilling}=require('../server/request-billing');

test('legacy pricing agrees with async insight and excludes polling and self-billed routes',()=>{
  for(const analysisMode of ['quick','deep',undefined,'invalid'])assert.equal(requestCreditCost({method:'POST',path:'/api/trending/insight',body:{analysisMode}}).cost,insightCreditCost(analysisMode));
  for(const action of ['start','chat','finish','review'])assert.deepEqual(requestCreditCost({method:'POST',path:`/api/khazix/${action}`}),{feature:'khazix_writing',cost:1});
  for(const path of ['/api/trending/insight-tasks','/api/agents/tasks','/api/xhs/tasks'])assert.equal(requestCreditCost({method:'POST',path}),null);
  assert.equal(requestCreditCost({method:'GET',path:'/api/trending/insight'}),null);
});

test('HTTP billing reserves once, settles successes, refunds errors and blocks insufficient funds',async()=>{
  let balance=10,calls=0,settlements=0;
  const billing={wallet:()=>({balance}),reserveCredits:(id,cost)=>{if(balance<cost)throw Object.assign(new Error('积分不足'),{status:402});balance-=cost;return {cost};},settleCredits:(r,ok)=>{settlements++;if(!ok)balance+=r.cost;}};
  const app=express();app.use(express.json());app.use(createRequestBilling(billing,()=>({id:'test'})));
  app.post('*',(req,res)=>{calls++;if(req.body.fail)return res.status(req.body.httpError?502:200).json({success:false,error:'失败'});res.json({success:true});});
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const post=(route,body={})=>fetch(`http://127.0.0.1:${server.address().port}${route}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  try {
    let response=await post('/api/trending/insight',{analysisMode:'deep'});await response.json();assert.equal(response.headers.get('X-Credit-Cost'),'2');assert.equal(balance,8);assert.equal(settlements,1);
    for(const action of ['start','chat','finish','review']){response=await post(`/api/khazix/${action}`);await response.json();}assert.equal(balance,4);assert.equal(settlements,5);
    for(const httpError of [false,true]){response=await post('/api/khazix/start',{fail:true,httpError});await response.json();assert.equal(balance,4);}assert.equal(settlements,7);
    response=await post('/api/trending/insight-tasks');await response.json();assert.equal(response.headers.get('X-Credit-Cost'),null);assert.equal(balance,4);assert.equal(settlements,7);
    balance=0;const before=calls;response=await post('/api/khazix/chat');assert.equal(response.status,402);await response.json();assert.equal(calls,before);assert.equal(balance,0);
  } finally {await new Promise(resolve=>server.close(resolve));}
});
