# PRD · 整改期 1（mhsystem）

> 本文档是 8 个专业角色并行审计后，经 12 轮交叉纠错收敛的**可归档执行依据**。
> 面向：实现者（AI）。所有者白话版已合并到本文末尾「执行结果」，原可视化页 `REMEDIATION-PLAN.html` 于 2026-12-22 归档删除，避免同一计划两处维护。
> 状态：**已执行完成**（R-01、R-03a 等全部落地并有回归测试），保留作为整改决策与验证口径的历史依据。
> 基线提交：`043c30b` ｜ 体检：4 项全过 / 95 秒 ｜ 测试：126 后端 + 76 前端
> **路径说明（2026-12-25 补注）**：本文为整改期 1 的历史记录，文中 `frontend/dist/js/**`、`styles.css`、`Reports.js:337`、`Settings.js:355/627` 等是当时零构建产物路径；现行前端已迁移为 Vite + TypeScript + Vue SFC + Naive UI（源码 `frontend/src`，视图 `frontend/src/js/views/Reports.vue`、`Settings.vue` 等，构建产物 `frontend/dist` 入库），且开发期已允许 npm 依赖（路线 2）。正文保留历史原文，不作逐行改路径。

---

## 0. 边界（不可越界）

| 约束 | 说明 |
|---|---|
| **零 schema 变更** | 期 1 不得修改 `db/migrations.py` 的 `MIGRATIONS`，不得新增表或列。R-02 已从"迁移 v5"收敛为纯逻辑改动 |
| **零前端改动** | 不改 `frontend/dist/js/**`、`index.html`、`styles.css`。R-04a 通过后端 `build_comparison` 的 `label` 影响前端对比视图（`Reports.js:337` 原样渲染） |
| 不新增依赖 | 整改期 1 当时的约束：离线可用、零构建（**2026-12-25 起已按路线 2 放开**：开发期允许 Node + Vite + TypeScript + Vue SFC + Naive UI + ECharts，运行期仍离线零外链） |
| 不动 `data/` | 真实运行数据 |
| 一次一提交 | 每项改动独立 commit，可精准回滚 |

---

## 1. 整改清单（执行顺序即提交顺序）

### R-01 离线时只开 offline 事件，不再同开 status

**现象**：一次离线产生 2 条互不关联异常（"目标离线" + "健康状态异常：离线"）。

**根因**：`services/monitor.py:662` 的条件 `if status in (STATUS_ABNORMAL, STATUS_OFFLINE):` 与 `:640` 的 `if status == STATUS_OFFLINE:` 重叠。离线时两处都命中。

**改动**：`services/monitor.py:662` 改为
```python
if status == STATUS_ABNORMAL:
```
`:640-660` 的离线分支与恢复分支（`close_event("offline")` + 建 `recover` 事件）保持不动。

**证据**：`monitor_events` 中 `b32bc1e6...`(offline) 与 `5d759c6c...`(status) 同 target、`started_at` 均 `2026-12-20T09:38:37`、各自关联一条 open incident、`occurrence_count` 均 1。

**验收（红→绿）**：
- 红：旧代码上断言 `kinds == {"offline"}` → 失败（实际 `{"offline","status"}`）
- 绿：改后同断言通过；且该 target 的 incidents 总数 == 1
- 人工：停掉一个模型，刷新监测页，只看到 1 条"目标离线"

**工期** 0.5 人日 ｜ **风险** 低（单行）

---

### R-03a 消除控制面同步阻塞

**现象**：压测期间点"导出备份"，TTFT 被推高。实测 300MB 导出耗时 0.6s，同期 `/api/health` 延迟 0.582s。

**根因**（3 处，均属**一致性遗漏**，非架构缺陷——全仓已有 7 处正确使用 `to_thread`）：
1. `services/maintenance.py:69 export_archive` 的 zipfile 写盘在事件循环内同步执行
2. `services/maintenance.py:239 disk_usage` 是同步 `def`，内部 `usage()` 被调用 **5 次**（images/reports/backups/logs + total 全目录再走一遍）
3. `api/routes.py:55` 的 `dir_usage_bytes` 与 `disk_usage` **重复遍历同一 `data_dir`**

**改动**：
1. `maintenance.py:69-105` 抽出 `_build_zip()` 同步函数，`export_archive` 内 `await asyncio.to_thread(_build_zip, ...)`；`TemporaryDirectory` 生命周期移入同步函数
2. `maintenance.py:239` 改 `async def`，内部 `await asyncio.to_thread(self._disk_usage_sync)`
3. `api/routes.py:56`、`:87` 两处调用点加 `await`
4. **删除 `routes.py:55` 的 `dir_usage_bytes` 调用**，改用 `disk_usage()["total_bytes"]` 填 `data_usage_bytes`

**关键约束（不得违反）**：
- **`data_usage_bytes` 键名不变** → 前端 `Settings.js:355/627` 零改动
- **`total_bytes` 算法不得改**。实测 `total_bytes = 108,805,448`，四个子目录之和 `= 91,307,336`，差额 `17,498,112` **精确等于 `app.db`**（占 16.1%）。改成子项求和会漏算，而这是所有者判断"要不要清理"的唯一依据 —— **少算比多算危险**

**验收（确定性断言，禁止耗时阈值）**：
- 遍历计数：`/api/system/info` 单请求，`data_dir` 根 rglob 改前 **2 次** → 改后 **1 次**；全局改前 **6 次** → 改后 **5 次**（两个数字都要断言）
- `dir_usage_bytes` 被调用次数 == 0（monkeypatch 计数）
- 等价性：`data_usage_bytes == disk_usage()["total_bytes"]`（恒等，**不硬编码 782479**）
- 让出证明：`create_task(marker())` → `await export_archive()` → **下一次 await 之前**同步读 flag 必须为 True

**实现陷阱（必须写进测试注释）**：
- `Path.rglob` 是全局 patch，`TestClient` **启动期也走**，计数器必须在 `with TestClient(...)` **之后清零**
- 让出证明的读点若在 export 后加了 `sleep(0)` 再读，两种实现都会 True，断言失效

**工期** 0.5-1.5 人日 ｜ **风险** 低

---

### R-01b 异常时间回填修正 + 补录时校验可达性

**现象**：异常记录的时间是"回填时刻"，不是"真实发生时刻"。DB 实证：`monitor_events.started_at = 09:38:37`，`incidents.first_seen_at = 16:25:06`，**偏差 6 小时 47 分**。

**根因**（代码级定位）：
1. `services/incidents.py:97-106` 的 `create()` 构造 repo 入参时**根本不传 `first_seen_at`** → `repositories/incidents.py:64` 走 `data.get("first_seen_at") or ts` 兜底成 `now_iso()`
2. 事件真实时间只被塞进 `evidence_json.started_at`（`build_evidence`，`incidents.py:298`），**从不参与 `first_seen_at`**
3. `backfill_open_monitor_events`（`incidents.py:240-257`）只判 `event.status == "open"`，**不检查目标当前是否可达**，直接建 critical 异常

**改动**：
1. `incidents.py:112-120` 补传 `first_seen_at` / `last_seen_at`，取 `evidence["started_at"]`
2. `incidents.py:240-257` 回填前查询目标当前可达性：
   - 可达 → 不建 critical incident，把 event 置 `closed` + `detail.backfilled_recovered=true`，`incident_events` 记 `monitor_recovered_backfill`
   - 不可达 → 正常建，但 severity 按**当前真实状态**而非历史事件继承

**为什么必须排在 R-02 之前**：R-02 会给"重开"写测试，若建立在这份错误时间基准上，测试预期值本身不可信。

**验收（红→绿）**：
- 红：旧代码断言 `incidents.first_seen_at == monitor_events.started_at` → 失败（差 6h47m）
- 绿：改后恒等通过
- 反向：`after <= before`（只许往早改，不许往晚改）

**工期** 1 人日 ｜ **风险** 中（改历史数据语义）

---

### R-02 处置后不复活：重开同一条而非新建

**现象**：人工点"已解决"后，下一轮采样立刻重开，且**每次新建一条记录**。

**根因**：
- `incidents.set_status()`（`incidents.py:368-419`）只写 `incidents` + `incident_events` + audit，**零处调用 monitor**
- 下轮 `monitor.py:592` 的 `open_event()`（`repositories/monitor.py:230`，查 `status='open'`）查不到 → `create_event` 造**新 event_id** → `incidents.py:210 find_active()` 返回 None（旧工单已 resolved）→ 新建工单

**设计决策（重要）**：不引入"抑制期"。理由：**如果目标真的还在坏，异常本来就该重新出现——这是诚实，不是 bug。真正的 bug 是"每次出现都新建一条"。** 所以修**去重**，不修**静默**。这样零 schema。

**改动（三步）**：
1. `incidents.py:395-398` 关闭分支**不动 `monitor_events.status`**，只在 `detail_json` 写 `{"user_resolved_at": now, "resolved_by": actor}`（`update_event` 已支持 `detail`）。副作用是好的：下轮 `open_event()` 仍查得到这条 open 事件，**不再 create_event，顺带治掉每 15s 一条的事件刷屏**
2. `repositories/incidents.py` 新增 `find_recently_closed(target_id, kind, within_sec)`，用**已有列** `resolved_at` 做窗口判断
3. `incidents.py:210` 先查 `find_recently_closed`，命中则**重开同一条**（`incidents.py:32` 的 `TRANSITIONS` 已允许 `resolved → open`），不新建

**不新增 `reopen_count` 列**：`incident_events` 中 `from_status ∈ CLOSE_STATUSES AND to_status='open'` 的 COUNT 即得（`action` 枚举无 `reopen`）。

**产品语义裁决（防止界面自相矛盾）**：
- `occurrence_count` **唯一定义 = 累计发生次数**：创建=1、合并+1、**重开+1**
- "重开次数"是**派生量**，不是存储字段
- **界面只显示 `occurrence_count` 一个数字**，附小字"其中关闭后再次发生 N 次"。**不并列两个数字**，否则用户必问"到底发生几次"
- 注意 `merge()` 与 `set_status()` 双计风险，重开路径必须让 `occurrence_count` +1

**验收（红→绿，4 条）**：
- 红：旧代码上 `resolved` 后再采样 3 轮 → 原 `occurrence_count` 涨到 3、`monitor_events` 仍 open、**另新增一条 open 异常** → 断言"无新 open 异常"失败
- 绿 1：resolved 后 3 轮采样 → 原 id 仍 resolved、无新 open、对应 `monitor_events` 仍 open 但 `detail.user_resolved_at` 已写入
- 绿 2：窗口内同档位命中 → 重开**同一条**（id 相等），`occurrence_count` +1，`incident_events` 能 COUNT 出重开次数
- 绿 3：`monitor_events.detail.user_resolved_at` 已写入

**工期** 3-4 人日 ｜ **风险** 中（碰采样主链路）

---

### R-04a 分位加来源标注 + 样本不足第三态

**现象**：同一目标同一时刻，拨测/压测/监测三处 P95 不同，用户不知道信哪个。

**根因**：三条链路各算一套，`report.py` 渲染时 P95 列**裸拼 ` ms`、零标注**。

**改动（7 处，三个通道各改各测）**：

| 通道 | 位置 | 改什么 |
|---|---|---|
| HTML | `report.py:78-79` | 主报告元信息 P50/P95/P99 加来源 |
| HTML | `report.py:242-243` | 对比块 p95 两列加来源 |
| CSV | `report.py:360` 区块标题 | 加来源后缀（**无条件输出**） |
| CSV | `report.py:401` 区块标题 | 加来源后缀（**仅 `kind=="group"` 时输出**） |
| JSON | `report.py:462/465` | `build_comparison` 的 `label`（前端零改动） |
| 措辞 | `report.py:237` / `:304` | 样本充足性措辞统一 |

**关键约束**：
- **CSV 两处标题都必须写**。`360`（时间序列）所有任务都输出，`401`（任务组子任务对比）仅 group 输出 → 只改 401 则**单任务 CSV 完全无标注**
- **只改 `writerow` 内容，绝不动 `report.py:434` 的 BOM**（`return "\ufeff" + ...`）
- **`report.py:402` 的 `样本` 列不动**（补状态会改列数/列语义，破坏"表头列数不变"的核心优势）。HTML 报告已有样本信息，CSV 不必同密度 → **此项取消，不列入任何期**
- 来源**四态**：`client` / `server_histogram` / `derived` / `missing`，共享一张 `SOURCE_LABELS` 常量表；三处渲染各自引用但**不抽公共渲染函数**（三者输出格式差异大，强抽会造 `if format==` 分支，反增漏改风险）
- 样本二态（充足/不足）与来源四态**不合并**（可能"样本充足但来源是客户端估算"）
- 复用已有 `sample_sufficient`，**禁止新造阈值**

**验收标准（注意：不是"三个数字变一致"）**：
口径不同，三个数永远不相等，拿"一致"当验收则永远无法通过。正确判据：
- 每处 P95 旁出现来源标签 + 样本量
- 跨来源并列时出警告
- 样本不足时显示"不可与其它来源并列对比"

**覆盖空洞（必须知情）**：`tests/test_stress_api.py:219-225` 对 compare 只断言 `status_code==200` + `len(metrics)>0`，对 CSV 只断言 `"任务组子任务对比" in content`。**`build_comparison` 在 tests/ 里零直接引用** → R-04a 全部改动无回归保护，改错也全绿。必须按红→绿纪律先造红灯。

**测试陷阱**：CSV 断言必须用 `decode("utf-8-sig")`，用 `utf-8` 会因 BOM 首字符匹配失败 → 随机红。

**工期** 1 人日 ｜ **风险** 低

---

### R-10 备份残留清理

**现象**：`data/backups/` 已 **87MB**，是主库（17MB）的 5.1 倍。

**根因**：
- `backup.py:64-65` 只 prune `daily-` 与 `startup-` 两个前缀；`pre-migrate-*`、`pre-clean-*`、`pre-restore-*`、`manual-*`、`export-*.zip` **永不清理**
- `prune_backups(keep=7)` 语义是"保留 7 个**文件**"而非 7 **天** → 今天重启 6 次就留 6 份各约 14MB

**实测残留**：`pre-migrate-v2`(3.7MB) + `pre-migrate-v3`(13.5MB) + `export-*.zip`(42KB) ≈ **17.2MB 永久占用**；`startup-*` 已有 6 份（3.8~15.2MB）。

**改动**：`backup.py:32-38` 的 `prune_backups` 调用点补齐前缀；`pre-migrate-*` 保留最近 **2 份**即可（迁移失败回滚只需最近一份）；`startup-*` 改按天保留而非按个数。

**为什么必须与 R-03a 同期**：R-03a 把 `data_usage_bytes` 改为取 `disk_usage()["total_bytes"]`，前端 `Settings.js:355/627` 显示的就是这个数。**R-03a 让这个数字变显眼，R-10 让它变真实** —— 不同期做，用户会看到"数据占用 87MB"却不知其中 70MB 是无人清理的备份垃圾。

**验收**：
- `data/backups/` 清理后总大小显著下降（当前 87MB → 预期 < 30MB）
- `pre-migrate-*` 数量 ≤ 2
- `daily-`/`startup-` 仍按预期保留

**工期** 0.5 人日 ｜ **风险** 低（纯清理，零 schema）

---

### R-11 startup 备份频率节流

**现象**：`data/backups/` 中 `startup-*` 共 7 份、66.4MB、占备份总量 **76.6%**。其中 `startup-20261220-162506.db`（13.6MB）与 `startup-20261220-162525.db`（13.7MB）**相隔仅 19 秒**。

**根因**：`backup.py:53-54` 每次进程启动无条件写一份全库快照，无任何频率判断。19 秒内重启两次 → 两份几乎相同的 13.6MB 文件。

**与 R-10 的关系**：R-10 是"该删的没删"（`pre-migrate-*`、`export-*.zip` 永不清理），R-11 是"不该存的存了"（重启抖动重复拍快照）。两者互补，但**改动点不同**：R-10 改 prune 调用点，R-11 改写入前判断。

**改动**：`startup_backup()` 写入前检查 `backups_dir` 内最近一份 `startup-*` 的 mtime，若距今 < 1 小时则跳过本次快照（`result["startup"]` 置为已存在文件名，保持返回结构不变）。

**禁止**：不得改 `keep=7` 的语义（R-10 已独立处理保留策略）；不得改 `daily-` 逻辑；不得动 `_backup_sync` 的 Online Backup API 调用方式。

**验收**：
- 连续重启两次（间隔 < 1 分钟），`data/backups/` 新增 `startup-*` 数量为 **0**
- 间隔 > 1 小时重启，正常新增 1 份
- `GET /api/system/info` 返回结构不变（避免破坏既有断言）

**工期** 0.5 人日 ｜ **风险** 低（不改 schema、不碰业务逻辑）

---

## 2. 全局纪律

### 2.1 红→绿强制（R-01 / R-01b / R-02 / R-04a 四条）

交付时必须附**两次**输出：旧代码上失败 + 补丁后通过。**缺一半判未完成。**

理由：126 项测试全绿却漏掉 4 个缺陷，说明"绿灯"本身不可信。没有红灯的绿灯只证明测试写错了。

### 2.2 禁止耗时阈值断言

不写"某请求 < X ms"。这类断言会随 `data_dir` 增长、磁盘类型、机器负载随机失败——**一条随机红的测试会摧毁"126 项全绿"这个所有者唯一看得懂的安全信号**。

替代：断言**遍历次数**、**事件循环是否让出**、**字段恒等**等确定事实。

### 2.3 每步三件事

1. 改完跑 `python scripts/check.py`，退出码必须 0
2. 单项提交一次 commit（可精准回滚）
3. 向所有者汇报：改了什么（人话）、怎么自己验证、不满意怎么退

### 2.4 读数纪律（本次总结出的通用规则）

任何写进汇报或验收标准的数字，必须能回答"这个数字覆盖了多大比例的样本、缺失部分怎么处理"。**"没有数据"不等于"有结论"**，两个方向都不行：

| 错误方向 | 实例 | 后果 |
|---|---|---|
| 把缺数据当"故障中" | 按监测事件起点 09:38 算故障 84 分钟 | 高估故障，SLO 预算虚高 |
| 把缺数据当"已恢复" | 按最后失败到首次成功算 36 分钟 | **低估故障一半**，容量评估偏松 |

正确写法：**"确证不可用 ≥47 分钟（下界，09:39–10:26 有 41 条连续 failed 证据），真实时长因监测断档不可精确测定"**。

凡用于 SLO / 容量 / 对比结论的数字，**宁可用下界并标注不确定，不用中间值假装精确**。

---

## 3. 期 1 之外（登记，不做）

| 项 | 理由 |
|---|---|
| 事件循环彻底隔离（200 worker 拆进程） | 8-12 人日，**打破"单进程单 worker"硬约束**，需所有者拍板 |
| 统一观测事实层（MetricEvent） | 3-4 人日，等第 2 期真实数据后再判断 |
| 数据落库瘦身（分层落库） | 场景不存在：现 1 个目标、库 17MB。12 目标跑 180 天会到 13.7GB（success 行 29KB vs failed 行 208B，差 140 倍），届时应做**分层**而非压缩 |
| `auto_vacuum` / `VACUUM` | `freelist_count = 0`，当前零收益；且 `VACUUM` 不能在事务内执行，与迁移机制冲突 |
| `monitor_auto_start` 默认值 + 提示条 | 产品语义，待所有者决策（原可视化页决策 0，已随归档删除） |
| `cleanup()` 定时调度 | 会改变数据行为，待所有者确认 |

---

## 4. 待所有者决策（3 项，均不阻塞期 1）

1. **定位**：性能验证工具（北极星 = 每月可复现容量结论数）vs 运维监控平台（北极星 = 有效监测天数）
2. **chat 页**：物理移除 vs 冻结（主协调建议冻结：删它会让 76 项冒烟测试大面积红）
3. **原《产品迭代路线图》**：已在归档时标注状态（其 P0-2~P0-6 多已实现，照它执行会重复开发），现见 `docs/product/ROADMAP.md`

---

## 5. 参考

- 所有者审核版（白话）：已合并到本文「执行结果」，原可视化页已归档删除
- 功能→文件地图：`docs/MAP.html`
- 回滚手册：`docs/ROLLBACK.md`
- AI 工作协议：`HANDOFF.md`
- 一键体检：`scripts/check.py`

---

## 6. 执行结果（2026-12-22 记录）

| 项 | 结果 | 验证 |
|---|---|---|
| R-01 一次离线只产生一条异常 | 已修复 | `tests/test_monitor_schedule.py::test_monitor_offline_events_and_toggle` |
| R-02 对比视图标签 | 已修复 | `tests/test_stress_api.py` 对比用例 |
| R-03a 控制面同步阻塞 | 已修复（全部改 `asyncio.to_thread`，`/api/system/info` 不再重复遍历） | `tests/test_chat_maintenance.py::test_disk_usage_does_not_block_event_loop`（修复前实测阻塞 229ms） |
| 期 1 边界 | 全部遵守：零 schema 变更、零前端改动、无新增依赖 | `scripts/check.py` 全检通过 |

> 后续整改如需重新立项，请新建 `REMEDIATION-2.md`，不要在本文件继续追加，避免历史与现行口径混在一起。
