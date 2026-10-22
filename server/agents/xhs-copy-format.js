// Format-only cleanup; sourceNote remains the original upload.
function clean(body){return String(body||'').replace(/\r\n?/g,'\n').trim().replace(/\n[ \t]*\n+/g,'\n');}
module.exports={clean};
