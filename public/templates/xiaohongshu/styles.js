(function(root){
 const definitions=[
 ['cute','甜美可爱','柔和粉彩、圆润形状、可爱插画，装饰克制，清楚的信息层级',['#fff5f8','#432d3b','#cf527f','#fce2eb'],'ai-full'],
 ['fresh','清新自然','白色与清新绿，植物线条，轻盈留白，自然清爽',['#f4faf3','#244532','#39804b','#e6f2e4'],'ai'],
 ['warm','温暖亲和','奶油底、暖橙与陶土色，柔和手绘，温暖的生活场景',['#fff4e5','#513a2b','#b75935','#f6e2ce'],'ai-full'],
 ['bold','醒目强调','黑白与警示红的高对比，大标题、强几何块面，少量重点',['#fff7f0','#191919','#cf332c','#f5e4dc'],'ai-full'],
 ['minimal','极简留白','克制黑白、严谨对齐、大面积留白，靠层级而非装饰突出信息',['#ffffff','#202020','#555555','#f4f4f4'],'ai'],
 ['retro','复古印刷','泛黄纸张、褪色油墨、轻微颗粒，怀旧印刷编辑构图，文字清晰',['#f4e7cd','#44352b','#a14c34','#e8d8b8'],'ai-full'],
 ['pop','活力波普','高饱和色、漫画几何、活力节奏，少量网点与趣味图标',['#fff3a9','#23224a','#6644c1','#eee1ff'],'ai-full'],
 ['notion','极简线稿','白底黑色细线手绘图标，简洁知识卡，克制单色强调，清楚的信息组织',['#ffffff','#262626','#525252','#f1f1ed'],'ai'],
 ['chalkboard','粉笔黑板','深绿黑板、彩色粉笔线、教学图解与手绘箭头，浅色文字高对比',['#203b35','#fffdf1','#f6d56b','#2d4c43'],'ai-full'],
 ['study-notes','手写学习笔记','真实纸面笔记，蓝色笔迹、红色批注、黄色荧光重点，规整而自然',['#fffdf2','#24477b','#bd3935','#f7f0d6'],'ai-full'],
 ['screen-print','丝网印刷','限色海报、粗块面、半调网点、象征叙事图形与轻微套印质感',['#f3e9d0','#242a35','#bf4535','#e4d5ad'],'ai-full'],
 ['sketch-notes','手绘图解','暖奶油底、马卡龙分区、略有抖动的手绘线，教育图解与箭头，图文关系直观',['#f5f0e8','#303743','#e8655a','#d5e7e6'],'ai-full']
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
 function compile({productionType,placement='auto',density='standard',prompt,style='notion',layout='balanced',palette='default',mode='ai',page={},imageTextMode='summary',index=0,total=1}){
  let out=apply(withLayout(prompt,layout),style)+'\n3:4竖版，四边安全边距至少60像素，整组统一配色、笔触、图标与视觉层级。';
  const colors=palettes[palette]?.colors||(styles[style]||styles.notion).palette;
  out+='\n【配色方案】'+(palettes[palette]?.name||'风格默认')+'：'+colors.join('，')+'（底色、文字、强调色、分区色）；保留风格笔触。';
  if(productionType==='mixed'&&mode==='ai'){
   const r=regionPlan(page,layout,placement),subject=base(prompt).replace(/干净白底|简约黑色细线稿|黑色细线稿|球衣轮廓黑色细线稿|简约风格|大量留白/g,'').replace(/搭配数字\s*\d+/g,'');
   return '为图文笔记生成一张完整视觉素材。内容描述：'+subject+'\n本页主题：'+page.heading+'\n【视觉风格】'+(styles[style]||styles.notion).name+'：'+(styles[style]||styles.notion).prompt+'\n配色：'+colors.join('，')+'。表现形式由主题与所选风格决定，可以是摄影感场景、人物、产品特写、复古画面或绘画，不强制简约线稿或图标。\n画布宽高比 '+r.art[2]+':'+r.art[3]+'，画面铺满，背景延伸至四边，不留白边，不把主体缩成小图标。主体清楚、完整，关键人物面部和物体轮廓留在中央安全区域，避免截断。'+(placement==='overlay'?'后续由程序在照片上叠加文字，保持背景层次简洁，不画任何文字、水印或文字底板。':'标题、正文、排名和数据由程序在图片外单独排版，本图不绘制文字、数字、页码、水印或整页卡片，不预留文字区。')+'内容描述中的旧布局、白底和文字指令不作为画面要求，以本次风格与制作规则为准。';
  }
  if(imageTextMode==='none'||layout==='full-bleed')return out+'\n【制作规则】无任何文字、数字、页码、水印、边框；不预留文字区。';
  if(mode==='ai-full')return out+'\n【制作规则】生成包含排版文字的完整成品。准确呈现下面 JSON 中的标题与正文，不增删，不把 JSON 键名或提示词画进图片；字体清晰，避免错字和截断。\n'+JSON.stringify({标题:page.heading,正文:page.body,页码:(index+1)+' / '+total});
  return out+'\n【制作规则】只生成无文字视觉素材，不生成标题、正文、字母、数字、页码或水印。顶部80至340像素与下方360至1310像素的信息区域保持低细节，中文由程序另行排版，画面元素围绕这些区域布置。';
 }
 const api={styles,activeStyles:styles,layoutHints,palettes,modes,regionPlan,imageSize,base,apply,withLayout,recommend,compile};if(typeof module==='object'&&module.exports)module.exports=api;else root.xhsVisualStyle=api;
})(typeof window==='undefined'?globalThis:window);
