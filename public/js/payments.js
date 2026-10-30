/* Shared payment flow for the workbench and creator tools. */
window.PixelMangoPayments=(()=>{
 let busy=false,dialog;
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function api(route,body){
  const response=await fetch('/api/billing'+route,{credentials:'same-origin',cache:'no-store',method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const result=await response.json();if(!response.ok||!result.success)throw new Error(response.status===401?'请先返回工作台登录，再查看订单。':result.error||'请求失败，请重试');return result.data;
 }
 function ensureDialog(){
  if(dialog)return dialog;
  dialog=document.createElement('dialog');dialog.className='pm-payment-dialog';dialog.setAttribute('aria-labelledby','pm-payment-title');
  dialog.innerHTML='<header><h2 id="pm-payment-title">支付宝付款</h2><button type="button" data-close aria-label="关闭付款窗口">×</button></header><p data-status role="status" aria-live="polite"></p><div data-content></div>';
  document.body.append(dialog);dialog.querySelector('[data-close]').onclick=()=>dialog.close();return dialog;
 }
 const message=text=>ensureDialog().querySelector('[data-status]').textContent=text;
 async function run(button,work){if(busy)return;busy=true;if(button)button.disabled=true;try{await work();}catch(error){message(error.message);}finally{busy=false;if(button)button.disabled=false;}}
 async function checkout(id){const {paymentUrl}=await api('/orders/'+encodeURIComponent(id)+'/alipay',{});const url=new URL(paymentUrl);if(url.protocol!=='https:'||!['openapi.alipay.com','openapi-sandbox.dl.alipaydev.com'].includes(url.hostname))throw new Error('收银台地址异常');location.assign(url.href);}
 async function renderOrders(){
  const {orders}=await api('/orders');
  const content=ensureDialog().querySelector('[data-content]');
  content.innerHTML=orders.map(o=>`<article class="pm-payment-order"><strong>${esc(o.credits)} 积分 · ¥${esc((o.amount_cents/100).toFixed(2))}</strong><p>${esc(new Date(o.created_at).toLocaleString('zh-CN'))}</p><small>订单号 ${esc(o.order_no)}</small><p>${o.status==='paid'?'已到账':o.status==='pending'?'待付款／待确认':'已关闭'}</p>${o.status==='pending'?`<div class="pm-payment-actions"><button type="button" data-check="${esc(o.id)}">查询支付结果</button>${Date.now()-Date.parse(o.created_at)<30*60000?`<button type="button" data-pay="${esc(o.id)}">继续付款</button>`:''}</div>`:''}</article>`).join('')||'<p>暂无购买订单</p>';
  content.querySelectorAll('[data-check]').forEach(button=>button.onclick=()=>run(button,async()=>{
   message('正在向支付宝核实，请稍候…');const data=await api('/orders/'+encodeURIComponent(button.dataset.check)+'/check',{});
   message(data.order.status==='paid'?`${data.order.credits} 积分已到账，当前余额 ${data.wallet.balance}。`:'尚未确认支付成功。如果已经付款，请稍后再查询，不要重复支付。');await renderOrders();
   window.dispatchEvent(new CustomEvent('pixelmango-payment-updated'));
  }));
  content.querySelectorAll('[data-pay]').forEach(button=>button.onclick=()=>run(button,()=>checkout(button.dataset.pay)));
 }
 async function orders(){const d=ensureDialog();if(!d.open)d.showModal();await run(null,async()=>{message('正在加载订单…');await renderOrders();message('已付款但未到账时，请查询支付结果。');});}
 async function start(productId){
  const d=ensureDialog();if(!d.open)d.showModal();
  await run(null,async()=>{
   message('正在加载套餐…');const {products,paymentEnabled}=await api('/products');const p=products.find(item=>item.id===productId);
   if(!p||!paymentEnabled)throw new Error('在线支付暂未开放');
   message('请确认购买内容');d.querySelector('[data-content]').innerHTML=`<p><strong>${esc(p.name)} · ${esc(p.credits)} 积分</strong></p><p>应付 ¥${esc((p.price_cents/100).toFixed(2))}</p><p>积分到账后有效 ${esc(p.validity_days)} 天，到期清零，不自动续费。</p><button type="button" data-confirm>确认并前往支付宝</button>`;
   d.querySelector('[data-confirm]').onclick=e=>run(e.currentTarget,async()=>{message('正在创建订单并打开支付宝…');const {order}=await api('/orders',{productId:p.id});await checkout(order.id);});
  });
 }
 return {start,orders};
})();
