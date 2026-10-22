const test=require('node:test'),assert=require('node:assert/strict');
const {repairTitle}=require('../server/agents/xhs-title-repair');
const {parseResult}=require('../server/agents/tools');
const note={title:'零基础学习Vibe Coding的五个实用技巧',body:'保留这段正文。',tags:['学习'],pages:[1,2,3].map(i=>({heading:'重点'+i,body:'逐页内容'+i}))};
async function run(output,source=note){let calls=0;const result=await repairTitle({role:'xhs_note',content:JSON.stringify(source),input:{},parseResult,progress:()=>{},request:async()=>{calls++;return output;}});return {result,calls};}
test('selects first compliant candidate and retains exact body, tags and pages',async()=>{const {result,calls}=await run(JSON.stringify({titles:['长'.repeat(21),'Vibe Coding入门5招','短标题']}));assert.equal(calls,1);assert.equal(result.title,'Vibe Coding入门5招');assert.equal(result.body,note.body);assert.deepEqual(result.pages,note.pages);assert.deepEqual(result.tags,note.tags);assert.deepEqual(note.title,'零基础学习Vibe Coding的五个实用技巧');});
test('invalid candidates and malformed output retain original copy for manual correction',async()=>{for(const output of ['bad',JSON.stringify({titles:['长'.repeat(21),'']})]){const {result,calls}=await run(output);assert.equal(calls,1);assert.equal(result.titleRepairNeeded,true);assert.equal(result.title,note.title);assert.deepEqual(result.pages,note.pages);}});
test('other validation errors are not bypassed by title repair',async()=>{const {result,calls}=await run('{}',{...note,body:'字'.repeat(1001)});assert.equal(result,null);assert.equal(calls,0);});
test('compliant titles do not cost an extra request',async()=>{const {result,calls}=await run('{}',{...note,title:'合格标题'});assert.equal(result,null);assert.equal(calls,0);});
