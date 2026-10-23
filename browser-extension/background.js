const CREATOR='https://creator.xiaohongshu.com/publish/publish?source=official&target=image';
let polling=false,activeRun=null;

async function config(){return chrome.storage.local.get(['serverUrl','token']);}
async function request(path,options={}){
 const cfg=await config();
 if(!cfg.serverUrl||!cfg.token)throw new Error('浏览器助手尚未配对');
 const response=await fetch(cfg.serverUrl+path,{...options,headers:{Authorization:'Bearer '+cfg.token,...(options.headers||{})}});
 if(response.status===204)return null;
 const payload=await response.json().catch(()=>({}));
 if(!response.ok||payload.success===false)throw new Error(payload.error||`HTTP ${response.status}`);
 return payload.data??payload;
}
async function saveState(value){
 const previous=(await chrome.storage.local.get('assistantState')).assistantState||{};
 const assistantState={...previous,...value,updatedAt:new Date().toISOString()};
 await chrome.storage.local.set({assistantState});
 try{await chrome.runtime.sendMessage({type:'assistant-state',state:assistantState});}catch{}
 return assistantState;
}
async function progress(id,message,stage='working'){
 await saveState({requestId:id,stage,message,active:!['done','failed','unknown'].includes(stage)});
 try{await request(`/api/browser-agent/tasks/${id}/progress`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message,stage})});}catch{}
}
async function creatorTab({reset=true}={}){
 const tabs=await chrome.tabs.query({url:'https://creator.xiaohongshu.com/*'});let tab=tabs[0];
 if(!tab)tab=await chrome.tabs.create({url:CREATOR,active:true});
 else if(reset)await chrome.tabs.update(tab.id,{url:CREATOR,active:true});
 else await chrome.tabs.update(tab.id,{active:true});
 if((await chrome.tabs.get(tab.id)).status!=='complete')await new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;chrome.tabs.onUpdated.removeListener(listener);resolve();},listener=(id,info)=>{if(id===tab.id&&info.status==='complete')finish();};chrome.tabs.onUpdated.addListener(listener);setTimeout(finish,20000);});
 return chrome.tabs.get(tab.id);
}
async function downloadImage(item){
 const cfg=await config(),response=await fetch(cfg.serverUrl+item.url,{headers:{Authorization:'Bearer '+cfg.token}});
 if(!response.ok)throw new Error(`图片下载失败：${response.status}`);
 const bytes=new Uint8Array(await response.arrayBuffer());let binary='';
 for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
 return {name:item.name,type:response.headers.get('content-type')||item.type||'image/png',base64:btoa(binary)};
}
async function adapterSnapshot(tabId){
 try{return (await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:()=>({status:window.__pixelMangoXhs?.status||null,inspection:window.__pixelMangoXhs?.inspect?.()||null})}))[0]?.result||null;}catch{return null;}
}
async function execute(task){
 await progress(task.requestId,'正在打开小红书图文创作页','opening');
 const tab=await creatorTab();activeRun={requestId:task.requestId,tabId:tab.id};
 await waitForCreator(task.requestId,tab.id);
 await progress(task.requestId,'正在下载本次发布图片','downloading');
 const images=[];for(const item of task.input.images)images.push(await downloadImage(item));
 await progress(task.requestId,'正在检查发布页面','preparing');
 await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',files:['xhs-adapter.js']});
 let reading=false,lastKey='';
 const report=async()=>{
  if(reading)return;reading=true;
  try{
   const snapshot=await adapterSnapshot(tab.id),status=snapshot?.status;
   if(!status)return;
   const key=JSON.stringify([status.stage,status.message,status.upload]);
   if(key!==lastKey){lastKey=key;await progress(task.requestId,status.message||'正在处理发布任务',status.stage||'working');}
  }finally{reading=false;}
 };
 const timer=setInterval(report,1200);
 try{
  const result=(await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',args:[task.input,images],func:async(input,files)=>window.__pixelMangoXhs.publish(input,files)}))[0]?.result;
  await report();return result||{ok:false,unknown:true,error:'浏览器没有返回发布结果，请在小红书核对，勿重复发布'};
 }catch(error){return {ok:false,unknown:true,error:'发布页面连接中断，请在小红书核对是否已发布：'+error.message};
 }finally{clearInterval(timer);activeRun=null;}
}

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
   }}))[0]?.result||{};}catch{}
   if(state.ready&&!state.login)return;
   if(state.publish||state.login)redirected=false;
   else if(state.publish===false&&!redirected){redirected=true;await chrome.tabs.update(tabId,{url:CREATOR,active:true});}
  }
  const message=state.login?'等待登录小红书创作平台，登录后将自动继续':'正在等待小红书图文发布页就绪';
  if(message!==last){last=message;await progress(taskId,message,state.login?'waiting_login':'opening');}
  await new Promise(resolve=>setTimeout(resolve,2000));
 }
 throw Object.assign(new Error('尚未进入小红书图文发布页，请先完成创作平台登录，再点击“继续本次发布”。本次未上传图片，也未点击发布。'),{retryable:true});
}
async function poll(){
 if(polling)return;polling=true;
 try{
  const task=await request('/api/browser-agent/tasks/next?wait=20');
  if(task){let result;try{result=await execute(task);}catch(error){activeRun=null;result={ok:false,retryable:error.retryable===true,error:error.message};}
   const stage=result.ok?'done':result.unknown?'unknown':result.retryable?'paused':'failed';
   await progress(task.requestId,result.ok?'发布完成':result.error||'发布失败',stage);
   await request(`/api/browser-agent/tasks/${task.requestId}/result`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(result)});
  }
 }catch(error){console.warn('[Pixel Mango]',error.message);}
 finally{polling=false;setTimeout(poll,500);}
}
async function inspectNow(){
 const tab=await creatorTab({reset:false});
 if(!(await adapterSnapshot(tab.id))?.inspection)try{await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',files:['xhs-adapter.js']});}catch{}
 const snapshot=await adapterSnapshot(tab.id),inspection=snapshot?.inspection;
 if(!inspection)return saveState({stage:'idle',message:'未能读取小红书发布页，请刷新页面后重试',active:false});
 const message=inspection.login?'小红书账号尚未登录':inspection.publishPage?inspection.publishReady?'发布页已就绪，可以继续本次发布':'发布页已打开，请等待图片或内容就绪':'当前不是小红书图文发布页';
 const previous=(await chrome.storage.local.get('assistantState')).assistantState||{};
 return saveState({stage:previous.requestId?previous.stage:inspection.login?'waiting_login':'inspected',message,inspection,active:Boolean(activeRun)});
}
chrome.runtime.onInstalled.addListener(()=>{chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true});chrome.alarms.create('pixel-mango-poll',{periodInMinutes:.5});poll();});
chrome.runtime.onStartup.addListener(()=>{chrome.alarms.create('pixel-mango-poll',{periodInMinutes:.5});poll();});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='pixel-mango-poll')poll();});
chrome.runtime.onMessage.addListener((message,_sender,sendResponse)=>{
 const action=async()=>{
  if(message?.type==='poll-now'){poll();return {ok:true};}
  if(message?.type==='resume-current'){
   const state=(await chrome.storage.local.get('assistantState')).assistantState||{};
   if(state.stage!=='paused'||!state.requestId)throw new Error('当前任务不可继续，请查看发布状态');
   await request(`/api/browser-agent/tasks/${state.requestId}/resume`,{method:'POST'});
   await saveState({stage:'checking',message:'正在继续本次发布',active:true});poll();return {ok:true};
  }
  if(message?.type==='open-creator'){await creatorTab({reset:false});return {ok:true};}
  if(message?.type==='inspect-now'){return {ok:true,state:await inspectNow()};}
  return {ok:false};
 };
 action().then(sendResponse).catch(error=>sendResponse({ok:false,error:error.message}));return true;
});
poll();
