# mhsystem 现状架构模型摘要

- **场景技能**：`system-modeler`（现状架构建模）
- **配套格式技能**：`c4model`（Structurizr DSL）、`graphviz`（Graphviz DOT）
- **建模基线**：commit `748bc0b`（2026-12-22，分支 `master`，工作区干净）
- **范围**：当前状态（current-state）架构，不含目标架构；代码、配置、迁移与测试优先，文档仅作交叉验证
- **配套产物**：
  - `system-context.dsl` — C4 系统上下文 / 容器 / 组件视图源码（Structurizr DSL）
  - `system-model.dot` — 后端模块与数据/依赖关系图（Graphviz DOT，L3）
  - `system-model.evidence.md` — 节点/关系证据索引、置信度与未知项
  - `architecture-understanding.md` — 业务领域、数据所有权、生命周期与端到端路径
  - `architecture-health-report.md` — 架构健康度检查结果
  - `living-architecture-checks.md` — 刷新与一致性检查命令

## 1. 一句话模型

`mhsystem` 是一个**模型运营组件**（辅助模型运营工程师日常工作的本地单机、离线组件）：单进程 FastAPI 应用托管 Vue 3 + Naive UI + ECharts 前端（源码 `frontend/src`，Vite 构建产物 `frontend/dist`），通过 OpenAI 兼容客户端与引擎 `/metrics` 探测外部模型服务，把拨测、压测、常态监测、异常闭环、报告与运营汇总的全部状态持久化到一个 SQLite 文件（schema v4，17 张业务表）和 `data/` 文件目录中；Windows 托盘作为可选的本机伴随进程（同进程内线程）轮询健康状态并提供菜单动作。

## 2. 系统边界与外部参与者

| 参与者 / 外部系统 | 关系 | 证据 | 置信度 |
|---|---|---|---|
| 模型运营工程师（第一用户） | 通过本机浏览器访问 `http://127.0.0.1:8765`，并通过 Windows 托盘执行快捷动作 | `AGENTS.md:6-7`、`backend/app/launch.py:62-105`、`backend/app/tray.py:478-482` | high |
| 业务负责人（第二用户） | 使用同一单机界面只读查看「运营报告」页并导出周报/月报；系统不做多用户权限/角色隔离 | `AGENTS.md:6-7`、`frontend/src/js/app.js`、`backend/app/api/routes_ops.py:212-275` | medium（角色是产品约定，不是代码强制权限） |
| OpenAI 兼容模型服务（外部） | 被监测/拨测/压测的目标；兼容接口 + 可选 `/metrics`、`/health`、`/version`、`/tokenize`、`/v1/models`（引擎差异由接入类型预设处理） | `backend/app/clients/openai_client.py`、`backend/app/clients/vllm_metrics.py`、`backend/app/services/target_service.py:404` | high |
| Webhook 接收方（外部） | 异常/告警推送目标 | `backend/app/services/notify.py:193-231`、`backend/app/api/routes_ops.py:280-331` | high（本系统侧）；接收端行为 unknown |

**信任边界**：仅监听 `127.0.0.1`（`backend/app/core/config.py:11,67-74`）；HTTP 中间件校验 `Host`/端口与写请求 `X-Local-Token`（`backend/app/core/security.py:59-82`）；WebSocket `/api/ws` 额外校验本机同源 `Origin` 与令牌（`backend/app/api/routes.py:995-1011`）。无租户、无多用户角色、无远程部署形态。

## 3. 容器一览（L2）

| 容器 | 形态 | 职责 | 关键证据 |
|---|---|---|---|
| 浏览器前端 SPA | Vue 3 + Naive UI + ECharts，开发期 Vite + TypeScript + Vue SFC 构建（源码 `frontend/src`，产物 `frontend/dist` 静态托管） | 18 个 Vue SFC 页面视图（`views/*.vue`）、hash 路由、全局外壳（命令面板/通知中心/后台任务条）、API 客户端自动附带令牌 | `frontend/src/js/app.js`、`frontend/src/js/api.ts`、`frontend/vite.config.ts`、`frontend/dist/index.html` |
| FastAPI 后端应用 | 单进程单 worker（`workers=1, reload=False`） | `create_app` 装配全部仓储、服务、路由；lifespan 内执行迁移、复位中断任务、异常回填、监测/计划自动启动、启动备份、告警升级循环 | `backend/app/launch.py:84-92`、`backend/app/main.py:102-289` |
| Windows 系统托盘 | Python 进程内辅助线程（`pystray`，可选） | 轮询 `/api/health`、`/api/running`、`/api/monitor/overview`、`/api/stress/tasks`、`/api/plans`，告警去重与菜单动作；异常/非 Windows 时整体降级 | `backend/app/tray.py:478-482`、`backend/app/launch.py:99-105` |
| SQLite `app.db` | 单文件，WAL、`busy_timeout=5000`、`foreign_keys=ON`，单连接 + 可重入事务锁 | 全部业务状态持久化，schema v4（17 张业务表 + `schema_version`） | `backend/app/db/database.py:11-98`、`backend/app/db/migrations.py:407` |
| `data/` 文件目录 | 本地文件系统 | `backups/`（SQLite Online Backup）、`reports/`（压测 HTML/CSV 与运营报告）、`images/`、`certs/`、`logs/` | `backend/app/core/config.py:47-65`、`backend/app/services/backup.py:13-28`、`backend/app/services/report.py:435-440` |

## 4. 后端分层与装配（L3）

| 层 | 目录 / 模块 | 约束（代码可验证） |
|---|---|---|
| 核心支撑 | `backend/app/core/*` | 配置校验（`config.py`）、本地守卫（`security.py`）、本地 naive 时间（`timeutil.py`）、`AppError`（`errors.py`）、日志脱敏（`logging.py`）；不依赖 services |
| 数据库 | `backend/app/db/*` | `Database` 单连接 + 可重入锁 + `BEGIN IMMEDIATE` 事务；`MIGRATIONS` 顺序追加 v1–v4，迁移前备份、失败回滚 |
| 仓储 | `backend/app/repositories/*`（11 个模块，12 个仓储类） | 仅表读写与 JSON 编解码；SQL 参数化；无业务校验 |
| 外部客户端 | `backend/app/clients/*` | OpenAI 兼容客户端（流式/多模态/usage/tokenize，`trust_env=False`）；vLLM Prometheus 全量解析与命中率计算 |
| 业务服务 | `backend/app/services/*`（26 个模块） | 拨测 `dialer`、压测 `stressor`、任务组 `planner`、监测 `monitor`、计划调度 `schedule`、SLO 看守 `slo_watch`、异常 `incidents`、基线 `baseline`、通知 `notify`、审计 `audit`、报告 `report`、运营 `operations` / `operations_report`、版本对比 `version_compare`、体验对话 `chat`、目标 `target_service`、维护 `maintenance`、备份 `backup`、设置/日历/模板/图片/实时通道等 |
| 接口层 | `backend/app/api/routes.py`（87 个 HTTP + 1 个 WS）、`routes_ops.py`（21 个 HTTP） | 统一 `/api` 前缀；错误统一 `{"error":{"code","message","details"}}`；路由只编排，不直接写 SQL |
| 应用工厂 | `backend/app/main.py` | 显式构造依赖并挂到 `app.state`：`main.py:112-218`；启动序列：`main.py:220-268`；关闭序列：`main.py:278-289` |

**装配中的关键依赖方向**（详见 `system-model.dot` 与证据索引）：

- `schedule → dialer`（`services/schedule.py:21,713`）；`dialer → slo_watch → incidents`（`services/dialer.py:289-291`、`services/slo_watch.py:54,78`）。
- `monitor → incidents`（`services/monitor.py:637`）；`incidents → baseline / notify / audit`（`main.py:134`、`services/incidents.py:8`）。
- `stressor → planner`（`services/stressor.py:19`）；`operations → incidents_repo + monitor_repo`（`main.py:135`）；`version_compare` 只读 `dial_records`（`services/version_compare.py:4`）。
- 三个测量服务的数据入口彼此隔离：`dialer` 只写 `dial_records`，`stressor` 只写 `stress_tasks`，`monitor` 只写 `monitor_*`（各服务构造函数仅接收自己的仓储 + `TargetRepository`，`main.py:140-164`）。

## 5. 关键运行时关系

- **前端 → 后端**：REST `/api/*`（写请求由 `api.js` 附带 `X-Local-Token`）与 WebSocket `/api/ws`（`?token=`）；`backend/app/main.py:336-371` 挂载路由与静态资源，并把 `__LOCAL_TOKEN__` 注入 `index.html`。
- **后端 → SQLite**：所有读写经 `Database` 单连接排队，事务期间其他协程等待锁（`backend/app/db/database.py:40-98`）。
- **后端 → 外部 vLLM**：拨测/压测/监测/目标探测/体验对话通过 `LLMClient` 与指标解析客户端访问目标（`services/dialer.py:127`、`services/monitor.py:506`、`services/stressor.py:162`、`services/target_service.py:404`、`services/chat.py:140`）。
- **同步任务**：拨测计划调度、监测循环、压测任务、告警升级（每 60s）全部运行在同一事件循环内，通过 `WsHub` 广播进度（`main.py:250-263`、`services/ws.py:10-65`）。
- **数据生命周期**：lifespan 开始时执行迁移、复位中断任务、将历史开放监测事件回填为异常、按配置自动启动监测与计划、执行启动备份（`main.py:112-268`）；shutdown 时取消升级循环并关闭监测/计划/压测与数据库（`main.py:278-289`）。

## 6. 业务能力 → 代码映射（速查）

| 能力 | 前端入口（hash） | 后端入口 | 核心模块 |
|---|---|---|---|
| 工作台（模块入口） | `#/dashboard`（`Home.vue`，无 API 调用） | — | `frontend/src/js/views/Home.vue` |
| 模型目标 | `#/targets` | `/api/targets*` | `target_service`、`target_changes`、`images` |
| 拨测与拨测总览 | `#/dial-management`、`#/history` | `/api/dials*`、`/api/strategies*`、`/api/plans*`、`/api/calendar*` | `dialer`、`schedule`、`slo_watch`、`calendar_service` |
| 压测与压测总览 | `#/stress`、`#/reports` | `/api/stress*`、`/api/reports*` | `stressor`、`planner`、`diagnostics`、`report` |
| 常态监测 | `#/monitor` | `/api/monitor*` | `monitor`、`metrics`、`baseline` |
| 告警处置 | `#/incidents`（`?source=monitor\|dial` 分栏） | `/api/incidents*`、`/api/notify*` | `incidents`、`notify`、`audit`、`recommendations` |
| 运营报告 | `#/operations` | `/api/reports/operations*`、`/api/reports/model-versions` | `operations`、`operations_report`、`version_compare` |
| 模型体验 | `#/chat` | `/api/chat/*`、`/api/ws` | `chat`、`prompts`、`images` |
| 设置与运维 | `#/settings`、`#/calendar` | `/api/settings`、`/api/system/*`、`/api/templates*` | `settings_service`、`maintenance`、`backup`、`templates` |

## 7. 证据强度与未知项

- **高置信度**：上方所有容器、分层、表、关键依赖与安全约束均有直接代码/配置/迁移/测试证据（见 `system-model.evidence.md` 的 `sourceRefs`）。
- **中置信度**：业务负责人的“只读”定位是产品约定，代码上没有角色/权限强制（`AGENTS.md:6`）。
- **unknown / 待验证**：
  1. `usage_events` 表存在于 v4 迁移（`backend/app/db/migrations.py:373-384`），但全仓无代码读写，`/api/system/usage` 返回的是磁盘占用（`backend/app/api/routes.py:111-113`），其原始用途已不可从现行代码确认。
  2. 外部 Webhook 接收端的可达性、重试与幂等行为属于外部系统，本次未验证。
  3. 运行时性能与负载特征（事件循环是否被阻塞、单连接吞吐）需运行态遥测，本次未采集；仅通过 `check.py` 心跳回归测试间接约束。
  4. `docs/MAP.html` 已过期（见健康度报告 F1），不能作为现行业务地图证据；真实能力映射以本模型与代码为准。
