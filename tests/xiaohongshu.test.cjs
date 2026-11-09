const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createXhs}=require('../server/agents/xiaohongshu');
const {parse}=require('../server/agents/xhs-prompts');
const {roleOwner}=require('../server/agents/registry');
const user={id:'alice'};
const card=Object.fromEntries(['name','persona','evidence','audience','value','tone','directions','format','frequency','goal','differentiation','bio','resources','hypotheses'].map(k=>[k,'真实定位'+k]));
const note={title:'测试标题',body:'真实正文',tags:['测试'],pages:Array.from({length:3},(_,i)=>({heading:'第'+i+'页',body:'本页内容'}))};
function draftFixture({invalid=false,body=note.body,title=''}={}){
 const db=new DatabaseSync(':memory:'),calls=[];let reviewFails=false;
 const sourceNote={title,body,tags:[]};
 const tools={withUser:(u,f)=>f(),text:async(role,input)=>{calls.push({role,input});if(role==='xhs_intake')return {route:'draft',creationType:'note',guidance:'已有正文，自动补齐标题和话题',keyword:'',sourceNote:{...sourceNote,body:invalid?'模型自行改写的正文':sourceNote.body}};if(role==='xhs_page_copy')return {...structuredClone(note),pages:input.imagePages?.map((p,i)=>({heading:p.headingHint||'第'+(i+1)+'页',body:input.imageTextMode==='full'?p.body:p.body.slice(0,150)}))||note.pages};if(role==='xhs_design')return {reason:'统一卡片',templateStyle:'bold',recommendedMode:'ai',pages:input.note.pages.map(()=>({prompt:'竖版卡片',layout:'dense'}))};if(role==='xhs_review'){if(reviewFails)throw Error('审核服务暂不可用');return {summary:'通过',blockingIssues:[],suggestions:[]};}throw Error('不应调用 '+role);}};
 const billing={reserveCredits:()=>({}),settleCredits:()=>{}};
 return {db,calls,service:createXhs({db,tools,billing}),set reviewFails(value){reviewFails=value;}};
}
function fixture({route='direct',needsResearch=false,publisher,reviewApproved=true}={}){const db=new DatabaseSync(':memory:');let charged=0,failDesign=false,failImage=false,images=0;const calls=[];
 const billing={reserveCredits:(u,c)=>{charged+=c;return {cost:c};},settleCredits:(r,ok)=>{if(!ok)charged-=r.cost;}};
 const tools={withUser:(u,f)=>f(),withProgress:(notify,f)=>{notify('使用默认模型 test-model · 读取长期记忆 0 条');return f();},withKnowledge:(notify,f)=>{notify([{name:'运营知识',chunk:1}]);return f();},text:async(role,input)=>{calls.push({role,input});if(role==='xhs_intake')return {route,creationType:'note',guidance:'面向目标读者，用实用案例',keyword:'AI',needsResearch,question:'请提供活动时间'};if(role==='xhs_topics')return {recommendation:'推荐第一项',topics:[1,2].map(i=>({title:'选题'+i,angle:'实用指南',reason:'符合IP',evidence:'仅依据已提供资料',materials:'无需额外素材'}))};if(role==='xhs_profile')return {reply:'请确认定位卡',ready:true,card:structuredClone(card)};if(role==='xhs_note')return structuredClone(note);if(role==='xhs_revision')return {...structuredClone(note),body:'模型试图改写的内容'};if(role==='xhs_design'){if(failDesign)throw new Error('设计失败');return {reason:'结构清晰',templateStyle:'minimal',styleReason:'用简洁杂志突出内容结构',recommendedMode:'ai',pages:input.note.pages.map(()=>({prompt:'竖版示意图'}))};}if(role==='xhs_review')return {summary:reviewApproved?'内容与定位一致':'需要修改',blockingIssues:reviewApproved?[]:['删除无关说明'],suggestions:[]};if(role==='xhs_report')return {report:'事实：数据不足，无法推断增长。'};},image:async()=>{images++;if(failImage)throw new Error('图片失败');return {name:'abc_r1.png',mime:'image/png'};},assetPath:c=>c.name};
 const service=createXhs({db,tools,billing,publisher});return {db,service,calls,set reviewApproved(v){reviewApproved=v;},set route(v){route=v;},get charged(){return charged;},get images(){return images;},set failDesign(v){failDesign=v;},set failImage(v){failImage=v;}};
}
async function done(f,id,choose=true){for(let i=0;i<100;i++){const r=f.service.owned(user.id,id);if(choose&&r.creationMode!=='draft'&&r.status==='awaiting_image_text'){f.service.confirmImageText(user,id,{confirmed:true,imageTextMode:'summary'});continue;}if(r.status!=='running')return r;await new Promise(r=>setTimeout(r,2));}throw new Error('timeout');}
async function profile(f){const p=f.service.createProfile(user);assert.throws(()=>f.service.confirmProfile(user,p.id,{confirmed:true}));f.service.talk(user,p.id,{message:'我的真实经历和目标',confirmedCost:1});await done(f,p.id);return f.service.confirmProfile(user,p.id,{confirmed:true});}
test('AI recognizes draft, waits for image text choice without charging design, and preserves original body',async()=>{
 const f=draftFixture(),t=f.service.createTask(user,{brief:'请配图：\n'+note.body,budget:10,confirmed:true});let r=await done(f,t.id);assert.equal(r.status,'awaiting_image_text');assert.equal(r.spent,1);assert.equal(r.note,undefined);assert.deepEqual(f.calls.map(c=>c.role),['xhs_intake']);assert.throws(()=>f.service.confirmImageText({id:'bob'},t.id,{confirmed:true,imageTextMode:'summary'}));assert.throws(()=>f.service.confirmImageText(user,t.id,{confirmed:false,imageTextMode:'summary'}));assert.throws(()=>f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:'invalid'}));f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:'summary'});r=await done(f,t.id);
 assert.equal(r.status,'awaiting_plan');assert.equal(r.creationMode,'draft');assert.equal(r.profile,null);assert.equal(r.spent,4);assert.equal(r.note.body,note.body);assert.equal(r.note.title,note.title);assert.deepEqual(r.note.tags,note.tags);assert.deepEqual(f.calls.map(c=>c.role),['xhs_intake','xhs_page_copy','xhs_review','xhs_design']);assert.equal(r.templateStyle,'bold');assert.equal(r.review.approved,true);assert.throws(()=>f.service.generate(user,t.id,{index:0,confirmedCost:3}));assert.equal(f.service.confirmPlan(user,t.id,{mode:'ai',confirmed:true}).status,'awaiting_images');f.db.close();
});
test('numbered drafts generate one page per section; over nine pages pause before paid splitting',async()=>{
 const body='1. 查路线\n核实营业时间。\n2. 预约\n确认名额。',f=draftFixture({body}),t=f.service.createTask(user,{brief:body,budget:30,confirmed:true});await done(f,t.id);f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:'full'});const r=await done(f,t.id);assert.equal(r.status,'awaiting_plan');assert.equal(r.note.pages.length,2);assert.equal(r.note.pages.map(p=>p.body).join(''),body);assert.ok(r.note.pages.every(p=>p.heading&&p.body.trim()));f.db.close();
 const g=draftFixture({body:Array.from({length:10},(_,i)=>(i+1)+'. 实际内容').join('\n')}),u=g.service.createTask(user,{brief:Array.from({length:10},(_,i)=>(i+1)+'. 实际内容').join('\n'),budget:30,confirmed:true});await done(g,u.id);g.service.confirmImageText(user,u.id,{confirmed:true,imageTextMode:'summary'});let v=await done(g,u.id);assert.equal(v.status,'awaiting_pagination');assert.equal(v.spent,1);assert.equal(g.calls.filter(c=>c.role==='xhs_page_copy').length,0);g.service.confirmImageText(user,u.id,{confirmed:true,imageTextMode:'summary',body:'1. 合并后的内容\n正文\n2. 第二部分\n正文'});v=await done(g,u.id);assert.equal(v.status,'awaiting_plan');assert.equal(v.note.pages.length,2);g.db.close();
});
test('batch generation preserves completed images, retains partial successes and requires exact cost',async()=>{
 const f=fixture(),t=f.service.createTask(user,{brief:'写一篇实用笔记',budget:30,confirmed:true});let r=await done(f,t.id);r=f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai',templateStyle:'bold',prompts:r.design.pages.map((_,i)=>'本页主体'+i)});assert.match(r.design.pages[0].prompt,/醒目强调/);assert.equal(r.review.approved,true);
 f.service.generate(user,t.id,{index:0,confirmedCost:3});r=await done(f,t.id);assert.equal(f.images,1);assert.throws(()=>f.service.generateAll(user,t.id,{confirmedCost:9}),/总积分/);
 f.failImage=true;f.service.generateAll(user,t.id,{confirmedCost:6});r=await done(f,t.id);assert.equal(r.status,'failed');assert.ok(r.images[0]);assert.equal(r.spent,7);
 f.failImage=false;f.service.generateAll(user,t.id,{confirmedCost:6});r=await done(f,t.id);assert.equal(r.status,'done');assert.equal(Object.keys(r.images).length,3);assert.equal(f.images,4);assert.equal(r.spent,13);assert.throws(()=>f.service.generateAll(user,t.id,{confirmedCost:0}),/所有页面/);f.db.close();
});
test('draft recognition rejects invented body and refunds the failed classification',async()=>{
 const f=draftFixture({invalid:true}),t=f.service.createTask(user,{brief:note.body,budget:10,confirmed:true}),r=await done(f,t.id);assert.equal(r.status,'failed');assert.equal(r.spent,0);assert.match(r.error,/原文不一致/);assert.equal(f.calls.length,1);f.db.close();
});
test('auto draft resume retries review while preserving completed design',async()=>{
 const f=draftFixture();f.reviewFails=true;const t=f.service.createTask(user,{brief:note.body,budget:10,confirmed:true});await done(f,t.id);f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:'summary'});let r=await done(f,t.id);assert.equal(r.spent,2);assert.equal(r.status,'failed');f.reviewFails=false;f.service.resume(user,t.id,{});r=await done(f,t.id);assert.equal(r.status,'awaiting_plan');assert.equal(f.calls.filter(c=>c.role==='xhs_page_copy').length,1);assert.equal(f.calls.filter(c=>c.role==='xhs_intake').length,1);f.db.close();
});
test('full text image pages preserve every character; image-only enforces AI and retains caption',async()=>{
 for(const imageTextMode of ['full','none']){const f=draftFixture(),t=f.service.createTask(user,{brief:note.body,budget:10,confirmed:true});await done(f,t.id);f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode});const r=await done(f,t.id);assert.equal(r.status,'awaiting_plan');assert.equal(r.note.body,note.body);if(imageTextMode==='full')assert.equal(f.calls.find(c=>c.role==='xhs_page_copy').input.imageTextMode,imageTextMode);else assert.equal(f.calls.filter(c=>c.role==='xhs_page_copy').length,0);if(imageTextMode==='full'){assert.equal(r.note.pages.map(p=>p.body).join(''),note.body);assert.equal(f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai'}).status,'awaiting_images');}else{assert.equal(r.mode,'ai');assert.throws(()=>f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai-full'}),/仅配图/);assert.equal(f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai'}).status,'awaiting_images');}f.db.close();}
});
test('long full-text pages stay within nine images and retain boundaries when confirmed',async()=>{
 const body=('正文与空格 \n').repeat(350)+'完',f=draftFixture({body}),t=f.service.createTask(user,{brief:'请将全文写入图片：\n'+body,budget:20,confirmed:true});await done(f,t.id);f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:'full'});let r=await done(f,t.id);assert.equal(r.status,'awaiting_revision');assert.ok(r.note.pages.length<=9);assert.equal(r.note.pages.map(p=>p.body).join(''),body);assert.throws(()=>f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai'}));assert.equal(parse('xhs_note',r.note,r).pages.map(p=>p.body).join(''),body);assert.equal(r.review.approved,false);assert.equal(f.calls.filter(c=>c.role==='xhs_style').length,0);f.db.close();
});
test('ideas without IP create normally and missing facts wait for user input',async()=>{
 const f=fixture({route:'clarify'}),t=f.service.createTask(user,{brief:'帮我写活动邀请笔记',budget:10,confirmed:true});let r=await done(f,t.id);assert.equal(r.status,'awaiting_input');assert.equal(r.note,undefined);assert.equal(r.profile,null);f.route='direct';f.service.answerBrief(user,t.id,{answer:'活动时间10月12日，地点上海',confirmed:true});r=await done(f,t.id);assert.equal(r.status,'awaiting_plan');assert.match(f.calls.find(c=>c.role==='xhs_note').input.brief,/活动时间10月12日/);assert.equal(r.profile,null);f.db.close();
});
test('failed content review pauses before design; manual copy is retained and reviewed before style selection',async()=>{
 const f=fixture({reviewApproved:false}),t=f.service.createTask(user,{brief:'讲讲Excel去重',budget:20,confirmed:true});let r=await done(f,t.id);assert.equal(r.status,'awaiting_revision');assert.equal(r.design,undefined);assert.equal(r.spent,3);assert.equal(f.calls.filter(c=>c.role==='xhs_design').length,0);assert.equal(f.images,0);assert.throws(()=>f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai'}));
 f.reviewApproved=true;f.service.revise(user,t.id,{confirmed:true,fingerprint:r.review.fingerprint,editedNote:{title:'我的新标题',body:'我自行修改的真实正文',tags:['真实']}});r=await done(f,t.id);assert.equal(r.status,'awaiting_plan');assert.equal(r.note.body,'我自行修改的真实正文');assert.equal(r.note.title,'我的新标题');assert.equal(r.templateStyle,'minimal');assert.equal(r.styleRecommendation.templateStyle,'minimal');assert.equal(f.images,0);assert.deepEqual(f.calls.map(c=>c.role),['xhs_intake','xhs_note','xhs_review','xhs_revision','xhs_review','xhs_design']);assert.equal(roleOwner('xhs_style'),'xhs_designer');r=f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai',templateStyle:'bold'});assert.equal(r.templateStyle,'bold');assert.equal(r.review.approved,true);f.db.close();
});
test('review revisions require confirmation, refresh design and audit, and resume only unfinished work',async()=>{
 const db=new DatabaseSync(':memory:'),calls=[];let failAudit=false;
 const billing={reserveCredits:()=>({}),settleCredits:()=>{}};
 const tools={withUser:(u,f)=>f(),text:async(role,input)=>{calls.push({role,input});if(role==='xhs_intake')return {route:'draft',creationType:'note',guidance:'配图',sourceNote:{title:note.title,body:note.body,tags:note.tags}};if(role==='xhs_page_copy')return structuredClone(note);if(role==='xhs_revision')return {...structuredClone(note),body:'修改后的真实正文'};if(role==='xhs_design')return {reason:'修改后方案',recommendedMode:'ai',pages:note.pages.map(()=>({prompt:'同步修改后的配图'}))};if(role==='xhs_review'){if(input.note.body===note.body)return {summary:'请精简',blockingIssues:['删除正文中无关说明'],suggestions:['保持简洁']};if(failAudit)throw Error('审核服务暂不可用');return {summary:'复核通过',blockingIssues:[],suggestions:[]};}throw Error(role);}};
 const service=createXhs({db,tools,billing}),f={db,service},t=service.createTask(user,{brief:note.title+'\n'+note.body,budget:10,confirmed:true});await done(f,t.id);service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:'summary'});let r=await done(f,t.id);assert.equal(r.review.approved,false);assert.equal(r.note.body,note.body);assert.equal(calls.filter(c=>c.role==='xhs_revision').length,0);
 assert.throws(()=>service.revise(user,t.id,{confirmed:false,fingerprint:r.review.fingerprint}));assert.throws(()=>service.revise({id:'bob'},t.id,{confirmed:true,fingerprint:r.review.fingerprint}));assert.throws(()=>service.revise(user,t.id,{confirmed:true,fingerprint:'stale-review'}));
 const previous=r.review.fingerprint;failAudit=true;service.revise(user,t.id,{confirmed:true,fingerprint:previous,feedback:'只删除无关说明，保留真实事实'});assert.throws(()=>service.revise(user,t.id,{confirmed:true,fingerprint:previous}));r=await done(f,t.id);assert.equal(r.status,'failed');assert.equal(r.note.body,'修改后的真实正文');assert.equal(r.sourceNote.body,note.body);assert.equal(r.spent,4);assert.equal(r.confirmedPlan,false);assert.equal(calls.filter(c=>c.role==='xhs_design').length,0);assert.match(calls.find(c=>c.role==='xhs_revision').input.feedback,/保留真实事实/);
 failAudit=false;service.resume(user,t.id,{});r=await done(f,t.id);assert.equal(r.status,'awaiting_plan');assert.equal(r.review.approved,true);assert.notEqual(r.review.fingerprint,previous);assert.equal(r.revision,undefined);assert.equal(r.revisions.length,1);assert.equal(r.spent,6);assert.equal(calls.filter(c=>c.role==='xhs_revision').length,1);assert.equal(calls.filter(c=>c.role==='xhs_design').length,1);assert.equal(calls.filter(c=>c.role==='xhs_page_copy').length,1);assert.throws(()=>service.revise(user,t.id,{confirmed:true,fingerprint:r.review.fingerprint}),/没有待处理/);db.close();
});
test('IP requires conversation and confirmation, preserves versions and isolates accounts',async()=>{
 const f=fixture(),p=await profile(f);assert.equal(p.versions.length,1);assert.throws(()=>f.service.owned('bob',p.id));assert.throws(()=>f.service.talk({id:'bob'},p.id,{message:'越权',confirmedCost:1}));assert.throws(()=>f.service.createProfile({id:'guest',isGuest:true}));
 f.service.talk(user,p.id,{message:'调整定位',confirmedCost:1});await done(f,p.id);const next=f.service.confirmProfile(user,p.id,{confirmed:true,card:{...card,name:'新版本'}});assert.equal(next.versions.length,2);assert.equal(next.versions[0].card.name,card.name);f.db.close();
});
test('task plans require confirmed IP, remain gated before images, snapshot profile and wait for image generation',async()=>{
 const f=fixture();const p=await profile(f);const t=f.service.createTask(user,{profileId:p.id,brief:'做一篇知识笔记',budget:20,confirmed:true});const result=await done(f,t.id);assert.equal(result.status,'awaiting_plan');assert.equal(f.images,0);assert.equal(result.spent,4);assert.deepEqual(result.events[1].result,note);assert.ok(result.events[1].durationMs>=0);assert.ok(result.events[1].completedAt);
 assert.match(result.events[1].activity[0].message,/test-model/);assert.equal(result.events[1].knowledgeSources[0].name,'运营知识');
 assert.throws(()=>f.service.generate(user,t.id,{index:0,confirmedCost:3}));const ready=f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai',note});assert.equal(ready.status,'awaiting_images');const changed=f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai',note:{...note,title:'修改后的标题'}});assert.equal(changed.events[1].result.title,note.title);assert.equal(ready.profile.name,card.name);assert.equal(f.charged,5);assert.throws(()=>f.service.owned('bob',t.id));f.db.close();
});
test('failed design refunds and resume preserves completed writing; image budget and retry preserve assets',async()=>{
 const f=fixture(),p=await profile(f);f.failDesign=true;const t=f.service.createTask(user,{profileId:p.id,brief:'做一篇图文',budget:7,confirmed:true});let r=await done(f,t.id);assert.equal(r.status,'failed');assert.equal(r.spent,3);f.failDesign=false;f.service.resume(user,t.id,{});r=await done(f,t.id);assert.equal(f.calls.filter(c=>c.role==='xhs_note').length,1);
 f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai'});f.service.generate(user,t.id,{index:0,confirmedCost:3});r=await done(f,t.id);assert.ok(r.images[0]);assert.equal(r.spent,7);assert.deepEqual(r.events.at(-1).result,{message:'本页图片已生成，请在交付预览中查看。'});
 f.service.generate(user,t.id,{index:1,confirmedCost:3});r=await done(f,t.id);assert.equal(r.status,'failed');assert.equal(f.images,1);assert.ok(r.images[0]);f.service.resume(user,t.id,{budget:20});f.failImage=true;f.service.generate(user,t.id,{index:0,confirmedCost:3});r=await done(f,t.id);assert.ok(r.images[0]);assert.equal(r.spent,7);f.db.close();
});
test('reports use user data, do not alter IP, and reject oversized uploads',async()=>{
 const f=fixture(),p=await profile(f);assert.throws(()=>f.service.review(user,p.id,{data:'a'.repeat(40001),confirmedCost:1}));f.service.review(user,p.id,{data:'2026-09-01 阅读100 收藏5',confirmedCost:1});const r=await done(f,p.id);assert.equal(r.reports.length,1);assert.deepEqual(r.card,p.card);assert.equal(r.versions.length,1);f.db.close();
});
test('xhs role mapping and output bounds are enforced',()=>{
 assert.equal(roleOwner('xhs_note'),'xhs_writer');assert.equal(roleOwner('xhs_design'),'xhs_designer');assert.throws(()=>parse('xhs_note',{...note,pages:[]}));assert.throws(()=>parse('xhs_profile',{reply:'定位',ready:true,card:{}}));
});
test('review belongs to the new expert, is cached, and edits require a new review',async()=>{
 const f=fixture(),p=await profile(f),t=f.service.createTask(user,{profileId:p.id,brief:'真实图文',budget:20,confirmed:true});
 let r=await done(f,t.id);assert.equal(roleOwner('xhs_review'),'xhs_publisher');assert.equal(r.review.approved,true);assert.equal(r.events[2].label,'审核发布专员 · 审核文案与图文结构');assert.equal(r.events.at(-1).label,'配图专家 · 审核通过后制定配图方案与推荐风格');
 const spent=r.spent;f.service.audit(user,t.id,{confirmedCost:1});assert.equal(f.service.owned(user.id,t.id).spent,spent);
 assert.throws(()=>f.service.audit({id:'bob'},t.id,{confirmedCost:1}),/不存在/);
 r=f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai',note:{...note,title:'这是一个超过二十个字的测试标题用于检验发布前审核限制'}});assert.equal(r.review,undefined);
 f.service.audit(user,t.id,{confirmedCost:1});r=await done(f,t.id);assert.equal(r.review.approved,false);assert.match(r.review.blockingIssues.join(''),/20字/);assert.equal(r.spent,spent+1);
 f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai',note});f.service.audit(user,t.id,{confirmedCost:1});r=await done(f,t.id);assert.equal(r.review.approved,true);assert.equal(r.status,'awaiting_images');f.db.close();
});
test('review schema rejects malformed approval and chat cannot publish',()=>{
 assert.throws(()=>parse('xhs_review',{summary:'通过',approved:true}),/审核输出/);
 const r=parse('xhs_review',{summary:'有问题',approved:true,blockingIssues:['标题不符'],suggestions:[]});assert.equal(r.approved,false);
 assert.throws(()=>require('../server/agents/chat-tools').validate('xhs_publisher',{name:'publish',arguments:{}},{enabled:true}),/无权/);
});
test('vague briefs wait for a choice, use real search filters and do not duplicate planning on confirmation',async()=>{
 let searches=0;
 const publisher={configured:()=>true,search:async(k,filters)=>{searches++;assert.equal(filters.publish_time,'一周内');return {feeds:[{id:'real',noteCard:{displayTitle:'真实样本',interactInfo:{likedCount:'42'}}}]};}};
 const f=fixture({route:'explore',publisher}),p=await profile(f),t=f.service.createTask(user,{profileId:p.id,brief:'写AI',budget:20,confirmed:true});
 let r=await done(f,t.id);assert.equal(r.status,'awaiting_topic');assert.equal(searches,1);assert.equal(r.note,undefined);assert.equal(r.spent,3);
 assert.ok(f.calls.some(c=>c.role==='xhs_report'&&c.input.data.scope.keyword==='AI'));assert.ok(r.research.data.analystReport);
 assert.throws(()=>f.service.confirmTopic({id:'bob'},t.id,{index:0,confirmed:true}));
 assert.throws(()=>f.service.confirmTopic(user,t.id,{index:99,confirmed:true}));
 f.service.confirmTopic(user,t.id,{index:0,confirmed:true});r=await done(f,t.id);
 assert.equal(r.status,'awaiting_plan');assert.equal(r.spent,6);assert.equal(searches,1);assert.match(f.calls.find(c=>c.role==='xhs_note').input.brief,/选题1/);
 assert.throws(()=>f.service.confirmTopic(user,t.id,{index:0,confirmed:true}));f.db.close();
});
test('search failures allow original suggestions and are not charged',async()=>{
 const f=fixture({route:'explore',publisher:{configured:()=>true,search:async()=>{throw Error('登录已失效');}}}),p=await profile(f);
 const t=f.service.createTask(user,{profileId:p.id,brief:'写AI',budget:20,confirmed:true}),r=await done(f,t.id);
 assert.equal(r.status,'awaiting_topic');assert.match(r.researchWarning,/登录/);assert.equal(r.spent,2);assert.equal(r.events[1].status,'failed');assert.ok(f.calls.find(c=>c.role==='xhs_topics').input.researchWarning);f.db.close();
});
test('disabled hot research skips search and insufficient budget resumes completed stages',async()=>{
 let calls=0;const f=fixture({route:'explore',publisher:{configured:()=>true,search:async()=>{calls++;return {feeds:[]};}}}),p=await profile(f);
 const t=f.service.createTask(user,{profileId:p.id,brief:'写AI',useHot:false,budget:3,confirmed:true});await done(f,t.id);
 f.service.confirmTopic(user,t.id,{brief:'给新人介绍AI会议记录',confirmed:true});let r=await done(f,t.id);
 assert.equal(r.status,'failed');assert.equal(calls,0);assert.equal(r.spent,3);
 f.service.resume(user,t.id,{budget:10});r=await done(f,t.id);assert.equal(r.status,'awaiting_plan');assert.equal(f.calls.filter(c=>c.role==='xhs_note').length,1);f.db.close();
});
test('critical missing facts wait for input and intake schema rejects invalid routes',async()=>{
 const f=fixture({route:'clarify'}),p=await profile(f),t=f.service.createTask(user,{profileId:p.id,brief:'活动预告',budget:20,confirmed:true});
 const r=await done(f,t.id);assert.equal(r.status,'awaiting_input');assert.equal(r.note,undefined);
 assert.throws(()=>f.service.answerBrief(user,t.id,{answer:'',confirmed:true}));
 assert.throws(()=>parse('xhs_intake',{route:'invalid',guidance:'x'}));assert.throws(()=>parse('xhs_topics',{recommendation:'x',topics:[]}));f.db.close();
});
test('clear topics bypass suggestions and only research when explicitly requested',async()=>{
 let searches=0;const publisher={configured:()=>true,search:async()=>{searches++;return {feeds:[]};}};
 for(const needsResearch of [false,true]){
 const f=fixture({needsResearch,publisher}),p=await profile(f),t=f.service.createTask(user,{profileId:p.id,brief:'给新人介绍Excel去重方法',budget:20,confirmed:true});
 const r=await done(f,t.id);assert.equal(r.status,'awaiting_plan');assert.equal(r.topicSuggestions,undefined);assert.ok(f.calls.find(c=>c.role==='xhs_note').input.coachGuidance);assert.equal(r.spent,needsResearch?5:4);f.db.close();
 }assert.equal(searches,1);
});
test('answering a critical question continues from the user supplied fact without editing IP',async()=>{
 const f=fixture({route:'clarify'}),p=await profile(f),t=f.service.createTask(user,{profileId:p.id,brief:'活动预告',budget:20,confirmed:true});await done(f,t.id);
 f.route='direct';f.service.answerBrief(user,t.id,{answer:'活动时间10月1日',confirmed:true});const r=await done(f,t.id);
 assert.equal(r.status,'awaiting_plan');assert.match(f.calls.find(c=>c.role==='xhs_note').input.brief,/10月1日/);assert.deepEqual(f.service.owned(user.id,p.id).card,p.card);f.db.close();
});

test('numbered full draft with existing titles skips writer and layout changes persist without re-review',async()=>{
 const body='1. 准备资料\n核实真实信息。\n2. 规划路线\n从车站开始。';const f=draftFixture({title:'准备资料',body});
 const t=f.service.createTask(user,{brief:'准备资料\n'+body,budget:20,confirmed:true});await done(f,t.id);f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:'full'});let r=await done(f,t.id);
 assert.equal(r.status,'awaiting_plan');assert.equal(r.note.pages.map(p=>p.body).join(''),body);assert.equal(f.calls.filter(x=>x.role==='xhs_page_copy').length,0);assert.equal(f.calls.filter(x=>x.role==='xhs_design').length,1);
 r=f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai',layouts:['flow','balanced']});assert.equal(r.design.pages[0].layout,'flow');assert.equal(r.design.pages[1].layout,'balanced');assert.equal(r.review.approved,true);
 assert.throws(()=>f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai',layouts:['arbitrary','flow']}),/布局/);f.db.close();
});

test('ideas wait for image text choice before writing; none and full propagate to delivery',async()=>{
 for(const mode of ['none','full']){const f=fixture(),t=f.service.createTask(user,{brief:'写一篇学习方法笔记',budget:20,confirmed:true});let r=await done(f,t.id,false);assert.equal(r.status,'awaiting_image_text');assert.equal(r.note,undefined);assert.equal(f.calls.filter(c=>c.role==='xhs_note').length,0);f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:mode});r=await done(f,t.id,false);assert.equal(r.status,'awaiting_plan');assert.equal(f.calls.find(c=>c.role==='xhs_note').input.imageTextMode,mode);if(mode==='full')assert.deepEqual(r.note.pages,note.pages);else assert.equal(r.mode,'ai');f.db.close();}
});
test('budget can be raised before batch generation without resetting task or charging credits',async()=>{
 const f=fixture(),t=f.service.createTask(user,{brief:'写一篇学习方法',budget:7,confirmed:true});await done(f,t.id);let r=f.service.confirmPlan(user,t.id,{confirmed:true,mode:'ai'});const savedNote=JSON.stringify(r.note),spent=r.spent;assert.throws(()=>f.service.generateAll(user,t.id,{confirmedCost:9}),/预算不足/);assert.equal(f.service.owned(user.id,t.id).status,'awaiting_images');assert.throws(()=>f.service.updateBudget({id:'bob'},t.id,{budget:20,confirmed:true}));assert.throws(()=>f.service.updateBudget(user,t.id,{budget:101,confirmed:true}));r=f.service.updateBudget(user,t.id,{budget:20,confirmed:true});assert.equal(r.spent,spent);assert.equal(JSON.stringify(r.note),savedNote);assert.equal(r.confirmedPlan,true);f.service.generateAll(user,t.id,{confirmedCost:9});r=await done(f,t.id);assert.equal(r.status,'done');assert.equal(Object.keys(r.images).length,3);f.db.close();
});

test('MCP connection failures pause and resume the same research without repeating intake',async()=>{let connected=false,requests=0;const f=fixture({route:'explore',publisher:{configured:()=>true,search:async()=>{requests++;if(!connected)throw Object.assign(Error('请连接分析账号'),{code:'XHS_CONNECTION_REQUIRED'});return {feeds:[{id:'real',noteCard:{displayTitle:'真实样本',interactInfo:{likedCount:'42'}}}]};}}});const t=f.service.createTask(user,{brief:'写AI',budget:20,confirmed:true});let r=await done(f,t.id);assert.equal(r.status,'failed');assert.equal(r.errorCode,'XHS_CONNECTION_REQUIRED');assert.equal(r.spent,1);assert.ok(!r.researchAttempted);assert.ok(!r.topicSuggestions);connected=true;f.service.resume(user,t.id,{});r=await done(f,t.id);assert.equal(r.status,'awaiting_topic');assert.equal(r.errorCode,undefined);assert.equal(r.researchWarning,undefined);assert.equal(requests,2);assert.equal(f.calls.filter(c=>c.role==='xhs_intake').length,1);assert.equal(r.spent,3);f.db.close();});

test('full-text original creation preserves page content through review revisions and design',async()=>{
 const f=fixture({reviewApproved:false});
 try{const t=f.service.createTask(user,{brief:'按指定主题创作多页图文',budget:30,confirmed:true});await done(f,t.id,false);f.service.confirmImageText(user,t.id,{confirmed:true,imageTextMode:'full'});let r=await done(f,t.id,false);assert.equal(r.status,'awaiting_revision');assert.deepEqual(r.note.pages,note.pages);assert.notEqual(r.note.pages.map(p=>p.body).join(''),r.note.body);
 f.reviewApproved=true;f.service.revise(user,t.id,{confirmed:true,fingerprint:r.review.fingerprint});r=await done(f,t.id,false);assert.equal(r.status,'awaiting_plan');assert.deepEqual(r.note.pages,note.pages);assert.deepEqual(f.calls.find(c=>c.role==='xhs_design').input.note.pages,note.pages);assert.equal(f.calls.find(c=>c.role==='xhs_revision').input.creationMode,r.creationMode);
 }finally{f.db.close();}
});
test('page validation identifies the offending field for automatic repair',()=>{
 const invalid=structuredClone(note);invalid.pages[1].heading='长'.repeat(31);assert.throws(()=>parse('xhs_revision',invalid,{imageTextMode:'full'}),/pages\[1\]\.heading.*31.*30/);
});
