<script setup lang="ts">
// 压测任务页：单任务 / 任务组矩阵，实时曲线与结束后诊断、报告
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { NButton, NInput, NInputNumber, NSelect, NSlider, NSwitch } from 'naive-ui';
import { api, LOCAL_TOKEN } from '../api';
import { toast } from '../store';
import { ConfirmDialog, Modal, ChartBox, MetricHelp, EmptyState, LoadingBlock } from '../components.js';
import { chartTheme } from '../components/chart';
import { StBadge, Kpi, PageHead, SectionHead, Callout } from '../ui.js';
import {
  fmtMs, fmtNum, fmtPct, fmtTime, fmtDuration, fmtTokens, slotBadgeClass, scenarioLabel, errorText, metricHelp,
} from '../utils';

const props = defineProps<{ query?: Record<string, any> }>();

// 错误分类口径（与后端 error_type 一一对应）
const ERROR_LABELS: Record<string, string> = {
  connection: '连接失败',
  timeout: '请求超时',
  parse: '响应解析失败',
  too_large: '响应超过大小上限',
  context_length: '上下文长度超限',
  http_401: '鉴权失败（401）',
  http_403: '无权限（403）',
  http_404: '接口或模型不存在（404）',
  http_429: '限流（429）',
  http_4xx: '请求错误（4xx）',
  http_5xx: '服务端错误（5xx）',
  http_error: 'HTTP 错误',
  unknown: '未知错误',
};

const FAIL_STRATEGY_OPTIONS = [
  { value: 'continue', label: '失败继续' },
  { value: 'stop', label: '失败即停' },
];
const IMAGE_MODE_OPTIONS = [
  { value: 'cycle', label: '轮询' },
  { value: 'random', label: '随机' },
];
const DATASET_MODE_OPTIONS = [
  { value: 'cycle', label: '轮询取行' },
  { value: 'random', label: '随机取行' },
];

function errorTypeLabel(key: any): string {
  return ERROR_LABELS[key] || key || '未知错误';
}

// 缺失值统一口径：显示 — 并标注「未提供」
function numOrNull(v: any, digits?: number): number | null {
  if (v === null || v === undefined || v === '' || isNaN(Number(v))) return null;
  return digits === undefined ? Number(v) : Number(Number(v).toFixed(digits));
}

const loading = ref(true);
const targets = ref<any[]>([]);
const settings = ref<any>({});
const images = ref<any[]>([]);
const templates = ref<any[]>([]);
const timeInfo = ref<any>(null);

const mode = ref('single'); // single | group
const phase = ref('idle'); // idle | running | finished
const formError = ref('');

const form = reactive<any>({
  target_id: '',
  name: '',
  limit_mode: 'duration', // duration | requests
  concurrency: 8,
  duration_sec: 30,
  total_requests: 200,
  qps_limit: 0,
  ramp_up_sec: 0,
  stream: true,
  input_tokens: 512,
  max_tokens: 64,
  temperature: 0,
  cache_scenario: 'cold',
  hit_rate: 0,
  block_size: 16,
  warmup_count: 0,
  ignore_eos: true,
  timeout_sec: 0,
  image_ids: [] as string[],
  image_mode: 'cycle',
  dataset_text: '',
  dataset_mode: 'cycle',
  breaker_enabled: true,
  breaker_window: 5,
  breaker_success: 90,
  breaker_error: 20,
  breaker_conn: 5,
});

const matrix = reactive<any>({
  concurrency_text: '1,4,8',
  input_text: '512',
  output_text: '64',
  hit_text: '0',
  duration_sec: 30,
  repeats: 1,
  cooldown_sec: 2,
  fail_strategy: 'continue',
});

const preview = reactive<any>({ loading: false, error: '', count: 0, estimate: null, specs: [], removed: [] });
const live = ref<any>(null);
const groupLive = ref<any>(null);
const detail = ref<any>(null);
const currentId = ref('');
const currentKind = ref('single');
const wsReady = ref(false);
const detailLoading = ref(false);
const detailError = ref('');
const loadError = ref('');
const confirmState = reactive<any>({ open: false, kind: '', title: '', message: '', loading: false, danger: false });
const strategyModal = reactive<any>({ open: false, id: '', name: '', description: '', kind: 'single', saving: false });
const strategyDraft = reactive<any>({ single: {}, group: {} });
const strategyError = ref('');
const delStrategy = reactive<any>({ open: false, template: null, loading: false });

const targetOptions = computed(() => targets.value.map((t: any) => ({ value: t.id, label: `${t.name} · ${t.model}` })));
const selectedTarget = computed<any>(() => targets.value.find((t: any) => t.id === form.target_id) || null);
const maxModelLen = computed<any>(() => (selectedTarget.value && selectedTarget.value.max_model_len) || null);
const inputMaxAllowed = computed<any>(() => (maxModelLen.value ? Math.max(0, maxModelLen.value - Number(form.max_tokens || 0)) : null));
const contextExceeded = computed(() => inputMaxAllowed.value !== null && Number(form.input_tokens) + Number(form.max_tokens) > maxModelLen.value);
const maxConcurrency = computed(() => Number(settings.value.max_stress_concurrency || 200));
const visibleSpecs = computed<any[]>(() => preview.specs.filter((s: any) => preview.removed.indexOf(s.label) < 0));
const datasetCount = computed(() => parseLines(form.dataset_text).length);

// 运行时对象：单任务直接取 live，任务组取当前子任务
const activeLive = computed<any>(() => {
  if (currentKind.value !== 'group') return live.value;
  const g = groupLive.value;
  if (!g || !g.children) return null;
  return g.children.find((c: any) => c.id === g.current_child_id) || g.children.find((c: any) => c.status === 'running') || null;
});
const buckets = computed<any[]>(() => {
  if (phase.value === 'finished' && detail.value && detail.value.timeseries) {
    return detail.value.timeseries.slice(-300);
  }
  const item = activeLive.value;
  const list = item && item.buckets ? item.buckets : [];
  return list.slice(-180);
});
// 运行中的标题与进度信息
const activeMeta = computed(() => {
  if (currentKind.value === 'group') {
    const g = groupLive.value || {};
    return {
      name: '任务组 · 共 ' + (g.total || 0) + ' 个子任务',
      target: g.target_name || '',
      finished: g.finished || 0,
      total: g.total || 0,
      progress: g.progress_pct,
      currentLabel: groupCurrentLabel.value,
    };
  }
  const l = live.value || {};
  return {
    name: l.name || '压测任务',
    target: l.target_name || '',
    finished: 0,
    total: 0,
    progress: l.progress_pct,
    currentLabel: '',
  };
});
const groupChildren = computed<any[]>(() => {
  if (currentKind.value !== 'group' || !groupLive.value || !groupLive.value.children) return [];
  return groupLive.value.children;
});
const groupCurrentLabel = computed(() => {
  const g = groupLive.value;
  if (!g || !g.children) return '';
  const cur = g.children.find((c: any) => c.id === g.current_child_id);
  if (!cur) return '';
  return cur.name || `并发 ${cur.concurrency}`;
});
const circuitInfo = computed<any>(() => {
  const item = activeLive.value;
  if (!item || !item.circuit_breaker || !item.circuit_breaker.triggered) return null;
  return item.circuit_breaker;
});
const sampleEnough = computed(() => {
  const item = activeLive.value;
  if (!item) return true;
  if (!Number(item.attempts || 0)) return true;
  return item.sample_sufficient !== false;
});
const minSample = computed(() => Number(settings.value.stress_min_sample || 30));

async function loadAll() {
  loading.value = true;
  loadError.value = '';
  try {
    const [tRes, sRes, iRes, tplRes, timeRes]: any[] = await Promise.all([
      api.get('/api/targets'),
      api.get('/api/settings'),
      api.get('/api/images'),
      api.get('/api/templates'),
      api.get('/api/system/time'),
    ]);
    targets.value = tRes.items || [];
    settings.value = sRes || {};
    images.value = iRes.items || [];
    templates.value = tplRes.items || [];
    timeInfo.value = timeRes;
    form.block_size = Number(settings.value.default_block_size || 16);
    form.max_tokens = Number(settings.value.default_dial_max_tokens || 64);
    form.concurrency = Math.min(8, maxConcurrency.value);
    form.duration_sec = Number(settings.value.stress_default_duration_sec || 30);
    matrix.duration_sec = form.duration_sec;
    form.warmup_count = Number(settings.value.default_warmup_requests ?? 0);
    form.ignore_eos = settings.value.default_ignore_eos !== false;
    if (props.query && props.query.target && targets.value.some((t: any) => t.id === props.query?.target)) {
      form.target_id = props.query.target;
    } else if (!form.target_id && targets.value.length) {
      form.target_id = targets.value[0].id;
    }
    await restoreRunning();
    if (mode.value === 'group') runPreview();
  } catch (e) {
    loadError.value = errorText(e);
    toast(errorText(e), 'error');
  } finally {
    loading.value = false;
  }
}

async function refreshImages() {
  try {
    const res: any = await api.get('/api/images');
    images.value = res.items || [];
  } catch (e) { /* 图片轮询失败静默 */ }
}

// ---------------- 表单校验与请求体 ----------------
function parseLines(text: any): string[] {
  return String(text || '').split(/\r?\n/).map((x) => x.trim()).filter((x) => x.length > 0);
}

function parseNumList(text: any): number[] {
  return String(text || '')
    .split(/[,，\s]+/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0)
    .map((x) => Number(x))
    .filter((x) => !isNaN(x));
}

function validateSingle(): string {
  if (!form.target_id) return '请先选择目标（若列表为空，请到「模型目标」页新增）';
  if (Number(form.concurrency) < 1 || Number(form.concurrency) > maxConcurrency.value) return `并发应在 1–${maxConcurrency.value} 之间`;
  if (form.limit_mode === 'duration' && Number(form.duration_sec) < 1) return '时长至少 1 秒';
  if (form.limit_mode === 'requests' && Number(form.total_requests) < 1) return '请求数上限至少 1';
  if (Number(form.input_tokens) < 1) return '输入长度必须为正整数';
  if (Number(form.max_tokens) < 1) return 'max_tokens 必须为正整数';
  if (contextExceeded.value) return `输入长度 + max_tokens 超过最大上下文 ${maxModelLen.value}`;
  if (form.cache_scenario !== 'cold' && Number(form.input_tokens) < Number(form.block_size)) return `命中率场景要求输入长度不小于 block 大小 ${form.block_size}`;
  if (Number(form.image_ids.length) > Number(settings.value.max_images_per_request || 4)) return `单请求最多 ${settings.value.max_images_per_request || 4} 张图片`;
  return '';
}

function validateGroup(): string {
  if (!form.target_id) return '请先选择目标';
  const c = parseNumList(matrix.concurrency_text);
  if (!c.length) return '并发档位至少填写一个数值';
  if (c.some((v) => v < 1 || v > maxConcurrency.value)) return `并发档位应在 1–${maxConcurrency.value} 之间`;
  if (!parseNumList(matrix.input_text).length) return '输入长度档位至少填写一个数值';
  if (!parseNumList(matrix.output_text).length) return '输出长度档位至少填写一个数值';
  if (Number(matrix.duration_sec) < 1) return '单档时长至少 1 秒';
  if (Number(matrix.repeats) < 1 || Number(matrix.repeats) > 3) return '重复次数应在 1–3 之间';
  return '';
}

function circuitPayload() {
  return {
    enabled: !!form.breaker_enabled,
    window_sec: numOrNull(form.breaker_window) ?? 5,
    success_rate_threshold: numOrNull(form.breaker_success) ?? 90,
    // 错误占比阈值允许填 0，不能用 || 吞掉
    error_ratio_threshold: numOrNull(form.breaker_error) ?? 20,
    consecutive_connection_failures: numOrNull(form.breaker_conn) ?? 5,
  };
}

function singlePayload() {
  const useDuration = form.limit_mode === 'duration';
  const payload: Record<string, any> = {
    target_id: form.target_id,
    concurrency: Number(form.concurrency),
    duration_sec: useDuration ? Number(form.duration_sec) : 86400,
    total_requests: useDuration ? 0 : Number(form.total_requests),
    qps_limit: Number(form.qps_limit) || 0,
    ramp_up_sec: Number(form.ramp_up_sec) || 0,
    stream: !!form.stream,
    input_tokens: Number(form.input_tokens),
    max_tokens: Number(form.max_tokens),
    temperature: Number(form.temperature) || 0,
    cache_scenario: form.cache_scenario,
    block_size: Number(form.block_size) || 16,
    warmup_count: Number(form.warmup_count),
    ignore_eos: !!form.ignore_eos,
    timeout_sec: Number(form.timeout_sec) || 0,
    image_ids: form.image_ids.slice(),
    image_mode: form.image_mode,
    dataset: parseLines(form.dataset_text),
    dataset_mode: form.dataset_mode,
    circuit_breaker: circuitPayload(),
  };
  if (form.cache_scenario === 'target') payload.hit_rate = Number(form.hit_rate);
  if (form.name) payload.name = form.name;
  return payload;
}

function groupPayload() {
  const payload: Record<string, any> = {
    target_id: form.target_id,
    matrix: {
      concurrency: parseNumList(matrix.concurrency_text),
      input_tokens: parseNumList(matrix.input_text),
      max_tokens: parseNumList(matrix.output_text),
      hit_rates: parseNumList(matrix.hit_text),
      duration_sec: Number(matrix.duration_sec),
      repeats: Number(matrix.repeats),
    },
    cooldown_sec: Number(matrix.cooldown_sec) || 0,
    fail_strategy: matrix.fail_strategy,
    stream: !!form.stream,
    temperature: Number(form.temperature) || 0,
    input_tokens: 512,
    max_tokens: 32,
    cache_scenario: 'cold',
    block_size: Number(form.block_size) || 16,
    warmup_count: Number(form.warmup_count),
    ignore_eos: !!form.ignore_eos,
    qps_limit: Number(form.qps_limit) || 0,
    ramp_up_sec: Number(form.ramp_up_sec) || 0,
    timeout_sec: Number(form.timeout_sec) || 0,
    image_ids: form.image_ids.slice(),
    image_mode: form.image_mode,
    dataset: parseLines(form.dataset_text),
    dataset_mode: form.dataset_mode,
    circuit_breaker: circuitPayload(),
  };
  if (form.name) payload.name = form.name;
  return payload;
}

// ---------------- 任务组预览 ----------------
let previewTimer: any = null;
function runPreview() {
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(doPreview, 320);
}
async function doPreview() {
  if (mode.value !== 'group' || !form.target_id) return;
  preview.loading = true;
  preview.error = '';
  try {
    const res: any = await api.post('/api/stress/groups/preview', groupPayload());
    preview.specs = res.specs || [];
    preview.count = res.count || 0;
    preview.estimate = res.estimate || null;
    preview.removed = preview.removed.filter((label: string) => preview.specs.some((s: any) => s.label === label));
  } catch (e) {
    preview.error = errorText(e);
    preview.specs = [];
    preview.count = 0;
    preview.estimate = null;
  } finally {
    preview.loading = false;
  }
}
function removeSpec(spec: any) {
  if (preview.removed.indexOf(spec.label) < 0) preview.removed.push(spec.label);
}
function restoreSpecs() {
  preview.removed = [];
}

// ---------------- 启动与确认 ----------------
function estimateSingleRequests(): number {
  if (form.limit_mode === 'requests') return Number(form.total_requests) || 0;
  const dur = Number(form.duration_sec) || 0;
  const parallel = dur / 2 * Number(form.concurrency); // 按 2 秒/请求假设
  const capped = Number(form.qps_limit) > 0 ? dur * Number(form.qps_limit) : parallel;
  return Math.round(Math.min(parallel, capped));
}

function askStart() {
  const err = mode.value === 'group' ? validateGroup() : validateSingle();
  formError.value = err;
  if (err) { toast(err, 'warn'); return; }
  const targetName = selectedTarget.value ? selectedTarget.value.name : '';
  confirmState.danger = false;
  if (mode.value === 'group') {
    const est = preview.estimate || {};
    confirmState.kind = 'start-group';
    confirmState.title = '确认启动任务组';
    confirmState.message = `目标：${targetName}
子任务：共 ${preview.count} 个（预览中已隐藏 ${preview.removed.length} 个档位，执行仍按完整矩阵）
单档时长：${matrix.duration_sec} 秒 · 冷却 ${matrix.cooldown_sec} 秒 · 重复 ${matrix.repeats} 次
预计总时长：${fmtDuration(est.duration_sec || 0)} · 预计总请求：${est.requests || '—'}
失败策略：${matrix.fail_strategy === 'stop' ? '失败即停' : '失败继续'}`;
  } else {
    confirmState.kind = 'start-single';
    confirmState.title = '确认启动压测';
    const size = form.limit_mode === 'duration' ? `${form.duration_sec} 秒` : `${form.total_requests} 请求`;
    confirmState.message = `目标：${targetName}
并发：${form.concurrency} · QPS 上限：${Number(form.qps_limit) > 0 ? form.qps_limit : '不限'} · 规模：${size}
输入 ${form.input_tokens} tokens / 输出 ${form.max_tokens} tokens · ${form.stream ? '流式' : '非流式'}
场景：${scenarioLabel(form.cache_scenario)}${form.cache_scenario === 'target' ? ' ' + form.hit_rate + '%' : ''}
预计请求数：约 ${estimateSingleRequests()} 条（按 2 秒/请求假设）
自动熔断：${form.breaker_enabled ? `开启（成功率 < ${form.breaker_success}%）` : '关闭'}`;
  }
  confirmState.open = true;
}

async function startSingle() {
  try {
    const task: any = await api.post('/api/stress/tasks', singlePayload());
    applySingle(task);
    toast('压测任务已启动');
  } catch (e) {
    formError.value = errorText(e);
    toast(formError.value, 'error', 5000);
  }
}

async function startGroup() {
  try {
    const group: any = await api.post('/api/stress/groups', groupPayload());
    applyGroup(group);
    toast(`任务组已启动，共 ${group.total || preview.count} 个子任务`);
  } catch (e) {
    formError.value = errorText(e);
    toast(formError.value, 'error', 5000);
  }
}

async function doCancel() {
  try {
    await api.post(`/api/stress/tasks/${currentId.value}/cancel`, {});
    toast('已发送停止指令，等待任务收尾', 'warn', 4200);
  } catch (e) {
    toast(errorText(e), 'error');
  }
}

async function doRerun() {
  const id = detail.value ? detail.value.id : currentId.value;
  if (!id) return;
  try {
    const res: any = await api.post(`/api/stress/tasks/${id}/rerun`, {});
    if (res && res.total !== undefined) applyGroup(res);
    else applySingle(res);
    toast('已按原配置重新启动');
  } catch (e) {
    toast(errorText(e), 'error', 5000);
  }
}

function askCancel() {
  confirmState.kind = 'cancel';
  confirmState.title = currentKind.value === 'group' ? '停止任务组' : '紧急停止压测';
  confirmState.danger = true;
  confirmState.message = '将立即向所有在途请求发出停止指令，已完成样本仍会落库并生成诊断。确定停止吗？';
  confirmState.open = true;
}

function askRerun() {
  const name = detail.value ? detail.value.name : '';
  confirmState.kind = 'rerun';
  confirmState.title = '复跑任务';
  confirmState.danger = false;
  confirmState.message = `将按原配置重新启动：${name}\n若当前已有任务运行，后端会拒绝启动。确认复跑吗？`;
  confirmState.open = true;
}

async function confirmOk() {
  if (confirmState.loading) return;
  const kind = confirmState.kind;
  confirmState.loading = true;
  try {
    if (kind === 'start-single') await startSingle();
    else if (kind === 'start-group') await startGroup();
    else if (kind === 'cancel') await doCancel();
    else if (kind === 'rerun') await doRerun();
    confirmState.open = false;
  } finally {
    confirmState.loading = false;
  }
}

function applySingle(task: any) {
  currentId.value = task.id || '';
  currentKind.value = 'single';
  groupLive.value = null;
  detail.value = null;
  live.value = task;
  phase.value = task.status === 'running' ? 'running' : 'finished';
  if (phase.value === 'finished') detail.value = task;
  subscribe();
}

function applyGroup(group: any) {
  currentId.value = group.id || '';
  currentKind.value = 'group';
  live.value = null;
  detail.value = null;
  groupLive.value = group;
  phase.value = 'running';
  subscribe();
}

function finishSingle(task: any) {
  live.value = null;
  groupLive.value = null;
  detail.value = task;
  phase.value = 'finished';
  loadReportInfo(task.id);
}

async function finishGroup(task: any) {
  live.value = null;
  groupLive.value = null;
  phase.value = 'finished';
  detail.value = task && task.summary ? task : null;
  if (!detail.value) await reloadDetail();
  else loadReportInfo(task.id);
}

async function reloadDetail() {
  if (!currentId.value) return;
  detailLoading.value = true;
  detailError.value = '';
  try {
    detail.value = await api.get('/api/stress/tasks/' + currentId.value);
    if (detail.value && detail.value.id) loadReportInfo(detail.value.id);
  } catch (e) {
    detailError.value = errorText(e);
  } finally {
    detailLoading.value = false;
  }
}

// ---------------- WebSocket 实时（断线 2 秒重连，降级轮询） ----------------
let ws: WebSocket | null = null;
let reconnectTimer: any = null;
let pollTimer: any = null;
let imageTimer: any = null;
let disposed = false;

function connectWs() {
  if (disposed) return;
  try {
    const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + window.location.host + '/api/ws?token=' + encodeURIComponent(LOCAL_TOKEN));
  } catch (e) {
    wsReady.value = false;
    scheduleReconnect();
    return;
  }
  ws.onopen = () => { wsReady.value = true; subscribe(); };
  ws.onmessage = (ev: MessageEvent) => {
    let msg: any = null;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    handleWs(msg);
  };
  ws.onclose = () => { wsReady.value = false; ws = null; scheduleReconnect(); };
  ws.onerror = () => { try { if (ws) ws.close(); } catch (e) { /* 忽略 */ } };
}

function subscribe() {
  if (!ws || ws.readyState !== 1) return;
  const channels = ['*'];
  if (currentId.value) channels.push('task:' + currentId.value);
  if (form.target_id) channels.push('target:' + form.target_id);
  try { ws.send(JSON.stringify({ type: 'subscribe', channels })); } catch (e) { /* 忽略 */ }
}

function scheduleReconnect() {
  if (disposed || reconnectTimer) return;
  reconnectTimer = setTimeout(() => { reconnectTimer = null; connectWs(); }, 2000);
}

function handleWs(msg: any) {
  if (!msg || !msg.type) return;
  const data = msg.data || {};
  if (msg.type === 'stress' || msg.type === 'stress_done') {
    if (!data.id) return;
    if (currentKind.value === 'single' && data.id === currentId.value) {
      if (msg.type === 'stress') { live.value = data; phase.value = 'running'; }
      else finishSingle(data);
      return;
    }
    if (currentKind.value === 'group' && groupLive.value && groupLive.value.children) {
      const list = groupLive.value.children.slice();
      const idx = list.findIndex((c: any) => c.id === data.id);
      if (idx >= 0) {
        list[idx] = Object.assign({}, list[idx], data);
        groupLive.value = Object.assign({}, groupLive.value, { children: list });
      }
    }
    return;
  }
  if (msg.type === 'group_progress' && data && data.id === currentId.value) {
    groupLive.value = data;
    phase.value = 'running';
    return;
  }
  if (msg.type === 'group_done' && msg.task_id === currentId.value) {
    finishGroup(msg.data || {});
  }
}

async function pollOnce() {
  if (phase.value !== 'running' || !currentId.value) return;
  if (wsReady.value) return; // WS 正常时不重复轮询
  try {
    const task: any = await api.get('/api/stress/tasks/' + currentId.value);
    if (task.status === 'running') {
      if (currentKind.value === 'group') groupLive.value = task;
      else live.value = task;
    } else if (currentKind.value === 'group') {
      await finishGroup(task);
    } else {
      finishSingle(task);
    }
  } catch (e) { /* 轮询失败静默 */ }
}

async function restoreRunning() {
  try {
    const state: any = await api.get('/api/running');
    const active = state.stress ? state.stress.active : null;
    if (active && active.id) {
      currentId.value = active.id;
      currentKind.value = active.kind === 'group' ? 'group' : 'single';
      const task: any = await api.get('/api/stress/tasks/' + active.id);
      if (task.status === 'running') {
        if (currentKind.value === 'group') groupLive.value = task;
        else live.value = task;
        phase.value = 'running';
      } else {
        detail.value = task;
        phase.value = 'finished';
        loadReportInfo(task.id);
      }
    }
  } catch (e) { /* 恢复失败不阻塞页面 */ }
}

async function loadTaskDetail(id: string) {
  detailLoading.value = true;
  detailError.value = '';
  try {
    const task: any = await api.get('/api/stress/tasks/' + id);
    currentId.value = task.id;
    currentKind.value = task.kind === 'group' ? 'group' : 'single';
    if (task.status === 'running') {
      if (currentKind.value === 'group') groupLive.value = task;
      else live.value = task;
      phase.value = 'running';
    } else {
      live.value = null;
      groupLive.value = null;
      detail.value = task;
      phase.value = 'finished';
      loadReportInfo(task.id);
    }
  } catch (e) {
    detailError.value = errorText(e);
    toast(errorText(e), 'error');
  } finally {
    detailLoading.value = false;
  }
}

// ---------------- 运行中指标与曲线 ----------------
const runMetrics = computed<any>(() => {
  const item = activeLive.value || {};
  const cfg = item.config || {};
  const gpu = Number(item.gpu_count || 1) || 1;
  const completions = buckets.value.reduce((sum: number, b: any) => sum + (b.completion_tokens || 0), 0);
  const seconds = buckets.value.length || 0;
  const genTps = seconds ? completions / seconds : null;
  return {
    qps: item.latest_bucket && item.latest_bucket.qps != null ? item.latest_bucket.qps : null,
    successRate: item.success_rate,
    attempts: item.attempts,
    successCount: item.success_count,
    elapsed: item.elapsed_sec,
    progress: item.progress_pct,
    ttftP95: item.latest_bucket ? item.latest_bucket.ttft_p95_ms : null,
    tpotP95: item.latest_bucket ? item.latest_bucket.tpot_p95_ms : null,
    genTps,
    perGpu: genTps == null ? null : genTps / gpu,
    hitRate: item.latest_bucket ? item.latest_bucket.actual_hit_rate : null,
    concurrency: cfg.concurrency,
    gpuCount: gpu,
  };
});

function baseAxis() {
  const ct = chartTheme();
  return {
    xAxis: {
      type: 'value', name: '秒', min: 0,
      nameTextStyle: { color: ct.muted, fontSize: 11 },
      axisLine: { lineStyle: { color: ct.axis } },
      axisLabel: { color: ct.muted, fontSize: 11 },
      splitLine: { show: false },
    },
    grid: { left: 12, right: 20, top: 40, bottom: 8, containLabel: true },
    legend: { top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: ct.text, fontSize: 12 } },
    tooltip: { trigger: 'axis' },
  };
}

const throughputOption = computed<any>(() => {
  const rows = buckets.value;
  if (!rows.length) return null;
  const ct = chartTheme();
  const base = baseAxis();
  return {
    ...base,
    yAxis: [
      { type: 'value', name: 'QPS', nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLabel: { color: ct.muted, fontSize: 11 }, splitLine: { lineStyle: { color: ct.grid } } },
      { type: 'value', name: '%', max: 100, min: 0, nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLabel: { color: ct.muted, fontSize: 11 }, splitLine: { show: false } },
    ],
    series: [
      { name: 'QPS', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2.2 }, areaStyle: { opacity: 0.08 }, color: ct.c1, data: rows.map((r: any) => [r.t, r.qps]) },
      { name: '成功率', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, color: ct.c2, yAxisIndex: 1, data: rows.map((r: any) => [r.t, r.success_rate]) },
    ],
  };
});

const latencyOption = computed<any>(() => {
  const rows = buckets.value;
  if (!rows.length) return null;
  const ct = chartTheme();
  const base = baseAxis();
  return {
    ...base,
    yAxis: [
      { type: 'value', name: 'ms', nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLabel: { color: ct.muted, fontSize: 11 }, splitLine: { lineStyle: { color: ct.grid } } },
      { type: 'value', name: '%', max: 100, min: 0, nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLabel: { color: ct.muted, fontSize: 11 }, splitLine: { show: false } },
    ],
    series: [
      { name: 'TTFT P95', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2.2 }, color: ct.c1, data: rows.map((r: any) => [r.t, r.ttft_p95_ms]) },
      { name: 'TPOT P95', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, color: ct.c4, data: rows.map((r: any) => [r.t, r.tpot_p95_ms]) },
      { name: '实际命中率', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, color: ct.c2, yAxisIndex: 1, data: rows.map((r: any) => [r.t, r.actual_hit_rate]) },
    ],
  };
});

// 结束后：任务组曲线（每卡吞吐 / QPS / TTFT P95）
const groupCurveOption = computed<any>(() => {
  const d = detail.value;
  const curve = d && d.summary ? d.summary.curve : null;
  if (!curve || !curve.length) return null;
  const ct = chartTheme();
  const xs = curve.map((c: any) => c.concurrency);
  return {
    tooltip: { trigger: 'axis' },
    legend: { top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: ct.text, fontSize: 12 } },
    grid: { left: 12, right: 20, top: 40, bottom: 8, containLabel: true },
    xAxis: { type: 'category', name: '并发', data: xs, nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLine: { lineStyle: { color: ct.axis } }, axisLabel: { color: ct.muted, fontSize: 11 } },
    yAxis: [
      { type: 'value', name: 'tok/s · QPS', nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLabel: { color: ct.muted, fontSize: 11 }, splitLine: { lineStyle: { color: ct.grid } } },
      { type: 'value', name: 'ms', nameTextStyle: { color: ct.muted, fontSize: 11 }, axisLabel: { color: ct.muted, fontSize: 11 }, splitLine: { show: false } },
    ],
    series: [
      { name: '每卡输出吞吐', type: 'line', smooth: true, symbol: 'circle', symbolSize: 6, lineStyle: { width: 2.4 }, color: ct.c1, data: curve.map((c: any) => c.per_gpu_gen_tps) },
      { name: 'QPS', type: 'line', smooth: true, symbol: 'circle', symbolSize: 6, lineStyle: { width: 2 }, color: ct.c2, data: curve.map((c: any) => c.qps) },
      { name: 'TTFT P95', type: 'line', smooth: true, symbol: 'circle', symbolSize: 6, lineStyle: { width: 2 }, color: ct.c3, yAxisIndex: 1, data: curve.map((c: any) => c.ttft_p95_ms) },
    ],
  };
});

// ---------------- 结束后的汇总展示 ----------------
const summaryRows = computed<any[]>(() => {
  const d = detail.value;
  const s = d ? d.summary : null;
  if (!s || d.kind === 'group') return [];
  return [
    { label: '成功率', value: fmtPct(s.success_rate, 2), sub: `${s.success_count || 0} / ${s.total_count || 0} 成功`, help: metricHelp.successRate },
    { label: 'QPS', value: fmtNum(s.qps, 3), sub: '成功请求 / 正式耗时', help: metricHelp.qps },
    { label: 'TTFT P50 / P95 / P99', value: `${fmtMs(s.ttft_p50_ms)} / ${fmtMs(s.ttft_p95_ms)} / ${fmtMs(s.ttft_p99_ms)}`, sub: '仅流式可测', help: metricHelp.ttft },
    { label: 'TPOT P50 / P95 / P99', value: `${fmtMs(s.tpot_p50_ms)} / ${fmtMs(s.tpot_p95_ms)} / ${fmtMs(s.tpot_p99_ms)}`, sub: '毫秒/输出 Token', help: metricHelp.tpot },
    { label: 'E2E P95 / P99', value: `${fmtMs(s.e2e_p95_ms)} / ${fmtMs(s.e2e_p99_ms)}`, sub: '端到端延迟', help: metricHelp.e2e },
    { label: '输出吞吐', value: `${fmtNum(s.generation_tps, 2)} tok/s`, sub: `每卡 ${fmtNum(s.per_gpu_gen_tps, 2)} tok/s（${d.gpu_count || 1} 卡）`, help: metricHelp.outputTps },
    { label: '输入 Token 总量', value: fmtTokens(s.prompt_tokens_total), sub: `每卡输入速率 ${fmtNum(s.per_gpu_prompt_tps, 1)} tok/s`, help: metricHelp.promptTokens },
    { label: '输出 Token 总量', value: fmtTokens(s.completion_tokens_total), sub: `Token 来源：${s.token_source || '—'}`, help: metricHelp.completionTokens },
    { label: '理论 / 实际命中率', value: `${fmtPct(s.theoretical_hit_rate, 2)} / ${fmtPct(s.actual_hit_rate, 2)}`, sub: `偏差 ${s.deviation_pp == null ? '—' : fmtNum(s.deviation_pp, 2) + ' pp'}`, help: metricHelp.hitActual },
    { label: '总请求 / 样本量', value: `${s.total_count || 0} 条`, sub: `时长 ${fmtDuration((s.duration_ms || 0) / 1000)} · 最小样本 ${minSample}`, help: '样本量不足时仅作参考，不参与任务组推荐。' },
  ];
});

const serverRows = computed<any[]>(() => {
  const d = detail.value;
  if (!d || !d.server_metrics) return [];
  const bm = (d.server_metrics.before && d.server_metrics.before.metrics) || {};
  const am = (d.server_metrics.after && d.server_metrics.after.metrics) || {};
  const keys: [string, string][] = [
    ['num_requests_running', '运行中请求'], ['num_requests_waiting', '排队请求'],
    ['kv_cache_usage_perc', 'KV Cache 使用率'], ['request_queue_time_avg_s', '平均队列耗时(s)'],
    ['request_prefill_time_avg_s', 'Prefill 平均耗时(s)'], ['request_decode_time_avg_s', 'Decode 平均耗时(s)'],
    ['prefix_cache_hits_total', '前缀缓存 hits'], ['prefix_cache_queries_total', '前缀缓存 queries'],
    ['ttft_avg_s', 'TTFT 均值(s)'], ['itl_avg_s', 'ITL 均值(s)'], ['e2e_latency_avg_s', 'E2E 均值(s)'],
    ['time_per_output_token_avg_s', '每输出 Token 耗时(s)'],
    ['request_prompt_tokens_avg', '平均输入 tokens'], ['request_generation_tokens_avg', '平均输出 tokens'],
    ['request_params_max_tokens_avg', 'max_tokens 参数均值'], ['iteration_tokens_avg', '每迭代平均 tokens'],
    ['prompt_tokens_total', '输入 Token 累计'], ['generation_tokens_total', '输出 Token 累计'],
    ['request_success_total', '成功请求累计'], ['num_preemptions_total', '抢占次数'],
    ['external_prefix_cache_hits_total', '外部前缀缓存命中'], ['mm_cache_hits_total', '多模态缓存命中'],
    ['prefix_cache_hit_rate_pct', '前缀缓存命中率(%)'], ['cache_block_size', 'block_size（服务端）'],
    ['engine_sleep_state', '引擎休眠状态'], ['http_requests_total', 'HTTP 请求累计'],
    ['http_request_duration_avg_s', 'HTTP 平均耗时(s)'],
    ['process_cpu_seconds_total', '进程 CPU 累计秒'], ['process_resident_memory_bytes', '进程常驻内存(B)'],
  ];
  return keys.map(([key, label]) => {
    const b = bm[key];
    const a = am[key];
    const delta = (typeof b === 'number' && typeof a === 'number') ? a - b : null;
    return { key, label, before: b, after: a, delta };
  });
});

const serverAvailable = computed(() => {
  const d = detail.value;
  return !!(d && d.server_metrics && d.server_metrics.before && d.server_metrics.before.available);
});

const serverAfterSnap = () => ((detail.value && detail.value.server_metrics && detail.value.server_metrics.after) || {});
const serverHistRows = computed<any[]>(() => Object.entries(serverAfterSnap().histograms || {}).map(([name, h]: [string, any]) => ({
  name, avg: h.avg, p50: h.p50, p95: h.p95, p99: h.p99, count: h.count,
})));
const serverGroupRows = computed<any[]>(() => {
  const g = serverAfterSnap().groups || {};
  const out: any[] = [];
  const defs: [string, string][] = [['request_success_by_reason', '完成原因'], ['http_requests_by_status', 'HTTP 状态'], ['http_requests_by_handler', 'HTTP 接口']];
  defs.forEach(([key, label]) => {
    const data = g[key] || {};
    const text = Object.entries(data).map(([k, v]: [string, any]) => k + ': ' + fmtNum(v, 0)).join('、');
    if (text) out.push({ label, text });
  });
  if ((g.engines || []).length) out.push({ label: '引擎', text: g.engines.join('、') });
  return out;
});
const serverFamilyRows = computed<any[]>(() => Object.entries(serverAfterSnap().families || {}).map(([name, f]: [string, any]) => ({
  name, type: f.type, samples: f.samples, sum: f.sum, avg: f.avg, max: f.max,
})));
const serverCacheText = computed(() => {
  const cc = serverAfterSnap().cache_config || {};
  return ['block_size', 'enable_prefix_caching', 'cache_dtype', 'gpu_memory_utilization']
    .filter((k) => cc[k] !== undefined && cc[k] !== null && cc[k] !== '')
    .map((k) => k + '=' + cc[k]).join(' · ');
});

const recommendation = computed<any>(() => {
  const d = detail.value;
  if (!d || d.kind !== 'group') return null;
  return (d.summary && d.summary.recommendation) || d.recommendation || null;
});

const recommendationCards = computed<any[]>(() => {
  const r = recommendation.value;
  if (!r) return [];
  const per = r.per_gpu || {};
  return [
    { label: '最佳并发', value: r.best_concurrency == null ? '—' : String(r.best_concurrency), sub: '满足 SLO 且每卡吞吐最高' },
    { label: '最大安全并发', value: r.max_safe_concurrency == null ? '—' : String(r.max_safe_concurrency), sub: '成功率达标最高档位' },
    { label: '吞吐拐点', value: r.knee ? String(r.knee.concurrency) : '未出现', sub: '增益 <10% 且 TTFT 上升 >20%' },
    { label: '每卡推荐并发', value: per.best_concurrency_per_gpu == null ? '—' : fmtNum(per.best_concurrency_per_gpu, 2), sub: `最佳并发 ÷ ${per.gpu_count || 1} 卡` },
  ];
});

const recommendationText = computed(() => {
  const r = recommendation.value;
  if (!r) return '';
  const lines: string[] = [];
  lines.push(`最佳并发：${r.best_concurrency == null ? '—' : r.best_concurrency}`);
  lines.push(`最大安全并发：${r.max_safe_concurrency == null ? '—' : r.max_safe_concurrency}`);
  lines.push(`吞吐拐点：${r.knee ? r.knee.concurrency + ' 并发' : '未出现明显拐点'}`);
  const per = r.per_gpu || {};
  lines.push(`每卡推荐并发：${per.best_concurrency_per_gpu == null ? '—' : fmtNum(per.best_concurrency_per_gpu, 2)}（${per.gpu_count || 1} 卡）`);
  (r.reasons || []).forEach((x: any) => lines.push('依据：' + x));
  (r.suggestions || []).forEach((x: any) => lines.push('建议：' + x));
  return lines.join('\n');
});

const groupChildRows = computed<any[]>(() => {
  const d = detail.value;
  if (d && d.kind === 'group' && d.summary && d.summary.rows) return d.summary.rows;
  return [];
});

function diagClass(severity: any): string {
  if (severity === 'critical') return 'bad';
  if (severity === 'warning') return 'warn';
  return 'info';
}
function diagIcon(severity: any): string {
  return severity === 'critical' || severity === 'warning' ? '!' : 'i';
}
function sevLabel(severity: any): string {
  if (severity === 'critical') return '严重';
  if (severity === 'warning') return '注意';
  return '提示';
}
function diagSeverity(d: any): any {
  return typeof d === 'string' ? 'info' : (d && d.severity ? d.severity : 'info');
}
function diagTitle(d: any): string {
  return typeof d === 'string' ? d : (d && d.title ? d.title : '诊断');
}
function diagDetailText(d: any): string {
  return typeof d === 'string' ? '' : (d && d.detail ? d.detail : '');
}

// ---------------- 报告与复制 ----------------
const reportInfo = ref<any>(null);
async function loadReportInfo(id: string) {
  if (!id) return;
  try {
    reportInfo.value = await api.get(`/api/stress/tasks/${id}/report/info`);
  } catch (e) {
    reportInfo.value = null;
  }
}
async function downloadReport(fmt: string) {
  const id = detail.value ? detail.value.id : currentId.value;
  if (!id) return;
  try {
    const name = await api.download(`/api/stress/tasks/${id}/report?format=${fmt}`, {
      fallbackName: fmt === 'html' ? 'stress-report.html' : 'stress-report.csv',
    });
    toast('已开始下载 ' + name);
  } catch (e) {
    toast(errorText(e), 'error', 5000);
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
function copyReportPath() {
  copyText(reportInfo.value ? reportInfo.value.html_path : '');
}
function copyRecommendation() {
  copyText(recommendationText.value);
}

// ---------------- 压测策略与配置复用 ----------------
function listText(arr: any): string {
  return Array.isArray(arr) && arr.length ? arr.join('/') : '—';
}

function strategySummary(tpl: any): string {
  const cfg = (tpl && tpl.config) || {};
  if (tpl && tpl.kind === 'group') {
    const m = cfg.matrix || {};
    return `并发 ${listText(m.concurrency)} · 输入 ${listText(m.input_tokens)} · 输出 ${listText(m.max_tokens)}`
      + ` · 命中 ${listText(m.hit_rates)}% · 单档 ${m.duration_sec ?? 30}s`;
  }
  const scenario = cfg.cache_scenario || 'cold';
  const scenarioText = scenario === 'target' ? `${scenarioLabel(scenario)} ${cfg.hit_rate ?? 0}%` : scenarioLabel(scenario);
  const scale = cfg.total_requests ? `${cfg.total_requests} 请求` : `${cfg.duration_sec ?? 30} 秒`;
  return `并发 ${cfg.concurrency ?? 1} · 输入 ${cfg.input_tokens ?? 512} / 输出 ${cfg.max_tokens ?? 64}`
    + ` · ${scenarioText} · ${scale}`;
}

function draftNum(value: any, fallback: number): number {
  const n = Number(value);
  return value === null || value === undefined || value === '' || !Number.isFinite(n) ? fallback : n;
}

function singleDraftDefaults(): any {
  return {
    concurrency: Math.min(8, maxConcurrency.value || 8),
    input_tokens: 512,
    max_tokens: Number(settings.value.default_dial_max_tokens || 64),
    cache_scenario: 'cold',
    hit_rate: 80,
    duration_sec: Number(settings.value.stress_default_duration_sec || 30),
    qps_limit: 0,
    warmup_count: Number(settings.value.default_warmup_requests ?? 0),
    block_size: Number(settings.value.default_block_size || 16),
    temperature: 0,
    stream: true,
    ignore_eos: settings.value.default_ignore_eos !== false,
  };
}

function groupDraftDefaults(): any {
  return {
    concurrency_text: '1,4,8',
    input_text: '512',
    output_text: '64',
    hit_text: '0',
    duration_sec: Number(settings.value.stress_default_duration_sec || 30),
    repeats: 1,
    cooldown_sec: 2,
    fail_strategy: 'continue',
  };
}

function resetStrategyDraft() {
  strategyDraft.single = singleDraftDefaults();
  strategyDraft.group = groupDraftDefaults();
}

function fillDraftFromConfig(cfg: any) {
  resetStrategyDraft();
  const c = cfg || {};
  const s = strategyDraft.single;
  s.concurrency = draftNum(c.concurrency, s.concurrency);
  s.input_tokens = draftNum(c.input_tokens, s.input_tokens);
  s.max_tokens = draftNum(c.max_tokens, s.max_tokens);
  s.cache_scenario = c.cache_scenario || 'cold';
  s.hit_rate = draftNum(c.hit_rate, s.hit_rate);
  s.duration_sec = draftNum(c.duration_sec, s.duration_sec);
  s.qps_limit = draftNum(c.qps_limit, 0);
  s.warmup_count = draftNum(c.warmup_count, 0);
  s.block_size = draftNum(c.block_size, 16);
  s.temperature = draftNum(c.temperature, 0);
  s.stream = c.stream !== false;
  s.ignore_eos = c.ignore_eos !== false;

  const g = strategyDraft.group;
  const m = c.matrix || {};
  if (Array.isArray(m.concurrency) && m.concurrency.length) g.concurrency_text = m.concurrency.join(',');
  if (Array.isArray(m.input_tokens) && m.input_tokens.length) g.input_text = m.input_tokens.join(',');
  if (Array.isArray(m.max_tokens) && m.max_tokens.length) g.output_text = m.max_tokens.join(',');
  if (Array.isArray(m.hit_rates) && m.hit_rates.length) g.hit_text = m.hit_rates.join(',');
  g.duration_sec = draftNum(m.duration_sec, g.duration_sec);
  g.repeats = draftNum(m.repeats, 1);
  g.cooldown_sec = draftNum(c.cooldown_sec, g.cooldown_sec);
  if (c.fail_strategy) g.fail_strategy = c.fail_strategy;
}

function openNewStrategy() {
  resetStrategyDraft();
  strategyModal.id = '';
  strategyModal.name = '';
  strategyModal.description = '';
  strategyModal.kind = 'single';
  strategyError.value = '';
  strategyModal.open = true;
}

function openEditStrategy(tpl: any) {
  if (!tpl || tpl.builtin) return;
  fillDraftFromConfig(tpl.config);
  strategyModal.id = tpl.id || '';
  strategyModal.name = tpl.name || '';
  strategyModal.description = tpl.description || '';
  strategyModal.kind = tpl.kind === 'group' ? 'group' : 'single';
  strategyError.value = '';
  strategyModal.open = true;
}

function openCopyStrategy(tpl: any) {
  if (!tpl) return;
  fillDraftFromConfig(tpl.config);
  strategyModal.id = '';
  strategyModal.name = (tpl.name || '压测策略') + ' · 副本';
  strategyModal.description = tpl.description || '';
  strategyModal.kind = tpl.kind === 'group' ? 'group' : 'single';
  strategyError.value = '';
  strategyModal.open = true;
}

function closeStrategyModal() {
  if (strategyModal.saving) return;
  strategyModal.open = false;
  strategyError.value = '';
}

function setDraftScenario(scenario: string) {
  strategyDraft.single.cache_scenario = scenario;
  if (scenario !== 'cold' && !strategyDraft.single.warmup_count) strategyDraft.single.warmup_count = 1;
}

function parseDraftList(text: any): { values: number[]; error: string } {
  const tokens = String(text ?? '')
    .split(/[,，\s]+/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
  if (!tokens.length) return { values: [], error: '至少填写一个有效数字' };
  const values: number[] = [];
  for (const token of tokens) {
    const n = Number(token);
    if (!Number.isFinite(n)) return { values: [], error: `包含无效数字「${token}」` };
    values.push(n);
  }
  return { values, error: '' };
}

async function reloadTemplates() {
  try {
    const res: any = await api.get('/api/templates');
    templates.value = res.items || [];
  } catch (e) {
    toast('压测策略列表刷新失败：' + errorText(e), 'warn', 5000);
  }
}

function buildStrategyPayload(): { error: string; payload?: any } {
  const name = String(strategyModal.name || '').trim();
  if (!name) return { error: '请填写压测策略名称' };
  if (name.length > 60) return { error: '压测策略名称不能超过 60 个字符' };
  const description = String(strategyModal.description || '').trim();
  if (description.length > 200) return { error: '策略说明不能超过 200 个字符' };
  const kind = strategyModal.kind === 'group' ? 'group' : 'single';

  if (kind === 'single') {
    const s = strategyDraft.single;
    const concurrency = draftNum(s.concurrency, NaN);
    const inputTokens = draftNum(s.input_tokens, NaN);
    const maxTokens = draftNum(s.max_tokens, NaN);
    const durationSec = draftNum(s.duration_sec, NaN);
    const qpsLimit = draftNum(s.qps_limit, NaN);
    const warmupCount = draftNum(s.warmup_count, NaN);
    const blockSize = draftNum(s.block_size, NaN);
    const temperature = draftNum(s.temperature, NaN);
    const hitRate = draftNum(s.hit_rate, NaN);
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > maxConcurrency.value) {
      return { error: `并发应为 1–${maxConcurrency.value} 的整数` };
    }
    if (!Number.isInteger(inputTokens) || inputTokens < 1) return { error: '输入长度应为不小于 1 的整数' };
    if (!Number.isInteger(maxTokens) || maxTokens < 1) return { error: 'max_tokens 应为不小于 1 的整数' };
    if (!Number.isInteger(durationSec) || durationSec < 1) return { error: '时长应为不小于 1 的整数' };
    if (!Number.isFinite(qpsLimit) || qpsLimit < 0) return { error: 'QPS 上限应为不小于 0 的数字' };
    if (!Number.isInteger(warmupCount) || warmupCount < 0) return { error: '预热请求数应为不小于 0 的整数' };
    if (!Number.isInteger(blockSize) || blockSize < 1) return { error: 'Block 大小应为不小于 1 的整数' };
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) return { error: 'temperature 应在 0–2 之间' };
    const scenario = s.cache_scenario === 'target' || s.cache_scenario === 'hot' ? s.cache_scenario : 'cold';
    if (scenario === 'target' && (!Number.isFinite(hitRate) || hitRate < 0 || hitRate > 100)) {
      return { error: '理论命中率应在 0–100 之间' };
    }
    if (scenario !== 'cold' && inputTokens < blockSize) {
      return { error: `命中率场景要求输入长度不小于 block 大小 ${blockSize}` };
    }
    const config: Record<string, any> = {
      concurrency,
      input_tokens: inputTokens,
      max_tokens: maxTokens,
      cache_scenario: scenario,
      duration_sec: durationSec,
      qps_limit: qpsLimit,
      warmup_count: warmupCount,
      block_size: blockSize,
      temperature,
      stream: !!s.stream,
      ignore_eos: !!s.ignore_eos,
    };
    if (scenario === 'target') config.hit_rate = hitRate;
    return { error: '', payload: { name, description, kind, config } };
  }

  const g = strategyDraft.group;
  const concurrencyList = parseDraftList(g.concurrency_text);
  if (concurrencyList.error) return { error: `并发档位：${concurrencyList.error}` };
  if (concurrencyList.values.some((v) => !Number.isInteger(v) || v < 1 || v > maxConcurrency.value)) {
    return { error: `并发档位应为 1–${maxConcurrency.value} 的整数` };
  }
  const inputList = parseDraftList(g.input_text);
  if (inputList.error) return { error: `输入长度档位：${inputList.error}` };
  if (inputList.values.some((v) => !Number.isInteger(v) || v < 1)) return { error: '输入长度档位应为不小于 1 的整数' };
  const outputList = parseDraftList(g.output_text);
  if (outputList.error) return { error: `输出长度档位：${outputList.error}` };
  if (outputList.values.some((v) => !Number.isInteger(v) || v < 1)) return { error: '输出长度档位应为不小于 1 的整数' };
  const hitList = parseDraftList(g.hit_text);
  if (hitList.error) return { error: `理论命中率档位：${hitList.error}` };
  if (hitList.values.some((v) => v < 0 || v > 100)) return { error: '理论命中率档位应在 0–100 之间' };
  const durationSec = draftNum(g.duration_sec, NaN);
  if (!Number.isInteger(durationSec) || durationSec < 1) return { error: '单档时长应为不小于 1 的整数' };
  const repeats = draftNum(g.repeats, NaN);
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 3) return { error: '重复次数应为 1–3 的整数' };
  const cooldownSec = draftNum(g.cooldown_sec, NaN);
  if (!Number.isFinite(cooldownSec) || cooldownSec < 0) return { error: '冷却秒数应为不小于 0 的数字' };
  const failStrategy = g.fail_strategy === 'stop' ? 'stop' : 'continue';
  return {
    error: '',
    payload: {
      name,
      description,
      kind,
      config: {
        matrix: {
          concurrency: concurrencyList.values,
          input_tokens: inputList.values,
          max_tokens: outputList.values,
          hit_rates: hitList.values,
          duration_sec: durationSec,
          repeats,
        },
        cooldown_sec: cooldownSec,
        fail_strategy: failStrategy,
      },
    },
  };
}

async function submitStrategy() {
  if (strategyModal.saving) return;
  const built = buildStrategyPayload();
  if (built.error || !built.payload) {
    strategyError.value = built.error || '压测策略配置未通过校验';
    toast(strategyError.value, 'warn');
    return;
  }
  const editingId = strategyModal.id;
  strategyModal.saving = true;
  strategyError.value = '';
  try {
    if (editingId) await api.put('/api/templates/' + editingId, built.payload);
    else await api.post('/api/templates', built.payload);
    await reloadTemplates();
    strategyModal.open = false;
    toast(editingId ? '压测策略已更新' : '压测策略已创建');
  } catch (e) {
    strategyError.value = errorText(e);
    toast(strategyError.value, 'error', 6000);
  } finally {
    strategyModal.saving = false;
  }
}

function askDeleteStrategy(tpl: any) {
  if (!tpl || tpl.builtin) return;
  delStrategy.template = tpl;
  delStrategy.open = true;
}

async function confirmDeleteStrategy() {
  if (!delStrategy.template || delStrategy.loading) return;
  const tpl = delStrategy.template;
  delStrategy.loading = true;
  try {
    await api.del('/api/templates/' + tpl.id);
    delStrategy.open = false;
    await reloadTemplates();
    toast('压测策略已删除');
  } catch (e) {
    toast(errorText(e), 'error', 6000);
  } finally {
    delStrategy.loading = false;
  }
}

function applyTemplate(tpl: any) {
  const cfg = tpl.config || {};
  formError.value = '';
  if (tpl.kind === 'group') {
    mode.value = 'group';
    const m = cfg.matrix || {};
    matrix.concurrency_text = (m.concurrency && m.concurrency.length ? m.concurrency : [1]).join(',');
    matrix.input_text = (m.input_tokens && m.input_tokens.length ? m.input_tokens : [512]).join(',');
    matrix.output_text = (m.max_tokens && m.max_tokens.length ? m.max_tokens : [64]).join(',');
    matrix.hit_text = (m.hit_rates && m.hit_rates.length ? m.hit_rates : [0]).join(',');
    if (m.duration_sec) matrix.duration_sec = Number(m.duration_sec);
    if (m.repeats) matrix.repeats = Number(m.repeats);
    if (cfg.cooldown_sec != null) matrix.cooldown_sec = Number(cfg.cooldown_sec);
    if (cfg.fail_strategy) matrix.fail_strategy = cfg.fail_strategy;
    preview.removed = [];
    runPreview();
  } else {
    mode.value = 'single';
    fillFormFromConfig(cfg);
  }
  toast('已套用压测策略：' + tpl.name);
}

function fillFormFromConfig(cfg: any) {
  if (!cfg) return;
  const keys = ['concurrency', 'input_tokens', 'max_tokens', 'temperature', 'cache_scenario', 'hit_rate', 'block_size', 'warmup_count', 'qps_limit', 'ramp_up_sec', 'timeout_sec'];
  keys.forEach((k) => {
    if (cfg[k] !== undefined && cfg[k] !== null) form[k] = cfg[k];
  });
  if (cfg.stream !== undefined) form.stream = !!cfg.stream;
  if (cfg.ignore_eos !== undefined) form.ignore_eos = !!cfg.ignore_eos;
  if (cfg.total_requests) { form.total_requests = Number(cfg.total_requests); form.limit_mode = 'requests'; }
  else if (cfg.duration_sec) { form.duration_sec = Number(cfg.duration_sec); form.limit_mode = 'duration'; }
  if (cfg.image_ids && cfg.image_ids.length) form.image_ids = cfg.image_ids.slice();
  if (cfg.dataset && cfg.dataset.length) form.dataset_text = cfg.dataset.join('\n');
  const cb = cfg.circuit_breaker;
  if (cb) {
    form.breaker_enabled = cb.enabled !== false;
    if (cb.window_sec) form.breaker_window = Number(cb.window_sec);
    if (cb.success_rate_threshold) form.breaker_success = Number(cb.success_rate_threshold);
    if (cb.error_ratio_threshold) form.breaker_error = Number(cb.error_ratio_threshold);
    if (cb.connection_failures || cb.consecutive_connection_failures) {
      form.breaker_conn = Number(cb.consecutive_connection_failures || cb.connection_failures);
    }
  }
}

function fillFormFromTask(task: any) {
  if (!task) return;
  form.name = task.name || '';
  if (task.target_id) form.target_id = task.target_id;
  const cfg = task.config || {};
  if (task.kind === 'group') {
    mode.value = 'group';
    const m = cfg.matrix || {};
    matrix.concurrency_text = (m.concurrency && m.concurrency.length ? m.concurrency : [1]).join(',');
    matrix.input_text = (m.input_tokens && m.input_tokens.length ? m.input_tokens : [512]).join(',');
    matrix.output_text = (m.max_tokens && m.max_tokens.length ? m.max_tokens : [64]).join(',');
    matrix.hit_text = (m.hit_rates && m.hit_rates.length ? m.hit_rates : [0]).join(',');
    if (m.duration_sec) matrix.duration_sec = Number(m.duration_sec);
    if (m.repeats) matrix.repeats = Number(m.repeats);
    if (cfg.cooldown_sec != null) matrix.cooldown_sec = Number(cfg.cooldown_sec);
    if (cfg.fail_strategy) matrix.fail_strategy = cfg.fail_strategy;
    fillFormFromConfig(cfg);
    preview.removed = [];
    runPreview();
  } else {
    mode.value = 'single';
    fillFormFromConfig(cfg);
  }
  toast('已按历史配置填入表单');
}

function fillFromDetail() {
  fillFormFromTask(detail.value);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function go(hash: string) { window.location.hash = hash; }

function toggleImage(id: string) {
  const idx = form.image_ids.indexOf(id);
  if (idx >= 0) form.image_ids.splice(idx, 1);
  else if (form.image_ids.length < Number(settings.value.max_images_per_request || 4)) form.image_ids.push(id);
  else toast(`最多选择 ${settings.value.max_images_per_request || 4} 张图片`, 'warn');
}

function setMode(next: string) {
  mode.value = next;
  formError.value = '';
  if (next === 'group') runPreview();
}

watch(() => form.target_id, () => { formError.value = ''; });
watch(
  () => [matrix.concurrency_text, matrix.input_text, matrix.output_text, matrix.hit_text, matrix.duration_sec, matrix.repeats],
  () => { if (mode.value === 'group') runPreview(); }
);

onMounted(async () => {
  await loadAll();
  connectWs();
  // 深链支持：总览的「新建任务组」直达参数矩阵模式
  if (props.query && props.query.tab === 'group') setMode('group');
  if (props.query && props.query.task) loadTaskDetail(String(props.query.task));
  pollTimer = setInterval(pollOnce, 2000);
  imageTimer = setInterval(refreshImages, 20000);
});
onBeforeUnmount(() => {
  disposed = true;
  if (pollTimer) clearInterval(pollTimer);
  if (imageTimer) clearInterval(imageTimer);
  if (previewTimer) clearTimeout(previewTimer);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  try { if (ws) ws.close(); } catch (e) { /* 忽略 */ }
  ws = null;
});

// ---------------- v2：结论优先 / 口径标注 / 三态 ----------------
function badgeStatus(status: any): string {
  if (status === 'circuit_open') return 'error';
  return status || 'unknown';
}

// 错误分类：运行中按已采集秒桶聚合，结束后取 summary.error_summary
const errorRows = computed<any[]>(() => {
  const d = detail.value;
  const s = d && d.summary ? d.summary : null;
  if (phase.value === 'finished' && s && s.error_summary) {
    const msgs = s.error_messages || {};
    return Object.entries(s.error_summary)
      .map(([key, count]: [string, any]) => ({ key, label: errorTypeLabel(key), count: Number(count) || 0, message: msgs[key] || '' }))
      .sort((a, b) => b.count - a.count);
  }
  const map: Record<string, number> = {};
  buckets.value.forEach((b: any) => {
    Object.entries((b && b.errors) || {}).forEach(([key, count]: [string, any]) => {
      map[key] = (map[key] || 0) + (Number(count) || 0);
    });
  });
  return Object.entries(map)
    .map(([key, count]) => ({ key, label: errorTypeLabel(key), count, message: '' }))
    .sort((a, b) => b.count - a.count);
});
const errorTotal = computed(() => errorRows.value.reduce((sum: number, r: any) => sum + (Number(r.count) || 0), 0));

// 运行中：5 个关键指标（进度条之外的全部结论信息）
const liveKpis = computed<any[]>(() => {
  const m = runMetrics.value;
  const attempts = Number(m.attempts || 0);
  const successRate = numOrNull(m.successRate, 1);
  return [
    {
      label: 'QPS', value: numOrNull(m.qps, 2), unit: '请求/秒', tip: metricHelp.qps,
      sub: '最近 1 秒成功请求数', tone: '',
    },
    {
      label: '成功率', value: successRate, unit: '%', tip: metricHelp.successRate,
      sub: attempts ? `${m.successCount || 0} / ${attempts} 成功` : '尚未产生请求',
      tone: successRate === null ? '' : (successRate >= 99 ? 'ok' : (successRate >= 90 ? 'warn' : 'bad')),
    },
    {
      label: 'TTFT P95', value: numOrNull(m.ttftP95, 1), unit: 'ms', tip: metricHelp.ttft,
      sub: m.ttftP95 == null ? '未提供（最近 1 秒桶无样本）' : '最近 1 秒桶', tone: '',
    },
    {
      label: '输出吞吐', value: numOrNull(m.genTps, 1), unit: 'tok/s', tip: metricHelp.outputTps,
      sub: m.genTps == null ? '未提供（尚无秒桶）' : `每卡 ${fmtNum(m.perGpu, 1)} tok/s（${m.gpuCount} 卡）`, tone: '',
    },
    {
      label: '实际命中率', value: numOrNull(m.hitRate, 1), unit: '%', tip: metricHelp.hitActual,
      sub: m.hitRate == null ? '未提供（目标未返回 cached_tokens）' : '响应 usage 口径', tone: '',
    },
  ];
});

// 结束后单任务：结论区关键指标
const detailKpis = computed<any[]>(() => {
  const d = detail.value;
  if (!d || d.kind === 'group') return [];
  const s = d.summary || {};
  const sr = numOrNull(s.success_rate, 2);
  return [
    {
      label: '成功率', value: sr, unit: '%', tip: metricHelp.successRate,
      sub: `${s.success_count || 0} / ${s.total_count || 0} 成功`, tone: sr === null ? '' : (sr >= 99 ? 'ok' : (sr >= 90 ? 'warn' : 'bad')),
    },
    { label: 'QPS', value: numOrNull(s.qps, 3), unit: '请求/秒', tip: metricHelp.qps, sub: '成功请求 / 正式耗时', tone: '' },
    {
      label: 'TTFT P95', value: numOrNull(s.ttft_p95_ms, 1), unit: 'ms', tip: metricHelp.ttft,
      sub: s.ttft_p95_ms == null ? '未提供（非流式或无成功样本）' : `P50 ${fmtMs(s.ttft_p50_ms)} · P99 ${fmtMs(s.ttft_p99_ms)}`, tone: '',
    },
    {
      label: '输出吞吐', value: numOrNull(s.generation_tps, 2), unit: 'tok/s', tip: metricHelp.outputTps,
      sub: s.generation_tps == null ? '未提供（无输出 Token 样本）' : `每卡 ${fmtNum(s.per_gpu_gen_tps, 2)} tok/s（${d.gpu_count || 1} 卡）`, tone: '',
    },
    {
      label: '实际命中率', value: numOrNull(s.actual_hit_rate, 2), unit: '%', tip: metricHelp.hitActual,
      sub: s.actual_hit_rate == null ? '未提供（目标未返回 cached_tokens）' : `理论 ${fmtPct(s.theoretical_hit_rate, 2)} · 偏差 ${s.deviation_pp == null ? '—' : fmtNum(s.deviation_pp, 2) + ' pp'}`,
      tone: '',
    },
    {
      label: '样本量', value: numOrNull(s.total_count, 0), unit: '条', tip: '单任务默认最小样本量见「设置」；不足时结论仅供参考。',
      sub: d.sample_sufficient === false ? `低于最小样本量 ${minSample.value}，仅供参考` : `时长 ${fmtDuration((s.duration_ms || 0) / 1000)}`,
      tone: d.sample_sufficient === false ? 'warn' : '',
    },
  ];
});

// 任务组推荐结论（KPI 化）
const groupKpis = computed<any[]>(() => {
  const r = recommendation.value;
  if (!r) return [];
  const per = r.per_gpu || {};
  return [
    { label: '最佳并发', value: r.best_concurrency == null ? null : String(r.best_concurrency), unit: '并发', tip: '满足 SLO 且每卡吞吐最高的档位。', sub: '满足 SLO 且每卡吞吐最高', tone: 'ok' },
    { label: '最大安全并发', value: r.max_safe_concurrency == null ? null : String(r.max_safe_concurrency), unit: '并发', tip: '成功率仍达标的最高并发档位；超过该档位可能出现失败或熔断。', sub: '成功率达标最高档位', tone: '' },
    { label: '吞吐拐点', value: r.knee && r.knee.concurrency != null ? String(r.knee.concurrency) : null, unit: '并发', tip: '吞吐增益 <10% 且 TTFT 上升 >20% 的档位；超过后扩容收益显著下降。', sub: r.knee ? '增益 <10% 且 TTFT 上升 >20%' : '未出现明显拐点', tone: '' },
    { label: '每卡推荐并发', value: numOrNull(per.best_concurrency_per_gpu, 2), unit: '并发/卡', tip: metricHelp.perGpu, sub: `最佳并发 ÷ ${per.gpu_count || 1} 卡`, tone: '' },
  ];
});

// 参数矩阵表格：标记推荐档位与样本不足
const matrixRows = computed<any[]>(() => {
  const r = recommendation.value || {};
  const best = r.best_concurrency;
  const safe = r.max_safe_concurrency;
  const knee = r.knee ? r.knee.concurrency : null;
  return groupChildRows.value.map((row: any) => {
    const tags: any[] = [];
    if (best != null && Number(row.concurrency) === Number(best)) tags.push({ key: 'best', label: '最佳并发', cls: 'st-ok' });
    if (safe != null && Number(row.concurrency) === Number(safe)) tags.push({ key: 'safe', label: '最大安全', cls: 'st-run' });
    if (knee != null && Number(row.concurrency) === Number(knee)) tags.push({ key: 'knee', label: '吞吐拐点', cls: 'st-warn' });
    return {
      raw: row,
      id: row.id,
      label: row.label,
      concurrency: row.concurrency,
      input_tokens: row.input_tokens,
      max_tokens: row.max_tokens,
      hit_rate: row.hit_rate,
      status: row.status,
      success_rate: row.success_rate,
      qps: row.qps,
      per_gpu_gen_tps: row.per_gpu_gen_tps,
      ttft_p95_ms: row.ttft_p95_ms,
      tpot_p95_ms: row.tpot_p95_ms,
      actual_hit_rate: row.actual_hit_rate,
      sample_count: row.sample_count,
      sample_sufficient: row.sample_sufficient,
      tags,
      recommended: tags.length > 0,
    };
  });
});

// 结论一句话（封面区）
const conclusionText = computed(() => {
  const d = detail.value;
  if (!d) return '';
  if (d.kind === 'group') {
    const r = recommendation.value;
    if (!r) return '任务组已结束，但尚未生成推荐结论（可能全部档位样本不足）。';
    const parts: string[] = [];
    if (r.best_concurrency != null) parts.push(`建议生产并发取 ${r.best_concurrency}`);
    if (r.max_safe_concurrency != null) parts.push(`安全上限 ${r.max_safe_concurrency}`);
    if (r.knee && r.knee.concurrency != null) parts.push(`超过 ${r.knee.concurrency} 并发后扩容收益下降`);
    return parts.length ? parts.join('，') + '。' : '未能给出推荐并发，请检查各档位样本量与失败原因。';
  }
  const s = d.summary || {};
  const sr = numOrNull(s.success_rate, 2);
  if (sr === null) return '本次任务没有可用于统计的样本。';
  if (sr >= 99) return `本轮 ${s.total_count || 0} 条请求全部达标，成功率 ${fmtPct(sr, 2)}。`;
  return `本轮成功率 ${fmtPct(sr, 2)}，存在 ${(s.total_count || 0) - (s.success_count || 0)} 条失败请求，请查看错误分类。`;
});
</script>

<template>
  <div class="fade-in">
    <PageHead title="压测任务" desc="先给结论与关键指标，再给依据与明细。单任务用于验证连通性与单点性能；参数矩阵（任务组）用于容量评估并给出推荐并发。">
      <template #actions>
        <n-button size="small" quaternary @click="go('#/stress-compare')">对比分析</n-button>
        <n-button size="small" quaternary @click="go('#/stress-settings')">压测设置</n-button>
        <StBadge :status="timeInfo ? 'ok' : 'unknown'" :label="timeInfo ? ('时段：' + timeInfo.time_slot) : '时段：未提供'" />
        <StBadge :status="phase === 'running' ? 'running' : 'idle'" :label="phase === 'running' ? '任务运行中' : '空闲'" />
        <StBadge :status="wsReady ? 'ok' : 'warn'" :label="wsReady ? '实时通道已连接' : '轮询降级（2 秒）'" />
        <n-button v-if="phase === 'running'" type="error" size="small" @click="askCancel">紧急停止</n-button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad mb16"><LoadingBlock :rows="4" /></div>

    <div v-if="loadError" class="card card-pad mb16">
      <Callout tone="bad" title="基础数据加载失败">
        原因：{{ loadError }}。建议：确认平台进程仍在运行、端口 8765 可访问后重试。
        <div style="margin-top:8px"><n-button size="small" @click="loadAll">重试</n-button></div>
      </Callout>
    </div>

    <div v-if="!loading && !targets.length" class="card card-pad mb16">
      <Callout tone="warn" title="还没有可压测的模型目标">
        请先到 <a href="#/targets">模型目标</a> 页新增 OpenAI 兼容模型服务后再回来。
      </Callout>
    </div>

    <div class="card card-pad mb16">
      <SectionHead title="压测策略库" desc="策略只保存压测参数（不含模型目标），可直接新增、编辑与复用；点击「套用」填入下方压测配置">
        <template #actions>
          <n-button size="small" quaternary @click="reloadTemplates">刷新</n-button>
          <n-button type="primary" size="small" @click="openNewStrategy">新增压测策略</n-button>
        </template>
      </SectionHead>
      <div v-if="!templates.length" class="small muted">暂无可用压测策略，可点击右上角「新增压测策略」创建。</div>
      <div v-else class="grid g4" style="gap:10px">
        <div v-for="tpl in templates" :key="tpl.id" class="tm template-card strategy-card" style="display:flex;flex-direction:column;gap:7px">
          <div class="flex between" style="gap:6px;align-items:flex-start">
            <span style="font-weight:600;font-size:13px;min-width:0;overflow-wrap:anywhere">{{ tpl.name }}</span>
            <span class="flex" style="gap:4px;flex-shrink:0">
              <span class="badge" :class="tpl.kind === 'group' ? 'badge-purple' : 'badge-info'">{{ tpl.kind === 'group' ? '任务组' : '单任务' }}</span>
              <span class="badge" :class="tpl.builtin ? 'badge-muted' : 'badge-teal'">{{ tpl.builtin ? '内置' : '自定义' }}</span>
            </span>
          </div>
          <div class="small muted template-desc" :title="tpl.description" style="line-height:1.55">{{ tpl.description || '未填写说明' }}</div>
          <div class="small muted strategy-summary" :title="strategySummary(tpl)">{{ strategySummary(tpl) }}</div>
          <div class="flex flex-wrap strategy-actions" style="gap:6px;margin-top:auto">
            <n-button size="tiny" type="primary" secondary :aria-label="'套用策略 ' + tpl.name" @click="applyTemplate(tpl)">套用</n-button>
            <n-button v-if="!tpl.builtin" size="tiny" secondary :aria-label="'编辑策略 ' + tpl.name" @click="openEditStrategy(tpl)">编辑</n-button>
            <n-button size="tiny" secondary :aria-label="'复制策略 ' + tpl.name" @click="openCopyStrategy(tpl)">复制</n-button>
            <n-button v-if="!tpl.builtin" size="tiny" secondary type="error" :aria-label="'删除策略 ' + tpl.name" @click="askDeleteStrategy(tpl)">删除</n-button>
          </div>
        </div>
      </div>
    </div>

    <div class="card card-pad mb16">
      <SectionHead title="压测配置" desc="写操作经本地令牌校验；运行中可随时紧急停止" />

      <div class="stress-config-grid">
        <div class="stress-config-col">
          <div class="segmented" style="display:flex;width:100%">
            <button type="button" style="flex:1" :class="{ active: mode === 'single' }" @click="setMode('single')">单任务</button>
            <button type="button" style="flex:1" :class="{ active: mode === 'group' }" @click="setMode('group')">参数矩阵（任务组）</button>
          </div>

          <div class="flex-col" style="gap:14px">
          <div class="form-row">
            <label>目标 <span style="color:var(--danger)">*</span></label>
            <n-select v-model:value="form.target_id" :options="targetOptions" placeholder="请选择目标" aria-label="选择压测目标" />
            <span v-if="selectedTarget" class="form-hint">
              {{ selectedTarget.base_url }} · {{ selectedTarget.gpu_count }} 卡{{ selectedTarget.gpu_count_confirmed ? '' : '（未确认）' }}
              <template v-if="maxModelLen"> · 最大上下文 {{ maxModelLen }}</template>
            </span>
          </div>

          <div class="form-row">
            <label>任务名称（可选）</label>
            <n-input v-model:value="form.name" placeholder="留空自动命名" :input-props="{ maxlength: 60, 'aria-label': '任务名称（可选）' }" />
          </div>

          <div class="form-row">
            <label>请求模式</label>
            <div class="segmented" style="display:flex;width:100%">
              <button type="button" style="flex:1" :class="{ active: form.stream }" @click="form.stream = true">流式（测 TTFT/TPOT）</button>
              <button type="button" style="flex:1" :class="{ active: !form.stream }" @click="form.stream = false">非流式</button>
            </div>
          </div>

          <div class="form-row">
            <label>命中率场景 <MetricHelp :text="metricHelp.hitTheory" /></label>
            <div class="segmented" style="display:flex;width:100%">
              <button type="button" style="flex:1" :class="{ active: form.cache_scenario === 'cold' }" @click="form.cache_scenario = 'cold'; form.warmup_count = 0">冷缓存</button>
              <button type="button" style="flex:1" :class="{ active: form.cache_scenario === 'hot' }" @click="form.cache_scenario = 'hot'; form.warmup_count = form.warmup_count || 1">热缓存</button>
              <button type="button" style="flex:1" :class="{ active: form.cache_scenario === 'target' }" @click="form.cache_scenario = 'target'; form.warmup_count = form.warmup_count || 1">指定 %</button>
            </div>
            <template v-if="form.cache_scenario === 'target'">
              <div class="flex" style="gap:10px;margin-top:4px;align-items:center">
                <n-slider v-model:value="form.hit_rate" :min="0" :max="100" :step="1" :tooltip="false" style="flex:1" aria-label="理论命中率百分比" />
                <span class="mono small" style="width:44px;text-align:right">{{ form.hit_rate }}%</span>
              </div>
            </template>
            <span class="form-hint">任务组模式下由矩阵「理论命中率档位」决定</span>
          </div>

            <div class="form-grid">
              <div class="form-row">
                <label>输入长度（tokens）</label>
                <n-input-number v-model:value="form.input_tokens" :min="1" :max="inputMaxAllowed || undefined" :disabled="mode === 'group'"
                  style="width:100%" :input-props="{ 'aria-label': '输入长度 tokens' }" />
                <span class="form-hint">{{ mode === 'group' ? '由矩阵档位决定' : '实际值以响应 usage 为准' }}</span>
              </div>
              <div class="form-row">
                <label>max_tokens</label>
                <n-input-number v-model:value="form.max_tokens" :min="1" :max="8192" :disabled="mode === 'group'"
                  style="width:100%" :input-props="{ 'aria-label': '最大输出 tokens' }" />
                <span class="form-hint">{{ mode === 'group' ? '由矩阵档位决定' : '输出上限（ignore_eos 时完整输出）' }}</span>
              </div>
              <div class="form-row">
                <label>temperature</label>
                <n-input-number v-model:value="form.temperature" :min="0" :max="2" :step="0.1"
                  style="width:100%" :input-props="{ 'aria-label': '采样温度' }" />
              </div>
              <div class="form-row">
                <label>Block 大小</label>
                <n-input-number v-model:value="form.block_size" :min="1" :max="256"
                  style="width:100%" :input-props="{ 'aria-label': '缓存 block 大小' }" />
                <span class="form-hint">默认 {{ settings.default_block_size || 16 }}</span>
              </div>
              <div class="form-row">
                <label>预热请求数 <MetricHelp :text="metricHelp.warmup" left /></label>
                <n-input-number v-model:value="form.warmup_count" :min="0" :max="20"
                  style="width:100%" :input-props="{ 'aria-label': '预热请求数' }" />
              </div>
            </div>
          </div>
        </div>

        <div class="stress-config-col">
          <div class="flex-col" style="gap:14px">
            <template v-if="mode === 'single'">
            <div class="divider" style="margin:2px 0"></div>
            <div class="form-grid">
              <div class="form-row">
                <label>并发 <MetricHelp :text="metricHelp.concurrencyStress" left /></label>
                <n-input-number v-model:value="form.concurrency" :min="1" :max="maxConcurrency"
                  style="width:100%" :input-props="{ 'aria-label': '压测并发数' }" />
                <span class="form-hint">1–{{ maxConcurrency }}</span>
              </div>
              <div class="form-row">
                <label>运行规模</label>
                <div class="segmented" style="display:flex;width:100%">
                  <button type="button" style="flex:1" :class="{ active: form.limit_mode === 'duration' }" @click="form.limit_mode = 'duration'">按时长</button>
                  <button type="button" style="flex:1" :class="{ active: form.limit_mode === 'requests' }" @click="form.limit_mode = 'requests'">按请求数</button>
                </div>
              </div>
              <div class="form-row span-2" v-if="form.limit_mode === 'duration'">
                <label>时长（秒）</label>
                <n-input-number v-model:value="form.duration_sec" :min="1" :max="86400"
                  style="width:100%" :input-props="{ 'aria-label': '压测时长秒' }" />
                <div class="flex" style="gap:4px;margin-top:2px">
                  <n-button v-for="v in [10,30,60,300]" :key="v" size="tiny" quaternary @click="form.duration_sec = v">{{ v }}s</n-button>
                </div>
              </div>
              <div class="form-row span-2" v-else>
                <label>请求数上限</label>
                <n-input-number v-model:value="form.total_requests" :min="1" :max="settings.max_stress_requests || 100000"
                  style="width:100%" :input-props="{ 'aria-label': '压测总请求数' }" />
                <span class="form-hint">达到上限即停止（时长按 24 小时兜底，避免提前截断）</span>
              </div>
            </div>
            <Callout v-if="contextExceeded" tone="bad" title="超出最大上下文">
              输入 {{ form.input_tokens }} + max_tokens {{ form.max_tokens }} 超过最大上下文 {{ maxModelLen }}，允许输入上限 {{ inputMaxAllowed }}。
            </Callout>
          </template>

          <template v-else>
            <div class="divider" style="margin:2px 0"></div>
            <div class="form-row">
              <label>矩阵档位（逗号分隔）</label>
              <div class="form-grid">
                <div class="form-row">
                  <label style="font-weight:500">并发档位</label>
                  <n-input v-model:value="matrix.concurrency_text" placeholder="1,4,8,16" :input-props="{ 'aria-label': '并发档位' }" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">输入长度档位</label>
                  <n-input v-model:value="matrix.input_text" placeholder="512,1024" :input-props="{ 'aria-label': '输入长度档位' }" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">输出长度档位</label>
                  <n-input v-model:value="matrix.output_text" placeholder="64" :input-props="{ 'aria-label': '输出长度档位' }" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">理论命中率档位（%）</label>
                  <n-input v-model:value="matrix.hit_text" placeholder="0,80" :input-props="{ 'aria-label': '理论命中率档位' }" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">单档时长（秒）</label>
                  <n-input-number v-model:value="matrix.duration_sec" :min="1" :max="86400"
                    style="width:100%" :input-props="{ 'aria-label': '任务组每档时长秒' }" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">重复次数</label>
                  <n-input-number v-model:value="matrix.repeats" :min="1" :max="3"
                    style="width:100%" :input-props="{ 'aria-label': '任务组重复次数' }" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">冷却（秒）</label>
                  <n-input-number v-model:value="matrix.cooldown_sec" :min="0" :max="600"
                    style="width:100%" :input-props="{ 'aria-label': '任务组档位冷却秒' }" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">失败策略</label>
                  <n-select v-model:value="matrix.fail_strategy" :options="FAIL_STRATEGY_OPTIONS" aria-label="任务组失败策略" />
                </div>
              </div>
            </div>

            <Callout :tone="preview.error ? 'bad' : 'info'" :title="preview.error ? '矩阵预览失败' : '矩阵预览'">
              <template v-if="preview.error">
                原因：{{ preview.error }}。建议：检查并发/输入/输出档位是否为正整数后重试。
                <div style="margin-top:6px"><n-button size="small" @click="runPreview">重试</n-button></div>
              </template>
              <template v-else>
                子任务共 {{ preview.count }} 个 · 预览显示 {{ visibleSpecs.length }} 个
                <template v-if="preview.estimate"> · 预计请求 {{ preview.estimate.requests }} 条 · 预计总时长 {{ fmtDuration(preview.estimate.duration_sec) }}</template>
                <template v-if="preview.estimate"> · 假设单请求 {{ preview.estimate.assumed_latency_sec }} 秒</template>
              </template>
            </Callout>

            <div class="flex between">
              <span class="small muted">档位预览（可移除本次不跑的档位）</span>
              <n-button v-if="preview.removed.length" size="small" quaternary @click="restoreSpecs">恢复已移除 {{ preview.removed.length }} 个</n-button>
            </div>
            <div v-if="preview.loading"><LoadingBlock :rows="2" /></div>
            <div v-else class="flex flex-wrap spec-list">
              <span v-for="s in visibleSpecs" :key="s.label" class="badge badge-muted" style="gap:5px">
                {{ s.label }}
                <span role="button" tabindex="0" style="cursor:pointer;color:var(--danger)" :aria-label="'移除档位 ' + s.label" @click="removeSpec(s)" @keydown.enter.self.prevent="removeSpec(s)" @keydown.space.self.prevent="removeSpec(s)">×</span>
              </span>
              <span v-if="!visibleSpecs.length" class="small muted">全部档位已移除，请恢复或调整矩阵。</span>
            </div>
          </template>

          <div class="form-row">
            <label>图片库（可选，多选后按{{ form.image_mode === 'cycle' ? '轮询' : '随机' }}方式附加）</label>
            <div v-if="images.length" class="flex flex-wrap" style="gap:6px">
              <div v-for="img in images" :key="img.id" class="image-thumb" :class="{ selected: form.image_ids.indexOf(img.id) >= 0 }"
                role="button" tabindex="0" :aria-label="'选择图片 ' + img.filename" :aria-pressed="form.image_ids.indexOf(img.id) >= 0 ? 'true' : 'false'"
                @click="toggleImage(img.id)" @keydown.enter.self.prevent="toggleImage(img.id)" @keydown.space.self.prevent="toggleImage(img.id)" :title="img.filename">
                <img :src="img.url" :alt="img.filename" />
              </div>
            </div>
            <span v-else class="small muted">图片库为空，可到「拨测策略」页上传。</span>
            <div class="flex" style="gap:8px" v-if="images.length">
              <n-select v-model:value="form.image_mode" :options="IMAGE_MODE_OPTIONS" style="width:110px" aria-label="图片模式" />
              <span class="small muted" style="align-self:center">已选 {{ form.image_ids.length }} / {{ settings.max_images_per_request || 4 }} 张</span>
            </div>
          </div>

          <div class="form-row">
            <label>数据集（每行一条，作为唯一后缀来源，可留空）</label>
            <n-input type="textarea" :rows="3" v-model:value="form.dataset_text"
              placeholder="每行一条文本，用于替换默认后缀以贴近真实业务"
              :input-props="{ 'aria-label': '数据集文本' }" />
            <div class="flex" style="gap:8px">
              <n-select v-model:value="form.dataset_mode" :options="DATASET_MODE_OPTIONS" style="width:110px" aria-label="数据集取行模式" />
              <span class="small muted" style="align-self:center">已填 {{ datasetCount }} 行</span>
            </div>
          </div>
          </div>
        </div>

        <div class="stress-config-col">
          <div class="flex-col" style="gap:14px">
            <div class="form-grid">
              <div class="form-row">
                <label>QPS 上限</label>
                <n-input-number v-model:value="form.qps_limit" :min="0" :step="0.5"
                  style="width:100%" :input-props="{ 'aria-label': 'QPS 上限' }" />
                <span class="form-hint">0 表示不限速</span>
              </div>
              <div class="form-row">
                <label>斜坡升温（秒）</label>
                <n-input-number v-model:value="form.ramp_up_sec" :min="0" :max="3600"
                  style="width:100%" :input-props="{ 'aria-label': '爬坡时间秒' }" />
                <span class="form-hint">0 表示直接满并发</span>
              </div>
              <div class="form-row span-2">
                <label>请求超时（秒）</label>
                <n-input-number v-model:value="form.timeout_sec" :min="0" :max="3600"
                  style="width:100%" :input-props="{ 'aria-label': '请求超时秒' }" />
                <span class="form-hint">0 使用目标默认超时</span>
              </div>
            </div>

            <div class="form-row">
              <span class="switch">
                <n-switch v-model:value="form.breaker_enabled" aria-label="自动熔断" />
              <span class="small muted">自动熔断（窗口内成功率 / 错误占比超阈值即自动停止）</span>
            </span>
            <div v-if="form.breaker_enabled" class="form-grid">
              <div class="form-row">
                <label style="font-weight:500">统计窗口（秒）</label>
                <n-input-number v-model:value="form.breaker_window" :min="1" :max="60"
                  style="width:100%" :input-props="{ 'aria-label': '熔断窗口秒' }" />
              </div>
              <div class="form-row">
                <label style="font-weight:500">成功率阈值（%）</label>
                <n-input-number v-model:value="form.breaker_success" :min="1" :max="100"
                  style="width:100%" :input-props="{ 'aria-label': '熔断成功率阈值' }" />
              </div>
              <div class="form-row">
                <label style="font-weight:500">429/5xx/超时占比（%）</label>
                <n-input-number v-model:value="form.breaker_error" :min="0" :max="100"
                  style="width:100%" :input-props="{ 'aria-label': '熔断错误率阈值' }" />
              </div>
              <div class="form-row">
                <label style="font-weight:500">连续连接失败次数</label>
                <n-input-number v-model:value="form.breaker_conn" :min="1" :max="50"
                  style="width:100%" :input-props="{ 'aria-label': '熔断连续失败阈值' }" />
              </div>
            </div>
          </div>

          <span class="switch">
            <n-switch v-model:value="form.ignore_eos" aria-label="忽略 EOS" />
            <span class="small muted">忽略 EOS（ignore_eos，按 max_tokens 完整输出）</span>
          </span>

          <Callout v-if="formError" tone="bad" title="配置未通过校验">{{ formError }}</Callout>

          <Callout tone="info" title="启动摘要">
            <span v-if="mode === 'single'">
              并发 {{ form.concurrency }} · {{ form.limit_mode === 'duration' ? form.duration_sec + ' 秒' : form.total_requests + ' 请求' }}
              · QPS 上限 {{ Number(form.qps_limit) > 0 ? form.qps_limit : '不限' }}
              · 场景 {{ scenarioLabel(form.cache_scenario) }}
            </span>
            <span v-else>
              子任务共 {{ preview.count }} 个 · 单档 {{ matrix.duration_sec }} 秒 · 冷却 {{ matrix.cooldown_sec }} 秒
              <template v-if="preview.estimate"> · 预计请求 {{ preview.estimate.requests }} 条 · 总时长 {{ fmtDuration(preview.estimate.duration_sec) }}</template>
            </span>
          </Callout>

          <n-button type="primary" size="large" style="width:100%" @click="askStart" :disabled="phase === 'running' || !form.target_id">
            {{ phase === 'running' ? '已有任务运行中' : (mode === 'group' ? '启动任务组' : '启动压测') }}
          </n-button>
          </div>
        </div>
      </div>
    </div>

    <div class="dial-result">
        <div v-if="phase === 'running'" class="flex-col" style="gap:16px">
          <div class="card card-pad" style="position:sticky;top:8px;z-index:20">
            <SectionHead :title="currentKind === 'group' ? '任务组运行中' : '压测任务运行中'"
              :desc="activeMeta.name + (activeMeta.target ? ' · ' + activeMeta.target : '') + (activeMeta.currentLabel ? ' · 当前子任务：' + activeMeta.currentLabel : '')">
              <template #actions>
                <StBadge status="running" label="实时" />
                <StBadge :status="wsReady ? 'ok' : 'warn'" :label="wsReady ? 'WebSocket 已连接' : '轮询降级（2 秒）'" />
                <n-button type="error" size="small" @click="askCancel">紧急停止</n-button>
              </template>
            </SectionHead>
            <div class="flex between small muted mb8">
              <span>已运行 {{ fmtDuration(runMetrics.elapsed) }} · 尝试 {{ runMetrics.attempts || 0 }} 次 · 成功 {{ runMetrics.successCount || 0 }} 次</span>
              <span class="mono">{{ runMetrics.progress == null ? '—' : fmtNum(runMetrics.progress, 1) + '%' }}</span>
            </div>
            <div class="hit-track"><div class="hit-fill theory" :style="{ width: Math.max(0, Math.min(100, runMetrics.progress || 0)) + '%' }"></div></div>
            <div v-if="currentKind === 'group'" class="small muted mt8">子任务进度 {{ activeMeta.finished }} / {{ activeMeta.total }}</div>
            <div class="small muted mt8">取消按钮固定在页面顶部，长任务可最小化到底部后台任务条继续观察。</div>
          </div>

          <Callout v-if="circuitInfo" tone="bad" title="自动熔断已触发">
            {{ circuitInfo.reason }}（窗口 {{ circuitInfo.window_sec }} 秒，成功率 {{ circuitInfo.success_rate }}%，风险占比 {{ circuitInfo.risky_ratio }}%）
          </Callout>
          <Callout v-if="!sampleEnough" tone="warn" title="样本量不足">
            当前样本量低于 {{ minSample }} 条，分位数仅供参考；少量样本下延迟与吞吐波动较大。
          </Callout>

          <div class="card card-pad">
            <SectionHead title="关键指标" desc="实时口径：最近 1 秒桶；显示「—」表示目标未提供该指标，不等于 0" />
            <div class="kpi-grid">
              <Kpi v-for="k in liveKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
            </div>
            <details class="adv mt12">
              <summary>更多实时指标（TPOT P95 / 每卡吞吐 / 当前并发）</summary>
              <div class="adv-body">
                <div class="table-wrap">
                  <table class="table dense">
                    <thead><tr><th>指标</th><th class="num">当前值</th><th>口径</th></tr></thead>
                    <tbody>
                      <tr>
                        <td>TPOT P95 <MetricHelp :text="metricHelp.tpot" left /></td>
                        <td class="num">{{ runMetrics.tpotP95 == null ? '—' : fmtMs(runMetrics.tpotP95) }}</td>
                        <td class="small muted">{{ runMetrics.tpotP95 == null ? '未提供（最近 1 秒桶无样本）' : '最近 1 秒桶' }}</td>
                      </tr>
                      <tr>
                        <td>每卡吞吐 <MetricHelp :text="metricHelp.perGpu" left /></td>
                        <td class="num">{{ runMetrics.perGpu == null ? '—' : fmtNum(runMetrics.perGpu, 1) + ' tok/s' }}</td>
                        <td class="small muted">{{ runMetrics.gpuCount }} 卡归一</td>
                      </tr>
                      <tr>
                        <td>当前并发</td>
                        <td class="num">{{ runMetrics.concurrency == null ? '—' : runMetrics.concurrency }}</td>
                        <td class="small muted">{{ runMetrics.concurrency == null ? '未提供' : '当前子任务配置' }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </div>

          <div class="card card-pad">
            <SectionHead title="错误分类" :desc="'已采集窗口内失败 ' + errorTotal + ' 条'" />
            <div v-if="!errorRows.length" class="small muted">当前窗口内没有失败请求。</div>
            <div v-else class="table-wrap">
              <table class="table dense">
                <thead><tr><th>错误类型</th><th class="num">次数</th><th class="num">占比</th></tr></thead>
                <tbody>
                  <tr v-for="r in errorRows" :key="r.key">
                    <td>{{ r.label }}</td>
                    <td class="num">{{ r.count }}</td>
                    <td class="num">{{ errorTotal ? fmtNum(r.count / errorTotal * 100, 1) + '%' : '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="grid g2">
            <div class="card card-pad">
              <SectionHead title="每秒 QPS 与成功率" />
              <ChartBox v-if="throughputOption" :option="throughputOption" height="230px" />
              <EmptyState v-else title="等待首批样本" desc="第一秒桶产生后开始绘制曲线。" />
            </div>
            <div class="card card-pad">
              <SectionHead title="TTFT / TPOT P95 与实际命中率" />
              <ChartBox v-if="latencyOption" :option="latencyOption" height="230px" />
              <EmptyState v-else title="等待首批样本" desc="第一秒桶产生后开始绘制曲线。" />
            </div>
          </div>

          <div v-if="currentKind === 'group'" class="card card-pad">
            <SectionHead title="子任务进度" desc="按矩阵顺序串行执行，失败策略见配置">
              <template #actions><StBadge status="unknown" :label="groupChildren.length + ' 个'" /></template>
            </SectionHead>
            <div class="flex-col child-list">
              <div v-for="c in groupChildren" :key="c.id" class="flex between" style="gap:10px;padding:5px 0;border-bottom:1px dashed var(--border)">
                <div style="min-width:0">
                  <div class="small" style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{ c.name }}</div>
                  <div class="small muted">并发 {{ c.concurrency }} · 输入 {{ c.input_tokens }} · 输出 {{ c.max_tokens }} · 命中 {{ c.hit_rate }}%</div>
                </div>
                <div class="right nowrap">
                  <StBadge :status="badgeStatus(c.status)" />
                  <div class="small muted mono" style="margin-top:2px">{{ c.progress_pct == null ? '—' : fmtNum(c.progress_pct, 0) + '%' }}</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-else-if="phase === 'finished' && detailLoading && !detail" class="card card-pad">
          <LoadingBlock :rows="4" />
        </div>

        <div v-else-if="phase === 'finished' && detailError && !detail" class="card card-pad">
          <Callout tone="bad" title="任务详情加载失败">
            原因：{{ detailError }}。建议：确认平台进程仍在运行后重试；若持续失败，请到「报告」页刷新该任务。
            <div style="margin-top:8px"><n-button size="small" @click="reloadDetail">重试</n-button></div>
          </Callout>
        </div>

        <div v-else-if="phase === 'finished' && detail" class="flex-col" style="gap:16px">
          <div class="card card-pad">
            <SectionHead :title="detail.kind === 'group' ? '任务组报告' : '压测报告'"
              :desc="detail.name + ' · ' + detail.target_name + ' · 结束于 ' + fmtTime(detail.finished_at || detail.created_at) + '（本地时间）'">
              <template #actions>
                <StBadge :status="badgeStatus(detail.status)" />
                <StBadge status="unknown" :label="detail.time_slot || '未知时段'" />
                <StBadge v-if="detail.sample_sufficient === false" status="warn" label="样本量不足" />
                <StBadge v-if="detail.degraded" status="warn" label="桶级降级聚合" />
                <StBadge v-if="detail.circuit_breaker && detail.circuit_breaker.triggered" status="error" label="已熔断" />
              </template>
            </SectionHead>

            <Callout :tone="detail.kind === 'group' ? 'info' : (detail.sample_sufficient === false ? 'warn' : 'info')" title="结论">
              {{ conclusionText }}
            </Callout>

            <div class="kpi-grid mt12" v-if="detail.kind === 'group' ? groupKpis.length : detailKpis.length">
              <Kpi v-for="k in (detail.kind === 'group' ? groupKpis : detailKpis)" :key="k.label"
                :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
            </div>

            <div class="flex flex-wrap mt12" style="gap:6px">
              <n-button size="small" type="primary" @click="downloadReport('html')">下载 HTML 报告</n-button>
              <n-button size="small" @click="downloadReport('csv')">下载 CSV</n-button>
              <n-button size="small" @click="copyReportPath">复制报告路径</n-button>
              <n-button size="small" v-if="recommendationText" @click="copyRecommendation">一键复制推荐结论</n-button>
              <n-button size="small" @click="askRerun">复跑</n-button>
              <n-button size="small" @click="fillFromDetail">按此配置新建</n-button>
            </div>
            <div v-if="reportInfo" class="small muted mono mt8" style="word-break:break-all">报告路径：{{ reportInfo.html_path }}</div>
            <Callout v-if="detail.circuit_breaker && detail.circuit_breaker.triggered" tone="bad" title="本次任务被自动熔断终止" class="mt12">
              {{ detail.circuit_breaker.reason }}
            </Callout>
            <Callout v-if="detail.error_message" tone="warn" title="任务异常信息" class="mt12">{{ detail.error_message }}</Callout>
          </div>

          <div class="card card-pad" v-if="errorRows.length">
            <SectionHead title="错误分类" :desc="'失败合计 ' + errorTotal + ' 条；按类型归类，用于定位限流、超时与目标异常'" />
            <div class="table-wrap">
              <table class="table dense">
                <thead><tr><th>错误类型</th><th class="num">次数</th><th class="num">占比</th><th>样例信息</th></tr></thead>
                <tbody>
                  <tr v-for="r in errorRows" :key="r.key">
                    <td>{{ r.label }}</td>
                    <td class="num">{{ r.count }}</td>
                    <td class="num">{{ errorTotal ? fmtNum(r.count / errorTotal * 100, 1) + '%' : '—' }}</td>
                    <td class="small muted">{{ r.message || '未提供' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="card card-pad" v-if="detail.diagnostics && detail.diagnostics.length">
            <SectionHead title="依据 · 诊断结论" desc="按严重程度排序；每条给出判定依据" />
            <div class="flex-col" style="gap:8px">
              <Callout v-for="(d, i) in detail.diagnostics" :key="i" :tone="diagClass(diagSeverity(d))" :title="diagTitle(d) + '（' + sevLabel(diagSeverity(d)) + '）'">
                <div v-if="diagDetailText(d)" class="small" style="margin-top:3px">{{ diagDetailText(d) }}</div>
              </Callout>
            </div>
          </div>

          <div class="card card-pad" v-if="summaryRows.length">
            <details class="adv">
              <summary>明细 · 指标汇总表（{{ detail.gpu_count || 1 }} 卡）</summary>
              <div class="adv-body">
                <div class="small muted mb8">分位数基于成功且非空样本（nearest-rank）；命中率主口径为响应 usage.cached_tokens；显示「—」表示未提供。</div>
                <div class="table-wrap">
                  <table class="table dense">
                    <thead><tr><th>指标</th><th class="num">数值</th><th>说明</th></tr></thead>
                    <tbody>
                      <tr v-for="row in summaryRows" :key="row.label">
                        <td class="nowrap">{{ row.label }} <MetricHelp v-if="row.help" :text="row.help" left /></td>
                        <td class="num mono">{{ row.value }}</td>
                        <td class="small muted">{{ row.sub }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </div>

          <div class="card card-pad" v-if="detail.kind !== 'group'">
            <details class="adv">
              <summary>明细 · 每秒曲线（QPS / TTFT P95 / 实际命中率）</summary>
              <div class="adv-body">
                <ChartBox v-if="throughputOption" :option="throughputOption" height="240px" />
                <EmptyState v-else title="无时间序列数据" desc="该任务没有可绘制的秒桶样本。" />
                <ChartBox v-if="latencyOption" :option="latencyOption" height="240px" style="margin-top:8px" />
              </div>
            </details>
          </div>

          <template v-if="detail.kind === 'group'">
            <div class="card card-pad">
              <SectionHead title="依据 · 分组曲线" desc="每卡吞吐 / QPS / TTFT P95 随并发的变化；拐点即扩容收益下降处" />
              <ChartBox v-if="groupCurveOption" :option="groupCurveOption" height="270px" />
              <EmptyState v-else title="暂无可绘制的分组曲线" desc="子任务缺少有效样本或全部失败时无法绘制。" />
              <Callout v-if="recommendationText" tone="info" title="推荐依据与建议" class="mt12">
                <div style="white-space:pre-line">{{ recommendationText }}</div>
              </Callout>
            </div>

            <div class="card card-pad">
              <SectionHead title="参数矩阵" desc="高亮行为推荐档位；样本不足的档位已标注且不参与推荐">
                <template #actions><StBadge status="unknown" :label="matrixRows.length + ' 个档位'" /></template>
              </SectionHead>
              <div class="table-wrap" v-if="matrixRows.length">
                <table class="table dense">
                  <thead>
                    <tr>
                      <th>档位</th><th>推荐</th><th>状态</th><th class="num">并发</th><th class="num">成功率</th><th class="num">QPS</th>
                      <th class="num">每卡吞吐</th><th class="num">TTFT P95</th><th class="num">TPOT P95</th><th class="num">实际命中</th><th class="num">样本</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="r in matrixRows" :key="r.id" :class="{ selected: r.recommended }">
                      <td>
                        <div class="small cell-strong">{{ r.label }}</div>
                        <div class="small muted">输入 {{ r.input_tokens }} · 输出 {{ r.max_tokens }} · 命中 {{ r.hit_rate }}%</div>
                      </td>
                      <td>
                        <span v-if="!r.tags.length" class="small muted">—</span>
                        <span v-for="t in r.tags" :key="t.key" class="st" :class="t.cls" style="margin-right:4px">{{ t.label }}</span>
                      </td>
                      <td><StBadge :status="badgeStatus(r.status)" /></td>
                      <td class="num">{{ r.concurrency == null ? '—' : r.concurrency }}</td>
                      <td class="num">{{ fmtPct(r.success_rate, 1) }}</td>
                      <td class="num">{{ fmtNum(r.qps, 2) }}</td>
                      <td class="num">{{ r.per_gpu_gen_tps == null ? '—' : fmtNum(r.per_gpu_gen_tps, 1) + ' tok/s' }}</td>
                      <td class="num">{{ fmtMs(r.ttft_p95_ms) }}</td>
                      <td class="num">{{ fmtMs(r.tpot_p95_ms) }}</td>
                      <td class="num">{{ fmtPct(r.actual_hit_rate, 1) }}</td>
                      <td class="num">
                        <span :class="r.sample_sufficient ? '' : 'muted'">{{ r.sample_count == null ? '—' : r.sample_count }}</span>
                        <StBadge v-if="!r.sample_sufficient" status="warn" label="不足" style="margin-left:4px" />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <EmptyState v-else title="暂无子任务结果" desc="任务组子任务尚未落库，请稍后刷新。" />
            </div>
          </template>

          <div class="card card-pad">
            <details class="adv">
              <summary>明细 · 服务端指标前后对比（请求前后各抓取一次 /metrics，2 秒超时）</summary>
              <div class="adv-body">
                <div class="flex between mb8">
                  <span class="small muted">缺失指标显示「—」，不做推断。</span>
                  <StBadge :status="serverAvailable ? 'ok' : 'unknown'" :label="serverAvailable ? '已采集' : '不可用'" />
                </div>
                <Callout v-if="!serverAvailable" tone="info" title="未获取到服务端指标">
                  可能未启用 /metrics 或目标不支持。建议：在目标服务启动参数中开启 metrics 后重跑任务。
                </Callout>
                <div v-else class="table-wrap">
                  <table class="table dense">
                    <thead><tr><th>指标</th><th class="num">请求前</th><th class="num">请求后</th><th class="num">变化</th></tr></thead>
                    <tbody>
                      <tr v-for="r in serverRows" :key="r.key">
                        <td class="nowrap">{{ r.label }}</td>
                        <td class="num">{{ fmtNum(r.before, 2) }}</td>
                        <td class="num">{{ fmtNum(r.after, 2) }}</td>
                        <td class="num">{{ r.delta == null ? '—' : fmtNum(r.delta, 2) }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <details class="adv mt12" v-if="serverAvailable && (serverHistRows.length || serverGroupRows.length || serverFamilyRows.length)">
                  <summary>全量指标明细（直方图分位数、分组与指标族）</summary>
                  <div class="adv-body flex-col" style="gap:12px">
                    <div v-if="serverCacheText" class="small muted">cache_config：{{ serverCacheText }}</div>
                    <div v-for="(g, i) in serverGroupRows" :key="i" class="small"><b>{{ g.label }}：</b>{{ g.text }}</div>
                    <div v-if="serverHistRows.length" class="table-wrap">
                      <table class="table dense">
                        <thead><tr><th>直方图（压测后）</th><th class="num">均值</th><th class="num">P50</th><th class="num">P95</th><th class="num">P99</th><th class="num">样本</th></tr></thead>
                        <tbody>
                          <tr v-for="h in serverHistRows" :key="h.name">
                            <td class="mono small">{{ h.name }}</td>
                            <td class="num">{{ fmtNum(h.avg, 4) }}</td>
                            <td class="num">{{ fmtNum(h.p50, 4) }}</td>
                            <td class="num">{{ fmtNum(h.p95, 4) }}</td>
                            <td class="num">{{ fmtNum(h.p99, 4) }}</td>
                            <td class="num">{{ fmtNum(h.count, 0) }}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div v-if="serverFamilyRows.length" class="table-wrap family-scroll">
                      <table class="table dense">
                        <thead><tr><th>其余指标族</th><th>类型</th><th class="num">样本</th><th class="num">合计</th><th class="num">均值</th><th class="num">最大</th></tr></thead>
                        <tbody>
                          <tr v-for="f in serverFamilyRows" :key="f.name">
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
                    <div class="small muted">服务端 /metrics 原样解析（实例级口径，可能包含其他业务流量）；缺失项显示 —。</div>
                  </div>
                </details>
              </div>
            </details>
          </div>
        </div>

        <div v-else class="card result-placeholder">
          <div class="ph-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 17 L9 10 L13 13 L20 5"/><path d="M4 20h16"/></svg>
          </div>
          <h3>准备开始一轮压测</h3>
          <p>压测会持续向目标施压并采样，运行结束后自动生成诊断、SLO 判定与 HTML/CSV 报告。建议先用低并发短时长确认连通性，再做容量矩阵。</p>
          <div class="section-steps mt20">
            <div class="step">
              <div class="step-num">1</div>
              <div class="step-title">在策略库套用或新增策略</div>
              <div class="step-desc">先选目标，再在压测策略库套用压测策略或新增策略；单任务填并发，任务组填矩阵</div>
            </div>
            <div class="step">
              <div class="step-num">2</div>
              <div class="step-title">确认摘要后启动</div>
              <div class="step-desc">启动前二次确认并发、QPS 与预计规模，运行中可紧急停止</div>
            </div>
            <div class="step">
              <div class="step-num">3</div>
              <div class="step-title">查看诊断与报告</div>
              <div class="step-desc">结束后查看最佳并发、最大安全并发与吞吐拐点，可导出报告</div>
            </div>
          </div>
          <Callout tone="info" title="实时通道说明" class="mt20">
            实时数据来自 WebSocket（断线 2 秒自动重连），断线期间降级为每 2 秒轮询任务详情，同一任务不会重复启动。
          </Callout>
        </div>
      </div>

    <Modal v-if="strategyModal.open" size="wide"
      :title="strategyModal.id ? '编辑压测策略' : '新增压测策略'"
      subtitle="策略只保存压测参数（不含模型目标），可直接在压测任务页套用"
      @close="closeStrategyModal">
      <div class="flex-col" style="gap:14px">
        <div class="form-grid">
          <div class="form-row">
            <label>策略名称 <span style="color:var(--danger)">*</span></label>
            <n-input v-model:value="strategyModal.name" :maxlength="60" show-count placeholder="例如：512 输入 · 冷缓存 · 并发 4"
              :input-props="{ 'aria-label': '压测策略名称' }" />
          </div>
          <div class="form-row">
            <label>策略类型</label>
            <div class="segmented" style="display:flex;width:100%">
              <button type="button" style="flex:1" :class="{ active: strategyModal.kind === 'single' }" @click="strategyModal.kind = 'single'">单任务</button>
              <button type="button" style="flex:1" :class="{ active: strategyModal.kind === 'group' }" @click="strategyModal.kind = 'group'">任务组</button>
            </div>
            <span class="form-hint">{{ strategyModal.kind === 'group' ? '参数矩阵：按并发/输入/输出/命中档位批量压测' : '单任务：固定并发与输入/输出/缓存场景' }}</span>
          </div>
        </div>

        <div class="form-row">
          <label>说明（可选）</label>
          <n-input v-model:value="strategyModal.description" :maxlength="200" show-count placeholder="用途、适用场景备注等"
            :input-props="{ 'aria-label': '压测策略说明' }" />
        </div>

        <template v-if="strategyModal.kind === 'single'">
          <div class="form-grid">
            <div class="form-row">
              <label>并发</label>
              <n-input-number v-model:value="strategyDraft.single.concurrency" :min="1" :max="maxConcurrency"
                style="width:100%" :input-props="{ 'aria-label': '策略并发数' }" />
              <span class="form-hint">1–{{ maxConcurrency }}</span>
            </div>
            <div class="form-row">
              <label>时长（秒）</label>
              <n-input-number v-model:value="strategyDraft.single.duration_sec" :min="1" :max="86400"
                style="width:100%" :input-props="{ 'aria-label': '策略压测时长秒' }" />
            </div>
            <div class="form-row">
              <label>输入长度（tokens）</label>
              <n-input-number v-model:value="strategyDraft.single.input_tokens" :min="1" :max="1000000"
                style="width:100%" :input-props="{ 'aria-label': '策略输入长度 tokens' }" />
            </div>
            <div class="form-row">
              <label>max_tokens</label>
              <n-input-number v-model:value="strategyDraft.single.max_tokens" :min="1" :max="8192"
                style="width:100%" :input-props="{ 'aria-label': '策略最大输出 tokens' }" />
            </div>
            <div class="form-row">
              <label>缓存场景</label>
              <div class="segmented" style="display:flex;width:100%">
                <button type="button" style="flex:1" :class="{ active: strategyDraft.single.cache_scenario === 'cold' }" @click="setDraftScenario('cold')">冷缓存</button>
                <button type="button" style="flex:1" :class="{ active: strategyDraft.single.cache_scenario === 'hot' }" @click="setDraftScenario('hot')">热缓存</button>
                <button type="button" style="flex:1" :class="{ active: strategyDraft.single.cache_scenario === 'target' }" @click="setDraftScenario('target')">指定 %</button>
              </div>
            </div>
            <div class="form-row">
              <label>QPS 上限</label>
              <n-input-number v-model:value="strategyDraft.single.qps_limit" :min="0" :step="0.5"
                style="width:100%" :input-props="{ 'aria-label': '策略 QPS 上限' }" />
              <span class="form-hint">0 表示不限速</span>
            </div>
            <div v-if="strategyDraft.single.cache_scenario === 'target'" class="form-row span-2">
              <label>理论命中率（0–100）</label>
              <div class="flex" style="gap:10px;align-items:center">
                <n-slider v-model:value="strategyDraft.single.hit_rate" :min="0" :max="100" :step="1" :tooltip="false"
                  style="flex:1" aria-label="策略理论命中率百分比" />
                <span class="mono small" style="width:44px;text-align:right">{{ strategyDraft.single.hit_rate }}%</span>
              </div>
            </div>
            <div class="form-row">
              <label>预热请求数</label>
              <n-input-number v-model:value="strategyDraft.single.warmup_count" :min="0" :max="20"
                style="width:100%" :input-props="{ 'aria-label': '策略预热请求数' }" />
            </div>
            <div class="form-row">
              <label>Block 大小</label>
              <n-input-number v-model:value="strategyDraft.single.block_size" :min="1" :max="256"
                style="width:100%" :input-props="{ 'aria-label': '策略缓存 block 大小' }" />
            </div>
            <div class="form-row">
              <label>temperature</label>
              <n-input-number v-model:value="strategyDraft.single.temperature" :min="0" :max="2" :step="0.1"
                style="width:100%" :input-props="{ 'aria-label': '策略采样温度' }" />
            </div>
            <div class="form-row">
              <label>请求模式</label>
              <div class="segmented" style="display:flex;width:100%">
                <button type="button" style="flex:1" :class="{ active: strategyDraft.single.stream }" @click="strategyDraft.single.stream = true">流式</button>
                <button type="button" style="flex:1" :class="{ active: !strategyDraft.single.stream }" @click="strategyDraft.single.stream = false">非流式</button>
              </div>
            </div>
            <div class="form-row">
              <label>忽略 EOS</label>
              <span class="switch">
                <n-switch v-model:value="strategyDraft.single.ignore_eos" aria-label="策略忽略 EOS" />
                <span class="small muted">按 max_tokens 完整输出</span>
              </span>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="form-grid">
            <div class="form-row">
              <label>并发档位（逗号分隔）</label>
              <n-input v-model:value="strategyDraft.group.concurrency_text" placeholder="1,4,8,16"
                :input-props="{ 'aria-label': '策略并发档位' }" />
            </div>
            <div class="form-row">
              <label>输入长度档位（逗号分隔）</label>
              <n-input v-model:value="strategyDraft.group.input_text" placeholder="512,1024"
                :input-props="{ 'aria-label': '策略输入长度档位' }" />
            </div>
            <div class="form-row">
              <label>输出长度档位（逗号分隔）</label>
              <n-input v-model:value="strategyDraft.group.output_text" placeholder="64"
                :input-props="{ 'aria-label': '策略输出长度档位' }" />
            </div>
            <div class="form-row">
              <label>理论命中率档位（%，逗号分隔）</label>
              <n-input v-model:value="strategyDraft.group.hit_text" placeholder="0,80"
                :input-props="{ 'aria-label': '策略理论命中率档位' }" />
            </div>
            <div class="form-row">
              <label>单档时长（秒）</label>
              <n-input-number v-model:value="strategyDraft.group.duration_sec" :min="1" :max="86400"
                style="width:100%" :input-props="{ 'aria-label': '策略单档时长秒' }" />
            </div>
            <div class="form-row">
              <label>重复次数（1–3）</label>
              <n-input-number v-model:value="strategyDraft.group.repeats" :min="1" :max="3"
                style="width:100%" :input-props="{ 'aria-label': '策略重复次数' }" />
            </div>
            <div class="form-row">
              <label>冷却（秒）</label>
              <n-input-number v-model:value="strategyDraft.group.cooldown_sec" :min="0" :max="600"
                style="width:100%" :input-props="{ 'aria-label': '策略档位冷却秒' }" />
            </div>
            <div class="form-row">
              <label>失败策略</label>
              <n-select v-model:value="strategyDraft.group.fail_strategy" :options="FAIL_STRATEGY_OPTIONS" aria-label="策略失败策略" />
            </div>
          </div>
        </template>

        <Callout v-if="strategyError" tone="bad" title="压测策略无法保存">{{ strategyError }}</Callout>
      </div>
      <template #footer>
        <n-button @click="closeStrategyModal" :disabled="strategyModal.saving">取消</n-button>
        <n-button type="primary" @click="submitStrategy" :loading="strategyModal.saving" :disabled="strategyModal.saving">
          {{ strategyModal.id ? '保存修改' : '保存策略' }}
        </n-button>
      </template>
    </Modal>

    <ConfirmDialog v-if="delStrategy.open" title="删除压测策略" danger :loading="delStrategy.loading" confirm-text="确认删除"
      :message="delStrategy.template ? ('确定删除压测策略「' + delStrategy.template.name + '」吗？已启动的任务不受影响，删除后不可恢复。') : ''"
      @cancel="delStrategy.open = false" @confirm="confirmDeleteStrategy" />

    <ConfirmDialog v-if="confirmState.open" :title="confirmState.title" :message="confirmState.message"
      :danger="confirmState.danger" :loading="confirmState.loading"
      :confirm-text="confirmState.kind === 'cancel' ? '确认停止' : (confirmState.kind === 'rerun' ? '确认复跑' : '确认启动')"
      @cancel="confirmState.open = false" @confirm="confirmOk" />
  </div>
</template>

<style scoped>
.spec-list { gap: 5px; max-height: 132px; overflow-y: auto; }
.child-list { gap: 6px; max-height: 320px; overflow-y: auto; }
.family-scroll { max-height: 240px; overflow-y: auto; }
.strategy-card { min-height: 168px; }
.strategy-summary { line-height: 1.5; color: var(--text-2); word-break: break-word; }
.strategy-actions { margin-top: auto; }
.stress-config-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: start; }
.stress-config-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.stress-config-col .form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 14px; }
@media (max-width: 1180px) {
  .stress-config-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 860px) {
  .stress-config-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 620px) {
  .stress-config-col .form-grid { grid-template-columns: minmax(0, 1fr); }
}
/* 低视口下取消嵌套滚动，交给页面整体滚动 */
@media (max-height: 720px) {
  .spec-list,
  .child-list,
  .family-scroll { max-height: none; overflow-y: visible; }
}
</style>
