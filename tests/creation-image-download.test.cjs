const test = require('node:test');
const assert = require('node:assert/strict');
const register = require('../server/creation-image-download');
const {downloadImage} = require('../server/agents/tools');

test('download only reads the current user latest or favorite images', async () => {
 let handler, source;
 const db = {latest:{alice:{image:{output:{imageUrl:'https://images.example/latest.png'}}},bob:{image:{output:{imageUrl:'https://images.example/private.png'}}}},favorites:[{userId:'alice',output:{imageUrl:'https://images.example/favorite.png'}}]};
 register({post:(_, fn) => handler=fn},{currentUser:()=>({id:'alice'}),readCreations:()=>db,downloadImage:async url=>{source=url;return {buffer:Buffer.from('image'),mime:'image/png'};}});
 const response=()=>({code:200,headers:{},status(code){this.code=code;return this;},set(k,v){this.headers[k]=v;return this;},json(body){this.body=body;return this;},send(body){this.body=body;return this;}});
 for (const url of ['https://images.example/private.png','https://images.example/arbitrary.png',undefined]) {
  source=null;const res=response();await handler({body:{imageUrl:url}},res);assert.equal(res.code,404);assert.equal(source,null);
 }
 for (const url of ['https://images.example/latest.png','https://images.example/favorite.png']) {
  const res=response();await handler({body:{imageUrl:url}},res);assert.equal(source,url);assert.equal(res.headers['Content-Type'],'image/png');assert.equal(res.headers['Cache-Control'],'private, no-store');assert(Buffer.isBuffer(res.body));
 }
});

test('remote image reader rejects internal and unsupported URLs', async () => {
 for (const url of ['http://example.com/a.png','https://127.0.0.1/a.png','https://10.0.0.1/a.png','file:///tmp/image.png']) {
  await assert.rejects(async()=>downloadImage(url));
 }
});
