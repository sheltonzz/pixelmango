const test=require('node:test'),assert=require('node:assert/strict');
const v=require('../public/templates/xiaohongshu/styles');
test('four mixed regions preserve ratios, boundaries and generated aspect ratios',()=>{
 for(const placement of ['top','bottom','side','left']){
 const r=v.regionPlan({heading:'主题',body:'内容'},'dense',placement),a=r.art,t=r.text;
 const horizontal=['side','left'].includes(placement);
 assert.ok(Math.abs((a[2]*a[3])/(a[2]*a[3]+t[2]*t[3])-.5)<.001);
 assert.ok(a[0]+a[2]<=t[0]||t[0]+t[2]<=a[0]||a[1]+a[3]<=t[1]||t[1]+t[3]<=a[1]);
 for(const b of [r.title,...r.body]){assert.ok(b[0]>=t[0]&&b[1]>=t[1]&&b[0]+b[2]<=t[0]+t[2]+.01&&b[1]+b[3]<=t[1]+t[3]+.01);}
 const [w,h]=v.imageSize({},'dense',placement).split('x').map(Number);assert.ok(Math.abs(w/h-a[2]/a[3])<.02);
 assert.equal(horizontal?a[0]<t[0]:a[1]<t[1],['left','bottom'].includes(placement));
 }
});
test('mixed image prompt uses selected style and excludes whole-page instructions',()=>{
 const p=v.compile({productionType:'mixed',style:'retro',placement:'bottom',prompt:'奖杯，黑色细线稿，干净白底',page:{heading:'冠军'}});
 assert.match(p,/复古印刷/);assert.match(p,/画面铺满/);assert.ok(!p.includes('3:4竖版'));assert.ok(!p.includes('黑色细线稿'));assert.ok(!p.includes('干净白底'));assert.ok(!p.includes('顶部80至340'));
});
test('photo overlays preserve the image and draw the selected text color at three anchors',()=>{
 const renderer=require('../public/templates/xiaohongshu/renderer');
 const {impact}=require('../public/templates/xiaohongshu/plan-impact');
 const page={heading:'周末出发',body:'来山里见面'};
 assert.deepEqual(v.regionPlan(page,'balanced','overlay').art,[0,0,1080,1440]);
 const task={productionType:'mixed',mode:'ai',visualVersion:2,note:{pages:[page]},design:{pages:[{placement:'side',layout:'balanced'}]},images:{0:{name:'art.png'}}};
 assert.deepEqual(impact(task,{mode:'ai',placements:['overlay']}).generated,[]);
 const y=[];
 for(const overlayPosition of ['top','middle','bottom']){
  const draws=[],ctx={font:'',measureText:s=>({width:s.length*30}),save(){},restore(){},fillText(s,x,y){draws.push({s,y,color:this.fillStyle});}};
  const result=renderer.render(ctx,{page,productionType:'mixed',placement:'overlay',overlayPosition,textColor:'#ffddaa',version:2});
  assert.ok(result.ok);assert.deepEqual(draws.map(d=>d.s),[page.heading,page.body]);
  assert.ok(draws.every(d=>d.color==='#ffddaa'&&d.y>0&&d.y<1440));y.push(draws[0].y);
 }
 assert.ok(y[0]<y[1]&&y[1]<y[2]);
});
test('text positions and colors apply inside every mixed region and on text-only pages',()=>{
 const renderer=require('../public/templates/xiaohongshu/renderer');
 for(const placement of ['top','bottom','side','left','text']){
  const positions=[];
  for(const overlayPosition of ['top','middle','bottom']){
   const draws=[],ctx={measureText:s=>({width:s.length*32}),save(){},restore(){},fillRect(){},fillText(s,x,y){draws.push({s,y,color:this.fillStyle});}};
   const page={heading:'主题',body:'事实'};
   const mixed=placement!=='text';
   const result=renderer.render(ctx,{page,layout:'dense',placement,productionType:mixed?'mixed':'text',mode:mixed?'ai':'template',textColor:'#334455',overlayPosition,version:2});
   assert.ok(result.ok);
   const area=mixed?v.regionPlan(page,'dense',placement).text:[0,60,1080,1280];
   for(const d of draws.slice(0,2)){assert.equal(d.color,'#334455');assert.ok(d.y>=area[1]&&d.y<=area[1]+area[3]);}
   positions.push(draws[0].y);
  }
  assert.ok(positions[0]<positions[1]&&positions[1]<positions[2]);
 }
});
