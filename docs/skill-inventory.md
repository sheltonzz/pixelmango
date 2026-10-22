# 项目技能清单

每个技能使用独立目录。专家技能以 `SKILL.md` 为入口，有专用代码则放到本目录 `scripts/`，仅有文档时不创建空脚本目录。目录名就是稳定技能 ID，不随显示名称变化。

## 专家技能：27 个

根目录：`server/agents/skills/`。下表每个 ID 都对应独立的 `<ID>/SKILL.md`。

| 平台／专家 | 技能 ID | 用途 | 专用脚本 |
| --- | --- | --- | --- |
| 公众号／总编 | chief--brief | 需求确认与任务调度 | 无 |
| 公众号／选题研究员 | research--research | 选题资料研究 | 无，使用公共 Tavily 工具 |
| 公众号／选题研究员 | research--trending-insight | 热点洞察与公众号选题判断 | 无，复用公共 Tavily 工具与热点域名列表 |
| 公众号／内容作者 | writer--writing | 文章创作与局部修改 | 无 |
| 公众号／审稿编辑 | reviewer--review | 事实核查与表达审核 | 无，使用公共搜索工具 |
| 公众号／视觉设计师 | visual--cover | 封面设计 | 无，使用公共生图工具 |
| 公众号／排版发布专员 | publisher--layout | HTML 排版 | 无，使用公共排版工具 |
| 小红书／IP 孵化教练 | xhs_coach--position | IP 定位访谈 | 无 |
| 小红书／IP 孵化教练 | xhs_coach--topics | 选题方向规划 | 无 |
| 小红书／IP 孵化教练 | xhs_coach--tavily | 定位资料检索 | 无，使用公共 Tavily 工具 |
| 小红书／配图专家 | xhs_designer--design | 逐页图文视觉设计 | scripts/xhs-pages.js；生图使用公共工具 |
| 小红书／配图专家 | xhs_designer--tavily | 视觉参考检索 | 无，使用公共 Tavily 工具 |
| 小红书／笔记文案师 | xhs_writer--note | 图文笔记创作 | 无 |
| 小红书／审核发布专员 | xhs_publisher--review | 图文交付审核 | 无，审核规则与任务状态机共享 |
| 小红书／审核发布专员 | xhs_publisher--publish | 发布准备与核对 | 无，浏览器助手由发布服务管理 |
| 小红书／数据分析师 | xhs_analyst--review | 账号与笔记数据复盘 | 无，使用公共小红书 MCP 工具 |
| 小红书／数据分析师 | xhs_analyst--hot | 热门选题发现 | scripts/xhs-hot.js |
| 小红书／数据分析师 | xhs_analyst--benchmark | 对标账号分析 | 无，使用公共小红书 MCP 工具 |
| 小红书／数据分析师 | xhs_analyst--tikhub | 公开内容与对标搜索 | scripts/tikhub.js |

| 公众号与小红书／文案专家 | writer--humanize | 自然表达改写 | 共享原版提示词 |
| 公众号与小红书／文案专家 | writer--plain | 白话改写 | 共享原版提示词 |
| 公众号与小红书／文案专家 | writer--titles | 标题优化 | 共享原版提示词 |
| 公众号／内容作者 | writer--event | 活动通知与亮点提炼 | 共享原版提示词 |
| 公众号／选题研究员 | research--report | 热点摘要报告 | scripts/report.js |
| 公众号／视觉设计师 | visual--body | 正文配图 | 公共生图工具，16:9 |
| 公众号与小红书／视觉专家 | visual--activity-poster | 活动宣传海报 | scripts/plan.js；原版浏览器合成 |
| 公众号与小红书／视觉专家 | visual--product-poster | 产品分享海报 | 复用活动海报 plan.js；原版浏览器合成 |

`server/agents/tikhub.js` 和 `server/agents/xhs-hot.js` 是兼容入口，仅转发到上述脚本，没有重复实现。原调用方和请求预算规则保持不变。

## 创作工具资源：9 个目录

这些是独立创作工具的提示词与配置，不会自动加入专家技能选择。原来已按工具建目录，本次保留其运行路径；一个工具的风格变体属于同一技能的参考材料。

| 目录 | 内容 |
| --- | --- |
| skills/writing | 正文与标题写作提示词 |
| skills/trending-insight | 热点研究提示词、报告提示词、域名白名单 |
| skills/khazix-writer | 深度文章创作提示词 |
| skills/topic-gen | 选题生成提示词 |
| skills/event-notice | 活动通知与亮点提炼提示词 |
| skills/format | 排版提示词及风格变体 |
| skills/image-gen | 生图提示词、参考设计与风格配置 |
| skills/poster-gen | 活动／产品海报提示词及字体、边框、风格配置 |
| skills/revise | 去套话与通俗改写提示词 |

这些工具的接口逻辑目前在 `server/server.js` 中，与鉴权、计费和文件服务共用，未复制到技能目录。后续新增独立脚本应放入对应技能的 `scripts/`。

## 用户技能、身份与知识库

- 自定义技能：`<APP_DATA_DIR>/agent-skills/<账号哈希>/<技能ID>/SKILL.md`。文档与数据库元数据一起备份，旧版平铺文件启动时自动迁移。
- 专家身份：`server/agents/identities/<专家ID>/identity.md`，定义职责与行为边界，不是技能。
- 内置知识：`server/agents/builtin/`，由内置知识加载器按专家与查询选取参考材料。
- 用户知识库：按账号与专家分配检索，结果进入专家上下文；不是脚本，也不随技能文件迁移。

技能规定「怎么做」，知识库提供「参考什么」。专家使用技能不代表实际发起了工具请求；工具调用以执行记录为准。通用模型、搜索、知识检索和任务状态机仍放在公共运行层，避免多个技能复制代码而产生差异。

## 原版工具接入说明

热点洞察已共享完整多查询服务，在工作台按所选技能执行，在群聊通过 trending_insight 调用。报告与海报方案旧接口和专家共用脚本，专家调用不经过接口计费层。参考提示词通过技能目录 references.json 引用原版唯一文件，在选中技能时注入；不复制资源。海报方案保存在当前账号群聊成果中，通过受鉴权链接打开 /studio 完成确认、产品图/Logo/二维码上传与本地合成。生成背景仍需用户点击，并按3积分计费。卡兹克未加入专家技能。关于列表实时读取内置目录，不展示用户私有技能。
