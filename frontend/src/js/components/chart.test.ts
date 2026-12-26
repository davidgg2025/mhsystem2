import { afterEach, describe, expect, it, vi } from 'vitest';
import { chartTheme, prefersReducedMotion, withChartDefaults } from './chart';

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

describe('chart theme 与动效偏好', () => {
  it('prefers-reduced-motion 下关闭图表动画并保留提示样式令牌', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    expect(prefersReducedMotion()).toBe(true);

    const opt = withChartDefaults({ xAxis: {}, series: [] });
    expect(opt.animation).toBe(false);
    expect(opt.animationDuration).toBe(0);
    expect(opt.animationDurationUpdate).toBe(0);
    expect(opt.tooltip.backgroundColor).toBeTruthy();
    expect(opt.tooltip.extraCssText).toContain('box-shadow');

    const theme = chartTheme();
    expect(theme.c1Soft).toBeTruthy();
    expect(theme.c1Faint).toBeTruthy();
    expect(theme.tooltipText).toBeTruthy();
  });

  it('未开启减弱动效时保留默认动画时长', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
    expect(prefersReducedMotion()).toBe(false);

    const opt = withChartDefaults({});
    expect(opt.animationDuration).toBe(420);
    expect(opt.animationDurationUpdate).toBe(280);
    expect(opt.animation).toBeUndefined();
  });
});
