const crypto = require('crypto');
const {dbPath} = require('./data-paths');
console.error(`账户数据库: ${dbPath}`);
if (!require('node:fs').existsSync(dbPath)) { console.error('数据库不存在，请检查 APP_DATA_DIR / APP_DB_PATH；未创建新数据库。'); process.exit(1); }
const billing = require('./billing');

const username=String(process.argv[2]||'').trim();
if(!username){console.error('用法: npm run password:reset -- <用户名>');process.exit(1);}
const user=billing.getUserByUsername(username);
if(!user||user.isGuest){console.error('未找到该正式用户');process.exit(1);}
const temporaryPassword=`Wh-${crypto.randomBytes(8).toString('base64url')}`;
const salt=crypto.randomBytes(16).toString('hex');
const hash=crypto.scryptSync(temporaryPassword,salt,64).toString('hex');
billing.db.prepare('UPDATE users SET password_salt=?,password_hash=?,updated_at=? WHERE id=?').run(salt,hash,new Date().toISOString(),user.id);
console.log(`用户 ${user.username} 的临时密码已生成：${temporaryPassword}`);
console.log('请让用户登录后立即在账户面板修改密码。该临时密码只显示一次。');
