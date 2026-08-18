(function (global) {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function rounded(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  }
  function fontFamily(plan, role='body') {
    const t = plan.typography || {};
    const name = role === 'title' ? t.titleFamily : t.bodyFamily;
    return `"${name || 'Noto Sans SC'}",${t.fallback || 'Microsoft YaHei,sans-serif'}`;
  }
  function wrap(ctx, text, width) {
    const lines = []; let line = '';
    for (const char of String(text || '')) { const next = line + char; if (line && ctx.measureText(next).width > width) { lines.push(line); line = char; } else line = next; }
    if (line) lines.push(line);
    if (lines.length > 1 && Array.from(lines.at(-1)).length === 1 && Array.from(lines.at(-2)).length > 2) {
      const previous=Array.from(lines.at(-2)),orphan=lines.at(-1);lines[lines.length-2]=previous.slice(0,-1).join('');lines[lines.length-1]=previous.at(-1)+orphan;
    }
    return lines;
  }
  function fit(ctx, text, width, maxHeight, maxSize, minSize, weight, font, maxLines) {
    for (let size = maxSize; size >= minSize; size -= 2) {
      ctx.font = `${weight} ${size}px ${font}`; const lines = wrap(ctx, text, width);
      if (lines.length <= maxLines && lines.length * size * 1.15 <= maxHeight) return { size, lines };
    }
    ctx.font = `${weight} ${minSize}px ${font}`; const all = wrap(ctx, text, width), lines = all.slice(0, maxLines);
    if (all.length > maxLines && lines.length) lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)}…`;
    return { size: minSize, lines };
  }
  function drawLines(ctx, fitted, x, y, align, strokeStyle, strokeWidth=0) {
    ctx.textAlign = align; fitted.lines.forEach((line, i) => {const lineY=y+i*fitted.size*1.15;if(strokeStyle&&strokeWidth){ctx.strokeStyle=strokeStyle;ctx.lineWidth=strokeWidth;ctx.lineJoin='round';ctx.strokeText(line,x,lineY);}ctx.fillText(line,x,lineY);});
    return y + fitted.lines.length * fitted.size * 1.15;
  }
  function parseDetail(value) {
    const parts = String(value).split(/[：:]/); return parts.length > 1 ? { label: parts.shift().trim(), value: parts.join('：').trim() } : { label: '信息', value: String(value) };
  }
  function drawAsset(ctx, image, x, y, maxW, maxH, white) {
    if (!image) return; const scale = Math.min(maxW / image.width, maxH / image.height), w = image.width * scale, h = image.height * scale;
    if (white) { ctx.fillStyle = '#fff'; rounded(ctx, x - 10, y - 10, w + 20, h + 20, 12); ctx.fill(); }
    ctx.drawImage(image, x, y, w, h);
  }
  function framePath(ctx, x, y, w, h, shape) {
    ctx.beginPath();
    if (shape === 'cut' || shape === 'cut-panel') { const c = Math.min(w,h)*.16; ctx.moveTo(x+c,y);ctx.lineTo(x+w-c*.3,y);ctx.lineTo(x+w,y+c*.3);ctx.lineTo(x+w,y+h-c);ctx.lineTo(x+w-c,y+h);ctx.lineTo(x+c*.3,y+h);ctx.lineTo(x,y+h-c*.3);ctx.lineTo(x,y+c);ctx.closePath(); }
    else if (shape === 'notch' || shape === 'hud') { const c=Math.min(w,h)*.18;ctx.moveTo(x+c,y);ctx.lineTo(x+w-c,y);ctx.lineTo(x+w,y+c);ctx.lineTo(x+w,y+h-c*.55);ctx.lineTo(x+w-c*.55,y+h);ctx.lineTo(x+c*.55,y+h);ctx.lineTo(x,y+h-c*.55);ctx.lineTo(x,y+c);ctx.closePath(); }
    else if (shape === 'slash' || shape === 'angled') { const s=Math.min(w*.055,h*.34);ctx.moveTo(x+s,y);ctx.lineTo(x+w,y+h*.08);ctx.lineTo(x+w-s,y+h);ctx.lineTo(x,y+h*.9);ctx.closePath(); }
    else if (shape === 'tape') { const s=Math.min(w*.035,h*.22);ctx.moveTo(x+s,y+h*.06);ctx.lineTo(x+w-s,y);ctx.lineTo(x+w,y+h*.86);ctx.lineTo(x+s*.4,y+h);ctx.closePath(); }
    else if (shape === 'paper-torn') { const teeth=12,step=w/teeth;ctx.moveTo(x,y+h*.06);for(let i=0;i<=teeth;i++)ctx.lineTo(x+i*step,y+(i%2?h*.01:h*.07));ctx.lineTo(x+w,y+h*.93);for(let i=teeth;i>=0;i--)ctx.lineTo(x+i*step,y+h-(i%2?h*.01:h*.07));ctx.closePath(); }
    else if (shape === 'label-ribbon') { const t=h*.22;ctx.moveTo(x+t,y);ctx.lineTo(x+w-t,y);ctx.lineTo(x+w,y+h*.5);ctx.lineTo(x+w-t,y+h);ctx.lineTo(x+t,y+h);ctx.lineTo(x,y+h*.5);ctx.closePath(); }
    else if (shape === 'organic') { ctx.moveTo(x+h*.18,y);ctx.bezierCurveTo(x+w*.35,y-h*.04,x+w*.68,y+h*.04,x+w-h*.12,y);ctx.bezierCurveTo(x+w+h*.02,y+h*.25,x+w-h*.02,y+h*.72,x+w-h*.15,y+h);ctx.bezierCurveTo(x+w*.65,y+h*1.03,x+w*.3,y+h*.96,x+h*.13,y+h);ctx.bezierCurveTo(x-h*.02,y+h*.72,x+h*.02,y+h*.22,x+h*.18,y);ctx.closePath(); }
    else if (shape === 'speech-bubble') { const r=h*.3,tail=h*.22;ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);ctx.lineTo(x+w*.32,y+h);ctx.lineTo(x+w*.22,y+h+tail);ctx.lineTo(x+w*.2,y+h);ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath(); }
    else if (shape === 'comic-panel') { const c=Math.min(w,h)*.1;ctx.moveTo(x+c,y);ctx.lineTo(x+w-c*.4,y+h*.03);ctx.lineTo(x+w,y+h*.16);ctx.lineTo(x+w-c*.2,y+h-c*.25);ctx.lineTo(x+w-c,y+h);ctx.lineTo(x+c*.4,y+h-c*.08);ctx.lineTo(x,y+h-c);ctx.lineTo(x+c*.15,y+c*.25);ctx.closePath(); }
    else rounded(ctx,x,y,w,h,shape==='pill'?h/2:18);
  }
  function colorRgb(value) {
    const text=String(value||'').trim(),hex=text.match(/^#([\da-f]{3}|[\da-f]{6})$/i);
    if(hex){const raw=hex[1].length===3?hex[1].split('').map(c=>c+c).join(''):hex[1];return [parseInt(raw.slice(0,2),16),parseInt(raw.slice(2,4),16),parseInt(raw.slice(4,6),16)];}
    const rgb=text.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);return rgb?[Number(rgb[1]),Number(rgb[2]),Number(rgb[3])]:null;
  }
  function luminance(value){const rgb=colorRgb(value);if(!rgb)return null;const c=rgb.map(v=>{const n=Math.max(0,Math.min(255,v))/255;return n<=.03928?n/12.92:Math.pow((n+.055)/1.055,2.4);});return .2126*c[0]+.7152*c[1]+.0722*c[2];}
  function contrast(a,b){const la=luminance(a),lb=luminance(b);return la==null||lb==null?10:(Math.max(la,lb)+.05)/(Math.min(la,lb)+.05);}
  function isLight(value){const l=luminance(value);return l!=null&&l>.48;}
  function paintFrame(ctx, frame, x, y, w, h) {
    const fill=frame.fill||'rgba(8,15,25,.9)',stroke=frame.stroke;
    framePath(ctx,x,y,w,h,frame.shape);ctx.fillStyle=fill;ctx.fill();
    if(stroke){
      if(contrast(fill,stroke)<1.8){framePath(ctx,x,y,w,h,frame.shape);ctx.strokeStyle=isLight(fill)?'#111827':'#F8FAFC';ctx.lineWidth=Math.max(5,w*.006);ctx.stroke();}
      framePath(ctx,x,y,w,h,frame.shape);ctx.strokeStyle=stroke;ctx.lineWidth=Math.max(2,w*.0025);ctx.stroke();
    }
  }
  function drawTitle(ctx, plan, titleFont, bodyFont, width, topH, pad, logo) {
    const text = plan.design?.textColor || '#fff', accent = plan.design?.accentColor || '#4CC9F0', tp = plan.typography || {}, align = plan.style === '编辑杂志' ? 'left' : 'center';
    const logoReserve = logo && align === 'left' ? width*.22 : 0, x = align === 'left' ? pad+logoReserve : width/2, maxW = width-pad*2-logoReserve, startY = pad + topH*.08 + (logo && align === 'center' ? width*.08 : 0);
    ctx.textBaseline='top'; ctx.fillStyle=text; ctx.shadowColor = plan.style === '科技未来' ? accent : plan.style === '大字视觉' ? '#111' : 'rgba(0,0,0,.5)'; ctx.shadowBlur=plan.style==='科技未来'?18:plan.style==='大字视觉'?0:12;ctx.shadowOffsetX=plan.style==='大字视觉'?12:0;ctx.shadowOffsetY=plan.style==='大字视觉'?12:0;
    const titleMax=plan.category==='产品分享'?width*.075:width*.09;
    const title=fit(ctx,plan.title,maxW,topH*.52,titleMax,width*.042,tp.title?.weight||900,titleFont,3);ctx.font=`${tp.title?.weight||900} ${title.size}px ${titleFont}`;
    const titleOutline=isLight(text)?'rgba(0,0,0,.82)':'rgba(255,255,255,.9)';
    let y=drawLines(ctx,title,x,startY,align,titleOutline,Math.max(3,title.size*.055));ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetX=0;ctx.shadowOffsetY=0;
    if(plan.subtitle){const sub=fit(ctx,plan.subtitle,maxW*.88,topH*.2,width*.031,width*.018,tp.subtitle?.weight||700,bodyFont,2), frame=plan.frames?.subtitle||{}, blockW=Math.min(maxW,Math.max(width*.36,Math.max(...sub.lines.map(v=>ctx.measureText(v).width))+width*.08)),blockH=sub.lines.length*sub.size*1.2+width*.035,bx=align==='left'?x:x-blockW/2,by=y+width*.012;paintFrame(ctx,frame,bx,by,blockW,blockH);ctx.fillStyle=frame.text||(frame.shape==='tape'||frame.shape==='slash'?'#171717':'#fff');drawLines(ctx,sub,align==='left'?bx+width*.03:x,by+width*.016,align);}
  }
  function drawProductVisual(ctx, plan, width, height, font, product) {
    if (plan.category !== '产品分享' || !product) return;
    const frame=plan.frames?.badge||{},cx=width*.5,cy=height*.535,maxW=plan.style==='科技风'?width*.6:width*.62,maxH=height*.49;
    const scale=Math.min(maxW/product.width,maxH/product.height),w=product.width*scale,h=product.height*scale;
    ctx.save();ctx.shadowColor=plan.style==='科技风'?'rgba(0,200,255,.35)':'rgba(0,0,0,.30)';ctx.shadowBlur=width*(plan.style==='科技风'?.04:.025);ctx.shadowOffsetY=width*.014;ctx.drawImage(product,cx-w/2,cy-h*.48,w,h);ctx.restore();
    const points=(plan.sellingPoints||[]).slice(0,4),badgeW=width*(plan.style==='自然风'?.23:.205),badgeH=Math.max(width*.07,height*.058),positions=plan.style==='自然风'?[[.04,.37],[.73,.37],[.04,.64],[.73,.64]]:[[.055,.37],[.74,.37],[.055,.64],[.74,.64]];
    points.forEach((point,i)=>{const [px,py]=positions[i],x=width*px,y=height*py;ctx.save();if(frame.shape==='tech-tag')framePath(ctx,x,y,badgeW,badgeH,'notch');else if(frame.shape==='leaf-label')framePath(ctx,x,y,badgeW,badgeH,'label-ribbon');else rounded(ctx,x,y,badgeW,badgeH,badgeH/2);ctx.fillStyle=frame.fill||'rgba(255,255,255,.18)';ctx.fill();ctx.strokeStyle=frame.stroke||'rgba(255,255,255,.78)';ctx.lineWidth=Math.max(2,width*.002);ctx.stroke();if(plan.style==='自然风'){ctx.beginPath();ctx.arc(x+badgeH*.25,y+badgeH*.5,width*.0045,0,Math.PI*2);ctx.fillStyle=frame.stroke;ctx.fill();ctx.fillRect(x+badgeH*.36,y+badgeH*.485,badgeH*.2,Math.max(2,width*.002));}ctx.fillStyle=frame.text||'#fff';ctx.textBaseline='top';const textX=plan.style==='自然风'?x+badgeH*.65:x+badgeW*.08,textW=plan.style==='自然风'?badgeW-badgeH*.76:badgeW*.84,fitted=fit(ctx,point,textW,badgeH*.7,width*(plan.style==='自然风'?.021:.024),width*.014,700,font,2);ctx.font=`700 ${fitted.size}px ${font}`;drawLines(ctx,fitted,plan.style==='自然风'?textX:x+badgeW/2,y+(badgeH-fitted.lines.length*fitted.size*1.15)/2,plan.style==='自然风'?'left':'center');ctx.restore();});
  }
  function drawInfoPanel(ctx, plan, width, height, font, assets) {
    const pad=width*.065, y=height*.77, h=height-y-pad*.55, qrSize=assets.qr?Math.min(width*.18,h*.64):0, qrSpace=assets.qr?qrSize+width*.07:0, x=pad, w=width-pad*2, frame=plan.frames?.details||{}, details=(plan.details||[]).slice(0,5).map(parseDetail), accent=plan.category==='产品分享'?(plan.style==='插画风'?plan.frames?.palette?.primary:plan.frames?.palette?.secondary):(plan.design?.accentColor||'#4CC9F0'), text=plan.category==='产品分享'?(plan.design?.textColor||'#fff'):(frame.shape==='paper'||frame.shape==='paper-torn')?'#211E1A':'#fff';
    paintFrame(ctx,frame,x,y,w,h);const contentW=w-qrSpace,rowH=(h-width*.055)/Math.max(details.length,1),left=x+width*.035;
    details.forEach((item,i)=>{const cy=y+width*.028+i*rowH;if(i){ctx.strokeStyle=frame.divider||'rgba(255,255,255,.16)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(left,cy);ctx.lineTo(x+contentW-width*.02,cy);ctx.stroke();}ctx.textBaseline='top';ctx.textAlign='left';ctx.fillStyle=accent;ctx.font=`${plan.typography?.detail?.weight||600} ${Math.round(width*.022)}px ${font}`;const labelW=Math.min(contentW*.27,ctx.measureText(item.label).width+width*.025),labelY=cy+rowH*.22;if(contrast(accent,frame.fill||'rgba(8,15,25,.9)')<3){ctx.strokeStyle=isLight(frame.fill||'')?'#111827':'#F8FAFC';ctx.lineWidth=Math.max(2,width*.003);ctx.strokeText(item.label,left,labelY);}ctx.fillText(item.label,left,labelY);ctx.fillStyle=text;const f=fit(ctx,item.value,contentW-labelW-width*.08,rowH*.56,width*.023,width*.014,500,font,2);drawLines(ctx,f,left+labelW+width*.02,cy+rowH*.2,'left');});
    if(assets.qr){const qx=x+w-qrSize-width*.035,qy=y+(h-qrSize)/2-width*.012;drawAsset(ctx,assets.qr,qx,qy,qrSize,qrSize,true);ctx.fillStyle=text;ctx.font=`700 ${Math.round(width*.019)}px ${font}`;ctx.textAlign='center';ctx.fillText(plan.category==='产品分享'?'扫码了解':'扫码查看',qx+qrSize/2,qy+qrSize+width*.018);}
  }
  function render(ctx, plan, width, height, assets={}) {
    const titleFont=fontFamily(plan,'title'),bodyFont=fontFamily(plan,'body'),pad=width*.065,topH=height*.29;
    drawProductVisual(ctx,plan,width,height,bodyFont,assets.product);drawAsset(ctx,assets.logo,pad,pad,width*.18,width*.075,plan.category!=='产品分享');drawTitle(ctx,plan,titleFont,bodyFont,width,topH,pad,assets.logo);drawInfoPanel(ctx,plan,width,height,bodyFont,assets);
  }
  function buildHtml(plan, options={}) {
    const bg=options.background||'',logo=options.logo||'',qr=options.qr||'',ratio=options.ratio||'3:4',dims=ratio==='1:1'?[1200,1200]:ratio==='9:16'?[1080,1920]:[1200,1600],details=(plan.details||[]).slice(0,5).map(parseDetail),frame=plan.frames?.details||{},subFrame=plan.frames?.subtitle||{},font=plan.typography?.bodyFamily||'Noto Sans SC',titleFont=plan.typography?.titleFamily||font,accent=plan.design?.accentColor||'#4CC9F0',frameFill=frame.fill||'rgba(8,15,25,.94)',frameStroke=frame.stroke||'transparent',outer=contrast(frameFill,frameStroke)<1.8?(isLight(frameFill)?'#111827':'#F8FAFC'):'transparent',labelOutline=contrast(accent,frameFill)<3?(isLight(frameFill)?'#111827':'#F8FAFC'):'transparent';
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(plan.title)}</title><style>@font-face{font-family:PosterHei;src:url('./assets/fonts/poster-hei.ttf')}@font-face{font-family:PosterKai;src:url('./assets/fonts/poster-kai.ttf')}*{box-sizing:border-box}body{margin:0;background:#222;display:grid;place-items:center;min-height:100vh}.poster{position:relative;width:min(100vw,${dims[0]}px);aspect-ratio:${dims[0]}/${dims[1]};overflow:hidden;background:url('${bg}') center/cover no-repeat;color:${esc(plan.design?.textColor||'#fff')};font-family:${font},'Microsoft YaHei',sans-serif}.top{position:absolute;inset:0 0 70% 0;padding:5.5%;text-align:${plan.style==='编辑杂志'?'left':'center'}}.logo{position:absolute;left:5.5%;top:4%;max-width:18%;max-height:7%;padding:.7%;background:#fff;border-radius:10px}.title{font-size:clamp(32px,7vw,108px);font-weight:${plan.typography?.title?.weight||900};line-height:1.06;text-shadow:0 3px 16px rgba(0,0,0,.55)}.subtitle{display:inline-block;margin-top:2%;padding:1.2% 3%;background:${subFrame.fill||'rgba(8,15,25,.9)'};border:2px solid ${subFrame.stroke||'transparent'};clip-path:${['cut','notch','slash','tape'].includes(subFrame.shape)?'polygon(4% 0,100% 5%,96% 100%,0 92%)':'none'};border-radius:${['blob','bubble'].includes(subFrame.shape)?'999px':'10px'};font-size:clamp(16px,2.4vw,38px);font-weight:700}.visual{position:absolute;left:12%;right:12%;top:38%;text-align:center;font-size:clamp(42px,8vw,120px);font-weight:900;text-shadow:0 3px 20px #000}.info{position:absolute;left:5.5%;right:5.5%;bottom:3.5%;min-height:19%;padding:2.2% 3%;background:${frameFill};border:2px solid ${frameStroke};box-shadow:0 0 0 4px ${outer};border-radius:${['bubble','soft'].includes(frame.shape)?'28px':'12px'};display:grid;grid-template-columns:1fr ${qr?'20%':'0'};gap:3%}.rows{display:flex;flex-direction:column;justify-content:center}.row{display:grid;grid-template-columns:27% 1fr;gap:3%;padding:1.2% 0;border-bottom:1px solid ${frame.divider||'rgba(255,255,255,.16)'};font-size:clamp(14px,1.8vw,29px)}.row:last-child{border:0}.label{font-weight:800;color:${esc(accent)};-webkit-text-stroke:1px ${labelOutline};paint-order:stroke fill}.qr{align-self:center;text-align:center;font-weight:700}.qr img{width:100%;background:#fff;padding:6%;border-radius:8px}</style></head><body><main class="poster" contenteditable="true">${logo?`<img class="logo" src="${logo}">`:''}<section class="top"><div class="title">${esc(plan.title)}</div>${plan.subtitle?`<div class="subtitle">${esc(plan.subtitle)}</div>`:''}</section>${plan.useTextVisual&&plan.visualKeyword?`<div class="visual">${esc(plan.visualKeyword)}</div>`:''}<section class="info"><div class="rows">${details.map(d=>`<div class="row"><span class="label">${esc(d.label)}</span><span>${esc(d.value)}</span></div>`).join('')}</div>${qr?`<div class="qr"><img src="${qr}"><div>扫码查看</div></div>`:''}</section></main></body></html>`;
  }
  global.PosterRenderer={render,buildHtml};
})(window);
