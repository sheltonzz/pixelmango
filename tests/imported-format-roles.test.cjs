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
 const plan=await planImportedFormat({text:'标题\n正文一。\n正文二。',generateHeadings:true,slots:[{}],components:[{end:1,label:'封面'}],slotRoles:['title']},async()=>({content:JSON.stringify({articleRoles:['title','body','body'],generated:[{before:2,role:'section',text:'路线安排'}]})}));
 assert.equal(plan.extraBody,true);
 assert.deepEqual(plan.rows[1].parts.map(p=>p.text),['路线安排','正文一。','正文二。']);
});

test('默认不补标题，保留长段落，明确标题和列表优先于模型',async()=>{
 const body='这是完整的正文段落。'.repeat(30);
 const plan=await planImportedFormat({text:'# 标题\n\n一、准备工作\n'+body+'\n- 清单条目',slots:[{},{},{}],slotRoles:['title','section','body'],components:[{end:3,label:'全文'}]},async()=>({content:JSON.stringify({articleRoles:['body','body','section','section'],generated:[{before:3,role:'section',text:'不应新增'}]})}));
 const parts=plan.rows.flatMap(r=>r.parts);
 assert.deepEqual(parts.map(p=>p.role),['title','section','body','body']);
 assert.equal(parts[2].text,body);assert.equal(parts.length,4);
});
