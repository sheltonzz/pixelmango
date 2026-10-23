'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');

// Deliberately no free-form payload, headers, query, body or exception text.
function createSecurityAudit({directory, identityHash, now = () => new Date(), append = fs.appendFileSync, alert = message => console.error(message)}) {
  fs.mkdirSync(directory, {recursive:true, mode:0o700});
  let healthy = true, lastWrite = null, lastAlert = 0;
  const failures=new Map();
  const clean = (value, limit=128) => String(value || '').replace(/[\r\n\x00-\x1f]/g, '').slice(0,limit);
  function write(event, fields={}) {
    const time = now();
    const record = {time:time.toISOString(), event:clean(event,64), pid:process.pid};
    for (const key of ['requestId','method','route','userId','accountHash','ip','peerIp','outcome']) {
      if (fields[key]) record[key] = clean(fields[key],key==='route'?240:128);
    }
    for (const key of ['status','durationMs']) if (Number.isFinite(fields[key])) record[key] = fields[key];
    try {
      append(path.join(directory,`security-${time.toISOString().slice(0,10)}.jsonl`),JSON.stringify(record)+'\n',{encoding:'utf8',mode:0o600,flag:'a'});
      healthy = true; lastWrite = time.toISOString(); return true;
    } catch {
      healthy = false;
      if (!lastAlert || time.getTime()-lastAlert>=60000) {
        lastAlert=time.getTime();alert('SECURITY_AUDIT_WRITE_FAILED: security log unavailable; check disk and permissions');
      }
      return false;
    }
  }
  function middleware(req,res,next) {
    const start=Date.now(), requestId=crypto.randomUUID();
    res.setHeader('X-Request-ID',requestId);
    let failed=false,completed=false;
    const json=res.json;
    res.json=function(body){if(body?.success===false)failed=true;return json.call(this,body);};
    function complete(aborted) {
      if(completed)return;completed=true;
      // Route templates contain :id instead of private values embedded in URLs.
      const knownPrefix=/^\/(api\/(auth|admin|settings|agents|xhs|browser-agent)|generated)(\/|$)/.exec(req.originalUrl||'');
      const route=typeof req.route?.path==='string'?req.route.path:knownPrefix?'/'+knownPrefix[1]+'/[unmatched]':'unmatched-or-static';
      const status=aborted?499:res.statusCode;
      const ip=net.isIP(req.ip||'')?req.ip:'';
      const peerIp=net.isIP(req.socket?.remoteAddress||'')?req.socket.remoteAddress:'';
      let accountHash;
      if(route==='/api/auth/login' && typeof req.body?.username==='string' && identityHash) {
        accountHash=identityHash(req.body.username.trim().toLowerCase().slice(0,128));
      }
      const event=route.startsWith('/api/auth/')?'authentication':route.startsWith('/api/admin/')?'administration':route.startsWith('/api/settings')?'configuration':status===401||status===403?'access_denied':'http_request';
      write(event,{requestId,method:req.method,route,ip,peerIp,status,accountHash,userId:res.locals.auditUserId||req.authUser?.id,
        outcome:aborted?'aborted':failed||status>=400?'failure':'success',durationMs:Date.now()-start});
      if(ip&&(status===401||status===403||status===429)){
        const timestamp=now().getTime();
        if(failures.size>=5000)for(const [key,value] of failures)if(timestamp-value.since>300000)failures.delete(key);
        const old=failures.get(ip),entry=old&&timestamp-old.since<=300000?old:{since:timestamp,count:0};
        entry.count++;
        if(failures.has(ip)||failures.size<5000)failures.set(ip,entry);
        if(entry.count%10===0){write('repeated_access_failures',{ip,outcome:'alert'});alert('SECURITY_REPEATED_ACCESS_FAILURES: inspect restricted security audit logs');}
      }
    }
    res.once('finish',()=>complete(false));res.once('close',()=>complete(!res.writableFinished));next();
  }
  return {write,middleware,health:()=>({healthy,lastWrite})};
}
module.exports={createSecurityAudit};
