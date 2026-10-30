const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pm-payment-test-'));
process.env.APP_DB_PATH=path.join(tmp,'app.db');
const billing=require('../server/billing');
const {createAlipayPayment,amountCents,normalizePrivateKey}=require('../server/alipay-payment');
const {AlipaySdk}=require('alipay-sdk');
const keys=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
const env={ALIPAY_ENABLED:'true',ALIPAY_APP_ID:'2021000000000001',ALIPAY_SELLER_ID:'2088000000000001',ALIPAY_PUBLIC_ORIGIN:'https://example.com'};
const sdk=new AlipaySdk({appId:env.ALIPAY_APP_ID,keyType:'PKCS8',privateKey:keys.privateKey.export({type:'pkcs8',format:'pem'}),alipayPublicKey:keys.publicKey.export({type:'spki',format:'pem'})});
billing.saveUsers([{id:'owner',username:'owner1'},{id:'other',username:'other1'}]);
const service=createAlipayPayment({env,sdk,billing});
let counter=100;
function order(){const o=billing.createOrder('owner','monthly_1000');service.checkout(o);return billing.paymentOrder('owner',o.id);}
function signed(o,patch={}){
 const body={app_id:env.ALIPAY_APP_ID,seller_id:env.ALIPAY_SELLER_ID,out_trade_no:o.order_no,trade_no:String(2026103000000000n+BigInt(counter++)),total_amount:'99.00',trade_status:'TRADE_SUCCESS',subject:'积分 100% + 测试',...patch};
 const canonical=Object.keys(body).sort().map(k=>`${k}=${body[k]}`).join('&');
 return {...body,sign_type:'RSA2',sign:crypto.sign('RSA-SHA256',Buffer.from(canonical),keys.privateKey).toString('base64')};
}
after(()=>{billing.db.close();fs.rmSync(tmp,{recursive:true,force:true});});
test('integer amounts and TXT PKCS1/PKCS8 private keys',()=>{
 assert.equal(amountCents('99.00'),9900);assert.equal(amountCents('0.1'),10);
 for(const input of ['1e2','-1','NaN','99.001',99,null])assert.throws(()=>amountCents(input));
 for(const type of ['pkcs1','pkcs8'])assert.equal(normalizePrivateKey(keys.privateKey.export({format:'der',type}).toString('base64')).asymmetricKeyType,'rsa');
 assert.throws(()=>normalizePrivateKey('invalid'));
});
test('checkout fixes amount and callback origin, ownership filtering',()=>{
 const o=order();const url=new URL(service.checkout(o));const biz=JSON.parse(url.searchParams.get('biz_content'));
 assert.equal(biz.total_amount,'99.00');assert.equal(biz.product_code,'FAST_INSTANT_TRADE_PAY');
 assert.equal(url.searchParams.get('notify_url'),'https://example.com/api/payments/alipay/notify');
 assert.equal(billing.paymentOrder('other',o.id),undefined);assert.equal(billing.paymentOrders('other').length,0);
});
test('real RSA2 signatures accepted; duplicate and finished notifications credit once',()=>{
 const o=order(),body=signed(o),before=billing.wallet('owner').balance;
 service.notify(body);service.notify(body);service.notify(signed(o,{trade_no:body.trade_no,trade_status:'TRADE_FINISHED'}));
 assert.equal(billing.wallet('owner').balance,before+1000);
 assert.equal(billing.db.prepare('SELECT COUNT(*) n FROM credit_transactions WHERE order_id=?').get(o.id).n,1);
 assert.equal(billing.db.prepare('SELECT COUNT(*) n FROM membership_lots WHERE order_id=?').get(o.id).n,1);
 assert.throws(()=>service.notify(signed(o)),/冲突/);
});
test('reject forged signatures, mismatched identity, amount and malformed parameters without credits',()=>{
 const o=order(),before=billing.wallet('owner').balance;
 const body=signed(o);assert.throws(()=>service.notify({...body,total_amount:'0.01'}));
 for(const patch of [{app_id:'2021000000000002'},{seller_id:'2088000000000002'},{total_amount:'98.00'},{out_trade_no:'unknown'}])assert.throws(()=>service.notify(signed(o,patch)));
 assert.throws(()=>service.notify({...body,sign_type:'RSA'}));assert.throws(()=>service.notify({...body,subject:['bad']}));
 assert.equal(service.notify(signed(o,{trade_status:'WAIT_BUYER_PAY'})),null);
 assert.equal(billing.wallet('owner').balance,before);assert.equal(billing.paymentOrder('owner',o.id).status,'pending');
});
test('one provider trade cannot settle two orders; transaction rolls back',()=>{
 const a=order(),b=order(),body=signed(a);service.notify(body);const before=billing.wallet('owner').balance;
 assert.throws(()=>service.notify(signed(b,{trade_no:body.trade_no})));
 assert.equal(billing.wallet('owner').balance,before);assert.equal(billing.paymentOrder('owner',b.id).status,'pending');
});
test('signed query reconciles missing notifications and rejects wrong order or amount',async()=>{
 for(const mismatch of ['order','amount',null]){
  const o=order(),before=billing.wallet('owner').balance;
  const mock={exec:async(method,params,options)=>{
   assert.equal(method,'alipay.trade.query');assert.equal(options.validateSign,true);
   return {code:'10000',outTradeNo:mismatch==='order'?'wrong':o.order_no,totalAmount:mismatch==='amount'?'1.00':'99.00',tradeNo:String(2026103100000000n+BigInt(counter++)),tradeStatus:'TRADE_SUCCESS'};
  }};
  const query=createAlipayPayment({env,sdk:mock,billing});
  if(mismatch){await assert.rejects(query.reconcile(o));assert.equal(billing.wallet('owner').balance,before);}
  else{assert.equal((await query.reconcile(o)).status,'paid');assert.equal(billing.wallet('owner').balance,before+1000);}
 }
});
test('disabled payment, expired checkout and mismatched environment fail closed',()=>{
 assert.throws(()=>createAlipayPayment({env:{},billing}).checkout(order()));
 assert.throws(()=>service.checkout({...order(),created_at:'2000-01-01T00:00:00Z'}));
 const o=order();assert.throws(()=>createAlipayPayment({env:{...env,ALIPAY_SANDBOX:'true'},sdk,billing}).checkout(o));
});
