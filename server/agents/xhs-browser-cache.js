const fs=require('node:fs');
const path=require('node:path');
// Only immutable browser distribution files are shared, never the enclosing user cache.
function linkTree(source,target,root=source){
  fs.mkdirSync(target,{recursive:true,mode:0o700});
  for(const entry of fs.readdirSync(source,{withFileTypes:true})){
    const from=path.join(source,entry.name),to=path.join(target,entry.name);
    if(entry.isDirectory())linkTree(from,to,root);
    else if(entry.isFile()){
      try{fs.linkSync(from,to);}catch(error){if(error.code==='EXDEV')fs.copyFileSync(from,to);else throw error;}
    }else if(entry.isSymbolicLink()){
      const link=fs.readlinkSync(from);
      const relative=path.relative(root,path.resolve(source,link));
      if(path.isAbsolute(link)||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw new Error('浏览器安装文件包含越界符号链接');
      fs.symlinkSync(link,to);
    }
  }
}
function seedBrowser(source,target){
  if(!fs.existsSync(source)||fs.existsSync(target))return false;
  const temp=target+'.prepare-'+require('node:crypto').randomUUID();
  try{linkTree(source,temp);fs.renameSync(temp,target);return true;}
  finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports={seedBrowser};
