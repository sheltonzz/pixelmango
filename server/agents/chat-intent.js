// Conservative fast path: never match a short acknowledgement plus a new task.
function simpleReply(text){
 const q=String(text||'').trim().replace(/[，。！？!?、\s]+$/g,'');
 if(/^(你好|您好|嗨|哈喽|谢谢|多谢|谢谢你|好的|好|可以|明白了|知道了|收到|不用了|没问题|辛苦了|再见)$/.test(q))return true;
 if(/(重新|再帮|帮我|请你|现在).*(搜索|查询|查找|生成|分析|读取|检索)/.test(q))return false;
 return /^(刚才|刚刚|上一轮|上次|之前|你刚才|你刚刚).{0,65}(用的|用了|调用|使用).{0,50}(工具|接口|来源|tikhub|mcp)/i.test(q)
   || /^(刚才|刚刚|上一轮|上次|之前).{0,60}(数据|结果).{0,20}(哪来的|来自哪里|什么来源)/.test(q);
}
module.exports={simpleReply};
