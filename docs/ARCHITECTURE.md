# 架构现状与维护说明

> 合并原系统模型摘要/理解、证据表、架构健康报告与刷新检查。本文以**当前代码**为准，不写易漂移的行号；`docs/architecture/` 下的 `.dsl` / `.dot` 仅为历史基线图源，如与本文冲突以本文为准。

## 1. 系统上下文与边界

```text
模型运维工程师（本地浏览器） ──HTTP/WS 127.0.0.1:8765──> FastAPI 单进程（app.launch workers=1）
                                                              ├─ SQLite data/app.db
                                                              ├─ 文件：data/reports、data/images、data/backups、data/logs
                                                              ├─ OpenAI 兼容客户端 ──> vLLM/SGLang/Ollama/OpenAI/DeepSeek
                                                              ├─ Prometheus /metrics 采集与解析
                                                              ├─ Webhook 告警通知（可选外发）
                                                              └─ Windows 托盘线程（同进程，可降级）
业务负责人 ──只读报告/导出文件（HTML/CSV）<── 运营报告归档 data/reports
```

- **运行形态**：单机单进程、仅监听回环地址、离线可用；无独立前端构建/Node 服务（Vue 3 全局构建 + ESM 静态文件）；无外部消息队列/缓存/数据库。
- **硬边界**：不做多用户、远程部署、多租户、多机 Agent；Webhook 是唯一外部写出口（且只发脱敏摘要）。
- **时间基准**：服务器本地时间；持久化与接口用 naive ISO8601；工作时段/节假日按本地日历判断。

## 2. 代码结构与职责

### 后端分层（`backend/app/`）

| 层 | 模块 | 职责与边界 |
|---|---|---|
| core | `config.py`、`security.py`、`logging.py`、`timeutil.py`、`errors.py` | 配置校验（仅回环）、Host/令牌/Origin 校验、日志脱敏、本地时间、`AppError`；不依赖 services |
| db | `database.py`、`migrations.py` | 单连接 aiosqlite + 可重入锁；顺序迁移 + 迁移前 Online Backup；事务上下文 |
| repositories | `targets`、`dials`、`stress`、`monitor`、`plans`、`chat`、`settings`、`images`、`incidents`、`audit`、`target_changes` | 纯数据读写与 JSON 编解码；不做业务校验；SQL 参数化 |
| clients | `openai_client.py`、`providers.py`、`vllm_metrics.py` | OpenAI 兼容请求/流式/TTFT 测量；引擎预设集中声明；`/metrics` 全量解析与命中率计算；网络异常结构化 |
| services | `dialer`、`stressor`、`monitor`、`schedule`、`incidents`、`slo_watch`、`baseline`、`recommendations`、`operations`、`operations_report`、`version_compare`、`notify`、`audit`、`diagnostics`、`report`、`target_service`、`settings_service`、`calendar_service`、`chat`、`templates`、`image_service`、`maintenance`、`backup`、`metrics`、`planner`、`prompts`、`ws` | 业务编排；密钥/请求头统一脱敏；主链路运行期状态互不依赖，允许复用无状态纯函数 |
| api | `routes.py`、`routes_ops.py` | REST + `/api/ws`；统一错误格式；不写业务逻辑 |
| 入口 | `main.py`、`launch.py`、`tray.py`、`mock_vllm.py` | 应用工厂/lifespan/静态托管/令牌注入；启动自检与优雅退出；托盘（不碰 asyncio 对象）；Mock 服务 |
| 测试 | `tests/` | 28 个 pytest 模块 + 零依赖 CDP 冒烟 `tests/frontend_smoke.mjs` + 路由契约 `test_frontend_routes.py` |

### 前端结构（`frontend/dist/`）

- `index.html`：唯一入口；后端注入 `LOCAL_TOKEN`；`vendor/vue.esm-browser.prod.js` 等离线依赖。
- `js/app.js`：hash 路由、`NAV_GROUPS`（总览/拨测/压测/监测/系统）、全局外壳、命令面板、通知/任务条、快捷键、主题/术语抽屉。
- `js/api.js`：自动附带 `X-Local-Token`、同刻 GET 去重、错误归一化、`download()`。
- `js/store.js`：跨视图全局状态与 localStorage（主题、导航折叠、收藏、最近访问等）。
- `js/ui.js` / `js/components.js` / `js/shell.js`：设计系统、图表/KPI/确认框等组件、命令面板与通知。
- `js/views/`：17 个页面视图，按模块成组：`Home`、`Targets`、`Chat`；`History`、`DialManagement`、`Dial`、`CalendarPlans`；`Reports`、`Stress`、`StressCompare`；`Monitor`；`ModuleAlerts`、`Incidents`、`ModuleSettings`；`Operations`、`Calendar`、`Settings`。
- CSS：`styles.css` 为唯一样式入口；设计令牌/组件规范见 [DESIGN.md](DESIGN.md)。

## 3. 数据所有权与 schema v4

数据库 `data/app.db`，当前迁移到 schema v4（`MIGRATIONS` 顺序追加，不改历史迁移）。业务表共 17 张：

| 领域 | 表 | 写入/读取方 | 说明 |
|---|---|---|---|
| 目标 | `targets` | `targets` repo / `target_service` | 模型目标、能力、SLO、API Key 密文；列表摘要与详情分离 |
| 拨测 | `dial_records`、`dial_strategies` | `dials` repo / `dialer` | 单轮/并发拨测结果、策略定义（策略不含目标） |
| 计划 | `dial_plans`、`plan_runs` | `plans` repo / `schedule` | 计划配置、运行历史、错过/重试状态 |
| 压测 | `stress_tasks` | `stress` repo / `stressor` | 任务参数、1s 桶聚合、报告信息、对比所需指标 |
| 监测 | `monitor_samples`、`monitor_rollups`、`monitor_events` | `monitor` repo / `monitor` | 原始样本、1 分钟降采样、异常事件 |
| 异常 | `incidents`、`incident_events` | `incidents` repo / `incidents` | 异常主记录、状态流转/验证时间线；覆盖 monitor + dial SLO |
| 配置/资产 | `settings`、`images`、`chat_sessions` | 对应 repo / service | 全局与模块设置、图片、体验会话 |
| 治理 | `audit_logs`、`target_changes` | `audit` / `target_changes` | 写操作留痕、目标配置变更历史 |
| 预留 | `usage_events` | 无 | 早期埋点预留；当前退役、不读写、不删表 |
| 元数据 | `schema_version` | `migrations` | 迁移版本管理 |

文件存储：`data/backups/`（启动/每日/手动/迁移前，保留最近 7 份各类）、`data/reports/`（压测与运营报告）、`data/images/`（多模态图片）、`data/logs/`（脱敏日志与审计辅助）；整包导出 zip 包含数据库快照、图片与清单。

## 4. 关键运行路径

### 启动 / 关闭（lifespan）

1. 校验配置（仅 `127.0.0.1`）→ 初始化日志 → 打开数据库与迁移（迁移前 Online Backup，失败回滚）。
2. 启动备份（`startup-*.db`）与每日首启备份（`daily-YYYYMMDD.db`，保留 7 份）。
3. 启动复位：`running/pending` 压测任务置 `failed`（`服务重启，任务中断`）；进行中的拨测/压测动作以“服务重启/被取消”收尾；运行中压测锁释放。
4. 恢复计划调度、监测配置与 `monitor_auto_start`；加载 Webhook 配置与启动回填状态。
5. 关闭时优雅停止压测/计划/监测任务、关闭 WS 与托盘，避免悬挂线程/锁。

### 拨测 → SLO → 异常 → 通知

`POST /api/dials` → `dialer` 调 OpenAI 兼容客户端（流式/非流式、冷热缓存、并发、预热）→ 解析 usage/`/metrics`/缓存命中率 → 写 `dial_records` → `slo_watch.evaluate` 连续未达标计数 → 开/关 `source=dial` 异常 → 写 `incident_events` → 通知（open/ack/status，静默/回填去重）→ 前端拨测总览/告警页展示。

### 监测 → 事件 → 异常 → 验证

`monitor` 按间隔采样 `/health` + `/metrics`（可选推理探活，按活跃时段）→ 写 `monitor_samples`/`monitor_rollups` → 派生负载状态与计数器增量 → 学习期判断 → 五维评分与阈值判定 → 写 `monitor_events` → 达到确认次数开/关 `source=monitor` 异常 → 前端监测总览/监测告警消费；`POST /api/incidents/{id}/verify` 立即采样并写回时间线。

### 计划调度

`schedule` 周期评估 `dial_plans`（间隔/每日/每周/一次）→ 检查维护窗口、生效时段（工作/非工作/节假日/特殊工作日）与优先级 → 写入 `plan_runs` → 调用 `dialer` 执行；同目标最多一个启用计划，错过每日/每周最多补跑一次；暂停/恢复/立即执行/取消（立即、完成当前、到点取消）均落库。

### 压测 / 任务组 / 报告 / 对比

`POST /api/stress/tasks` 或 `/api/stress/groups` → `stressor` 得压测互斥锁 → 并发/限速/ramp-up 执行 → 1s 桶指标经 `/api/ws` 推送，同时更新 `stress_tasks` → 结束（成功/限流/失败/停止/取消/熔断）→ `report` 生成 HTML/CSV 到 `data/reports/` → `GET /api/stress/compare` 聚合配置差异/归因，`compare.csv` 导出；`planner` 为任务组生成最佳/安全并发建议。

### 运营报告 / 版本对比

`operations` 聚合监测、异常、拨测、压测与设置 → `operations_report` 生成 SLA/可用性/MTTR/趋势/容量 → `operations_report.export(days, format)` 写 `data/reports/` 并返回下载（归档文件可用 `GET /api/reports` 列出）→ `version_compare` 按模型/版本聚合性能与命中率对比。

### 实时通道

`/api/ws` 校验同源 Origin + 本地令牌，按会话推送压测进度/结果、体验对话流式输出、后台任务状态；浏览器断线 2 秒重连，压测断线期间降级 2 秒轮询；浏览器实时通道不使用 SSE。

## 5. 安全与一致性不变量

1. 仅绑定回环地址，Host 与端口一致校验，写请求必须本地令牌；WS 额外校验 Origin + token。
2. 单进程单 worker；运行态互斥与实时状态在内存，重启走复位。
3. 密钥/请求头/鉴权信息在 API、日志、审计、诊断包、通知、报告中都必须脱敏；`api_key` 只写不读。
4. SQLite 单连接 + 可重入锁；事务用 `async with db.transaction()`；迁移只追加；备份只用 Online Backup API。
5. 同步阻塞（SQLite 同步连接、文件读写/遍历/压缩、图像处理、子进程）必须 `asyncio.to_thread`，避免污染 TTFT/TPOT。
6. 指标口径：nearest-rank 分位数；缺失返回 `null`；命中率来源显式标注；空样本不给结论。
7. 前端统一错误三态（loading/empty/error + 原因/建议/重试）、危险操作确认、防重入、筛选控件 `v-model` + `watch`（禁止同时挂 `v-model` 与 `@change`）。
8. 路由契约：前端每个 hash 路由必须命中后端路由；视图状态写回用 `replaceState` 且防跨页异步回退。

## 6. 能力 → 模块映射

| 能力 | 前端 | 后端入口/服务 | 数据 |
|---|---|---|---|
| 工作台 | `Home.js` | `/api/targets`、`/api/monitor/overview`、`/api/incidents`、`/api/dials`、`/api/stress/tasks` | 汇总只读 |
| 模型目标 | `Targets.js` | `/api/targets*`、`/api/providers`、`target_service`、`diagnostics` | `targets`、`target_changes`、`images` |
| 拨测 | `History.js`、`DialManagement.js`、`Dial.js`、`CalendarPlans.js` | `/api/dials*`、`/api/strategies*`、`/api/plans*`、`dialer`、`schedule` | `dial_records`、`dial_strategies`、`dial_plans`、`plan_runs` |
| 压测 | `Reports.js`、`Stress.js`、`StressCompare.js` | `/api/stress*`、`stressor`、`planner`、`report` | `stress_tasks` + `data/reports` |
| 监测 | `Monitor.js` | `/api/monitor*`、`monitor`、`baseline` | `monitor_samples/rollups/events` |
| 告警闭环 | `ModuleAlerts.js`、`Incidents.js` | `/api/incidents*`、`incidents`、`slo_watch`、`notify` | `incidents`、`incident_events`、`audit_logs` |
| 运营报告 | `Operations.js` | `/api/reports*`、`operations`、`operations_report`、`version_compare` | 聚合 + `data/reports` |
| 模型体验 | `Chat.js` | `/api/chat/sessions*`、`/api/ws`、`chat` | `chat_sessions` |
| 设置/日历/维护 | `Settings.js`、`Calendar.js`、`ModuleSettings.js` | `/api/settings`、`/api/calendar*`、`/api/system/*`、`templates`、`backup`、`maintenance` | `settings`、`images` 等 |
| 全局外壳 | `app.js`、`shell.js`、`store.js`、`ui.js`、`components.js` | — | localStorage（主题/折叠/收藏/最近） |

## 7. 架构健康度（当前）

### 已验证的约束

- 仅回环、Host/令牌/WS Origin 校验、单 worker、schema v4 迁移与迁移前备份、Online Backup、离线前端、模块数据隔离均有测试或 `scripts/check.py` 覆盖。
- `scripts/check.py --quick/--full` 覆盖语法、路由契约、迁移/导入、升级演练、后端全量测试与浏览器冒烟。

### 已知问题与风险

| 编号 | 问题 | 影响 | 建议方向 |
|---|---|---|---|
| A1 | 监测总览内嵌配置表单与监测设置页双入口 | 配置真相源不清，易出现两套校验/状态 | 总览只读摘要 + 跳设置，或复用同一编辑组件 |
| A2 | `#/incidents` 兼容全局入口被首页/通知/旧链接引用，但侧栏不展示 | 告警心智双轨 | 统一路由规则或在模块告警页提供“全部告警”入口 |
| A3 | `incidents` 只覆盖监测 + 拨测 SLO；压测熔断/任务组失败、计划失败、托盘告警仅通知 | 统一处置不完整 | 明确边界文档，或未来按需接入异常闭环 |
| A4 | 异常 `verify` 只做监测立即采样，不绑定原目标/原拨测记录 | 多目标验证可能验错对象 | 记录来源 target/record，验证按来源触发 |
| A5 | `styles.css` 体量大、存在历史增量层 | 样式覆盖难追踪、体积增加 | 新页面只复用现有 class；渐进合并重复选择器 |
| A6 | 前端无独立组件测试，视觉回归依赖冒烟与截图 | UI 回归覆盖有限 | 保持关键路径冒烟，必要时补轻量断言 |
| A7 | `usage_events` 表退役未删 | 轻微 schema 噪声 | schema v4 约定保留；不读写、不新增依赖 |
| A8 | 真实引擎版本兼容与 Windows 交付仍需人工验证 | 仅 Mock/单测不足以证明全兼容 | 维护引擎×版本验证矩阵，发布前跑真实目标与打包验收 |
| A9 | 文档曾含大量行号证据，易漂移 | 误导后续迭代 | 本文及契约改为模块/接口/命令引用；变更时同步文档 |

## 8. 架构刷新检查（变更架构敏感路径后执行）

架构敏感路径包括：`launch.py` / `config.py` / `security.py`、`migrations.py`、`database.py`、`routes.py` / `routes_ops.py`、`ws.py`、`stressor.py`、`schedule.py`、`monitor.py`、`incidents.py`、`backup.py`、`maintenance.py`、`tray.py`、`app.js` 路由/导航。

```bash
# 1) 秒级自检
python scripts/check.py --quick

# 2) 关键硬约束抽查
grep -n "PLATFORM_HOST\|127.0.0.1\|workers=1\|reload=False" backend/app/core/config.py backend/app/launch.py
grep -n "MIGRATIONS" backend/app/db/migrations.py
grep -n "@router.websocket\|/ws" backend/app/api/routes.py

# 3) 数据可恢复演练
python scripts/upgrade_check.py

# 4) 全量自检 + 浏览器冒烟（改前端合并前必跑）
python scripts/check.py --full
```

刷新要求：
- 改变模块职责/数据所有权/运行路径/安全边界时，先更新本文件对应章节，再改代码或同提交更新。
- 不新增行号引用；不把一次性排查日志写进文档。
- 架构图源 `docs/architecture/*.dsl|dot` 如未同步，不得作为判断依据。

## 9. 未验证 / 假设

- Webhook 真实接收方（企业微信/钉钉/飞书/通用）仅通过本地 Mock 测试，未做各平台真实联调。
- 真实 vLLM / SGLang / Ollama / OpenAI / DeepSeek 兼容性依赖 Mock 与测试目标，尚未建立全版本矩阵。
- 性能数据基于本机样本（见 README），未做低配机器/大数据量长期压测。
- Windows 托盘与绿色包流程未在 CI 自动验证，依赖人工发布验收。
