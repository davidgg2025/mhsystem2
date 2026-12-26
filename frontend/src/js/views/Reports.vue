<script setup lang="ts">
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { NButton, NCheckbox, NDropdown, NInput, NSelect } from 'naive-ui';
import type { DropdownOption } from 'naive-ui';
import { api } from '../api';
import { toast } from '../store';
import { ConfirmDialog, ChartBox, EmptyState, LoadingBlock } from '../components.js';
import { chartTheme } from '../components/chart';
import { StBadge, Kpi, PageHead, MoreActions, SectionHead, FilterBar, Callout, Drawer } from '../ui.js';
import {
  fmtMs, fmtNum, fmtPct, fmtTime, fmtDuration, slotBadgeClass, errorText,
} from '../utils';
import { useSeq, useDebounced } from '../composables';

const props = defineProps<{ query?: Record<string, string>; section?: string }>();
const section = computed(() => props.section || 'records');
const isOverview = computed(() => section.value === 'overview');
const routeBase = computed(() => (isOverview.value ? '#/reports' : '#/stress-records'));
const pageTitle = computed(() => (isOverview.value ? '压测总览' : '压测记录'));
const pageDesc = computed(() => (isOverview.value
  ? '压测任务概览（仅压测数据）：任务统计、最近任务与快速入口；策略参数在「压测策略」编辑，发起压测请到「执行压测」。'
  : '历史压测任务查询、报告导出、详情抽屉与横向对比（仅压测数据）；策略参数统一在「压测策略」弹窗维护。'));
const overviewItems = ref<any[]>([]);
const overviewTotal = ref(0);
const overviewLoading = ref(true);
const overviewError = ref('');

// 配置差异的中文标签与影响说明（对比页高亮用）
const CONFIG_LABELS: Record<string, [string, string]> = {
  concurrency: ['并发', '并发不同会直接改变排队与吞吐，指标差异不可归因于时段。'],
  input_tokens: ['输入长度', '输入长度影响 Prefill 耗时与 TTFT。'],
  max_tokens: ['输出长度', '输出长度影响 Decode 耗时、TPOT 与总吞吐。'],
  hit_rate: ['理论命中率', '命中率档位不同会改变缓存命中与 TTFT。'],
  stream: ['流式', '流式与非流式的 TTFT/TPOT 口径不同，不可直接比较。'],
  qps_limit: ['QPS 上限', '限速会限制实际并发压力。'],
  ramp_up_sec: ['斜坡升温', '斜坡会改变前段样本的负载水平。'],
  warmup_count: ['预热请求数', '预热影响缓存就绪状态与前段命中率。'],
  block_size: ['Block 大小', 'block 大小影响理论命中率计算口径。'],
};

function configLabel(key: string): string {
  const hit = CONFIG_LABELS[key];
  return hit ? hit[0] : key;
}

function badgeStatus(status: string): string {
  if (status === 'circuit_open') return 'error';
  return status || 'unknown';
}

const STATUS_LABELS: Record<string, string> = {
  success: '成功',
  partial: '部分成功',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
  circuit_open: '已熔断',
  running: '运行中',
  queued: '排队中',
  skipped: '已跳过',
  unknown: '未知',
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status] || status || '未知';
}

const STATUS_OPTIONS = [
  ['success', '成功'], ['partial', '部分成功'], ['failed', '失败'], ['cancelled', '已取消'],
  ['interrupted', '已中断'], ['circuit_open', '已熔断'], ['running', '运行中'], ['queued', '排队中'],
];

const targets = ref<any[]>([]);
const items = ref<any[]>([]);
const total = ref(0);
const page = ref(0);
const pageSize = 20;
const loading = ref(true);
const error = ref('');
const filters = reactive({ target_id: '', status: '', kind: '', keyword: '' });
const detail = reactive<any>({ open: false, loading: false, error: '', record: null, report: null, reportBusy: false });
// 报告为请求时现生成，下载期间禁用按钮避免重复触发多次生成
const downloading = ref('');
const delState = reactive<any>({ open: false, record: null, loading: false });
const rerunState = reactive<any>({ open: false, record: null, loading: false });
const selected = ref<string[]>([]);
// 正在为哪一行查找同配置任务（按钮显示 loading，避免重复点击）
const peerBusy = ref('');
// 地址栏同步开关：挂载时先按深链回填筛选，回填过程不写地址栏、也不触发额外请求
let hashReady = false;
const listSeq = useSeq();
const detailSeq = useSeq();

const targetOptions = computed(() => [
  { label: '全部目标', value: '' },
  ...targets.value.map((t: any) => ({ label: t.name, value: t.id })),
]);
const kindOptions = [
  { label: '全部类型', value: '' },
  { label: '单任务', value: 'single' },
  { label: '任务组', value: 'group' },
];
const statusOptions = [
  { label: '全部状态', value: '' },
  ...STATUS_OPTIONS.map((s) => ({ label: s[1], value: s[0] })),
];

async function loadTargets() {
  try {
    const res: any = await api.get('/api/targets');
    targets.value = res.items || [];
  } catch (e) { /* 目标列表失败不影响记录展示 */ }
}

function listQuery(): string {
  const params = new URLSearchParams();
  params.set('limit', String(pageSize));
  params.set('offset', String(page.value * pageSize));
  if (filters.target_id) params.set('target_id', filters.target_id);
  if (filters.status) params.set('status', filters.status);
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.keyword && String(filters.keyword).trim()) params.set('keyword', String(filters.keyword).trim());
  return params.toString();
}

// 导出当前筛选下的压测任务（CSV，UTF-8 BOM），与列表口径一致
async function exportTasks() {
  const qs = listQuery().replace(/(^|&)limit=[^&]*/, '').replace(/(^|&)offset=[^&]*/, '').replace(/^&|&$/g, '');
  try {
    const name = await api.download('/api/stress/tasks.csv' + (qs ? '?' + qs : ''), {
      fallbackName: 'stress-tasks.csv',
    });
    toast(`已导出：${name}`);
  } catch (e) {
    toast(errorText(e), 'error');
  }
}

async function loadList() {
  const seq = listSeq.next();
  loading.value = true;
  error.value = '';
  try {
    const res: any = await api.get('/api/stress/tasks?' + listQuery());
    if (!listSeq.isCurrent(seq)) return;
    items.value = res.items || [];
    total.value = res.total || 0;
  } catch (e) {
    if (!listSeq.isCurrent(seq)) return;
    error.value = errorText(e);
    items.value = [];
    total.value = 0;
  } finally {
    if (listSeq.isCurrent(seq)) loading.value = false;
  }
}

// 把筛选、页码与正在查看的任务写回地址栏：刷新、收藏、从通知或总览跳回来都能还原同一视图。
// 用 replaceState 而不是改 location.hash，避免触发全局路由重新挂载整个页面。
function syncHash() {
  if (!hashReady) return;
  const qs = new URLSearchParams();
  if (filters.target_id) qs.set('target_id', filters.target_id);
  if (filters.status) qs.set('status', filters.status);
  if (filters.kind) qs.set('kind', filters.kind);
  const kw = String(filters.keyword || '').trim();
  if (kw) qs.set('keyword', kw);
  if (page.value > 0) qs.set('page', String(page.value + 1));
  if (detail.open && detailId) qs.set('open', String(detailId));
  const base = routeBase.value;
  const hash = `${base}${qs.toString() ? '?' + qs.toString() : ''}`;
  if ((window.location.hash || '').split('?')[0] !== base) return;
  if (window.location.hash !== hash) {
    window.history.replaceState(null, '', hash);
  }
}

// 关键词逐字输入，300ms 防抖后查询，避免每敲一个字就打一次接口
// 防抖器挂在组件作用域上：卸载时自动取消未触发的定时器
const keywordDebounce = useDebounced(() => applyFilters(), 300);

function applyFilters() {
  // 手动点「刷新」时取消尚未触发的关键词防抖，避免同一次检索发两遍请求
  keywordDebounce.cancel();
  page.value = 0;
  loadList();
  syncHash();
}

// 下拉只保留 v-model，由 watch 触发查询：同一控件上挂 @change 会在 v-model 写回前执行，请求会漏掉刚选的值
watch(
  () => [filters.target_id, filters.status, filters.kind],
  () => {
    if (!hashReady) return;
    applyFilters();
  }
);

watch(
  () => filters.keyword,
  () => {
    if (!hashReady) return;
    keywordDebounce.trigger();
  }
);
function nextPage() {
  if ((page.value + 1) * pageSize < total.value) { page.value++; loadList(); syncHash(); }
}
function prevPage() {
  if (page.value > 0) { page.value--; loadList(); syncHash(); }
}

// 名称检索已由服务端完成（命中全部历史，而不仅当前页）
const rows = computed(() => items.value.map((it: any) => {
  const s = it.summary || {};
  return {
    raw: it,
    id: it.id,
    name: it.name || '（未命名）',
    kind: it.kind,
    kindLabel: it.kind === 'group' ? '任务组' : '单任务',
    target_name: it.target_name || '',
    model_name: it.model_name || '',
    status: it.status,
    concurrency: it.concurrency,
    gpu_count: it.gpu_count || 1,
    success_rate: s.success_rate,
    qps: s.qps,
    per_gpu_gen_tps: s.per_gpu_gen_tps,
    sample_count: it.sample_count,
    sample_sufficient: it.sample_sufficient,
    time_slot: it.time_slot,
    created_at: it.created_at,
    duration_sec: it.duration_sec,
    selectable: it.status !== 'running',
  };
}));
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

// ---------------- 详情 ----------------
let detailId = '';
async function openDetail(id: string) {
  const seq = detailSeq.next();
  detailId = id;
  detail.open = true;
  detail.loading = true;
  detail.error = '';
  detail.record = null;
  detail.report = null;
  syncHash();
  try {
    const record = await api.get('/api/stress/tasks/' + id);
    if (!detailSeq.isCurrent(seq)) return;
    detail.record = record;
  } catch (e) {
    if (!detailSeq.isCurrent(seq)) return;
    detail.error = errorText(e);
    toast(errorText(e), 'error');
  } finally {
    if (detailSeq.isCurrent(seq)) detail.loading = false;
  }
}
function closeDetail() {
  detailSeq.invalidate();
  detail.open = false;
  detailId = '';
  syncHash();
}
function retryDetail() {
  if (detailId) openDetail(detailId);
}

async function refreshReportPath() {
  if (!detail.record) return;
  detail.reportBusy = true;
  try {
    detail.report = await api.get(`/api/stress/tasks/${detail.record.id}/report/info`);
    toast('报告路径已刷新');
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    detail.reportBusy = false;
  }
}

const reportPath = computed(() => {
  if (detail.report && detail.report.html_path) return detail.report.html_path;
  const r = detail.record;
  return r && r.report_html_path ? r.report_html_path : '';
});
const reportDir = computed(() => (detail.report && detail.report.reports_dir ? detail.report.reports_dir : ''));

const detailDiagnostics = computed(() => {
  const r = detail.record;
  const list = r && r.diagnostics ? r.diagnostics : [];
  return list.map((d: any) => (typeof d === 'string'
    ? { severity: 'info', title: d, detail: '' }
    : { severity: d.severity || 'info', title: d.title || '诊断', detail: d.detail || '' }));
});

const detailSuggestions = computed(() => {
  const r = detail.record;
  if (!r || r.kind !== 'group') return [];
  const rec = (r.summary && r.summary.recommendation) || r.recommendation || {};
  return ([] as any[]).concat(rec.reasons || [], rec.suggestions || []);
});

function diagClass(severity: string): string {
  if (severity === 'critical') return 'bad';
  if (severity === 'warning') return 'warn';
  return 'info';
}

function recValue(summary: any, key: string): string {
  const rec = (summary && summary.recommendation) || {};
  if (key === 'knee') return rec.knee ? String(rec.knee.concurrency) : '未出现';
  const v = rec[key];
  return v == null ? '—' : String(v);
}

const detailSummaryRows = computed(() => {
  const r = detail.record;
  if (!r) return [];
  const s = r.summary || {};
  if (r.kind === 'group') {
    return [
      { label: '子任务数', value: String((s.rows || []).length || (r.children || []).length || 0), sub: '矩阵展开后的档位数量' },
      { label: '总样本量', value: String(r.sample_count || 0), sub: r.sample_sufficient ? '样本量充足' : '样本量不足' },
      { label: '最佳并发', value: recValue(s, 'best_concurrency'), sub: '满足 SLO 且每卡吞吐最高' },
      { label: '最大安全并发', value: recValue(s, 'max_safe_concurrency'), sub: '成功率达标最高档位' },
      { label: '吞吐拐点', value: recValue(s, 'knee'), sub: '增益 <10% 且 TTFT 上升 >20%' },
      { label: '总时长', value: fmtDuration(r.duration_sec || 0), sub: '各子任务累计正式耗时' },
    ];
  }
  return [
    { label: '成功率', value: fmtPct(s.success_rate, 2), sub: `${s.success_count || 0} / ${s.total_count || 0} 成功` },
    { label: 'QPS', value: fmtNum(s.qps, 3), sub: '成功请求 / 正式耗时' },
    { label: 'TTFT P50 / P95 / P99', value: `${fmtMs(s.ttft_p50_ms)} / ${fmtMs(s.ttft_p95_ms)} / ${fmtMs(s.ttft_p99_ms)}`, sub: '仅流式可测' },
    { label: 'TPOT P50 / P95 / P99', value: `${fmtMs(s.tpot_p50_ms)} / ${fmtMs(s.tpot_p95_ms)} / ${fmtMs(s.tpot_p99_ms)}`, sub: '毫秒/输出 Token' },
    { label: 'E2E P95', value: fmtMs(s.e2e_p95_ms), sub: '端到端延迟' },
    { label: '输出吞吐', value: `${fmtNum(s.generation_tps, 2)} tok/s`, sub: `每卡 ${fmtNum(s.per_gpu_gen_tps, 2)} tok/s` },
    { label: '理论 / 实际命中率', value: `${fmtPct(s.theoretical_hit_rate, 2)} / ${fmtPct(s.actual_hit_rate, 2)}`, sub: s.actual_hit_rate_source || '无数据' },
    { label: '样本量', value: String(s.total_count || r.sample_count || 0), sub: r.sample_sufficient ? '样本量充足' : '低于最小样本量，仅供参考' },
  ];
});

const detailGroupRows = computed(() => {
  const r = detail.record;
  if (!r || r.kind !== 'group') return [];
  const s = r.summary || {};
  return s.rows || [];
});

const detailChartOption = computed(() => {
  const ct = chartTheme();
  const r = detail.record;
  const ts = r && r.timeseries ? r.timeseries : [];
  if (!ts.length) return null;
  return {
    tooltip: { trigger: 'axis' },
    legend: { top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: ct.text, fontSize: 12 } },
    grid: { left: 12, right: 20, top: 40, bottom: 8, containLabel: true },
    xAxis: {
      type: 'value', name: '秒', min: 0,
      nameTextStyle: { color: ct.muted, fontSize: 11 },
      axisLine: { lineStyle: { color: ct.axis } },
      axisLabel: { color: ct.muted, fontSize: 11 },
      splitLine: { show: false },
    },
    yAxis: [
      { type: 'value', name: 'ms', nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLabel: { color: ct.muted, fontSize: 11 }, splitLine: { lineStyle: { color: ct.grid } } },
      { type: 'value', name: 'QPS / %', nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLabel: { color: ct.muted, fontSize: 11 }, splitLine: { show: false } },
    ],
    series: [
      { name: 'TTFT P95', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2.2 }, color: ct.c1, data: ts.map((b: any) => [b.t, b.ttft_p95_ms]) },
      { name: 'QPS', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, color: ct.c2, yAxisIndex: 1, data: ts.map((b: any) => [b.t, b.qps]) },
      { name: '实际命中率', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, color: ct.c3, yAxisIndex: 1, data: ts.map((b: any) => [b.t, b.actual_hit_rate]) },
    ],
  };
});

// ---------------- 对比 ----------------
function toggleSelect(id: string, checked?: boolean) {
  const idx = selected.value.indexOf(id);
  if (typeof checked === 'boolean') {
    if (checked && idx < 0) {
      if (selected.value.length >= 4) {
        toast('最多选择 4 个任务进行对比', 'warn');
        return;
      }
      selected.value.push(id);
    }
    if (!checked && idx >= 0) selected.value.splice(idx, 1);
    return;
  }
  if (idx >= 0) {
    selected.value.splice(idx, 1);
    return;
  }
  if (selected.value.length >= 4) {
    toast('最多选择 4 个任务进行对比', 'warn');
    return;
  }
  selected.value.push(id);
}
function clearSelect() {
  selected.value = [];
}

// 与同配置任务对比：匹配到后直接跳转独立对比页，统一由对比页呈现结论与导出
async function compareWithPeer(row: any) {
  if (peerBusy.value) return;
  peerBusy.value = row.id;
  try {
    const res: any = await api.get(`/api/stress/tasks/${encodeURIComponent(row.id)}/similar`);
    const peer = res && res.peer;
    if (!peer || !peer.id) {
      toast((res && res.reason) || '没有找到同配置的已完成任务，可手动勾选对比', 'warn');
      return;
    }
    selected.value = [row.id, peer.id];
    if (res.exact) {
      toast(`已匹配同配置任务：${peer.name}`);
    } else {
      const labels = (res.config_diffs || []).map((k: string) => configLabel(k)).join('、');
      toast(`未找到完全同配置，已选最接近的「${peer.name}」（差异：${labels}）`, 'warn');
    }
    goComparePage();
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    peerBusy.value = '';
  }
}

// ---------------- 报告下载 / 复跑 / 删除 ----------------
function moreOptions(row: any): DropdownOption[] {
  return [
    { label: '导出 HTML', key: 'html' },
    { label: '导出 CSV', key: 'csv' },
    { label: '复跑', key: 'rerun' },
    { type: 'divider', key: 'divider' },
    { label: '删除', key: 'delete', props: { style: 'color: var(--st-bad)' } },
  ];
}

function onMoreAction(row: any, key: string) {
  if (key === 'html' || key === 'csv') download(row.id, key);
  else if (key === 'rerun') askRerun(row.raw);
  else if (key === 'delete') askDelete(row.raw);
}

function onMoreSelect(row: any, key: string | number) {
  onMoreAction(row, String(key));
}

async function download(id: string, format: string) {
  const tokenKey = `${id}:${format}`;
  if (downloading.value) return;
  downloading.value = tokenKey;
  try {
    const name = await api.download(`/api/stress/tasks/${id}/report?format=${format}`, {
      fallbackName: format === 'html' ? 'stress-report.html' : 'stress-report.csv',
    });
    toast('已开始下载 ' + name);
  } catch (e) {
    toast(errorText(e), 'error', 5000);
  } finally {
    downloading.value = '';
  }
}
function isDownloading(id: string, format: string): boolean {
  return downloading.value === `${id}:${format}`;
}

function askRerun(record: any) {
  rerunState.open = true;
  rerunState.record = record;
}
async function confirmRerun() {
  if (!rerunState.record || rerunState.loading) return;
  rerunState.loading = true;
  try {
    await api.post(`/api/stress/tasks/${rerunState.record.id}/rerun`, {});
    toast('已按原配置重新启动，可到「执行压测」页查看实时进度');
    rerunState.open = false;
    await loadList();
  } catch (e) {
    toast(errorText(e), 'error', 5000);
  } finally {
    rerunState.loading = false;
  }
}

function askDelete(record: any) {
  delState.open = true;
  delState.record = record;
}
async function confirmDelete() {
  if (!delState.record || delState.loading) return;
  delState.loading = true;
  try {
    await api.del('/api/stress/tasks/' + delState.record.id);
    toast('压测任务已删除');
    const idx = selected.value.indexOf(delState.record.id);
    if (idx >= 0) selected.value.splice(idx, 1);
    if (detail.open && detail.record && detail.record.id === delState.record.id) closeDetail();
    delState.open = false;
    await loadList();
  } catch (e) {
    toast(errorText(e), 'error', 5000);
  } finally {
    delState.loading = false;
  }
}

function fallbackCopy(value: string) {
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('已复制到剪贴板');
  } catch (e) {
    toast('复制失败，请手动选择文本', 'warn');
  }
}
function copyText(value: any) {
  const text = String(value == null ? '' : value);
  if (!text) { toast('暂无可复制内容', 'warn'); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast('已复制到剪贴板')).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

function goComparePage() {
  const ids = selected.value.filter(Boolean);
  window.location.hash = ids.length >= 2 ? `#/stress-analysis?ids=${ids.map(encodeURIComponent).join(',')}` : '#/stress-analysis';
}

const goStress = () => { window.location.hash = '#/stress-run'; };
const goStressRecords = () => { window.location.hash = '#/stress-records'; };
const goStressStrategies = () => { window.location.hash = '#/stress-strategies'; };
const goStressSettings = () => { window.location.hash = '#/stress-settings'; };

async function loadOverview() {
  overviewLoading.value = true;
  overviewError.value = '';
  try {
    const res: any = await api.get('/api/stress/tasks?limit=200');
    overviewItems.value = res.items || [];
    overviewTotal.value = res.total ?? overviewItems.value.length;
  } catch (e) {
    overviewError.value = errorText(e);
    overviewItems.value = [];
    overviewTotal.value = 0;
  } finally {
    overviewLoading.value = false;
  }
}

const overviewKpis = computed(() => {
  const list = overviewItems.value;
  const okCount = list.filter((x) => x.status === 'success').length;
  const failCount = list.filter((x) => ['failed', 'circuit_open', 'interrupted', 'cancelled'].includes(x.status)).length;
  const liveCount = list.filter((x) => ['running', 'queued'].includes(x.status)).length;
  let best: number | null = null;
  list.forEach((x) => {
    const s = x.summary || {};
    const rec = s.recommendation || x.recommendation || {};
    const raw = rec.best_concurrency;
    if (raw !== null && raw !== undefined && Number.isFinite(Number(raw))) {
      const v = Number(raw);
      if (best === null || v > best) best = v;
    }
  });
  return [
    { label: '压测任务总数', value: overviewTotal.value, unit: '个', sub: list.length < overviewTotal.value ? `统计最近 ${list.length} 条` : '全部任务', tone: '' },
    { label: '成功任务', value: okCount, unit: '个', sub: '状态为成功', tone: okCount > 0 ? 'ok' : '' },
    { label: '失败 / 熔断', value: failCount, unit: '个', sub: '失败、熔断、中断或取消', tone: failCount > 0 ? 'warn' : '' },
    { label: '运行中 / 排队', value: liveCount, unit: '个', sub: '当前进行中的任务', tone: liveCount > 0 ? 'ok' : '' },
    { label: '最佳推荐并发', value: best, unit: best === null ? '' : '并发', sub: '最近任务中满足 SLO 的最佳档位', tone: '' },
  ];
});
const overviewRows = computed(() => overviewItems.value.slice(0, 6).map((it: any) => {
  const s = it.summary || {};
  return {
    id: it.id,
    name: it.name || '（未命名）',
    kind: it.kind,
    kindLabel: it.kind === 'group' ? '任务组' : '单任务',
    target_name: it.target_name || '',
    model_name: it.model_name || '',
    status: it.status,
    concurrency: it.concurrency,
    success_rate: s.success_rate,
    qps: s.qps,
    per_gpu_gen_tps: s.per_gpu_gen_tps,
    created_at: it.created_at,
  };
}));
function openRecordFromOverview(id: string) {
  window.location.hash = `#/stress-records?open=${encodeURIComponent(id)}`;
}
const REPORT_MORE_OPTIONS = [
  { label: '刷新', key: 'refresh' },
  { label: '压测设置', key: 'settings' },
];
function onReportMore(key: string) {
  if (key === 'refresh') applyFilters();
  else if (key === 'settings') goStressSettings();
}

onMounted(async () => {
  if (isOverview.value) {
    await loadOverview();
    hashReady = true;
    return;
  }
  const q = props.query || {};
  // 兼容旧深链：对比统一在独立分析页呈现
  if (q.compare) {
    const ids = String(q.compare).split(',').filter((x) => x.length);
    if (ids.length >= 2 && ids.length <= 4) {
      window.location.hash = '#/stress-analysis?ids=' + ids.map(encodeURIComponent).join(',');
      return;
    }
  }
  if (q.target_id) filters.target_id = String(q.target_id);
  if (q.status) filters.status = String(q.status);
  if (q.kind) filters.kind = String(q.kind);
  if (q.keyword) filters.keyword = String(q.keyword);
  // 页码按 1 开始写进地址栏，界面内部从 0 开始计数
  const qPage = Number(q.page);
  if (Number.isFinite(qPage) && qPage > 1) page.value = Math.floor(qPage) - 1;
  await Promise.all([loadTargets(), loadList()]);
  hashReady = true;
  if (q.open) openDetail(String(q.open));
});

// ---------------- v2：报告封面化与对比差异说明 ----------------
const detailConclusion = computed(() => {
  const r = detail.record;
  if (!r) return '';
  const s = r.summary || {};
  if (r.kind === 'group') {
    const rec = (s.recommendation || r.recommendation || {});
    const parts: string[] = [];
    if (rec.best_concurrency != null) parts.push(`建议生产并发取 ${rec.best_concurrency}`);
    if (rec.max_safe_concurrency != null) parts.push(`安全上限 ${rec.max_safe_concurrency}`);
    if (rec.knee && rec.knee.concurrency != null) parts.push(`超过 ${rec.knee.concurrency} 并发后扩容收益下降`);
    return parts.length ? parts.join('，') + '。' : '未能给出推荐并发：请检查各档位样本量与失败原因。';
  }
  if (s.success_rate == null) return '该任务没有可用于统计的样本。';
  if (s.success_rate >= 99) return `本轮 ${s.total_count || 0} 条请求全部达标，成功率 ${fmtPct(s.success_rate, 2)}。`;
  return `本轮成功率 ${fmtPct(s.success_rate, 2)}，存在 ${(s.total_count || 0) - (s.success_count || 0)} 条失败请求。`;
});

const detailKpis = computed(() => {
  const r = detail.record;
  if (!r) return [];
  const s = r.summary || {};
  const sampleSub = r.sample_sufficient === false ? '样本量不足，结论仅供参考' : '样本量充足';
  if (r.kind === 'group') {
    const rec = (s.recommendation || r.recommendation || {});
    const per = rec.per_gpu || {};
    return [
      { label: '最佳并发', value: rec.best_concurrency == null ? null : String(rec.best_concurrency), unit: '并发', tip: '满足 SLO 且每卡吞吐最高的档位。', sub: '满足 SLO 且每卡吞吐最高', tone: 'ok' },
      { label: '最大安全并发', value: rec.max_safe_concurrency == null ? null : String(rec.max_safe_concurrency), unit: '并发', tip: '成功率仍达标的最高并发档位。', sub: '成功率达标最高档位', tone: '' },
      { label: '吞吐拐点', value: rec.knee && rec.knee.concurrency != null ? String(rec.knee.concurrency) : null, unit: '并发', tip: '吞吐增益 <10% 且 TTFT 上升 >20% 的档位。', sub: rec.knee ? '增益 <10% 且 TTFT 上升 >20%' : '未出现明显拐点', tone: '' },
      { label: '每卡推荐并发', value: per.best_concurrency_per_gpu == null ? null : fmtNum(per.best_concurrency_per_gpu, 2), unit: '并发/卡', tip: '最佳并发 ÷ 目标 GPU 卡数快照。', sub: `${per.gpu_count || r.gpu_count || 1} 卡归一`, tone: '' },
      { label: '总样本量', value: r.sample_count == null ? null : String(r.sample_count), unit: '条', tip: '各档位样本量之和；单档不足时不参与推荐。', sub: sampleSub, tone: r.sample_sufficient === false ? 'warn' : '' },
    ];
  }
  const sr = s.success_rate == null ? null : Number(s.success_rate);
  return [
    { label: '成功率', value: sr, unit: '%', tip: '成功请求数 / 本轮总请求数。', sub: `${s.success_count || 0} / ${s.total_count || 0} 成功`, tone: sr === null ? '' : (sr >= 99 ? 'ok' : (sr >= 90 ? 'warn' : 'bad')) },
    { label: 'QPS', value: s.qps == null ? null : Number(s.qps), unit: '请求/秒', tip: '成功请求数 / 正式耗时（秒）。', sub: '成功请求 / 正式耗时', tone: '' },
    { label: 'TTFT P95', value: s.ttft_p95_ms == null ? null : Number(s.ttft_p95_ms), unit: 'ms', tip: '首 Token 延迟 P95；仅流式可测。', sub: s.ttft_p95_ms == null ? '未提供（非流式或无成功样本）' : `P50 ${fmtMs(s.ttft_p50_ms)} · P99 ${fmtMs(s.ttft_p99_ms)}`, tone: '' },
    { label: '输出吞吐', value: s.generation_tps == null ? null : Number(s.generation_tps), unit: 'tok/s', tip: '输出 Token 总数 / 正式耗时。', sub: s.generation_tps == null ? '未提供（无输出 Token 样本）' : `每卡 ${fmtNum(s.per_gpu_gen_tps, 2)} tok/s`, tone: '' },
    { label: '实际命中率', value: s.actual_hit_rate == null ? null : Number(s.actual_hit_rate), unit: '%', tip: '主口径为响应 usage.cached_tokens；不可用时降级为 Prometheus 口径并标注。', sub: s.actual_hit_rate == null ? '未提供（目标未返回 cached_tokens）' : `理论 ${fmtPct(s.theoretical_hit_rate, 2)} · 来源 ${s.actual_hit_rate_source || '未提供'}`, tone: '' },
    { label: '样本量', value: s.total_count == null ? null : String(s.total_count), unit: '条', tip: '样本量不足时结论仅供参考。', sub: sampleSub, tone: r.sample_sufficient === false ? 'warn' : '' },
  ];
});
</script>

<template>
  <div class="fade-in reports-page">
    <PageHead :title="pageTitle" :desc="pageDesc">
      <template #actions>
        <template v-if="isOverview">
          <n-button @click="loadOverview" :disabled="overviewLoading">刷新</n-button>
          <n-button @click="goStressStrategies">压测策略</n-button>
          <n-button type="primary" @click="goStress">发起压测</n-button>
        </template>
        <template v-else>
          <n-button @click="exportTasks">导出 CSV</n-button>
          <n-button type="primary" :disabled="selected.length < 2" @click="goComparePage">对比分析（{{ selected.length }}）</n-button>
          <MoreActions :options="REPORT_MORE_OPTIONS" @select="onReportMore" />
        </template>
      </template>
    </PageHead>

    <template v-if="isOverview">
      <div class="kpi-grid mb8">
        <Kpi v-for="k in overviewKpis" :key="k.label" v-bind="k" />
      </div>
      <div class="small muted mb16">口径：统计最近 {{ overviewItems.length }} 条压测任务（共 {{ overviewTotal }} 条）；「—」表示暂无样本，不冒充 0。</div>

      <Callout v-if="overviewError" tone="bad" title="压测概览加载失败" class="mb12">
        原因：{{ overviewError }}。建议：确认平台进程仍在运行后重试。
        <div style="margin-top:8px"><n-button size="small" @click="loadOverview">重试</n-button></div>
      </Callout>
      <div v-if="overviewLoading" class="card card-pad"><LoadingBlock :rows="4" /></div>
      <div v-else class="card card-pad">
        <SectionHead title="最近压测任务" desc="最近 6 条任务摘要；点击任意行查看完整记录与报告">
          <template #actions>
            <n-button size="small" @click="goStressRecords">查看全部记录 →</n-button>
          </template>
        </SectionHead>
        <EmptyState v-if="!overviewRows.length" title="暂无压测任务" desc="到「执行压测」页选择模型目标与压测策略后发起一次压测，结果会自动出现在这里。">
          <n-button type="primary" @click="goStress">去执行压测</n-button>
        </EmptyState>
        <div v-else class="table-wrap">
          <table class="table dense">
            <thead>
              <tr><th>名称 / 模型与目标</th><th>类型</th><th>状态</th><th class="num">并发</th><th class="num">成功率</th><th class="num">QPS</th><th class="num">每卡吞吐</th><th>创建时间</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in overviewRows" :key="row.id" class="table-click" tabindex="0" @click="openRecordFromOverview(row.id)" @keydown.enter.self.prevent="openRecordFromOverview(row.id)" @keydown.space.self.prevent="openRecordFromOverview(row.id)">
                <td>
                  <div class="cell-strong truncate" :title="row.name">{{ row.name }}</div>
                  <div class="small muted mono truncate" :title="row.model_name + (row.target_name ? ' · ' + row.target_name : '')">{{ row.model_name }}<template v-if="row.target_name"> · {{ row.target_name }}</template></div>
                </td>
                <td><span class="badge" :class="row.kind === 'group' ? 'badge-purple' : 'badge-info'">{{ row.kindLabel }}</span></td>
                <td><StBadge :status="badgeStatus(row.status)" :label="statusLabel(row.status)" /></td>
                <td class="num">{{ row.concurrency == null ? '—' : row.concurrency }}</td>
                <td class="num">{{ fmtPct(row.success_rate, 1) }}</td>
                <td class="num">{{ fmtNum(row.qps, 2) }}</td>
                <td class="num">{{ fmtNum(row.per_gpu_gen_tps, 1) }}</td>
                <td class="nowrap mono small">{{ fmtTime(row.created_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <template v-else>
    <FilterBar>
      <span class="filter-label">筛选</span>
      <n-input class="filter-grow" v-model:value="filters.keyword" placeholder="检索名称 / 目标 / 模型" clearable />
      <n-select style="width:190px" v-model:value="filters.target_id" :options="targetOptions" aria-label="按模型目标筛选报告" />
      <n-select style="width:118px" v-model:value="filters.kind" :options="kindOptions" aria-label="按任务类型筛选报告" />
      <n-select style="width:128px" v-model:value="filters.status" :options="statusOptions" aria-label="按任务状态筛选报告" />
    </FilterBar>

    <div class="card card-pad">
      <SectionHead title="压测记录"
        :desc="'共 ' + total + ' 条 · 第 ' + (page + 1) + ' / ' + totalPages + ' 页' + (filters.keyword ? ' · 名称检索「' + filters.keyword + '」' : '')">
        <template #actions>
          <StBadge v-if="selected.length" status="unknown" :label="'已选 ' + selected.length + ' / 4'" />
          <n-button size="small" quaternary v-if="selected.length" @click="clearSelect">清空选择</n-button>
        </template>
      </SectionHead>

      <Callout v-if="error" tone="bad" title="记录加载失败" class="mb12">
        原因：{{ error }}。建议：确认平台进程仍在运行后重试；若筛选条件过严，可先清空筛选。
        <div style="margin-top:8px"><n-button size="small" @click="loadList">重试</n-button></div>
      </Callout>
      <div v-if="loading"><LoadingBlock :rows="4" /></div>
      <EmptyState v-else-if="!rows.length" title="暂无压测记录" desc="到「执行压测」页选择目标与压测策略发起压测，结束后会自动出现在这里。">
        <n-button type="primary" @click="goStress">去执行压测</n-button>
      </EmptyState>
      <template v-else>
        <div class="table-wrap">
          <table class="table dense reports-table">
            <thead>
              <tr>
                <th style="width:34px"></th><th>名称 / 模型与目标</th><th>类型</th><th>状态</th><th class="num">并发</th>
                <th class="num">成功率</th><th class="num">QPS</th><th class="num">每卡吞吐</th><th class="num">样本</th><th>创建时间 / 时段</th><th class="actions-col"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.id" class="table-click" tabindex="0" @click="openDetail(row.id)" @keydown.enter.self.prevent="openDetail(row.id)" @keydown.space.self.prevent="openDetail(row.id)">
                <td @click.stop>
                  <n-checkbox :checked="selected.indexOf(row.id) >= 0" :disabled="!row.selectable" @update:checked="(v: boolean) => toggleSelect(row.id, v)" :aria-label="'选择报告 ' + (row.name || row.id)" />
                </td>
                <td>
                  <div class="cell-strong truncate" :title="row.name">{{ row.name }}</div>
                  <div class="small muted mono truncate" :title="row.model_name + (row.target_name ? ' · ' + row.target_name : '')">{{ row.model_name }}<template v-if="row.target_name"> · {{ row.target_name }}</template></div>
                </td>
                <td><span class="badge" :class="row.kind === 'group' ? 'badge-purple' : 'badge-info'">{{ row.kindLabel }}</span></td>
                <td><StBadge :status="badgeStatus(row.status)" :label="statusLabel(row.status)" /></td>
                <td class="num">{{ row.concurrency == null ? '—' : row.concurrency }}</td>
                <td class="num">{{ fmtPct(row.success_rate, 1) }}</td>
                <td class="num">{{ fmtNum(row.qps, 2) }}</td>
                <td class="num">{{ fmtNum(row.per_gpu_gen_tps, 1) }}</td>
                <td class="num">
                  <span :class="row.sample_sufficient ? '' : 'muted'">{{ row.sample_count || 0 }}</span>
                  <span v-if="!row.sample_sufficient" class="badge badge-warning" style="margin-left:4px">不足</span>
                </td>
                <td class="nowrap">
                  <div class="mono small" style="white-space:nowrap">{{ fmtTime(row.created_at) }}</div>
                  <span class="badge" :class="slotBadgeClass(row.time_slot)" style="margin-top:2px">{{ row.time_slot || '—' }}</span>
                </td>
                <td class="actions-col" @click.stop>
                  <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:nowrap">
                    <n-button size="small" quaternary @click="openDetail(row.id)">详情</n-button>
                    <n-button size="small" quaternary :disabled="!!peerBusy || !row.selectable" :loading="peerBusy === row.id" @click="compareWithPeer(row)">同配置对比</n-button>
                    <n-dropdown trigger="click" placement="bottom-end" :options="moreOptions(row)" @select="(key: string | number) => onMoreSelect(row, key)">
                      <n-button size="small" quaternary>更多</n-button>
                    </n-dropdown>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="flex between mt12">
          <span class="small muted">每页 {{ pageSize }} 条 · 成功/失败等状态均可勾选对比（运行中除外）</span>
          <div class="flex">
            <n-button size="small" @click="prevPage" :disabled="page === 0">上一页</n-button>
            <span class="small muted" style="padding:0 8px">{{ page + 1 }} / {{ totalPages }}</span>
            <n-button size="small" @click="nextPage" :disabled="(page + 1) * pageSize >= total">下一页</n-button>
          </div>
        </div>
      </template>
    </div>
    </template>

    <Drawer v-if="detail.open" title="压测报告" size="wide"
      :subtitle="detail.record ? (detail.record.name + ' · ' + (detail.record.target_name || '') + ' · ' + fmtTime(detail.record.finished_at || detail.record.created_at) + '（本地时间）') : '加载中…'"
      @close="closeDetail">
      <div v-if="detail.loading"><LoadingBlock :rows="5" /></div>
      <Callout v-else-if="detail.error" tone="bad" title="任务详情加载失败">
        原因：{{ detail.error }}。建议：确认平台进程仍在运行后重试；若任务已被删除，请关闭后刷新列表。
        <div style="margin-top:8px"><n-button size="small" @click="retryDetail">重试</n-button></div>
      </Callout>
      <div v-else-if="detail.record" class="flex-col" style="gap:16px">
        <div class="flex flex-wrap" style="gap:6px">
          <StBadge :status="badgeStatus(detail.record.status)" :label="statusLabel(detail.record.status)" />
          <StBadge status="unknown" :label="detail.record.kind === 'group' ? '任务组' : '单任务'" />
          <StBadge status="unknown" :label="detail.record.time_slot || '未知时段'" />
          <StBadge status="unknown" :label="(detail.record.gpu_count || 1) + ' 卡'" />
          <StBadge :status="detail.record.sample_sufficient ? 'ok' : 'warn'" :label="detail.record.sample_sufficient ? '样本充足' : '样本不足'" />
          <StBadge v-if="detail.record.degraded" status="warn" label="桶级降级聚合" />
        </div>

        <Callout :tone="detail.record.sample_sufficient === false ? 'warn' : 'info'" title="结论">
          {{ detailConclusion }}
          <div class="small muted" style="margin-top:4px">
            {{ detail.record.target_name }} · {{ detail.record.model_name }} · 并发 {{ detail.record.concurrency == null ? '—' : detail.record.concurrency }} · 时长 {{ fmtDuration(detail.record.duration_sec || 0) }}
          </div>
        </Callout>

        <div class="card card-pad">
          <SectionHead title="关键指标" desc="显示「—」表示目标未提供该指标，不等于 0；样本不足时结论仅供参考" />
          <div class="kpi-grid">
            <Kpi v-for="k in detailKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
          </div>
        </div>

        <div class="card card-pad" v-if="detailDiagnostics.length || detailSuggestions.length">
          <SectionHead title="依据 · 诊断与建议" />
          <div class="flex-col" style="gap:8px">
            <Callout v-for="(d, i) in detailDiagnostics" :key="i" :tone="diagClass(d.severity)" :title="d.title">
              <div v-if="d.detail" class="small" style="margin-top:3px">{{ d.detail }}</div>
            </Callout>
            <Callout v-for="(s, i) in detailSuggestions" :key="'s' + i" tone="info" title="建议">{{ s }}</Callout>
          </div>
        </div>

        <div class="card card-pad">
          <details class="adv">
            <summary>明细 · 指标汇总表</summary>
            <div class="adv-body">
              <div class="table-wrap">
                <table class="table dense">
                  <thead><tr><th>指标</th><th class="num">数值</th><th>说明</th></tr></thead>
                  <tbody>
                    <tr v-for="row in detailSummaryRows" :key="row.label">
                      <td class="nowrap">{{ row.label }}</td>
                      <td class="num mono">{{ row.value }}</td>
                      <td class="small muted">{{ row.sub }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        </div>

        <div class="card card-pad" v-if="detailChartOption">
          <details class="adv">
            <summary>明细 · 时间序列（TTFT P95 / QPS / 实际命中率）</summary>
            <div class="adv-body"><ChartBox :option="detailChartOption" height="250px" /></div>
          </details>
        </div>
        <Callout v-else-if="detail.record.kind !== 'group'" tone="info" title="无时间序列数据">
          该任务没有时间序列数据（可能未产生成功样本）。
        </Callout>

        <div class="card card-pad" v-if="detailGroupRows.length">
          <SectionHead title="参数矩阵" desc="样本不足的档位不参与推荐" />
          <div class="table-wrap">
            <table class="table dense">
              <thead>
                <tr><th>档位</th><th>状态</th><th class="num">并发</th><th class="num">成功率</th><th class="num">QPS</th><th class="num">每卡吞吐</th><th class="num">TTFT P95</th><th class="num">TPOT P95</th><th class="num">实际命中</th><th class="num">样本</th></tr>
              </thead>
              <tbody>
                <tr v-for="r in detailGroupRows" :key="r.id">
                  <td>
                    <div class="small cell-strong">{{ r.label }}</div>
                    <div class="small muted">输入 {{ r.input_tokens }} · 输出 {{ r.max_tokens }} · 命中 {{ r.hit_rate }}%</div>
                  </td>
                  <td><StBadge :status="badgeStatus(r.status)" :label="statusLabel(r.status)" /></td>
                  <td class="num">{{ r.concurrency == null ? '—' : r.concurrency }}</td>
                  <td class="num">{{ fmtPct(r.success_rate, 1) }}</td>
                  <td class="num">{{ fmtNum(r.qps, 2) }}</td>
                  <td class="num">{{ fmtNum(r.per_gpu_gen_tps, 1) }}</td>
                  <td class="num">{{ fmtMs(r.ttft_p95_ms) }}</td>
                  <td class="num">{{ fmtMs(r.tpot_p95_ms) }}</td>
                  <td class="num">{{ fmtPct(r.actual_hit_rate, 1) }}</td>
                  <td class="num">
                    <span :class="r.sample_sufficient ? '' : 'muted'">{{ r.sample_count == null ? '—' : r.sample_count }}</span>
                    <StBadge v-if="r.sample_sufficient === false" status="warn" label="不足" style="margin-left:4px" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card card-pad">
          <SectionHead title="报告导出" desc="HTML/CSV 生成在数据目录 reports 下；路径可直接复制">
            <template #actions>
              <n-button size="small" @click="refreshReportPath" :disabled="detail.reportBusy" :loading="detail.reportBusy">{{ detail.reportBusy ? '生成中' : '生成 / 刷新路径' }}</n-button>
            </template>
          </SectionHead>
          <div v-if="reportPath" class="small mono" style="word-break:break-all">{{ reportPath }}</div>
          <div v-else class="small muted">尚未生成报告文件，点击右上角按钮生成。</div>
          <div v-if="reportDir" class="small muted mt8" style="word-break:break-all">目录：{{ reportDir }}</div>
          <div class="flex flex-wrap mt12" style="gap:6px">
            <n-button size="small" @click="copyText(reportPath)">复制路径</n-button>
            <n-button size="small" @click="download(detail.record.id, 'html')" :disabled="!!downloading" :loading="isDownloading(detail.record.id, 'html')">下载 HTML</n-button>
            <n-button size="small" @click="download(detail.record.id, 'csv')" :disabled="!!downloading" :loading="isDownloading(detail.record.id, 'csv')">下载 CSV</n-button>
          </div>
        </div>
      </div>
      <template #footer>
        <n-button type="error" v-if="detail.record" @click="askDelete(detail.record)">删除该任务</n-button>
        <n-button v-if="detail.record" @click="askRerun(detail.record)">复跑</n-button>
        <n-button type="primary" @click="detail.open = false">关闭</n-button>
      </template>
    </Drawer>

    <ConfirmDialog v-if="delState.open" title="删除压测任务" danger :loading="delState.loading" confirm-text="确认删除"
      :message="'确定删除该压测任务及其时间序列与报告记录吗？删除后无法恢复。'"
      @cancel="delState.open = false" @confirm="confirmDelete" />

    <ConfirmDialog v-if="rerunState.open" title="复跑任务" :loading="rerunState.loading" confirm-text="确认复跑"
      :message="'将按该任务的原配置立即重新启动压测；若当前已有任务运行，后端会拒绝启动。'"
      @cancel="rerunState.open = false" @confirm="confirmRerun" />
  </div>
</template>

<style scoped>
.reports-table :deep(.actions-col) { min-width: 196px; }
.reports-table :deep(.actions-col .flex) { flex-wrap: nowrap !important; }
.reports-table :deep(.actions-col .n-button) { padding: 0 8px; }
.reports-table :deep(td.nowrap .mono) { white-space: nowrap; }
</style>
