let studioXhsImages=[];
let studioXhsPairTimer=null;
const studioImageData=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({data:reader.result,name:file.name||'image',type:file.type});reader.onerror=()=>reject(new Error('读取图片失败'));reader.readAsDataURL(file);});

function renderStudioXhsImages(){
 const root=document.getElementById('xhs-direct-images');if(!root)return;
 root.innerHTML=studioXhsImages.length?studioXhsImages.map((image,index)=>`<div class="xhs-direct-image"><img src="${image.data}" alt="第${index+1}张发布图片"><button type="button" aria-label="移除第${index+1}张图片" onclick="removeStudioXhsImage(${index})">×</button><span>第${index+1}张 · ${escapeHtml(image.name)}</span></div>`).join(''):'<div class="message">尚未选择图片</div>';
}

async function addStudioXhsImages(files){
 const list=[...(files||[])];if(!list.length)return;
 if(studioXhsImages.length+list.length>9){alert('小红书图文最多上传9张图片');return;}
 try{
  for(const file of list){if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error(`${file.name} 不是支持的图片格式`);if(file.size>12*1024*1024)throw new Error(`${file.name} 超过12MB`);studioXhsImages.push(await studioImageData(file));}
  renderStudioXhsImages();
 }catch(error){alert(error.message);}
 finally{const input=document.getElementById('xhs-direct-files');if(input)input.value='';}
}
function removeStudioXhsImage(index){studioXhsImages.splice(index,1);renderStudioXhsImages();}
function clearStudioXhsImages(){studioXhsImages=[];renderStudioXhsImages();}

async function addCurrentGeneratedImageToXhs(){
 const source=currentImageUrl||document.getElementById('generated-image')?.src;
 if(!source){alert('当前没有已生成的图片，请先在 AI 生图中生成，或上传本地图片');return;}
 if(studioXhsImages.length>=9){alert('小红书图文最多上传9张图片');return;}
 try{const response=await fetch(source);if(!response.ok)throw new Error('无法读取刚生成的图片');const blob=await response.blob();await addStudioXhsImages([new File([blob],`pixel-mango-${Date.now()}.${blob.type==='image/jpeg'?'jpg':blob.type.split('/')[1]||'png'}`,{type:blob.type})]);}
 catch(error){alert(error.message+'，请先下载图片后再从本地上传');}
}

async function loadStudioXhsStatus(){
 const card=document.getElementById('xhs-direct-status');if(!card)return false;const label=card.querySelector('strong span'),help=card.querySelector('small');label.textContent='正在检查浏览器助手…';card.classList.remove('connected');
 try{const response=await apiFetch(API_BASE+'/xhs/publisher/browser/status',{cache:'no-store'}),data=await response.json();if(!response.ok||!data.success)throw new Error(data.error||'检查失败');const status=data.data;if(status.connected){card.classList.add('connected');label.textContent=`浏览器助手已连接 · ${status.device?.name||'Chrome'}`;help.textContent='发布时将复用浏览器中已登录的小红书创作中心账号';return true;}label.textContent='浏览器助手未连接';help.textContent='请先安装并配对浏览器助手，再返回检查连接';return false;}
 catch(error){label.textContent='浏览器助手状态检查失败';help.textContent=error.message;return false;}
}

function openStudioXhsSetup(){
 const setup=document.getElementById('xhs-direct-setup');setup.classList.remove('hidden');document.getElementById('xhs-direct-origin').textContent=location.origin;setup.scrollIntoView({behavior:'smooth',block:'start'});
}

async function copyStudioXhsAddress(){
 try{await copyToClipboard(location.origin);const button=document.querySelector('.xhs-setup-address button');button.textContent='已复制';setTimeout(()=>button.textContent='复制地址',2000);}catch{alert('复制失败，请手动复制网站地址');}
}

async function generateStudioXhsPairing(){
 openStudioXhsSetup();const area=document.getElementById('xhs-direct-pairing'),code=document.getElementById('xhs-direct-pairing-code'),state=document.getElementById('xhs-direct-pairing-state');
 clearTimeout(studioXhsPairTimer);area.classList.remove('hidden');code.textContent='生成中';state.textContent='正在生成配对码…';
 try{
  const response=await apiFetch(API_BASE+'/xhs/publisher/browser/pairing',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),data=await response.json();if(!response.ok||!data.success)throw new Error(data.error||'生成配对码失败');
  code.textContent=data.data.code;state.textContent='配对码10分钟内有效，正在等待浏览器助手连接…';
  const poll=async()=>{if(Date.now()>=Date.parse(data.data.expiresAt)){state.textContent='配对码已过期，请重新生成';return;}if(await loadStudioXhsStatus()){state.textContent='连接成功，可以返回下方提交发布';return;}studioXhsPairTimer=setTimeout(poll,2000);};studioXhsPairTimer=setTimeout(poll,2000);
 }catch(error){code.textContent='';state.textContent=error.message;}
}

async function copyStudioXhsPairing(){
 const code=document.getElementById('xhs-direct-pairing-code').textContent;if(!code||code==='生成中')return;
 try{await copyToClipboard(code);document.getElementById('xhs-direct-pairing-state').textContent='配对码已复制，请粘贴到浏览器助手侧边栏';}catch{alert('复制失败，请手动复制配对码');}
}

async function publishStudioXhs(){
 const title=document.getElementById('xhs-direct-title').value.trim(),body=document.getElementById('xhs-direct-body').value.trim(),tags=document.getElementById('xhs-direct-tags').value.trim(),confirmed=document.getElementById('xhs-direct-confirm').checked;
 if(!title||!body){alert('请填写标题和正文');return;}if(!studioXhsImages.length){alert('请至少上传一张图片');return;}if(!confirmed){alert('请先确认文案和图片');return;}
 const result=document.getElementById('xhs-direct-result'),button=document.getElementById('xhs-direct-publish-button');result.classList.remove('hidden');result.innerHTML='<div class="loading">正在检查浏览器助手并提交任务，请不要重复点击…</div>';button.disabled=true;button.textContent='发布处理中…';
 try{
  if(!await loadStudioXhsStatus())throw new Error('浏览器助手未连接，请先完成配对后重试');
  const response=await apiFetch(API_BASE+'/xhs/publisher/direct',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title,body,tags,images:studioXhsImages,confirmed:true})});const data=await response.json();if(!response.ok||!data.success)throw new Error(data.error||'发布失败');
  result.innerHTML='<div class="message message-success">发布完成。请前往小红书创作中心检查最终内容。</div>';document.getElementById('xhs-direct-confirm').checked=false;
 }catch(error){result.innerHTML=`<div class="message message-error">发布未完成：${escapeHtml(error.message)}</div>`;}
 finally{button.disabled=false;button.textContent='确认发布到小红书';await loadStudioXhsStatus();}
}
