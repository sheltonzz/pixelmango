(function(root){
 const node=typeof module==='object'&&module.exports;
 const visual=node?require('./styles'):root.xhsVisualStyle;
 const legacyPalettes={retro:['#f6e9d8','#3c302b','#984a35','#e9d8c3'],pop:['#fff7d1','#192b50','#254bca','#e4ecff'],paper:['#faf7ef','#242424','#b64c42','#eee5d8'],editorial:['#ffffff','#171717','#171717','#efefef'],contrast:['#171b22','#f8f8f6','#f1c66e','#292f39'],notebook:['#fffdf5','#243347','#bd4c24','#edf1f5'],natural:['#f6f5ed','#29382e','#426650','#e5ebdf'],illustration:['#faf6ff','#352c48','#7951a0','#f1e5ef'],'creator-talk':['#242529','#ffffff','#ffe34b','#303238'],'cosmic-minimal':['#080d19','#f5f7ff','#9dbbff','#111b30'],'bilingual-journal':['#ffffff','#151515','#7479ed','#ffffff']};
 const styles={...Object.fromEntries(Object.entries(legacyPalettes).map(([id,palette])=>[id,{palette}])),...visual.styles};
 const text=node?require('./shared/text-layout'):root.xhsTextLayout;
 const layouts=node?Object.fromEntries(['knowledge-card','comparison','steps','photo-caption','grid','talk-subtitle','cosmic-cover','cosmic-focus','journal-cover','parallel-reading','full-bleed'].map(id=>[id,require('./layouts/'+id)])):root.xhsLayouts;
 const legacyLayouts={...layouts};
 function textOffset(position,heading,bodies,chunks,start,height){
  if(!['top','middle','bottom'].includes(position))return 0;
  const visible=bodies.filter((_,i)=>chunks[i]?.trim());
  const top=Math.min(heading.y-8,...visible.map(b=>b.y-18));
  const bottom=Math.max(heading.y+heading.rows.length*heading.line+8,...visible.map(b=>b.y+b.rows.length*b.line+18));
  const space=Math.max(0,height-(bottom-top));
  return start-top+space*({top:0,middle:.5,bottom:1}[position]);
 }
 function renderLegacy(c,{page,index,total,bodyFrame=false,fontSize,fontFamily,overlayPosition,textColor,style='paper',mode='template',imageTextMode='summary',layout='knowledge-card'}){
  if(imageTextMode==='none'||layout==='full-bleed')return {ok:true};
  const customInk=/^#[0-9a-f]{6}$/i.test(textColor)?textColor:null;
  const journal=style==='bilingual-journal',cover=layout==='journal-cover',parallel=layout==='parallel-reading'||journal&&layout==='comparison';
  const creator=style==='creator-talk',cosmic=style==='cosmic-minimal',subtitle=creator||layout==='talk-subtitle',spaceLayout=layout==='cosmic-cover'||layout==='cosmic-focus';
  function drawTitle(fitted){if(!creator){text.draw(c,fitted);return;}c.save();c.font='italic '+fitted.font;c.lineJoin='round';c.lineWidth=8;c.strokeStyle='#171717';c.fillStyle=customInk||'#ffe34b';for(const [i,row] of fitted.rows.entries()){const y=fitted.y+(i+1)*fitted.line;c.strokeText(row,fitted.x,y);c.fillText(row,fitted.x,y);}c.restore();}
  const theme=(legacyPalettes[style]||(styles[style]||styles.paper).palette),chosen=cosmic&&layout==='photo-caption'&&imageTextMode!=='full'?{title:[80,480,920,340],body:[[80,990,920,290]]}:parallel?legacyLayouts['parallel-reading']:legacyLayouts[layout]||legacyLayouts['knowledge-card'];
  let boxes=chosen.body.map(b=>[...b]);if(imageTextMode==='full'&&layout==='photo-caption')boxes=[[80,380,920,900]];
  const displayBody=String(page.body).replace(/\r\n?/g,'\n').trim().replace(/\n[ \t]*\n+/g,'\n');
  const separated=displayBody.split(/\r?\n\s*---\s*\r?\n/);
  const chunks=parallel||layout==='comparison'&&separated.length>1?separated:text.groups(displayBody,boxes.length);
  if((parallel||layout==='comparison'&&separated.length>1)&&(chunks.length!==2||chunks.some(t=>!t.trim())))return {ok:false,error:'双栏对照需要左右两栏正文，请用独占一行的 --- 分隔；未提供译文时请选知识卡。'};
  const title=text.fit(c,page.heading,chosen.title,{size:layout==='cosmic-cover'?110:creator?96:cosmic?(layout==='photo-caption'?110:76):64,min:36,bold:true,...(journal?{family:'Georgia, "Noto Serif SC", "SimSun", serif'}:{}),...(fontFamily?{family:fontFamily}:{})});
  const fitted=boxes.map((b,i)=>text.fit(c,chunks[i],[b[0]+24,b[1]+18,b[2]-48,b[3]-36],{size:fontSize||(imageTextMode==='full'?(subtitle?36:32):(subtitle?46:42)),min:fontSize||24,bold:subtitle,family:fontFamily}));
  if(!title||fitted.some(x=>!x)){c.fillStyle=theme[0];c.fillRect(0,0,1080,1440);c.fillStyle=theme[1];c.font='36px sans-serif';c.fillText('这一页内容较多，请先自动整理分页。',70,700);return {ok:false,error:'这一页内容较多，需要重新安排分页后再制作。'};}
  const offset=textOffset(overlayPosition,title,fitted,chunks,60,1280);
  title.y+=offset;
  for(const b of fitted)b.y+=offset;
  for(const b of boxes)b[1]+=offset;
  if(journal||cover||parallel){c.fillStyle='#ffffff';c.fillRect(0,0,1080,cover&&mode==='ai'?790:1440);
   if(c.createLinearGradient){const gradient=c.createLinearGradient(0,0,1080,0);gradient.addColorStop(0,'#8075ed');gradient.addColorStop(1,'#19c4d5');c.fillStyle=gradient;}else c.fillStyle='#7479ed';c.fillRect(0,0,1080,60);
  }else if(mode!=='ai'){c.fillStyle=theme[0];c.fillRect(0,0,1080,1440);
   if(cosmic){c.save();for(let i=0;i<90;i++){c.globalAlpha=.15+(i%4)*.12;c.fillStyle=i%3?'#9dbbff':'#cf9bdf';const size=i%7===0?4:2;c.fillRect((i*193+31)%1080,(i*317+17)%1440,size,size);}c.restore();}
  }else if(cosmic||spaceLayout&&!subtitle){c.save();c.fillStyle='#030712';c.globalAlpha=.45;c.fillRect(0,0,1080,1440);c.restore();}else if(!subtitle){c.fillStyle=theme[0];c.globalAlpha=.94;c.fillRect(50,50,980,290);c.globalAlpha=1;}
  c.fillStyle=theme[2];if(!cosmic&&!journal&&!cover&&!parallel)c.fillRect(80,70,72,8);c.fillStyle=customInk||(journal||cover||parallel?'#151515':theme[1]);
  if(cover||!creator&&(layout==='cosmic-cover'||cosmic&&layout==='photo-caption')){c.save();c.font=title.font;c.textAlign='center';if(!cover){c.shadowColor='#000';c.shadowBlur=8;}title.rows.forEach((row,i)=>c.fillText(row,540,title.y+(i+1)*title.line));c.restore();}else drawTitle(title);
  boxes.forEach((box,i)=>{
   if(journal||cover||parallel){c.save();c.fillStyle=customInk||'#151515';text.draw(c,fitted[i]);c.restore();}
   else if(subtitle){
    // Subtitle text sits directly on the image; only the headline has an outline.
    const body=fitted[i];c.save();c.font=body.font;c.textAlign='center';c.fillStyle=customInk||'#ffffff';c.shadowColor='rgba(0,0,0,.85)';c.shadowBlur=5;c.shadowOffsetY=3;
    body.rows.forEach((row,j)=>c.fillText(row,box[0]+box[2]/2,body.y+(j+1)*body.line));c.restore();
   }else if(cosmic||spaceLayout){c.save();c.fillStyle=customInk||theme[1];c.shadowColor='#000';c.shadowBlur=6;text.draw(c,fitted[i]);c.restore();}
   else{if(bodyFrame){c.globalAlpha=mode==='ai'?.94:1;c.fillStyle=theme[3];c.fillRect(box[0],box[1],box[2],offset?fitted[i].rows.length*fitted[i].line+36:box[3]);c.globalAlpha=1;}c.fillStyle=customInk||theme[1];text.draw(c,fitted[i]);}
   if(layout==='steps'){c.fillStyle=theme[2];c.font='bold 38px sans-serif';c.fillText(String(i+1).padStart(2,'0'),65,box[1]+65);}
  });
  c.fillStyle=theme[1];c.globalAlpha=.65;c.font='26px sans-serif';c.fillText((index+1)+'/'+total,80,1390);c.globalAlpha=1;return {ok:true};
 }
 const activeLayouts={
 sparse:{name:'疏朗重点',title:[80,150,920,280],body:[[80,660,920,570]]},
 balanced:{name:'均衡图文',title:[80,90,920,230],body:[[70,390,940,260],[70,690,940,260],[70,990,940,260]]},
 dense:{name:'密集知识',title:[80,80,920,210],body:[[60,330,960,1000]]},
 list:{name:'条目清单',title:[80,80,920,210],body:[[90,340,910,215],[90,580,910,215],[90,820,910,215],[90,1060,910,215]]},
 comparison:{name:'双栏对照',title:[80,80,920,240],body:[[60,380,460,920],[560,380,460,920]]},
 flow:{name:'步骤流程',title:[80,80,920,210],body:[[140,340,840,200],[140,590,840,200],[140,840,840,200],[140,1090,840,200]]},
 mindmap:{name:'中心导图',title:[285,620,510,220],body:[[60,110,450,400],[570,110,450,400],[60,940,450,400],[570,940,450,400]]},
 quadrant:{name:'四象限',title:[80,80,920,230],body:[[60,380,460,440],[560,380,460,440],[60,870,460,440],[560,870,460,440]]}
 };
 function render(c,options){
  const {page,index=0,total=1,mode='ai',imageTextMode='summary',style='notion',palette='default',layout='balanced'}=options;
  if(mode==='ai-full'||imageTextMode==='none'||layout==='full-bleed')return {ok:true};
  if(options.version===1||!activeLayouts[layout]||!visual.styles[style])return renderLegacy(c,options);
  const mixed=options.productionType==='mixed'&&mode==='ai';
  const drawBodyFrame=options.bodyFrame===true;
  let chosen=mixed?visual.regionPlan(page,layout,options.placement):activeLayouts[layout],theme=visual.palettes[palette]?.colors||visual.styles[style].palette;
  const displayBody=String(page.body).replace(/\r\n?/g,'\n').trim().replace(/\n[ \t]*\n+/g,'\n');
  const separated=displayBody.split(/\r?\n\s*---\s*\r?\n/);
  if(layout==='comparison'&&separated.length>1&&separated.length!==2)return {ok:false,error:'双栏对照需要两栏内容，请使用一行 --- 分隔。'};
  const chunks=layout==='comparison'&&separated.length===2?separated:text.groups(displayBody,chosen.body.length);
  const heading=text.fit(c,page.heading,chosen.title,{size:layout==='sparse'?80:58,min:32,bold:true,family:options.fontFamily});
  const density={sparse:{size:42,lineHeight:1.65},standard:{size:36,lineHeight:1.5},dense:{size:32,lineHeight:1.35}}[options.density||'standard']||{size:36,lineHeight:1.5};
  const bodies=chosen.body.map((b,i)=>text.fit(c,chunks[i]||'',[b[0]+24,b[1]+18,b[2]-48,b[3]-36],{size:options.fontSize||density.size,min:options.fontSize||(options.productionType==='text'?density.size:32),lineHeight:density.lineHeight,family:options.fontFamily}));
  if(!heading||bodies.some(x=>!x)){
   if(options.preview){
    c.save();c.fillStyle=theme[0];c.fillRect(0,0,1080,1440);c.fillStyle=theme[3];c.fillRect(...chosen.title);if(drawBodyFrame)chosen.body.forEach(box=>c.fillRect(...box));
    c.fillStyle=theme[1];
    const previewHeading=heading||text.fit(c,page.heading,chosen.title,{size:42,min:14,bold:true});if(previewHeading)text.draw(c,previewHeading);
    chosen.body.forEach((box,i)=>{const previewBody=bodies[i]||text.fit(c,chunks[i]||'',[box[0]+24,box[1]+18,box[2]-48,box[3]-36],{size:32,min:12,lineHeight:1.35});if(previewBody)text.draw(c,previewBody);else{c.font='26px sans-serif';c.fillText('内容较多，请重新生成分页；原文已保留',box[0]+24,box[1]+50);}});
    c.fillStyle=theme[1];c.font='bold 34px sans-serif';c.fillText(chosen.name||activeLayouts[layout].name,80,55);c.font='28px sans-serif';c.fillText('文字已缩小供预览 · 请重新生成后导出',80,1390);c.restore();
   }
   return {ok:false,error:'这一页内容较多，需要重新安排分页后再制作。'};
  }
  if(mixed&&options.placement==='overlay'){
   const blocks=[heading,...bodies.filter((_,i)=>chunks[i]?.trim())];
   const bottom=Math.max(...blocks.map(block=>block.y+block.rows.length*block.line));
   const offset=options.overlayPosition==='top'?72:options.overlayPosition==='middle'?(1440-bottom)/2:1368-bottom;
   const color=/^#[0-9a-f]{6}$/i.test(options.textColor)?options.textColor:'#ffffff';
   const rgb=color.slice(1).match(/../g).map(v=>parseInt(v,16));
   c.save();c.fillStyle=color;
   c.shadowColor=rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>145?'#161616':'#ffffff';
   c.shadowBlur=5;
   for(const block of blocks)text.draw(c,{...block,y:block.y+offset});
   c.restore();return {ok:true};
  }
  c.save();
  if(mode!=='ai'){c.fillStyle=theme[0];c.fillRect(0,0,1080,1440);}
  const ink=/^#[0-9a-f]{6}$/i.test(options.textColor)?options.textColor:theme[1];
  let offset=0;
  if(['top','middle','bottom'].includes(options.overlayPosition)){
   const [,start,,height]=mixed?chosen.text:[0,60,1080,1280];
   offset=textOffset(options.overlayPosition,heading,bodies,chunks,start,height);
   const shift=([x,y,w,h])=>[x,y+offset,w,h];
   chosen={...chosen,title:shift(chosen.title),body:chosen.body.map(shift)};
   heading.y+=offset;
   for(const b of bodies)b.y+=offset;
  }
  c.strokeStyle=theme[2];c.lineWidth=4;
  if(!mixed&&layout==='mindmap'){for(const b of chosen.body){c.beginPath();c.moveTo(540,730+offset);c.lineTo(b[0]+b[2]/2,b[1]+b[3]/2);c.stroke();}}
  if(!mixed&&layout==='flow'){for(let i=0;i<chosen.body.length-1;i++){const b=chosen.body[i],y=b[1]+b[3];c.beginPath();c.moveTo(560,y);c.lineTo(560,y+40);c.lineTo(550,y+27);c.moveTo(560,y+40);c.lineTo(570,y+27);c.stroke();}}
  c.fillStyle=theme[0];c.globalAlpha=.97;c.fillRect(chosen.title[0]-16,chosen.title[1]-8,chosen.title[2]+32,heading.rows.length*heading.line+16);c.globalAlpha=1;c.fillStyle=ink;text.draw(c,heading);
  chosen.body.forEach((b,i)=>{if(!chunks[i]?.trim())return;if(drawBodyFrame){c.fillStyle=theme[3];c.globalAlpha=.97;c.fillRect(b[0],b[1],b[2],Math.min(b[3],bodies[i].rows.length*bodies[i].line+36));c.globalAlpha=1;}c.fillStyle=ink;text.draw(c,bodies[i]);if(!mixed&&(layout==='flow'||layout==='list')){c.fillStyle=theme[2];c.font='bold 30px sans-serif';c.fillText(String(i+1),b[0]-45,b[1]+45);}});
  c.fillStyle=theme[1];c.font='26px sans-serif';c.fillText((index+1)+'/'+total,80,1390);c.restore();return {ok:true};
 }
 Object.assign(layouts,activeLayouts);
 const api={render,layouts,activeLayouts};if(node)module.exports=api;else root.xhsTemplateRenderer=api;
})(typeof window==='undefined'?globalThis:window);
