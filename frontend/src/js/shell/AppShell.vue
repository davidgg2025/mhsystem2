<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { api } from '../api';
import { slotClass, fmtDuration, statusInfo } from '../utils';
import { store, isFavorite, toggleFavorite, pushRecent, cycleTheme, THEME_LABELS } from '../store';
import ToastStack from '../components/ToastStack.vue';
import GlossaryDrawer from '../ui/GlossaryDrawer.vue';
import CommandPalette from './CommandPalette.vue';
import NotificationCenter from './NotificationCenter.vue';
import TaskBar from './TaskBar.vue';
import { refreshNotifications } from './notifications';
import { parseRouteHash, describeRoute, type NavItem, type NavGroupDef, type PageMeta } from './route';

interface ModuleTab {
  key: string;
  label: string;
}
interface ModuleDef {
  key: string;
  label: string;
  base: string;
  tabs: ModuleTab[];
}
interface ShellConfig {
  nav: NavItem[];
  navGroups: NavGroupDef[];
  pageMeta: PageMeta;
  views: Record<string, any>;
  modules: ModuleDef[];
}

const props = defineProps<{ config: ShellConfig }>();
const { nav, navGroups: navGroupDefs, pageMeta, views, modules } = props.config;
// 旧收藏/最近访问里保存过的旧路由键映射到新页签
const LEGACY_NAV_ALIAS: Record<string, string> = {
  dial: 'dial-test',
  'dial-management': 'dial-strategies',
  stress: 'stress-run',
  'stress-compare': 'stress-analysis',
  operations: 'dial-operations',
};
function resolveNavKey(key: string): string {
  return LEGACY_NAV_ALIAS[key] || key;
}

const initialRoute = parseRouteHash(window.location.hash, views);
const route = reactive({ name: initialRoute.name, query: initialRoute.query, key: 0 });
let hashInitialized = false;
const timeInfo = ref<any>(null);
const health = ref<any>(null);
const healthy = ref(true);
const running = ref<any>(null);
const clock = ref('');
const refreshing = ref(false);
const paletteTargets = ref<any[]>([]);
const palettePlans = ref<any[]>([]);
let clockTimer: ReturnType<typeof setInterval> | null = null;
let infoTimer: ReturnType<typeof setInterval> | null = null;
let notifTimer: ReturnType<typeof setInterval> | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let refreshRaf = 0;
let scrollObserver: MutationObserver | null = null;
let a11yObserver: MutationObserver | null = null;
let scrollRaf = 0;
let pendingScrollRoots: Element[] = [];

function navIcon(key: string): string {
  const item = nav.find((n) => n.key === key);
  return item ? item.icon : '';
}

function handleHash() {
  const { name, query, alias } = parseRouteHash(window.location.hash, views);
  const params = new URLSearchParams(query);
  const qs = params.toString();
  if (alias) window.history.replaceState(null, '', '#/' + name + (qs ? '?' + qs : ''));
  pushRecent({ hash: '#/' + name + (qs ? '?' + qs : ''), route: name, label: describeRoute(name, qs, pageMeta) });
  route.name = name;
  route.query = query;
  if (hashInitialized) route.key++;
  else hashInitialized = true;
  window.scrollTo({ top: 0, behavior: 'instant' });
  const pageMetaEntry = pageMeta[name] || pageMeta.dashboard;
  document.title = `${pageMetaEntry[0]} · 模型运营组件`;
}

function tick() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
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

function go(key: string, query?: Record<string, any>) {
  const qs = query ? `?${new URLSearchParams(query).toString()}` : '';
  window.location.hash = `#/${key}${qs}`;
}
function refreshView() {
  route.key++;
  refreshInfo();
  refreshNotifications();
  refreshing.value = false;
  if (refreshTimer) clearTimeout(refreshTimer);
  if (refreshRaf) cancelAnimationFrame(refreshRaf);
  refreshRaf = requestAnimationFrame(() => { refreshing.value = true; refreshRaf = 0; });
  refreshTimer = setTimeout(() => { refreshing.value = false; refreshTimer = null; }, 620);
}

const currentView = computed(() => views[route.name] || views.dashboard);
// 路由归属的模块：用于侧栏高亮与模块内横向子页签
const moduleOfRoute = computed(() => modules.find((m) => m.tabs.some((t) => t.key === route.name)) || null);
const currentModule = moduleOfRoute;
function moduleBase(key: string): string {
  const m = modules.find((x) => x.tabs.some((t) => t.key === key));
  return m ? m.base : key;
}
function isNavActive(n: NavItem): boolean {
  return moduleBase(n.key) === moduleBase(route.name);
}
const currentGroup = computed(() => {
  if (currentModule.value) return currentModule.value.label;
  const g = navGroupDefs.find((x) => x.keys.includes(route.name));
  return g ? g.title : navGroupDefs[0].title;
});
const isDemo = computed(() => !!(health.value && health.value.mode === 'demo'));
const themeTitle = computed(() => {
  const cur = THEME_LABELS[store.theme] || '跟随系统';
  const next = ({ system: '浅色', light: '深色', dark: '跟随系统' } as Record<string, string>)[store.theme] || '浅色';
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
// 顶栏只显示短倒计时，完整文案放在 title，避免挤压搜索框与工具按钮
const nextSwitchShort = computed(() => {
  if (!timeInfo.value) return '';
  const sec = Number(timeInfo.value.next_switch_in_sec || 0);
  if (sec >= 86400) return `${Math.floor(sec / 86400)} 天后`;
  if (sec >= 3600) return `${Math.floor(sec / 3600)} 小时后`;
  if (sec >= 60) return `${Math.max(1, Math.round(sec / 60))} 分钟后`;
  return '即将切换';
});
const navSections = computed(() => navGroupDefs.map((g) => ({
  title: g.title,
  // 低频入口（模块设置、压测对比）不占侧栏，仍可从模块页内入口与命令面板直达
  items: g.keys.map((key) => nav.find((n) => n.key === key)).filter((n): n is NavItem => Boolean(n) && !n!.hidden),
})));
const favItems = computed(() => store.favorites
  .map((key) => nav.find((n) => n.key === resolveNavKey(key)))
  .filter((n): n is NavItem => Boolean(n) && !n!.hidden));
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
  if (stressRunning.value) return 'stress-run';
  if (planRunningCount.value > 0) return 'dial-plans';
  if (monitorCount.value > 0) return 'monitor';
  return 'stress-run';
});
function isNavRunning(n: NavItem) {
  if (n.key === 'reports') return stressRunning.value;
  if (n.key === 'history') return planRunningCount.value > 0;
  return false;
}

watch(hasTaskbar, (v) => {
  document.body.classList.toggle('has-taskbar', !!v);
}, { immediate: true });

// ---------------- 命令面板 ----------------
// 记录检索：输入 ≥2 个字符时按名称/编号检索拨测记录、压测任务与异常，
// 选中后复用各页面已有深链（#/history?open=、#/reports?open=、#/incidents?id=）
const RECORD_STATUS_EXTRA: Record<string, string> = {
  finished: '已完成', stopped: '已停止', queued: '排队中', circuit_open: '已熔断',
  open: '待处理', acknowledged: '已确认', in_progress: '处理中',
  resolved: '已解决', ignored: '已忽略', false_positive: '误报',
};
function recordStatusLabel(status: string | null | undefined): string {
  return (status && RECORD_STATUS_EXTRA[status]) || statusInfo(status).label;
}
function shortRecordId(id: unknown): string {
  return String(id || '').slice(0, 8);
}
function dialRecordItem(d: any) {
  const when = String(d.created_at || '').replace('T', ' ').slice(5, 16);
  return {
    id: `rec:dial:${d.id}`,
    group: '拨测记录',
    label: `${d.target_name || '拨测记录'}${when ? ' · ' + when : ''}`,
    keywords: `${d.id} ${d.model_name || ''} ${d.status || ''}`,
    hint: `${recordStatusLabel(d.status)} · #${shortRecordId(d.id)}`,
    icon: navIcon('dial-records') || navIcon('history'),
    run: () => go('dial-records', { open: d.id }),
  };
}
function stressRecordItem(t: any) {
  const when = String(t.created_at || t.started_at || '').replace('T', ' ').slice(5, 16);
  return {
    id: `rec:task:${t.id}`,
    group: '压测任务',
    label: `${t.name || '压测任务'}${when ? ' · ' + when : ''}`,
    keywords: `${t.id} ${t.target_name || ''} ${t.status || ''}`,
    hint: `${recordStatusLabel(t.status)} · #${shortRecordId(t.id)}`,
    icon: navIcon('stress-records') || navIcon('reports'),
    run: () => go('stress-records', { open: t.id }),
  };
}
function incidentRecordItem(inc: any) {
  const who = inc.target_name ? ` · ${inc.target_name}` : '';
  const targetRoute = inc.source === 'dial' ? 'dial-alerts' : 'monitor-alerts';
  return {
    id: `rec:incident:${inc.id}`,
    group: '异常记录',
    label: `${inc.title || '异常记录'}${who}`,
    keywords: `${inc.id} ${inc.summary || ''} ${inc.kind || ''} ${inc.status || ''}`,
    hint: `${recordStatusLabel(inc.status)} · #${shortRecordId(inc.id)}`,
    icon: navIcon(targetRoute),
    run: () => go(targetRoute, { id: inc.id }),
  };
}
async function searchRecords(raw: string) {
  const kw = String(raw || '').trim();
  if (kw.length < 2) return [];
  const lower = kw.toLowerCase();
  const isId = /^[0-9a-f]{8,32}$/i.test(kw);
  const jobs: Array<Promise<any[]>> = [];
  if (isId) {
    // 直接粘贴编号：按主键查三类记录，命中即可跳转
    jobs.push(api.get<any>(`/api/dials/${kw}`)
      .then((r) => (r && r.id ? [dialRecordItem(r)] : [])).catch(() => []));
    jobs.push(api.get<any>(`/api/stress/tasks/${kw}`)
      .then((r) => (r && r.id ? [stressRecordItem(r)] : [])).catch(() => []));
    jobs.push(api.get<any>(`/api/incidents/${kw}`)
      .then((r) => (r && r.id ? [incidentRecordItem(r)] : [])).catch(() => []));
  } else {
    jobs.push(api.get<any>(`/api/dials?keyword=${encodeURIComponent(kw)}&limit=6&view=summary`)
      .then((r) => ((r && r.items) || []).map(dialRecordItem)).catch(() => []));
    jobs.push(api.get<any>(`/api/stress/tasks?keyword=${encodeURIComponent(kw)}&limit=6`)
      .then((r) => (Array.isArray(r) ? r : (r && r.items) || []).map(stressRecordItem)).catch(() => []));
    // 异常接口无关键字检索，取最近 100 条在前端匹配标题/摘要/目标名
    jobs.push(api.get<any>('/api/incidents?limit=100')
      .then((r) => ((r && r.items) || []).filter((inc: any) => {
        const hay = `${inc.id} ${inc.title || ''} ${inc.summary || ''} ${inc.target_name || ''} ${inc.kind || ''}`.toLowerCase();
        return hay.includes(lower);
      }).slice(0, 6).map(incidentRecordItem)).catch(() => []));
  }
  const groups = await Promise.all(jobs);
  const out: any[] = [];
  const seen = new Set<string>();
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
      api.get<any>('/api/targets').catch(() => []),
      api.get<any>('/api/plans').catch(() => []),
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
function relativeTime(ts: unknown) {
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
  const items: any[] = [];
  // 最近访问排在最前：Ctrl+K 打开面板直接回车就能回到刚才的页面或记录
  store.recent.slice(0, 5).forEach((r) => {
    const navItem = nav.find((n) => n.key === r.route) || nav[0];
    items.push({
      id: `recent:${r.hash}`,
      group: '最近访问',
      label: r.label || r.hash,
      keywords: '最近访问 刚才看过',
      hint: relativeTime(r.ts),
      icon: navItem.icon,
      recentOnly: true,
      run: () => {
        if (window.location.hash === r.hash) refreshView();
        else window.location.hash = r.hash;
      },
    });
  });
  nav.forEach((n) => {
    // keywords 带上路由键：习惯英文的同事可以输入 monitor / targets / incidents 直达
    items.push({ id: `nav:${n.key}`, group: '页面', label: `打开 ${n.label}`, keywords: `${n.label} ${n.key}`, icon: n.icon, hint: (pageMeta[n.key] || pageMeta.dashboard)[0], run: () => go(n.key) });
  });
  items.push(
    { id: 'act:dial', group: '操作', label: '发起一次单轮拨测', keywords: '拨测 测试 探测', hint: '拨测测试', run: () => go('dial-test') },
    { id: 'act:dial-strategies', group: '操作', label: '管理拨测策略', keywords: '拨测 策略 模板', hint: '拨测策略', run: () => go('dial-strategies') },
    { id: 'act:plan', group: '操作', label: '新建拨测计划', keywords: '拨测 计划 调度 定时', hint: '拨测计划', run: () => go('dial-plans') },
    { id: 'act:stress', group: '操作', label: '执行压测', keywords: '压测 并发 容量', hint: '执行压测', run: () => go('stress-run') },
    { id: 'act:stress-strategies', group: '操作', label: '管理压测策略', keywords: '压测 策略 模板', hint: '压测策略', run: () => go('stress-strategies') },
    { id: 'act:monitor', group: '操作', label: '查看健康监测与异常事件', keywords: '健康 监测 异常 事件', hint: '监测总览', run: () => go('monitor') },
    { id: 'act:dial-alerts', group: '操作', label: '查看拨测告警', keywords: '拨测 告警 SLO 确认 静默 异常 处置 待处理', hint: '拨测告警', run: () => go('dial-alerts') },
    { id: 'act:monitor-alerts', group: '操作', label: '查看监测告警', keywords: '监测 告警 离线 阈值 确认 静默 异常 处置 待处理', hint: '监测告警', run: () => go('monitor-alerts') },
    { id: 'act:reports', group: '操作', label: '打开压测记录与报告', keywords: '记录 报告 导出 压测', hint: '压测记录', run: () => go('stress-records') },
    { id: 'act:compare', group: '操作', label: '压测数据分析', keywords: '对比 分析 归因 配置差异 压测', hint: '数据分析', run: () => go('stress-analysis') },
    { id: 'act:dial-analysis', group: '操作', label: '拨测数据分析', keywords: '拨测 分析 版本 对比', hint: '数据分析', run: () => go('dial-analysis') },
    { id: 'act:monitor-analysis', group: '操作', label: '监测数据分析', keywords: '监测 分析 健康分 维度', hint: '数据分析', run: () => go('monitor-analysis') },
    { id: 'act:dial-operations', group: '操作', label: '拨测运营报告', keywords: '运营 报告 拨测 SLA 周报', hint: '运营报告', run: () => go('dial-operations') },
    { id: 'act:stress-operations', group: '操作', label: '压测运营报告', keywords: '运营 报告 压测 容量 周报', hint: '运营报告', run: () => go('stress-operations') },
    { id: 'act:monitor-operations', group: '操作', label: '监测运营报告', keywords: '运营 报告 监测 可用性 周报', hint: '运营报告', run: () => go('monitor-operations') },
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
      icon: nav[1].icon,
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
      icon: navIcon('dial-plans'),
      run: () => go('dial-plans', { focus: p.id }),
    });
  });
  return items;
});

function runPaletteItem(item: any) {
  store.cmdkOpen = false;
  if (item && typeof item.run === 'function') item.run();
}

function onGlobalKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    if (store.cmdkOpen) store.cmdkOpen = false;
    else openPalette();
  }
}

// 滚动容器增强：只处理新增节点中的 .table-wrap，避免每次 DOM 变化全量扫描 #main-content
function markTableWrap(el: Element) {
  if (!el.classList.contains('table-wrap') || el.hasAttribute('tabindex')) return;
  el.setAttribute('tabindex', '0');
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', '数据表格，可横向滚动');
}
// Naive UI 的 InputNumber 加减按钮只有图标，补可访问名称（依赖输入框 aria-label/placeholder）
function markNumberBox(box: Element) {
  const input = box.querySelector('input');
  const base = (input?.getAttribute('aria-label') || input?.getAttribute('placeholder') || '数值').trim();
  const buttons = box.querySelectorAll('button');
  if (buttons.length >= 1 && !buttons[0].getAttribute('aria-label')) buttons[0].setAttribute('aria-label', `${base} 减少`);
  if (buttons.length >= 2 && !buttons[1].getAttribute('aria-label')) buttons[1].setAttribute('aria-label', `${base} 增加`);
}
function enhanceNumberBoxes(root?: ParentNode | null) {
  const scope: ParentNode = root || document;
  if (scope instanceof Element && scope.matches('.n-input-number')) markNumberBox(scope);
  scope.querySelectorAll('.n-input-number').forEach(markNumberBox);
}
function enhanceScrollRegions(root?: Element | null) {
  const scope: ParentNode | null = root || document.getElementById('main-content');
  if (!scope) return;
  if (scope instanceof Element) markTableWrap(scope);
  scope.querySelectorAll('.table-wrap:not([tabindex])').forEach(markTableWrap);
}
function onScrollMutations(records: MutationRecord[]) {
  let added = false;
  for (const rec of records) {
    rec.addedNodes.forEach((node) => {
      if (node instanceof Element) {
        pendingScrollRoots.push(node);
        added = true;
      }
    });
  }
  if (!added || scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    const roots = pendingScrollRoots;
    pendingScrollRoots = [];
    roots.forEach((el) => enhanceScrollRegions(el));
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
  enhanceNumberBoxes();
  if (typeof MutationObserver !== 'undefined') {
    scrollObserver = new MutationObserver(onScrollMutations);
    const main = document.getElementById('main-content');
    if (main) scrollObserver.observe(main, { childList: true, subtree: true });
    // 数字输入可能渲染在弹窗 Teleport 中，监听 body 新增节点补齐按钮名称
    a11yObserver = new MutationObserver((records) => {
      records.forEach((rec) => {
        rec.addedNodes.forEach((node) => {
          if (node instanceof Element) enhanceNumberBoxes(node);
        });
      });
    });
    a11yObserver.observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener('hashchange', handleHash);
  window.addEventListener('keydown', onGlobalKey);
});
onBeforeUnmount(() => {
  if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
  if (infoTimer) { clearInterval(infoTimer); infoTimer = null; }
  if (notifTimer) { clearInterval(notifTimer); notifTimer = null; }
  if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
  if (refreshRaf) { cancelAnimationFrame(refreshRaf); refreshRaf = 0; }
  if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
  pendingScrollRoots = [];
  if (scrollObserver) { scrollObserver.disconnect(); scrollObserver = null; }
  if (a11yObserver) { a11yObserver.disconnect(); a11yObserver = null; }
  window.removeEventListener('hashchange', handleHash);
  window.removeEventListener('keydown', onGlobalKey);
});

function skipToContent() {
  const main = document.getElementById('main-content');
  if (main) main.focus();
}
</script>

<template>
  <a class="skip-link" href="#main-content" @click.prevent="skipToContent">跳到主要内容</a>
  <div class="app-shell">
    <aside class="sidebar" :class="{ collapsed: store.sidebarCollapsed }">
      <div class="brand">
        <div class="brand-logo">
          <svg viewBox="0 0 24 24" fill="none"><path d="M4 17 L9 10 L13 13 L20 5" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4" cy="17" r="1.8" fill="#a7f3d0"/></svg>
        </div>
        <div>
          <div class="brand-title">模型运营组件</div>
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
          <div v-for="n in favItems" :key="'fav-' + n.key" class="nav-item fav" :class="{ active: isNavActive(n), running: isNavRunning(n) }"
               :title="n.label" role="button" tabindex="0" @click="go(n.key)" @keydown.enter="go(n.key)" @keydown.space.prevent="go(n.key)">
            <span v-html="n.icon"></span>
            <span class="nav-label">{{ n.label }}</span>
            <span class="nav-star" title="取消收藏" @click.stop="toggleFavorite(n.key)">★</span>
            <span class="nav-dot"></span>
          </div>
        </nav>
      </template>

      <template v-for="(g, gi) in navSections" :key="g.title">
        <div class="nav-group-title" :class="{ 'nav-group-title-gap': gi > 0 || favItems.length }">{{ g.title }}</div>
        <nav class="nav">
          <div v-for="n in g.items" :key="n.key" class="nav-item" :class="{ active: isNavActive(n), running: isNavRunning(n), fav: isFavorite(n.key) }"
               :title="n.label" role="button" tabindex="0" :aria-current="isNavActive(n) ? 'page' : undefined"
               @click="go(n.key)" @keydown.enter="go(n.key)" @keydown.space.prevent="go(n.key)">
            <span v-html="n.icon"></span>
            <span class="nav-label">{{ n.label }}</span>
            <span class="nav-star" :title="isFavorite(n.key) ? '取消收藏' : '收藏到顶部'" @click.stop="toggleFavorite(n.key)">{{ isFavorite(n.key) ? '★' : '☆' }}</span>
            <span class="nav-dot"></span>
          </div>
        </nav>
      </template>
      <div class="sidebar-footer">
        <div class="sidebar-pill" role="button" tabindex="0" title="查看健康监测中心"
             @click="go('monitor')" @keydown.enter="go('monitor')" @keydown.space.prevent="go('monitor')">
          <span class="pulse-dot"></span>
          <span>{{ healthy ? '本机服务运行中' : '服务连接异常' }}</span>
        </div>
        <div class="sidebar-meta">
          <div v-if="isDemo" class="sidebar-demo">演示模式 · 预置数据</div>
          <div class="mono">{{ clock }}</div>
          <div>仅监听 127.0.0.1 · 离线运行</div>
          <div>版本 {{ health ? health.version : '—' }} · 数据本地保存</div>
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
          <div v-if="isDemo" class="topbar-chip demo interactive" role="button" tabindex="0"
               title="当前为演示模式：展示预置演示数据，与生产数据隔离；点击前往系统设置"
               aria-label="演示模式，点击前往系统设置切换"
               @click="go('settings')" @keydown.enter="go('settings')" @keydown.space.prevent="go('settings')">
            <span class="pulse-dot"></span>
            <span>演示模式</span>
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
          <div :class="slotChipClass" v-if="timeInfo" :title="'下次切换：' + nextSwitchText" :aria-label="timeInfo.time_slot + '，' + nextSwitchText">
            <span class="pulse-dot" v-if="timeInfo.time_slot === '工作时段'"></span>
            <span>{{ timeInfo.time_slot }}</span>
            <span class="small">{{ nextSwitchShort }}</span>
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
      <main id="main-content" class="content" :class="{ 'has-module-tabs': !!currentModule }" tabindex="-1">
        <div v-if="currentModule" class="module-tabs-bar">
          <div class="segmented page-tabs module-tabs" role="tablist" :aria-label="currentModule.label + '子模块页签'">
            <button v-for="t in currentModule.tabs" :key="t.key" type="button" role="tab"
              :aria-selected="route.name === t.key ? 'true' : 'false'" :class="{ active: route.name === t.key }"
              @click="go(t.key)">{{ t.label }}</button>
          </div>
        </div>
        <component :is="currentView" :key="route.name + '-' + route.key" :query="route.query" />
      </main>
    </div>

    <TaskBar :running="running" :go="go" />
    <CommandPalette v-if="store.cmdkOpen" :items="paletteItems" :search-records="searchRecords" @run="runPaletteItem" @close="store.cmdkOpen = false" />
    <GlossaryDrawer :open="store.helpOpen" @close="store.helpOpen = false" />
    <ToastStack />
  </div>
</template>

<style scoped>
.topbar-chip.demo {
  background: var(--st-warn-bg);
  color: var(--st-warn);
  border-color: transparent;
  cursor: pointer;
}
.topbar-chip.demo:hover { border-color: var(--st-warn-line); }
.topbar-chip.demo .pulse-dot { background: var(--st-warn); }
.sidebar-demo { color: var(--st-warn); font-weight: 600; }
</style>
