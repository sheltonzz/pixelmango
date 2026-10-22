'use strict';

const insightCreditCost = mode => mode === 'deep' ? 2 : 1;
const rules = {
  '/api/ai/write': ['ai_writing',1], '/api/format':['format',1], '/api/ai/revise':['revise',1],
  '/api/trending/report':['trending_report',1], '/api/ai/image':['image_generation',3],
  '/api/ai/image/generate-with-style':['image_generation',3], '/api/ai/poster/background':['poster_generation',3],
  '/api/khazix/start':['khazix_writing',1], '/api/khazix/chat':['khazix_writing',1],
  '/api/khazix/review':['khazix_writing',1], '/api/khazix/finish':['khazix_writing',1],
  '/api/ai/image/prompts':['image_prompt',1], '/api/ai/poster/plan':['poster_plan',1],
  '/api/trending/search':['trending_search',1]
};
function requestCreditCost(req) {
  if (req.method !== 'POST') return null;
  if (req.path === '/api/trending/insight') return {feature:'trending_insight',cost:insightCreditCost(req.body?.analysisMode)};
  const rule = rules[req.path];
  return rule ? {feature:rule[0],cost:rule[1]} : null;
}
function createRequestBilling(billing, currentUser) {
  return (req,res,next) => {
    const charge=requestCreditCost(req); if(!charge)return next();
    let reservation;
    try {
      reservation=billing.reserveCredits(currentUser().id,charge.cost,charge.feature);
      res.setHeader('X-Credit-Cost',String(charge.cost));
      res.setHeader('X-Credit-Balance',String(billing.wallet(currentUser().id).balance));
    } catch(error) {
      return res.status(error.status||402).json({success:false,error:error.message,code:error.code||'BILLING_ERROR',credits:billing.wallet(currentUser().id).balance});
    }
    let responseSuccess=false,settled=false;
    const originalSend=res.send.bind(res);
    res.send=body=>{
      try {const value=typeof body==='string'?JSON.parse(body):body;responseSuccess=res.statusCode<400&&value?.success!==false;}
      catch {responseSuccess=res.statusCode<400;}
      return originalSend(body);
    };
    const settle=()=>{if(settled)return;settled=true;try{billing.settleCredits(reservation,responseSuccess);}catch(error){console.error('积分结算失败:',error);}};
    res.on('finish',settle);res.on('close',settle);next();
  };
}
module.exports={requestCreditCost,insightCreditCost,createRequestBilling};
