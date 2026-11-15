const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createXhs}=require('../server/agents/xiaohongshu');
const {reviewFingerprint,currentReview}=require('../server/agents/xhs-review');
const visual=require('../public/templates/xiaohongshu/styles');
const renderer=require('../public/templates/xiaohongshu/renderer');
function setup(t,{mode='ai-full',reference=true}={}){
 const db=new DatabaseSync(':memory:'),calls=[];let charged=0;
 const tools={withUser:(u,f)=>f(),imageReferenceSupported:()=>reference,image:async(prompt,id,u,suffix,style,options)=>{const saved=JSON.parse(db.prepare('SELECT payload FROM xhs_records WHERE id=?').get(id).payload);assert.ok(Object.values(saved.generationPrompts).some(p=>p.prompt===prompt));calls.push({prompt,options});return {name:id+'_'+calls.length+'.png',mime:'image/png'};}};
 const service=createXhs({db,tools,billing:{reserveCredits:(u,c)=>{charged+=c;return {c};},settleCredits:(r,ok)=>{if(!ok)charged-=r.c;}}});
 const r={id:'visual',userId:'alice',kind:'task',status:'awaiting_plan',events:[],images:{},budget:30,spent:0,imageTextMode:'summary',visualVersion:2,templateStyle:'notion',mode,note:{title:'标题',body:'发布正文',tags:[],pages:[{heading:'第一页标题',body:'第一条事实。第二条事实。'},{heading:'第二页标题',body:'另一条事实。'}]},creationMode:'draft',design:{reason:'测试',recommendedMode:mode,pages:[{prompt:'树木示意',layout:'balanced'},{prompt:'流程示意',layout:'flow'}]}};
 r.review={approved:true,fingerprint:reviewFingerprint(r)};db.prepare('INSERT INTO xhs_records VALUES(?,?,?,?)').run(r.id,r.userId,r.kind,JSON.stringify(r));
 t.after(()=>db.close());return {db,calls,service,r,tools,get charged(){return charged;}};
}
async function done(f){for(let i=0;i<100;i++){const r=f.service.owned('alice','visual');if(r.status!=='running')return r;await new Promise(r=>setTimeout(r,2));}throw Error('timeout');}
const user={id:'alice'};
test('full-card generation saves final prompts, generates later pages independently and never duplicates successful pages',async t=>{
 const f=setup(t);f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai-full'});

 f.service.generateAll(user,'visual',{confirmedCost:6});let r=await done(f);assert.equal(r.status,'done');assert.equal(f.charged,6);assert.equal(f.calls.length,2);
 assert.match(f.calls[0].prompt,/第一页标题/);assert.match(f.calls[0].prompt,/第一条事实/);assert.doesNotMatch(f.calls[0].prompt,/只生成无文字|中文由程序/);
 assert.equal(f.calls[0].options.referenceImage,undefined);assert.equal(f.calls[1].options.referenceImage,undefined);assert.doesNotMatch(f.calls[1].prompt,/参考图是本组第1页/);
 assert.throws(()=>f.service.generateAll(user,'visual',{confirmedCost:6}),/所有页面/);assert.equal(f.calls.length,2);
 const changed=structuredClone(r.note);changed.pages[1].body='用户修改的第二页';r=f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai-full',note:changed});assert.ok(r.images[0]);assert.equal(r.images[1],undefined);assert.equal(r.imageHistory.length,1);assert.equal(r.review,undefined);
 assert.throws(()=>f.service.generateAll(user,'visual',{confirmedCost:3}),/审核/);
});
test('switching production modes clears current images but preserves historical assets and copy review',async t=>{
 const f=setup(t);f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai-full'});f.service.generateAll(user,'visual',{confirmedCost:6});await done(f);
 let r=f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai'});assert.deepEqual(r.images,{});assert.equal(r.imageHistory.length,2);assert.equal(currentReview(r),true);
 f.service.generateAll(user,'visual',{confirmedCost:6});r=await done(f);assert.equal(r.status,'done');assert.equal(f.charged,12);assert.match(f.calls[2].prompt,/只生成无文字视觉素材/);assert.doesNotMatch(f.calls[2].prompt,/第一页标题/);
 const changed=structuredClone(r.note);changed.pages[0].body='程序排字的新正文';r=f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai',note:changed});assert.equal(Object.keys(r.images).length,2);assert.equal(r.review,undefined);
});
test('unsupported reference providers can generate a single later page and original photos are not required',async t=>{
 const f=setup(t,{reference:false,mode:'ai'});f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai'});f.service.generate(user,'visual',{index:1,confirmedCost:3});const r=await done(f);assert.equal(r.status,'awaiting_images');assert.equal(f.calls[0].options.referenceImage,undefined);assert.equal(f.charged,3);
});
test('new plans reject retired styles and template mode; palette changes require new images',async t=>{
 const f=setup(t);assert.throws(()=>f.service.confirmPlan(user,'visual',{confirmed:true,mode:'template'}),/制作|请选择/);assert.throws(()=>f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai',templateStyle:'paper'}),/风格/);assert.throws(()=>f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai',palette:'unknown'}),/配色/);
 f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai'});f.service.generateAll(user,'visual',{confirmedCost:6});await done(f);const r=f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai',palette:'neon'});assert.deepEqual(r.images,{});assert.equal(currentReview(r),true);
});
test('catalog matches twelve styles and eight layouts, recommendations respect long text and no-text mode',()=>{
 assert.equal(Object.keys(visual.activeStyles).length,12);assert.equal(Object.keys(renderer.activeLayouts).length,8);
 for(const old of ['paper','editorial','contrast','notebook','natural','illustration','creator-talk','cosmic-minimal','bilingual-journal'])assert.equal(visual.activeStyles[old],undefined);
 assert.equal(visual.recommend('sketch-notes',[]).mode,'ai-full');assert.equal(visual.recommend('sketch-notes',[],'full').mode,'ai');assert.equal(visual.recommend('bold',[],'none').mode,'ai');
 const c={fillText(){assert.fail('full card must never overlay text');},fillRect(){assert.fail('full card must never overlay panels');}};
 assert.equal(renderer.render(c,{mode:'ai-full',page:{heading:'标题',body:'正文'}}).ok,true);
 const none=visual.compile({prompt:'森林',style:'warm',mode:'ai-full',imageTextMode:'none',page:{heading:'不能出现',body:'同样不能出现'}});assert.doesNotMatch(none,/不能出现/);assert.match(none,/无任何文字/);
});
test('reference capability and provider payloads preserve first-page image and portrait size',async t=>{
 const {imageReferenceSupported,generateWithImageAdapter}=require('../server/adapters/image');assert.equal(imageReferenceSupported({provider:'custom',model:'unknown'}),false);assert.equal(imageReferenceSupported({provider:'volcengine',model:'doubao-seedream-4-5'}),true);
 const original=global.fetch,requests=[];global.fetch=async(url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,text:async()=>JSON.stringify({data:[{url:'https://example.com/img.png'}],output:{choices:[{message:{content:[{image:'https://example.com/img.png'}]}}]}})};};t.after(()=>global.fetch=original);
 await generateWithImageAdapter({provider:'volcengine',apiKey:'fake',model:'doubao-seedream-4-5',prompt:'新内容',outputSize:'1728x2304',referenceImages:['data:image/png;base64,AA==']});assert.deepEqual(requests[0].image,['data:image/png;base64,AA==']);assert.equal(requests[0].size,'1728x2304');assert.equal(Object.hasOwn(requests[0],'sequential_image_generation'),false);
 await generateWithImageAdapter({provider:'aliyun',apiKey:'fake',model:'qwen-image-edit',prompt:'新内容',referenceImages:['data:image/png;base64,AA==']});assert.deepEqual(requests[1].input.messages[0].content,[{image:'data:image/png;base64,AA=='},{text:'新内容'}]);
});

for(const changedIndex of [null,1])test('expert revision preserves unaffected images: '+changedIndex,async t=>{
 const f=setup(t);f.service.confirmPlan(user,'visual',{confirmed:true,mode:'ai-full'});f.service.generateAll(user,'visual',{confirmedCost:6});let r=await done(f);
 const original=structuredClone(r);r.review.blockingIssues=[];r.review.suggestions=['可调整文案'];f.db.prepare('UPDATE xhs_records SET payload=? WHERE id=?').run(JSON.stringify(r),r.id);
 f.tools.text=async(role,input)=>{if(role==='xhs_revision'){const n=structuredClone(input.note);n.body='修改发布正文';if(changedIndex!==null)n.pages[changedIndex].body='改后的逐页内容';return n;}if(role==='xhs_review')return {summary:'通过',blockingIssues:[],suggestions:[]};if(role==='xhs_design')return {reason:'设计',templateStyle:'bold',recommendedMode:'ai',pages:input.note.pages.map(()=>({prompt:'修改后的配图',layout:'dense'}))};throw Error(role);};
 f.service.revise(user,'visual',{confirmed:true,fingerprint:r.review.fingerprint,feedback:'调整文字'});r=await done(f);
 assert.equal(r.status,'awaiting_plan');assert.deepEqual(r.images[0],original.images[0]);assert.equal(r.mode,'ai-full');assert.equal(r.templateStyle,'notion');
 if(changedIndex===null){assert.deepEqual(r.images,original.images);assert.deepEqual(r.design,original.design);}else{assert.equal(r.images[1],undefined);assert.deepEqual(r.design.pages[0],original.design.pages[0]);assert.equal(r.imageHistory.length,1);}
});
