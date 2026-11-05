const componentStyles={
 'layered-editorial':'错层纸张和内容样张：至少两张边界清晰、大小不同且前后错位的纯图像纸页或封面，局部图片、细线连接、少量非文字的手绘符号；主样张占视觉中心，背景只作陪衬。纸页上不要画字迹或仿文字线条。不要退化为单张铺满的桌面或黑板插画。',
 'floating-screens':'悬浮内容屏幕：至少两块边界清晰的网页或手机内容屏幕，一大一小、前后错位、轻微透视，用细线和小图标连接；屏幕内容只用图片和色块，不画界面文字或模仿文字的短线。不要退化为单台电脑摆在桌上的完整场景。',
 'graphic-collage':'编辑拼贴：不同形状的主题图片、叠放纸片、贴纸和局部裁切形成有前后层次的主体；重点形状不重复成等宽矩形，也不是一幅铺满的插画。'
};

function campaignPrompt({subject,heading,body,style,palette,componentStyle}){
 const component=componentStyles[componentStyle]||componentStyles['layered-editorial'];
 const imageStyleName=style.name==='手写学习笔记'?'纸张学习氛围':style.name;
 const imageStylePrompt=String(style.prompt||'')
  .replace(/大标题/g,'大块主体图形')
  .replace(/文字清晰/g,'图形清晰')
  .replace(/浅色文字高对比/g,'浅色图形高对比')
  .replace(/真实纸面笔记/g,'真实纸张质感')
  .replace(/蓝色笔迹、红色批注、黄色荧光重点/g,'蓝色线条、红色几何标记、黄色荧光色块')
  .replace(/图文关系/g,'图形关系');
 const copy=String(body||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const featureLines=copy.slice(1).filter(line=>!(/^(主讲|嘉宾|讲师|主办|老师|行动|扫码|立即|报名|预约|了解更多)[：:]/.test(line))).slice(0,3);
 const featureThemes=featureLines.filter(line=>!line.includes('待补充'));
 const count=Math.max(1,featureLines.length);
 const iconPositions=count===3?'x=228、540、852':count===2?'x=306、774':'x=540';
 const countLabel=['','一','两','三'][count];
 return `一次生成一张完整的 3:4 竖版品牌宣传海报视觉底图。以下所有坐标都以最终展示版面 1080×1440 为基准；若实际生图尺寸更大，所有区域、组件和安全区必须等比例换算，不能把基准坐标当作输出像素直接使用。画面主题：${heading}。主题物件线索：${subject}。主题物件线索只决定画什么，不能覆盖后面的组件风格和固定分区；即使线索提到桌面或黑板，也不能把中部画成一幅连续桌面或黑板插画。
【视觉风格】${imageStyleName}：${imageStylePrompt}。配色：${palette.join('，')}。视觉风格只决定配色、材质和笔触，不能把下面的组件结构改成单一场景。整体有正式品牌营销海报的精致层次、光影和前后关系。
【组件风格】${component} 在中部固定区内自行设计具体组件、图形、角标、连接线、阴影与细节，让各组件形成一套设计语言。
【固定分区】顶部 0–462 像素为纯净、均匀的品牌底色，程序会在这里叠加 Logo、主标题和副标题；这里不要画任何文字、字母、数字、图案或装饰。中部 462–1040 像素是核心组合主视觉：以两到三块有清晰边缘、不同角度和纵深的内容载体为主体，画面结构要能看出错层，而不是一张连续的桌面、黑板或教室插画；y=974–1040 的中间位置会叠加人物信息条，不把主体关键信息放在它下面。下部 1040–1160 像素容纳${countLabel}枚完整可辨识的主题图标，中心约在 ${iconPositions}；图标的全部轮廓必须位于 y=1045–1115，图标下方留出至少 45 像素空隙，绝不伸入文字卡片区。${featureThemes.length?`图标表达这些海报信息的含义，不复写文字：${featureThemes.join('；')}。`:''}1160–1244 像素由程序叠加${countLabel}列文字卡片，这里保持纯净单色，不画图标、卡片、线条、伪文字或重要图形。底部 1244–1440 像素由程序叠加行动按钮与二维码，这里保持单色，不画按钮、波浪色带、文字或二维码。
【交付要求】画面铺满到四边，中部组件结构完整、对齐利落；图标必须是具体图形，不能用空心圆、空白占位符或三个同形图标；整张底图不生成任何文字、汉字、字母、数字、Logo、二维码、水印或假文字，也不生成乱码、成排短横线、书写笔画、界面标签或任何类似文字的纹理。纸页、屏幕和黑板只放图片、插画、抽象图形、色块或纯留白，不留任何可被看作文字的痕迹。`;
}

module.exports={campaignPrompt,componentStyles};
