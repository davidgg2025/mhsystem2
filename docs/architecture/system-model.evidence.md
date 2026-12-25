# 证据索引（system-model.evidence）

- 基线：commit `748bc0b`（2026-12-22，分支 `master`，工作区干净）
- 所有 `sourceRefs` 均在基线上逐条打开核对；无法直接证实的声明标为 `medium` / `low` / `unknown`
- 置信度定义遵循插件参考 architecture-contract（非仓库文件）：high=代码/配置/迁移/测试直接证据；medium=部分信号一致但无直接强制；low=命名/约定推断；unknown=待验证

## 1. 节点证据

### 1.1 参与者与外部系统

| ID | 标签 | 类型 | sourceRefs | 置信度 |
|---|---|---|---|---|
| `actor.operator` | 模型运营工程师（第一用户） | actor | `AGENTS.md:6-7`、`backend/app/launch.py:62-105`、`backend/app/tray.py:478-482` | high |
| `actor.business-owner` | 业务负责人（第二用户，只读运营报告） | actor | `AGENTS.md:6-7`、`frontend/src/js/app.js`、`backend/app/api/routes_ops.py:212-275` | medium（产品约定，非强制权限） |
| `ext.vllm` | vLLM 模型服务（OpenAI 兼容 + Prometheus 指标） | external-system | `backend/app/clients/openai_client.py:1-30`、`backend/app/clients/vllm_metrics.py:1-20`、`backend/app/services/target_service.py:404` | high |
| `ext.webhook` | Webhook 接收方（告警推送目标） | external-system | `backend/app/services/notify.py:53,193-231`、`backend/app/api/routes_ops.py:280-331` | high（本系统侧）/ unknown（接收端） |

### 1.2 容器与数据存储

| ID | 标签 | 类型 | sourceRefs | 置信度 |
|---|---|---|---|---|
| `container.web` | 浏览器前端 SPA（Vue 3 + Naive UI + ECharts，Vite 构建，源码 `frontend/src`，产物 `frontend/dist`） | container | `frontend/src/js/app.js`、`frontend/src/js/api.ts`、`frontend/vite.config.ts`、`frontend/dist/index.html` | high |
| `container.api` | FastAPI 后端应用（单进程单 worker） | container | `backend/app/launch.py:84-92`、`backend/app/main.py:102-373` | high |
| `container.tray` | Windows 系统托盘（可选） | container | `backend/app/tray.py:478-482`、`backend/app/launch.py:99-105` | high |
| `data.sqlite` | SQLite `app.db`（WAL，schema v4，17 业务表） | database | `backend/app/db/database.py:11-38`、`backend/app/db/migrations.py:11-407` | high |
| `data.files` | `data/` 文件目录（backups/reports/images/certs/logs） | datastore | `backend/app/core/config.py:47-65,76-95`、`backend/app/services/backup.py:13-28`、`backend/app/services/report.py:435-440` | high |

### 1.3 前端模块

| ID | 模块 | sourceRefs | 置信度 |
|---|---|---|---|
| `web.app-shell` | `app.js`：PAGE_META + VIEWS + hash 路由 | `frontend/src/js/app.js` | high |
| `web.views` | 18 个页面视图（`views/*.vue`，含 `Home.vue` 工作台 `Operations.vue` 运营报告） | `frontend/src/js/app.js`、`frontend/src/js/views/`（18 个文件） | high |
| `web.home` | 工作台仅入口，无 API 调用 | `frontend/src/js/views/Home.vue` | high |
| `web.api-client` | `api.ts` 自动附带 `X-Local-Token` | `frontend/src/js/api.ts` | high |
| `web.shell` | `shell.js` 命令面板/通知中心/任务条；`ui.js` 设计系统；`store.ts` 全局状态 | `frontend/src/js/shell.js`、`frontend/src/js/ui.js`、`frontend/src/js/store.ts` | high |

### 1.4 后端核心组件与业务服务

| ID | 模块 | 职责（代码确认） | sourceRefs | 置信度 |
|---|---|---|---|---|
| `comp.api.routes` | `routes.py` + `routes_ops.py` | 87 + 21 HTTP 端点 + 1 WebSocket；按 `/api` 前缀编排服务 | `backend/app/api/routes.py`、`backend/app/api/routes_ops.py`、`backend/app/main.py:336-337` | high |
| `comp.api.ws-hub` | `services/ws.py` | `WsHub` 内存订阅/广播，按通道过滤 | `backend/app/services/ws.py:10-65` | high |
| `comp.api.core` | `core/*` | 仅回环绑定、Host/端口/写令牌守卫、naive 时间、`AppError`、日志脱敏 | `backend/app/core/config.py:11,67-95`、`backend/app/core/security.py:15-82`、`backend/app/core/timeutil.py:14-22` | high |
| `comp.api.repositories` | `repositories/*` | 11 模块 / 12 仓储类；参数化 SQL；无业务校验 | `backend/app/main.py:115-126`、`backend/app/repositories/__init__.py:1-6` | high |
| `comp.api.db` | `db/database.py` + `db/migrations.py` | 单连接 aiosqlite + 可重入锁 + `BEGIN IMMEDIATE`；v1–v4 顺序迁移、迁移前备份、失败回滚 | `backend/app/db/database.py:11-98`、`backend/app/db/migrations.py:407,424-506` | high |
| `comp.api.clients` | `clients/*` | OpenAI 兼容客户端；vLLM Prometheus 全量解析与命中率计算 | `backend/app/clients/openai_client.py`、`backend/app/clients/vllm_metrics.py` | high |
| `svc.schedule` | `services/schedule.py` | `ScheduleManager`：计划 CRUD/暂停/恢复/立即执行/取消/调度循环；`start()` 恢复计划；`dialer.run(..., trigger_source="scheduled")` | `backend/app/services/schedule.py:33,481,713`、`backend/app/main.py:165-173,243-248` | high |
| `svc.dialer` | `services/dialer.py` | `Dialer.run`：并发拨测、落库、调用 `slo_watch.evaluate` | `backend/app/services/dialer.py:28-43,60,127,289-291` | high |
| `svc.slo-watch` | `services/slo_watch.py` | 连续未达标开/合并异常，重新达标自动关闭 | `backend/app/services/slo_watch.py:24-86` | high |
| `svc.stressor` | `services/stressor.py` | `StressManager`：单任务与任务组压测、熔断、广播 | `backend/app/services/stressor.py:715,916,1097` | high |
| `svc.planner` | `services/planner.py` | 纯函数：矩阵展开与任务组汇总 | `backend/app/services/planner.py:1-10`、`backend/app/services/stressor.py:19` | high |
| `svc.monitor` | `services/monitor.py` | `MonitorManager`：采样循环、状态机、事件、自动启动、异常接入 | `backend/app/services/monitor.py:275,373,460,637` | high |
| `svc.incidents` | `services/incidents.py` | `IncidentService`：`open_or_merge`、状态流转、推送、升级、基线/审计/通知 | `backend/app/services/incidents.py:51,150,243`、`backend/app/repositories/incidents.py:12-13`、`backend/app/main.py:134,250-263` | high |
| `svc.baseline` | `services/baseline.py` | 监测基线计算 | `backend/app/services/baseline.py:90`、`backend/app/main.py:132`、`backend/app/api/routes_ops.py:145` | high |
| `svc.notify` | `services/notify.py` | Webhook 渠道、投递记录、升级配置 | `backend/app/services/notify.py:53,193-231`、`backend/app/api/routes_ops.py:280-331` | high |
| `svc.audit` | `services/audit.py` | 写操作审计 | `backend/app/services/audit.py:30`、`backend/app/api/routes.py:116-128` | high |
| `svc.operations` | `services/operations.py` | 只读 SLA/可用性/MTTR/容量汇总（排除压测样本与学习期） | `backend/app/services/operations.py:1-11,61`、`backend/app/main.py:135` | high |
| `svc.operations-report` | `services/operations_report.py` | 运营周报/月报 CSV/HTML 渲染 | `backend/app/services/operations_report.py`、`backend/app/api/routes_ops.py:12,238-260` | high |
| `svc.version-compare` | `services/version_compare.py` | 只读 `dial_records` 做模型版本对比 | `backend/app/services/version_compare.py:4,158`、`backend/app/main.py:136` | high |
| `svc.report` | `services/report.py` | 压测 HTML/CSV 报告、对比与诊断 | `backend/app/services/report.py:435-440`、`backend/app/api/routes.py:712-733` | high |
| `svc.chat` | `services/chat.py` | 会话持久化 + 流式对话 | `backend/app/services/chat.py:17,140`、`backend/app/api/routes.py:192-212` | high |
| `svc.target-service` | `services/target_service.py` | 目标 CRUD、探测、图片测试、导入导出 | `backend/app/services/target_service.py:72,404`、`backend/app/api/routes.py:288-378` | high |
| `svc.maintenance` | `services/maintenance.py` | 导出/恢复/清理/磁盘占用/运行阻塞检查 | `backend/app/services/maintenance.py:112,178-222`、`backend/app/api/routes.py:111-170` | high |
| `svc.backup` | `services/backup.py` | SQLite Online Backup API + 启动/每日/手动备份与保留 | `backend/app/services/backup.py:13-28,46-83` | high |
| `svc.calendar` | `services/calendar_service.py` | 工作时段/节假日/调休标签判定 | `backend/app/services/calendar_service.py:22`、`backend/app/api/routes.py:746-760` | high |
| `svc.settings` | `services/settings_service.py` | 全局设置读写 | `backend/app/services/settings_service.py:125`、`backend/app/api/routes.py:233-255` | high |
| `svc.templates` | `services/templates.py` | 请求模板 | `backend/app/services/templates.py:82`、`backend/app/api/routes.py:171-190` | high |
| `svc.images` | `services/image_service.py` | 图片库文件与记录 | `backend/app/services/image_service.py:31`、`backend/app/api/routes.py:260-281` | high |

### 1.5 数据所有权（表 → 仓储 → 用途）

| 表 | 仓储模块 | 用途 / 生命周期 | 证据 |
|---|---|---|---|
| `targets` | `repositories/targets.py` | 模型目标（密钥只写不读，对外脱敏） | `migrations.py:11-39` |
| `dial_records` | `repositories/dials.py` | 拨测记录（宽表列存储指标与命中率；running 启动复位为 interrupted） | `migrations.py:40-94`、`main.py:220` |
| `stress_tasks` | `repositories/stress.py` | 压测单任务/任务组（`config_json`/`summary_json`/`timeseries_json` 等 JSON 列） | `migrations.py:116-153`、`main.py:221` |
| `monitor_samples` / `monitor_rollups` | `repositories/monitor.py` | 原始采样与 1 分钟降采样（JSON 指标列） | `migrations.py:155-186` |
| `monitor_events` | `repositories/monitor.py` | 监测事件，v4 增加 `incident_id`/`last_seen_at`/`occurrence_count` | `migrations.py:188-204,386-388` |
| `dial_strategies` / `dial_plans` / `plan_runs` | `repositories/plans.py` | 策略、计划与执行历史（v4 增加调度模式/维护窗口/重试/优先级/取消字段） | `migrations.py:206-244,260-300,390-404` |
| `chat_sessions` | `repositories/chat.py` | 模型体验会话 | `migrations.py:246-256` |
| `settings` / `images` | `repositories/settings.py` / `images.py` | 全局设置 / 图片库记录 | `migrations.py:96-114` |
| `incidents` / `incident_events` | `repositories/incidents.py` | 异常工单与事件流；状态 `open/acknowledged/in_progress` 与 `resolved/ignored/false_positive` | `migrations.py:304-345`、`repositories/incidents.py:12-13` |
| `audit_logs` | `repositories/audit.py` | 写操作审计 | `migrations.py:347-357` |
| `target_changes` | `repositories/target_changes.py` | 目标字段变更历史 | `migrations.py:360-371` |
| `usage_events` | **无代码读写** | 仅存在于 v4 迁移；无仓储/服务/路由引用（unknown/已退役） | `migrations.py:373-384`；全仓 grep 仅命中迁移 |
| `schema_version` | `migrations.py` | 迁移版本记录 | `migrations.py:459-490` |

### 1.6 外部客户端与纯函数模块

| ID | 模块 | sourceRefs | 置信度 |
|---|---|---|---|
| `client.openai` | OpenAI 兼容客户端（`LLMClient`，`trust_env=False`） | `backend/app/clients/openai_client.py` | high |
| `client.vllm-metrics` | Prometheus 解析、直方图分位数、命中率计算 | `backend/app/clients/vllm_metrics.py`、`services/dialer.py:10` | high |
| `svc.metrics` | nearest-rank 分位数、命中率聚合、SLO 判定 | `backend/app/services/metrics.py`、`services/slo_watch.py:9` | high |
| `svc.diagnostics` | 压测诊断 | `backend/app/services/diagnostics.py`、`services/stressor.py:16` | high |
| `svc.prompts` | 请求消息/提示词计划 | `backend/app/services/prompts.py`、`services/dialer.py:18` | high |
| `svc.recommendations` | 异常规则建议 | `backend/app/services/recommendations.py`、`services/incidents.py:8` | high |

## 2. 关系证据（关键边）

| ID | from → to | 类型 / 协议 | sourceRefs | 置信度 |
|---|---|---|---|---|
| `edge.operator-web` | `actor.operator` → `container.web` | 浏览器访问 `http://127.0.0.1:8765` / HTTP | `launch.py:62-81`、`main.py:358-371` | high |
| `edge.web-api-rest` | `container.web` → `comp.api.routes` | REST `/api/*`，写请求须 `X-Local-Token` / HTTP | `frontend/src/js/api.ts`、`core/security.py:59-82` | high |
| `edge.web-api-ws` | `container.web` → `comp.api.routes` | WebSocket `/api/ws?token=`，校验 Host + Origin + token / WS | `api/routes.py:995-1011`、`services/ws.py:10-65` | high |
| `edge.api-services` | `comp.api.routes` → `comp.api.services` | 路由编排调用 / in-process | `api/routes.py` 全文、`api/routes_ops.py` 全文、`main.py:185-218` | high |
| `edge.services-repos` | `comp.api.services` → `comp.api.repositories` | 读写领域数据 / in-process | 各服务构造参数，`main.py:115-183` | high |
| `edge.repos-db` | `comp.api.repositories` → `comp.api.db` | 参数化 SQL / in-process | `db/database.py:58-98`、各仓储 | high |
| `edge.db-sqlite` | `comp.api.db` → `data.sqlite` | 单连接排队（WAL、busy_timeout、可重入锁）/ SQL | `db/database.py:25-38,40-98` | high |
| `edge.migrations-sqlite` | `db/migrations.py` → `data.sqlite` | 迁移前 Online Backup、顺序迁移、失败回滚 / SQL+file | `db/migrations.py:407-506`、`main.py:112` | high |
| `edge.services-clients` | 拨测/压测/监测/目标/体验 → `comp.api.clients` | 调用模型与指标 / HTTP | `dialer.py:127`、`monitor.py:506`、`stressor.py:162`、`target_service.py:404`、`chat.py:140` | high |
| `edge.clients-vllm` | `comp.api.clients` → `ext.vllm` | OpenAI 兼容 + `/metrics`、`/tokenize`、`/health`、`/version` / HTTP | `clients/openai_client.py`、`clients/vllm_metrics.py`、`README.md:73` | high |
| `edge.schedule-dialer` | `svc.schedule` → `svc.dialer` | 计划触发拨测 / in-process | `services/schedule.py:21,713` | high |
| `edge.dialer-slo` | `svc.dialer` → `svc.slo-watch` | 拨测后评估 SLO / in-process | `services/dialer.py:289-291`、`main.py:146` | high |
| `edge.slo-incidents` | `svc.slo-watch` → `svc.incidents` | 开/合并/自动关闭异常 / in-process | `services/slo_watch.py:54,78-85` | high |
| `edge.monitor-incidents` | `svc.monitor` → `svc.incidents` | 监测事件接入异常 / in-process | `services/monitor.py:637,647` | high |
| `edge.incidents-baseline` | `svc.incidents` → `svc.baseline` | 提供基线证据 / in-process | `main.py:134` | high |
| `edge.incidents-notify` | `svc.incidents` → `svc.notify` | 异常推送 / in-process → HTTP POST | `main.py:134`、`services/notify.py:193-231` | high |
| `edge.incidents-audit` | `svc.incidents` → `svc.audit` | 处置留痕 / in-process | `main.py:131,134` | high |
| `edge.stressor-planner` | `svc.stressor` → `svc.planner` | 矩阵展开/任务组汇总 / in-process 纯函数 | `services/stressor.py:19` | high（与 AGENTS.md:33 “互不依赖”字面冲突，见健康度报告 F5） |
| `edge.monitor-schedule-ws` | `svc.stressor` / `svc.monitor` / `svc.schedule` → `comp.api.ws-hub` | 广播进度 / in-process | `services/stressor.py:930,1120`、`services/monitor.py:614`、`services/schedule.py`（hub 构造参数）、`main.py:148-173` | high |
| `edge.operations-repos` | `svc.operations` → 异常/监测仓储 | 只读汇总 / in-process | `main.py:135`、`services/operations.py:1-11` | high |
| `edge.version-dials` | `svc.version-compare` → `dial_records` | 只读拨测记录 / SQL | `services/version_compare.py:4`、`main.py:136` | high |
| `edge.target-calendar-settings` | 拨测/压测/监测/计划 → 设置/日历/图片服务 | 共享配置与时段判定 / in-process | `main.py:128-183`、`services/dialer.py:15-19`、`services/monitor.py:17-20`、`services/stressor.py:15-21`、`services/schedule.py:20-22` | high |
| `edge.notify-webhook` | `svc.notify` → `ext.webhook` | Webhook 投递 / HTTP POST | `services/notify.py:193-231` | high（本系统侧） |
| `edge.tray-api` | `container.tray` → `comp.api.routes` | 轮询 `/api/health`、`/api/running`、`/api/monitor/overview`、`/api/stress/tasks`、`/api/plans` 与菜单写操作 / HTTP | `tray.py:478-482,538-571`、`launch.py:96-105` | high |
| `edge.report-files` | `svc.report` → `data.files` | 写 `data/reports/*.html|*.csv` / file | `services/report.py:435-440`、`api/routes.py:712-733` | high |
| `edge.maintenance-files` | `svc.maintenance` → `data.files` | 导出/恢复/清理 / file | `services/maintenance.py:112-240`、`api/routes.py:116-170` | high |
| `edge.backup-files` | `svc.backup` → `data.files` | 备份写入 `data/backups/` / SQLite Online Backup | `services/backup.py:13-28,46-83` | high |
| `edge.lifespan-startup` | `lifespan` → 迁移 / 复位 / 回填 / 自动启动 / 备份 / 升级循环 | 启动与周期编排 / in-process | `main.py:110-289` | high |

## 3. 未知项与验证任务

| ID | 未知内容 | 影响 | 建议验证步骤 |
|---|---|---|---|
| `unknown.usage-events` | `usage_events` 表的用途与是否仍需要 | 文档（README.md:160、CONTRACTS.md:50,74）声称有 usage 仓储/埋点接口，但代码无任何读写 | 查 git 历史确认退役时间；在文档中标注“已退役/保留空表”；不要把它画进现行业务能力 |
| `unknown.owner-role` | 业务负责人的“只读”是否是强制权限 | 目前无角色/权限隔离，业务负责人实际拥有全部写能力 | 确认产品是否接受“单机信任”；若需要只读，需另立决策（当前 AGENTS 明确不做多用户权限） |
| `unknown.webhook-receiver` | 外部 Webhook 接收端的可用性、重试、幂等、鉴权 | 告警送达可靠性 | 与接收端联调；检查 `notify.py` 投递与 `notify/deliveries` 记录 |
| `unknown.runtime-perf` | 单事件循环在高负载下的阻塞情况 | 可能污染 TTFT/TPOT 测量 | 采集运行态心跳/延迟日志；确认 `asyncio.to_thread` 覆盖范围（见 F6） |
| `unknown.design-intent` | 三层观测存储未统一、异常不覆盖压测熔断的设计意图 | 影响后续统一/改造判断 | 阅读 `docs/product/DESIGN-DECISIONS.md` 与相关 ADR（本次未逐条核验） |

## 4. 明确假设

- `assumption.boundary`（medium）：`AGENTS.md:33` 的“`dialer`/`stressor`/`planner`/`monitor`/`chat` 互不依赖”按“运行期状态与数据互不依赖、可独立测试”理解；代码中存在 `stressor → planner` 纯函数导入（`stressor.py:19`），不影响数据隔离，但字面边界需更正或说明。
- `assumption.offline`（high）：前端由 Vite 打包为 `frontend/dist/assets/*` 本地资源并由后端托管（`frontend/vite.config.ts`、`frontend/dist/index.html`），全仓未发现外链 CDN（仅业务输入校验含 `http(s)://` 正则）。
