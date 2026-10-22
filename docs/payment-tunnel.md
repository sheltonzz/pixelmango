# 微信支付本地回调隧道

运行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-payment-tunnel.ps1`。

脚本启动仅监听本机 3002 端口的回调代理，再使用 Cloudflare Quick Tunnel 提供 HTTPS 地址。将输出的 `https://….trycloudflare.com` 加上 `/api/pay/wechat/notify` 作为支付下单的 notify_url。每次重启地址可能变化，必须更新支付配置后再创建测试订单。

- `GET /healthz`：验证网络连通，不表示支付接入完成。
- `POST /api/pay/wechat/notify`：保持原始请求体和微信验签头，转发到本机 3001。
- 其他路径返回 404，不公开账户、设置和创作接口。
- 新版后端还需实现回调验签、金额和商户校验、幂等到账；代理本身不发放积分。
- 保持本机后端与隧道运行，结束脚本会停止代理。
- 工具及运行日志位于 `tools/payment-tunnel/`，已加入 Git 忽略。

此入口仅用于开发联调，临时隧道无可用性保证。正式部署后改为正式服务的固定 HTTPS 回调地址。
