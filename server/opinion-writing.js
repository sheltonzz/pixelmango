// Remove only an unwanted first-person author sign-off at the end of generated copy.
// Mentions/quotes within the article must remain intact.
function cleanOpinionArticle(article) {
  if (typeof article !== 'string' || !article.trim()) throw new Error('模型未返回有效文章，请重试');
  return article.replace(/(?:\r?\n|<br\s*\/?\s*>|\s)*我是数字生命卡兹克[^\r\n<>]*[\s。！!]*$/u, '').trim();
}
module.exports = { cleanOpinionArticle };
