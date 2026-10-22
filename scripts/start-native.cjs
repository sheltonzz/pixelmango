const path=require('node:path');
const fs=require('node:fs');
const direct=path.resolve(__dirname,'../tools/xhs/v2.5.5/xiaohongshu-mcp-windows-direct.exe');
const binary=process.env.XHS_NATIVE_BINARY||(fs.existsSync(direct)?direct:path.resolve(__dirname,'../tools/xhs/v2.5.5/xiaohongshu-mcp-windows-amd64.exe'));
if(!fs.existsSync(binary))throw new Error('请先执行 npm run xhs:install；Linux 请配置 XHS_NATIVE_BINARY 指向已安装的 Linux 可执行文件');
process.env.XHS_NATIVE_BINARY=binary;
process.env.PORT ||= '3001';
require('../server/server');
