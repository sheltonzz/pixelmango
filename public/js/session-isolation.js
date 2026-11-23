// A new login/logout invalidates every open tab and its in-flight preview state.
(() => {
 const key='pm-session-change';let initial;try{initial=localStorage.getItem(key);}catch{}
 let leaving=false;
 function reset(){if(leaving)return;leaving=true;document.documentElement.style.visibility='hidden';location.reload();}
 window.addEventListener('storage',e=>{if(e.key===key&&e.newValue!==initial)reset();});
 window.addEventListener('pageshow',e=>{if(e.persisted)reset();});
 window.addEventListener('focus',()=>{try{if(localStorage.getItem(key)!==initial)reset();}catch{}});
 const original=window.fetch.bind(window);
 window.fetch=async function(input,options){
  const response=await original(input,options);
  const url=new URL(typeof input==='string'?input:input.url,location.href);
  if(url.origin===location.origin&&/^\/api\/auth\/(login|logout|register)$/.test(url.pathname)&&response.ok){
   const result=await response.clone().json().catch(()=>null);
   if(result?.success&&(url.pathname!=='/api/auth/register'||result.autoLogin)){
    try{localStorage.setItem(key,Date.now()+'-'+Math.random());}catch{}
    if(url.pathname==='/api/auth/register'){
     leaving=true;
     location.replace('/');
    }else reset();
    // Do not let old page callbacks render after an account transition.
    return new Promise(()=>{});
   }
  }
  return response;
 };
})();
