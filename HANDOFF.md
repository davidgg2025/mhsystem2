# HANDOFF.md —— 给接手这个项目的 AI 的工作协议

> **本文档的读者是 AI。** 项目所有者不写代码，所有开发由 AI 完成；他只靠**你的诚实**和 **`check.py` 的退出码**判断工作真假。

## 0. 一句话现状

`mhsystem` 是**模型运营组件**：辅助模型运营工程师日常工作的本地单机、离线组件（OpenAI 兼容服务的拨测 / 压测 / 常态监测 / 异常闭环 / 报告）。
Python FastAPI + SQLite + Vue 3 + Naive UI 前端（2026-12-25 已完成 Vite + TypeScript + Vue SFC 迁移，视图全部在 `frontend/src/js/views/*.vue`，`frontend/dist` 为构建产物入库），schema v4。当前以**轻量、可维护、快迭代**为第一原则。
前端按「拨测管理 / 压测管理 / 监测管理」三个侧栏模块组织，模块内为横向子页签（总览、策略/告警、执行/测试、记录、数据分析、运营报告、模块设置）；系统设置只放平台共性配置；原独立运营报告入口已移除，运营报告按模块范围展示。

## 1. 铁律（违反任何一条都算失败）

1. **改完必须跑 `python scripts/check.py`，退出码 0 才算完成**（改前端提交前再加 `--full`）。
2. **不许报告"已完成"而没实际运行验证**；未验证/未运行必须明说。
3. **允许一次处理多件事、合并提交**——提交仍是所有者的"撤销键"，提交说明需按事项分类列明改动，保证可整笔回滚或按文件回退。
4. **运行期不加运行负担**：运行期仍只依赖 Python，前端零 CDN、零外链、零联网，运行期不依赖 Node；后端不新增运行时第三方依赖；前端开发期允许 Node + Vite + TypeScript + npm（Vue 3 + ECharts + Naive UI），依赖变更必须更新并提交 `frontend/package-lock.json`，改前端源码后必须重新构建并提交 `frontend/dist/`。
5. **不修改 `data/` 下任何文件**（真实数据）。
6. **碰高风险模块前先读代码再动手**（见第 4 节）。
7. **不确定时先问，不许猜。**
8. **每次迭代必须递增版本号**：改 `backend/app/core/config.py` 的 `VERSION`（0.2.0 → 0.2.1 起每次改动都递增补丁号；有功能变化可递增次版本号），前端通过 `/api/health` 自动跟随，`start.bat` 从该文件读取；打包文件名使用同一版本号，提交前确认版本号已变。
9. **能并行的改动必须并行推进**：互不依赖的模块/任务用并行子代理或并行工作流同时开发，提升开发效率；主控负责切分文件所有权、避免同文件并发写冲突，最后由主控统一构建、跑全量检查并提交。同一文件或相互依赖的改动按顺序合并。

## 2. 轻量迭代协议（2026-12-22 起，为降低每次迭代的时间与 token）

- **功能冻结**：只修 bug、做简化；不新增页面/大弹窗/新配置项。要加功能，先删掉等量复杂度。
- **少读少改**：先看本文件 → 需要时查 `docs/CONTRACTS.md`（详细接口口径，按需读）→ 用 `Grep` 精确定位，只读要改的文件。
- **三级验证**（仍以退出码为准）：
  | 命令 | 何时用 | 耗时 |
  |---|---|---|
  | `python scripts/check.py --quick` | 开发中每次改动后的秒级自检 | 数秒 |
  | `python scripts/check.py` | **提交前必跑**（后端/文档/配置改动） | ~1 分钟 |
  | `python scripts/check.py --full` | **改前端提交前必跑**（含浏览器冒烟） | ~2–3 分钟 |
- **流程**：确认起点通过 → 直接在 `main` 上小改（**不再新建分支**）→ **递增 `VERSION`** → 单测/`--quick` → `check.py`（前端加 `--full`；前端源码改动需 `cd frontend && npm run build` 并提交 `frontend/dist`）→ `git commit` → `git push origin main`。所有改动都进 `main`，不建特性分支。
- **小步标准**：一次可以改多件事，但每件事仍尽量小且边界清晰；改完页面逻辑比改前更简单才算合格。

## 3. 交付汇报格式

```
【改了什么】一句人话说清用户能感知的变化
【动了哪些文件】列出并标风险等级
【验证结果】粘贴 check.py 结论行（项数/退出码）
【怎么自己确认】界面上的操作路径
【回滚方式】git revert -m 1 <merge-sha> 或 git reset --hard <前一提交>
【没做什么】明确没碰的范围
```
禁用措辞："应该可以/理论上没问题/我检查过了"；必须给出具体通过项数与退出码。

## 4. 风险分级（高风险模块先读完再改）

| 风险 | 模块 / 文件 |
|---|---|
| 🔴 高 | `services/stressor.py`（压测引擎）、`services/schedule.py`（计划调度）、`services/monitor.py`（监测/事件）、`services/incidents.py`（异常闭环）、`db/database.py`（单连接+锁） |
| 🟡 中 | `services/dialer.py`、`api/routes.py` / `routes_ops.py`、`frontend/src/js/views/*.vue`（改完必须 `--full`）、`tray.py` |
| 🟢 低 | 纯函数：`metrics.py`、`diagnostics.py`、`recommendations.py`、`planner.py`、`report.py`、`vllm_metrics.py`；文档/样式 |

## 5. 已知架构问题（不要当新 bug 修）

- **控制面与测量面共用事件循环**：新增同步阻塞 IO/重计算必须 `asyncio.to_thread`，否则污染 TTFT/TPOT。
- **三层观测存储未统一**（拨测散列列 / 压测 summary_json / 监测 JSON）；跨链路聚合各自实现，新聚合先看 `services/observation.py`、`operations.py`、`version_compare.py`。
- **`styles.css` 分层堆叠有重复选择器**：改界面优先复用既有 class，不要继续加覆盖层；前端已迁移到 Vite + TypeScript + Vue SFC + Naive UI，新组件样式用 `<style scoped>`，全局遗留重复规则待后续按页面清理（删除前必须实测无视觉回归）。
- **前端迁移已完成**：`frontend/src` 是唯一源码（Vite + TS + Vue SFC + Naive UI，视图在 `src/js/views/*.vue`，壳/状态/接口/共享组件在 `src/js/`），`frontend/dist` 仅作构建产物提交入库，改源码后必须 `npm run build` 并连同产物提交。
- **模型解耦约定**：引擎差异只写在 `backend/app/clients/providers.py`（metrics/tokenize/version/health/扩展参数），客户端与服务层按能力开关与降级；业务代码不要再写 `if vllm` 之类的引擎分支，新增引擎只需补一个 provider 预设。
- **模块设置边界**：模块专属参数（拨测默认值/SLO/保留、压测上限/模板/对比阈值/报告保留、监测采样/阈值/保留/目标）只放在各模块设置页（`ModuleSettings.vue`）；`Settings.vue` 只保留平台共性配置。`PUT /api/settings` 支持局部提交，`default_slo` 按分区合并。
- 异常工单目前只覆盖监测事件 + SLO 看门狗；压测熔断/计划失败已通过 Webhook 直接通知（`notify_event` 事件 `stress` / `plan`，计划失败在恢复或重跑成功前只推一次），但不进入异常工单与告警页（轻量取舍）。

## 6. 硬约束（绝对不能破坏）

仅监听 `127.0.0.1`；单进程单 worker；本地 naive ISO8601；运行期前端零外链/离线（开发期允许 Vite/TS/npm 构建，`frontend/dist` 入库）；WebSocket `/api/ws`（含 Origin+令牌校验）；写请求 `X-Local-Token`；备份走 SQLite Online Backup API；密钥脱敏；schema v4 只追加迁移。详见 `AGENTS.md`。

## 7. 常用命令

```bash
python scripts/check.py --quick     # 秒级自检
python scripts/check.py             # 提交前快检
python scripts/check.py --full      # 全检（改前端提交前）
.venv/Scripts/python.exe -m pytest tests/test_xxx.py -q   # 单模块测试
./start.bat / ./stop.bat            # 启动 / 停止（127.0.0.1:8765）
cd frontend && npm ci && npm run build   # 前端构建（类型检查 + 打包；产物 frontend/dist 需提交）
cd frontend && npm test                  # 前端单元测试（vitest）
git log --oneline -5                # 看最近改动
```
文档：`docs/README.md`（索引）· `docs/CONTRACTS.md`（接口口径详细版）· `docs/MAP.html`（功能地图）· `docs/product/`（边界与取舍）· `docs/ROLLBACK.md`（白话回滚）。

## 8. 和所有者沟通的方式

- 不讲实现细节，讲影响（"导出文件现在会自动归档，不用再怕丢"）。
- 他问"能不能做"时直接回答**能/不能/能但代价是什么**，不要给技术选型题。
- 不要交给他"你自己运行一下看看"的任务——命令你来跑，结果翻译成人话。
