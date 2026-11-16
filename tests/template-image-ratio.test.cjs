const {test}=require('node:test');
const assert=require('node:assert/strict');
const {resolve,sizes}=require('../public/js/template-image-ratio');
test('edited prompt and variable ratios override the catalog default',()=>{
 assert.equal(resolve('生成竖版 9：16 海报','2:1').ratio,'9:16');
 assert.equal(resolve('画布比例 4:3','3:4').ratio,'4:3');
 assert.equal(resolve('landscape 16:9; canvas 16:9','3:4').ratio,'16:9');
 assert.equal(resolve('画布 6:8','2:1').ratio,'3:4');
 assert.equal(resolve('活动时间 12:30','3:4').ratio,'3:4');
 assert.equal(resolve('海报','3:4').ratio,'3:4');
 assert.equal(resolve('海报',null).ratio,'1:1');
});
test('conflicting or unsupported ratios require a decision before generation',()=>{
 assert.match(resolve('横版 2:1，竖版 3:4','2:1').error,/多个比例/);
 assert.match(resolve('画面比例 5:7','2:1').error,/暂不支持/);
 assert.equal(resolve('横版 2:1，竖版 3:4','2:1','9:16').ratio,'9:16');
 assert.ok(sizes['9:16']);
});
