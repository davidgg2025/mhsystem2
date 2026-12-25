# mhsystem 业务架构理解

- **技能透明**：`system-modeler`（现状业务/系统建模）+ `business-application-fitness` 参考；配套格式技能 `c4model`（Structurizr DSL）、`graphviz`（Graphviz DOT）
- **建模基线**：commit `748bc0b`（2026-12-22，`master`，工作区干净）
- **配套产物**：`system-model.summary.md`（模型摘要）、`system-model.evidence.md`（证据索引）、`architecture-health-report.md`（健康度检查）

## 1. 产品定位与系统边界

`mhsystem` 是**模型运营组件**：辅助模型运营项目组日常工作的本地单机、离线组件，面向 OpenAI 兼容服务（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等），覆盖拨测、压测、常态监测、异常闭环、压测报告与运营报告。第一用户是模型运营项目组中的模型运维工程师，第二用户是项目组内的业务负责人；产品**明确不做**多用户权限、远程部署、多租户（`AGENTS.md:6-7`）。

系统边界内只有一个 FastAPI 进程、一个 SQLite 文件与 `data/` 文件目录；外部依赖是 OpenAI 兼容模型服务与可选的 Webhook 接收端（见 `system-model.summary.md` 第 2–3 节）。

## 2. 业务角色与权限边界

| 角色 | 业务诉求 | 使用入口 | 权限事实 |
|---|---|---|---|
| 模型运营项目组 · 运维工程师 | 登记目标、执行拨测/压测、看监测、处置告警、生成报告 | 本机浏览器 + Windows 托盘（`launch.py:96-105`、`tray.py:478-482`） | 唯一信任域：本机 `Host` 校验 + 写请求 `X-Local-Token` + WS 同源/令牌校验（`core/security.py:59-82`、`api/routes.py:995-1011`） |
| 业务负责人 | 通过运营报告了解 SLA/可用性/容量/模型版本对比 | 同一界面的「运营报告」页 `#/operations`（`frontend/dist/js/app.js:57`） | **无角色隔离**：“只读”是产品约定而非代码强制；没有 RBAC/租户模型（`AGENTS.md:6-7`） |

> 结论：权限边界是**本机信任边界**而不是业务角色边界；如需“业务负责人只读”，属于尚未实现的产品需求（见 `system-model.evidence.md` 的 `unknown.owner-role`）。

## 3. 业务能力（能力 → 证据）

| 能力 | 业务说明 | 主要实现证据 |
|---|---|---|
| 工作台 | 今日运营待办（待处置告警、监测待关注、最近失败拨测、异常压测、运行状态、最近报告）与三个模块入口；各链路接口独立降级 | `frontend/dist/js/views/Home.js`、`README.md:91` |
| 模型目标 | 登记/克隆/探测 vLLM 目标、导入导出、图片测试、诊断包（密钥脱敏） | `services/target_service.py:72,404`、`api/routes.py:288-378` |
| 拨测（单次/策略/计划） | 冷/热缓存场景拨测、分位数与命中率、策略复用、四种计划模式（间隔/每日/每周/一次性）与取消方式 | `services/dialer.py:60`、`services/schedule.py:33,481,713`、`api/routes.py:380-499,880-994` |
| 压测与任务组 | 单任务压测、参数矩阵展开、熔断、对比与报告 | `services/stressor.py:715,916,1097`、`services/planner.py`、`services/report.py:435-440` |
| 常态监测 | 采样 `/health` 与 `/metrics`、健康分与状态机、事件时间线、基线 | `services/monitor.py:275,373,460,637`、`services/baseline.py:90` |
| 告警处置 | 异常工单闭环（监测告警 / 拨测告警分栏）、证据/基线/时间线、Webhook 通知与升级 | `api/routes_ops.py:30-135,280-331`、`services/incidents.py:51,150,243`、`services/notify.py:193-231` |
| 报告 | 压测 HTML/CSV 报告归档 `data/reports/`；运营周报/月报导出并同步归档；模型版本对比 | `services/report.py:435-440`、`api/routes.py:712-733`、`api/routes_ops.py:212-275` |
| 模型体验 | 多轮 + 单图对话，WS 流式输出，逐轮指标（不计入拨测/压测统计） | `services/chat.py:17,140`、`api/routes.py:192-212,995+` |
| 设置与运维 | 设置、模板、日历、备份/导出/恢复/清理、审计 | `services/settings_service.py:125`、`services/templates.py:82`、`services/calendar_service.py:22`、`services/maintenance.py:112,178-222`、`services/backup.py:13-28` |

## 4. 关键业务数据与所有权

所有持久化经 `Database` 单连接排队，事务由 `async with db.transaction()`（`BEGIN IMMEDIATE`）包裹（`backend/app/db/database.py:11-98`）。

| 业务对象 | 存储 | 所有者（仓储） | 生命周期要点 |
|---|---|---|---|
| 模型目标、目标变更、图片 | `targets`、`target_changes`、`images` | `TargetRepository`、`TargetChangeRepository`、`ImageRepository` | 目标增删改查；变更留痕于 `target_changes`；密钥只写不读（`AGENTS.md:40`） |
| 拨测记录 | `dial_records` | `DialRepository` | 每次拨测落一行（宽表列）；重启时 `running` 复位为中断（`main.py:220`） |
| 压测任务/任务组 | `stress_tasks` | `StressRepository` | JSON 列存配置/汇总/时序/诊断；重启复位中断（`main.py:221`） |
| 监测采样/降采样/事件 | `monitor_samples`、`monitor_rollups`、`monitor_events` | `MonitorRepository` | 事件与异常通过 `monitor_events.incident_id` 关联；启动时回填历史开放事件为异常（`main.py:222-238`） |
| 拨测策略与计划 | `dial_strategies`、`dial_plans`、`plan_runs` | `StrategyRepository`、`PlanRepository` | 策略不绑定模型目标；计划四种模式、维护窗口、重试、优先级、取消（`migrations.py:260-300,390-404`） |
| 异常工单与事件流 | `incidents`、`incident_events` | `IncidentRepository` | 开放态 `open/acknowledged/in_progress`；关闭态 `resolved/ignored/false_positive`（`repositories/incidents.py:12-13`）；复发携带 `previous_incident_id`（`services/incidents.py:144`） |
| 审计与设置 | `audit_logs`、`settings` | `AuditRepository`、`SettingsRepository` | 写操作审计；全局/模块配置 |
| 体验会话 | `chat_sessions` | `ChatRepository` | 会话历史保存/打开/删除 |
| 使用埋点 | `usage_events` | **无代码读写** | 仅迁移中建表；现行 `/api/system/usage` 返回磁盘占用（`api/routes.py:111-113`）→ unknown/退役 |

**数据拓扑要点**：三层观测存储形态不统一——拨测是宽表列（`dial_records`，`migrations.py:40-94`）、压测是 `summary_json` 等 JSON 列（`migrations.py:116-153`）、监测是 `metrics_json`/`score_detail_json`（`migrations.py:155-186`）；跨链路只读汇总分别在 `operations.py`、`version_compare.py` 中各自实现。

## 5. 状态与生命周期

- **异常工单**：`open → acknowledged → in_progress` 为开放态；`resolved / ignored / false_positive` 为关闭态（`repositories/incidents.py:12-13`）。处置动作 ack/status/silence/verify 见 `api/routes_ops.py:56-128`；启动时自动回填历史开放监测事件（`main.py:222-238`）。
- **监测状态**：可用 `healthy/degraded`、不可用 `abnormal/offline`（`services/operations.py:20-21`）；状态机由 `monitor` 采样循环驱动（`services/monitor.py:460`）。
- **拨测 SLO 看守**：同一目标连续未达标达到阈值后开/合并异常，重新达标自动关闭异常（`services/slo_watch.py:24-86`）。
- **压测熔断 / 计划失败**：不会创建异常工单（`open_or_merge` 仅出现在 `services/incidents.py:150,243` 与 `services/slo_watch.py:54`）；运行时状态由托盘/前端轮询派生（如 `tray.py:481` 轮询 `status=circuit_open`）。
- **模块数据隔离**：`dialer`、`stressor`、`monitor` 各自只依赖自己的仓储 + `TargetRepository` 及共享的 `settings`/`calendar`/`images`（`main.py:128-183`）；`schedule` 触发 `dialer`（`schedule.py:21,713`）；`stressor → planner` 为纯函数复用（`stressor.py:19`）。

## 6. 端到端业务路径（当前状态，代码确认）

### 路径 A：计划拨测 → SLO 告警 → 处置 → 通知
1. `ScheduleManager` 在生效时段触发 `dialer.run(tid, params, trigger_source="scheduled")`（`services/schedule.py:713`）。
2. `Dialer.run` 执行拨测并落库，随后调用 `slo_watch.evaluate(target, record)`（`services/dialer.py:60,289-291`）。
3. `SloWatchService` 读取最近 `threshold` 条拨测记录判断连续未达标，调用 `incidents.open_or_merge(...)`（`services/slo_watch.py:41-72`）；重新达标时自动 `resolved` 并推送恢复（`services/slo_watch.py:78-86`）。
4. 运维在告警处置页执行认领/状态流转/静默/验证（`api/routes_ops.py:56-128`），所有动作写审计（`main.py:131,134`）。
5. 异常打开/恢复经 `NotifyService.notify_incident` 向 Webhook 渠道投递（`services/notify.py:193-231`）。
6. **未知**：外部 Webhook 接收端是否可达/幂等/重试（`unknown.webhook-receiver`）。

### 路径 B：常态监测 → 事件 → 异常
1. `MonitorManager.auto_start()` 按配置启动采样循环（`services/monitor.py:373-375`，由 `main.py:239-242` 调用）。
2. 采样循环产生事件并写入 `monitor_events`，接入 `incidents.ingest_monitor_event` / 关闭通知（`services/monitor.py:460,637,647`）。
3. 启动时把尚未关联的历史开放监测事件幂等回填为异常（`main.py:222-238`）。
4. 通过 `WsHub` 广播监测进度（`services/monitor.py:614`）。

### 路径 C：压测 → 报告归档 → 对比
1. `StressManager` 执行单任务/任务组并广播进度（`services/stressor.py:916,1097,930,1120`）；任务组由 `planner.expand_matrix/build_group_summary` 展开与汇总（`stressor.py:19`）。
2. 报告接口在 `asyncio.to_thread` 中调用 `write_stress_report`，写出 `data/reports/*.html` 与 `*.csv`（`api/routes.py:712-733`、`services/report.py:435-440`）。
3. 2–4 个任务对比由 `GET /api/stress/compare` 返回 `build_comparison(...)`（`api/routes.py:697-710`）。

### 路径 D：运营报告（只读汇总 + 归档）
1. `OperationsService` 接收 `IncidentRepository + MonitorRepository`，只读聚合 SLA/可用性/MTTR/容量（`main.py:135`、`services/operations.py:1-11`）。
2. `GET /api/reports/operations/export` 渲染 CSV/HTML，并在 `asyncio.to_thread` 中归档到 `data/reports/`（`api/routes_ops.py:236-275`）。

## 7. Agent 指令覆盖度（AI 开发安全基线）

- **已覆盖**：产品定位与不做项、运行硬约束、模块边界、高频接口口径、风险分级、轻量迭代协议、交付汇报格式、已知架构问题、回归路径与命令（`AGENTS.md`、`HANDOFF.md`、`docs/README.md`、`DEVELOPMENT-GUIDE.md`）。
- **有效回归护栏**：
  - `scripts/check.py`：`--quick`（导入/迁移/前端语法/前后端路由契约）、默认快检（加升级演练 + 后端全量 206 个测试）、`--full`（加浏览器冒烟）（`scripts/check.py:101-264`）。
  - 前端路由契约与 `v-model`+`@change` 禁用检查（`tests/test_frontend_routes.py:47,98`）。
  - 阻塞回归测试（`CONTRACTS.md:40` 提及 `test_disk_usage_does_not_block_event_loop`）。
- **缺口 / 漂移**：
  - `docs/MAP.html` 仍描述已删除的 `Dashboard.js`、`js/roles.js` 与角色化总览聚合（过期，见健康度报告 F1）。
  - `docs/CONTRACTS.md` 自述为历史存档（`CONTRACTS.md:5`），但含已下线接口/页面（`usage`、Onboarding、Telemetry、角色视图），引用时需当心。
  - `AGENTS.md:33` 的“互不依赖”与 `stressor.py:19` 导入 `planner` 有字面冲突（F5）；`HANDOFF.md:56` 引用了不存在的 `services/observation.py`（F8）。

## 8. Business Application Fitness 评估

| 维度 | 证据 | 判断 |
|---|---|---|
| 业务模型清晰度 | 定位/两类用户/明确不做项（`AGENTS.md:6-7`）；14 个业务视图与能力映射（`app.js:46-75`） | **强**：领域对象与能力边界清楚；仅“业务负责人只读”未在代码强制（中/未知） |
| 数据与状态理解 | 17 张业务表所有权明确（`migrations.py`、`main.py:115-126`）；异常状态枚举（`repositories/incidents.py:12-13`）；审计/变更留痕 | **强**：数据所有权清晰；存在一张无读写遗留表 `usage_events` |
| 端到端路径落地 | 拨测→SLO→异常→通知、监测→事件→异常、压测→报告、运营报告→归档均有服务/路由/测试证据 | **强（本系统侧）**：Webhook 送达与外部失败语义未验证 |
| Agent 指令使用 | `AGENTS.md`/`HANDOFF.md` 不仅给命令，还写清业务定位、边界、风险等级与回归路径 | **强**；存在局部文档漂移（MAP/README/CONTRACTS/HANDOFF） |
| 业务验证就绪度 | 206 个 pytest；`check.py` 快检 5/5 通过（2026-12-22 本机运行，退出码 0）；路由契约测试；升级演练 v0→v4 数据零丢失；本次未运行 `--full` 浏览器冒烟 | **强**：核心回归门禁可用；本次未验证浏览器冒烟与运行态性能 |

## 9. 未知项与验证任务

见 `system-model.evidence.md` 第 3 节（`unknown.usage-events`、`unknown.owner-role`、`unknown.webhook-receiver`、`unknown.runtime-perf`、`unknown.design-intent`）。所有未知项均未在模型或本报告中画成“已确认事实”。
