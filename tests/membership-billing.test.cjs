const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');

test('membership batches expire independently and refunds retain their expiry',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mango-membership-'));
 process.env.APP_DB_PATH=path.join(dir,'test.db');
 const billing=require('../server/billing');
 try{
  billing.saveUsers([{id:'test',username:'test123'}]);
  billing.grantRegistrationCredits('test');
  billing.grantRegistrationCredits('test');
  assert.equal(billing.wallet('test').balance,100);
  assert.deepEqual(billing.products().map(p=>[p.credits,p.price_cents,p.validity_days]),[[1000,9900,30],[2500,19900,30]]);
  const first=billing.createOrder('test','monthly_1000');
  const paid=billing.simulatePay('test',first.id);
  billing.simulatePay('test',first.id);
  let lots=billing.wallet('test').memberships;
  assert.equal(lots.length,1);
  assert.equal(Date.parse(lots[0].expires_at)-Date.parse(paid.paid_at),30*86400000);
  const tomorrow=new Date(Date.now()+86400000).toISOString();
  billing.db.prepare('UPDATE membership_lots SET expires_at=? WHERE order_id=?').run(tomorrow,first.id);
  const second=billing.createOrder('test','monthly_2500');billing.simulatePay('test',second.id);
  assert.equal(billing.wallet('test').memberships[0].expires_at,tomorrow);
  const use=billing.reserveCredits('test',1100,'test');
  assert.deepEqual(billing.wallet('test').memberships.map(l=>l.remaining),[0,2400]);
  assert.equal(billing.wallet('test').permanent_balance,100);
  billing.settleCredits(use,false);billing.settleCredits(use,false);
  assert.equal(billing.wallet('test').balance,3600);
  const pending=billing.reserveCredits('test',50,'test');
  billing.db.prepare('UPDATE membership_lots SET expires_at=? WHERE order_id=?').run('2000-01-01T00:00:00.000Z',first.id);
  assert.equal(billing.wallet('test').balance,2600);
  billing.settleCredits(pending,false);
  assert.equal(billing.wallet('test').balance,2600);
  assert.equal(billing.transactions('test',100).filter(t=>t.type==='expire').reduce((sum,t)=>sum-t.amount,0),1000);
  billing.db.prepare("UPDATE membership_lots SET expires_at='2000-01-01T00:00:00.000Z'").run();
  assert.equal(billing.wallet('test').balance,100);
  assert.throws(()=>billing.reserveCredits('test',101,'test'),/积分不足/);
  const permanent=billing.reserveCredits('test',20,'test');billing.settleCredits(permanent,false);
  assert.equal(billing.wallet('test').balance,100);
  assert.throws(()=>billing.createOrder('test','credits_500'));
 }finally{billing.db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
