const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {parse,prompts}=require('../server/agents/xhs-prompts');
test('structured review issues retain location, reason and remedy without approving defects',()=>{
 const r=parse('xhs_review',{summary:'需要修改',blockingIssues:[{page:2,issue:'标题与正文不符',reason:'正文讲的是另一主题',suggestion:'改为准确标题'}],suggestions:[{description:'语气可以简洁'}],briefIssues:[]});assert.equal(r.approved,false);for(const text of ['2','标题与正文不符','正文讲的是另一主题','改为准确标题'])assert.ok(r.blockingIssues[0].includes(text));assert.match(r.suggestions[0],/语气可以简洁/);
});
test('null and unreadable review issues cannot silently pass; errors identify the item shape',()=>{
 for(const item of [null,{},true,{unknown:'需要处理'}])assert.throws(()=>parse('xhs_review',{summary:'审核',blockingIssues:[item],suggestions:[]}),e=>e.diagnostic?.index===0&&e.message.includes('第1项'));
 assert.equal(parse('xhs_review',{summary:'通过',blockingIssues:[],suggestions:[]}).approved,true);
 assert.match(prompts.xhs_review,/元素必须是完整字符串/);
});
test('review records show text model and actual publishing shows browser automation',()=>{
 const window={agentExpertLabels:{badge:()=>''}};vm.runInNewContext(fs.readFileSync('public/js/agent-records.js','utf8'),{window});vm.runInNewContext(fs.readFileSync('public/js/agent-xhs-presentation.js','utf8'),{window});const ui=window.createXhsPresentation({esc:String,avatar:()=>'',experts:[{name:'审核发布专员'}]});
 for(const action of ['审核发布文案与逐页文字','审核最终文案与成品图片']){const html=ui.events({events:[{label:'审核发布专员 · '+action,status:'failed',at:new Date().toISOString()}]});assert.match(html,/文本模型 · 审核发布专员/);assert.ok(!html.includes('浏览器自动化 ·'));}
 const html=ui.events({events:[{label:'审核发布专员 · 发布到小红书',status:'running',at:new Date().toISOString()}]});assert.match(html,/浏览器自动化 · 审核发布专员/);
});

test('review search flag is normalized once; false never requires a query',()=>{
 for(const flag of [undefined,false,'false',' FALSE ']){
   const review=parse('xhs_review',{summary:'无需额外核实',blockingIssues:[],suggestions:[],verificationNeeded:flag,verificationQuery:null});
   assert.equal(review.verificationNeeded,false);assert.equal(review.verificationQuery,'');assert.equal(review.approved,true);
 }
 for(const flag of [true,'true',' TRUE ']){
   const review=parse('xhs_review',{summary:'需要核实',blockingIssues:[],suggestions:[],verificationNeeded:flag,verificationQuery:'核实政策生效日期'});
   assert.equal(review.verificationNeeded,true);assert.equal(review.verificationQuery,'核实政策生效日期');assert.equal(review.approved,false);
 }
 for(const flag of [null,1,{},'yes'])assert.throws(()=>parse('xhs_review',{summary:'审核',blockingIssues:[],suggestions:[],verificationNeeded:flag}),/verificationNeeded/);
});

test('required verification uses only explicit review issues when the query is omitted',()=>{
 const review=parse('xhs_review',{summary:'待核实',blockingIssues:['核实课程结课标准是否有官方依据'],briefIssues:[],suggestions:[],verificationNeeded:true});
 assert.equal(review.verificationQuery,'核实课程结课标准是否有官方依据');assert.equal(review.approved,false);
 const blank=parse('xhs_review',{summary:'待核实',blockingIssues:['核实结课标准'],suggestions:[],verificationNeeded:true,verificationQuery:'  '});assert.equal(blank.verificationQuery,'核实结课标准');
 assert.throws(()=>parse('xhs_review',{summary:'需要补查',blockingIssues:[],suggestions:[],verificationNeeded:true}),/verificationQuery/);
 assert.match(prompts.xhs_review,/JSON 布尔值/);
 assert.match(prompts.xhs_review,/"verificationNeeded":true,"verificationQuery":/);
});
