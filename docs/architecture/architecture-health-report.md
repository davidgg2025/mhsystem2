# 架构健康度检查报告（architecture-health-report）

- **技能透明**：`architecture-health`（架构健康度校验），输入为本次 `system-modeler` 生成的现状模型与仓库证据
- **检查基线**：commit `748bc0b`（2026-12-22，`master`，`git status --short` 输出为空 = 工作区干净）
- **检查范围**：现状架构模型（`docs/architecture/system-model.*`）对代码/配置/迁移/测试/文档的一致性与可信度
- **检查时间**：2026-12-22
- **路径说明（2026-12-25 补注）**：本报告是 commit `748bc0b` 的时点快照。文中 `frontend/dist/js/**`、`views/*.js`、`styles.css` 等均为迁移前零构建产物路径；现行前端已迁移为 Vite + TypeScript + Vue SFC + Naive UI，源码位于 `frontend/src/js/`（视图 `frontend/src/js/views/*.vue`，令牌见 `frontend/src/styles.css`），`frontend/dist` 为构建产物入库。正文结论仅作历史依据，不代表当前目录仍含这些 JS 文件。

## 1. 结论摘要（信任级别）

| 级别 | 内容 | 依据 |
|---|---|---|
| ✅ 可直接信任 | 容器/分层结构、路由 → 服务 → 仓储 → 表的所有权映射、10 条运行硬约束中的 9 条完整符合、第 10 条基本符合但有 1 处偏差（F6）、模块数据隔离、206 个测试通过、升级演练零丢失 | 逐条代码引用 + 本机运行 `check.py` |
| ⚠️ 有条件信任 | 业务负责人“只读运营报告”的定位（产品约定、无代码强制）；外部 Webhook 接收端行为；运行时性能 | 仅文档/外部系统语义，代码不能证实 |
| ❌ 不可作为现行依据 | `docs/MAP.html`（严重过期）；`docs/CONTRACTS.md` 的历史存档部分；`README.md:160,173` 与 `HANDOFF.md:56` 的局部过期引用 | 与当前文件/代码直接冲突（F1–F4、F8） |

**总体判断**：核心代码与门禁可信、状态健康（`check.py --quick` 4/4 通过、退出码 0；标准快检 5/5 通过、退出码 0，耗时 65.9s，后端全量 206 个测试全部通过，升级演练 v0→v4 数据零丢失）。主要风险集中在**文档/架构产物漂移**（尤其是 `docs/MAP.html`）与两处**文档口径与代码的小冲突**，不影响当前运行，但会误导后续 AI/工程师按文档改动。

## 2. 本次实际运行的验证证据

| 验证 | 命令 | 结果 |
|---|---|---|
| Git 基线 | `git status --short`、`git log --oneline -5` | 工作区干净；HEAD `748bc0b merge: 首页与模块独立总览` |
| 轻量自检 | `python scripts/check.py --quick` | **4/4 通过，退出码 0**（1.2s）：迁移 v4/v4、22 个 JS 语法正确、app factory ok、前后端路由契约通过 |
| 标准快检 | `python scripts/check.py` | **5/5 通过，退出码 0**（65.9s）：含升级演练 `v0→v4 数据零丢失（4 项业务数据 + 12 项结构 + 备份）` 与后端全量测试通过（pytest 收集 206 个测试） |
| 浏览器冒烟 | 未运行 `python scripts/check.py --full` | **未验证**（本次只做架构梳理与健康度检查，未改前端代码；如需全量门禁请补跑） |
| 运行时遥测 | 未采集 | **未验证**（事件循环阻塞/吞吐等性能结论仅基于代码审查与现有回归测试） |

## 3. 模型证据覆盖率（溯源）

- `system-model.evidence.md` 中每个“已确认”节点与关键边都带可解析 `sourceRefs`（文件 + 行号），无“无证据却标为 current”的节点。
- 已确认路径中不含 `inferred` 节点；2 项中置信度内容（业务负责人只读、模块“互不依赖”的字面理解）与 5 项 `unknown` 均在证据索引中单列，没有在图中升级为事实。
- 代表性核对点（均为代码直接证据）：
  - 容器/装配：`backend/app/main.py:102-289`、`backend/app/launch.py:84-105`
  - 本地安全边界：`backend/app/core/security.py:59-82`、`backend/app/api/routes.py:995-1011`
  - 数据层：`backend/app/db/database.py:11-98`、`backend/app/db/migrations.py:407-506`
  - 关键业务链：`backend/app/services/schedule.py:713`、`services/dialer.py:289-291`、`services/slo_watch.py:54,78`、`services/monitor.py:637`（相对路径详见证据索引）
  - 前端映射：`frontend/dist/js/app.js:46-97`、`frontend/dist/js/views/Home.js:1-87`

## 4. 一致性核对：文档/约束 vs 代码

| # | 声明来源 | 核实结果 | 判定 |
|---|---|---|---|
| 1 | `AGENTS.md:14` 仅监听 `127.0.0.1` | `core/config.py:11,67-74` 白名单校验，其他值抛 `StartupError` | ✅ confirmed |
| 2 | `AGENTS.md:15` 单进程单 worker | `launch.py:84-92` 固定 `workers=1, reload=False` | ✅ confirmed |
| 3 | `AGENTS.md:16` Host/端口 + `X-Local-Token`；WS 校验 Origin+token | `core/security.py:59-82`；`api/routes.py:995-1011`（Host、`origin_allowed`、`compare_digest`）；令牌注入 `main.py:107,367`；`api.js:1-7` 自动附带 | ✅ confirmed |
| 4 | `AGENTS.md:17` 本地 naive ISO8601 | `core/timeutil.py:14-22` `datetime.now().replace(microsecond=0)` | ✅ confirmed |
| 5 | `AGENTS.md:18` 默认 `<repo>/data`，可覆盖 | `core/config.py:47-65,76-105` 创建并探测可写 | ✅ confirmed |
| 6 | `AGENTS.md:19` 备份必须走 Online Backup API | `services/backup.py:13-28` 使用 `sqlite3.Connection.backup` 且经 `asyncio.to_thread`；`db/migrations.py:424-506` 迁移前后备份/回滚 | ✅ confirmed |
| 7 | `AGENTS.md:20` 离线可用、本地 vendor | `frontend/dist/index.html:11-13` 仅本地 `/vendor/` 脚本；全仓无外链 CDN（仅输入校验正则含 `http(s)://`） | ✅ confirmed |
| 8 | `AGENTS.md:21` 统一 WebSocket `/api/ws` | `api/routes.py:995+`；`services/ws.py:10-65` | ✅ confirmed |
| 9 | `AGENTS.md:22` schema v4、只追加迁移 | `db/migrations.py:407` `MIGRATIONS=[(1..4)]`；实库 `v4`（check 输出） | ✅ confirmed |
| 10 | `AGENTS.md:23` 同步阻塞必须 `asyncio.to_thread` | 主要路径已覆盖（`backup.py`、`report` 路由、`maintenance.py` 7 处、`routes_ops.py` 2 处等）；但 `services/maintenance.py:190,200` 在 `async def restore_archive` 中直接 `zipfile.ZipFile` / `sqlite3.connect`（临时库小查询） | ⚠️ 基本符合，1 处偏差（F6） |
| 11 | `AGENTS.md:33` `dialer/stressor/planner/monitor/chat` 互不依赖 | 5 个模块之间无状态/数据互读；但 `services/stressor.py:19` 导入 `planner` 纯函数 | ⚠️ 字面冲突（F5），数据隔离成立 |
| 12 | `AGENTS.md:32` 模块独立：拨测/压测/监测互不读取彼此数据 | `main.py:140-164` 三服务仅接收自身仓储 + `TargetRepository`；`schedule` 仅触发 `dialer`；`operations` 只读监测+异常；`version_compare` 只读拨测 | ✅ confirmed |
| 13 | `README.md:70` 工作台只做入口、不混数据 | `views/Home.js` 全文 87 行无 API 调用；`views/Operations.js` 独立运营报告页；`app.js:46-75` 14 个视图 | ✅ confirmed |
| 14 | `AGENTS.md:44` 告警按来源分开 `/api/incidents?source=monitor\|dial` | `api/routes_ops.py:30-51` 接收并透传 `source` | ✅ confirmed |
| 15 | `HANDOFF.md:55-58` 已知架构问题 | 控制面/测量面共用事件循环、三层观测存储不统一、`styles.css` 重复选择器、异常只覆盖监测+SLO 均与代码一致；但 `HANDOFF.md:56` 引用的 `services/observation.py` 不存在（F8） | ⚠️ 主体 confirmed，局部引用过期 |
| 16 | `docs/CONTRACTS.md` 自述历史存档（`:5`）但列 `/api/usage/*`、Onboarding/Telemetry/Dashboard（`:50,53,74`） | 当前代码/前端均不存在这些页面与接口；`/api/system/usage` 返回磁盘占用 | ⚠️ 存档已标明，但易被误引（F3） |
| 17 | `README.md:160` “usage 仓储”；`README.md:173` “角色化 Dashboard” | `repositories/usage.py`、`views/Dashboard.js`、`js/roles.js` 均不存在；`usage_events` 表无代码读写 | ❌ stale（F2/F4） |
| 18 | `docs/MAP.html` 功能地图（`docs/CONTRACTS.md:26` 称 12 功能区 × 5 层、真实行号） | 严重过期（见 F1） | ❌ stale |

## 5. 发现清单

### F1（高｜产物过期）`docs/MAP.html` 与当前架构大幅不符

- **证据**：
  - `git log`：`docs/MAP.html` 最后一次变更在 `b293779`（2026-12-21 初始化基线）；`b293779..HEAD` 期间后端 + 前端 JS 共 49 个文件变化（16680 行新增）。
  - 引用了已删除文件：`views/Dashboard.js`（MAP 行 362）、`js/roles.js`（行 363）；两者在仓库中均不存在（当前工作台为 `views/Home.js`，无角色模块）。
  - 第 10 组“总览仪表盘”仍描述“角色切换 + 跨模块聚合页”，与当前“首页仅工作台入口、拨测/压测/监测各自独立总览”的设计（`README.md:70-72`、`views/Home.js` 无 API）相反。
  - 缺少现行模块：`Operations.js`、`services/operations.py`、`operations_report.py`、`notify.py`、`slo_watch.py`、`version_compare.py`、`audit.py`、`templates.py` 等。
  - 行数漂移（MAP 标注 → 实际）：`views/Incidents.js` 899→1343；`Monitor.js` 1008→1228；`Settings.js` 691→1020；`Reports.js` 865→1061；`Targets.js` 1070→1056；`Chat.js` 679→706；`History.js` 600→672。
- **判定**：`docs/MAP.html` 当前不可作为开发入口地图使用。
- **建议**：将其标注为“历史存档”并更新 `docs/README.md` 的引用；或按本次 `docs/architecture/` 模型重新生成一版（建议以小步提交单独处理，不要与本次分析混在一起）。

### F2（中｜局部文档过期）`README.md` 两处旧引用

- `README.md:160`：目录结构写 `usage 仓储`，仓库中无 `repositories/usage.py`。
- `README.md:173`：写“含 P0 的 Incidents 与角色化 Dashboard”，`views/Dashboard.js` 与角色模块已删除。
- **建议**：改为当前 `usage_events` 已退役的表述，或删除该引用；`js/views` 描述改为当前视图（含工作台 Home、运营报告 Operations 等）。

### F3（中｜历史存档边界需更明确）`docs/CONTRACTS.md` 含已下线能力

- 文件顶部（`:5`）已声明“历史详细口径存档……现行行为以代码、测试与 README 为准”，但 `docs/README.md` 仍把它列为“按需参考”，正文仍含已删除页面（`:53` Onboarding/Telemetry/角色化 Dashboard）与已删除接口（`:74` `/api/usage/events|summary|feedback`）。
- **建议**：保持存档但避免作为行为依据引用；若保留在按需表中，加显著“仅历史参考”标签，或迁入历史目录。

### F4（中低｜遗留表与口径不一致）`usage_events` 无读写但仍有文档声称“使用分析”

- 证据：`backend/app/db/migrations.py:373-384` 创建 `usage_events` 与索引；全仓 grep `usage_events` 仅命中迁移文件；`backend/app/api/routes.py:111-113` 的 `/api/system/usage` 实际返回 `maintenance.disk_usage()`；`README.md:160` 仍写 `usage 仓储`。
- 说明：`AGENTS.md:22` 允许“当前允许的简化不删表”，所以保留空表本身不违背约束，但文档不应再宣称“使用分析/usage 埋点”为现行能力。
- **建议**：在文档中标注该表为退役保留；或后续在遵循“只追加迁移”前提下增加迁移说明，不要删除历史定义。

### F5（低｜文档边界与代码字面冲突）`stressor → planner` 依赖

- 证据：`AGENTS.md:33` 写 `dialer`/`stressor`/`planner`/`monitor`/`chat` 互不依赖；代码 `backend/app/services/stressor.py:19` 导入 `planner.build_group_summary`、`planner.expand_matrix`。
- 影响：仅纯函数复用，不涉及数据互读；但字面约束与代码不符，易在评审中产生歧义。
- **建议**：把边界表述改为“运行期状态与数据互不依赖；允许复用无状态纯函数模块（如 planner/metrics/diagnostics）”，或把纯函数下沉到独立模块（二选一，需产品/架构确认）。

### F6（低｜硬约束字面偏差）`maintenance.restore_archive` 直接同步调用

- 证据：`backend/app/services/maintenance.py:178-222` 的 `async def restore_archive` 中，`:190` `zipfile.ZipFile(zip_path)`、`:200` `source = sqlite3.connect(str(src_db))` 未经过 `asyncio.to_thread`；`AGENTS.md:23` 与 `CONTRACTS.md:40` 要求 `sqlite3.connect` 一律放入线程池，且 `CONTRACTS.md:40` 声称 `maintenance.py` 全部导出/恢复/统计/清理都已覆盖。
- 影响：操作对象是已解压到临时目录的小型数据库（非主库），且恢复前有运行阻塞检查，风险低；但违反字面规则，在慢磁盘上仍可能短暂阻塞事件循环。
- **建议**：将临时库的打开与版本查询封装为同步函数并用 `await asyncio.to_thread(...)` 调用（小改动，需按协议单测/提交）。

### F7（信息｜已知架构问题复核，均属实）

- `styles.css` 重复选择器：实测 886 条规则块、573 个不同选择器、205 个选择器重复、共多出 313 条规则块；`.sidebar` 出现 8 次（`HANDOFF.md:57` 属实）。
- 三层观测存储未统一：`dial_records` 宽表列（`migrations.py:40-94`）、`stress_tasks` JSON 列（`:116-153`）、`monitor_samples/rollups` JSON 列（`:155-186`）（`HANDOFF.md:56` 属实）。
- 异常工单覆盖范围：`open_or_merge` 仅被 `services/incidents.py:243`（监测事件接入）与 `services/slo_watch.py:54`（SLO）调用；`stressor.py`/`schedule.py` 内无 `open_or_merge`/`notify` 调用；熔断状态由托盘轮询 `status=circuit_open`（`tray.py:481`）与前端通知派生（`HANDOFF.md:58` 基本属实）。

### F8（低｜悬空引用）`HANDOFF.md:56` 引用不存在的 `services/observation.py`

- 证据：`backend/app/services/` 下无 `observation.py`；现行跨链路只读聚合在 `services/operations.py`、`services/version_compare.py`。
- **建议**：更正为现行文件，避免 AI 按不存在文件搜索浪费时间。

### F9（信息｜已核实正常的架构/安全不变量）

- 路由规模：`routes.py` 87 HTTP + 1 WS，`routes_ops.py` 21 HTTP（与模型一致）。
- 仓储所有权：12 个仓储类与 17 张业务表映射明确（`main.py:115-126`、各仓储文件）；唯一无主表为 `usage_events`（F4）。
- 启动序列完整：迁移 → 建连 → 装配 → 复位中断任务 → 异常回填 → 监测自动启动 → 计划恢复 → 升级循环（60s）→ 启动备份；关闭逆序（`main.py:110-289`）。
- 测试/门禁：`tests/test_frontend_routes.py:47,98` 静态契约存在且 `--quick` 通过；升级演练通过；206 个测试通过。

## 6. 需要补充的证据 / 未验证项

1. 未运行 `python scripts/check.py --full`（浏览器冒烟），前端真实交互回归本次**未验证**。
2. 未采集运行态遥测（事件循环延迟、WS 连接数、SQLite 锁等待），性能相关结论仅为静态审查。
3. 外部 Webhook 接收端、真实 vLLM 服务的联调行为未验证。
4. 未逐条核验 `docs/product/DESIGN-DECISIONS.md` 与 `docs/CONTRACTS.md` 的全部历史设计意图（仅核验与现行代码冲突的条目）。
5. 未检查 `docs/MAP.html` 之外的历史文档（如 `REMEDIATION-1.md`）的全部内容，其已被 `docs/README.md:46` 标为历史。

## 7. 建议的后续动作（按优先级）

1. （高）处理 `docs/MAP.html`：标记历史或重新生成，并同步 `docs/README.md` 引用（F1）。
2. （中）修正 `README.md:160,173`、`HANDOFF.md:56` 的过期引用；明确 `CONTRACTS.md` 仅作历史存档（F2/F3/F8）。
3. （中低）明确 `usage_events` 退役口径（F4）；统一 `AGENTS.md:33` 边界表述（F5）。
4. （低）将 `maintenance.py:190,200` 纳入 `asyncio.to_thread`（F6），按仓库协议小步提交并跑 `check.py`。
5. （流程）把 `living-architecture-checks.md` 中的 sourceRef 校验与过期引用检查加入日常/CI（可后续再决定是否并入 `scripts/check.py`）。

> 本次仅**新增/登记**架构模型文档，未修改 `docs/MAP.html`、`README.md`、`HANDOFF.md`、`AGENTS.md`、`CONTRACTS.md` 或任何业务代码；因此健康度发现保持“已报告、待处理”状态。
