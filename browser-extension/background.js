const CREATOR='https://creator.xiaohongshu.com/publish/publish?source=official&target=image';let polling=false;
async function config(){return chrome.storage.local.get(['serverUrl','token']);}
async function request(path,options={}){const cfg=await config();if(!cfg.serverUrl||!cfg.token)throw new Error('浏览器助手尚未配对');const response=await fetch(cfg.serverUrl+path,{...options,headers:{Authorization:'Bearer '+cfg.token,...(options.headers||{})}});if(response.status===204)return null;const payload=await response.json().catch(()=>({}));if(!response.ok||payload.success===false)throw new Error(payload.error||`HTTP ${response.status}`);return payload.data??payload;}
async function progress(id,message){try{await request(`/api/browser-agent/tasks/${id}/progress`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message})});}catch{}}
async function creatorTab(){const tabs=await chrome.tabs.query({url:'https://creator.xiaohongshu.com/*'});let tab=tabs[0];if(!tab)tab=await chrome.tabs.create({url:CREATOR,active:true});else{await chrome.tabs.update(tab.id,{url:CREATOR,active:true});}await new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;chrome.tabs.onUpdated.removeListener(listener);resolve();},listener=(id,info)=>{if(id===tab.id&&info.status==='complete')finish();};chrome.tabs.onUpdated.addListener(listener);setTimeout(finish,20000);});return chrome.tabs.get(tab.id);}
async function imageData(item){const response=await request(item.url);return response;}
async function downloadImage(item){const cfg=await config(),response=await fetch(cfg.serverUrl+item.url,{headers:{Authorization:'Bearer '+cfg.token}});if(!response.ok)throw new Error(`图片下载失败：${response.status}`);const bytes=new Uint8Array(await response.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return {name:item.name,type:response.headers.get('content-type')||item.type||'image/png',base64:btoa(binary)};}
async function execute(task){
 await progress(task.requestId,'正在打开小红书图文创作页');const tab=await creatorTab();
 await waitForCreator(task.requestId,tab.id);
 await progress(task.requestId,'正在下载本次发布图片');const images=[];for(const item of task.input.images)images.push(await downloadImage(item));
 await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',files:['xhs-adapter.js']});
 await progress(task.requestId,'正在上传图片并填写标题、正文');
 let reading=false,lastMessage='';
 const reportUpload=async()=>{
  if(reading)return;reading=true;
  try{
   const snapshot=(await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:()=>window.__pixelMangoXhs?.uploadStatus}))[0]?.result;
   if(!snapshot)return;
   const message='图片上传：预期 '+snapshot.expected+' 张，识别预览 '+snapshot.previews+' 张，确认完成 '+snapshot.confirmed+' 张（远程 '+snapshot.remote+' / 成功标记 '+snapshot.marked+'） · '+(snapshot.failed?'上传失败':snapshot.busy?'上传中':'等待确认');
   if(message!==lastMessage){lastMessage=message;await progress(task.requestId,message);}
  }catch{}finally{reading=false;}
 };
 const timer=setInterval(reportUpload,2000);
 try{
  const result=(await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',args:[task.input,images],func:async(input,files)=>window.__pixelMangoXhs.publish(input,files)}))[0]?.result;
  await reportUpload();return result||{ok:false,error:'浏览器没有返回发布结果'};
 }finally{clearInterval(timer);}

}
// Login redirects replace the document. Probe afresh before injecting the publisher.
async function waitForCreator(taskId,tabId){
 const end=Date.now()+120000;let last='',redirected=false;
 while(Date.now()<end){
  const tab=await chrome.tabs.get(tabId);let state={};
  if(tab.status==='complete'&&tab.url?.startsWith('https://creator.xiaohongshu.com/')){
   try{state=(await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:()=>{
    const all=(selector,root=document)=>{const list=[...root.querySelectorAll(selector)];for(const el of root.querySelectorAll('*'))if(el.shadowRoot)list.push(...all(selector,el.shadowRoot));return list;};
    const ready=all('input[type="file"]').some(el=>/image|png|jpe?g|webp/i.test(el.accept||''));
    const login=/\/login(?:[/?#]|$)/i.test(location.href)||/扫码登录|手机号登录|验证码登录/.test(document.body?.innerText||'');
    return {ready,login,publish:location.pathname.startsWith('/publish/')};
   }}))[0]?.result||{};}catch{/* Navigation may replace the document mid-probe. */}
   if(state.ready&&!state.login)return;
   if(state.publish||state.login)redirected=false;
   else if(state.publish===false&&!redirected){redirected=true;await chrome.tabs.update(tabId,{url:CREATOR,active:true});}
  }
  const message=state.login?'等待登录小红书创作平台：请在已打开的页面完成登录，登录后继续本次发布（最多等待2分钟）':'正在等待小红书图文发布页就绪；如出现登录提示，请先完成登录';
  if(message!==last){last=message;await progress(taskId,message);}
  await new Promise(resolve=>setTimeout(resolve,2000));
 }
 throw new Error('尚未进入小红书图文发布页，请先完成创作平台登录，再返回点击发布。本次未上传图片，也未点击发布。');
}
async function poll(){if(polling)return;polling=true;try{const task=await request('/api/browser-agent/tasks/next?wait=20');if(task){let result;try{result=await execute(task);}catch(error){result={ok:false,error:error.message};}await request(`/api/browser-agent/tasks/${task.requestId}/result`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(result)});}}catch(error){console.warn('[Pixel Mango]',error.message);}finally{polling=false;setTimeout(poll,500);}}
chrome.runtime.onInstalled.addListener(()=>{chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true});chrome.alarms.create('pixel-mango-poll',{periodInMinutes:.5});poll();});
chrome.runtime.onStartup.addListener(()=>{chrome.alarms.create('pixel-mango-poll',{periodInMinutes:.5});poll();});chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='pixel-mango-poll')poll();});chrome.runtime.onMessage.addListener(message=>{if(message?.type==='poll-now')poll();});
poll();
