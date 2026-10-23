(() => {
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const compact=value=>String(value||'').replace(/\s+/g,'').trim();
 const text=element=>compact(element?.textContent);
 async function waitFor(read,timeout=20000,interval=250){const end=Date.now()+timeout;while(Date.now()<end){const value=read();if(value)return value;await sleep(interval);}return null;}
 function deepAll(selector,root=document){const found=[...root.querySelectorAll(selector)];for(const element of root.querySelectorAll('*'))if(element.shadowRoot)found.push(...deepAll(selector,element.shadowRoot));return found;}
 function visible(element){const rect=element?.getBoundingClientRect?.();return Boolean(rect&&rect.width>0&&rect.height>0);}
 function setStatus(stage,message,data={}){window.__pixelMangoXhs.status={stage,message,data,at:new Date().toISOString()};}
 function reactValue(input,value){const proto=input.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')?.set?.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));}
 function readInput(input){return typeof input?.value==='string'?input.value:null;}
 function readEditor(editor){if(typeof editor?.innerText==='string')return editor.innerText;if(typeof editor?.textContent==='string')return editor.textContent;return null;}
 function editorValue(editor,value){editor.focus();document.execCommand?.('selectAll',false);document.execCommand?.('insertText',false,value);editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));editor.blur();}
 function editorValueFallback(editor,value){editor.focus();editor.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertText',data:value}));editor.textContent=value;editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));editor.blur();}
 function attach(input,files){const transfer=new DataTransfer();for(const item of files){const raw=atob(item.base64),bytes=new Uint8Array(raw.length);for(let index=0;index<raw.length;index++)bytes[index]=raw.charCodeAt(index);transfer.items.add(new File([bytes],item.name,{type:item.type}));}input.files=transfer.files;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));}
 function publishButton(){return deepAll('button,[role="button"],.d-button').filter(element=>/^发布(?:笔记)?$/.test(text(element))&&element.getBoundingClientRect().width>30).sort((a,b)=>b.getBoundingClientRect().top-a.getBoundingClientRect().top)[0];}
 function buttonReady(){const button=publishButton();return Boolean(button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true'&&!button.classList.contains('disabled'));}
 function inspect(){const bodyText=document.body?.innerText||'';return {url:location.href,login:/\/login(?:[/?#]|$)/i.test(location.href)||/扫码登录|手机号登录|验证码登录/.test(bodyText),publishPage:location.pathname.startsWith('/publish/'),fileInput:deepAll('input[type="file"]').some(element=>/image|png|jpe?g|webp/i.test(element.accept||'')),title:deepAll('input[placeholder],textarea[placeholder]').some(element=>(element.placeholder||'').includes('标题')),editor:deepAll('.tiptap.ProseMirror,[contenteditable="true"].ProseMirror,.ql-editor,[contenteditable="true"]').length>0,publishReady:buttonReady(),alerts:deepAll('[role="alert"],.d-toast,[class*="toast"]').filter(visible).map(text).filter(Boolean).slice(-5)};}
 async function publish(input,files){
  const deadline=Math.min(Date.now()+210000,Date.parse(input?.expiresAt)||Infinity);
  if(Date.now()>=deadline)return {ok:false,error:'发布任务已过期，请返回工作台检查任务状态'};
  if(!input?.title||!input?.body||!files?.length)return {ok:false,error:'发布内容或图片为空'};
  if([...input.title.trim()].length>20)return {ok:false,error:'小红书标题不能超过20个字符（含英文、空格和标点）'};
  setStatus('locating','正在定位图片上传入口');
  const fileInput=await waitFor(()=>deepAll('input[type="file"]').find(element=>/image|png|jpe?g|webp/i.test(element.accept||'')),15000);
  if(!fileInput)return {ok:false,retryable:true,error:'没有找到图片上传入口，请确认已登录并打开小红书图文发布页'};
  setStatus('uploading',`正在上传 ${files.length} 张图片`,{expected:files.length});attach(fileInput,files);
  setStatus('filling','正在填写标题与正文');
  const title=await waitFor(()=>deepAll('input[placeholder],textarea[placeholder]').find(element=>(element.placeholder||'').includes('标题')),20000);
  if(!title)return {ok:false,retryable:true,error:'没有找到标题输入框'};
  reactValue(title,input.title);await sleep(300);
  if(readInput(title)!==null&&compact(readInput(title))!==compact(input.title)){reactValue(title,input.title);await sleep(300);}
  if(readInput(title)!==null&&compact(readInput(title))!==compact(input.title))return {ok:false,retryable:true,error:'标题显示后未被小红书编辑器确认，请重新检测页面'};
  const editor=await waitFor(()=>deepAll('.tiptap.ProseMirror,[contenteditable="true"].ProseMirror,.ql-editor,[contenteditable="true"]').find(element=>element!==title),15000);
  if(!editor)return {ok:false,retryable:true,error:'没有找到正文输入框'};
  const tags=(input.tags||[]).map(tag=>'#'+String(tag).replace(/^#/,'')).join(' '),body=[input.body,tags].filter(Boolean).join('\n\n');
  editorValue(editor,body);await sleep(500);
  if(readEditor(editor)!==null&&compact(readEditor(editor))!==compact(body)){editorValueFallback(editor,body);await sleep(500);}
  if(readEditor(editor)!==null&&compact(readEditor(editor))!==compact(body))return {ok:false,retryable:true,error:'正文显示后未被小红书编辑器确认，请重新检测页面'};
  const uploadBusy=()=>/正在上传|图片上传中|上传中/.test(document.body.innerText||'')||deepAll('[role="progressbar"],[class*="upload"] [class*="loading"],[class*="upload"] [class*="progress"]').some(element=>visible(element)&&element.getAttribute?.('aria-valuenow')!=='100');
  let lastUpload;
  function uploadSnapshot(){const images=deepAll('.upload-wrapper img,[class*="upload"] img'),previews=new Set(),confirmed=new Set();let remote=0,marked=0;for(const image of images){if(!image.complete||!image.naturalWidth)continue;const source=image.currentSrc||image.src||'';if(!source)continue;const item=image.closest?.('[data-file-id],.el-upload-list__item,.ant-upload-list-item,[class*="upload-item"],[class*="uploadItem"]'),key=item||source;previews.add(key);const success=image.closest?.('[data-status="success"],[data-status="done"],.el-upload-list__item.is-success,.ant-upload-list-item-done');if(/^https?:/.test(source)){if(!confirmed.has(key))remote++;confirmed.add(key);}else if(success){if(!confirmed.has(key))marked++;confirmed.add(key);}}const busy=uploadBusy(),failed=/上传失败|上传异常|图片处理失败/.test(document.body.innerText||'');lastUpload={expected:files.length,previews:previews.size,confirmed:confirmed.size,remote,marked,busy,failed,publishReady:buttonReady()};window.__pixelMangoXhs.uploadStatus=lastUpload;return lastUpload;}
  async function waitUploaded(){let stableSince=0;return waitFor(()=>{const snapshot=uploadSnapshot();setStatus('uploading',`图片上传：${snapshot.previews}/${snapshot.expected} 张预览，${snapshot.confirmed}/${snapshot.expected} 张明确完成`,snapshot);if(snapshot.failed)return 'failed';const allConfirmed=snapshot.confirmed>=files.length,stableLocalPreviews=snapshot.previews>=files.length&&snapshot.publishReady;if(snapshot.busy||(!allConfirmed&&!stableLocalPreviews)){stableSince=0;return false;}if(!stableSince)stableSince=Date.now();return Date.now()-stableSince>=(allConfirmed?3000:5000);},Math.max(0,Math.min(120000,deadline-Date.now())),500);}
  const uploaded=await waitUploaded();
  if(uploaded!==true){const snapshot=lastUpload||uploadSnapshot(),reason=uploaded==='failed'?'小红书页面提示图片上传失败':'图片上传完成状态未能确认';return {ok:false,retryable:true,data:{upload:snapshot},error:`${reason}：预期 ${snapshot.expected} 张，识别预览 ${snapshot.previews} 张，明确完成 ${snapshot.confirmed} 张。尚未点击发布，请处理后继续`};}
  setStatus('validating','正在核对图片、标题和正文',lastUpload);
  const button=await waitFor(()=>buttonReady()?publishButton():null,15000,500);
  if(!button)return {ok:false,retryable:true,data:{page:inspect(),upload:lastUpload},error:'发布按钮不可用，请处理页面校验提示后继续'};
  if(Date.now()>=deadline||uploadBusy())return {ok:false,retryable:true,data:{upload:lastUpload},error:'图片仍在上传，尚未点击发布，请稍后继续'};
  setStatus('ready','内容已核对，准备提交发布',lastUpload);
  const alerts=()=>deepAll('[role="alert"],.d-toast,[class*="toast"]').filter(visible).map(text).filter(Boolean),previousAlerts=new Set(alerts()),startPath=location.pathname;
  if(Date.now()>=deadline)return {ok:false,error:'发布任务已过期，尚未点击发布'};
  setStatus('submitting','即将点击发布一次，正在确认发布结果');button.click();
  const signal=await waitFor(()=>{const bodyText=document.body.innerText||'';if(/发布成功|笔记已发布|成功发布/.test(bodyText))return {type:'success-text'};if(startPath.startsWith('/publish/')&&!location.pathname.startsWith('/publish/'))return {type:'navigation'};const error=alerts().find(value=>!previousAlerts.has(value)&&!/成功/.test(value));return error?{type:'error',error}:null;},60000,500);
  if(signal?.type==='success-text'||signal?.type==='navigation'){setStatus('done','小红书已确认发布成功');return {ok:true,data:{signal:signal.type,url:location.href,publishedAt:new Date().toISOString()}};}
  if(signal?.error){setStatus('unknown','平台返回提示，发布结果需要人工核对',{error:signal.error});return {ok:false,unknown:true,error:'小红书提示：'+signal.error+'；请先确认是否已发布，避免重复提交'};}
  setStatus('unknown','没有收到明确发布结果，请人工核对');return {ok:false,unknown:true,error:'点击发布后没有收到明确结果，请在小红书页面确认，暂时不要重复发布'};
 }
 window.__pixelMangoXhs={publish,inspect,status:{stage:'idle',message:'等待发布任务',at:new Date().toISOString()},resume(){return {requestedAt:new Date().toISOString(),page:inspect()};}};
})();
