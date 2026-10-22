const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createChat}=require('../server/agents/chat');
const {validate}=require('../server/agents/chat-tools');
const {parseResult}=require('../server/agents/tools');
async function scenario({expert='research',platform='wechat',budget=6,images=false,query='执行操作',text,search=async()=>[{title:'来源',url:'https://example.com',content:'事实'}],extra={},publisher}){
 const db=new DatabaseSync(':memory:');let spent=0,searches=0,calls=0;const inputs=[];
 const billing={reserveCredits:(u,c)=>{spent+=c;return {cost:c};},settleCredits:(r,ok)=>{if(!ok)spent-=r.cost;}};
 const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>f(),withProgress:(n,f)=>f(),catalog:()=>({covers:[],layouts:[]}),validateStyle:()=>{},assetPath:a=>'/tmp/'+a.name,
 search:async()=>{searches++;return search();},text:async(r,i)=>{inputs.push(i);return text(++calls,i);},...extra};
 const chat=createChat({db,billing,tools,knowledge:{search:()=>[]},publisher}),room=chat.create('alice',{platform});
 chat.send({id:'alice'},room.id,{text:query,experts:[expert],confirmedCost:1+budget,requestId:'test-request',toolOptions:{enabled:true,images,budget}});
 for(let i=0;i<100;i++){const c=chat.owned('alice',room.id);if(c.status==='idle')return {db,chat,room:c,spent,searches,calls,inputs};await new Promise(r=>setTimeout(r,5));}
 throw new Error('timeout');
}
const request=name=>({toolCall:{name,arguments:{query:'事实核查'}},reply:'',invite:[],brief:''});
const final={reply:'根据实际结果回答',invite:[],brief:''};

test('simple chat replies skip tools while explicit new tasks keep tools available',async()=>{
 for(const query of ['你好','谢谢','刚才你用的Tikhub还是小红书MCP']){
  const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',query,text:(n,input)=>{assert.equal(input.directReply,true);assert.deepEqual(input.availableTools,[]);assert.equal(input.allowInvite,false);return final;}});
  assert.equal(r.calls,1);assert.equal(r.searches,0);r.db.close();
 }
 const {simpleReply}=require('../server/agents/chat-intent');
 for(const query of ['你好，帮我搜索热门笔记','好的，生成图表','刚才用了MCP，现在帮我搜索对标账号','读取我的主页'])assert.equal(simpleReply(query),false);
});

test('TikHub stops after three upstream requests and gives the model a final summary turn',async()=>{
 let requests=0;
 const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',query:'搜索对标账号',extra:{tikhubSearch:async()=>{requests++;return {items:[]};}},text:(n,input)=>input.availableTools.length?{toolCall:{name:'tikhub_search',arguments:{keyword:'对标'+n,kind:'users'}},reply:'',invite:[],brief:''}:final});
 assert.equal(requests,3);assert.equal(r.calls,4);assert.deepEqual(r.inputs.at(-1).tikhubBudget,{limit:3,used:3,remaining:0});assert.equal(r.room.messages.at(-1).text,final.reply);r.db.close();
});

test('four TikHub research tools share one three-request budget',async()=>{
 const executed=[];
 const sequence=[['tikhub_blogger',{keyword:'家居'}],['tikhub_user',{userId:'u1'}],['tikhub_hot',{keyword:'家居'}],['tikhub_note',{noteId:'n1'}]];
 const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',query:'找家居对标博主和热门笔记详情',extra:{tikhubSearch:async(args,name)=>{executed.push(name);return {items:[]};}},text:(n,input)=>input.availableTools.some(t=>t.startsWith('tikhub_'))?{toolCall:{name:sequence[n-1][0],arguments:sequence[n-1][1]},reply:'',invite:[],brief:''}:final});
 assert.deepEqual(executed,['tikhub_blogger','tikhub_user','tikhub_hot']);
 assert.equal(r.inputs.at(-1).tikhubBudget.remaining,0);assert.equal(r.room.messages.at(-1).text,final.reply);r.db.close();
});

test('without TikHub configuration the analyst retains Xiaohongshu MCP search and its activity label',async()=>{
 let searched=0;
 const publisher={configured:()=>true,search:async()=>{searched++;return {items:[]};}};
 const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',query:'搜索家居对标内容',publisher,extra:{skillReadiness:()=>Object.fromEntries(['tikhub_search','tikhub_blogger','tikhub_user','tikhub_hot','tikhub_note'].map(name=>[name,false]))},text:(n,input)=>n===1?{toolCall:{name:'xhs_search',arguments:{keyword:'家居'}},reply:'',invite:[],brief:''}:final});
 assert.equal(searched,1);assert.ok(r.inputs[0].availableTools.includes('xhs_search'));
 assert.ok(r.inputs[0].availableTools.every(name=>!name.startsWith('tikhub_')));
 assert.ok(r.room.messages.at(-1).activity.some(item=>item.message.includes('小红书 MCP · 搜索对标内容')));
 r.db.close();
});

test('TikHub duplicate searches and failed requests do not cause repeated paid requests',async()=>{
 for(const failed of [false,true]){
  let requests=0;
  const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',query:'搜索对标账号',extra:{tikhubSearch:async()=>{requests++;if(failed)throw new Error('HTTP 403');return {items:[]};}},text:(n,input)=>input.availableTools.length?{toolCall:{name:'tikhub_search',arguments:{keyword:'北京旅游',kind:'users',limit:n}},reply:'',invite:[],brief:''}:final});
  assert.equal(requests,1);assert.equal(r.calls,failed?2:3);assert.equal(r.room.messages.at(-1).text,final.reply);r.db.close();
 }
});

test('missing MCP profile token ends tool attempts instead of retrying the same invalid handoff',async()=>{
 const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',query:'搜索对标账号',text:(n,input)=>input.availableTools.length?{toolCall:{name:'xhs_profile',arguments:{userId:'real-id'}},reply:'',invite:[],brief:''}:final});
 assert.equal(r.calls,2);assert.match(r.inputs[1].toolResults[0].error,/参数无效/);r.db.close();
});
test('real model parser preserves tool requests without a premature reply',()=>{
 const r=parseResult('chat_research',JSON.stringify(request('search')));assert.equal(r.toolCall.name,'search');assert.equal(r.reply,'');
});
test('search results feed the model and successful operations are charged exactly once',async()=>{
 const r=await scenario({text:n=>n===1?request('search'):final});
 assert.equal(r.searches,1);assert.equal(r.spent,3);assert.equal(r.inputs[1].toolResults[0].result[0].title,'来源');assert.equal(r.room.messages.at(-1).webSources.length,1);r.db.close();
});
test('writer cannot invoke search and no expert can submit drafts',async()=>{
 for(const [expert,name] of [['writer','search'],['publisher','draft']]){
 const r=await scenario({expert,text:()=>request(name)});assert.equal(r.searches,0);assert.equal(r.spent,1);assert.match(r.room.messages.at(-1).text,/允许范围/);r.db.close();}
});
test('client tool budget no longer limits group chat operations',async()=>{
 const r=await scenario({budget:0,text:n=>n===1?request('search'):final});assert.equal(r.searches,1);assert.equal(r.spent,3);assert.equal(r.inputs[1].toolResults[0].status,'done');r.db.close();
});
test('failed search is refunded and failure is sent to the model',async()=>{
 const r=await scenario({text:n=>n===1?request('search'):final,search:async()=>{throw new Error('搜索服务不可用');}});assert.equal(r.spent,2);assert.equal(r.inputs[1].toolResults[0].status,'failed');r.db.close();
});
test('an expert may continue using tools without a user-configured call cap',async()=>{
 const r=await scenario({text:n=>n<=5?request('search'):final});assert.equal(r.searches,5);assert.equal(r.calls,6);assert.equal(r.spent,11);assert.ok(r.inputs.slice(0,5).every(input=>input.availableTools.includes('search')));r.db.close();
});
test('group chat image tools need no separate opt-in and artifacts enforce account ownership',async()=>{
 const r=await scenario({expert:'visual',images:false,text:n=>n===1?{...request('image'),toolCall:{name:'image',arguments:{prompt:'封面',styleId:'example'}}}:final,extra:{image:async()=>({name:'test_r1.png',mime:'image/png'})}});
 const a=r.room.messages.at(-1).artifacts[0];assert.equal(r.spent,4);assert.equal(r.room.messages.at(-1).artifacts.length,1);assert.equal(r.chat.artifact({id:'alice'},r.room.id,a.id).name,'test_r1.png');assert.throws(()=>r.chat.artifact({id:'bob'},r.room.id,a.id));r.db.close();
});
test('malformed format requests do not reach the renderer',()=>{
 assert.throws(()=>validate('publisher',{name:'format',arguments:{article:{title:'缺少正文'}}},{enabled:true}),/缺少|完整/);
});
test('xhs analyst can read the isolated account and receives a chart backed by real data',async()=>{
 let details=0;const publisher={configured:()=>true,me:async()=>({user:{nickname:'测试账号',fans:12500,liked:88000,note_count:42},notes:[{id:'note-1',xsecToken:'token-1',title:'装修笔记'}]}),feed:async()=>{details++;return {note:{title:'装修笔记',likedCount:25,collectedCount:12,commentCount:4}};}};
 const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',publisher,text:n=>n===1?{...request('xhs_me'),toolCall:{name:'xhs_me',arguments:{}}}:{reply:'图表如下\n```html\n<div>错误重复代码</div>\n```',invite:[],brief:''}});
 const result=r.inputs[1].toolResults[0].result;
 const artifact=r.room.messages.at(-1).artifacts[0];
 assert.equal(result.kind,'chart');assert.equal(result.data.user.fans,12500);assert.equal(details,1);assert.equal(artifact.kind,'chart');assert.match(artifact.html,/数据来源：当前用户已登录账号的公开主页/);assert.match(artifact.html,/分析数据：粉丝/);assert.match(artifact.html,/分析数据：收藏/);assert.match(artifact.html,/分析数据：评论/);assert.match(artifact.html,/分析对象：测试账号/);assert.doesNotMatch(r.room.messages.at(-1).text,/```|<div>/);assert.equal(r.spent,3);r.db.close();
});
test('other xhs experts cannot call account analytics tools',async()=>{
 const publisher={configured:()=>true,me:async()=>{throw new Error('must not run');}};
 const r=await scenario({expert:'xhs_writer',platform:'xiaohongshu',publisher,text:()=>({...request('xhs_me'),toolCall:{name:'xhs_me',arguments:{}}})});
 assert.match(r.room.messages.at(-1).text,/允许范围/);assert.equal(r.spent,1);r.db.close();
});
test('TikHub is available only to the analyst for explicit public search; coach and designer can use Tavily',async()=>{
 let searches=0;
 const result={source:'TikHub · 小红书 App V2',keyword:'咖啡',searchKind:'notes',items:[{title:'真实图文笔记',likes:120}]};
 const analyst=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',query:'找咖啡热门图文笔记',extra:{tikhubSearch:async()=>{searches++;return result;}},text:n=>n===1?{toolCall:{name:'tikhub_search',arguments:{keyword:'咖啡',kind:'notes'}},reply:'',invite:[],brief:''}:final});
 assert.equal(searches,1);assert.equal(analyst.inputs[1].toolResults[0].result.source,result.source);analyst.db.close();
 const unasked=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',extra:{tikhubSearch:async()=>{searches++;return result;}},text:n=>n===1?{toolCall:{name:'tikhub_search',arguments:{keyword:'咖啡'}},reply:'',invite:[],brief:''}:final});
 assert.equal(searches,1);assert.equal(unasked.inputs[1].toolResults[0].status,'failed');unasked.db.close();
 for(const expert of ['xhs_coach','xhs_designer']){const r=await scenario({expert,platform:'xiaohongshu',text:n=>n===1?request('search'):final});assert.equal(r.searches,1);r.db.close();}
});
test('xhs chart requests cannot be downgraded to text when account tools are enabled',async()=>{
 let reads=0;const publisher={configured:()=>true,me:async()=>{reads++;return {user:{nickname:'账号A',fans:3000,liked:12000}};}};
 const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',publisher,text:n=>n===1?{reply:'我先用文字说明',invite:[],brief:''}:final});
 // The generic fixture query does not request a chart.
 assert.equal(reads,0);r.db.close();
 const db=new DatabaseSync(':memory:');let calls=0,spent=0;const billing={reserveCredits:(u,c)=>{spent+=c;return {cost:c};},settleCredits:(x,ok)=>{if(!ok)spent-=x.cost;}};
 const tools={withUser:(u,f)=>f(),withKnowledge:(n,f)=>f(),withProgress:(n,f)=>f(),catalog:()=>({covers:[],layouts:[]}),text:async()=>++calls===1?{reply:'仅文字',invite:[],brief:''}:final,assetPath:()=>''};
 const chat=createChat({db,billing,tools,knowledge:{search:()=>[]},publisher}),room=chat.create('alice',{platform:'xiaohongshu'});
 chat.send({id:'alice'},room.id,{text:'生成可视化图表',experts:['xhs_analyst'],confirmedCost:7,requestId:'chart-request',toolOptions:{enabled:true,images:false,budget:6}});
 for(let i=0;i<100&&chat.owned('alice',room.id).status!=='idle';i++)await new Promise(resolve=>setTimeout(resolve,5));
 const done=chat.owned('alice',room.id);assert.equal(reads,1);assert.equal(done.messages.at(-1).artifacts[0].kind,'chart');assert.equal(spent,3);db.close();
});

test('MCP preflight stops before data requests or tool billing and asks user to connect without another model turn',async()=>{
 let checked=0,read=0;const r=await scenario({expert:'xhs_analyst',platform:'xiaohongshu',query:'读取我的主页',publisher:{configured:()=>true,ensureConnected:async()=>{checked++;throw Object.assign(new Error('小红书 MCP 未连接，请前往服务设置连接分析账号'),{code:'XHS_CONNECTION_REQUIRED',status:409});},me:async()=>{read++;}},text:()=>({toolCall:{name:'xhs_me',arguments:{}},reply:'读取主页',invite:[],brief:''})});
 assert.equal(checked,1);assert.equal(read,0);assert.equal(r.calls,1);assert.equal(r.spent,1);assert.match(r.room.messages.at(-1).text,/连接分析账号/);assert.equal(r.room.messages.at(-1).status,'done');r.db.close();
});
