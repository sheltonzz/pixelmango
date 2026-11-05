(function(root){
'use strict';
 function chooseImageFormat(canvases){if(!canvases?.length)return Promise.reject(new Error('图片尚未准备好，请稍后重试'));return new Promise(resolve=>{
  const dialog=document.createElement('dialog');dialog.className='xhs-download-dialog';
  dialog.innerHTML='<form method="dialog"><div class="xhs-download-heading"><h2>下载图片</h2><button class="text-button" value="cancel" aria-label="关闭下载窗口">×</button></div><p class="xhs-download-intro">选择文件类型，按当前分辨率导出</p><div class="xhs-download-formats"><button class="secondary" value="png"><span class="xhs-format-title">PNG <em>无损画质</em></span><span class="xhs-format-resolution"></span><span class="xhs-format-size">预计大小：<span data-size="png">计算中…</span></span></button><button class="secondary" value="jpg"><span class="xhs-format-title">JPG <em>更小体积</em></span><span class="xhs-format-resolution"></span><span class="xhs-format-size">预计大小：<span data-size="jpg">计算中…</span></span></button></div><small>大小范围依据当前图片编码结果估算，实际以下载文件为准。JPG 使用 94% 质量。</small></form>';
  const dimensions=[...new Set(canvases.map(c=>c.width.toLocaleString()+' × '+c.height.toLocaleString()))];for(const label of dialog.querySelectorAll('.xhs-format-resolution'))label.textContent='分辨率：'+dimensions.join('、')+' 像素';
  if(canvases.length>1)dialog.querySelector('.xhs-download-intro').textContent='共 '+canvases.length+' 张图片，大小为图片合计估算，ZIP 大小可能略有差异';
  dialog.addEventListener('close',()=>{const format=dialog.returnValue;dialog.remove();resolve(['png','jpg'].includes(format)?format:null);},{once:true});document.body.append(dialog);dialog.showModal();
  for(const format of ['png','jpg'])Promise.all(canvases.map(c=>imageBlob(c,format))).then(blobs=>{if(!dialog.isConnected)return;const bytes=blobs.reduce((sum,b)=>sum+b.size,0),unit=bytes>=1048576?'MB':'KB',divisor=unit==='MB'?1048576:1024;const low=Math.max(0.01,bytes*.95/divisor),high=Math.max(0.02,bytes*1.05/divisor);dialog.querySelector('[data-size="'+format+'"]').textContent=low.toFixed(2)+'–'+high.toFixed(2)+' '+unit;}).catch(()=>{if(dialog.isConnected)dialog.querySelector('[data-size="'+format+'"]').textContent='暂不可用';});
 });}
 function imageBlob(canvas,format){return new Promise((resolve,reject)=>{let output=canvas;if(format==='jpg'){output=document.createElement('canvas');output.width=canvas.width;output.height=canvas.height;const ctx=output.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,output.width,output.height);ctx.drawImage(canvas,0,0);}output.toBlob(blob=>blob?resolve(blob):reject(new Error('图片导出失败，请重试')),format==='jpg'?'image/jpeg':'image/png',format==='jpg'?0.94:undefined);});}

 async function downloadImage(url,name='图片'){
 const response=await fetch(url);if(!response.ok)throw new Error('图片加载失败，请稍后重试');
 const source=URL.createObjectURL(await response.blob());let canvas;
 try{const image=new Image();image.src=source;await image.decode();canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;canvas.getContext('2d').drawImage(image,0,0);}finally{URL.revokeObjectURL(source);}
 const format=await chooseImageFormat([canvas]);if(!format)return;
 const blob=await imageBlob(canvas,format),result=URL.createObjectURL(blob),link=document.createElement('a');link.href=result;link.download=name+'.'+format;link.click();setTimeout(()=>URL.revokeObjectURL(result),60000);
 }
 root.agentImageDownload={chooseImageFormat,imageBlob,downloadImage};
})(window);
