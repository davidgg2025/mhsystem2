import { h } from 'vue';
import { NModal, NCard, NButton, NTag, NEmpty, NSkeleton } from 'naive-ui';
const { ref, watch, onMounted, onBeforeUnmount, nextTick } = window.Vue;
import { store, removeToast } from './store';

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
  components: { NTag },
  props: { status: String },
  computed: {
    info() {
      const map = {
        success: ['成功', 'badge-success', 'success'],
        partial: ['部分成功', 'badge-warning', 'warning'],
        failed: ['失败', 'badge-danger', 'error'],
        running: ['运行中', 'badge-info', 'info'],
        interrupted: ['已中断', 'badge-muted', 'default'],
        ok: ['正常', 'badge-success', 'success'],
        warn: ['注意', 'badge-warning', 'warning'],
        error: ['异常', 'badge-danger', 'error'],
        idle: ['待拨测', 'badge-muted', 'default'],
      };
      const v = map[this.status] || [this.status || '未知', 'badge-muted', 'default'];
      return { label: v[0], cls: v[1], tone: v[2] };
    },
  },
  template: `<n-tag size="small" round :bordered="false" :type="info.tone">{{ info.label }}</n-tag>`,
};

export const Modal = {
  props: {
    title: { type: String, default: '' },
    subtitle: { type: String, default: '' },
    size: { type: String, default: '' },
    closeOnMask: { type: Boolean, default: true },
  },
  emits: ['close'],
  setup(props, { slots, emit }) {
    const close = () => emit('close');
    const width = props.size === 'wide' ? '820px' : props.size === 'xl' ? '1080px' : '560px';
    return () => h(
      NModal,
      {
        show: true,
        'onUpdate:show': (value) => { if (!value) close(); },
        maskClosable: props.closeOnMask,
        closeOnEsc: true,
        autoFocus: true,
        transformOrigin: 'center',
        style: { width },
      },
      {
        default: () => h(NCard, {
          title: () => h('div', [
            h('div', { class: 'modal-title' }, props.title),
            props.subtitle ? h('div', { class: 'modal-sub' }, props.subtitle) : null,
          ]),
          closable: true,
          onClose: close,
          size: props.size === 'wide' || props.size === 'xl' ? 'large' : 'medium',
          contentStyle: { maxHeight: '68vh', overflowY: 'auto' },
        }, {
          default: () => (slots.default ? slots.default() : []),
          footer: slots.footer ? () => slots.footer() : undefined,
        }),
      },
    );
  },
};

export const ConfirmDialog = {
  components: { Modal, NButton },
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
        <n-button @click="$emit('cancel')" :disabled="loading">取消</n-button>
        <n-button :type="danger ? 'error' : 'primary'" :loading="loading" @click="$emit('confirm')">{{ confirmText }}</n-button>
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
  components: { NEmpty },
  props: { title: { type: String, default: '暂无数据' }, desc: { type: String, default: '' } },
  template: `
    <n-empty class="empty" :description="title">
      <template #extra>
        <div v-if="desc" class="empty-desc">{{ desc }}</div>
        <div style="margin-top:14px"><slot /></div>
      </template>
    </n-empty>
  `,
};

export const LoadingBlock = {
  components: { NSkeleton },
  props: { rows: { type: Number, default: 3 } },
  template: `
    <div class="flex-col" style="gap:10px">
      <n-skeleton v-for="i in rows" :key="i" class="skeleton" :height="i === 1 ? 22 : 46" :sharp="false" />
    </div>
  `,
};
