const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {createSecurityAudit}=require('../server/security-audit');
function fixture(t,options={}){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'pm-audit-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 return {directory,audit:createSecurityAudit({directory,identityHash:()=> 'hashed-account',...options}),records:()=>fs.readdirSync(directory).flatMap(f=>fs.readFileSync(path.join(directory,f),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse))};
}
function request(audit,{route='/api/auth/login',status=401,body={password:'SECRET',username:'private-name'},result={success:false},ip='127.0.0.1'}={}){
 const req={method:'POST',originalUrl:'/api/auth/login?token=SECRET',route:route?{path:route}:undefined,body,ip,socket:{remoteAddress:'127.0.0.1'},headers:{authorization:'SECRET',cookie:'SECRET'}};
 const res=new EventEmitter();Object.assign(res,{locals:{},statusCode:status,setHeader(){},json(value){return value;}});
 audit.middleware(req,res,()=>{});res.json(result);res.emit('finish');res.emit('close');
}
test('audit records auth failure once without credentials, query, username or response body',t=>{
 const f=fixture(t);request(f.audit);const rows=f.records();assert.equal(rows.length,1);assert.equal(rows[0].event,'authentication');assert.equal(rows[0].accountHash,'hashed-account');assert.equal(rows[0].outcome,'failure');assert.doesNotMatch(JSON.stringify(rows),/SECRET|private-name|password|authorization|cookie/);
});
test('business failure with HTTP 200, early denial, user attribution and abort',t=>{
 const f=fixture(t);request(f.audit,{status:200});assert.equal(f.records()[0].outcome,'failure');
 request(f.audit,{route:null});assert.equal(f.records()[1].route,'/api/auth/[unmatched]');
 const res=new EventEmitter();Object.assign(res,{locals:{auditUserId:'user1'},statusCode:200,setHeader(){},json(v){return v;}});
 f.audit.middleware({method:'POST',route:{path:'/api/settings'},ip:'127.0.0.1',socket:{}},res,()=>{});res.emit('close');assert.equal(f.records()[2].status,499);assert.equal(f.records()[2].userId,'user1');
});
test('write failure degrades health, alerts and recovers; unknown payload keys are excluded',t=>{
 let fail=true;const alerts=[];const f=fixture(t,{append(...args){if(fail)throw Error('private error');fs.appendFileSync(...args);},alert:m=>alerts.push(m)});
 assert.equal(f.audit.write('check',{apiKey:'SECRET'}),false);assert.equal(f.audit.health().healthy,false);assert.equal(alerts.length,1);
 fail=false;f.audit.write('check',{apiKey:'SECRET'});assert.equal(f.audit.health().healthy,true);assert.doesNotMatch(JSON.stringify(f.records()),/SECRET/);
});
test('daily rollover retains old logs and repeated auth failures raise an alert',t=>{
 let date=new Date('2026-01-01T12:00:00Z');const alerts=[];const f=fixture(t,{now:()=>date,alert:m=>alerts.push(m)});
 f.audit.write('service_start');date=new Date('2026-10-23T12:00:00Z');for(let i=0;i<10;i++)request(f.audit);
 assert.equal(fs.readdirSync(f.directory).length,2);assert.ok(f.records().some(r=>r.event==='repeated_access_failures'));assert.equal(alerts.length,1);
});
