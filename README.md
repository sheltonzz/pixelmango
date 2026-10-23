# 像素芒果 Pixel Mango（wechat-helper）

一个面向微信公众号运营场景的 AI 内容工作台，将热点检索、选题策划、文章写作、风格改写、微信排版、AI 生图、海报设计和公众号发布整合在同一个 Web 应用中。

项目采用原生 HTML/CSS/JavaScript 前端和 Node.js + Express 后端。用户注册登录后，可按用户 ID 独立保存模型、搜索和微信公众号配置。

## 公众号多专家工作台（2026-09）

本副本默认使用 **3001** 端口。在 PowerShell 中运行：

```powershell
cd C:\Users\roger\pixelmango-0910
npm.cmd start
```

打开 <http://localhost:3001> 使用新工作台；<http://localhost:3001/studio> 为原有创作工具，<http://localhost:3001/studio#settings> 为服务设置。若当前终端已有 `PORT` 环境变量，它仍优先于默认值，可用 `$env:PORT="3001"` 指定。

工作流程：总编制定计划 → 研究员整理资料并给出三个选题 → 用户确认 → 作者写稿 → 审稿编辑检查及最多两次自动返工 → 发布专员根据文章选择原有排版 → 视觉设计师询问封面来源 → 用户选择微信素材库图片或确认 AI 生图（专家自主选择原有封面风格） → 预览并确认 → 创建公众号草稿。正式群发由用户在微信公众平台完成。

- 专家使用独立的角色指令和结构化交付，复用已配置的文本、生图、Tavily 与微信服务。默认联网研究；关闭时需要在需求或品牌资料中提供事实依据。审稿只针对给定资料，不代表对所有来源全文进行核验。
- 普通联网流程使用 AI 封面为 10 积分：总编、检索、研究、写作、审核、自动排版选型、视觉方案各 1，生图 3；使用素材库封面为 6 积分。自动返工和用户修改会产生新增步骤费用。预算默认 20，可设置 10–100；不足时停止为待处理状态，增加预算或补充账户积分后继续。
- 交付预览提供原站 6 种通用、9 种定制排版。悬浮或点击风格显示当前文章的真实 HTML 与原有 CSS、组件，点击应用不重写正文、不扣积分。封面支持原有 4 种风格，AI 重新生成前确认 4 积分，亦可换用微信素材库图片（不扣积分）；失败保留旧封面，继续时复用已成功的视觉方案。
- 任务导航保留完整“任务记录”和当前打开任务的快捷入口。专家卡片显示等待、工具调用中、完成与失败；执行区展示真实工具、耗时、积分和错误信息。素材库加载过程在选图窗口显示。
- 修改已提交的作品只改变本地成果，并标记“尚未同步到公众号”；再次确认提交将创建新草稿，不修改之前的微信草稿。正文配图暂未接入。
- 每个用户同时执行一个生成任务；修改最多五次。暂停会等待已发出的步骤结束，保留成功结果与对应扣费。重试复用成功步骤，失败步骤自动退款。
- 任务、事件、专家结果与积分预留存放在现有 SQLite 的 `agent_tasks` / 计费表中。封面存放在 `server/data/agent-assets/`，通过鉴权接口访问。刷新后恢复最后打开的任务；服务重启后需重新登录，未完成任务可继续。
- 提交草稿必须经过单独确认。成功结果会保存，重复确认不会再次提交。网络中断而无法判断微信是否已接收时，任务进入“待核实草稿”，必须先在公众号草稿箱核实。
- 本副本登录 Cookie 使用 `pixel_mango_session`，与旧项目的 `session` 分开。切换到此版本后需要重新登录。

实现位于 `server/agents/`、`public/agents.html`、`public/css/agents.css` 和 `public/js/agents.js`。默认页面采用深色、薄荷绿光效和专家网络。可选的 `APP_DATA_DIR`、`APP_CONFIG_DIR` 和已有的 `APP_DB_PATH` 用于测试或独立部署；默认不改变现有数据位置。

验证命令：

```powershell
npm.cmd run test:agents
```

测试覆盖专家交接、扣费/退款、返工上限、暂停、预算、恢复、用户隔离、封面权限以及草稿幂等。HTTP 集成测试使用 `test-results/` 下的隔离数据库和模拟服务，不访问真实模型、Tavily 或微信。`tests/agents-browser.cjs` 为浏览器交互检查，需要安装 Playwright 或用 `PLAYWRIGHT_MODULE` 指向已有模块，`CHROME_PATH` 可指定本地 Chromium；截图同样写入 `test-results/`。模拟测试通过并不代表真实公众号凭据、权限和 IP 白名单已经验证。

## 功能概览

### 热点追踪

- 按关键词和时间范围搜索热点内容
- 显示标题、来源、发布时间和相关性
- 优先使用 Tavily 搜索，并对来源页面发布时间进行补充提取
- 搜索结果可继续用于选题和文章创作

### AI 写作

- **选题生成**：生成 3–4 个不同角度的公众号选题，包含标题、核心角度、大纲、工作量和优劣分析
- **通用模板**：根据主题和要求生成完整文章
- **观点评论**：通过多轮讨论完成观点型文章
- **活动发布**：生成活动通知和宣传文章

### 风格改写

- **白话改写**：将复杂表达改成自然、清晰的日常语言
- **通用改写**：降低机械感，输出改写后的完整文章
- 改写规则由 `skills/revise/` 中的提示词文件维护

### 排版助手

- 使用“排版模板 + 主题配色”的两层设计
- 通用排版支持商务蓝、科技蓝、文艺绿、杂志青、暖橙和资讯红
- 户外纪实支持山野绿、暮色蓝、秋日黄、森林棕和清晨青
- 文本模型只识别文章结构，HTML 与行内样式由服务端稳定生成
- 将文章转换为适合微信公众号编辑器的 HTML
- 支持预览和复制排版结果

### AI 生图

- 生成封面
- 生成正文配图
- 根据生成类型和视觉风格生成中文提示词
- 用户确认提示词后再生成图片
- 风格规则维护在 `skills/image-gen/` 中

### AI 海报

- **活动宣传海报**：标题、副标题、主题视觉、活动信息、Logo 和二维码组合排版
- **产品分享海报**：上传透明背景 PNG 产品图，保持产品原图并与 AI 背景合成
- 产品分享提供自然风、插画风和科技风
- 根据风格配置字体、标题框、副标题框、卖点标签和底部信息框
- 支持活动照片、产品卖点、价格、电话、地址等信息
- 支持导出 PNG 和可编辑 HTML
- 海报规则、字体系统和边框系统维护在 `skills/poster-gen/` 中

### 公众号发布

- 上传封面图片
- 读取微信公众号素材库
- 通过后端代理显示微信素材缩略图
- 上传永久素材
- 创建公众号草稿
- 检测微信公众号配置和 IP 白名单问题

### 用户与设置

- 用户注册、登录和退出
- 访客模式提供 10 个体验积分，生成失败自动退回
- 左下角账户面板展示余额、积分流水和积分套餐
- 正式用户可输入开发者发布的单次兑换码获得积分
- 支持开发环境模拟支付，订单到账具备幂等保护
- 按用户 ID 隔离设置
- 保存文本模型、图片模型、Tavily 和微信公众号配置
- 敏感配置在服务端加密保存
- 内置管理员运营看板，查看活跃用户、功能调用、积分消耗、兑换情况和每日趋势

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 前端 | 原生 HTML、CSS、JavaScript、Canvas |
| 后端 | Node.js、Express |
| 网络请求 | node-fetch、FormData |
| 文件上传 | Multer |
| 用户与计费数据 | Node.js 内置 SQLite（WAL 模式） |
| 配置保护 | 服务端对称加密、HttpOnly 会话 Cookie |
| 字体 | 本地化开源中文 Web Fonts |
| 部署 | Node.js + PM2/systemd + Nginx |

## 系统结构

```text
浏览器
  ├─ 用户界面与 Canvas 海报渲染
  └─ /api/* 请求
         │
         ▼
Express 服务
  ├─ 登录与用户配置
  ├─ 文本模型 / 图片模型
  ├─ Tavily 热点搜索
  ├─ 微信公众号 API 代理
  └─ SQLite 数据、创作记录与提示词文件
```

## 项目结构

```text
wechat-helper/
├─ public/                         # 浏览器端静态资源
│  ├─ assets/fonts/                # 本地中文字体文件
│  ├─ css/style.css                # 全局界面与深色模式样式
│  ├─ js/app.js                    # 页面交互和业务流程
│  ├─ js/poster-renderer.js        # Canvas 海报渲染器
│  └─ index.html                   # 单页应用入口
├─ server/
│  ├─ config/                      # 访客/正式用户平台模型配置
│  │  ├─ guest-text.json           # 访客文本模型配置（不提交 Git）
│  │  ├─ guest-image.json          # 访客生图模型配置（不提交 Git）
│  │  ├─ member-text.json          # 正式用户默认文本配置（不提交 Git）
│  │  └─ member-image.json         # 正式用户默认生图配置（不提交 Git）
│  ├─ data/                        # 用户数据与主密钥（不提交 Git）
│  ├─ billing.js                   # SQLite、钱包、订单与积分结算
│  ├─ server.js                    # Express 服务、API 和静态文件服务
│  └─ tavilyConfig.json            # 平台热点搜索配置（不提交 Git）
├─ skills/                         # 可维护的业务提示词与设计规范
│  ├─ event-notice/                # 活动发布提示词
│  ├─ format/                      # 文章排版提示词
│  ├─ image-gen/                   # 图片生成规则与风格配置
│  ├─ khazix-writer/               # 观点评论写作流程
│  ├─ poster-gen/                  # 海报结构、字体、边框和风格配置
│  │  ├─ activity-plan-prompt.md       # 活动宣传方案提示词
│  │  ├─ activity-background-prompt.md # 活动宣传背景提示词
│  │  ├─ product-plan-prompt.md        # 产品分享方案提示词
│  │  └─ product-background-prompt.md  # 产品分享背景提示词
│  ├─ revise/                      # 白话与通用改写提示词
│  └─ topic-gen/                   # 选题生成提示词
├─ templates/                      # 微信文章 HTML 排版模板
├─ .env.example                    # 服务器环境变量示例
├─ .gitignore                      # Git 忽略规则
├─ package.json                    # npm 脚本与依赖
├─ package-lock.json               # 锁定依赖版本
└─ README.md
```

## 运行要求

- Node.js 22.5 或更高版本（使用内置 SQLite）
- npm 10 或兼容版本
- 现代浏览器（Chrome、Edge 等）
- 使用公众号功能时，需要可用的微信公众号 AppID 和 AppSecret
- 使用第三方 AI 或搜索功能时，需要相应服务的 API Key

## 快速开始

### 1. 获取代码

```bash
git clone <你的 GitHub 仓库地址>
cd wechat-helper
```

### 2. 安装依赖

```bash
npm install
```

Windows PowerShell 如果禁止执行 `npm.ps1`，可以使用：

```powershell
npm.cmd install
```

### 3. 配置服务器环境变量

参考 `.env.example`：

```env
CONFIG_ENCRYPTION_KEY=replace-with-a-long-random-secret
SESSION_SECRET=replace-with-another-long-random-secret
NODE_ENV=production
PORT=3001
ADMIN_USERNAMES=sheltonzz
SMTP_HOST=smtp.example.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=no-reply@example.com
SMTP_PASS=邮箱SMTP授权码
SMTP_FROM="像素芒果 <no-reply@example.com>"
```

项目当前不会自动读取 `.env` 文件。开发环境可以在启动进程前设置变量，生产环境建议通过 PM2、systemd、Docker 或云平台控制台注入。

Linux/macOS：

```bash
export CONFIG_ENCRYPTION_KEY="你的固定随机密钥"
export SESSION_SECRET="另一个固定随机密钥"
export NODE_ENV="production"
export ADMIN_USERNAMES="sheltonzz"
npm start
```

Windows PowerShell：

```powershell
$env:CONFIG_ENCRYPTION_KEY="你的固定随机密钥"
$env:SESSION_SECRET="另一个固定随机密钥"
$env:NODE_ENV="production"
$env:ADMIN_USERNAMES="sheltonzz"
npm.cmd start
```

可以使用以下命令生成随机值：

```bash
openssl rand -hex 32
```

### 4. 启动项目

```bash
npm start
```

打开：<http://localhost:3001>

健康检查：<http://localhost:3001/health>

### 5. 配置个人服务

注册并登录后，在“设置”页面填写：

- 文本模型 API 地址、模型名称和 API Key
- 图片模型 API 地址、模型名称和 API Key
- Tavily API Key
- 微信公众号 AppID 和 AppSecret

这些配置按用户 ID 保存，不需要写入前端代码。

访客无需填写 API 信息，文本和生图请求分别读取 `server/config/guest-text.json` 与 `server/config/guest-image.json`。正式用户未配置完整个人 API 时，分别读取 `server/config/member-text.json` 与 `server/config/member-image.json`；填写完整个人 API 后优先使用保存在 SQLite 中的加密个人配置。热点搜索继续读取个人 Tavily Key，未配置时回退 `server/tavilyConfig.json`。可复制对应的 `*.example.json` 后填写真实配置，真实配置文件不会提交到 Git。

### 6. 生成积分兑换码

兑换码仅限正式用户使用，每个兑换码全局只能成功兑换一次。开发者在服务器执行：

```bash
npm run code:create -- --credits 100 --count 10 --days 30
```

以上命令生成 10 个兑换码，每个可兑换 100 积分，30 天后过期。数据库只保存兑换码哈希，明文只在生成命令执行时显示一次。

### 7. 重置用户密码

忘记密码的正式用户需要联系开发者。开发者在服务器生成一次性临时密码：

```bash
npm run password:reset -- 用户名
```

临时密码只显示一次。用户使用临时密码登录后，应立即在账户面板中修改密码。

## 环境变量

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `CONFIG_ENCRYPTION_KEY` | 生产必填 | 自动生成本地主密钥 | 加密用户第三方配置；生产环境必须固定并安全备份 |
| `SESSION_SECRET` | 生产必填 | 无可靠生产默认值 | 会话相关密钥，应与加密密钥不同 |
| `NODE_ENV` | 建议 | 开发模式 | 设置为 `production` 后 Cookie 增加 `Secure` 属性 |
| `PORT` | 否 | `3001` | HTTP 服务监听端口 |
| `APP_BIND_HOST` | 否 | `127.0.0.1` | HTTP 服务监听地址；生产环境保持回环地址，由 Nginx 对外提供 HTTPS |
| `TAVILY_API_KEY` | 否 | `server/tavilyConfig.json` | 平台 Tavily Key；环境变量优先级更高 |
| `ADMIN_USERNAMES` | 建议 | 空 | 可进入“运营数据”的正式用户名，多个用户名用英文逗号分隔 |
| `SMTP_HOST` | 注册必填 | 空 | 注册邮箱验证码所用 SMTP 服务器 |
| `SMTP_PORT` | 注册必填 | `465` | SMTP 端口 |
| `SMTP_SECURE` | 否 | `true` | 端口 465 通常为 `true`，端口 587 通常为 `false` |
| `SMTP_USER` | 注册必填 | 空 | SMTP 登录账号 |
| `SMTP_PASS` | 注册必填 | 空 | SMTP 密码或邮箱服务商提供的授权码 |
| `SMTP_FROM` | 否 | `SMTP_USER` | 验证邮件显示的发件人 |

> `CONFIG_ENCRYPTION_KEY` 不应在已有生产数据后更换，否则原有加密配置可能无法解密。

## 主要 API

| 类型 | 端点示例 | 作用 |
| --- | --- | --- |
| 健康检查 | `GET /health` | 检查服务状态 |
| 用户认证 | `/api/auth/*` | 注册、登录、退出、获取当前用户 |
| 用户设置 | `/api/settings` | 读取和保存当前用户配置 |
| 积分兑换 | `POST /api/billing/redeem` | 正式用户使用单次兑换码增加积分 |
| 运营统计 | `GET /api/admin/stats?days=7` | 仅管理员读取近 7/30/90 天运营数据 |
| 热点搜索 | `POST /api/trending/search` | 搜索热点并整理来源和时间 |
| AI 写作 | `POST /api/ai/write` | 选题及文章生成 |
| 风格改写 | `POST /api/ai/revise` | 白话或通用改写 |
| 文章排版 | `POST /api/format` | 应用 HTML 排版模板 |
| 图片生成 | `/api/ai/image/*` | 提示词和图片生成 |
| 海报生成 | `/api/ai/poster/*` | 生成海报方案和背景 |
| 微信素材 | `/api/wechat/material*` | 读取、代理和上传素材 |
| 微信草稿 | `POST /api/wechat/create-draft` | 创建公众号草稿 |

## 数据、安全与备份

以下内容已加入 `.gitignore`，不会上传到 GitHub：

- `.env`
- `server/data/`
- `server/tavilyConfig.json`
- `server/config/*.json`
- `node_modules/`
- `server.log`

生产环境应重点保护：

1. `server/data/app.db`：用户、钱包、订单、积分流水和使用记录；旧版 `users.json` 会在首次启动时自动导入。
2. `CONFIG_ENCRYPTION_KEY` 或 `server/data/master.key`：解密用户配置所需的主密钥。
3. `SESSION_SECRET`：登录会话密钥。
4. Nginx、PM2 或 systemd 中配置的环境变量。

建议定期备份 `server/data/`，并将加密密钥保存在阿里云 KMS、Secrets Manager 或独立的安全凭据系统中。

## 阿里云 ECS 部署

推荐架构：

```text
互联网 → HTTPS / Nginx → 127.0.0.1:3001 / Node.js → 持久化数据目录
```

基本步骤：

1. 创建带固定公网 IPv4 的阿里云 ECS。
2. 安装 Git、Node.js 22.5 或更高版本、Nginx 和 PM2。
3. 克隆仓库并执行 `npm install --omit=dev`。
4. 设置生产环境变量，尤其是两个固定随机密钥。
5. 使用 PM2 启动 `npm start` 并设置开机自启。
6. 使用 Nginx 反向代理到 `127.0.0.1:3001`。
7. 配置域名、SSL 证书和 HTTPS。
8. 安全组仅开放需要的 `22`、`80`、`443` 端口，不向公网开放 `3001`。
9. 将 ECS 的固定公网出口 IPv4 加入微信公众号后台 IP 白名单。
10. 对 `server/data/` 设置持久化备份。

微信公众号白名单填写的是服务端请求微信 API 时使用的公网出口 IPv4，不需要也不能写在项目代码中。

## 上传 GitHub

提交前检查：

```bash
git status
git diff --cached
```

确认没有真实 API Key、AppSecret、用户数据、日志和本地配置后提交：

```bash
git add .
git commit -m "Initial commit"
git remote add origin <你的 GitHub 仓库地址>
git push -u origin main
```

如果密钥曾经进入 Git 历史，仅删除文件或修改 `.gitignore` 并不能使其失效，应立即轮换对应密钥。

## 常见问题

### `npm start` 提示找不到 `package.json`

需要先进入项目目录：

```powershell
cd C:\Users\roger\wechat-helper0812
npm.cmd start
```

### 微信接口提示 `invalid ip ... not in whitelist`

将服务器实际公网出口 IPv4 加入微信公众号后台白名单。使用本机运行时，出口 IP 可能随网络变化；生产环境建议使用固定公网 IP。

### 登录在服务重启后失效

当前会话保存在 Node.js 进程内存中，服务重启会要求用户重新登录。这不影响已保存在 `server/data/` 中的用户配置。

### 素材库图片不能直接显示

微信素材地址可能限制外部引用，项目通过后端素材代理接口读取图片。部署时应保证服务器可以访问微信 API。

## 当前限制与后续计划

- 当前使用单机 SQLite，适合单实例部署，不适合多实例同时写入
- 登录会话保存在内存中，重启后会失效
- 第一版仅提供开发环境模拟支付；真实微信支付、退款和对账尚待接入
- 尚未建立完整的自动化测试体系
- 后续可迁移到 MySQL/PostgreSQL 和 Redis，并增加对象存储、任务队列与审计日志

## 开发说明

- 业务提示词应优先维护在 `skills/`，避免继续把长提示词堆积到 `server/server.js`。
- 排版模板维护在 `templates/`。
- 海报 Canvas 逻辑维护在 `public/js/poster-renderer.js`。
- 修改浏览器端静态文件后，注意浏览器缓存和 `public/index.html` 中的资源版本参数。

## License 与第三方主题

“摸鱼绿”“红白色系”“石墨极简风”基于
[gzh-design-skill](https://github.com/isjiamu/gzh-design-skill) 适配，原作者为甲木（Jiamu）× 摸鱼小李（Moyu Xiaoli），按 AGPL-3.0-or-later 使用。归属及网络部署义务见 [NOTICE.md](NOTICE.md)。

这些衍生主题及相关适配代码须依照 AGPL-3.0-or-later 公开源代码并保留原作者署名；完整协议以原项目 LICENSE 为准。

### 知识库与工作群聊

- 导航“知识库”：支持含可提取文字的 PDF、DOCX、UTF-8 TXT/Markdown，单份最大 8MB、50 万字，每账号最多 100 份。点击上传区可选择本地文件，也可直接拖入；上传时选择团队共享或指定专家。未分配、停用、解析失败的文档不参与检索。可以查看解析正文、改名/分类、重新分配和删除。
- 上传或更新后，系统会按标题、段落和列表预先切分并建立本地全文索引，保留文档名、标题层级和 PDF 页码。检索使用本地 FTS5/BM25 关键词排序，不训练模型、不调用嵌入服务，也不扣平台积分；最多 5 个命中片段随本次请求发给文本模型。旧文档会在服务重启时自动补建索引。
- “工作群聊”：@ 选择专家，按顺序回复。每位实际回复专家 1 积分；不 @ 时由总编接待，可邀请最多两位专家，预留最多 3 积分，未使用与失败预留退回。专家使用自己的模型、长期记忆和被分配的知识库。聊天不会自动联网、生图或发布；实际创作通过总编简报确认后进入现有任务流程。
- 群聊支持持久化、重命名、删除、选择知识库范围、查看工具过程与检索段落出处。删除文档停止后续检索，已有聊天与任务中的历史记录不自动删除。文章正文继续不显示引用与参考资料。
- 新增数据表 agent_documents、agent_chats 位于既有 app.db，备份时一起保留；文档解析在有内存和超时限制的子进程中执行。服务重启后未完成的解析标记失败，未完成的回复中断并退回预留积分。
- 升级后执行 npm install 安装 mammoth、pdf-parse，重启服务，再强制刷新页面。推荐 Node.js 24（PDF 解析依赖要求现代 Node 运行时）。
- 回归：npm run test:agents；另有 tests/knowledge-chat-browser.cjs，使用本地隔离服务器、真实文档解析和模拟专家，运行时设置 PLAYWRIGHT_MODULE、CHROME_PATH。

### 小红书发布

小红书图文任务支持连接独立浏览器自动化服务、扫码登录、上传最终画布和确认发布。部署与容器图片访问配置见 [docs/xiaohongshu-publishing.md](docs/xiaohongshu-publishing.md)。
