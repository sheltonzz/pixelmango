const test=require('node:test'),assert=require('node:assert/strict');
const {parse}=require('../server/agents/xhs-prompts');
const {parseResult}=require('../server/agents/tools');
const note={title:'题'.repeat(20),body:'文'.repeat(1000),tags:[],pages:[1,2,3].map(i=>({heading:'页'+i,body:'内容'}))};
for(const role of ['xhs_note','xhs_revision','xhs_photo_note'])test(role+' enforces publication limits before review',()=>{
 assert.equal(parse(role,note).title.length,20);
 assert.throws(()=>parseResult(role,JSON.stringify({...note,title:'题'.repeat(21)})),/title.*21.*20/);
 assert.throws(()=>parseResult(role,JSON.stringify({...note,body:'文'.repeat(1001)})),/body.*1001.*1000/);
 assert.equal([...parse(role,{...note,title:'😀'.repeat(20)}).title].length,20);
});
test('draft preparation preserves source text and keeps page headings separate from post title limits',()=>{
 const out=parse('xhs_page_copy',{...note,title:'题'.repeat(30),body:'文'.repeat(2000),pages:[{heading:'页'.repeat(30),body:'图中文字'}]},{creationMode:'draft'});
 assert.equal(out.body.length,2000);assert.equal(out.pages[0].heading.length,30);
});
