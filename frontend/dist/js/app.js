const { ref, reactive, computed, watch, onMounted, onBeforeUnmount } = window.Vue;
import { api } from './api.js';
import { ToastStack } from './components.js';
import { slotClass, fmtDuration, statusInfo } from './utils.js';
import { store, isFavorite, toggleFavorite, pushRecent, cycleTheme, THEME_LABELS } from './store.js';
import { GlossaryDrawer } from './ui.js';
import { CommandPalette, NotificationCenter, TaskBar, refreshNotifications } from './shell.js';
import { HomeView } from './views/Home.js';
import { OperationsView } from './views/Operations.js';
import { TargetsView } from './views/Targets.js';
import { DialManagementView } from './views/DialManagement.js';
import { CalendarView } from './views/Calendar.js';
import { StressView } from './views/Stress.js';
import { ReportsView } from './views/Reports.js';
import { MonitorView } from './views/Monitor.js';

import { ChatView } from './views/Chat.js';
import { HistoryView } from './views/History.js';
import { SettingsView } from './views/Settings.js';
import { IncidentsView } from './views/Incidents.js';
import { DialAlertsView, MonitorAlertsView } from './views/ModuleAlerts.js';
import { DialSettingsView, StressSettingsView, MonitorSettingsView } from './views/ModuleSettings.js';
import { StressCompareView } from './views/StressCompare.js';

const ICONS = {
  dial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h4l2.5-6 4 12 2.5-6H20"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l9 16H3z"/><path d="M12 9v5"/><circle cx="12" cy="16.6" r="1" fill="currentColor"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
  compare: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h7M4 12h7M4 18h7M20 6h-7M20 12h-7M20 18h-7" opacity=".45"/><path d="M12 3v18"/><path d="M7 9l-3 3 3 3M17 9l3 3-3 3"/></svg>',
};

const NAV = [
  { key: 'dashboard', label: '工作台', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>' },
  { key: 'targets', label: '模型目标', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><circle cx="7" cy="7" r="1.1" fill="currentColor"/><circle cx="7" cy="17" r="1.1" fill="currentColor"/></svg>' },
  { key: 'chat', label: '模型体验', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/></svg>' },

  { key: 'history', label: '拨测总览', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20V10M9 20V4M15 20v-7M21 20V7"/></svg>' },
  { key: 'dial-management', label: '拨测任务', icon: ICONS.dial },
  { key: 'dial-alerts', label: '拨测告警', icon: ICONS.alert },
  { key: 'dial-settings', label: '拨测设置', icon: ICONS.sliders },

  { key: 'reports', label: '压测总览', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/></svg>' },
  { key: 'stress', label: '压测任务', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17l4-6 3 3 4-7 3 4 4-6"/><path d="M3 21h18"/></svg>' },
  { key: 'stress-compare', label: '压测对比', icon: ICONS.compare },
  { key: 'stress-settings', label: '压测设置', icon: ICONS.sliders },

  { key: 'monitor', label: '监测总览', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12h4l2-5 3 10 2-5h7"/></svg>' },
  { key: 'monitor-alerts', label: '监测告警', icon: ICONS.alert },
  { key: 'monitor-settings', label: '监测设置', icon: ICONS.sliders },

  { key: 'operations', label: '运营报告', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 16v-4M12 16V8M17 16v-6"/></svg>' },
  { key: 'calendar', label: '时间日历', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>' },
  { key: 'settings', label: '系统设置', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 2 2 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.5 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 2 2 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 8.5a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 2 2 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.1a2 2 0 0 0 1 1.5 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06-.06A1.7 1.7 0 0 0 19.4 9c.1.36.32.68.6.92.3.24.69.38 1.1.4H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 2 1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 .6 2 2 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.06 1.7z"/></svg>' },

  // 兼容旧入口（不在分组导航中展示，命令面板与旧链接仍可访问）
  { key: 'incidents', label: '告警中心', icon: ICONS.alert },
];

const NAV_GROUPS = [
  { title: '总览', keys: ['dashboard', 'targets', 'chat'] },
  { title: '拨测', keys: ['history', 'dial-management', 'dial-alerts', 'dial-settings'] },
  { title: '压测', keys: ['reports', 'stress', 'stress-compare', 'stress-settings'] },
  { title: '监测', keys: ['monitor', 'monitor-alerts', 'monitor-settings'] },
  { title: '系统', keys: ['operations', 'calendar', 'settings'] },
];

const PAGE_META = {
  dashboard: ['工作台', '模块入口与使用说明：拨测、压测、监测相互独立'],
  targets: ['模型目标', '登记与探测 OpenAI 兼容模型服务（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等），管理硬件信息与连接配置'],
  'dial-management': ['拨测任务', '管理拨测策略与定时计划，按生效时段自动执行；拨测设置与告警同属拨测模块'],
  'dial-alerts': ['拨测告警', '拨测 SLO 告警闭环：确认、处理、关闭、静默与关闭后验证'],
  'dial-settings': ['拨测设置', '拨测默认参数、并发上限、SLO 阈值与记录保留'],
  stress: ['压测任务', '单任务压测、参数矩阵寻找容量边界与最佳并发'],
  reports: ['压测总览', '压测任务总览、历史查询、报告导出与横向对比'],
  'stress-compare': ['压测对比', '勾选 2–4 个压测任务，对比指标差异、配置归因与结论，支持复制与导出 CSV'],
  'stress-settings': ['压测设置', '压测上限、样本与任务组规则、对比分析阈值、报告保留与任务模板'],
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

const VIEWS = {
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

function parseHash() {
  const raw = (window.location.hash || '#/dashboard').replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const query = {};
  if (queryPart) {
    new URLSearchParams(queryPart).forEach((v, k) => { query[k] = v; });
  }
  // 兼容旧入口：拨测管理里的“时间日历”页签已拆为独立页面
  if (pathPart === 'dial-management' && query.tab === 'calendar') {
    return { name: 'calendar', query: {}, alias: true };
  }
  const aliases = {
    dial: { name: 'dial-management', query: { tab: 'strategies' } },
  };
  const alias = aliases[pathPart];
  const name = alias ? alias.name : (pathPart && VIEWS[pathPart] ? pathPart : 'dashboard');
  if (alias && !query.tab) Object.assign(query, alias.query);
  return { name, query, alias: !!alias };
}

const App = {
  components: { ToastStack, CommandPalette, NotificationCenter, TaskBar, GlossaryDrawer },
  setup() {
    const initialRoute = parseHash();
    const route = reactive({ name: initialRoute.name, query: initialRoute.query, key: 0 });
    let hashInitialized = false;
    const timeInfo = ref(null);
    const health = ref(null);
    const healthy = ref(true);
    const running = ref(null);
    const clock = ref('');
    const refreshing = ref(false);
    const paletteTargets = ref([]);
    const palettePlans = ref([]);
    let clockTimer = null;
    let infoTimer = null;
    let notifTimer = null;
    let refreshTimer = null;
    let scrollObserver = null;

    // 最近访问：把当前地址翻译成一句人能读懂的话，供命令面板空查询时回到刚看过的地方
    const TAB_LABELS = { strategies: '拨测策略', plans: '拨测计划', group: '任务组' };
    function describeRoute(name, query) {
      const base = (PAGE_META[name] || PAGE_META.dashboard)[0];
      const params = new URLSearchParams(query || '');
      const parts = [];
      const openId = params.get('open');
      const incId = params.get('id');
      const focusId = params.get('focus');
      const targetId = params.get('target');
      const eventId = params.get('event');
      if (openId) parts.push(`记录 ${String(openId).slice(0, 8)}`);
      if (incId) parts.push(`异常 ${String(incId).slice(0, 12)}`);
      if (focusId) {
        const focusLabel = name === 'dial-management' ? '计划' : name === 'targets' ? '目标' : '对象';
        parts.push(`${focusLabel} ${String(focusId).slice(0, 12)}`);
      }
      if (targetId) parts.push(`目标 ${String(targetId).slice(0, 12)}`);
      if (eventId) parts.push(`事件 ${String(eventId).slice(0, 12)}`);
      const tab = params.get('tab');
      if (!parts.length && tab && TAB_LABELS[tab]) parts.push(TAB_LABELS[tab]);
      return parts.length ? `${base} · ${parts.join(' / ')}` : base;
    }

    function handleHash() {
      const { name, query, alias } = parseHash();
      const params = new URLSearchParams(query || '');
      const qs = params.toString();
      if (alias) window.history.replaceState(null, '', '#/' + name + (qs ? '?' + qs : ''));
      pushRecent({ hash: '#/' + name + (qs ? '?' + qs : ''), route: name, label: describeRoute(name, qs) });
      route.name = name;
      route.query = query;
      if (hashInitialized) route.key++;
      else hashInitialized = true;
      window.scrollTo({ top: 0, behavior: 'instant' });
      const pageMeta = PAGE_META[name] || PAGE_META.dashboard;
      document.title = `${pageMeta[0]} · 模型健康管理系统`;
    }

    function tick() {
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      clock.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }

    async function refreshInfo() {
      try {
        const [t, h, r] = await Promise.all([
          api.get('/api/system/time'),
          api.get('/api/health'),
          api.get('/api/running').catch(() => null),
        ]);
        timeInfo.value = t;
        health.value = h;
        running.value = r;
        healthy.value = true;
      } catch (e) {
        healthy.value = false;
      }
    }

    function go(key, query) {
      const qs = query ? `?${new URLSearchParams(query).toString()}` : '';
      window.location.hash = `#/${key}${qs}`;
    }
    function refreshView() {
      route.key++;
      refreshInfo();
      refreshNotifications();
      refreshing.value = false;
      clearTimeout(refreshTimer);
      requestAnimationFrame(() => { refreshing.value = true; });
      refreshTimer = setTimeout(() => { refreshing.value = false; }, 620);
    }

    const currentView = computed(() => VIEWS[route.name] || HomeView);
    const meta = computed(() => PAGE_META[route.name] || PAGE_META.dashboard);
    const currentGroup = computed(() => {
      const g = NAV_GROUPS.find((x) => x.keys.includes(route.name));
      return g ? g.title : NAV_GROUPS[0].title;
    });
    const themeTitle = computed(() => {
      const cur = THEME_LABELS[store.theme] || '跟随系统';
      const next = { system: '浅色', light: '深色', dark: '跟随系统' }[store.theme] || '浅色';
      return `外观：${cur}（点击切换为${next}）`;
    });
    const slotChipClass = computed(() => {
      if (!timeInfo.value) return 'topbar-chip';
      return 'topbar-chip ' + slotClass(timeInfo.value.time_slot);
    });
    const nextSwitchText = computed(() => {
      if (!timeInfo.value) return '';
      return `${timeInfo.value.next_switch_label || '时段切换'} ${fmtDuration(timeInfo.value.next_switch_in_sec)}后`;
    });
    const navGroups = computed(() => NAV_GROUPS.map((g) => ({
      title: g.title,
      items: g.keys.map((key) => NAV.find((n) => n.key === key)).filter(Boolean),
    })));
    const favItems = computed(() => store.favorites.map((key) => NAV.find((n) => n.key === key)).filter(Boolean));
    function isNavGroupCollapsed(title) {
      return !!store.navCollapsedGroups[title];
    }
    function toggleNavGroup(title) {
      if (store.navCollapsedGroups[title]) delete store.navCollapsedGroups[title];
      else store.navCollapsedGroups[title] = true;
    }
    const GROUP_BY_ROUTE = {};
    NAV_GROUPS.forEach((g) => g.keys.forEach((key) => { GROUP_BY_ROUTE[key] = g.title; }));
    // 路由跳到被折叠分组里的页面时自动展开，避免当前页面在侧栏里“消失”
    watch(() => route.name, (key) => {
      const title = GROUP_BY_ROUTE[key];
      if (title && store.navCollapsedGroups[title]) delete store.navCollapsedGroups[title];
    }, { immediate: true });
    const stressRunning = computed(() => !!(running.value && running.value.stress && running.value.stress.active));
    const planRunningCount = computed(() => {
      const plans = (running.value && running.value.plans) || {};
      return (plans.running || []).length;
    });
    const runningCount = computed(() => (stressRunning.value ? 1 : 0) + planRunningCount.value);
    const monitorCount = computed(() => {
      if (!running.value || !running.value.monitor) return 0;
      const list = running.value.monitor.running_targets || [];
      return list.length;
    });
    const hasTaskbar = computed(() => runningCount.value > 0 || monitorCount.value > 0);
    const runningHash = computed(() => {
      if (stressRunning.value) return 'stress';
      if (planRunningCount.value > 0) return 'dial-management?tab=plans';
      if (monitorCount.value > 0) return 'monitor';
      return 'stress';
    });
    function isNavRunning(n) {
      if (n.key === 'stress') return stressRunning.value;
      if (n.key === 'dial-management') return planRunningCount.value > 0;
      return false;
    }

    watch(hasTaskbar, (v) => {
      document.body.classList.toggle('has-taskbar', !!v);
    }, { immediate: true });

    // ---------------- 命令面板 ----------------
    // 记录检索：输入 ≥2 个字符时按名称/编号检索拨测记录、压测任务与异常，
    // 选中后复用各页面已有深链（#/history?open=、#/reports?open=、#/incidents?id=）
    const RECORD_STATUS_EXTRA = {
      finished: '已完成', stopped: '已停止', queued: '排队中', circuit_open: '已熔断',
      open: '待处理', acknowledged: '已确认', in_progress: '处理中',
      resolved: '已解决', ignored: '已忽略', false_positive: '误报',
    };
    function recordStatusLabel(status) {
      return RECORD_STATUS_EXTRA[status] || statusInfo(status).label;
    }
    function shortRecordId(id) {
      return String(id || '').slice(0, 8);
    }
    function dialRecordItem(d) {
      const when = String(d.created_at || '').replace('T', ' ').slice(5, 16);
      return {
        id: `rec:dial:${d.id}`,
        group: '拨测记录',
        label: `${d.target_name || '拨测记录'}${when ? ' · ' + when : ''}`,
        keywords: `${d.id} ${d.model_name || ''} ${d.status || ''}`,
        hint: `${recordStatusLabel(d.status)} · #${shortRecordId(d.id)}`,
        icon: NAV.find((n) => n.key === 'history').icon,
        run: () => go('history', { open: d.id }),
      };
    }
    function stressRecordItem(t) {
      const when = String(t.created_at || t.started_at || '').replace('T', ' ').slice(5, 16);
      return {
        id: `rec:task:${t.id}`,
        group: '压测任务',
        label: `${t.name || '压测任务'}${when ? ' · ' + when : ''}`,
        keywords: `${t.id} ${t.target_name || ''} ${t.status || ''}`,
        hint: `${recordStatusLabel(t.status)} · #${shortRecordId(t.id)}`,
        icon: NAV.find((n) => n.key === 'stress').icon,
        run: () => go('reports', { open: t.id }),
      };
    }
    function incidentRecordItem(inc) {
      const who = inc.target_name ? ` · ${inc.target_name}` : '';
      return {
        id: `rec:incident:${inc.id}`,
        group: '异常记录',
        label: `${inc.title || '异常记录'}${who}`,
        keywords: `${inc.id} ${inc.summary || ''} ${inc.kind || ''} ${inc.status || ''}`,
        hint: `${recordStatusLabel(inc.status)} · #${shortRecordId(inc.id)}`,
        icon: NAV.find((n) => n.key === 'incidents').icon,
        run: () => go('incidents', { id: inc.id }),
      };
    }
    async function searchRecords(raw) {
      const kw = String(raw || '').trim();
      if (kw.length < 2) return [];
      const lower = kw.toLowerCase();
      const isId = /^[0-9a-f]{8,32}$/i.test(kw);
      const jobs = [];
      if (isId) {
        // 直接粘贴编号：按主键查三类记录，命中即可跳转
        jobs.push(api.get(`/api/dials/${kw}`)
          .then((r) => (r && r.id ? [dialRecordItem(r)] : [])).catch(() => []));
        jobs.push(api.get(`/api/stress/tasks/${kw}`)
          .then((r) => (r && r.id ? [stressRecordItem(r)] : [])).catch(() => []));
        jobs.push(api.get(`/api/incidents/${kw}`)
          .then((r) => (r && r.id ? [incidentRecordItem(r)] : [])).catch(() => []));
      } else {
        jobs.push(api.get(`/api/dials?keyword=${encodeURIComponent(kw)}&limit=6&view=summary`)
          .then((r) => ((r && r.items) || []).map(dialRecordItem)).catch(() => []));
        jobs.push(api.get(`/api/stress/tasks?keyword=${encodeURIComponent(kw)}&limit=6`)
          .then((r) => (Array.isArray(r) ? r : (r && r.items) || []).map(stressRecordItem)).catch(() => []));
        // 异常接口无关键字检索，取最近 100 条在前端匹配标题/摘要/目标名
        jobs.push(api.get('/api/incidents?limit=100')
          .then((r) => ((r && r.items) || []).filter((inc) => {
            const hay = `${inc.id} ${inc.title || ''} ${inc.summary || ''} ${inc.target_name || ''} ${inc.kind || ''}`.toLowerCase();
            return hay.includes(lower);
          }).slice(0, 6).map(incidentRecordItem)).catch(() => []));
      }
      const groups = await Promise.all(jobs);
      const out = [];
      const seen = new Set();
      groups.forEach((list) => list.forEach((it) => {
        if (seen.has(it.id)) return;
        seen.add(it.id);
        out.push(it);
      }));
      return out;
    }

    async function loadPaletteData() {
      try {
        const [targets, plans] = await Promise.all([
          api.get('/api/targets').catch(() => []),
          api.get('/api/plans').catch(() => []),
        ]);
        paletteTargets.value = Array.isArray(targets) ? targets : targets.items || [];
        palettePlans.value = Array.isArray(plans) ? plans : plans.items || [];
      } catch (e) {
        /* 忽略：面板仍可跳转页面 */
      }
    }

    function openPalette() {
      store.cmdkOpen = true;
      loadPaletteData();
    }

    // 相对时间：面板里显示「3 分钟前」，避免把原始时间戳当作提示
    function relativeTime(ts) {
      const diff = Date.now() - Number(ts);
      if (!Number.isFinite(diff) || diff < 0) return '';
      const min = Math.floor(diff / 60000);
      if (min < 1) return '刚刚';
      if (min < 60) return `${min} 分钟前`;
      const hr = Math.floor(min / 60);
      if (hr < 24) return `${hr} 小时前`;
      return `${Math.floor(hr / 24)} 天前`;
    }

    const paletteItems = computed(() => {
      const items = [];
      // 最近访问排在最前：Ctrl+K 打开面板直接回车就能回到刚才的页面或记录
      store.recent.slice(0, 5).forEach((r) => {
        const nav = NAV.find((n) => n.key === r.route) || NAV[0];
        items.push({
          id: `recent:${r.hash}`,
          group: '最近访问',
          label: r.label || r.hash,
          keywords: '最近访问 刚才看过',
          hint: relativeTime(r.ts),
          icon: nav.icon,
          recentOnly: true,
          run: () => {
            if (window.location.hash === r.hash) refreshView();
            else window.location.hash = r.hash;
          },
        });
      });
      NAV.forEach((n) => {
        // keywords 带上路由键：习惯英文的同事可以输入 monitor / targets / incidents 直达
        items.push({ id: `nav:${n.key}`, group: '页面', label: `打开 ${n.label}`, keywords: `${n.label} ${n.key}`, icon: n.icon, hint: PAGE_META[n.key][0], run: () => go(n.key) });
      });
      items.push(
        { id: 'act:dial', group: '操作', label: '发起一次单轮拨测', keywords: '拨测 测试 探测', hint: '拨测策略', run: () => go('dial-management', { tab: 'strategies' }) },
        { id: 'act:plan', group: '操作', label: '新建拨测计划', keywords: '拨测 计划 调度 定时', hint: '拨测计划', run: () => go('dial-management', { tab: 'plans' }) },
        { id: 'act:stress', group: '操作', label: '新建压测任务', keywords: '压测 并发 容量', hint: '压测与任务组', run: () => go('stress') },
        { id: 'act:group', group: '操作', label: '新建任务组（参数矩阵）', keywords: '任务组 矩阵 最佳并发', hint: '压测与任务组', run: () => go('stress', { tab: 'group' }) },
        { id: 'act:monitor', group: '操作', label: '查看健康监测与异常事件', keywords: '健康 监测 异常 事件', hint: '健康监测', run: () => go('monitor') },
        { id: 'act:dial-alerts', group: '操作', label: '查看拨测告警', keywords: '拨测 告警 SLO 确认 静默', hint: '拨测告警', run: () => go('dial-alerts') },
        { id: 'act:monitor-alerts', group: '操作', label: '查看监测告警', keywords: '监测 告警 离线 阈值 确认 静默', hint: '监测告警', run: () => go('monitor-alerts') },
        { id: 'act:incidents', group: '操作', label: '打开告警中心（全部来源）', keywords: '异常 处置 确认 解决 忽略 误报 静默 告警中心', hint: '全部告警', run: () => go('incidents') },
        { id: 'act:incidents-open', group: '操作', label: '处理待处理告警', keywords: '待处理 异常 队列 告警', hint: '状态=待处理', run: () => go('incidents', { status: 'open' }) },
        { id: 'act:reports', group: '操作', label: '打开压测总览与报告', keywords: '报告 导出 压测', hint: '压测总览', run: () => go('reports') },
        { id: 'act:compare', group: '操作', label: '压测对比分析', keywords: '对比 分析 归因 配置差异 压测', hint: '压测对比', run: () => go('stress-compare') },
        { id: 'act:operations', group: '操作', label: '打开运营报告', keywords: '运营 报告 SLA 可用性 容量 周报', hint: '运营报告', run: () => go('operations') },
        { id: 'act:refresh', group: '操作', label: '刷新当前页面与状态', keywords: '刷新 reload', hint: 'F5 亦可', run: () => refreshView() },
        { id: 'act:help', group: '操作', label: '打开术语与口径速查', keywords: '术语 口径 帮助 说明', hint: '帮助', run: () => { store.helpOpen = true; } },
        { id: 'act:theme', group: '操作', label: `切换外观主题（当前：${THEME_LABELS[store.theme] || '跟随系统'}）`, keywords: '外观 主题 暗黑 深色 浅色 跟随系统 dark light theme', hint: '切换', run: () => cycleTheme() },
      );
      paletteTargets.value.slice(0, 20).forEach((t) => {
        items.push({
          id: `target:${t.id}`,
          group: '模型目标',
          label: t.name || t.id,
          keywords: `${t.model || ''} ${t.base_url || ''}`,
          hint: t.model || '',
          icon: NAV[1].icon,
          run: () => go('targets', { focus: t.id }),
        });
      });
      palettePlans.value.slice(0, 20).forEach((p) => {
        items.push({
          id: `plan:${p.id}`,
          group: '拨测计划',
          label: p.name || p.id,
          keywords: p.name || '',
          hint: p.enabled === false ? '已暂停' : '计划',
          icon: NAV.find((n) => n.key === 'dial-management').icon,
          run: () => go('dial-management', { tab: 'plans', focus: p.id }),
        });
      });
      return items;
    });

    function runPaletteItem(item) {
      store.cmdkOpen = false;
      if (item && typeof item.run === 'function') item.run();
    }

    function onGlobalKey(e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (store.cmdkOpen) store.cmdkOpen = false;
        else openPalette();
      }
    }

    function enhanceScrollRegions() {
      const main = document.getElementById('main-content');
      if (!main) return;
      main.querySelectorAll('.table-wrap:not([tabindex])').forEach((el) => {
        el.setAttribute('tabindex', '0');
        el.setAttribute('role', 'region');
        el.setAttribute('aria-label', '数据表格，可横向滚动');
      });
    }

    onMounted(() => {
      if (!window.location.hash) window.history.replaceState(null, '', '#/dashboard');
      handleHash();
      tick();
      clockTimer = setInterval(tick, 1000);
      refreshInfo();
      refreshNotifications();
      infoTimer = setInterval(refreshInfo, 30000);
      notifTimer = setInterval(refreshNotifications, 30000);
      enhanceScrollRegions();
      scrollObserver = new MutationObserver(() => enhanceScrollRegions());
      const main = document.getElementById('main-content');
      if (main) scrollObserver.observe(main, { childList: true, subtree: true });
      window.addEventListener('hashchange', handleHash);
      window.addEventListener('keydown', onGlobalKey);
    });
    onBeforeUnmount(() => {
      clearInterval(clockTimer);
      clearInterval(infoTimer);
      clearInterval(notifTimer);
      clearTimeout(refreshTimer);
      if (scrollObserver) scrollObserver.disconnect();
      window.removeEventListener('hashchange', handleHash);
      window.removeEventListener('keydown', onGlobalKey);
    });

    function skipToContent() {
      const main = document.getElementById('main-content');
      if (main) main.focus();
    }

    return {
      navGroups, favItems, route, timeInfo, health, healthy, clock, refreshing, currentView, meta, currentGroup,
      slotChipClass, nextSwitchText, running, runningCount, monitorCount, runningHash, isNavRunning, go, refreshView, themeTitle, cycleTheme,
      store, isFavorite, toggleFavorite, openPalette, paletteItems, searchRecords, runPaletteItem, skipToContent,
      isNavGroupCollapsed, toggleNavGroup,
    };
  },
  template: `
  <a class="skip-link" href="#main-content" @click.prevent="skipToContent">跳到主要内容</a>
  <div class="app-shell">
    <aside class="sidebar" :class="{ collapsed: store.sidebarCollapsed }">
      <div class="brand">
        <div class="brand-logo">
          <svg viewBox="0 0 24 24" fill="none"><path d="M4 17 L9 10 L13 13 L20 5" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4" cy="17" r="1.8" fill="#a7f3d0"/></svg>
        </div>
        <div>
          <div class="brand-title">模型健康管理系统</div>
          <div class="brand-sub">LLM OPS WORKBENCH</div>
        </div>
      </div>
      <button class="sidebar-toggle" @click="store.sidebarCollapsed = !store.sidebarCollapsed"
              :title="store.sidebarCollapsed ? '展开侧栏' : '收起侧栏'" aria-label="收起或展开侧栏">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
      </button>

      <template v-if="favItems.length">
        <div class="nav-group-title nav-fav-title">收藏</div>
        <nav class="nav">
          <div v-for="n in favItems" :key="'fav-' + n.key" class="nav-item fav" :class="{ active: route.name === n.key, running: isNavRunning(n) }"
               :title="n.label" role="button" tabindex="0" @click="go(n.key)" @keydown.enter="go(n.key)" @keydown.space.prevent="go(n.key)">
            <span v-html="n.icon"></span>
            <span class="nav-label">{{ n.label }}</span>
            <span class="nav-star" title="取消收藏" @click.stop="toggleFavorite(n.key)">★</span>
            <span class="nav-dot"></span>
          </div>
        </nav>
      </template>

      <template v-for="(g, gi) in navGroups" :key="g.title">
        <button type="button" class="nav-group-title"
          :class="{ 'nav-group-title-gap': gi > 0 || favItems.length, 'is-collapsed': isNavGroupCollapsed(g.title), 'has-active': g.items.some((n) => route.name === n.key) }"
          :aria-expanded="!isNavGroupCollapsed(g.title)"
          :title="isNavGroupCollapsed(g.title) ? '展开' + g.title + '分组' : '收起' + g.title + '分组'"
          @click="toggleNavGroup(g.title)">
          <span class="nav-group-caret" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>
          <span class="nav-group-name">{{ g.title }}</span>
          <span v-if="isNavGroupCollapsed(g.title)" class="nav-group-count">{{ g.items.length }}</span>
        </button>
        <div class="nav-group-body" :class="{ 'is-collapsed': isNavGroupCollapsed(g.title) }">
          <nav class="nav">
            <div v-for="n in g.items" :key="n.key" class="nav-item" :class="{ active: route.name === n.key, running: isNavRunning(n), fav: isFavorite(n.key) }"
                 :title="n.label" role="button" tabindex="0" :aria-current="route.name === n.key ? 'page' : null"
                 @click="go(n.key)" @keydown.enter="go(n.key)" @keydown.space.prevent="go(n.key)">
              <span v-html="n.icon"></span>
              <span class="nav-label">{{ n.label }}</span>
              <span class="nav-star" :title="isFavorite(n.key) ? '取消收藏' : '收藏到顶部'" @click.stop="toggleFavorite(n.key)">{{ isFavorite(n.key) ? '★' : '☆' }}</span>
              <span class="nav-dot"></span>
            </div>
          </nav>
        </div>
      </template>
      <div class="sidebar-footer">
        <div class="sidebar-pill" role="button" tabindex="0" title="查看健康监测中心"
             @click="go('monitor')" @keydown.enter="go('monitor')" @keydown.space.prevent="go('monitor')">
          <span class="pulse-dot"></span>
          <span>{{ healthy ? '本机服务运行中' : '服务连接异常' }}</span>
        </div>
        <div class="sidebar-meta">
          <div class="mono">{{ clock }}</div>
          <div>仅监听 127.0.0.1 · 离线运行</div>
          <div>版本 {{ health ? health.version : '0.2.0' }} · 数据本地保存</div>
        </div>
      </div>
    </aside>

    <div class="main-wrap">
      <header class="topbar">
        <div class="topbar-heading">
          <div class="topbar-eyebrow">{{ currentGroup }}</div>
        </div>
        <div class="topbar-spacer"></div>
        <div class="topbar-actions">
          <button class="icon-btn mobile-search" @click="openPalette" title="命令面板" aria-label="打开命令面板">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          </button>
          <div class="topbar-search" role="button" tabindex="0" title="命令面板（Ctrl + K）"
                @click="openPalette" @keydown.enter="openPalette" @keydown.space.prevent="openPalette">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            <span class="grow">搜索页面、目标、记录…</span>
            <span class="kbd">Ctrl K</span>
          </div>
          <div v-if="!healthy" class="topbar-chip offline" title="无法连接本机平台服务，请确认平台进程仍在运行">
            <span class="pulse-dot"></span>
            <span>服务连接中断</span>
          </div>
          <div v-if="runningCount || monitorCount" class="topbar-chip interactive" style="cursor:pointer" title="查看运行中任务与监测" @click="go(runningHash)">
            <span class="pulse-dot"></span>
            <span v-if="runningCount">运行中 {{ runningCount }}</span>
            <span v-if="runningCount && monitorCount"> · </span>
            <span v-if="monitorCount">监测 {{ monitorCount }}</span>
          </div>
          <div :class="slotChipClass" v-if="timeInfo" :title="'下一次时段切换：' + nextSwitchText">
            <span class="pulse-dot" v-if="timeInfo.time_slot === '工作时段'"></span>
            <span>{{ timeInfo.time_slot }}</span>
            <span class="small">{{ nextSwitchText }}</span>
          </div>
          <span class="topbar-divider"></span>
          <NotificationCenter :go="go" />
          <button class="icon-btn theme-toggle" @click="cycleTheme" :title="themeTitle" :aria-label="themeTitle" :data-theme-mode="store.theme">
            <svg v-if="store.theme === 'dark'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>
            <svg v-else-if="store.theme === 'light'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/></svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M7 10a5 5 0 0 1 10 0"/></svg>
          </button>
          <button class="icon-btn" @click="store.helpOpen = true" title="术语与口径速查" aria-label="术语与口径速查">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7"/><path d="M12 17h.01"/></svg>
          </button>
        </div>
      </header>
      <main id="main-content" class="content" tabindex="-1">
        <component :is="currentView" :key="route.name + '-' + route.key" :query="route.query" />
      </main>
    </div>

    <TaskBar :running="running" :go="go" />
    <CommandPalette v-if="store.cmdkOpen" :items="paletteItems" :search-records="searchRecords" @run="runPaletteItem" @close="store.cmdkOpen = false" />
    <GlossaryDrawer :open="store.helpOpen" @close="store.helpOpen = false" />
    <ToastStack />
  </div>`,
};

window.Vue.createApp(App).mount('#app');
