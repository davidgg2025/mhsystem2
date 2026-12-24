# AGENTS.md

本文件面向参与开发/维护本仓库的工程师与自动化代理。**开工前先读 `HANDOFF.md`（最高优先级）**；文档索引见 [docs/README.md](docs/README.md)；接口口径见 [docs/CONTRACTS.md](docs/CONTRACTS.md)；产品边界见 [docs/PRODUCT.md](docs/PRODUCT.md)；架构现状见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)；设计规范见 [docs/DESIGN.md](docs/DESIGN.md)；运维回滚见 [docs/OPERATIONS.md](docs/OPERATIONS.md)。

**产品定位**：本地单机、离线的大模型服务健康监测平台（OpenAI 兼容服务，如 vLLM / SGLang / Ollama / OpenAI / DeepSeek 的拨测 / 压测 / 常态监测 / 异常闭环 / 报告）。
第一用户是模型运维工程师，第二用户是业务负责人。**不做**多用户权限、远程部署、多租户。

**维护原则（2026-12-22 起）**：界面轻量、逻辑简单、优先删减。不新增页面/大弹窗/配置项；新需求先想能否用既有能力复用；
每次只改一件事，小步提交，确保后续迭代可快速完成。

## 运行约束（必须遵守）

1. **仅监听回环地址**：`PLATFORM_HOST` 只允许 `127.0.0.1`（其他值 `StartupError`）。
2. **单进程单 worker**：`app.launch` 固定 `workers=1`、`reload=False`，不引入多 worker/热重载。
3. **本地访问保护**：HTTP 校验 `Host`（`127.0.0.1`/`localhost` 且端口一致）与写请求 `X-Local-Token`（令牌由 `create_app` 注入 `index.html`）；WebSocket `/api/ws` 额外校验本机同源 `Origin` 与 `?token=` 本地令牌（前端自动附带）。
4. **时间约定**：持久化与接口统一本地 naive ISO8601（`core/timeutil.py`），不用 UTC/时区偏移。
5. **数据目录**：默认 `<repo>/data`（`PLATFORM_DATA_DIR` 可覆盖）；**不修改、不提交 `data/`**。
6. **备份**：必须走 SQLite Online Backup API（`services/backup.py` / `db/migrations.py`），禁止直接复制 `app.db`。
7. **离线可用**：前端零构建、依赖在 `frontend/dist/vendor/`，不引入 CDN/联网/新第三方依赖。
8. **实时通道**：统一 WebSocket `/api/ws`（`services/ws.py`），浏览器不用 SSE。
9. **schema 版本 4**：只追加迁移（`db/migrations.py` 的 `MIGRATIONS` 列表顺序追加），不改历史迁移；当前允许的简化不删表。
10. **同步阻塞操作必须 `await asyncio.to_thread(...)`**：压缩、目录遍历、大文件读写、`sqlite3.connect`、图像处理等；控制面与测量面共用事件循环，阻塞会污染 TTFT/TPOT 测量。
11. **实时任务独占**：压测与「模型体验」禁止并发；运行中压测会阻塞新压测并共享压测锁；错误返回 409 `BUSY`。
12. **前端防重入与错误三态**：`loading` 期间按钮禁用；页面加载失败显示错误原因 + 操作建议 + 重试按钮；危险操作二次确认。
13. **页面状态写回**：视图状态（筛选、时间范围、页码、当前异常）用 `history.replaceState` 同步到 hash 查询串，不使用 `location.hash` 赋值，避免路由重挂载；跨页异步回调不得回退旧路由。
14. **进程与端口**：单实例保护检查 `GET /api/health` 的 `app=="mhsystem"`；停止优先 `./stop.bat` / `scripts/stop_platform.sh`，不要误杀其他 Python 进程。

## 模块边界

| 目录 | 职责 | 约束 |
|---|---|---|
| `backend/app/core` | 配置校验、安全中间件、日志脱敏、本地时间、统一错误 `AppError` | 不依赖上层 services |
| `backend/app/db` | `Database`（单连接 aiosqlite + 可重入锁）、`migrations`（顺序迁移+迁移前备份） | 事务用 `async with db.transaction()` |
| `backend/app/repositories` | 表读写与 JSON 编解码（targets/dials/stress/monitor/plans/chat/settings/images/incidents/audit/target_changes 等） | 不含业务校验；SQL 参数化 |
| `backend/app/clients` | OpenAI 兼容客户端、接入类型预设 `providers.py`（引擎差异集中声明）、vLLM `/metrics` 全量解析与命中率计算 | 网络异常转结构化错误；业务层不直接硬编码引擎判断 |
| `backend/app/services` | 目标/拨测/压测/任务组/诊断/报告/WS/监测/异常/建议/基线/审计/计划/体验对话/模板/维护/设置/日历/图片/备份 | 密钥与请求头对外必须脱敏；`dialer`/`stressor`/`monitor`/`chat` 运行期状态互不依赖；允许复用无状态纯函数（如 `planner`、`metrics`、`diagnostics`） |
| `backend/app/api` | `/api/*` REST 路由（`routes.py` / `routes_ops.py`） | JSON 返回；错误统一 `{"error":{"code","message","details"}}` |
| `backend/app/main.py` | `create_app`、lifespan、异常处理、静态托管与令牌注入 | lifespan 内迁移、启动复位、启动备份 |
| `frontend/dist` | Vue 3 全局构建 + ESM 视图，无构建步骤；令牌头由 `js/api.js` 自动附带；状态筛选写回 hash 用 `replaceState` | 优先复用既有 class/组件（`js/ui.js`、`components.js`），不新增样式覆盖层 |
| `js/ui.js` / `shell.js` / `store.js` | 设计系统组件 / 命令面板·通知·任务条 / 全局状态 | 状态词与语义色全站统一（含 `abnormal`/`unhealthy`） |
| `backend/app/tray.py` | Windows 托盘（轮询 + 菜单动作） | 不得直接操作 asyncio 对象；令牌只在内存；不可用时整体降级 |
| `tests/` | pytest + `frontend_smoke.mjs`（CDP）+ `test_frontend_routes.py`（前端路径必须命中后端路由；禁止控件同时挂 `v-model` 与 `@change`） | 不依赖真实 vLLM；冒烟不引第三方依赖；筛选控件用 `v-model` + `watch` |

## 高频口径速查（完整版见 `docs/CONTRACTS.md`）

- 健康检查：`GET /api/health` 返回 `app="mhsystem"`、`version`、`instance_id`、`host`、`port`。
- 目标：`api_key` 只写不读（返回 `has_api_key`/`api_key_masked`）；`extra_headers` 脱敏；`gpu_count_confirmed` 由显式 `gpu_count` 置真；`provider` 取 `auto|vllm|sglang|ollama|openai|deepseek|custom`，存于 `capabilities.provider`（用户选择）与 `capabilities.provider_effective`（探测生效），`GET /api/providers` 返回预设目录。
- 拨测/压测分位数：nearest-rank（`services/metrics.py`）；实际命中率优先响应口径 `Σcached/Σprompt`，否则 Prometheus 口径并标 `actual_hit_rate_source`；缺失指标返回 `null`，不冒充 0。
- 拨测与计划：策略不含模型目标；`/api/plans/*` 支持 `interval|daily|weekly|once`、维护窗口、重试、优先级、`cancel` 三种模式；同目标最多一个启用计划；错过的每日/每周计划最多补跑一次。
- 时间与时段：持久化/接口用本地 naive ISO8601，含 `+08:00`/`Z`/毫秒则归一化；`/api/dials`、`/api/monitor*`、`/api/incidents*` 返回 `time_slot/label`；计划按本地工作时段 + 日历判断，跨节假日的“今日”窗口可能不跑。
- 启动复位：每次启动把所有 `running/pending` 压测任务置 `failed`（`error_message="服务重启，任务中断"`），并将进行中的拨测/压测动作以“服务重启/被取消”收尾；监控探测/推理异常按失败记录，不崩接口。
- 监测：`/api/monitor/*`、`/api/incidents*`（状态 `open/acknowledged/in_progress/resolved/ignored/false_positive`，关闭需 `close_reason`，已关闭不可再静默）；离线只开 1 条异常；关闭时同步关闭同目标同类型开放事件，复发新建带 `previous_incident_id`；`/api/incidents?source=monitor|dial` 按来源分开（监测告警 / 拨测 SLO 告警）。
- **模块独立**：拨测（`/api/dials*`、`/api/strategies*`、`/api/plans*`）、压测（`/api/stress*`）、监测（`/api/monitor*`）互不读取彼此数据、互不阻塞；各自有独立总览与历史查询。首页 `#/dashboard` 为工作台入口（只做汇总与导航，不混合三模块明细）。前端按模块成组：拨测（`#/history` 拨测总览、`#/dial-management` 拨测任务、`#/dial-alerts` 拨测告警、`#/dial-settings` 拨测设置）、压测（`#/reports` 压测总览、`#/stress` 压测任务、`#/stress-compare` 压测对比、`#/stress-settings` 压测设置）、监测（`#/monitor` 监测总览、`#/monitor-alerts` 监测告警、`#/monitor-settings` 监测设置）；`#/settings` 系统设置只放平台共性配置（工作时间、通用限制、告警通知、备份恢复、数据清理、操作留痕、系统信息），模块专属参数在各模块设置页；`#/incidents` 保留为兼容的全局告警中心（侧栏不展示）。
- 报告：压测报告写 `data/reports/`；`GET /api/reports` 列文件；运营周报/月报导出（`/api/reports/operations/export`）自动归档到 `data/reports/`；模型版本对比 `GET /api/reports/model-versions?days=30`。
- 告警：Webhook 渠道/投递/升级（`/api/notify/*`）；`open`/`ack`/`status` 推送，启动回填与静默期不重复推。
- 审计：写操作进 `audit_logs`（`GET /api/audit`），失败只记日志不阻断业务。
- 设置：`PUT /api/settings` 支持局部提交（模块设置页各存各的字段）；`default_slo` 局部提交时与现有值合并而非重置；设置校验失败返回 400 `INVALID_SETTINGS`。
- 通知：仅 Webhook 渠道；渠道/规则/升级 PUT 替换该段，规则校验失败 400，投递失败记录错误计数；`/api/notify/test` 走同脱敏规则并记录审计。

## 常用命令

```bash
python scripts/check.py --quick     # 秒级开发自检（语法/路由契约/构建/迁移）
python scripts/check.py             # 快检（提交前必跑，约 1 分钟）
python scripts/check.py --full      # 全检含浏览器冒烟（改前端合并前必跑，约 2–3 分钟）
python -m pytest tests/test_xxx.py -q   # 单模块测试
./start.bat  /  ./stop.bat          # 启动 / 停止平台（仅 127.0.0.1:8765）
```
