const test=require('node:test'),assert=require('node:assert/strict');
const {inspect,edit}=require('../server/agents/article-images');
const {prepareLayoutSource,finishLayout}=require('../server/agents/layout-content');
const html='<section><h2>标题</h2><p>第一段正文。</p><p>第二段正文。</p></section>',url='https://mmbiz.qpic.cn/test';
test('insert at exact paragraph boundary; caption and replacement then removal preserve text',()=>{
 let s=inspect(html);let next=edit(html,{action:'insert',version:s.version,slot:2,caption:'图片说明 <test>'},url);
 assert.ok(next.indexOf('<figure')>next.indexOf('第一段'));assert.ok(next.indexOf('<figure')<next.indexOf('第二段'));assert.match(next,/&lt;test&gt;/);
 s=inspect(next);assert.equal(s.images.length,1);assert.ok(s.slots.every(pos=>pos<=s.images[0].start||pos>=s.images[0].end));
 next=edit(next,{action:'replace',version:s.version,imageId:s.images[0].id,caption:'新说明'},url+'2');s=inspect(next);
 next=edit(next,{action:'caption',version:s.version,imageId:s.images[0].id,caption:'最终说明'});assert.match(next,/最终说明/);s=inspect(next);
 assert.equal(edit(next,{action:'delete',version:s.version,imageId:s.images[0].id}),html);
 assert.throws(()=>edit(next,{action:'insert',version:'stale',slot:0},url),/已更新/);
 assert.throws(()=>edit(next,{action:'insert',version:s.version,slot:999},url),/位置/);
 assert.throws(()=>edit(next,{action:'insert',version:s.version,slot:0},'javascript:alert(1)'),/转换/);
});
test('layout replacement keeps image identity, caption and paragraph anchor',()=>{
 const a={digest:'',sections:[{heading:'标题',paragraphs:['第一段正文。','第二段正文。']}]};
 const s=inspect(html),withImage=edit(html,{action:'insert',version:s.version,slot:2,caption:'保留的说明'},url);
 const source=prepareLayoutSource(a,withImage);const result=finishLayout(source.events.map(e=>'<p>'+(e.token||e.text)+'</p>').join(''),source);
 assert.equal(inspect(result).images[0].id,inspect(withImage).images[0].id);assert.match(result,/保留的说明/);assert.ok(result.indexOf('<figure')<result.indexOf('第二段'));
});

test('horizontal heading component offers insertion below the whole heading, not beside its text',()=>{
 const title='<section style="display:flex;align-items:center"><span>01</span><div><h2>完整标题</h2></div></section>';
 const body='<section>'+title+'<p>正文段落</p></section>';
 const state=inspect(body),expected=body.indexOf('</section>')+'</section>'.length;
 assert.ok(state.slots.includes(expected));assert.ok(!state.slots.includes(body.indexOf('</h2>')+5));
 const result=edit(body,{action:'insert',version:state.version,slot:state.slots.indexOf(expected)},url);
 assert.ok(result.includes(title+'<figure'));assert.ok(result.indexOf('<figure')<result.indexOf('<p>正文'));
 const column='<section style="display:flex;flex-direction:column"><h2>标题</h2><p>正文</p></section>';
 assert.ok(inspect(column).slots.includes(column.indexOf('</h2>')+5));
});
