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

function withChartDefaults(opt) {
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
  const merged = { textStyle: { fontFamily: font, color: '#5d6f87' }, animationDuration: 420, animationDurationUpdate: 280, ...opt };
  merged.textStyle = { fontFamily: font, color: '#5d6f87', ...(opt.textStyle || {}) };
  merged.tooltip = Array.isArray(opt.tooltip)
    ? opt.tooltip
    : { ...baseTooltip, ...(opt.tooltip || {}), textStyle: { ...baseTooltip.textStyle, ...((opt.tooltip && opt.tooltip.textStyle) || {}) } };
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
