const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {builtinKnowledge,experts}=require('../server/agents/builtin-knowledge');
const {expertIdentity}=require('../server/agents/identity');
// Text references have identical content across LF and CRLF checkouts.
const referenceHash=text=>createHash('sha256').update(text.replace(/\r\n/g,'\n'),'utf8').digest('hex');
test('active internal references retain their checksums; imported identities are archived',()=>{
 const root=path.resolve(__dirname,'../server/agents/builtin/xiaohongshu');
 const m=require(path.join(root,'manifest.json'));assert.equal(m.visibility,'internal');assert.equal(m.documents.length,7);
 assert.ok(m.documents.every(d=>d.kind==='reference'));
 for(const d of m.documents)assert.equal(referenceHash(fs.readFileSync(path.join(root,d.file),'utf8')),d.sha256);
 const archive=path.resolve(__dirname,'../docs/identity-source-archive');
 for(const name of ['coach','analyst','writer','designer'])assert.ok(fs.readFileSync(path.join(archive,`identity-${name}.md`),'utf8').length>100);
});
test('internal references are scoped to xhs experts and exclude raw identities',()=>{
 assert.deepEqual(builtinKnowledge('chief','IP定位'),[]);
 assert.ok(builtinKnowledge('xhs_writer','图片比例').every(d=>d.name!=='小红书图片生成规范.md'));
 assert.ok(builtinKnowledge('xhs_designer','').some(d=>d.text.includes('1080')));
 assert.ok(builtinKnowledge('xhs_coach','').some(d=>d.name.includes('IP定位卡')));
 assert.ok(builtinKnowledge('xhs_writer','').some(d=>d.name==='小红书基础运营知识.md'));
 assert.ok(!builtinKnowledge('xhs_designer','').some(d=>d.name==='小红书基础运营知识.md'));
 for(const id of experts){assert.ok(expertIdentity(id).length>80);assert.ok(builtinKnowledge(id,'内容定位用户').every(d=>!d.name.includes('IDENTITY')));}
});

test('reference checksum ignores platform line endings but detects content changes',()=>{const text='标题\n正文\n';assert.equal(referenceHash(text),referenceHash(text.replace(/\n/g,'\r\n')));assert.notEqual(referenceHash(text),referenceHash(text+'新增正文'));});
