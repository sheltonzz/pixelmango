# 安全日志部署与验收

适用于当前阿里云 Linux 3、Nginx → 本机 Node.js、systemd 的部署。此实现是技术整改，不是合规认证；须验证实际覆盖、连续性、备份和告警，历史缺失日志不能补造。

## 应用代码

- 默认日志目录：`APP_DATA_DIR/security-logs`。当前生产为 `/var/www/pixelmango/shared/data/security-logs`。可用 `APP_AUDIT_DIR` 指定，但下方归档脚本也须同步调整 SOURCE。
- 每 UTC 日一个 `security-YYYY-MM-DD.jsonl`，目录 0700、文件 0600；应用只追加，不提供用户查看或删除接口，不随任务回收站清理。
- 记录时间、请求编号、HTTP 方法、路由模板、用户 ID（已识别时）、来源 IP、直接连接 IP、状态、结果和耗时。登录尝试账号仅保存 HMAC，用于关联失败尝试，不保存明文用户名。
- 包含登录/注册/退出/改密请求、鉴权拒绝、后台及服务配置操作、普通请求结果、启动、退出、异常退出监测、每分钟心跳。未匹配的路径只保留已知服务前缀，避免恶意路径夹带密钥。路由模板不包含具体任务 ID。
- 不写入请求或响应正文、查询参数、Cookie、Authorization、密码、验证码、模型 Key。两处旧版打印完整模型配置的语句已移除；**既有运行日志可能包含敏感配置，应严格限制访问，评估是否需要轮换已泄露密钥**。
- HTTP 200 但业务 `success:false` 仍记失败；连接中断记 499。
- 同 IP 五分钟内每累计十次 401/403/429，记录异常事件并输出 `SECURITY_REPEATED_ACCESS_FAILURES`。该启发式不等同攻击检测系统，也不能替代云防火墙/主机安全告警。
- 写入失败输出 `SECURITY_AUDIT_WRITE_FAILED`，`/health` 返回 503；下次成功写入恢复。应用不静默宣称日志正常。心跳保证空闲时也能发现写入故障。
- 只信任 loopback 反向代理；本部署的 Nginx 在本机。若以后增加负载均衡或容器网络，应显式配置可信代理，不能直接恢复“信任任意一跳”。

## 上线步骤

先按正常发布流程备份并更新代码。以下目录沿用当前生产配置；不要在 Windows 本地运行 Linux 安装脚本。

```bash
cd /var/www/pixelmango/releases/93dd7d6
sudo bash scripts/install-security-logging.sh
sudo systemctl restart pixelmango.service
curl --fail --max-time 10 http://127.0.0.1:3000/health
sudo systemctl start pixelmango-log-archive.service
sudo systemctl status pixelmango-log-archive.service --no-pager -l
sudo systemctl list-timers --all --no-pager | grep pixelmango-log
```

脚本会备份并调整已知的 `/etc/nginx/conf.d/pixelmango.conf`，新增独立日志格式/轮转规则、journald 持久化配置和归档定时器。Nginx 检查失败时恢复其配置；已安装则拒绝覆盖，需人工核对。不会修改应用数据库或自动提交 Git。

如服务器有其他 Nginx 虚拟主机（例如旧 `wechat-helper.conf` 的 IP 入口），也需在对应 `server {}` 中加入：

```nginx
access_log /var/log/pixelmango-nginx/access.log pixelmango_security;
```

运行 `sudo nginx -t` 后 reload。检查 `nginx -T`，确认 `location` 层未使用 `access_log off` 或其他覆盖；不要把含密钥的完整配置发到聊天。新访问日志不包含 query、Referer、User-Agent、Cookie，但 `$uri` 会记录路径；不要把密钥放在 URL 路径里。其他原有日志须单独审查脱敏及轮转，安装器不会删除它们。

## 留存策略与限制

| 来源 | 持久化及留存 |
|---|---|
| 应用安全日志 | 原始文件至少 210 天；过期删除前必须已有校验通过的压缩归档 |
| Nginx 专用访问日志 | 每天轮转，保留 210 份；禁止额外 size/maxage 规则提前清理；root 归档另存 |
| 系统 journal | 持久化，最长 210 天、实时缓冲上限 1 GiB；**容量上限会提前清理实时缓冲，不能靠此单项保证六个月** |
| root 日志归档 | `/var/log/pixelmango-archive`，0700/0600，压缩文件 SHA-256 校验；从归档创建算至少 210 天 |

每小时归档一次，收集已结束 UTC 日的应用日志、近七天 journal、已轮转的 Nginx 日志。当天日志保留在实时文件/journal。首次安装只能收集尚存在的历史日志，不能证明之前连续留存；归档中断超过七天或实时日志提前轮转，都要检查缺口并人工补采现存数据。

Nginx 已压缩轮转文件会再次 gzip 封装，恢复时需两次解压。脚本不自动删除低于留存期的日志来腾空间。剩余空间不足 20% 或 2 GiB、应用心跳超过五分钟未更新、文件校验失败会使归档服务失败。应用退出/磁盘满等情况必须及时响应。

**必须配置独立备份与外部监控**：当前磁盘仅 40 GiB，先运行 3–7 天统计实际增长，按 210 天估算并留余量；不足时扩容或将归档迁移到独立受控存储。root 归档降低应用进程篡改风险，但不能防服务器 root 被攻陷或整盘损坏。SHA-256 是完整性校验，不是不可篡改证明。建议同步到另一台仅备份管理员可写的主机或具备保留锁的存储，独立副本同样至少 210 天。

在阿里云监控/现有监控系统配置：`pixelmango.service`、`pixelmango-log-archive.service` 失败，`/health` 非 200，`last-success` 超过两小时，磁盘阈值，`SECURITY_*` 告警。**脚本目前只产生本地告警信号，没有自动给负责人发送短信或邮件；需在云端配置通知接收人并实际测试收到通知。**

## 上线验收（不要只看安装成功）

1. 使用测试账户分别正常登录、故意输错一次密码、未登录请求受限接口、修改一个可恢复设置，确认对应日志的时间、身份、IP、结果正确。不得用真实 Key 做日志泄露测试。
2. 比较代理下来源 IP 与实际客户端；防火墙禁止公网直接访问 3000/3001，只保留必要的 80/443/受限 SSH。
3. 执行以下只读检查，确保脚本目录、计时器、轮转及归档确实有效：

```bash
sudo nginx -t
sudo logrotate -d /etc/logrotate.d/pixelmango-security
sudo journalctl --disk-usage
sudo journalctl -u pixelmango-log-archive.service -n 30 --no-pager
sudo cat /var/log/pixelmango-archive/last-success
sudo du -sh /var/log/pixelmango-archive /var/log/pixelmango-nginx /var/www/pixelmango/shared/data/security-logs
df -h /var/log
timedatectl status
```

4. 次日确认已归档上一 UTC 日；随机挑一个 `.gz`，运行 `sha256sum 文件`，对照旁边 `.sha256` 文件，解压后能检索测试事件。
5. 在隔离测试环境模拟日志目录不可写及归档失败，确认健康检查异常、负责人收到告警；不要在正式环境故意写满磁盘。
6. 在独立副本完成一次恢复演练，记录执行人、时间、结果和缺口。定期检查时钟同步、连续性和权限。

## 参考

- 现行法律：[国家网信办《网络安全法》](https://www.cac.gov.cn/2025-12/29/c_1768735112911946.htm)
- [Nginx 日志模块](https://nginx.org/en/docs/http/ngx_http_log_module.html)
- [systemd journald 留存与容量](https://www.freedesktop.org/software/systemd/man/248/journald.conf.html)
