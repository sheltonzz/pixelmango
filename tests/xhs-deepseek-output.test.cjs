const test=require('node:test'),assert=require('node:assert/strict');
const {AsyncLocalStorage}=require('node:async_hooks');
const {createTools}=require('../server/agents/tools');
test('DeepSeek structured Xiaohongshu responses disable thinking and retry truncation with more room',async()=>{
 const requests=[],original=global.fetch;
 const config={apiUrl:'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions',apiKey:'test',model:'deepseek-v4.1-flash'};
 const tools=createTools({dataDir:'.',requestContext:new AsyncLocalStorage(),currentConfig:()=>({}),getTextConfig:()=>config,getImageConfig:()=>({}),getTavilyApiKey:()=>''});
 global.fetch=async(_,options)=>{requests.push(JSON.parse(options.body));return Response.json({choices:[requests.length===1?{finish_reason:'length',message:{content:''}}:{finish_reason:'stop',message:{content:JSON.stringify({brief:'保留用户提供的事实',question:''})}}]});};
 try{const result=await tools.withUser({id:'a'},()=>tools.text('xhs_brief',{brief:'创作简报'}));assert.match(result.brief,/事实/);assert.deepEqual(requests.map(r=>r.max_tokens),[6000,12000]);assert.deepEqual(requests.map(r=>r.thinking),[{type:'disabled'},{type:'disabled'}]);}finally{global.fetch=original;}
});
