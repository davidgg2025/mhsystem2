# mhsystem 项目开发指南

> 读者：项目所有者（判断价值、验收结果）+ 接手的 AI（执行开发）。
> 随手的约定看 `HANDOFF.md` 与 `AGENTS.md`；接口细节查 `docs/CONTRACTS.md`。本文件只讲整体怎么运转。

## 0. 三十秒理解

- **是什么**：模型运营组件（`mhsystem`）——辅助模型运营工程师日常工作的本地单机、离线组件。面向 OpenAI 兼容服务（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等）做拨测、压测、常态监测、异常闭环与报告留存。
- **不是什么**：不是远程监控平台、不是多租户 SaaS、不是团队协作系统。**本地专业工具**边界已定：用户权限、远程部署、多租户不做；Webhook 通知、本地审计、SLA 报告做。
- **技术底座**：FastAPI + SQLite（单连接）+ Vue 3 全局构建（无构建步骤、无 CDN）+ 离线 vendor。schema v4。
- **环境**：Python 3.12+（项目 `.venv`）、Node.js（前端语法/冒烟）、Git for Windows。安装与启动见 `README.md`。
- **质量基线**：以 `python scripts/check.py [--quick|--full]` 的退出码为准，文档不写死用例数。

## 1. 结构与职责（详见 `AGENTS.md` 模块表）

```
backend/app/   core(配置/安全/时间/错误) · db(单连接+迁移) · repositories · clients · services · api · main · tray · launch
frontend/dist/ index.html · styles.css(唯一设计令牌) · vendor/ · js/(app/api/ui/shell/store/utils + views/*)
tests/         pytest(不依赖真实 vLLM) · frontend_smoke.mjs(Chromium CDP) · test_frontend_routes.py(前端↔后端路由契约)
docs/          README(索引) · CONTRACTS(接口口径详细版) · MAP.html · ROLLBACK.md · product/(边界/路线/设计取舍)
```

## 2. 工作流程（轻量迭代版）

1. **接收需求**：一句话说清"用户能感知的变化"；产品边界冲突直接说明不做。
2. **定位**：先查 `docs/MAP.html` 或模块表，只读本次要改的文件；不顺手重构。
3. **设计**：默认选最简单方案；不新增页面/弹窗/配置项，优先复用既有组件与口径。
4. **开发**：一事一分支；小改（尽量 ≤3–5 个文件）；保持口径统一（缺失为 `null` 不冒充 0）。
5. **验证**：开发中 `check.py --quick`；提交前 `check.py`；改前端合并前 `check.py --full`；必要时单测 + 页面实测。
6. **提交与上线**：`--no-ff` 合并 master；升级保留 `data/`；回滚见 `docs/ROLLBACK.md`。

## 3. 质量门禁（DoD）

- `check.py` 退出码 0；新逻辑有对应单测（happy path + 边界 + 错误路径）。
- 前端改动：无控制台错误、无 `.alert-danger`、关键页面渲染正常（`--full` 冒烟）。
- 安全红线：仅回环监听、写请求令牌、WebSocket Origin+令牌、密钥/请求头脱敏、SQL 参数化、SQLite Online Backup。
- 不碰 `data/`、不新增依赖、不改历史迁移。

## 4. 常见改动在哪

| 想改什么 | 入口文件 |
|---|---|
| 页面/交互 | `frontend/dist/js/views/<Page>.js` + 复用 `js/ui.js`/`components.js` 与 `styles.css` 既有 class |
| 样式/主题 | `frontend/dist/styles.css` 顶部 `:root` 令牌（唯一来源，禁止行内色值） |
| 接口 | `backend/app/api/routes.py`（主）/ `routes_ops.py`（异常/报告/通知/审计） |
| 业务口径 | `backend/app/services/*`；指标口径在 `metrics.py`、`observation.py`、`operations.py` |
| 前端调用 | `frontend/dist/js/api.js`（自动带令牌、GET 合并）；写路径需命中后端路由（契约测试会检查） |
| 文档 | 根目录 `HANDOFF.md` / `AGENTS.md` / 本文件；详细口径 `docs/CONTRACTS.md` |

## 5. 上线与回滚

- 日常：`start.bat` / `stop.bat`，访问 `http://127.0.0.1:8765/`。
- 升级：保留 `data/`；启动时自动迁移并先备份到 `data/backups/`。
- 回滚：代码用 git（`git revert -m 1 <merge-sha>` 或 `git reset --hard <好提交>`）；数据用 `docs/ROLLBACK.md` 的场景步骤。
- 汇报固定格式见 `HANDOFF.md` 第 3 节。
