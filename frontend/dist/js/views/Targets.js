const { ref, reactive, computed, onMounted, onBeforeUnmount, watch } = window.Vue;
import { api } from '../api.js';
import { toast } from '../store.js';
import { Modal, ConfirmDialog, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { Kpi, PageHead, SectionHead, FilterBar, StBadge, Callout, Drawer } from '../ui.js';
import {
  fmtMs, fmtNum, fmtPct, fmtTime, fmtDateTime, fmtBytes, errorText, parseHeadersText, headersToText, metricHelp,
} from '../utils.js';

const DEFAULT_SLO = {
  success_rate_min: 95, ttft_p95_ms: 3000, tpot_p95_ms: 120, e2e_p95_ms: 15000,
  kv_cache_usage_max: 0.9, queue_max: 10, consecutive_fail_threshold: 3,
};

const VIEW_KEY = 'mh.targetsView';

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
    extra_headers_text: '', gpu_count: '', gpu_model: '', vram_per_gpu_gb: '', tensor_parallel: 1,
    quantization: '', max_model_len: '', vision_supported: '', notes: '',
    slo: { ...DEFAULT_SLO },
  };
}

function hasNum(v) {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

// 后端返回 naive 本地时间；带时区的时间统一换算为本机时间
function fmtLocal(iso, withDate = false) {
  if (!iso) return '—';
  const s = String(iso);
  const hasTz = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(s);
  if (!hasTz) return withDate ? fmtDateTime(s) : fmtTime(s);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  const base = `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  return withDate ? `${d.getFullYear()}-${base}` : base;
}


function readView() {
  try { return window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'; } catch (e) { return 'cards'; }
}
function writeView(v) {
  try { window.localStorage.setItem(VIEW_KEY, v); } catch (e) { /* 忽略：仅影响持久化 */ }
}

export const TargetsView = {
  components: { Modal, ConfirmDialog, EmptyState, LoadingBlock, MetricHelp, Kpi, PageHead, SectionHead, FilterBar, StBadge, Callout, Drawer },
  props: { query: { type: Object, default: () => ({}) } },
  setup(props) {
    const loading = ref(true);
    const error = ref('');
    const targets = ref([]);
    const probingId = ref('');
    const visionId = ref('');
    const diagId = ref('');
    const cloningId = ref('');

    const viewMode = ref(readView());
    const keyword = ref('');
    const statusFilter = ref('all');
    const selectedIds = ref([]);
    const batch = reactive({ running: false, done: 0, total: 0, ok: 0, fail: 0 });

    const editor = reactive({ open: false, mode: 'create', id: '', saving: false, gpuTouched: false });
    const form = reactive(emptyForm());
    const delState = reactive({ open: false, target: null, loading: false });
    const providers = ref(PROVIDER_FALLBACK.slice());

    const providerMap = computed(() => {
      const map = {};
      providers.value.forEach((p) => { map[p.key] = p; });
      return map;
    });
    const selectedProfile = computed(() => providerMap.value[form.provider] || providerMap.value.auto || PROVIDER_FALLBACK[0]);

    async function loadProviders() {
      try {
        const res = await api.get('/api/providers');
        const items = (res && res.items) || [];
        if (items.length) providers.value = items;
      } catch (e) {
        /* 使用内置预设兜底 */
      }
    }

    // 切换接入类型：按预设填充示例地址 / 模型与 metrics 默认开关（不覆盖已手填的同类型内容）
    function applyProvider(key) {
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

    function providerBadge(t) {
      const caps = (t && t.capabilities) || {};
      const label = (t && t.provider_label) || caps.provider_label || '未识别';
      const version = caps.engine_version || (caps.vllm_version || '');
      return version ? `${label} ${version}` : label;
    }

    function providerTone(t) {
      const key = (t && t.provider_effective) || (t && t.provider) || 'auto';
      if (key === 'vllm' || key === 'sglang') return 'badge-info';
      if (key === 'openai' || key === 'deepseek') return 'badge-purple';
      if (key === 'ollama') return 'badge-teal';
      return 'badge-muted';
    }

    const exportModal = reactive({ open: false, includeKey: false, loading: false });
    const importModal = reactive({
      open: false, step: 'input', fileName: '', file: null, payload: null, preview: null, strategy: 'skip',
      loading: false, result: null, error: '',
    });

    const detail = reactive({
      open: false, id: '', target: null, loading: false, error: '',
    });
    // 地址栏同步开关：挂载时先按深链回填筛选，回填过程不写地址栏
    let hashReady = false;

    async function load() {
      loading.value = true;
      error.value = '';
      try {
        const res = await api.get('/api/targets');
        targets.value = res.items || [];
        const alive = new Set(targets.value.map((t) => t.id));
        selectedIds.value = selectedIds.value.filter((id) => alive.has(id));
      } catch (e) {
        error.value = errorText(e);
      } finally {
        loading.value = false;
      }
    }

    // ---------------- 派生数据 ----------------
    function dialStatusOf(t) {
      return t.latest_dial ? t.latest_dial.status : 'idle';
    }

    const rows = computed(() => targets.value.map((t) => {
      const d = t.latest_dial || null;
      const caps = t.capabilities || null;
      return {
        raw: t,
        id: t.id,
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

    function toggleSelect(id) {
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
    function setView(mode) {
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
    let hashTimer = null;
    watch([keyword, statusFilter], () => {
      if (!hashReady) return;
      if (hashTimer) clearTimeout(hashTimer);
      hashTimer = setTimeout(() => syncHash(), 250);
    });

    // ---------------- 表单 ----------------
    function resetForm() {
      Object.assign(form, emptyForm());
      form.slo = { ...DEFAULT_SLO };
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

    function openEdit(t) {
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
      form.gpu_count = t.gpu_count ?? '';
      editor.gpuTouched = !!(t.gpu_count_confirmed);
      form.gpu_model = t.gpu_model || '';
      form.vram_per_gpu_gb = t.vram_per_gpu_gb ?? '';
      form.tensor_parallel = t.tensor_parallel ?? 1;
      form.quantization = t.quantization || '';
      form.max_model_len = t.max_model_len ?? '';
      form.vision_supported = t.vision_supported === null || t.vision_supported === undefined ? '' : String(!!t.vision_supported);
      form.notes = t.notes || '';
      form.slo = { ...DEFAULT_SLO, ...(t.slo || {}) };
      editor.open = true;
    }

    function buildPayload() {
      const payload = {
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
        vram_per_gpu_gb: form.vram_per_gpu_gb === '' || form.vram_per_gpu_gb === null ? null : Number(form.vram_per_gpu_gb),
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
      if (!form.name.trim()) return toast('请填写目标名称', 'warn');
      if (!/^https?:\/\//.test(form.base_url.trim())) return toast('Base URL 需以 http:// 或 https:// 开头', 'warn');
      if (!form.model.trim()) return toast('请填写模型名', 'warn');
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
    async function probe(t) {
      probingId.value = t.id;
      try {
        const res = await api.post(`/api/targets/${t.id}/probe`);
        const errs = (res.probe && res.probe.errors) || [];
        const label = (res.probe && res.probe.provider_label) || '模型服务';
        const version = (res.probe && (res.probe.engine_version || res.probe.vllm_version)) || '';
        if (errs.length) toast(`探测完成，但发现 ${errs.length} 项异常：${errs[0]}`, 'warn', 5200);
        else toast(`探测成功：${label}${version ? ' ' + version : ''}，往返 ${res.probe.roundtrip_ms != null ? Number(res.probe.roundtrip_ms).toFixed(0) + ' ms' : '—'}`);
        await load();
        if (detail.open && detail.id === t.id) await loadDetail(t.id, true);
      } catch (e) {
        toast(errorText(e), 'error');
      } finally {
        probingId.value = '';
      }
    }

    async function probeSelected() {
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
          const id = queue.shift();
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

    async function testVision(t) {
      visionId.value = t.id;
      try {
        const res = await api.post(`/api/targets/${t.id}/test-vision`, {});
        if (res.success) toast(`视觉测试成功：${(res.content_preview || '').slice(0, 60)}`);
        else toast(`视觉测试失败：${res.error_message || res.error_type || '目标不支持图片输入'}`, 'warn', 5200);
        await load();
      } catch (e) {
        toast(errorText(e), 'error');
      } finally {
        visionId.value = '';
      }
    }

    async function cloneTarget(t) {
      cloningId.value = t.id;
      try {
        const res = await api.post(`/api/targets/${t.id}/clone`);
        toast(`已克隆为「${res.name}」`);
        await load();
      } catch (e) {
        toast(errorText(e), 'error');
      } finally {
        cloningId.value = '';
      }
    }

    function askDelete(t) {
      delState.open = true;
      delState.target = t;
    }
    async function confirmDelete() {
      if (!delState.target) return;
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

    async function diagnostics(t) {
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
    async function loadDetail(id) {
      detail.loading = true;
      detail.error = '';
      try {
        detail.target = await api.get('/api/targets/' + id);
      } catch (e) {
        detail.error = errorText(e);
      } finally {
        detail.loading = false;
      }
    }

    function openDetail(t) {
      detail.open = true;
      detail.id = t.id;
      detail.target = t;
      syncHash();
      loadDetail(t.id);
    }

    function closeDetail() {
      detail.open = false;
      syncHash();
    }

    // ---------------- 导入导出 ----------------
    function openExport() {
      exportModal.open = true;
      exportModal.includeKey = false;
    }
    async function confirmExport() {
      exportModal.loading = true;
      try {
        const name = await api.download('/api/targets/export', {
          method: 'POST',
          body: { include_api_key: exportModal.includeKey, format: 'xlsx' },
          fallbackName: 'targets.xlsx',
        });
        toast(`已导出：${name}`);
        exportModal.open = false;
      } catch (e) {
        toast(errorText(e), 'error');
      } finally {
        exportModal.loading = false;
      }
    }
    async function downloadTemplate() {
      try {
        const name = await api.download('/api/targets/import/template?format=xlsx', { fallbackName: 'targets-template.xlsx' });
        toast(`模板已下载：${name}`);
      } catch (e) {
        toast(errorText(e), 'error');
      }
    }

    function openImport() {
      importModal.open = true;
      importModal.step = 'input';
      importModal.fileName = '';
      importModal.file = null;
      importModal.payload = null;
      importModal.preview = null;
      importModal.strategy = 'skip';
      importModal.result = null;
      importModal.error = '';
    }
    function tableForm(extra = {}) {
      const fd = new FormData();
      fd.append('file', importModal.file, importModal.file.name || 'targets.xlsx');
      Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
      return fd;
    }
    async function onImportFile(ev) {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      importModal.error = '';
      importModal.payload = null;
      importModal.file = null;
      importModal.fileName = file.name || '';
      const lower = importModal.fileName.toLowerCase();
      if (lower.endsWith('.xlsx') || lower.endsWith('.csv')) {
        importModal.file = file;
        return;
      }
      if (lower.endsWith('.json')) {
        try {
          const text = await file.text();
          importModal.payload = JSON.parse(text);
        } catch (e) {
          importModal.error = '文件不是合法的 JSON，请检查后重试，或改用 .xlsx / .csv 表格。';
        }
        return;
      }
      importModal.error = '仅支持 .xlsx / .csv 表格文件，或旧版 .json 文件。';
    }
    async function previewImport() {
      if (!importModal.file && !importModal.payload) return toast('请先选择导入文件', 'warn');
      importModal.loading = true;
      importModal.error = '';
      try {
        if (importModal.file) {
          importModal.preview = await api.postForm('/api/targets/import/table/preview', tableForm());
        } else {
          importModal.preview = await api.post('/api/targets/import/preview', importModal.payload);
        }
        importModal.step = 'preview';
      } catch (e) {
        importModal.error = errorText(e);
      } finally {
        importModal.loading = false;
      }
    }
    async function commitImport() {
      importModal.loading = true;
      importModal.error = '';
      try {
        if (importModal.file) {
          importModal.result = await api.postForm('/api/targets/import/table/commit', tableForm({ conflict_strategy: importModal.strategy }));
        } else {
          const body = { ...importModal.payload, conflict_strategy: importModal.strategy };
          importModal.result = await api.post('/api/targets/import/commit', body);
        }
        importModal.step = 'done';
        toast(`导入完成：新增 ${importModal.result.created}，更新 ${importModal.result.updated}，跳过 ${importModal.result.skipped}`);
        await load();
      } catch (e) {
        importModal.error = errorText(e);
        if (e.details && e.details.items) {
          importModal.error += ' ' + e.details.items.map((x) => `第 ${x.index + 1} 项：${x.reason}`).join('；');
        }
      } finally {
        importModal.loading = false;
      }
    }

    const importSummary = computed(() => (importModal.preview && importModal.preview.summary) || { create: 0, duplicate: 0, error: 0 });
    const localSample = () => openCreate(true);
    const goDial = (t) => { window.location.hash = '#/dial?target=' + t.id; };

    // 深链指定的目标：目标列表可能晚一拍才就绪（慢盘或接口排队），先尝试，未命中则等列表更新再补开
    let focusPending = '';
    let focusTimer = null;
    function attemptFocus() {
      if (!focusPending) return;
      const found = targets.value.find((t) => t.id === focusPending);
      if (!found) return;
      focusPending = '';
      clearTimeout(focusTimer);
      focusTimer = null;
      if (!detail.open) openDetail(found);
    }
    function restoreFocus(id) {
      focusPending = String(id);
      attemptFocus();
      if (!focusPending) return;
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => { focusTimer = null; attemptFocus(); }, 600);
    }
    watch(targets, attemptFocus);
    onBeforeUnmount(() => {
      focusPending = '';
      clearTimeout(focusTimer);
      clearTimeout(hashTimer);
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

    return {
      loading, error, targets, probingId, visionId, diagId, cloningId, editor, form, delState, exportModal, importModal,
      viewMode, keyword, statusFilter, selectedIds, batch, rows, filtered, summary, allSelected, detail,
      toggleSelect, toggleSelectAll, setView, resetFilter, clearSelection,
      importSummary, load, openCreate, openEdit, saveTarget, probe, probeSelected, testVision, cloneTarget,
      askDelete, confirmDelete, diagnostics, openExport, confirmExport, downloadTemplate, openImport, onImportFile,
      previewImport, commitImport, openDetail, closeDetail, loadDetail,
      localSample, goDial,
      fmtMs, fmtNum, fmtPct, fmtBytes, fmtLocal, hasNum, metricHelp,
      providers, selectedProfile, applyProvider, providerBadge, providerTone,
    };
  },
  template: `
  <div class="fade-in">
    <PageHead title="模型目标" desc="登记 OpenAI 兼容模型服务（vLLM / Ollama / OpenAI 等），按接入类型探测能力，支持导入导出与诊断包。">
      <template #actions>
        <button class="btn" @click="openImport">导入表格</button>
        <button class="btn" @click="openExport">导出表格</button>
        <button class="btn btn-primary" @click="openCreate(false)">＋ 新增目标</button>
      </template>
    </PageHead>

    <Callout v-if="error" tone="bad" title="目标列表加载失败">
      <div>原因：{{ error }}</div>
      <div>建议：确认本机平台进程仍在运行（端口 8765）后重试；若持续失败请到「设置」查看系统信息。</div>
      <div class="mt8"><button class="btn btn-sm" @click="load">重试</button></div>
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

      <FilterBar class="filter-embed">
        <span class="filter-label">筛选</span>
        <input class="input filter-grow" v-model="keyword" placeholder="搜索目标名称、模型名或地址" />
        <select class="input" v-model="statusFilter" aria-label="按拨测状态筛选目标">
          <option value="all">全部状态</option>
          <option value="success">最近拨测成功</option>
          <option value="partial">部分成功</option>
          <option value="failed">失败</option>
          <option value="idle">待拨测</option>
          <option value="unprobed">未探测</option>
        </select>
        <button class="btn btn-sm btn-ghost" @click="resetFilter">重置</button>
        <span class="small muted">共 {{ filtered.length }} / {{ rows.length }} 个目标</span>
      </FilterBar>

      <div class="flex flex-wrap mb12" style="gap:8px">
        <label class="switch small muted"><input type="checkbox" :checked="allSelected" @change="toggleSelectAll" /><span class="switch-track"></span>全选当前筛选结果</label>
        <span class="small muted">已选 {{ selectedIds.length }} 个</span>
        <button class="btn btn-sm" @click="probeSelected" :disabled="batch.running || !selectedIds.length">
          <span v-if="batch.running" class="spinner"></span>{{ batch.running ? ('批量探测中 ' + batch.done + ' / ' + batch.total) : '批量探测' }}
        </button>
        <button class="btn btn-sm btn-ghost" @click="clearSelection" :disabled="!selectedIds.length">清空选择</button>
        <span class="small muted">批量探测并行执行（最多同时 3 个），不改变目标配置。</span>
      </div>

      <div v-if="loading" class="card card-pad"><LoadingBlock :rows="4" /></div>

      <EmptyState v-else-if="!rows.length" title="还没有模型目标" desc="登记第一个模型服务（vLLM / Ollama / OpenAI 等）后，就可以进行连通性探测与拨测。">
        <div class="flex" style="justify-content:center">
          <button class="btn btn-primary" @click="openCreate(false)">新增目标</button>
          <button class="btn" @click="localSample">填入本机 vLLM 示例</button>
        </div>
      </EmptyState>

      <EmptyState v-else-if="!filtered.length" title="没有符合筛选条件的目标" desc="可放宽筛选条件或重置后重试。">
        <button class="btn" @click="resetFilter">重置筛选</button>
      </EmptyState>

      <!-- 卡片视图：结论优先，配置与能力按需展开 -->
      <div v-else-if="viewMode === 'cards'" class="targets-grid">
        <div v-for="r in filtered" :key="r.id" class="target-item">
          <div class="target-card-head">
            <div style="min-width:0">
              <div class="flex" style="gap:6px">
                <input type="checkbox" :checked="selectedIds.includes(r.id)" @change="toggleSelect(r.id)" :aria-label="'选择 ' + r.name" />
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
              <button class="btn btn-sm btn-primary" @click="goDial(r.raw)">立即拨测</button>
              <button class="btn btn-sm" @click="openDetail(r.raw)">详情</button>
              <details class="adv target-more">
                <summary>更多</summary>
                <div class="adv-body flex flex-wrap" style="gap:6px">
                  <button class="btn btn-sm" @click="probe(r.raw)" :disabled="probingId === r.id">
                    <span v-if="probingId === r.id" class="spinner"></span>{{ probingId === r.id ? '探测中' : '探测' }}
                  </button>
                  <button class="btn btn-sm" @click="openEdit(r.raw)">编辑</button>
                  <button class="btn btn-sm btn-danger" @click="askDelete(r.raw)">删除</button>
                  <button class="btn btn-sm" @click="testVision(r.raw)" :disabled="visionId === r.id">
                    <span v-if="visionId === r.id" class="spinner"></span>{{ visionId === r.id ? '测试中' : '视觉测试' }}
                  </button>
                  <button class="btn btn-sm" @click="cloneTarget(r.raw)" :disabled="cloningId === r.id">{{ cloningId === r.id ? '克隆中' : '克隆' }}</button>
                  <button class="btn btn-sm" @click="diagnostics(r.raw)" :disabled="diagId === r.id">{{ diagId === r.id ? '生成中' : '诊断包' }}</button>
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
                <div class="kv"><span class="kv-k">SLO</span><span class="kv-v">成功率 ≥ {{ (r.raw.slo && r.raw.slo.success_rate_min) || 95 }}%，TTFT P95 ≤ {{ (r.raw.slo && r.raw.slo.ttft_p95_ms) || 3000 }} ms</span></div>
                <div class="kv"><span class="kv-k">API Key</span><span class="kv-v mono">{{ r.raw.has_api_key ? r.raw.api_key_masked : '未配置' }}</span></div>
              </div>
              <div class="small muted">最近探测：{{ r.raw.last_probe_at ? fmtLocal(r.raw.last_probe_at) : '未探测' }}<template v-if="r.raw.capabilities && hasNum(r.raw.capabilities.roundtrip_ms)"> · 往返 {{ fmtNum(r.raw.capabilities.roundtrip_ms, 0) }} ms</template><template v-if="r.raw.capabilities && r.raw.capabilities.metrics_reason && !r.raw.capabilities.metrics_supported"> · 指标：{{ r.raw.capabilities.metrics_reason }}</template></div>
              <div v-if="r.raw.capabilities && r.raw.capabilities.warnings && r.raw.capabilities.warnings.length" class="small muted mt8">提示：{{ r.raw.capabilities.warnings.join('；') }}</div>
            </div>
          </details>
          </div>
        </div>
        <button v-if="filtered.length" type="button" class="target-add-tile" @click="openCreate(false)">
          <span class="target-add-plus" aria-hidden="true">＋</span>
          <span class="target-add-title">新增目标</span>
          <span class="target-add-desc">登记另一个 OpenAI 兼容服务，或从表格导入</span>
        </button>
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
              <td><input type="checkbox" :checked="selectedIds.includes(r.id)" @change="toggleSelect(r.id)" :aria-label="'选择 ' + r.name" /></td>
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
                  <button class="btn btn-sm btn-primary" @click="goDial(r.raw)">拨测</button>
                  <button class="btn btn-sm" @click="openDetail(r.raw)">详情</button>
                  <button class="btn btn-sm btn-ghost" @click="openEdit(r.raw)">编辑</button>
                  <button class="btn btn-sm btn-ghost" @click="askDelete(r.raw)">删除</button>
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
        <div class="mt8"><button class="btn btn-sm" @click="loadDetail(detail.id)">重试</button></div>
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
        <button class="btn btn-danger" @click="detail.target && askDelete(detail.target)">删除</button>
        <button class="btn" @click="detail.target && diagnostics(detail.target)" :disabled="detail.target && diagId === detail.target.id">{{ detail.target && diagId === detail.target.id ? '生成中' : '诊断包' }}</button>
        <button class="btn" @click="detail.target && openEdit(detail.target)">编辑</button>
        <button class="btn" @click="detail.target && probe(detail.target)" :disabled="detail.target && probingId === detail.target.id">探测</button>
        <button class="btn btn-primary" @click="detail.target && goDial(detail.target)">立即拨测</button>
      </template>
    </Drawer>

    <!-- 编辑 / 新增 -->
    <Modal v-if="editor.open" :title="editor.mode === 'create' ? '新增模型目标' : '编辑模型目标'"
      :subtitle="editor.mode === 'create' ? '选择接入类型并填写连接与硬件信息；仅需标准 OpenAI 兼容接口即可拨测' : 'API Key 留空表示保持不变；探测可随后在卡片上执行'"
      size="modal-wide" @close="editor.open = false">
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
            <button v-if="editor.mode === 'create'" class="btn btn-sm btn-ghost" @click="localSample">填入本机 vLLM 示例</button>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">基本信息</div>
          <div class="form-grid">
            <div class="form-row">
              <label>目标名称 <span style="color:var(--danger)">*</span></label>
              <input class="input" v-model="form.name" placeholder="例如：生产 Qwen2.5-VL-7B 节点" />
            </div>
            <div class="form-row">
              <label>备注</label>
              <input class="input" v-model="form.notes" placeholder="可选" />
            </div>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">连接与鉴权</div>
          <div class="form-grid">
            <div class="form-row span-2">
              <label>Base URL <span style="color:var(--danger)">*</span></label>
              <input class="input mono" v-model="form.base_url" :placeholder="selectedProfile ? selectedProfile.base_url_example : 'http://127.0.0.1:8000/v1'" />
              <span class="form-hint">仅允许 http:// 与 https://；OpenAI 兼容地址通常以 /v1 结尾，平台会按接入类型推导根路径与可选探测端点</span>
            </div>
            <div class="form-row">
              <label>模型名 <span style="color:var(--danger)">*</span></label>
              <input class="input mono" v-model="form.model" :placeholder="selectedProfile ? selectedProfile.model_example : 'qwen2-vl-2b-awq'" />
            </div>
            <div class="form-row">
              <label>API Key</label>
              <input class="input" type="password" v-model="form.api_key" :placeholder="editor.mode === 'edit' ? '留空保持不变' : '可选，仅保存在本机数据库'" autocomplete="new-password" />
              <label class="switch small muted" v-if="editor.mode === 'edit'">
                <input type="checkbox" v-model="form.clear_api_key" /><span class="switch-track"></span>清除已保存的 Key
              </label>
            </div>
            <div class="form-row">
              <label>请求超时（秒）</label>
              <input class="input" type="number" v-model.number="form.timeout_sec" min="1" max="3600" />
            </div>
            <div class="form-row">
              <label>指标与请求头</label>
              <div class="flex flex-wrap" style="gap:14px;min-height:38px">
                <label class="switch"><input type="checkbox" v-model="form.metrics_enabled" /><span class="switch-track"></span>采集服务端指标</label>
                <label class="switch"><input type="checkbox" v-model="form.tls_verify" /><span class="switch-track"></span>TLS 证书校验</label>
              </div>
              <span class="form-hint" v-if="selectedProfile && !selectedProfile.supports_metrics">当前接入类型不提供 /metrics：建议关闭「采集服务端指标」；如使用自建 Prometheus 代理可手工填写 Metrics 地址。</span>
              <span class="form-hint" v-if="!form.tls_verify" style="color:var(--warning)">关闭 TLS 校验存在中间人风险，仅建议在内网自签环境临时使用</span>
            </div>
            <div class="form-row span-2">
              <label>Metrics 地址（仅自托管引擎需要，留空自动推导为 根地址/metrics）</label>
              <input class="input mono" v-model="form.metrics_url" placeholder="http://127.0.0.1:8000/metrics" />
            </div>
            <div class="form-row">
              <label>自定义 CA 证书路径（可选）</label>
              <input class="input mono" v-model="form.ca_cert_path" placeholder="/etc/ssl/certs/internal-ca.pem" />
            </div>
            <div class="form-row">
              <label>自定义请求头（每行 Key: Value）</label>
              <textarea class="input mono" v-model="form.extra_headers_text" rows="2" placeholder="X-Custom-Header: value"></textarea>
              <span class="form-hint">敏感头值会脱敏展示；编辑时保留掩码占位即不覆盖原值</span>
            </div>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">硬件与模型</div>
          <div class="form-grid g3">
            <div class="form-row">
              <label>GPU 卡数 <MetricHelp :text="metricHelp.perGpu" /></label>
              <input class="input" type="number" min="1" v-model="form.gpu_count" @input="editor.gpuTouched = true" placeholder="留空按 1 卡（未确认）" />
              <span class="form-hint">用于每卡归一化；未填写将标注「未确认」</span>
            </div>
            <div class="form-row">
              <label>GPU 型号</label>
              <input class="input" v-model="form.gpu_model" placeholder="NVIDIA RTX 3060" />
            </div>
            <div class="form-row">
              <label>单卡显存（GB）</label>
              <input class="input" type="number" step="0.1" v-model="form.vram_per_gpu_gb" placeholder="12" />
            </div>
            <div class="form-row">
              <label>张量并行 TP</label>
              <input class="input" type="number" min="1" v-model="form.tensor_parallel" />
            </div>
            <div class="form-row">
              <label>量化方式</label>
              <input class="input" v-model="form.quantization" placeholder="AWQ / GPTQ / FP16" />
            </div>
            <div class="form-row">
              <label>最大上下文长度</label>
              <input class="input" type="number" min="1" v-model="form.max_model_len" placeholder="留空可由 /v1/models 自动探测" />
            </div>
            <div class="form-row">
              <label>多模态（图片）支持</label>
              <select class="input" v-model="form.vision_supported">
                <option value="">未探测</option>
                <option value="true">支持</option>
                <option value="false">不支持</option>
              </select>
            </div>
          </div>
        </div>

        <details class="adv">
          <summary>高级：SLO 与健康阈值（用于后续监测与推荐）</summary>
          <div class="adv-body form-grid g3">
            <div class="form-row"><label>成功率下限（%）</label><input class="input" type="number" step="0.1" v-model.number="form.slo.success_rate_min" /></div>
            <div class="form-row"><label>TTFT P95 上限（ms）</label><input class="input" type="number" v-model.number="form.slo.ttft_p95_ms" /></div>
            <div class="form-row"><label>TPOT P95 上限（ms/token）</label><input class="input" type="number" v-model.number="form.slo.tpot_p95_ms" /></div>
            <div class="form-row"><label>E2E P95 上限（ms）</label><input class="input" type="number" v-model.number="form.slo.e2e_p95_ms" /></div>
            <div class="form-row"><label>KV Cache 上限（0–1）</label><input class="input" type="number" step="0.05" v-model.number="form.slo.kv_cache_usage_max" /></div>
            <div class="form-row"><label>队列长度上限</label><input class="input" type="number" v-model.number="form.slo.queue_max" /></div>
            <div class="form-row"><label>连续失败阈值</label><input class="input" type="number" v-model.number="form.slo.consecutive_fail_threshold" /></div>
          </div>
        </details>
      </div>
      <template #footer>
        <button class="btn" @click="editor.open = false" :disabled="editor.saving">取消</button>
        <button class="btn btn-primary" @click="saveTarget" :disabled="editor.saving">
          <span v-if="editor.saving" class="spinner"></span>{{ editor.saving ? '保存中' : '保存目标' }}
        </button>
      </template>
    </Modal>

    <!-- 删除确认 -->
    <ConfirmDialog v-if="delState.open" title="删除目标" :danger="true" confirm-text="确认删除" :loading="delState.loading"
      :message="'确定删除目标「' + (delState.target ? delState.target.name : '') + '」吗？\\n历史拨测记录会保留目标名称、模型名与 GPU 卡数快照，不会丢失。'"
      @cancel="delState.open = false" @confirm="confirmDelete" />

    <!-- 导出 -->
    <Modal v-if="exportModal.open" title="导出目标配置" subtitle="生成 Excel 表格（.xlsx），可用于备份、批量编辑或在其他电脑导入" @close="exportModal.open = false">
      <Callout tone="info">默认导出不含 API Key 与敏感请求头值；勾选后会以明文包含，请妥善保管导出文件。</Callout>
      <label class="switch mt12">
        <input type="checkbox" v-model="exportModal.includeKey" /><span class="switch-track"></span>
        导出包含 API Key 与敏感请求头（高风险）
      </label>
      <Callout v-if="exportModal.includeKey" tone="warn" title="高风险操作">导出文件将包含明文密钥，请仅在可信介质中使用。</Callout>
      <template #footer>
        <button class="btn" @click="exportModal.open = false" :disabled="exportModal.loading">取消</button>
        <button class="btn" :class="exportModal.includeKey ? 'btn-danger-solid' : 'btn-primary'" @click="confirmExport" :disabled="exportModal.loading">
          <span v-if="exportModal.loading" class="spinner"></span>{{ exportModal.loading ? '导出中' : '确认导出' }}
        </button>
      </template>
    </Modal>

    <!-- 导入 -->
    <Modal v-if="importModal.open" title="导入目标配置" :subtitle="'支持 Excel 表格（.xlsx）与 CSV；导入为单事务原子写入，任一项校验失败则整体取消'"
      size="modal-wide" @close="importModal.open = false">
      <div v-if="importModal.step === 'input'">
        <div class="form-row mb12">
          <label>选择表格文件</label>
          <label class="file-picker">
            <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" @change="onImportFile" aria-label="选择要导入的 Excel 或 CSV 文件" />
            <span class="btn btn-sm file-picker-btn" aria-hidden="true">选择文件</span>
            <span class="file-picker-name" :class="{ 'is-empty': !importModal.fileName }">{{ importModal.fileName || '未选择文件（支持 .xlsx / .csv）' }}</span>
          </label>
          <span class="form-hint">还没有文件？<a href="javascript:void(0)" @click="downloadTemplate">下载示例模板</a> 对照填写。</span>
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
          <div class="flex" style="gap:16px">
            <label class="flex" style="cursor:pointer"><input type="radio" value="skip" v-model="importModal.strategy" /> 跳过（保留已有配置）</label>
            <label class="flex" style="cursor:pointer"><input type="radio" value="overwrite" v-model="importModal.strategy" /> 覆盖（用导入配置更新已有目标，保留原 Key 若为占位符）</label>
          </div>
        </div>
        <Callout v-if="importSummary.error > 0" tone="bad" title="存在校验失败项">需修正导入文件后重新预览；点击导入会被整体拒绝。</Callout>
        <Callout v-if="importModal.error" tone="bad" title="导入失败">{{ importModal.error }}</Callout>
      </div>
      <div v-else>
        <Callout tone="info" title="导入完成">新增 {{ importModal.result.created }} 个，更新 {{ importModal.result.updated }} 个，跳过 {{ importModal.result.skipped }} 个。</Callout>
      </div>
      <template #footer>
        <template v-if="importModal.step === 'input'">
          <button class="btn" @click="importModal.open = false">取消</button>
          <button class="btn btn-primary" @click="previewImport" :disabled="importModal.loading || (!importModal.file && !importModal.payload)">
            <span v-if="importModal.loading" class="spinner"></span>校验并预览
          </button>
        </template>
        <template v-else-if="importModal.step === 'preview'">
          <button class="btn" @click="importModal.step = 'input'" :disabled="importModal.loading">上一步</button>
          <button class="btn btn-primary" @click="commitImport" :disabled="importModal.loading || importSummary.error > 0">
            <span v-if="importModal.loading" class="spinner"></span>确认导入（原子写入）
          </button>
        </template>
        <template v-else>
          <button class="btn btn-primary" @click="importModal.open = false">完成</button>
        </template>
      </template>
    </Modal>
  </div>`,
};
