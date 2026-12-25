// Modal 尺寸归一：历史调用方传入 'modal-wide' 时按 wide 处理，避免宽表单回退到 560px
export function normalizeModalSize(size?: string): string {
  return size === 'modal-wide' ? 'wide' : (size || '');
}

export function modalWidth(size?: string): string {
  const normalized = normalizeModalSize(size);
  if (normalized === 'wide') return '820px';
  if (normalized === 'xl') return '1080px';
  return '560px';
}

export function modalCardSize(size?: string): 'medium' | 'large' {
  const normalized = normalizeModalSize(size);
  return normalized === 'wide' || normalized === 'xl' ? 'large' : 'medium';
}
