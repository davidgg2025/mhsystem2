# HANDOFF — 给 AI / 接手者的开工说明

> 每次接手先读本文件，再按需查 [docs/CONTRACTS.md](docs/CONTRACTS.md)、[docs/PRODUCT.md](docs/PRODUCT.md)、[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)、[docs/DESIGN.md](docs/DESIGN.md)、[docs/OPERATIONS.md](docs/OPERATIONS.md)。文档索引见 [docs/README.md](docs/README.md)。

## 0. 一句话现状

本地单机、离线运行的 OpenAI 兼容大模型服务健康监测平台：已跑通「目标 → 拨测/压测 → 常态监测 → 异常闭环 → 运营报告」；拨测、压测、监测已按模块解耦，前端 17 个视图无构建离线运行。当前阶段以**轻量、解耦、减少历史包袱、降低迭代耗时**为原则做收敛，不再堆新模块。

- 产品定位与边界：[docs/PRODUCT.md](docs/PRODUCT.md)
- 接口/数据口径：[docs/CONTRACTS.md](docs/CONTRACTS.md)
- 架构与健康度：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 设计与交互规范：[docs/DESIGN.md](docs/DESIGN.md)
- 启停/升级/备份/回滚：[docs/OPERATIONS.md](docs/OPERATIONS.md)

## 1. 铁律（来自实测教训）

1. 不碰 `data/` 里的真实数据，不提交 `data/`。
2. 不要直接复制 `app.db` 主文件当作备份（WAL 模式会漏数据），统一走 SQLite Online Backup API。
3. 前端零构建、离线可用，不新增 CDN、npm 或第三方运行时依赖。
4. 不新增“角色”体系（对应 `roles.js` / `Dashboard.js` 的设计已退役）；当前只面向单一本机运维者 + 只读报告。
5. 写接口必须走 `async def`；任何同步阻塞（`sqlite3.connect`、`urllib.request`、大文件读写/哈希、图像编码、`kill()`/`wait()`）必须 `await asyncio.to_thread(...)`。TTFT/TPOT 对共享事件循环上的阻塞极其敏感。
6. 数据库迁移只追加（`MIGRATIONS` 列表顺序追加），绝不改历史迁移；启动、迁移前、手动备份、整包导入前都要可恢复。
7. 时间统一本地 naive ISO8601（`YYYY-MM-DDTHH:MM:SS`），不用 UTC/时区偏移。
8. 写前端交互前先读 [docs/DESIGN.md](docs/DESIGN.md) 和样式变量；优先复用 `js/ui.js`、`components.js`、现有 class，不造覆盖层。
9. 离线/无网环境、非技术用户视角优先：错误提示要包含原因 + 建议 + 重试入口，不能让页面空白或按钮无响应。
10. 升级、回滚、热修前先看 [docs/OPERATIONS.md](docs/OPERATIONS.md)；改动先形成最小方案，确认后再动文件。

## 2. 轻量迭代协议

### 标准节奏（六步）

1. **对齐目标和验收**：先说明要改什么、不改什么、怎么验证；需求不清先确认（AskUserQuestion / 明确假设）。
2. **只查”必改文件 + 最关键调用点”**：用 Glob / 精确符号 Grep / Read 定向读，避免全库泛读。
3. **选最小可行方案**：能复用不新增，能删的不加，能改 1 个文件不拆 3 个；不顺手重构。
4. **最小改动 + 局部复核**：编辑后只 `Read` 被改区域确认上下文与引号/缩进；前端改动先 `node --check`。
5. **分层验证**：
   - 只改文档：检查链接/路径/命令是否有效，运行 `git diff --check` 与文档自检；
   - 改后端：跑相关 pytest，必要时 `python scripts/check.py`；
   - 改前端：`node --check` + 相关 pytest / `scripts/check.py --full`（浏览器冒烟）；
   - 改迁移/备份/安全/WS/压测：必须跑全量 `scripts/check.py`，必要时加回归用例。
6. **简短交付汇报**：改了什么、验证结果、未验证项/假设、下一步；提交按”一件事一个 commit”。

### 禁止事项

- 不凭猜测修改无关模块，不扩范围，不顺手重命名/重构。
- 不把 `data/`、临时文件、调试输出提交进仓库。
- 不引入新依赖；确需引入先说明理由并确认。
- 不跳过质量门禁；安全与数据完整性优先于速度。
- 不在文档里写易漂移的行号；引用模块/函数/接口/测试名即可。

### 关键质量门（当前版本）

| 门 | 要求 | 校验 |
|---|---|---|
| 路由一致 | 所有前端 hash 路由都能命中后端路由 | `test_frontend_routes.py` |
| 单 worker / 安全 | 仅回环、Host 校验、写请求令牌、WS 同源 | `scripts/check.py` + pytest |
| 同步阻塞 | 新代码不得在事件循环中做同步 I/O | 代码审查 + check.py |
| 错误三态 | 页面有 loading / empty / error（原因 + 建议 + 重试） | `scripts/check.py --full` + 人工 |
| 数据可恢复 | 迁移、备份、回滚可演练 | `scripts/upgrade_check.py` / `scripts/check.py` |
| 视觉一致 | 复用既有组件/变量；状态词与语义色统一 | `node --check` + 浏览器冒烟 + 截图复核 |

## 3. 风险分级与必做动作

| 级别 | 改动示例 | 必做动作 |
|---|---|---|
| 低 | 文案、样式、只读展示、纯文档整理 | 语法检查 + 相关测试；文档整理跑链接/命令自检 |
| 中 | 单个接口/页面逻辑、筛选/导出、无迁移的表读写、单个模块设置项 | 相关单模块 pytest + 前端语法检查；涉及前端跑相关页面冒烟 |
| 高 | 数据库迁移、备份恢复、认证/令牌、WebSocket、压测并发、时间/调度、异常状态机 | 全量 `scripts/check.py`，必要时补回归用例；失败立即回滚并汇报 |
| 禁止 | 修改 `data/`、直接删表、改历史迁移、绕过安全校验、引入新依赖、扩多用户/远程 | 不做；确需先停下确认 |

## 4. 交付汇报格式

每次改动完成后给用户一段简短说明：

- **改了什么**：按模块列 1–5 条，附文件链接。
- **为什么**：对应产品/架构/风险点，一句话。
- **验证结果**：实际运行的命令与结果；未验证项明确写“未验证”。
- **风险/回滚**：高风险改动说明回滚方式（见 OPERATIONS）。
- **下一步**：最多 3 条，不替用户擅自扩大范围。

## 5. 当前已知架构问题（详见 ARCHITECTURE）

1. 观测数据现有 `monitor_samples`（原始）与 `monitor_rollups`（1 分钟降采样）两套存储，历史兼容的 `/api/targets/{id}/observation` 已移除；新功能不要再引入第三套样本表。
2. `incidents` 表覆盖监测 + 拨测 SLO 两类来源；压测熔断/任务组失败、计划失败、托盘告警仅走通知，不进入异常闭环。
3. `styles.css` 体量大、存在历史增量样式层；新页面优先复用，不再新增覆盖层。
4. 异常回归验证当前只做监测立即采样，不绑定原目标/原拨测记录；多目标时可能验证错对象。
5. `usage_events` 表为早期埋点预留；当前已退役，不读写、不删表（schema v4 约定）。
6. 前端无独立组件测试，视觉回归主要靠浏览器冒烟与截图；文档已改为模块/接口/命令引用，避免行号漂移。

## 6. 首轮已知修复经验

- **离线并发**：离线探测与推理并发需限制在 2，避免与控制面/测量面争抢模型资源；手动探测返回 `offline=true`、`recovery_ingest=true` 等状态。
- **同步阻塞**：压测主循环里的同步 IO 与事件循环阻塞是 TTFT/TPOT 污染源；一律 `to_thread`。
- **缺指标口径**：缺失指标返回 `null`；实际命中率响应口径优先，否则 Prometheus 口径并标 `actual_hit_rate_source`。
- **状态标准化**：前端状态词与语义色全站统一（`abnormal`/`unhealthy`），不要各页自定义。
- **计划与时间**：每日/每周计划按本地工作时段 + 日历判断，跨节假日窗口可能不跑；错过最多补跑一次。
- **启动复位**：每次启动将 `running/pending` 压测任务置 `failed`，进行中的拨测/压测动作以“服务重启/被取消”收尾。

## 7. 常用命令与快速定位

```bash
python scripts/check.py --quick     # 秒级：语法/路由/迁移/导入
python scripts/check.py             # 快检：+ 升级演练 + 后端全量测试
python scripts/check.py --full      # 全检：+ 浏览器冒烟（需 Chromium）
python -m pytest tests/test_xxx.py -q
node tests/frontend_smoke.mjs --require-browser
```

| 想改什么 | 先看哪里 |
|---|---|
| 页面入口 / 路由 | `frontend/dist/js/app.js`、对应 `js/views/*.js` |
| 设计系统 / 组件 | `js/ui.js`、`components.js`、`styles.css` 变量 |
| 后端入口 / 中间件 / lifespan | `backend/app/main.py`、`core/config.py`、`core/security.py` |
| 数据表 / 迁移 | `backend/app/db/migrations.py`、`repositories/*.py` |
| 业务逻辑 | `backend/app/services/*.py`；供应商差异在 `clients/providers.py` |
| 接口 / 错误格式 | `backend/app/api/routes.py`、`routes_ops.py`、`core/errors.py` |
| 测试 | `tests/`；前端冒烟 `tests/frontend_smoke.mjs` |
| 启动 / 托盘 | `backend/app/launch.py`、`tray.py` |
| 自检 / 升级演练 | `scripts/check.py`、`scripts/upgrade_check.py` |
| 校验/修复 | `scripts/validate_*.py`、`scripts/fix_*.py`（优先用模块化脚本，不在命令行贴长脚本） |

## 8. 沟通方式

- 对用户：中文、简洁、先结论后证据；涉及操作说明给出 Windows PowerShell / Linux bash 两种命令；主动说明“未验证项”。
- 对代码：注释只在逻辑不自明时写；不添加无用 docstring/类型标注；不扩大改动范围。
- 不确定时：停下来提问或给出两个明确选项，不猜测用户意图。
