# 平台默认模型与上线配置

新用户的服务配置表单默认使用火山方舟 Token Plan：

- 文本：`doubao-seed-2.1-lite`，`https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions`
- 生图：`doubao-seedream-5.0-pro`，`https://ark.cn-beijing.volces.com/api/plan/v3/images/generations`

API Key 不写入前端、代码或 Git。服务器在 `/var/www/pixelmango/shared/production.env` 中配置以下变量（填写实际密钥，不要保留占位文字）：

```ini
PLATFORM_TEXT_MODEL=doubao-seed-2.1-lite
PLATFORM_TEXT_API_KEY=填写文本服务密钥
PLATFORM_IMAGE_MODEL=doubao-seedream-5.0-pro
PLATFORM_IMAGE_API_KEY=填写生图服务密钥
```

用服务器编辑器修改该文件，保持权限 600；不要覆盖其中已有的 PORT、APP_DATA_DIR 等配置，也不要用 `.env.example` 替换正式配置。更新代码和配置后重启 `pixelmango.service`。

实际调用优先级：完整的个人模型配置 → 完整的平台环境变量配置 → 对应 member/guest 模型 JSON → 无密钥的火山默认配置。未设置环境变量密钥时，已有平台 JSON 继续生效，不会因代码更新突然停止服务。提供平台密钥后，访客与正式用户的平台回退均采用环境变量中的配置；原有个人配置继续保留。

表单只预填模型信息，不会暴露平台密钥。个人服务的测试按钮仍测试用户自己保存的完整凭据。平台模型是否具有套餐权限，需要在配置真实密钥后进行实际验证；此次代码修改不发起付费模型调用。

注册奖励为 100 永久积分，同一设备仅首次领取，不给已有账号自动补发；访客体验积分仍为 10。

工作台与创作工具的侧栏底部显示备案号“京ICP备2026070228号-1”，链接到工信部备案查询网站。
