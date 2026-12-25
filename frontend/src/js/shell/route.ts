// hash 路由解析与标题描述（纯函数，便于独立验证）
export interface NavItem {
  key: string;
  label: string;
  icon: string;
  hidden?: boolean;
}

export interface NavGroupDef {
  title: string;
  keys: string[];
}

export interface PageMeta {
  [key: string]: [string, string];
}

export interface ParsedRoute {
  name: string;
  query: Record<string, string>;
  alias: boolean;
}

const ROUTE_ALIASES: Record<string, { name: string; query?: Record<string, string> }> = {
  dial: { name: 'dial-management', query: { tab: 'strategies' } },
};

export function parseRouteHash(rawHash: string, knownViews: Record<string, unknown>): ParsedRoute {
  const raw = (rawHash || '#/dashboard').replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const query: Record<string, string> = {};
  if (queryPart) {
    new URLSearchParams(queryPart).forEach((v, k) => { query[k] = v; });
  }
  // 兼容旧入口：拨测管理里的“时间日历”页签已拆为独立页面
  if (pathPart === 'dial-management' && query.tab === 'calendar') {
    return { name: 'calendar', query: {}, alias: true };
  }
  const alias = ROUTE_ALIASES[pathPart];
  const known = pathPart && Object.prototype.hasOwnProperty.call(knownViews, pathPart);
  const name = alias ? alias.name : (known ? pathPart : 'dashboard');
  if (alias && !query.tab && alias.query) Object.assign(query, alias.query);
  return { name, query, alias: !!alias };
}

// 最近访问：把当前地址翻译成一句人能读懂的话，供命令面板空查询时回到刚看过的地方
const TAB_LABELS: Record<string, string> = { strategies: '拨测策略', plans: '拨测计划', group: '任务组' };

export function describeRoute(name: string, query: string | URLSearchParams | undefined, pageMeta: PageMeta): string {
  const base = (pageMeta[name] || pageMeta.dashboard)[0];
  const params = new URLSearchParams(query || '');
  const parts: string[] = [];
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
