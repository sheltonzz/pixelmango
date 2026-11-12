const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../templates/custom/xiumi-business-blue.html'), 'utf8');
const components = Object.fromEntries(Array.from(source.matchAll(/<template id="(\w+)">\s*([\s\S]*?)\s*<\/template>/g), m => [m[1], m[2]]));
const fill = (name, values) => components[name].replace(/{{(\w+)}}/g, (_, key) => values[key]);
const escape = text => text.replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));

async function classifyArticle(text, classify) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length) throw new Error('请输入需要排版的文本内容');
  const messages = [
    {role:'system', content:'识别文章结构。只返回 JSON 对象，title 和 lead 分别是文章标题和首段导语的行号，没有则为 null。headings 是一级章节标题的行号数组，subheadings 是章节内次级小标题的行号数组。没有则返回空数组。行号从 1 开始。不要改写或返回原文。'},
    {role:'user', content:lines.map((line, index) => (index + 1) + ' ' + line).join('\n')}
  ];
  const result = await classify(messages);
  let plan;
  try { plan = JSON.parse(result.content.replace(/^```(?:json)?\s*|\s*```$/gi, '')); } catch {}
  if (!plan || !Array.isArray(plan.headings)) throw new Error('未能识别文章结构，请重试');
  return {lines, plan};
}

async function formatBusinessBlue(text, classify) {
  const {lines, plan} = await classifyArticle(text, classify);
  return renderBusinessBlue(lines, plan);
}

function renderBusinessBlue(lines, plan) {
  const headings = new Set(plan.headings);
  const subheadings = new Set(Array.isArray(plan.subheadings) ? plan.subheadings : []);
  const hasEnd = /^-\s*END\s*-$/i.test(lines.at(-1));
  let number = 0;
  const content = lines.map((line, index) => {
    const n = index + 1;
    if (hasEnd && n === lines.length) return '';
    const title = n === 1 && (plan.title === n || /^#\s/.test(line));
    const subheading = !title && (/^#{3,6}\s/.test(line) || (!/^##\s/.test(line) && subheadings.has(n)));
    const heading = !title && !subheading && (headings.has(n) || /^##\s/.test(line));
    const value = escape(title || heading || subheading ? line.replace(/^#{1,6}\s+/, '') : line)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    if (title) return fill('title', {text:value});
    if (subheading) return fill('subheading', {text:value});
    if (heading) return fill('heading', {number:String(++number).padStart(2, '0'), text:value});
    const paragraph = fill('paragraph', {text:value});
    return n === plan.lead ? fill('lead', {text:paragraph}) : paragraph;
  }).join('\n');
  return {html:fill('article', {content:content + fill('ending', {text:hasEnd ? escape(lines.at(-1)) : '-END-'})}), style:'xiumiBusinessBlue', template:'outdoor'};
}

module.exports = {formatBusinessBlue, renderBusinessBlue};
