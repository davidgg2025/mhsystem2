// 设计系统 v2 · 通用组件（与 styles.css 的 v2 层一一对应）
const { computed, nextTick } = window.Vue;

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
  props: {
    status: { type: String, default: 'unknown' },
    label: { type: String, default: '' },
  },
  computed: {
    info() {
      const base = statusTone(this.status);
      return { cls: base.cls, label: this.label || base.label };
    },
  },
  template: `<span class="st" :class="info.cls">{{ info.label }}</span>`,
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
      <div v-if="$slots.actions" class="page-actions"><slot name="actions" /></div>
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
  props: {
    tone: { type: String, default: '' }, // info | warn | bad | ''
    title: { type: String, default: '' },
  },
  template: `
    <div class="callout" :class="tone">
      <span class="callout-ico">{{ tone === 'bad' ? '✕' : tone === 'warn' ? '!' : 'i' }}</span>
      <div>
        <div v-if="title" class="callout-title">{{ title }}</div>
        <slot />
      </div>
    </div>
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
  mounted() {
    this._previousFocus = document.activeElement;
    this._onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); this.$emit('close'); return; }
      if (e.key !== 'Tab') return;
      const panel = this.$el.querySelector('.drawer');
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
      const panel = this.$el.querySelector('.drawer');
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
    <div class="drawer-mask" @mousedown.self="closeOnMask && $emit('close')">
      <div class="drawer" :class="size" role="dialog" aria-modal="true" :aria-label="title || '详情抽屉'">
        <div class="drawer-head">
          <div>
            <div class="drawer-title">{{ title }}</div>
            <div v-if="subtitle" class="drawer-sub">{{ subtitle }}</div>
          </div>
          <button class="modal-close" @click="$emit('close')" title="关闭（Esc）" aria-label="关闭详情抽屉">×</button>
        </div>
        <div class="drawer-body" tabindex="0" role="region" :aria-label="(title || '详情') + '内容'"><slot /></div>
        <div class="drawer-foot" v-if="$slots.footer"><slot name="footer" /></div>
      </div>
    </div>
  `,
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
  components: { Drawer },
  props: { open: { type: Boolean, default: false } },
  emits: ['close'],
  setup() {
    return { GLOSSARY };
  },
  template: `
    <Drawer v-if="open" title="术语与口径速查" subtitle="平台所有指标的计算方式与判定规则" size="narrow" @close="$emit('close')">
      <div class="callout info" style="margin-bottom:8px">
        <span class="callout-ico">i</span>
        <div>平台指标均标注<b>口径来源</b>与<b>样本量</b>；显示"—"表示目标未提供该指标，不等于 0。</div>
      </div>
      <div v-for="g in GLOSSARY" :key="g.term" class="glossary-item">
        <div class="glossary-term">{{ g.term }}</div>
        <div class="glossary-desc">{{ g.desc }}</div>
      </div>
    </Drawer>
  `,
};
