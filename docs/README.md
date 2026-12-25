# 文档索引

> 目标：让新接手的人或 AI 在 2 分钟内知道「该读哪份、哪份是现行、哪份只是历史」。
> 本文件只做导航；结论以各文档正文和代码事实为准。

---

## 一、必读（按顺序）

| 顺序 | 文档 | 读者 | 为什么必读 |
|---|---|---|---|
| 1 | [`README.md`](../README.md) | 所有人 | 产品是什么、怎么启动、功能清单、目录结构 |
| 2 | [`HANDOFF.md`](../HANDOFF.md) | **AI 开发** | 铁律、轻量迭代协议、风险分级、汇报格式、已知架构问题（精简版，必读） |
| 3 | [`DEVELOPMENT-GUIDE.md`](../DEVELOPMENT-GUIDE.md) | 所有人 | 项目怎么运转、六步流程、质量门禁、改哪里（精简版） |
| 4 | [`AGENTS.md`](../AGENTS.md) | AI 开发 | 硬性约束、模块边界、高频接口口径（精简版，自动注入） |
| 5 | [`MAP.html`](MAP.html) | AI 开发 | 功能 → 页面 → 接口 → 服务 → 数据表 → 测试的链路地图（浏览器打开） |
| 6 | [`ROLLBACK.md`](ROLLBACK.md) | 所有人 | 出问题怎么回滚（白话版） |

读完这 6 份即可安全开工，其余按需查阅。

---

## 一·五、按需参考（不自动注入，用到再读）

| 文档 | 内容 | 何时读 |
|---|---|---|
| [`CONTRACTS.md`](CONTRACTS.md) | 全部接口与数据口径详细说明（由原 AGENTS.md 迁出） | 改相关接口/口径前查阅 |

---

## 一·六、架构模型与健康度（architecture-visualization 生成）

> 生成基线：commit `748bc0b`（2026-12-22）。代码结构变更后按 `architecture/living-architecture-checks.md` 刷新。
> **注意（2026-12-25）**：前端已迁移到 Vite + TypeScript + Vue SFC + Naive UI（源码 `frontend/src`、产物 `frontend/dist`），基线中所有涉及前端目录/零构建 JS 视图的结论已过时，仅后端/数据/安全结论仍可参考；下次刷新架构模型时一并更新。

| 文档 | 内容 | 何时读 |
|---|---|---|
| [`architecture/system-model.summary.md`](architecture/system-model.summary.md) | 现状架构模型摘要（系统边界、容器、后端分层、能力映射、未知项） | 需要快速理解系统整体结构时 |
| [`architecture/system-context.dsl`](architecture/system-context.dsl) | Structurizr DSL：系统上下文 / 容器 / 组件视图源码（C4） | 需要用 C4 工具渲染或更新架构图时 |
| [`architecture/system-model.dot`](architecture/system-model.dot) | Graphviz DOT：模块、依赖与数据流向图源码 | 需要查看模块依赖图时 |
| [`architecture/system-model.evidence.md`](architecture/system-model.evidence.md) | 证据索引（节点/关系/表所有权/sourceRefs/置信度/未知项） | 核对某条架构结论的代码依据时 |
| [`architecture/architecture-understanding.md`](architecture/architecture-understanding.md) | 业务领域、角色与权限边界、数据所有权、生命周期、端到端路径 | 改业务流程或评估 AI 理解业务安全性时 |
| [`architecture/architecture-health-report.md`](architecture/architecture-health-report.md) | 架构健康度检查报告（验证证据、文档漂移、冲突项与信任级别） | 判断文档/架构图是否仍可信时 |
| [`architecture/living-architecture-checks.md`](architecture/living-architecture-checks.md) | 架构模型刷新流程与一致性检查命令 | 改代码后同步架构模型前 |

---

## 二、产品与设计（做功能时按需读）

| 文档 | 内容 | 何时读 |
|---|---|---|
| [`product/ROADMAP.md`](product/ROADMAP.md) | P0/P1/P2 分期目标、验收标准、发布门槛、明确不做项 | 决定「先做什么、不做什么」 |
| [`product/USER-STORIES.md`](product/USER-STORIES.md) | 15 个用户故事、GWT 验收、线框、状态机、边界清单（P0-8 引导未实施，第五~十章仅作设计参考；第十一章基线口径已落地） | 改基线 / 异常处置时；P0-8 重新立项时参考 |
| [`product/DESIGN-DECISIONS.md`](product/DESIGN-DECISIONS.md) | 产品定位、视觉路线、布局与交互契约、导航分组、被否决方案 | 改界面、加页面、调信息架构前 |
| [`DESIGN.md`](../DESIGN.md) | 设计系统原始规范（Linear 基线，英文） | 需要查具体令牌/组件规范时 |

---

## 三、历史记录（不作为开发依据）

| 文档 | 状态 |
|---|---|
| [`product/REMEDIATION-1.md`](product/REMEDIATION-1.md) | 整改期 1 已全部执行完成，保留作为决策与验证口径依据 |

> 历史文档中的数字与结论可能已过时。以代码事实、`scripts/check.py` 输出和入口文档为准。

---

## 四、工具与脚本

| 文件 | 用途 |
|---|---|
| `scripts/check.py` | 一键体检：`--quick` 秒级自检 / 默认快检 / `--full` 加浏览器冒烟 |
| `scripts/upgrade_check.py` | 升级演练：临时目录验证旧库升到当前版本不丢数据，不碰真实 `data/` |
| `start.bat` / `stop.bat` | Windows 启停（端口与进程校验，避免误杀） |

---

## 五、文档维护规则

1. **新增文档必须在本文件登记**，否则视为不存在。
2. **阶段方案完成后并入现行文档并删除原文件**，不要把方案稿长期留在根目录。
3. **结论只写一处**，其他文档用引用，避免口径漂移。
4. **数字必须标口径与来源**，测试数量以 `check.py` 实际输出为准，不在文档写死。
5. **发现文档与代码不符时以代码为准**，并当次更正文档。