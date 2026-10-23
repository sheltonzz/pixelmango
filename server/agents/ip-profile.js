const fields=[
 ['name','IP 名称'],['persona','我是谁'],['evidence','可信依据'],['audience','目标受众'],
 ['value','核心价值'],['tone','表达风格'],['directions','内容方向'],['format','主要形式'],
 ['frequency','发布频率'],['goal','阶段目标'],['differentiation','差异化'],['bio','简介'],
 ['resources','真实素材'],['hypotheses','待验证假设']
];
const clean=v=>String(v??'').replace(/\r/g,'').replace(/<\/?[a-z][^>]*>/gi,'').trim();
function toMarkdown(card={},meta={}){
 const version=meta.version||1;
 const lines=['---','type: IP_PROFILE',`version: ${version}`,`updated_at: ${meta.updatedAt||new Date().toISOString()}`,'---','',`# ${clean(card.name)||'未命名 IP'}`,'','> 这份档案由 IP 孵化教练与用户共同确认，作为后续创作的长期上下文。',''];
 for(const [key,title] of fields){lines.push(`## ${title}`, '', clean(card[key])||'待补充','');}
 return lines.join('\n').trim()+'\n';
}
function fromMarkdown(markdown){
 if(typeof markdown!=='string'||!markdown.trim()||markdown.length>30000)throw new Error('IP_PROFILE.md 不能为空或过长');
 const text=clean(markdown).replace(/^---[\s\S]*?---\s*/,'');
 const card={};
 const heading=/^##[ \t]+([^\n]+)\n([\s\S]*?)(?=^##[ \t]+|(?![\s\S]))/gm;let m;
 const byTitle=new Map(fields.map(([key,title])=>[title,key]));
 byTitle.set('人设','persona');
 byTitle.set('方向与栏目','directions');
 while((m=heading.exec(text))){const key=byTitle.get(m[1].trim());if(key)card[key]=clean(m[2]).replace(/^>\s?/gm,'').trim();}
 const name=text.match(/^#\s+([^\n]+)/m);if(name)card.name=clean(name[1]);
 for(const [key,title] of fields)if(!card[key])card[key]=key==='name'?'未命名 IP':'待补充';
 return card;
}
module.exports={fields,toMarkdown,fromMarkdown};
