<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { NButton, NCheckbox, NInput, NInputNumber, NSelect, NSwitch, NRadioGroup, NRadio, NRadioButton } from 'naive-ui';
import { api } from '../api';
import { toast } from '../store';
import { Modal, ConfirmDialog, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { Kpi, PageHead, MoreActions, SectionHead, FilterBar, StBadge, Callout, Drawer } from '../ui.js';
import {
  fmtMs, fmtNum, fmtPct, fmtLocalTime, errorText, parseHeadersText, headersToText, metricHelp,
} from '../utils';
import { useSeq } from '../composables';

const props = defineProps<{ query?: Record<string, any> }>();

const DEFAULT_SLO = {
  success_rate_min: 95, ttft_p95_ms: 3000, tpot_p95_ms: 120, e2e_p95_ms: 15000,
  kv_cache_usage_max: 0.9, queue_max: 10, consecutive_fail_threshold: 3,
};

const VIEW_KEY = 'mh.targetsView';

const STATUS_FILTER_OPTIONS = [
  { label: '全部状态', value: 'all' },
  { label: '最近拨测成功', value: 'success' },
  { label: '部分成功', value: 'partial' },
  { label: '失败', value: 'failed' },
  { label: '待拨测', value: 'idle' },
  { label: '未探测', value: 'unprobed' },
];

const VISION_OPTIONS = [
  { label: '未探测', value: '' },
  { label: '支持', value: 'true' },
  { label: '不支持', value: 'false' },
];

// 后端 /api/providers 不可用时的内置兜底，保证表单始终可切换接入类型
const PROVIDER_FALLBACK = [
  { key: 'auto', label: '自动识别', description: '根据 Base URL 与探测结果自动判断引擎类型', base_url_example: 'http://127.0.0.1:8000/v1', model_example: 'Qwen/Qwen2.5-7B-Instruct', supports_metrics: true, metrics_enabled_default: true },
  { key: 'vllm', label: 'vLLM', description: 'vLLM OpenAI 兼容服务，支持 /metrics、/tokenize 与 ignore_eos', base_url_example: 'http://127.0.0.1:8000/v1', model_example: 'Qwen/Qwen2.5-7B-Instruct', supports_metrics: true, metrics_enabled_default: true },
  { key: 'sglang', label: 'SGLang', description: 'SGLang OpenAI 兼容服务，支持 /metrics 与 /tokenize', base_url_example: 'http://127.0.0.1:30000/v1', model_example: 'Qwen/Qwen2.5-7B-Instruct', supports_metrics: true, metrics_enabled_default: true },
  { key: 'ollama', label: 'Ollama', description: 'Ollama 本地模型服务（OpenAI 兼容入口），无 /metrics 与 /tokenize', base_url_example: 'http://127.0.0.1:11434/v1', model_example: 'qwen2.5:7b', supports_metrics: false, metrics_enabled_default: false },
  { key: 'openai', label: 'OpenAI 官方', description: 'OpenAI 官方 API，仅使用标准 Chat Completions 能力', base_url_example: 'https://api.openai.com/v1', model_example: 'gpt-4o-mini', supports_metrics: false, metrics_enabled_default: false },
  { key: 'deepseek', label: 'DeepSeek', description: 'DeepSeek 官方 API，缓存命中字段为 prompt_cache_hit_tokens', base_url_example: 'https://api.deepseek.com/v1', model_example: 'deepseek-chat', supports_metrics: false, metrics_enabled_default: false },
  { key: 'custom', label: '自定义（OpenAI 兼容）', description: '任意 OpenAI 兼容服务（如 One-API、LM Studio、云厂商托管接口）', base_url_example: 'https://example.com/v1', model_example: 'your-model', supports_metrics: true, metrics_enabled_default: true },
];

function emptyForm() {
  return {
    provider: 'auto',
    name: '', base_url: '', model: '', api_key: '', clear_api_key: false,
    timeout_sec: 60, metrics_enabled: true, metrics_url: '', tls_verify: true, ca_cert_path: '',
    extra_headers_text: '', gpu_count: null, gpu_model: '', vram_per_gpu_gb: null, tensor_parallel: 1,
    quantization: '', max_model_len: null, vision_supported: '', notes: '',
    slo: { ...DEFAULT_SLO },
  };
}

function hasNum(v: any): boolean {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

// 后端返回 naive 本地时间；带时区的时间统一换算为本机时间（实现见 utils.fmtLocalTime）
const fmtLocal = fmtLocalTime;

function readView(): string {
  try { return window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'; } catch (e) { return 'cards'; }
}
function writeView(v: string) {
  try { window.localStorage.setItem(VIEW_KEY, v); } catch (e) { /* 忽略：仅影响持久化 */ }
}

const loading = ref(true);
const error = ref('');
const targets = ref<any[]>([]);
const probingId = ref('');
const visionId = ref('');
const diagId = ref('');
const cloningId = ref('');

const viewMode = ref(readView());
const keyword = ref('');
const statusFilter = ref('all');
const selectedIds = ref<string[]>([]);
const batch = reactive({ running: false, done: 0, total: 0, ok: 0, fail: 0 });

const editor = reactive<any>({ open: false, mode: 'create', id: '', saving: false, gpuTouched: false });
const form = reactive<any>(emptyForm());
const formErrors = reactive<Record<string, string>>({ name: '', base_url: '', model: '' });
const delState = reactive<any>({ open: false, target: null, loading: false });
const providers = ref<any[]>(PROVIDER_FALLBACK.slice());

const providerMap = computed<Record<string, any>>(() => {
  const map: Record<string, any> = {};
  providers.value.forEach((p: any) => { map[p.key] = p; });
  return map;
});
const selectedProfile = computed(() => providerMap.value[form.provider] || providerMap.value.auto || PROVIDER_FALLBACK[0]);

async function loadProviders() {
  try {
    const res: any = await api.get('/api/providers');
    const items = (res && res.items) || [];
    if (items.length) providers.value = items;
  } catch (e) {
    /* 使用内置预设兜底 */
  }
}

// 切换接入类型：按预设填充示例地址 / 模型与 metrics 默认开关（不覆盖已手填的同类型内容）
function applyProvider(key: string) {
  const prev = providerMap.value[form.provider];
  const next = providerMap.value[key] || PROVIDER_FALLBACK[0];
  form.provider = next.key;
  if (next.key === 'auto') return;
  const curUrl = (form.base_url || '').trim();
  const curModel = (form.model || '').trim();
  const prevUrl = prev ? prev.base_url_example : '';
  const prevModel = prev ? prev.model_example : '';
  if (!curUrl || curUrl === prevUrl) form.base_url = next.base_url_example;
  if (!curModel || curModel === prevModel) form.model = next.model_example;
  if (typeof next.metrics_enabled_default === 'boolean') form.metrics_enabled = !!next.metrics_enabled_default;
}

function providerBadge(t: any): string {
  const caps = (t && t.capabilities) || {};
  const label = (t && t.provider_label) || caps.provider_label || '未识别';
  const version = caps.engine_version || (caps.vllm_version || '');
  return version ? `${label} ${version}` : label;
}

function providerTone(t: any): string {
  const key = (t && t.provider_effective) || (t && t.provider) || 'auto';
  if (key === 'vllm' || key === 'sglang') return 'badge-info';
  if (key === 'openai' || key === 'deepseek') return 'badge-purple';
  if (key === 'ollama') return 'badge-teal';
  return 'badge-muted';
}

const exportModal = reactive<any>({ open: false, format: 'xlsx', includeKey: false, loading: false });
const importModal = reactive<any>({
  open: false, step: 'input', fileName: '', payload: null, preview: null, strategy: 'skip',
  loading: false, result: null, error: '',
});

const detail = reactive<any>({
  open: false, id: '', target: null, loading: false, error: '',
});
const loadSeq = useSeq();
const detailSeq = useSeq();
// 地址栏同步开关：挂载时先按深链回填筛选，回填过程不写地址栏
let hashReady = false;

async function load() {
  const seq = loadSeq.next();
  loading.value = true;
  error.value = '';
  try {
    const res: any = await api.get('/api/targets');
    if (!loadSeq.isCurrent(seq)) return;
    targets.value = res.items || [];
    const alive = new Set(targets.value.map((t: any) => t.id));
    selectedIds.value = selectedIds.value.filter((id) => alive.has(id));
  } catch (e) {
    if (!loadSeq.isCurrent(seq)) return;
    error.value = errorText(e);
  } finally {
    if (loadSeq.isCurrent(seq)) loading.value = false;
  }
}

// ---------------- 派生数据 ----------------
function dialStatusOf(t: any): string {
  return t.latest_dial ? t.latest_dial.status : 'idle';
}

const rows = computed(() => targets.value.map((t: any) => {
  const d = t.latest_dial || null;
  const caps = t.capabilities || null;
  return {
    raw: t,
    id: t.id as string,
    name: t.name || '',
    model: t.model || '',
    baseUrl: t.base_url || '',
    providerLabel: ((t.provider_label || (caps && caps.provider_label) || '')).trim(),
    status: dialStatusOf(t),
    probed: !!(caps && caps.probed_at),
    successRate: d && hasNum(d.success_rate) ? Number(d.success_rate) : null,
    ttft: d && hasNum(d.ttft_p95_ms) ? Number(d.ttft_p95_ms) : null,
    perGpu: d && hasNum(d.per_gpu_gen_tps) ? Number(d.per_gpu_gen_tps) : null,
    lastDialAt: d ? d.created_at : null,
    gpuCount: t.gpu_count,
    gpuConfirmed: !!t.gpu_count_confirmed,
  };
}));

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return rows.value.filter((r) => {
    if (kw && !(`${r.name} ${r.model} ${r.baseUrl} ${r.providerLabel}`.toLowerCase().includes(kw))) return false;
    if (statusFilter.value === 'unprobed') return !r.probed;
    if (statusFilter.value !== 'all') return r.status === statusFilter.value;
    return true;
  });
});

const summary = computed(() => {
  const list = rows.value;
  return {
    total: list.length,
    probed: list.filter((r) => r.probed).length,
    abnormal: list.filter((r) => r.status === 'failed' || r.status === 'partial').length,
    unconfirmed: list.filter((r) => !r.gpuConfirmed).length,
    idle: list.filter((r) => r.status === 'idle').length,
  };
});

const allSelected = computed(() => filtered.value.length > 0 && filtered.value.every((r) => selectedIds.value.includes(r.id)));

function toggleSelect(id: string) {
  const idx = selectedIds.value.indexOf(id);
  if (idx >= 0) selectedIds.value.splice(idx, 1);
  else selectedIds.value.push(id);
}
function toggleSelectAll() {
  if (allSelected.value) {
    selectedIds.value = selectedIds.value.filter((id) => !filtered.value.some((r) => r.id === id));
  } else {
    const next = selectedIds.value.slice();
    filtered.value.forEach((r) => { if (!next.includes(r.id)) next.push(r.id); });
    selectedIds.value = next;
  }
}
function setView(mode: string) {
  viewMode.value = mode;
  writeView(mode);
}
function resetFilter() {
  keyword.value = '';
  statusFilter.value = 'all';
  syncHash();
}
function clearSelection() {
  selectedIds.value = [];
}

// 把筛选与正在查看的目标写回地址栏：刷新、收藏、从异常/监测跳回来都能还原同一视图。
// 用 replaceState 而不是改 location.hash，避免触发全局路由重新挂载整个页面。
function syncHash() {
  if (!hashReady) return;
  const qs = new URLSearchParams();
  if (statusFilter.value && statusFilter.value !== 'all') qs.set('status', statusFilter.value);
  const kw = String(keyword.value || '').trim();
  if (kw) qs.set('keyword', kw);
  if (detail.open && detail.id) qs.set('focus', String(detail.id));
  const hash = `#/targets${qs.toString() ? '?' + qs.toString() : ''}`;
  if ((window.location.hash || '').split('?')[0] !== '#/targets') return;
  if (window.location.hash !== hash) {
    window.history.replaceState(null, '', hash);
  }
}

// 筛选与关键词都是本地计算（不发请求），防抖后同步地址栏，避免每敲一个字写一次
let hashTimer: any = null;
watch([keyword, statusFilter], () => {
  if (!hashReady) return;
  if (hashTimer) clearTimeout(hashTimer);
  hashTimer = setTimeout(() => syncHash(), 250);
});

// ---------------- 表单 ----------------
function clearFormErrors() {
  formErrors.name = '';
  formErrors.base_url = '';
  formErrors.model = '';
}

watch(() => form.name, () => { formErrors.name = ''; });
watch(() => form.base_url, () => { formErrors.base_url = ''; });
watch(() => form.model, () => { formErrors.model = ''; });

function resetForm() {
  Object.assign(form, emptyForm());
  form.slo = { ...DEFAULT_SLO };
  formErrors.name = '';
  formErrors.base_url = '';
  formErrors.model = '';
  editor.gpuTouched = false;
}

function openCreate(prefillLocal = false) {
  resetForm();
  editor.mode = 'create';
  editor.id = '';
  if (prefillLocal) {
    form.provider = 'vllm';
    form.name = '本机 Qwen2-VL-2B-AWQ';
    form.base_url = 'http://127.0.0.1:8000/v1';
    form.model = 'qwen2-vl-2b-awq';
    form.gpu_count = 1;
    editor.gpuTouched = true;
    form.gpu_model = 'NVIDIA GeForce RTX 3060';
    form.vram_per_gpu_gb = 12;
    form.quantization = 'AWQ';
    form.max_model_len = 8192;
    form.vision_supported = 'true';
    form.notes = '本机 vLLM 测试目标（Qwen2-VL-2B-Instruct-AWQ）';
    form.slo = { ...DEFAULT_SLO };
  }
  editor.open = true;
}

function openEdit(t: any) {
  resetForm();
  editor.mode = 'edit';
  editor.id = t.id;
  form.provider = t.provider || (t.capabilities && t.capabilities.provider) || 'auto';
  form.name = t.name || '';
  form.base_url = t.base_url || '';
  form.model = t.model || '';
  form.api_key = '';
  form.clear_api_key = false;
  form.timeout_sec = t.timeout_sec ?? 60;
  form.metrics_enabled = !!t.metrics_enabled;
  form.metrics_url = t.metrics_url || '';
  form.tls_verify = !!t.tls_verify;
  form.ca_cert_path = t.ca_cert_path || '';
  form.extra_headers_text = headersToText(t.extra_headers);
  form.gpu_count = t.gpu_count ?? null;
  editor.gpuTouched = !!(t.gpu_count_confirmed);
  form.gpu_model = t.gpu_model || '';
  form.vram_per_gpu_gb = t.vram_per_gpu_gb ?? null;
  form.tensor_parallel = t.tensor_parallel ?? 1;
  form.quantization = t.quantization || '';
  form.max_model_len = t.max_model_len ?? null;
  form.vision_supported = t.vision_supported === null || t.vision_supported === undefined ? '' : String(!!t.vision_supported);
  form.notes = t.notes || '';
  form.slo = { ...DEFAULT_SLO, ...(t.slo || {}) };
  editor.open = true;
}

function onGpuCountInput(v: number | null) {
  form.gpu_count = v;
  editor.gpuTouched = true;
}

function buildPayload() {
  const payload: Record<string, any> = {
    provider: form.provider || 'auto',
    name: form.name.trim(),
    base_url: form.base_url.trim(),
    model: form.model.trim(),
    timeout_sec: Number(form.timeout_sec) || 60,
    metrics_enabled: !!form.metrics_enabled,
    metrics_url: (form.metrics_url || '').trim(),
    tls_verify: !!form.tls_verify,
    ca_cert_path: (form.ca_cert_path || '').trim(),
    extra_headers: parseHeadersText(form.extra_headers_text),
    gpu_model: (form.gpu_model || '').trim(),
    vram_per_gpu_gb: form.vram_per_gpu_gb === '' || form.vram_per_gpu_gb === null || form.vram_per_gpu_gb === undefined ? null : Number(form.vram_per_gpu_gb),
    tensor_parallel: Number(form.tensor_parallel) || 1,
    quantization: (form.quantization || '').trim(),
    notes: form.notes || '',
    slo: {
      success_rate_min: Number(form.slo.success_rate_min),
      ttft_p95_ms: Number(form.slo.ttft_p95_ms),
      tpot_p95_ms: Number(form.slo.tpot_p95_ms),
      e2e_p95_ms: Number(form.slo.e2e_p95_ms),
      kv_cache_usage_max: Number(form.slo.kv_cache_usage_max),
      queue_max: Number(form.slo.queue_max),
      consecutive_fail_threshold: Number(form.slo.consecutive_fail_threshold),
    },
  };
  if (editor.mode === 'create' || editor.gpuTouched) {
    if (form.gpu_count !== '' && form.gpu_count !== null && form.gpu_count !== undefined) {
      payload.gpu_count = Number(form.gpu_count);
    }
  }
  if (form.api_key) payload.api_key = form.api_key;
  if (form.clear_api_key) payload.clear_api_key = true;
  if (form.max_model_len !== '' && form.max_model_len !== null && form.max_model_len !== undefined) {
    payload.max_model_len = Number(form.max_model_len);
  }
  if (form.vision_supported !== '') payload.vision_supported = form.vision_supported === 'true';
  return payload;
}

async function saveTarget() {
  if (editor.saving) return;
  clearFormErrors();
  if (!form.name.trim()) formErrors.name = '请填写目标名称';
  if (!/^https?:\/\//.test(form.base_url.trim())) formErrors.base_url = 'Base URL 需以 http:// 或 https:// 开头';
  if (!form.model.trim()) formErrors.model = '请填写模型名';
  const firstError = formErrors.name || formErrors.base_url || formErrors.model;
  if (firstError) {
    toast(firstError, 'warn');
    return;
  }
  editor.saving = true;
  try {
    const payload = buildPayload();
    if (editor.mode === 'create') {
      await api.post('/api/targets', payload);
      toast('目标已创建');
    } else {
      await api.put(`/api/targets/${editor.id}`, payload);
      toast('目标已保存');
    }
    editor.open = false;
    await load();
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    editor.saving = false;
  }
}

// ---------------- 单目标操作 ----------------
async function probe(t: any) {
  probingId.value = t.id;
  try {
    const res: any = await api.post(`/api/targets/${t.id}/probe`);
    const errs = (res.probe && res.probe.errors) || [];
    const label = (res.probe && res.probe.provider_label) || '模型服务';
    const version = (res.probe && (res.probe.engine_version || res.probe.vllm_version)) || '';
    if (errs.length) toast(`探测完成，但发现 ${errs.length} 项异常：${errs[0]}`, 'warn', 5200);
    else toast(`探测成功：${label}${version ? ' ' + version : ''}，往返 ${res.probe.roundtrip_ms != null ? Number(res.probe.roundtrip_ms).toFixed(0) + ' ms' : '—'}`);
    await load();
    if (detail.open && detail.id === t.id) await loadDetail(t.id);
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    probingId.value = '';
  }
}

async function probeSelected() {
  if (batch.running) return;
  const ids = selectedIds.value.slice();
  if (!ids.length) return toast('请先勾选需要探测的目标', 'warn');
  batch.running = true;
  batch.total = ids.length;
  batch.done = 0;
  batch.ok = 0;
  batch.fail = 0;
  // 并发探测（最多同时 3 个）：后端探测本身是异步 IO，并发后总耗时接近最慢一项
  const queue = ids.slice();
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift() as string;
      try {
        await api.post(`/api/targets/${id}/probe`);
        batch.ok += 1;
      } catch (e) {
        batch.fail += 1;
      }
      batch.done += 1;
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, () => worker()));
  } finally {
    batch.running = false;
  }
  await load();
  toast(`批量探测完成：成功 ${batch.ok} 个，失败 ${batch.fail} 个`, batch.fail ? 'warn' : 'success', 5200);
  selectedIds.value = [];
}

async function testVision(t: any) {
  visionId.value = t.id;
  try {
    const res: any = await api.post(`/api/targets/${t.id}/test-vision`, {});
    if (res.success) toast(`视觉测试成功：${(res.content_preview || '').slice(0, 60)}`);
    else toast(`视觉测试失败：${res.error_message || res.error_type || '目标不支持图片输入'}`, 'warn', 5200);
    await load();
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    visionId.value = '';
  }
}

async function cloneTarget(t: any) {
  cloningId.value = t.id;
  try {
    const res: any = await api.post(`/api/targets/${t.id}/clone`);
    toast(`已克隆为「${res.name}」`);
    await load();
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    cloningId.value = '';
  }
}

function askDelete(t: any) {
  delState.open = true;
  delState.target = t;
}
async function confirmDelete() {
  if (!delState.target || delState.loading) return;
  delState.loading = true;
  try {
    await api.del(`/api/targets/${delState.target.id}`);
    toast(`已删除「${delState.target.name}」，历史拨测记录已保留`);
    delState.open = false;
    if (detail.open && detail.id === delState.target.id) closeDetail();
    await load();
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    delState.loading = false;
  }
}

async function diagnostics(t: any) {
  diagId.value = t.id;
  try {
    const name = await api.download(`/api/targets/${t.id}/diagnostics`, { fallbackName: 'diagnostics.json' });
    toast(`诊断包已下载：${name}`);
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    diagId.value = '';
  }
}

// ---------------- 详情抽屉 ----------------
async function loadDetail(id: string) {
  const seq = detailSeq.next();
  detail.loading = true;
  detail.error = '';
  try {
    const target = await api.get('/api/targets/' + id);
    if (!detailSeq.isCurrent(seq)) return;
    detail.target = target;
  } catch (e) {
    if (!detailSeq.isCurrent(seq)) return;
    detail.error = errorText(e);
  } finally {
    if (detailSeq.isCurrent(seq)) detail.loading = false;
  }
}

function openDetail(t: any) {
  detail.open = true;
  detail.id = t.id;
  detail.target = t;
  syncHash();
  loadDetail(t.id);
}

function closeDetail() {
  detailSeq.invalidate();
  detail.open = false;
  syncHash();
}

// ---------------- 导入导出 ----------------
function openExport(format = 'xlsx') {
  exportModal.open = true;
  exportModal.format = ['xlsx', 'csv', 'json'].includes(format) ? format : 'xlsx';
  exportModal.includeKey = false;
}
async function confirmExport() {
  if (exportModal.loading) return;
  exportModal.loading = true;
  try {
    const fmt = exportModal.format || 'xlsx';
    const body: Record<string, any> = { include_api_key: exportModal.includeKey };
    if (fmt !== 'json') body.format = fmt;
    const name = await api.download('/api/targets/export', {
      method: 'POST',
      body,
      fallbackName: fmt === 'json' ? 'targets.json' : `targets.${fmt}`,
    });
    toast(`已导出：${name}`);
    exportModal.open = false;
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    exportModal.loading = false;
  }
}
async function downloadTemplate(format = 'xlsx') {
  try {
    const fmt = format === 'csv' ? 'csv' : 'xlsx';
    const name = await api.download(`/api/targets/import/template?format=${fmt}`, { fallbackName: `targets-template.${fmt}` });
    toast(`模板已下载：${name}`);
  } catch (e) {
    toast(errorText(e), 'error');
  }
}
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function openImport() {
  importModal.open = true;
  importModal.step = 'input';
  importModal.fileName = '';
  importModal.payload = null;
  importModal.preview = null;
  importModal.strategy = 'skip';
  importModal.result = null;
  importModal.error = '';
}
async function onImportFile(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files && input.files[0];
  if (!file) return;
  input.value = '';
  importModal.error = '';
  importModal.fileName = file.name;
  const lower = file.name.toLowerCase();
  const maxBytes = 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    importModal.payload = null;
    importModal.error = '导入文件过大（最多 5MB），请拆分后重试。';
    return;
  }
  if (lower.endsWith('.json')) {
    try {
      const text = await file.text();
      importModal.payload = JSON.parse(text);
    } catch (e) {
      importModal.payload = null;
      importModal.error = '文件不是合法的 JSON，请检查后重试。';
    }
    return;
  }
  if (lower.endsWith('.xls')) {
    importModal.payload = null;
    importModal.error = '不支持旧版 .xls，请在 Excel/WPS 中另存为 .xlsx 或 .csv 后重试。';
    return;
  }
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
    importModal.payload = null;
    importModal.error = '仅支持 .xlsx / .csv 表格文件或 .json 备份文件。';
    return;
  }
  try {
    const buffer = await file.arrayBuffer();
    importModal.payload = { file_name: file.name, content_base64: arrayBufferToBase64(buffer) };
  } catch (e) {
    importModal.payload = null;
    importModal.error = '读取文件失败，请重试。';
  }
}
async function previewImport() {
  if (importModal.loading) return;
  if (!importModal.payload) return toast('请先选择导入文件', 'warn');
  importModal.loading = true;
  importModal.error = '';
  try {
    const res: any = await api.post('/api/targets/import/preview', importModal.payload);
    if (res && res.payload) importModal.payload = res.payload;
    const preview = res ? { ...res } : {};
    delete preview.payload;
    importModal.preview = preview;
    importModal.step = 'preview';
  } catch (e) {
    importModal.error = errorText(e);
  } finally {
    importModal.loading = false;
  }
}
async function commitImport() {
  if (importModal.loading) return;
  importModal.loading = true;
  importModal.error = '';
  try {
    const body = { ...importModal.payload, conflict_strategy: importModal.strategy };
    importModal.result = await api.post('/api/targets/import/commit', body);
    importModal.step = 'done';
    toast(`导入完成：新增 ${importModal.result.created}，更新 ${importModal.result.updated}，跳过 ${importModal.result.skipped}`);
    await load();
  } catch (e: any) {
    importModal.error = errorText(e);
    if (e && e.details && e.details.items) {
      importModal.error += ' ' + e.details.items.map((x: any) => `第 ${x.index + 1} 项：${x.reason}`).join('；');
    }
  } finally {
    importModal.loading = false;
  }
}

const importSummary = computed(() => (importModal.preview && importModal.preview.summary) || { create: 0, duplicate: 0, error: 0 });
const localSample = () => openCreate(true);
const goDial = (t: any) => { window.location.hash = '#/dial-test?target=' + t.id; };

// 深链指定的目标：目标列表可能晚一拍才就绪（慢盘或接口排队），先尝试，未命中则等列表更新再补开
let focusPending = '';
let focusTimer: any = null;
function attemptFocus() {
  if (!focusPending) return;
  const found = targets.value.find((t: any) => t.id === focusPending);
  if (!found) return;
  focusPending = '';
  if (focusTimer) clearTimeout(focusTimer);
  focusTimer = null;
  if (!detail.open) openDetail(found);
}
function restoreFocus(id: string) {
  focusPending = String(id);
  attemptFocus();
  if (!focusPending) return;
  if (focusTimer) clearTimeout(focusTimer);
  focusTimer = setTimeout(() => { focusTimer = null; attemptFocus(); }, 600);
}
watch(targets, attemptFocus);
onBeforeUnmount(() => {
  focusPending = '';
  if (focusTimer) clearTimeout(focusTimer);
  if (hashTimer) clearTimeout(hashTimer);
});

onMounted(async () => {
  loadProviders();
  const q = props.query || {};
  if (q.status && q.status !== 'all') statusFilter.value = String(q.status);
  if (q.keyword) keyword.value = String(q.keyword);
  await load();
  hashReady = true;
  if (q.focus) restoreFocus(q.focus);
  if (q.new === '1') {
    openCreate(false);
    window.history.replaceState(null, '', '#/targets');
  }
});

const TARGET_MORE_OPTIONS = [
  { label: '导出表格（Excel）', key: 'export-xlsx' },
  { label: '导出表格（CSV）', key: 'export-csv' },
  { label: '导出 JSON（备份）', key: 'export-json' },
  { label: '下载导入模板', key: 'template' },
];
function onTargetMore(key: string) {
  if (key === 'export-xlsx') openExport('xlsx');
  else if (key === 'export-csv') openExport('csv');
  else if (key === 'export-json') openExport('json');
  else if (key === 'template') downloadTemplate('xlsx');
}
</script>

<template>
  <div class="fade-in">
    <PageHead title="模型目标" desc="登记 OpenAI 兼容模型服务（vLLM / Ollama / OpenAI 等），按接入类型探测能力，支持导入导出与诊断包。">
      <template #actions>
        <n-button @click="openImport">导入</n-button>
        <n-button type="primary" @click="openCreate(false)">＋ 新增目标</n-button>
        <MoreActions :options="TARGET_MORE_OPTIONS" @select="onTargetMore" />
      </template>
    </PageHead>

    <Callout v-if="error" tone="bad" title="目标列表加载失败">
      <div>原因：{{ error }}</div>
      <div>建议：确认本机平台进程仍在运行（端口 8765）后重试；若持续失败请到「设置」查看系统信息。</div>
      <div class="mt8"><n-button size="small" @click="load">重试</n-button></div>
    </Callout>

    <div class="kpi-grid mb16">
      <Kpi label="目标总数" :value="loading ? null : summary.total" unit="个"
        tip="已登记的模型目标数量，含未探测与待拨测目标。"
        :sub="'已探测 ' + summary.probed + ' 个 · 待拨测 ' + summary.idle + ' 个'" />
      <Kpi label="已完成探测" :value="loading ? null : summary.probed" unit="个"
        :tone="summary.total && summary.probed === summary.total ? 'ok' : ''"
        tip="探测会校验模型列表、流式、usage 用量与缓存计费字段，按接入类型探测 /version、/metrics、/tokenize，并记录往返耗时。"
        :sub="summary.total ? ('探测覆盖率 ' + fmtPct(summary.probed / summary.total * 100, 0)) : '未提供（暂无目标）'" />
      <Kpi label="最近拨测异常" :value="loading ? null : summary.abnormal" unit="个"
        :tone="summary.abnormal > 0 ? 'bad' : 'ok'"
        tip="最近一轮拨测状态为失败或部分成功的目标数量。"
        :sub="summary.abnormal > 0 ? '建议先查看详情中的最近拨测与诊断' : '全部目标最近拨测正常或待拨测'" />
      <Kpi label="GPU 卡数未确认" :value="loading ? null : summary.unconfirmed" unit="个"
        :tone="summary.unconfirmed > 0 ? 'warn' : 'ok'"
        :tip="metricHelp.perGpu"
        :sub="summary.unconfirmed > 0 ? '每卡吞吐按 1 卡计算并标注' : '全部目标卡数已确认'" />
    </div>

    <div class="card card-pad mb16">
      <SectionHead title="目标列表" desc="勾选后可批量探测；详情在右侧抽屉中展示，保留列表上下文">
        <template #actions>
          <div class="segmented">
            <button type="button" :class="{ active: viewMode === 'cards' }" @click="setView('cards')">卡片</button>
            <button type="button" :class="{ active: viewMode === 'list' }" @click="setView('list')">列表</button>
          </div>
        </template>
      </SectionHead>

      <FilterBar>
        <span class="filter-label">筛选</span>
        <n-input class="filter-grow" v-model:value="keyword" placeholder="搜索目标名称、模型名或地址" clearable />
        <n-select style="width:170px" v-model:value="statusFilter" :options="STATUS_FILTER_OPTIONS" aria-label="按拨测状态筛选目标" />
        <n-button size="small" quaternary @click="resetFilter">重置</n-button>
        <span class="small muted">共 {{ filtered.length }} / {{ rows.length }} 个目标</span>
      </FilterBar>

      <div class="flex flex-wrap mb12" style="gap:8px;align-items:center">
        <n-checkbox :checked="allSelected" @update:checked="toggleSelectAll">全选当前筛选结果</n-checkbox>
        <span class="small muted">已选 {{ selectedIds.length }} 个</span>
        <n-button size="small" @click="probeSelected" :disabled="batch.running || !selectedIds.length" :loading="batch.running">
          {{ batch.running ? ('批量探测中 ' + batch.done + ' / ' + batch.total) : '批量探测' }}
        </n-button>
        <n-button size="small" quaternary @click="clearSelection" :disabled="!selectedIds.length">清空选择</n-button>
        <span class="small muted">批量探测并行执行（最多同时 3 个），不改变目标配置。</span>
      </div>

      <div v-if="loading" class="card card-pad"><LoadingBlock :rows="4" /></div>

      <EmptyState v-else-if="!rows.length" title="还没有模型目标" desc="登记第一个模型服务（vLLM / Ollama / OpenAI 等）后，就可以进行连通性探测与拨测。">
        <div class="flex" style="justify-content:center">
          <n-button type="primary" @click="openCreate(false)">新增目标</n-button>
          <n-button @click="localSample">填入本机 vLLM 示例</n-button>
        </div>
      </EmptyState>

      <EmptyState v-else-if="!filtered.length" title="没有符合筛选条件的目标" desc="可放宽筛选条件或重置后重试。">
        <n-button @click="resetFilter">重置筛选</n-button>
      </EmptyState>

      <!-- 卡片视图：结论优先，配置与能力按需展开 -->
      <div v-else-if="viewMode === 'cards'" class="targets-grid">
        <div v-for="r in filtered" :key="r.id" class="target-item">
          <div class="target-card-head">
            <div style="min-width:0">
              <div class="flex" style="gap:6px;align-items:center">
                <n-checkbox :checked="selectedIds.includes(r.id)" :aria-label="'选择 ' + r.name" @update:checked="() => toggleSelect(r.id)" />
                <div class="target-name truncate" :title="r.name">{{ r.name }}</div>
              </div>
              <div class="target-model truncate" :title="r.model + ' · ' + r.baseUrl">{{ r.model }} · {{ r.baseUrl }}</div>
            </div>
            <div class="flex-col" style="align-items:flex-end;gap:6px">
              <StBadge :status="r.status" />
              <span v-if="r.providerLabel" class="provider-badge" :title="'接入类型：' + r.providerLabel">{{ r.providerLabel }}</span>
            </div>
          </div>

          <div class="target-metrics">
            <div class="tm"><div class="tm-label">最近成功率</div><div class="tm-value">{{ r.successRate === null ? '—' : fmtPct(r.successRate, 1) }}</div></div>
            <div class="tm"><div class="tm-label">TTFT P95</div><div class="tm-value">{{ r.ttft === null ? '—' : fmtMs(r.ttft) }}</div></div>
            <div class="tm"><div class="tm-label">每卡吞吐</div><div class="tm-value">{{ r.perGpu === null ? '—' : fmtNum(r.perGpu, 1) + ' t/s' }}</div></div>
          </div>

          <Callout v-if="r.raw.capabilities && r.raw.capabilities.errors && r.raw.capabilities.errors.length" tone="warn" title="探测发现异常">
            {{ r.raw.capabilities.errors[0] }}<template v-if="r.raw.capabilities.errors.length > 1">（另有 {{ r.raw.capabilities.errors.length - 1 }} 项）</template>
          </Callout>

          <div class="target-card-footer">
          <div class="target-card-actions">
            <span class="small muted truncate" :title="r.lastDialAt ? ('最近拨测 ' + fmtLocal(r.lastDialAt)) : '尚未拨测'">{{ r.lastDialAt ? ('最近拨测 ' + fmtLocal(r.lastDialAt)) : '尚未拨测' }}</span>
            <div class="actions-row">
              <n-button size="small" type="primary" @click="goDial(r.raw)">立即拨测</n-button>
              <n-button size="small" @click="openDetail(r.raw)">详情</n-button>
              <details class="adv target-more">
                <summary>更多</summary>
                <div class="adv-body flex flex-wrap" style="gap:6px">
                  <n-button size="small" @click="probe(r.raw)" :disabled="probingId === r.id" :loading="probingId === r.id">{{ probingId === r.id ? '探测中' : '探测' }}</n-button>
                  <n-button size="small" @click="openEdit(r.raw)">编辑</n-button>
                  <n-button size="small" type="error" @click="askDelete(r.raw)">删除</n-button>
                  <n-button size="small" @click="testVision(r.raw)" :disabled="visionId === r.id" :loading="visionId === r.id">{{ visionId === r.id ? '测试中' : '视觉测试' }}</n-button>
                  <n-button size="small" @click="cloneTarget(r.raw)" :disabled="cloningId === r.id" :loading="cloningId === r.id">{{ cloningId === r.id ? '克隆中' : '克隆' }}</n-button>
                  <n-button size="small" @click="diagnostics(r.raw)" :disabled="diagId === r.id" :loading="diagId === r.id">{{ diagId === r.id ? '生成中' : '诊断包' }}</n-button>
                </div>
              </details>
            </div>
          </div>

          <details class="adv">
            <summary>配置与能力（GPU / SLO / 探测）</summary>
            <div class="adv-body">
              <div class="chips">
                <span class="badge" :class="r.probed ? providerTone(r.raw) : 'badge-muted'">
                  {{ r.probed ? providerBadge(r.raw) : (r.raw.provider_label || '未探测') }}
                </span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.health_ok ? 'badge-success' : 'badge-muted'">健康检查</span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.stream_supported ? 'badge-success' : 'badge-muted'">流式</span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.cache_usage_supported ? 'badge-teal' : 'badge-muted'">缓存计费字段</span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.metrics_supported ? 'badge-success' : 'badge-muted'">服务端指标</span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.tokenize_supported ? 'badge-success' : 'badge-muted'">Tokenize</span>
                <span class="badge" :class="r.raw.vision_supported === true ? 'badge-purple' : 'badge-muted'">{{ r.raw.vision_supported === true ? '多模态已验证' : (r.raw.vision_supported === false ? '不支持图片' : '多模态未验证') }}</span>
              </div>
              <div class="kv-list">
                <div class="kv"><span class="kv-k">GPU</span><span class="kv-v">{{ r.raw.gpu_model || '未填写' }}</span></div>
                <div class="kv"><span class="kv-k">卡数</span><span class="kv-v">{{ r.raw.gpu_count }} 卡{{ r.raw.gpu_count_confirmed ? '' : '（未确认）' }}</span></div>
                <div class="kv"><span class="kv-k">显存</span><span class="kv-v">{{ r.raw.vram_per_gpu_gb ? r.raw.vram_per_gpu_gb + ' GB/卡' : '未填写' }}</span></div>
                <div class="kv"><span class="kv-k">量化 / TP</span><span class="kv-v">{{ r.raw.quantization || '—' }} / TP{{ r.raw.tensor_parallel }}</span></div>
                <div class="kv"><span class="kv-k">最大上下文</span><span class="kv-v">{{ r.raw.max_model_len || '未知' }}{{ r.raw.max_model_len_source === 'auto' ? '（自动探测）' : (r.raw.max_model_len_source === 'manual' ? '（手动）' : '') }}</span></div>
                <div class="kv"><span class="kv-k">超时</span><span class="kv-v">{{ r.raw.timeout_sec }} s</span></div>
                <div class="kv"><span class="kv-k">SLO</span><span class="kv-v">成功率 ≥ {{ r.raw.slo && hasNum(r.raw.slo.success_rate_min) ? r.raw.slo.success_rate_min : 95 }}%，TTFT P95 ≤ {{ r.raw.slo && hasNum(r.raw.slo.ttft_p95_ms) ? r.raw.slo.ttft_p95_ms : 3000 }} ms</span></div>
                <div class="kv"><span class="kv-k">API Key</span><span class="kv-v mono">{{ r.raw.has_api_key ? r.raw.api_key_masked : '未配置' }}</span></div>
              </div>
              <div class="small muted">最近探测：{{ r.raw.last_probe_at ? fmtLocal(r.raw.last_probe_at) : '未探测' }}<template v-if="r.raw.capabilities && hasNum(r.raw.capabilities.roundtrip_ms)"> · 往返 {{ fmtNum(r.raw.capabilities.roundtrip_ms, 0) }} ms</template><template v-if="r.raw.capabilities && r.raw.capabilities.metrics_reason && !r.raw.capabilities.metrics_supported"> · 指标：{{ r.raw.capabilities.metrics_reason }}</template></div>
              <div v-if="r.raw.capabilities && r.raw.capabilities.warnings && r.raw.capabilities.warnings.length" class="small muted mt8">提示：{{ r.raw.capabilities.warnings.join('；') }}</div>
            </div>
          </details>
          </div>
        </div>
      </div>

      <!-- 列表视图 -->
      <div v-else class="table-wrap">
        <table class="table dense">
          <thead>
            <tr>
              <th style="width:36px"></th>
              <th>目标</th>
              <th>状态</th>
              <th class="num">成功率</th>
              <th class="num">TTFT P95</th>
              <th class="num">每卡吞吐</th>
              <th class="num">卡数</th>
              <th class="num">最大上下文</th>
              <th class="num">最近拨测</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in filtered" :key="r.id" :class="{ selected: selectedIds.includes(r.id) }">
              <td><n-checkbox :checked="selectedIds.includes(r.id)" :aria-label="'选择 ' + r.name" @update:checked="() => toggleSelect(r.id)" /></td>
              <td>
                <div class="cell-strong">{{ r.name }}</div>
                <div class="small muted mono">{{ r.model }} · {{ r.baseUrl }}</div>
                <div v-if="r.providerLabel" class="mt8"><span class="provider-badge">{{ r.providerLabel }}</span></div>
              </td>
              <td><StBadge :status="r.status" /></td>
              <td class="num">{{ r.successRate === null ? '—' : fmtPct(r.successRate, 1) }}</td>
              <td class="num">{{ r.ttft === null ? '—' : fmtMs(r.ttft) }}</td>
              <td class="num">{{ r.perGpu === null ? '—' : fmtNum(r.perGpu, 1) + ' t/s' }}</td>
              <td class="num">{{ r.raw.gpu_count }}<template v-if="!r.raw.gpu_count_confirmed">（未确认）</template></td>
              <td class="num">{{ r.raw.max_model_len || '未知' }}</td>
              <td class="num nowrap small">{{ r.lastDialAt ? fmtLocal(r.lastDialAt) : '尚未拨测' }}</td>
              <td>
                <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:wrap">
                  <n-button size="small" type="primary" @click="goDial(r.raw)">拨测</n-button>
                  <n-button size="small" @click="openDetail(r.raw)">详情</n-button>
                  <n-button size="small" quaternary @click="openEdit(r.raw)">编辑</n-button>
                  <n-button size="small" quaternary type="error" @click="askDelete(r.raw)">删除</n-button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 详情抽屉 -->
    <Drawer v-if="detail.open" :title="(detail.target && detail.target.name) || '目标详情'"
      :subtitle="detail.target ? (detail.target.model + ' · ' + detail.target.base_url) : ''" size="wide" @close="closeDetail">
      <Callout v-if="detail.error" tone="bad" title="目标详情加载失败">
        <div>原因：{{ detail.error }}</div>
        <div>建议：确认平台进程仍在运行后重试。</div>
        <div class="mt8"><n-button size="small" @click="loadDetail(detail.id)">重试</n-button></div>
      </Callout>
      <div v-if="detail.loading" class="mb16"><LoadingBlock :rows="3" /></div>

      <template v-if="detail.target">
        <div class="flex flex-wrap mb12" style="gap:8px">
          <StBadge :status="detail.target.latest_dial ? detail.target.latest_dial.status : 'idle'" />
          <span class="badge" :class="providerTone(detail.target)">
            {{ providerBadge(detail.target) }}
          </span>
          <span class="badge badge-muted">最近探测 {{ detail.target.last_probe_at ? fmtLocal(detail.target.last_probe_at) : '未探测' }}</span>
        </div>

        <div class="kv-list mb16">
          <div class="kv"><span class="kv-k">GPU</span><span class="kv-v">{{ detail.target.gpu_model || '未填写' }}</span></div>
          <div class="kv"><span class="kv-k">卡数</span><span class="kv-v">{{ detail.target.gpu_count }} 卡{{ detail.target.gpu_count_confirmed ? '' : '（未确认）' }}</span></div>
          <div class="kv"><span class="kv-k">显存</span><span class="kv-v">{{ detail.target.vram_per_gpu_gb ? detail.target.vram_per_gpu_gb + ' GB/卡' : '未填写' }}</span></div>
          <div class="kv"><span class="kv-k">量化 / TP</span><span class="kv-v">{{ detail.target.quantization || '—' }} / TP{{ detail.target.tensor_parallel }}</span></div>
          <div class="kv"><span class="kv-k">最大上下文</span><span class="kv-v">{{ detail.target.max_model_len || '未知' }}</span></div>
          <div class="kv"><span class="kv-k">超时</span><span class="kv-v">{{ detail.target.timeout_sec }} s</span></div>
          <div class="kv"><span class="kv-k">指标地址</span><span class="kv-v mono">{{ detail.target.metrics_url || '自动推导' }}</span></div>
          <div class="kv"><span class="kv-k">API Key</span><span class="kv-v mono">{{ detail.target.has_api_key ? detail.target.api_key_masked : '未配置' }}</span></div>
        </div>

      </template>

      <template #footer>
        <n-button type="error" @click="detail.target && askDelete(detail.target)">删除</n-button>
        <n-button @click="detail.target && diagnostics(detail.target)" :disabled="!!detail.target && diagId === detail.target.id" :loading="!!detail.target && diagId === detail.target.id">{{ detail.target && diagId === detail.target.id ? '生成中' : '诊断包' }}</n-button>
        <n-button @click="detail.target && openEdit(detail.target)">编辑</n-button>
        <n-button @click="detail.target && probe(detail.target)" :disabled="!!detail.target && probingId === detail.target.id" :loading="!!detail.target && probingId === detail.target.id">探测</n-button>
        <n-button type="primary" @click="detail.target && goDial(detail.target)">立即拨测</n-button>
      </template>
    </Drawer>

    <!-- 编辑 / 新增 -->
    <Modal v-if="editor.open" :title="editor.mode === 'create' ? '新增模型目标' : '编辑模型目标'"
      :subtitle="editor.mode === 'create' ? '选择接入类型并填写连接与硬件信息；仅需标准 OpenAI 兼容接口即可拨测' : 'API Key 留空表示保持不变；探测可随后在卡片上执行'"
      size="wide" @close="editor.open = false">
      <div class="flex-col" style="gap:16px">
        <div>
          <div class="card-title mb8" style="font-size:13.5px">接入类型</div>
          <div class="provider-presets">
            <button v-for="p in providers" :key="p.key" type="button" class="provider-chip"
                    :class="{ active: form.provider === p.key }" :title="p.description" @click="applyProvider(p.key)">
              <strong>{{ p.label }}</strong>
              <span>{{ p.description }}</span>
            </button>
          </div>
          <div class="provider-hint">
            <span v-if="selectedProfile && form.provider !== 'auto'">{{ selectedProfile.description }}</span>
            <span v-else>自动识别会依据 Base URL 与探测结果判断引擎类型，并在探测后记录生效类型。</span>
            <n-button v-if="editor.mode === 'create'" size="small" quaternary @click="localSample">填入本机 vLLM 示例</n-button>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">基本信息</div>
          <div class="form-grid">
            <div class="form-row">
              <label>目标名称 <span style="color:var(--danger)">*</span></label>
              <n-input v-model:value="form.name" :status="formErrors.name ? 'error' : undefined" placeholder="例如：生产 Qwen2.5-VL-7B 节点" :input-props="{ 'aria-label': '目标名称', 'aria-invalid': formErrors.name ? 'true' : 'false' }" />
              <div v-if="formErrors.name" class="field-error" role="alert">{{ formErrors.name }}</div>
            </div>
            <div class="form-row">
              <label>备注</label>
              <n-input v-model:value="form.notes" placeholder="可选" :input-props="{ 'aria-label': '备注' }" />
            </div>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">连接与鉴权</div>
          <div class="form-grid">
            <div class="form-row span-2">
              <label>Base URL <span style="color:var(--danger)">*</span></label>
              <n-input class="mono" v-model:value="form.base_url" :status="formErrors.base_url ? 'error' : undefined" :placeholder="selectedProfile ? selectedProfile.base_url_example : 'http://127.0.0.1:8000/v1'" :input-props="{ 'aria-label': 'Base URL', 'aria-invalid': formErrors.base_url ? 'true' : 'false' }" />
              <div v-if="formErrors.base_url" class="field-error" role="alert">{{ formErrors.base_url }}</div>
              <span class="form-hint">仅允许 http:// 与 https://；OpenAI 兼容地址通常以 /v1 结尾，平台会按接入类型推导根路径与可选探测端点</span>
            </div>
            <div class="form-row">
              <label>模型名 <span style="color:var(--danger)">*</span></label>
              <n-input class="mono" v-model:value="form.model" :status="formErrors.model ? 'error' : undefined" :placeholder="selectedProfile ? selectedProfile.model_example : 'qwen2-vl-2b-awq'" :input-props="{ 'aria-label': '模型名', 'aria-invalid': formErrors.model ? 'true' : 'false' }" />
              <div v-if="formErrors.model" class="field-error" role="alert">{{ formErrors.model }}</div>
            </div>
            <div class="form-row">
              <label>API Key</label>
              <n-input v-model:value="form.api_key" type="password" :placeholder="editor.mode === 'edit' ? '留空保持不变' : '可选，仅保存在本机数据库'" :input-props="{ autocomplete: 'new-password', 'aria-label': 'API Key' }" />
              <n-checkbox v-if="editor.mode === 'edit'" v-model:checked="form.clear_api_key">清除已保存的 Key</n-checkbox>
            </div>
            <div class="form-row">
              <label>请求超时（秒）</label>
              <n-input-number v-model:value="form.timeout_sec" :min="1" :max="3600" style="width:100%" :input-props="{ 'aria-label': '请求超时（秒）' }" />
            </div>
            <div class="form-row">
              <label>指标与请求头</label>
              <div class="flex flex-wrap" style="gap:14px;min-height:38px;align-items:center">
                <span class="switch"><n-switch v-model:value="form.metrics_enabled" :aria-label="'采集服务端指标'" /><span class="small muted">采集服务端指标</span></span>
                <span class="switch"><n-switch v-model:value="form.tls_verify" :aria-label="'TLS 证书校验'" /><span class="small muted">TLS 证书校验</span></span>
              </div>
              <span class="form-hint" v-if="selectedProfile && !selectedProfile.supports_metrics">当前接入类型不提供 /metrics：建议关闭「采集服务端指标」；如使用自建 Prometheus 代理可手工填写 Metrics 地址。</span>
              <span class="form-hint" v-if="!form.tls_verify" style="color:var(--warning)">关闭 TLS 校验存在中间人风险，仅建议在内网自签环境临时使用</span>
            </div>
            <div class="form-row span-2">
              <label>Metrics 地址（仅自托管引擎需要，留空自动推导为 根地址/metrics）</label>
              <n-input class="mono" v-model:value="form.metrics_url" placeholder="http://127.0.0.1:8000/metrics" :input-props="{ 'aria-label': 'Metrics 地址' }" />
            </div>
            <div class="form-row">
              <label>自定义 CA 证书路径（可选）</label>
              <n-input class="mono" v-model:value="form.ca_cert_path" placeholder="/etc/ssl/certs/internal-ca.pem" :input-props="{ 'aria-label': '自定义 CA 证书路径' }" />
            </div>
            <div class="form-row">
              <label>自定义请求头（每行 Key: Value）</label>
              <n-input class="mono" type="textarea" :rows="2" v-model:value="form.extra_headers_text" placeholder="X-Custom-Header: value" :input-props="{ 'aria-label': '自定义请求头' }" />
              <span class="form-hint">敏感头值会脱敏展示；编辑时保留掩码占位即不覆盖原值</span>
            </div>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">硬件与模型</div>
          <div class="form-grid g3">
            <div class="form-row">
              <label>GPU 卡数 <MetricHelp :text="metricHelp.perGpu" /></label>
              <n-input-number :value="form.gpu_count" :min="1" style="width:100%" placeholder="留空按 1 卡（未确认）" :input-props="{ 'aria-label': 'GPU 卡数' }" @update:value="onGpuCountInput" />
              <span class="form-hint">用于每卡归一化；未填写将标注「未确认」</span>
            </div>
            <div class="form-row">
              <label>GPU 型号</label>
              <n-input v-model:value="form.gpu_model" placeholder="NVIDIA RTX 3060" :input-props="{ 'aria-label': 'GPU 型号' }" />
            </div>
            <div class="form-row">
              <label>单卡显存（GB）</label>
              <n-input-number v-model:value="form.vram_per_gpu_gb" :step="0.1" :min="0" style="width:100%" placeholder="12" :input-props="{ 'aria-label': '单卡显存（GB）' }" />
            </div>
            <div class="form-row">
              <label>张量并行 TP</label>
              <n-input-number v-model:value="form.tensor_parallel" :min="1" style="width:100%" :input-props="{ 'aria-label': '张量并行 TP' }" />
            </div>
            <div class="form-row">
              <label>量化方式</label>
              <n-input v-model:value="form.quantization" placeholder="AWQ / GPTQ / FP16" :input-props="{ 'aria-label': '量化方式' }" />
            </div>
            <div class="form-row">
              <label>最大上下文长度</label>
              <n-input-number v-model:value="form.max_model_len" :min="1" style="width:100%" placeholder="留空可由 /v1/models 自动探测" :input-props="{ 'aria-label': '最大上下文长度' }" />
            </div>
            <div class="form-row">
              <label>多模态（图片）支持</label>
              <n-select v-model:value="form.vision_supported" :options="VISION_OPTIONS" aria-label="多模态（图片）支持" />
            </div>
          </div>
        </div>

        <details class="adv">
          <summary>高级：SLO 与健康阈值（用于后续监测与推荐）</summary>
          <div class="adv-body form-grid g3">
            <div class="form-row"><label>成功率下限（%）</label><n-input-number v-model:value="form.slo.success_rate_min" :step="0.1" style="width:100%" :input-props="{ 'aria-label': '成功率下限（%）' }" /></div>
            <div class="form-row"><label>TTFT P95 上限（ms）</label><n-input-number v-model:value="form.slo.ttft_p95_ms" style="width:100%" :input-props="{ 'aria-label': 'TTFT P95 上限（ms）' }" /></div>
            <div class="form-row"><label>TPOT P95 上限（ms/token）</label><n-input-number v-model:value="form.slo.tpot_p95_ms" style="width:100%" :input-props="{ 'aria-label': 'TPOT P95 上限（ms/token）' }" /></div>
            <div class="form-row"><label>E2E P95 上限（ms）</label><n-input-number v-model:value="form.slo.e2e_p95_ms" style="width:100%" :input-props="{ 'aria-label': 'E2E P95 上限（ms）' }" /></div>
            <div class="form-row"><label>KV Cache 上限（0–1）</label><n-input-number v-model:value="form.slo.kv_cache_usage_max" :step="0.05" style="width:100%" :input-props="{ 'aria-label': 'KV Cache 上限（0–1）' }" /></div>
            <div class="form-row"><label>队列长度上限</label><n-input-number v-model:value="form.slo.queue_max" style="width:100%" :input-props="{ 'aria-label': '队列长度上限' }" /></div>
            <div class="form-row"><label>连续失败阈值</label><n-input-number v-model:value="form.slo.consecutive_fail_threshold" style="width:100%" :input-props="{ 'aria-label': '连续失败阈值' }" /></div>
          </div>
        </details>
      </div>
      <template #footer>
        <n-button @click="editor.open = false" :disabled="editor.saving">取消</n-button>
        <n-button type="primary" @click="saveTarget" :disabled="editor.saving" :loading="editor.saving">{{ editor.saving ? '保存中' : '保存目标' }}</n-button>
      </template>
    </Modal>

    <!-- 删除确认 -->
    <ConfirmDialog v-if="delState.open" title="删除目标" :danger="true" confirm-text="确认删除" :loading="delState.loading"
      :message="'确定删除目标「' + (delState.target ? delState.target.name : '') + '」吗？\n历史拨测记录会保留目标名称、模型名与 GPU 卡数快照，不会丢失。'"
      @cancel="delState.open = false" @confirm="confirmDelete" />

    <!-- 导出 -->
    <Modal v-if="exportModal.open" title="导出目标配置" subtitle="支持导出 Excel / CSV 表格（可直接在 Excel/WPS 编辑）或 JSON 备份" @close="exportModal.open = false">
      <div class="form-row">
        <label>导出格式</label>
        <n-radio-group v-model:value="exportModal.format">
          <div class="flex" style="gap:12px;flex-wrap:wrap">
            <n-radio-button value="xlsx">Excel 表格（.xlsx）</n-radio-button>
            <n-radio-button value="csv">CSV 表格（.csv）</n-radio-button>
            <n-radio-button value="json">JSON 备份（.json）</n-radio-button>
          </div>
        </n-radio-group>
      </div>
      <Callout tone="info">表格首行为表头，每行一个目标，编辑后可直接再导入（最多 500 行）；CSV 采用 UTF-8 BOM 编码。默认导出不含 API Key 与敏感请求头值；勾选后会以明文包含，请妥善保管导出文件。</Callout>
      <div class="mt12">
        <n-checkbox v-model:checked="exportModal.includeKey">导出包含 API Key 与敏感请求头（高风险）</n-checkbox>
      </div>
      <Callout v-if="exportModal.includeKey" tone="warn" title="高风险操作" class="mt12">导出文件将包含明文密钥，请仅在可信介质中使用。</Callout>
      <template #footer>
        <n-button @click="exportModal.open = false" :disabled="exportModal.loading">取消</n-button>
        <n-button :type="exportModal.includeKey ? 'error' : 'primary'" @click="confirmExport" :disabled="exportModal.loading" :loading="exportModal.loading">{{ exportModal.loading ? '导出中' : '确认导出' }}</n-button>
      </template>
    </Modal>

    <!-- 导入 -->
    <Modal v-if="importModal.open" title="导入目标" subtitle="支持 Excel（.xlsx）/ CSV 表格与 JSON 备份；最多 500 个目标；单事务原子写入，任一项校验失败则整体取消"
      size="wide" @close="importModal.open = false">
      <div v-if="importModal.step === 'input'">
        <div class="form-row mb12">
          <label>选择表格或 JSON 文件</label>
          <input type="file" accept=".xlsx,.csv,.json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,application/json"
            aria-label="选择导入文件（表格或 JSON）" @change="onImportFile" />
          <span class="form-hint" v-if="importModal.fileName">已选择：{{ importModal.fileName }}</span>
          <span class="form-hint">还没有文件？下载示例模板：<a href="javascript:void(0)" @click="downloadTemplate('xlsx')">Excel 模板</a> 或 <a href="javascript:void(0)" @click="downloadTemplate('csv')">CSV 模板</a>。</span>
          <span class="form-hint">必填列：目标名称、Base URL、模型名；布尔列填 是 / 否；自定义请求头填 Key: Value（多项用分号分隔）；接入类型填 auto / vllm / sglang / ollama / openai / deepseek / custom；SLO 留空使用默认值。旧版 .xls 请先另存为 .xlsx 或 .csv。</span>
        </div>
        <Callout v-if="importModal.error" tone="bad" title="导入文件无法解析">{{ importModal.error }}</Callout>
      </div>
      <div v-else-if="importModal.step === 'preview'">
        <div class="flex mb12" style="gap:8px;flex-wrap:wrap">
          <span class="badge badge-success">新增 {{ importSummary.create }}</span>
          <span class="badge badge-warning">重名/重复 {{ importSummary.duplicate }}</span>
          <span class="badge badge-danger">校验失败 {{ importSummary.error }}</span>
          <span class="small muted" style="margin-left:auto">{{ importModal.fileName }}</span>
        </div>
        <div class="table-wrap" style="max-height:320px;overflow-y:auto">
          <table class="table dense">
            <thead><tr><th class="num">#</th><th>名称</th><th>模型</th><th>状态</th><th>说明</th></tr></thead>
            <tbody>
              <tr v-for="it in importModal.preview.items" :key="it.index">
                <td class="num">{{ it.index + 1 }}</td>
                <td>{{ it.name || '—' }}</td>
                <td class="mono small">{{ it.model || '—' }}</td>
                <td><StBadge :status="it.status === 'create' ? 'success' : (it.status === 'duplicate' ? 'warn' : 'failed')" :label="it.status === 'create' ? '新增' : (it.status === 'duplicate' ? '重复' : '失败')" /></td>
                <td class="small muted">{{ it.reason || (it.status === 'duplicate' ? ('与已有目标「' + (it.existing_name || '') + '」重复') : '校验通过') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="divider"></div>
        <div class="form-row">
          <label>重名 / 重复目标处理策略</label>
          <n-radio-group v-model:value="importModal.strategy">
            <div class="flex" style="gap:16px;flex-wrap:wrap">
              <n-radio value="skip">跳过（保留已有配置）</n-radio>
              <n-radio value="overwrite">覆盖（用导入配置更新已有目标，保留原 Key 若为占位符）</n-radio>
            </div>
          </n-radio-group>
        </div>
        <Callout v-if="importSummary.error > 0" tone="bad" title="存在校验失败项">需修正导入文件后重新预览；点击导入会被整体拒绝。</Callout>
        <Callout v-if="importModal.error" tone="bad" title="导入失败" class="mt12">{{ importModal.error }}</Callout>
      </div>
      <div v-else>
        <Callout tone="info" title="导入完成">新增 {{ importModal.result.created }} 个，更新 {{ importModal.result.updated }} 个，跳过 {{ importModal.result.skipped }} 个。</Callout>
      </div>
      <template #footer>
        <template v-if="importModal.step === 'input'">
          <n-button @click="importModal.open = false">取消</n-button>
          <n-button type="primary" @click="previewImport" :disabled="importModal.loading || !importModal.payload" :loading="importModal.loading">校验并预览</n-button>
        </template>
        <template v-else-if="importModal.step === 'preview'">
          <n-button @click="importModal.step = 'input'" :disabled="importModal.loading">上一步</n-button>
          <n-button type="primary" @click="commitImport" :disabled="importModal.loading || importSummary.error > 0" :loading="importModal.loading">确认导入（原子写入）</n-button>
        </template>
        <template v-else>
          <n-button type="primary" @click="importModal.open = false">完成</n-button>
        </template>
      </template>
    </Modal>
  </div>
</template>
