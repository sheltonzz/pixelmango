(() => {
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function waitFor(read,timeout=20000,interval=250){const end=Date.now()+timeout;while(Date.now()<end){const value=read();if(value)return value;await sleep(interval);}return null;}
 const text=element=>(element?.textContent||'').replace(/\s+/g,'').trim();
 function deepAll(selector,root=document){const found=[...root.querySelectorAll(selector)];for(const element of root.querySelectorAll('*'))if(element.shadowRoot)found.push(...deepAll(selector,element.shadowRoot));return found;}
 function reactValue(input,value){const proto=input.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')?.set?.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));}
 function editorValue(editor,value){editor.focus();document.execCommand('selectAll',false);document.execCommand('insertText',false,value);editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));editor.blur();}
 function attach(input,files){const transfer=new DataTransfer();for(const item of files){const raw=atob(item.base64),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);transfer.items.add(new File([bytes],item.name,{type:item.type}));}input.files=transfer.files;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));}
 function publishButton(){return deepAll('button,[role="button"],.d-button').filter(element=>/^发布(?:笔记)?$/.test(text(element))&&element.getBoundingClientRect().width>30).sort((a,b)=>b.getBoundingClientRect().top-a.getBoundingClientRect().top)[0];}
 async function publish(input,files){
  const deadline=Date.now()+210000;
  if(!input?.title||!input?.body||!files?.length)return {ok:false,error:'发布内容或图片为空'};
  if([...input.title.trim()].length>20)return {ok:false,error:'小红书标题不能超过20个字符（含英文、空格和标点）'};
  const fileInput=await waitFor(()=>deepAll('input[type="file"]').find(element=>/image|png|jpe?g|webp/i.test(element.accept||'')),15000);if(!fileInput)return {ok:false,error:'没有找到图片上传入口，请确认已登录小红书创作中心'};
  attach(fileInput,files);
  const title=await waitFor(()=>deepAll('input[placeholder],textarea[placeholder]').find(element=>(element.placeholder||'').includes('标题')),20000);if(!title)return {ok:false,error:'没有找到标题输入框'};reactValue(title,input.title);
  const editor=await waitFor(()=>deepAll('.tiptap.ProseMirror,[contenteditable="true"].ProseMirror,.ql-editor,[contenteditable="true"]').find(element=>element!==title),15000);if(!editor)return {ok:false,error:'没有找到正文输入框'};
  const tags=(input.tags||[]).map(tag=>'#'+String(tag).replace(/^#/,'')).join(' '),body=[input.body,tags].filter(Boolean).join('\n\n');editorValue(editor,body);await sleep(800);
  // Preview URLs alone are not upload receipts. Accept remote images or explicit
  // per-file completion states, including thumbnails outside the visible strip.
  const visible=el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0;
  const uploadBusy=()=>/正在上传|图片上传中|上传中/.test(document.body.innerText||'')||deepAll('[role="progressbar"],[class*="upload"] [class*="loading"],[class*="upload"] [class*="progress"]').some(el=>visible(el)&&!(el.getAttribute?.('aria-valuenow')==='100'));
  let lastUpload;
  function uploadSnapshot(){
   const images=deepAll('.upload-wrapper img,[class*="upload"] img');
   const previews=new Set(),confirmed=new Set();let remote=0,marked=0;
   for(const img of images){
    if(!img.complete||!img.naturalWidth)continue;
    const src=img.currentSrc||img.src||'';if(!src)continue;
    // A file item can contain several copies of its thumbnail.
    const item=img.closest?.('[data-file-id],.el-upload-list__item,.ant-upload-list-item,[class*="upload-item"],[class*="uploadItem"]');
    const key=item||src;previews.add(key);
    const success=img.closest?.('[data-status="success"],[data-status="done"],.el-upload-list__item.is-success,.ant-upload-list-item-done');
    if(/^https?:/.test(src)){if(!confirmed.has(key))remote++;confirmed.add(key);}
    else if(success){if(!confirmed.has(key))marked++;confirmed.add(key);}
   }
   const busy=uploadBusy(),failed=/上传失败|上传异常|图片处理失败/.test(document.body.innerText||'');
   lastUpload={expected:files.length,previews:previews.size,confirmed:confirmed.size,remote,marked,busy,failed};
   window.__pixelMangoXhs.uploadStatus=lastUpload;return lastUpload;
  }
  const uploadDetail=()=>{const s=lastUpload||uploadSnapshot();return '预期 '+s.expected+' 张，识别预览 '+s.previews+' 张，确认完成 '+s.confirmed+' 张（远程 '+s.remote+'，成功标记 '+s.marked+'），'+(s.failed?'页面提示上传失败':s.busy?'页面仍在上传':'未检测到上传中提示');};
  async function waitUploaded(){let stableSince=0;return waitFor(()=>{
   const s=uploadSnapshot();if(s.failed)return 'failed';
   if(s.busy||s.confirmed<files.length){stableSince=0;return false;}
   if(!stableSince)stableSince=Date.now();return Date.now()-stableSince>=3000;
  },Math.max(0,Math.min(120000,deadline-Date.now())),500);}
  const unknown=()=>({ok:false,unknown:true,error:'点击发布后没有收到明确结果，请在小红书页面确认，暂时不要重复发布'});
  for(let attempt=0;attempt<3;attempt++){
   const uploaded=await waitUploaded();if(uploaded!==true)return {ok:false,data:{upload:lastUpload},error:(uploaded==='failed'?'小红书页面提示图片上传失败':'图片上传完成状态未能确认')+'：'+uploadDetail()+'。尚未点击发布，请检查小红书页面后重试'};
   const button=await waitFor(()=>{const item=publishButton();return item&&!item.disabled&&item.getAttribute('aria-disabled')!=='true'&&!item.classList.contains('disabled')?item:null;},15000,500);
   if(!button)return {ok:false,error:'发布按钮不可用，请检查页面上的校验提示'};
   if(Date.now()>=deadline)return {ok:false,error:'等待上传超时，未再次提交，请检查小红书页面'};
   if(uploadBusy()){if(attempt===2)return {ok:false,error:'图片仍在上传，请完成上传后重试'};continue;}
   // Only newly appearing messages may reject this specific submit.
   const alerts=()=>deepAll('[role="alert"],.d-toast,[class*="toast"]').filter(visible).map(text).filter(Boolean);
   const previous=new Set(alerts());button.click();
   const signal=await waitFor(()=>{
    const bodyText=document.body.innerText||'';
    if(/发布成功|笔记已发布|成功发布/.test(bodyText))return 'success-text';
    const current=alerts();for(const old of previous)if(!current.includes(old))previous.delete(old);
    const error=current.find(value=>!previous.has(value)&&!/成功/.test(value));return error?{error}:null;
   },45000,500);
   if(typeof signal==='string')return {ok:true,data:{signal,url:location.href,publishedAt:new Date().toISOString()}};
   if(signal?.error&&/图片上传中[，,]?请稍后|图片正在上传/.test(signal.error)){
    if(attempt===2)return {ok:false,error:'图片仍在上传，已停止自动重试，请检查小红书页面'};
    await sleep(3000);continue;
   }
   if(signal?.error)return {ok:false,unknown:true,error:'小红书提示：'+signal.error+'；请先确认是否已发布，避免重复提交'};
   return unknown();
  }
  return unknown();
 }
 window.__pixelMangoXhs={publish};
})();
