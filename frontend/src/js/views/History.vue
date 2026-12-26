<script setup lang="ts">
import { ref, reactive, computed, onMounted, nextTick, watch, h, defineComponent, type PropType } from 'vue';
import { NButton, NButtonGroup, NInput, NSelect } from 'naive-ui';
import { api } from '../api';
import { toast } from '../store';
import { ConfirmDialog, ChartBox, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { chartTheme } from '../components/chart';
import { DialResultPanel } from '../components-result.js';
import { StBadge, Kpi, PageHead, MoreActions, SectionHead, FilterBar, Callout, Drawer } from '../ui.js';
import {
  fmtMs, fmtNum, fmtPct, fmtTime, slotBadgeClass, scenarioLabel, errorText, metricHelp, triggerLabel,
} from '../utils';
import { useSeq, useDebounced } from '../composables';

const props = defineProps<{ query?: Record<string, string>; section?: string }>();
const section = computed(() => props.section || 'all');
const showOverview = computed(() => section.value !== 'records');
const showRecords = computed(() => section.value !== 'overview');
const routeBase = computed(() => (section.value === 'records' ? '#/dial-records' : '#/history'));
const pageTitle = computed(() => (section.value === 'records' ? '拨测记录' : '拨测总览'));
const pageDesc = computed(() => (section.value === 'records'
  ? '检索与查看历史拨测记录、完整指标、逐请求明细与服务端快照；按目标、时间标签与状态筛选。'
  : '拨测 KPI 总览与指标趋势（仅拨测数据）；按目标、时间标签与状态筛选后查看趋势，明细请到「拨测记录」。'));

const RANGES = [
  { key: '1h', label: '1 小时' },
  { key: '24h', label: '24 小时' },
  { key: '7d', label: '7 天' },
  { key: 'all', label: '全部' },
];

// 趋势可叠加序列：ms 与 % 分属两条纵轴，避免口径混用
const METRICS = [
  { key: 'ttft', label: 'TTFT P95', field: 'ttft_p95_ms', axis: 'ms', help: metricHelp.ttft },
  { key: 'tpot', label: 'TPOT P95', field: 'tpot_p95_ms', axis: 'ms', help: metricHelp.tpot },
  { key: 'e2e', label: 'E2E P95', field: 'e2e_p95_ms', axis: 'ms', help: metricHelp.e2e },
  { key: 'success', label: '成功率', field: 'success_rate', axis: '%', help: metricHelp.successRate },
  { key: 'theory', label: '理论命中率', field: 'theoretical_hit_rate', axis: '%', help: metricHelp.hitTheory },
  { key: 'actual', label: '实际命中率', field: 'actual_hit_rate', axis: '%', help: metricHelp.hitActual },
];
const METRIC_MAP: Record<string, any> = METRICS.reduce((acc: Record<string, any>, m) => { acc[m.key] = m; return acc; }, {});

function nums(items: any[], field: string): number[] {
  return items
    .filter((x) => typeof x[field] === 'number' && isFinite(x[field]))
    .map((x) => x[field]);
}
function avgOf(list: number[]): number | null {
  if (!list.length) return null;
  return list.reduce((a, b) => a + b, 0) / list.length;
}
function medianOf(list: number[]): number | null {
  if (!list.length) return null;
  const sorted = list.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// 数值单元格：缺失值统一显示「—」并标注「未提供」，数字使用 tabular-nums
const MetricCell = defineComponent({
  props: {
    value: { type: [Number, String] as PropType<number | string | null>, default: null },
    kind: { type: String, default: 'ms' },
    digits: { type: Number, default: 1 },
    why: { type: String, default: '目标未提供该指标' },
  },
  setup(p) {
    return () => {
      const missing = p.value === null || p.value === undefined || p.value === '' || isNaN(Number(p.value));
      let text = '—';
      if (!missing) {
        if (p.kind === 'ms') text = fmtMs(p.value);
        else if (p.kind === 'pct') text = fmtPct(p.value, p.digits);
        else if (p.kind === 'num') text = fmtNum(p.value, p.digits);
        else text = String(p.value);
      }
      return h('span', { class: 'nowrap', title: missing ? p.why : '' }, [
        text,
        missing ? h('span', { class: 'muted', style: 'font-size:12px' }, ' 未提供') : null,
      ]);
    };
  },
});

const targets = ref<any[]>([]);
const dials = ref<any[]>([]);
const total = ref(0);
const page = ref(0);
const pageSize = 50;
const loading = ref(true);
const trendLoading = ref(true);
const error = ref('');
const trendError = ref('');
const trendItems = ref<any[]>([]);
const trendRange = ref('24h');
const selectedMetrics = ref<string[]>(['ttft']);
const keyword = ref('');
const showDetail = ref(true);
const filters = reactive({ target_id: '', time_slot: '', status: '' });
const detail = reactive<{ open: boolean; loading: boolean; error: string; id: string; record: any }>({ open: false, loading: false, error: '', id: '', record: null });
const delState = reactive<{ open: boolean; record: any; loading: boolean }>({ open: false, record: null, loading: false });
// 地址栏同步开关：挂载时先按深链回填筛选，回填过程不写地址栏、也不触发额外请求
let hashReady = false;
let resetting = false;
const dialsSeq = useSeq();
const trendSeq = useSeq();

const targetOptions = computed(() => [
  { label: '全部目标', value: '' },
  ...targets.value.map((t: any) => ({ label: t.name, value: t.id })),
]);
const timeSlotOptions = [
  { label: '全部时段', value: '' },
  { label: '工作时段', value: '工作时段' },
  { label: '非工作时段', value: '非工作时段' },
  { label: '节假日', value: '节假日' },
  { label: '特殊工作日', value: '特殊工作日' },
];
const statusOptions = [
  { label: '全部状态', value: '' },
  { label: '成功', value: 'success' },
  { label: '部分成功', value: 'partial' },
  { label: '失败', value: 'failed' },
  { label: '已中断', value: 'interrupted' },
];

async function loadTargets() {
  try {
    const res: any = await api.get('/api/targets');
    targets.value = res.items || [];
  } catch (e) { /* 忽略目标列表失败，不影响记录展示 */ }
}

function dialQuery() {
  const params = new URLSearchParams();
  params.set('limit', String(pageSize));
  params.set('offset', String(page.value * pageSize));
  params.set('view', 'summary');
  if (filters.target_id) params.set('target_id', filters.target_id);
  if (filters.time_slot) params.set('time_slot', filters.time_slot);
  if (filters.status) params.set('status', filters.status);
  if (keyword.value && String(keyword.value).trim()) params.set('keyword', String(keyword.value).trim());
  return params.toString();
}

async function loadDials() {
  const seq = dialsSeq.next();
  loading.value = true;
  error.value = '';
  try {
    const res: any = await api.get('/api/dials?' + dialQuery());
    if (!dialsSeq.isCurrent(seq)) return;
    dials.value = res.items || [];
    total.value = res.total || 0;
  } catch (e) {
    if (!dialsSeq.isCurrent(seq)) return;
    error.value = errorText(e);
  } finally {
    if (dialsSeq.isCurrent(seq)) loading.value = false;
  }
}

async function loadTrend() {
  const seq = trendSeq.next();
  trendLoading.value = true;
  trendError.value = '';
  try {
    const params = new URLSearchParams();
    params.set('range', trendRange.value);
    params.set('limit', '1000');
    if (filters.target_id) params.set('target_id', filters.target_id);
    // 趋势与下方明细用同一套筛选，避免「表里 23 条、图里 1130 条」的口径错位
    if (filters.time_slot) params.set('time_slot', filters.time_slot);
    if (filters.status) params.set('status', filters.status);
    if (keyword.value && String(keyword.value).trim()) params.set('keyword', String(keyword.value).trim());
    const res: any = await api.get('/api/dials/trend?' + params.toString());
    if (!trendSeq.isCurrent(seq)) return;
    trendItems.value = res.items || [];
  } catch (e) {
    if (!trendSeq.isCurrent(seq)) return;
    trendItems.value = [];
    trendError.value = errorText(e);
  } finally {
    if (trendSeq.isCurrent(seq)) trendLoading.value = false;
  }
}

async function refreshAll() {
  await Promise.all([loadDials(), loadTrend()]);
}

// 导出当前筛选下的拨测记录（CSV，UTF-8 BOM），与列表口径一致
async function exportDials() {
  const params = new URLSearchParams();
  if (filters.target_id) params.set('target_id', filters.target_id);
  if (filters.time_slot) params.set('time_slot', filters.time_slot);
  if (filters.status) params.set('status', filters.status);
  const kw = String(keyword.value || '').trim();
  if (kw) params.set('keyword', kw);
  try {
    const name = await api.download('/api/dials.csv' + (params.toString() ? '?' + params.toString() : ''), {
      fallbackName: 'dial-records.csv',
    });
    toast(`已导出：${name}`);
  } catch (e) {
    toast(errorText(e), 'error');
  }
}

// 把筛选、页码与正在查看的记录写回地址栏：刷新、收藏、从通知跳回来都能还原同一视图。
// 用 replaceState 而不是改 location.hash，避免触发全局路由重新挂载整个页面。
function syncHash() {
  if (!hashReady) return;
  const qs = new URLSearchParams();
  if (filters.target_id) qs.set('target_id', filters.target_id);
  if (filters.time_slot) qs.set('time_slot', filters.time_slot);
  if (filters.status) qs.set('status', filters.status);
  const kw = String(keyword.value || '').trim();
  if (kw) qs.set('keyword', kw);
  if (page.value > 0) qs.set('page', String(page.value + 1));
  if (detail.open && detail.id) qs.set('open', String(detail.id));
  const base = routeBase.value;
  const hash = `${base}${qs.toString() ? '?' + qs.toString() : ''}`;
  if ((window.location.hash || '').split('?')[0] !== base) return;
  if (window.location.hash !== hash) {
    window.history.replaceState(null, '', hash);
  }
}

// 关键词逐字输入，300ms 防抖后由服务端检索（覆盖全部历史，不再只筛当前页）
// 防抖器挂在组件作用域上：卸载时自动取消未触发的定时器
const keywordDebounce = useDebounced(() => applyFilters(), 300);

function applyFilters() {
  // 手动点「查询」时取消尚未触发的关键词防抖，避免同一次检索发两遍请求
  keywordDebounce.cancel();
  page.value = 0;
  refreshAll();
  syncHash();
}

// 下拉只保留 v-model，由 watch 触发查询：同一控件上挂 @change 会在 v-model 写回前执行，请求会漏掉刚选的值
watch(
  () => [filters.target_id, filters.time_slot, filters.status],
  () => {
    if (!hashReady || resetting) return;
    applyFilters();
  }
);

watch(keyword, () => {
  if (!hashReady || resetting) return;
  keywordDebounce.trigger();
});

function resetFilters() {
  resetting = true;
  filters.target_id = '';
  filters.time_slot = '';
  filters.status = '';
  keyword.value = '';
  keywordDebounce.cancel();
  nextTick(() => {
    resetting = false;
    applyFilters();
  });
}

function nextPage() {
  if ((page.value + 1) * pageSize < total.value) { page.value++; loadDials(); syncHash(); }
}
function prevPage() {
  if (page.value > 0) { page.value--; loadDials(); syncHash(); }
}

function toggleMetric(key: string) {
  const current = selectedMetrics.value.slice();
  const idx = current.indexOf(key);
  if (idx >= 0) {
    if (current.length === 1) return; // 至少保留一条序列
    current.splice(idx, 1);
  } else {
    current.push(key);
  }
  selectedMetrics.value = METRICS.filter((m) => current.includes(m.key)).map((m) => m.key);
}

async function openDetail(id: string) {
  detail.open = true;
  detail.loading = true;
  detail.error = '';
  detail.id = id;
  detail.record = null;
  syncHash();
  try {
    detail.record = await api.get('/api/dials/' + id);
  } catch (e) {
    detail.error = errorText(e);
  } finally {
    detail.loading = false;
  }
}

function closeDetail() {
  detail.open = false;
  detail.record = null;
  detail.error = '';
  syncHash();
}

function askDelete(record: any) {
  delState.open = true;
  delState.record = record;
}

// 抽屉层级高于确认框：从抽屉内发起删除时先收起抽屉，避免确认框被遮挡
function askDeleteFromDrawer(record: any) {
  closeDetail();
  askDelete(record);
}

async function confirmDelete() {
  if (!delState.record || delState.loading) return;
  delState.loading = true;
  try {
    await api.del('/api/dials/' + delState.record.id);
    toast('拨测记录已删除');
    delState.open = false;
    if (detail.open && detail.record && detail.record.id === delState.record.id) closeDetail();
    await refreshAll();
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    delState.loading = false;
  }
}

const selectedTarget = computed(() => targets.value.find((t: any) => t.id === filters.target_id) || null);
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));
const rangeLabel = computed(() => (RANGES.find((r) => r.key === trendRange.value) || { label: trendRange.value }).label);
const targetLabel = computed(() => (selectedTarget.value ? selectedTarget.value.name : '全部目标'));

const visibleDials = computed(() => dials.value);

const selectedMetricHelp = computed(() => selectedMetrics.value
  .map((k) => METRIC_MAP[k].label + '：' + METRIC_MAP[k].help)
  .join('\n'));

// 结论优先：先给样本量与关键指标，再给趋势与明细
const kpiList = computed(() => {
  const items = trendItems.value;
  const rates = nums(items, 'success_rate');
  const rateAvg = avgOf(rates);
  const rateMin = rates.length ? Math.min(...rates) : null;
  const abnormal = items.filter((x: any) => x.status === 'failed' || x.status === 'interrupted').length;
  const ttfts = nums(items, 'ttft_p95_ms');
  const worst = ttfts.length ? Math.max(...ttfts) : null;
  const med = medianOf(ttfts);
  const actual = nums(items, 'actual_hit_rate');
  const theory = nums(items, 'theoretical_hit_rate');
  const hitAvg = avgOf(actual);
  const theoryAvg = avgOf(theory);
  const slo = selectedTarget.value && selectedTarget.value.slo ? Number(selectedTarget.value.slo.ttft_p95_ms) : 0;
  const dev = hitAvg !== null && theoryAvg !== null ? hitAvg - theoryAvg : null;

  return [
    {
      label: '样本量（拨测轮次）',
      value: items.length,
      unit: '轮',
      sub: rangeLabel.value + ' · ' + targetLabel.value,
      tone: '',
      tip: '当前筛选与时间范围内的拨测轮次总数；下方趋势与指标均基于同一批样本计算。',
    },
    {
      label: '成功率均值',
      value: rateAvg === null ? null : fmtNum(rateAvg, 1),
      unit: '%',
      sub: rateAvg === null
        ? '未提供（所选范围内没有成功率样本）'
        : '最低 ' + fmtNum(rateMin, 1) + '% · 异常 ' + abnormal + ' 轮',
      tone: rateAvg === null ? '' : (rateAvg >= 99 ? 'ok' : rateAvg >= 95 ? 'warn' : 'bad'),
      tip: '各轮成功率的算术平均；低于默认 SLO 95% 标红，95%–99% 标黄。' + metricHelp.successRate,
    },
    {
      label: '最差 TTFT P95',
      value: worst === null ? null : fmtMs(worst),
      unit: '',
      sub: worst === null
        ? '未提供（所选范围内没有流式样本）'
        : '中位 ' + fmtMs(med) + ' · ' + ttfts.length + ' 轮有值' + (slo > 0 ? ' · SLO ' + slo + ' ms' : ''),
      tone: worst === null ? '' : (slo > 0 ? (worst > slo ? 'bad' : 'ok') : ''),
      tip: '所选范围内各轮 TTFT P95 的最大值（最差轮），仅统计流式且非空样本。'
        + (slo > 0 ? '已按所选目标的 SLO 阈值着色。' : '选择单个目标后可按其 SLO 阈值着色。'),
    },
    {
      label: '实际命中率均值',
      value: hitAvg === null ? null : fmtNum(hitAvg, 1),
      unit: '%',
      sub: hitAvg === null
        ? '未提供（目标未返回缓存命中数据）'
        : (theoryAvg === null
          ? '理论命中率未提供'
          : '理论均值 ' + fmtNum(theoryAvg, 1) + '% · 偏差 ' + ((dev ?? 0) > 0 ? '+' : '') + fmtNum(dev, 1) + ' pp'),
      tone: '',
      tip: metricHelp.hitActual,
    },
  ];
});

const trendOption = computed<any>(() => {
  const ct = chartTheme();
  const items = trendItems.value;
  if (!items.length) return null;
  const keys = selectedMetrics.value;
  const palette = [ct.c1, ct.c2, ct.c3, ct.c4, ct.c5];
  const hasMs = keys.some((k) => METRIC_MAP[k].axis === 'ms');
  const hasPct = keys.some((k) => METRIC_MAP[k].axis === '%');
  const series: any[] = [];
  keys.forEach((key, idx) => {
    const m = METRIC_MAP[key];
    const data = items
      .filter((x: any) => x[m.field] !== null && x[m.field] !== undefined)
      .map((x: any) => [x.created_at, x[m.field]]);
    if (!data.length) return;
    const s: any = {
      name: m.label,
      type: 'line',
      smooth: true,
      symbol: 'circle',
      symbolSize: 5,
      lineStyle: { width: 2.2 },
      color: palette[idx % palette.length],
      yAxisIndex: m.axis === '%' ? (hasMs ? 1 : 0) : 0,
      data,
      tooltip: {
        valueFormatter: (v: any) => (m.axis === '%' ? Number(v).toFixed(1) + '%' : fmtMs(v)),
      },
    };
    if (keys.length === 1) s.areaStyle = { opacity: 0.07 };
    series.push(s);
  });
  if (!series.length) return null;

  // 单序列 + 单个目标时叠加 SLO 参考线
  if (keys.length === 1 && hasMs) {
    const t = selectedTarget.value;
    const threshold = t && t.slo ? Number(t.slo[METRIC_MAP[keys[0]].field]) : 0;
    if (threshold > 0) {
      series[0].markLine = {
        silent: true,
        symbol: 'none',
        lineStyle: { type: 'dashed', color: ct.c3, width: 1.2 },
        label: { formatter: 'SLO ' + threshold + ' ms', color: ct.c3, fontSize: 11, position: 'insideEndTop' },
        data: [{ yAxis: threshold }],
      };
    }
  }

  const yAxis: any[] = [];
  if (hasMs) {
    yAxis.push({
      type: 'value',
      name: 'ms',
      nameTextStyle: { color: ct.muted, fontSize: 11 },
      axisLabel: { color: ct.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: ct.grid } },
    });
  }
  if (hasPct) {
    yAxis.push({
      type: 'value',
      name: '%',
      nameTextStyle: { color: ct.muted, fontSize: 11 },
      axisLabel: { color: ct.muted, fontSize: 11 },
      splitLine: { show: !hasMs, lineStyle: { color: ct.grid } },
      min: 0,
      max: 100,
    });
  }

  return {
    tooltip: { trigger: 'axis' },
    legend: { top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: ct.text, fontSize: 12 } },
    grid: { left: 12, right: 20, top: 38, bottom: 48, containLabel: true },
    dataZoom: [
      { type: 'inside', throttle: 80 },
      {
        type: 'slider',
        height: 20,
        bottom: 8,
        brushSelect: false,
        borderColor: 'transparent',
        fillerColor: ct.c1Soft,
        handleStyle: { color: ct.c1 },
        textStyle: { color: ct.muted, fontSize: 10 },
      },
    ],
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: ct.axis } },
      axisLabel: { color: ct.muted, fontSize: 11, hideOverlap: true },
      splitLine: { show: false },
    },
    yAxis,
    series,
  };
});

watch(() => trendRange.value, () => loadTrend());

const goDial = () => { window.location.hash = '#/dial-test'; };
const goDialAlerts = () => { window.location.hash = '#/dial-alerts'; };
const goDialSettings = () => { window.location.hash = '#/dial-settings'; };
const HISTORY_MORE_OPTIONS = [
  { label: '刷新', key: 'refresh' },
  { label: '拨测告警', key: 'alerts' },
  { label: '拨测设置', key: 'settings' },
];
function onHistoryMore(key: string) {
  if (key === 'refresh') refreshAll();
  else if (key === 'alerts') goDialAlerts();
  else if (key === 'settings') goDialSettings();
}

onMounted(async () => {
  const q = props.query || {};
  if (q.target_id) filters.target_id = String(q.target_id);
  if (q.time_slot) filters.time_slot = String(q.time_slot);
  if (q.status) filters.status = String(q.status);
  if (q.keyword) keyword.value = String(q.keyword);
  // 页码按 1 开始写进地址栏，界面内部从 0 开始计数
  const qPage = Number(q.page);
  if (Number.isFinite(qPage) && qPage > 1) page.value = Math.floor(qPage) - 1;
  await loadTargets();
  await refreshAll();
  hashReady = true;
  if (q.open && showRecords.value) openDetail(String(q.open));
});
</script>

<template>
  <div class="fade-in">
    <PageHead :title="pageTitle" :desc="pageDesc">
      <template #actions>
        <n-button v-if="showRecords" @click="exportDials">导出 CSV</n-button>
        <n-button type="primary" @click="goDial">发起拨测</n-button>
        <MoreActions :options="HISTORY_MORE_OPTIONS" @select="onHistoryMore" />
      </template>
    </PageHead>

    <div v-if="showOverview" class="kpi-grid mb8">
      <Kpi v-for="k in kpiList" :key="k.label" v-bind="k" />
    </div>
    <div v-if="showOverview" class="small muted mb16">口径：以上指标基于当前筛选与时间范围内的拨测轮次计算；「—」表示目标未提供该指标，不等于 0。</div>

    <FilterBar>
      <span class="filter-label">目标</span>
      <n-select style="width:200px" v-model:value="filters.target_id" :options="targetOptions" aria-label="按模型目标筛选历史" />
      <span class="filter-label">时段</span>
      <n-select style="width:130px" v-model:value="filters.time_slot" :options="timeSlotOptions" aria-label="按时间标签筛选历史" />
      <span class="filter-label">状态</span>
      <n-select style="width:120px" v-model:value="filters.status" :options="statusOptions" aria-label="按拨测状态筛选历史" />
      <n-input class="filter-grow" v-model:value="keyword" placeholder="检索目标 / 模型" clearable />
      <n-button @click="applyFilters">查询</n-button>
      <n-button quaternary @click="resetFilters">重置</n-button>
    </FilterBar>

    <div v-if="showOverview" class="card card-pad mb16">
      <SectionHead title="指标趋势" :desc="(selectedTarget ? ('目标：' + selectedTarget.name + '；单序列时显示 SLO 阈值参考线') : '全部目标；选择单个目标后单序列可显示 SLO 阈值参考线') + ' · 样本 ' + trendItems.length + ' 轮'">
        <template #title>
          <span>指标趋势</span>
          <MetricHelp :text="selectedMetricHelp" />
        </template>
        <template #actions>
          <n-button-group size="small" aria-label="叠加序列">
            <n-button v-for="m in METRICS" :key="m.key" :type="selectedMetrics.includes(m.key) ? 'primary' : 'default'" @click="toggleMetric(m.key)">{{ m.label }}</n-button>
          </n-button-group>
          <n-button-group size="small" aria-label="时间范围">
            <n-button v-for="r in RANGES" :key="r.key" :type="trendRange === r.key ? 'primary' : 'default'" @click="trendRange = r.key">{{ r.label }}</n-button>
          </n-button-group>
        </template>
      </SectionHead>

      <div v-if="trendLoading"><LoadingBlock :rows="3" /></div>
      <Callout v-else-if="trendError" tone="bad" title="趋势数据加载失败">
        <div>{{ trendError }}</div>
        <div class="mt8">建议：确认本机服务仍在运行后重试；若持续失败请缩短时间范围或减少筛选条件。</div>
        <n-button size="small" class="mt8" @click="loadTrend">重试</n-button>
      </Callout>
      <template v-else-if="trendOption">
        <ChartBox :option="trendOption" height="280px" />
        <div class="small muted mt8">可多选序列叠加（ms 与 % 分属左右纵轴）；拖动底部滑块或在图上滚轮可缩放区间。</div>
      </template>
      <EmptyState v-else title="暂无可绘制的趋势数据" desc="所选范围或筛选条件下尚无对应指标的非空记录。">
        <n-button @click="resetFilters">重置筛选</n-button>
      </EmptyState>
    </div>

    <div v-if="showRecords" class="card card-pad">
      <SectionHead title="拨测记录明细" :desc="'共 ' + total + ' 条 · 第 ' + (page + 1) + ' / ' + totalPages + ' 页 · 点击任意行查看完整指标、逐请求明细与服务端快照'">
        <template #actions>
          <span class="badge badge-muted" v-if="filters.time_slot">时间标签：{{ filters.time_slot }}</span>
          <n-button size="small" @click="showDetail = !showDetail">{{ showDetail ? '收起明细' : '展开明细' }}</n-button>
        </template>
      </SectionHead>

      <div v-show="showDetail">
        <Callout v-if="error" tone="bad" title="拨测记录加载失败" class="mb12">
          <div>{{ error }}</div>
          <div class="mt8">建议：确认本机服务仍在运行后重试；若为筛选条件问题可先重置筛选。</div>
          <n-button size="small" class="mt8" @click="loadDials">重试</n-button>
        </Callout>
        <div v-if="loading"><LoadingBlock :rows="4" /></div>
        <EmptyState v-else-if="!dials.length" title="暂无拨测记录" desc="到「拨测测试」页选择目标与策略发起一轮拨测，结果会自动出现在这里。">
          <n-button type="primary" @click="goDial">去拨测</n-button>
        </EmptyState>
        <EmptyState v-else-if="!visibleDials.length" title="没有匹配的拨测记录" desc="可清除关键词、放宽状态或时段筛选，再继续查找。">
          <n-button @click="keyword = ''">清除关键词</n-button>
        </EmptyState>
        <template v-else>
          <div class="table-wrap history-table-scroll">
            <table class="table dense">
              <thead>
                <tr>
                  <th>时间 / 时段</th><th>目标 / 模型</th><th class="nowrap">模式 / 场景</th><th>状态</th><th class="num">成功率</th>
                  <th class="num">TTFT P95</th><th class="num">TPOT P95</th><th class="num">E2E P95</th>
                  <th class="num">理论 / 实际命中</th><th class="num">偏差</th><th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="d in visibleDials" :key="d.id" class="table-click" tabindex="0" @click="openDetail(d.id)" @keydown.enter.self.prevent="openDetail(d.id)" @keydown.space.self.prevent="openDetail(d.id)">
                  <td class="nowrap">
                    <div class="mono small">{{ fmtTime(d.created_at) }}</div>
                    <span class="badge" :class="slotBadgeClass(d.time_slot)" style="margin-top:2px">{{ d.time_slot || '—' }}</span>
                  </td>
                  <td>
                    <div class="cell-strong truncate" :title="d.target_name">{{ d.target_name }}</div>
                    <div class="small muted mono truncate" :title="d.model_name">{{ d.model_name }}</div>
                  </td>
                  <td class="nowrap" :title="(d.stream ? '流式' : '非流式') + ' · 并发 ' + d.concurrency + ' · ' + scenarioLabel(d.cache_scenario) + (d.cache_scenario === 'target' ? ' ' + d.target_hit_rate + '%' : '') + ' · ' + triggerLabel(d.trigger_source)">
                    <div class="small">{{ d.stream ? '流式' : '非流式' }} · 并发 {{ d.concurrency }}</div>
                    <div class="small muted">{{ scenarioLabel(d.cache_scenario) }}<template v-if="d.cache_scenario === 'target'"> {{ d.target_hit_rate }}%</template> · {{ triggerLabel(d.trigger_source) }}</div>
                  </td>
                  <td><StBadge :status="d.status" /></td>
                  <td class="num"><MetricCell :value="d.success_rate" kind="pct" why="该轮未返回成功率" /></td>
                  <td class="num">
                    <MetricCell :value="d.stream ? d.ttft_p95_ms : null" :why="d.stream ? '目标未返回 TTFT' : '非流式模式不测量 TTFT'" />
                  </td>
                  <td class="num">
                    <MetricCell :value="d.stream ? d.tpot_p95_ms : null" :why="d.stream ? '目标未返回 TPOT' : '非流式模式不测量 TPOT'" />
                  </td>
                  <td class="num"><MetricCell :value="d.e2e_p95_ms" why="目标未返回 E2E" /></td>
                  <td class="num">
                    <span class="mono">{{ fmtPct(d.theoretical_hit_rate, 1) }}</span>
                    <span class="muted"> / </span>
                    <span class="mono" style="color:var(--primary-600);font-weight:600">{{ fmtPct(d.actual_hit_rate, 1) }}</span>
                  </td>
                  <td class="num">
                    <span v-if="d.deviation_pp !== null && d.deviation_pp !== undefined" class="mono"
                      :style="{ color: Math.abs(d.deviation_pp) > 5 ? 'var(--st-warn)' : 'var(--text-2)', fontWeight: Math.abs(d.deviation_pp) > 5 ? 700 : 400 }">{{ d.deviation_pp > 0 ? '+' : '' }}{{ fmtNum(d.deviation_pp, 1) }}pp</span>
                    <span v-else class="muted small nowrap" title="缺少理论或实际命中率，无法计算偏差">— 未提供</span>
                  </td>
                  <td>
                    <div class="flex" style="gap:4px;justify-content:flex-end" @click.stop>
                      <n-button size="small" quaternary @click="openDetail(d.id)">详情</n-button>
                      <n-button size="small" quaternary type="error" @click="askDelete(d)">删除</n-button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="small muted mt8">「— 未提供」表示目标未返回该指标或当前模式不测量，不等于 0；偏差绝对值大于 5 个百分点会高亮。</div>
          <div class="flex between mt12">
            <span class="small muted">每页 {{ pageSize }} 条</span>
            <div class="flex">
              <n-button size="small" :disabled="page === 0" @click="prevPage">上一页</n-button>
              <span class="small muted" style="padding:0 8px">{{ page + 1 }} / {{ totalPages }}</span>
              <n-button size="small" :disabled="(page + 1) * pageSize >= total" @click="nextPage">下一页</n-button>
            </div>
          </div>
        </template>
      </div>
    </div>

    <Drawer v-if="detail.open" title="拨测详情" size="wide"
      :subtitle="detail.record ? (detail.record.target_name + ' · ' + detail.record.created_at + '（本地时间）') : (detail.loading ? '加载中…' : '记录不可用')"
      @close="closeDetail">
      <div v-if="detail.loading"><LoadingBlock :rows="5" /></div>
      <Callout v-else-if="detail.error" tone="bad" title="记录详情加载失败">
        <div>{{ detail.error }}</div>
        <div class="mt8">建议：确认该记录未被删除后重试；若持续失败请刷新页面。</div>
        <n-button size="small" class="mt8" @click="openDetail(detail.id)">重试</n-button>
      </Callout>
      <DialResultPanel v-else-if="detail.record" :record="detail.record" />
      <EmptyState v-else title="未找到该记录" desc="记录可能已被删除，可返回列表刷新后重试。" />
      <template #footer>
        <n-button type="error" v-if="detail.record" @click="askDeleteFromDrawer(detail.record)">删除该记录</n-button>
        <n-button type="primary" @click="closeDetail">关闭</n-button>
      </template>
    </Drawer>

    <ConfirmDialog v-if="delState.open" title="删除拨测记录" danger :loading="delState.loading" confirm-text="确认删除"
      :message="'确定删除这条拨测记录吗？删除后无法恢复。'"
      @cancel="delState.open = false" @confirm="confirmDelete" />
  </div>
</template>
