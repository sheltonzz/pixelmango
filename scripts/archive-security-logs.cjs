'use strict';
// Run as root via the supplied service. No application credentials are required.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {pipeline}=require('node:stream/promises'),{createGzip}=require('node:zlib');
const SOURCE='/var/www/pixelmango/shared/data/security-logs';
const DEST='/var/log/pixelmango-archive';
const DAY=86400000, KEEP=210*DAY;
const hash=file=>new Promise((resolve,reject)=>{const h=crypto.createHash('sha256'),s=fs.createReadStream(file);s.on('error',reject);s.on('data',c=>h.update(c));s.on('end',()=>resolve(h.digest('hex')));});
async function archive(source,name,directory=DEST){
 const target=path.join(directory,name),sum=target+'.sha256';
 if(fs.existsSync(target)){
   if(!fs.existsSync(sum)||fs.readFileSync(sum,'utf8').trim()!==await hash(target))throw Error('Archive verification failed: '+name);
   return;
 }
 const tmp=target+'.tmp';
 await pipeline(fs.createReadStream(source),createGzip(),fs.createWriteStream(tmp,{mode:0o600}));
 fs.renameSync(tmp,target);fs.writeFileSync(sum,await hash(target)+'\n',{mode:0o600});
}
async function main(){
 if(process.getuid?.()!==0)throw Error('Run as root');
 fs.mkdirSync(DEST,{recursive:true,mode:0o700});
 const now=Date.now(),today=new Date(now).toISOString().slice(0,10);
 // Audit source files are never age-deleted unless their archive verifies first.
 for(const name of fs.readdirSync(SOURCE)){
  const match=/^security-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name);if(!match||match[1]>=today)continue;
  const file=path.join(SOURCE,name);if(fs.lstatSync(file).isSymbolicLink())throw Error('Unexpected audit symlink');
  await archive(file,name+'.gz');
  if(now-Date.parse(match[1]+'T00:00:00Z')>KEEP+DAY)fs.unlinkSync(file);
 }
 // Save whole system journal (includes SSH, service failures and kernel events).
 // Overlap/backfill seven days after timer downtime; missing older gaps require investigation.
 for(let offset=7;offset>=1;offset--){
  const day=new Date(now-offset*DAY).toISOString().slice(0,10),end=day+' 23:59:59.999999 UTC';
  const name='journal-'+day+'.jsonl.gz';
  if(fs.existsSync(path.join(DEST,name))){await archive('',name);continue;}
  const temp=path.join(DEST,'journal-export.tmp'),fd=fs.openSync(temp,'w',0o600);
  try{execFileSync('journalctl',['--since',day+' 00:00:00 UTC','--until',end,'--output=json','--no-pager'],{stdio:['ignore',fd,'pipe']});}finally{fs.closeSync(fd);}
  await archive(temp,name);fs.unlinkSync(temp);
 }
 // Copy rotated Nginx logs into a root-only archive, outside logrotate control.
 const nginx='/var/log/pixelmango-nginx';
 for(const name of fs.readdirSync(nginx)){
  if(!/^[a-z-]+\.log-\d{8}(\.gz)?$/.test(name))continue;
  const file=path.join(nginx,name);if(fs.lstatSync(file).isSymbolicLink())throw Error('Unexpected nginx symlink');
  await archive(file,'nginx-'+name+'.gz');
 }
 // Retain archives at least 210 days from creation (not source timestamps).
 for(const name of fs.readdirSync(DEST)){
  if(!/^(security-|journal-|nginx-).+\.gz$/.test(name))continue;
  const file=path.join(DEST,name);if(now-fs.statSync(file).mtimeMs>KEEP){fs.unlinkSync(file);fs.unlinkSync(file+'.sha256');}
 }
 const disk=fs.statfsSync(DEST),free=disk.bavail*disk.bsize,total=disk.blocks*disk.bsize;
 if(free<2*1024**3||free/total<0.2)throw Error('SECURITY_LOG_DISK_LOW: expand disk or move archives; do not delete logs under retention');
 const audit=path.join(SOURCE,'security-'+today+'.jsonl');
 if(!fs.existsSync(audit)||now-fs.statSync(audit).mtimeMs>5*60000)throw Error('SECURITY_AUDIT_STALE: no recent audit heartbeat');
 fs.writeFileSync(path.join(DEST,'last-success'),new Date().toISOString()+'\n',{mode:0o600});
 console.log('Security archive verified; retention minimum 210 days.');
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={archive,hash};
