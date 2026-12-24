# 接口与数据口径契约

> 本文件是当前实现的权威接口契约。修改接口/口径时同步本文件；不记录一次性执行日志或易漂移的行号。历史变更见 git 历史。

## 1. 通用约定

- **本地访问保护**：`Host` 仅允许 `127.0.0.1` / `localhost` 且端口一致；写请求（`POST/PUT/PATCH/DELETE /api/*`）必须带 `X-Local-Token`（后端启动时生成并注入 `index.html`，`js/api.js` 自动附带）；`/api/ws` 额外校验本机同源 `Origin` 与 `?token=`。
- **时间**：持久化与接口统一本地 naive ISO8601（`YYYY-MM-DDTHH:MM:SS`，`core/timeutil.py`）；含 `+08:00`/`Z`/毫秒的输入归一化后入库。
- **错误**：统一 `{"error": {"code", "message", "details"}}`；校验失败 400（设置类 `INVALID_SETTINGS`），资源不存在 404，冲突 409（压测互斥 `STRESS_BUSY`），运行异常 500；不向客户端泄露密钥或堆栈。
- **安全**：`api_key` 只写不读（返回 `has_api_key` / `api_key_masked`）；`extra_headers` 脱敏输出；日志/诊断/审计/通知统一脱敏；`/api/health` 不返回令牌。
- **分页/筛选**：列表接口支持 `limit` / `offset` / `view` / 时间范围 / `target_id` 等；视图状态用 `history.replaceState` 同步到 hash 查询串，不使用 `location.hash` 赋值。
- **配置脏标记（前端）**：仅部分保存类表单有 `dirty` 脏标记；无此标记的表单总是显示保存按钮。

## 2. 健康与系统

| 接口 | 说明 |
|---|---|
| `GET /api/providers` | 接入类型预设目录（`vllm` / `sglang` / `ollama` / `openai` / `deepseek` / `custom`） |
| `GET /api/health` | `app="mhsystem"`、`version`、`instance_id`、`host`、`port`；用于单实例检测与存活检查 |
| `GET /api/system/time` | 服务端本地时间、当前时段、日历/工作时段摘要 |
| `GET /api/system/info` | 版本、数据库 schema、数据目录、运行时长、实例信息 |
| `GET /api/system/usage` | 数据目录与文件占用统计 |
| `GET /api/system/backups` / `POST /api/system/backup` | 备份列表 / 手动创建备份（SQLite Online Backup API） |
| `GET /api/system/export?include_images=` | 导出整包 zip（数据库快照 + 图片 + 清单）；写审计 |
| `POST /api/system/restore`（multipart） | 导入整包恢复；恢复前自动备份、运行中任务阻塞；写审计 |
| `POST /api/system/cleanup`（`days` + `scopes`） | 按保留期/范围清理数据；清理前自动备份；写审计 |
| `GET /api/settings` / `PUT /api/settings` | 平台共性设置；局部提交，`default_slo` 局部提交时与现有值合并而非重置；模块字段各存各的；校验失败 400 `INVALID_SETTINGS` |
| `GET /api/audit` | 操作留痕（写操作异步/容错记录；失败只记日志不阻断业务） |

## 3. 模型目标

- `GET /api/targets` 列表（支持 `view=summary` 轻量视图与 `latest_dial`）；`POST /api/targets`、`GET/PUT/DELETE /api/targets/{id}`；`POST /api/targets/{id}/clone`、`POST /api/targets/{id}/probe`、`POST /api/targets/{id}/test-vision`；`GET /api/targets/{id}/diagnostics`、`GET /api/targets/{id}/baseline`、`GET /api/targets/{id}/changes`。
- **接入类型**：`provider` 取 `auto|vllm|sglang|ollama|openai|deepseek|custom`；存于 `capabilities.provider`（用户选择）与 `capabilities.provider_effective`（探测生效）；引擎差异集中在 `clients/providers.py`。
- **能力探测**：`/health`、`/version`、`/metrics`、`/tokenize`、`/v1/models`、前缀缓存；检测结果写入 `capabilities` 并缓存到目标记录；不支持的能力明确降级。
- **GPU 语义**：`gpu_count_confirmed` 由显式 `gpu_count` 置真；未确认时不要伪装成 1 卡。
- **图片测试**：`POST /api/targets/{id}/test-vision` 使用设置中的多模态模型或目标模型，按接入类型能力决定是否发送 `image_url`；失败要给出可读原因（不支持多模态/模型名缺失/服务端报错）。
- **批量导入导出（仅 JSON）**：`POST /api/targets/export` 返回备份（`include_api_key` 显式选择是否含密钥）；`GET /api/targets/import/template` 返回固定模板（含 `format_version=1`）；`POST /api/targets/import/preview` 与 `POST /api/targets/import/commit`（`conflict_strategy` 跳过/覆盖）；预览必须逐行标注错误，提交在单事务内原子写入。当前不支持 xlsx/csv 表格导入导出。
- 目标日志中敏感字段统一脱敏；错误消息不得包含密钥或原始鉴权头。

## 4. 拨测（单轮 / 并发 / 策略 / 计划）

- `POST /api/dials` 单轮/并发/周期拨测；`GET /api/dials` 支持 `view=summary`、目标/状态/场景/注入错误/并发/时间范围筛选与分页；`GET /api/dials/trend` 趋势；`GET /api/dials.csv` 导出；`GET/DELETE /api/dials/{id}` 详情/删除。
- **输入/输出/并发**：并发 1–50（上限由通用限制）；支持 `stream`、`cache_scenario`（cold/warm/target）、`warmup_requests`、可选图片库多模态、`extra_body` 透传、`ignore_eos` 等；并发结果含 `finish_reasons`、`total_tokens`、`tps`、`limited`/`error_message`。
- **分位数**：nearest-rank（`services/metrics.py`），不插值；样本为空/缺失返回 `null`。
- **TTFT/TPOT/TPS**：`ttft_ms` 为首 token 延迟；`tpot_ms` 仅对多 token 样本计算 `(e2e - ttft)/(completion_tokens - 1)`；`tps` 为输出 token / 生成耗时；不把流式 chunk 数当 token 数。
- **命中率双口径**：理论命中率基于输入 token / `block_size` 口径估算，由 `clients/providers.py` 按引擎/模型/路径判定；实际命中率优先响应口径 `Σcached / Σprompt`，缺失时退 Prometheus 口径并写 `actual_hit_rate_source`；偏差明显时显示一致性提示；缺失指标返回 `null`，不冒充 0。
- **`/metrics` 快照**：拨测前后采集 vLLM 指标（可含全量命名指标），解析失败记录降级说明，不影响单次拨测请求结果。
- **拨测策略**：`/api/strategies*` 保存可复用参数；**策略不含模型目标**（目标在执行/计划绑定）。
- **拨测计划**：`/api/plans*` 支持 `interval|daily|weekly|once`、维护窗口、重试（0–3 次）、优先级、生效时段、多目标关联、`pause` / `resume` / `run-now` / `cancel`（立即/完成当前/到点取消）/ `runs` 历史；同目标最多一个启用计划；重叠/压测期间跳过，错过不补并记录 `missed`；计划执行产生的拨测记录带计划来源。

## 5. 监测与健康分

- `GET /api/monitor/status`：`running`、`started_at`、`configured_targets`、`running_targets`、`interval_sec`、`inference_probe_sec`、`learning_samples`、`active_window`、`auto_start`。
- `PUT /api/monitor/config`：更新采样间隔（≥5s）、推理探活间隔（0=关闭）、学习期样本数、活跃起止、自动启动、监测目标（多选）；写入设置后调用 `monitor.refresh_config()` 即时生效。当前监测总览与监测设置均可触达该接口（双入口，见 ARCHITECTURE）。
- `POST /api/monitor/start`、`POST /api/monitor/stop`、`POST /api/monitor/sample/{target_id}`；`GET /api/monitor/overview`、`GET /api/monitor/history`、`GET /api/monitor/events`、`GET /api/monitor/events.csv`、`GET /api/monitor/events/{event_id}`、`GET /api/monitor/thresholds/{target_id}`。
- **采样与派生**：按间隔采集 `/health` 与 `/metrics`（可选推理探活，按活跃时段）；原始样本写入 `monitor_samples`，历史图读取 1 分钟降采样 `monitor_rollups`；QPS/吞吐由计数器增量派生，非 Prometheus 引擎按 0/未知处理并标注口径。
- **健康分**：五维权重 `可用性 25 / 延迟 25 / 服务端压力 20 / 错误 15 / 吞吐稳定性 15`；可用维度归一化后加权；缺失维度不参与评分并显式标注；空闲样本（`load_state=idle`）不参与性能评分，无法判断负载时标 `unknown`。
- **状态与学习期**：启动后样本数达到学习期阈值前为冷启动，不评分、不生成异常事件；之后按连续异常确认（默认连续 3 次）进入亚健康/异常/离线，恢复后自动收尾；离线只开 1 条异常。
- **事件**：`monitor_events` 记录事件摘要、证据、时间线；阈值判定采用 7 天稳健基线（仅工作时段 + 活跃样本），样本不足标“样本不足”而非误报；事件可导出 CSV。
- **阈值**：全局阈值在设置中，目标级阈值可覆盖；阈值判定结果与来源要可追溯。

## 6. 压测与任务组

- `POST /api/stress/estimate` 预估；`POST/GET /api/stress/tasks`、`GET/DELETE /api/stress/tasks/{id}`；`POST /api/stress/tasks/{id}/cancel`（≤2 秒）；`POST /api/stress/tasks/{id}/rerun`；`GET /api/stress/tasks/{id}/similar`（同配置记录）；`GET /api/stress/tasks/{id}/report?format=html|csv` 与 `GET /api/stress/tasks/{id}/report/info`。
- **任务参数**：并发 1–200、QPS 限速、ramp-up、时长/请求数上限、超时、流式开关、预热剔除、错误注入、图片等；任务状态 `pending/running/ok/limited/failed/stopped/cancelled`（以实际返回/前端映射为准）。
- **实时采集**：每 1 秒桶聚合，经 `/api/ws` 推送进度/指标；`GET /api/running` 返回当前互斥/运行状态。
- **任务组矩阵**：`POST /api/stress/groups/preview` 与 `POST /api/stress/groups`；矩阵维度为并发 × 输入长度 × 输出长度 × 理论命中率；按每组样本阈值（单组 ≥30 请求且 ≥100 总请求或 ≥30s）判有效性，输出最佳并发/安全并发等建议；无效样本给原因。
- **报告**：`GET /api/stress/tasks/{id}/report?format=html|csv` 生成自包含 HTML（内联 CSS/SVG）或 UTF-8 BOM CSV，写入 `data/reports/`；`GET /api/stress/tasks/{id}/report/info` 读已有报告元信息；`GET /api/stress/compare` 2–4 任务对比（结论/归因/配置差异/指标并列），`GET /api/stress/compare.csv`、`GET /api/stress/tasks.csv` 导出。
- **熔断**：按错误率/延迟熔断，进入状态与通知；熔断/任务组失败当前只进通知，不进入 `incidents` 异常闭环。
- **互斥**：压测与任务组共享压测锁，运行中压测阻塞新压测/任务组；冲突返回 409 `STRESS_BUSY`。

## 7. 异常与告警闭环

- `GET /api/incidents`：过滤 `source=monitor|dial`、`status`、`severity`、`target_id`、`deteriorating`、分页/排序；`GET /api/incidents/{id}` 详情含证据、基线、规则建议、目标变更、时间线；`GET /api/incidents/{id}/events` 时间线。
- **状态**：`open / acknowledged / in_progress / resolved / ignored / false_positive`；关闭必须提供 `close_reason`；已关闭不可再静默；关闭时同步关闭同目标同类型开放事件；复发新建事件并带 `previous_incident_id`。
- **动作**：`POST /api/incidents/{id}/ack`（认领）；`POST /api/incidents/{id}/status`（状态流转/处理备注，关闭需 `close_reason`）；`POST /api/incidents/{id}/silence`（静默 `until` + 说明）；`POST /api/incidents/{id}/verify`（关闭后验证：对目标立即采样并写回事件流）；`POST /api/incidents/{id}/notify`（手动补推）；状态变更写入 `incident_events`。批量处置由前端调用单条接口完成。
- **验证**：`verify` 当前走监测 `sample_now(target_id)` 并把采样结果写回异常时间线；不绑定原始拨测记录/原目标，属于已知偏差（见 ARCHITECTURE）。
- **默认 SLO**：`settings.default_slo` 与目标级 `slo` 用 `effective_slo` 合并（目标字段为空则继承默认）；`services/slo_watch.py` 对每次拨测评估连续未达标（默认阈值取 `consecutive_fail_threshold`），达到阈值开 `source=dial, kind=slo` 异常（关闭原因固定“SLO 重新达标”），重新达标自动关闭；缺失指标不参与判定。

## 8. 报告与模型版本对比

- `GET /api/reports?limit=50`：列出 `data/reports/` 下已生成报告（`name/format/size_bytes/modified_at`，按修改时间倒序；扫描走 `asyncio.to_thread`）。前端当前尚未接入归档列表/下载入口。
- `GET /api/reports/operations?days=30&target_id=`：运营概览（SLA、可用性、MTTR、异常趋势、容量、模型版本对比等）；`days` 1–90；缺失数据返回 `null`/空数组并给口径说明。
- `GET /api/reports/operations/export?days=7&format=csv|html&target_id=`：导出周报/月报（`days<=7` 记 weekly、`<=31` 记 monthly），自动归档到 `data/reports/` 并返回下载；`format` 仅支持 `csv|html`。
- `GET /api/reports/model-versions?days=30&target_id=`：按目标与模型版本聚合拨测表现，样本量标注，缺失指标返回 `null`。

## 9. 告警通知（Webhook）

- `GET/PUT /api/notify/channels`：渠道（Webhook URL、启停、密钥脱敏）；`GET/PUT /api/notify/escalation`：升级策略（是否开启、延迟分钟、重复间隔、最大次数等）；`GET /api/notify/deliveries`：投递记录与错误摘要；`POST /api/notify/test`：测试发送（脱敏并记审计）。规则过滤当前固定为 `open` / `ack` / `status` 三类事件。
- 推送事件：`open` / `ack` / `status`；启动回填与静默期不重复推；投递失败记录错误与计数，不阻塞主流程；仅支持 Webhook，不发邮件/短信。
- 升级：按配置对未处理告警延迟升级并记录升级次数；载荷仅含脱敏摘要与深链，不含密钥/完整请求头。

## 10. 日历、模型体验、图片、模板与 WS

- **日历**：`GET /api/calendar` 返回节假日/调休/特殊工作日与工作时段；`POST /api/calendar/day` 设置单日类型；工作时段只读并跳系统设置；计划执行使用本地工作时段 + 日历判断。
- **模型体验**：`/api/chat/sessions*`（列表/详情/重命名/删除）与 `/api/ws`（流式对话/压测实时事件）；`/api/chat/stream` 为兼容流式端点（SSE），浏览器统一走 WS；体验对话不计入拨测/压测统计；多轮上下文由会话消息重建；单图输入按多模态能力处理。
- **图片库**：`GET /api/images`、`POST /api/images`、`GET /api/images/{id}/file`、`DELETE /api/images/{id}`，供多模态拨测与目标图片测试复用；文件存储走 `data/images/`，上传/删除等阻塞操作走 `to_thread`。
- **模板**：`GET /api/templates`、`GET/POST/DELETE /api/templates/{id}` 提供压测/拨测等预设模板；模板不覆盖用户显式参数。
- **WS 统一事件**：`/api/ws` 推送压测进度/结果、模型体验流式输出与后台任务状态；客户端断线 2 秒重连，压测断线期间降级为每 2 秒轮询任务详情；浏览器实时通道不使用 SSE（`/api/chat/stream` 仅兼容保留）。
