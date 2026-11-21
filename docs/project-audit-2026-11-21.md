# 项目检查与维护记录（2026-11-21）

## 已完成

- 统一账户数据库和业务数据目录的解析：默认 `server/data`；设置 `APP_DATA_DIR` 时账户库默认使用其下 `app.db`；`APP_DB_PATH` 可显式覆盖。服务启动和密码重置工具均打印实际路径。密码重置不会创建缺失的数据库。未迁移或修改现有用户数据。
- 修复局部改标题、重新分页会清理原文空行的问题。版面只压缩显示空行，保存的正文及分页拼接结果保持原样；容量不足仍返回错误，不截断文字。
- 将最终有效的小红书审核提示词集中到 `server/agents/xhs-review-prompt.js`，删除会被后续赋值覆盖的旧规则。已逐字比较重构前后最终提示词，结果一致，仍加载完整审核技能与合规参考。
- 新增自动发现全部测试的 `npm test`；`npm run test:agents` 使用相同入口。没有跳过失败用例。
- 更新技能目录测试、退出接口测试替身、图片规范校验和以及素材测试中缺失的提示词重写响应。
- 删除已确认无引用的文件：
  - `public/creation-center/assets/work-4-preview-be261a1638fb.webp`
  - `public/creation-center/assets/work-4-thumb-1cf804554e37.webp`
  - `skills/format/old-prompt.md`

## 验证和未完成项

针对修改范围的测试：32 项全部通过。
全量测试：366 项，334 通过、32 失败。检查前为 363 项，321 通过、42 失败；新增 3 项数据路径回归测试。

剩余失败集中于旧工作流测试（`xiaohongshu.test.cjs`、`xhs-originals.test.cjs`、`xhs-visual-v2.test.cjs`、`xhs-reflow.test.cjs`）及 `agents-http.test.cjs`。旧用例存在未模拟简报/素材/文案确认、模型工具替身不完整、模式与计费断言过时等情况；尚未全部逐项迁移验证，因此不能据此宣称完整发布回归通过，也不能把每项失败都认定为纯测试问题。

全量结果：`output/project-audit-final-tests.log`；针对性结果：`output/project-audit-targeted.log`。日志属于本地忽略文件，不提交到仓库。

## 启动与后续更新

服务与密码工具应从相同项目目录、使用相同环境变量启动。查看启动输出的“数据目录”和“账户数据库”，确认后再操作账户。已有单独数据库路径的部署请保留 `APP_DB_PATH`；只设置了 `APP_DATA_DIR` 的部署升级前应确认账户库位于其下，不能靠启动新空库替代迁移。

本轮仅修改本地项目并提交代码，不更新生产服务器。用户数据、录屏、宣传视频、更新包和历史诊断日志未清理。`output` 与 `test-results` 是产物目录，不能直接视为冗余源码删除。
