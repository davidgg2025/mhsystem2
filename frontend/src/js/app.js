// 路由表与全局外壳装配：组件实现位于 ./shell/AppShell.vue（无运行时模板编译）
import { h, defineAsyncComponent } from 'vue';
// 视图按路由拆分按需加载：首屏只下载当前页面与共享壳，不把全部页面与图表库打进入口
const HomeView = defineAsyncComponent(() => import('./views/Home.vue'));
const OperationsView = defineAsyncComponent(() => import('./views/Operations.vue'));
const TargetsView = defineAsyncComponent(() => import('./views/Targets.vue'));
const DialManagementView = defineAsyncComponent(() => import('./views/DialManagement.vue'));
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
import AppShell from './shell/AppShell.vue';
import { parseRouteHash, describeRoute as describeRouteWith } from './shell/route';

const DialSettingsView = { render: () => h(ModuleSettingsView, { moduleKey: 'dial' }) };
const StressSettingsView = { render: () => h(ModuleSettingsView, { moduleKey: 'stress' }) };
const MonitorSettingsView = { render: () => h(ModuleSettingsView, { moduleKey: 'monitor' }) };

export const ICONS = {
  dial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h4l2.5-6 4 12 2.5-6H20"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l9 16H3z"/><path d="M12 9v5"/><circle cx="12" cy="16.6" r="1" fill="currentColor"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
  compare: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h7M4 12h7M4 18h7M20 6h-7M20 12h-7M20 18h-7" opacity=".45"/><path d="M12 3v18"/><path d="M7 9l-3 3 3 3M17 9l3 3-3 3"/></svg>',
};

export const NAV = [
  { key: 'dashboard', label: '工作台', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>' },
  { key: 'targets', label: '模型目标', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><circle cx="7" cy="7" r="1.1" fill="currentColor"/><circle cx="7" cy="17" r="1.1" fill="currentColor"/></svg>' },
  { key: 'chat', label: '模型体验', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/></svg>' },

  { key: 'history', label: '拨测总览', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20V10M9 20V4M15 20v-7M21 20V7"/></svg>' },
  { key: 'dial-management', label: '拨测任务', icon: ICONS.dial },
  { key: 'dial-alerts', label: '拨测告警', icon: ICONS.alert },
  { key: 'dial-settings', label: '拨测设置', icon: ICONS.sliders, hidden: true },

  { key: 'reports', label: '压测总览', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/></svg>' },
  { key: 'stress', label: '压测任务', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17l4-6 3 3 4-7 3 4 4-6"/><path d="M3 21h18"/></svg>' },
  { key: 'stress-compare', label: '压测对比', icon: ICONS.compare, hidden: true },
  { key: 'stress-settings', label: '压测设置', icon: ICONS.sliders, hidden: true },

  { key: 'monitor', label: '监测总览', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12h4l2-5 3 10 2-5h7"/></svg>' },
  { key: 'monitor-alerts', label: '监测告警', icon: ICONS.alert },
  { key: 'monitor-settings', label: '监测设置', icon: ICONS.sliders, hidden: true },

  { key: 'operations', label: '运营报告', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 16v-4M12 16V8M17 16v-6"/></svg>' },
  { key: 'calendar', label: '时间日历', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>' },
  { key: 'settings', label: '系统设置', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 2 2 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.5 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 2 2 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 8.5a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 2 2 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.1a2 2 0 0 0 1 1.5 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06-.06A1.7 1.7 0 0 0 19.4 9c.1.36.32.68.6.92.3.24.69.38 1.1.4H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 2 1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 .6 2 2 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.06 1.7z"/></svg>' },

  // 兼容旧入口（不在分组导航中展示，命令面板与旧链接仍可访问）
  { key: 'incidents', label: '告警中心', icon: ICONS.alert },
];

export const NAV_GROUPS = [
  { title: '总览', keys: ['dashboard', 'targets', 'chat'] },
  { title: '拨测', keys: ['history', 'dial-management', 'dial-alerts', 'dial-settings'] },
  { title: '压测', keys: ['reports', 'stress', 'stress-compare', 'stress-settings'] },
  { title: '监测', keys: ['monitor', 'monitor-alerts', 'monitor-settings'] },
  { title: '系统', keys: ['operations', 'calendar', 'settings'] },
];

export const PAGE_META = {
  dashboard: ['工作台', '今日运营待办：待处置告警、监测待关注目标、最近失败拨测与运营状态'],
  targets: ['模型目标', '登记与探测 OpenAI 兼容模型服务（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等），管理硬件信息与连接配置'],
  'dial-management': ['拨测任务', '管理拨测策略与定时计划，按生效时段自动执行；拨测设置与告警同属拨测模块'],
  'dial-alerts': ['拨测告警', '拨测 SLO 告警闭环：确认、处理、关闭、静默与关闭后验证'],
  'dial-settings': ['拨测设置', '拨测默认参数、并发上限、SLO 阈值与记录保留'],
  stress: ['压测任务', '单任务压测、参数矩阵寻找容量边界与最佳并发'],
  reports: ['压测总览', '压测任务总览、历史查询、报告导出与横向对比'],
  'stress-compare': ['压测对比', '勾选 2–4 个压测任务，对比指标差异、配置归因与结论，支持复制与导出 CSV'],
  'stress-settings': ['压测设置', '压测上限、样本与任务组规则、对比分析阈值与报告保留（压测策略在压测任务页策略库）'],
  monitor: ['监测总览', '常态健康分、维度依据、采样历史与事件时间线'],
  'monitor-alerts': ['监测告警', '监测事件告警闭环：离线、状态异常与 KV/排队阈值告警的处置'],
  'monitor-settings': ['监测设置', '监测采样、活跃时段、学习期、健康阈值与数据保留'],
  incidents: ['告警中心', '监测告警与拨测告警分栏处置：证据、基线、状态流转与静默验证'],

  chat: ['模型体验', '多轮对话与单图输入，逐轮查看延迟与 Token 指标'],
  history: ['拨测总览', '拨测 KPI、指标趋势与历史记录查询'],
  operations: ['运营报告', 'SLA 达成、可用性、容量摘要、模型版本对比与周报月报导出'],
  calendar: ['时间日历', '维护节假日与调休，查看工作时段、时段切换与未来 14 天时间标签'],
  settings: ['系统设置', '平台共性配置：工作时间、告警通知、备份恢复、数据清理、操作留痕与系统信息'],
};

export const VIEWS = {
  dashboard: HomeView,
  operations: OperationsView,
  targets: TargetsView,
  'dial-management': DialManagementView,
  'dial-alerts': DialAlertsView,
  'dial-settings': DialSettingsView,
  stress: StressView,
  reports: ReportsView,
  'stress-compare': StressCompareView,
  'stress-settings': StressSettingsView,
  monitor: MonitorView,
  'monitor-alerts': MonitorAlertsView,
  'monitor-settings': MonitorSettingsView,
  incidents: IncidentsView,

  chat: ChatView,
  history: HistoryView,
  calendar: CalendarView,
  settings: SettingsView,
};

export const SHELL_CONFIG = { nav: NAV, navGroups: NAV_GROUPS, pageMeta: PAGE_META, views: VIEWS };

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
