(function(root){
 const template=`请根据下面的邀约背景，生成一张竖版「定制插画邀请函 / 请柬」。

邀约背景：{{invitation_brief}}
主标题：{{main_text}}
视觉风格：{{visual_style}}

这张图的目标是让人一眼看出“被邀请参加什么”，并愿意转发或保存。它应该像一张已经可以发到社群、朋友圈、私聊或活动页里的定制邀请卡，而不是普通宣传海报、纯插画、密集信息图、商务 PPT 封面或正式公文通知。

请先理解邀约背景，再把松散信息重写成适合画面阅读的短内容。主标题必须优先清晰呈现「{{main_text}}」。辅助文字只保留 2 到 4 个极短信息点，例如对象、地点、时间、活动内容、气氛或一句轻松邀请语；不要把邀约背景整段抄进图里。文字要短、分区清楚、尽量可读，允许少量手写感或装饰字，但不能变成乱码、小字墙或长篇段落。

画面结构采用竖版邀请函构图：上方或中上方是醒目的主标题，中部是与活动相关的插画主视觉，下方或侧边放少量辅助信息。整体要有明确留白、边框或卡片边缘、装饰线、轻量图标、手绘小物和适合分享的完整版式。请根据「{{visual_style}}」决定线条、配色、材质和比例；如果没有明确风格，就使用明亮、轻松、精致、带一点手绘温度的插画卡片风格。

插画内容必须从当前邀约自然推导。邀请吃饭就出现食物、城市、餐桌或路边摊；邀请婚礼就出现花束、戒指、礼服轮廓或纸艺细节；邀请发布会就出现产品、舞台、灯光或品牌感陈列；邀请虚构世界活动就保留可识别的角色、地点、元素、节庆、道具或世界信号。不要把某个示例里的臭豆腐、长沙街景、霄灯、花园元素强行迁移到不相关主题。

语气可以轻松、有趣、浪漫、正式或专业，但必须服务当前邀约。可以帮用户补一句有网感或有情绪的短邀请语，但不要编造具体日期、地址、主办方、二维码、票价、人物身份或未给出的承诺。若邀约背景没有给出时间地点，可以用“今晚见”“周末见”“线上见”“一起出发”等模糊短语，不要硬造细节。

如果邀约涉及真实人物、品牌、公共事件或敏感身份，请降低仿冒和误导感：不要生成官方声明、假票据、假证件、假二维码、假品牌 logo 或看起来像真实机构发布的正式通知。画面应像私人定制邀请卡或创意活动卡。

最终图像要有完成度：标题清楚、主视觉吸引人、辅助信息不拥挤、装饰与主题相关、整体像一张漂亮的邀请函。避免：长文排版、无关插画、普通广告海报、密集小字、二维码、logo、水印、错误日期、假官方感、文字出框、乱码、低清晰度、人物脸部崩坏、坏手和多余肢体。`;
 const example={
  invitation_brief:'Prompt Garden 小型线上分享会邀请函，邀请内容创作者一起交流提示词实战、图片案例、工作流经验和可复用模板。面向朋友和社群成员，气质轻松但专业。',
  main_text:'灵感小聚',
  visual_style:'现代 editorial 卡片设计，明亮白底，绿色和粉色花园元素，简洁图标与轻插画'
 };
 const exampleRequest='为 Prompt Garden 的朋友和内容创作者做一张线上分享会邀请函，标题是「灵感小聚」。交流提示词实战、图片案例、工作流和可复用模板。用明亮白底、绿粉花园边饰和轻插画，做成轻松而专业的现代编辑风格卡片。';
 const fields=[['invitation_brief','邀约背景',6000],['main_text','主标题',80],['visual_style','视觉风格',1000]];
 function values(task){
  if(task.invitationVariables)return task.invitationVariables;
  const initial=task.brief===exampleRequest?example:{invitation_brief:task.brief||example.invitation_brief,main_text:task.note?.pages?.[0]?.heading||example.main_text,visual_style:''};
  if(!task.briefAdjustments?.length)return initial;
  return {...initial,invitation_brief:[initial.invitation_brief,...task.briefAdjustments].join('\n')};
 }
 function compile(input){return template.replace(/{{(invitation_brief|main_text|visual_style)}}/g,(_,key)=>input[key]);}
 const examples={
  garden:example,
  changsha:{
   main_text:'长沙见',
   visual_style:'竖版 3:4，黑色手绘线条插画，明亮暖色背景，街头小吃和城市夜游氛围',
   invitation_brief:'邀请几位远方好友周末来长沙夜市吃臭豆腐、逛老街。气氛轻松好玩，有一点朋友之间互相调侃的网感，不需要正式商务感。'
  },
  lantern:{
   invitation_brief:'原神璃月海灯节夜游邀请函，邀请刻晴和旅行者在璃月港看霄灯、逛摊位、吃杏仁豆腐。需要保留璃月、霄灯、港口、雷元素紫色点缀等可识别世界信号。',
   main_text:'共赴海灯',
   visual_style:'精致国风插画请柬，金色细线、暖红与紫色点缀，轻盈节庆感'
  }
 };
 const api={template,example,examples,exampleRequest,fields,values,compile};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.xhsInvitation=api;
})(typeof window==='undefined'?globalThis:window);
