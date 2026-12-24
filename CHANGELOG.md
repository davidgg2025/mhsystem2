# 变更日志

只记录**破坏性变更、数据迁移、接口移除与行为变化**；新增功能见 [README.md](README.md)「平台功能」，逐接口口径见 [docs/CONTRACTS.md](docs/CONTRACTS.md)，升级与回滚步骤见 [docs/OPERATIONS.md](docs/OPERATIONS.md)。

## 0.2.0（当前）

- 版本号来源：`backend/app/core/config.py` 的 `VERSION`；schema 版本来源：`backend/app/db/migrations.py`（当前 v4）。

### 需要迁移的变更

- **拨测计划模型（schema v3）**
  - 新增 `dial_strategies` 表；`dial_plans` 增加 `strategy_id`、`target_ids_json`、`active_slots_json`；`plan_runs` 增加 `target_name`。
  - 旧计划自动各生成一个策略 `stg-<计划id>` 并关联。
  - **行为变化**：旧每日/一次性/非固定间隔计划迁移后转为固定间隔（默认 86400 秒）、停用并清空 `next_run_at`/`one_shot_at`/`daily_times_json`；需要在「拨测计划」中核对并重新启用。
- **异常闭环与调度增强（schema v4）**
  - 新增 `incidents`、`incident_events`、`audit_logs`、`target_changes`、`usage_events` 表；`monitor_events` 增加 `incident_id`、`last_seen_at`、`occurrence_count`。
  - `dial_plans` 增加 `weekly_days_json`、`maintenance_window_json`、`retry_max`、`retry_interval_sec`、`priority`、`cancel_reason`、`last_cancelled_at`；`plan_runs` 增加 `attempt`、`cancelled_by`、`cancel_reason`、`operator`。
  - **行为变化**：计划重叠或压测期间跳过，错过的每日/每周计划不补跑（记录 `missed`）；异常生命周期改为 `open/acknowledged/in_progress/resolved/ignored/false_positive`，关闭必须填 `close_reason`，复发新建并带 `previous_incident_id`。

### 接口移除 / 退役

- 不再提供 `/api/roles*`、`/api/dashboard`、`/api/usage/*`、`/api/onboarding*`、`/api/observations`、`/api/targets/{id}/observation`；`usage_events` 表保留但当前不读写。
- 模型目标批量导入导出仅支持 JSON（`format_version=1`）；不再提供 xlsx/csv 表格导入导出。
- 前端不再提供角色化 Dashboard、独立 Onboarding/Telemetry 页面；旧链接/通知仍可进入兼容页面 `#/incidents`。

### 迁移方式

1. 停止平台并保留 `data/`；升级代码/运行包后启动，`lifespan` 自动顺序迁移。
2. 迁移前自动通过 SQLite Online Backup 写入 `data/backups/pre-migrate-v*.db`；迁移失败自动回滚。
3. 升级前建议运行 `python scripts/upgrade_check.py` 演练；升级后按 [docs/OPERATIONS.md](docs/OPERATIONS.md) §2 验证，旧计划按需重新启用。
4. 需要回退数据时按 [docs/OPERATIONS.md](docs/OPERATIONS.md) §3 使用 `pre-migrate-*.db` 恢复；仅回退代码不会回退已迁移的数据库。
