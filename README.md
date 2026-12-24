# 模型健康管理系统（mhsystem）

本地单机、离线运行的大模型服务健康监测平台：面向 OpenAI 兼容服务（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等），覆盖模型目标、拨测、压测、常态监测、告警闭环、运营报告与模型体验。

- **第一用户**：模型运维工程师（持续验证 + 异常处置）。
- **第二用户**：业务负责人（只读运营报告：SLA、可用性、容量、趋势）。
- **产品边界**：本地专业工具；不做多用户权限、远程部署、多租户、多租户 SaaS。
- **技术栈**：FastAPI + SQLite（schema v4，单进程单 worker，仅监听 `127.0.0.1:8765`）+ Vue 3 无构建离线前端（本地 `vendor/`）。

## 文档导航

| 文档 | 内容 |
|---|---|
| [HANDOFF.md](HANDOFF.md) | AI / 开发者开工必读：铁律、轻量迭代流程、风险分级、汇报格式、已知架构问题 |
| [AGENTS.md](AGENTS.md) | 硬性运行约束、模块边界、高频接口口径（自动注入） |
| [docs/README.md](docs/README.md) | 文档索引与维护规则 |
| [docs/CONTRACTS.md](docs/CONTRACTS.md) | 接口与数据口径详细契约 |
| [docs/PRODUCT.md](docs/PRODUCT.md) | 产品定位、用户任务与验收、信息架构、路线图与历史决策 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 现状架构、数据所有权、运行路径、健康度与刷新检查 |
| [docs/DESIGN.md](docs/DESIGN.md) | 设计系统、布局与交互契约、设计取舍 |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | 启动、升级、备份、回滚、排障与绿色包 |

> 本地访问令牌由后端启动时生成并注入 `index.html`，页面内写操作自动携带，无需手工登录。

## 快速开始

### Windows 原生开发（迁移包）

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
.\stop.bat

# 健康检查（PowerShell）
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8765/api/health
```

> `websockets` 为必需依赖（统一实时通道 `/api/ws` 提供压测推送与模型体验流式输出）；缺失时实时功能不可用。

访问地址：<http://127.0.0.1:8765/>。首次启动会在项目根目录创建 `data/`（`app.db`、`backups/`、`images/`、`reports/`、`logs/` 等），升级/重启时保留该目录即可；`data/` 不随源码包分发，也禁止提交到版本库。

### Linux / 云端开发环境（TRAE 云环境、WSL、容器）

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

- 无桌面/无浏览器环境建议设置 `PLATFORM_NO_BROWSER=1`；Linux 上系统托盘自动降级禁用。
- 平台只监听本机回环地址，使用云环境端口转发/预览访问；不要改 `PLATFORM_HOST` 为非回环地址，否则会直接拒绝启动。
- 浏览器冒烟需要环境内有 Chromium（`CHROME_PATH` 可指定路径）；没有时先跑 `--quick` 或默认体检。

### 连接测试用推理服务

推理引擎与大模型权重不随源码包迁移。启动平台后，在「模型目标」中选择接入类型（vLLM / SGLang / Ollama / OpenAI / DeepSeek / 自定义 / 自动识别），把 `base_url` 指向可用的 OpenAI 兼容服务（例如 `http://<vllm-host>:8000/v1` 或 `http://127.0.0.1:11434/v1`），模型名按实际部署填写；`/metrics`、`/tokenize`、`ignore_eos`、`stream_options` 等引擎差异会按接入类型自动开关或降级。

断网联调可使用本地 Mock：

```powershell
$env:PYTHONPATH = "$PWD\backend"
$env:MOCK_PORT = "8001"
.\.venv\Scripts\python.exe -m app.mock_vllm
# 在「模型目标」中新增目标，base_url 填 http://127.0.0.1:8001/v1
```

可调环境变量：`MOCK_MODEL`、`MOCK_VERSION`、`MOCK_MAX_MODEL_LEN`、`MOCK_PREFILL_MS`、`MOCK_DECODE_MS_PER_TOKEN`、`MOCK_ERROR_RATE`、`MOCK_NO_USAGE`、`MOCK_NO_CACHED_TOKENS`、`MOCK_OLD_METRICS`、`MOCK_METRICS_PREFIX`、`MOCK_MAX_IMAGES`、`MOCK_STALL_METRICS_MS`。

参考记录：原 WSL 联调使用 vLLM 0.11.2 + `Qwen2-VL-2B-Instruct-AWQ`，启动参数需包含 `--enable-prefix-caching --enable-prompt-tokens-details`，响应才会返回 `usage.prompt_tokens_details.cached_tokens`。

## 平台功能

前端按「总览 / 拨测 / 压测 / 监测 / 系统」五组导航组织，拨测、压测、监测三条链路互不读取彼此数据、互不阻塞。

- **工作台**：模型目标、监测概览、未闭环告警、最近拨测/压测摘要与模块入口；只做汇总和导航，不混合三模块明细。
- **模型目标**：CRUD、克隆、连通性探测（`/health`、`/version`、`/metrics`、`/tokenize`、`/v1/models`、前缀缓存能力）、一键图片测试、诊断包导出（密钥/敏感头脱敏）、JSON 导入导出（模板、预览、跳过/覆盖、单事务原子写入）。
- **拨测（`#/history` 总览、`#/dial-management` 任务、`#/dial-alerts` 告警、`#/dial-settings` 设置）**：单轮/并发拨测、冷/热缓存场景、流式/非流式、预热剔除、可选多模态图片、理论与实际命中率及偏差、`/metrics` 快照；策略不含模型目标；计划支持间隔/每日/每周/一次性、维护窗口、重试、优先级、生效时段与三种取消方式；同目标最多一个启用计划。
- **压测（`#/reports` 总览、`#/stress` 任务、`#/stress-compare` 对比、`#/stress-settings` 设置）**：并发 1–200、QPS 限速、ramp-up、时长/请求数上限、实时 1 秒桶指标、错误分类、自动熔断、取消 ≤2 秒；任务组参数矩阵（并发 × 输入 × 输出 × 理论命中率）与最佳/安全并发推荐；自包含 HTML / UTF-8 BOM CSV 报告、同配置匹配与 2–4 任务对比、配置归因、复制结论与导出 CSV。
- **监测（`#/monitor` 总览、`#/monitor-alerts` 告警、`#/monitor-settings` 设置）**：按间隔采样 `/health` 与 `/metrics`（可选推理探活、活跃时段）、健康分（可用性 25 / 延迟 25 / 服务端压力 20 / 错误 15 / 吞吐稳定性 15，缺失维度归一化并标注）、状态机（健康/亚健康/异常/离线）、冷启动学习期、异常事件时间线、阈值对比、原始样本与 1 分钟降采样；基于计数器增量派生 QPS/吞吐与 `active/idle/unknown` 负载状态，空闲样本不参与评分。
- **告警处置**：监测告警与拨测告警按来源分栏（旧 `#/incidents` 兼容入口保留），支持认领、处理、解决、忽略、误报、静默与关闭后验证；详情含证据、规则建议、7 天基线、目标变更和事件时间线；关闭必须填写原因，复发新开异常并带 `previous_incident_id`。
- **运营报告（`#/operations`）**：SLA 达成、可用性、MTTR、异常趋势、容量摘要、模型版本对比；运营周报/月报导出并自动归档到 `data/reports/`。
- **模型体验（`#/chat`）**：文本多轮 + 单图对话、WebSocket 流式、逐轮 TTFT/TPOT/TPS/Token/命中率、会话历史；不计入拨测/压测统计。
- **时间日历（`#/calendar`）**：节假日/调休/特殊工作日、工作时段、当前时段标签与倒计时、未来 14 天。
- **系统设置（`#/settings`）**：平台共性配置——工作时间、通用限制、告警通知（Webhook 渠道/投递/升级）、整包导出/导入恢复、数据清理、操作留痕、系统信息；模块专属参数在各自模块设置页。
- **全局外壳**：命令面板（`Ctrl/⌘+K`，页面/操作/模型目标/拨测计划/记录检索）、通知中心、底部后台任务条、侧栏折叠与收藏、术语抽屉、统一状态语义色、加载/空/错误三态。
- **Windows 系统托盘**：同进程后台线程，四态图标、右键菜单、气泡告警与优雅退出；非 Windows/无桌面/缺依赖/`PLATFORM_NO_TRAY=1` 时整体降级。托盘线程不直接操作 asyncio 对象，令牌只在内存。

## 目录结构

```text
backend/app/
  core/         配置与校验、安全中间件、日志脱敏、本地时间、错误模型
  db/           SQLite 单连接封装、顺序迁移与迁移前备份
  repositories/ targets / dials / stress / monitor / plans / chat / settings / images /
                incidents / audit / target_changes（仅数据读写，无业务校验）
  clients/      OpenAI 兼容客户端、接入类型预设 providers.py、vLLM Prometheus 解析
  services/     目标、拨测、压测、任务组、诊断、报告、监测、异常、基线、通知、审计、
                计划、提醒/建议、日历、对话、模板、维护、设置、备份等业务
  api/          routes.py（主接口与 /api/ws）、routes_ops.py（异常/报告/通知/审计等）
  main.py       FastAPI 应用工厂、lifespan、静态托管与令牌注入
  launch.py     启动入口（端口检测、实例检测、浏览器、托盘、优雅退出）
  tray.py       Windows 系统托盘
  mock_vllm.py  本地 Mock 模型服务（断网联调/测试）
frontend/dist/  无构建前端（index.html、styles.css、js/、vendor/）
  js/views/     17 个 ESM 页面视图（工作台、目标、拨测、压测、监测、告警、运营报告等）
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
- 迁移前通过 SQLite Online Backup API 自动备份到 `data/backups/pre-migrate-v*.db`；迁移失败自动回滚。迁移只追加，不修改历史迁移。
- 每次启动生成 `startup-*.db`，每日首次启动生成 `daily-YYYYMMDD.db`，各类备份保留最近 7 份。
- 禁止直接复制 `app.db` 主文件作为备份（WAL 数据可能未 checkpoint），请使用备份 API 或设置页手动备份。
- 整包导出/导入恢复/数据清理均在设置页完成；恢复前自动备份、运行中任务会阻塞。
- 回滚与故障排查详见 [docs/OPERATIONS.md](docs/OPERATIONS.md)。

## 测试与自检

```bash
python scripts/check.py --quick     # 秒级：语法、路由契约、迁移/导入、前端语法
python scripts/check.py             # 提交前快检：+ 升级演练 + 后端全量测试
python scripts/check.py --full      # 合并前全检：+ 浏览器冒烟（需 Chromium）
python -m pytest tests/test_xxx.py -q   # 单模块测试
node tests/frontend_smoke.mjs --require-browser   # 零依赖浏览器冒烟
```

测试覆盖：指标分位数/聚合/命中率双口径与降级、vLLM Prometheus 解析与交叉校验、拨测与并发拨测、压测与任务组、监测评分/事件/降采样、计划调度、异常状态机与历史事件回填、审计/基线/目标变更、通知与升级、运营报告与版本对比、备份恢复清理、模型体验、Mock 行为；前端冒烟覆盖全部路由渲染、异常批量处置、日历、设置交互与控制台错误。

## 性能与加载

- 总览、历史与目标详情使用 `/api/dials?view=summary` 和轻量 `latest_dial`，详情大字段按需读取；前端合并同一时刻的相同 GET 请求。
- 直接打开或刷新任意页面时先解析路由再渲染，不再先挂载总览。
- 实测本机 12 目标、约 200 条拨测：总览首屏约 1.37s → 0.4s，其他页面约 0.35–0.6s；拨测汇总列表 5.6 MB → 133 KB，目标列表 188 KB → 16 KB。

## 约束与里程碑

- 仅绑定 `127.0.0.1`；非回环地址启动即报错退出。
- 单进程单 worker（禁用 reload）：压测互斥、计划调度、熔断与实时通道状态保存在进程内存。
- 写请求（`POST/PUT/PATCH/DELETE /api/*`）必须携带启动时注入的 `X-Local-Token`；`Host` 仅允许 `127.0.0.1` / `localhost` 且端口一致。
- 时间统一使用本地 naive ISO8601（`YYYY-MM-DDTHH:MM:SS`）。
- 前端零构建、离线可用、不引入 CDN/新依赖；状态筛选写回 hash 用 `replaceState`。
- 里程碑：M1 拨测闭环、M2 压测/任务组/报告、M3 监测与计划、M4 体验与交付均已完成；P0 异常处置、基线/变更/审计与计划调度已落地。后续只做轻量优化与边界内收敛，范围见 [docs/PRODUCT.md](docs/PRODUCT.md)。
