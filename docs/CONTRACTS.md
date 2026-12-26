# 接口与数据口径速查（详细版）

> 本文件由原 `AGENTS.md` 的详细契约迁出，**按需查阅**，不随会话自动注入。
> 代码、测试与 `HANDOFF.md` 中的硬约束优先；发现本文件与实现不符时，以代码为准并顺手更正此处。
> 注：本文件为历史详细口径存档，部分能力（跨来源观测快照、SLO 达标率趋势、deteriorating 筛选、使用分析、独立上手引导）已按“模块解耦/轻量化”下线；现行行为以代码、测试与 README 为准。

---

# AGENTS.md

本文件面向参与开发/维护本仓库的工程师与自动化代理，约定模块边界、接口契约与运行约束。

> ## ⚠️ 接手前必读（最高优先级）
>
> **项目所有者不写代码，所有开发由 AI 完成。** 这不是偏好，是硬约束。
>
> 开工前**必须**先读完 **`HANDOFF.md`**，它规定了：
> - 改完必须运行 `python scripts/check.py`，退出码 0 才算完成
> - 禁止在未实际运行验证的情况下报告"已完成"
> - 允许一次处理多件事并合并提交；提交说明按事项分类列明（这是所有者的撤销键）
> - 每次迭代必须递增 `backend/app/core/config.py` 的 `VERSION`（前端与 `start.bat` 自动读取；打包名使用同一版本号）
> - 能并行的改动尽量并行开发（并行子代理/工作流）；主控划分互不重叠的文件所有权，避免同文件并发冲突，完成后统一构建、自检与提交
> - 风险分级表、已知架构问题清单（不要当成新 bug 去修）、汇报格式
>
> 所有者不懂代码，无法靠阅读判断你的工作真假，**只能靠你的诚实和 `check.py` 的退出码**。
>
> 出问题了怎么回滚：见 `docs/ROLLBACK.md`（写给人看的，白话版）。
> 改哪个功能该看哪几个文件：见 `docs/MAP.html`（12 个功能区 × 5 层链路，带真实行号）。
> 该读哪份文档：见 `docs/README.md`；产品边界与设计取舍：见 `docs/product/ROADMAP.md` 与 `docs/product/DESIGN-DECISIONS.md`。

## 运行约束（必须遵守）

1. **仅监听回环地址**：`PLATFORM_HOST` 只允许 `127.0.0.1`，`AppConfig.validate()` 会对其他地址抛 `StartupError`。
2. **单进程单 worker**：`app.launch` 固定 `workers=1`、`reload=False`；不要引入多 worker 或热重载，否则内存中的互斥/周期任务状态会失效。
3. **本地访问保护**：HTTP 中间件校验 `Host`（仅 `127.0.0.1`/`localhost` 且端口与 `PLATFORM_PORT` 一致）与写请求令牌（`POST/PUT/PATCH/DELETE /api/*` 需 `X-Local-Token`）；令牌由 `create_app` 生成并注入 `frontend/dist/index.html` 的 `__LOCAL_TOKEN__`。
4. **时间约定**：所有持久化与接口时间使用本地 naive ISO8601（`datetime.now().replace(microsecond=0).isoformat()`，见 `core/timeutil.py`），不使用 UTC 或带时区偏移的格式。
5. **数据目录**：默认 `<repo>/data`（`PLATFORM_DATA_DIR` 可覆盖），包含 `app.db`、`backups/`、`images/`、`reports/`、`certs/`、`logs/`。升级/重启时保留该目录。
6. **备份**：必须通过 SQLite Online Backup API（`services/backup.py` / `db/migrations.py`），禁止直接复制 `app.db` 主文件。
7. **离线可用**：前端由 Vite 构建为 `frontend/dist/assets/*` 并提交入库，运行期不依赖 Node/外网/CDN；开发期允许 Node + Vite + TypeScript + npm，依赖变更需提交 `frontend/package-lock.json` 与构建产物。
8. **实时通道**：统一 WebSocket `/api/ws`（`services/ws.py`）承载压测推送、运行状态与模型体验流式输出，依赖 `websockets` 库（已锁定在 `requirements.lock`）；浏览器端不使用 SSE，避免 Chromium 对流关闭记录 `net::ERR_ABORTED`。握手必须通过 Host、Origin（浏览器来源仅允许本机同端口）与本地令牌（`?token=`，前端连接自动附带）三重校验，防止跨站 WebSocket 劫持。
9. **数据库结构版本为 4**：v2 新增 `stress_tasks`、`monitor_samples`、`monitor_rollups`、`monitor_events`、`dial_plans`、`plan_runs`、`chat_sessions`；v3 新增 `dial_strategies` 并扩展计划/运行记录；v4 新增 `incidents`、`incident_events`、`audit_logs`、`target_changes`、`usage_events`，为 `monitor_events` 增加异常关联字段，为 `dial_plans`/`plan_runs` 增加四种调度模式、维护窗口、重试、优先级与取消字段；升级只需保留 `data/`。
10. **同步阻塞操作必须放进线程池**：控制面与压测/监测共用同一个事件循环。任何可能耗时的同步操作——压缩（`zipfile`）、全目录遍历（`rglob`/`os.walk`）、大文件读写、`sqlite3.connect`、图像处理——**一律用 `await asyncio.to_thread(...)`**，否则会推高该窗口的 TTFT/TPOT，导致"测量工具污染被测量数据"。判断标准：这个操作在慢磁盘或大目录下会不会超过 10ms？会，就必须 `to_thread`。已有正例：`routes.py` 报告生成、`monitor.py` 指标解析、`services/backup.py`、`services/maintenance.py` 全部导出/恢复/统计/清理。回归测试 `tests/test_chat_maintenance.py::test_disk_usage_does_not_block_event_loop` 用 5ms 心跳检测循环是否被卡住。

## 模块边界

| 目录 | 职责 | 约束 |
|---|---|---|
| `backend/app/core` | 配置加载与校验、安全中间件、日志与脱敏、本地时间、统一错误 `AppError` | 不依赖上层 services |
| `backend/app/db` | `Database`（单连接 aiosqlite + 可重入事务锁）、`migrations`（顺序迁移、迁移前备份、失败回滚） | 事务使用 `async with db.transaction()`（`BEGIN IMMEDIATE`） |
| `backend/app/repositories` | `targets` / `dials` / `stress` / `monitor` / `plans` / `chat` / `settings` / `images` / `incidents` / `audit` / `target_changes` / `usage` 表读写与 JSON 编解码 | 不包含业务校验；SQL 参数化 |
| `backend/app/clients` | OpenAI 兼容客户端（流式/非流式、usage/cached_tokens、多模态、`/tokenize`、逐块事件 `chat_stream_events`、`trust_env=False`）、vLLM Prometheus 全量解析（结构化标量、直方图 P50/P95/P99、分组、cache_config、进程/HTTP、未识别指标族保留）与命中率计算 | 网络异常需转为结构化错误，不直接向上抛底层异常 |
| `backend/app/services` | 业务：目标管理与导入导出、拨测（含并发拨测）、压测引擎 `stressor`、任务组矩阵与推荐 `planner`、诊断 `diagnostics`、报告 `report`、实时通道 `ws`、监测 `monitor`、异常闭环 `incidents`、规则建议 `recommendations`、基线 `baseline`、审计 `audit`、本地埋点 `usage`、拨测策略与计划调度 `schedule`、体验对话 `chat`、压测策略（原任务模板，接口兼容）`templates`、维护（导出/恢复/清理）`maintenance`、设置、日历、图片库、备份（周期拨测已融合到 `schedule` 计划调度） | 密钥/请求头对外必须经 `mask_secret` / `mask_headers` 脱敏；`dialer`/`stressor`/`planner`/`monitor`/`chat` 互不依赖 |
| `backend/app/api/routes.py` / `routes_ops.py` | `/api/*` REST 路由；`routes_ops.py` 承载异常、基线、目标变更、审计与本地使用分析 | 统一返回 JSON；错误由 `AppError` 处理器输出 `{"error": {"code","message","details"}}` |
| `backend/app/main.py` | `create_app` 应用工厂、lifespan、异常处理器、静态托管与令牌注入 | lifespan 内执行迁移、启动复位、启动备份 |
| `frontend/src`（源码）/ `frontend/dist`（产物，入库） | 2026-12-25 起为 Vite + TypeScript + Vue SFC + Naive UI：视图在 `frontend/src/js/views/*.vue`（如 `Incidents.vue`、`Calendar.vue`、`CalendarPlans.vue`、`ModuleSettings.vue`、`Settings.vue`），壳/状态/接口/共享组件在 `frontend/src/js/`；`styles.css` 为全局设计变量与遗留样式层；构建产物 `frontend/dist/assets/*` 提交入库 | 所有写请求通过 `js/api.ts` 自动附带令牌头；静态资源由后端托管 `frontend/dist`（`/assets/*` 带内容哈希并长期缓存，`index.html` 为 `no-store` 并注入本地令牌）；视图状态（筛选、时间范围、页码、正在查看的异常）用 `history.replaceState` 同步到 hash 查询串（如 `#/incidents?deteriorating=1&severity=critical&offset=20&id=<异常编号>`、`#/monitor?days=30`），刷新/收藏可还原，且不使用 `location.hash` 赋值以避免路由重挂载；新样式优先写在 SFC `<style scoped>`，复用既有 class，不继续加全局覆盖层 |
| `frontend/src/js/ui.js` | 设计系统 v2 组件：`statusTone` / `StBadge` / `Kpi` / `PageHead` / `SectionHead` / `FilterBar` / `Callout` / `Drawer` / `GlossaryDrawer` | 状态语义色全站统一（健康/亚健康/异常/离线/运行中/未知），与托盘、通知共用同一套词 |
| `frontend/src/js/shell.js` | `CommandPalette` / `NotificationCenter` / `TaskBar` / `deriveNotifications` / `refreshNotifications` | 通知与托盘告警同源；`deriveNotifications` 为纯函数，只读接口失败时静默降级 |
| `frontend/src/js/store.ts` | 全局状态：toast、收藏、通知已读、外壳开关（localStorage 持久化） | localStorage 不可用时仅影响持久化，不影响功能 |
| `backend/app/tray.py` | Windows 系统托盘：状态映射、告警判定与去重、图标绘制、菜单规格、轮询与动作分发、降级判定 | 托盘线程只做 HTTP 调用与菜单动作，**不得直接操作 asyncio 对象**；写请求令牌仅从进程内 provider 读取，不落盘、不打印；非 Windows / 无桌面 / 依赖缺失 / `PLATFORM_NO_TRAY=1` 时整体降级 |
| `tests/` | pytest（`asyncio_mode=auto`），使用 `TestClient` 与临时数据目录；`frontend_smoke.mjs` 使用本地静态服务、API 桩与系统 Chromium CDP；`test_frontend_routes.py` 做前端契约静态检查（前端调用路径必须命中后端路由；禁止控件同时挂 `v-model` 与 `@change`——Vue 3 里 `@change` 先于 `v-model` 写回执行，会让处理函数读到旧值） | 测试不依赖真实 vLLM；真实服务联调用本机部署；前端冒烟不得引入第三方 npm 依赖；筛选控件只用 `v-model` + `watch` 触发查询 |

## 接口与数据口径约定

- 健康检查：`GET /api/health` 返回 `app="mhsystem"`、`version`、`mode`、`instance_id`、`host`、`port`，用于单实例检测。
- 运行模式：`GET /api/mode` 返回 `mode`（`prod|demo`）、`mode_label`、`base_data_dir`、`data_dir`、`demo_data_dir`、`demo_seeded`；`POST /api/mode`（`{mode}`）切换模式，`POST /api/mode/demo/reset` 重置演示数据。模式标记保存在基础数据目录的 `mode.json`；生产模式使用基础数据目录，演示模式使用独立的 `<base>/demo/` 作用域（数据库、备份、报告、图片与日志隔离，首次进入自动写入预置演示数据），切回生产不会修改演示数据。切换/重置前检查运行中的压测、拨测、监测与计划，存在运行中任务时返回 409 `MODE_BUSY`；非法模式返回 400 `INVALID_MODE`，非演示模式重置返回 400 `MODE_NOT_DEMO`。演示数据覆盖目标、策略/计划/运行、拨测记录、压测任务与报告、监测样本/事件、异常闭环（含拨测 SLO 来源）、体验会话、审计与运营周报；演示计划默认暂停、监测不自动启动，离线环境不会主动发起真实请求。
- 目标（target）配置字段含：`provider`（`auto|vllm|sglang|ollama|openai|deepseek|custom`，持久化于 `capabilities.provider`，探测后写入 `provider_effective`/`provider_label`/`engine_version`）、`base_url`、`model`、`api_key`（只写不读，返回 `has_api_key`/`api_key_masked`）、`extra_headers`（敏感头名脱敏）、`gpu_count`/`gpu_count_confirmed`、`gpu_model`、`vram_per_gpu_gb`、`tensor_parallel`、`quantization`、`max_model_len`/`max_model_len_source`、`metrics_url`/`metrics_enabled`、`tls_verify`/`ca_cert_path`、`vision_supported`、`slo`、`capabilities`。
- 接入类型与降级：`GET /api/providers` 返回预设目录（含示例地址/模型与能力摘要）；`provider=auto` 按 Base URL、`/version` 与 `/metrics` 文本推断，高置信线索优先于用户历史生效值。客户端仅对声明支持的引擎发送 `ignore_eos` / `stream_options`，严格服务端返回 400 且提示未知参数时剥离后重试一次；`usage.cached_tokens` 兼容 `prompt_tokens_details.cached_tokens`、`prompt_cache_hit_tokens` 与顶层 `cached_tokens`；无 `/health` 的接入类型以 `/v1/models` 作为存活探测，`/health` 失败但 `/v1/models` 与对话探测成功时只记 warning 不计 error；`metrics_enabled=false` 或接入类型不支持 `/metrics` 时不发起探测，`/tokenize`、`/version` 不支持时跳过并降级。
- 导入导出：`format_version=1`；导出默认 `api_key="<REDACTED>"`、敏感请求头掩码；覆盖导入时占位符/掩码值保留已有密钥与请求头；整批导入在单事务内完成，任一校验失败整体取消。
- 拨测指标：TTFT/TPOT/E2E 使用 nearest-rank P50/P95/P99（仅成功且非空样本）；非流式 TTFT/TPOT 为 `null`；`actual_hit_rate` 优先响应口径 `Σcached_tokens/Σprompt_tokens`（`--enable-prompt-tokens-details` 下缺失字段按 0 处理），Prometheus 口径仅作交叉校验，来源写入 `actual_hit_rate_source`（`response_usage`/`prometheus`/`both`）。
- 时间标签：`工作时段` / `非工作时段` / `节假日` / `特殊工作日`，由 `services/calendar_service.py` 与设置项计算。
- 启动复位：启动时将 `dial_records` 中 `running`/`queued` 标记为 `interrupted` 并写入诊断说明；`stress_tasks` 中仍在运行的记录一并标记为中断，可一键复跑。
- 实时通道：`GET /api/running` 返回当前运行中的压测/任务组/计划拨测/监测状态（`plans.running` 含 `plan_name`/`target_name`；`periodic` 字段固定为空数组以兼容旧页面）；`/api/ws`（需带 `?token=<本地令牌>`，浏览器 Origin 仅允许本机同端口）支持 `subscribe`（`channels` 含 `*`）、`ping`、`chat_start`/`chat_cancel`，服务端推送 `hello`、`subscribed`、`pong`、`stress_event`、`chat_event`。
- 拨测策略与拨测计划：原 `PeriodicDialManager` 与 `/api/dials/periodic/*` 已下线。`/api/strategies`（CRUD）保存可复用拨测参数（`params` 含 `stream`/`cache_scenario`/`hit_rate`/`input_tokens`/`block_size`/`warmup_count`/`max_tokens`/`temperature`/`concurrency`/`ignore_eos`/`image_ids`），**策略不含模型目标**，重名校验 409，被任何计划引用时禁止删除（409 `STRATEGY_IN_USE`）。`/api/plans/*` 支持 `mode=interval|daily|weekly|once`，必选 `strategy_id` 与 `target_ids`（≥1，可关联多个模型），`active_slots` 取值为 `工作时段`/`非工作时段`/`节假日`/`特殊工作日`（空数组 = 全部时段）；P0 扩展 `maintenance_window`（`start`/`end`/`reason`）、`retry_max`（0–3）、`retry_interval_sec`（0–86400）与 `priority`（-100–100）；同一模型目标最多出现在一个启用计划内；每轮对每个目标依次执行并各生成一条 `plan_runs`（含 `target_name`、`attempt`、取消人与原因），聚合 `last_status`；当前时段不在生效时段或处于维护窗口时旁路跳过；到期计划按优先级、触发时间排序；`run-now` 忽略生效时段但仍遵守维护窗口；`POST /api/plans/{id}/cancel` 的 `mode` 为 `stop_round|pause|disable`，会取消该计划当前轮次及重试等待；重启接续、错过记 missed、压测期间跳过保持不变；`/api/system/info` 用 `running_plans` 表示运行中的计划数（`running_periodic` 固定 0 兼容旧字段）。
- 压测与任务组：单任务默认最小样本 ≥30 请求，任务组每档 ≥100 请求或 ≥30 秒（不足标注且不参与推荐）；全局同一时刻仅一个执行单元；取消 ≤2 秒；全量样本超上限降级为 1 秒桶近似并标注 `degraded`。`GET /api/stress/tasks` 的 `keyword` 在 `name`/`target_name`/`model_name` 上做模糊匹配（已转义 `%`/`_`，最长取 64 字符），`total` 为筛选后的总数，报告页名称检索因此覆盖全部历史而非当前页。
- 报告：`GET /api/stress/tasks/{id}/report?format=html|csv` 生成自包含 HTML（内联 CSS/SVG）与 UTF-8 BOM CSV，写入 `data/reports/`；`GET /api/reports?limit=50` 列出已生成的报告文件（`name`/`format`/`size_bytes`/`modified_at`，按修改时间倒序，目录扫描走 `asyncio.to_thread`），供报告页与上手引导判定「已留存报告」。
- 监测与计划：`/api/monitor/*`（状态/配置/启停/总览/历史/事件/阈值/立即采样）与 `/api/plans/*`（CRUD/暂停/恢复/立即执行/取消/历史）；计划模式 `interval`/`daily`/`weekly`/`once`，错过不补记 `missed`，重叠与压测期间跳过；同目标最多一个启用计划。`GET /api/monitor/events` 支持 `target_id`/`status`/`kind`/`severity`/`limit`/`offset` 组合筛选（`kind` 取 `offline`/`status`/`threshold_kv`/`threshold_queue`/`recover` 等），返回 `{items,total}` 供前端分页；`GET /api/monitor/events.csv` 按同一组筛选导出 CSV（UTF-8 BOM、`text/csv`、`Content-Disposition` 带 `monitor-events-<时间戳>.csv`，最多 5000 行）；`GET /api/monitor/events/{event_id}` 按编号取单条事件（不存在返回 404），用于深链/通知指向的事件不在当前页时单独展示；返回体附带 `trigger_sample`——事件开始时间之前最近一条（没有再取之后最近一条）监测采样的扁平要点（`ts`/`score`/`status`/`health_ok`/`health_latency_ms`/`kv_cache_usage_perc`/`num_requests_waiting`/`num_requests_running`/`ttft_avg_s`/`avg_generation_throughput_toks_per_s` 等，与历史曲线共用 `monitor.sample_point()`），无采样时为 `null`，不伪造 0。
- 列表性能：`GET /api/dials` 默认返回完整记录；另支持 `keyword`（在 `target_name`/`model_name` 上模糊匹配，已转义 LIKE 通配符，最长 64 字符，`total` 为筛选后总数）；`GET /api/dials/trend` 接受同一组 `target_id`/`time_slot`/`status`/`keyword`，使趋势图与明细表基于同一批样本；总览、历史、目标详情与上手引导传 `view=summary`，只查询 `SUMMARY_COLUMNS`（不含 `requests`、诊断、服务端快照与错误明细）。目标列表/详情的 `latest_dial` 同样只返回汇总字段，完整明细由 `GET /api/dials/{id}` 按需读取。前端 `js/api.js` 会合并同一时刻的相同 GET，写请求开始时清空进行中集合；`js/app.js` 在首次渲染前解析 hash，避免深链先挂载总览。
- P0 异常闭环：`GET /api/incidents`、`GET /api/incidents/{id}`、`POST /api/incidents/{id}/ack|status|silence`、`GET /api/incidents/{id}/events`；状态为 `open/acknowledged/in_progress/resolved/ignored/false_positive`，关闭状态必须提供 `close_reason`。`GET /api/targets/{id}/changes`、`GET /api/targets/{id}/baseline?days=7`、`GET /api/audit`、`POST /api/usage/events`、`GET /api/usage/summary`、`POST /api/usage/feedback` 分别提供变更、基线、审计与本机使用分析。`POST /api/usage/events` 同时接受单事件对象（`event_type`）与前端批量格式 `{events:[{type,page,task,error_type,...}]}`（单批最多 100 条，空类型条目跳过并计入 `skipped`）；`GET /api/usage/summary?days=N` 返回 `daily`（按天补齐缺省日为 0，含 `count`/`error_count`），供使用分析页趋势图。启动时 `IncidentService.backfill_open_monitor_events` 会把未关联的历史开放监测事件幂等同步为异常，已关联或已处置事件不重复累计。
- 目标观测快照：`GET /api/targets/{id}/observation` 只读聚合拨测/压测/监测三处最新结论（`facts` 固定三条，任一缺失返回 `available=false` + `reason`，不用 0 冒充），每条标注 `ts`/`age_sec`/`fresh`（过期阈值：拨测 6 小时、压测 24 小时、监测 15 分钟）、`sample_text`（样本量）、`status_label` 与 `metrics`；拨测条目额外给出 `slo`（按「全局 default_slo + 目标级 slo」合并后的有效阈值判定成功率/TTFT/TPOT/E2E，`status` 为 `pass|fail|unknown`，`text` 只列违约项）。同时返回该目标未关闭异常 `incidents.open_count`、跨来源一致性提示 `notes`（样本过期、压测窗口污染、结论新旧顺序、样本不足等）与 `conflicts`（仅当拨测与监测都新鲜且结论相反时才给出）。`GET /api/observations?limit=100&days=7` 一次返回全部目标快照与 `summary`（`total`/`conflicts`/`open_incidents`/`stale`/`no_data`/`slo_days`/`slo_evaluated`/`slo_passed`/`slo_rate`），供监测页跨目标对照；每个条目另带 `slo_history`（窗口内按目标有效 SLO 判定的拨测达标率，指标缺失的记录不计入分母）。监测采样与健康评分使用同一合并规则（`services/metrics.effective_slo`），目标级 SLO 不再被全局默认值覆盖。
- 维护与体验：`/api/system/usage|export|restore|cleanup`（恢复前自动备份、运行中阻塞）、`/api/templates*`（压测策略，原任务模板，接口路径兼容）、`/api/chat/sessions*`。
- 异常列表筛选：`GET /api/incidents` 的 `status`/`target_id`/`severity` 均在服务端生效；`severity` 按档位归一化（`critical`=critical/fatal/p0、`high`=high/error/p1、`medium`=warning/warn/medium/p2、`low`=low/info/p3、`unknown`=其余或空值），非法档位返回 400 `INVALID_SEVERITY`。`deteriorating=1` 在服务端按「近 7 天明显劣化」过滤（扫描最多 500 条候选，逐目标计算一次 `slo_trend` 后按 `trend_verdict` 命中与否筛选）；带任意筛选时 `total` 均为筛选后的条数，`limit`/`offset` 作用于筛选结果。不传 `deteriorating` 时行为不变（仅给当前页未关闭异常附带 `slo_trend`）。
- 异常关闭语义：`POST /api/incidents/{id}/status` 关闭（`resolved`/`ignored`/`false_positive`）时，同步关闭同一 `target_id`+`kind` 的开放 `monitor_events`（写 `ended_at`/`duration_sec`/`close_reason`），使「已解决」不会被下一轮采样立刻复活；若问题仍然存在，下一轮会新建带 `previous_incident_id`/`recurrence_count` 的「复发」异常，旧异常保持已关闭。监测侧 `close_event()` 对已关闭事件直接跳过。关闭后验证：`POST /api/incidents/{id}/verify` 立即对关联目标做一次采样，把 `status`/`score`/`recovered` 写入 `evidence.verification` 与事件流（`action=verified`），前端在关闭成功后自动调用。
- SLO 看守：每次拨测落库后（手动或计划）由 `SloWatchService` 用「全局 default_slo + 目标级 slo」合并阈值判定；连续 `consecutive_fail_threshold`（默认 3）次未达标时以 `kind=slo` 开异常（整轮失败或成功率违约记 `critical`，否则 `warning`），同目标同类型合并；重新达标时自动置为 `resolved`（`close_reason=拨测重新达标`）并推送 `recovered`。看守异常只写日志，不影响拨测结果落库与返回。
- 告警推送：`/api/notify/channels|deliveries|test|incidents/{id}/notify` 管理 Webhook 渠道与投递记录（地址脱敏、失败静默）；监测新开异常由 `IncidentService.create()` 在 `actor="monitor"` 时推送一次 `open`，SLO 看守新开异常在 `actor="dialer"` 时同样推送一次，同目标同类型合并、启动回填与静默期均不重复推送；`ack`/`status` 由 `routes_ops.py` 显式推送。`GET/PUT /api/notify/escalation` 管理超时升级（默认关闭，`after_minutes` 5–1440、`repeat_max` 0–5、`severities` 可选 critical/warning/info）；可选第二级升级：`second_after_minutes`（5–2880，且不小于一级时长）与 `second_channel_ids`（必须是已存在的渠道 id），到点后只向勾选渠道推送一次 `escalate2`，之后不再做一级重复；lifespan 内每分钟调用 `IncidentService.escalate_due()`，只对状态为 `open` 且未静默的异常按配置推送（升级沿用 open 订阅），并在事件流写 `escalated`（`detail.level` 区分一级/二级）；投递记录新增 `incident_id` 便于追溯。
`GET /api/observations/slo-trend?days=14&target_id=` 返回按天 SLO 达标率趋势（`points[]` 含 `day`/`evaluated`/`passed`/`rate`，无拨测日为 `rate=null`），监测页用于定位「从哪天开始变差」。
- 操作留痕（`audit_logs`）：模型目标增删改/复制/导入、异常认领/状态/静默/验证、告警渠道与升级配置、拨测策略与计划的增删改/暂停/恢复/立即执行/取消、设置保存（只记真正变化的键）、数据导出/导入恢复/清理（记录删除数量与清理前备份名）均写入审计；`GET /api/audit?object_type=&object_id=&limit=` 查询（`before`/`after` 经 `sanitize` 脱敏），设置页「最近操作留痕」展示最近 10 条。审计写入失败只记日志，不阻断业务。

- `/metrics` 全量解析（`clients/vllm_metrics.extract_vllm_snapshot`）：不轻易丢弃任何指标。直方图/摘要统一输出 `histograms[base] = {avg, count, sum, p50, p95, p99}`；非直方图指标族（含未知指标）汇总到 `families`，`metric_names_found` 保留全部指标名；无 `model_name` 的进程/HTTP/Python 指标不受模型过滤影响，其他模型样本仅过滤并计数 `excluded_other_model_series`；`cache_config` 提取 `block_size` 等配置（`metrics.cache_block_size`）；另输出 `groups`（完成原因、HTTP 状态/接口、引擎）、`process`、`http`、`info`。高频监测样本使用 `compact=True` 快照存于 `derived.server`（标量 metrics、核心直方图、分组、缓存/进程/HTTP 与 `families_other`；未识别族不丢）。
- 监测调用量派生（`services/monitor.derive_load_metrics`）：相邻样本计数器增量（`prompt_tokens_total`/`generation_tokens_total`/`request_success_total`/`http_requests_total`）÷时间窗 → `prompt_tps`/`generation_tps`/`request_qps`/`http_qps` 与 `load_state`（`active`/`idle`/`unknown`）；计数器回退（vLLM 重启）跳过窗口；稳定性维度优先 `avg_generation_throughput_toks_per_s`，缺失时用派生 `generation_tps` 历史（`idle` 不追加样本），空闲样本不参与稳定性评分并在 `notes` 标注。以上均为实例级口径，可能包含其他业务流量。
- 压测诊断新增（消费全量指标）：服务端 TTFT/E2E/TPOT 直方图与客户端分位数对照、请求构成与迭代 tokens、成功请求完成原因增量、其他缓存维度、`cache_config` block_size 自动核对（与配置不一致给 warning）、进程重启/CPU/RSS/FD、HTTP 层 4xx/5xx、指标覆盖范围；`avg_generation_throughput` 缺失时用 `generation_tokens_total` 增量除以窗口派生服务端吞吐。
- 设置：`PUT /api/settings` 保存后刷新压测/监测运行时缓存（`stress`/`monitor.refresh_config()`）。对比结论阈值是小数设置项：`compare_diff_pct`（0.5–100，默认 5，QPS/每卡输出吞吐/TTFT·TPOT·E2E P95 相对差异）、`compare_success_pp`（0.1–100，默认 0.5）、`compare_hit_pp`（0.1–100，默认 1），非数值或越界抛 400 `INVALID_SETTINGS`；`GET /api/stress/compare` 的 `verdict.thresholds` 与 `compare.csv` 的 `判定阈值 · …` 行即时反映当前设置，`report.normalize_compare_thresholds` 对非法值回退默认。

## 常用命令

```powershell
# Windows 原生开发（PowerShell，仓库根目录）
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest

# 启动平台（仅监听 127.0.0.1:8765；可先设置 $env:PLATFORM_NO_BROWSER = "1"）
$env:PYTHONPATH = "$PWD\backend"
.\.venv\Scripts\python.exe -m app.launch
.\start.bat                       # 等价的 Windows 启动脚本（自动选择 runtime\python/.venv/本机 Python）
.\stop.bat                        # Windows 停止脚本（按端口/进程命令行结束平台进程并等待端口释放）

# 本地 Mock 服务（断网联调，默认 127.0.0.1:8001，详细开关见 README）
$env:MOCK_PORT = "8001"
.\.venv\Scripts\python.exe -m app.mock_vllm

# 组装 Windows 绿色包（需便携 Python 与离线 wheel）
.\scripts\build_package.ps1 -PortablePython D:\python-embed -WheelsDir D:\wheels

# 健康检查
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8765/api/health
```

```bash
# Linux / WSL（原部署方式）
bash scripts/start_platform.sh          # 可加 PLATFORM_NO_BROWSER=1
bash scripts/stop_platform.sh

# 测试与语法检查
.venv/bin/python -m pytest
bash -n scripts/start_platform.sh
node tests/frontend_smoke.mjs --no-browser
curl -s http://127.0.0.1:8765/api/health
```

## 测试用 vLLM 环境

- **vLLM 运行环境与大模型权重不随源码包迁移**，Windows 开发时通过目标配置连接可用的 OpenAI 兼容 vLLM 服务即可。
- **本机 WSL vLLM 环境（后续联调默认使用）**：WSL 发行版 `vibecoding-study`（不是默认的 `Ubuntu-24-04`）；虚拟环境 `/root/vllm-env`（vLLM 0.11.2）；模型权重 `/root/.cache/vllm-models/Qwen2-VL-2B-Instruct-AWQ`，`--served-model-name qwen2-vl-2b-awq`；监听 `127.0.0.1:8000`，`--max-model-len 8192`；必须启用 `--enable-prefix-caching --enable-prompt-tokens-details`，否则无法获得响应口径 `cached_tokens`。启动命令（建议后台运行，约 40 秒就绪，日志 `/root/vllm-serve.log`）：
  ```powershell
  wsl -d vibecoding-study -e bash -lc 'exec /root/vllm-env/bin/vllm serve /root/.cache/vllm-models/Qwen2-VL-2B-Instruct-AWQ --served-model-name qwen2-vl-2b-awq --host 127.0.0.1 --port 8000 --max-model-len 8192 --enable-prefix-caching --enable-prompt-tokens-details > /root/vllm-serve.log 2>&1'
  ```
  健康检查：`Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8000/health`（200 空体）或 `/v1/models`；停止：`wsl -d vibecoding-study -e bash -lc "pkill -f 'vllm serve'"`。
- 本机已登记目标「本机 Qwen2-VL-2B-AWQ」及多模型验证档案「本机模型-01…10」均指向 `http://127.0.0.1:8000/v1` 的 `qwen2-vl-2b-awq`；如 vLLM 地址变化，在「模型目标」中修改 `base_url` 即可。
- 断网联调使用 `backend/app/mock_vllm.py`（`python -m app.mock_vllm`，默认 `127.0.0.1:8001`）；`tests/conftest.py` 的 `mock_server` fixture 会在随机端口拉起该服务，测试无需真实 vLLM。

## 真实环境联调记录（M2–M4）

- 单任务压测：并发 8 / 10 秒 / 输入 512 / 输出 32 / 目标命中 80%，成功 64/64，QPS 10.63，TTFT P95 83.65ms，TPOT P95 8.86ms，每卡生成吞吐 170.11 token/s，理论命中 47.21% vs 实际 45.65%（`response_usage`）。
- 任务组：并发 1/2/4 每档 30 秒，推荐最佳并发 4、最大安全并发 4、每卡生成吞吐 353.57 token/s，样本量 332 且 `sample_sufficient=true`。
- 监测：健康分 100（吞吐稳定性因样本不足标注缺失），vLLM 未提供 `avg_generation_throughput` 时指标为 `null` 并标注「未提供」。
- 体验对话：`/api/ws` 的 `chat_start` 返回 `meta→delta→done→complete`，浏览器页面无错误提示，实时通道重连正常。
- 计划：`run-now` 生成 `dial_record`，`time_slot=非工作时段`。
- `/metrics` 全量解析（2026-12-19）：真实 vLLM 解析到 111 个指标名、26 个指标族、19 个直方图，`cache_config.block_size=16` 自动获得；`process_*`/`http_*` 等无 `model_name` 指标保留。监测采样派生 `load_state=active`（`generation_tps` 0.28/1.33、`request_qps` 0.012/0.333），`derived.server` 精简快照含 10 个核心直方图与 `families_other`。真实 3 秒压测 44/44 成功，诊断新增 TTFT/E2E/TPOT 直方图交叉参考、请求构成、完成原因增量（length +44 与客户端一致）、多模态缓存命中、Block 大小自动核对一致、进程资源（CPU 约 9%）、HTTP 接口层、指标覆盖范围等条目；浏览器检查监测页「服务端指标全览」（已解析、直方图 10 条 + 指标族 3 条共 13 行）、压测详情（45 行全量明细）与拨测详情（45 行全量明细）均正常，无 `.alert-danger` 与横向溢出。

- 异常闭环正向链路实测（2026-12-22，真实 vLLM + 真实 webhook）：WSL 拉起 vLLM 后对「本机模型-01」发起拨测 `success 1/1`，此前 `SLO 连续 3 次未达标` 的异常在同一请求内被自动置为 `resolved`（`close_reason=拨测重新达标`、`actor=dialer`，事件流新增 `open→resolved`）；周期计划在 vLLM 恢复后复跑，模型-02…05 四条 SLO 异常同样自动关闭。为验证推送，临时配置 `generic` 渠道指向本机 `127.0.0.1:8123/hook`：`/api/notify/deliveries` 记录 5 次投递全部 `ok=true`，钩子实收到 4 条 `[mhsystem/recovered]` 与 1 条 `[mhsystem/open]`（用指向 `127.0.0.1:9` 的临时目标连续 3 次失败触发），正文含目标名、级别、状态与异常编号。验证后已删除临时目标与临时异常、清空渠道配置，vLLM 停止。
- 告警升级链路实测（2026-12-22，真实 webhook 双渠道）：配置「一级-全量」与「二级-值班」两个 `generic` 渠道后，用指向 `127.0.0.1:9` 的临时目标连续 3 次失败开出 `critical` 异常；把 `after_minutes`/`second_after_minutes` 设为最小值 5 分钟并清空 `second_channel_ids`，5 分钟后 `escalate_due` 对**已超时的多条**未认领异常同时投递 `escalate`（两个渠道各一条，`ok=true`，钩子收到 `[mhsystem/escalate] …`）；再把 `second_channel_ids` 指向「二级-值班」，同一批超时异常投递 `escalate2` 仅至第二级渠道（钩子收到 `[mhsystem/escalate2] 目标离线 …`）。验证后已关闭临时异常、删除临时目标、清空渠道并把升级配置恢复默认（`enabled=false`、15/30 分钟）。
- 拨测策略与计划重构（2026-12-20）：schema v3 原地迁移成功（旧计划自动生成「旧计划策略 · …」策略并保留启用、`target_ids` 回填、旧索引删除）；`/api/strategies` 与多模型/生效时段计划通过全量 pytest（71 通过）；左侧导航分组为 工作台（总览/模型目标/模型体验）、拨测（拨测策略/拨测计划/历史与趋势）、压测（压测与任务组/报告与对比）、健康监测、系统；已通过 API 创建 10 个「本机模型-01…10」档案（均指向 `http://127.0.0.1:8000/v1` 的 `qwen2-vl-2b-awq`，共 12 个目标）。Chromium 1440/800 验证：拨测策略页策略套用/保存弹窗/策略库、拨测计划页多模型计划行与冲突提示、新建计划弹窗（12 个模型可搜索多选 + 4 个生效时段 + 冲突提示）、模型目标页 12 卡片双列布局均正常，无 `.alert-danger` 与横向溢出。

## 修改后的验证要求

1. 后端改动：运行 `pytest` 全量通过；涉及启动/安全/迁移的改动需重启平台验证 `/api/health`。
2. 前端改动：刷新页面确认各页面无 `.alert-danger` 与控制台错误，关键页面截图复核。
3. 涉及 vLLM 客户端口径改动：用可用的测试目标（本机部署或远程 vLLM）执行一次拨测，确认 `requests`、`diagnostics`、`server_metrics_before/after` 正常落库。

## 界面设计基线（2026-12-20 起）

- **唯一依据**：项目根目录 `DESIGN.md`（Linear 品牌设计系统，英文原版）。新增/修改界面必须先读它，颜色、字阶、圆角、间距、深度一律取自该文件，**不得自造 token**。
- **落地位置**：`frontend/src/styles.css` 末尾的「Linear 基线层」覆盖 `:root` 令牌与关键表面；页面只允许使用令牌与既有 class，不要写行内色值。
- **硬规则**：默认浅色主题（`--bg: #f7f8f8`），支持「跟随系统 / 浅色 / 深色」三档外观（`mh.theme` 本地持久化，首屏前内联脚本避免闪白，顶栏按钮循环切换）；深色令牌见 `:root[data-theme="dark"]`；单一强调色 `#5e6ad2` 仅用于主操作与激活态；字重只有 400/500/600（不用 700）；标题负字距；圆角 2/4/6/8/12；深度靠 1px 细线与背景亮度阶梯，**不用渐变、内发光、装饰性阴影**；所有数字 `tabular-nums`。
- **布局契约**：每页固定五段（顶栏 → 一行标题条含主操作 → 4 张 KPI 结论区 → 12 栏主 8 副 4 → 明细折叠）；顶栏不重复页面标题（`app.js` 已移除 `.topbar-title`）；侧栏五组：总览（工作台/模型目标/模型体验）/ 拨测（拨测总览/拨测任务/拨测告警）/ 压测（压测总览/压测任务）/ 监测（监测总览/监测告警）/ 系统（运营报告/时间日历/系统设置）；低频入口（拨测设置、压测设置、监测设置、压测对比）不占侧栏，从模块页内按钮、工作台模块卡片与命令面板直达；2026-12-23 起按模块解耦重构，旧 `#/incidents` 保留为兼容的全局告警中心（侧栏不展示）。
- **已知缺口**：Inter Variable 字体未随包分发（离线），当前用系统字体栈近似。

## 运营工作台改版 + 系统托盘（2026-12-20）

- **设计系统 v2**：`styles.css` 末尾追加统一层（状态语义色 `.st-*`、`.page-head`、`.section-head`、`.filter-bar`、`.kpi`、`.table.dense`、`.drawer*`、`.cmdk*`、`.notif*`、`.taskbar*`、`.callout*`、侧栏折叠与收藏）；新增 `js/ui.js`、`js/shell.js`，扩展 `js/store.js`；`js/app.js` 接入命令面板（Ctrl/⌘+K）、通知中心、后台任务条、侧栏折叠与收藏、术语抽屉。
- **页面打磨**：10 个视图全部改为「结论 → 依据 → 明细」结构，统一 `PageHead`/`SectionHead`/`StBadge`/`Kpi`/`Drawer`，补齐加载/空态/错误三态，错误一律给「原因 + 建议 + 重试」；明细默认折叠，指标带口径与样本量标注。
- **系统托盘**：`backend/app/tray.py` + `launch.py`（`uvicorn.run` → 显式 `Config`/`Server` + `server.run()`，托盘退出置 `server.should_exit`）；新增依赖 `pystray==0.19.5`、`pillow==13.0.0`（`requirements.txt` / `requirements.lock` 手工补入，未用 `pip freeze` 重建）；新增 `tests/test_tray.py`（22 例）。
- **验证结果**：`pytest` 全量 **93 通过**；前端在真实后端 + 真实 vLLM 数据下用 esbuild 打包 + jsdom 渲染做冒烟（10 个路由全部渲染成功，无 `.alert-danger`，无运行时错误，仅 jsdom 未实现的 `window.scrollTo` 提示；命令面板 31 项可用）；真实 vLLM 联调：单轮拨测成功（TTFT 220.96ms、TPOT 8.39ms、cached_tokens 16、命中率 5.54% `both` 口径）、5 秒并发 2 压测成功、监测立即采样 `healthy` 健康分 85。
- **未验证项**：托盘与运行中平台的完整联调（气泡通知、退出平台、run-now、停止全部）未实测；图表（ECharts）在冒烟中为打桩，dataZoom/双纵轴/多序列仅在 option 层验证；未发起真实压测的「运行中」实时分支未做真实 WS 推送验证。

## UI 审计与优化第二轮（2026-12-20）

- **令牌收敛**：`styles.css` 的 4 组 `:root` 合并为文件顶部唯一一组；字阶收敛为 12/13/14/16/20/24，圆角收敛为 6/8/12/999，字重仅 400/500/600；辅助文字与状态色加深，抽样对比度全部 ≥4.5:1。
- **语义与键盘**：`PageHead` 渲染唯一 `h1`；`Drawer` 与 `CommandPalette` 增加焦点锁定、初始焦点、Esc 关闭与关闭后焦点还原；新增 skip-link；拨测/压测/对话/报告/设置/监测/计划表单控件补齐可访问名称。
- **全局外壳**：顶栏移除时钟与刷新按钮，时钟移至侧栏底部；窄屏隐藏时段胶囊；页面主操作在 480px 以下纵向排列。
- **高问题页面**：目标卡默认只展示名称/状态/三项结论指标/主操作，配置与能力收进折叠区，更多操作收进菜单；设置页统一两列并增加保存条（桌面固定、移动端静态）；监测卡五维依据默认折叠；计划表移除运行统计列、固定操作列、长文本截断并设置最小表宽避免竖排。
- **验证结果**：10 个路由冒烟 `danger=0`、运行时错误 0；CDP 审计 10 页 `h1=1`、无横向溢出、抽样文字对比全部 ≥4.5:1、命令面板/抽屉焦点锁定通过；`pytest` 全量 **93 通过**；390px 设置页无横向溢出，保存条改为文档流内静态布局。

## 可访问性与用户任务收尾（2026-12-20）

- **axe 全站扫描**：使用 axe-core 按 WCAG 2 A/AA + 2.1 A/AA 规则扫描桌面 1440×1000 与移动 390×844 共 20 个页面，并覆盖命令面板与术语抽屉；最终 **0 violations**。
- **修复项**：加深 `.badge-muted` 与命令面板提示文字对比；修正顶栏搜索与通知按钮的可访问名称；为 17 个下拉框补齐名称；为表格/命令结果/抽屉内容增加键盘可聚焦滚动区域；移动端新增命令面板入口。
- **真实浏览器任务走查**：命令面板搜索并进入拨测页、真实短拨测返回成功结论、目标搜索筛选（12→2）、目标详情抽屉打开与 Esc 关闭且焦点还原、计划页签切换、表格键盘聚焦、监测立即采样、设置保存条可见、报告类型筛选、390px 无横向溢出、移动端命令面板入口与打开，全部通过。
- **回归**：10 路由冒烟 `danger=0`、运行时错误 0；`pytest` 全量 **93 通过**。

## 视觉模型逐页布局复核（2026-12-20）

- **方式**：本地 Edge 真实渲染 10 个页面（1440×1000），截图交由视觉模型逐页检查，再进行第二轮抓图复验。
- **已修复**：表格密集行内距与长文本截断、目标卡底部操作区对齐、拨测右栏配置摘要、压测模板卡等高、计划操作列收拢、监测环图尺寸、聊天空态快捷 Prompt、趋势图高度、设置保存条遮挡。
- **复验结果**：目标卡操作对齐、报告名称列、设置保存条均通过视觉复验；10 路由冒烟 `danger=0`、运行时错误 0；axe 桌面/移动 20 页 + 弹层 **0 violations**；`pytest` **93 通过**。

## 拨测管理模块（2026-12-20 合并，2026-12-22 时间日历拆出）

- 左侧导航一级模块「拨测管理」，内部使用「拨测策略 / 拨测计划」两个页签；`frontend/src/js/views/DialManagement.vue` 为容器页，`Dial.vue` 与 `CalendarPlans.vue` 支持 `embedded` 模式（嵌入时隐藏各自页面标题，仅保留操作工具栏）。
- 「时间日历」已拆为独立页面 `views/Calendar.vue`（`#/calendar`，导航「系统 → 时间日历」），拨测计划页不再包含日历页签；旧链接 `#/dial-management?tab=calendar` 在 `app.js` 的 `parseHash()` 中自动重定向到 `#/calendar`。
- 旧链接 `#/dial` 自动规范化为 `#/dial-management?tab=strategies`；命令面板、通知与运行中 chip 跳转同步指向 `dial-management?tab=plans`。
- 验证：旧链接跳转、模块高亮、页签切换、唯一 `h1` 均通过；10 路由冒烟 `danger=0`、运行时错误 0；axe 桌面/移动 20 页 **0 violations**；`pytest` **93 通过**。

## 结构与一致性收敛（2026-12-22）

- **文档收敛**：根目录 6 份阶段性方案并入 `docs/product/`（`ROADMAP.md` / `USER-STORIES.md` / `DESIGN-DECISIONS.md` / `REMEDIATION-1.md`），删除重复方案稿、空壳文件与 `REMEDIATION-PLAN.html`；`docs/DOCS-INDEX.md` 改为 `docs/README.md`，所有引用同步。新增规则：阶段方案完成后并入现行文档并删除原稿，根目录不再堆放方案稿。
- **仓库清理**：删除 `package.json`（无 npm 依赖与脚本的样板元数据）、`__pycache__` 与 `.pytest_cache`；`check.py` 保持唯一验证入口。
- **导航分组**：按所有者要求调整为五组——工作台（总览/模型目标/模型体验）、拨测（拨测管理/历史与趋势）、压测（压测与任务组/报告与对比）、健康监测（健康监测/异常处置）、系统（上手引导/使用分析/时间日历/设置），依据写入 `docs/product/DESIGN-DECISIONS.md` 4.2。
- **一致性修复**：拨测策略页「前往拨测计划」由 `#/calendar` 改指 `#/dial-management?tab=plans`；运行中计划 chip 直达计划页签；收藏迁移不再把独立的时间日历并入拨测管理；校准 `AGENTS.md` 中「时间日历仍作为页签」的过期描述。
- **样式与移动端**：删除 48 条无引用 CSS 规则（`styles.css` 1644→1560 行）；修复 390px 下模型目标卡（grid 最小宽度溢出）与健康监测卡（`minmax(330px)` 溢出）导致的横向滚动。
- **验证**：`check.py --full` 全检通过；Chromium 1440/800/390 三档遍历 14 个路由，唯一 `h1`、无真实错误态、无横向溢出；导航分组、拨测计划跳转与收藏迁移逐项核对通过。

## 工具与深链加固（2026-12-22）

- **体检工具**：`scripts/check.py` 的前端语法检查改为 `node --input-type=module --check` 从 stdin 读源码（原按文件走 CommonJS 解析，对嵌套模板字符串会漏报——曾整站白屏但语法检查「通过」）；新增 `find_git()`，PATH 里没有 git 时回退 Windows 常见安装位置，体检能显示「当前版本」与工作区是否干净。
- **告警升级日志**：`_escalation_label()` 统一一级/二级升级的日志标签（全部 `get` 取值），修复二级升级结果缺 `round` 字段时日志语句抛 `KeyError('round')`、被循环 `except` 吞成「告警升级检查失败」的问题；异常日志改带 `exc_info`。
- **深链**：异常处置页把页码与正在查看的异常一并写回地址栏（`#/incidents?offset=20&id=<编号>`），刷新/收藏可回到同一页同一条，关闭抽屉后移除编号；前端冒烟新增 4 项断言，真实平台（16 条真实异常）复核 9 项全通过。
- **深链统一（同轮续做）**：模型目标页写回 `status`/`keyword`/`focus=<目标编号>`（`focus` 沿用原有只读深链约定，并修掉「重载列表会重新弹出抽屉」的旧行为）；历史与趋势页写回 `target_id`/`time_slot`/`status`/`keyword`/`page`（页码从 1 起）与 `open=<拨测记录编号>`；报告与对比页写回 `target_id`/`status`/`kind`/`keyword`/`page`、`open=<压测任务编号>` 与 `compare=<编号,编号>`（对比弹窗关闭后移除）。各页的抽屉/弹窗关闭、翻页、筛选与关键词都会同步地址栏，挂载时按深链回填后再按编号直接打开抽屉或弹窗（回填期不写地址栏、不重复请求）。约定：地址栏同步统一走 `syncHash()` + `history.replaceState`，不改 `location.hash`，避免全局路由重挂载。冒烟新增夹具（拨测详情、压测任务详情、任务对比）与 16 项断言（103 项全通过），真实平台复核目标页 11 项（含「目标抽屉→最近拨测行→历史页直接打开该条详情」跨页链路）、历史/报告 13 项、报告对比 8 项全通过。
- **命令面板按记录检索**：`CommandPalette`（`js/shell.js`）新增 `searchRecords` 回调，输入 ≥2 字符后 240ms 防抖检索，结果排在各操作之前（分组「拨测记录 / 压测任务 / 异常记录」），回车复用既有深链直达 `#/history?open=<拨测编号>`、`#/reports?open=<压测编号>`、`#/incidents?id=<异常编号>`；纯编号（8–32 位十六进制）走三类主键直查，其余走 `/api/dials?keyword=`、`/api/stress/tasks?keyword=` 与最近 100 条异常的本地匹配；过期响应由 seq 守卫丢弃，任一接口失败静默降级为页面/目标检索。冒烟新增 2 项静态断言与 6 项浏览器断言（111 项全通过，含 Ctrl+K 呼出、关键字命中、回车跳转并打开详情），真实平台复核 10 项全通过（「本机」命中拨测记录并打开详情、「SLO」命中异常并打开抽屉、粘贴完整编号直达该条）。
- **监测事件单条深链**：`Monitor.js` 读取 `#/monitor?target=<目标编号>&event=<事件编号>`，命中后高亮该条并滚动到可视区，顶部给出「已定位到通知里的事件」提示与「取消定位」按钮；事件不在最近 50 条时提示可能已清理或属于其他目标；手动切换目标自动清除定位，`syncHash()` 同步 `event` 参数（关闭后移除）。通知中心的事件条目原本就带 `target`+`event`，现在点开即可定位。冒烟新增 1 项静态断言与 6 项浏览器断言（117 项全通过，含高亮、保留参数、取消定位、缺失提示），真实平台复核 6 项全通过（真实开放事件高亮、地址栏往返、取消定位、切换目标清除）。
- **命令面板「最近访问」**：`store.js` 新增 `recent` 状态（`localStorage` 键 `mh.recent`，最多 8 条，同一地址只留最新一条）与 `pushRecent()`；`app.js` 在每次路由切换（`handleHash`）时记录一条，并由 `describeRoute()` 把地址翻译成「历史与趋势 · 记录 3f69cb0b」「异常处置 · 异常 INC-1」「拨测管理 · 拨测计划」这类人话标签；`paletteItems` 在空查询时把最近 5 条置顶为「最近访问」分组（带「3 分钟前」相对时间），`shell.js` 在输入关键字后隐藏该分组（`recentOnly`）避免与检索结果重复；同时给页面条目补上英文路由键（`monitor`/`targets`/`incidents` 等），习惯英文的同事可直接输入路由名。冒烟新增 5 项静态断言与 4 项浏览器断言（125 项全通过，含空查询置顶、关键字隐藏、最新深链置顶并回车返回、刷新后仍保留），真实平台复核 11 项全通过（真实拨测记录标签、相对时间、回车跳转、刷新持久化、面板无横向溢出、无运行时错误）。
- **弹层与手机端布局补齐**：`.segmented button` 全局 `white-space: nowrap` 防止中文页签竖排；≤720px 弹层内边距收窄（抽屉头/体/底 16px、弹窗头 16px 起），分段页签允许横向滑动，抽屉内页签左右内边距 9px（异常处置 4 个页签在 390px 下 307px 完整显示，无需滑动）；抽屉内 `table.dense` 最小宽 540px、对比弹窗内最小宽 620px，窄屏改为卡片内横向滑动，不再把列压成多行竖排（手机目标抽屉正文滚动高度 2187→1579、异常 2078→1959、对比弹窗 2643→2152、报告抽屉 2902→2516）；≤620px `.kpi-grid` 改为 2×2、指标值 22px、内边距收紧，手机总览首屏 766px 处即可看到「当前最需要处理的事项」。桌面 5 个含页签页面（拨测管理/压测/模型目标/报告/总览）确认无横向溢出、分段页签不溢出；桌面目标抽屉 860px、对比弹窗 1080px 布局不变且正文无横向溢出。冒烟新增 1 项静态断言（209 项全通过）；真实浏览器 CDP 验证 12 项全通过（桌面 7 项 + 手机 5 项，含目标抽屉表格 540px 可滑动且底部操作栏可见、对比弹窗 620px 表格可滑动且底部按钮完整、异常抽屉页签单行、总览 KPI 2×2）；`check.py --full` 6/6 通过、耗时 321.9s。
- **模块布局优化（UICraft）**：设置页 9 组设置新增左侧吸顶分区目录（`SETTING_SECTIONS`、`activeSection`、`jumpSection`、`onMounted/onUnmounted` 绑定窗口滚动高亮；滚到底部直接高亮最后一组；吸顶 `top: 68px`、锚点 `scroll-margin-top: 70px`；≤1240px 改为吸顶横向滚动条 `top: 62px`、锚点 118px），长表单可一键直达；历史与趋势页把「时段」并入「时间 / 时段」、「模式 / 场景」加 `nowrap` + 完整 `title` 提示，明细表包 `.history-table-scroll`（最大高 620px、内部滚动、表头吸附），页面高度 5626px → 1659px；模型目标卡片网格改为 `repeat(auto-fill, minmax(min(340px, 100%), 1fr))`，1440 宽下 3 列（卡片 361px、页面 2245px → 1749px），并修复 390px 视口被 min-content 撑宽的问题（视口从 437 回到 390）；模型体验列宽在 ≥1240 改为 `204px minmax(0,1fr) 264px`、≥1500 改为 `250px minmax(0,1fr) 320px`（1440 下对话区 648px 宽），对话主卡高度 `calc(100vh - 268px)` 填满视口，会话列表元信息单行省略，≤900px 单列时对话区 `order: -1` 置顶；超宽屏内容区限宽 1560px 居中；全局样式层继续追加在 `styles.css` 末尾。冒烟新增 3 项静态断言（208 项全通过）；真实浏览器 CDP 验证 9 项全通过（设置目录 9 项齐全、点击跳转与滚动高亮、历史页内滚动无横向溢出、目标 3 列、模型体验桌面/手机、1920 居中、无控制台错误），并逐模块截图复核总览/模型目标/拨测/压测/报告/监测/异常/模型体验/历史/上手引导/使用分析/时间日历/设置。`check.py` 并行策略调整：轻量检查继续并行，但后端全量测试与浏览器冒烟改回依次串行 —— 两者并行时 CPU 争抢导致 `test_chat_maintenance.py::test_disk_usage_does_not_block_event_loop` 偶发 91ms > 80ms 误报；调整后全检 6/6 通过、耗时 280.0s（后端 192.0s + 冒烟 87.4s，冒烟 208/208）。
- **并发提速与界面体验精修**：`target_service.probe` 把彼此独立的 `/health`、`/version`、`/v1/models`、`/metrics`、`/tokenize` 与主对话探测改为 `asyncio.gather` 并发（错误文案与顺序不变，缓存命中仍需先发两次对话保持串行），后端单次探测总耗时从各项之和降为最慢一项；pytest 新增 `test_target_probe_runs_independent_checks_concurrently`（6 个 0.3s 探测并发后 <1.2s 完成）。前端 `Targets.js` 批量探测改为最多 3 路并发并实时显示 `批量探测中 x / y`，`loadDetail` 四块内容改为 `Promise.all` 并行；`Incidents.js` 批量接手/静默改为最多 4 路并发（按原勾选顺序还原成功/失败列表，确认按钮与静默区显示 `处理中 x / y`）；`Reports.js` 首屏 `loadTargets + loadList` 并行；`scripts/check.py` 各项检查并行起子进程、前端语法检查每文件并行跑 node（26 个文件 2.2s→0.4s）。冒烟新增 2 项静态断言（205 项全通过）。真实浏览器 CDP 验证 8 项全通过（目标详情 4 请求同刻发出、就绪 281ms；批量探测 3 路并发 372ms；批量接手 4 路并发 377ms；均用网络层延迟+伪造 200，不改真实数据）。界面体验：修复筛选条下拉被 `.input width:100%` 拉成整行（总览/模型目标/异常/报告筛选恢复单行紧凑）、统一下拉自绘箭头、`.content/.page-head/.kpi` 密度收敛、侧栏激活态左侧指示条与分组间距、顶栏搜索/图标降噪、优先级列表改为白底+左边条、卡片表格圆角细边与行悬停、异常处置按钮改柔和高亮、压测记录把「时段」并入「创建时间 / 时段」并把目标并入名称副标题、操作列吸附（1440 下表格 1112px 恰好无横向溢出，窄屏取消吸附避免覆盖内容）。新增样式层写在 `styles.css` 末尾（「体验精修层」）；真实截图复核总览/异常/报告/目标/设置/历史/监测/压测/移动端，无运行时错误与页面横向溢出。
- **对比 CSV 增加诊断要点行**：`report.py` 新增 `compare_diagnostic_points(task, limit=3)`：`error_message` 以 `[警告] 执行异常：…` 排最前，其次按 critical/warning/info 排序并保留原顺序，渲染 `[严重]`/`[警告]` 前缀与 `标题：详情` 文本；没有逐任务诊断（任务组常见）时用 `recommendation.reasons + suggestions` 兜底；兼容旧数据的纯字符串诊断与空标题回退详情。`routes.py` 的 `/api/stress/compare.csv` 在配置差异行后按任务输出 `诊断要点 1..3` 行（最多 3 条，空列留空，全部为空则不加行）。pytest 新增 `test_compare_diagnostic_points_prioritizes_warning_and_handles_legacy`（严重/警告优先、字符串兼容、空标题回退、执行异常置顶、任务组推荐兜底）并在任务组对比 CSV 断言 `诊断要点 1`（14 项全过）；真实平台验证：单任务对比 `16bdb467`/`16468942` 输出 3 行诊断要点（KV Cache 状态、预填充解码构成、服务端吞吐派生），任务组对比输出推荐理由与中断任务的 `[警告] 执行异常：服务进程重启，该压测任务已中断，可一键复跑`；后端已重启加载。
- **对比结论阈值可在设置页调整**：`settings_service.py` 新增 `compare_diff_pct`（默认 5.0，范围 0.5–100）、`compare_success_pp`（默认 0.5，0.1–100）、`compare_hit_pp`（默认 1.0，0.1–100）三个小数设置项与 `FLOAT_RULES` 校验（保留 2 位小数，非数值/越界 400 `INVALID_SETTINGS`）；`report.py` 的 `_COMPARE_FOCUS` 改为引用阈值键，新增 `DEFAULT_COMPARE_THRESHOLDS` 与 `normalize_compare_thresholds`（非法值回退默认），`build_comparison_verdict`/`build_comparison` 接受 `thresholds` 并在 `verdict.thresholds` 回显；`routes.py` 新增 `_compare_thresholds(st)` 从设置读取，`/api/stress/compare` 与 `compare.csv`（新增 `判定阈值 · …` 行）即时生效；`Settings.js` 在「压测与图片上限」区新增三个阈值输入，`Reports.js` 的「关键差异与归因」口径说明显示当前阈值。pytest 新增阈值覆盖/回退单测与设置读写校验（越界、非数值 400、合法值回读），对比 CSV/接口断言 `thresholds` 与 `判定阈值` 行（13 项全过）；冒烟新增 1 项静态 + 1 项设置页默认值断言并让对比弹窗断言阈值口径（203 项全过）；真实平台验证：默认 5/0.5/1，`compare_diff_pct=0.1` 返回 400 带范围提示，改 20/2/3 后真实对比 `verdict.thresholds` 与 CSV `判定阈值 · 相对差异 ≥ 20.0%…` 同步，改 100/100/100 后真实对比从 6 条关键差异降为 0 条且结论改为「存在配置差异，但关键指标接近」，恢复 5/0.5/1；真实浏览器 CDP 复核 9 项全通过（设置页显示默认值、改成 30 保存生效并提示、真实对比弹窗显示「相对差异 ≥ 30%」、改回 5 恢复默认、无溢出与运行时错误）；后端已重启加载。
- **报告页支持一键与同配置任务对比**：`stressor.py` 新增 `COMPARE_CONFIG_KEYS`、`_same_config_value`（布尔与数字分开比较，避免 `True == 1` 误判）、`pick_compare_peer(task, candidates)` 与 `StressManager.find_compare_peer(task_id)`；`routes.py` 新增 `GET /api/stress/tasks/{task_id}/similar`（任务不存在 404）：排除自身、运行中/排队中、不同目标、不同 kind 与任务组子任务，按配置差异项数升序（0 项即 `exact=true`），同分优先有汇总数据的、再取创建时间更新的（沿用候选按 created_at 倒序的稳定排序），无候选返回 `peer=null` 与 `reason`。`Reports.js` 列表操作列新增「同配置对比」按钮（运行中任务禁用、请求期间显示 loading）：点击先查 `/similar`，有匹配则自动勾选两条并直接打开对比弹窗，精确同配置 toast「已匹配同配置任务：…」，不完全同配置 toast「未找到完全同配置，已选最接近的「…」（差异：…）」，无候选仅提示原因且不改动勾选。pytest 新增 `test_pick_compare_peer_prefers_exact_config_and_recent`（精确优先、差异最少、布尔不误判、排除自身/运行中/异目标/子任务、无候选返回 None）与接口断言（单任务环境 peer=null + reason、404）；冒烟新增 `/similar` 桩、1 项静态与 5 项浏览器断言（201 项全通过：S1 命中 S2、自动打开对比弹窗并提示匹配结果、无控制台错误）；真实平台 CDP 复核 12 项全通过（真实任务 `e609aba0` 任务组精确匹配 `70a22c62` 并打开「关键配置一致」对比弹窗、`16bdb467` 单任务匹配最接近的 `cabd8e09` 并提示差异「输入长度、输出长度」、列表 20 行均有按钮、无横向溢出与运行时错误）；后端已重启加载。
- **异常批量处置与快捷接手修复**：`Incidents.js` 列表新增首列复选框（仅未关闭状态可勾选，表头全选当前页可处置异常）与批量操作栏：勾选后显示「已选 N / M 条可处置异常」，提供「批量接手」（先二次确认，取消零请求）与「批量静默」（三档 15 分钟 / 1 小时 / 4 小时，当前记住的时长高亮）；批量动作逐条调用既有 `POST /api/incidents/{id}/ack|silence`（`owner='本机值班'`、`note` 标明批量、`actor='批量操作'`），每条各自写入事件时间线与审计，失败项单独汇总并保留勾选，成功清空勾选并刷新列表与全量数据；翻页/筛选/刷新后自动剔除不在当前页或已关闭的勾选。顺带修复总览待办「接手」快捷操作只传 `actor` 缺 `owner` 导致真实后端返回 400 `OWNER_REQUIRED` 的问题（现在提交 `owner='本机值班'`、`note='总览待办快捷接手'`、`actor='总览快捷操作'`）。冒烟：`/api/incidents` 列表桩在 `limit=20` 时多返回一条低级别异常 `INC-2`（其余拉取不变），新增 1 项静态 + 11 项浏览器断言（195 项全通过：全选/逐条勾选、批量接手二次确认与取消零请求、两条 ack 均带 owner、静默三档与 60 分钟截止时间、`localStorage['mh.silenceMinutes']` 记住时长）；真实平台 CDP 复核 16 项全通过（在网络层拦截写请求并伪造 200 以防改动真实数据：真实页面快捷接手请求体 `{"owner":"本机值班",...}`、真实 7 条可处置异常全选后批量接手/静默各发 7 条带正确 `owner`/`until` 的请求、取消路径零请求、无横向溢出与运行时错误）。本轮无后端改动，平台无需重启。
- **对比弹窗新增「对比结论 + 关键差异与归因」**：`services/report.py` 新增 `build_comparison_verdict(tasks, config_diffs)` 并挂到 `build_comparison()` 的 `verdict` 字段（`/api/stress/compare` 与 `compare.csv` 共用）：按 `_COMPARE_FOCUS`（成功率/QPS/每卡输出吞吐/TTFT·TPOT·E2E P95/实际命中率，阈值 0.5pp / 5% / 1pp）挑出达到差异阈值的关键指标，再用 `_CONFIG_IMPACT`（如 `stream`→延迟指标、`concurrency`→QPS/吞吐/TTFT/TPOT、`input_tokens`→TTFT/TPOT/E2E、`max_tokens`→TPOT/E2E/吞吐、`hit_rate`→TTFT/命中率、`warmup_count`→成功率/TTFT/命中率）与配置差异对齐：可解释的标 `level=warn`「可能由配置差异解释：<配置项>」，其余标 `info` 归因为时段/负载/环境；流式配置不同时 `comparable=false` 并明确延迟指标不可直接比较；指标都在阈值内时不给关键差异、避免把噪声当结论。`Reports.js` 对比弹窗把原顶部 Callout 换成「对比结论」（headline + notes 列表，按 `bad/warn/info` 着色），并新增「关键差异与归因」表（指标 / 各任务取值 / 归因徽标与说明）；「复制对比结论」文本与对比 CSV（`结论 · ` / `归因 · ` 行）同步带上结论。pytest 新增 3 个归因单测 + 对比接口/CSV 断言（10 项全过）；冒烟新增 1 项静态与 1 项浏览器断言（183 项全过：弹窗渲染结论、归因表与「180」数值）；真实平台复核 10 项全通过（真实任务 `16bdb467`/`16468942`：结论「关键差异与配置不同有关，建议先对齐配置再复测」+ 配置差异 4 项、6 行关键差异均标「与配置差异相关」、复制文本含结论与归因、弹窗无横向溢出、无运行时错误）；后端已重启加载。
- **压测对比结果支持导出 CSV**：新增 `GET /api/stress/compare.csv?ids=a,b`（复用 `routes._csv_export()` 与 `services/report.build_comparison()`，首列「指标」、其后每列一个任务 `#N 名称（短编号）`，包含客户端指标、服务端指标与 `配置差异 · <key>` 行；2–4 个任务校验、不存在 404）；`Reports.js` 对比弹窗底栏在「复制对比结论」旁新增「导出对比 CSV」，按弹窗内任务顺序带 `ids` 调 `api.download()` 并 toast 落地文件名。pytest 在任务组对比用例后追加 CSV 断言（BOM、表头、成功率(%)/服务端生成吞吐、单任务 400）；冒烟新增 `/api/stress/compare.csv` 桩、1 项静态与 2 项浏览器断言（181 项全通过：请求带 `ids=S1%2CS2`、toast 含 `stress-compare`）；真实平台复核 9 项全通过（真实任务 `16bdb467`/`16468942`：接口 200 `text/csv` 附件 `stress-compare-20261222-171115.csv`、36 行、含成功率/服务端生成吞吐、前端请求带两个真实编号并提示落地文件名、零溢出、无运行时错误）；后端已重启加载。
- **通知中心对已静默异常标注并沉底**：`shell.js` 的 `deriveNotifications` 读取异常 `silenced_until`，未过期时给通知加 `silenced`/`silencedLabel`（`已静默至 MM-DD HH:MM`），说明前缀标注并在派生结果里把静默项排到最后；`store.setNotifications` 的排序改为「静默项永远在后，其余按时间倒序」再截断 50 条；通知模板标题后渲染 `.notif-silence` 徽标，`styles.css` 新增 `.notif-item.silenced`（降低不透明度）与 `.notif-silence`（警告色描边胶囊）。冒烟新增 1 项静态与 1 项浏览器断言（178 项全通过：静默后打开通知中心，最后一条为 `.notif-item.silenced` 且带「已静默至」徽标）；真实平台复核 6 项全通过（真实数据无静默异常：通知列表 10 条、无静默标注、无溢出与运行时错误）。
- **异常抽屉补充「触发时采样」**：`services/monitor.py` 抽出 `sample_point()`（历史曲线与事件触发现场共用口径），`get_event` 附带 `trigger_sample`（先取事件 `started_at` 之前最近一条目标采样，没有再取之后最近一条，均无则 `null`）；`Incidents.js` 的来源事件快照卡片新增「触发时采样：健康分 N（状态）· 健康检查失败 · 健康检查 Nms · KV xx% · 排队/运行 · TTFT · 吞吐（采样于 …）」，缺失项自动省略，无采样不显示该行。冒烟事件桩补 `trigger_sample`，新增 1 项静态与 1 项浏览器断言（176 项全通过，含「健康分 62（亚健康）· KV 82.0% · 排队 3 / 运行 2」）；pytest 断言详情接口必带 `trigger_sample` 键；真实平台复核 7 项全通过（真实异常「目标离线」显示「触发时采样：健康分 0（离线）· 健康检查失败 · 健康检查 2043ms（采样于 2026-12-20 09:38:37）」，零溢出、无运行时错误）。后端已重启加载。
- **待办显示静默截止并可一键取消静默**：`Dashboard.js` 的异常待办在 `silenced_until` 仍晚于当前时间时，标题行追加徽标「已静默至 HH:MM」，操作区把「静默」换成「取消静默」；取消复用 `POST /api/incidents/{id}/silence` 但把 `until` 传为 1 分钟前（不新增接口），备注「取消静默」，成功后 toast「已取消静默，提醒恢复」并刷新总览。冒烟夹具改为有状态（`incidentSilencedUntil`，静默接口按请求体 `until` 写入、列表/详情回填 `silenced_until`），新增 4 项浏览器断言（静默后出现标注与「取消静默」、取消提交过去时间戳、取消 toast、标注消失；175 项全通过）。真实平台复核 6 项全通过（真实数据当前无静默中异常，只覆盖非静默路径：6 条待办为「接手/静默/进入处置」且无标注，无溢出与运行时错误）；静默中状态的展示与取消在冒烟的真实 Chromium 渲染中验证。
- **静默时长三档 + 记住上次选择**：`store.js` 新增 `silenceMinutes`（localStorage `mh.silenceMinutes`，只允许 15/60/240，损坏值回落 60）与 `setSilenceMinutes()`；`Dashboard.js` 的「静默」入口展开后不再只有一个确认，而是「15 分钟 / 1 小时 / 4 小时 / 取消」，上次使用的时长用主按钮高亮，确认后把时长写回 store 再提交 `POST /api/incidents/{id}/silence`（`until` 按所选分钟计算，`note` 带中文时长）。冒烟改用 CDP `postData` 校验 `until≈+60 分钟`、三档按钮存在与默认高亮、取消零请求、选过 4 小时后 `localStorage.mh.silenceMinutes=240` 且下次默认高亮 4 小时（171 项全通过）；真实平台复核 9 项全通过（真实异常三档时长与可访问名称、默认高亮 1 小时、取消后恢复且零写请求、无溢出与运行时错误），真实异常状态未被修改。
- **总览待办快捷处置（接手 / 静默 1 小时）**：`Dashboard.js` 的待办里，异常类条目在「进入处置」旁新增「接手」与「静默 1 小时」：接手直接 `POST /api/incidents/{id}/ack`（`actor=总览快捷操作`）；静默先就地展开「静默 1 小时？确认 / 取消」，确认后 `POST /api/incidents/{id}/silence`（`until` 为当前时间 +60 分钟的本地 naive ISO，`note=总览快捷静默 1 小时`），成功后 toast 并静默刷新总览；失败 toast 原因。两个按钮都带 `aria-label`，操作期间按异常编号禁用防重复提交。冒烟新增 1 项静态断言与 7 项浏览器断言（170 项全通过：入口存在、取消不发请求、确认发 `/silence`、接手发 `/ack`、两条 toast），真实平台复核 8 项全通过（真实异常「SLO 连续 3 次未达标」：入口与可访问名称正常、二次确认可取消、取消后零写请求、行高与页面无溢出、无运行时错误）；真实数据未被修改。
- **全站 CSV 导出统一口径**：新增 `GET /api/dials.csv`（`target_id`/`time_slot`/`status`/`keyword`，最多 5000 条，列出记录编号/目标/模型/时间标签/状态/触发来源/并发/成功率/TTFT·TPOT·E2E P95/每卡生成吞吐/创建时间）与 `GET /api/stress/tasks.csv`（`kind`/`status`/`target_id`/`keyword`，列出任务编号/名称/类型/目标/模型/状态/并发/总请求/成功/成功率/QPS/三项 P95/开始与结束时间），与 `GET /api/monitor/events.csv` 共用 `routes._csv_export()`：UTF-8 BOM、`text/csv`、`Content-Disposition` 带 `<前缀>-<时间戳>.csv`，`None` 一律输出空串。前端：拨测「历史与趋势」页与「报告与对比」页各加「导出 CSV」按钮，均带上当前筛选（历史页 `status`/`time_slot`/`target_id`/`keyword`，报告页名称检索等），导出后 toast 提示落地文件名。压测对比另有 `GET /api/stress/compare.csv?ids=a,b`（2–4 个任务，数量不对 400 `INVALID_COMPARE`、任务不存在 404）：首列「指标」，其后按传入顺序每个任务一列（表头 `#N 名称（短编号）`），行内容为 `build_comparison()` 的客户端指标 + 服务端指标 + `配置差异 · <key>` 行 + `诊断要点 1..3` 行（`report.compare_diagnostic_points(task, 3)`：`error_message` 标记 `[警告] 执行异常：…` 排最前，其次按 critical/warning/info 顺序补诊断，`[严重]`/`[警告]` 加前缀，无逐任务诊断的任务组用 `recommendation.reasons/suggestions` 兜底，兼容旧字符串诊断）+ `判定阈值 · …` 行 + 末尾 `结论 · <headline>` 与 `归因 · <note>` 行，附件名 `stress-compare-<时间戳>.csv`。`GET /api/stress/compare` 与 `compare.csv` 共用 `services/report.build_comparison`，返回体带 `verdict`：`comparable`（流式配置不同即 `false`）、`headline`、`notes[{level,text}]`、`highlights[{key,label,unit,direction,values,best_index,worst_index,diff_pct,text,attributable,level,note}]`；关键指标为成功率/QPS/每卡输出吞吐/TTFT·TPOT·E2E P95/实际命中率，阈值分别为 0.5pp、5%、5%、5%、5%、5%、1pp，`attributable` 按 `_CONFIG_IMPACT` 把配置差异与受影响指标对齐（如 `input_tokens`→TTFT/TPOT/E2E、`concurrency`→QPS/吞吐/TTFT/TPOT），命中则 `level=warn` 并标注「可能由配置差异解释：<配置项>」，否则 `level=info` 归因为时段/负载/环境。报告页「同配置对比」另有 `GET /api/stress/tasks/{task_id}/similar`：在同目标、同类型、非运行中、非任务组子任务的候选里按 `COMPARE_CONFIG_KEYS`（与对比的 config_keys 一致）差异项数挑最接近的任务，同分优先有汇总数据、再取创建时间更新的，返回 `{task_id, peer:{id,name,status,target_name,model_name,created_at,finished_at}|null, config_diffs, exact, reason?}`。
- **事件时间线级别筛选与 CSV 导出**：`GET /api/monitor/events` 增加 `severity` 筛选，新增 `GET /api/monitor/events.csv`（UTF-8 BOM、`text/csv`、附件名 `monitor-events-<时间戳>.csv`、最多 5000 行，复用同一组筛选参数）；`Monitor.js` 筛选栏增加「全部级别 / 严重 / 警告」下拉（地址栏 `eseverity`）与「导出 CSV」按钮，导出走 `api.download()` 并 toast 提示落地文件名。冒烟桩新增 `__csv` 文本响应支持与 `/api/monitor/events.csv` 桩，新增 1 项静态断言与 5 项浏览器断言（156 项全通过，含 `severity=critical` 请求参数、`已导出 … .csv` 提示），pytest 扩展类型/级别筛选与 CSV 用例（BOM、表头、附件名、按筛选裁剪）；真实平台复核 10 项全通过（真实 2 条 critical 事件、warning 空态、导出返回 `text/csv` 并提示 `monitor-events-20261222-155130.csv`、零横向溢出、无运行时错误）。
- **异常处置抽屉内嵌来源事件现场快照**：`Incidents.js` 打开详情后按 `source_event_id` 调 `GET /api/monitor/events/{id}` 取一次来源事件（同一异常只取一次），在抽屉顶部渲染「来源事件现场」卡片：标题/严重级别/进行中或已恢复、来源目标与开始时间、未恢复时按开始时间实时计算「已持续」，并用 `utils.eventDetailText()` 把结构化 detail 翻成「连续失败 1」「KV 使用率 82.0%」这类可读字段，卡片内可一键回到监测时间线；事件已被清理时降级为「仅保留编号」提示，不影响其他处置内容。顺带修掉一处冒烟抖动：`Targets.js` 的 `loadDetail` 会用 `GET /api/targets/{id}` 的返回值覆盖抽屉里的目标对象，而冒烟桩缺少该路由、回落成 `{items:[]}`，导致「目标深链还原详情抽屉」偶发（时序快慢）变成占位标题——桩已补上完整目标，`Targets.js` 深链还原同时改为「列表变化即补开 + 600ms 兜底重试」，慢速加载也不再打不开。冒烟 151 项全通过（含抽屉内 `KV 使用率 82.0%` 现场数据断言），真实平台复核 11 项全通过（开放异常 `50f4df64…` ← 事件「目标离线」：显示「尚未恢复 · 已持续 53 小时 52 分」「现场数据：连续失败 1」，可跳回监测时间线并高亮；关闭异常标注「已恢复」；零横向溢出、无运行时错误）。
- **监测事件时间线筛选/翻页 + 历史事件兜底**：`/api/monitor/events` 新增 `kind` 筛选，新增 `GET /api/monitor/events/{event_id}`（不存在 404）；`Monitor.js` 事件时间线增加「类型 / 状态」两个下拉与「上一页 / 下一页」，筛选与页码写回地址栏（`ekind`/`estatus`/`epage`），改筛选自动回第一页、改页只刷新时间线；深链/通知指向的事件不在当前页时按编号单独取出，以高亮卡片展示（带来源目标与时间、可直达处置单），不再只提示「找不到」；超出页码时给出「当前页没有事件」说明并保留返回上一页的按钮。顺带加固 `Targets.js` 深链还原：列表加载后一次没找到目标时 600ms 内重试一次，消除偶发打不开详情抽屉。冒烟新增 3 项静态断言与 7 项浏览器断言（149 项全通过），真实平台复核 16 项全通过（真实离线事件：类型筛选写回 `ekind=offline` 且只剩该条、无匹配类型空态、`epage=2` 超页说明与返回、跨目标深链事件单独展示且带来源目标、零横向溢出、无运行时错误）；pytest 新增 `test_monitor_events_kind_filter_pagination_and_detail`（类型筛选、分页 offset、单条查询与 404）。
- **总览待办与未恢复事件接入深链 + 事件依据人话化**：总览「当前最需要处理的事项」里的未恢复事件原本只跳到监测首页，现在 `eventHash()` 生成 `#/monitor?target=<目标>&event=<事件>`（事件自带 `target_id`，缺失时回落到卡片级目标）直接定位并高亮该条；`openEvents` 补齐卡片级 `target_id` 兜底；「未恢复的异常事件」表整行可点（`table-click`）并新增「定位」按钮列，键盘也能触发。同时新增 `utils.eventDetailText()`：监测事件的 `detail` 是结构化对象（`consecutive_failures`/`score`/`kv_cache_usage_perc`/`threshold` 等），原来在待办与通知里会显示原始 JSON，现在翻成「连续失败 1 · 健康分 0」这类人话（`Dashboard` 待办依据与 `shell.deriveNotifications` 通知说明共用）。冒烟新增 2 项静态断言与 5 项浏览器断言（140 项全通过，含待办定位、表行定位、高亮还原），真实平台复核 14 项全通过（真实「目标离线」事件：待办依据显示「连续失败 1」、待办与表行都直达 `target=c78e45…&event=b32bc1e6…`、通知说明为「连续失败 1」、总览与页面零横向溢出、无运行时错误）。
- **监测事件 ↔ 异常处置互跳**：监测事件落库时已写入 `incident_id`（`monitor_events` v4 字段），本轮把它接到界面上——`Monitor.js` 的事件行在有处置单时出现「在异常处置查看」，点击进入 `#/incidents?id=<异常编号>`（复用既有抽屉深链），高亮条头部同样提供该按钮；事件不在最近 50 条（已被清理或属于其他目标）时，提示旁给出「查看该目标的异常」退化为 `#/incidents?target_id=<目标>`。反向在 `Incidents.js` 详情抽屉新增「来源事件」行（读 `source_event_id`）与「在监测时间线查看」按钮，回到 `#/monitor?target=<目标>&event=<事件>` 并重新高亮该条，形成「发现 → 处置 → 复看现场」闭环。后端无需改动（关联字段与回填逻辑已有 `tests/test_incidents.py` 覆盖）。冒烟新增 2 项静态断言与 6 项浏览器断言（133 项全通过，含事件→处置单、抽屉标题、处置单→事件时间线、缺失事件的退化出口），真实平台复核 13 项全通过（真实「目标离线」事件 → 处置单 `50f4df64…` → 跳回事件时间线、事件条目无横向溢出、无运行时错误）。

## 模块解耦重构（2026-12-23）

- **定位与命名**：拨测 = 连通性/首 Token/缓存命中（总览 `#/history`、任务 `#/dial-management`、告警 `#/dial-alerts`、设置 `#/dial-settings`）；压测 = 容量/吞吐/横向对比（总览 `#/reports`、任务 `#/stress`、对比 `#/stress-compare`、设置 `#/stress-settings`）；监测 = 健康分/采样/事件闭环（总览 `#/monitor`、告警 `#/monitor-alerts`、设置 `#/monitor-settings`）。
- **告警功能**：拨测 SLO 告警（`services/slo_watch.py`）与监测事件告警均落入 `/api/incidents?source=dial|monitor`；独立告警页复用 `Incidents.js` 并传 `lockedSource`，锁定来源、标题与写回路由，不再提供来源切换。
- **对比分析**：压测对比独立成页，支持勾选 2–4 个任务、同配置匹配、结论归因、关键差异/配置差异/指标并列、复制结论与导出 CSV；压测总览保留快捷对比弹窗入口。
- **设置边界**：模块专属设置由 `ModuleSettings.vue` 承载（拨测默认值/SLO/保留；压测上限/任务组/对比阈值/模板/报告保留；监测采样/活跃时段/阈值/保留/目标）；`Settings.vue` 只保留平台共性配置（工作时间、通用限制、告警通知、备份恢复、数据清理、操作留痕、系统信息）。`PUT /api/settings` 支持局部字段提交，`default_slo` 局部提交与现有值合并。
- **路由同步防护**：各视图 `syncHash` 仅在当前地址仍属于本视图时 `replaceState`，且页面卸载后异步回调不再写地址栏，避免跨页异步竞态回退旧路由。

## 0.3.0 稳定性、安全与前端收敛（2026-12-25）

- **自动清理与保留策略**：`MaintenanceService.auto_cleanup()` 在启动时执行一次并在 lifespan 内每日循环执行（串行锁 `_maintenance_lock`，清理前自动备份）。监测样本按 `raw_retention_days`、汇总按 `rollup_retention_days` 清理，已关闭监测事件保留 90 天，`audit_logs` 保留 180 天，`incident_events`/`target_changes` 保留 90 天，过期拨测/压测/计划运行/对话保留 180 天；报告文件按 `report_retention_days`（上限为清理天数）清理；仅删除超过 30 天且未被拨测/压测/计划/对话/策略引用的孤儿图片；备份按前缀保留最近 N 份（daily/startup 各 7，manual/export 各 10，pre-clean/pre-restore/pre-migrate 各 5），不触碰 `app.db`。`POST /api/system/cleanup` 默认 scopes 含 `monitor`，返回结构向后兼容。
- **恢复安全**：恢复失败或并发恢复返回 `RESTORE_BUSY` / `RESTORE_IN_PROGRESS`；恢复前检测运行中的压测/拨测任务；解压路径校验改用 `Path.is_relative_to()`；恢复与清理互斥。
- **调度与压测收尾**：到期计划并发派发（同一计划仍不并发），调度异常记录日志不再静默吞掉；压测单任务与任务组统一跟踪，`shutdown()` 取消/等待全部任务并在关库前确保中断状态与收尾结果落库（单任务中断态为 `interrupted`）。
- **上传与证书**：图片上传按 `max_image_size_mb` 限制（超限 413 `IMAGE_TOO_LARGE`），备份恢复上传上限 500MB（413 `BACKUP_TOO_LARGE`）；目标 `ca_cert_path` 加载失败返回 400 `INVALID_CA_CERT`，不再静默关闭 TLS 校验；日志脱敏覆盖 `authentication`、`X-Auth*`、`Proxy-Authorization`。
- **查询与实时通道**：`GET /api/dials/trend` 的 `range` 仅允许 `1h|24h|7d|all`，非法返回 400 `INVALID_RANGE`，取最新 N 条并按时间升序返回；`GET /api/stress/tasks/{id}/report` 优先复用已生成报告文件且不再因 GET 回写任务路径字段；WebSocket 广播并发发送并对单客户端设置 2 秒超时，超时/异常连接移除；`GET /api/targets/{id}/changes` 回显钳制后的 `limit`/`offset`。
- **参数校验**：拨测与体验对话的数值参数非法值返回结构化 400（`INVALID_MAX_TOKENS`/`INVALID_TEMPERATURE`/`INVALID_CONCURRENCY`/`INVALID_BLOCK_SIZE`/`INVALID_WARMUP`/`INVALID_INPUT_TOKENS`/`INVALID_HIT_RATE`），0 不再被当作未提供；体验对话先校验图片再创建会话；图片扩展名与内容不一致时拒绝上传。
- **前端架构与口径**：壳/UI 组件已迁移为 SFC + TS（保留 `ui.js`/`components.js`/`components-result.js`/`shell.js` 导出兼容壳），移除 `compat.ts` 与 Vue 运行时编译 alias；时间显示/写入统一本地 naive 口径（`utils.ts` 的 `localIso`/`localDateTime`/`fmtLocalTime`）；新增 `composables.ts`（请求序号、防抖清理）并清理视图定时器与请求竞态；运营页/监测/拨测策略显式错误态；可点击元素补键盘可达；`styles.css` 清理已确认无引用的旧规则。
- **产品文档**：`docs/product/*` 已同步为 Vite + TypeScript + Vue SFC + Naive UI + ECharts 按需现状与 P0-8/P0-9 未实施标注。

## 0.4.0 运行模式（演示 / 生产）

- **模式与数据作用域**：`AppConfig` 新增 `mode`/`base_data_dir`；模式文件为 `<base_data_dir>/mode.json`（缺失或损坏回落生产模式）。生产模式使用基础数据目录；演示模式使用 `<base_data_dir>/demo/`，数据库/备份/报告/图片/证书与生产隔离；启动时按模式文件自动进入对应作用域，演示库为空时自动写入预置演示数据。
- **切换与重置**：`ModeService` 串行执行切换/重置；先检查 `running_blockers()` 与 `_db_running_blockers()`（压测/拨测/监测/计划），有运行中任务返回 409 `MODE_BUSY`；随后停止监测与调度、关闭并按新模式路径重连数据库（`Database.reconnect`）、执行顺序迁移、按需写入演示数据、刷新监测配置并重启调度/监测。重置演示数据仅清理演示作用域业务文件（`app.db*`、`backups`/`reports`/`images`/`certs`，保留日志目录）后重建；`Database.transaction()` 支持同任务嵌套复用外层事务。
- **演示数据**（`services/demo_data.py`）：3 个演示目标（vLLM/SGLang/Ollama，均指向本地地址并标注演示用途）、2 个拨测策略、2 个暂停的拨测计划与运行记录、41 条拨测记录（24h/7d 趋势、失败/部分成功样本）、3 个压测任务（含汇总/时间序列/服务端指标/诊断/推荐及自包含报告）、3 天监测样本（15 分钟粒度，覆盖健康/亚健康/离线与阈值事件）、7 条异常（open/acknowledged/resolved，覆盖监测与拨测 SLO 两个来源及事件流）、2 个体验会话、审计与目标变更、运营周报 HTML。演示设置配置 3 个监测目标但 `monitor_auto_start=false`，计划均为暂停状态，离线环境不会主动发起真实请求。
- **异常来源字段**：异常序列化统一附带 `source`（`kind="slo"` → `dial`，其余 → `monitor`），修复首页/告警页按来源区分拨测与监测异常；`/api/incidents?source=` 过滤语义不变。
- **前端**：系统设置首屏新增“运行模式”分区（当前模式、两模式说明、演示数据目录、切换/重置演示数据，二次确认后刷新页面）；顶部栏与侧栏底部在演示模式下显示“演示模式”标识（点击前往系统设置）；首页监测统计把“正在监测”和“有历史采样”统一计入覆盖目标并区分文案；监测卡片在未运行但有采样时显示“未监测”而非“未采样”。

## 0.5.0 压测策略 / 拨测策略库与配置布局

- **压测策略（原任务模板）**：接口路径保持 `/api/templates*` 兼容；`POST /api/templates` 仅新建（内置策略名与自定义策略名均不可重复，同名返回 409 `TEMPLATE_EXISTS`），支持新增多个自定义策略；新增 `PUT /api/templates/{id}` 修改自定义策略（支持名称/说明/类型/配置，内置策略返回 400 `INVALID_TEMPLATE`，不存在返回 404，改名冲突返回 409 `TEMPLATE_EXISTS`）；`DELETE` 行为不变。压测设置页移除模板管理，统一在压测任务页“压测策略库”直接新增/编辑/复制/套用/删除。
- **拨测策略**：策略库置顶，可直接「新增拨测策略」并编辑完整参数（请求模式、缓存场景与命中率、输入/输出、block、预热、温度、并发、ignore_eos），也保留从当前配置保存为策略；编辑弹窗同时更新名称、说明与参数并调用 `PUT /api/strategies/{id}`。
- **布局**：拨测与压测页面不再使用 400px 粘性窄左栏；顺序调整为策略库（顶部全宽）→ 配置卡片（全宽、响应式三列分组，窄屏折叠）→ 结果/实时曲线（配置下方全宽）；所有表单控件与业务口径不变。

## 0.12.3 工作台对齐三模块实际页签与统计口径

- **模块卡片**：标题改为「拨测管理 / 压测管理 / 监测管理」，描述按当前实现重写（策略中心化、档位自动分流容量评估、五维健康分与事件时间线）；快捷入口补齐各模块实际页签：拨测（策略/测试/计划/记录/告警/数据分析/运营报告）、压测（策略/执行压测/记录/数据分析/运营报告）、监测（告警/数据分析/运营报告），设置类页签仍只在模块内页签出现；拨测图标改为双向箭头以区分监测波形图标。
- **今日运营待办统计**：第五个统计块由「最近运营报告」改为「压测异常」（失败/熔断/中断任务总数与最近一条），与待办列表中的压测异常条目一致；`待处置告警` 改为按 `open / acknowledged / in_progress` 三种状态分别请求（`limit=200`）后合并计数，提示拆分为「监测 X · 拨测 Y」；`失败拨测` 使用失败接口的 `total` 并直达 `#/dial-records?status=failed`；`运行中` 改用 `/api/running` 汇总压测运行任务 + 拨测计划运行中 + 监测运行目标数，并按其状态跳转到对应页签。
- **KPI 与引导**：压测任务 KPI 增加异常数与告警态；模型目标副标题明确为「最近拨测异常」；首次使用三步引导按「登记模型服务 → 配置策略并拨测 → 开启监测或发起压测」更新说明。
- **验证**：浏览器冒烟新增工作台卡片/待办统计断言（共 179 项），全检通过。

## 0.12.2 模块页取消重复标题

- 顶部模块子页签已展示当前页名称，模块页的 `PageHead` 不再在页签下方重复展示同名大标题：外壳为模块路由的 `<main>` 增加 `.has-module-tabs`，样式将该页头 `h1` 视觉隐藏（仅对读屏器与自动化保留唯一 `h1`），说明文字与右侧操作按钮仍保留并改为垂直居中紧凑布局。
- 非模块页面（工作台、模型目标、模型体验、时间日历、系统设置、兼容告警中心）不受影响，仍显示页头标题。
- 浏览器冒烟新增「模块页签下不再重复显示同名标题」断言（共 178 项）。

## 0.12.1 模块子页签冗余按键与内容收敛

- **页头导航去重**：模块页签已在页面顶部固定展示，移除各页 PageHead 中重复的跨页签导航按钮——压测策略/执行压测（前往执行压测、压测策略→、数据分析、压测设置）、压测总览（压测策略、发起压测、查看全部记录→）、压测数据分析（发起压测、对比阈值）、拨测策略/拨测测试（前往拨测计划→、拨测策略→）、监测总览（监测告警/监测设置下拉菜单、修改监测配置、去监测设置）、模块设置（前往总览/告警页签）；刷新改为页头显式按钮（原来藏在「更多」菜单里的刷新 + 跨页签入口一并简化为单一刷新）。
- **动作/状态去重**：执行压测页头移除与运行卡片重复的「任务运行中/自动刷新/紧急停止」（保留吸顶运行卡片内的紧急停止）；拨测/压测执行页移除重复摘要（拨测「执行摘要」「当前选用摘要」、压测「启动摘要」）与重复策略参数徽标，仅保留策略名 + 摘要 + 补充项（忽略 EOS/图片）；拨测策略行不再同时出现「已选用」徽标与禁用「已选用」按钮，压测策略卡已选用时主按钮改为「去执行」；拨测筛选去掉与可清空输入框重复的「清空」按钮及与自动查询重复的「查询」按钮；拨测记录去掉可折叠整张表的「收起/展开明细」；拨测策略与拨测计划空状态去掉与右上角主按钮重复的按钮。
- **内容去重**：拨测运营报告移除模型版本对比（统一在拨测数据分析页展示，`all` 兼容范围仍保留）；压测运营报告移除与压测总览/压测记录重复的「压测任务摘要」表（保留 KPI 与容量摘要）；运营周报/月报导出按钮统一放在运营报告页头；告警列表去掉与 KPI 重复的「共 N / M 条」标题计数；压测数据分析页移除三步骤引导条。
- **验证**：浏览器冒烟新增 5 项去重断言（执行压测页清理、拨测策略页已选用/清空按钮、拨测测试页重复摘要与导航、压测总览页头、监测总览页头），全检通过。

## 0.12.0 模块化导航与模块内页签

- **左侧导航**：收敛为三个业务模块入口——拨测管理、压测管理、监测管理（另有工作台/模型目标/模型体验、时间日历、系统设置）；原独立「运营报告」侧栏入口移除。
- **模块内横向子页签**：由外壳 `AppShell.vue` 统一渲染（`.module-tabs-bar > .module-tabs`，窄屏横向滚动），每个模块页签固定且顺序一致：
  - 拨测管理：拨测总览（`#/history`）、拨测策略（`#/dial-strategies`）、拨测测试（`#/dial-test`）、拨测计划（`#/dial-plans`）、拨测记录（`#/dial-records`）、拨测告警（`#/dial-alerts`）、数据分析（`#/dial-analysis`）、运营报告（`#/dial-operations`）、拨测设置（`#/dial-settings`）。
  - 压测管理：压测总览（`#/reports`）、压测策略（`#/stress-strategies`）、执行压测（`#/stress-run`）、压测记录（`#/stress-records`）、数据分析（`#/stress-analysis`）、运营报告（`#/stress-operations`）、压测设置（`#/stress-settings`）。
  - 监测管理：监测总览（`#/monitor`）、监测告警（`#/monitor-alerts`）、数据分析（`#/monitor-analysis`）、运营报告（`#/monitor-operations`）、监测设置（`#/monitor-settings`）。
- **页面拆分与分区**：`History.vue` 以 `section=overview|records` 拆出拨测总览/拨测记录；`Reports.vue` 以 `section=overview|records` 拆出压测总览/压测记录；`Dial.vue` 以 `section=strategies|test` 拆出拨测策略/拨测测试；`Stress.vue` 以 `section=strategies|run` 拆出压测策略/执行压测。策略页只维护策略库（点「选用」直接带 `?strategy=` 跳到对应执行页，并用 `localStorage` 记住上次选择），执行页只保留执行区与结果区。
- **运营报告分模块**：`Operations.vue` 新增 `scope`（`dial|stress|monitor|all`），按模块只展示各自 KPI/趋势/明细（拨测：SLA/异常趋势/SLA 与容量/版本对比；压测：任务摘要/容量摘要；监测：运营概览/可用性/异常趋势）；各模块页签调用同一接口源但前端按范围隔离（`source=dial` 与 `source!=dial`）；模型版本对比抽成 `VersionCompareTable.vue` 复用。
- **数据分析页**：新增 `DialAnalysis.vue`（`#/dial-analysis`，`/api/dials/trend?range=24h|7d|all` 的 KPI、成功率/TTFT 双轴趋势、按目标聚合表与模型版本对比）与 `MonitorAnalysis.vue`（`#/monitor-analysis`，`/api/monitor/overview` 与 `/api/monitor/events` 的健康分柱图、五维对比表、事件分布）；压测对比升级为压测数据分析（`#/stress-analysis`，`StressCompare.vue`）。
- **旧路由兼容**（`shell/route.ts`）：`dial`→`dial-test`；`dial-management?tab=plans`→`dial-plans`、`?tab=calendar`→`calendar`、`?tab=strategies`→`dial-strategies`；`dial-overview`→`history`；`history?open=...`→`dial-records`（保留查询参数）；`stress`→`stress-run`；`stress-overview`→`reports`；`reports?open=...`→`stress-records`；`reports?compare=ids`→`stress-analysis?ids=`；`stress-compare`→`stress-analysis`；`monitor-overview`→`monitor`；`operations`→`dial-operations`。命令面板、运行中任务条、通知与各页内入口同步指向新路由。
- **清理**：删除已无引用的 `DialManagement.vue`；`style.css` 新增模块页签样式。

## 0.11.0 策略中心化整改与监测总览布局优化

- **压测/拨测策略中心化**：压测任务页与拨测任务页本页不再直接配置策略参数，只保留「选择模型目标 → 选择/选用策略 → 启动」的执行区；所有参数统一在策略库点击「新增 / 编辑」弹窗中维护。
- **压测策略编辑弹窗补全**：压测策略弹窗现包含此前仅在本页可改的全部配置项——档位、运行规模（按时长/请求数、重复次数、冷却、失败策略）、请求模式、QPS 上限、斜坡升温、请求超时、预热、Block、temperature、忽略 EOS、图片库与图片模式、数据集与取行模式、自动熔断（窗口/成功率/错误占比/连续连接失败）；保存后写入模板 `config`，选用时自动应用到执行区。压测结果「按此配置新建」改为「另存为策略」，打开预填该任务配置的新增策略弹窗。
- **拨测策略编辑弹窗补全**：拨测策略弹窗现包含请求模式、输入/输出长度、temperature、并发、输出控制、缓存命中率场景（含滑块与预设）、Block、预热、多选附带图片（支持在弹窗内上传与移除）；本页移除直接的参数表单与「保存当前配置为策略 / 保存为策略」入口，拨测执行只从所选策略构建参数，并在执行区展示目标上下文校验与执行摘要。
- **监测总览布局**：按「先判断整体健康，再看单目标决策，最后看趋势与事件」重排——顶部将原监测配置摘要卡替换为紧凑概览条（运行状态徽标、采样参数一行说明、监测目标/健康/需关注/学习中/未恢复事件/最近采样统计）；目标卡片移除折叠的五维明细（选中目标后统一在下方展示）并标注「当前查看」；选中目标的「当前状态与评分依据」合并健康分 KPI、五维评分表与阈值对比表；原左右分栏改为全宽「趋势分析」（共享时间范围控制，健康分趋势 + 服务端指标全览）与全宽「异常事件时间线」。

## 0.10.0 服务端指标趋势图、指标释义与健康阈值

- **服务端指标全览改为默认展开**（监测总览页）：快照网格补充问号释义（`MetricHelp`，文案集中在 `utils.metricHelp.server*`）；移除重复的「KV Cache 与排队趋势」独立卡片，所有能趋势化的关键指标统一在全览内按组展示（压力与延迟 / 请求构成与缓存 / HTTP 与进程运行）。`block_size` 为静态配置，保留快照值并在问号中说明不做趋势图。
- **历史口径扩展**：`monitor.history` 原始与分钟聚合点新增扁平趋势字段：`num_requests_running/waiting`、`kv_cache_usage_perc`、`ttft_avg_s/ttft_p95_s`、`itl_avg_s/itl_p95_s`、`e2e_latency_avg_s/e2e_p95_s`、`tpot_avg_s`、`prompt_tokens_avg`、`generation_tokens_avg`、`iteration_tokens_avg`、`prefix_cache_hit_rate_pct`、`request_success_total`、`preemptions_total`、`external_cache_hits_total`、`mm_cache_hits_total`、`http_requests_total`、`http_duration_avg_s`、`process_rss_bytes`、`open_fds`、`engine_sleep_state`、`cache_block_size`。P95 取自 `/metrics` 直方图（`derived.server.histograms.*.p95`）；缺失为 `null`，不冒充 0。
- **分钟聚合**：`monitor/minutes` SQL 使用 SQLite `json_extract` 聚合上述字段；超过 24 小时或 `downsample=minute` 时先取原始样本分钟聚合，再合并 `monitor_rollups` 中保留期更长的历史分钟桶；返回点补齐 `ts`/`score`，健康分曲线在长范围也可正常绘制。`_maybe_rollup` 同步写入全部趋势字段。
- **健康阈值设置**（监测设置 → 健康阈值）：新增 `default_slo` 字段 `running_max`（默认 0 不启用）、`ttft_avg_max_ms`（默认 3000）、`itl_avg_max_ms`（默认 0 不启用）、`e2e_avg_max_ms`（默认 15000）、`prefix_cache_hit_min_pct`（默认 0 不启用）；0 表示不启用，支持 `PUT /api/settings` 局部合并。原有 KV Cache 上限（0–1）与排队上限保留。
- **阈值展示与告警**：`GET /api/monitor/thresholds/{target_id}` 的 KV Cache/排队阈值沿用目标 `effective_slo`（目标级 SLO 覆盖全局默认值），新增健康阈值（`running_max`、`ttft_avg_max_ms`、`itl_avg_max_ms`、`e2e_avg_max_ms`、`prefix_cache_hit_min_pct`）因目标表单未暴露，始终以监测设置中的全局值为准，修改后现有目标立即生效；按启用项返回行并标注 `direction`（`max`/`min`）与 `state`。新增指标在趋势图中以红色虚线标出阈值，快照与阈值对比表显示当前状态。监测采样超过阈值（命中率低于下限）会生成 `threshold_running/threshold_ttft/threshold_itl/threshold_e2e/threshold_cache` 事件，回落自动关闭；监测事件类型筛选新增对应选项。

## 0.9.0 压测统一配置模型（取消单任务 / 参数矩阵模式切换）

- **统一配置**：压测任务页与压测策略编辑弹窗移除「单任务 / 任务组」模式切换；并发、输入长度、输出长度、理论命中率均改为「档位」输入（逗号分隔多值）。全部档位为单值且重复次数为 1 时按单任务调用 `POST /api/stress/tasks`（保留完整单任务诊断与报告）；任一档位为多值或重复次数 > 1 时自动展开预览（`POST /api/stress/groups/preview`）并调用 `POST /api/stress/groups`，保留参数矩阵推荐并发与档位对比报告。
- **按请求数运行兼容矩阵**：`expand_matrix` 支持 `limit_mode=requests` 与 `total_requests`，矩阵每档分别按请求数上限运行（估算时长按每档 `total_requests × 假设耗时 / 并发` 计算，返回 `limit_mode` 与 `total_requests`）。`preview_group` / `start_group` 同时接受顶层或 `matrix` 内的 `limit_mode`/`total_requests`；启动前逐档校验最大上下文（`CONTEXT_LENGTH_EXCEEDED`）。
- **复跑保真**：压测任务复跑（`POST /api/stress/tasks/{id}/rerun`）对参数矩阵任务直接沿用原任务的完整配置（保留按请求数、QPS、ramp-up、超时、图片库、数据集、熔断等参数），不再只挑部分字段。
- **策略库兼容**：新保存的自定义策略统一存储为档位配置（`config.matrix` + 公共请求参数，`kind` 按展开档位数派生为 `single`/`group` 以兼容接口校验）；旧的自定义/内置策略（单任务标量或任务组矩阵两种旧结构）自动归一化加载与套用，无需迁移数据。策略卡片仅保留「内置/自定义」标记，摘要展示并发/输入/输出/命中率/规模档位。
- **结果文案**：压测任务页内参数矩阵结果统一称「参数矩阵 / 档位」（停止参数矩阵压测、档位进度、参数矩阵报告）；接口字段 `kind` 与历史任务记录保持兼容，压测总览/对比页对历史任务仍按记录类型筛选与展示。

## 0.8.0 模型目标表格导入导出（Excel / CSV + 示例模板）

- **表格导出**：`POST /api/targets/export` 扩展 `format`（默认 `json` 保持兼容）：`xlsx` 返回 Excel 工作簿（`.xlsx`，首行加粗表头、冻结首行、列宽已设），`csv` 返回带 UTF-8 BOM 的 CSV；均支持 `include_api_key` 明文/脱敏切换。表格列覆盖目标全部可配置字段：基础信息、接入类型、超时、服务端指标、TLS/CA、自定义请求头（`Key: Value`，多项分号分隔；含分号时用 JSON 对象）、多模态、GPU/显存/TP/量化/上下文，以及 7 个 SLO 字段（成功率下限、TTFT/TPOT/E2E P95、KV Cache 上限、队列上限、连续失败阈值）。
- **示例模板**：`GET /api/targets/import/template?format=xlsx|csv|json`（默认 `json` 兼容旧接口）；表格模板含一行可直接修改的示例目标（Excel 渲染为 26 列、冻结首行）。
- **表格导入**：`POST /api/targets/import/preview` 在原有 JSON 格式基础上，额外接受 `{file_name, content_base64}`（≤5MB，最多 500 行）：支持 `.xlsx` 与 `.csv`（UTF-8/GB18030 自动识别；旧版 `.xls` 明确提示另存），解析后复用现有预览/提交链路（跳过/覆盖、单事务原子写入、逐行校验）。表头支持中文列名或英文字段名（如 `name` / `base_url` / `slo.success_rate_min`），缺少必填列、重复列、非法数字/布尔值/请求头会给出具体行号或列名；表格预览响应附带规范化后的 `payload`，提交时直接用于 `/api/targets/import/commit`。
- **纯标准库实现**：`backend/app/services/target_table.py` 使用 `csv` / `zipfile` / `xml.etree` 读写 xlsx，不新增后端运行时依赖；前端模型目标页新增「导入」弹窗（支持 `.xlsx/.csv/.json`，含 Excel/CSV 模板下载链接与列填写说明）、导出弹窗支持 Excel/CSV/JSON 格式切换；页头「更多」提供导出表格（Excel/CSV）、导出 JSON（备份）、下载导入模板。

## 0.7.1 压测/拨测任务页头按钮边框统一

- 压测任务页头「对比分析」「压测设置」与拨测任务页头「拨测告警」「拨测设置」由 `quaternary`（无边框幽灵按钮）改为默认带边框按钮，与模型目标/拨测总览/压测总览/监测总览页头一致，避免看起来像纯文本链接；压测策略库「刷新」同步改为带边框按钮（与拨测策略库一致）。无接口与数据变更。

## 0.7.0 UICraft 前端评审整改（响应式、页头操作、指标口径与按需加载）

- **页头操作收口**：新增共享 `MoreActions`（图标溢出菜单，`aria-label="更多操作"`）。模型目标可见「导入 JSON + 新增目标」+ 更多（导出 JSON/下载模板）；拨测总览可见「导出 CSV + 发起拨测」+ 更多（刷新/拨测告警/拨测设置）；压测总览可见「导出 CSV + 对比分析」+ 更多（刷新/压测设置）；监测总览可见单一主状态按钮 + 更多（监测告警/监测设置）。
- **窄屏与触控**：`.section-head .n-button-group` 限宽并支持组内横向滚动，修复拨测总览 375px 下被叠加序列按钮组撑到 583px 的横向溢出；≤720px 时 `.n-button`/`.n-button--tiny-type` 最小高度 44px、图标按钮与溢出菜单 44×44、步进器 40px、分段控件 40px、帮助图标 28px；说明区行内链接增加上下内边距扩大命中区。
- **设置页**：运行模式改为分段控件（生产模式/演示模式，带 `aria-pressed`，切换中状态提示）；「重置演示数据」改为次级 danger 文字按钮，首屏仅「保存系统设置」保留主色实心按钮；模块设置说明更新为“压测策略在压测任务页策略库”，移除“任务模板”残留文案（同步清理 `app.js` 页面描述）。
- **运营报告**：顶部快照口径改名「目标在线率」，监测概览口径改名「采样可用率」；监测概览异常改为「近 N 天新增异常」（按 `opsSummary.days` 显示），消除同页同名指标不同值。
- **主题与动效**：新增 `--chart-1-soft`/`--chart-1-faint`/`--chart-tooltip-*`/`--brand-logo-bg` token；`chartTheme()` 与 `withChartDefaults()` 全部改读 token（含 tooltip 与历史/监测图表填充），`prefers-reduced-motion: reduce` 时关闭 ECharts 动画；清理侧栏/品牌标/画布遗留的装饰性渐变与字面色值，浅/深色侧栏统一走 `--sidebar-1` 令牌。
- **按需加载**：`ChartBox` 改为 `defineAsyncComponent`，各视图在 `app.js` 改为路由级 `defineAsyncComponent`；工作台等无图表页面不再预加载 ECharts chunk，首屏入口只包含外壳与共享运行时。
- **无接口与 schema 变更**：后端行为、数据目录与 API 契约保持 0.6.0 一致。

## 0.6.0 UI/UX 评审整改（信息层级、状态语义与可访问性）

- **状态与徽章**：新增 `--teal`/`--teal-bg`/`--teal-line` 语义 token，修复浅色主题 `.badge-teal` 误用紫色底的问题；拨测页时段徽章改用 `slotBadgeClass`，与历史页/日历统一（工作时段=绿、非工作时段=靛蓝、节假日=青绿）；压测页移除与顶栏重复的时段/空闲徽章，实时通道降级改为中性文案「自动刷新（2 秒）」并保留 title 说明。
- **工作台**：今日运营待办统计块改为 5 列栅格（≤1180 三列、≤720 两列、≤480 单列），1440 下不再出现 4+1 落单；待办按严重度排序（critical 告警 → 一般告警 → 监测异常/关注 → 失败拨测 → 压测异常）并只展示前 6 条，条目增加语义色左边条、明确动作文案（去处理/查看详情/查看记录/查看任务）；内容区桌面最大宽度收紧为 1440px。
- **压测总览**：行内操作收敛为「详情 / 同配置对比 / 更多」，导出 HTML/CSV、复跑、删除进入「更多」下拉（删除标红）；表格在 1440 下不再横向滚动，创建时间不再换行。
- **拨测任务**：移除页签下方的独立「开始拨测」工具条与配置区重复主按钮，仅保留配置区底部主 CTA，并在按钮上方展示时段徽章与说明；移除「参数预设（保守/推荐/激进）」与对应脚本，保留策略库套用为唯一预设入口；桌面策略表操作列不换行，1360px 以下保持卡片布局。
- **监测总览**：页头合并为「监测告警 / 监测设置」次级按钮 + 单一主状态按钮（未运行时「开始监测」、运行时「停止监测」）；运行状态与活跃时段移到页头下方 meta 行；`.section-head` 内的分段控件允许收缩，修复 375px 视口横向溢出。
- **可访问性与字号**：通用弹窗卡片补 `role="dialog"`、`aria-modal="true"`、`aria-label`；`SectionHead` 输出 `h2`，修复标题层级；全局字号下限提升至 12px（原 10/10.5/11/11.5px 全部上调）；步进器按钮扩大为 28×28，图标按钮 32×32（移动 36×36），帮助图标 18×18，tiny 按钮最小高度 26px；Naive 下拉选择补齐 `:focus-within` 焦点环。
- **设置与顶栏**：设置页分区目录在 ≤1240px 改为可换行 chips（不再横向滚动/裁切）；顶栏工作时段倒计时改为短文案（`N 天后/小时后/分钟后`），完整文案放入 `title` 与 `aria-label`。
- **样式收口**：去除重复的 `.table-wrap` 与 `.badge` 定义、清理已废弃的 `.embedded-toolbar`；视图专属样式（压测总览操作列、拨测操作列/运行提示、监测页 meta 行）放进各自 `<style scoped>`，全局仅保留可访问性与窄屏收口规则。
