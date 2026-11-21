const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {listBuiltins}=require('../server/agents/skills');
const {EXPERT_TOOLS}=require('../server/agents/registry');
const chat=require('../server/agents/chat-tools');
const {planPoster}=require('../server/agents/skills/visual--activity-poster/scripts/plan');

test('all imported skills have valid references, permitted default owners and exclude Khazix',()=>{
 const skills=listBuiltins();assert.equal(skills.length,fs.readdirSync(path.resolve(__dirname,'../server/agents/skills'),{withFileTypes:true}).filter(entry=>entry.isDirectory()&&fs.existsSync(path.resolve(__dirname,'../server/agents/skills',entry.name,'SKILL.md'))).length);assert.equal(new Set(skills.map(s=>s.id)).size,skills.length);assert.ok(skills.some(s=>s.id==='xhs_publisher--review'));assert.ok(!skills.some(s=>/khazix|卡兹克/.test(s.id+s.name)));
 for(const s of skills){for(const e of s.experts)assert.ok(s.tools.every(t=>EXPERT_TOOLS[e].includes(t)||(t==='search'&&EXPERT_TOOLS[e].includes('review_search'))),s.id+':'+e);const manifest=path.resolve(__dirname,'../server/agents/skills',s.id,'references.json');if(fs.existsSync(manifest))for(const ref of JSON.parse(fs.readFileSync(manifest)))assert.ok(fs.statSync(path.resolve(__dirname,'../skills',ref)).isFile(),ref);}
 assert.deepEqual(skills.find(s=>s.id==='writer--plain').experts,['writer','xhs_writer']);
 assert.deepEqual(skills.find(s=>s.id==='visual--product-poster').experts,['visual','xhs_designer']);
});
test('specialist tools reject wrong roles and invalid requests; deep insight costs two',()=>{
 const options={enabled:true,images:true};
 assert.throws(()=>chat.validate('writer',{name:'trending_insight',arguments:{question:'热点'}},options),/无权/);
 assert.throws(()=>chat.validate('research',{name:'trending_report',arguments:{articles:[]}},options),/2–8/);
 assert.throws(()=>chat.validate('visual',{name:'poster_plan',arguments:{topic:'测试',copy:'文案',category:'产品分享',ratio:'invalid'}},options),/比例/);
 const args=chat.validate('research',{name:'trending_insight',arguments:{question:'本周科技',analysisMode:'deep'}},options);assert.equal(args.timeRange,'week');assert.equal(chat.cost('trending_insight',args),2);assert.equal(chat.cost('trending_insight',{}),1);
 assert.ok(!chat.allowed('visual',{enabled:true,images:false}).includes('body_image'));
});
test('shared poster plan loads original rules, removes invented facts and retains editable design',async()=>{
 let seen='';const config={model:'expert-model'};
 const plan=await planPoster({topic:'咖啡',copy:'手工烘焙\n价格：99元',category:'产品分享',style:'自然风',ratio:'3:4'},{config,callAIWithTimeout:async(prompt,cfg)=>{seen=prompt;assert.equal(cfg,config);return JSON.stringify({choices:[{message:{content:JSON.stringify({title:'咖啡',subtitle:'分享好风味',sellingPoints:['手工烘焙','世界第一'],details:['价格：1元','价格：99元'],backgroundPrompt:'植物与柔光',design:{}})}}]});}});
 assert.match(seen,/产品/);assert.deepEqual(plan.sellingPoints,['手工烘焙']);assert.ok(!plan.details.includes('价格：1元'));assert.ok(plan.typography);assert.ok(plan.frames);assert.equal(plan.category,'产品分享');
 await assert.rejects(()=>planPoster({},{config,callAIWithTimeout:()=>{throw new Error('must not call');}}),/填写/);
});
test('tools dispatch to shared services without HTTP billing and keep body images horizontal',async()=>{
 const calls=[],tools={trendingInsight:async args=>{calls.push(args);return {sources:[]};},posterPlan:async(args,expert)=>({kind:'poster',input:args,expert}),image:async(...args)=>{calls.push(args);return {name:'asset.png'};}};
 const base={tools,user:{id:'owner'},chat:{},expert:'research'};
 await chat.execute({...base,call:{name:'trending_insight'},args:{question:'热点',analysisMode:'deep'}});assert.equal(calls[0].analysisMode,'deep');
 const poster=await chat.execute({...base,expert:'xhs_designer',call:{name:'poster_plan'},args:{category:'产品分享'}});assert.equal(poster.kind,'poster');assert.equal(poster.expert,'xhs_designer');
 const image=await chat.execute({...base,expert:'visual',call:{name:'body_image'},args:{prompt:'横版文章插图'}});assert.equal(image.kind,'image');assert.deepEqual(calls[1].at(-1),{body:true});
});

test('shared report validates sources, uses the selected model and rejects provider failure',async()=>{
 const {generateReport}=require('../server/agents/skills/research--report/scripts/report');
 const config={apiUrl:'https://fixture.invalid/text',apiKey:'fake',model:'research-specific'},original=global.fetch;
 const articles=[1,2].map(i=>({title:'来源'+i,url:'https://example.com/'+i,content:'真实资料摘要'}));
 try{
  global.fetch=async(url,options)=>{const body=JSON.parse(options.body);assert.equal(body.model,'research-specific');assert.match(body.messages[0].content,/真实资料摘要/);return new Response(JSON.stringify({choices:[{message:{content:'<h1>测试报告</h1>'}}]}));};
  const result=await generateReport({keyword:'行业',articles},config);assert.equal(result.articleCount,2);assert.match(result.report,/测试报告/);
  await assert.rejects(()=>generateReport({articles:[]},config),/至少选择/);
  global.fetch=async()=>new Response(JSON.stringify({error:{message:'upstream unavailable'}}),{status:503});
  await assert.rejects(()=>generateReport({articles},config),/upstream unavailable/);
 }finally{global.fetch=original;}
});
