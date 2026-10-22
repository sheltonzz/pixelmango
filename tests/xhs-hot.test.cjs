const test=require('node:test');
const assert=require('node:assert/strict');
const {validate,execute}=require('../server/agents/chat-tools');
const {searchHot,validateHot}=require('../server/agents/xhs-hot');
const note=(id,likes)=>({id,xsecToken:'token',noteCard:{displayTitle:'主题 '+id,interactInfo:{likedCount:likes}}});
test('hot search validates scope and permissions',()=>{
 assert.equal(validateHot({keyword:'AI'}).publishTime,'一周内');
 assert.throws(()=>validateHot({keyword:'AI',publishTime:'一个月'}));
 assert.throws(()=>validateHot({keyword:'AI',limit:100}));
 assert.throws(()=>validate('xhs_writer',{name:'xhs_hot',arguments:{keyword:'AI'}},{enabled:true}));
});
test('hot search forwards filters, deduplicates and ranks without inventing missing values',async()=>{
 let sent;
 const result=await searchHot({search:async(k,f)=>{sent={k,f};return {feeds:[note('a','99'),note('b','1.2万'),note('b','1.2万'),note('c',undefined),{id:'ad'}]};}},{keyword:'AI',limit:10});
 assert.deepEqual(sent,{k:'AI',f:{sort_by:'最多点赞',publish_time:'一周内',note_type:'图文'}});
 assert.equal(result.scope.uniqueNotes,3);assert.equal(result.scope.rankedCount,2);assert.equal(result.scope.missingMetricCount,1);
 assert.equal(result.data.notes[0].feedId,'b');assert.equal(result.data.notes[0].likes,12000);
 assert.equal(result.kind,'chart');assert.match(result.html,/AI/);assert.match(result.html,/不代表全站热榜/);
});
test('empty, malformed and failed searches do not fabricate a ranking',async()=>{
 const result=await searchHot({search:async()=>({feeds:[]})},{keyword:'AI'});
 assert.equal(result.scope.rankedCount,0);assert.equal(result.kind,undefined);
 await assert.rejects(()=>searchHot({search:async()=>({unexpected:[]})},{keyword:'AI'}),/格式/);
 await assert.rejects(()=>searchHot({search:async()=>{throw Error('登录失效');}},{keyword:'AI'}),/登录失效/);
 await assert.rejects(()=>execute({publisher:{configured:()=>false},call:{name:'xhs_hot'},args:{keyword:'AI'}}),/连接/);
});
