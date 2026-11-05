(function(root){
 'use strict';
 const fonts={system:'"Microsoft YaHei", "Noto Sans SC", sans-serif',sans:'"Noto Sans SC", "Microsoft YaHei", sans-serif',serif:'"Noto Serif SC", "Songti SC", serif',wenkai:'"LXGW WenKai", "Microsoft YaHei", sans-serif'};
 Object.assign(fonts,{"alibaba":"\"Alibaba PuHuiTi\", \"Noto Sans SC\", sans-serif","smiley":"\"Smiley Sans\", \"Noto Sans SC\", sans-serif","youshe":"\"YouSheBiaoTiHei\", \"Noto Sans SC\", sans-serif","tangyuan":"\"TangYuan\", \"Noto Sans SC\", sans-serif","kuaile":"\"ZCOOL KuaiLe\", \"Noto Sans SC\", sans-serif","mashan":"\"Ma Shan Zheng\", \"Noto Sans SC\", sans-serif","huangyou":"\"ZCOOL QingKe HuangYou\", \"Noto Sans SC\", sans-serif"});
 function lines(ctx,value,maxWidth){
  const output=[];
  for(const paragraph of String(value||'').split(/\r?\n/)){
   if(!paragraph.trim()){output.push('');continue;}
   let line='';
   for(const chunk of paragraph.match(/[A-Za-z0-9]+|[^A-Za-z0-9]/g)||[]){
    if(line&&ctx.measureText(line+chunk).width>maxWidth){output.push(line);line=chunk;}
    else line+=chunk;
   }
   if(line)output.push(line);
  }
  return output;
 }
 function fit(ctx,value,maxWidth,maxLines,start,min,font,weight){
  for(let size=start;size>=min;size-=2){ctx.font=`${weight} ${size}px ${font}`;const rows=lines(ctx,value,maxWidth);if(rows.length<=maxLines)return {size,rows};}
  return null;
 }
 function photo(ctx,{heading,body,logo,qr,font}){
  const width=1080,height=1440;
  const shade=ctx.createLinearGradient(0,0,0,height);
  shade.addColorStop(0,'rgba(8,13,18,.78)');shade.addColorStop(.28,'rgba(8,13,18,.12)');shade.addColorStop(.57,'rgba(8,13,18,.20)');shade.addColorStop(1,'rgba(8,13,18,.88)');
  ctx.fillStyle=shade;ctx.fillRect(0,0,width,height);
  const headline=fit(ctx,heading,logo?740:900,3,92,60,font,800);
  const copy=fit(ctx,body,qr?630:900,9,40,30,font,600);
  if(!headline||!copy)return {ok:false,reason:'海报文字过多，请精简主标题或图中文字'};
  if(!String(heading).includes('\n')&&headline.rows.length>1&&headline.rows.at(-1).length===1&&headline.rows.at(-2).length>3){const previous=headline.rows.at(-2);headline.rows[headline.rows.length-2]=previous.slice(0,-2);headline.rows[headline.rows.length-1]=previous.slice(-2)+headline.rows.at(-1);}
  ctx.textBaseline='top';ctx.fillStyle='#ffffff';ctx.shadowColor='rgba(0,0,0,.5)';ctx.shadowBlur=12;
  ctx.font=`800 ${headline.size}px ${font}`;
  let y=112;for(const row of headline.rows){ctx.fillText(row,88,y);y+=headline.size*1.22;}
  ctx.font=`600 ${copy.size}px ${font}`;
  const copyTop=height-118-copy.rows.length*copy.size*1.5;
  if(y+90>copyTop)return {ok:false,reason:'主标题与正文区域重叠，请缩短文字'};
  y=copyTop;for(const row of copy.rows){if(row)ctx.fillText(row,88,y);y+=copy.size*1.5;}
  ctx.shadowBlur=0;
  if(logo){const maxW=170,maxH=120,scale=Math.min(maxW/logo.width,maxH/logo.height);ctx.drawImage(logo,width-88-logo.width*scale,95,logo.width*scale,logo.height*scale);}
  if(qr){const box=220,x=width-88-box,z=height-88-box;ctx.fillStyle='#fff';ctx.fillRect(x-12,z-12,box+24,box+24);const scale=Math.min(box/qr.width,box/qr.height);ctx.drawImage(qr,x+(box-qr.width*scale)/2,z+(box-qr.height*scale)/2,qr.width*scale,qr.height*scale);}
  return {ok:true};
 }
 function brandContent(heading,body){
  const raw=String(heading||'').trim(),date=raw.match(/^(\d{1,2}(?:[.\/-]\d{1,2}|月\d{1,2}日))(?=\s*\S)/)?.[1]||'';
  const title=date?raw.slice(date.length).trim():raw;
  const parts=String(body||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const subtitle=parts.shift()||'';
  const host=parts.find(s=>/^(主讲|嘉宾|讲师|主办|老师)[：:]/.test(s))||'';
  const action=parts.find(s=>/^(?:行动|扫码|立即|报名|预约|了解更多)[：:]/.test(s))||'';
  const cards=parts.filter(s=>s!==host&&s!==action);
  return {date,title,subtitle,host,action,cards};
 }
 function centered(ctx,text,y,font,size,weight,color){ctx.font=`${weight} ${size}px ${font}`;ctx.fillStyle=color;ctx.fillText(text,(1080-ctx.measureText(text).width)/2,y);}
 function panel(ctx,x,y,w,h,color,r=20){ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();}
 function brandTheme(style,paletteId){
  const palette=root.xhsVisualStyle?.palettes?.[paletteId]?.colors||root.xhsVisualStyle?.styles?.[style]?.palette;
  if(!palette)return {bg:'#fffdf6',ink:'#171915',accent:'#f6bd38',card:'#fff4d7',soft:'#d9b767',cta:'#f6bd38',ctaInk:'#171915'};
  const [bg,ink,accent,card]=palette;
  const rgb=accent.match(/[0-9a-f]{2}/gi)?.map(x=>parseInt(x,16))||[0,0,0];
  const brightness=(rgb[0]*299+rgb[1]*587+rgb[2]*114)/1000;
  return {bg,ink,accent,card,soft:accent,cta:accent,ctaInk:brightness<150?'#ffffff':'#171915'};
 }
 function brand(ctx,{heading,body,logo,qr,visual,font,style,palette}){
  const t=brandTheme(style,palette);
  const data=brandContent(heading,body);
  if(data.cards.length>3)return {ok:false,reason:'品牌版式最多显示三组信息和一条主讲信息，请精简或合并图中文字'};
  let title=fit(ctx,data.title,916,2,78,46,font,800);
  if(data.date&&title?.rows.length===2)title=fit(ctx,data.title,916,2,68,44,font,800);
  const subtitle=data.subtitle?fit(ctx,data.subtitle,916,2,35,27,font,700):{size:0,rows:[]};
  const cardFits=data.cards.map(s=>fit(ctx,s,258,3,30,22,font,700));
  const hostFit=data.host?fit(ctx,data.host,750,1,30,22,font,700):null;
  if(!title||!subtitle||cardFits.some(x=>!x)||(data.host&&!hostFit))return {ok:false,reason:'品牌版式文字放不下，请精简主标题或信息卡片'};
  ctx.fillStyle=t.bg;ctx.fillRect(0,0,1080,1440);ctx.textBaseline='top';
  ctx.fillStyle=t.accent;ctx.fillRect(0,0,1080,12);
  if(logo){const scale=Math.min(250/logo.width,82/logo.height);ctx.drawImage(logo,(1080-logo.width*scale)/2,32,logo.width*scale,logo.height*scale);}
  if(data.date){panel(ctx,460,124,160,44,t.card,22);centered(ctx,data.date,133,font,25,700,t.ink);}
  ctx.font=`800 ${title.size}px ${font}`;
  title.rows=balancedHeading(ctx,title.rows,916,data.title);
  const semantic=data.title.match(/^(.+?)(速通工作坊|体验工作坊|工作坊|公开课|训练营)$/);
  if(title.rows.length===2&&!data.title.includes('\n')&&semantic&&ctx.measureText(semantic[1]).width<=916&&ctx.measureText(semantic[2]).width<=916)title.rows=[semantic[1],semantic[2]];
  let y=data.date?178:158;for(const row of title.rows){centered(ctx,row,y,font,title.size,800,t.ink);y+=title.size*1.12;}
  if(y>340)return {ok:false,reason:'品牌版式主标题过长，请精简'};
  ctx.fillStyle=t.accent;ctx.fillRect(434,y+4,212,7);y+=25;
  for(const row of subtitle.rows){centered(ctx,row,y,font,subtitle.size,700,t.ink);y+=subtitle.size*1.25;}
  if(y>426)return {ok:false,reason:'品牌版式副标题过长，请精简'};
  // Reserve one uninterrupted visual area; information is rendered only in the cards below.
  panel(ctx,72,442,936,502,t.card,24);
  if(visual){ctx.save();ctx.beginPath();ctx.roundRect(72,442,936,502,24);ctx.clip();const scale=Math.max(936/visual.width,502/visual.height);ctx.drawImage(visual,72+(936-visual.width*scale)/2,442+(502-visual.height*scale)/2,visual.width*scale,visual.height*scale);ctx.restore();}
  else{
   ctx.strokeStyle=t.ink;ctx.lineWidth=3;ctx.beginPath();ctx.roundRect(508,608,64,48,8);ctx.stroke();
   ctx.beginPath();ctx.moveTo(516,646);ctx.lineTo(534,628);ctx.lineTo(546,640);ctx.lineTo(556,630);ctx.lineTo(566,646);ctx.stroke();
   centered(ctx,'主视觉待生成',684,font,30,700,t.ink);
   centered(ctx,'排版示意，生成后替换主视觉',732,font,24,400,t.ink);
  }
  if(data.host){panel(ctx,188,960,704,62,t.ink,30);centered(ctx,data.host,973,font,hostFit.size,700,t.bg);}
  const cards=data.cards.length?data.cards:[data.subtitle||data.title];
  const cardW=(936-(cards.length-1)*16)/cards.length;
  for(let i=0;i<cards.length;i++){
   const x=72+i*(cardW+16),item=cardFits[i]||fit(ctx,cards[i],cardW-40,3,30,22,font,700);
   panel(ctx,x,1050,cardW,188,t.card,16);
   ctx.strokeStyle=t.accent;ctx.lineWidth=4;ctx.beginPath();ctx.roundRect(x+cardW/2-20,1066,40,42,7);ctx.stroke();
   ctx.beginPath();for(let row=0;row<3;row++){ctx.moveTo(x+cardW/2-10,1077+row*10);ctx.lineTo(x+cardW/2+10,1077+row*10);}ctx.stroke();
   ctx.font=`700 ${item.size}px ${font}`;ctx.fillStyle=t.ink;let cy=1130;for(const row of item.rows){ctx.fillText(row,x+(cardW-ctx.measureText(row).width)/2,cy);cy+=item.size*1.2;}
   if(cy>1228)return {ok:false,reason:'品牌版式信息卡片过长，请精简'};
  }
  panel(ctx,40,1264,1000,152,t.cta,40);
  const cta=data.action.replace(/^行动[：:]/,'')||(qr?'扫码查看':'详情见发布正文');const ctaFit=fit(ctx,cta,qr?690:900,1,42,30,font,800);
  if(!ctaFit)return {ok:false,reason:'底部行动文案过长，请精简为一句短语'};
  ctx.fillStyle=t.ctaInk;ctx.font=`800 ${ctaFit.size}px ${font}`;ctx.fillText(cta,88,1315);
  if(qr){const box=112,x=876,z=1284;ctx.fillStyle='#fff';ctx.fillRect(x-8,z-8,box+16,box+16);const scale=Math.min(box/qr.width,box/qr.height);ctx.drawImage(qr,x+(box-qr.width*scale)/2,z+(box-qr.height*scale)/2,qr.width*scale,qr.height*scale);}
  return {ok:true};
 }
 function balancedHeading(ctx,rows,maxWidth,original){
  if(rows.length!==2||String(original).includes('\n'))return rows;
  const chars=[...(rows[0]+rows[1])];
  let best=null;
  for(let i=2;i<=chars.length-2;i++){
   if(/[A-Za-z0-9]/.test(chars[i-1])&&/[A-Za-z0-9]/.test(chars[i]))continue;
   const first=chars.slice(0,i).join(''),second=chars.slice(i).join('');
   const a=ctx.measureText(first).width,b=ctx.measureText(second).width;
   if(a>maxWidth||b>maxWidth)continue;
   const score=Math.abs(a-b);
   if(!best||score<best.score)best={score,rows:[first,second]};
  }
  return best?.rows||rows;
 }
 function campaign(ctx,{heading,body,logo,qr,visual,font,style,palette}){
  const t=brandTheme(style,palette),data=brandContent(heading,body);
  const cardTop=1160;
  if(data.cards.length>3)return {ok:false,reason:'品牌版式最多显示三组信息和一条主讲信息，请精简或合并图中文字'};
  const headingFit=fit(ctx,data.title,920,2,100,70,font,900);
  const subtitleFit=data.subtitle?fit(ctx,data.subtitle,900,1,42,32,font,700):null;
  const hostFit=data.host?fit(ctx,data.host,800,1,32,26,font,800):null;
  const cards=data.cards.length?data.cards:[data.subtitle||data.title];
  const cardW=(936-(cards.length-1)*20)/cards.length;
  const cardFits=cards.map(item=>{for(let size=34;size>=26;size-=2){ctx.font=`800 ${size}px ${font}`;const rows=lines(ctx,item,cardW-24);if(rows.length<=2&&cardTop+4+(rows.length-1)*size*1.18+size<=1240)return {size,rows};}return null;});
  if(!headingFit||data.subtitle&&!subtitleFit||data.host&&!hostFit||cardFits.some(item=>!item))return {ok:false,reason:'品牌版式文字过多，请精简主标题或信息'};
  ctx.font=`900 ${headingFit.size}px ${font}`;
  const titleRows=balancedHeading(ctx,headingFit.rows,920,data.title);
  ctx.textBaseline='top';
  ctx.fillStyle=t.bg;ctx.fillRect(0,0,1080,1440);
  if(visual){const scale=Math.max(1080/visual.width,1440/visual.height);ctx.drawImage(visual,(1080-visual.width*scale)/2,(1440-visual.height*scale)/2,visual.width*scale,visual.height*scale);}
  // AI image models can draw fake lettering even when asked not to. Keep editable copy on an opaque surface.
  ctx.fillStyle=t.bg;ctx.fillRect(0,0,1080,462);
  if(logo){const scale=Math.min(350/logo.width,82/logo.height);ctx.drawImage(logo,(1080-logo.width*scale)/2,25,logo.width*scale,logo.height*scale);}
  if(data.date){ctx.font=`800 28px ${font}`;const dateW=ctx.measureText(data.date).width;{panel(ctx,(1080-dateW)/2-23,112,dateW+46,42,t.card,21);centered(ctx,data.date,117,font,28,800,t.ink);}}
  let y=data.date?164:134;
  const titleTop=y,titleEnd=y+titleRows.length*headingFit.size*1.04;
  {let rowY=titleTop;for(const row of titleRows){centered(ctx,row,rowY,font,headingFit.size,900,t.ink);rowY+=headingFit.size*1.04;}ctx.fillStyle=t.accent;ctx.fillRect(414,rowY+8,252,8);}
  y=titleEnd;
  if(y>382)return {ok:false,reason:'主标题过长，无法在大字号下完整显示'};
  y+=33;
  if(subtitleFit){const subtitleTop=y;{let rowY=subtitleTop;for(const row of subtitleFit.rows){centered(ctx,row,rowY,font,subtitleFit.size,700,t.ink);rowY+=subtitleFit.size*1.16;}}y+=subtitleFit.rows.length*subtitleFit.size*1.16;}
  if(y>458)return {ok:false,reason:'副标题过长，无法在大字号下完整显示'};
  if(data.host){panel(ctx,164,974,752,66,t.ink,32);centered(ctx,data.host,987,font,hostFit.size,800,t.bg);}
  for(let i=0;i<cards.length;i++){
   const x=72+i*(cardW+20),item=cardFits[i];
   {panel(ctx,x,cardTop,cardW,1244-cardTop,t.card,16);ctx.font=`800 ${item.size}px ${font}`;ctx.fillStyle=t.ink;let cy=cardTop+4;for(const row of item.rows){ctx.fillText(row,x+(cardW-ctx.measureText(row).width)/2,cy);cy+=item.size*1.18;}}
  }
  ctx.fillStyle=t.bg;ctx.fillRect(0,1244,1080,196);
  panel(ctx,40,1280,1000,126,t.cta,62);
  const cta=data.action.replace(/^行动[：:]/,'')||(qr?'扫码了解详情':'详情见发布正文');
  const ctaFit=fit(ctx,cta,qr?690:890,1,48,32,font,900);
  if(!ctaFit)return {ok:false,reason:'底部行动文案过长，请精简为一句短语'};
  {ctx.font=`900 ${ctaFit.size}px ${font}`;ctx.fillStyle=t.ctaInk;ctx.fillText(cta,96,1315);}
  if(qr){const box=160,x=820,z=1260;ctx.fillStyle='#ffffff';ctx.fillRect(x-12,z-12,box+24,box+24);const scale=Math.min(box/qr.width,box/qr.height);ctx.drawImage(qr,x+(box-qr.width*scale)/2,z+(box-qr.height*scale)/2,qr.width*scale,qr.height*scale);}
  return {ok:true};
 }
 function render(ctx,options){const font=fonts[options.font]||fonts.system;return options.layout==='brand'&&options.visualMode==='campaign'&&options.visual?campaign(ctx,{...options,font}):options.layout==='brand'?brand(ctx,{...options,font}):photo(ctx,{...options,font});}
 root.xhsPosterRenderer={render,lines,fonts};
})(typeof window==='undefined'?globalThis:window);
