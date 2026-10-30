# 支付宝电脑网站支付

采用支付宝官方 Node SDK、公钥证书模式及 RSA2。仅支持自营商户电脑网站支付，不支持服务商代收或手机网站支付。现有套餐价格由服务端读取，客户端不能指定金额或积分。

## 部署配置

先备份数据库和生产配置，更新代码并执行 `npm ci --omit=dev`。将以下设置加入服务器 `/var/www/pixelmango/shared/production.env`，替换 AppID 和商户 PID。私钥与证书不提交 Git。

```ini
ALIPAY_ENABLED=true
ALIPAY_SANDBOX=false
ALIPAY_APP_ID=填写正式AppID
ALIPAY_SELLER_ID=填写实际收款商户PID
ALIPAY_PUBLIC_ORIGIN=https://pixelmango.cn
ALIPAY_PRIVATE_KEY_PATH=/var/www/pixelmango/shared/secrets/alipay/app-private-key.txt
ALIPAY_APP_CERT_PATH=/var/www/pixelmango/shared/secrets/alipay/app-cert.crt
ALIPAY_PUBLIC_CERT_PATH=/var/www/pixelmango/shared/secrets/alipay/alipay-cert.crt
ALIPAY_ROOT_CERT_PATH=/var/www/pixelmango/shared/secrets/alipay/alipay-root-cert.crt
```

私密目录权限 700，四个文件权限 600，所属用户 admin。应用私钥支持 PEM 和密钥工具生成的纯 Base64 TXT（PKCS1/PKCS8），无需更改文件扩展名。启动时检查应用私钥与应用证书匹配以及应用、支付宝公钥证书有效期。错误配置在启动时明确失败，应先在隔离测试服务中验证配置。

通知地址自动传给支付宝：`https://pixelmango.cn/api/payments/alipay/notify`，必须允许公网 POST，不要增加浏览器登录验证或跳转。成功处理返回纯文本 `success`。回跳地址 `/payment-result.html` 只展示订单，不依据查询参数发积分。HTTPS 入口需转发至 Node 服务。

## 处理规则

- 下单时冻结金额、积分和有效期，生成付款链接时绑定 AppID、PID 和正式/沙箱环境。
- 原始表单解析后直接验签，避免重复 URL 解码。异步通知核对 AppID、seller_id、订单、金额及成功状态。
- 订单变更、钱包、有效期批次、积分流水和精简支付记录使用同一 SQLite 事务，支付宝交易号唯一，重复回调不重复入账。
- 主动查单强制验证支付宝响应签名。trade.query 不保证返回 seller_id，使用当前自营应用查询绑定订单；若响应含 seller_id 则额外核对。部署前必须核对 AppID 与收款 PID 的归属。
- 工作台和创作工具账户中心均可购买、查看最近30笔订单、继续付款及查询结果。用户手动查单可补发通知遗漏的积分，同一订单查询间隔10秒。
- 付款链接入口30分钟后不再允许重开；超时订单仍可查询，迟到的成功通知仍会正常入账。积分有效期从实际入账开始计算。
- 默认 `ALIPAY_ENABLED=false`，未配置不影响其余功能；生产环境继续禁用模拟支付。

## 验收

本地运行 `node --test tests/alipay-payment.test.cjs`。测试使用临时数据库与测试 RSA 密钥，不访问正式支付、不产生真实扣款。

沙箱必须使用独立数据库、沙箱 AppID、商户和匹配证书，设置 `ALIPAY_SANDBOX=true`，不得连接生产用户数据库。沙箱 HTTPS 域名指向测试服务，不能用正式 AppID 混测。

正式上线后，由运营者用另一支付宝账号购买并确认真实到账，核对金额、收款方、积分数量和30天有效期；付款后关闭页面再查询应仍能到账。测试重复通知、未付款、用户取消、回调不可达后的查单补单、未登录和其他用户无法查看订单。

目前无自动退款、自动对账、自动续费或后台批量补单。退款需要人工处理资金与已发积分，不能仅在支付宝后台退款后认为积分已自动回收。关闭支付开关会同时停止通知处理；如紧急关闭，恢复后应逐笔查单确认未入账订单。

参考： https://github.com/alipay/alipay-sdk-nodejs-all
