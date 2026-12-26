import { store } from '../store';

function chartFont(): string {
  try {
    const stack = getComputedStyle(document.documentElement).getPropertyValue('--font').trim();
    return stack || 'sans-serif';
  } catch (e) {
    return 'sans-serif';
  }
}

function readCssVar(name: string, fallback: string): string {
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  } catch (e) {
    return fallback;
  }
}

export interface ChartTheme {
  text: string;
  muted: string;
  axis: string;
  grid: string;
  surface: string;
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  c5: string;
  c1Soft: string;
  c1Faint: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
  tooltipShadow: string;
}

// 图表配色统一从 CSS 变量读取；读取 store.themeEffective 建立响应式依赖，主题切换时 computed 会重算
export function chartTheme(): ChartTheme {
  void store.themeEffective;
  return {
    text: readCssVar('--muted', '#5f636b'),
    muted: readCssVar('--muted-2', '#6e737c'),
    axis: readCssVar('--border', '#e3e4e6'),
    grid: readCssVar('--border-soft', '#efeff0'),
    surface: readCssVar('--surface', '#ffffff'),
    c1: readCssVar('--chart-1', '#5e6ad2'),
    c2: readCssVar('--chart-2', '#0d9488'),
    c3: readCssVar('--chart-3', '#d97706'),
    c4: readCssVar('--chart-4', '#7c3aed'),
    c5: readCssVar('--chart-5', '#dc2626'),
    c1Soft: readCssVar('--chart-1-soft', 'rgba(94, 106, 210, .12)'),
    c1Faint: readCssVar('--chart-1-faint', 'rgba(94, 106, 210, .08)'),
    tooltipBg: readCssVar('--chart-tooltip-bg', 'rgba(11, 24, 43, .96)'),
    tooltipBorder: readCssVar('--chart-tooltip-border', 'rgba(148, 197, 255, .18)'),
    tooltipText: readCssVar('--chart-tooltip-text', '#eef4fb'),
    tooltipShadow: readCssVar('--chart-tooltip-shadow', '0 16px 36px -12px rgba(0, 0, 0, .5)'),
  };
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {
    return false;
  }
}

export function withChartDefaults(opt: any): any {
  if (!opt) return opt;
  const font = chartFont();
  const ct = chartTheme();
  const baseTooltip = {
    backgroundColor: ct.tooltipBg,
    borderColor: ct.tooltipBorder,
    borderWidth: 1,
    padding: [9, 12],
    confine: true,
    textStyle: { color: ct.tooltipText, fontSize: 12 },
    extraCssText: `border-radius:10px;box-shadow:${ct.tooltipShadow};`,
  };
  const merged: any = { textStyle: { fontFamily: font, color: ct.text }, animationDuration: 420, animationDurationUpdate: 280, ...opt };
  merged.textStyle = { fontFamily: font, color: ct.text, ...(opt.textStyle || {}) };
  merged.tooltip = Array.isArray(opt.tooltip)
    ? opt.tooltip
    : { ...baseTooltip, ...(opt.tooltip || {}), textStyle: { ...baseTooltip.textStyle, ...((opt.tooltip && opt.tooltip.textStyle) || {}) } };
  if (prefersReducedMotion()) {
    merged.animation = false;
    merged.animationDuration = 0;
    merged.animationDurationUpdate = 0;
    merged.animationEasing = 'linear';
    merged.animationEasingUpdate = 'linear';
  }
  return merged;
}
