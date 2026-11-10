window.createAgentAccount=({api,esc,onBalance,onRegistered,canLogout})=>{
  const dialog=document.createElement('dialog');dialog.id='agent-account';dialog.className='account-dialog';dialog.setAttribute('aria-labelledby','account-title');
  dialog.innerHTML=`<div class="dialog-content"><button type="button" class="dialog-close" aria-label="关闭账户中心" data-account-close>×</button><p class="mono">PERSONAL ACCOUNT</p><h2 id="account-title">账户中心</h2><p id="ac-identity"></p><section class="ac-balance"><div><small>当前积分</small><strong id="ac-balance">—</strong></div><button type="button" class="primary" id="ac-buy">充值</button></section><p class="service-help">创作按实际步骤计费，费用显示在团队协作记录中；失败步骤自动退回平台积分。</p><p id="ac-expiry" class="service-help"></p><form id="ac-redeem" class="ac-section"><h3>兑换积分</h3><p class="service-help">输入开发者发放的兑换码</p><div class="ac-row"><input name="code" aria-label="兑换码" required autocomplete="off" placeholder="请输入兑换码"><button class="primary">立即兑换</button></div></form><section class="ac-section"><h3>最近积分记录</h3><div id="ac-history" tabindex="0" aria-label="最近积分记录">加载中…</div></section><details id="ac-password" class="ac-section"><summary>修改密码</summary><form id="ac-password-form"><label>当前密码<input name="oldPassword" type="password" autocomplete="current-password" required></label><label>新密码<input name="newPassword" type="password" autocomplete="new-password" required minlength="8"></label><label>确认新密码<input name="confirmPassword" type="password" autocomplete="new-password" required minlength="8"></label><button class="secondary">确认修改</button></form></details><details id="ac-register" class="ac-section" hidden><summary>注册正式账户</summary><form id="ac-register-form"><label>用户名<input name="username" autocomplete="username" required minlength="3" maxlength="32" pattern="(?=.*[A-Za-z])(?=.*[0-9])[A-Za-z0-9]{3,32}" placeholder="3–32 位英文字母与数字组合"></label><label>密码<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><label>邮箱<input name="email" type="email" autocomplete="email" required></label><div class="ac-row"><input name="emailCode" aria-label="邮箱验证码" placeholder="邮箱验证码" required inputmode="numeric"><button type="button" class="secondary" id="ac-send-code">发送验证码</button></div><label>手机号<input name="phone" type="tel" autocomplete="tel" required pattern="1[3-9][0-9]{9}" maxlength="11"></label><button class="primary">注册正式账户</button></form></details><p id="ac-status" role="status" aria-live="polite"></p><button type="button" class="secondary ac-logout" id="ac-logout">退出登录</button></div>`;
  document.body.append(dialog);
  const $=id=>dialog.querySelector('#'+id);let pending=false;
  const status=message=>{$('ac-status').textContent=message;};
  async function refresh(){
    const data=await api('/account');
    $('ac-identity').textContent=`${data.user.isGuest?'访客账户':data.user.username} · ${data.user.isGuest?'免费试用':'正式账户'}`;
    $('ac-expiry').textContent=`永久积分 ${data.wallet.permanent_balance??data.wallet.balance}；`+(data.wallet.memberships||[]).map(lot=>`${lot.remaining} 积分于 ${new Date(lot.expires_at).toLocaleString('zh-CN')} 到期`).join('；');
    $('ac-balance').textContent=data.wallet.balance;onBalance(data.wallet.balance);
    $('ac-redeem').hidden=data.user.isGuest;$('ac-password').hidden=data.user.isGuest;$('ac-register').hidden=!data.user.isGuest;
    const labels={khazix_writing:'观点写作助手',trending_insight:'热点洞察',guest_trial:'体验额度',registration_bonus:'注册赠送',consume:'功能消耗',refund:'失败退回',purchase:'月度会员',expire:'会员积分到期',membership_expiry:'会员积分到期',redeem:'兑换码赠送',agent_xhs:'小红书专家团队',xhs_coach:'IP 孵化教练',xhs_writer:'笔记文案师',xhs_designer:'配图专家',xhs_analyst:'数据分析师',xhs_publisher:'审核发布专员',agent_chief:'总编',agent_research:'选题研究员',agent_writer:'内容作者',agent_reviewer:'审稿编辑',agent_visual:'视觉设计师',agent_publisher:'排版发布专员'};
    const featureName=key=>(labels[key]?window.agentExpertLabels.fullName({id:(key||'').replace(/^agent_/,''),name:labels[key]}):'')||({agent_xhs:'小红书创作',agent_image:'图片生成',agent_text:'文本生成'}[key]||key||'账户');
    $('ac-history').innerHTML=(data.transactions||[]).map(item=>`<div class="ac-transaction"><div class="ac-transaction-main"><span class="ac-transaction-title">${esc(labels[item.type]||'积分变动')}</span><span class="ac-transaction-feature">${esc(featureName(item.feature))}</span><small>${esc(item.created_at?new Date(item.created_at).toLocaleString('zh-CN'):'')}</small></div><b class="${item.amount>=0?'ac-positive':'ac-negative'}">${item.amount>0?'+':''}${esc(item.amount)} <small>积分</small></b></div>`).join('')||'<p class="service-help">暂无积分记录</p>';
  }
  async function action(button,work){if(pending)return;pending=true;button.disabled=true;status('正在处理…');try{await work();}catch(error){status(error.message);}finally{pending=false;button.disabled=false;}}
  dialog.querySelector('[data-account-close]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{dialog.querySelectorAll('form').forEach(f=>f.reset());dialog.querySelectorAll('details').forEach(d=>d.open=false);});
  const rechargeDialog=document.createElement('dialog');
  rechargeDialog.className='credit-shop';
  rechargeDialog.setAttribute('aria-labelledby','credit-shop-title');
  rechargeDialog.innerHTML=`<header><h2 id="credit-shop-title">积分充值</h2><span>当前余额 <strong data-balance>—</strong> 积分</span><button type="button" class="secondary" data-close aria-label="关闭积分充值">×</button></header>
    <p data-status role="status" aria-live="polite"></p>
    <div class="credit-shop-body" hidden>
      <fieldset><legend>选择积分套餐</legend><div data-options></div><p data-validity></p></fieldset>
      <section aria-labelledby="credit-order-title"><h3 id="credit-order-title">确认订单</h3><dl><dt>本次购买</dt><dd data-quantity></dd><dt>预计到账后余额</dt><dd data-after></dd><dt>支付方式</dt><dd>支付宝</dd></dl>
      <div class="credit-total">应付金额 <strong data-total></strong></div><button type="button" class="primary" data-pay></button><p data-note></p></section>
    </div><footer><button type="button" class="text-button" data-orders>查看购买订单 ↗</button></footer>`;
  document.body.append(rechargeDialog);
  const shop=selector=>rechargeDialog.querySelector(selector);
  const pay=shop('[data-pay]');
  const money=cents=>'¥'+(cents/100).toFixed(2);
  const points=value=>Number(value).toLocaleString('zh-CN');
  let opening=0;
  shop('[data-close]').onclick=()=>rechargeDialog.close();
  shop('[data-orders]').onclick=()=>window.PixelMangoPayments.orders();
  async function openRecharge(){
    if(rechargeDialog.open)return;
    const ticket=++opening;
    const active=()=>ticket===opening&&rechargeDialog.open;
    shop('.credit-shop-body').hidden=true;
    shop('[data-balance]').textContent='—';
    shop('[data-status]').textContent='正在加载余额和套餐…';
    rechargeDialog.showModal();
    try{
      const [account,catalog]=await Promise.all([api('/account'),api('/billing/products')]);
      if(!active())return;
      if(account.user.isGuest){
        rechargeDialog.close();
        await openAccount();
        $('ac-register').open=true;
        status('请先注册正式账户，再充值积分。');
        return;
      }
      const balance=account.wallet.balance;
      onBalance(balance);
      shop('[data-balance]').textContent=points(balance);
      if(!catalog.products.length){shop('[data-status]').textContent='暂无可购买的套餐。';return;}
      let selected=catalog.products[0], order=null;
      const options=shop('[data-options]');
      options.innerHTML=catalog.products.map((p,i)=>`<label><input type="radio" name="credit-package" value="${esc(p.id)}" ${i===0?'checked':''}><span><strong>${points(p.credits)} 积分</strong><small>${esc(p.name)}</small></span><b>${money(p.price_cents)}</b></label>`).join('');
      function update(){
        shop('[data-quantity]').textContent=points(selected.credits)+' 积分';
        shop('[data-after]').textContent=points(balance+selected.credits)+' 积分';
        shop('[data-total]').textContent=money(selected.price_cents);
        shop('[data-validity]').textContent='本次购买的积分自到账起有效 '+selected.validity_days+' 天，到期未用部分清零。一次付款，不自动续费。';
        pay.disabled=!catalog.paymentEnabled;
        pay.textContent=catalog.paymentEnabled?'去支付宝支付 '+money(selected.price_cents):'在线支付暂未开放';
        shop('[data-note]').textContent=catalog.paymentEnabled?'':'当前可查看套餐，暂时无法下单。';
      }
      options.onchange=e=>{
        selected=catalog.products.find(p=>p.id===e.target.value);
        order=null;
        update();
      };
      pay.onclick=async()=>{
        if(pay.disabled)return;
        pay.disabled=true;shop('fieldset').disabled=true;
        shop('[data-note]').textContent='正在打开支付宝…';
        try{
          if(!order)({order}=await api('/billing/orders',{productId:selected.id}));
          if(active())await window.PixelMangoPayments.checkout(order.id);
        }catch(error){
          if(active()){shop('[data-note]').textContent=error.message;pay.disabled=false;}
        }finally{if(active())shop('fieldset').disabled=false;}
      };
      shop('fieldset').disabled=false;
      update();
      shop('[data-status]').textContent='';
      shop('.credit-shop-body').hidden=false;
    }catch(error){if(active())shop('[data-status]').textContent=error.message;}
  }
  $('ac-buy').onclick=openRecharge;
  $('ac-redeem').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;action(form.querySelector('button'),async()=>{const result=await api('/billing/redeem',{code:form.elements.code.value.trim()});form.reset();status(`兑换成功，${result.credits} 积分已到账`);try{await refresh();}catch{status('兑换已成功，余额刷新失败，请重新打开账户中心查看。');}});};
  $('ac-password-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;action(form.querySelector('button'),async()=>{const values=Object.fromEntries(new FormData(form));if(values.newPassword!==values.confirmPassword)throw new Error('两次输入的新密码不一致');await api('/auth/change-password',{oldPassword:values.oldPassword,newPassword:values.newPassword});form.reset();$('ac-password').open=false;status('密码修改成功');});};
  $('ac-send-code').onclick=()=>action($('ac-send-code'),async()=>{const field=$('ac-register-form').elements.email;if(!field.reportValidity())throw new Error('请先填写有效邮箱');const result=await api('/auth/email-code',{email:field.value.trim()});status(result.message||'验证码已发送，请检查邮箱');});
  $('ac-register-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;action(form.querySelector('button[type="submit"]')||form.querySelector('.primary'),async()=>{await api('/auth/register',Object.fromEntries(new FormData(form)));form.reset();status('注册成功');await onRegistered();await refresh();});};
  $('ac-logout').onclick=()=>{if(!canLogout())return;action($('ac-logout'),async()=>{await api('/auth/logout',{});location.reload();});};
  window.addEventListener('pixelmango-payment-updated',()=>{if(dialog.open)refresh().catch(()=>{});});
  async function openAccount(){
    if(!dialog.open)dialog.showModal();
    status('正在加载账户…');
    try{await refresh();status('');}catch(error){status(error.message);}
  }
  return {open({recharge=false}={}){return recharge?openRecharge():openAccount();}};
};
