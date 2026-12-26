import { describe, expect, it } from 'vitest';
import { describeRoute, parseRouteHash, type PageMeta } from './route';

const VIEWS = {
  dashboard: {},
  history: {},
  'dial-strategies': {},
  'dial-test': {},
  'dial-plans': {},
  'dial-records': {},
  'dial-settings': {},
  'dial-operations': {},
  calendar: {},
  targets: {},
  reports: {},
  'stress-strategies': {},
  'stress-run': {},
  'stress-records': {},
  'stress-analysis': {},
  monitor: {},
  'monitor-analysis': {},
  incidents: {},
};

const PAGE_META: PageMeta = {
  dashboard: ['工作台', 'desc'],
  history: ['拨测总览', 'desc'],
  'dial-strategies': ['拨测策略', 'desc'],
  'dial-test': ['拨测测试', 'desc'],
  'dial-plans': ['拨测计划', 'desc'],
  'dial-records': ['拨测记录', 'desc'],
  'stress-analysis': ['数据分析', 'desc'],
  'dial-operations': ['运营报告', 'desc'],
  targets: ['模型目标', 'desc'],
};

describe('parseRouteHash', () => {
  it('默认与标准 hash 解析', () => {
    expect(parseRouteHash('', VIEWS)).toEqual({ name: 'dashboard', query: {}, alias: false });
    expect(parseRouteHash('#/dashboard', VIEWS)).toEqual({ name: 'dashboard', query: {}, alias: false });
    expect(parseRouteHash('#/history?tab=plans', VIEWS)).toEqual({
      name: 'history',
      query: { tab: 'plans' },
      alias: false,
    });
  });

  it('隐藏路由仍可直达，未知路由回落工作台', () => {
    expect(parseRouteHash('#/dial-settings', VIEWS).name).toBe('dial-settings');
    expect(parseRouteHash('#/not-a-route', VIEWS)).toEqual({ name: 'dashboard', query: {}, alias: false });
  });

  it('旧入口 dial 别名映射到拨测测试', () => {
    expect(parseRouteHash('#/dial?target=t1', VIEWS)).toEqual({
      name: 'dial-test',
      query: { target: 't1' },
      alias: true,
    });
  });

  it('旧入口 dial-management 按 tab 重定向到新页签', () => {
    expect(parseRouteHash('#/dial-management?tab=plans&x=1', VIEWS)).toEqual({
      name: 'dial-plans',
      query: { x: '1' },
      alias: true,
    });
    expect(parseRouteHash('#/dial-management?tab=strategies', VIEWS)).toEqual({
      name: 'dial-strategies',
      query: {},
      alias: true,
    });
    expect(parseRouteHash('#/dial-management?tab=calendar&x=1', VIEWS)).toEqual({
      name: 'calendar',
      query: {},
      alias: true,
    });
  });

  it('旧深链记录参数落到对应记录页', () => {
    expect(parseRouteHash('#/history?open=rec1&status=failed', VIEWS)).toEqual({
      name: 'dial-records',
      query: { open: 'rec1', status: 'failed' },
      alias: true,
    });
    expect(parseRouteHash('#/reports?open=task1', VIEWS)).toEqual({
      name: 'stress-records',
      query: { open: 'task1' },
      alias: true,
    });
    expect(parseRouteHash('#/reports?compare=a,b', VIEWS)).toEqual({
      name: 'stress-analysis',
      query: { ids: 'a,b' },
      alias: true,
    });
  });

  it('压测对比与运营报告旧路由映射到新页面', () => {
    expect(parseRouteHash('#/stress-compare?ids=a,b', VIEWS)).toEqual({
      name: 'stress-analysis',
      query: { ids: 'a,b' },
      alias: true,
    });
    expect(parseRouteHash('#/stress', VIEWS)).toEqual({ name: 'stress-run', query: {}, alias: true });
    expect(parseRouteHash('#/operations', VIEWS)).toEqual({ name: 'dial-operations', query: {}, alias: true });
  });
});

describe('describeRoute', () => {
  it('按查询参数生成最近访问标题', () => {
    expect(describeRoute('history', '', PAGE_META)).toBe('拨测总览');
    expect(describeRoute('dial-records', 'open=1234567890abcdef', PAGE_META)).toBe('拨测记录 · 记录 12345678');
    expect(describeRoute('targets', 'focus=tgt-1', PAGE_META)).toBe('模型目标 · 目标 tgt-1');
    expect(describeRoute('dial-plans', 'focus=plan-1', PAGE_META)).toBe('拨测计划 · 计划 plan-1');
    expect(describeRoute('unknown', 'tab=group', PAGE_META)).toBe('工作台 · 任务组');
  });
});
