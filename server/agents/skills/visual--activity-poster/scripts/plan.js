const fs=require('node:fs'),path=require('node:path');
const resourceDir=path.resolve(__dirname,'../../../../../skills/poster-gen');
async function planPoster(input,{config,callAIWithTimeout}){
 const { topic, category, copy, style, ratio } = input;
 if (!topic || !copy) throw new Error('请填写海报主题和海报文案');
 if (!['活动宣传', '产品分享'].includes(category)) throw new Error('当前仅支持活动宣传和产品分享海报');
 const planPromptName = category === '产品分享' ? 'product-plan-prompt.md' : 'activity-plan-prompt.md';
 const template = fs.readFileSync(path.join(resourceDir, `${planPromptName}`), 'utf8');
 const guideName = category === '产品分享' ? 'product-poster-design.md' : 'activity-poster-design.md';
 const designGuide = fs.readFileSync(path.join(resourceDir, `${guideName}`), 'utf8');
 const styles = JSON.parse(fs.readFileSync(path.join(resourceDir, 'styles.json'), 'utf8')).styles || {};
 const posterStyle = styles[style] || styles['极简专业'];
 const fontStyles = JSON.parse(fs.readFileSync(path.join(resourceDir, 'font-styles.json'), 'utf8')).styles || {};
 const frameStyles = JSON.parse(fs.readFileSync(path.join(resourceDir, 'frame-styles.json'), 'utf8')).styles || {};
 const fontConfig = fontStyles[style] || fontStyles['极简专业'];
 const frameConfig = frameStyles[style] || frameStyles['极简专业'];
 const prompt = `${template}\n\n${designGuide}\n\n## 本次风格规范\n${posterStyle.background}\n字体系统：${JSON.stringify(fontConfig)}\n背景框系统：${JSON.stringify(frameConfig)}\n\n## 用户输入\n主题：${topic}\n类型：${category}\n视觉风格：${style}\n比例：${ratio}\n文案：\n${copy}`;
 const aiResponse = await callAIWithTimeout(prompt, config, 60000);
 let payload = JSON.parse(aiResponse);
 let content = payload.choices?.[0]?.message?.content || aiResponse;
 const match = content.match(/\{[\s\S]*\}/);
 if (!match) throw new Error('文本模型没有返回有效的海报方案');
 const plan = JSON.parse(match[0]);
 plan.title = String(plan.title || topic).slice(0, 40);
 plan.subtitle = String(plan.subtitle || '').slice(0, 80);
 const inputLines = String(copy).split(/\r?\n/).map(v => v.trim()).filter(v => v && v !== plan.title && v !== plan.subtitle);
 const extracted = Array.isArray(plan.details) ? plan.details.map(v => String(v).slice(0, 100)) : [];
 let verifiedDetails = extracted.filter(item => {
   const value = item.includes('：') ? item.split('：').slice(1).join('：').trim() : item.trim();
   return value.length >= 2 && String(copy).includes(value);
 }).slice(0, 5);
 if (category === '产品分享') {
   const factPattern = /(价格|售价|优惠|电话|手机|联系|地址|门店|购买|规格|容量)/;
   verifiedDetails = verifiedDetails.filter(item => factPattern.test(item));
   for (const line of inputLines.filter(item => factPattern.test(item))) {
     if (verifiedDetails.length >= 5) break;
     if (!verifiedDetails.some(item => item.includes(line))) verifiedDetails.push(line.slice(0, 100));
   }
   const proposedPoints = Array.isArray(plan.sellingPoints) ? plan.sellingPoints.map(v => String(v).slice(0, 40)) : [];
   plan.sellingPoints = proposedPoints.filter(item => String(copy).includes(item) && !factPattern.test(item)).slice(0, 4);
   const pointCandidates = inputLines.filter(item => !factPattern.test(item) && item !== plan.subtitle);
   for (const line of pointCandidates) {
     if (plan.sellingPoints.length >= 4) break;
     const value = line.includes('：') ? line.split('：').slice(1).join('：').trim() : line;
     if (value && !plan.sellingPoints.includes(value)) plan.sellingPoints.push(value.slice(0, 40));
   }
 } else {
   const activityFactPattern = /(时间|日期|地点|地址|亮点|费用|价格|对象|人群|内容|流程|主办|承办|活动)/;
   verifiedDetails = verifiedDetails.filter(item => activityFactPattern.test(item));
   for (const line of inputLines.filter(item => activityFactPattern.test(item))) {
     if (verifiedDetails.length >= 5) break;
     if (!verifiedDetails.some(item => item.includes(line))) verifiedDetails.push(line.slice(0, 100));
   }
   plan.sellingPoints = [];
 }
 plan.details = verifiedDetails.slice(0, 5);
 delete plan.cta;
 plan.backgroundPrompt = String(plan.backgroundPrompt || `${style}风格的海报背景`).slice(0, 1200);
 plan.category = category;
 plan.style = style;
 plan.design = plan.design || {};
 plan.design.template = category === '产品分享' ? 'product' : 'event';
 if (!/^#[0-9a-f]{6}$/i.test(plan.design.textColor || '')) plan.design.textColor = '#FFFFFF';
 if (!/^#[0-9a-f]{6}$/i.test(plan.design.accentColor || '')) plan.design.accentColor = '#D4A357';
 if (![700, 800, 900].includes(Number(plan.design.titleWeight))) plan.design.titleWeight = 900;
 plan.typography = fontConfig;
 plan.frames = frameConfig;
 plan.design.accentColor = frameConfig.palette?.primary || plan.design.accentColor;
 plan.design.textColor = frameConfig.palette?.text || plan.design.textColor;
 plan.styleDescription = posterStyle.background;
 plan.visualKeyword = '';
 plan.useTextVisual = false;

 return plan;
}
module.exports={planPoster};
