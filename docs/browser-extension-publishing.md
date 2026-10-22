# Pixel Mango 浏览器助手发布

浏览器助手复用用户自己 Chrome 中已登录的小红书创作中心。服务器不保存小红书 Cookie，也不为用户启动浏览器。

## 本地测试

1. 执行 `npm run extension:build` 生成下载包。
2. 打开 `chrome://extensions`，启用开发者模式，选择“加载已解压的扩展程序”，目录选择项目中的 `browser-extension`。
3. 登录 Pixel Mango，打开小红书任务的交付预览，点击“连接账号”。
4. 打开扩展侧边栏，服务器地址填写 `http://localhost:3001`，输入网页显示的配对码。
5. 在 Chrome 中登录 `https://creator.xiaohongshu.com/`，回到 Pixel Mango 发布任务。

## 账号隔离

每个配对设备绑定一个 Pixel Mango 用户。设备令牌只允许领取该用户的任务、读取该任务的临时图片并回传结果。图片接口需要设备令牌，不提供公开地址。

## 上线

生产环境需要 HTTPS。扩展首次连接正式域名时会请求该域名的访问权限。发布扩展新版本时重新执行构建脚本，并将 `public/downloads/pixel-mango-browser-extension.zip` 随网站部署。

小红书发布仅使用浏览器助手，助手离线时提示连接，不会切换到服务器发布。数据分析师的搜索、主页和笔记分析继续使用 MCP；分析账号在服务设置中单独连接。
