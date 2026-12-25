function chartFont(): string {
  try {
    const stack = getComputedStyle(document.documentElement).getPropertyValue('--font').trim();
    return stack || 'sans-serif';
  } catch (e) {
    return 'sans-serif';
  }
}

export function withChartDefaults(opt: any): any {
  if (!opt) return opt;
  const font = chartFont();
  const baseTooltip = {
    backgroundColor: 'rgba(11, 24, 43, .96)',
    borderColor: 'rgba(148, 197, 255, .18)',
    borderWidth: 1,
    padding: [9, 12],
    confine: true,
    textStyle: { color: '#eef4fb', fontSize: 12 },
    extraCssText: 'border-radius:10px;box-shadow:0 16px 36px -12px rgba(0,0,0,.5);',
  };
  const merged: any = { textStyle: { fontFamily: font, color: '#5d6f87' }, animationDuration: 420, animationDurationUpdate: 280, ...opt };
  merged.textStyle = { fontFamily: font, color: '#5d6f87', ...(opt.textStyle || {}) };
  merged.tooltip = Array.isArray(opt.tooltip)
    ? opt.tooltip
    : { ...baseTooltip, ...(opt.tooltip || {}), textStyle: { ...baseTooltip.textStyle, ...((opt.tooltip && opt.tooltip.textStyle) || {}) } };
  return merged;
}
