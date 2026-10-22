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
