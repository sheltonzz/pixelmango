const stripCitations=value=>String(value||'').replace(/\[(?:来源\s*)?\d{1,3}(?:\s*[,，\-–]\s*\d{1,3})*\](?:\(https?:\/\/[^)]+\))?/g,'').replace(/【(?:来源\s*)?\d{1,3}】/g,'').trim();
function cleanArticle(article){
  return {...article,title:stripCitations(article.title),digest:stripCitations(article.digest),sections:(article.sections||[]).filter(s=>!/^\s*(参考资料|参考文献|资料来源|引用来源|references)\s*[:：]?\s*$/i.test(s.heading||'')).map(s=>({...s,heading:stripCitations(s.heading),paragraphs:(s.paragraphs||[]).filter(p=>!/^\s*(参考资料|参考文献|资料来源|引用来源)\s*[:：]/.test(p)).map(stripCitations).filter(Boolean)})).filter(s=>s.paragraphs.length)};
}
module.exports={cleanArticle};
