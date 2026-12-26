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

// 旧路由兼容：模块化改造后保留旧地址可用，内部统一跳到新页签
const ROUTE_ALIASES: Record<string, { name: string; query?: Record<string, string> }> = {
  dial: { name: 'dial-test' },
  'dial-management': { name: 'dial-strategies' },
  'dial-overview': { name: 'history' },
  stress: { name: 'stress-run' },
  'stress-overview': { name: 'reports' },
  'stress-compare': { name: 'stress-analysis' },
  'monitor-overview': { name: 'monitor' },
  operations: { name: 'dial-operations' },
};

export function parseRouteHash(rawHash: string, knownViews: Record<string, unknown>): ParsedRoute {
  const raw = (rawHash || '#/dashboard').replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const query: Record<string, string> = {};
  if (queryPart) {
    new URLSearchParams(queryPart).forEach((v, k) => { query[k] = v; });
  }
  // 兼容旧的“拨测任务”页签地址：策略 / 计划 / 时间日历分别导向新页签
  if (pathPart === 'dial-management') {
    const tab = query.tab;
    delete query.tab;
    if (tab === 'calendar') return { name: 'calendar', query: {}, alias: true };
    if (tab === 'plans') return { name: 'dial-plans', query, alias: true };
    return { name: 'dial-strategies', query, alias: true };
  }
  // 兼容旧深链：带记录参数的历史/压测总览地址自动落到对应记录页
  if (pathPart === 'history' && (query.open || query.status || query.page || query.keyword)) {
    return { name: 'dial-records', query, alias: true };
  }
  if (pathPart === 'reports') {
    if (query.compare) {
      const ids = String(query.compare).split(',').filter((x) => x.length).slice(0, 4);
      if (ids.length >= 2) return { name: 'stress-analysis', query: { ids: ids.map(encodeURIComponent).join(',') }, alias: true };
    }
    if (query.open || query.status || query.page || query.keyword) {
      return { name: 'stress-records', query, alias: true };
    }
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
    const focusLabel = name === 'dial-plans' ? '计划' : name === 'targets' ? '目标' : '对象';
    parts.push(`${focusLabel} ${String(focusId).slice(0, 12)}`);
  }
  if (targetId) parts.push(`目标 ${String(targetId).slice(0, 12)}`);
  if (eventId) parts.push(`事件 ${String(eventId).slice(0, 12)}`);
  const tab = params.get('tab');
  if (!parts.length && tab && TAB_LABELS[tab]) parts.push(TAB_LABELS[tab]);
  return parts.length ? `${base} · ${parts.join(' / ')}` : base;
}
