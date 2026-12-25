workspace "mhsystem 现状架构" "本地单机大模型服务健康监测平台；基线 commit 748bc0b（2026-12-22）" {
  model {
    operator = person "模型运维工程师" "第一用户；通过本机浏览器与 Windows 托盘操作"
    businessOwner = person "业务负责人" "第二用户；使用同一单机界面只读查看运营报告"

    mhsystem = softwareSystem "mhsystem 模型健康管理系统" "本地单机、离线的大模型服务健康监测平台（vLLM 拨测/压测/监测/异常闭环/报告）" {
      frontend = container "浏览器前端 SPA" "Vue 3 + Naive UI + ECharts，开发期 Vite + TypeScript + Vue SFC 构建，源码 frontend/src，产物 frontend/dist 由后端静态托管（运行期离线）" "HTML / CSS / ES Modules" {
        webViews = component "页面视图（18 个 Vue SFC 视图）" "工作台、模型目标、拨测策略/计划/总览/告警/设置、压测任务/总览/对比/设置、监测总览/告警/设置、运营报告、模型体验、时间日历、系统设置" "Vue 3 + Naive UI"
        shellUi = component "全局外壳" "命令面板、通知中心、后台任务条、状态语义色、hash 路由" "Vue 3"
        apiClient = component "API 客户端" "写请求自动附带 X-Local-Token；WebSocket 附带 token" "ES Module"
      }

      backend = container "FastAPI 应用" "单进程单 worker；create_app 显式装配仓储/服务/路由；控制面与测量面共用事件循环" "Python / FastAPI / uvicorn" {
        routes = component "HTTP / WebSocket 路由" "routes.py（87 HTTP + 1 WS）与 routes_ops.py（21 HTTP），统一 /api 前缀" "FastAPI"
        wsHub = component "实时通道 WsHub" "按任务/目标订阅并在内存中广播压测、拨测、监测与对话事件" "WebSocket"
        coreGuard = component "核心支撑与本地守卫" "配置校验（仅 127.0.0.1）、Host/端口与写令牌校验、本地 naive 时间、AppError、日志脱敏" "Python"
        services = component "业务服务层" "拨测、压测、任务组、监测、计划、SLO 看守、异常、基线、通知、审计、报告、运营、维护等 26 个模块" "Python asyncio"
        repositories = component "仓储层" "11 个 Repository 模块（12 个仓储类），参数化 SQL 与 JSON 编解码" "Python"
        dbAccess = component "数据库访问" "Database 单连接 aiosqlite + 可重入锁 + BEGIN IMMEDIATE 事务；顺序迁移 v1-v4" "aiosqlite"
        clients = component "外部客户端" "OpenAI 兼容客户端（流式/多模态/tokenize）；vLLM Prometheus 解析与命中率计算" "httpx"
      }

      tray = container "Windows 系统托盘" "可选；轮询健康/运行/监测/压测/计划状态，告警去重与菜单动作；异常时整体降级" "Python 进程内线程（pystray）"
      sqlite = container "SQLite app.db" "WAL；schema v4（17 张业务表 + schema_version）" "SQLite"
      dataFiles = container "data/ 文件目录" "backups/、reports/、images/、certs/、logs/" "本地文件系统"
    }

    vllm = softwareSystem "vLLM 模型服务" "被监测的 OpenAI 兼容推理服务（外部）" "External System"
    webhook = softwareSystem "Webhook 接收方" "告警推送目标（外部）" "External System"

    operator -> frontend "浏览器访问 http://127.0.0.1:8765"
    operator -> tray "托盘菜单动作"
    businessOwner -> frontend "只读查看运营报告与导出"

    apiClient -> routes "REST /api/*；写请求携带 X-Local-Token" "HTTP"
    apiClient -> routes "WebSocket /api/ws?token=..." "WS"
    webViews -> apiClient "页面数据请求与深链状态"
    shellUi -> webViews "路由与通知跳转"

    routes -> services "编排调用业务服务"
    routes -> wsHub "订阅推送与流式对话"
    services -> wsHub "广播任务/监测进度"
    services -> repositories "读写领域数据"
    services -> clients "请求模型服务与指标探测"
    services -> sqlite "异常/监测/拨测/压测/计划等持久化" "SQL"
    services -> dataFiles "报告、备份、图片、日志" "file"
    repositories -> dbAccess "参数化 SQL"
    dbAccess -> sqlite "单连接排队读写" "SQL"
    coreGuard -> routes "本地访问守卫（middleware）"

    clients -> vllm "OpenAI 兼容请求、/metrics、/tokenize、/health、/version" "HTTP"
    services -> webhook "异常/告警推送" "HTTP POST"
    tray -> backend "轮询 /api/health、/api/running、/api/monitor/overview、/api/stress/tasks、/api/plans；菜单写操作带内存令牌" "HTTP"
  }

  views {
    systemContext mhsystem "SystemContext" {
      include *
      autolayout lr
    }

    container mhsystem "Containers" {
      include *
      autolayout lr
    }

    component backend "Components" {
      include *
      autolayout tb
    }
  }
}
