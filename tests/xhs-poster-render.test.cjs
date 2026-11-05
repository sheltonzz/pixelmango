const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const styles=require('../public/templates/xiaohongshu/styles.js');
const sandbox={xhsVisualStyle:styles};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/js/agent-xhs-poster.js'),'utf8'),sandbox);

function canvas(){
 const fills=[],texts=[],images=[],panels=[],transforms=[];
 const ctx={font:'',fillStyle:'',textBaseline:'',lineWidth:1,
  measureText(value){const size=Number(this.font.match(/(\d+)px/)?.[1]||32);return {width:[...String(value)].reduce((n,char)=>n+size*(/[\u0000-\u007f]/.test(char)?.56:1),0)};},
  fillText(value,x,y){texts.push({value,x,y,font:this.font});},
  fillRect(x,y,w,h){fills.push({x,y,w,h,color:this.fillStyle});},
  beginPath(){},roundRect(...args){panels.push(args);},fill(){},stroke(){},moveTo(){},lineTo(){},arc(){},save(){},restore(){},clip(){},translate(...args){transforms.push(['translate',...args]);},scale(...args){transforms.push(['scale',...args]);},drawImage(...args){images.push(args);},
  createLinearGradient(){return {addColorStop(){}};}
 };
 return {ctx,fills,texts,images,panels,transforms};
}

test('brand poster separates date, preserves number, and uses selected whole-page style',()=>{
 const input={layout:'brand',heading:'11.14商务英语3000词速通工作坊',body:'线下英语工作坊｜3小时\n11月14日 15:00—18:00\n地点：辉煌时代大厦\n费用：99元/人\n主讲：萨萨老师',visual:{width:1024,height:1024},qr:{width:200,height:200}};
 for(const style of ['minimal','chalkboard']){
  const {ctx,fills,texts}=canvas();
  const result=sandbox.xhsPosterRenderer.render(ctx,{...input,style});
  assert.equal(result.ok,true,result.reason);
  assert.equal(fills.find(item=>item.x===0&&item.y===0&&item.w===1080).color,styles.styles[style].palette[0]);
  assert.ok(texts.some(item=>item.value==='11.14'));
  assert.ok(texts.some(item=>item.value.includes('3000')));
  assert.ok(texts.some(item=>item.value.includes('扫码查看')));
  assert.ok(texts.some(item=>item.value.includes('主讲：萨萨老师')));
 }
});

test('brand poster rejects extra information instead of silently dropping it',()=>{
 const {ctx}=canvas();
 const result=sandbox.xhsPosterRenderer.render(ctx,{layout:'brand',heading:'活动标题',body:'副标题\n事实一\n事实二\n事实三\n事实四'});
 assert.equal(result.ok,false);
 assert.match(result.reason,/最多显示三组信息/);
});

test('brand poster uses a chosen palette across its components',()=>{
 const {ctx,fills}=canvas();
 const result=sandbox.xhsPosterRenderer.render(ctx,{layout:'brand',style:'minimal',palette:'ocean',heading:'11.14 线下工作坊',body:'报名开放\n时间：11月14日'});
 assert.equal(result.ok,true,result.reason);
 assert.equal(fills.find(item=>item.x===0&&item.y===0&&item.w===1080).color,styles.palettes.ocean.colors[0]);
 assert.ok(fills.some(item=>item.color===styles.palettes.ocean.colors[2]));
});

test('one-shot campaign artwork fills the canvas while large verified copy stays editable',()=>{
 const {ctx,fills,texts,images,panels}=canvas();
 const art={width:1080,height:1440};
 const result=sandbox.xhsPosterRenderer.render(ctx,{layout:'brand',visualMode:'campaign',visual:art,style:'fresh',heading:'11.14商务英语3000词速通工作坊',body:'线下英语工作坊｜3小时\n11月14日 15:00—18:00\n地点：辉煌时代大厦\n费用：99元/人\n主讲：萨萨老师',qr:{width:200,height:200}});
 assert.equal(result.ok,true,result.reason);
 assert.ok(images.some(args=>args[0]===art&&args[3]===1080&&args[4]===1440));
 assert.ok(texts.some(item=>item.value.includes('3000')));
 assert.ok(texts.every(item=>item.value!=='坊'));
 assert.ok(texts.some(item=>item.value.includes('扫码了解详情')));
 assert.ok(texts.some(item=>item.value.includes('3000')&&Number(item.font.match(/(\d+)px/)?.[1])>=70));
 assert.ok(texts.some(item=>item.value.includes('99元')&&Number(item.font.match(/(\d+)px/)?.[1])>=28));
 const title=texts.filter(item=>item.y>=134&&item.y<390&&item.font.includes('900 '));
 assert.ok(title.length>=2);
 assert.ok(title.every(item=>{ctx.font=item.font;return ctx.measureText(item.value).width<=920;}));
 assert.ok(!title.some(item=>/\d$/.test(item.value)&&/^\d/.test(title[title.indexOf(item)+1]?.value||'')));
 assert.ok(fills.some(item=>item.x===0&&item.y===0&&item.h===462&&item.color===styles.styles.fresh.palette[0]));
 assert.ok(fills.some(item=>item.x===0&&item.y===1244&&item.h===196&&item.color===styles.styles.fresh.palette[0]));
 assert.equal(panels.filter(item=>item[1]===1160).length,3);
 assert.ok(texts.filter(item=>item.y>=1164&&item.y<1244).every(item=>item.y+Number(item.font.match(/(\d+)px/)?.[1])<=1244));
});

test('campaign poster uses confirmed action copy without repeating it as a feature',()=>{
 const {ctx,texts}=canvas();
 const result=sandbox.xhsPosterRenderer.render(ctx,{layout:'brand',visualMode:'campaign',visual:{width:1080,height:1440},heading:'指挥 AI 团队',body:'低成本运营与获客\n懂你的创作\n图文一起完成\n交付由你确认\n行动：扫码开启创作工作台',qr:{width:200,height:200}});
 assert.equal(result.ok,true,result.reason);
 assert.equal(texts.filter(item=>item.value==='扫码开启创作工作台').length,1);
 assert.ok(texts.some(item=>item.value==='扫码开启创作工作台'&&item.y===1315));
});
