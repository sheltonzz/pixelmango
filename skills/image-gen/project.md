# AI 生图技能

为公众号文章生成配图的技能集合。

## 功能

1. **生成图片** - 根据用户输入的 prompt 生成图片
2. **生成封面** - 根据文章内容生成 2.35:1 封面图
3. **生成正文配图** - 根据文章内容生成 16:9 正文配图

## 文件结构

```
skills/image-gen/
├── SKILL.md              # 技能说明
├── config/
│   └── styles.json       # 风格库配置
└── references/
    ├── prompts.md        # AI 提炼 prompt 模板
    ├── reference.md      # 配图风格库
    └── wechat-design.md  # 公众号设计规范
```

## 风格列表

| 风格名称 | 英文名 | 适用 | 尺寸 |
|----------|--------|------|------|
| 极简专业 | Clean Professional | 教程、指南、技术分享 | 封面/正文 |
| 编辑杂志 | Editorial Magazine | 深度分析、产品发布 | 封面/正文 |
| Snoopy 漫画 | Snoopy Warm Comic | 个人IP、品牌故事 | 封面/正文 |
| 大字报 | Bold Statement | 观点文、金句 | 封面 |
| 数据信息图 | Data Infographic | 数据展示、对比 | 正文 |
| 手绘白板 | Whiteboard Sketch | 技术解释、科普 | 正文 |
| 温暖叙事 | Warm Narrative | 个人故事、案例 | 正文 |

## API

### 风格列表

```javascript
getImageStyles() // 返回风格列表
```

### 提炼提示词

```javascript
generatePrompts(article, type, apiConfig)
// type: 'cover' (2.35:1) 或 'body' (16:9)
// 返回 2 个提示词选项
```

### 生成图片

```javascript
generateImage(prompt, style, type, apiConfig)
// style: 风格名称
// type: 'cover' 或 'body'
// 返回图片 URL
```
