// 路由表与全局外壳装配：组件实现位于 ./shell/AppShell.vue（无运行时模板编译）
import { h, defineComponent, defineAsyncComponent } from 'vue';
// 视图按路由拆分按需加载：首屏只下载当前页面与共享壳，不把全部页面与图表库打进入口
const HomeView = defineAsyncComponent(() => import('./views/Home.vue'));
const OperationsView = defineAsyncComponent(() => import('./views/Operations.vue'));
const TargetsView = defineAsyncComponent(() => import('./views/Targets.vue'));
const CalendarView = defineAsyncComponent(() => import('./views/Calendar.vue'));
const StressView = defineAsyncComponent(() => import('./views/Stress.vue'));
const ReportsView = defineAsyncComponent(() => import('./views/Reports.vue'));
const MonitorView = defineAsyncComponent(() => import('./views/Monitor.vue'));

const ChatView = defineAsyncComponent(() => import('./views/Chat.vue'));
const HistoryView = defineAsyncComponent(() => import('./views/History.vue'));
const SettingsView = defineAsyncComponent(() => import('./views/Settings.vue'));
const IncidentsView = defineAsyncComponent(() => import('./views/Incidents.vue'));
const DialAlertsView = defineAsyncComponent(() => import('./views/DialAlerts.vue'));
const MonitorAlertsView = defineAsyncComponent(() => import('./views/MonitorAlerts.vue'));
const ModuleSettingsView = defineAsyncComponent(() => import('./views/ModuleSettings.vue'));
const StressCompareView = defineAsyncComponent(() => import('./views/StressCompare.vue'));
const DialView = defineAsyncComponent(() => import('./views/Dial.vue'));
const CalendarPlansView = defineAsyncComponent(() => import('./views/CalendarPlans.vue'));
const DialAnalysisView = defineAsyncComponent(() => import('./views/DialAnalysis.vue'));
const MonitorAnalysisView = defineAsyncComponent(() => import('./views/MonitorAnalysis.vue'));
import AppShell from './shell/AppShell.vue';
import { parseRouteHash, describeRoute as describeRouteWith } from './shell/route';

// 路由视图入参包装：把 query 透传给页面，同时注入模块分区等固定参数
function withQuery(comp, extra) {
  return defineComponent({
    name: 'RouteView',
    props: { query: { type: Object, default: () => ({}) } },
    setup(props) { return () => h(comp, { ...extra, query: props.query }); },
  });
}

const HistoryOverviewView = withQuery(HistoryView, { section: 'overview' });
const HistoryRecordsView = withQuery(HistoryView, { section: 'records' });
const DialStrategiesView = withQuery(DialView, { section: 'strategies' });
const DialTestView = withQuery(DialView, { section: 'test' });
const StressStrategiesView = withQuery(StressView, { section: 'strategies' });
const StressRunView = withQuery(StressView, { section: 'run' });
const ReportsOverviewView = withQuery(ReportsView, { section: 'overview' });
const ReportsRecordsView = withQuery(ReportsView, { section: 'records' });
const DialOperationsView = withQuery(OperationsView, { scope: 'dial' });
const StressOperationsView = withQuery(OperationsView, { scope: 'stress' });
const MonitorOperationsView = withQuery(OperationsView, { scope: 'monitor' });
const DialSettingsView = withQuery(ModuleSettingsView, { moduleKey: 'dial' });
const StressSettingsView = withQuery(ModuleSettingsView, { moduleKey: 'stress' });
const MonitorSettingsView = withQuery(ModuleSettingsView, { moduleKey: 'monitor' });

export const ICONS = {
  dial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h4l2.5-6 4 12 2.5-6H20"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l9 16H3z"/><path d="M12 9v5"/><circle cx="12" cy="16.6" r="1" fill="currentColor"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
  compare: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h7M4 12h7M4 18h7M20 6h-7M20 12h-7M20 18h-7" opacity=".45"/><path d="M12 3v18"/><path d="M7 9l-3 3 3 3M17 9l3 3-3 3"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20V10M9 20V4M15 20v-7M21 20V7"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1" fill="currentColor"/><circle cx="3.5" cy="12" r="1" fill="currentColor"/><circle cx="3.5" cy="18" r="1" fill="currentColor"/></svg>',
  report: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 16v-4M12 16V8M17 16v-6"/></svg>',
  plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8 14h3M8 17h6"/></svg>',
  test: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3v6a6 6 0 0 0 12 0V3"/><path d="M9 3h6M12 15v6M8 21h8"/></svg>',
};

export const NAV = [
  { key: 'dashboard', label: '工作台', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>' },
  { key: 'targets', label: '模型目标', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><circle cx="7" cy="7" r="1.1" fill="currentColor"/><circle cx="7" cy="17" r="1.1" fill="currentColor"/></svg>' },
  { key: 'chat', label: '模型体验', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/></svg>' },

  // 拨测管理
  { key: 'history', label: '拨测管理', icon: ICONS.dial },
  { key: 'dial-strategies', label: '拨测策略', icon: ICONS.sliders },
  { key: 'dial-test', label: '拨测测试', icon: ICONS.test },
  { key: 'dial-plans', label: '拨测计划', icon: ICONS.plan },
  { key: 'dial-records', label: '拨测记录', icon: ICONS.list },
  { key: 'dial-alerts', label: '拨测告警', icon: ICONS.alert },
  { key: 'dial-analysis', label: '拨测数据分析', icon: ICONS.chart },
  { key: 'dial-operations', label: '拨测运营报告', icon: ICONS.report },
  { key: 'dial-settings', label: '拨测设置', icon: ICONS.sliders },

  // 压测管理
  { key: 'reports', label: '压测管理', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/></svg>' },
  { key: 'stress-strategies', label: '压测策略', icon: ICONS.sliders },
  { key: 'stress-run', label: '执行压测', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17l4-6 3 3 4-7 3 4 4-6"/><path d="M3 21h18"/></svg>' },
  { key: 'stress-records', label: '压测记录', icon: ICONS.list },
  { key: 'stress-analysis', label: '压测数据分析', icon: ICONS.compare },
  { key: 'stress-operations', label: '压测运营报告', icon: ICONS.report },
  { key: 'stress-settings', label: '压测设置', icon: ICONS.sliders },

  // 监测管理
  { key: 'monitor', label: '监测管理', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12h4l2-5 3 10 2-5h7"/></svg>' },
  { key: 'monitor-alerts', label: '监测告警', icon: ICONS.alert },
  { key: 'monitor-analysis', label: '监测数据分析', icon: ICONS.chart },
  { key: 'monitor-operations', label: '监测运营报告', icon: ICONS.report },
  { key: 'monitor-settings', label: '监测设置', icon: ICONS.sliders },

  // 系统
  { key: 'calendar', label: '时间日历', icon: ICONS.plan },
  { key: 'settings', label: '系统设置', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 2 2 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.5 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 2 2 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 8.5a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 2 2 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.1a2 2 0 0 0 1 1.5 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06-.06A1.7 1.7 0 0 0 19.4 9c.1.36.32.68.6.92.3.24.69.38 1.1.4H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 2 1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 .6 2 2 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.06 1.7z"/></svg>' },

  // 兼容旧入口（不在分组导航中展示，命令面板与旧链接仍可访问）
  { key: 'incidents', label: '告警中心', icon: ICONS.alert, hidden: true },
];

export const NAV_GROUPS = [
  { title: '总览', keys: ['dashboard', 'targets', 'chat'] },
  { title: '业务模块', keys: ['history', 'reports', 'monitor'] },
  { title: '系统', keys: ['calendar', 'settings'] },
];

// 左侧三个业务模块 + 模块内横向子页签（子页签由外壳统一渲染，所有页面共用）
export const MODULES = [
  {
    key: 'dial',
    label: '拨测管理',
    base: 'history',
    tabs: [
      { key: 'history', label: '拨测总览' },
      { key: 'dial-strategies', label: '拨测策略' },
      { key: 'dial-test', label: '拨测测试' },
      { key: 'dial-plans', label: '拨测计划' },
      { key: 'dial-records', label: '拨测记录' },
      { key: 'dial-alerts', label: '拨测告警' },
      { key: 'dial-analysis', label: '数据分析' },
      { key: 'dial-operations', label: '运营报告' },
      { key: 'dial-settings', label: '拨测设置' },
    ],
  },
  {
    key: 'stress',
    label: '压测管理',
    base: 'reports',
    tabs: [
      { key: 'reports', label: '压测总览' },
      { key: 'stress-strategies', label: '压测策略' },
      { key: 'stress-run', label: '执行压测' },
      { key: 'stress-records', label: '压测记录' },
      { key: 'stress-analysis', label: '数据分析' },
      { key: 'stress-operations', label: '运营报告' },
      { key: 'stress-settings', label: '压测设置' },
    ],
  },
  {
    key: 'monitor',
    label: '监测管理',
    base: 'monitor',
    tabs: [
      { key: 'monitor', label: '监测总览' },
      { key: 'monitor-alerts', label: '监测告警' },
      { key: 'monitor-analysis', label: '数据分析' },
      { key: 'monitor-operations', label: '运营报告' },
      { key: 'monitor-settings', label: '监测设置' },
    ],
  },
];

export const PAGE_META = {
  dashboard: ['工作台', '今日运营待办：待处置告警、监测待关注目标、最近失败拨测与运营状态'],
  targets: ['模型目标', '登记与探测 OpenAI 兼容模型服务（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等），管理硬件信息与连接配置'],
  chat: ['模型体验', '多轮对话与单图输入，逐轮查看延迟与 Token 指标'],

  history: ['拨测总览', '拨测 KPI 总览与指标趋势（仅拨测数据）'],
  'dial-strategies': ['拨测策略', '以拨测策略为中心管理拨测参数；所有参数在「新增 / 编辑」弹窗中维护，策略不绑定具体模型'],
  'dial-test': ['拨测测试', '选择模型目标与拨测策略后发起单轮拨测，查看结论、指标与诊断'],
  'dial-plans': ['拨测计划', '配置拨测策略的定时计划：一个计划选择一个策略并关联多个模型目标，按生效时段自动执行'],
  'dial-records': ['拨测记录', '检索与查看历史拨测记录、完整指标、逐请求明细与服务端快照'],
  'dial-alerts': ['拨测告警', '拨测 SLO 告警闭环：确认、处理、关闭、静默与关闭后验证'],
  'dial-analysis': ['数据分析', '基于拨测趋势与模型版本对比的只读分析：成功率、延迟与缓存命中变化'],
  'dial-operations': ['运营报告', '拨测管理模块运营汇总：SLA 达成、容量摘要、模型版本对比与异常趋势'],
  'dial-settings': ['拨测设置', '拨测默认参数、并发上限、SLO 阈值与记录保留'],

  reports: ['压测总览', '压测任务概览：任务统计、最近任务与快速入口（仅压测数据）'],
  'stress-strategies': ['压测策略', '以压测策略为中心管理压测参数；所有参数在「新增 / 编辑」弹窗中维护，策略不绑定具体模型'],
  'stress-run': ['执行压测', '选择模型目标与压测策略后启动压测，查看实时指标与诊断结果'],
  'stress-records': ['压测记录', '历史压测任务查询、报告导出、详情抽屉与横向对比'],
  'stress-analysis': ['数据分析', '勾选 2–4 个压测任务，对比指标差异、配置归因与结论，支持复制与导出 CSV'],
  'stress-operations': ['运营报告', '压测管理模块运营汇总：压测任务摘要、容量摘要与报告导出'],
  'stress-settings': ['压测设置', '压测上限、样本与任务组规则、对比分析阈值与报告保留'],

  monitor: ['监测总览', '常态健康分、维度依据、采样历史与服务端指标趋势'],
  'monitor-alerts': ['监测告警', '监测事件告警闭环：离线、状态异常与 KV/排队阈值告警的处置'],
  'monitor-analysis': ['数据分析', '基于监测快照与事件的只读分析：各目标健康分、五维表现与近期事件分布'],
  'monitor-operations': ['运营报告', '监测管理模块运营汇总：监测概览、可用性与异常趋势'],
  'monitor-settings': ['监测设置', '监测采样、活跃时段、学习期、健康阈值与数据保留'],

  incidents: ['告警中心', '监测告警与拨测告警分栏处置：证据、基线、状态流转与静默验证'],
  calendar: ['时间日历', '维护节假日与调休，查看工作时段、时段切换与未来 14 天时间标签'],
  settings: ['系统设置', '平台共性配置：工作时间、告警通知、备份恢复、数据清理、操作留痕与系统信息'],
};

export const VIEWS = {
  dashboard: HomeView,
  targets: TargetsView,
  chat: ChatView,

  history: HistoryOverviewView,
  'dial-strategies': DialStrategiesView,
  'dial-test': DialTestView,
  'dial-plans': CalendarPlansView,
  'dial-records': HistoryRecordsView,
  'dial-alerts': DialAlertsView,
  'dial-analysis': DialAnalysisView,
  'dial-operations': DialOperationsView,
  'dial-settings': DialSettingsView,

  reports: ReportsOverviewView,
  'stress-strategies': StressStrategiesView,
  'stress-run': StressRunView,
  'stress-records': ReportsRecordsView,
  'stress-analysis': StressCompareView,
  'stress-operations': StressOperationsView,
  'stress-settings': StressSettingsView,

  monitor: MonitorView,
  'monitor-alerts': MonitorAlertsView,
  'monitor-analysis': MonitorAnalysisView,
  'monitor-operations': MonitorOperationsView,
  'monitor-settings': MonitorSettingsView,

  incidents: IncidentsView,
  calendar: CalendarView,
  settings: SettingsView,
};

export const SHELL_CONFIG = { nav: NAV, navGroups: NAV_GROUPS, pageMeta: PAGE_META, views: VIEWS, modules: MODULES };

export function parseHash(raw) {
  return parseRouteHash(raw === undefined ? window.location.hash : raw, VIEWS);
}

export function describeRoute(name, query) {
  return describeRouteWith(name, query, PAGE_META);
}

export const App = {
  name: 'AppShell',
  render: () => h(AppShell, { config: SHELL_CONFIG }),
};
