(function(root){
 const definitions=[
 ['cute','甜美可爱','圆润比例的角色与物件，柔软哑光质感，局部腮红和少量贴纸形装饰；形体清楚，避免幼儿玩具感',['#fff5f8','#432d3b','#cf527f','#fce2eb'],'ai-full'],
 ['fresh','清新自然','自然光下的轻盈生活摄影，保留真实材质与植物细节，柔和阴影和开阔构图；避免把照片变成线稿图标',['#f4faf3','#244532','#39804b','#e6f2e4'],'ai'],
 ['warm','温暖亲和','带纸张肌理的柔和手绘，人物动作自然，边缘略有笔触变化，生活物件亲切具体；避免塑料质感和过度磨皮',['#fff4e5','#513a2b','#b75935','#f6e2ce'],'ai-full'],
 ['bold','醒目强调','用大尺度几何色块、硬朗剪影和强明暗建立焦点，构图有明显斜向动势；以主体大小与色块对比强调',['#fff7f0','#191919','#cf332c','#f5e4dc'],'ai-full'],
 ['minimal','极简留白','单一明确主体，干净轮廓，克制的柔和投影，周围保留充足空白；减少道具和装饰，不使用密集图标',['#ffffff','#202020','#555555','#f4f4f4'],'ai'],
 ['retro','复古印刷','旧杂志编辑摄影与印刷质感，细颗粒、轻微褪色和纸面纹理，保留自然光影层次；避免套色错位和粗网点',['#f4e7cd','#44352b','#a14c34','#e8d8b8'],'ai-full'],
 ['pop','活力波普','夸张透视、清晰剪影、重复几何和少量半调网点形成节奏，画面活泼但主体单一',['#fff3a9','#23224a','#6644c1','#eee1ff'],'ai-full'],
 ['notion','极简线稿','统一粗细的墨线手绘轮廓，轻微自然抖动，物件简化为易识别的几何形；只用少量色块点出重点',['#ffffff','#262626','#525252','#f1f1ed'],'ai'],
 ['chalkboard','粉笔黑板','板面细颗粒上呈现有粉尘边缘的粉笔线，局部叠色和手绘箭头表现关系；轮廓可辨',['#203b35','#fffdf1','#f6d56b','#2d4c43'],'ai-full'],
 ['study-notes','手写学习笔记','真实纸面与手绘轮廓，用强调色圈注、半透明荧光笔痕标记重点；保留笔触重叠和轻微纸纹',['#fffdf2','#24477b','#bd3935','#f7f0d6'],'ai-full'],
 ['screen-print','丝网印刷','用2至5种平涂色块切出主体轮廓，色块内部带半调网点和细颗粒，边缘有轻微套印偏差；以色块边界代替描边',['#f3e9d0','#242a35','#bf4535','#e4d5ad'],'ai-full'],
 ['sketch-notes','手绘图解','用略有抖动的手绘线和简单箭头说明真实物件之间的关系，关键部位局部放大；保留纸面肌理和不完全规整的线条',['#f5f0e8','#303743','#e8655a','#d5e7e6'],'ai-full']
 ];
 const styles=Object.fromEntries(definitions.map(([id,name,prompt,palette,mode])=>[id,{name,prompt,palette,mode}]));
 const layoutHints={sparse:'疏朗重点：1至2个要点，单一视觉焦点，大量留白。',balanced:'均衡图文：3至4个要点，图文均衡。',dense:'密集知识：5至8个要点，紧凑可读。',list:'条目清单：按已确认顺序排列，编号明确，不虚构排名。',comparison:'双栏对照：左右同层级比较，一一对应；不擅自添加译文。',flow:'步骤流程：按先后顺序连线，3至6步，箭头明确。',mindmap:'中心导图：中心概念与周围分支，用连线表达关系，不新增事实。',quadrant:'四象限：四个清晰区域，依据内容组织，不凭空补齐内容。','full-bleed':'纯图：画面铺满，无任何文字、页码、边框，不预留文字区。'};
 const palettes={"default":{"name":"风格默认"},"macaron":{"name":"马卡龙","colors":["#f5f0e8","#303743","#e8655a","#d5e7e6"]},"warm":{"name":"暖色","colors":["#ffecd2","#51372b","#a0522d","#f6d8be"]},"neon":{"name":"霓虹","colors":["#1a1025","#ffffff","#ffff00","#352046"]},"monochrome":{"name":"极简黑白","colors":["#fafafa","#202020","#525252","#eaeaea"]},"black-red":{"name":"黑白红","colors":["#fffafa","#191919","#c62828","#f6e3e3"]},"mint":{"name":"清新薄荷","colors":["#f2faf5","#203d32","#28785b","#deeee4"]},"ocean":{"name":"海盐蓝","colors":["#f1f7fc","#203750","#2864a0","#dce9f5"]},"coffee":{"name":"奶油咖啡","colors":["#faf3e7","#46352b","#8b5e3c","#ecdfcd"]},"lavender":{"name":"薰衣草紫","colors":["#f7f3fc","#3b2d50","#7650a1","#e9def4"]},"forest":{"name":"复古墨绿","colors":["#173c33","#fff8e8","#e5bc64","#254c41"]},"orange-blue":{"name":"活力橙蓝","colors":["#fff6e9","#193754","#d65a16","#dde9f4"]}};
 const modes={template:'仅文字 · 程序排版','ai-full':'AI 整页生成',ai:'AI 素材＋程序排字'};
 const base=p=>String(p||'').split(/\n【(?:所选视觉风格|页面布局|制作规则|配色方案)】/)[0];
 const withLayout=(p,id='balanced')=>base(p)+'\n【页面布局】'+(layoutHints[id]||layoutHints.balanced);
 const apply=(p,id)=>String(p||'').split('\n【所选视觉风格】')[0]+'\n【所选视觉风格】'+(styles[id]||styles.notion).name+'：'+(styles[id]||styles.notion).prompt;
 function recommend(style,pages=[],imageTextMode='summary'){
  const dense=imageTextMode==='full'||pages.some(p=>String(p.body||'').length>110),s=styles[style]||styles.notion;
  return {mode:imageTextMode==='none'||dense?'ai':s.mode,reason:imageTextMode==='none'?'仅配图，不叠加文字':dense?'文字较多，程序排字便于校对并保证清晰':s.mode==='ai'?'规整文字与清晰阅读适合程序排字':'手绘图文融合适合整页生成；生成后请检查文字'};
 }
 function regionPlan(page={},layout='balanced',placement='auto'){
  const horizontal=['side','left'].includes(placement),gap=24;
  let art,area;
  if(placement==='overlay'){art=[0,0,1080,1440];area=[72,0,936,640];}
  else if(horizontal){const w=(960-gap)/2;art=[placement==='left'?60:60+w+gap,60,w,1280];area=[placement==='left'?60+w+gap:60,60,w,1280];}
  else{const imageHeight=Math.round((1280-gap)*.5),textHeight=1280-gap-imageHeight;const imageFirst=placement==='bottom';art=[60,imageFirst?60:60+textHeight+gap,960,imageHeight];area=[60,imageFirst?60+imageHeight+gap:60,960,textHeight];}
  const [x,y,w,h]=area,titleHeight=horizontal?240:110;
  const title=[x,y,w,titleHeight];let body=[[x,y+titleHeight+16,w,h-titleHeight-16]];
  const [bx,by,bw,bh]=body[0],smallGap=16;
  if(layout==='comparison')body=[[bx,by,(bw-smallGap)/2,bh],[bx+(bw+smallGap)/2,by,(bw-smallGap)/2,bh]];
  if(['quadrant','mindmap'].includes(layout))body=[0,1,2,3].map(i=>[bx+(i%2)*(bw+smallGap)/2,by+Math.floor(i/2)*(bh+smallGap)/2,(bw-smallGap)/2,(bh-smallGap)/2]);
  if(['list','flow','balanced'].includes(layout)){const n=Math.min(layout==='balanced'?3:4,Math.max(1,String(page.body||'').split(/\n+/).filter(x=>x.trim()).length));body=Array.from({length:n},(_,i)=>[bx,by+i*(bh+smallGap)/n,bw,(bh-smallGap*(n-1))/n]);}
  return {title,body,art,text:area};
 }
 function imageSize(page,layout,placement){const [, ,w,h]=regionPlan(page,layout,placement).art,scale=Math.sqrt(4194304/(w*h));return Math.round(w*scale/16)*16+'x'+Math.round(h*scale/16)*16;}
 function modePrompt(prompt,mode,page={},index=0,total=1){
  const subject=mode==='ai-full'?base(prompt).replace(/(?:只生成|只绘制|不生成|不绘制|不要生成|不要绘制|不画|不要画|禁止|无任何|无|不含|没有)(?:任何)?(?:文字|中文|标题|正文|字母|数字|页码)(?:[、，和及]*(?:文字|中文|标题|正文|字母|数字|页码|水印))*/g,'').replace(/(?:文字|中文|标题和正文)由程序(?:另行)?排[版字]/g,''):base(prompt);
  const rule=mode==='ai-full'?'生成含标题、正文与页码的完整图文，准确呈现以下内容：'+JSON.stringify({标题:page.heading,正文:page.body,...(total>1?{页码:(index+1)+'/'+total}:{})}):'只生成无文字、无页码的视觉素材，文字由程序排版。';
  return subject+'\n【制作规则】'+rule;
 }
 function compile({productionType,placement='auto',density='standard',prompt,style='notion',layout='balanced',palette='default',mode='ai',page={},imageTextMode='summary',index=0,total=1}){
  if(mode==='ai-full'&&layout==='full-bleed')layout='balanced';
  if(mode==='ai-full')prompt=base(modePrompt(prompt,mode,page,index,total));
  let out=apply(withLayout(prompt,layout),style)+'\n3:4竖版，四边安全边距至少60像素，整组统一配色、笔触、图标与视觉层级。';
  const colors=palettes[palette]?.colors||(styles[style]||styles.notion).palette;
  out+='\n【配色方案】'+(palettes[palette]?.name||'风格默认')+'：'+colors.join('，')+'（底色、文字、强调色、分区色）；保留风格笔触。';
  if(productionType==='mixed'&&mode==='ai'){
   const r=regionPlan(page,layout,placement),subject=base(prompt).replace(/干净白底|简约黑色细线稿|黑色细线稿|球衣轮廓黑色细线稿|简约风格|大量留白/g,'').replace(/搭配数字\s*\d+/g,'');
   return '为图文笔记生成一张独立的无字视觉素材。内容描述：'+subject+'\n本页主题：'+page.heading+'\n【画面媒介与风格】'+(styles[style]||styles.notion).name+'：'+(styles[style]||styles.notion).prompt+'。只按这项风格描述决定媒介、线条和材质，不混入其他风格。\n【唯一配色】'+(palettes[palette]?.name||'风格默认')+'：'+colors.join('，')+'。所有画面颜色只从这组颜色及其明暗变化中选取，风格描述不覆盖配色。\n图片区宽高比 '+r.art[2]+':'+r.art[3]+'，画面铺满区域，主体完整且易识别。根据本页内容选择具体动作、物件关系或观察角度，不套用其他页面的场景。'+(placement==='overlay'?'背景供程序叠加文字，保持层次简洁，不画文字、水印或文字底板。':'标题和正文由程序另行排版。只生成插图素材，不画任何文字、数字、页码、水印、边框或整页卡片，也不为文字预留区域。');
  }
  if(imageTextMode==='none'||layout==='full-bleed'&&mode!=='ai-full')return out+'\n【制作规则】无任何文字、数字、页码、水印、边框；不预留文字区。';
  if(mode==='ai-full')return out+'\n【制作规则】生成包含排版文字的完整成品。准确呈现下面 JSON 中的标题与正文，不增删，不把 JSON 键名或提示词画进图片；字体清晰，避免错字和截断。\n'+JSON.stringify({标题:page.heading,正文:page.body,...(total>1?{页码:(index+1)+'/'+total}:{})});
  return out+'\n【制作规则】只生成无文字视觉素材，不生成标题、正文、字母、数字、页码或水印。顶部80至340像素与下方360至1310像素的信息区域保持低细节，中文由程序另行排版，画面元素围绕这些区域布置。';
 }
 const api={styles,activeStyles:styles,layoutHints,palettes,modes,regionPlan,imageSize,modePrompt,base,apply,withLayout,recommend,compile};if(typeof module==='object'&&module.exports)module.exports=api;else root.xhsVisualStyle=api;
})(typeof window==='undefined'?globalThis:window);
