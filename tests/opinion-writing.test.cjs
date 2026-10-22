const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cleanOpinionArticle}=require('../server/opinion-writing');
test('removes unwanted author outro, preserving legitimate body mentions',()=>{
  assert.equal(cleanOpinionArticle('正文。\n\n我是数字生命卡兹克，我们改天见。'),'正文。');
  assert.equal(cleanOpinionArticle('正文。\n我是数字生命卡兹克，只写可落地的未来观察。'),'正文。');
  const body='文中引用“我是数字生命卡兹克”。\n接下来分析这句话。';
  assert.equal(cleanOpinionArticle(body),body);
  assert.equal(cleanOpinionArticle('正文。\n这是我的结论。'),'正文。\n这是我的结论。');
});
