# 图片用户隔离

- 新工作台图片保存在 APP_DATA_DIR/agent-assets/<用户ID>/<任务ID>/，图片元数据带 ownerId；旧平铺文件保持兼容，不批量修改原数据。
- 创作工具新图片保存在 APP_DATA_DIR/creation-assets/<用户ID>/。/generated/ 地址由 Node 校验登录、归属及记录引用后读取，不允许直接静态访问。旧 public/generated 图片按需复制到私有目录，旧记录无需改地址。
- API 和私有图片使用 private, no-store，退出后不能继续凭旧 Cookie 获取图片。
- 登录、退出、切换账号通知所有标签页重新加载，清除旧页面异步请求和图片预览；恢复浏览器历史缓存时同样重新验证。

## 部署要求

Nginx 的 /generated/ 必须转发给 Node，不能通过 alias、root 或图片扩展名正则直接读取 public/generated。建议配置：

```nginx
location ^~ /generated/ {
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_cache off;
}
```

APP_DATA_DIR 不得放在公开网站目录内。旧版 public/generated 不能单独通过另一个静态站点暴露；迁移核对完成后可另行归档旧文件。本次未删除历史原图。

测试：node --test tests/image-isolation.test.cjs tests/session-isolation.test.cjs
