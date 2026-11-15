const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.APP_DB_PATH ? path.resolve(process.env.APP_DB_PATH) : path.join(__dirname, 'data', 'app.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
db.exec(`
 CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_salt TEXT, password_hash TEXT, encrypted_config TEXT,
  is_guest INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT,
  email TEXT, phone TEXT, registration_ip_hash TEXT, registration_device_hash TEXT
 );
 CREATE TABLE IF NOT EXISTS guest_sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, fingerprint_hash TEXT,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
 );
 CREATE TABLE IF NOT EXISTS wallets (
  user_id TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
 );
 CREATE TABLE IF NOT EXISTS credit_transactions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, amount INTEGER NOT NULL,
  type TEXT NOT NULL, status TEXT NOT NULL, feature TEXT, reservation_id TEXT,
  order_id TEXT, balance_after INTEGER NOT NULL, created_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
 );
 CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_reservation_type ON credit_transactions(reservation_id,type) WHERE reservation_id IS NOT NULL;
 CREATE TABLE IF NOT EXISTS usage_records (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, feature TEXT NOT NULL,
  cost INTEGER NOT NULL, status TEXT NOT NULL, reservation_id TEXT,
  created_at TEXT NOT NULL, completed_at TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
 );
 CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, credits INTEGER NOT NULL,
  price_cents INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0
 );
 CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, order_no TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL,
  product_id TEXT NOT NULL, amount_cents INTEGER NOT NULL, credits INTEGER NOT NULL,
  status TEXT NOT NULL, payment_method TEXT, created_at TEXT NOT NULL, paid_at TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(product_id) REFERENCES products(id)
 );
 CREATE TABLE IF NOT EXISTS payment_callbacks (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL, provider TEXT NOT NULL,
  payload TEXT, processed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
  FOREIGN KEY(order_id) REFERENCES orders(id)
 );
 CREATE TABLE IF NOT EXISTS redemption_codes (
  id TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, credits INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  redeemed_by TEXT, redeemed_at TEXT,
  FOREIGN KEY(redeemed_by) REFERENCES users(id)
 );
 CREATE INDEX IF NOT EXISTS idx_redemption_codes_status ON redemption_codes(status,expires_at);
 CREATE TABLE IF NOT EXISTS email_verifications (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  verified_at TEXT, created_at TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS idx_email_verifications_email ON email_verifications(email,created_at);
 CREATE TABLE IF NOT EXISTS registration_bonus_claims (
  device_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, claimed_at TEXT NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
 );
`);

function ensureColumn(table, column, definition) {
 const columns=db.prepare(`PRAGMA table_info(${table})`).all();
 if(!columns.some(item=>item.name===column))db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
ensureColumn('users','email','TEXT');
ensureColumn('users','phone','TEXT');
ensureColumn('users','registration_ip_hash','TEXT');
ensureColumn('users','registration_device_hash','TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email COLLATE NOCASE) WHERE email IS NOT NULL;');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone IS NOT NULL;');

ensureColumn('products','validity_days','INTEGER');
ensureColumn('orders','validity_days','INTEGER');
ensureColumn('orders','provider_trade_no','TEXT');
ensureColumn('orders','payment_app_id','TEXT');
ensureColumn('orders','payment_seller_id','TEXT');
ensureColumn('orders','payment_environment','TEXT');
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_provider_trade ON orders(provider_trade_no) WHERE provider_trade_no IS NOT NULL");
db.exec(`CREATE TABLE IF NOT EXISTS membership_lots (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), order_id TEXT UNIQUE REFERENCES orders(id),
 remaining INTEGER NOT NULL CHECK(remaining>=0), expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_membership_expiry ON membership_lots(user_id,expires_at);
CREATE TABLE IF NOT EXISTS credit_allocations (
 reservation_id TEXT NOT NULL, lot_id TEXT NOT NULL REFERENCES membership_lots(id), amount INTEGER NOT NULL,
 PRIMARY KEY(reservation_id,lot_id)
);`);
const productSeed = [
 ['monthly_500','月度体验会员',500,4900,0],
 ['monthly_1000','月度会员',1000,9900,1],
 ['monthly_2500','月度进阶会员',2500,19900,2]
];
db.exec("UPDATE products SET active=0 WHERE id NOT IN ('monthly_500','monthly_1000','monthly_2500')");
const seedProduct = db.prepare(`INSERT INTO products(id,name,credits,price_cents,active,sort_order,validity_days)
 VALUES(?,?,?,?,1,?,30) ON CONFLICT(id) DO UPDATE SET name=excluded.name,credits=excluded.credits,
 price_cents=excluded.price_cents,active=1,sort_order=excluded.sort_order,validity_days=30`);
for (const item of productSeed) seedProduct.run(...item);

function now() { return new Date().toISOString(); }
function parseConfig(value) { try { return value ? JSON.parse(value) : null; } catch { return null; } }
function serializeConfig(value) { return value ? JSON.stringify(value) : null; }
function rowToUser(row) {
 if (!row) return null;
 return { id:row.id, username:row.username, passwordSalt:row.password_salt, passwordHash:row.password_hash,
  encryptedConfig:parseConfig(row.encrypted_config), isGuest:Boolean(row.is_guest), createdAt:row.created_at, updatedAt:row.updated_at,
  email:row.email||'',phone:row.phone||'',registrationIpHash:row.registration_ip_hash||'',registrationDeviceHash:row.registration_device_hash||'' };
}
function listUsers() { return db.prepare('SELECT * FROM users ORDER BY created_at').all().map(rowToUser); }
function getUser(id) { return rowToUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)); }
function getUserByUsername(username) { return rowToUser(db.prepare('SELECT * FROM users WHERE username=? COLLATE NOCASE').get(username)); }
function saveUsers(users) {
 const upsert = db.prepare(`INSERT INTO users(id,username,password_salt,password_hash,encrypted_config,is_guest,created_at,updated_at,email,phone,registration_ip_hash,registration_device_hash)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username,password_salt=excluded.password_salt,
  password_hash=excluded.password_hash,encrypted_config=excluded.encrypted_config,is_guest=excluded.is_guest,updated_at=excluded.updated_at,
  email=COALESCE(excluded.email,users.email),phone=COALESCE(excluded.phone,users.phone),registration_ip_hash=COALESCE(excluded.registration_ip_hash,users.registration_ip_hash),registration_device_hash=COALESCE(excluded.registration_device_hash,users.registration_device_hash)`);
 db.exec('BEGIN IMMEDIATE');
 try {
  for (const user of users) {
   upsert.run(user.id,user.username,user.passwordSalt||null,user.passwordHash||null,serializeConfig(user.encryptedConfig),user.isGuest?1:0,user.createdAt||now(),user.updatedAt||null,user.email||null,user.phone||null,user.registrationIpHash||null,user.registrationDeviceHash||null);
   db.prepare('INSERT OR IGNORE INTO wallets(user_id,balance,updated_at) VALUES(?,?,?)').run(user.id,user.isGuest?10:0,now());
  }
  db.exec('COMMIT');
 } catch (error) { db.exec('ROLLBACK'); throw error; }
}
function migrateUsers(users) { if (db.prepare('SELECT COUNT(*) count FROM users').get().count === 0 && users.length) saveUsers(users); }
function createGuest(fingerprintHash) {
 if(fingerprintHash){const existing=db.prepare(`SELECT u.* FROM guest_sessions g JOIN users u ON u.id=g.user_id
  WHERE g.fingerprint_hash=? AND g.expires_at>? ORDER BY g.created_at DESC LIMIT 1`).get(fingerprintHash,now());if(existing)return rowToUser(existing);}
 const userId=crypto.randomUUID(), guestId=crypto.randomUUID(), created=now(), expires=new Date(Date.now()+30*86400000).toISOString();
 db.exec('BEGIN IMMEDIATE');
 try {
  db.prepare('INSERT INTO users(id,username,is_guest,created_at) VALUES(?,?,1,?)').run(userId,`访客-${userId.slice(0,8)}`,created);
  db.prepare('INSERT INTO guest_sessions(id,user_id,fingerprint_hash,created_at,expires_at) VALUES(?,?,?,?,?)').run(guestId,userId,fingerprintHash||null,created,expires);
  db.prepare('INSERT INTO wallets(user_id,balance,updated_at) VALUES(?,?,?)').run(userId,10,created);
  db.prepare('INSERT INTO credit_transactions(id,user_id,amount,type,status,feature,balance_after,created_at) VALUES(?,?,?,?,?,?,?,?)')
   .run(crypto.randomUUID(),userId,10,'grant','settled','guest_trial',10,created);
  db.exec('COMMIT'); return getUser(userId);
 } catch(error) { db.exec('ROLLBACK'); throw error; }
}
// Savepoints allow expiry to run within purchase, consumption and refund transactions.
function expireCredits(userId) {
 db.exec('SAVEPOINT credit_expiry');
 try {
  for(const lot of db.prepare('SELECT * FROM membership_lots WHERE user_id=? AND expires_at<=? AND remaining>0').all(userId,now())){
   db.prepare('UPDATE wallets SET balance=balance-?,updated_at=? WHERE user_id=?').run(lot.remaining,now(),userId);
   db.prepare('UPDATE membership_lots SET remaining=0 WHERE id=?').run(lot.id);
   const balance=db.prepare('SELECT balance FROM wallets WHERE user_id=?').get(userId).balance;
   db.prepare('INSERT INTO credit_transactions(id,user_id,amount,type,status,feature,order_id,balance_after,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(crypto.randomUUID(),userId,-lot.remaining,'expire','settled','membership_expiry',lot.order_id,balance,now());
  }
  db.exec('RELEASE credit_expiry');
 }catch(error){db.exec('ROLLBACK TO credit_expiry; RELEASE credit_expiry');throw error;}
}
function wallet(userId) {
 expireCredits(userId);
 const result=db.prepare('SELECT balance,updated_at FROM wallets WHERE user_id=?').get(userId)||{balance:0,updated_at:null};
 const memberships=db.prepare('SELECT order_id,remaining,expires_at FROM membership_lots WHERE user_id=? AND expires_at>? ORDER BY expires_at,id').all(userId,now());
 return {...result,memberships,permanent_balance:result.balance-memberships.reduce((sum,lot)=>sum+lot.remaining,0)};
}
function ensureWallet(userId, initial=0) { db.prepare('INSERT OR IGNORE INTO wallets(user_id,balance,updated_at) VALUES(?,?,?)').run(userId,initial,now()); return wallet(userId); }
function grantRegistrationCredits(userId, credits=100) {
 const amount=Math.max(0,Number.parseInt(credits,10)||0),created=now();
 if(!amount)return wallet(userId);
 db.exec('BEGIN IMMEDIATE');
 try {
  ensureWallet(userId,0);
  const granted=db.prepare("SELECT 1 FROM credit_transactions WHERE user_id=? AND type='grant' AND feature='registration_bonus' LIMIT 1").get(userId);
  if(!granted){
   db.prepare('UPDATE wallets SET balance=balance+?,updated_at=? WHERE user_id=?').run(amount,created,userId);
   const balance=wallet(userId).balance;
   db.prepare('INSERT INTO credit_transactions(id,user_id,amount,type,status,feature,balance_after,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(crypto.randomUUID(),userId,amount,'grant','settled','registration_bonus',balance,created);
  }
  db.exec('COMMIT');return wallet(userId);
 } catch(error){db.exec('ROLLBACK');throw error;}
}
function claimRegistrationBonus(userId, deviceHash, credits=100) {
 if(!deviceHash)return {granted:false,wallet:wallet(userId)};
 const created=now();
 db.exec('BEGIN IMMEDIATE');
 try{
  const existing=db.prepare('SELECT user_id FROM registration_bonus_claims WHERE device_hash=?').get(deviceHash);
  if(existing){db.exec('COMMIT');return {granted:false,wallet:wallet(userId)};}
  db.prepare('INSERT INTO registration_bonus_claims(device_hash,user_id,claimed_at) VALUES(?,?,?)').run(deviceHash,userId,created);
  db.exec('COMMIT');
  return {granted:true,wallet:grantRegistrationCredits(userId,credits)};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
function registrationIpStatus(ipHash) {
 if(!ipHash)return {allowed:false,error:'无法识别注册网络，请稍后重试'};
 const dayAgo=new Date(Date.now()-86400000).toISOString(),monthAgo=new Date(Date.now()-30*86400000).toISOString();
 const recent24=db.prepare('SELECT COUNT(*) count FROM users WHERE is_guest=0 AND registration_ip_hash=? AND created_at>=?').get(ipHash,dayAgo).count;
 const recent30=db.prepare('SELECT COUNT(*) count FROM users WHERE is_guest=0 AND registration_ip_hash=? AND created_at>=?').get(ipHash,monthAgo).count;
 if(recent24>=1)return {allowed:false,error:'当前网络24小时内已注册过正式账户'};
 if(recent30>=3)return {allowed:false,error:'当前网络30天内注册账户已达上限'};
 return {allowed:true,recent24,recent30};
}
function createEmailVerification(email, codeHash, expiresAt) {
 db.prepare('DELETE FROM email_verifications WHERE email=? AND verified_at IS NULL').run(email);
 const id=crypto.randomUUID();
 db.prepare('INSERT INTO email_verifications(id,email,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)').run(id,email,codeHash,expiresAt,now());
 return id;
}
function consumeEmailVerification(email, codeHash) {
 const record=db.prepare('SELECT * FROM email_verifications WHERE email=? AND verified_at IS NULL ORDER BY created_at DESC LIMIT 1').get(email);
 if(!record)throw new Error('请先获取邮箱验证码');
 if(new Date(record.expires_at).getTime()<=Date.now())throw new Error('邮箱验证码已过期，请重新获取');
 if(record.attempts>=5)throw new Error('验证码错误次数过多，请重新获取');
 if(record.code_hash!==codeHash){db.prepare('UPDATE email_verifications SET attempts=attempts+1 WHERE id=?').run(record.id);throw new Error('邮箱验证码不正确');}
 db.prepare('UPDATE email_verifications SET verified_at=? WHERE id=?').run(now(),record.id);
 return true;
}
function reserveCredits(userId, cost, feature) {
 if (!cost) return null;
 if(!Number.isSafeInteger(cost)||cost<0)throw new Error('积分费用必须为正整数');
 const reservationId=crypto.randomUUID(), usageId=crypto.randomUUID(), created=now();
 db.exec('BEGIN IMMEDIATE');
 try {
  ensureWallet(userId,0);
  const result=db.prepare('UPDATE wallets SET balance=balance-?,updated_at=? WHERE user_id=? AND balance>=?').run(cost,created,userId,cost);
  if (!result.changes) { const balance=wallet(userId).balance; throw Object.assign(new Error(`积分不足：本次需要 ${cost} 积分，当前剩余 ${balance} 积分`),{code:'INSUFFICIENT_CREDITS',status:402}); }
  let remaining=cost;
  for(const lot of db.prepare('SELECT * FROM membership_lots WHERE user_id=? AND remaining>0 AND expires_at>? ORDER BY expires_at,id').all(userId,created)){
   const amount=Math.min(remaining,lot.remaining);if(!amount)break;
   db.prepare('UPDATE membership_lots SET remaining=remaining-? WHERE id=?').run(amount,lot.id);
   db.prepare('INSERT INTO credit_allocations(reservation_id,lot_id,amount) VALUES(?,?,?)').run(reservationId,lot.id,amount);
   remaining-=amount;
  }
  const balance=wallet(userId).balance;
  db.prepare('INSERT INTO credit_transactions(id,user_id,amount,type,status,feature,reservation_id,balance_after,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
   .run(crypto.randomUUID(),userId,-cost,'consume','reserved',feature,reservationId,balance,created);
  db.prepare('INSERT INTO usage_records(id,user_id,feature,cost,status,reservation_id,created_at) VALUES(?,?,?,?,?,?,?)')
   .run(usageId,userId,feature,cost,'reserved',reservationId,created);
  db.exec('COMMIT'); return {reservationId,userId,cost,feature};
 } catch(error) { db.exec('ROLLBACK'); throw error; }
}
function settleCredits(reservation, success) {
 if (!reservation) return;
 db.exec('BEGIN IMMEDIATE');
 try {
  const existing=db.prepare('SELECT * FROM usage_records WHERE reservation_id=?').get(reservation.reservationId);
  if(!existing||existing.status!=='reserved'){db.exec('COMMIT');return;}
  reservation={reservationId:existing.reservation_id,userId:existing.user_id,cost:existing.cost,feature:existing.feature};
  if (success) {
   db.prepare("UPDATE credit_transactions SET status='settled' WHERE reservation_id=? AND type='consume'").run(reservation.reservationId);
   db.prepare("UPDATE usage_records SET status='settled',completed_at=? WHERE reservation_id=?").run(now(),reservation.reservationId);
  } else {
   db.prepare('UPDATE wallets SET balance=balance+?,updated_at=? WHERE user_id=?').run(reservation.cost,now(),reservation.userId);
   for(const allocation of db.prepare('SELECT * FROM credit_allocations WHERE reservation_id=?').all(reservation.reservationId)){
    db.prepare('UPDATE membership_lots SET remaining=remaining+? WHERE id=?').run(allocation.amount,allocation.lot_id);
   }
   const balance=db.prepare('SELECT balance FROM wallets WHERE user_id=?').get(reservation.userId).balance;
   db.prepare("UPDATE credit_transactions SET status='refunded' WHERE reservation_id=? AND type='consume'").run(reservation.reservationId);
   db.prepare('INSERT INTO credit_transactions(id,user_id,amount,type,status,feature,reservation_id,balance_after,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(crypto.randomUUID(),reservation.userId,reservation.cost,'refund','settled',reservation.feature,reservation.reservationId,balance,now());
   db.prepare("UPDATE usage_records SET status='refunded',completed_at=? WHERE reservation_id=?").run(now(),reservation.reservationId);
  }
  expireCredits(reservation.userId);
  db.exec('COMMIT');
 } catch(error) { db.exec('ROLLBACK'); throw error; }
}
function transactions(userId, limit=20) { expireCredits(userId);return db.prepare('SELECT * FROM credit_transactions WHERE user_id=? ORDER BY created_at DESC LIMIT ?').all(userId,Math.min(100,Math.max(1,limit))); }
function products() { return db.prepare('SELECT id,name,credits,price_cents,validity_days FROM products WHERE active=1 ORDER BY sort_order').all(); }
function createOrder(userId, productId) {
 const product=db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(productId); if(!product) throw new Error('积分套餐不存在');
 const id=crypto.randomUUID(), orderNo=`WH${Date.now()}${crypto.randomInt(1000,9999)}`;
 db.prepare('INSERT INTO orders(id,order_no,user_id,product_id,amount_cents,credits,status,created_at,validity_days) VALUES(?,?,?,?,?,?,?,?,?)')
  .run(id,orderNo,userId,product.id,product.price_cents,product.credits,'pending',now(),product.validity_days);
 return db.prepare('SELECT * FROM orders WHERE id=?').get(id);
}
function paymentOrders(userId) {
 return db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 30').all(userId);
}
function paymentOrder(userId,id) {
 return db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(id,userId);
}
function bindAlipayOrder(id,appId,sellerId,environment){
 const order=db.prepare('SELECT * FROM orders WHERE id=?').get(id);
 if(!order||order.status!=='pending')throw new Error('订单状态不允许支付');
 if(order.payment_app_id&&(order.payment_app_id!==appId||order.payment_seller_id!==sellerId||order.payment_environment!==environment))throw new Error('订单支付配置已改变，请重新创建订单');
 db.prepare('UPDATE orders SET payment_app_id=?,payment_seller_id=?,payment_environment=? WHERE id=?').run(appId,sellerId,environment,id);
}
function settleAlipayPayment(payment) {
 db.exec('BEGIN IMMEDIATE');
 try {
  const order=db.prepare('SELECT * FROM orders WHERE order_no=?').get(payment.orderNo);
  if(!order||order.amount_cents!==payment.amountCents)throw new Error('支付订单或金额不匹配');
  if(order.payment_app_id!==payment.appId||order.payment_seller_id!==payment.sellerId||order.payment_environment!==payment.environment)throw new Error('订单支付身份不匹配');
  if(!['TRADE_SUCCESS','TRADE_FINISHED'].includes(payment.status)||!/^\d{10,64}$/.test(payment.tradeNo))throw new Error('支付状态无效');
  if(order.status==='paid'){
   if(order.payment_method!=='alipay'||order.provider_trade_no!==payment.tradeNo)throw new Error('交易号冲突');
   db.exec('COMMIT');return order;
  }
  if(order.status!=='pending')throw new Error('订单状态不允许入账');
  const paidAt=now();
  db.prepare("UPDATE orders SET status='paid',payment_method='alipay',provider_trade_no=?,paid_at=? WHERE id=?").run(payment.tradeNo,paidAt,order.id);
  ensureWallet(order.user_id,0);
  db.prepare('UPDATE wallets SET balance=balance+?,updated_at=? WHERE user_id=?').run(order.credits,paidAt,order.user_id);
  if(order.validity_days)db.prepare('INSERT INTO membership_lots(id,user_id,order_id,remaining,expires_at) VALUES(?,?,?,?,?)').run(crypto.randomUUID(),order.user_id,order.id,order.credits,new Date(Date.parse(paidAt)+order.validity_days*86400000).toISOString());
  const balance=wallet(order.user_id).balance;
  db.prepare('INSERT INTO credit_transactions(id,user_id,amount,type,status,feature,order_id,balance_after,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),order.user_id,order.credits,'purchase','settled','credit_purchase',order.id,balance,paidAt);
  db.prepare('INSERT INTO payment_callbacks(id,order_id,provider,payload,processed,created_at) VALUES(?,?,?,?,1,?)').run(crypto.randomUUID(),order.id,'alipay',JSON.stringify({tradeNo:payment.tradeNo,status:payment.status}),paidAt);
  db.exec('COMMIT');return paymentOrder(order.user_id,order.id);
 } catch(error){db.exec('ROLLBACK');throw error;}
}
function simulatePay(userId, orderId) {
 db.exec('BEGIN IMMEDIATE');
 try {
  const order=db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(orderId,userId); if(!order) throw new Error('订单不存在');
  if(order.status==='paid'){db.exec('COMMIT');return order;}
  if(order.status!=='pending')throw new Error('订单当前状态不能支付');
  const paidAt=now(); db.prepare("UPDATE orders SET status='paid',payment_method='simulated',paid_at=? WHERE id=?").run(paidAt,orderId);
  ensureWallet(userId,0); db.prepare('UPDATE wallets SET balance=balance+?,updated_at=? WHERE user_id=?').run(order.credits,paidAt,userId);
  if(order.validity_days)db.prepare('INSERT INTO membership_lots(id,user_id,order_id,remaining,expires_at) VALUES(?,?,?,?,?)')
   .run(crypto.randomUUID(),userId,orderId,order.credits,new Date(Date.parse(paidAt)+order.validity_days*86400000).toISOString());
  const balance=wallet(userId).balance;
  db.prepare('INSERT INTO credit_transactions(id,user_id,amount,type,status,feature,order_id,balance_after,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
   .run(crypto.randomUUID(),userId,order.credits,'purchase','settled','credit_purchase',orderId,balance,paidAt);
  db.exec('COMMIT'); return db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
 } catch(error){db.exec('ROLLBACK');throw error;}
}
function transferGuest(guestId, userId) {
 if(!guestId||guestId===userId)return;
 db.exec('BEGIN IMMEDIATE');
 try {
  ensureWallet(userId,0); const remaining=wallet(guestId).balance;
  if(remaining>0){db.prepare('UPDATE wallets SET balance=balance+?,updated_at=? WHERE user_id=?').run(remaining,now(),userId);db.prepare('UPDATE wallets SET balance=0,updated_at=? WHERE user_id=?').run(now(),guestId);}
  db.prepare('UPDATE credit_transactions SET user_id=? WHERE user_id=?').run(userId,guestId);
  db.prepare('UPDATE usage_records SET user_id=? WHERE user_id=?').run(userId,guestId);
  db.prepare('UPDATE membership_lots SET user_id=? WHERE user_id=?').run(userId,guestId);
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}

function normalizeRedemptionCode(code) { return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function redemptionCodeHash(code) { return crypto.createHash('sha256').update(normalizeRedemptionCode(code)).digest('hex'); }
function generateReadableCode() {
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
 let raw='';
 for(let index=0;index<16;index+=1)raw+=alphabet[crypto.randomInt(0,alphabet.length)];
 return `WH-${raw.slice(0,4)}-${raw.slice(4,8)}-${raw.slice(8,12)}-${raw.slice(12,16)}`;
}
function createRedemptionCodes({credits,count=1,days=30}) {
 const amount=Number.parseInt(credits,10),quantity=Number.parseInt(count,10),validDays=Number.parseInt(days,10);
 if(!Number.isInteger(amount)||amount<1||amount>100000)throw new Error('积分必须为 1-100000 的整数');
 if(!Number.isInteger(quantity)||quantity<1||quantity>1000)throw new Error('数量必须为 1-1000 的整数');
 if(!Number.isInteger(validDays)||validDays<1||validDays>3650)throw new Error('有效天数必须为 1-3650 的整数');
 const created=now(),expires=new Date(Date.now()+validDays*86400000).toISOString(),codes=[];
 const insert=db.prepare('INSERT INTO redemption_codes(id,code_hash,credits,status,created_at,expires_at) VALUES(?,?,?,\'active\',?,?)');
 db.exec('BEGIN IMMEDIATE');
 try {
  while(codes.length<quantity){
   const code=generateReadableCode();
   try{insert.run(crypto.randomUUID(),redemptionCodeHash(code),amount,created,expires);codes.push(code);}catch(error){if(!/UNIQUE/i.test(error.message))throw error;}
  }
  db.exec('COMMIT');
  return {codes,credits:amount,expiresAt:expires};
 } catch(error){db.exec('ROLLBACK');throw error;}
}
function redeemCode(userId, code) {
 const normalized=normalizeRedemptionCode(code);
 if(normalized.length!==18||!normalized.startsWith('WH'))throw new Error('兑换码格式不正确');
 const hash=redemptionCodeHash(normalized),redeemedAt=now();
 db.exec('BEGIN IMMEDIATE');
 try {
  const record=db.prepare('SELECT * FROM redemption_codes WHERE code_hash=?').get(hash);
  if(!record)throw new Error('兑换码无效');
  if(record.status!=='active'||record.redeemed_by)throw new Error('兑换码已被使用');
  if(new Date(record.expires_at).getTime()<=Date.now())throw new Error('兑换码已过期');
  ensureWallet(userId,0);
  const claimed=db.prepare("UPDATE redemption_codes SET status='redeemed',redeemed_by=?,redeemed_at=? WHERE id=? AND status='active' AND redeemed_by IS NULL").run(userId,redeemedAt,record.id);
  if(!claimed.changes)throw new Error('兑换码已被使用');
  db.prepare('UPDATE wallets SET balance=balance+?,updated_at=? WHERE user_id=?').run(record.credits,redeemedAt,userId);
  const balance=wallet(userId).balance;
  db.prepare('INSERT INTO credit_transactions(id,user_id,amount,type,status,feature,balance_after,created_at) VALUES(?,?,?,?,?,?,?,?)')
   .run(crypto.randomUUID(),userId,record.credits,'redeem','settled','redemption_code',balance,redeemedAt);
  db.exec('COMMIT');
  return {credits:record.credits,balance,redeemedAt};
 } catch(error){db.exec('ROLLBACK');throw error;}
}

function adminStats(days=7) {
 for(const row of db.prepare('SELECT DISTINCT user_id FROM membership_lots WHERE remaining>0 AND expires_at<=?').all(now()))expireCredits(row.user_id);
 const range=Math.min(90,Math.max(1,Number.parseInt(days,10)||7));
 const nowMs=Date.now(),since=new Date(nowMs-range*86400000).toISOString(),previousSince=new Date(nowMs-range*2*86400000).toISOString();
 const users=db.prepare(`SELECT COUNT(*) totalUsers,
  SUM(CASE WHEN is_guest=0 THEN 1 ELSE 0 END) registeredUsers,
  SUM(CASE WHEN is_guest=1 THEN 1 ELSE 0 END) guestUsers,
  SUM(CASE WHEN is_guest=0 AND created_at>=? THEN 1 ELSE 0 END) newUsers FROM users`).get(since);
 const usage=db.prepare(`SELECT COUNT(*) totalCalls,
  COUNT(DISTINCT user_id) activeUsers,
  SUM(CASE WHEN status='settled' THEN 1 ELSE 0 END) successfulCalls,
  SUM(CASE WHEN status='refunded' THEN 1 ELSE 0 END) failedCalls,
  COALESCE(SUM(CASE WHEN status='settled' THEN cost ELSE 0 END),0) creditsConsumed
  FROM usage_records WHERE created_at>=?`).get(since);
 const previousUsage=db.prepare(`SELECT COUNT(*) totalCalls,COUNT(DISTINCT user_id) activeUsers,
  SUM(CASE WHEN status='settled' THEN 1 ELSE 0 END) successfulCalls,
  SUM(CASE WHEN status='refunded' THEN 1 ELSE 0 END) failedCalls,
  COALESCE(SUM(CASE WHEN status='settled' THEN cost ELSE 0 END),0) creditsConsumed
  FROM usage_records WHERE created_at>=? AND created_at<?`).get(previousSince,since);
 const audience=db.prepare(`SELECT
  COUNT(DISTINCT CASE WHEN u.is_guest=0 THEN r.user_id END) activeRegistered,
  COUNT(DISTINCT CASE WHEN u.is_guest=1 THEN r.user_id END) activeGuests,
  SUM(CASE WHEN u.is_guest=0 THEN 1 ELSE 0 END) registeredCalls,
  SUM(CASE WHEN u.is_guest=1 THEN 1 ELSE 0 END) guestCalls
  FROM usage_records r JOIN users u ON u.id=r.user_id WHERE r.created_at>=?`).get(since);
 const newAudience=db.prepare(`SELECT
  SUM(CASE WHEN is_guest=0 AND created_at>=? THEN 1 ELSE 0 END) newRegistered,
  SUM(CASE WHEN is_guest=1 AND created_at>=? THEN 1 ELSE 0 END) newGuests
  FROM users`).get(since,since);
 const redemption=db.prepare(`SELECT COUNT(*) redeemedCodes,COALESCE(SUM(credits),0) redeemedCredits
  FROM redemption_codes WHERE status='redeemed' AND redeemed_at>=?`).get(since);
 const features=db.prepare(`SELECT feature,COUNT(*) calls,COUNT(DISTINCT user_id) users,
  SUM(CASE WHEN status='settled' THEN 1 ELSE 0 END) successful,
  SUM(CASE WHEN status='refunded' THEN 1 ELSE 0 END) failed,
  COALESCE(SUM(CASE WHEN status='settled' THEN cost ELSE 0 END),0) credits
  FROM usage_records WHERE created_at>=? GROUP BY feature ORDER BY calls DESC,feature LIMIT 20`).all(since);
 const daily=db.prepare(`SELECT substr(created_at,1,10) date,COUNT(*) calls,COUNT(DISTINCT user_id) activeUsers,
  COALESCE(SUM(CASE WHEN status='settled' THEN cost ELSE 0 END),0) credits
  FROM usage_records WHERE created_at>=? GROUP BY substr(created_at,1,10) ORDER BY date`).all(since);
 const recent=db.prepare(`SELECT u.username,u.is_guest isGuest,w.balance,MAX(r.created_at) lastActive,
  COUNT(r.id) calls,SUM(CASE WHEN r.status='settled' THEN r.cost ELSE 0 END) credits
  FROM usage_records r JOIN users u ON u.id=r.user_id LEFT JOIN wallets w ON w.user_id=u.id
  WHERE r.created_at>=? GROUP BY r.user_id ORDER BY lastActive DESC LIMIT 15`).all(since);
 return {range,since,generatedAt:new Date(nowMs).toISOString(),summary:{...users,...usage,...redemption},previous:previousUsage,audience:{...audience,...newAudience},features,daily,recent};
}

function adminUsers({page=1,limit=20,query=''}={}) {
 for(const row of db.prepare('SELECT DISTINCT user_id FROM membership_lots WHERE remaining>0 AND expires_at<=?').all(now()))expireCredits(row.user_id);
 const safePage=Math.max(1,Number.parseInt(page,10)||1),safeLimit=Math.min(50,Math.max(10,Number.parseInt(limit,10)||20));
 const keyword=String(query||'').trim(),pattern=`%${keyword}%`,where=keyword?'AND (u.username LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)':'';
 const params=keyword?[pattern,pattern,pattern]:[];
 const total=db.prepare(`SELECT COUNT(*) count FROM users u WHERE u.is_guest=0 ${where}`).get(...params).count;
 const rows=db.prepare(`SELECT u.id,u.username,u.email,u.phone,u.created_at createdAt,w.balance,
  COALESCE((SELECT SUM(t.amount) FROM credit_transactions t WHERE t.user_id=u.id AND t.status='settled' AND t.type='redeem'),0) redeemedCredits,
  COALESCE((SELECT SUM(t.amount) FROM credit_transactions t WHERE t.user_id=u.id AND t.status='settled' AND t.type IN ('grant','redeem','purchase')),0) totalGranted,
  COALESCE((SELECT SUM(r.cost) FROM usage_records r WHERE r.user_id=u.id AND r.status='settled'),0) consumedCredits,
  (SELECT MAX(r.created_at) FROM usage_records r WHERE r.user_id=u.id) lastActive
  FROM users u LEFT JOIN wallets w ON w.user_id=u.id WHERE u.is_guest=0 ${where}
  ORDER BY u.created_at DESC LIMIT ? OFFSET ?`).all(...params,safeLimit,(safePage-1)*safeLimit);
 const featureQuery=db.prepare(`SELECT feature,COUNT(*) calls,COALESCE(SUM(CASE WHEN status='settled' THEN cost ELSE 0 END),0) credits
  FROM usage_records WHERE user_id=? GROUP BY feature ORDER BY calls DESC`);
 return {page:safePage,limit:safeLimit,total,pages:Math.max(1,Math.ceil(total/safeLimit)),users:rows.map(row=>({...row,features:featureQuery.all(row.id)}))};
}

module.exports={db,listUsers,getUser,getUserByUsername,saveUsers,migrateUsers,createGuest,wallet,ensureWallet,grantRegistrationCredits,claimRegistrationBonus,registrationIpStatus,createEmailVerification,consumeEmailVerification,reserveCredits,settleCredits,transactions,products,createOrder,simulatePay,paymentOrders,paymentOrder,bindAlipayOrder,settleAlipayPayment,transferGuest,createRedemptionCodes,redeemCode,adminStats,adminUsers};
