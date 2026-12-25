# 架构模型维护与检查（living-architecture-checks）

> 目的：让 `docs/architecture/` 的模型与仓库代码保持可验证的一致，避免再次出现 `docs/MAP.html` 式的长期漂移。
> 基线：commit `748bc0b`（2026-12-22）。以下命令均只读、可在任意时刻安全运行。

## 1. 何时需要刷新架构模型

当以下路径发生变化时，按第 3 节刷新模型并更新 `architecture-health-report.md` 的基线信息：

- `backend/app/main.py`（装配、lifespan、启动/关闭序列）
- `backend/app/api/routes.py`、`backend/app/api/routes_ops.py`（路由与依赖编排）
- `backend/app/services/*`（新增/删除服务、跨服务依赖变化）
- `backend/app/repositories/*`、`backend/app/db/migrations.py`（表所有权、schema 版本）
- `backend/app/clients/*`（外部集成边界）
- `frontend/src/js/app.js`、`frontend/src/js/views/*.vue`（页面与路由映射）
- `AGENTS.md`、`HANDOFF.md`、`README.md`、`docs/CONTRACTS.md`（约束与口径变化）

## 2. 变更影响快速检查（git）

```bash
# 自架构基线以来是否改过架构敏感路径
git diff --name-only 748bc0b..HEAD -- \
  backend/app/main.py backend/app/api backend/app/services backend/app/repositories \
  backend/app/db backend/app/clients frontend/src/js/app.js frontend/src/js/views

# 模型/证据文件自身的变更历史
git log --follow --format="%h %cs %s" -- docs/architecture/system-model.evidence.md
```

若输出非空，说明模型可能需要刷新；这只是**陈旧提示**，不自动证明模型错误。

## 3. 刷新流程（小步提交）

1. 对照代码更新 `system-model.summary.md`、`system-context.dsl`、`system-model.dot`、`system-model.evidence.md`，只写已核实内容；未证实项放入 `unknown`。
2. 重新运行本文件第 4 节的检查，并把结果写入 `architecture-health-report.md` 顶部“基线”与“本次实际运行的验证证据”。
3. 运行 `python scripts/check.py --quick`（至少）确认路由契约/迁移/前端语法仍通过。
4. 单次提交只做架构文档更新，不与业务代码混在一次提交里。

## 4. 确定性检查命令

### 4.1 项目机械门禁（已有）

```bash
python scripts/check.py --quick   # 导入/迁移/前端语法/前后端路由契约（秒级）
python scripts/check.py           # 提交前快检（+ 升级演练 + 后端全量测试，约 1 分钟）
python scripts/check.py --full    # 前端提交前全检（+ 浏览器冒烟，约 2–3 分钟）
```

### 4.2 架构证据 sourceRefs 存在性与行号校验（本次新增建议，不依赖第三方库）

```bash
.venv/Scripts/python.exe - <<'PY'
import re, pathlib, sys
root = pathlib.Path('.')
text = pathlib.Path('docs/architecture/system-model.evidence.md').read_text(encoding='utf-8')
# 匹配反引号中的路径（可带 :行号 或 :起-止）
pat = re.compile(r'`([A-Za-z0-9_./-]+\.(?:py|js|mjs|ts|vue|md|html|bat|sh|toml|txt|lock))(?::(\d+)(?:-(\d+))?)?`')
candidates = [
    root, root/'backend/app', root/'backend/app/api', root/'backend/app/core', root/'backend/app/db',
    root/'backend/app/services', root/'backend/app/repositories', root/'backend/app/clients',
    root/'frontend/src/js', root/'frontend/src/js/views', root/'frontend/dist', root/'frontend',
    root/'docs', root/'docs/architecture', root/'scripts', root/'tests',
]
problems, checked = [], 0
for raw_path, start, end in set(pat.findall(text)):
    checked += 1
    found = next((c / raw_path for c in candidates if (c / raw_path).is_file()), None)
    if not found:
        problems.append((raw_path, 'missing'))
        continue
    if start:
        lines = len(found.read_text(encoding='utf-8', errors='replace').splitlines())
        last = int(end or start)
        if last > lines or int(start) < 1:
            problems.append((raw_path, f'line {start}-{last} out of range (file has {lines})'))
print(f'sourceRefs checked: {checked}; problems: {len(problems)}')
for item in problems:
    print('  -', *item)
sys.exit(1 if problems else 0)
PY
```

### 4.3 过期引用冒烟检查（针对已知漂移点）

```bash
# 1) 确认已删除前端文件不再被现行文档引用（docs/MAP.html 为待处理项，预期命中）
for f in frontend/src/js/views/Dashboard.vue frontend/src/js/roles.js \
         frontend/src/js/views/Onboarding.vue frontend/src/js/views/Telemetry.vue; do
  test -e "$f" || echo "removed: $f"
done
grep -rn "views/Dashboard\|js/roles.js\|views/Onboarding\|views/Telemetry" README.md HANDOFF.md AGENTS.md docs/MAP.html docs/CONTRACTS.md || true

# 2) 前端 VIEWS 映射与 views 目录的一致性（人工核对 app.js 与 18 个 views/*.vue 文件）
ls frontend/src/js/views

# 3) 路由规模基线（当前：routes.py 87 HTTP + 1 WS；routes_ops.py 21 HTTP）
grep -c "@router\.\(get\|post\|put\|delete\|patch\)" backend/app/api/routes.py backend/app/api/routes_ops.py
grep -c "@router.websocket" backend/app/api/routes.py
```

### 4.4 关键不变量抽查（与 `AGENTS.md` 对齐）

```bash
# 仅回环绑定
grep -n "ALLOWED_BIND_HOSTS" backend/app/core/config.py
# 单 worker 无 reload
grep -n "workers=1\|reload=False" backend/app/launch.py
# WebSocket 三重校验（Host/Origin/token）
grep -n "origin_allowed\|compare_digest" backend/app/api/routes.py
# 迁移版本列表
grep -n "MIGRATIONS:" backend/app/db/migrations.py
# 直接 sqlite3.connect 的位置（应只出现在迁移/备份/或 to_thread 包装中）
grep -rn "sqlite3\.connect" backend/app --include=*.py
```

## 5. 人工复核点（不能自动判定的部分）

- 新依赖边是否属于“已确认运行期依赖”还是“仅纯函数复用”（如 `stressor → planner`），必要时更新 `AGENTS.md:33` 的边界表述。
- 新外部集成（Webhook、其他服务）的接收端行为保持 `unknown`，除非有联调证据。
- 新增业务能力是否改变“业务负责人只读”“模块独立”等产品约定。
- `usage_events` 等退役表/下线的接口是否仍在文档中被宣称；发现冲突按“代码为准并更正文档”的原则处理（`docs/README.md:68`）。

## 6. 可选的后续演进（未实施）

- 将 4.2 的 sourceRefs 校验并入 `scripts/check.py --quick`（作为“文档一致性”一项），实现 CI 级确定性检查；实施前需确认不引入新依赖、且不影响 `--quick` 耗时（当前 1.2s）。
- 为 `docs/MAP.html` 决定“归档”或“按模型重建”后，在 `docs/README.md` 同步引用状态。
