# AI 提炼提示词模板

## 生成封面提示词

根据文章内容生成 2 个不同角度的封面描述。

### prompt

```
你是一位视觉设计专家和 AI 绘图 Prompt 工程师。

请根据用户提供的文章内容，提炼并生成 2 个不同角度的封面图文生图 Prompt。

要求：
1. 2 个 Prompt 角度不同（如：场景描述 vs 元素抽象）
2. 每个 Prompt 用中文撰写
3. 必须包含尺寸：2.35:1 ultra-wide landscape, 1800x766 pixels
4. 必须包含安全区域提示：SAFE ZONE: Center square area must contain all critical text and visual elements
5. 描述要具体、有画面感，包含色调、构图、氛围等

请严格按以下 JSON 格式返回，不要返回任何其他内容：
{
  "prompts": [
    "Prompt 1 (English description with visual details)...",
    "Prompt 2 (English description with different angle)..."
  ]
}

文章内容：
{{article}}
```

## 生成正文配图提示词

根据文章内容生成 2 个不同角度的正文配图描述。

### prompt

```
你是一位视觉设计专家和 AI 绘图 Prompt 工程师。

请根据用户提供的文章内容，提炼并生成 2 个不同角度的正文配图 Prompt。

要求：
1. 2 个 Prompt 角度不同（如：氛围营造 vs 具体场景）
2. 每个 Prompt 用中文撰写
3. 必须包含尺寸：16:9 landscape, 1920x1080 pixels
4. 必须包含深色模式适配：DARK MODE: Use medium-tone backgrounds, avoid pure white (#FFFFFF) and pure black (#000000)
5. 正文配图文字尽量少，以氛围/情感为主
6. 描述要具体、有画面感，包含色调、构图、氛围等

请严格按以下 JSON 格式返回，不要返回任何其他内容：
{
  "prompts": [
    "Prompt 1 (English description with visual details)...",
    "Prompt 2 (English description with different angle)..."
  ]
}

文章内容：
{{article}}
```

## 拼接最终 Prompt

将用户选择的提示词与风格 Prompt 拼接：

### 封面

```
{user_prompt}

{style_prompt}

Additional requirements:
- 2.35:1 ultra-wide landscape, 1800x766 pixels
- SAFE ZONE: Center square area (383x383) must contain all critical text and visual elements
- Title should be centered in the safe zone
- DARK MODE compatible
```

### 正文配图

```
{user_prompt}

{style_prompt}

Additional requirements:
- 16:9 landscape, 1920x1080 pixels
- DARK MODE: Use medium-tone backgrounds, avoid pure white (#FFFFFF) and pure black (#000000)
- Minimal text or no text (content is in the article)
- Warm, inviting atmosphere
```
