const { ref, watch, onMounted, onBeforeUnmount, nextTick } = window.Vue;
import { store, removeToast } from './store.js';

export const MetricHelp = {
  props: { text: { type: String, default: '' }, left: { type: Boolean, default: false } },
  template: `<span class="help" :class="{ left }" :data-tip="text" tabindex="0" role="note" :aria-label="text">?</span>`,
};

function chartFont() {
  try {
    const stack = getComputedStyle(document.documentElement).getPropertyValue('--font').trim();
    return stack || 'sans-serif';
  } catch (e) {
    return 'sans-serif';
  }
}

// 图表 Canvas 无法解析 CSS 变量：在渲染前按当前主题映射硬编码色值
const CHART_DARK_COLORS = {
  '#eef2f7': 'rgba(255,255,255,.09)',
  '#efeff0': 'rgba(255,255,255,.09)',
  '#e3e4e6': 'rgba(255,255,255,.15)',
  '#e2e8f0': 'rgba(255,255,255,.16)',
  '#94a3b8': '#9fb0c6',
  '#64748b': '#a9b6c8',
  '#6e737c': '#a9b6c8',
  '#5d6f87': '#b3bece',
  '#cbd5e1': 'rgba(255,255,255,.22)',
  '#2563eb': '#60a5fa',
  '#0d9488': '#2dd4bf',
  '#15803d': '#4ade80',
  '#b45309': '#fbbf24',
  '#f59e0b': '#fbbf24',
  '#7c3aed': '#a78bfa',
  '#0ea5e9': '#38bdf8',
  '#5e6ad2': '#818cf8',
  '#dc2626': '#f87171',
  '#d97706': '#fbbf24',
  '#16a34a': '#4ade80',
};
function isDarkTheme() {
  return document.documentElement.dataset.theme === 'dark';
}
function tintForTheme(value) {
  if (typeof value === 'string') {
    let out = value;
    Object.keys(CHART_DARK_COLORS).forEach((k) => { if (out.includes(k)) out = out.split(k).join(CHART_DARK_COLORS[k]); });
    return out;
  }
  if (Array.isArray(value)) return value.map(tintForTheme);
  if (value && typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach((k) => { out[k] = tintForTheme(value[k]); });
    return out;
  }
  return value;
}

function withChartDefaults(opt) {
  if (!opt) return opt;
  const font = chartFont();
  const dark = isDarkTheme();
  const baseTooltip = {
    backgroundColor: dark ? 'rgba(17, 20, 27, .97)' : 'rgba(11, 24, 43, .96)',
    borderColor: dark ? 'rgba(255, 255, 255, .14)' : 'rgba(148, 197, 255, .18)',
    borderWidth: 1,
    padding: [9, 12],
    confine: true,
    textStyle: { color: '#eef4fb', fontSize: 12 },
    extraCssText: 'border-radius:10px;box-shadow:0 16px 36px -12px rgba(0,0,0,.5);',
  };
  const input = dark ? tintForTheme(opt) : opt;
  const textColor = dark ? '#b3bece' : '#5d6f87';
  const merged = { textStyle: { fontFamily: font, color: textColor }, animationDuration: 420, animationDurationUpdate: 280, ...input };
  merged.textStyle = { fontFamily: font, color: textColor, ...(input.textStyle || {}) };
  merged.tooltip = Array.isArray(input.tooltip)
    ? input.tooltip
    : { ...baseTooltip, ...(input.tooltip || {}), textStyle: { ...baseTooltip.textStyle, ...((input.tooltip && input.tooltip.textStyle) || {}) } };
  return merged;
}

export const StatusBadge = {
  props: { status: String },
  computed: {
    info() {
      const map = {
        success: ['成功', 'badge-success'],
        partial: ['部分成功', 'badge-warning'],
        failed: ['失败', 'badge-danger'],
        running: ['运行中', 'badge-info'],
        interrupted: ['已中断', 'badge-muted'],
        ok: ['正常', 'badge-success'],
        warn: ['注意', 'badge-warning'],
        error: ['异常', 'badge-danger'],
        idle: ['待拨测', 'badge-muted'],
      };
      const v = map[this.status] || [this.status || '未知', 'badge-muted'];
      return { label: v[0], cls: v[1] };
    },
  },
  template: `<span class="badge dot" :class="info.cls">{{ info.label }}</span>`,
};

export const Modal = {
  props: {
    title: { type: String, default: '' },
    subtitle: { type: String, default: '' },
    size: { type: String, default: '' },
    closeOnMask: { type: Boolean, default: true },
  },
  emits: ['close'],
  mounted() {
    this._previousFocus = document.activeElement;
    this._onKey = (e) => {
      if (e.key === 'Escape') { this.$emit('close'); return; }
      if (e.key !== 'Tab') return;
      // 焦点锁定在弹层内，避免 Tab 跳到被遮挡的底层页面
      const panel = this.$el.querySelector('.modal');
      if (!panel) return;
      const focusable = [...panel.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
        .filter((el) => !el.disabled && el.offsetParent !== null);
      if (!focusable.length) { e.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', this._onKey);
    document.body.style.overflow = 'hidden';
    nextTick(() => {
      const panel = this.$el.querySelector('.modal');
      const first = panel && panel.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (first) first.focus();
    });
  },
  unmounted() {
    window.removeEventListener('keydown', this._onKey);
    document.body.style.overflow = '';
    if (this._previousFocus && typeof this._previousFocus.focus === 'function') this._previousFocus.focus();
  },
  template: `
    <div class="modal-mask" @mousedown.self="closeOnMask && $emit('close')">
      <div class="modal" :class="size" role="dialog" aria-modal="true" :aria-label="title || '对话框'">
        <div class="modal-head">
          <div>
            <div class="modal-title">{{ title }}</div>
            <div v-if="subtitle" class="modal-sub">{{ subtitle }}</div>
          </div>
          <button class="modal-close" @click="$emit('close')" title="关闭">×</button>
        </div>
        <div class="modal-body"><slot /></div>
        <div class="modal-foot" v-if="$slots.footer"><slot name="footer" /></div>
      </div>
    </div>
  `,
};

export const ConfirmDialog = {
  components: { Modal },
  props: {
    title: { type: String, default: '请确认' },
    message: { type: String, default: '' },
    confirmText: { type: String, default: '确认' },
    danger: { type: Boolean, default: false },
    loading: { type: Boolean, default: false },
  },
  emits: ['confirm', 'cancel'],
  template: `
    <Modal :title="title" @close="$emit('cancel')">
      <div style="font-size:13.5px;color:var(--text-2);line-height:1.7;white-space:pre-line;">{{ message }}</div>
      <template #footer>
        <button class="btn" @click="$emit('cancel')" :disabled="loading">取消</button>
        <button class="btn" :class="danger ? 'btn-danger-solid' : 'btn-primary'" @click="$emit('confirm')" :disabled="loading">
          <span v-if="loading" class="spinner"></span>{{ confirmText }}
        </button>
      </template>
    </Modal>
  `,
};

export const ToastStack = {
  setup() {
    return { store, removeToast };
  },
  template: `
    <div class="toast-stack">
      <div v-for="t in store.toasts" :key="t.id" class="toast" :class="t.type" @click="removeToast(t.id)">
        <span class="toast-ico">{{ t.type === 'error' ? '✕' : t.type === 'warn' ? '!' : '✓' }}</span>
        <span>{{ t.message }}</span>
      </div>
    </div>
  `,
};

export const ChartBox = {
  props: {
    option: { type: Object, default: null },
    height: { type: String, default: '260px' },
  },
  setup(props) {
    const el = ref(null);
    let chart = null;
    let ro = null;

    const render = () => {
      if (!el.value || !window.echarts) return;
      if (!chart) chart = window.echarts.init(el.value, null, { renderer: 'canvas' });
      if (props.option) chart.setOption(withChartDefaults(props.option), true);
      else chart.clear();
    };
    const resize = () => { if (chart) chart.resize(); };
    onMounted(() => {
      nextTick(render);
      window.addEventListener('resize', resize);
      if (window.ResizeObserver && el.value) {
        ro = new ResizeObserver(resize);
        ro.observe(el.value);
      }
    });
    watch(() => props.option, () => nextTick(render), { deep: true });
    watch(() => store.themeEffective, () => nextTick(render));
    onBeforeUnmount(() => {
      window.removeEventListener('resize', resize);
      if (ro) ro.disconnect();
      if (chart) { chart.dispose(); chart = null; }
    });
    return { el };
  },
  template: `<div ref="el" class="chart-box" :style="{ height }"></div>`,
};

export const EmptyState = {
  props: { title: { type: String, default: '暂无数据' }, desc: { type: String, default: '' } },
  template: `
    <div class="empty">
      <div class="empty-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 10h18M8 4v16"/></svg>
      </div>
      <div class="empty-title">{{ title }}</div>
      <div v-if="desc" class="empty-desc">{{ desc }}</div>
      <div style="margin-top:14px"><slot /></div>
    </div>
  `,
};

export const LoadingBlock = {
  props: { rows: { type: Number, default: 3 } },
  template: `
    <div class="flex-col" style="gap:10px">
      <div v-for="i in rows" :key="i" class="skeleton" :style="{ height: (i === 1 ? '22px' : '46px') }"></div>
    </div>
  `,
};
