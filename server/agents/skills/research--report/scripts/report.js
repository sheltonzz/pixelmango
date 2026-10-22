const fs=require('node:fs'),path=require('node:path');
const {requestTextModel}=require('../../../../adapters/text');
const cleanTrendingString=value=>String(value||'').trim();
async function generateReport(input,config){
  const keyword = cleanTrendingString(input?.keyword);
  const articles = Array.isArray(input?.articles) ? input.articles.slice(0, 8) : [];
  if (articles.length < 2) throw new Error('请至少选择 2 篇文章');
  const sourceText = articles.map((item,index) => {
   const body = cleanTrendingString(item.rawContent || item.content || item.summary).slice(0, 10000);
   return `[文章${index+1}]
标题：${cleanTrendingString(item.title)}
来源：${cleanTrendingString(item.source)}
时间：${cleanTrendingString(item.date) || '时间待确认'}
链接：${String(item.url || '').slice(0, 2000)}
摘要：${cleanTrendingString(item.summary)}
正文：${body}`;
  }).join('\n\n');
  const template = fs.readFileSync(path.resolve(__dirname, '../../../../../skills/trending-insight/report-prompt.md'), 'utf8');
  const cfg = config;
  if (!cfg.apiUrl || !cfg.apiKey || !cfg.model) throw new Error('请先配置文本模型 API');
  const prompt = template.replace(/\{\{keyword\}\}/g, keyword || '未命名主题').replace(/\{\{articles\}\}/g, sourceText);
  const response = await requestTextModel(cfg, { messages:[{ role:'user', content:prompt }] });
  const text = await response.text();
  let data; try { data=text?JSON.parse(text):{}; } catch { throw new Error(`文本模型返回了无效响应（HTTP ${response.status}）`); }
  if (!response.ok || data.error) throw new Error(data.error?.message || `文本模型请求失败（HTTP ${response.status}）`);
  const report = String(data.choices?.[0]?.message?.content || '').replace(/^\s*```(?:html)?\s*/i,'').replace(/\s*```\s*$/,'').trim();
  if (!report) throw new Error('文本模型没有返回报告内容');

 return {report,articleCount:articles.length,keyword};
}
module.exports={generateReport};
