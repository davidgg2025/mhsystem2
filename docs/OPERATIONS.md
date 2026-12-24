# 运行、升级、回滚与排障

> 合并原回滚手册与部署/升级/备份说明。所有命令默认在项目根目录执行；Windows 可用 Git Bash / PowerShell，Linux 用 bash。

## 1. 日常启停

### Windows

```powershell
.\start.bat        # 自动选择运行时，启动并打开浏览器（仅 127.0.0.1:8765）
.\stop.bat         # 优雅停止
```

手动启动：`$env:PYTHONPATH = "$PWD\backend"; .\.venv\Scripts\python.exe -m app.launch`。
不打开浏览器：设置 `PLATFORM_NO_BROWSER=1`；禁用托盘：`PLATFORM_NO_TRAY=1`。

### Linux / 容器

```bash
PLATFORM_NO_BROWSER=1 bash scripts/start_platform.sh
bash scripts/stop_platform.sh
curl http://127.0.0.1:8765/api/health
```

- 端口默认 `8765`，可通过 `PLATFORM_PORT` 修改，但主机只允许 `127.0.0.1`；改其他地址会启动失败。
- 单实例检测：启动前访问 `/api/health` 判断是否为 `mhsystem`；不要暴力结束未知 Python 进程，优先 `stop.bat` / `stop_platform.sh` / 托盘退出。
- 日志与数据在 `data/`；首启自动创建，**不要提交或手动删除**（除非确认从备份恢复）。

## 2. 升级与数据迁移

升级步骤（推荐）：

1. 退出平台（托盘/停止脚本）；不要在有运行中压测/监测时升级。
2. 保留原 `data/` 目录，只替换代码/运行包。
3. 启动平台：lifespan 自动校验回环配置 → 打开数据库 → 顺序执行迁移；迁移前自动通过 SQLite Online Backup 写入 `data/backups/pre-migrate-v*.db`；迁移失败自动回滚。
4. 启动时同时生成 `startup-*.db` 与每日首启 `daily-YYYYMMDD.db`（各类保留最近 7 份）；启动复位运行中任务。
5. 打开页面确认目标/历史/异常存在，执行一次 `python scripts/check.py`。

> 首次初始化/数据目录为空：`migrations` 会新建数据库并执行全部迁移；不涉及数据迁移。
>
> 迁移规则：`backend/app/db/migrations.py` 的 `MIGRATIONS` 只追加、不改历史迁移；`schema_version` 记录当前版本（当前 v4）。不要手工改 `app.db` 表结构。

升级演练（不改真实数据）：

```bash
python scripts/upgrade_check.py
```

脚本在临时目录构造旧版本库、执行迁移、核对行数/索引/备份是否零丢失；发布前必须运行。若升级到 schema v3 时旧版拨测计划会自动转换为「策略 + 多模型计划」（旧每日/一次性计划转为固定间隔并停用，可在计划页重新启用）；升级到 schema v4 新增异常、事件流、审计、目标变更及计划调度字段，并保留既有数据。

## 3. 备份与恢复

| 类型 | 触发 | 保留 |
|---|---|---|
| `startup-*.db` | 每次启动 | 最近 7 份 |
| `daily-YYYYMMDD.db` | 每日首次启动 | 最近 7 份 |
| `manual-*.db` | 设置页手动备份 / `POST /api/system/backup` | 按 prune 规则保留同类最近份 |
| `pre-migrate-v*.db` | 迁移前自动 | 保留用于回滚 |
| `pre-restore-*.db` / `pre-clean-*.db` | 整包恢复/数据清理前 | 保留用于回滚 |

- 备份必须走 SQLite Online Backup API（`services/backup.py` / `db/migrations.py`）；**禁止直接复制 `app.db` 作为备份**（WAL 模式下可能漏数据）。
- 整包导出/导入恢复：系统设置页（`GET /api/system/export`、`POST /api/system/restore`）；恢复前自动备份、运行中任务阻塞；导入包含数据库快照、图片与清单。
- 数据清理：系统设置页（`POST /api/system/cleanup`，指定保留天数与范围），删除前自动备份并写审计；不可恢复项会二次确认。
- 备份文件位于 `data/backups/`；在「设置 → 备份恢复」可查看列表/手动备份；不要把备份提交到仓库。

### 数据恢复（升级后数据异常）

1. 停止服务（`./stop.bat` 或 `bash scripts/stop_platform.sh`），不要在有运行中任务时覆盖数据库。
2. 列出备份：`ls data/backups/`；找时间最接近的 `pre-migrate-v*.db` 或 `daily-*.db`。
3. 先跑 `python scripts/upgrade_check.py` 确认升级路径本身零丢失；若通过，先 `Ctrl+F5` 强刷页面排查显示/缓存问题。
4. 确认要回退数据时，在服务停止状态下用备份替换 `data/app.db`（把文件名换成实际备份）：
   ```bash
   cp data/backups/pre-migrate-v3-20261222-010934.db data/app.db
   rm -f data/app.db-wal data/app.db-shm
   ```
5. 启动服务并确认数据；若新代码启动会自动重新迁移到当前 schema。必要时把 `upgrade_check.py` 输出完整发给 AI 判断。
6. 也可在设置页导入完整 zip 包（`/api/system/restore`）覆盖恢复，恢复前会自动留备份。

## 4. 代码回滚手册

### 先检查：是不是真坏了？

动手前先跑快检：

```bash
python scripts/check.py
```

- 最后显示“结论：全部通过” → 代码基本没问题，优先排查浏览器缓存（`Ctrl+F5`）、服务未启动、目标服务不可用、代理/端口。
- 显示“结论：不通过 —— N 项失败” → 再按下面场景回滚。

### 场景 A：还没提交的改动想放弃

```bash
git status                 # 先确认改动范围
git restore .              # 丢弃所有未提交改动
# 只撤某个文件：git restore <文件路径>
```

> 未提交改动丢弃后无法找回；先确认范围。

### 场景 B：刚提交的一次改动想撤销

```bash
git log --oneline -5
git reset --hard HEAD~1    # 退 1 次；HEAD~2 退 2 次
python scripts/check.py
```

`git reset` 之后仍可用 `git reflog` 找到被撤销的提交并恢复：

```bash
git reflog
git reset --hard <被撤销的提交号>
```

### 场景 C：平台打不开，想回到任意可用版本

```bash
git log --oneline
git reset --hard <某个能通过检查的历史版本号>
python scripts/check.py
```

从新往旧逐个试，找到第一个通过检查的版本即可；不要硬追某个固定哈希，以 `git log` 实际输出为准。

### 场景 E：查看改动历史

```bash
git log --oneline -10
git log --stat --oneline -5
git show <提交号>
git diff <旧版本> <新版本>
```

### 回滚前注意事项

- 如果本次改动包含数据库迁移，代码回滚不会自动回滚 `data/app.db`；按 §3 恢复对应 `pre-migrate-*.db`。
- 回滚前最好先备份当前 `data/`（停机后用备份 API/设置页手动备份，或复制整个 `data/` 目录到安全位置）。
- 不确定时先问 AI/负责人，不要手改数据库或删除 `data/`。

## 5. 故障排查速查

| 现象 | 优先检查 | 处理 |
|---|---|---|
| 页面打不开 | 服务是否启动、端口是否为 8765、是否被代理 | 看 `data/logs`；`bash scripts/start_platform.sh`；不要绑定非回环地址 |
| 页面是旧代码/样式错乱 | 浏览器缓存 | `Ctrl+F5` 强刷；看控制台 |
| 401/403 | Host 不匹配、缺少 `X-Local-Token`、WS Origin/token 不对 | 用 `http://127.0.0.1:8765/` 访问；刷新页面重新注入令牌；不要用局域网 IP 访问 |
| 目标探测失败 | base_url、模型名、API Key、目标服务是否在运行、引擎类型是否选错 | 看诊断包；先 `/health`/`/v1/models` 手工验证；尝试切换接入类型 |
| 压测启动 409 `BUSY` | 已有压测/模型体验运行中 | 等待完成或取消；检查运行状态与任务条 |
| 实时进度不动 | WebSocket 断线/代理拦截 | 刷新页面；看是否出现“轮询降级”；确认 `websockets` 已安装 |
| 监测不运行/无数据 | 未配置监测目标、未开始监测、非活跃时段、服务重启复位 | 去监测设置勾选目标并开始；看状态栏与日志 |
| 每日/每周计划不跑 | 当前非生效时段、节假日/特殊工作日、错过窗口 | 查看计划状态/运行历史、日历与工作时段；错过最多补跑一次 |
| 托盘不显示 | 非 Windows、无桌面、缺依赖、`PLATFORM_NO_TRAY=1` | 自动降级为浏览器使用，无需处理 |
| 浏览器冒烟失败 | 无 Chromium 或 `CHROME_PATH` 未设置 | 安装 Chromium 或设置 `CHROME_PATH`；无浏览器环境可只跑 `--quick` / 默认检查 |
| 端口被占用 | 已有平台实例或其他进程 | 先访问 `/api/health` 判断是否已有实例；用 `stop.bat`/`stop_platform.sh`；不要杀保留端口进程 |
| 启动报 `Only loopback`/`StartupError` | `PLATFORM_HOST` 非 127.0.0.1 | 改回 `127.0.0.1`；远程访问用本地端口转发，不要改绑定地址 |
| 升级后旧页面打不开 | 旧 hash/缓存/版本切换 | 强刷；确认 `/api/health` 版本；看是否仍访问旧版页面 |
| 数据看起来少了 | 迁移/恢复问题、筛选条件、数据清理 | 先看筛选与时间范围；停服检查 `data/backups/`，按 §3 恢复；跑 `upgrade_check.py` |

## 6. 打包与发布（Windows 绿色包）

- 打包脚本：`scripts/build_package.ps1`（需 Windows PowerShell）；会收集 `README.md`、`AGENTS.md`、`start.bat`、`stop.bat`、后端依赖锁定文件等；详细命令见 README「Windows 免安装绿色包」。
- 发布前必做：
  1. `python scripts/check.py --full` 全检通过（含浏览器冒烟）；
  2. `python scripts/upgrade_check.py` 零丢失；
  3. 用打包产物在干净目录启动，验证 `/api/health`、首启建库、设置页备份/导出、托盘（Windows）、Mock 目标拨测；
  4. 确认包内不含 `data/`、`__pycache__`、本地密钥与 `.venv`。
- `websockets` 为必需依赖。

## 7. 保命习惯

1. 每天开工/发布前先跑一次 `python scripts/check.py`，知道起点是好的。
2. 让每次改动可回滚：“改完运行 check.py，通过后单步提交”。
3. 不确定时宁可多退一步，不要手改数据库或删 `data/`。
4. 不直接复制 `app.db` 当备份；优先用设置页/备份 API；回滚前留存当前 `data/`。
5. 看不懂 Git/脚本报错时，把完整报错交给 AI/负责人，不要猜测命令。
