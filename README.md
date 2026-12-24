# 模型健康管理系统（mhsystem）

> **文档导航**：[HANDOFF.md](HANDOFF.md)（开工必读：铁律/流程/风险/汇报）· [AGENTS.md](AGENTS.md)（硬约束与模块边界）· [docs/CONTRACTS.md](docs/CONTRACTS.md)（接口与数据口径）· [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)（架构现状与设计规范）· [docs/OPERATIONS.md](docs/OPERATIONS.md)（启停/升级/备份/回滚/排障）。

本仓库包含：

- **平台后端**：FastAPI + SQLite（WAL），单进程单 worker，仅监听 `127.0.0.1:8765`。
- **平台前端**：Vue 3 + ECharts 无构建前端（本地 vendor，离线可用），由后端直接托管。
- **测试目标模型**：平台面向标准 OpenAI 兼容接口（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等均可接入，差异由接入类型预设自动处理）；**推理引擎运行环境与大模型权重不随本源码包迁移**，需在目标环境单独部署或复用已有服务。

> 本地访问令牌由后端启动时生成并注入 `index.html`，页面内写操作自动携带，无需手工登录。

## Windows 原生开发（迁移包）

前置要求：Python 3.12 及以上（64 位，当前验证环境为 3.14.3）。依赖版本见 `backend/requirements.lock`，国内网络可使用镜像源（如 `-i https://mirrors.aliyun.com/pypi/simple/`）。

```powershell
# 在解压后的项目根目录（PowerShell）
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

# 运行测试（不依赖真实 vLLM）
.\.venv\Scripts\python.exe -m pytest

# 启动平台（仅监听 127.0.0.1:8765，默认自动打开浏览器）
$env:PYTHONPATH = "$PWD\backend"
# 若不希望自动打开浏览器，取消下一行注释：
# $env:PLATFORM_NO_BROWSER = "1"
.\.venv\Scripts\python.exe -m app.launch

# 或直接双击 / 运行启动脚本（自动选择 runtime\python、.venv 或本机 Python）
.\start.bat

# 停止平台（按端口与 python -m app.launch 进程结束，避免误杀其他程序；也可前台 Ctrl+C）
.\stop.bat

# 健康检查（PowerShell）
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8765/api/health
```

> `websockets` 为必需依赖（统一实时通道 `/api/ws` 提供压测推送与模型体验流式输出）；缺失时 uvicorn 会提示「No supported WebSocket library detected」并导致实时功能不可用。

访问地址：<http://127.0.0.1:8765/>。

首次启动会在项目根目录创建 `data/`（`app.db`、`backups/`、`images/`、`logs/` 等），升级/重启时保留该目录即可；`data/` 不随源码包分发，请勿提交到版本库。

### 连接测试用推理服务

推理服务与大模型不随包迁移。启动平台后，在「模型目标」中选择接入类型（vLLM / SGLang / Ollama / OpenAI / DeepSeek / 自定义 / 自动识别），把 `base_url` 指向可用的 OpenAI 兼容服务（例如 `http://<vllm-host>:8000/v1` 或 `http://127.0.0.1:11434/v1`），模型名按实际部署填写；`/metrics`、`/tokenize`、`ignore_eos`、`stream_options` 等引擎差异会按接入类型自动开关或降级。

原 WSL 联调环境的 vLLM 部署参数（仅作参考记录，不随包提供脚本与模型）：

- 模型：`Qwen2-VL-2B-Instruct-AWQ`（约 2.8GB，模型名 `qwen2-vl-2b-awq`），vLLM 0.11.2，RTX 3060 12GB
- 启动参数：`--served-model-name qwen2-vl-2b-awq --host 127.0.0.1 --port 8000 --max-model-len 8192 --gpu-memory-utilization 0.80 --max-num-seqs 16 --limit-mm-per-prompt '{"image": 4, "video": 0}' --enable-prefix-caching --enable-prompt-tokens-details`
- 关键说明：必须开启 `--enable-prompt-tokens-details`，响应中才会返回 `usage.prompt_tokens_details.cached_tokens`（前缀缓存命中为 0 时该字段省略）。

## Linux / 云端开发环境（TRAE 云环境、WSL、容器）

云端与本地共用同一份代码和依赖清单，首次在空环境里执行：

```bash
cd <项目根目录>
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt

# 自检（不需要真实 vLLM；--full 额外需要 node 与 Chromium）
.venv/bin/python scripts/check.py --quick
.venv/bin/python scripts/check.py
.venv/bin/python scripts/check.py --full

# 启动 / 停止（仅监听 127.0.0.1:8765，单进程单 worker）
bash scripts/start_platform.sh
bash scripts/stop_platform.sh
curl http://127.0.0.1:8765/api/health
```

云端说明：

- 无桌面/无浏览器环境建议 `PLATFORM_NO_BROWSER=1 bash scripts/start_platform.sh`；Linux 上系统托盘自动降级禁用，不影响平台功能。
- 首次启动会在项目根目录自动创建空的 `data/`（`app.db` 与子目录），不需要手工建库，也不要把本机 `data/` 传上去。
- 平台只监听容器/机器内部的 `127.0.0.1:8765`，用云环境自带的端口转发/预览访问；不要改 `PLATFORM_HOST` 为非回环地址（会直接拒绝启动）。
- 浏览器冒烟需要环境内有 Chromium（如 `google-chrome` / `chromium`），没有时先只跑 `--quick` 或默认体检，不影响后端开发。

`scripts/` 下仅保留平台启停 Bash 脚本（Git Bash / WSL / Linux 可用）；原 vLLM 启停脚本 `start_vllm.sh` / `stop_vllm.sh` 与模型权重不在迁移包内。

## 平台功能

- **工作台（首页）**：只做模块入口与基础配置快捷入口（拨测 / 压测 / 监测 / 模型目标 / 模型体验 / 运营报告 / 时间日历 / 设置），不再把三类数据混在一起。
- **三个独立总览**：**拨测总览**（拨测 KPI、趋势与历史查询、拨测告警入口）、**压测总览**（压测任务总览、报告与对比）、**监测总览**（健康分、采样历史、事件时间线）；拨测、压测、监测模块互不读取彼此数据、互不阻塞，历史查询与告警各自独立。
- **模型解耦**：接入类型预设（`backend/app/clients/providers.py`）统一声明各引擎的 metrics / tokenize / version / health / 扩展请求参数能力；未知参数 400 自动剥离重试，usage 缓存字段兼容 OpenAI / DeepSeek 等口径，无 `/health` 或 `/metrics` 的服务优雅降级不误报。
- **运营报告**：独立只读汇总页（SLA 达成、可用性、异常趋势、容量摘要、模型版本对比、运营周报/月报导出并自动归档到 reports 目录）。
- **模型目标**：CRUD、克隆、连通性探测（`/health`、`/version`、`/metrics`、`/tokenize`、`/v1/models`、前缀缓存能力探测）、一键图片测试、诊断包导出（密钥/敏感头脱敏）、JSON 导入导出（模板、预览、跳过/覆盖、单事务原子写入）。
- **拨测任务 · 拨测策略**：单轮拨测（冷/热/目标命中率场景、流式/非流式、**并发拨测 1–50**、预热剔除、可选图片库多模态请求、理论与实际命中率及偏差、`/metrics` 全量指标快照）并将当前参数保存为可复用**拨测策略**；策略只保存参数（请求模式、缓存场景、输入/输出、block、并发、预热、ignore_eos、图片等），不绑定具体模型；拨测策略库支持套用、编辑名称说明与删除（被计划引用时阻止删除）。
- **压测**：并发 1–200、QPS 限速、ramp-up、时长/请求数上限、1 秒桶实时指标（QPS/TPS/成功率/P50-P95-P99）、错误分类、自动熔断（成功率/429/5xx/超时/连续连接失败）、取消 ≤2 秒、样本量与降级标注、服务端指标对齐与中文诊断（服务端直方图交叉参考、请求构成、block_size 自动核对、进程资源/重启、HTTP 层状态与指标覆盖范围；缺失吞吐 gauge 时由计数器派生服务端吞吐）。
- **任务组（参数矩阵）**：并发 × 输入 × 输出 × 理论命中率笛卡尔积展开、子任务数与预计请求数/时长预估、顺序执行与冷却、失败策略、最佳并发/最大安全并发/吞吐拐点/每卡推荐、每档最小样本量校验与可选重复次数。
- **报告与历史对比**：自包含 HTML（内联样式与 SVG）+ UTF-8 BOM CSV、每卡吞吐、双口径命中率与来源、诊断与推荐、样本量；同目标 2–4 个任务指标并列对比并提示配置差异；一键复跑与「按此配置新建」。
- **常态监测**：按间隔采样 `/health` 与 `/metrics`（可选低频推理探活、活跃时段）、健康分（可用性 25/延迟 25/服务端压力 20/错误 15/吞吐稳定性 15，缺失维度归一化并标注）、状态机（健康/亚健康/异常/离线）、冷启动学习期、异常事件时间线、阈值对比、原始样本与 1 分钟降采样分层保留；结合调用量分析——用相邻样本的请求/Token 计数器增量派生 QPS、生成 token/s 与空闲标注（`active`/`idle`/`unknown`），稳定性维度在 vLLM 未提供吞吐 gauge 时改用派生吞吐历史，空闲样本不参与评分；监测页提供服务端指标全览（全部解析指标、直方图分位数、分组与缓存/进程/HTTP 摘要，标注实例级口径）。
- **告警处置工作台**：告警按来源分栏（监测告警 / 拨测告警，`/api/incidents?source=monitor|dial`），各自独立筛选、认领、处理、解决、忽略、误报、静默与验证；详情抽屉展示证据、规则建议、7 天基线（监测告警）、目标变更和事件时间线，所有处置动作写入审计。启动时会把尚未关联的历史开放监测事件幂等同步为异常。
- **拨测任务 · 拨测计划**（原「日历与计划」）：模块内只保留「拨测策略」与「拨测计划」两个一级页签（支持 `#/dial-management?tab=plans` 直达计划）。计划支持固定间隔、每日、每周、一次性四种模式，可关联多个模型目标并限定生效时段；P0 新增维护窗口、有限重试、优先级调度，以及停止本轮/暂停/停止并禁用三种取消方式。同一模型最多出现在一个启用计划内；每轮对每个关联模型依次执行并分别记录执行历史（含目标名、尝试次数与取消信息），重叠跳过、错过不补（记录 missed）、不在生效时段旁路跳过并记录原因、重启自动接续、暂停/恢复/立即执行；拨测计划与压测任务互不阻塞。
- **时间日历**：已从拨测管理拆出为独立页面（「系统 → 时间日历」，`#/calendar`），统一维护节假日/调休单日类型，并展示工作时段、当前时间标签、下次切换倒计时与未来 14 天时段；旧入口 `#/dial-management?tab=calendar` 会自动重定向到 `#/calendar`。
- **模型体验**：文本多轮 + 单图对话，WebSocket 流式输出，停止/重试/清空/复制，逐轮 TTFT/TPOT/TPS/Token/命中率指标，会话历史保存/打开/删除；不计入拨测与压测统计。
- **模块设置**：拨测设置（默认参数/并发/SLO/保留，`#/dial-settings`）、压测设置（上限/任务组/对比阈值/模板/报告保留，`#/stress-settings`）、监测设置（采样/活跃时段/健康阈值/保留/监测目标，`#/monitor-settings`）；各模块设置只作用于本模块。
- **告警与对比**：拨测告警（`#/dial-alerts`）与监测告警（`#/monitor-alerts`）各自独立闭环；压测对比（`#/stress-compare`）支持勾选 2–4 个任务、自动配置归因、复制结论与导出 CSV。
- **系统设置与运维**：只保留平台共性配置——工作时间、通用限制、告警通知（拨测与监测共用 Webhook 渠道）、整包导出（DB+图片）、导入恢复（运行阻塞检查、恢复前自动备份）、按天或一键清理（清理前自动备份）、操作留痕、数据目录占用明细、版本号与数据目录只读展示。
- **全局外壳**：命令面板（`Ctrl/⌘ + K`，页面/操作/模型目标/拨测计划统一检索）、通知中心（异常事件聚合、已读与跳转，与托盘告警同源）、底部后台任务条（压测/任务组/计划拨测/监测进度、取消与跳转）、侧栏折叠与收藏置顶、术语与口径速查抽屉、统一状态语义色与指标卡（口径/样本量/降级标注）。
- **Windows 系统托盘**：见下文「系统托盘」。

## 系统托盘（Windows）

平台是本机服务（仅 `127.0.0.1:8765`），浏览器只是视图；托盘让平台在关闭浏览器后仍常驻可见、可操作、可告警。

- **依赖**：`pystray` + `Pillow`（纯 Python 轮子，已加入 `backend/requirements.txt` 与 `requirements.lock`，无编译、无外网请求）。
- **运行方式**：在 `backend/app/launch.py` 中于 `uvicorn` 启动前，以**同一进程**的后台线程启动托盘图标；`workers=1`、`reload=False` 保持不变，不引入多进程。
- **图标状态**：正常 / 亚健康 / 异常 / 服务不可用（四态，Pillow 动态绘制）；悬停提示形如「模型健康管理系统 · 健康分 92 · 运行中 2 · 监测 12」。
- **右键菜单**：打开平台、打开总览/健康监测/压测与任务组/拨测计划、立即执行计划（子菜单仅列启用中的计划）、停止全部运行任务（需二次确认）、告警通知开关、打开数据目录、打开日志、退出平台（优雅关闭）。
- **主动告警**：目标离线、健康分跌破阈值、压测熔断、计划失败/连续错过；系统气泡通知，同一事件 10 分钟内去重，恢复时补发「已恢复」，告警关闭时只更新图标不弹窗。
- **优雅退出**：托盘「退出平台」设置 `server.should_exit = True`，走正常 lifespan 收尾；`start.bat` / `stop.bat` 行为不变。
- **降级**：非 Windows、无桌面环境、依赖缺失或 `PLATFORM_NO_TRAY=1` 时不启动托盘，只打印一行 `[托盘] 未启用：…`，平台照常启动。
- **可选环境变量**：`PLATFORM_NO_TRAY=1`（禁用托盘）、`PLATFORM_TRAY_NO_ALERTS=1`（启动时默认关闭告警）、`PLATFORM_TRAY_SCORE_THRESHOLD=<数值>`（健康分告警阈值，默认 70）。
- **已知限制**：托盘「停止全部运行任务」会取消压测任务/任务组，并停止运行中的拨测计划当前轮次（计划保持启用，与页面「停止本轮」一致）。计划「累计错过 ≥3」达到阈值后会持续告警直到被重置，可用菜单关闭告警。


## 本地 Mock 服务

`backend/app/mock_vllm.py` 提供可离线运行的 OpenAI 兼容 Mock，用于断网联调与测试（不参与生产）：

```powershell
$env:PYTHONPATH = "$PWD\backend"
$env:MOCK_PORT = "8001"
.\.venv\Scripts\python.exe -m app.mock_vllm
# 在「模型目标」中新增目标，base_url 填 http://127.0.0.1:8001/v1
```

可调环境变量：`MOCK_MODEL`、`MOCK_VERSION`、`MOCK_MAX_MODEL_LEN`、`MOCK_PREFILL_MS`、`MOCK_DECODE_MS_PER_TOKEN`、`MOCK_ERROR_RATE`、`MOCK_NO_USAGE`、`MOCK_NO_CACHED_TOKENS`、`MOCK_OLD_METRICS`、`MOCK_METRICS_PREFIX`、`MOCK_MAX_IMAGES`、`MOCK_STALL_METRICS_MS`；支持流式/非流式、`/version`、`/health`、`/v1/models`、`/tokenize`、`/metrics`（新旧命名）、共享前缀命中计数、多模态 content 校验、排队与 KV Cache 随并发变化、指标抓取超时模拟。

## Windows 免安装绿色包

```powershell
# 1) 联网机器准备 win_amd64 离线 wheel（版本与便携 Python 小版本一致）
python -m pip download -r backend\requirements.lock --dest D:\wheels --only-binary=:all: --platform win_amd64 --python-version 3.12 --implementation cp --abi cp312

# 2) 解压官方 Windows embeddable Python（如 python-3.12.8-embed-amd64）到 D:\python-embed

# 3) 组装绿色包（输出 dist\mhsystem-<version>.zip）
.\scripts\build_package.ps1 -PortablePython D:\python-embed -WheelsDir D:\wheels
```

绿色包结构：`start.bat`、`stop.bat`、`backend/`、`frontend/dist/`、`runtime/python/`（便携 Python + `Lib\site-packages` 离线依赖）、`README.md`、`AGENTS.md`、`data/`（首次启动自动创建）。目标机解压后双击 `start.bat` 启动、双击 `stop.bat` 停止，无需安装 Python/pip/Node，运行期无外网请求。

> 便携 Python 使用官方 embeddable 发行版；脚本会补写 `python*._pth` 的 `Lib\site-packages` 与 `import site`。若打包机与目标机 Python 小版本不一致，wheel ABI 可能不匹配。

## 性能与加载

- 总览、历史与目标详情使用 `/api/dials?view=summary` 和轻量 `latest_dial`，只返回列表展示所需字段；请求明细、诊断、服务端快照等大字段由详情接口按需读取。
- 直接打开或刷新任意页面时先解析路由再渲染，不再先挂载总览；前端会合并同一时刻的相同 GET 请求。
- 实测本机 12 个目标、约 200 条拨测记录下：总览首屏由约 1.37 秒降至约 0.4 秒，其他页面约 0.35–0.6 秒；拨测汇总列表由约 5.6 MB 降至约 133 KB，目标列表由约 188 KB 降至约 16 KB。

## 测试

```powershell
# Windows 原生（PowerShell）
.\.venv\Scripts\python.exe -m pytest            # 全量用例（Mock 服务自动起停，不依赖真实 vLLM）
```

```bash
# Linux / macOS
.venv/bin/python -m pytest
```

测试覆盖：指标分位数/聚合/命中率双口径与降级、vLLM Prometheus 解析与交叉校验、提示词构造（block 对齐/估算/不可行校验）、时间标签与日历边界（含节假日/调休）、启动配置与安全脱敏、Host/端口/令牌防护、迁移回滚与 schema 版本、SQLite 备份与保留策略、仓储 JSON 落库、设置校验、目标脱敏与导入导出原子性、图片库与多模态构造、备份/恢复/清理、拨测计划参数校验与旧周期拨测接口下线、并发拨测、压测全流程（熔断、取消、上下文拒绝、样本量）、任务组矩阵与推荐、监测评分/事件/降采样、拨测计划 CRUD/冲突/暂停恢复/四种调度模式/维护窗口/重试/优先级/取消、异常状态机与历史事件幂等同步、审计/目标变更/基线、报告生成与对比、模型体验会话与 Mock 行为。

前端另提供零依赖冒烟：`node tests/frontend_smoke.mjs --require-browser`（静态约束、全部路由渲染、异常处置、时间日历与设置交互、控制台错误检查）。

## 产品规格与运营闭环

### 核心任务与验收口径

#### 任务 A：首次拨测闭环

运维登记目标 → 探测能力 → 发起单轮拨测 → 看懂延迟、吞吐与缓存命中。

验收要点：
- 无目标时明确引导登记，不堆参数；登记后能探测 `/health`、`/version`、`/metrics`、`/tokenize`、`/v1/models` 与前缀缓存能力。
- 首次拨测成功必须看到 TTFT/TPOT/E2E/TPS/Token 等证据，而不是只显示“成功”；缺失指标显示“—/不可用”并解释原因。
- 流式/非流式、冷热缓存、预热剔除、并发、可选图片要能区分；失败要有错误分类与可操作原因（密钥、模型名、超时、协议不支持等）。
- 命中率双口径：理论口径基于输入 token / `block_size`；实际口径优先响应 `Σcached/Σprompt`，缺失时退 Prometheus 并标注来源，偏差明显时给出提示。

#### 任务 B：建立基线与常态监测

验收要点：
- 监测目标、采样间隔、推理探活、学习期、活跃时段可配置；未配置目标时明确引导去设置，而不是让“开始监测”无响应。
- 冷启动学习期样本不足时不评分、不生成劣化事件；空闲样本（`load_state=idle`）不参与性能评分，无法判断负载时标 `unknown`。
- 健康分由五维构成：可用性 25 / 延迟 25 / 服务端压力 20 / 错误 15 / 吞吐稳定性 15；缺失维度归一化并显式标注，不臆造满分。
- 事件必须带证据、阈值对比、7 天稳健基线（仅工作时段 + 活跃样本）与时间线；样本不足标“样本不足”而非误报。
- 用户能分清“监测事件”“未闭环异常”“原始样本/降采样趋势”，并能导出事件 CSV。

#### 任务 C：容量评估与版本对比

验收要点：
- 压测支持并发 1–200、QPS 限速、ramp-up、时长/请求数上限、流式、预热剔除、错误注入；取消 ≤2 秒；运行中互斥且不污染测量。
- 任务组按参数矩阵（并发 × 输入 × 输出 × 理论命中率）输出最佳/安全并发建议；样本不足或每组低于阈值（单组 ≥30 请求且 ≥100 总请求或 ≥30s）的档位必须给“无效/样本不足”原因，不静默给结论。
- 报告必须自包含 HTML 或 UTF-8 BOM CSV，写明结论、实测值、SLO 对照、数据来源/降级说明；报告写入 `data/reports/` 并可被 `GET /api/reports` 找到。
- 2–4 个任务可对比：配置差异、指标并列、配置归因、复制结论与导出 CSV；同配置匹配不能把参数不同的任务混在一起。
- 熔断与失败明确区分“服务端错误/限流/超时/客户端取消”，并记录触发原因。

#### 任务 D：异常发现与闭环

验收要点：
- 固定生命周期：`open / acknowledged / in_progress / resolved / ignored / false_positive`；关闭必须填 `close_reason`；已关闭不可再静默。
- 复发新开异常并带 `previous_incident_id`；关闭时同步关闭同目标同类型开放事件；离线只保留 1 条开放异常；SLO 连续失败默认 3 次确认，恢复自动收尾。
- 异常详情包含证据、规则建议、7 天基线、目标变更、事件时间线；验证动作写回时间线。
- 告警来源分离：`source=monitor`（监测告警）与 `source=dial`（拨测 SLO 告警）在侧栏各自成页；`#/incidents` 仅作兼容的全局入口。
- 通知走 Webhook 渠道与升级策略，`open/ack/status` 推送，启动回填与静默期不重复推；通知载荷脱敏。
- 已知边界：压测熔断/任务组失败、计划失败、托盘告警目前只进通知，不进入异常闭环；异常验证当前走监测立即采样，不绑定原目标。

#### 任务 E：运营汇报

验收要点：
- 运营报告至少包含 SLA 达成、可用性、MTTR、异常趋势、容量摘要、模型版本对比；支持 `days` 与 `target_id` 过滤。
- 周报/月报导出自动归档 `data/reports/`；报告标明统计窗口、样本量、口径与数据缺失/降级说明。
- 运营页不暴露密钥、请求头或内部堆栈；技术细节可下钻到工程师页面。

### 信息架构与模块边界

侧栏五组（`frontend/dist/js/app.js`）：

| 分组 | 页面 / 路由 | 说明 |
|---|---|---|
| 总览 | 工作台 `#/dashboard`、模型目标 `#/targets`、模型体验 `#/chat` | 工作台只做汇总与导航，不混三模块明细 |
| 拨测 | 拨测总览 `#/history`、拨测任务 `#/dial-management`、拨测告警 `#/dial-alerts`、拨测设置 `#/dial-settings` | 策略、单轮/并发拨测、计划任务、拨测 SLO 异常 |
| 压测 | 压测总览 `#/reports`、压测任务 `#/stress`、压测对比 `#/stress-compare`、压测设置 `#/stress-settings` | 单任务、任务组矩阵、报告、对比 |
| 监测 | 监测总览 `#/monitor`、监测告警 `#/monitor-alerts`、监测设置 `#/monitor-settings` | 采样、健康分、事件、异常闭环 |
| 系统 | 运营报告 `#/operations`、时间日历 `#/calendar`、系统设置 `#/settings` | 平台共性与汇报 |

- 兼容入口：`#/incidents` 保留为全局告警中心，不在侧栏展示；通知/旧链接可通过它进入来源告警。
- **设置边界**：`#/settings` 只放平台共性配置；模块专属参数在各自模块设置页。监测总览当前仍内嵌一份监测配置表单，与 `#/monitor-settings` 存在双入口，后续优化优先收拢为单一真相源。
- **模块独立**：拨测、压测、监测各自有独立总览、历史查询、告警/事件与设置；互不读取彼此数据、互不阻塞；无状态纯函数可复用（如 `planner`、`metrics`、`diagnostics`）。
- **全局外壳**：命令面板（Ctrl/⌘+K）、通知中心、底部后台任务条、侧栏折叠/收藏/最近访问、术语抽屉、`?` 快捷键帮助。

### 关键产品规则

| 主题 | 规则 |
|---|---|
| 指标缺失 | 返回 `null` 并标注原因；不参与健康分计算，不显示为 0 |
| 状态词 | 全站统一：`ok/normal/healthy`、`warn/limited`、`abnormal/unhealthy`、`offline/failed`、`unknown` 等，颜色与文案同源 |
| 拨测分位数 | nearest-rank（`services/metrics.py`），不插值 |
| 命中率 | 理论口径与响应口径分开；优先响应口径，缺失退 Prometheus 并标 `actual_hit_rate_source` |
| 监测健康分 | 五维权重 25/25/20/15/15；缺失维度归一化；空闲样本不参与性能评分 |
| 事件确认 | 默认连续 3 次异常确认（可配）；学习期不告警；恢复自动收尾 |
| 计划 | `interval/daily/weekly/once` + 维护窗口 + 重试 + 优先级 + 生效时段；同目标最多一个启用计划；错过最多补跑一次 |
| 报告 | HTML 自包含、CSV 带 UTF-8 BOM；运营报告自动归档；`GET /api/reports` 可列文件 |
| 权限 | 不做多用户；仅本地令牌 + Host/Origin 校验 + 敏感字段脱敏 + 审计 |
| 数据目录 | 默认 `<repo>/data`；不修改、不提交；备份走 Online Backup API |

### 产品成功指标

- **首次激活**：目标探测成功率、首次成功拨测耗时、首次开启监测/计划率。
- **日常使用**：周活跃本地会话、计划执行次数、拨测/压测/监测使用分布、命令面板使用率。
- **告警闭环**：认领时长/MTTA、MTTR、关闭后验证率、误报率、静默率、复发/重开率。
- **数据信任**：缺失指标占比、降级样本占比、备份成功率、迁移/回滚演练成功率。
- **业务价值**：可用性、SLA 达成率、异常趋势、容量风险数、模型版本对比使用次数。
- **北极星建议**：每周由平台支撑完成的“服务验证或异常处置闭环数”，而不是页面访问量。

### 演进记录与当前优先级

**已完成并保留**：三条独立链路与独立总览/告警/设置；任务组矩阵与最佳并发推荐、HTML/CSV 报告、2–4 任务对比与归因；监测评分/事件/下采样/7 天基线/目标变更/审计/异常生命周期；计划调度；模型体验对话与逐轮遥测、命令面板/通知/任务条/托盘、备份恢复/整包导出、绿色包构建。

**已退役 / 冻结**：
- 多用户角色体系（`roles.js`、角色化 `Dashboard.js`）不再维护；不引入权限角色与角色化页面。
- 独立 Onboarding/Telemetry 页面与 `usage_events` 读写已退役；schema 保留表但不读写。
- 多用户、远程部署、集中管理、移动端全部冻结为“未来战略变更备选”，不纳入当前迭代。

**当前优先级（轻量收拢）**：
1. 统一告警入口与生命周期 KPI 语义；监测配置双入口收拢到单一真相源；SLO/阈值来源可追溯。
2. 运营报告支持更清楚的周期 × 格式组合，并在界面展示 `data/reports/` 归档清单。
3. 工作台从模块导航页升级为“待处理/运行中/最近失败”待办优先级，保持只汇总不混数据。
4. 用现有数据派生轻量上线清单（目标→拨测→策略/计划→监测→告警/报告），不新增复杂引导状态表。
5. 不新增模块；除非能替代既有入口或显著减少维护成本。

### 关键决策与已知待解问题

| 决策 | 结论 | 理由 |
|---|---|---|
| 本地 vs 远程 | 本地优先、单机离线 | 数据不出机器、免部署、可备份；远程与多租户另案 |
| 模块耦合 vs 解耦 | 拨测/压测/监测彻底解耦 | 避免一个模块表/状态阻塞其他模块；各自闭环 |
| 首页职责 | 只做汇总与导航 | 不让工作台变成第四套明细数据源 |
| 监测是否独立 | 独立总览/设置/告警/事件/计划 | 风险发现和拨测验证是不同任务 |
| 健康分口径 | 五维权重 + 缺失维度归一化 + 空闲样本剔除 | 避免空闲时延误报和单一指标绑架健康度 |
| 压测结果可信度 | 任务组矩阵 + 样本阈值 + 明确无效原因 | 小样本不给“最佳并发”假结论 |
| 异常模型 | 固定生命周期 + 关闭原因 + 复发关联 + 来源分离 | 可审计、可复盘、避免告警混在一起 |
| 历史包袱 | 优先删减、兼容入口最小化 | 减少后续迭代耗时与双真相源 |

已知待解：监测总览内嵌配置与监测设置双入口；`#/incidents` 兼容入口仍被首页/通知/旧链接引用；压测“快速对比”与独立对比页双入口；运营报告归档文件缺少 UI 列表与下载入口；压测熔断/计划失败未进入异常闭环；多目标场景下异常验证未绑定原目标/原拨测记录。

## 目录结构

```
backend/app/
  core/         配置、安全中间件、日志脱敏、本地时间、错误模型
  db/           SQLite 单连接封装、顺序迁移与迁移前备份
  repositories/ targets / dials / stress / monitor / plans / chat / settings / images /
                 incidents / audit / target_changes 仓储
  clients/      OpenAI 兼容客户端（流式/非流式/多模态/逐块事件）、接入类型预设（providers.py）、vLLM Prometheus 解析
  services/     目标、拨测、并发拨测、压测引擎、任务组规划、诊断、报告、监测、异常、
                建议/基线/审计、计划、日历、体验对话、模板、维护、设置、备份
  api/          /api/* 路由（含 /api/ws 实时通道与 routes_ops.py 的 P0 运维接口）
  main.py       FastAPI 应用工厂
  launch.py     启动入口（端口占用检测、实例检测、打开浏览器、托盘启动、优雅退出）
  tray.py       Windows 系统托盘（状态轮询、图标、右键菜单、告警去重、降级）
  mock_vllm.py  本地 Mock 大模型服务（断网联调/测试）
frontend/dist/  无构建前端（index.html、styles.css、js/、vendor/）
  js/app.js      全局外壳（侧栏折叠与收藏、顶栏、命令面板、通知中心、后台任务条）
  js/ui.js       设计系统 v2 组件（StBadge/Kpi/PageHead/SectionHead/FilterBar/Callout/Drawer/术语抽屉）
  js/shell.js    命令面板、通知中心、后台任务条与通知派生
  js/views/     17 个页面视图（工作台、模型目标、模型体验、拨测、压测、监测、告警、运营报告、时间日历、设置等）
  js/store.js    全局状态（toast、收藏、通知已读、持久化到 localStorage）
scripts/        start_platform.sh / stop_platform.sh（WSL）与 build_package.ps1（绿色包组装）
start.bat       Windows 启动脚本（便携 Python / .venv / 本机 Python 自动选择）
stop.bat        Windows 停止脚本（按端口/进程命令行结束平台进程并等待端口释放）
tests/          pytest 测试与零依赖前端冒烟（不依赖真实 vLLM）
data/           运行时数据（app.db、backups/、images/、reports/、certs/、logs/），首次启动自动创建
```

## 数据与升级

- 所有运行数据位于 `data/`，升级/重启时保留该目录即可保留目标、历史拨测与图片；升级到 schema v3 时旧版拨测计划会自动转换为「策略 + 多模型计划」（旧每日/一次性计划转为固定间隔并停用，可在计划页重新启用）；升级到 schema v4 时新增异常、事件流、审计、目标变更及计划调度字段，并保留既有数据。
- 迁移前通过 SQLite Online Backup API 自动备份到 `data/backups/pre-migrate-v*.db`；迁移失败自动回滚。
- 每次启动生成 `startup-*.db`，每日首次启动生成 `daily-YYYYMMDD.db`，各类备份保留最近 7 份。
- 禁止直接复制 `app.db` 主文件作为备份（WAL 数据可能未 checkpoint），请使用备份 API 或设置页手动备份。

## 约束与里程碑状态

- 仅绑定 `127.0.0.1`；非回环地址启动即报错退出。
- 单进程单 worker（禁用 reload）：全局压测互斥、拨测计划调度、熔断状态与实时通道状态均保存在进程内存，多 worker 会导致计划重复触发与互斥失效。
- 写请求（`POST/PUT/PATCH/DELETE /api/*`）必须携带启动时注入的 `X-Local-Token`；`Host` 仅允许 `127.0.0.1` / `localhost` 且端口一致。
- 时间统一使用本地 naive ISO8601（`YYYY-MM-DDTHH:MM:SS`）。
- 里程碑：M1 拨测最小闭环、M2 压测/任务组/报告、M3 监测与计划、M4 体验与交付定稿均已实现；本地专业工具 P0 已补齐异常处置、基线/变更/审计与计划调度。后续只做边界内的轻量收拢，当前优先级与冻结范围见上文「产品规格与运营闭环」。
