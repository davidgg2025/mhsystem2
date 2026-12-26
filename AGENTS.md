# AGENTS.md

本文件面向参与开发/维护本仓库的工程师与自动化代理。**开工前先读 `HANDOFF.md`（最高优先级）**；
详细接口与历史口径见 `docs/CONTRACTS.md`（按需查阅）；功能地图见 `docs/MAP.html`；文档索引见 `docs/README.md`。

**产品定位**：模型运营组件（`mhsystem`）——辅助模型运营工程师日常工作的本地单机、离线组件（OpenAI 兼容服务，如 vLLM / SGLang / Ollama / OpenAI / DeepSeek 的拨测 / 压测 / 常态监测 / 异常闭环 / 报告）。
服务对象是模型运营工程师（本机使用 + 只读报告共享）。**不做**多用户权限、远程部署、多租户。

**维护原则（2026-12-22 起）**：界面轻量、逻辑简单、优先删减。不新增页面/大弹窗/配置项；新需求先想能否用既有能力复用；
一次可以处理多件事，但每件事仍保持小而清晰；提交说明按事项分类列明，确保后续迭代可快速完成与回退。
**每次迭代必须递增版本号**（`backend/app/core/config.py` 的 `VERSION`，前端与 `start.bat` 自动读取；打包文件名沿用同一版本号），提交前确认版本号已更新。
**能并行的改动尽量并行开发**：互不依赖的任务使用并行子代理/并行工作流，主控先划分互不重叠的文件所有权与接口约定，避免同文件并发写冲突；完成后统一构建、全量自检并提交。同文件或强依赖改动按顺序合并。

## 运行约束（必须遵守）

1. **仅监听回环地址**：`PLATFORM_HOST` 只允许 `127.0.0.1`（其他值 `StartupError`）。
2. **单进程单 worker**：`app.launch` 固定 `workers=1`、`reload=False`，不引入多 worker/热重载。
3. **本地访问保护**：HTTP 校验 `Host`（`127.0.0.1`/`localhost` 且端口一致）与写请求 `X-Local-Token`（令牌由 `create_app` 注入 `index.html`）；WebSocket `/api/ws` 额外校验本机同源 `Origin` 与 `?token=` 本地令牌（前端自动附带）。
4. **时间约定**：持久化与接口统一本地 naive ISO8601（`core/timeutil.py`），不用 UTC/时区偏移。
5. **数据目录**：默认 `<repo>/data`（`PLATFORM_DATA_DIR` 可覆盖）；**不修改、不提交 `data/`**。
6. **备份**：必须走 SQLite Online Backup API（`services/backup.py` / `db/migrations.py`），禁止直接复制 `app.db`。
7. **运行期离线、开发期可构建**（2026-12-25 起）：
   - **运行期红线**：`start.bat` 启动的服务只依赖 Python，前端所有资源必须由本机静态文件提供，**禁止 CDN、外链、联网资源**；运行期不依赖 Node。
   - **开发期放开**：允许在 `frontend/` 使用 Node + Vite + TypeScript + npm 依赖（Vue 3 + ECharts + Naive UI）；依赖锁定在 `frontend/package-lock.json`，`frontend/node_modules/` 不入库；后端仍不新增运行时第三方依赖。
   - **产物入库**：`frontend/dist/` 是构建产物，**必须提交入库**；改前端源码后重新构建，并连同产物一起提交。
   - **迁移路线（路线 2，2026-12-25 已落地）**：已从零构建 JS 迁到 Vite + TypeScript + Vue SFC，并按模块整体切换 **Naive UI**；视图源码在 `frontend/src/js/views/*.vue`，壳/状态/接口/共享组件在 `frontend/src/js/`。不要再新增零构建 JS 视图或长期混用自有组件与 Naive UI。
8. **实时通道**：统一 WebSocket `/api/ws`（`services/ws.py`），浏览器不用 SSE。
9. **schema 版本 4**：只追加迁移（`db/migrations.py` 的 `MIGRATIONS` 列表顺序追加），不改历史迁移；当前允许的简化不删表。
10. **同步阻塞操作必须 `await asyncio.to_thread(...)`**：压缩、目录遍历、大文件读写、`sqlite3.connect`、图像处理等；控制面与测量面共用事件循环，阻塞会污染 TTFT/TPOT 测量。

## 模块边界

| 目录 | 职责 | 约束 |
|---|---|---|
| `backend/app/core` | 配置校验、安全中间件、日志脱敏、本地时间、统一错误 `AppError` | 不依赖上层 services |
| `backend/app/db` | `Database`（单连接 aiosqlite + 可重入锁）、`migrations`（顺序迁移+迁移前备份） | 事务用 `async with db.transaction()` |
| `backend/app/repositories` | 表读写与 JSON 编解码（targets/dials/stress/monitor/plans/chat/settings/images/incidents/audit/target_changes 等） | 不含业务校验；SQL 参数化 |
| `backend/app/clients` | OpenAI 兼容客户端、接入类型预设 `providers.py`（引擎差异集中声明）、vLLM `/metrics` 全量解析与命中率计算 | 网络异常转结构化错误；业务层不直接硬编码引擎判断 |
| `backend/app/services` | 目标/拨测/压测/任务组/诊断/报告/WS/监测/异常/建议/基线/审计/计划/体验对话/压测策略（原模板）/维护/设置/日历/图片/备份 | 密钥与请求头对外必须脱敏；`dialer`/`stressor`/`planner`/`monitor`/`chat` 互不依赖 |
| `backend/app/api/routes.py` / `routes_ops.py` | `/api/*` REST 路由 | JSON 返回；错误统一 `{"error":{"code","message","details"}}` |
| `backend/app/main.py` | `create_app`、lifespan、异常处理、静态托管与令牌注入 | lifespan 内迁移、启动复位、启动备份 |
| `frontend/src`（源码） / `frontend/dist`（构建产物，入库） | 前端源码与构建产物：Vite + TS + Vue SFC + Naive UI，视图在 `src/js/views/*.vue`，壳/状态/接口/共享组件在 `src/js/`；构建产物 `frontend/dist` 提交入库。令牌头由 API 模块自动附带；状态筛选写回 hash 用 `replaceState`（不用 `location.hash` 赋值） | 运行期零外链/零联网；优先复用既有组件/样式，不新增样式覆盖层；Naive UI 按模块整体切换，不长期混用 |
| `frontend/src/js/ui.js` / `shell.js` / `store.ts` | 设计系统组件 / 命令面板·通知·任务条 / 全局状态 | 状态词与语义色全站统一（含 `abnormal`/`unhealthy`）；保持职责划分，不反向依赖视图 |
| `backend/app/tray.py` | Windows 托盘（轮询 + 菜单动作） | 不得直接操作 asyncio 对象；令牌只在内存；不可用时整体降级 |
| `tests/` | pytest + `frontend_smoke.mjs`（CDP）+ `test_frontend_routes.py`（前端路径必须命中后端路由；禁止控件同时挂 `v-model` 与 `@change`） | 不依赖真实 vLLM；冒烟不引第三方依赖；筛选控件用 `v-model` + `watch`；静态契约扫 `frontend/src`，`check.py` 前端检查为 `vue-tsc` + `vitest` + 构建产物存在性，`--full` 跑浏览器冒烟 |

## 高频口径速查（完整版见 `docs/CONTRACTS.md`）

- 健康检查：`GET /api/health` 返回 `app="mhsystem"`、`version`、`mode`、`instance_id`、`host`、`port`。
- 运行模式：`GET/POST /api/mode`、`POST /api/mode/demo/reset`；模式存于基础数据目录 `mode.json`，演示模式使用独立 `<base>/demo/` 数据作用域并自动写入预置演示数据（计划暂停、监测不自动启动）；切换前需无运行中压测/拨测/监测/计划（409 `MODE_BUSY`）。
- 目标：`api_key` 只写不读（返回 `has_api_key`/`api_key_masked`）；`extra_headers` 脱敏；`gpu_count_confirmed` 由显式 `gpu_count` 置真；`provider` 取 `auto|vllm|sglang|ollama|openai|deepseek|custom`，存于 `capabilities.provider`（用户选择）与 `capabilities.provider_effective`（探测生效），`GET /api/providers` 返回预设目录。
- 拨测/压测分位数：nearest-rank（`services/metrics.py`）；实际命中率优先响应口径 `Σcached/Σprompt`，否则 Prometheus 口径并标 `actual_hit_rate_source`；缺失指标返回 `null`，不冒充 0。
- 拨测与计划：策略不含模型目标；`/api/plans/*` 支持 `interval|daily|weekly|once`、维护窗口、重试、优先级、`cancel` 三种模式；同目标最多一个启用计划。
- 监测与异常：`/api/monitor/*`、`/api/incidents*`（状态 `open/acknowledged/in_progress/resolved/ignored/false_positive`，关闭需 `close_reason`，已关闭不可再静默）；离线只开 1 条异常；关闭时同步关闭同目标同类型开放事件，复发新建带 `previous_incident_id`；`/api/incidents?source=monitor|dial` 按来源分开（监测告警 / 拨测 SLO 告警）。
- **模块独立**：拨测（`/api/dials*`、`/api/strategies*`、`/api/plans*`）、压测（`/api/stress*`）、监测（`/api/monitor*`）互不读取彼此数据、互不阻塞；各自有独立总览与历史查询。首页 `#/dashboard` 为工作台入口（不混数据）。前端按三个侧栏模块组织，模块内为外壳统一渲染的横向子页签：拨测管理（`#/history` 拨测总览、`#/dial-strategies` 拨测策略、`#/dial-test` 拨测测试、`#/dial-plans` 拨测计划、`#/dial-records` 拨测记录、`#/dial-alerts` 拨测告警、`#/dial-analysis` 数据分析、`#/dial-operations` 运营报告、`#/dial-settings` 拨测设置）、压测管理（`#/reports` 压测总览、`#/stress-strategies` 压测策略、`#/stress-run` 执行压测、`#/stress-records` 压测记录、`#/stress-analysis` 数据分析、`#/stress-operations` 运营报告、`#/stress-settings` 压测设置）、监测管理（`#/monitor` 监测总览、`#/monitor-alerts` 监测告警、`#/monitor-analysis` 数据分析、`#/monitor-operations` 运营报告、`#/monitor-settings` 监测设置）；`#/settings` 系统设置只放平台共性配置（工作时间、通用限制、告警通知、备份恢复、数据清理、操作留痕、系统信息），模块专属参数在各模块设置页；`#/incidents` 保留为兼容的全局告警中心（侧栏不展示）；侧栏只展示模块级入口（工作台、模型目标、模型体验、拨测管理、压测管理、监测管理、时间日历、系统设置），不再有独立「运营报告」入口；旧路由（`dial-management`、`stress`、`stress-compare`、`operations` 等）由 `shell/route.ts` 兼容重定向到对应新页签。
- 报告：压测报告写 `data/reports/`；`GET /api/reports` 列文件；运营周报/月报导出（`/api/reports/operations/export`）自动归档到 `data/reports/`；模型版本对比 `GET /api/reports/model-versions?days=30`。
- 告警：Webhook 渠道/投递/升级（`/api/notify/*`）；`open`/`ack`/`status` 推送，启动回填与静默期不重复推。
- 审计：写操作进 `audit_logs`（`GET /api/audit`），失败只记日志不阻断业务。
- 设置：`PUT /api/settings` 支持局部提交（模块设置页各存各的字段）；`default_slo` 局部提交时与现有值合并而非重置；设置校验失败返回 400 `INVALID_SETTINGS`。

## 常用命令

```bash
python scripts/check.py --quick     # 秒级开发自检（语法/路由契约/构建/迁移）
python scripts/check.py             # 快检（提交前必跑，约 1 分钟）
python scripts/check.py --full      # 全检含浏览器冒烟（改前端提交前必跑，约 2–3 分钟）
.venv/Scripts/python.exe -m pytest tests/test_xxx.py -q   # 单模块测试
./start.bat  /  ./stop.bat          # 启动 / 停止平台（仅 127.0.0.1:8765）
cd frontend && npm ci && npm run build   # 前端构建（vue-tsc + vite；改前端源码后必跑并提交 frontend/dist）
```
