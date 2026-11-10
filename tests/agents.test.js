const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createStore } = require('../server/agents/store');
const { createEngine } = require('../server/agents/engine');
const { parseResult, formatArticle, publicIp } = require('../server/agents/tools');
const {catalog,validateStyle,renderLayout,coverPrompt}=require('../server/agents/styles');

const user = { id:'alice', isGuest:false };
const article = { title:'测试文章', digest:'文章摘要', sections:[{heading:'第一部分',paragraphs:['有来源的内容。']}] };
function fixture(overrides = {},intakeRequired=false) {
  const db = new DatabaseSync(':memory:');
  const store = createStore(db), ledger = new Map();
  let balance = 200, serial = 0;
  const billing = {
    reserveCredits(userId, cost) {
      if (!cost) return null;
      if (balance < cost) throw new Error('积分不足');
      balance -= cost;
      const r = { reservationId:String(++serial), userId, cost }; ledger.set(r.reservationId,{...r,status:'reserved'}); return r;
    },
    settleCredits(r, success) {
      if (!r) return;
      const record = ledger.get(r.reservationId);
      if (record.status !== 'reserved') return;
      record.status = success ? 'settled' : 'refunded';
      if (!success) balance += r.cost;
    }
  };
  const calls = [];
  const tools = {
    catalog,validateStyle,availability(){return {image:true};},
    async material(mediaId){calls.push('material');return {source:'material',media_id:mediaId,url:'/material'};},
    preflight() {}, preflightPublish() {}, withUser(u, fn) { return fn(); },
    async text(role) {
      calls.push(role);
      return {revision_planner:{articleScope:'full',sectionIndexes:[],changeLayout:false,changeCover:false,reason:'修改正文'},chief:{goal:'目标',query:'资料',outline:['要点'],tone:'自然'}, chief_topics:{summary:'资料摘要',topics:[0,1,2].map(i=>({title:`选题 ${i}`,angle:'角度',reason:'原因'}))},writer:article,reviewer:{approved:true,summary:'通过',issues:[]},publisher:{styleId:'general:business',reason:'结构清晰'},visual:{concept:'封面概念',prompt:'landscape',styleId:'clean-professional',reason:'内容专业'}}[role];
    },
    async search() { calls.push('search'); return [{title:'来源',url:'https://example.com',content:'内容'}]; },
    async image() { calls.push('image'); return { name:'cover.png', url:'/cover' }; },
    format:formatArticle,
    async formatAI(a){calls.push("formatAI");return formatArticle(a);},
    async upload() { calls.push('upload'); return {media_id:'cover-id'}; },
    async draft() { calls.push('draft'); return {media_id:'draft-id'}; }, ...overrides
  };
  return { store,billing,tools,calls,ledger, balance:()=>balance, engine:createEngine({store,billing,tools,intakeRequired}) };
}
async function ready(f) {
  const task = f.engine.create(user,{brief:'帮我写一篇测试公众号文章',budget:20});
  await f.engine.idle(task.id);
  assert.equal(f.store.get(task.id,user.id).status,'awaiting_topic');
  f.engine.topic(user,task.id,0); await f.engine.idle(task.id);
  if(f.store.get(task.id,user.id).status==='awaiting_cover'){
    assert.equal(f.calls.includes('image'),false);
    f.engine.changeDelivery(user,task.id,{type:'cover',source:'ai',confirmed:true});await f.engine.idle(task.id);
  }
  return f.store.get(task.id,user.id);
}
test('experts hand off real outputs; publishing requires approval and is idempotent', async () => {
  const f=fixture(), task=await ready(f);
  for(const step of Object.values(task.steps)){
    assert.match(step.activity[0].message,/开始执行工具/);
    assert.match(step.activity.at(-1).message,/工具执行完成/);
    assert.ok(Number.isFinite(Date.parse(step.activity[0].at)));
  }
  assert.equal(task.status,'awaiting_review'); assert.equal(task.spent,10); assert.equal(f.balance(),190);
  assert.ok(!task.artifacts.html.includes('https://example.com'));assert.ok(!task.artifacts.html.includes('参考资料'));
  assert.deepEqual(f.calls.slice(0,5),['chief','search','chief_topics','writer','reviewer']);
  await assert.rejects(f.engine.publish(user,task.id,false),/明确确认/);
  assert.equal(f.calls.includes('draft'),false);
  const published=await f.engine.publish(user,task.id,true);
  assert.equal(published.status,'published'); assert.equal(published.artifacts.draft.media_id,'draft-id');
  await f.engine.publish(user,task.id,true); assert.equal(f.calls.filter(x=>x==='draft').length,1);
  assert.throws(()=>f.engine.owned(task.id,'bob'),/不存在/);
});
test('failed image is refunded; resume reuses completed writing and research', async () => {
  let attempt=0;
  const f=fixture({async image(){if(++attempt===1)throw new Error('image offline');return {url:'/cover',name:'cover.png'};}});
  const task=await ready(f); assert.equal(task.status,'failed'); assert.equal(task.spent,7); assert.equal(f.balance(),193);
  const before=f.calls.length;
  f.engine.resume(user,task.id); await f.engine.idle(task.id);
  const resumed=f.store.get(task.id,user.id);
  assert.equal(resumed.status,'awaiting_review');assert.equal(resumed.spent,10);assert.equal(f.calls.length,before);assert.equal(attempt,2);
});
test('bounded editorial loop and explicit revision', async () => {
  const f=fixture(); const original=f.tools.text;
  f.tools.text=async(role,input)=>role==='reviewer'?{approved:false,summary:'缺少依据',issues:['删除没有依据的数字']}:original(role,input);
  const task=await ready(f);assert.equal(task.status,'needs_revision');assert.equal(Object.keys(task.steps).filter(k=>k.startsWith('review_')).length,3);
  await assert.rejects(f.engine.publish(user,task.id,true),/确认/);
  f.tools.text=original;
  f.engine.revise(user,task.id,'删除所有没有依据的数字');await f.engine.idle(task.id);
  assert.equal(f.store.get(task.id,user.id).status,'awaiting_cover');
});
test('ambiguous external write cannot be blindly retried', async () => {
  const f=fixture({async draft(){throw new Error('network lost');}}), task=await ready(f);
  assert.equal((await f.engine.publish(user,task.id,true)).status,'publish_unknown');
  await assert.rejects(f.engine.publish(user,task.id,true),/确认/);
  assert.throws(()=>f.engine.resume(user,task.id),/无需继续/);
  assert.throws(()=>f.engine.reconcile(user,task.id,{exists:false}),/核实/);
  assert.equal(f.engine.reconcile(user,task.id,{checked:true,exists:false}).status,'awaiting_review');
});
test('restart refunds interrupted work and preserves durable checkpoints', async () => {
  const f=fixture();const t=f.store.create(user.id,{brief:'恢复测试',budget:20});
  const reservation=f.billing.reserveCredits(user.id,3);
  t.steps.image={status:'running',cost:3,reservation};t.status='running';f.store.save(t);
  const engine=createEngine(f);
  assert.equal(engine.owned(t.id,user.id).status,'paused');assert.equal(f.balance(),200);
  const again=createEngine(f);assert.equal(f.balance(),200);assert.equal(again.owned(t.id,user.id).steps.image.status,'interrupted');
});
test('model HTML is escaped, malformed reviews are rejected and private image hosts are blocked', () => {
  assert.ok(formatArticle({...article,digest:'<script>alert(1)</script>'}).includes('&lt;script&gt;'));
  assert.throws(()=>parseResult('reviewer','{"approved":"true","issues":[]}'));
  assert.equal(parseResult('reviewer','{"approved":true,"summary":"问题","issues":["未解决"]}').approved,false);
  for(const ip of ['127.0.0.1','10.1.2.3','192.168.1.1','169.254.169.254','::1','::ffff:127.0.0.1','fc00::1'])assert.equal(publicIp(ip),false,ip);
  assert.equal(publicIp('8.8.8.8'),true);
});

test('pause retains the completed in-flight step and prevents duplicate concurrent runs', async () => {
  const f=fixture();
  const task=f.engine.create(user,{brief:'测试暂停后可以继续完成内容任务',budget:20});
  assert.throws(()=>f.engine.create(user,{brief:'不能同时启动另一个生成任务',budget:20}),/正在执行/);
  f.engine.stop(user,task.id);await f.engine.idle(task.id);
  const paused=f.store.get(task.id,user.id);assert.equal(paused.status,'paused');assert.equal(paused.steps.plan.status,'done');assert.equal(paused.spent,1);
  f.engine.resume(user,task.id);await f.engine.idle(task.id);
  assert.equal(f.store.get(task.id,user.id).status,'awaiting_topic');assert.equal(f.calls.filter(c=>c==='chief').length,1);
});

test('budget stops new paid work and can be increased without charging successful steps again', async () => {
  const f=fixture(),original=f.tools.text;let reviews=0;
  f.tools.text=async(role,input)=>role==='reviewer'&&reviews++===0?{approved:false,summary:'需要修改',issues:['补充说明']}:original(role,input);
  const task=f.engine.create(user,{brief:'测试预算不足时停止并允许增加预算',budget:10});await f.engine.idle(task.id);
  f.engine.topic(user,task.id,0);await f.engine.idle(task.id);
  f.engine.changeDelivery(user,task.id,{type:'cover',source:'ai',confirmed:true});await f.engine.idle(task.id);
  const stopped=f.store.get(task.id,user.id);assert.equal(stopped.status,'failed');assert.match(stopped.error,/预算/);assert.equal(stopped.spent,9);assert.equal(f.calls.includes('image'),false);
  f.engine.resume(user,task.id,20);await f.engine.idle(task.id);
  const done=f.store.get(task.id,user.id);assert.equal(done.status,'awaiting_review');assert.equal(done.spent,12);assert.equal(f.balance(),188);
});

test('changing layout or material never rewrites content; replaced published output is marked unsynced',async()=>{
  const f=fixture(),task=await ready(f);await f.engine.publish(user,task.id,true);
  const before=f.calls.filter(c=>['writer','reviewer','image'].includes(c)).length;
  f.engine.changeDelivery(user,task.id,{type:'layout',styleId:'custom:cyberpunk',confirmed:true});await f.engine.idle(task.id);
  let updated=f.store.get(task.id,user.id);assert.equal(updated.draftOutdated,true);assert.equal(updated.status,'awaiting_review');assert.equal(updated.spent,11);
  assert.equal(updated.artifacts.layout.styleId,'custom:cyberpunk');
  f.engine.changeDelivery(user,task.id,{type:'cover',source:'material',mediaId:'valid-material-id'});await f.engine.idle(task.id);
  updated=f.store.get(task.id,user.id);assert.equal(updated.artifacts.cover.source,'material');assert.equal(updated.spent,11);assert.equal(f.calls.filter(c=>['writer','reviewer','image'].includes(c)).length,before);
  assert.deepEqual(updated.artifacts.article,article);
  await f.engine.publish(user,task.id,true);assert.equal(f.calls.filter(c=>c==='draft').length,2);
});

test('failed cover replacement preserves old artwork; can switch to material without rerunning the failed operation',async()=>{
  const f=fixture(),task=await ready(f),old=task.artifacts.cover;
  assert.throws(()=>f.engine.changeDelivery(user,task.id,{type:'cover',source:'ai'}),/确认/);
  f.tools.image=async()=>{throw new Error('403 model denied');};
  f.engine.changeDelivery(user,task.id,{type:'cover',source:'ai',confirmed:true});await f.engine.idle(task.id);
  assert.deepEqual(f.store.get(task.id,user.id).artifacts.cover,old);
  f.engine.changeDelivery(user,task.id,{type:'cover',source:'material',mediaId:'valid-material-id'});await f.engine.idle(task.id);
  assert.equal(f.store.get(task.id,user.id).status,'awaiting_review');assert.equal(f.store.get(task.id,user.id).pendingOp,null);
  assert.equal(f.store.get(task.id,user.id).spent,11);
});

test('all custom templates preserve real paragraphs and original component CSS without sample text',()=>{
  const a={...article,digest:'当前真实摘要',sections:[{heading:'当前真实章节',paragraphs:['第一段 <script>bad</script>','活动名称：测试\n活动时间：周四\r\n活动地点：公园','末尾不能丢失']}]};
  for(const s of catalog().layouts.filter(s=>s.id.startsWith('custom:'))){
    const html=renderLayout(a,[],s.id);
    assert.ok(html.includes('当前真实摘要'),s.id);assert.ok(html.includes('当前真实章节'),s.id);assert.ok(html.includes('末尾不能丢失'),s.id);
    assert.ok(html.includes('活动名称：测试<br>活动时间：周四<br>活动地点：公园'),s.id);
    assert.ok(html.includes('style='));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('图片占位'));assert.ok(!html.includes('{{'));assert.ok(!html.includes('章节标题'));
  }
  assert.throws(()=>validateStyle('layouts','../../secret'));
  assert.ok(coverPrompt('clean-professional').length>20);
  assert.equal(parseResult('publisher','说明：\n```json\n{"styleId":"general:business","reason":"结构清楚"}\n```').styleId,'general:business');
  assert.throws(()=>parseResult('publisher','{"styleId":"general:business","reason":"未完成'));
});


test('title revision changes only title, preserves cover/layout and charges only planner, writer, review',async()=>{
 const f=fixture(),task=await ready(f),base=structuredClone(task.artifacts),original=f.tools.text;
 f.tools.text=async(role,input)=>{
   if(role==='revision_planner')return {articleScope:'title',sectionIndexes:[],changeLayout:false,changeCover:false,reason:'仅改标题'};
   if(role==='title_editor')return {title:'新标题',sections:[{heading:'不应采用',paragraphs:['不应采用']}],digest:'不应采用'};
   return original(role,input);
 };
 f.engine.revise(user,task.id,'只修改标题，更直接一些');await f.engine.idle(task.id);
 const updated=f.store.get(task.id,user.id);assert.equal(updated.status,'awaiting_review');assert.equal(updated.artifacts.article.title,'新标题');
 assert.deepEqual(updated.artifacts.article.sections,base.article.sections);assert.equal(updated.artifacts.article.digest,base.article.digest);
 assert.deepEqual(updated.artifacts.cover,base.cover);assert.deepEqual(updated.artifacts.layout,base.layout);assert.equal(updated.spent-task.spent,3);
 assert.equal(f.calls.filter(x=>x==='image').length,1);
});

test('section revision preserves every unselected section; review failure resumes cached edit without another charge',async()=>{
 const f=fixture(),task=await ready(f);task.artifacts.article.sections.push({heading:'保留章节',paragraphs:['保持原文']});f.store.save(task);
 const original=f.tools.text;let edits=0,reviews=0;
 f.tools.text=async(role,input)=>{
   if(role==='revision_planner')return {articleScope:'sections',sectionIndexes:[0],changeLayout:false,changeCover:false,reason:'仅第一节'};
   if(role==='section_editor'){edits++;return {sections:[{index:0,heading:'修改章节',paragraphs:['新的正文']}]};}
   if(role==='reviewer'&&++reviews===1)throw Object.assign(new Error('HTTP 403'),{httpStatus:403});
   return original(role,input);
 };
 f.engine.revise(user,task.id,'只修改第一节，其他保持原样');await f.engine.idle(task.id);
 let updated=f.store.get(task.id,user.id);assert.equal(updated.status,'failed');assert.deepEqual(updated.artifacts,task.artifacts);
 assert.equal(updated.steps.revision_review_r1_0.recovery.kind,'configuration');
 f.engine.resume(user,task.id);await f.engine.idle(task.id);updated=f.store.get(task.id,user.id);
 assert.equal(updated.status,'awaiting_review');assert.equal(edits,1);assert.equal(updated.spent-task.spent,3);
 assert.deepEqual(updated.artifacts.article.sections[1],task.artifacts.article.sections[1]);assert.equal(updated.artifacts.article.sections[0].heading,'修改章节');
});

test('cover-only revision asks source without invoking writer, reviewer or image; old cover survives until replacement',async()=>{
 const f=fixture(),task=await ready(f),original=f.tools.text,before=f.calls.length;
 f.tools.text=async(role,input)=>role==='revision_planner'?{articleScope:'none',sectionIndexes:[],changeLayout:false,changeCover:true,reason:'仅更换封面'}:original(role,input);
 f.engine.revise(user,task.id,'封面换成科技风格');await f.engine.idle(task.id);
 let updated=f.store.get(task.id,user.id);assert.equal(updated.status,'awaiting_cover');assert.equal(updated.spent-task.spent,1);assert.deepEqual(updated.artifacts,task.artifacts);assert.equal(f.calls.length,before);
 f.engine.changeDelivery(user,task.id,{type:'cover',source:'material',mediaId:'fixture-material'});await f.engine.idle(task.id);
 updated=f.store.get(task.id,user.id);assert.equal(updated.status,'awaiting_review');assert.equal(updated.coverChangeRequested,false);
});

test('layout-only revision reuses article and cover without rewriting or reviewing',async()=>{
 const f=fixture(),task=await ready(f),original=f.tools.text,before=f.calls.length;
 f.tools.text=async(role,input)=>role==='revision_planner'?{articleScope:'none',sectionIndexes:[],changeLayout:true,changeCover:false,reason:'仅排版'}:original(role,input);
 f.engine.revise(user,task.id,'排版换成更简洁的风格');await f.engine.idle(task.id);
 const updated=f.store.get(task.id,user.id);assert.equal(updated.status,'awaiting_review');assert.deepEqual(updated.artifacts.article,task.artifacts.article);assert.deepEqual(updated.artifacts.cover,task.artifacts.cover);
 assert.deepEqual(f.calls.slice(before),['publisher']);assert.equal(updated.spent-task.spent,2);
});

test('search transient failure retries once with one reservation; authorization failure does not retry',async()=>{
 let calls=0;const f=fixture({async search(){calls++;if(calls===1)throw Object.assign(new Error('temporarily unavailable'),{httpStatus:503});return [];}});
 const task=f.engine.create(user,{brief:'请研究公众号写作的相关资料',budget:20});await f.engine.idle(task.id);
 const updated=f.store.get(task.id,user.id);assert.equal(updated.status,'awaiting_topic');assert.equal(calls,2);assert.equal(updated.spent,3);assert.equal(updated.steps.search.activity.filter(item=>item.message.includes('自动重试')).length,1);assert.match(updated.steps.search.activity.at(-1).message,/工具执行完成/);
 let denied=0;const g=fixture({async search(){denied++;throw Object.assign(new Error('denied'),{httpStatus:403});}});
 const failed=g.engine.create(user,{brief:'请研究公众号写作的相关资料',budget:20});await g.engine.idle(failed.id);assert.equal(denied,1);assert.equal(g.store.get(failed.id,user.id).spent,1);
});


test('reviewer retrieves at most three questions, merges evidence and re-reviews under budget',async()=>{
 const f=fixture(),original=f.tools.text;let searches=0,reviews=0;
 f.tools.text=async(role,input)=>{
  if(role==='reviewer'){reviews++;if(!input.verificationComplete)return {approved:false,summary:'需要核实',issues:['核实数据'],verificationQueries:['问题一','问题二','问题三','不应执行']};assert.ok(input.sources.some(s=>s.verifiedBy==='reviewer'));return {approved:true,summary:'已依据补查资料审核',issues:[]};}
  return original(role,input);
 };
 f.tools.search=async(query)=>{searches++;return [{title:query,url:query==='资料'?'https://example.com/initial':'https://example.com/evidence',content:'依据'}];};
 const task=await ready(f);assert.equal(task.status,'awaiting_review');assert.equal(searches,4);assert.equal(reviews,2);assert.equal(task.artifacts.sources.length,2);assert.equal(task.spent,14);
 assert.equal(Object.keys(task.steps).filter(k=>k.startsWith('review_search_')).length,3);
});

test('disabled networking prevents reviewer calls; evidence lookup uses billed checkpoint steps',async()=>{
 const f=fixture(),original=f.tools.text;let searches=0;
 f.tools.search=async()=>{searches++;return [];};
 f.tools.text=async(role,input)=>role==='reviewer'?{approved:true,summary:'需核实',issues:[],verificationQueries:['待核实事实']}:original(role,input);
 let task=f.engine.create(user,{brief:'根据已有资料写一篇公众号文章',budget:20,useSearch:false});await f.engine.idle(task.id);f.engine.topic(user,task.id,0);await f.engine.idle(task.id);
 assert.equal(searches,0);assert.equal(f.store.get(task.id,user.id).status,'needs_revision');
 const g=fixture(),normal=g.tools.text;let evidenceCalls=0;
 g.tools.text=async(role,input)=>role==='reviewer'?(input.verificationComplete?{approved:true,summary:'已核实',issues:[]}:{approved:false,summary:'待核实',issues:[],verificationQueries:['证据一','证据二']}):normal(role,input);
 g.tools.search=async(query)=>{if(query.startsWith('证据'))evidenceCalls++;return [{title:query,url:'https://example.com/'+encodeURIComponent(query),content:'依据'}];};
 task=g.engine.create(user,{brief:'撰写一篇需要核实的公众号文章',budget:10});await g.engine.idle(task.id);g.engine.topic(user,task.id,0);await g.engine.idle(task.id);
 const waiting=g.store.get(task.id,user.id);assert.equal(waiting.status,'awaiting_cover');assert.equal(evidenceCalls,2);
 assert.ok(Object.values(waiting.steps).filter(s=>s.expert==='reviewer').every(s=>s.status==='done'));
});


test('chief asks event details before any research/writing; confirmed event skips generic topics',async()=>{
 const f=fixture({},true),original=f.tools.text;let rounds=0,writerBrief='';
 f.tools.text=async(role,input)=>{
  if(role==='intake'){rounds++;return {kind:'event',objective:'为自办音乐夜写招募文案',brief:rounds===1?'为用户举办的音乐夜招募参与者，时间地点和报名方式待补充。':'为我举办的音乐夜招募参与者：9月20日19点，河畔咖啡馆，免费，通过公众号留言报名。面向喜欢音乐的年轻人。',questions:rounds===1?['活动什么时候、在哪里？','面向谁，有哪些活动内容？','费用和报名方式是什么？']:[],missing:rounds===1?['时间地点','报名方式']:[]};}
  if(role==='writer')writerBrief=input.brief;return original(role,input);
 };
 const task=f.engine.create(user,{brief:'我想写一篇我自己举办的活动文案',budget:20});await f.engine.idle(task.id);
 let current=f.store.get(task.id,user.id);assert.equal(current.status,'awaiting_details');assert.equal(current.spent,1);assert.equal(f.calls.length,0);
 assert.throws(()=>f.engine.topic(user,task.id,0),/选题/);assert.throws(()=>f.engine.confirmBrief(user,task.id,{confirmed:true,briefText:'尚未确认的文案'}),/简报/);
 f.engine.intake(user,task.id,{answer:'9月20日19点在河畔咖啡馆，面向年轻人，免费听音乐，公众号留言报名'});await f.engine.idle(task.id);
 current=f.store.get(task.id,user.id);assert.equal(current.status,'awaiting_brief');assert.equal(f.calls.length,0);assert.equal(current.intakeConversation.length,1);
 f.engine.confirmBrief(user,task.id,{confirmed:true,briefText:current.intake.brief,useSearch:false});await f.engine.idle(task.id);
 current=f.store.get(task.id,user.id);assert.equal(current.status,'awaiting_cover');assert.match(writerBrief,/河畔咖啡馆/);assert.equal(f.calls.includes('research'),false);assert.equal(f.calls.includes('search'),false);assert.equal(current.artifacts.topic.title,'为自办音乐夜写招募文案');
});

test('missing event facts require explicit placeholder acceptance before starting',async()=>{
 const f=fixture({},true),original=f.tools.text;
 f.tools.text=async(role,input)=>role==='intake'?{kind:'event',objective:'发布活动招募',brief:'发布用户自办活动的招募文案，地点【待补充：活动地点】，报名方式【待补充：报名方式】。',questions:['请补充活动地点和报名方式'],missing:['活动地点','报名方式']}:original(role,input);
 const task=f.engine.create(user,{brief:'帮我宣传一下我即将举办的活动',budget:20});await f.engine.idle(task.id);
 const brief=f.engine.briefPreview(user,task.id);assert.equal(brief.status,'awaiting_brief');assert.equal(f.calls.length,0);
 assert.throws(()=>f.engine.confirmBrief(user,task.id,{confirmed:true,briefText:brief.intake.brief}),/占位/);
 f.engine.confirmBrief(user,task.id,{confirmed:true,briefText:brief.intake.brief,usePlaceholders:true,useSearch:false});await f.engine.idle(task.id);
 assert.equal(f.store.get(task.id,user.id).allowPlaceholders,true);
});

test('all layouts strip citations and bibliography while preserving registration links and placeholders',()=>{
 const dirty={title:'活动邀请 [1]',digest:'欢迎参加【1】',sections:[{heading:'活动内容',paragraphs:['内容 [1, 2]。','时间【待补充：活动时间】；报名 https://example.com/signup']},{heading:'参考资料',paragraphs:['参考文章 https://example.com/reference']}]};
 const {cleanArticle}=require('../server/agents/article');const cleaned=cleanArticle(dirty);assert.equal(cleaned.sections.length,1);assert.equal(cleaned.title,'活动邀请');
 for(const style of catalog().layouts){const html=renderLayout(dirty,[{title:'引用标题',url:'https://example.com/reference'}],style.id,structure=>JSON.stringify(structure));assert.doesNotMatch(html,/参考资料|引用标题|\[1|【1】|example.com\/reference/);assert.match(html,/待补充：活动时间/);assert.match(html,/example.com\/signup/);}
});


test('autonomous decisions, not content labels, select direct writing or research without generic topics',async()=>{
 for(const [kind,action,online] of [['knowledge','write',false],['event','research',true]]){
  const f=fixture({},true),original=f.tools.text;
  f.tools.text=async(role,input)=>role==='intake'?{kind,nextAction:action,needsTopicChoice:false,recommendedSearch:online,confidence:'high',reason:'目标明确，按资料需求调度',objective:'撰写用户指定主题的可发布文章',brief:'依据用户确认的目标和真实资料，撰写指定主题文章，保持内容准确，不编造未提供的信息。',questions:[],missing:[]}:original(role,input);
  const task=f.engine.create(user,{brief:'写一篇已经确定目标的公众号文章',budget:20});await f.engine.idle(task.id);
  const current=f.store.get(task.id,user.id);f.engine.confirmBrief(user,task.id,{confirmed:true,briefText:current.intake.brief,useSearch:online});await f.engine.idle(task.id);
  const ready=f.store.get(task.id,user.id);assert.equal(ready.status,'awaiting_cover');assert.equal(f.calls.includes('research'),false);assert.equal(f.calls.includes('search'),online);assert.equal(ready.routing.nextAction,action);
 }
});

test('new user intent replaces earlier event interpretation before any writing',async()=>{
 const f=fixture({},true),original=f.tools.text;let turns=0;
 f.tools.text=async(role,input)=>{
  if(role!=='intake')return original(role,input);turns++;
  if(turns===1)return {kind:'event',nextAction:'clarify',needsTopicChoice:false,recommendedSearch:false,confidence:'medium',reason:'需要确认活动信息',objective:'活动宣传',brief:'为用户举办的实际活动撰写宣传文案，缺少时间和地点。',questions:['请说明活动内容和时间地点'],missing:['活动信息']};
  assert.match(input.conversation.at(-1).answer,/不是招募/);
  return {kind:'knowledge',nextAction:'write',needsTopicChoice:false,recommendedSearch:false,confidence:'high',reason:'用户改为方法文章，主题已明确',objective:'介绍活动文案写作方法',brief:'面向新媒体新人，介绍活动文案写作方法，不为具体活动招募，无需搜索时效信息。',questions:[],missing:[]};
 };
 const task=f.engine.create(user,{brief:'我想写一篇活动文案',budget:20});await f.engine.idle(task.id);
 f.engine.intake(user,task.id,{answer:'不是招募，我要给新媒体新人介绍活动文案写作方法'});await f.engine.idle(task.id);
 const current=f.store.get(task.id,user.id);assert.equal(current.intake.kind,'knowledge');assert.equal(current.intake.nextAction,'write');assert.equal(f.calls.length,0);
});

test('editing a confirmed brief reruns interpretation and waits for approval instead of using stale routing',async()=>{
 const f=fixture({},true),original=f.tools.text;let turns=0;
 f.tools.text=async(role,input)=>role==='intake'?{kind:'knowledge',nextAction:++turns===1?'research':'write',needsTopicChoice:turns===1,recommendedSearch:false,confidence:'high',reason:'依照最新修改调度',objective:'写一篇具体的知识文章',brief:turns===1?'为读者探索几个知识文章的选题方向，确认后再继续写作。':'按照用户新要求，直接写确定主题的知识文章，不再探索选题。',questions:[],missing:[]}:original(role,input);
 const task=f.engine.create(user,{brief:'我想写一篇有帮助的知识文章',budget:20});await f.engine.idle(task.id);
 f.engine.confirmBrief(user,task.id,{confirmed:true,briefText:'按照用户新要求，直接写确定主题的知识文章，不再探索选题。',useSearch:false});await f.engine.idle(task.id);
 const current=f.store.get(task.id,user.id);assert.equal(current.status,'awaiting_brief');assert.equal(current.intake.nextAction,'write');assert.equal(turns,2);assert.equal(f.calls.length,0);
});

test('uncertain intent cannot emit a ready-to-write decision',()=>{
 const output={kind:'general',objective:'需要确认创作目标',brief:'尚未明确用户要实际宣传还是介绍写作方法，需要先确认具体创作目标。',questions:[],missing:[],nextAction:'write',needsTopicChoice:false,recommendedSearch:false,confidence:'low',reason:'不确定'};
 assert.throws(()=>parseResult('intake',JSON.stringify(output)),/不一致/);
 output.nextAction='clarify';output.questions=['你要实际发布的宣传文案，还是介绍写作方法？'];assert.equal(parseResult('intake',JSON.stringify(output)).nextAction,'clarify');
});

test('layout preview is free; AI apply reserves one credit and rejects simultaneous requests',async()=>{
 let release;const f=fixture({formatAI:()=>new Promise(r=>release=r)}),task=await ready(f),old=task.artifacts.html,balance=f.balance();
 f.engine.previewLayout(user,task.id,'general:business');assert.equal(f.balance(),balance);
 assert.throws(()=>f.engine.changeDelivery(user,task.id,{type:'layout',styleId:'general:business'}),/1 积分/);
 f.engine.changeDelivery(user,task.id,{type:'layout',styleId:'general:business',confirmed:true});assert.equal(f.balance(),balance-1);
 assert.equal(f.store.get(task.id,user.id).artifacts.html,old);
 assert.throws(()=>f.engine.changeDelivery(user,task.id,{type:'layout',styleId:'general:business',confirmed:true}),/执行/);
 release('<section>新的排版</section>');await f.engine.idle(task.id);const done=f.store.get(task.id,user.id);assert.equal(done.spent,task.spent+1);assert.equal(done.artifacts.html,'<section>新的排版</section>');assert.equal(done.artifacts.layout.renderMode,'ai');
});
test('AI layout failure refunds its reservation and preserves all previous deliverables',async()=>{
 const f=fixture({formatAI:async()=>{throw new Error('排版正文校验失败');}}),task=await ready(f),before=structuredClone(task.artifacts),balance=f.balance();
 f.engine.changeDelivery(user,task.id,{type:'layout',styleId:'custom:cyberpunk',confirmed:true});await f.engine.idle(task.id);
 const failed=f.store.get(task.id,user.id);assert.equal(f.balance(),balance);assert.equal(failed.spent,task.spent);assert.deepEqual(failed.artifacts,before);assert.equal(failed.status,'failed');
 f.tools.formatAI=async()=>'<section>重试成功</section>';f.engine.resume(user,task.id,20);await f.engine.idle(task.id);assert.equal(f.balance(),balance-1);
});

test('publisher image edits are free, isolated and reject stale versions before uploading',async()=>{
 let calls=0;const f=fixture({async bodyImage(){calls++;return 'https://mmbiz.qpic.cn/image';}});const task=await ready(f);const before=f.store.get(task.id,user.id);const spent=before.spent;const ledger=f.ledger.size;
 const editor=f.engine.imageEditor(user,task.id);
 const updated=await f.engine.editImage(user,task.id,{action:'insert',version:editor.version,slot:1,source:'material',mediaId:'material-image-id',caption:'说明'});
 assert.equal(updated.spent,spent);assert.equal(f.ledger.size,ledger);assert.equal(calls,1);assert.ok(updated.events.some(e=>e.expert==='publisher'&&e.message.includes('指定的位置')));
 await assert.rejects(f.engine.editImage(user,task.id,{action:'insert',version:editor.version,slot:1,source:'material'}),/已更新/);assert.equal(calls,1);
 await assert.rejects(f.engine.editImage({id:'other'},task.id,{}),/不存在/);
 const changed=f.engine.imageEditor(user,task.id);await f.engine.editImage(user,task.id,{action:'delete',version:changed.version,imageId:changed.images[0].id});assert.equal(calls,1);
});

test('image upload failures and concurrent article changes never overwrite previous content',async()=>{
 let rejectUpload=true,release;const f=fixture({async bodyImage(){if(rejectUpload)throw Error('微信图片上传失败');return new Promise(r=>{release=r;});}});const task=await ready(f);let view=f.engine.imageEditor(user,task.id);const original=view.html;
 await assert.rejects(f.engine.editImage(user,task.id,{action:'insert',version:view.version,slot:0,source:'upload'}),/上传失败/);assert.equal(f.store.get(task.id,user.id).artifacts.html,original);
 rejectUpload=false;const pending=f.engine.editImage(user,task.id,{action:'insert',version:view.version,slot:0,source:'material'});
 await assert.rejects(f.engine.editImage(user,task.id,{action:'insert',version:view.version,slot:0}),/保存/);
 const current=f.store.get(task.id,user.id);current.artifacts.html+='<p>新修改</p>';f.store.save(current);release('https://mmbiz.qpic.cn/image');await assert.rejects(pending,/已更新/);assert.equal(f.store.get(task.id,user.id).artifacts.html,original+'<p>新修改</p>');
});

test('topic discovery waits for approval of a new writing brief before calling the writer',async()=>{
 const f=fixture({},true),original=f.tools.text;
 const request='给城市阅读空间推荐几个公众号选题方向';
 const finalBrief='围绕读者选定的方向撰写阅读空间观察文章，保留事实边界。';
 let writerInput;
 f.tools.text=async(role,input)=>{
   if(role==='intake')return {kind:'general',nextAction:'research',needsTopicChoice:true,confidence:'high',objective:'为城市阅读空间推荐方向',brief:request,questions:[],missing:[]};
   if(role==='topic_brief'){assert.equal(input.topic.title,'选题 1');return {brief:finalBrief};}
   if(role==='writer')writerInput=input;
   return original(role,input);
 };
 const {id}=f.engine.create(user,{brief:request,budget:20});
 await f.engine.idle(id);
 f.engine.confirmBrief(user,id,{confirmed:true,briefText:request,useSearch:true});
 await f.engine.idle(id);
 assert.equal(f.store.get(id,user.id).status,'awaiting_topic');
 f.engine.topic(user,id,1);
 await f.engine.idle(id);
 const draft=f.store.get(id,user.id);
 assert.equal(draft.status,'awaiting_brief');assert.equal(draft.topicBrief,finalBrief);
 assert.ok(!draft.confirmedBrief);assert.ok(!writerInput);
 const edited=finalBrief+'重点讨论安静阅读。';
 f.engine.confirmBrief(user,id,{confirmed:true,briefText:edited});
 await f.engine.idle(id);
 assert.equal(writerInput.brief,edited);assert.equal(writerInput.topic.title,'选题 1');
 assert.ok(!writerInput.plan);assert.equal(f.store.get(id,user.id).status,'awaiting_cover');
});
