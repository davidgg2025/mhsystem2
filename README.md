# 模型运营组件（mhsystem）

> 面向**模型运营工程师**的本地单机、离线组件，用于辅助模型运营项目组日常运营工作（OpenAI 兼容服务的拨测 / 压测 / 常态监测 / 异常闭环 / 报告）。内部标识与数据路径仍保留 `mhsystem`。
>
> **新接手请先读**：[开发指南](DEVELOPMENT-GUIDE.md)（产品 → 设计 → 开发 → 验证 → 上线全流程规范）· [文档索引](docs/README.md)（该读哪份文档）· [回滚说明](docs/ROLLBACK.md)（出问题怎么退回去）。
> AI 开发必读：[HANDOFF.md](HANDOFF.md)（工作铁律与汇报格式）。

本仓库包含：

- **平台后端**：FastAPI + SQLite（WAL），单进程单 worker，仅监听 `127.0.0.1:8765`。
- **平台前端**：Vue 3 + Naive UI + ECharts，开发期用 Vite + TypeScript + Vue SFC 构建（源码在 `frontend/src`，构建产物 `frontend/dist` 提交入库），由后端直接托管；运行期零外链、离线可用、不依赖 Node。
- **测试目标模型**：平台面向标准 OpenAI 兼容接口（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等均可接入，差异由接入类型预设自动处理）；**推理引擎运行环境与大模型权重不随本源码包迁移**，需在目标环境单独部署或复用已有服务。

> 本地访问令牌由后端启动时生成并注入 `index.html`，页面内写操作自动携带，无需手工登录。

## Windows 原生开发（迁移包）

前置要求：Python 3.12 及以上（64 位，当前验证环境为 3.14.3）；改动前端源码还需 Node.js 20.19+ 与 npm（仅开发/构建期需要，运行平台不需要 Node）。运行期依赖版本见 `backend/requirements.lock`（便携包只装这份，不含测试依赖）；开发与测试环境安装 `backend/requirements-dev.txt`（额外含 pytest），国内网络可使用镜像源（如 `-i https://mirrors.aliyun.com/pypi/simple/`）。

```powershell
# 在解压后的项目根目录（PowerShell）
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt

# 安装前端开发期依赖并构建（改 frontend/src 后必做，frontend/dist 需随源码一起提交）
cd frontend
npm ci
npm run build
cd ..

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
.venv/bin/python -m pip install -r backend/requirements-dev.txt

# 前端开发期依赖与构建（Node 20.19+；改 frontend/src 后重跑，frontend/dist 入库）
(cd frontend && npm ci && npm run build)

# 自检（不需要真实 vLLM；--full 额外需要 Chromium）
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

- **工作台（首页）**：以「今日运营待办」为核心，统计待处置告警（监测 / 拨测分列）、监测待关注目标、失败拨测记录、压测异常任务（失败/熔断/中断）与运行中任务（压测 + 拨测计划 + 监测，取自 `/api/running`），点击直达对应模块页签；任一接口失败只降级对应部分；并保留「拨测管理 / 压测管理 / 监测管理」三个模块入口卡片，快捷入口对齐各模块实际页签（策略、执行/测试、计划、记录、告警、数据分析、运营报告）。
- **三个独立模块与横向子页签**：左侧导航为**拨测管理 / 压测管理 / 监测管理**三个模块入口，模块内顶部为固定顺序的横向子页签（窄屏可横向滚动）：拨测管理 = 拨测总览 / 拨测策略 / 拨测测试 / 拨测计划 / 拨测记录 / 拨测告警 / 数据分析 / 运营报告 / 拨测设置；压测管理 = 压测总览 / 压测策略 / 执行压测 / 压测记录 / 数据分析 / 运营报告 / 压测设置；监测管理 = 监测总览 / 监测告警 / 数据分析 / 运营报告 / 监测设置。旧路由（`dial-management`、`stress`、`stress-compare`、`operations`、`history?open=`、`reports?compare=` 等）自动兼容跳转到对应新页签；拨测、压测、监测模块互不读取彼此数据、互不阻塞，历史查询与告警各自独立。
- **模型解耦**：接入类型预设（`backend/app/clients/providers.py`）统一声明各引擎的 metrics / tokenize / version / health / 扩展请求参数能力；未知参数 400 自动剥离重试，usage 缓存字段兼容 OpenAI / DeepSeek 等口径，无 `/health` 或 `/metrics` 的服务优雅降级不误报。
- **运营报告（按模块）**：原独立运营报告入口已移除，改为三个模块内各自的「运营报告」页签（`#/dial-operations`、`#/stress-operations`、`#/monitor-operations`），只展示本模块数据：拨测（今日拨测成功率/最差 TTFT P95/平均每卡吞吐、SLA 达成、拨测异常趋势、容量摘要）、压测（最近任务数/异常任务/最佳推荐并发、容量摘要）、监测（目标在线率、近 7 天监测新增异常、平均健康分、运营概览、可用性、监测异常趋势）；均支持运营周报/月报导出并自动归档到 reports 目录，支持一键「生成今日简报」（HTML + CSV 归档 `data/reports/mh-ops-brief-YYYYMMDD.*`，可选通过现有 Webhook 渠道推送纯文本摘要），工作时段开始后每日自动生成一次。
- **数据分析**：拨测数据分析（`#/dial-analysis`，24 小时/7 天/全部范围的 KPI、成功率与 TTFT 双轴趋势、按目标聚合表现、模型版本对比）、压测数据分析（`#/stress-analysis`，2–4 个任务横向对比、配置归因、复制结论与导出 CSV）、监测数据分析（`#/monitor-analysis`，健康分对比柱图、五维评分对比、事件类型分布）。模块页签已固定在页顶并承担页面标题，各模块页头不再重复显示同名大标题（仅保留说明与操作），页头也不再放置跨页签导航按钮，执行页只保留执行区与结果区，重复摘要与重复操作已收敛。
- **模型目标**：CRUD、克隆、连通性探测（`/health`、`/version`、`/metrics`、`/tokenize`、`/v1/models`、前缀缓存能力探测）、一键图片测试、诊断包导出（密钥/敏感头脱敏）、Excel（.xlsx）/ CSV 表格与 JSON 导入导出（含表格示例模板、预览、跳过/覆盖、单事务原子写入；旧版 .xls 需先另存为 .xlsx/.csv）。
- **拨测策略 / 拨测测试**：拆为「拨测策略」（`#/dial-strategies`）与「拨测测试」（`#/dial-test`）两个页签，均以**拨测策略库**为中心：策略库可直接「新增拨测策略」并在弹窗内完整维护请求模式、输入/输出、temperature、并发、输出控制、缓存场景与命中率、block、预热、多选/上传图片等全部参数，也可选用/编辑/删除（被计划引用时阻止删除）；策略只保存参数、不绑定具体模型。**策略页不直接配置参数**，点「选用」直接带策略跳到拨测测试页；拨测测试页只保留「选择目标 → 选择策略 → 开始拨测」执行区（含上下文校验与执行摘要），单轮拨测（冷/热/目标命中率场景、流式/非流式、**并发拨测 1–50**、预热剔除、可选图片库多模态请求、理论与实际命中率及偏差、`/metrics` 全量指标快照）结果展示在执行区下方。拨测总览（`#/history`）与拨测记录（`#/dial-records`）分页签展示 KPI/趋势与历史明细。
- **压测策略 / 执行压测**：拆为「压测策略」（`#/stress-strategies`）与「执行压测」（`#/stress-run`）两个页签，以**压测策略库**（原任务模板）为中心：内置快速体检/容量评估矩阵/缓存命中率验证/基线对比，支持直接新增多个自定义策略、完整修改与复制/删除。**所有压测参数统一在策略「新增 / 编辑」弹窗维护**（档位、运行规模、请求模式、QPS、斜坡、超时、预热、Block、temperature、图片库、数据集、自动熔断），策略页点「选用」直接跳到执行压测页（记住上次选用），**策略页不直接配置参数**，执行压测页只保留「选择目标 → 选择/选用策略 → 启动」执行区与档位预览；压测总览（`#/reports`）与压测记录（`#/stress-records`）分页签展示概览与历史明细。压测策略不再区分“单任务 / 任务组”两种模式：各档位（并发、输入、输出、命中率）填单值即单次压测，任一档位填多个值（逗号分隔）或重复次数 > 1 时自动展开为参数矩阵并给出推荐并发；支持按时长或按请求数运行（矩阵下每档单独计数），结果与实时曲线展示在执行区下方。并发 1–200、QPS 限速、ramp-up、时长/请求数上限、1 秒桶实时指标（QPS/TPS/成功率/P50-P95-P99）、错误分类、自动熔断（成功率/429/5xx/超时/连续连接失败）、取消 ≤2 秒、样本量与降级标注、服务端指标对齐与中文诊断（服务端直方图交叉参考、请求构成、block_size 自动核对、进程资源/重启、HTTP 层状态与指标覆盖范围；缺失吞吐 gauge 时由计数器派生服务端吞吐）。
- **任务组（参数矩阵）**：并发 × 输入 × 输出 × 理论命中率笛卡尔积展开、子任务数与预计请求数/时长预估、顺序执行与冷却、失败策略、最佳并发/最大安全并发/吞吐拐点/每卡推荐、每档最小样本量校验与可选重复次数。
- **报告与历史对比**：自包含 HTML（内联样式与 SVG）+ UTF-8 BOM CSV、每卡吞吐、双口径命中率与来源、诊断与推荐、样本量；同目标 2–4 个任务指标并列对比并提示配置差异；一键复跑与「按此配置新建」。
- **常态监测**：按间隔采样 `/health` 与 `/metrics`（可选低频推理探活、活跃时段）、健康分（可用性 25/延迟 25/服务端压力 20/错误 15/吞吐稳定性 15，缺失维度归一化并标注）、状态机（健康/亚健康/异常/离线）、冷启动学习期、异常事件时间线、阈值对比、原始样本与 1 分钟降采样分层保留；结合调用量分析——用相邻样本的请求/Token 计数器增量派生 QPS、生成 token/s 与空闲标注（`active`/`idle`/`unknown`），稳定性维度在 vLLM 未提供吞吐 gauge 时改用派生吞吐历史，空闲样本不参与评分；监测总览按「整体概览 → 目标卡片 → 当前状态与评分依据（五维 + 阈值）→ 全宽趋势分析（健康分 + 服务端指标全览）→ 异常事件时间线」组织：顶部紧凑概览条展示运行状态、采样参数与目标/健康/需关注/学习中/未恢复事件/最近采样统计；可趋势化的关键指标（并发/排队/KV Cache、TTFT/ITL/E2E 均值与 P95、TPOT、Token 构成、前缀缓存命中率、累计计数、HTTP 与进程资源、引擎休眠）随所选时间范围绘制趋势图，指标名称旁带问号释义，已配置的健康阈值在图中以虚线标出；另保留直方图分位数、分组与缓存/进程/HTTP 原始摘要（实例级口径）。
- **告警处置工作台**：告警按来源分栏（监测告警 / 拨测告警，`/api/incidents?source=monitor|dial`），各自独立筛选、认领、处理、解决、忽略、误报、静默与验证；详情抽屉展示证据、规则建议、7 天基线（监测告警）、目标变更和事件时间线，所有处置动作写入审计。启动时会把尚未关联的历史开放监测事件幂等同步为异常。
- **拨测计划**（`#/dial-plans`）：拨测管理模块内的独立页签（旧 `#/dial-management?tab=plans` 自动跳转）。计划支持固定间隔、每日、每周、一次性四种模式，可关联多个模型目标并限定生效时段；P0 新增维护窗口、有限重试、优先级调度，以及停止本轮/暂停/停止并禁用三种取消方式。同一模型最多出现在一个启用计划内；每轮对每个关联模型依次执行并分别记录执行历史（含目标名、尝试次数与取消信息），重叠跳过、错过不补（记录 missed）、不在生效时段旁路跳过并记录原因、重启自动接续、暂停/恢复/立即执行；拨测计划与压测任务互不阻塞。
- **时间日历**：已从拨测管理拆出为独立页面（「系统 → 时间日历」，`#/calendar`），统一维护节假日/调休单日类型，并展示工作时段、当前时间标签、下次切换倒计时与未来 14 天时段；旧入口 `#/dial-management?tab=calendar` 会自动重定向到 `#/calendar`。
- **模型体验**：文本多轮 + 单图对话，WebSocket 流式输出，停止/重试/清空/复制，逐轮 TTFT/TPOT/TPS/Token/命中率指标，会话历史保存/打开/删除；不计入拨测与压测统计。
- **模块设置**：拨测设置（默认参数/并发/SLO/保留，`#/dial-settings`）、压测设置（上限/任务组/对比阈值/报告保留，`#/stress-settings`；压测策略在「压测策略」页签维护）、监测设置（采样/活跃时段/健康阈值—KV Cache、排队、运行中、TTFT、ITL、E2E 与前缀缓存命中率/保留/监测目标，`#/monitor-settings`）；各模块设置只作用于本模块。
- **告警与对比**：拨测告警（`#/dial-alerts`）与监测告警（`#/monitor-alerts`）各自独立闭环，告警处置统一从模块告警页进入（`#/incidents` 保留为兼容入口）；监测配置统一在 `#/monitor-settings` 维护；压测对比升级为压测「数据分析」页签（`#/stress-analysis`，旧 `#/stress-compare` 与 `#/reports?compare=ids` 深链自动跳转），支持勾选 2–4 个任务、自动配置归因、复制结论与导出 CSV；拨测/监测也各有独立「数据分析」页签。
- **演示模式 / 生产模式**：系统设置首屏可切换运行模式；演示模式使用独立 `data/demo/` 数据作用域并预置模型目标、拨测策略/计划/记录、压测任务与报告、监测样本/事件、告警异常、体验会话与运营周报，计划默认暂停且不会主动发起真实请求；顶部栏与侧栏显示“演示模式”标识，支持一键重置演示数据，切回生产模式后生产数据不受影响。
- **系统设置与运维**：只保留平台共性配置——工作时间、通用限制、告警通知（拨测与监测共用 Webhook 渠道）、整包导出（DB+图片）、导入恢复（运行阻塞检查、恢复前自动备份）、按天或一键清理（清理前自动备份）、操作留痕、数据目录占用明细、版本号与数据目录只读展示。
- **全局外壳**：命令面板（`Ctrl/⌘ + K`，页面/操作/模型目标/拨测计划统一检索）、通知中心（异常事件聚合、已读与跳转，与托盘告警同源）、底部后台任务条（压测/任务组/计划拨测/监测进度、取消与跳转）、侧栏折叠与收藏置顶、术语与口径速查抽屉、统一状态语义色与指标卡（口径/样本量/降级标注）。
- **Windows 系统托盘**：见下文「系统托盘」。

## 系统托盘（Windows）

平台是本机服务（仅 `127.0.0.1:8765`），浏览器只是视图；托盘让平台在关闭浏览器后仍常驻可见、可操作、可告警。

- **依赖**：`pystray` + `Pillow`（纯 Python 轮子，已加入 `backend/requirements.txt` 与 `requirements.lock`，无编译、无外网请求）。
- **运行方式**：在 `backend/app/launch.py` 中于 `uvicorn` 启动前，以**同一进程**的后台线程启动托盘图标；`workers=1`、`reload=False` 保持不变，不引入多进程。
- **图标状态**：正常 / 亚健康 / 异常 / 服务不可用（四态，Pillow 动态绘制）；悬停提示形如「模型运营组件 · 健康分 92 · 运行中 2 · 监测 12」。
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

> 便携 Python 使用官方 embeddable 发行版；脚本会补写 `python*._pth` 的 `..\..\backend`、`Lib\site-packages` 与 `import site`（`._pth` 会开启隔离模式并忽略 `PYTHONPATH`，因此必须把包内 `backend` 写入 `._pth`）。若打包机与目标机 Python 小版本不一致，wheel ABI 可能不匹配。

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

## 目录结构

```
backend/app/
  core/         配置、安全中间件、日志脱敏、本地时间、错误模型
  db/           SQLite 单连接封装、顺序迁移与迁移前备份
  repositories/ targets / dial_records / stress / monitor / plans / chat / settings / images /
                 incidents / audit / target_changes / usage 仓储
  clients/      OpenAI 兼容客户端（流式/非流式/多模态/逐块事件）、接入类型预设（providers.py）、vLLM Prometheus 解析
  services/     目标、拨测、并发拨测、压测引擎、任务组规划、诊断、报告、监测、异常、
                建议/基线/审计、计划、日历、体验对话、压测策略、维护、设置、备份
  api/          /api/* 路由（含 /api/ws 实时通道与 routes_ops.py 的 P0 运维接口）
  main.py       FastAPI 应用工厂
  launch.py     启动入口（端口占用检测、实例检测、打开浏览器、托盘启动、优雅退出）
  tray.py       Windows 系统托盘（状态轮询、图标、右键菜单、告警去重、降级）
  mock_vllm.py  本地 Mock 大模型服务（断网联调/测试）
frontend/       前端工程（Vite + TypeScript + Vue SFC + Naive UI）
  index.html     Vite 入口模板（保留 __LOCAL_TOKEN__ 注入位与首屏主题脚本）
  src/          前端源码（Vite + TS + Vue SFC + Naive UI：main.ts、App.vue、js/views/*.vue 与 js/ 共享模块）
  dist/         构建产物（index.html + assets/，需提交入库；运行期由后端直接托管）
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
- 里程碑：M1 拨测最小闭环、M2 压测/任务组/报告、M3 监测与计划、M4 体验与交付定稿均已实现；本地专业工具 P0 已补齐异常处置、基线/变更/审计与计划调度。后续 P1/P2 范围见 [`docs/product/ROADMAP.md`](docs/product/ROADMAP.md)，不在本次实现范围。
