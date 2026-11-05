(function (global) {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function rounded(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  }
  const fonts={"sans":{"label":"思源黑体","family":"Noto Sans SC","files":["noto-sans-sc/400.css","noto-sans-sc/700.css","noto-sans-sc/900.css"]},"serif":{"label":"思源宋体","family":"Noto Serif SC","files":["noto-serif-sc/400.css","noto-serif-sc/700.css","noto-serif-sc/900.css"]},"alibaba":{"label":"阿里巴巴普惠体","family":"Alibaba PuHuiTi","files":["alibaba/400.css"]},"smiley":{"label":"得意黑","family":"Smiley Sans","files":["smiley/400.css"],"weight":400},"youshe":{"label":"优设标题黑","family":"YouSheBiaoTiHei","files":["youshe/400.css"],"weight":400},"zcoolhei":{"label":"站酷酷黑","family":"ZCOOL Hei","files":["zcool-hei/400.css"],"weight":400},"kuaile":{"label":"站酷快乐体","family":"ZCOOL KuaiLe","files":["zcool-kuaile/400.css"],"weight":400},"wenkai":{"label":"霞鹜文楷","family":"LXGW WenKai","files":["lxgw-wenkai/500.css","lxgw-wenkai/700.css"]},"mashan":{"label":"马善政毛笔体","family":"Ma Shan Zheng","files":["ma-shan-zheng/400.css"],"weight":400},"huangyou":{"label":"站酷庆科黄油体","family":"ZCOOL QingKe HuangYou","files":["zcool-qingke-huangyou/400.css"],"weight":400}};
  function configure(plan,choices={}){
    const fontChoices={...(plan.fontChoices||{}),title:choices.title??plan.fontChoices?.title??'',body:choices.body??plan.fontChoices?.body??''},base=plan.baseTypography||plan.typography||{};
    const typography={...base,title:{...base.title},subtitle:{...base.subtitle},detail:{...base.detail}};
    for(const [role,key] of [['title','titleFamily'],['body','bodyFamily']]){
      const selected=fonts[fontChoices[role]];if(!selected)continue;typography[key]=selected.family;
      if(role==='title'&&selected.weight)typography.title.weight=selected.weight;
      if(role==='body'&&selected.weight){typography.subtitle.weight=selected.weight;typography.detail.weight=selected.weight;}
    }
    return {...plan,baseTypography:base,typography,fontChoices,componentStyle:['editorial','ticket','brand'].includes(choices.componentStyle||plan.componentStyle)?(choices.componentStyle||plan.componentStyle):'editorial'};
  }
  const iconPaths={calendar:'M4 6H20V21H4Z M4 10H20 M8 3V8 M16 3V8 M8 14H11 M14 14H17 M8 17H11',pin:'M19 10C19 15 12 22 12 22S5 15 5 10A7 7 0 1 1 19 10Z M14 10A2 2 0 1 1 10 10A2 2 0 1 1 14 10Z',tag:'M3 4H13L22 13L13 22L3 12Z M9 9A1 1 0 1 1 7 9A1 1 0 1 1 9 9Z',info:'M5 5H19V19H5Z M8 9H16 M8 13H16'};
  function fontFamily(plan, role='body') {
    const t = plan.typography || {};
    const name = role === 'title' ? t.titleFamily : t.bodyFamily;
    return `"${name || 'Noto Sans SC'}",${t.fallback || 'Microsoft YaHei,sans-serif'}`;
  }
  function wrap(ctx, value, width) {
    const output=[];
    for(const paragraph of String(value||'').split(/\r?\n/)){
      let line='';
      for(const token of paragraph.match(/[A-Za-z0-9]+(?:[.:/@_-][A-Za-z0-9]+)*|[^A-Za-z0-9]/gu)||[]){
        if(ctx.measureText(token).width>width)throw new Error('存在超长单词或数字，请手动换行或精简');
        if(line&&ctx.measureText(line+token).width>width){output.push(line.trimEnd());line=token.trimStart();}else line+=token;
      }
      output.push(line);
    }
    return output;
  }
  function fit(ctx,text,width,maxHeight,maxSize,minSize,weight,font,maxLines,tracking=0){
    for(let size=maxSize;size>=minSize;size-=1){
      ctx.font=weight+' '+size+'px '+font;ctx.letterSpacing=(tracking*size)+'px';
      let lines;try{lines=wrap(ctx,text,width);}catch{continue;}
      if(lines.length<=maxLines&&lines.length*size*1.25<=maxHeight)return {size,lines,font:ctx.font,tracking:tracking*size,lineHeight:size*1.25};
    }
    throw new Error('文字超出版面，请精简内容或手动调整换行；时间、地址等信息不会被截断');
  }
  function drawLines(ctx,fitted,x,y,align,strokeStyle,strokeWidth=0){
    ctx.font=fitted.font;ctx.letterSpacing=fitted.tracking+'px';ctx.textAlign=align;ctx.textBaseline='top';
    fitted.lines.forEach((line,i)=>{if(strokeStyle&&strokeWidth){ctx.strokeStyle=strokeStyle;ctx.lineWidth=strokeWidth;ctx.lineJoin='round';ctx.strokeText(line,x,y+i*fitted.lineHeight);}ctx.fillText(line,x,y+i*fitted.lineHeight);});
    return y+fitted.lines.length*fitted.lineHeight;
  }
  function parseDetail(value) {
    const raw=String(value),match=raw.match(/^([^：:\d]{1,12})[：:]/);return match?{label:match[1].trim(),value:raw.slice(match[0].length).trim()}:{label:'信息',value:raw};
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
      framePath(ctx,x,y,w,h,frame.shape);ctx.strokeStyle=stroke;ctx.lineWidth=Math.max(1,w*.001);ctx.stroke();
    }
  }
  // A measured component tree is shared by Canvas and editable HTML export.
  function themeFor(plan){
    const frames=plan.frames||{},light=isLight(frames.details?.fill||'#111827');
    const surface=light?'#faf7f0':'#14202b',ink=light?'#252820':'#f8fafc';
    const readable=(color,bg,fallback)=>contrast(color,bg)>=4.5?color:fallback;
    return {surface:frames.details?.fill||surface,ink:readable(frames.details?.text||ink,frames.details?.fill||surface,ink),
      label:readable(frames.palette?.primary||plan.design?.accentColor||ink,frames.details?.fill||surface,ink),
      title:plan.design?.textColor||'#fff',effect:frames.title?.effect||(['大字视觉','动漫风格'].includes(plan.style)?'outline':['科技未来','科技风'].includes(plan.style)?'glow':'plain'),
      align:frames.title?.align||(plan.style==='编辑杂志'?'left':'center')};
  }
  function measure(ctx,plan,width,height,assets={}){
    plan=configure(plan);
    ctx.save();
    try{
      if(!String(plan.title||'').trim())throw new Error('请填写海报标题');
      if((plan.details||[]).length>5||(plan.sellingPoints||[]).length>4)throw new Error('最多显示5条事实信息和4条产品卖点');
      const u=width/1200,pad=72*u,gap=24*u,inner=width-pad*2,nodes=[],tp=plan.typography||{},theme=themeFor(plan),product=plan.category==='产品分享';
      const box=(role,x,y,w,h,fill,shape='soft',stroke)=>{const item={type:'box',role,x,y,w,h,fill,shape,stroke};nodes.push(item);return item;};
      const image=(role,asset,x,y,w,h)=>{const item={type:'image',role,asset,x,y,w,h};nodes.push(item);return item;};
      const text=(role,value,x,y,w,maxH,max,min,weight,family,rows,color,align='left',tracking=0)=>{
        let fitted;try{fitted=fit(ctx,value,w,maxH,max,min,weight,family,rows,tracking);}catch(e){throw new Error(({title:'主标题',subtitle:'副标题',value:'事实信息',label:'信息标签',badge:'产品卖点'}[role]||'文字')+'：'+e.message);}
        const item={type:'text',role,value,x,y,w,h:fitted.lines.length*fitted.lineHeight,fitted,color,align};nodes.push(item);return item;
      };
      const bodyFont=fontFamily(plan,'body'),titleFont=fontFamily(plan,'title'),variant=plan.componentStyle;
      const brandColor=plan.frames?.palette?.primary||plan.design?.accentColor||'#355940';
      const warmBrand=variant==='brand'&&plan.style==='温暖生活';
      const softApricot=warmBrand&&brandColor.toLowerCase()==='#e8834d';
      if(variant==='brand'){theme.surface=softApricot?'#E6CEB9':brandColor;theme.ink=contrast('#fff',theme.surface)>=4.5?'#fff':softApricot?'#392C25':'#202820';theme.label=softApricot?'#645044':theme.ink;}
      const border=isLight(theme.surface)?'#d5d9cd':'#647364';
      // Bottom panel: shared columns, content-driven row heights, independent QR module.
      const details=(plan.details||[]).map(parseDetail),compact=details.length>=4,inset=(compact?24:32)*u,qr=assets.qr,qrSize=qr?Math.min(192*u,inner*.22):0,qrW=qr?qrSize+32*u:0;
      const factsW=inner-inset*2-(qr?qrW+gap:0),labelSize=(compact?18:20)*u,valueSize=(compact?24:28)*u,iconSpace=40*u;
      ctx.font='600 '+labelSize+'px '+bodyFont;ctx.letterSpacing='0px';
      const labelW=details.length?Math.min(factsW*.32,Math.max(...details.map(d=>ctx.measureText(d.label).width))):0;
      // Give each short fact its measured width so a date can occupy more space than a location.
      const preferredWidths=warmBrand&&!qr&&details.length>1&&details.length<=3?details.map(detail=>{
        ctx.font='400 '+labelSize+'px '+bodyFont;ctx.letterSpacing='0px';
        const label=ctx.measureText(detail.label).width;
        ctx.font=(tp.detail?.weight||400)+' '+valueSize+'px '+bodyFont;
        ctx.letterSpacing=((tp.detail?.tracking||0)*valueSize)+'px';
        return Math.ceil(Math.max(label,ctx.measureText(detail.value).width))+iconSpace+2*u;
      }):[];
      const extraWidth=factsW-preferredWidths.reduce((sum,w)=>sum+w,0)-gap*(details.length-1);
      const strip=preferredWidths.length>0&&extraWidth>=0&&!details.some(d=>/[\r\n]/.test(d.value));
      const columns=strip?details.length:variant==='ticket'&&!qr&&details.length>=2?Math.min(3,details.length):1;
      const cellW=(factsW-gap*(columns-1))/columns;
      const inline=variant==='editorial'||(warmBrand&&!strip);
      const defaultValueW=inline?factsW-iconSpace-labelW-24*u:cellW-iconSpace;
      let cursor=0,stripX=0;const rowNodes=[];
      for(const [index,detail] of details.entries()){
        const valueW=strip?preferredWidths[index]+extraWidth/columns-iconSpace:defaultValueW;
        const offset=strip?stripX:(index%columns)*(cellW+gap);
        if(strip)stripX+=valueW+iconSpace+gap;
        const a=text('label',detail.label,0,cursor,inline?labelW:valueW,90*u,labelSize,labelSize,400,bodyFont,3,theme.label);
        const b=text('value',detail.value,0,cursor,valueW,120*u,valueSize,valueSize,tp.detail?.weight||400,bodyFont,3,theme.ink,'left',tp.detail?.tracking||0);
        const rowH=inline?Math.max(a.h,b.h):a.h+8*u+b.h;
        rowNodes.push({a,b,top:cursor,height:rowH,offset,detail,column:index%columns});
        if(index%columns===columns-1||index===details.length-1){
          const row=rowNodes.slice(index-index%columns,index+1),height=Math.max(...row.map(item=>item.height));
          cursor+=height+(compact?12:18)*u;
        }
      }
      const factsH=Math.max(0,cursor-(compact?12:18)*u),qrH=qr?qrSize+60*u:0,panelH=(details.length||qr)?Math.max(factsH,qrH)+inset*2:0,panelY=height-pad-panelH;
      if(panelH>height*.34)throw new Error('底部信息过多，请精简内容或使用更高的海报比例');
      if(panelH){
        const surface=box('info',pad,panelY,inner,panelH,theme.surface,'soft',variant==='brand'?null:border);
        surface.dash=null;nodes.splice(nodes.indexOf(surface),1);nodes.unshift(surface);
        if(variant==='editorial')box('info-accent',pad+inset,panelY-1*u,38*u,3*u,brandColor,'rect');
        const factsY=panelY+inset+(Math.max(factsH,qrH)-factsH)/2;
        rowNodes.forEach(({a,b,top,height,offset,detail,column},index)=>{
          const cellX=pad+inset+offset;
          a.x=cellX+iconSpace;a.y=factsY+top;
          b.x=inline?a.x+labelW+24*u:a.x;b.y=inline?a.y:a.y+a.h+8*u;
          if(inline&&index<rowNodes.length-1)box('fact-divider',cellX,a.y+height+9*u,factsW,1*u,border,'rect');
          if(columns>1&&column>0){
            const divider=box('fact-divider',cellX-gap/2,factsY+top,1*u,height,border,'rect');
            divider.type='line';divider.dash=strip?null:[4*u,5*u];
          }
          const kind=/时间|日期/.test(detail.label)?'calendar':/地点|地址|门店/.test(detail.label)?'pin':/费用|价格|售价/.test(detail.label)?'tag':'info';
          nodes.push({type:'icon',role:'fact-icon',kind,x:cellX,y:a.y+3*u,w:22*u,h:22*u,color:theme.label});
        });
        if(qr){const separator=box('qr-divider',width-pad-inset-qrSize-24*u,panelY+inset,1*u,panelH-inset*2,border,'rect');separator.type='line';separator.dash=variant==='ticket'?[8*u,6*u]:null;const x=width-pad-inset-qrSize,y=panelY+inset+(Math.max(factsH,qrH)-qrH)/2;
          box('qr-surface',x-12*u,y-12*u,qrSize+24*u,qrSize+24*u,'#fff','soft');image('qr','qr',x,y,qrSize,qrSize);
          text('qr-caption',plan.qrCaption||'扫码查看',x-12*u,y+qrSize+24*u,qrSize+24*u,32*u,22*u,22*u,500,bodyFont,1,theme.ink,'center');
        }
      }
      // Branding occupies its own row; headings always share the page content grid.
      let titleY=pad;
      if(assets.logo){const iw=assets.logo.width||assets.logo.naturalWidth,ih=assets.logo.height||assets.logo.naturalHeight,scale=Math.min(180*u/iw,68*u/ih),w=iw*scale,h=ih*scale;
        const x=theme.align==='center'?(width-w)/2:pad;
        if(plan.frames?.brand?.surface)box('brand-surface',x-10*u,pad-10*u,w+20*u,h+20*u,plan.frames.brand.surface,'soft');
        image('logo','logo',x,pad,w,h);titleY+=h+32*u;
      }
      const title=text('title',plan.title,pad,titleY,inner,height*.22,product?90*u:100*u,54*u,tp.title?.weight||900,titleFont,3,theme.title,theme.align,tp.title?.tracking||0);
      title.effect=theme.effect;
      let titleBottom=title.y+title.h;
      if(plan.subtitle){
        const simple=variant==='editorial',subFill=softApricot?'#CEA788':theme.surface,subInk=simple?theme.title:variant==='brand'?theme.ink:(isLight(subFill)?'#252820':'#fff');
        const sub=text('subtitle',plan.subtitle,pad+24*u,titleBottom+gap+16*u,inner-96*u,height*.1,34*u,28*u,tp.subtitle?.weight||600,bodyFont,2,subInk,theme.align,tp.subtitle?.tracking||0);
        ctx.font=sub.fitted.font;ctx.letterSpacing=sub.fitted.tracking+'px';const w=Math.min(inner,Math.max(...sub.fitted.lines.map(l=>ctx.measureText(l).width))+(simple?96:48)*u),x=theme.align==='center'?(width-w)/2:pad;
        sub.x=x+(simple?48:24)*u;sub.w=w-(simple?96:48)*u;
        const plate=box('subtitle-surface',x,sub.y-16*u,w,sub.h+32*u,simple?'transparent':subFill,'soft',variant==='ticket'?border:null);
        nodes.splice(nodes.indexOf(plate),1);nodes.splice(nodes.indexOf(sub),0,plate);
        if(simple){
          box('subtitle-accent',x,sub.y+sub.h/2,24*u,2*u,brandColor,'rect');
          box('subtitle-accent',x+w-24*u,sub.y+sub.h/2,24*u,2*u,brandColor,'rect');
        }
        titleBottom=plate.y+plate.h;
      }
      const visualTop=titleBottom+40*u,visualBottom=panelY-40*u;
      if(visualBottom-visualTop<height*.26)throw new Error('标题与信息占用空间过多，请精简文字或更换海报比例');
      // Local scrim provides contrast without forcing outlines on every style.
      const scrim={type:'scrim',role:'title-scrim',x:0,y:0,w:width,h:titleBottom+48*u,light:isLight(theme.title)};nodes.unshift(scrim);
      if(product){
        const visualH=visualBottom-visualTop,productW=inner*.48,productH=visualH*.94;
        if(assets.product)image('product','product',(width-productW)/2,visualTop+(visualH-productH)/2,productW,productH);
        const points=plan.sellingPoints||[],badgeW=inner*.23,badgeFill=plan.frames?.badge?.fill||theme.surface,badgeInk=contrast(plan.frames?.badge?.text||theme.ink,badgeFill)>=4.5?(plan.frames?.badge?.text||theme.ink):(isLight(badgeFill)?'#252820':'#fff');
        points.forEach((point,i)=>{const x=i%2?width-pad-badgeW:pad,y=visualTop+visualH*(i<2?.22:.65),label=text('badge',point,x+16*u,y+18*u,badgeW-32*u,96*u,26*u,24*u,600,bodyFont,3,badgeInk,'center');
          const plate=box('badge-surface',x,y,badgeW,label.h+36*u,badgeFill,plan.frames?.badge?.shape==='tech-tag'?'notch':'soft',plan.frames?.badge?.stroke);nodes.splice(nodes.indexOf(plate),1);nodes.splice(nodes.indexOf(label),0,plate);
          if(plate.y+plate.h>visualBottom)throw new Error('产品卖点过长，请精简后重新排版');
        });
      }
      return {version:2,width,height,nodes,regions:{titleBottom,visualTop,visualBottom,panelY,panelH,labelW}};
    }finally{ctx.restore();}
  }
  function drawLayout(ctx,layout,assets){
    ctx.save();try{ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetX=0;ctx.shadowOffsetY=0;
      for(const node of layout.nodes){ctx.save();try{
        if(node.type==='line'){ctx.beginPath();ctx.moveTo(node.x,node.y);ctx.lineTo(node.x,node.y+node.h);ctx.strokeStyle=node.fill;ctx.lineWidth=node.w;if(node.dash)ctx.setLineDash(node.dash);ctx.stroke();}
        else if(node.type==='icon'){const path=new Path2D(iconPaths[node.kind]);ctx.translate(node.x,node.y);ctx.scale(node.w/24,node.h/24);ctx.strokeStyle=node.color;ctx.lineWidth=1.5;ctx.stroke(path);}
        else if(node.type==='box'){if(node.dash)ctx.setLineDash(node.dash);if(node.shape==='rect'){ctx.fillStyle=node.fill;ctx.fillRect(node.x,node.y,node.w,node.h);}else paintFrame(ctx,{shape:node.shape,fill:node.fill,stroke:node.stroke},node.x,node.y,node.w,node.h);}
        else if(node.type==='scrim'){const g=ctx.createLinearGradient(0,0,0,node.h),rgb=node.light?'8,15,22':'255,252,245';g.addColorStop(0,'rgba('+rgb+',.72)');g.addColorStop(.68,'rgba('+rgb+',.44)');g.addColorStop(1,'rgba('+rgb+',0)');ctx.fillStyle=g;ctx.fillRect(0,0,node.w,node.h);}
        else if(node.type==='image'){const img=assets[node.asset];if(img){const scale=Math.min(node.w/img.width,node.h/img.height),w=img.width*scale,h=img.height*scale;ctx.drawImage(img,node.x+(node.w-w)/2,node.y+(node.h-h)/2,w,h);}}
        else if(node.type==='text'){ctx.fillStyle=node.color;if(node.effect==='glow'){ctx.shadowColor=node.color;ctx.shadowBlur=10;}
          drawLines(ctx,node.fitted,node.align==='center'?node.x+node.w/2:node.x,node.y,node.align,node.effect==='outline'?(isLight(node.color)?'#17202a':'#fff'):null,node.fitted.size*.025);
        }
      }finally{ctx.restore();}}
    }finally{ctx.restore();}
  }
  function render(ctx,plan,width,height,assets={}){const layout=measure(ctx,plan,width,height,assets);drawLayout(ctx,layout,assets);return {ok:true,layout};}
  function buildHtml(plan,options={}){
    const layout=options.layout;if(!layout||layout.version!==2)throw new Error('请重新生成或重新排版后导出 HTML');
    const position=n=>'left:'+n.x+'px;top:'+n.y+'px;width:'+n.w+'px;height:'+n.h+'px;';
    const pathFor=n=>{
      const commands=[],rec={beginPath(){commands.length=0;},moveTo(...v){commands.push('M'+v.join(' '));},lineTo(...v){commands.push('L'+v.join(' '));},quadraticCurveTo(...v){commands.push('Q'+v.join(' '));},bezierCurveTo(...v){commands.push('C'+v.join(' '));},closePath(){commands.push('Z');},roundRect(x,y,w,h,r){r=Math.min(r,w/2,h/2);this.moveTo(x+r,y);this.lineTo(x+w-r,y);this.quadraticCurveTo(x+w,y,x+w,y+r);this.lineTo(x+w,y+h-r);this.quadraticCurveTo(x+w,y+h,x+w-r,y+h);this.lineTo(x+r,y+h);this.quadraticCurveTo(x,y+h,x,y+h-r);this.lineTo(x,y+r);this.quadraticCurveTo(x,y,x+r,y);this.closePath();}};
      if(n.shape==='rect')return 'M0 0H'+n.w+'V'+n.h+'H0Z';framePath(rec,0,0,n.w,n.h,n.shape);return commands.join(' ');
    };
    const content=layout.nodes.map(n=>{
      if(n.type==='line')return '<svg style="position:absolute;overflow:visible;'+position(n)+'" viewBox="0 0 '+n.w+' '+n.h+'"><path d="M0 0V'+n.h+'" fill="none" stroke="'+esc(n.fill)+'" stroke-width="'+n.w+'" stroke-dasharray="'+(n.dash?n.dash.join(' '):'none')+'"/></svg>';
      if(n.type==='icon')return '<svg style="position:absolute;'+position(n)+'" viewBox="0 0 24 24"><path d="'+iconPaths[n.kind]+'" fill="none" stroke="'+esc(n.color)+'" stroke-width="1.5"/></svg>';
      if(n.type==='image')return options[n.asset]?'<img class="asset '+esc(n.role)+'" style="'+position(n)+'" src="'+esc(options[n.asset])+'" alt="'+esc(n.role)+'">':'';
      if(n.type==='box')return '<svg class="box" style="position:absolute;overflow:visible;'+position(n)+'" viewBox="0 0 '+n.w+' '+n.h+'"><path d="'+pathFor(n)+'" fill="'+esc(n.fill)+'" stroke="'+esc(n.stroke||'none')+'" stroke-dasharray="'+(n.dash?n.dash.join(' '):'none')+'" stroke-width="'+Math.max(1,n.w*.001)+'"/></svg>';
      if(n.type==='scrim')return '<div style="'+position(n)+'background:linear-gradient(to bottom,'+(n.light?'rgba(8,15,22,.72),rgba(8,15,22,.44) 68%,transparent':'rgba(255,252,245,.72),rgba(255,252,245,.44) 68%,transparent')+')"></div>';
      const f=n.fitted;return '<div class="copy '+esc(n.role)+'" contenteditable="true" style="'+position(n)+'font:'+esc(f.font)+';letter-spacing:'+f.tracking+'px;line-height:'+f.lineHeight+'px;text-align:'+n.align+';color:'+esc(n.color)+';'+(n.effect==='outline'?'-webkit-text-stroke:'+f.size*.025+'px '+(isLight(n.color)?'#17202a':'#fff')+';paint-order:stroke fill;':n.effect==='glow'?'text-shadow:0 0 10px currentColor;':'')+'">'+f.lines.map(esc).join('<br>')+'</div>';
    }).join('');
    const fontCss=(options.fontBaseUrl?['noto-sans-sc/400.css','noto-sans-sc/700.css','noto-sans-sc/900.css','noto-serif-sc/400.css','noto-serif-sc/700.css','noto-serif-sc/900.css','lxgw-wenkai/500.css','lxgw-wenkai/700.css','zcool-kuaile/400.css','zcool-qingke-huangyou/400.css','ma-shan-zheng/400.css','alibaba/400.css','smiley/400.css','youshe/400.css','zcool-hei/400.css'].map(p=>'@import url("'+options.fontBaseUrl+'/'+p+'");').join(''):'');
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+esc(plan.title)+'</title><style>'+fontCss+'*{box-sizing:border-box}body{margin:0;background:#202320;display:grid;justify-items:center}.poster{position:relative;width:'+layout.width+'px;height:'+layout.height+'px;overflow:hidden;background-size:cover;background-position:center}.poster>div,.asset{position:absolute}.asset{object-fit:contain}.copy{white-space:pre-wrap;overflow-wrap:normal}.copy:focus{outline:2px dashed #bb932d}.box{pointer-events:none}</style><main class="poster" style="background-image:url(&quot;'+esc(options.background||'')+'&quot;)">'+content+'</main></html>';
  }
  global.PosterRenderer={render,measure,buildHtml,configure,fonts};
})(window);
