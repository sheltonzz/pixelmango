const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {createTools,parseResult}=require('../server/agents/tools');
test('JSON diagnostics locate invalid characters without exposing content',()=>{
  const raw='{"title":"private-secret\n标题"}';
  assert.throws(()=>parseResult('title_editor',raw),error=>{
    assert.equal(error.diagnostic.stage,'json_parse');
    assert.equal(error.diagnostic.position,raw.indexOf('\n'));
    assert.equal(error.diagnostic.line,1);
    assert.ok(!JSON.stringify(error.diagnostic).includes('private-secret'));
    return true;
  });
  assert.throws(()=>parseResult('title_editor','{"title":'),error=>error.diagnostic.position===9);
  assert.deepEqual(parseResult('title_editor','说明：{"title":"合法标题"}'),{title:'合法标题'});
});
test('section repair receives syntax diagnosis and logs both failures safely',async()=>{
  const original=global.fetch, warn=console.warn, logs=[], bodies=[];
  const tools=createTools({dataDir:path.resolve(__dirname,'../test-results/recovery'),getTextConfig:()=>({apiUrl:'https://fixture.invalid',apiKey:'fixture-key',model:'fixture'})});
  console.warn=(label,details)=>logs.push({label,...JSON.parse(details)});
  global.fetch=async(url,options)=>{bodies.push(JSON.parse(options.body));return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"sections":[{"index":0,"paragraphs":["private-secret\n正文"]}]} '}}]}));};
  try {
    await assert.rejects(tools.text('section_editor',{requestedIndexes:[0]}),error=>error.outputInvalid===true);
    assert.equal(bodies.length,2);assert.equal(logs.length,2);
    const repair=JSON.parse(bodies[1].messages[1].content).repair;
    assert.equal(repair.diagnostic.stage,'json_parse');assert.ok(repair.validationError.includes('偏移'));
    assert.ok(!JSON.stringify(logs).includes('private-secret'));assert.ok(logs.every(log=>log.timestamp&&log.diagnostic.position>0));
  } finally {global.fetch=original;console.warn=warn;}
});
test('model repair/retry stays within three requests; input is validated and configuration errors never retry',async()=>{
  const original=global.fetch;const activity=[];let count=0,bodies=[];
  const tools=createTools({dataDir:path.resolve(__dirname,'../test-results/recovery'),getTextConfig:()=>({apiUrl:'https://fixture.invalid/text',apiKey:'fixture-key',model:'fixture'}),delay:async()=>{}});
  const response=content=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content}}]}));
  try{
    global.fetch=async(url,options)=>{bodies.push(JSON.parse(options.body));count++;if(count===1)return new Response('{}',{status:503});if(count===2)return response('{"title":');return response('{"title":"修复标题"}');};
    const result=await tools.withProgress(message=>activity.push(message),()=>tools.text('title_editor',{feedback:'只改标题'}));
    assert.equal(result.title,'修复标题');assert.equal(count,3);assert.ok(activity.some(s=>s.includes('自动重试')));assert.ok(activity.some(s=>s.includes('修复专家输出')));
    assert.ok(JSON.parse(bodies[2].messages[1].content).repair.validationError);
    count=0;global.fetch=async()=>{count++;return response('not JSON');};
    await assert.rejects(tools.text('title_editor',{}),error=>error.outputInvalid===true);assert.equal(count,2);
    count=0;global.fetch=async()=>{count++;return new Response('{}',{status:403});};
    await assert.rejects(tools.text('title_editor',{}),/HTTP 403/);assert.equal(count,1);
    count=0;global.fetch=async()=>{count++;return new Response('{}',{status:429});};
    await assert.rejects(tools.text('title_editor',{}),/HTTP 429/);assert.equal(count,2);
    count=0;global.fetch=async()=>{count++;return response(JSON.stringify({sections:[{index:1,heading:'越界',paragraphs:['正文']}]}));};
    await assert.rejects(tools.text('section_editor',{requestedIndexes:[0]}),error=>error.outputInvalid===true);assert.equal(count,2);
  }finally{global.fetch=original;}
});
test('pause callback prevents a second request during automatic repair',async()=>{
  const original=global.fetch;let calls=0;
  const tools=createTools({dataDir:path.resolve(__dirname,'../test-results/recovery'),getTextConfig:()=>({apiUrl:'https://fixture.invalid',apiKey:'fixture',model:'fixture'}),delay:async()=>{}});
  global.fetch=async()=>{calls++;return new Response(JSON.stringify({choices:[{message:{content:'invalid'}}]}));};
  try{await assert.rejects(tools.withProgress(message=>{if(message.includes('修复'))throw new Error('任务已暂停');},()=>tools.text('title_editor',{})),/暂停/);assert.equal(calls,1);}finally{global.fetch=original;}
});

const intakeOutput=()=>({kind:'knowledge',objective:null,brief:{topic:'invalid'},questions:[],missing:[],nextAction:'research',needsTopicChoice:false,recommendedSearch:true,confidence:'high',reason:'需要查证'});
test('intake reports exact invalid fields without exposing their content',()=>{
 assert.throws(()=>parseResult('intake',JSON.stringify(intakeOutput())),e=>{
  assert.equal(e.diagnostic.stage,'intake_fields');assert.deepEqual(e.diagnostic.fields.map(v=>[v.field,v.actualType]),[['objective','null'],['brief','object']]);return true;
 });
});
test('clarification reconstructs a brief only from supplied facts and retains questions',()=>{
 const raw=intakeOutput();raw.nextAction='clarify';raw.questions=['希望重点写谁？'];
 const result=parseResult('intake',JSON.stringify(raw),{request:'世界杯进球球员介绍',conversation:[{answer:'面向足球新手'}]});
 assert.equal(result.nextAction,'clarify');assert.equal(result.confidence,'low');assert.equal(result.recommendedSearch,false);assert.match(result.brief,/面向足球新手/);assert.deepEqual(result.questions,['希望重点写谁？']);
 assert.throws(()=>parseResult('intake',JSON.stringify({...raw,kind:'unknown'}),{request:'需求'}));
});
test('intake retries once with field diagnostics then asks for confirmation instead of starting production',async()=>{
 const original=global.fetch;const bodies=[];
 const tools=createTools({dataDir:path.resolve(__dirname,'../test-results/recovery'),getTextConfig:()=>({apiUrl:'https://fixture.invalid',apiKey:'fixture',model:'fixture'})});
 global.fetch=async(url,options)=>{bodies.push(JSON.parse(options.body));return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(intakeOutput())}}]}));};
 try{
  const result=await tools.text('intake',{request:'写一篇世界杯历史进球最多球员的文案',conversation:[{answer:'用通俗的方式介绍'}]});
  assert.equal(bodies.length,2);assert.equal(JSON.parse(bodies[1].messages[1].content).repair.diagnostic.stage,'intake_fields');
  assert.equal(result.nextAction,'clarify');assert.equal(result.questions.length,1);assert.match(result.brief,/用通俗的方式介绍/);assert.equal(result.needsTopicChoice,false);
 }finally{global.fetch=original;}
});
