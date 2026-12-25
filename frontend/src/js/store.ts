import { reactive, watch } from 'vue';
import { naiveToast } from './toast-bridge';
import { localIso } from './utils';

interface ToastItem {
  id: number;
  message: string;
  type: string;
}

interface NotificationItem {
  key: string;
  read: boolean;
  time: string;
  silenced?: boolean;
  [k: string]: unknown;
}

interface RecentItem {
  hash: string;
  route: string;
  label: string;
  hint: string;
  ts: number;
}

const LS_KEYS = {
  favorites: 'mh.favorites',
  collapsed: 'mh.sidebarCollapsed',
  taskbar: 'mh.taskbarCollapsed',
  read: 'mh.notifRead',
  alertsOff: 'mh.alertsOff',
  recent: 'mh.recent',
  silence: 'mh.silenceMinutes',
  theme: 'mh.theme',
};

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch (e) {
    return fallback;
  }
}

function writeLS(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    /* 忽略：隐私模式或存储不可用时仅影响持久化 */
  }
}

export const store = reactive({
  toasts: [] as ToastItem[],
  dialRefresh: 0,
  lastDialResult: null as unknown,
  routesTick: 0,

  // 全局外壳状态
  favorites: readLS<string[]>(LS_KEYS.favorites, []),
  sidebarCollapsed: readLS<boolean>(LS_KEYS.collapsed, false),
  taskbarCollapsed: readLS<boolean>(LS_KEYS.taskbar, false),
  cmdkOpen: false,
  notifOpen: false,
  helpOpen: false,
  alertsOff: readLS<boolean>(LS_KEYS.alertsOff, false),

  // 最近访问（命令面板空查询时展示，便于回到刚看过的页面/记录）
  recent: readLS<RecentItem[]>(LS_KEYS.recent, []),

  // 异常静默时长（分钟）：记住上次选择，默认 1 小时
  silenceMinutes: readLS<number>(LS_KEYS.silence, 60),

  // 外观主题：system 跟随系统 / light 浅色 / dark 深色
  theme: readLS<string>(LS_KEYS.theme, 'system'),
  themeEffective: 'light' as 'light' | 'dark',

  // 通知中心
  notifications: [] as NotificationItem[],
  readKeys: readLS<string[]>(LS_KEYS.read, []),
});

// 旧收藏迁移：原「拨测」已并入拨测管理；「时间日历」现为独立页面，保留原键
store.favorites = [...new Set(store.favorites.map((key) => (key === 'dial' ? 'dial-management' : key)))];
// 静默时长只允许三档，历史值损坏时回落到 1 小时
store.silenceMinutes = [15, 60, 240].includes(Number(store.silenceMinutes)) ? Number(store.silenceMinutes) : 60;
// 主题仅允许三档，历史值损坏时回落到跟随系统
const THEME_MODES = ['system', 'light', 'dark'];
export const THEME_LABELS: Record<string, string> = { system: '跟随系统', light: '浅色', dark: '深色' };
if (!THEME_MODES.includes(store.theme)) store.theme = 'system';
// 历史数据可能损坏或被手工改过：只保留形如 #/xxx 的条目，避免面板渲染出无效跳转
store.recent = (Array.isArray(store.recent) ? store.recent : [])
  .filter((r) => r && typeof r.hash === 'string' && r.hash.startsWith('#/'))
  .slice(0, 8);

watch(() => store.favorites, (v) => writeLS(LS_KEYS.favorites, v), { deep: true });
watch(() => store.sidebarCollapsed, (v) => writeLS(LS_KEYS.collapsed, v));
watch(() => store.taskbarCollapsed, (v) => writeLS(LS_KEYS.taskbar, v));
watch(() => store.readKeys, (v) => writeLS(LS_KEYS.read, v), { deep: true });
watch(() => store.alertsOff, (v) => writeLS(LS_KEYS.alertsOff, v));
watch(() => store.recent, (v) => writeLS(LS_KEYS.recent, v), { deep: true });
watch(() => store.silenceMinutes, (v) => writeLS(LS_KEYS.silence, v));

// ---------------- 外观主题 ----------------
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function effectiveTheme(mode = store.theme): 'light' | 'dark' {
  return mode === 'dark' || (mode === 'system' && !!(darkQuery && darkQuery.matches)) ? 'dark' : 'light';
}

export function applyTheme(): void {
  const eff = effectiveTheme();
  store.themeEffective = eff;
  const root = document.documentElement;
  root.dataset.theme = eff;
  root.dataset.themeMode = store.theme;
  root.style.colorScheme = eff;
}

export function setTheme(mode: string): void {
  store.theme = THEME_MODES.includes(mode) ? mode : 'system';
  writeLS(LS_KEYS.theme, store.theme);
  applyTheme();
}

export function cycleTheme(): string {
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
export function setSilenceMinutes(minutes: unknown): number {
  const n = Number(minutes);
  store.silenceMinutes = [15, 60, 240].includes(n) ? n : 60;
  return store.silenceMinutes;
}

let seq = 0;
export function toast(message: unknown, type = 'success', timeout = 3600): number {
  const text = String(message);
  if (naiveToast(type, text, timeout)) return 0;
  const id = ++seq;
  store.toasts.push({ id, message: text, type });
  if (timeout > 0) setTimeout(() => removeToast(id), timeout);
  return id;
}
export function removeToast(id: number): void {
  const idx = store.toasts.findIndex((t) => t.id === id);
  if (idx >= 0) store.toasts.splice(idx, 1);
}

// ---------------- 收藏（侧栏置顶） ----------------
export function isFavorite(key: string): boolean {
  return store.favorites.includes(key);
}
export function toggleFavorite(key: string): void {
  const idx = store.favorites.indexOf(key);
  if (idx >= 0) store.favorites.splice(idx, 1);
  else store.favorites.push(key);
}

// ---------------- 最近访问 ----------------
// 由路由切换处调用：同一地址只保留最新一条，超过 8 条丢弃最旧
const RECENT_MAX = 8;
export function pushRecent(entry: { hash?: string; route?: string; label?: string; hint?: string } | null | undefined): void {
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
export function setNotifications(items: NotificationItem[]): void {
  const prev = new Map(store.notifications.map((n) => [n.key, n]));
  const next = items.map((item) => {
    const old = prev.get(item.key);
    return {
      ...item,
      read: old ? old.read : store.readKeys.includes(item.key),
      time: item.time || (old ? old.time : localIso()),
    };
  });
  // 已静默的排到最后（不干扰当前处置），其余按时间倒序
  next.sort((a, b) => {
    if (!!a.silenced !== !!b.silenced) return a.silenced ? 1 : -1;
    return String(b.time).localeCompare(String(a.time));
  });
  store.notifications = next.slice(0, 50);
}

export function unreadCount(): number {
  return store.notifications.filter((n) => !n.read).length;
}

export function markRead(key: string): void {
  const item = store.notifications.find((n) => n.key === key);
  if (item) item.read = true;
  if (!store.readKeys.includes(key)) store.readKeys.push(key);
  if (store.readKeys.length > 300) store.readKeys.splice(0, store.readKeys.length - 300);
}

export function markAllRead(): void {
  store.notifications.forEach((n) => {
    n.read = true;
    if (!store.readKeys.includes(n.key)) store.readKeys.push(n.key);
  });
}
