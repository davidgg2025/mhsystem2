<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch, nextTick, type CSSProperties } from 'vue';
import { NButton, NSelect } from 'naive-ui';
import { api } from '../api';
import { toast } from '../store';
import { ConfirmDialog, ChartBox, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { chartTheme } from '../components/chart';
import { StBadge, Kpi, PageHead, MoreActions, SectionHead, Callout } from '../ui.js';
import {
  fmtMs, fmtNum, fmtPct, fmtTime, fmtDuration, slotBadgeClass, errorText, metricHelp,
} from '../utils';
import { useSeq } from '../composables';

const props = defineProps<{ query?: Record<string, any> }>();

const RANGES = [
  { key: '1h', label: '1 小时' },
  { key: '24h', label: '24 小时' },
  { key: '7d', label: '7 天' },
  { key: '30d', label: '30 天' },
  { key: '90d', label: '90 天' },
];

const MONITOR_STATUS: Record<string, { label: string; cls: string }> = {
  healthy: { label: '健康', cls: 'badge-success' },
  degraded: { label: '亚健康', cls: 'badge-warning' },
  abnormal: { label: '异常', cls: 'badge-danger' },
  offline: { label: '离线', cls: 'badge-danger' },
  learning: { label: '学习中', cls: 'badge-info' },
};

const SEVERITY: Record<string, { label: string; cls: string; color: string }> = {
  critical: { label: '严重', cls: 'badge-danger', color: 'var(--st-bad)' },
  warning: { label: '警告', cls: 'badge-warning', color: 'var(--st-warn)' },
  info: { label: '提示', cls: 'badge-info', color: 'var(--info)' },
};

const RING_INNER: CSSProperties = {
  width: '76px',
  height: '76px',
  borderRadius: '50%',
  background: 'var(--surface)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '1px',
};

// 事件时间线：分页 + 类型/状态筛选，避免「事件被挤出前 50 条」后无从查证
const EVENT_PAGE_SIZE = 50;
const EVENT_KINDS = [
  { v: '', label: '全部类型' },
  { v: 'offline', label: '目标离线' },
  { v: 'status', label: '健康状态' },
  { v: 'threshold_kv', label: '阈值 · KV' },
  { v: 'threshold_queue', label: '阈值 · 排队' },
  { v: 'threshold_running', label: '阈值 · 运行中' },
  { v: 'threshold_ttft', label: '阈值 · TTFT' },
  { v: 'threshold_itl', label: '阈值 · ITL' },
  { v: 'threshold_e2e', label: '阈值 · E2E' },
  { v: 'threshold_cache', label: '阈值 · 命中率' },
  { v: 'recover', label: '恢复记录' },
];
const EVENT_STATUSES = [
  { v: '', label: '全部状态' },
  { v: 'open', label: '进行中' },
  { v: 'closed', label: '已恢复' },
];
const EVENT_SEVERITIES = [
  { v: '', label: '全部级别' },
  { v: 'critical', label: '严重' },
  { v: 'warning', label: '警告' },
];
const EVENT_KIND_OPTIONS = EVENT_KINDS.map((k) => ({ value: k.v, label: k.label }));
const EVENT_STATUS_OPTIONS = EVENT_STATUSES.map((s) => ({ value: s.v, label: s.label }));
const EVENT_SEVERITY_OPTIONS = EVENT_SEVERITIES.map((s) => ({ value: s.v, label: s.label }));

function statusBadge(status: any): { label: string; cls: string } {
  return MONITOR_STATUS[status] || { label: '未监测', cls: 'badge-muted' };
}

function hasValue(v: any): boolean {
  return v !== null && v !== undefined && v !== '';
}

// 维度当前值的可读文本
function dimValueText(dim: any): string {
  const v = dim.value;
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? '可用' : '不可用';
  if (typeof v === 'object') {
    const obj = v as any;
    if (dim.key === 'pressure') {
      const kv = obj.kv_cache_usage_perc;
      const q = obj.num_requests_waiting;
      return 'KV Cache ' + (hasValue(kv) ? (Number(kv) * 100).toFixed(1) + '%' : '未提供')
        + ' / 排队 ' + (hasValue(q) ? q : '未提供');
    }
    return '—';
  }
  if (typeof v === 'number') return String(Math.round(Number(v) * 100) / 100);
  return String(v);
}

function dimDetailText(dim: any): string {
  const valueText = dimValueText(dim);
  const note = dim.note ? String(dim.note) : '';
  if (!note) return valueText;
  if (!valueText || valueText === '—') return note;
  return valueText + ' · ' + note;
}

const loading = ref(true);
const error = ref('');
const pollError = ref('');
const eventsError = ref('');
const targets = ref<any[]>([]);
const status = ref<any>(null);
const overview = ref<any[]>([]);
const selectedId = ref(typeof props.query?.target === 'string' ? props.query.target : '');
// 首页自动选中第一个目标属于"默认行为"，不算用户选择，因此不写进地址栏
let selectionFromUser = !!props.query?.target;
const range = ref(['1h', '24h', '7d'].includes(String(props.query?.range)) ? String(props.query?.range) : '24h');
// 通知/地址栏带来的事件编号：高亮并滚动到该条（#/monitor?target=…&event=…）
const focusEventId = ref(String(props.query?.event || ''));
const eventFocusMissing = ref(false);
let eventScrolledFor = '';
const history = ref<any[]>([]);
const detailLoading = ref(false);
const detailError = ref('');
const events = ref<any[]>([]);
const eventsTotal = ref(0);
const initialKind = String(props.query?.ekind || '');
const initialEventStatus = String(props.query?.estatus || '');
const initialSeverity = String(props.query?.eseverity || '');
const eventKind = ref(EVENT_KINDS.some((k) => k.v === initialKind) ? initialKind : '');
const eventStatus = ref(EVENT_STATUSES.some((s) => s.v === initialEventStatus) ? initialEventStatus : '');
const eventSeverity = ref(EVENT_SEVERITIES.some((s) => s.v === initialSeverity) ? initialSeverity : '');
const initialEventPage = Number(props.query?.epage);
const eventPage = ref(Number.isFinite(initialEventPage) && initialEventPage >= 1 ? Math.floor(initialEventPage) : 1);
// 深链指向的事件不在当前页时单独取出展示，而不是只说一句「找不到」
const focusedEvent = ref<any>(null);
const eventTotalPages = computed(() => Math.max(1, Math.ceil((eventsTotal.value || 0) / EVENT_PAGE_SIZE)));
const thresholds = ref<any>(null);
const samplingId = ref('');
const confirm = reactive<any>({ open: false, action: 'start', loading: false });
const overviewSeq = useSeq();
const detailSeq = useSeq();
const eventsSeq = useSeq();
let pollTimer: any = null;

const configured = computed(() => !!(status.value && status.value.configured_targets && status.value.configured_targets.length));

async function load() {
  const seq = overviewSeq.next();
  loading.value = true;
  error.value = '';
  try {
    const [tRes, sRes, oRes]: any[] = await Promise.all([
      api.get('/api/targets'),
      api.get('/api/monitor/status'),
      api.get('/api/monitor/overview'),
    ]);
    if (!overviewSeq.isCurrent(seq)) return;
    targets.value = tRes.items || [];
    status.value = sRes;
    overview.value = oRes.items || [];
    pollError.value = '';
    const previous = selectedId.value;
    const wanted = props.query && props.query.target ? String(props.query.target) : '';
    if (!previous && wanted && overview.value.some((c) => c.target_id === wanted)) {
      selectedId.value = wanted;
    }
    if (!previous && !selectedId.value && overview.value.length) selectedId.value = overview.value[0].target_id;
    // 选中目标变化时由 watch 触发详情加载，此处只处理目标未变化的刷新
    if (previous && previous === selectedId.value) await loadDetail(true);
  } catch (e) {
    if (!overviewSeq.isCurrent(seq)) return;
    error.value = errorText(e);
  } finally {
    if (overviewSeq.isCurrent(seq)) loading.value = false;
  }
}

async function refreshOverview() {
  const seq = overviewSeq.next();
  try {
    const [sRes, oRes]: any[] = await Promise.all([
      api.get('/api/monitor/status'),
      api.get('/api/monitor/overview'),
    ]);
    if (!overviewSeq.isCurrent(seq)) return;
    status.value = sRes;
    overview.value = oRes.items || [];
    pollError.value = '';
  } catch (e) {
    if (!overviewSeq.isCurrent(seq)) return;
    // 轮询失败保留上次数据，但显式提示；下次成功自动清除
    pollError.value = errorText(e);
  }
}

async function poll() {
  // 首次加载/手动重试尚未结束时跳过本轮轮询，避免旧轮询把加载中的请求判为过期导致 loading 卡住
  if (loading.value) return;
  await refreshOverview();
  if (loading.value) return;
  if (selectedId.value) await loadDetail(true);
}

async function loadDetail(silent = false) {
  if (!selectedId.value) return;
  const seq = detailSeq.next();
  const evSeq = eventsSeq.next();
  if (!silent) detailLoading.value = true;
  detailError.value = '';
  const downsample = range.value === '1h' || range.value === '24h' ? 'raw' : 'minute';
  const base = encodeURIComponent(selectedId.value);
  try {
    const [hRes, eRes, thRes]: any[] = await Promise.all([
      api.get('/api/monitor/history?target_id=' + base + '&range=' + range.value + '&downsample=' + downsample),
      api.get(eventsUrl()),
      api.get('/api/monitor/thresholds/' + base),
    ]);
    if (!detailSeq.isCurrent(seq)) return;
    history.value = hRes.items || [];
    thresholds.value = thRes || null;
    if (eventsSeq.isCurrent(evSeq)) {
      events.value = eRes.items || [];
      eventsTotal.value = eRes.total || 0;
      eventsError.value = '';
      await applyEventFocus();
    }
  } catch (e) {
    if (!detailSeq.isCurrent(seq)) return;
    detailError.value = errorText(e);
    if (!silent) toast(errorText(e), 'error');
  } finally {
    if (detailSeq.isCurrent(seq)) detailLoading.value = false;
  }
}

// 事件时间线地址：目标 + 页码 + 类型/状态筛选，分页与筛选都可写回地址栏
function eventsUrl(): string {
  const qs = new URLSearchParams();
  qs.set('target_id', selectedId.value);
  qs.set('limit', String(EVENT_PAGE_SIZE));
  const offset = (eventPage.value - 1) * EVENT_PAGE_SIZE;
  if (offset > 0) qs.set('offset', String(offset));
  if (eventKind.value) qs.set('kind', eventKind.value);
  if (eventStatus.value) qs.set('status', eventStatus.value);
  if (eventSeverity.value) qs.set('severity', eventSeverity.value);
  return '/api/monitor/events?' + qs.toString();
}

// 导出当前筛选下的事件时间线（CSV，UTF-8 BOM），文件名以后端返回为准
async function exportEvents() {
  const qs = new URLSearchParams();
  if (selectedId.value) qs.set('target_id', selectedId.value);
  if (eventKind.value) qs.set('kind', eventKind.value);
  if (eventStatus.value) qs.set('status', eventStatus.value);
  if (eventSeverity.value) qs.set('severity', eventSeverity.value);
  try {
    const name = await api.download('/api/monitor/events.csv' + (qs.toString() ? '?' + qs.toString() : ''), {
      fallbackName: 'monitor-events.csv',
    });
    toast(`已导出：${name}`);
  } catch (e) {
    toast(errorText(e), 'error');
  }
}

// 深链/通知指向的事件：先在当前页找，找不到再按编号单独取一条
async function applyEventFocus() {
  const id = focusEventId.value;
  focusedEvent.value = null;
  if (!id) {
    eventFocusMissing.value = false;
    return;
  }
  const hit = events.value.some((e: any) => String(e.id) === id);
  if (hit) {
    eventFocusMissing.value = false;
    if (eventScrolledFor !== id) {
      eventScrolledFor = id;
      nextTick(() => {
        const el = document.getElementById('monitor-event-' + id);
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
      });
    }
    return;
  }
  try {
    const one: any = await api.get('/api/monitor/events/' + encodeURIComponent(id));
    focusedEvent.value = one && one.id ? one : null;
    eventFocusMissing.value = !focusedEvent.value;
  } catch (e) {
    focusedEvent.value = null;
    eventFocusMissing.value = true;
  }
}

async function reloadEvents() {
  if (!selectedId.value) return;
  const seq = eventsSeq.next();
  try {
    const res: any = await api.get(eventsUrl());
    if (!eventsSeq.isCurrent(seq)) return;
    events.value = res.items || [];
    eventsTotal.value = res.total || 0;
    eventsError.value = '';
    await applyEventFocus();
  } catch (e) {
    if (!eventsSeq.isCurrent(seq)) return;
    // 刷新失败保留上次结果，并显式提示
    eventsError.value = errorText(e);
  }
}

function changeEventPage(delta: number) {
  const next = eventPage.value + delta;
  if (next < 1 || next > eventTotalPages.value) return;
  eventPage.value = next;
}

function askStart() {
  confirm.action = 'start';
  confirm.open = true;
}

function askStop() {
  confirm.action = 'stop';
  confirm.open = true;
}

async function confirmAction() {
  if (confirm.loading) return;
  confirm.loading = true;
  try {
    if (confirm.action === 'start') {
      const res: any = await api.post('/api/monitor/start', {});
      toast('监测已启动，新增采样目标 ' + ((res && res.started) ? res.started.length : 0) + ' 个');
    } else {
      const res: any = await api.post('/api/monitor/stop', {});
      toast('监测已停止' + ((res && res.stopped && res.stopped.length) ? '（' + res.stopped.length + ' 个目标）' : ''));
    }
    confirm.open = false;
    await load();
  } catch (e) {
    toast(errorText(e), 'error', 6000);
  } finally {
    confirm.loading = false;
  }
}

async function sampleNow(targetId: string) {
  if (!targetId || samplingId.value) return;
  samplingId.value = targetId;
  try {
    const sample: any = await api.post('/api/monitor/sample/' + targetId, {});
    const badge = statusBadge(sample ? sample.status : '');
    const scoreText = sample && hasValue(sample.score) ? '，健康分 ' + fmtNum(sample.score, 1) : '';
    toast('采样完成：' + badge.label + scoreText);
    await poll();
  } catch (e) {
    toast(errorText(e), 'error', 6000);
  } finally {
    samplingId.value = '';
  }
}

const cards = computed(() => overview.value.map((item: any) => {
  const detail = item.score_detail || {};
  const latest = item.latest_sample || null;
  const metrics = latest && latest.metrics ? latest.metrics : {};
  const dims = (detail.dimensions || []).map((d: any) => ({
    key: d.key,
    label: d.label,
    weight: d.weight,
    score: d.score,
    missing: d.score === null || d.score === undefined,
    detail: dimDetailText(d),
  }));
  const score = detail.score;
  const hasScore = score !== null && score !== undefined;
  const learning = !!detail.learning;
  const badge = statusBadge(item.status);
  const derived = latest && latest.derived ? latest.derived : {};
  const loadState = derived.load_state || '';
  const genTps = hasValue(derived.generation_tps) ? Number(derived.generation_tps) : null;
  const qps = hasValue(derived.request_qps) ? Number(derived.request_qps) : null;
  const gaugeTps = hasValue(metrics.avg_generation_throughput_toks_per_s) ? Number(metrics.avg_generation_throughput_toks_per_s) : null;
  const loadText = loadState === 'active'
    ? `QPS ${qps != null ? fmtNum(qps, 3) : '—'} · 生成 ${genTps != null ? fmtNum(genTps, 1) : '—'} tok/s`
    : (loadState === 'idle' ? '空闲（窗口内无新增调用）' : '负载未知（首次采样或计数器缺失）');
  // 未采样、未开启 metrics 与采样未返回指标不是一回事，避免首次采样前误判为「未开启」
  const missingMetricsText = latest ? '采样未返回该指标（或目标未开启 metrics）' : '尚未采样';
  return {
    id: item.target_id,
    name: item.target_name,
    model: item.model,
    gpuCount: item.gpu_count,
    monitoring: !!item.monitoring,
    status: item.status,
    badge: { label: item.status_label || badge.label, cls: badge.cls },
    score,
    hasScore,
    learning,
    dims,
    openCount: (item.open_events || []).length,
    lastSampleAt: latest ? latest.ts : '',
    timeSlot: latest ? latest.time_slot : '',
    kvText: hasValue(metrics.kv_cache_usage_perc) ? fmtPct(Number(metrics.kv_cache_usage_perc) * 100, 1) : '—',
    queueText: hasValue(metrics.num_requests_waiting) ? String(metrics.num_requests_waiting) : '—',
    missingMetricsText,
    // 探活失败时耗时只代表失败得多快，不能当成服务延迟展示
    latencyText: latest && latest.health_ok !== false && hasValue(latest.health_latency_ms) ? fmtMs(latest.health_latency_ms) : '—',
    throughputText: gaugeTps != null ? fmtNum(gaugeTps, 1) : (genTps != null ? fmtNum(genTps, 1) : '—'),
    inferenceText: latest && latest.inference_ok !== null && latest.inference_ok !== undefined
      ? (latest.inference_ok ? '成功' : '失败')
      : '未探活',
    loadState,
    loadText,
    serverSnap: derived.server || null,
    latestMetrics: metrics,
  };
}));

const selectedCard = computed(() => cards.value.find((c) => c.id === selectedId.value) || null);

// 顶部概览指标：用户进入页面先看「整体是否健康、有没有待处理事件」，再看单个目标
const overviewStats = computed(() => {
  const list = cards.value;
  let healthy = 0;
  let attention = 0;
  let learning = 0;
  let openEvents = 0;
  let lastSample = '';
  for (const c of list) {
    if (c.status === 'healthy') healthy += 1;
    else if (c.status === 'learning' || c.learning || !c.hasScore) learning += 1;
    else attention += 1;
    openEvents += Number(c.openCount || 0);
    if (c.lastSampleAt && c.lastSampleAt > lastSample) lastSample = c.lastSampleAt;
  }
  return { total: list.length, healthy, attention, learning, openEvents, lastSample };
});

const serverDetail = computed(() => {
  const card = selectedCard.value;
  if (!card) return null;
  const snap = card.serverSnap || {};
  const metrics = card.latestMetrics || {};
  const hist = snap.histograms || {};
  const groups = snap.groups || {};
  const families = snap.families_other || snap.families || {};
  const proc = snap.process || {};
  const htm = snap.http || {};
  const cc = snap.cache_config || {};
  const ms = (sec: any) => (hasValue(sec) ? fmtMs(Number(sec) * 1000) : '—');
  const ttft = hist.time_to_first_token_seconds || {};
  const itl = hist.inter_token_latency_seconds || {};
  const e2e = hist.e2e_request_latency_seconds || {};
  const hitPct = hasValue(metrics.prefix_cache_hit_rate_pct) ? fmtNum(metrics.prefix_cache_hit_rate_pct, 2) + '%' : '—';
  const keyMetrics = [
    { label: '运行中 / 排队', help: metricHelp.serverRunning + ' ' + metricHelp.serverWaiting, value: `${fmtNum(metrics.num_requests_running, 0)} / ${fmtNum(metrics.num_requests_waiting, 0)}` },
    { label: 'KV Cache', help: metricHelp.serverKv, thresholdKey: 'kv_cache_usage_perc', value: hasValue(metrics.kv_cache_usage_perc) ? fmtPct(Number(metrics.kv_cache_usage_perc) * 100, 1) : '—' },
    { label: 'TTFT 均值 / P95', help: metricHelp.serverTtft, thresholdKey: 'ttft_avg_ms', value: `${ms(ttft.avg ?? metrics.ttft_avg_s)} / ${ms(ttft.p95)}` },
    { label: 'ITL 均值 / P95', help: metricHelp.serverItl, thresholdKey: 'itl_avg_ms', value: `${ms(itl.avg ?? metrics.itl_avg_s)} / ${ms(itl.p95)}` },
    { label: 'E2E 均值 / P95', help: metricHelp.serverE2e, thresholdKey: 'e2e_avg_ms', value: `${ms(e2e.avg ?? metrics.e2e_latency_avg_s)} / ${ms(e2e.p95)}` },
    { label: '每输出 Token 耗时', help: metricHelp.serverTpot, value: ms(metrics.time_per_output_token_avg_s ?? metrics.request_time_per_output_token_avg_s) },
    { label: '平均输入 / 输出 tokens', help: metricHelp.serverTokens, value: `${fmtNum(metrics.request_prompt_tokens_avg, 1)} / ${fmtNum(metrics.request_generation_tokens_avg, 1)}` },
    { label: '每迭代平均 tokens', help: metricHelp.serverIterTokens, value: fmtNum(metrics.iteration_tokens_avg, 1) },
    { label: '前缀缓存命中率', help: metricHelp.serverPrefixHit, thresholdKey: 'prefix_cache_hit_rate_pct', value: hitPct },
    { label: '成功请求累计', help: metricHelp.serverSuccessTotal, value: fmtNum(metrics.request_success_total, 0) },
    { label: '抢占累计', help: metricHelp.serverPreemptions, value: fmtNum(metrics.num_preemptions_total, 0) },
    { label: '外部 / 多模态缓存命中', help: metricHelp.serverExternalCache, value: `${fmtNum(metrics.external_prefix_cache_hits_total, 0)} / ${fmtNum(metrics.mm_cache_hits_total, 0)}` },
    { label: 'block_size（服务端）', help: metricHelp.serverBlockSize, value: fmtNum(metrics.cache_block_size, 0) },
    { label: '引擎休眠状态', help: metricHelp.serverSleepState, value: fmtNum(metrics.engine_sleep_state, 0) },
    { label: 'HTTP 请求累计 / 平均耗时', help: metricHelp.serverHttp, value: `${fmtNum(metrics.http_requests_total, 0)} / ${ms(htm.request_duration_avg_s)}` },
    { label: '进程 RSS / FD', help: metricHelp.serverProc, value: `${hasValue(proc.resident_memory_bytes) ? fmtNum(Number(proc.resident_memory_bytes) / 1048576, 0) + ' MB' : '—'} / ${fmtNum(proc.open_fds, 0)}` },
  ];
  const histHelpMap: Record<string, string> = {
    time_to_first_token_seconds: metricHelp.serverTtft,
    inter_token_latency_seconds: metricHelp.serverItl,
    e2e_request_latency_seconds: metricHelp.serverE2e,
    time_per_output_token_seconds: metricHelp.serverTpot,
    iteration_tokens_total: metricHelp.serverIterTokens,
  };
  const histRows = Object.entries(hist).map(([name, h]: [string, any]) => ({
    name, help: histHelpMap[name] || '', avg: h.avg, p50: h.p50, p95: h.p95, p99: h.p99, count: h.count,
  }));
  const groupRows: any[] = [];
  [['request_success_by_reason', '完成原因'], ['http_requests_by_status', 'HTTP 状态'], ['http_requests_by_handler', 'HTTP 接口']].forEach(([key, label]) => {
    const data = groups[key] || {};
    const text = Object.entries(data).map(([k, v]) => k + ': ' + fmtNum(v, 0)).join('、');
    if (text) groupRows.push({ label, text });
  });
  if ((groups.engines || []).length) groupRows.push({ label: '引擎', text: groups.engines.join('、') });
  const familyRows = Object.entries(families).map(([name, f]: [string, any]) => ({
    name, type: f.type, samples: f.samples, sum: f.sum, avg: f.avg, max: f.max,
  }));
  const cacheConfigText = ['block_size', 'enable_prefix_caching', 'cache_dtype', 'gpu_memory_utilization']
    .filter((k) => cc[k] !== undefined && cc[k] !== null && cc[k] !== '')
    .map((k) => k + '=' + cc[k]).join(' · ');
  const available = !!(snap.available) || Object.keys(metrics).length > 0;
  return { available, keyMetrics, histRows, groupRows, familyRows, cacheConfigText, metricNamesCount: snap.metric_names_count || (snap.metric_names_found || []).length || 0 };
});

function ringStyle(card: any) {
  const score = card.hasScore ? Math.max(0, Math.min(100, Number(card.score))) : 0;
  const color = !card.hasScore ? 'var(--border-strong)' : score >= 80 ? 'var(--st-ok)' : score >= 60 ? 'var(--st-warn)' : 'var(--st-bad)';
  return {
    width: '92px',
    height: '92px',
    borderRadius: '50%',
    flexShrink: 0,
    background: 'conic-gradient(' + color + ' ' + (score * 3.6) + 'deg, var(--border-soft) 0deg)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  };
}

function cardStyle(card: any) {
  const selected = card.id === selectedId.value;
  return {
    padding: '16px 17px',
    cursor: 'pointer',
    borderColor: selected ? 'var(--primary)' : '',
    boxShadow: selected ? 'var(--ring)' : 'none',
  };
}

function clearEventFocus() {
  focusEventId.value = '';
  eventFocusMissing.value = false;
  focusedEvent.value = null;
  eventScrolledFor = '';
}

// 事件 → 异常：事件落库时已写入处置单编号，点一下直接进入该异常的处置抽屉
function openIncident(e: any) {
  if (!e || !e.incidentId) return;
  window.location.hash = '#/monitor-alerts?id=' + encodeURIComponent(e.incidentId);
}
// 事件已不在最近 50 条时退化为「看该目标的异常」，避免给出一个点不动的提示
function openTargetIncidents() {
  const id = selectedId.value;
  window.location.hash = id ? '#/monitor-alerts?target_id=' + encodeURIComponent(id) : '#/monitor-alerts';
}
const focusEvent = computed(() => eventRows.value.find((e) => String(e.id) === focusEventId.value) || null);

function selectTarget(id: string) {
  if (id !== selectedId.value) {
    clearEventFocus();
    eventPage.value = 1;
  }
  selectedId.value = id;
  selectionFromUser = true;
}

// 只改地址栏、不触发路由重挂载（改 location.hash 会让整个页面重建，选中态与滚动位置都会丢）
function syncHash() {
  // 仅当地址栏仍停留在监测页时写回查询参数，避免异步回调覆盖用户的新跳转
  if ((window.location.hash || '').split('?')[0] !== '#/monitor') return;
  const qs = new URLSearchParams();
  if (selectionFromUser && selectedId.value) qs.set('target', selectedId.value);
  if (range.value !== '24h') qs.set('range', range.value);
  if (focusEventId.value) qs.set('event', focusEventId.value);
  if (eventKind.value) qs.set('ekind', eventKind.value);
  if (eventStatus.value) qs.set('estatus', eventStatus.value);
  if (eventSeverity.value) qs.set('eseverity', eventSeverity.value);
  if (eventPage.value > 1) qs.set('epage', String(eventPage.value));
  const next = qs.toString() ? `#/monitor?${qs.toString()}` : '#/monitor';
  if (window.location.hash !== next) window.history.replaceState(null, '', next);
}

watch([selectedId, range, focusEventId, eventKind, eventStatus, eventSeverity, eventPage], syncHash);

// 改筛选回到第一页，改页码只刷新时间线（不重拉历史与阈值）
watch([eventKind, eventStatus, eventSeverity], () => {
  if (eventPage.value !== 1) eventPage.value = 1;
  else reloadEvents();
});
watch(eventPage, () => reloadEvents());

const scoreOption = computed(() => {
  const ct = chartTheme();
  const points = history.value
    .filter((p: any) => p.score !== null && p.score !== undefined)
    .map((p: any) => [p.ts, p.score]);
  if (!points.length) return null;
  const learningPoints = history.value.filter((p: any) => p.status === 'learning');
  const markArea = learningPoints.length
    ? {
      silent: true,
      itemStyle: { color: ct.c1Faint },
      label: { show: true, position: 'insideTop', formatter: '学习期', color: ct.c1, fontSize: 11 },
      data: [[{ xAxis: learningPoints[0].ts }, { xAxis: learningPoints[learningPoints.length - 1].ts }]],
    }
    : undefined;
  return {
    tooltip: { trigger: 'axis', valueFormatter: (v: any) => fmtNum(v, 1) + ' 分' },
    legend: { top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: ct.text, fontSize: 12 } },
    grid: { left: 12, right: 20, top: 38, bottom: 10, containLabel: true },
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: ct.axis } },
      axisLabel: { color: ct.muted, fontSize: 11, hideOverlap: true },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      name: '健康分',
      min: 0,
      max: 100,
      nameTextStyle: { color: ct.muted, fontSize: 11 },
      axisLabel: { color: ct.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: ct.grid } },
    },
    series: [
      {
        name: '健康分',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        symbolSize: 5,
        lineStyle: { width: 2.4 },
        areaStyle: { opacity: 0.07 },
        color: ct.c1,
        data: points,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: ct.c3, width: 1.2 },
          label: { color: ct.c3, fontSize: 11, position: 'insideEndTop' },
          data: [
            { yAxis: 80, label: { formatter: '健康 80' } },
            { yAxis: 60, label: { formatter: '异常 60' } },
          ],
        },
        markArea,
      },
    ],
  };
});

// 服务端指标趋势图：所有可随时间变化的 key metric 都在这里声明，自动跟随历史范围绘制
const SERVER_CHART_GROUPS = [
  {
    key: 'pressure',
    title: '压力与延迟',
    desc: '并发、缓存占用与延迟分位；红色虚线为已启用的健康阈值',
    defs: [
      { key: 'running', title: '运行中请求数', help: metricHelp.serverRunning, unit: '个', digits: 0, series: [{ name: '运行中', field: 'num_requests_running', color: 'c1', digits: 0 }], thresholdKey: 'num_requests_running' },
      { key: 'waiting', title: '排队请求数', help: metricHelp.serverWaiting, unit: '个', digits: 0, series: [{ name: '排队', field: 'num_requests_waiting', color: 'c3', digits: 0 }], thresholdKey: 'num_requests_waiting' },
      { key: 'kv', title: 'KV Cache 使用率', help: metricHelp.serverKv, unit: '%', yMax: 100, digits: 1, series: [{ name: 'KV Cache', field: 'kv_cache_usage_perc', scale: 100, color: 'c2', digits: 1 }], thresholdKey: 'kv_cache_usage_perc', thresholdScale: 100 },
      { key: 'ttft', title: 'TTFT（均值 / P95）', help: metricHelp.serverTtft, unit: 'ms', series: [{ name: '均值', field: 'ttft_avg_s', scale: 1000, color: 'c1' }, { name: 'P95', field: 'ttft_p95_s', scale: 1000, color: 'c5' }], thresholdKey: 'ttft_avg_ms' },
      { key: 'itl', title: 'ITL（均值 / P95）', help: metricHelp.serverItl, unit: 'ms', series: [{ name: '均值', field: 'itl_avg_s', scale: 1000, color: 'c1' }, { name: 'P95', field: 'itl_p95_s', scale: 1000, color: 'c5' }], thresholdKey: 'itl_avg_ms' },
      { key: 'e2e', title: 'E2E（均值 / P95）', help: metricHelp.serverE2e, unit: 'ms', series: [{ name: '均值', field: 'e2e_latency_avg_s', scale: 1000, color: 'c1' }, { name: 'P95', field: 'e2e_p95_s', scale: 1000, color: 'c5' }], thresholdKey: 'e2e_avg_ms' },
      { key: 'tpot', title: '每输出 Token 耗时', help: metricHelp.serverTpot, unit: 'ms/token', series: [{ name: '每输出 Token', field: 'tpot_avg_s', scale: 1000, color: 'c2' }] },
    ],
  },
  {
    key: 'composition',
    title: '请求构成与缓存',
    desc: 'Token 构成、批处理规模、前缀命中率与累计计数',
    defs: [
      { key: 'tokens', title: '平均输入 / 输出 tokens', help: metricHelp.serverTokens, unit: 'tokens', series: [{ name: '输入', field: 'prompt_tokens_avg', color: 'c1' }, { name: '输出', field: 'generation_tokens_avg', color: 'c4' }] },
      { key: 'iter', title: '每迭代平均 tokens', help: metricHelp.serverIterTokens, unit: 'tokens', series: [{ name: '每迭代', field: 'iteration_tokens_avg', color: 'c2' }] },
      { key: 'hit', title: '前缀缓存命中率', help: metricHelp.serverPrefixHit, unit: '%', yMax: 100, digits: 1, series: [{ name: '命中率', field: 'prefix_cache_hit_rate_pct', color: 'c4', digits: 1 }], thresholdKey: 'prefix_cache_hit_rate_pct', thresholdLabel: '下限' },
      { key: 'success_preempt', title: '成功 / 抢占累计', help: metricHelp.serverSuccessTotal + ' ' + metricHelp.serverPreemptions, unit: '次', digits: 0, series: [{ name: '成功请求', field: 'request_success_total', color: 'c4', digits: 0 }, { name: '抢占', field: 'preemptions_total', color: 'c3', digits: 0 }] },
      { key: 'cache_hits', title: '缓存命中累计（外部 / 多模态）', help: metricHelp.serverExternalCache, unit: '次', digits: 0, series: [{ name: '外部前缀', field: 'external_cache_hits_total', color: 'c2', digits: 0 }, { name: '多模态', field: 'mm_cache_hits_total', color: 'c5', digits: 0 }] },
    ],
  },
  {
    key: 'runtime',
    title: 'HTTP 与进程运行',
    desc: '接口层请求/耗时、进程资源与引擎休眠状态',
    defs: [
      { key: 'http_total', title: 'HTTP 请求累计', help: metricHelp.serverHttp, unit: '次', digits: 0, series: [{ name: '请求累计', field: 'http_requests_total', color: 'c1', digits: 0 }] },
      { key: 'http_latency', title: 'HTTP 平均耗时', help: metricHelp.serverHttp, unit: 'ms', series: [{ name: '平均耗时', field: 'http_duration_avg_s', scale: 1000, color: 'c5' }] },
      { key: 'rss', title: '进程 RSS', help: metricHelp.serverProc, unit: 'MB', series: [{ name: 'RSS', field: 'process_rss_bytes', scale: 1 / 1048576, color: 'c2', digits: 1 }] },
      { key: 'fds', title: '进程打开 FD', help: metricHelp.serverProc, unit: '个', digits: 0, series: [{ name: '打开 FD', field: 'open_fds', color: 'c3', digits: 0 }] },
      { key: 'sleep', title: '引擎休眠状态', help: metricHelp.serverSleepState, unit: '0=运行 / 非0=休眠', digits: 0, series: [{ name: '休眠状态', field: 'engine_sleep_state', color: 'c2', digits: 0, step: true }] },
    ],
  },
];

function fmtChartNumber(value: any, digits: number): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (Math.abs(n) >= 10000) return n.toLocaleString('zh-CN', { maximumFractionDigits: Math.min(digits, 1) });
  return n.toFixed(digits);
}

function fmtChartCompact(value: any): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2).replace(/\.?0+$/, '');
}

function fmtChartAxis(value: any): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  if (Math.abs(n) >= 10000) return (n / 1000).toFixed(0) + 'k';
  if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(Math.round(n * 100) / 100);
}

function withUnit(text: string, unit: string): string {
  if (!unit) return text;
  return unit === '%' ? text + '%' : text + ' ' + unit;
}

function chartLatestText(def: any): string {
  const parts: string[] = [];
  for (const s of def.series || []) {
    for (let i = history.value.length - 1; i >= 0; i -= 1) {
      const raw = history.value[i][s.field];
      if (!hasValue(raw)) continue;
      const n = Number(raw);
      if (!Number.isFinite(n)) continue;
      const digits = s.digits ?? def.digits ?? 2;
      parts.push(withUnit(`${s.name} ${fmtChartNumber(n * (s.scale ?? 1), digits)}`, s.unit ?? def.unit ?? ''));
      break;
    }
  }
  return parts.join(' · ') || '暂无数据';
}

function buildServerChart(def: any, ct: any, thresholdMap: Record<string, any>): any {
  const built: any[] = [];
  const units: Record<string, string> = {};
  const digitsMap: Record<string, number> = {};
  for (const s of def.series || []) {
    const digits = s.digits ?? def.digits ?? 2;
    const factor = s.scale ?? 1;
    const data = history.value
      .map((p: any) => {
        const raw = p[s.field];
        if (!hasValue(raw)) return null;
        const n = Number(raw);
        if (!Number.isFinite(n)) return null;
        const val = n * factor;
        const power = Math.pow(10, digits);
        return [p.ts, Math.round(val * power) / power];
      })
      .filter(Boolean);
    if (!data.length) continue;
    const unit = s.unit ?? def.unit ?? '';
    units[s.name] = unit;
    digitsMap[s.name] = digits;
    const item: any = {
      name: s.name,
      type: 'line',
      ...(s.step ? { step: 'end' } : { smooth: true }),
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 4,
      sampling: 'lttb',
      lineStyle: { width: 1.8 },
      color: ct[s.color || 'c1'],
      data,
    };
    if (!built.length && def.thresholdKey) {
      const row = thresholdMap[def.thresholdKey];
      if (row && hasValue(row.threshold)) {
        const tv = Number(row.threshold) * (def.thresholdScale ?? 1);
        item.markLine = {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: ct.c5, width: 1.2 },
          label: {
            color: ct.c5,
            fontSize: 10,
            position: 'insideEndTop',
            formatter: `${def.thresholdLabel || '阈值'} ${withUnit(fmtChartCompact(tv), unit)}`,
          },
          data: [{ yAxis: tv }],
        };
      }
    }
    built.push(item);
  }
  if (!built.length) return null;
  const hasLegend = built.length > 1;
  return {
    tooltip: {
      trigger: 'axis',
      formatter: (params: any) => {
        const list = Array.isArray(params) ? params : [params];
        if (!list.length) return '';
        const head = list[0].axisValueLabel || list[0].name || '';
        const lines = list.map((p: any) => {
          const val = Array.isArray(p.value) ? p.value[1] : p.value;
          const unit = units[p.seriesName] || '';
          return `${p.marker || ''}${p.seriesName}：${withUnit(fmtChartNumber(val, digitsMap[p.seriesName] ?? 2), unit)}`;
        });
        return head + '<br/>' + lines.join('<br/>');
      },
    },
    legend: hasLegend ? { top: 0, left: 0, icon: 'roundRect', itemWidth: 8, itemHeight: 8, itemGap: 8, textStyle: { color: ct.text, fontSize: 10 } } : undefined,
    grid: { left: 8, right: 12, top: hasLegend ? 28 : 18, bottom: 4, containLabel: true },
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: ct.axis } },
      axisLabel: { color: ct.muted, fontSize: 10, hideOverlap: true },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      ...(def.yMax !== undefined ? { max: def.yMax } : {}),
      axisLabel: { color: ct.muted, fontSize: 10, formatter: fmtChartAxis },
      splitLine: { lineStyle: { color: ct.grid } },
    },
    series: built,
  };
}

const eventRows = computed(() => events.value.map((e: any) => {
  const sev = SEVERITY[e.severity] || { label: e.severity || '提示', cls: 'badge-muted', color: 'var(--muted-2)' };
  return {
    id: e.id,
    title: e.title || e.kind || '事件',
    sevLabel: sev.label,
    sevCls: sev.cls,
    color: sev.color,
    statusLabel: e.status === 'open' ? '进行中' : '已恢复',
    startedAt: e.started_at,
    endedAt: e.ended_at,
    durText: e.ended_at ? fmtDuration(e.duration_sec) : '持续中',
    timeSlot: e.time_slot || '',
    incidentId: e.incident_id || '',
  };
}));

const thresholdsNote = computed(() => {
  const th = thresholds.value;
  if (!th) return '阈值为监测健康阈值（监测设置中配置）';
  return th.note || '阈值为监测健康阈值（监测设置中配置）';
});

const THRESHOLD_HELP: Record<string, string> = {
  kv_cache_usage_perc: metricHelp.serverKv,
  num_requests_waiting: metricHelp.serverWaiting,
  num_requests_running: metricHelp.serverRunning,
  ttft_avg_ms: metricHelp.serverTtft,
  itl_avg_ms: metricHelp.serverItl,
  e2e_avg_ms: metricHelp.serverE2e,
  prefix_cache_hit_rate_pct: metricHelp.serverPrefixHit,
};

const thresholdByKey = computed(() => {
  const map: Record<string, any> = {};
  (thresholds.value?.rows || []).forEach((row: any) => { map[row.key] = row; });
  return map;
});

const thresholdRows = computed(() => {
  const th = thresholds.value;
  if (!th || !th.rows) return [];
  return th.rows.map((row: any) => {
    const ratio = row.key === 'kv_cache_usage_perc';
    const isPct = row.key === 'prefix_cache_hit_rate_pct';
    const isMs = String(row.key).indexOf('_ms') > 0;
    const isCount = row.key === 'num_requests_waiting' || row.key === 'num_requests_running';
    const isMin = row.direction === 'min';
    const fmtOne = (v: any) => {
      if (v === null || v === undefined) return '未提供';
      if (ratio) return fmtPct(Number(v) * 100, 1);
      if (isPct) return fmtPct(v, 1);
      if (isMs) return fmtNum(v, 1) + ' ms';
      if (isCount) return fmtNum(v, 0);
      return fmtNum(v, 2);
    };
    let diffText = '—';
    if (row.diff !== null && row.diff !== undefined) {
      const diff = Number(row.diff);
      const prefix = diff > 0 ? '+' : '';
      if (ratio) diffText = prefix + fmtNum(diff * 100, 1) + ' pp';
      else if (isPct) diffText = prefix + fmtNum(diff, 1) + ' pp';
      else if (isMs) diffText = prefix + fmtNum(diff, 1) + ' ms';
      else if (isCount) diffText = prefix + fmtNum(diff, 0);
      else diffText = prefix + fmtNum(diff, 2);
    }
    const cfgRow = row.state === 'exceeded'
      ? { label: isMin ? '低于下限' : '超限', cls: 'badge-danger' }
      : row.state === 'ok'
        ? { label: '正常', cls: 'badge-success' }
        : { label: '未提供', cls: 'badge-muted' };
    return {
      key: row.key,
      label: row.label,
      help: THRESHOLD_HELP[row.key] || '',
      valueText: fmtOne(row.value),
      thresholdText: fmtOne(row.threshold),
      diffText,
      stateLabel: cfgRow.label,
      cls: cfgRow.cls,
      bad: row.state === 'exceeded',
    };
  });
});

const thresholdMap = computed(() => {
  const map: Record<string, any> = {};
  thresholdRows.value.forEach((row: any) => { map[row.key] = row; });
  return map;
});

const serverCharts = computed(() => {
  const ct = chartTheme();
  return SERVER_CHART_GROUPS.map((group: any) => ({
    key: group.key,
    title: group.title,
    desc: group.desc,
    charts: group.defs
      .map((def: any) => {
        const option = buildServerChart(def, ct, thresholdByKey.value);
        if (!option) return null;
        const t = def.thresholdKey ? thresholdMap.value[def.thresholdKey] : null;
        return {
          key: def.key,
          title: def.title,
          help: def.help,
          option,
          latestText: chartLatestText(def),
          threshold: t ? { thresholdText: t.thresholdText, stateLabel: t.stateLabel, bad: t.bad } : null,
        };
      })
      .filter(Boolean),
  })).filter((group: any) => group.charts.length);
});

const confirmMessage = computed(() => {
  const st = status.value || {};
  if (confirm.action === 'start') {
    return '即将对 ' + (st.configured_targets ? st.configured_targets.length : 0) + ' 个目标按 ' + (st.interval_sec || '—') + ' 秒间隔持续采样目标健康与指标，\n采样会周期性请求目标服务（推理探活间隔 '
      + (st.inference_probe_sec != null ? st.inference_probe_sec : '—') + ' 秒，0 表示关闭）。\n确认开始监测？';
  }
  return '停止后将结束全部正在运行的目标监测循环，已采集的历史样本会保留。\n停止期间不会产生新的健康分与异常事件。\n确认停止监测？';
});

function go(hash: string) {
  window.location.hash = hash;
}
const MONITOR_MORE_OPTIONS = [
  { label: '监测告警', key: 'alerts' },
  { label: '监测设置', key: 'settings' },
];
function onMonitorMore(key: string) {
  if (key === 'alerts') go('#/monitor-alerts');
  else if (key === 'settings') go('#/monitor-settings');
}

watch(() => [selectedId.value, range.value], () => loadDetail());

onMounted(async () => {
  await load();
  pollTimer = setInterval(poll, 15000);
});
onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer);
});

// ---------------- v2：结论优先 / 统一状态 / 口径标注 ----------------
function badgeStatus(status: string): string {
  const map: Record<string, string> = {
    healthy: 'healthy',
    degraded: 'degraded',
    abnormal: 'unhealthy',
    offline: 'offline',
    learning: 'running',
  };
  return map[status] || 'unknown';
}
function badgeLabel(status: string, fallback?: string): string {
  const map: Record<string, string> = {
    healthy: '健康',
    degraded: '亚健康',
    abnormal: '异常',
    offline: '离线',
    learning: '学习中',
  };
  return fallback || map[status] || '未监测';
}

// 五维依据：与健康分仪表同屏
const dimRows = computed<any[]>(() => {
  const card = selectedCard.value;
  if (!card) return [];
  return card.dims.map((d: any) => {
    const weight = Number(d.weight) || 0;
    const score = d.missing ? null : Number(d.score);
    const ratio = score === null || !weight ? null : Math.max(0, Math.min(1, score / weight));
    return {
      key: d.key,
      label: d.label,
      weight,
      score,
      ratio,
      ratioText: ratio === null ? '—' : fmtPct(ratio * 100, 0),
      missing: d.missing,
      detail: d.detail || (d.missing ? '未提供' : ''),
      tone: ratio === null ? '' : (ratio >= 0.8 ? 'ok' : (ratio >= 0.5 ? 'warn' : 'bad')),
    };
  });
});
const missingDims = computed(() => dimRows.value.filter((d) => d.missing).map((d) => d.label));
const scoreTone = computed(() => {
  const card = selectedCard.value;
  if (!card || !card.hasScore) return '';
  const s = Number(card.score);
  return s >= 80 ? 'ok' : (s >= 60 ? 'warn' : 'bad');
});
const selectedKpis = computed<any[]>(() => {
  const card = selectedCard.value;
  if (!card) return [];
  return [
    {
      label: '健康分', value: card.hasScore ? fmtNum(card.score, 1) : null, unit: '分',
      tip: '由可用性 25、延迟 25、服务端压力 20、错误 15、吞吐稳定性 15 加权；缺失维度归一化并在依据中标注。',
      sub: card.learning || !card.hasScore ? '学习期，暂不评分' : (missingDims.value.length ? '缺失维度：' + missingDims.value.join('、') : '五维全部参与评分'),
      tone: scoreTone.value,
    },
    {
      label: '探活延迟', value: card.latencyText === '—' ? null : card.latencyText, unit: '',
      tip: '最近一次 /health 探活耗时。', sub: card.latencyText === '—' ? '未提供' : '最近一次采样', tone: '',
    },
    {
      label: 'KV Cache', value: card.kvText === '—' ? null : card.kvText, unit: '',
      tip: '来自目标 /metrics 的 kv_cache_usage_perc。', sub: card.kvText === '—' ? card.missingMetricsText : '服务端压力依据', tone: '',
    },
    {
      label: '排队请求', value: card.queueText === '—' ? null : card.queueText, unit: '个',
      tip: '来自目标 /metrics 的 num_requests_waiting。', sub: card.queueText === '—' ? card.missingMetricsText : '服务端压力依据', tone: '',
    },
  ];
});
</script>

<template>
  <div class="fade-in">
    <PageHead title="监测总览" desc="常态健康分、采样历史与事件时间线（仅监测数据）；轮询 /health 与 /metrics，结合推理探活、KV Cache、排队与吞吐评分。">
      <template #actions>
        <n-button v-if="!(status && status.running)" size="small" type="primary" @click="askStart" :disabled="!configured">开始监测</n-button>
        <n-button v-else size="small" type="error" @click="askStop">停止监测</n-button>
        <MoreActions :options="MONITOR_MORE_OPTIONS" @select="onMonitorMore" />
      </template>
    </PageHead>


    <div v-if="error" class="card card-pad mb16">
      <Callout tone="bad" title="监测数据加载失败">
        原因：{{ error }}。建议：确认平台进程仍在运行且端口 8765 可访问后重试。
        <div style="margin-top:8px"><n-button size="small" @click="load()">重试</n-button></div>
      </Callout>
    </div>
    <div v-if="pollError" class="card card-pad mb16">
      <Callout tone="warn" title="监测数据轮询刷新失败">
        原因：{{ pollError }}。已保留上次数据；下次轮询成功会自动清除该提示。
        <div style="margin-top:8px"><n-button size="small" @click="poll()">立即重试</n-button></div>
      </Callout>
    </div>
    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="4" /></div>

    <template v-else>
      <div class="card card-pad mb16 monitor-overview-card">
        <div class="monitor-overview-head">
          <div class="flex flex-wrap" style="gap:8px;align-items:center">
            <StBadge :status="status && status.running ? 'running' : 'offline'" :label="status && status.running ? '监测运行中' : '监测已停止'" />
            <StBadge :status="status && status.in_active_window ? 'ok' : 'unknown'" :label="status && status.in_active_window ? '活跃时段内' : '活跃时段外'" />
            <span class="small muted">
              每 {{ status && status.interval_sec != null ? status.interval_sec + ' 秒' : '—' }} 采样
              · 活跃 {{ status && status.active_window ? status.active_window : '—' }}
              · 推理探活 {{ status && status.inference_probe_sec != null ? status.inference_probe_sec + ' 秒' : '—' }}
              · 学习期 {{ status && status.learning_samples != null ? status.learning_samples + ' 条' : '—' }}
              · 启动 {{ status && status.started_at ? fmtTime(status.started_at) : '未启动' }}
            </span>
          </div>
          <n-button size="small" @click="go('#/monitor-settings')">修改监测配置</n-button>
        </div>
        <div class="monitor-stat-grid">
          <div class="tm">
            <div class="tm-label">监测目标</div>
            <div class="tm-value">{{ overviewStats.total }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">健康</div>
            <div class="tm-value" :style="overviewStats.healthy ? 'color:var(--st-ok)' : ''">{{ overviewStats.healthy }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">需关注</div>
            <div class="tm-value" :style="overviewStats.attention ? 'color:var(--st-bad)' : ''">{{ overviewStats.attention }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">学习中</div>
            <div class="tm-value">{{ overviewStats.learning }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">未恢复事件</div>
            <div class="tm-value" :style="overviewStats.openEvents ? 'color:var(--st-bad)' : ''">{{ overviewStats.openEvents }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">最近采样</div>
            <div class="tm-value" style="font-size:13px">{{ overviewStats.lastSample ? fmtTime(overviewStats.lastSample) : '暂无' }}</div>
          </div>
        </div>

        <Callout v-if="!configured" tone="warn" title="尚未配置监测目标" class="mt12">
          请先前往「监测设置」选择需要持续观察的目标并保存配置，然后回到本页点击「开始监测」。
          <div style="margin-top:8px"><n-button size="small" @click="go('#/monitor-settings')">去监测设置</n-button></div>
        </Callout>
      </div>

      <div v-if="!targets.length" class="card card-pad">
        <EmptyState title="还没有模型目标" desc="先登记 OpenAI 兼容模型服务的地址与模型，才能开始常态健康监测。">
          <n-button type="primary" @click="go('#/targets')">去新增目标</n-button>
        </EmptyState>
      </div>

      <div v-else class="grid mb16" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:14px">
        <div v-for="c in cards" :key="c.id" class="card lift monitor-card" :style="cardStyle(c)" role="button" tabindex="0"
             :aria-label="'查看目标 ' + c.name + ' 的监测详情'" :aria-pressed="selectedId === c.id ? 'true' : 'false'"
             @click="selectTarget(c.id)" @keydown.enter.self.prevent="selectTarget(c.id)" @keydown.space.self.prevent="selectTarget(c.id)">
          <div class="target-card-head">
            <div style="min-width:0">
              <div class="target-name">{{ c.name }}</div>
              <div class="target-model">{{ c.model }}</div>
            </div>
            <div class="flex flex-wrap" style="gap:5px;justify-content:flex-end">
              <span v-if="selectedId === c.id" class="badge badge-info">当前查看</span>
              <StBadge :status="badgeStatus(c.status)" :label="badgeLabel(c.status, c.badge.label)" />
              <StBadge v-if="!c.monitoring" status="unknown" :label="c.lastSampleAt ? '未监测' : '未采样'" />
            </div>
          </div>

          <div class="flex" style="gap:14px;align-items:center">
            <div :style="ringStyle(c)">
              <div :style="RING_INNER">
                <div style="font-size:22px;font-weight:600;line-height:1.1">{{ c.hasScore ? fmtNum(c.score, 0) : '—' }}</div>
                <div class="muted" style="font-size:12px">健康分</div>
              </div>
            </div>
            <div style="min-width:0;flex:1">
              <div class="small muted" v-if="c.learning || !c.hasScore">数据积累中，暂不评分</div>
              <div class="small muted" v-else-if="selectedId === c.id">已选中，下方查看评分依据、阈值与趋势</div>
              <div class="small muted" v-else>点击卡片查看评分依据、阈值与趋势</div>
              <div class="flex flex-wrap" style="gap:5px;margin-top:6px">
                <StBadge v-if="c.openCount" status="error" :label="'未恢复事件 ' + c.openCount" />
                <span class="small muted" v-if="c.timeSlot">{{ c.timeSlot }}</span>
              </div>
              <div class="small muted" style="margin-top:6px">最新采样 {{ c.lastSampleAt ? fmtTime(c.lastSampleAt) : '暂无' }}</div>
            </div>
          </div>

          <div class="target-metrics">
            <div class="tm"><div class="tm-label">KV Cache</div><div class="tm-value">{{ c.kvText }}</div></div>
            <div class="tm"><div class="tm-label">排队</div><div class="tm-value">{{ c.queueText }}</div></div>
            <div class="tm"><div class="tm-label">探活延迟</div><div class="tm-value">{{ c.latencyText }}</div></div>
          </div>

          <div class="flex between" style="gap:8px">
            <span class="small muted truncate" style="min-width:0;flex:1" :title="'吞吐 ' + c.throughputText + ' tok/s · ' + c.loadText + ' · 推理探活 ' + c.inferenceText">吞吐 {{ c.throughputText }} tok/s · {{ c.loadText }} · 推理探活 {{ c.inferenceText }}</span>
            <n-button size="small" quaternary style="flex-shrink:0" @click.stop="sampleNow(c.id)" :disabled="!!samplingId" :loading="samplingId === c.id">{{ samplingId === c.id ? '采样中' : '立即采样' }}</n-button>
          </div>
        </div>
      </div>

      <div v-if="selectedCard" class="card card-pad mb16 monitor-decision-card">
        <SectionHead :title="'当前状态与评分依据 · ' + selectedCard.name"
          :desc="selectedCard.model + ' · 最新采样 ' + (selectedCard.lastSampleAt ? fmtTime(selectedCard.lastSampleAt) + '（本地时间）' : '暂无')">
          <template #actions>
            <StBadge :status="badgeStatus(selectedCard.status)" :label="badgeLabel(selectedCard.status, selectedCard.badge.label)" />
            <StBadge v-if="selectedCard.openCount" status="error" :label="'未恢复事件 ' + selectedCard.openCount" />
          </template>
        </SectionHead>
        <div class="kpi-grid">
          <Kpi v-for="k in selectedKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
        </div>
        <div class="monitor-decision-grid mt12">
          <div class="decision-pane">
            <div class="decision-pane-title">五维评分依据</div>
            <div class="table-wrap">
              <table class="table dense">
                <thead><tr><th>维度</th><th class="num">权重</th><th class="num">得分</th><th class="num">达成率</th><th>依据</th></tr></thead>
                <tbody>
                  <tr v-for="d in dimRows" :key="d.key">
                    <td class="nowrap">{{ d.label }}</td>
                    <td class="num">{{ d.weight }}</td>
                    <td class="num">{{ d.score === null ? '—' : fmtNum(d.score, 1) }}</td>
                    <td class="num">{{ d.ratioText }}</td>
                    <td class="small muted">{{ d.detail || '未提供' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div class="decision-pane">
            <div class="decision-pane-title">阈值对比<span class="small muted" style="font-weight:400"> · {{ thresholdsNote }}</span></div>
            <EmptyState v-if="!thresholdRows.length" title="暂无阈值数据" desc="当前目标尚未产生可对比的采样值，或阈值接口暂不可用。" />
            <div v-else class="table-wrap">
              <table class="table dense">
                <thead><tr><th>指标</th><th class="num">当前值</th><th class="num">阈值</th><th class="num">差值</th><th>状态</th></tr></thead>
                <tbody>
                  <tr v-for="row in thresholdRows" :key="row.key">
                    <td class="small">{{ row.label }}<MetricHelp v-if="row.help" :text="row.help" /></td>
                    <td class="num mono small">{{ row.valueText }}</td>
                    <td class="num mono small">{{ row.thresholdText }}</td>
                    <td class="num mono small">{{ row.diffText }}</td>
                    <td><StBadge :status="row.bad ? 'error' : (row.stateLabel === '正常' ? 'ok' : 'unknown')" :label="row.stateLabel" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <Callout v-if="missingDims.length" tone="warn" title="部分维度未参与评分" class="mt12">
          {{ missingDims.join('、') }} 数据不足，已从评分中剔除并按可用维度归一化；这不会拉低健康分，但结论覆盖面受限。
        </Callout>
      </div>

      <div v-if="selectedCard" class="card card-pad mb16 monitor-trend-card">
        <SectionHead :title="'趋势分析 · ' + selectedCard.name"
          desc="同一时间范围内查看健康分与服务端指标；超过 24 小时自动使用 1 分钟聚合口径，可趋势化的指标均展示曲线，问号解释指标含义，红色虚线为已启用的健康阈值（在「监测设置 → 健康阈值」配置）">
          <template #actions>
            <div class="segmented">
              <button v-for="r in RANGES" :key="r.key" :class="{ active: range === r.key }" @click="range = r.key">{{ r.label }}</button>
            </div>
            <n-button size="small" @click="loadDetail(false)" :disabled="detailLoading">刷新</n-button>
            <n-button size="small" type="primary" @click="sampleNow(selectedId)" :disabled="!!samplingId">立即采样</n-button>
          </template>
        </SectionHead>
        <Callout v-if="detailError" tone="bad" title="趋势数据加载失败" class="mb12">
          原因：{{ detailError }}。建议：确认平台进程仍在运行后点击「刷新」重试。
          <div style="margin-top:8px"><n-button size="small" @click="loadDetail(false)">重试</n-button></div>
        </Callout>

        <div class="monitor-trend-block">
          <div class="flex between mb8" style="gap:8px;flex-wrap:wrap;align-items:baseline">
            <span class="monitor-subtitle">健康分趋势</span>
            <span class="small muted">黄色虚线为参考线（80 健康 / 60 异常），浅色区为学习期</span>
          </div>
          <div v-if="detailLoading" class="skeleton" style="height:250px"></div>
          <ChartBox v-else-if="scoreOption" :option="scoreOption" height="250px" />
          <EmptyState v-else title="暂无评分样本" desc="启动监测并积累样本后，这里会显示健康分变化曲线。" />
        </div>

        <div class="monitor-trend-block">
          <div class="flex between mb8" style="gap:8px;flex-wrap:wrap;align-items:flex-start">
            <div style="min-width:0">
              <div class="monitor-subtitle">服务端指标全览</div>
              <div class="small muted" style="line-height:1.55">来自目标 /metrics（实例级口径，可能包含其他业务流量）；缺失指标不绘制，不冒充 0</div>
            </div>
            <StBadge :status="serverDetail && serverDetail.available ? 'ok' : 'unknown'" :label="serverDetail && serverDetail.available ? '已解析' : '不可用'" />
          </div>
          <div class="flex between mb8" style="gap:8px;flex-wrap:wrap">
            <span class="small muted">调用量：{{ selectedCard.loadText }}</span>
            <span class="small muted">趋势范围：{{ RANGES.find((r) => r.key === range)?.label || range }} · 超过 24 小时为 1 分钟均值</span>
          </div>
            <template v-if="serverDetail && serverDetail.available">
              <div class="server-key-grid mb12">
                <div class="tm" v-for="m in serverDetail.keyMetrics" :key="m.label">
                  <div class="tm-label">{{ m.label }}<MetricHelp v-if="m.help" :text="m.help" /></div>
                  <div class="tm-value" style="font-size:13px">{{ m.value }}</div>
                  <div v-if="m.thresholdKey && thresholdMap[m.thresholdKey]" class="small" :style="thresholdMap[m.thresholdKey].bad ? 'color:var(--st-bad);font-weight:600' : 'color:var(--muted-2)'">
                    阈值 {{ thresholdMap[m.thresholdKey].thresholdText }} · {{ thresholdMap[m.thresholdKey].stateLabel }}
                  </div>
                </div>
              </div>
              <div class="flex between mb8" style="gap:8px;flex-wrap:wrap">
                <span class="small" style="font-weight:600">指标趋势</span>
                <span class="small muted">随上方时间范围切换；缺失指标不绘制，不冒充 0</span>
              </div>
              <div v-if="detailLoading" class="skeleton" style="height:180px"></div>
              <EmptyState v-else-if="!serverCharts.length" title="当前时间范围暂无趋势数据" desc="目标可能未开启 /metrics 或该范围内没有采样；可切换时间范围或点击「立即采样」。" />
              <div v-else class="flex-col" style="gap:14px">
                <div v-for="g in serverCharts" :key="g.key">
                  <div class="flex between mb8" style="gap:8px;flex-wrap:wrap;align-items:baseline">
                    <span class="small" style="font-weight:600">{{ g.title }}</span>
                    <span class="small muted">{{ g.desc }}</span>
                  </div>
                  <div class="server-chart-grid">
                    <div v-for="ch in g.charts" :key="ch.key" class="server-chart-card">
                      <div class="flex between" style="gap:8px;align-items:flex-start">
                        <div class="server-chart-title">{{ ch.title }}<MetricHelp :text="ch.help" /></div>
                        <span class="small mono muted" style="text-align:right">{{ ch.latestText }}</span>
                      </div>
                      <ChartBox :option="ch.option" height="150px" />
                      <div v-if="ch.threshold" class="small" :style="ch.threshold.bad ? 'color:var(--st-bad);font-weight:600' : 'color:var(--muted-2)'">
                        健康阈值 {{ ch.threshold.thresholdText }} · {{ ch.threshold.stateLabel }}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <details class="adv mt12" v-if="serverDetail.histRows.length || serverDetail.groupRows.length || serverDetail.familyRows.length">
                <summary>全量指标明细（直方图分位数、分组与指标族）</summary>
                <div class="adv-body flex-col" style="gap:12px">
                  <div v-if="serverDetail.cacheConfigText" class="small muted">cache_config：{{ serverDetail.cacheConfigText }}</div>
                  <div v-for="(g, i) in serverDetail.groupRows" :key="i" class="small"><b>{{ g.label }}：</b>{{ g.text }}</div>
                  <div v-if="serverDetail.histRows.length" class="table-wrap">
                    <table class="table dense">
                      <thead><tr><th>直方图（采样时刻）</th><th class="num">均值</th><th class="num">P50</th><th class="num">P95</th><th class="num">P99</th><th class="num">样本</th></tr></thead>
                      <tbody>
                        <tr v-for="h in serverDetail.histRows" :key="h.name">
                          <td class="mono small">{{ h.name }}<MetricHelp v-if="h.help" :text="h.help" /></td>
                          <td class="num">{{ fmtNum(h.avg, 4) }}</td>
                          <td class="num">{{ fmtNum(h.p50, 4) }}</td>
                          <td class="num">{{ fmtNum(h.p95, 4) }}</td>
                          <td class="num">{{ fmtNum(h.p99, 4) }}</td>
                          <td class="num">{{ fmtNum(h.count, 0) }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div v-if="serverDetail.familyRows.length" class="table-wrap scroll-box-240">
                    <table class="table dense">
                      <thead><tr><th>其余指标族</th><th>类型</th><th class="num">样本</th><th class="num">合计</th><th class="num">均值</th><th class="num">最大</th></tr></thead>
                      <tbody>
                        <tr v-for="f in serverDetail.familyRows" :key="f.name">
                          <td class="mono small">{{ f.name }}</td>
                          <td class="small">{{ f.type || '—' }}</td>
                          <td class="num">{{ fmtNum(f.samples, 0) }}</td>
                          <td class="num">{{ fmtNum(f.sum, 2) }}</td>
                          <td class="num">{{ fmtNum(f.avg, 2) }}</td>
                          <td class="num">{{ fmtNum(f.max, 2) }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div class="small muted">以上为服务端 /metrics 原样解析结果（实例级口径，可能包含其他业务流量）；缺失项显示 —。</div>
                </div>
              </details>
            </template>
            <Callout v-else tone="info" title="暂无服务端快照">
              目标未开启 metrics，或当前还没有采样样本。建议：确认目标服务暴露 /metrics 后点击「立即采样」。
            </Callout>
        </div>
      </div>

      <div class="card card-pad mb16">
            <SectionHead title="异常事件时间线" :desc="'共 ' + eventsTotal + ' 条 · 每页 ' + EVENT_PAGE_SIZE + ' 条 · 支持按类型与状态筛选'" />
            <div class="filter-bar mb8 flex flex-wrap" style="gap:8px;align-items:center">
              <n-select style="width:120px" v-model:value="eventStatus" :options="EVENT_STATUS_OPTIONS" aria-label="按事件状态筛选" />
              <n-select style="width:140px" v-model:value="eventKind" :options="EVENT_KIND_OPTIONS" aria-label="按事件类型筛选" />
              <n-select style="width:120px" v-model:value="eventSeverity" :options="EVENT_SEVERITY_OPTIONS" aria-label="按事件级别筛选" />
              <n-button size="small" @click="exportEvents">导出 CSV</n-button>
              <span class="small muted" v-if="eventTotalPages > 1">第 {{ eventPage }} / {{ eventTotalPages }} 页</span>
              <div class="flex" style="gap:6px;margin-left:auto" v-if="eventTotalPages > 1 || eventPage > 1">
                <n-button size="small" :disabled="eventPage <= 1" @click="changeEventPage(-1)">上一页</n-button>
                <n-button size="small" :disabled="eventPage >= eventTotalPages" @click="changeEventPage(1)">下一页</n-button>
              </div>
            </div>
            <Callout v-if="eventsError" tone="warn" title="事件时间线刷新失败" class="mb8">
              原因：{{ eventsError }}。已保留上次结果，可重试刷新。
              <div style="margin-top:8px"><n-button size="small" @click="reloadEvents">重试</n-button></div>
            </Callout>
            <Callout v-if="focusEventId" class="mb8" :tone="eventFocusMissing ? 'warn' : 'info'"
              :title="eventFocusMissing ? '找不到通知指向的事件' : (focusedEvent ? '该事件不在当前页，已单独展示' : '已定位到通知里的事件')">
              <div class="small flex between" style="gap:10px">
                <span v-if="eventFocusMissing">该事件可能已被清理；可切换到对应目标，或到「异常处置」查看完整时间线与处置建议。</span>
                <span v-else-if="focusedEvent">它不在当前筛选结果内（可能被类型/状态筛掉或早于当前页），已在下方单独展示，可据此调整筛选。</span>
                <span v-else>高亮条目即通知中的事件，滚动已定位到该条，其余事件仍按时间线完整展示。</span>
                <div class="flex" style="gap:6px">
                  <n-button v-if="!eventFocusMissing && !focusedEvent && focusEvent && focusEvent.incidentId" size="small" type="primary" @click="openIncident(focusEvent)">在异常处置查看</n-button>
                  <n-button v-else-if="eventFocusMissing" size="small" @click="openTargetIncidents">查看该目标的异常</n-button>
                  <n-button size="small" quaternary @click="clearEventFocus">取消定位</n-button>
                </div>
              </div>
            </Callout>
            <div v-if="focusedEvent" class="card card-pad mb8 event-focus" :id="'monitor-event-' + focusedEvent.id">
              <div class="flex between" style="gap:8px">
                <div class="small" style="font-weight:600">{{ focusedEvent.title || focusedEvent.kind || '事件' }}</div>
                <StBadge :status="focusedEvent.severity === 'critical' ? 'error' : 'warn'" :label="focusedEvent.severity === 'critical' ? '严重' : '警告'" />
              </div>
              <div class="small muted" style="margin-top:2px">
                {{ focusedEvent.target_name || '' }} · {{ fmtTime(focusedEvent.started_at) }} → {{ focusedEvent.ended_at ? fmtTime(focusedEvent.ended_at) : '持续中' }}
              </div>
              <div class="flex flex-wrap" style="gap:5px;margin-top:4px">
                <StBadge :status="focusedEvent.status === 'open' ? 'error' : 'ok'" :label="focusedEvent.status === 'open' ? '进行中' : '已恢复'" />
                <n-button v-if="focusedEvent.incident_id" size="small" quaternary style="margin-left:auto" @click="openIncident({ incidentId: focusedEvent.incident_id })">在异常处置查看</n-button>
              </div>
            </div>
            <EmptyState v-if="!eventRows.length" title="暂无异常事件" desc="当前筛选条件下没有事件；可切回「全部类型 / 全部状态」或翻页查看。" />
            <div v-if="!eventRows.length && eventPage > 1" class="small muted" style="text-align:center;margin-top:6px">
              当前页没有事件，可用右上方「上一页」返回或调整筛选条件。
            </div>
            <div v-else class="flex-col event-list-scroll">
              <div v-for="e in eventRows" :key="e.id" :id="'monitor-event-' + e.id"
                   :class="{ 'event-focus': String(e.id) === focusEventId }"
                   :style="{ borderLeft: '3px solid ' + e.color, padding: '2px 0 2px 10px' }">
                <div class="flex between" style="gap:8px">
                  <div class="small" style="font-weight:600">{{ e.title }}</div>
                  <StBadge :status="e.sevLabel === '严重' ? 'error' : (e.sevLabel === '警告' ? 'warn' : 'unknown')" :label="e.sevLabel" />
                </div>
                <div class="small muted" style="margin-top:2px">
                  {{ fmtTime(e.startedAt) }} → {{ e.endedAt ? fmtTime(e.endedAt) : '持续中' }} · 持续 {{ e.durText }}
                </div>
                <div class="flex flex-wrap" style="gap:5px;margin-top:4px">
                  <StBadge :status="e.statusLabel === '进行中' ? 'error' : 'ok'" :label="e.statusLabel" />
                  <span class="badge" :class="slotBadgeClass(e.timeSlot)" v-if="e.timeSlot">{{ e.timeSlot }}</span>
                  <n-button v-if="e.incidentId" size="small" quaternary style="margin-left:auto" @click="openIncident(e)">在异常处置查看</n-button>
                </div>
              </div>
            </div>
      </div>
    </template>

    <ConfirmDialog v-if="confirm.open" :title="confirm.action === 'start' ? '开始常态监测' : '停止常态监测'"
      :danger="confirm.action === 'stop'" :confirm-text="confirm.action === 'start' ? '确认开始' : '确认停止'"
      :loading="confirm.loading" :message="confirmMessage"
      @cancel="confirm.open = false" @confirm="confirmAction" />
  </div>
</template>

<style scoped>
.monitor-overview-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.monitor-stat-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr)); gap: 10px; }
.monitor-decision-grid { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 14px; align-items: start; }
.decision-pane { min-width: 0; }
.decision-pane-title { font-size: 13px; font-weight: 600; margin-bottom: 8px; }
.monitor-subtitle { font-size: 13px; font-weight: 600; }
.monitor-trend-block + .monitor-trend-block { border-top: 1px solid var(--border-soft); margin-top: 16px; padding-top: 16px; }
@media (max-width: 1100px) {
  .monitor-decision-grid { grid-template-columns: 1fr; }
}
.scroll-box-240 { max-height: 240px; overflow-y: auto; }
.event-list-scroll { gap: 9px; max-height: 430px; overflow-y: auto; }
.server-key-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 1fr)); gap: 10px; }
.server-chart-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr)); gap: 10px; }
.server-chart-card { border: 1px solid var(--border-soft); border-radius: 10px; padding: 8px 10px 6px; background: var(--surface); min-width: 0; }
.server-chart-title { font-size: 12px; font-weight: 600; display: flex; align-items: center; min-width: 0; }
/* 低视口下取消嵌套滚动，交给页面整体滚动 */
@media (max-height: 720px) {
  .scroll-box-240,
  .event-list-scroll { max-height: none; overflow-y: visible; }
}
</style>
