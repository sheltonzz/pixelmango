const test=require('node:test');
const assert=require('node:assert/strict');
const {search,validate,runTool,validateTool}=require('../server/agents/tikhub');

test('PGY documented kols response reads fansNum and preserves empty results without retry',async()=>{
 let calls=0;
 for(const kols of [[{userId:'u1',name:'北京旅行',fansNum:42000,pictureInterMidNum:600},{userId:'u2',name:'未知粉丝数'}],[]]){
  const result=await runTool('key','tikhub_blogger',{keyword:'北京旅行',sort:'粉丝最多'},async()=>{
   calls++;return new Response(JSON.stringify({code:200,data:{success:true,code:0,data:{kols,total:5000}}}));
  });
  assert.equal(result.returnedCount,kols.length);
  if(kols.length){assert.equal(result.items[0].followers,42000);assert.equal(result.items[0].nickname,'北京旅行');assert.equal(result.items[0].pictureInteractionMedian,600);assert.equal(result.items[1].followers,null);}
 }
 assert.equal(calls,2);
});

test('TikHub explains forbidden JSON and non-JSON responses and redacts echoed keys',async()=>{
 for(const body of [JSON.stringify({detail:'Permission denied private-token'}),'<html>Forbidden</html>']){
  await assert.rejects(search('Bearer private-token',{keyword:'x'},async()=>new Response(body,{status:403})),error=>/HTTP 403/.test(error.message)&&/权限/.test(error.message)&&!error.message.includes('private-token')&&!error.message.includes('未知'));
 }
});

test('TikHub verifies account separately from search and normalizes copied authorization',async()=>{
 const {verify}=require('../server/agents/tikhub');
 const result=await verify('  Bearer private-token  ',async(url,options)=>{
  assert.match(String(url),/tikhub\/user\/get_user_info$/);
  assert.equal(options.headers.Authorization,'Bearer private-token');
  return new Response(JSON.stringify({code:200,user_data:{email:'private@example.com',email_verified:true,is_active:true,account_disabled:false}}));
 });
 assert.deepEqual(result,{verified:true});
 await assert.rejects(verify('key',async()=>new Response(JSON.stringify({code:200,user_data:{email_verified:false}}))),/邮箱尚未验证/);
});

test('TikHub searches only public image notes or users with a fixed endpoint and private bearer token',async()=>{
 const calls=[];
 const fake=async(url,options)=>{calls.push({url:String(url),options});return new Response(JSON.stringify({code:200,request_id:'req-1',data:{data:{items:[{id:'note-1',note_card:{display_title:'真实笔记',user:{nickname:'作者'},interact_info:{liked_count:'1.2万',collected_count:'37',comment_count:'4'}}}]}}}));};
 const result=await search('private-token',{keyword:'咖啡',kind:'notes',sort:'最多点赞',limit:1},fake);
 assert.equal(result.items[0].likes,12000);assert.equal(result.items[0].collects,37);
 assert.match(calls[0].url,/\/app_v2\/search_notes\?/);assert.match(calls[0].url,/note_type=%E6%99%AE%E9%80%9A%E7%AC%94%E8%AE%B0/);
 assert.equal(calls[0].options.headers.Authorization,'Bearer private-token');assert.ok(!JSON.stringify(result).includes('private-token'));
 const users=await search('private-token',{keyword:'咖啡博主',kind:'users'},async(url)=>{calls.push({url:String(url)});return new Response(JSON.stringify({code:200,data:{users:[{user_id:'u1',nickname:'咖啡博主',fans:'2万'}]}}));});
 assert.equal(users.items[0].followers,20000);assert.match(calls.at(-1).url,/\/app_v2\/search_users\?/);
});

test('TikHub rejects unsupported search options and upstream errors without disclosing the token',async()=>{
 assert.throws(()=>validate({keyword:'x',sort:'untrusted'}),/排序/);
 assert.throws(()=>validate({keyword:'x',kind:'admin'}),/笔记或对标账号/);
 await assert.rejects(search('private-token',{keyword:'x'},async()=>new Response(JSON.stringify({code:402,message:'private-token'}),{status:402})),error=>!error.message.includes('private-token')&&/402/.test(error.message));
});

test('PGY blogger and hot tools each make one POST and preserve metric meaning',async()=>{
 const calls=[];
 const fake=async(url,options)=>{
  calls.push({url:String(url),options});
  const data=String(url).includes('blogger')?{bloggerList:[{bloggerInfo:{userId:'u1',nickName:'家居博主',fansCount:65000},pictureInterMidNum:2300,pictureThousandLikePercent30:12}]}:{data:{noteList:[{noteInfo:{noteId:'n1',title:'家居改造',noteLink:'https://www.xiaohongshu.com/explore/n1',likeNum:1200,favNum:300,cmtNum:20,readNum:5000,notePublishTime:'2026-09-30'},bloggerInfo:{nickName:'作者'}}]}};
  return new Response(JSON.stringify({code:200,data:{success:true,data}}));
 };
 const bloggers=await runTool('private-token','tikhub_blogger',{keyword:'家居',sort:'粉丝最多',limit:5},fake);
 assert.equal(calls.length,1);assert.equal(calls[0].options.method,'POST');
 assert.match(calls[0].url,/pgy\/get_blogger_list/);
 assert.deepEqual(JSON.parse(calls[0].options.body),{page_num:1,page_size:5,keyword:'家居',search_type:1,column:'fansCount',sort:'desc',note:{note_type:1}});
 assert.equal(bloggers.items[0].followers,65000);assert.equal(bloggers.items[0].pictureInteractionMedian,2300);
 const hot=await runTool('private-token','tikhub_hot',{keyword:'家居',sort:'最多点赞',days:7,limit:5},fake);
 assert.equal(calls.length,2);assert.equal(calls[1].options.method,'POST');assert.match(calls[1].url,/pgy\/get_content_square/);
 assert.deepEqual(JSON.parse(calls[1].options.body),{biz_type:1,page_num:1,page_size:5,search_word:'家居',order_by:'premium_like_num',date_range:7,note_type:1});
 assert.equal(hot.items[0].likes,1200);assert.equal(hot.items[0].reads,5000);
 assert.ok(!JSON.stringify([bloggers,hot]).includes('private-token'));
});

test('account and image note detail each use one GET with validated real IDs',async()=>{
 const calls=[];
 const fake=async(url,options)=>{calls.push({url:String(url),options});return new Response(JSON.stringify({code:200,data:String(url).includes('user_info')?{user_info:{user_id:'u1',nickname:'博主',fansCount:1000}}:{noteInfo:{note_id:'n1',title:'笔记',desc:'图文说明',image_list:[{},{}],interact_info:{liked_count:12}}}}));};
 const user=await runTool('key','tikhub_user',{userId:'u1'},fake);
 const note=await runTool('key','tikhub_note',{noteId:'n1'},fake);
 assert.equal(calls.length,2);assert.ok(calls.every(call=>call.options.method==='GET'));
 assert.match(calls[0].url,/get_user_info\?user_id=u1$/);assert.match(calls[1].url,/get_image_note_detail\?note_id=n1$/);
 assert.equal(user.profile.followers,1000);assert.equal(note.note.title,'笔记');assert.equal(note.note.imageCount,2);
 assert.throws(()=>validateTool('tikhub_user',{userId:'https://wrong-url'}),/格式无效/);
});
