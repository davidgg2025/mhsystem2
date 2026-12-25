import { describe, expect, it } from 'vitest';
import { describeRoute, parseRouteHash, type PageMeta } from './route';

const VIEWS = {
  dashboard: {},
  history: {},
  'dial-management': {},
  'dial-settings': {},
  calendar: {},
  targets: {},
  'stress-compare': {},
  incidents: {},
};

const PAGE_META: PageMeta = {
  dashboard: ['工作台', 'desc'],
  history: ['拨测总览', 'desc'],
  'dial-management': ['拨测任务', 'desc'],
  targets: ['模型目标', 'desc'],
};

describe('parseRouteHash', () => {
  it('默认与标准 hash 解析', () => {
    expect(parseRouteHash('', VIEWS)).toEqual({ name: 'dashboard', query: {}, alias: false });
    expect(parseRouteHash('#/dashboard', VIEWS)).toEqual({ name: 'dashboard', query: {}, alias: false });
    expect(parseRouteHash('#/history?open=rec1&tab=plans', VIEWS)).toEqual({
      name: 'history',
      query: { open: 'rec1', tab: 'plans' },
      alias: false,
    });
  });

  it('隐藏路由仍可直达，未知路由回落工作台', () => {
    expect(parseRouteHash('#/dial-settings', VIEWS).name).toBe('dial-settings');
    expect(parseRouteHash('#/not-a-route', VIEWS)).toEqual({ name: 'dashboard', query: {}, alias: false });
  });

  it('旧入口 dial 别名映射到拨测策略', () => {
    expect(parseRouteHash('#/dial', VIEWS)).toEqual({
      name: 'dial-management',
      query: { tab: 'strategies' },
      alias: true,
    });
    // 已显式带 tab 时不覆盖
    expect(parseRouteHash('#/dial?tab=plans', VIEWS)).toEqual({
      name: 'dial-management',
      query: { tab: 'plans' },
      alias: true,
    });
  });

  it('旧入口 dial-management?tab=calendar 重定向到独立日历页', () => {
    expect(parseRouteHash('#/dial-management?tab=calendar&x=1', VIEWS)).toEqual({
      name: 'calendar',
      query: {},
      alias: true,
    });
  });
});

describe('describeRoute', () => {
  it('按查询参数生成最近访问标题', () => {
    expect(describeRoute('history', '', PAGE_META)).toBe('拨测总览');
    expect(describeRoute('history', 'open=1234567890abcdef', PAGE_META)).toBe('拨测总览 · 记录 12345678');
    expect(describeRoute('targets', 'focus=tgt-1', PAGE_META)).toBe('模型目标 · 目标 tgt-1');
    expect(describeRoute('dial-management', 'focus=plan-1', PAGE_META)).toBe('拨测任务 · 计划 plan-1');
    expect(describeRoute('dial-management', 'tab=plans', PAGE_META)).toBe('拨测任务 · 拨测计划');
    expect(describeRoute('unknown', 'tab=group', PAGE_META)).toBe('工作台 · 任务组');
  });
});
