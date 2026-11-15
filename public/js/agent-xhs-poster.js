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
 function legacyInvitation(ctx,{heading,body,visual,font,palette,style}){
  const colors=root.xhsVisualStyle?.palettes[palette]?.colors || root.xhsVisualStyle?.styles[style]?.palette || ['#fff','#19382b','#568263'];
  const title=fit(ctx,heading,900,2,94,56,font,800);
  const details=fit(ctx,body,880,6,44,30,font,500);
  if(!title||!details)return {ok:false,reason:'请缩短邀请函标题或信息点'};
  ctx.fillStyle='#fff';ctx.fillRect(0,0,1080,1440);
  ctx.strokeStyle=colors[2];ctx.lineWidth=4;ctx.strokeRect(32,32,1016,1376);
  ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#202522';
  ctx.font='800 '+title.size+'px '+font;
  title.rows.forEach((row,i)=>ctx.fillText(row,540,170+(i-(title.rows.length-1)/2)*title.size*1.2));
  if(visual){const scale=Math.min(920/visual.width,720/visual.height);
   ctx.drawImage(visual,(1080-visual.width*scale)/2,665-visual.height*scale/2,visual.width*scale,visual.height*scale);}
  ctx.font='500 '+details.size+'px '+font;
  details.rows.forEach((row,i)=>ctx.fillText(row,540,1210+(i-(details.rows.length-1)/2)*details.size*1.3));
  ctx.restore();return {ok:true};
 }
 function invitation(ctx,options){
  const {heading,body,visual,visualMode,font,style,palette,logo,qr}=options;
  if(visual && visualMode==='invitation-card'){
   ctx.drawImage(visual,0,0,1080,1440);
   if(logo){const scale=Math.min(132/logo.width,96/logo.height);ctx.drawImage(logo,48,44,logo.width*scale,logo.height*scale);}
   if(qr){const scale=Math.min(144/qr.width,144/qr.height);ctx.fillStyle='#fff';ctx.fillRect(868,1228,164,164);ctx.drawImage(qr,950-qr.width*scale/2,1310-qr.height*scale/2,qr.width*scale,qr.height*scale);}
   return {ok:true};
  }
  if(visual && visualMode!=='invitation-full')return legacyInvitation(ctx,options);
  const colors=root.xhsVisualStyle?.palettes?.[palette]?.colors||root.xhsVisualStyle?.styles?.[style]?.palette||['#fffdf6','#19382b'];
  const theme={bg:colors[0],ink:colors[1]};
  const title=fit(ctx,heading,logo?690:870,2,108,54,font,800);
  const info=String(body||'').split(/\r?\n/).map(row=>row.trim()).filter(Boolean);
  const detailWidth=qr?650:860;
  const subtitle=fit(ctx,info.shift()||'',detailWidth,2,46,30,font,700);
  const details=fit(ctx,info.join('\n'),detailWidth,6,36,26,font,500);
  if(!title||!subtitle||!details)return {ok:false,reason:'请缩短邀请函标题或信息点'};
  const infoHeight=subtitle.rows.length*subtitle.size*1.22+(info.length?20+details.rows.length*details.size*1.3:0);
  if(infoHeight>320)return {ok:false,reason:'邀请函信息放不下，请精简信息点'};
  ctx.save();ctx.fillStyle=theme.bg;ctx.fillRect(0,0,1080,1440);
  if(visual){
   const scale=Math.max(1080/visual.width,1440/visual.height);
   ctx.drawImage(visual,(1080-visual.width*scale)/2,(1440-visual.height*scale)/2,visual.width*scale,visual.height*scale);
  }
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=theme.ink;
  function drawRows(block,x,y,weight,spacing){
   ctx.font=weight+' '+block.size+'px '+font;
   for(const row of block.rows){ctx.fillText(row,x,y+block.size*spacing/2);y+=block.size*spacing;}
   return y;
  }
  drawRows(title,logo?605:540,168-title.rows.length*title.size*.54,800,1.08);
  const center=qr?435:540;
  const end=drawRows(subtitle,center,1230-infoHeight/2,700,1.22);
  if(info.length)drawRows(details,center,end+20,500,1.3);
  if(logo){const scale=Math.min(140/logo.width,100/logo.height);ctx.drawImage(logo,68,112,logo.width*scale,logo.height*scale);}
  if(qr){const scale=Math.min(156/qr.width,156/qr.height);ctx.fillStyle='#fff';ctx.fillRect(804,1144,176,176);ctx.drawImage(qr,892-qr.width*scale/2,1232-qr.height*scale/2,qr.width*scale,qr.height*scale);}
  ctx.restore();return {ok:true};
 }
 function render(ctx,options){const font=fonts[options.font]||fonts.system;if(options.layout==='invitation')return invitation(ctx,{...options,font});return photo(ctx,{...options,font});}
 const assetPositions={default:'默认位置','top-left':'左上','top-center':'上方居中','top-right':'右上','middle-left':'左侧居中','middle-center':'画面中心','middle-right':'右侧居中','bottom-left':'左下','bottom-center':'下方居中','bottom-right':'右下'};
 function renderWithAssets(ctx,options){
  const custom=['logo','qr'].filter(kind=>options[kind]&&options.assetPositions?.[kind]&&options.assetPositions[kind]!=='default'&&assetPositions[options.assetPositions[kind]]);
  const content={...options};
  for(const kind of custom)content[kind]=null;
  const result=render(ctx,content);
  if(!result.ok)return result;
  for(const kind of custom){
   const picture=options[kind],qr=kind==='qr',padding=qr?12:0;
   const scale=Math.min((qr?180:170)/picture.width,(qr?180:120)/picture.height);
   const w=picture.width*scale,h=picture.height*scale;
   const [vertical,horizontal]=options.assetPositions[kind].split('-');
   const x={left:48+padding,center:(1080-w)/2,right:1032-w-padding}[horizontal];
   const y={top:48+padding,middle:(1440-h)/2,bottom:1392-h-padding}[vertical];
   ctx.save();
   if(qr){ctx.fillStyle='#fff';ctx.fillRect(x-padding,y-padding,w+padding*2,h+padding*2);}
   ctx.drawImage(picture,x,y,w,h);
   ctx.restore();
  }
  return result;
 }
 root.xhsPosterRenderer={render:renderWithAssets,lines,fonts,assetPositions};
})(typeof window==='undefined'?globalThis:window);
