'use strict';
const fs=require('node:fs');
const crypto=require('node:crypto');

function amountCents(value){
 if(typeof value!=='string'||!/^\d{1,9}(?:\.\d{1,2})?$/.test(value))throw new Error('无效支付金额');
 const [whole,fraction='']=value.split('.');return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}
function normalizePrivateKey(raw){
 const text=raw.trim();
 if(text.includes('-----BEGIN'))return crypto.createPrivateKey(text);
 const der=Buffer.from(text.replace(/\s/g,''),'base64');
 for(const type of ['pkcs8','pkcs1']){try{return crypto.createPrivateKey({key:der,format:'der',type});}catch{}}
 throw new Error('无法读取应用私钥');
}
function createAlipayPayment({env=process.env,sdk,billing,audit=()=>{}}){
 const enabled=env.ALIPAY_ENABLED==='true';
 let client=sdk;
 const appId=env.ALIPAY_APP_ID,sellerId=env.ALIPAY_SELLER_ID;
 const environment=env.ALIPAY_SANDBOX==='true'?'sandbox':'production';
 if(enabled){
  if(!/^\d{16}$/.test(appId||'')||!/^2088\d{12}$/.test(sellerId||''))throw new Error('支付宝 AppID 或商户 PID 未配置');
  const origin=new URL(env.ALIPAY_PUBLIC_ORIGIN);
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw new Error('支付宝站点地址必须是 HTTPS 根域名');
  if(!client){
   const privateKey=normalizePrivateKey(fs.readFileSync(env.ALIPAY_PRIVATE_KEY_PATH,'utf8'));
   const cert=new crypto.X509Certificate(fs.readFileSync(env.ALIPAY_APP_CERT_PATH));
   if(!cert.checkPrivateKey(privateKey))throw new Error('支付宝应用私钥与应用证书不匹配');
   for(const certPath of [env.ALIPAY_APP_CERT_PATH,env.ALIPAY_PUBLIC_CERT_PATH]){
    const item=new crypto.X509Certificate(fs.readFileSync(certPath));
    if(Date.now()<Date.parse(item.validFrom)||Date.now()>=Date.parse(item.validTo))throw new Error('支付宝证书不在有效期内');
   }
   const {AlipaySdk}=require('alipay-sdk');
   client=new AlipaySdk({appId,privateKey:privateKey.export({type:'pkcs8',format:'pem'}),keyType:'PKCS8',
    appCertPath:env.ALIPAY_APP_CERT_PATH,alipayPublicCertPath:env.ALIPAY_PUBLIC_CERT_PATH,alipayRootCertPath:env.ALIPAY_ROOT_CERT_PATH,
    gateway:env.ALIPAY_SANDBOX==='true'?'https://openapi-sandbox.dl.alipaydev.com/gateway.do':'https://openapi.alipay.com/gateway.do',timeout:15000});
  }
 }
 function requireEnabled(){if(!enabled)throw new Error('在线支付尚未开放');}
 function settle(data){
  if(data.app_id!==appId||data.seller_id!==sellerId)throw new Error('支付身份不匹配');
  if(!['TRADE_SUCCESS','TRADE_FINISHED'].includes(data.trade_status))return null;
  const order=billing.settleAlipayPayment({orderNo:data.out_trade_no,tradeNo:data.trade_no,amountCents:amountCents(data.total_amount),status:data.trade_status,appId,sellerId,environment});
  audit('payment_verified',{userId:order.user_id,outcome:'success'});return order;
 }
 function checkout(order){
  requireEnabled();if(order.status!=='pending')throw new Error('订单已完成，无需重复付款');
  if(Date.now()-Date.parse(order.created_at)>30*60000)throw new Error('支付链接已过期，请重新购买');
  billing.bindAlipayOrder(order.id,appId,sellerId,environment);
  return client.pageExecute('alipay.trade.page.pay','GET',{
   notifyUrl:env.ALIPAY_PUBLIC_ORIGIN.replace(/\/$/,'')+'/api/payments/alipay/notify',
   returnUrl:env.ALIPAY_PUBLIC_ORIGIN.replace(/\/$/,'')+'/payment-result.html',
   bizContent:{out_trade_no:order.order_no,total_amount:(order.amount_cents/100).toFixed(2),subject:`像素芒果 ${order.credits} 创作积分`,product_code:'FAST_INSTANT_TRADE_PAY',timeout_express:'30m'}});
 }
 function notify(body){
  requireEnabled();
  if(!body||Object.values(body).some(v=>typeof v!=='string')||body.sign_type!=='RSA2'||!client.checkNotifySign(body,true))throw new Error('支付通知验签失败');
  return settle(body);
 }
 const queries=new Map();
 async function reconcile(order){
  requireEnabled();if(order.status!=='pending')return order;
  if(!order.payment_app_id)return order;
  if(order.payment_app_id!==appId||order.payment_seller_id!==sellerId||order.payment_environment!==environment)throw new Error('订单支付配置不匹配');
  const previous=queries.get(order.id);
  if(previous&&Date.now()-previous<10000)return order;
  if(queries.size>5000)for(const [key,time]of queries)if(Date.now()-time>60000)queries.delete(key);
  queries.set(order.id,Date.now());
  const data=await client.exec('alipay.trade.query',{bizContent:{out_trade_no:order.order_no}},{validateSign:true});
  if(data.code==='40004'&&data.subCode==='ACQ.TRADE_NOT_EXIST')return order;
  if(data.code!=='10000')throw new Error('支付宝暂未确认支付结果，请稍后查询');
  // trade.query has no required seller_id response field. Its signed response is
  // scoped to our direct merchant app (no delegated app_auth_token); bind orders
  // to that app/merchant/environment before checkout. Check seller if provided.
  if(data.outTradeNo!==order.order_no||(data.sellerId&&data.sellerId!==sellerId))throw new Error('支付宝查询订单身份不匹配');
  return settle({app_id:appId,seller_id:sellerId,out_trade_no:data.outTradeNo,trade_no:data.tradeNo,total_amount:data.totalAmount,trade_status:data.tradeStatus})||order;
 }
 return {enabled,checkout,notify,reconcile};
}
module.exports={createAlipayPayment,amountCents,normalizePrivateKey};
