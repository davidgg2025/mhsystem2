const { reactive, watch } = window.Vue;

const LS_KEYS = {
  favorites: 'mh.favorites',
  collapsed: 'mh.sidebarCollapsed',
  navCollapsed: 'mh.navCollapsedGroups',
  taskbar: 'mh.taskbarCollapsed',
  read: 'mh.notifRead',
  alertsOff: 'mh.alertsOff',
  recent: 'mh.recent',
  silence: 'mh.silenceMinutes',
  theme: 'mh.theme',
};

function readLS(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function writeLS(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    /* 忽略：隐私模式或存储不可用时仅影响持久化 */
  }
}

export const store = reactive({
  toasts: [],
  dialRefresh: 0,
  lastDialResult: null,
  routesTick: 0,

  // 全局外壳状态
  favorites: readLS(LS_KEYS.favorites, []),
  sidebarCollapsed: readLS(LS_KEYS.collapsed, false),
  navCollapsedGroups: readLS(LS_KEYS.navCollapsed, {}),
  taskbarCollapsed: readLS(LS_KEYS.taskbar, false),
  cmdkOpen: false,
  notifOpen: false,
  helpOpen: false,
  alertsOff: readLS(LS_KEYS.alertsOff, false),

  // 最近访问（命令面板空查询时展示，便于回到刚看过的页面/记录）
  recent: readLS(LS_KEYS.recent, []),

  // 异常静默时长（分钟）：记住上次选择，默认 1 小时
  silenceMinutes: readLS(LS_KEYS.silence, 60),

  // 外观主题：system 跟随系统 / light 浅色 / dark 深色
  theme: readLS(LS_KEYS.theme, 'system'),
  themeEffective: 'light',

  // 通知中心
  notifications: [],
  readKeys: readLS(LS_KEYS.read, []),
});

// 旧收藏迁移：原「拨测」已并入拨测管理；「时间日历」现为独立页面，保留原键
store.favorites = [...new Set(store.favorites.map((key) => (key === 'dial' ? 'dial-management' : key)))];
// 侧栏分类折叠状态：只保留显式为 true 的布尔项，历史/损坏数据直接丢弃
const rawNavCollapsed = store.navCollapsedGroups;
const cleanNavCollapsed = {};
if (rawNavCollapsed && typeof rawNavCollapsed === 'object' && !Array.isArray(rawNavCollapsed)) {
  Object.entries(rawNavCollapsed).forEach(([title, collapsed]) => {
    if (collapsed === true) cleanNavCollapsed[title] = true;
  });
}
store.navCollapsedGroups = cleanNavCollapsed;
// 静默时长只允许三档，历史值损坏时回落到 1 小时
store.silenceMinutes = [15, 60, 240].includes(Number(store.silenceMinutes)) ? Number(store.silenceMinutes) : 60;
// 主题仅允许三档，历史值损坏时回落到跟随系统
const THEME_MODES = ['system', 'light', 'dark'];
export const THEME_LABELS = { system: '跟随系统', light: '浅色', dark: '深色' };
if (!THEME_MODES.includes(store.theme)) store.theme = 'system';
// 历史数据可能损坏或被手工改过：只保留形如 #/xxx 的条目，避免面板渲染出无效跳转
store.recent = (Array.isArray(store.recent) ? store.recent : [])
  .filter((r) => r && typeof r.hash === 'string' && r.hash.startsWith('#/'))
  .slice(0, 8);

watch(() => store.favorites, (v) => writeLS(LS_KEYS.favorites, v), { deep: true });
watch(() => store.sidebarCollapsed, (v) => writeLS(LS_KEYS.collapsed, v));
watch(() => store.navCollapsedGroups, (v) => writeLS(LS_KEYS.navCollapsed, v), { deep: true });
watch(() => store.taskbarCollapsed, (v) => writeLS(LS_KEYS.taskbar, v));
watch(() => store.readKeys, (v) => writeLS(LS_KEYS.read, v), { deep: true });
watch(() => store.alertsOff, (v) => writeLS(LS_KEYS.alertsOff, v));
watch(() => store.recent, (v) => writeLS(LS_KEYS.recent, v), { deep: true });
watch(() => store.silenceMinutes, (v) => writeLS(LS_KEYS.silence, v));

// ---------------- 外观主题 ----------------
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function effectiveTheme(mode = store.theme) {
  return mode === 'dark' || (mode === 'system' && !!(darkQuery && darkQuery.matches)) ? 'dark' : 'light';
}

export function applyTheme() {
  const eff = effectiveTheme();
  store.themeEffective = eff;
  const root = document.documentElement;
  root.dataset.theme = eff;
  root.dataset.themeMode = store.theme;
  root.style.colorScheme = eff;
}

export function setTheme(mode) {
  store.theme = THEME_MODES.includes(mode) ? mode : 'system';
  writeLS(LS_KEYS.theme, store.theme);
  applyTheme();
}

export function cycleTheme() {
  const next = THEME_MODES[(THEME_MODES.indexOf(store.theme) + 1) % THEME_MODES.length];
  setTheme(next);
  return next;
}

watch(() => store.theme, () => applyTheme());
if (darkQuery) {
  const onSystemThemeChange = () => { if (store.theme === 'system') applyTheme(); };
  if (darkQuery.addEventListener) darkQuery.addEventListener('change', onSystemThemeChange);
  else if (darkQuery.addListener) darkQuery.addListener(onSystemThemeChange);
}
applyTheme();

// ---------------- 异常静默时长 ----------------
export function setSilenceMinutes(minutes) {
  const n = Number(minutes);
  store.silenceMinutes = [15, 60, 240].includes(n) ? n : 60;
  return store.silenceMinutes;
}

let seq = 0;
export function toast(message, type = 'success', timeout = 3600) {
  const id = ++seq;
  store.toasts.push({ id, message: String(message), type });
  if (timeout > 0) setTimeout(() => removeToast(id), timeout);
  return id;
}
export function removeToast(id) {
  const idx = store.toasts.findIndex((t) => t.id === id);
  if (idx >= 0) store.toasts.splice(idx, 1);
}

// ---------------- 收藏（侧栏置顶） ----------------
export function isFavorite(key) {
  return store.favorites.includes(key);
}
export function toggleFavorite(key) {
  const idx = store.favorites.indexOf(key);
  if (idx >= 0) store.favorites.splice(idx, 1);
  else store.favorites.push(key);
}

// ---------------- 最近访问 ----------------
// 由路由切换处调用：同一地址只保留最新一条，超过 8 条丢弃最旧
const RECENT_MAX = 8;
export function pushRecent(entry) {
  if (!entry || typeof entry.hash !== 'string' || !entry.hash.startsWith('#/')) return;
  const rest = store.recent.filter((r) => r.hash !== entry.hash);
  rest.unshift({
    hash: entry.hash,
    route: entry.route || '',
    label: entry.label || entry.hash,
    hint: entry.hint || '',
    ts: Date.now(),
  });
  store.recent = rest.slice(0, RECENT_MAX);
}

// ---------------- 通知中心 ----------------
// 以事件键去重：同一事件持续存在时只更新内容与时间，不重复堆叠
export function setNotifications(items) {
  const prev = new Map(store.notifications.map((n) => [n.key, n]));
  const next = items.map((item) => {
    const old = prev.get(item.key);
    return {
      ...item,
      read: old ? old.read : store.readKeys.includes(item.key),
      time: item.time || (old ? old.time : new Date().toISOString()),
    };
  });
  // 已静默的排到最后（不干扰当前处置），其余按时间倒序
  next.sort((a, b) => {
    if (!!a.silenced !== !!b.silenced) return a.silenced ? 1 : -1;
    return String(b.time).localeCompare(String(a.time));
  });
  store.notifications = next.slice(0, 50);
}

export function unreadCount() {
  return store.notifications.filter((n) => !n.read).length;
}

export function markRead(key) {
  const item = store.notifications.find((n) => n.key === key);
  if (item) item.read = true;
  if (!store.readKeys.includes(key)) store.readKeys.push(key);
  if (store.readKeys.length > 300) store.readKeys.splice(0, store.readKeys.length - 300);
}

export function markAllRead() {
  store.notifications.forEach((n) => {
    n.read = true;
    if (!store.readKeys.includes(n.key)) store.readKeys.push(n.key);
  });
}
