// Loaded ONLY by agents-http.test.cjs in an isolated child process.
if (process.env.AGENT_FIXTURE !== '1') throw new Error('Provider fixture requires isolated test mode');
const crypto = require('crypto');
const billing = require('../server/billing');
const key = crypto.createHash('sha256').update(process.env.CONFIG_ENCRYPTION_KEY).digest();
function user(id) {
  const iv = crypto.randomBytes(12), cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify({wechatAppId:'fixture-app',wechatAppSecret:'fixture-secret'}),'utf8'),cipher.final()]);
  return { id, username:id,passwordSalt:'fixture-salt',passwordHash:crypto.scryptSync('fixture-password','fixture-salt',64).toString('hex'),createdAt:new Date().toISOString(),encryptedConfig:{iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')} };
}
if (!billing.getUser('fixture1')) {
  billing.saveUsers([user('fixture1'),user('fixture2')]);
  billing.grantRegistrationCredits('fixture1',100);billing.grantRegistrationCredits('fixture2',100);
}
let drafts=0;
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
global.fetch = async (url, options={}) => {
  const address=String(url),body=typeof options.body==='string'?JSON.parse(options.body):{};
  let payload;
  if(address==='https://fixture.invalid/text') {
    const prompt=body.messages[0].content;
    let result;
    if(prompt==='Reply with OK.')result='OK';
    else if(prompt.includes('识别文章结构。只返回 JSON 对象'))result={title:1,lead:2,headings:[3,5]};
    else if(prompt.includes('你是技能选择器')){const input=JSON.parse(body.messages[1].content);result={skillIds:input.catalog.slice(0,1).map(s=>s.id)};}
    else if(prompt.includes('自动判断创作路径'))result={route:'direct',guidance:'围绕真实素材，保持IP风格',keyword:'咖啡',needsResearch:false,question:'',sourceNote:null};
    else if(prompt.includes('你正在与用户对话梳理 IP'))result={reply:'我已根据你的经历整理定位卡，请确认。',ready:true,card:Object.fromEntries(['name','persona','evidence','audience','value','tone','directions','format','frequency','goal','differentiation','bio','resources','hypotheses'].map(k=>[k,k==='name'?'测试咖啡 IP':'真实测试资料']))};
    else if(prompt.includes('共3到9页'))result={title:'秋日咖啡灵感',body:'根据真实素材分享三种秋日咖啡饮用方式。',tags:['咖啡','生活'],pages:[{heading:'秋日咖啡灵感',body:'从一杯温暖的咖啡开始。'},{heading:'留意风味',body:'记录实际品尝到的香气和口感。'},{heading:'找到你的习惯',body:'根据个人偏好选择饮用方式。'}]};
    else if(prompt.includes('你是配图专家。根据 brief、note.pages'))result={reason:'采用清晰简洁的知识卡片，统一颜色与留白。',recommendedMode:'ai',pages:[0,1,2].map(()=>({prompt:'温暖自然的咖啡主体，竖版，无文字'}))};
    else if(prompt.includes('xhs_review')||prompt.includes('只审核笔记文字与逐页文案'))result={summary:'审核通过',blockingIssues:[],suggestions:[]};
    else if(prompt.includes('仅根据 input.data'))result={report:'事实：用户提供阅读100、收藏5。计算指标：收藏/阅读为5%。假设：需要更多样本验证内容价值。'};
    else if(prompt.includes('群聊回答规则'))result={reply:'从我的专业视角提供建议。',invite:[],brief:''};
    else if(prompt.includes('澄清创作需求'))result={nextAction:'research',confidence:'high',needsTopicChoice:true,recommendedSearch:true,reason:'用户希望探索实用选题',kind:'knowledge',objective:'秋季露营实用文章',brief:'为年轻读者创作一篇秋季露营实用指南，提供可靠资料和具体建议。',questions:[],missing:[]};
    else if(prompt.includes('判断用户修改影响范围'))result={articleScope:'title',sectionIndexes:[],changeLayout:false,changeCover:false,reason:'仅修改标题'};
    else if(prompt.includes('仅根据反馈修改标题'))result={title:'局部修改后的标题'};
    else if(prompt.includes('团队总编'))result={goal:'秋日露营内容计划',query:'露营建议',outline:['查资料','写作'],tone:'自然'};
    else if(prompt.includes('选题研究员'))result={summary:'根据测试资料提出选题',topics:[0,1,2].map(i=>({title:`测试选题 ${i}`,angle:'实用角度',reason:'适合读者'}))};
    else if(prompt.includes('内容作者'))result={title:'测试文章',digest:'测试摘要',sections:[{heading:'正文',paragraphs:['测试文章段落 [1]。']}]};
    else if(prompt.includes('审稿编辑'))result={approved:true,summary:'测试审核通过',issues:[]};
    else if(prompt.includes('视觉设计师'))result={concept:'自然风测试封面',prompt:'Nature landscape',styleId:JSON.parse(body.messages[1].content).requestedStyle||'clean-professional',reason:'适合测试文章'};
    else if(prompt.includes('排版发布专员'))result={styleId:'general:business',reason:'结构清晰，适合阅读'};
    else throw new Error('Unexpected expert');
    payload={choices:[{message:{content:JSON.stringify(result)}}]};
  } else if(address==='https://fixture.invalid/image')payload={data:[{b64_json:image}]};
  else if(address==='https://api.tavily.com/search')payload={results:[{title:'测试来源',url:'https://example.com/reference',content:'测试参考资料'}]};
  else if(address.includes('/cgi-bin/token?'))payload={access_token:'fixture-token',expires_in:7200};
  else if(address.startsWith('https://mmbiz.qpic.cn/'))return new Response(Buffer.from(image,'base64'),{headers:{'Content-Type':'image/png'}});
  else if(address.includes('/cgi-bin/media/uploadimg?'))payload={url:'https://mmbiz.qpic.cn/fixture-body.png'};
  else if(address.includes('/cgi-bin/material/add_material?'))payload={media_id:'fixture-cover',url:'https://example.com/cover.png'};
  else if(address.includes('/cgi-bin/material/get_material?'))return new Response(Buffer.from(image,'base64'),{headers:{'Content-Type':'image/png'}});
  else if(address.includes('/cgi-bin/material/batchget_material?'))payload={item:[{media_id:'fixture-material',name:'测试素材',url:'https://example.com/cover.png'}],total_count:1};
  else if(address.includes('/cgi-bin/draft/add?')){drafts++;payload={media_id:`fixture-draft-${drafts}`};}
  else throw new Error(`Unexpected network request blocked by test fixture: ${new URL(address).hostname}`);
  return new Response(JSON.stringify(payload),{headers:{'Content-Type':'application/json'}});
};
