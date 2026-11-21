const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const {resolveDataPaths}=require('../server/data-paths');
test('account database follows data directory unless explicitly overridden',()=>{
 const root=path.resolve(__dirname,'../server/data');
 assert.deepEqual(resolveDataPaths({}),{dataDir:root,dbPath:path.join(root,'app.db')});
 const dataDir=path.resolve('custom-data'),dbPath=path.resolve('separate/accounts.db');
 assert.deepEqual(resolveDataPaths({APP_DATA_DIR:dataDir}),{dataDir,dbPath:path.join(dataDir,'app.db')});
 assert.deepEqual(resolveDataPaths({APP_DATA_DIR:dataDir,APP_DB_PATH:dbPath}),{dataDir,dbPath});
});
test('billing creates its database inside the configured data directory',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pm-paths-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const data=path.join(dir,'nested'),env={...process.env,APP_DATA_DIR:data};delete env.APP_DB_PATH;
 const result=spawnSync(process.execPath,['-e',"require('./server/billing').db.close()"],{cwd:path.resolve(__dirname,'..'),env,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);assert.ok(fs.existsSync(path.join(data,'app.db')));
});
test('password reset reports its target and never creates a missing database',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pm-reset-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const dbPath=path.join(dir,'missing.db');const result=spawnSync(process.execPath,['server/reset-user-password.js','missing-user'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,APP_DB_PATH:dbPath},encoding:'utf8'});
 assert.equal(result.status,1);assert.ok(result.stderr.includes(dbPath));assert.match(result.stderr,/数据库不存在/);assert.equal(fs.existsSync(dbPath),false);
});
