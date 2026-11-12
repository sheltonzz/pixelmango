const test=require('node:test');
const assert=require('node:assert/strict');
const {planImportedFormat}=require('../server/format-imported-plan');
test('长正文绕过连续封面短句并按顺序分配到不同章节',async()=>{
 const slotRoles=['title','lead','lead','lead','section','body','subheading','body','body'];
 const lines=['# 香山徒步','周末去香山','路线','走过第一段山路。','沿途景色','树叶渐红。','下山时天色已晚。'];
 const components=[{end:4,label:'封面'},{end:6,label:'路线'},{end:9,label:'沿途'}];
 const plan=await planImportedFormat({text:lines.join('\n'),slots:slotRoles.map(()=>({})),components:[{end:9,label:'旧模板'}]},async()=>({content:JSON.stringify({
  components,slotRoles,articleRoles:['title','lead','section','body','subheading','body','body'],generated:[]
 })}));
 assert.deepEqual(plan.rows.map(r=>r.slot),[1,2,5,6,7,8,9]);
 assert.deepEqual(plan.rows.flatMap(row=>row.parts.map(p=>p.text)),lines.map(s=>s.replace(/^# /,'')));
});
test('无正文组件时保留封面并增加正文区域',async()=>{
 const plan=await planImportedFormat({text:'标题\n正文一。\n正文二。',slots:[{}],components:[{end:1,label:'封面'}],slotRoles:['title']},async()=>({content:JSON.stringify({articleRoles:['title','body','body'],generated:[{before:2,role:'section',text:'路线安排'}]})}));
 assert.equal(plan.extraBody,true);
 assert.deepEqual(plan.rows[1].parts.map(p=>p.text),['路线安排','正文一。','正文二。']);
});
