// 设计系统 v2 · 通用组件（与 styles.css 的 v2 层一一对应）
import { h } from 'vue';
import { NAlert, NDrawer, NTag } from 'naive-ui';
const { computed } = window.Vue;

// 统一状态语义：全站、托盘、通知共用同一套词与色
const STATUS_MAP = {
  healthy: ['健康', 'st-ok'],
  ok: ['正常', 'st-ok'],
  success: ['成功', 'st-ok'],
  degraded: ['亚健康', 'st-warn'],
  warn: ['注意', 'st-warn'],
  partial: ['部分成功', 'st-warn'],
  abnormal: ['异常', 'st-bad'],
  unhealthy: ['异常', 'st-bad'],
  error: ['异常', 'st-bad'],
  failed: ['失败', 'st-bad'],
  offline: ['离线', 'st-off'],
  interrupted: ['已中断', 'st-off'],
  idle: ['待拨测', 'st-off'],
  running: ['运行中', 'st-run'],
  queued: ['排队中', 'st-run'],
  cancelled: ['已取消', 'st-off'],
  skipped: ['已跳过', 'st-off'],
  missed: ['已错过', 'st-warn'],
  unknown: ['未知', 'st-unknown'],
};

export function statusTone(status) {
  const hit = STATUS_MAP[status];
  if (hit) return { label: hit[0], cls: hit[1] };
  return { label: status || '未知', cls: 'st-unknown' };
}

export const StBadge = {
  components: { NTag },
  props: {
    status: { type: String, default: 'unknown' },
    label: { type: String, default: '' },
  },
  computed: {
    info() {
      const base = statusTone(this.status);
      return { cls: base.cls, label: this.label || base.label };
    },
    tone() {
      const cls = this.info.cls;
      if (cls === 'ok' || cls === 'st-ok') return 'success';
      if (cls === 'warn' || cls === 'st-warn') return 'warning';
      if (cls === 'bad' || cls === 'st-bad') return 'error';
      if (cls === 'run' || cls === 'st-run') return 'info';
      return 'default';
    },
  },
  template: `<n-tag size="small" round :bordered="false" :type="tone">{{ info.label }}</n-tag>`,
};

export const Kpi = {
  props: {
    label: { type: String, default: '' },
    value: { type: [String, Number], default: null },
    unit: { type: String, default: '' },
    sub: { type: String, default: '' },
    tone: { type: String, default: '' }, // ok | warn | bad | ''
    tip: { type: String, default: '' },
  },
  computed: {
    empty() {
      return this.value === null || this.value === undefined || this.value === '' || this.value === '—';
    },
  },
  template: `
    <div class="kpi" :class="tone">
      <div class="kpi-label">
        <span>{{ label }}</span>
        <span v-if="tip" class="help" :data-tip="tip" tabindex="0" role="note" :aria-label="tip">?</span>
      </div>
      <div class="kpi-value">
        <span v-if="empty" class="kpi-empty">—</span>
        <span v-else>{{ value }}</span>
        <span v-if="unit && !empty" class="kpi-unit">{{ unit }}</span>
      </div>
      <div v-if="sub" class="kpi-sub">{{ sub }}</div>
    </div>
  `,
};

export const PageHead = {
  props: { title: { type: String, default: '' }, desc: { type: String, default: '' } },
  template: `
    <div class="page-head">
      <div class="page-head-main">
        <h1 class="page-title"><slot name="title">{{ title }}</slot></h1>
        <div v-if="desc || $slots.desc" class="page-desc"><slot name="desc">{{ desc }}</slot></div>
      </div>
      <div class="page-actions"><slot name="actions" /></div>
    </div>
  `,
};

export const SectionHead = {
  props: { title: { type: String, default: '' }, desc: { type: String, default: '' } },
  template: `
    <div class="section-head">
      <div>
        <div class="section-title"><slot name="title">{{ title }}</slot></div>
        <div v-if="desc" class="section-desc">{{ desc }}</div>
      </div>
      <div class="flex flex-wrap"><slot name="actions" /></div>
    </div>
  `,
};

export const FilterBar = {
  template: `<div class="filter-bar"><slot /></div>`,
};

export const Callout = {
  components: { NAlert },
  props: {
    tone: { type: String, default: '' }, // info | warn | bad | ''
    title: { type: String, default: '' },
  },
  computed: {
    alertType() {
      if (this.tone === 'bad') return 'error';
      if (this.tone === 'warn') return 'warning';
      return 'info';
    },
  },
  template: `
    <n-alert :type="alertType" :title="title || undefined" :show-icon="true" :bordered="false">
      <slot />
    </n-alert>
  `,
};

export const Drawer = {
  props: {
    title: { type: String, default: '' },
    subtitle: { type: String, default: '' },
    size: { type: String, default: '' }, // wide | narrow | ''
    closeOnMask: { type: Boolean, default: true },
  },
  emits: ['close'],
  setup(props, { slots, emit }) {
    const close = () => emit('close');
    const width = props.size === 'wide' ? 860 : props.size === 'narrow' ? 440 : 620;
    return () => h(
      NDrawer,
      {
        show: true,
        'onUpdate:show': (value) => { if (!value) close(); },
        placement: 'right',
        width,
        maskClosable: props.closeOnMask,
        closeOnEsc: true,
        trapFocus: true,
        autoFocus: true,
        onEsc: close,
        onMaskClick: () => { if (props.closeOnMask) close(); },
      },
      {
        default: () => h('div', {
          class: ['drawer', props.size],
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': props.title || '详情抽屉',
        }, [
          h('div', { class: 'drawer-head' }, [
            h('div', [
              h('div', { class: 'drawer-title' }, props.title),
              props.subtitle ? h('div', { class: 'drawer-sub' }, props.subtitle) : null,
            ]),
            h('button', {
              class: 'modal-close',
              onClick: close,
              title: '关闭（Esc）',
              'aria-label': '关闭详情抽屉',
            }, '×'),
          ]),
          h('div', {
            class: 'drawer-body',
            tabindex: '0',
            role: 'region',
            'aria-label': `${props.title || '详情'}内容`,
          }, slots.default ? slots.default() : []),
          slots.footer ? h('div', { class: 'drawer-foot' }, slots.footer()) : null,
        ]),
      },
    );
  },
};

// 术语与口径速查
export const GLOSSARY = [
  { term: '健康分', desc: '由可用性 25、延迟 25、服务端压力 20、错误 15、吞吐稳定性 15 五个维度加权；缺失维度会归一化并在依据中标注，不参与评分的维度不会拉低分数。' },
  { term: 'TTFT', desc: '首 Token 延迟：请求发出到收到首个有效内容块的时间。仅流式可测，非流式显示"不适用"。' },
  { term: 'TPOT / TPS', desc: '每输出 Token 时间 = (E2E − TTFT) / (输出 Token − 1)；TPS = 1000 / TPOT，单位 token/s。' },
  { term: 'E2E', desc: '端到端延迟：请求发出到响应完全结束的总耗时。' },
  { term: '分位数口径', desc: 'P50/P95/P99 使用 nearest-rank 算法，仅统计成功且非空样本。' },
  { term: '理论命中率', desc: 'floor(P / B) × B / T，P 为共享前缀 Token 数，B 为 block 大小，T 为实际 prompt_tokens。' },
  { term: '实际命中率', desc: '主口径为响应 usage 的 Σcached_tokens / Σprompt_tokens；目标不支持时降级为 Prometheus 口径并标注来源。' },
  { term: '每卡吞吐', desc: '总吞吐 ÷ 目标 GPU 卡数快照（在任务创建时记录，事后修改卡数不影响历史）。卡数未确认按 1 卡并标注。' },
  { term: '样本量与降级', desc: '单任务默认 ≥30 请求，任务组每档 ≥100 请求或 ≥30 秒；不足会标注且不参与推荐。超上限的全量样本降级为 1 秒桶近似并标注 degraded。' },
  { term: '熔断', desc: '压测中成功率、429、5xx、超时或连续连接失败达到阈值时自动停止，用于保护目标服务。' },
  { term: '时段标签', desc: '节假日 → 特殊工作日/调休 → 工作日工作时段 → 非工作时段，按本机本地时间判定。' },
];

export const GlossaryDrawer = {
  components: { Drawer, NAlert },
  props: { open: { type: Boolean, default: false } },
  emits: ['close'],
  setup() {
    return { GLOSSARY };
  },
  template: `
    <Drawer v-if="open" title="术语与口径速查" subtitle="平台所有指标的计算方式与判定规则" size="narrow" @close="$emit('close')">
      <n-alert type="info" :bordered="false" style="margin-bottom:8px">
        平台指标均标注<b>口径来源</b>与<b>样本量</b>；显示"—"表示目标未提供该指标，不等于 0。
      </n-alert>
      <div v-for="g in GLOSSARY" :key="g.term" class="glossary-item">
        <div class="glossary-term">{{ g.term }}</div>
        <div class="glossary-desc">{{ g.desc }}</div>
      </div>
    </Drawer>
  `,
};
