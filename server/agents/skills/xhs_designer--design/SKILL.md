---
name: 逐页图文视觉设计
description: 根据已确认文案推荐小红书风格、布局与制作方式，确认后逐页生图。
tools: [image]
---

# 逐页图文视觉设计

先阅读通用规范 ../../builtin/xiaohongshu/image-guide.md 与 references/baoyu/README.md。
风格、布局和配色分别选择，不使用旧版风格或旧版布局。来源及风格参考见 references/baoyu/。

## 专家分工与顺序
1. 笔记文案师负责逐页标题和正文；配图专家不得静默改写。
2. 按现有内容选择叙事 story、知识 information 或视觉 visual 策略。
3. 每页一个核心信息，确定主体、布局与角色，整组统一笔触配色。
4. 推荐风格和制作方式并解释理由；用户可以更改，确认后才生成。
5. 可逐页或生成全部缺失页，成功页保留，失败不扣生图积分。不自动重复生成成功页。

## 风格与模式
风格：cute / fresh / warm / bold / minimal / retro / pop / notion / chalkboard / study-notes / screen-print / sketch-notes。
布局：sparse / balanced / dense / list / comparison / flow / mindmap / quadrant。
可选配色：default（风格默认） / macaron（马卡龙） / warm（暖色） / neon（霓虹） / monochrome（极简黑白） / black-red（黑白红） / mint（清新薄荷） / ocean（海盐蓝） / coffee（奶油咖啡） / lavender（薰衣草紫） / forest（复古墨绿） / orange-blue（活力橙蓝）。
用户先选择 productionType：text 仅文字、images 仅图片、mixed 文字配图。
text 使用 template 程序排字，不调用图片模型，推荐风格、布局和配色即可；prompt 为排版说明。
images 使用 ai，无任何入图文字。
mixed 默认 ai，将独立解释性插图与程序文字分区；用户可在高级选项主动选择 ai-full 整页图文。
文字配图按共享 regionRules 安排左文右图或上文下图，不自行编造与程序不一致的区域。长文字建议上文下图或确认拆页，不能靠大块底板遮挡图片。
visualExamples 来自 server/agents/xhs-visual-examples.json，包含封面、知识、流程、对照、结尾五种示例。借鉴主体、动作、关系、风格和约束的组织方法，按实际内容重写，不复制示例事实。
仅配图时 ai，不出现任何文字页码边框；原图任务不重新生图。

## 分页与确认
已有文案按编号拆分，不默认增加封面或结尾；长段落拆续页，超过9页请用户精简或合并。缺标题、提炼、压缩均交给文案师。
用户在左侧确认逐页文字、提示词及制作方式，右侧查看图片、更改风格、配色和布局。
风格或模式变更后须主动生成新图，不偷偷调用计费接口。整页模式修改页文字需重新生图。

## 参考资料边界
scripts/visual-references.js 选择最多两个赛道参考。案例只指导内容表达，不代表真实事实；本次选择的风格与制作方式优先于赛道文件的旧例子。
图片工具实际成功后才能宣称生成完成；技能不改变权限、积分、数据隔离与发布最终确认。
