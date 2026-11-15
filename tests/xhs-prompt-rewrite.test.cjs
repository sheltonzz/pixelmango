const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite'),{createXhs}=require('../server/agents/xiaohongshu');
test('production mode compiles readable copy and page numbers only for full cards',()=>{
 const visual=require('../public/templates/xiaohongshu/styles');
 const input={productionType:'mixed',prompt:'杯子近景，无文字，无页码',page:{heading:'杯口对比',body:'宽口加冰方便'},index:1,total:3};
 const full=visual.compile({...input,mode:'ai-full'});
 assert.match(full,/杯口对比/);assert.match(full,/宽口加冰方便/);assert.match(full,/2\/3/);
 assert.doesNotMatch(full,/无文字|无页码/);
 const asset=visual.compile({...input,mode:'ai'});
 assert.match(asset,/无字视觉素材/);assert.doesNotMatch(asset,/"正文":/);
 const task={visualVersion:2,mode:'ai-full',templateStyle:'notion',note:{pages:[input.page]},design:{pages:[{prompt:input.prompt,layout:'balanced'}]},images:{0:{name:'old.png'}}};
 const changes=require('../public/templates/xiaohongshu/plan-impact').impact(task,{mode:'ai-full',prompts:[visual.modePrompt(input.prompt,'ai-full',input.page)]});
 assert.deepEqual(changes.generated,[]);
});

test('page typography persists independently and mode changes invalidate generated images',t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const service=createXhs({db,tools:{},billing:{}});
 const record={id:'type',userId:'u',kind:'task',creationMode:'idea',productionType:'mixed',imageTextMode:'full',mode:'ai',visualVersion:2,templateStyle:'notion',palette:'default',status:'done',note:{title:'主题',body:'发布文案',tags:[],pages:[{heading:'标题',body:'正文'},{heading:'另一页',body:'内容'}]},design:{pages:[{layout:'balanced',prompt:'杯子'},{layout:'balanced',prompt:'杯盖'}]},images:{0:{name:'one.png'},1:{name:'two.png'}},events:[],budget:20,spent:0};
 db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(record.id,'u','task',JSON.stringify(record));
 const saved=service.confirmPlan({id:'u'},'type',{confirmed:true,mode:'ai',fontFamilies:['wenkai','system'],fontSizes:[44,0]});
 assert.equal(saved.design.pages[0].fontFamily,'wenkai');assert.equal(saved.design.pages[0].fontSize,44);
 assert.equal(saved.design.pages[1].fontSize,0);assert.equal(saved.design.pages[0].bodyFrame,false);
 assert.deepEqual(saved.images,record.images);
 const switched=service.confirmPlan({id:'u'},'type',{confirmed:true,mode:'ai-full'});
 assert.deepEqual(switched.images,{});
 assert.equal(switched.imageHistory.length,2);
});
for(const invalid of [false,true])test('rewrite prompts '+(invalid?'keeps originals on invalid output':'preserves copy and layout without generating images'),async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());let settled;
 const service=createXhs({db,billing:{reserveCredits:()=>({}),settleCredits:(r,ok)=>{settled=ok;}},tools:{withUser:(u,f)=>f(),image:()=>assert.fail('no images'),text:async(role,input)=>{assert.equal(role,'xhs_prompt_rewrite');assert.equal(input.note.pages.length,1);assert.equal(input.allPages.length,2);assert.equal(input.mode,'ai');assert.equal(input.style.name,'复古印刷');assert.equal(input.palette.name,'海盐蓝');assert.equal(input.design.pages[0].placement,'bottom');return {pages:invalid?[]:[{prompt:'完整的奖杯近景与球场环境，复古印刷质感'}]};}}});
 const record={id:'r',userId:'u',kind:'task',status:'done',productionType:'mixed',mode:'ai',templateStyle:'retro',palette:'ocean',spent:0,budget:30,events:[],confirmedPlan:true,note:{title:'主题',body:'完整正文',tags:[],pages:[{heading:'标题',body:'逐页正文'},{heading:'其他页',body:'原有内容'}]},design:{pages:[{prompt:'旧提示词',layout:'balanced',density:'standard',placement:'bottom'},{prompt:'其他页提示词',layout:'balanced'}]},images:{0:{name:'old.png'},1:{name:'other.png'}},publishPages:{0:{}},review:{approved:true}};
 db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run('r','u','task',JSON.stringify(record));
 assert.throws(()=>service.rewritePrompts({id:'u'},'r',{confirmedCost:0}));
 service.rewritePrompts({id:'u'},'r',{index:0,confirmedCost:1});for(let i=0;i<100&&service.owned('u','r').status==='running';i++)await new Promise(r=>setTimeout(r,2));const out=service.owned('u','r');assert.deepEqual(out.note,record.note);assert.equal(out.design.pages[0].placement,'bottom');
 if(invalid){assert.equal(out.status,'failed');assert.deepEqual(out.images,record.images);assert.deepEqual(out.design,record.design);assert.equal(out.spent,0);assert.equal(settled,false);}else{assert.equal(out.status,'awaiting_plan');assert.equal(out.confirmedPlan,false);assert.equal(out.spent,1);assert.deepEqual(out.images,{1:{name:'other.png'}});assert.deepEqual(out.design.pages[1],record.design.pages[1]);assert.equal(out.imageHistory[0].image.name,'old.png');assert.match(out.design.pages[0].prompt,/复古印刷/);assert.equal(out.review,undefined);assert.equal(settled,true);}
});
