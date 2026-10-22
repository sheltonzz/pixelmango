# 小红书视觉模板

当前目录提供12种风格、8种布局及3种可选覆盖配色。styles.js 是风格和提示词组装的共同数据源，renderer.js 负责程序排字。专家参考文档位于 server/agents/skills/xhs_designer--design/references/baoyu/。

新方案只有 AI 整页生成（ai-full）与 AI 素材＋程序排字（ai），不提供免费模板制作选项。仅配图和用户原图路径保留。

layouts/ 中旧文件仅用于历史任务的只读兼容，不再出现在新方案选择器。新版布局定义集中于 renderer.js 的 activeLayouts；历史任务保存新的方案后标记 visualVersion=2 并重新生成受影响的图片。旧图片文件不删除。
