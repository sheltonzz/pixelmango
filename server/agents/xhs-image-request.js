const invitationTemplate=require('../../public/templates/xiaohongshu/invitation');
const visualStyle=require('../../public/templates/xiaohongshu/styles');
module.exports=function buildImageRequest(r,index,prompt){
  const posterComposition='画面铺满，主体完整，顶部和底部保留可读文字的低细节区域。';
  const posterStyle=visualStyle.styles[r.templateStyle]||visualStyle.styles.notion;
  const posterPalette=visualStyle.palettes[r.palette]?.colors||posterStyle.palette;
  const invitation=r.creationMode==='poster'&&r.posterLayout==='invitation';
  const finalPrompt=(invitation?invitationTemplate.compile(invitationTemplate.values(r)):r.creationMode==='poster'?`为一张 1080×1440 竖版营销海报生成无字主视觉。${prompt}\n主题：${r.note.pages[index].heading}。视觉风格：${posterStyle.name}。配色：${posterPalette.join('，')}。${posterComposition}不要生成文字、字母、数字、Logo、二维码、水印或边框，文字由程序排版。`:visualStyle.compile({prompt,style:r.templateStyle,layout:r.design.pages[index].layout,palette:r.palette,mode:r.mode,page:r.note.pages[index],imageTextMode:r.imageTextMode,productionType:r.productionType,placement:r.design.pages[index].placement,density:r.design.pages[index].density,index,total:r.note.pages.length}));
  return {finalPrompt,options:{portrait:true,...(r.creationMode!=='poster'&&r.productionType==='mixed'&&r.mode==='ai'?{outputSize:visualStyle.imageSize(r.note.pages[index],r.design.pages[index].layout,r.design.pages[index].placement)}:{})}};
};
