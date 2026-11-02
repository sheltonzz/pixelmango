const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {AsyncLocalStorage}=require('node:async_hooks');
const {parse,createSkills,mountSkills}=require('../server/agents/skills');
const {createTools}=require('../server/agents/tools');
const doc=(name='测试技能',tools='knowledge')=>`---\nname: ${name}\ndescription: 写作时使用\ntools: [${tools}]\n---\n\n# 方法\n只使用可核实事实。`;
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'mango-skills-')),db=new DatabaseSync(':memory:'),skills=createSkills(db,root);t.after(()=>{db.close();fs.rmSync(root,{recursive:true,force:true});});return {root,db,skills};}
test('skill Markdown validates metadata and rejects executable or malformed input',()=>{
 assert.equal(parse(doc()).name,'测试技能');assert.deepEqual(parse(doc('名称','knowledge, search')).tools,['knowledge','search']);
 assert.throws(()=>parse('just text'),/元信息/);assert.throws(()=>parse(doc().replace('tools: [knowledge]','tools: !exec rm')),/数组/);
 assert.throws(()=>parse(doc().replace('name: 测试技能','name: 测试技能\nname: duplicate')),/重复/);
 assert.throws(()=>parse(doc()+'字'.repeat(40000)),/40KB/);
});
test('independent files persist and accounts cannot edit each other; builtins are immutable and versions conflict',t=>{
 const {skills,db,root}=fixture(t);const builtinCount=skills.all('a').length;assert.ok(builtinCount>=16);
 const s=skills.save('a',{markdown:doc(),experts:['writer','xhs_writer']});assert.equal(skills.all('b').length,builtinCount);
 assert.throws(()=>skills.save('b',{version:s.version,markdown:doc('覆盖')},s.id),/不存在/);
 assert.throws(()=>skills.remove('b',s.id),/不存在/);assert.throws(()=>skills.save('a',{experts:['__proto__'],version:s.version},s.id),/有效专家/);
 assert.throws(()=>skills.save('a',{version:1,markdown:doc()},'writer--writing'),/复制/);
 assert.throws(()=>skills.save('a',{version:0,enabled:false},s.id),/已被修改/);
 const disabled=skills.save('a',{version:s.version,enabled:false},s.id);assert.equal(disabled.version,2);
 const reloaded=createSkills(db,root);assert.equal(reloaded.owned('a',s.id).markdown,doc());assert.equal(reloaded.owned('a',s.id).enabled,false);
 const dirs=fs.readdirSync(path.join(root,'agent-skills'));const folder=path.join(root,'agent-skills',dirs[0],s.id);assert.equal(fs.readFileSync(path.join(folder,'SKILL.md'),'utf8'),doc());
 skills.remove('a',s.id);assert.equal(skills.all('a').length,builtinCount);assert.equal(fs.existsSync(folder),false);
});
test('legacy Markdown migrates without changing ownership, assignments or versions and is idempotent',t=>{
 const {skills,db,root}=fixture(t),s=skills.save('a',{markdown:doc(),experts:['xhs_analyst'],enabled:false});
 const folder=path.join(root,'agent-skills',fs.readdirSync(path.join(root,'agent-skills'))[0],s.id),legacy=folder+'.md';
 fs.renameSync(path.join(folder,'SKILL.md'),legacy);fs.rmdirSync(folder);
 const migrated=createSkills(db,root).owned('a',s.id);assert.equal(migrated.version,s.version);assert.equal(migrated.enabled,false);assert.deepEqual(migrated.experts,['xhs_analyst']);assert.equal(migrated.markdown,doc());assert.equal(fs.existsSync(legacy),false);
 assert.equal(createSkills(db,root).owned('a',s.id).version,s.version);assert.throws(()=>skills.owned('b',s.id),/不存在/);
 fs.writeFileSync(legacy,doc('另一版本'));assert.throws(()=>createSkills(db,root),/不同版本/);assert.equal(fs.readFileSync(legacy,'utf8'),doc('另一版本'));assert.equal(fs.readFileSync(path.join(folder,'SKILL.md'),'utf8'),doc());
});
test('each built-in has its own SKILL.md folder and executable implementations stay beside their documents',t=>{
 const {skills}=fixture(t),root=path.join(__dirname,'../server/agents/skills');
 assert.equal(fs.readdirSync(root).filter(name=>name.endsWith('.md')).length,0);
 for(const s of skills.all('a'))assert.equal(fs.readFileSync(path.join(root,s.id,'SKILL.md'),'utf8'),s.markdown);
 assert.equal(require('../server/agents/tikhub'),require('../server/agents/skills/xhs_analyst--tikhub/scripts/tikhub'));
 assert.equal(require('../server/agents/xhs-hot'),require('../server/agents/skills/xhs_analyst--hot/scripts/xhs-hot'));
});
test('runtime selects only enabled assigned permitted skills, sends catalog without bodies, and invalidates cache',async t=>{
 const {skills}=fixture(t),s=skills.save('a',{markdown:doc('私有方法'),experts:['writer']});
 skills.save('b',{markdown:doc('其他用户秘密'),experts:['writer']});
 skills.save('a',{markdown:doc('外部技能','unconnected_api'),experts:['writer']});
 const events=[];let calls=0;const choose=async catalog=>{calls++;assert.ok(!JSON.stringify(catalog).includes('其他用户秘密'));assert.ok(!JSON.stringify(catalog).includes('只使用可核实事实'));assert.ok(!catalog.some(s=>s.name==='外部技能'));return [s.id];};
 const result=await skills.select('a','writer','写作',['knowledge'],choose,m=>events.push(m));assert.equal(result[0].instructions,'# 方法\n只使用可核实事实。');assert.ok(events.some(m=>m.includes('使用技能：私有方法')));
 await skills.select('a','writer','写作',['knowledge'],choose,()=>{});assert.equal(calls,1);
 skills.save('a',{version:s.version,enabled:false},s.id);
 await assert.rejects(()=>skills.select('a','writer','写作',['knowledge'],choose,()=>{}),/无效结果/);
});
test('selected skill reaches task and chat model input while tool permissions remain explicit',async t=>{
 const {skills,root}=fixture(t),s=skills.save('a',{markdown:doc(),experts:['writer']});const requestContext=new AsyncLocalStorage(),events=[],requests=[];
 const tools=createTools({dataDir:root,requestContext,skills,currentConfig:()=>({}),getTextConfig:()=>({apiUrl:'https://model.invalid',apiKey:'fake',model:'test'}),getImageConfig:()=>({}),getTavilyApiKey:()=>''});
 const original=global.fetch;global.fetch=async(url,options)=>{const body=JSON.parse(options.body),input=JSON.parse(body.messages[1].content);requests.push(input);const out=input.catalog?{skillIds:[s.id]}:input.availableTools?{reply:'已按方法回答',invite:[],brief:''}:{title:'有效标题'};return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(out)}}]}));};
 try{await tools.withUser({id:'a'},()=>tools.withProgress(m=>events.push(m),async()=>{await tools.text('title_editor',{query:'修改标题'});await tools.text('chat_writer',{query:'写文案',availableTools:['knowledge']});}));assert.equal(requests.filter(r=>r.selectedSkills?.[0]?.id===s.id).length,2);assert.deepEqual(requests.at(-1).availableTools,['knowledge']);assert.ok(events.includes('使用技能：测试技能 · V1'));}finally{global.fetch=original;}
});

test('truncated skill selection reports its cause while actual model calls remain visible',async t=>{
 const {root}=fixture(t),context=new AsyncLocalStorage(),events=[];
 const skills={select:async(uid,expert,query,available,choose)=>{await choose([{id:'writer--plain',name:'方法',description:'写作',version:1}]);return [];}};
 const tools=createTools({dataDir:root,requestContext:context,skills,currentConfig:()=>({}),getTextConfig:()=>({apiUrl:'https://model.invalid',apiKey:'private-key',model:'test'}),getImageConfig:()=>({}),getTavilyApiKey:()=>''});
 const original=global.fetch;
 global.fetch=async(url,options)=>{
   const body=JSON.parse(options.body),input=JSON.parse(body.messages[1].content);
   if(input.catalog){assert.ok(body.max_tokens>=1024);return Response.json({choices:[{finish_reason:'length',message:{content:''}}]});}
   return Response.json({choices:[{finish_reason:'stop',message:{content:'{"title":"测试标题"}'}}]});
 };
 try{
   const result=await tools.withUser({id:'a'},()=>tools.withProgress(message=>events.push(message),()=>tools.text('title_editor',{query:'修改标题'})));
   assert.equal(result.title,'测试标题');
   assert.ok(events.some(x=>x.includes('技能选择暂不可用（输出达到长度上限）')));
   assert.ok(events.some(x=>x.includes('文本模型请求开始')));
   assert.ok(events.some(x=>x.includes('文本模型响应已收到')));
   assert.ok(events.includes('文本模型结果校验通过'));
   assert.equal(events.join(' ').includes('private-key'),false);
 }finally{global.fetch=original;}
});
test('research trending insight is visible, selectable in task and chat, and respects search readiness',async t=>{
 const {skills,root}=fixture(t),id='research--trending-insight';
 const skill=skills.describe('a',{search:true}).find(s=>s.id===id);
 assert.equal(skill.name,'热点洞察');assert.deepEqual(skill.experts,['research']);assert.deepEqual(skill.blockedExperts,[]);assert.equal(skill.tools[0].ready,true);
 assert.equal(skills.describe('a',{search:false}).find(s=>s.id===id).tools[0].ready,false);
 const requestContext=new AsyncLocalStorage(),inputs=[];
 const tools=createTools({dataDir:root,requestContext,skills,currentConfig:()=>({}),getTextConfig:()=>({apiUrl:'https://model.invalid',apiKey:'fake',model:'test'}),getImageConfig:()=>({}),getTavilyApiKey:()=> 'fixture'});
 const original=global.fetch;global.fetch=async(url,options)=>{const input=JSON.parse(JSON.parse(options.body).messages[1].content);inputs.push(input);const result=input.catalog?{skillIds:[id]}:input.availableTools?{reply:'依据真实来源比较热点',invite:[],brief:''}:{summary:'热点洞察',topics:[1,2,3].map(n=>({title:'选题'+n,angle:'读者价值',reason:'真实来源'}))};return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(result)}}]}));};
 try{await tools.withUser({id:'a'},async()=>{await tools.text('research',{brief:'找本周行业热点',sources:[]});await tools.text('chat_research',{query:'分析本周热点',availableTools:['search']});});assert.equal(inputs.filter(i=>i.selectedSkills?.some(s=>s.id===id)).length,2);}finally{global.fetch=original;}
 const selected=await skills.select('a','research','热点',[],async()=>{throw new Error('No eligible skills');},()=>{});assert.deepEqual(selected,[]);
});

test('skill API rejects guests and cross-account writes',async t=>{
 const {skills}=fixture(t),routes=new Map(),app={get:(p,h)=>routes.set('GET '+p,h),post:(p,h)=>routes.set('POST '+p,h)};
 mountSkills(app,{skills,route:fn=>fn,ready:()=>({})});
 assert.throws(()=>routes.get('GET /api/agents/skills')({authUser:{id:'guest',isGuest:true}}),/登录/);
 const saved=routes.get('POST /api/agents/skills')({authUser:{id:'a'},body:{markdown:doc(),experts:['writer']}});
 assert.throws(()=>routes.get('POST /api/agents/skills/:id')({authUser:{id:'b'},params:{id:saved.id},body:{version:1,enabled:false}}),/不存在/);
});
test('xhs designer can generate portrait images in chat without wechat cover styles',async()=>{
 const toolsModule=require('../server/agents/chat-tools'),calls=[];const options={enabled:true,images:true};assert.ok(toolsModule.allowed('xhs_designer',options).includes('image'));
 const call={name:'image',arguments:{prompt:'为读书笔记设计封面'}};const args=toolsModule.validate('xhs_designer',call,options);
 const result=await toolsModule.execute({expert:'xhs_designer',user:{id:'a'},call,args,tools:{validateStyle:()=>{throw new Error('should not use wechat style');},image:async(...args)=>{calls.push(args);return {name:'image.png'};}}});assert.equal(result.kind,'image');assert.equal(calls[0][4],null);assert.deepEqual(calls[0][5],{portrait:true});
});

test('workbench cover sends the shared WeChat design guide even without skill selection',async t=>{
 const styleId=require('../server/agents/styles').catalog().covers[0].id;
 const {root}=fixture(t),requestContext=new AsyncLocalStorage(),requests=[],events=[];
 const tools=createTools({dataDir:root,requestContext,currentConfig:()=>({}),getTextConfig:()=>({apiUrl:'https://model.invalid',apiKey:'fake',model:'test'}),getImageConfig:()=>({}),getTavilyApiKey:()=>''});
 const guide=require('../server/agents/skills/visual--cover/scripts/design-guide').coverDesignGuide();
 const source=fs.readFileSync(path.join(__dirname,'../skills/image-gen/references/wechat-design.md'),'utf8');assert.ok(guide.includes(source));
 const original=global.fetch;global.fetch=async(url,options)=>{requests.push(JSON.parse(JSON.parse(options.body).messages[1].content));return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({concept:'居中主体，保留裁切边距',prompt:'横版自然光摄影',styleId,reason:'用户指定'})}}]}));};
 try{await tools.withUser({id:'a'},()=>tools.withProgress(m=>events.push(m),()=>tools.text('visual',{article:{title:'测试文章'},requestedStyle:styleId})));assert.equal(requests[0].coverDesignReference,guide);assert.equal(requests[0].requestedStyle,styleId);assert.ok(events.some(m=>m.includes('wechat-design.md')));}finally{global.fetch=original;}
});

test('photo understanding sends real multimodal parts to the writer model',async t=>{
 const {root}=fixture(t),requestContext=new AsyncLocalStorage();let request;
 const tools=createTools({dataDir:root,requestContext,currentConfig:()=>({expertModels:{xhs_writer:{enabled:true,apiUrl:'https://model.invalid',apiKey:'fake',model:'vision-test'}}}),getTextConfig:()=>({}),getImageConfig:()=>({}),getTavilyApiKey:()=>''});
 const original=global.fetch;global.fetch=async(url,options)=>{request=JSON.parse(options.body);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({observations:['一张照片'],question:''})}}]}));};
 try{await tools.withUser({id:'a'},()=>tools.text('xhs_photo_read',{brief:'图片分享',visionImages:['data:image/png;base64,AAAA']}));assert.equal(request.model,'vision-test');assert.equal(request.messages[1].content[1].type,'image_url');assert.equal(request.messages[1].content[1].image_url.url,'data:image/png;base64,AAAA');assert.doesNotMatch(request.messages[1].content[0].text,/base64/);}finally{global.fetch=original;}
});
