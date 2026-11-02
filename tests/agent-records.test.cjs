'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function ui(){const sandbox={window:{}};vm.createContext(sandbox);vm.runInContext(fs.readFileSync('public/js/agent-records.js','utf8'),sandbox);return sandbox;}
test('task timestamps include year through seconds in Shanghai across midnight',()=>{
 const {window}=ui();
 assert.equal(window.agentRecordUI.formatTime('2026-11-02T11:31:10Z'),'2026年11月02日 19:31:10');
 assert.equal(window.agentRecordUI.formatTime('2026-12-31T16:00:00Z'),'2027年01月01日 00:00:00');
 assert.equal(window.agentRecordUI.formatTime('invalid'),'时间未记录');
});
test('tool history preserves legacy messages, escapes values and explains missing history',()=>{
 const {window}=ui();
 const html=window.agentRecordUI.activity(['旧记录',{message:'<script>secret</script>',at:'2026-11-02T11:31:10Z'}],esc,'1:tools');
 assert.match(html,/工具调用记录 · 2 条/);assert.match(html,/旧记录/);assert.match(html,/2026年11月02日 19:31:10/);
 assert.ok(!html.includes('<script>'));assert.match(html,/&lt;script&gt;/);
 assert.match(window.agentRecordUI.activity([],esc),/历史明细未留存/);
});
test('Xiaohongshu messages and step records use the same full timestamp and tool log renderer',()=>{
 const sandbox=ui();sandbox.window.agentExpertLabels={badge:()=>''};
 vm.runInContext(fs.readFileSync('public/js/agent-xhs-presentation.js','utf8'),sandbox);
 const expert={name:'配图专家',id:'xhs_designer'};
 const render=sandbox.window.createXhsPresentation({esc,avatar:()=>'<i></i>',experts:[expert]});
 const at='2026-11-02T11:31:10Z';
 assert.match(render.message(expert,'完成',at),/2026年11月02日 19:31:10/);
 const html=render.events({events:[{label:'配图专家 · 制作方案',status:'done',at,cost:1,activity:[{message:'文本模型响应已收到',at}],result:{message:'完成'}}]});
 assert.match(html,/工具调用记录 · 1 条/);assert.match(html,/文本模型响应已收到/);
 assert.equal((html.match(/2026年11月02日 19:31:10/g)||[]).length,2);
});
