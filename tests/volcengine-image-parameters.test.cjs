const test=require('node:test');
const assert=require('node:assert/strict');
const {generateWithVolcengine}=require('../server/adapters/image/volcengine');

test('single-image requests omit unsupported group controls and preserve reference images',async t=>{
 const requests=[];
 t.mock.method(global,'fetch',async(url,options)=>{
  const body=JSON.parse(options.body);requests.push(body);
  if(Object.hasOwn(body,'sequential_image_generation'))return {ok:false,status:400,text:async()=>JSON.stringify({error:{message:'sequential_image_generation is not supported'}})};
  return {ok:true,status:200,text:async()=>JSON.stringify({data:[{url:'https://example.com/image.png'}]})};
 });
 for(const model of ['doubao-seedream-5.0-pro','doubao-seedream-5-0-pro-260628','doubao-seedream-5-0-flash-260915','doubao-seedream-5-0-lite-260128','doubao-seedream-4-5','ep-example']){
  for(const referenceImages of [undefined,['data:image/png;base64,AA==']]){
   const count=requests.length;
   const result=await generateWithVolcengine({apiKey:'test',model,prompt:'生成一张方法示意图',outputSize:'1728x2304',referenceImages});
   assert.ok(result);assert.equal(requests.length,count+1);
   const body=requests.at(-1);
   assert.equal(body.model,model);assert.equal(body.size,'1728x2304');
   assert.deepEqual(body.image,referenceImages);
   assert.equal(Object.hasOwn(body,'sequential_image_generation'),false);
   assert.equal(Object.hasOwn(body,'sequential_image_generation_options'),false);
  }
 }
});

test('provider errors remain visible and do not trigger extra generation requests',async t=>{
 let calls=0;
 t.mock.method(global,'fetch',async()=>{calls++;return {ok:false,status:400,text:async()=>JSON.stringify({error:{message:'Invalid size. Request id: test-id'}})};});
 await assert.rejects(generateWithVolcengine({apiKey:'test',model:'doubao-seedream-5.0-pro',prompt:'图'}),/HTTP 400.*Invalid size.*test-id/);
 assert.equal(calls,1);
});
