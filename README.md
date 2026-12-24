# 模型健康管理系统（mhsystem）

本地单机、离线运行的大模型服务健康监测平台：面向 OpenAI 兼容服务（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等），覆盖模型目标、拨测、压测、常态监测、告警闭环、运营报告与模型体验。

- **第一用户**：模型运维工程师（持续验证 + 异常处置）。
- **第二用户**：业务负责人（只读运营报告：SLA、可用性、容量、趋势）。
- **产品边界**：本地专业工具；不做多用户权限、远程部署、多租户。
- **技术栈**：FastAPI + SQLite（WAL，schema v4，单进程单 worker，仅监听 `127.0.0.1:8765`）+ Vue 3 + ECharts 无构建离线前端（本地 `vendor/`）。

## 文档导航

| 文档 | 内容 |
|---|---|
| [HANDOFF.md](HANDOFF.md) | 开工必读：工作铁律、轻量迭代协议、风险分级、汇报格式、已知架构问题 |
| [AGENTS.md](AGENTS.md) | 硬性运行约束、模块边界、高频接口口径（自动注入） |
| [docs/CONTRACTS.md](docs/CONTRACTS.md) | 当前接口与数据口径契约 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 架构现状、数据所有权、运行路径、设计系统与交互规范 |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | 启停、升级迁移、备份恢复、代码回滚、排障、打包发布 |
| [CHANGELOG.md](CHANGELOG.md) | 破坏性变更、数据迁移、接口移除与行为变化 |

> 本地访问令牌由后端启动时生成并注入 `index.html`，页面内写操作自动携带，无需手工登录。

## 快速开始

### Windows 原生开发

前置要求：Python 3.12 及以上（64 位）。依赖版本见 `backend/requirements.lock`，国内网络可使用镜像源（如 `-i https://mirrors.aliyun.com/pypi/simple/`）。

```powershell
# 在项目根目录（PowerShell）
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

# 运行测试（不依赖真实 vLLM）
.\.venv\Scripts\python.exe -m pytest

# 启动平台（仅监听 127.0.0.1:8765，默认自动打开浏览器）
$env:PYTHONPATH = "$PWD\backend"
# 不自动打开浏览器：$env:PLATFORM_NO_BROWSER = "1"
.\.venv\Scripts\python.exe -m app.launch

# 或直接双击 / 运行启动脚本
.\start.bat
.\stop.bat

# 健康检查
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8765/api/health
```

> `websockets` 为必需依赖（统一实时通道 `/api/ws` 提供压测推送与模型体验流式输出）；缺失时实时功能不可用。

首次启动会在项目根目录创建 `data/`（`app.db`、`backups/`、`images/`、`reports/`、`certs/`、`logs/` 等），升级/重启时保留该目录即可；`data/` 不随源码包分发，请勿提交到版本库。

### Linux / 云端开发环境（WSL、容器）

```bash
cd <项目根目录>
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt

# 自检（不需要真实 vLLM；--full 额外需要 node 与 Chromium）
.venv/bin/python scripts/check.py --quick
.venv/bin/python scripts/check.py
.venv/bin/python scripts/check.py --full

# 启动 / 停止（仅监听 127.0.0.1:8765，单进程单 worker）
PLATFORM_NO_BROWSER=1 bash scripts/start_platform.sh
bash scripts/stop_platform.sh
curl http://127.0.0.1:8765/api/health
```

- 无桌面/无浏览器环境建议 `PLATFORM_NO_BROWSER=1`；Linux 上系统托盘自动降级禁用。
- 平台只监听本机回环地址，使用云环境端口转发访问；不要改 `PLATFORM_HOST` 为非回环地址（会直接拒绝启动）。
- 浏览器冒烟需要环境内有 Chromium（`CHROME_PATH` 可指定路径）；没有时先跑 `--quick` 或默认体检。

### 连接测试用推理服务

推理引擎与大模型权重不随源码包迁移。启动平台后，在「模型目标」中选择接入类型（vLLM / SGLang / Ollama / OpenAI / DeepSeek / 自定义 / 自动识别），把 `base_url` 指向可用的 OpenAI 兼容服务（例如 `http://<vllm-host>:8000/v1` 或 `http://127.0.0.1:11434/v1`），模型名按实际部署填写；`/metrics`、`/tokenize`、`ignore_eos`、`stream_options` 等引擎差异会按接入类型自动开关或降级。

参考记录：原 WSL 联调使用 vLLM 0.11.2 + `Qwen2-VL-2B-Instruct-AWQ`，启动参数需包含 `--enable-prefix-caching --enable-prompt-tokens-details`，响应才会返回 `usage.prompt_tokens_details.cached_tokens`。

断网联调可使用本地 Mock：

```powershell
$env:PYTHONPATH = "$PWD\backend"
$env:MOCK_PORT = "8001"
.\.venv\Scripts\python.exe -m app.mock_vllm
# 在「模型目标」中新增目标，base_url 填 http://127.0.0.1:8001/v1
```

可调环境变量：`MOCK_MODEL`、`MOCK_VERSION`、`MOCK_MAX_MODEL_LEN`、`MOCK_PREFILL_MS`、`MOCK_DECODE_MS_PER_TOKEN`、`MOCK_ERROR_RATE`、`MOCK_NO_USAGE`、`MOCK_NO_CACHED_TOKENS`、`MOCK_OLD_METRICS`、`MOCK_METRICS_PREFIX`、`MOCK_MAX_IMAGES`、`MOCK_STALL_METRICS_MS`。

### Windows 免安装绿色包

```powershell
# 1) 联网机器准备 win_amd64 离线 wheel（版本与便携 Python 小版本一致）
python -m pip download -r backend\requirements.lock --dest D:\wheels --only-binary=:all: --platform win_amd64 --python-version 3.12 --implementation cp --abi cp312

# 2) 解压官方 Windows embeddable Python 到 D:\python-embed

# 3) 组装绿色包（输出 dist\mhsystem-<version>.zip）
.\scripts\build_package.ps1 -PortablePython D:\python-embed -WheelsDir D:\wheels
```

绿色包含 `start.bat`、`stop.bat`、`backend/`、`frontend/dist/`、`runtime/python/`、`README.md`、`AGENTS.md`；目标机解压后双击 `start.bat` 即可，无需安装 Python/pip/Node，运行期无外网请求。`scripts/` 下只保留平台启停 Bash 脚本与打包/自检脚本，不含 vLLM 启停脚本与模型权重。

## 平台功能

前端按「总览 / 拨测 / 压测 / 监测 / 系统」五组导航组织，拨测、压测、监测三条链路互不读取彼此数据、互不阻塞。

- **工作台（`#/dashboard`）**：KPI（目标数、监测中、未闭环告警、拨测与压测摘要）+ 三模块入口 + 快速入口（模型目标、模型体验、运营报告、时间日历、系统设置）；各接口 `Promise.allSettled` 独立降级，只做汇总与导航，不展示三模块明细。
- **模型目标（`#/targets`）**：CRUD、克隆、连通性探测（`/health`、`/version`、`/metrics`、`/tokenize`、`/v1/models`、前缀缓存能力）、一键图片测试、诊断包导出（密钥/敏感头脱敏）、JSON 导入导出（模板、预览、跳过/覆盖、单事务原子写入）。
- **拨测（`#/history` 总览、`#/dial-management` 任务、`#/dial-alerts` 告警、`#/dial-settings` 设置）**：单轮/并发拨测（并发 1–50）、冷/热/目标命中率场景、流式/非流式、预热剔除、可选图片库多模态请求、理论与实际命中率及偏差、`/metrics` 全量指标快照；**拨测策略**只保存参数、不绑定模型；**拨测计划**支持间隔/每日/每周/一次性、维护窗口、重试（0–3 次）、优先级、生效时段、多目标关联、暂停/恢复/立即执行/三种取消方式；同目标最多一个启用计划；重叠/压测期间跳过，错过不补并记录 `missed`。
- **压测（`#/reports` 总览、`#/stress` 任务、`#/stress-compare` 对比、`#/stress-settings` 设置）**：并发 1–200、QPS 限速、ramp-up、时长/请求数上限、实时 1 秒桶指标（QPS/TPS/成功率/P50–P99）、错误分类、自动熔断、取消 ≤2 秒；任务组参数矩阵（并发 × 输入 × 输出 × 理论命中率）与最佳/安全并发、吞吐拐点、每卡推荐；自包含 HTML / UTF-8 BOM CSV 报告、同配置匹配、2–4 任务对比、配置归因、复制结论与导出 CSV；压测与任务组全局互斥（冲突 409）。
- **监测（`#/monitor` 总览、`#/monitor-alerts` 告警、`#/monitor-settings` 设置）**：按间隔采样 `/health` 与 `/metrics`（可选推理探活、活跃时段）、健康分（可用性 25 / 延迟 25 / 服务端压力 20 / 错误 15 / 吞吐稳定性 15，缺失维度归一化并标注）、状态机（健康/亚健康/异常/离线）、冷启动学习期、事件时间线、阈值对比、原始样本与 1 分钟降采样分层保留；由计数器增量派生 QPS/吞吐与 `active/idle/unknown` 负载状态，空闲样本不参与评分；监测页提供服务端指标全览（标注实例级口径）。
- **告警处置**：监测告警与拨测告警按来源分栏（`/api/incidents?source=monitor|dial`，旧 `#/incidents` 兼容入口保留），支持认领、处理、解决、忽略、误报、静默与关闭后验证；详情含证据、规则建议、7 天基线与事件时间线；关闭必须填写原因，复发新开异常并带 `previous_incident_id`；SLO 看守连续 3 次未达标开异常、重新达标自动关闭。
- **运营报告（`#/operations`）**：SLA 达成、可用性、MTTR、异常趋势、容量摘要、模型版本对比（按目标与模型版本聚合）；导出周报 CSV / 月报 HTML 并自动归档到 `data/reports/`；`GET /api/reports` 可列归档文件（前端尚未接入归档列表，见已知问题）。
- **模型体验（`#/chat`）**：文本多轮 + 单图对话、WebSocket 流式、逐轮 TTFT/TPOT/TPS/Token/命中率、会话历史；不计入拨测/压测统计。
- **时间日历（`#/calendar`）**：节假日/调休/特殊工作日、工作时段、当前时段标签与倒计时、未来 14 天。
- **设置**：`#/settings` 只放平台共性配置——工作时间、通用限制、告警通知（Webhook 渠道/投递/升级）、整包导出/导入恢复、数据清理、操作留痕、数据目录占用、系统信息；模块专属参数在各自模块设置页。**监测总览当前仍内嵌一份监测配置表单**，与 `#/monitor-settings` 存在双入口（已知问题）。
- **全局外壳**：命令面板（`Ctrl/⌘+K`）、通知中心、底部后台任务条、侧栏折叠与收藏、术语抽屉、统一状态语义色、加载/空/错误三态。
- **Windows 系统托盘**：`pystray` + `Pillow` 同进程后台线程，四态图标、右键菜单、气泡告警（10 分钟去重）与优雅退出；非 Windows/无桌面/缺依赖/`PLATFORM_NO_TRAY=1` 时整体降级。可选 `PLATFORM_TRAY_NO_ALERTS=1`、`PLATFORM_TRAY_SCORE_THRESHOLD`（默认 70）。已知限制：托盘「停止全部运行任务」会取消压测并停止运行中的拨测计划当前轮次。

## 产品规格与验收

### 核心任务与验收

| 任务 | 用户目标 | 验收要点 |
|---|---|---|
| A 首次拨测闭环 | 登记目标 → 探测 → 拨测 → 看懂延迟/吞吐/命中 | 无目标有明确引导；成功必须给出 TTFT/TPOT/E2E/TPS/Token 证据；缺失指标显示“—”并解释；失败给错误分类与可操作原因（密钥/模型名/超时/协议）；理论/实际命中率双口径分开并标注来源 |
| B 基线与常态监测 | 建立基线后再判断异常 | 学习期样本不足不评分不告警；空闲样本不参与性能评分，无法判断时标 `unknown`；五维健康分缺失维度归一化并标注；事件带证据、阈值对比、7 天稳健基线（工作时段 + 活跃样本）与时间线；样本不足标“样本不足” |
| C 容量评估与版本对比 | 知道能扛多少、拐点在哪、发版是否退化 | 压测参数完整、取消 ≤2 秒、互斥不污染测量；任务组样本不足或低于阈值（单组 ≥30 请求且 ≥100 总请求或 ≥30s）给无效原因，不静默给结论；报告自包含且可追溯；2–4 任务对比配置差异与归因；模型版本对比标样本量 |
| D 异常发现与闭环 | 发现 → 认领 → 处置 → 验证 → 关闭 → 留档 | 固定生命周期与关闭原因；关闭不可再静默；复发带 `previous_incident_id`；关闭同步关闭同目标同类型开放事件；离线只保留 1 条开放异常；来源分离；Webhook 通知去重且脱敏 |
| E 运营汇报 | 业务负责人只读消费 | 运营报告含 SLA、可用性、MTTR、趋势、容量、版本对比；支持 `days`/`target_id`；导出自动归档并标统计窗口/样本量/口径；不暴露密钥与堆栈 |

### 信息架构与模块边界

| 分组 | 页面 / 路由 |
|---|---|
| 总览 | 工作台 `#/dashboard`、模型目标 `#/targets`、模型体验 `#/chat` |
| 拨测 | 拨测总览 `#/history`、拨测任务 `#/dial-management`、拨测告警 `#/dial-alerts`、拨测设置 `#/dial-settings` |
| 压测 | 压测总览 `#/reports`、压测任务 `#/stress`、压测对比 `#/stress-compare`、压测设置 `#/stress-settings` |
| 监测 | 监测总览 `#/monitor`、监测告警 `#/monitor-alerts`、监测设置 `#/monitor-settings` |
| 系统 | 运营报告 `#/operations`、时间日历 `#/calendar`、系统设置 `#/settings` |

- 兼容入口 `#/incidents` 不在侧栏展示；旧链接/通知可进入。
- `#/settings` 只放平台共性配置；模块专属参数在各自设置页。
- **模块独立**：拨测、压测、监测各自有独立总览、历史查询、告警/事件与设置；互不读取彼此数据、互不阻塞；无状态纯函数可复用（如 `planner`、`metrics`、`diagnostics`）。

### 关键产品规则

| 主题 | 规则 |
|---|---|
| 指标缺失 | 返回 `null` 并标注原因；不参与健康分计算，不显示为 0 |
| 状态词 | 全站统一：`ok/normal/healthy`、`warn/limited`、`abnormal/unhealthy`、`offline/failed`、`unknown` 等，文案与颜色同源 |
| 拨测/压测分位数 | nearest-rank（`services/metrics.py`），不插值 |
| 命中率 | 理论口径与响应口径分开；实际优先 `Σcached/Σprompt`，缺失退 Prometheus 并标 `actual_hit_rate_source` |
| 监测健康分 | 五维权重 25/25/20/15/15；缺失维度归一化；空闲样本不参与性能评分 |
| 事件确认 | 连续异常确认（默认 3 次，可配）；学习期不告警；恢复自动收尾 |
| 计划 | `interval/daily/weekly/once` + 维护窗口 + 重试 + 优先级 + 生效时段；同目标最多一个启用计划；错过不补（记录 missed） |
| 报告 | HTML 自包含、CSV 带 UTF-8 BOM；运营导出自动归档；`GET /api/reports` 可列文件 |
| 权限 | 不做多用户；仅本地令牌 + Host/Origin 校验 + 敏感字段脱敏 + 审计 |
| 数据目录 | 默认 `<repo>/data`；不修改、不提交；备份走 Online Backup API |

### 产品成功指标

- **首次激活**：目标探测成功率、首次成功拨测耗时、首次开启监测/计划率。
- **日常使用**：周活跃本地会话、计划执行次数、拨测/压测/监测使用分布、命令面板使用率。
- **告警闭环**：MTTA、MTTR、关闭后验证率、误报率、静默率、复发/重开率。
- **数据信任**：缺失指标占比、降级样本占比、备份成功率、迁移/回滚演练成功率。
- **业务价值**：可用性、SLA 达成率、异常趋势、容量风险数、模型版本对比使用次数。
- **北极星建议**：每周由平台支撑完成的“服务验证或异常处置闭环数”，而非页面访问量。

### 演进状态与当前优先级

- **已完成**：三条独立链路与独立总览/告警/设置；任务组矩阵与最佳并发、HTML/CSV 报告、2–4 任务对比；监测评分/事件/降采样/7 天基线/目标变更/审计/异常生命周期；计划调度；模型体验；命令面板/通知/任务条/托盘；备份恢复/整包导出；运营报告与版本对比。
- **已退役**：角色化视图（`Dashboard.js`/`roles.js`）、独立 Onboarding/Telemetry 页面、`usage_events` 读写；不新增权限角色与旧页面。
- **已冻结**：多用户、远程部署、集中管理、移动端（旧路线图 P1-2/P1-4 与 P2 不纳入当前迭代；进入团队场景需另起受控服务端方案）。
- **当前优先级**：① 收拢监测配置双入口与告警入口；② 运营报告归档列表与周期 × 格式组合；③ 工作台待办化；④ 用现有数据派生轻量上线清单；⑤ 不新增模块。

### 已知待解问题

- 监测总览内嵌配置与监测设置双入口；
- `#/incidents` 兼容入口仍被首页/通知/旧链接引用；
- 压测总览快速对比与独立对比页双入口；
- `GET /api/reports` 已提供归档清单，但前端未展示、无下载入口；
- 压测熔断/任务组失败、计划失败、托盘告警只进通知，不进入异常闭环；
- 异常验证只做监测立即采样，不绑定原目标/原拨测记录；
- 目标导入导出目前仅支持 JSON（无表格 xlsx/csv 导入导出）。

## 目录结构

```text
backend/app/
  core/         配置校验、安全中间件、日志脱敏、本地时间、错误模型
  db/           SQLite 单连接封装、顺序迁移与迁移前备份
  repositories/ targets / dials / stress / monitor / plans / chat / settings / images /
                incidents / audit / target_changes
  clients/      OpenAI 兼容客户端、接入类型预设 providers.py、vLLM Prometheus 解析
  services/     目标、拨测、压测、任务组、诊断、报告、监测、异常、SLO 看守、基线、
                建议、通知、审计、计划、日历、体验对话、模板、维护、设置、备份等
  api/          routes.py（主接口与 /api/ws）、routes_ops.py（异常/基线/审计/报告/通知等）
  main.py       FastAPI 应用工厂、lifespan、静态托管与令牌注入
  launch.py     启动入口（端口检测、实例检测、浏览器、托盘、优雅退出）
  tray.py       Windows 系统托盘
  mock_vllm.py  本地 Mock 模型服务（断网联调/测试）
frontend/dist/  无构建前端（index.html、styles.css、js/、vendor/）
  js/views/     17 个 ESM 视图（Home、Targets、Chat、History、DialManagement、Dial、
                CalendarPlans、Reports、Stress、StressCompare、Monitor、ModuleAlerts、
                Incidents、ModuleSettings、Operations、Calendar、Settings）
  js/app.js     路由、导航、全局外壳
  js/ui.js      设计系统组件
  js/shell.js   命令面板、通知中心、后台任务条
  js/store.js   全局状态与 localStorage
scripts/        check.py / upgrade_check.py / start_platform.sh / stop_platform.sh / build_package.ps1
tests/          pytest（不依赖真实 vLLM）与零依赖前端冒烟（CDP）
data/           运行时数据（首次启动自动创建，不提交）
```

## 数据、升级与备份

- 所有运行数据位于 `data/`，升级/重启时保留该目录即可保留目标、历史拨测、监测与图片。
- 升级到 schema v3 时旧版拨测计划会自动转换为「策略 + 多模型计划」（旧每日/一次性计划转为固定间隔并停用，可在计划页重新启用）；schema v4 新增异常、事件流、审计、目标变更及计划调度字段，并保留既有数据。
- 迁移前通过 SQLite Online Backup API 自动备份到 `data/backups/pre-migrate-v*.db`；迁移失败自动回滚；迁移只追加，不改历史迁移。
- 每次启动生成 `startup-*.db`，每日首次启动生成 `daily-YYYYMMDD.db`，各类备份保留最近 7 份。
- 禁止直接复制 `app.db` 主文件作为备份（WAL 数据可能未 checkpoint），请使用备份 API 或设置页手动备份。
- 回滚与排障详见 [docs/OPERATIONS.md](docs/OPERATIONS.md)。

## 测试与自检

```bash
python scripts/check.py --quick     # 秒级：语法、路由契约、迁移/导入、前端语法
python scripts/check.py             # 提交前快检：+ 升级演练 + 后端全量测试
python scripts/check.py --full      # 合并前全检：+ 浏览器冒烟（需 Chromium）
python -m pytest tests/test_xxx.py -q
node tests/frontend_smoke.mjs --require-browser
```

测试覆盖：指标分位数/聚合/命中率双口径与降级、vLLM Prometheus 解析、拨测与并发、压测全流程/任务组/对比/报告、监测评分/事件/降采样、计划调度、异常状态机与 SLO 看守、审计/基线/目标变更、通知与升级、运营报告与版本对比、备份恢复清理、模型体验与 Mock；前端冒烟覆盖全部路由渲染、异常处置、日历、设置交互与控制台错误。

## 性能与加载

- 总览、历史与目标详情使用 `/api/dials?view=summary` 和轻量 `latest_dial`；详情大字段按需读取；前端合并同一时刻的相同 GET 请求。
- 直接打开或刷新任意页面时先解析路由再渲染，不再先挂载总览。
- 实测本机 12 目标、约 200 条拨测：总览首屏约 1.37s → 0.4s，其他页面约 0.35–0.6s；拨测汇总列表 5.6 MB → 133 KB，目标列表 188 KB → 16 KB。

## 约束

- 仅绑定 `127.0.0.1`；非回环地址启动即报错退出。
- 单进程单 worker（禁用 reload）：压测互斥、计划调度、熔断与实时通道状态保存在进程内存。
- 写请求（`POST/PUT/PATCH/DELETE /api/*`）必须携带启动时注入的 `X-Local-Token`；`Host` 仅允许 `127.0.0.1` / `localhost` 且端口一致。
- 时间统一使用本地 naive ISO8601（`YYYY-MM-DDTHH:MM:SS`）。
- 前端零构建、离线可用、不引入 CDN/新依赖；状态筛选写回 hash 用 `replaceState`。
