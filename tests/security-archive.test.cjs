const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib');
const {archive,hash}=require('../scripts/archive-security-logs.cjs');
test('security archive roundtrip, checksum, repeat verification and tamper rejection',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pm-archive-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const source=path.join(dir,'source.jsonl'),target=path.join(dir,'security-test.gz');
 fs.writeFileSync(source,'{"event":"test"}\n');await archive(source,'security-test.gz',dir);
 assert.equal(zlib.gunzipSync(fs.readFileSync(target)).toString(),fs.readFileSync(source,'utf8'));
 assert.equal(fs.readFileSync(target+'.sha256','utf8').trim(),await hash(target));
 await archive(source,'security-test.gz',dir);
 fs.appendFileSync(target,'tamper');await assert.rejects(archive(source,'security-test.gz',dir),/verification failed/);
 assert.ok(fs.existsSync(source),'source preserved on failed verification');
});
