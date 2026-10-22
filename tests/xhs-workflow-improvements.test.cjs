const test=require('node:test'),assert=require('node:assert/strict');
const {syncBrief}=require('../server/agents/xhs-brief');
const {reviewIssues}=require('../server/agents/xhs-review');
const {impact}=require('../public/templates/xiaohongshu/plan-impact');
test('shared brief retains requirements and latest page count across saves',()=>{
 const task={brief:'生成3页旅行介绍',imageTextMode:'summary',note:{pages:[]}};
 assert.equal(syncBrief(task).pageCount,3);
 task.revision={feedback:'改为四页，保留交通信息'};
 assert.equal(syncBrief(task).pageCount,4);syncBrief(task);
 assert.equal(task.creationBrief.changes.length,1);
 delete task.revision;assert.match(syncBrief(task).request,/保留交通信息/);
});
test('program review accepts a short caption with full page copy and enforces requested count',()=>{
 const note={title:'旅行攻略',body:'详细攻略见图片',pages:[{heading:'交通',body:'乘坐公交到达'}]};
 assert.deepEqual(reviewIssues(note,{pageCount:1,imageTextMode:'summary'}),[]);
 assert.match(reviewIssues(note,{pageCount:2}).join(''),/要求2页/);
 assert.doesNotThrow(()=>reviewIssues({pages:[]}));
});
test('impact distinguishes caption, single page text and global style changes',()=>{
 const task={visualVersion:2,mode:'ai-full',templateStyle:'notion',palette:'default',note:{body:'原正文',pages:[{heading:'一',body:'一'},{heading:'二',body:'二'}]},design:{pages:[{layout:'balanced',prompt:'一'},{layout:'balanced',prompt:'二'}]},images:{0:{name:'one'},1:{name:'two'}}};
 const input={mode:task.mode,note:structuredClone(task.note)};
 input.note.body='仅修改发布正文';assert.equal(impact(task,input).cost,0);
 input.note.pages[1].body='第二页修改';assert.deepEqual(impact(task,input).generated,[1]);assert.equal(impact(task,input).cost,3);
 input.templateStyle='bold';assert.equal(impact(task,input).cost,6);
 input.templateStyle='notion';input.mode='ai';task.mode='ai';assert.equal(impact(task,input).cost,0);
});
