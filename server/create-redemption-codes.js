const billing = require('./billing');

function argument(name, fallback) {
 const index=process.argv.indexOf(`--${name}`);
 return index>=0 ? process.argv[index+1] : fallback;
}

try {
 const result=billing.createRedemptionCodes({
  credits:argument('credits',''),
  count:argument('count','1'),
  days:argument('days','30')
 });
 console.log(`已生成 ${result.codes.length} 个兑换码，每个 ${result.credits} 积分，有效期至 ${result.expiresAt}`);
 console.log('兑换码明文仅在本次生成时显示，请妥善保存：');
 result.codes.forEach(code=>console.log(code));
} catch(error) {
 console.error(`生成失败：${error.message}`);
 process.exitCode=1;
}
