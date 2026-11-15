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

test('photo overlay keeps readable copy and uploaded assets',()=>{
 const {ctx,texts,images}=canvas();
 const logo={width:200,height:100},qr={width:200,height:200};
 const result=sandbox.xhsPosterRenderer.render(ctx,{layout:'photo',heading:'周末咖啡试饮',body:'周六下午见',logo,qr});
 assert.equal(result.ok,true);
 assert.deepEqual(texts.map(row=>row.value),['周末咖啡试饮','周六下午见']);
 assert.equal(images.filter(row=>row[0]===logo).length,1);
 assert.equal(images.filter(row=>row[0]===qr).length,1);
});

test('uploaded assets render once at selected positions with QR padding',()=>{
 const logo={width:200,height:100},qr={width:200,height:200},art={width:1080,height:1440};
 const {ctx,images,fills}=canvas();
 const result=sandbox.xhsPosterRenderer.render(ctx,{layout:'invitation',visualMode:'invitation-card',visual:art,logo,qr,assetPositions:{logo:'top-right',qr:'bottom-left'}});
 assert.equal(result.ok,true);
 assert.deepEqual(images.filter(row=>row[0]===logo),[[logo,862,48,170,85]]);
 assert.deepEqual(images.filter(row=>row[0]===qr),[[qr,60,1200,180,180]]);
 assert.ok(fills.some(row=>row.x===48&&row.y===1188&&row.w===204&&row.color==='#fff'));
});

test('invitation generates full-page artwork and overlays the confirmed copy',()=>{
 const page={heading:'灵感小聚',body:'Prompt Garden 线上分享会\n提示词实战\n图片案例'};
 const request=require('../server/agents/xhs-image-request')({creationMode:'poster',posterLayout:'invitation',brief:'绿粉花园',note:{pages:[page]}},0,'花园中的创作桌');
 assert.ok(request.finalPrompt.includes('主标题：灵感小聚'));
 assert.ok(request.finalPrompt.includes('邀约背景：绿粉花园'));
 const art={width:900,height:1200};
 const {ctx,images,texts}=canvas();
 const result=sandbox.xhsPosterRenderer.render(ctx,{layout:'invitation',visualMode:'invitation-full',visual:art,...page});
 assert.equal(result.ok,true);
 assert.deepEqual(images[0],[art,0,0,1080,1440]);
 assert.deepEqual(texts.map(row=>row.value),[page.heading,...page.body.split('\n')]);
 const card=canvas();
 sandbox.xhsPosterRenderer.render(card.ctx,{layout:'invitation',visualMode:'invitation-card',visual:art,...page});
 assert.equal(card.texts.length,0);
 assert.deepEqual(card.images[0],[art,0,0,1080,1440]);
});
