const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const context={window:{},document:{addEventListener(){}}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/js/agent-task-status.js'),'utf8'),context);
const {describe}=context.window.agentTaskStatus;
test('公众号等待、执行、异常与草稿完成状态有对应入口',()=>{
 for(const status of ['awaiting_details','awaiting_brief','awaiting_topic','awaiting_cover','awaiting_review','needs_revision','publish_unknown','paused','failed','published'])assert.ok(describe('wechat',{status}).target,status);
 const running=describe('wechat',{status:'running',steps:{write:{status:'running',expert:'writer'}}});assert.equal(running.owner,'内容作者');assert.equal(running.status,'制作中');
 assert.equal(describe('wechat',{status:'published'}).title,'公众号草稿已创建');
});
test('小红书下一步按审核、方案、图片、交付、最终发布排序',()=>{
 const t={status:'done',review:{kind:'final',approved:true},confirmedPlan:true,mode:'ai',note:{pages:[{},{}]},images:{0:{}}};
 assert.equal(describe('xhs',t).status,'待制作');assert.match(describe('xhs',t).detail,/1 \/ 2/);
 t.images[1]={};assert.equal(describe('xhs',t).target,'[data-xhs-review]');
 assert.equal(describe('xhs',t).status,'可发布');
 t.review.approved=false;assert.equal(describe('xhs',t).status,'待修改');
 t.review.approved=true;t.confirmedPlan=false;assert.equal(describe('xhs',t).target,'#xhs-team-decisions');
 t.confirmedPlan=true;t.published={};assert.equal(describe('xhs',t).status,'已完成');
});
test('连接失败、发布失败和结果未知不会误报可发布',()=>{
 assert.equal(describe('xhs',{status:'failed',errorCode:'XHS_CONNECTION_REQUIRED'}).target,'.xhs-connection-required');
 assert.equal(describe('xhs',{status:'done',publishAttempt:{status:'unknown'}}).status,'待核实');
 assert.equal(describe('xhs',{status:'done'},{publishState:{status:'failed',label:'发布未完成',detail:'图片上传失败'}}).status,'待处理');
});
