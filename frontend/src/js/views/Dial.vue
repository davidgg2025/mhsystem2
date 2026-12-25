<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { NButton, NButtonGroup, NInput, NInputNumber, NRadioButton, NRadioGroup, NSelect, NSlider, NSwitch } from 'naive-ui';
import { api } from '../api';
import { store, toast } from '../store';
import { MetricHelp, Modal, ConfirmDialog, EmptyState, LoadingBlock } from '../components.js';
import { DialResultPanel } from '../components-result.js';
import { Kpi, PageHead, SectionHead, FilterBar, StBadge, Callout } from '../ui.js';
import {
  errorText, fmtMs, fmtNum, fmtPct, fmtTokens, fmtLocalTime, hitSourceLabel, metricHelp, strategySummary,
} from '../utils';

const props = defineProps<{ query?: Record<string, string>; embedded?: boolean }>();

const PRESETS = [
  {
    key: 'conservative', label: '保守', desc: '低并发短输入，用于连通性与基线确认',
    params: { stream: true, cache_scenario: 'cold', hit_rate: 50, input_tokens: 256, block_size: 16, warmup_count: 0, max_tokens: 32, temperature: 0, concurrency: 1, ignore_eos: true },
  },
  {
    key: 'recommended', label: '推荐', desc: '默认基线：512 输入、热缓存、并发 4',
    params: { stream: true, cache_scenario: 'hot', hit_rate: 50, input_tokens: 512, block_size: 16, warmup_count: 1, max_tokens: 64, temperature: 0, concurrency: 4, ignore_eos: true },
  },
  {
    key: 'aggressive', label: '激进', desc: '长输入高并发，用于观察延迟与吞吐边界',
    params: { stream: true, cache_scenario: 'hot', hit_rate: 80, input_tokens: 2048, block_size: 16, warmup_count: 3, max_tokens: 128, temperature: 0, concurrency: 16, ignore_eos: true },
  },
];

function hasNum(v: any): boolean {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

// 后端返回 naive 本地时间；带时区的时间统一换算为本机时间（实现见 utils.fmtLocalTime）
const fmtLocal = fmtLocalTime;

const loading = ref(true);
const loadError = ref('');
const targets = ref<any[]>([]);
const settings = ref<any>({});
const images = ref<any[]>([]);
const timeInfo = ref<any>(null);
const strategies = ref<any[]>([]);
const appliedStrategyId = ref('');
const running = ref(false);
const result = ref<any>(store.lastDialResult || null);
const formError = ref('');
const uploading = ref(false);
const imageInput = ref<HTMLInputElement | null>(null);
const strategyError = ref('');
const strategyLoadError = ref('');
const strategyKeyword = ref('');
const activePreset = ref('');
let pollTimer: any = null;
let formInitialized = false;

const strategyModal = reactive<any>({
  open: false,
  id: '',
  name: '',
  description: '',
  saving: false,
  image_ids: [],
  draft: { stream: true, cache_scenario: 'cold', hit_rate: 50, input_tokens: 512, block_size: 16, warmup_count: 1, max_tokens: 32, temperature: 0, concurrency: 1, ignore_eos: true },
});
const delStrategy = reactive<any>({ open: false, strategy: null, loading: false });

const form = reactive<any>({
  target_id: '',
  stream: true,
  cache_scenario: 'cold',
  hit_rate: 50,
  input_tokens: 512,
  block_size: 16,
  warmup_count: 1,
  max_tokens: 32,
  temperature: 0,
  concurrency: 1,
  ignore_eos: true,
  image_id: '',
});

const selectedTarget = computed(() => targets.value.find((t: any) => t.id === form.target_id) || null);
const appliedStrategy = computed(() => strategies.value.find((s: any) => s.id === appliedStrategyId.value) || null);
const maxModelLen = computed(() => (selectedTarget.value && selectedTarget.value.max_model_len) || null);
const inputMaxAllowed = computed(() => (maxModelLen.value ? Math.max(0, maxModelLen.value - Number(form.max_tokens || 0)) : null));
const contextExceeded = computed(() => inputMaxAllowed.value !== null && Number(form.input_tokens) + Number(form.max_tokens) > maxModelLen.value);
const selectedImage = computed(() => images.value.find((i: any) => i.id === form.image_id) || null);

const targetOptions = computed(() => targets.value.map((t: any) => ({ value: t.id, label: `${t.name} · ${t.model}` })));
const strategyOptions = computed(() => [
  { value: '', label: '不使用策略（手动配置）' },
  ...strategies.value.map((s: any) => ({ value: s.id, label: s.name })),
]);

const strategyModalPreview = computed(() => strategySummary({ params: buildDraftParams() }));

const filteredStrategies = computed(() => {
  const kw = strategyKeyword.value.trim().toLowerCase();
  if (!kw) return strategies.value;
  return strategies.value.filter((s: any) => `${s.name || ''} ${s.description || ''} ${strategySummary(s)}`.toLowerCase().includes(kw));
});

const activePresetDesc = computed(() => (PRESETS.find((p) => p.key === activePreset.value) || { desc: '保守：低并发短输入；推荐：默认基线；激进：长输入高并发' }).desc);

// 套用预设/策略后记录参数快照，用于提示用户是否已手动改过参数
const appliedSnapshot = ref('');
function currentParamsSnapshot(): string { return JSON.stringify(buildParams()); }
const strategyModified = computed(() => !!(appliedStrategyId.value && appliedSnapshot.value && currentParamsSnapshot() !== appliedSnapshot.value));
const presetModified = computed(() => !!(activePreset.value && appliedSnapshot.value && currentParamsSnapshot() !== appliedSnapshot.value));
const configSourceLabel = computed(() => {
  if (appliedStrategy.value) return `策略「${appliedStrategy.value.name}」${strategyModified.value ? '（已修改）' : ''}`;
  if (activePreset.value) {
    const preset = PRESETS.find((p) => p.key === activePreset.value);
    return `预设「${preset ? preset.label : activePreset.value}」${presetModified.value ? '（已修改）' : ''}`;
  }
  return '手动配置';
});

async function loadAll() {
  loading.value = true;
  loadError.value = '';
  try {
    const [tRes, sRes, iRes, timeRes, stRes]: any[] = await Promise.all([
      api.get('/api/targets'),
      api.get('/api/settings'),
      api.get('/api/images'),
      api.get('/api/system/time'),
      api.get('/api/strategies'),
    ]);
    targets.value = tRes.items || [];
    settings.value = sRes || {};
    images.value = iRes.items || [];
    timeInfo.value = timeRes;
    strategies.value = stRes.items || [];
    strategyLoadError.value = '';
    if (!formInitialized) {
      form.max_tokens = settings.value.default_dial_max_tokens || 32;
      form.concurrency = settings.value.default_dial_concurrency || 1;
      form.warmup_count = settings.value.default_warmup_requests ?? 1;
      form.ignore_eos = settings.value.default_ignore_eos !== false;
      form.block_size = settings.value.default_block_size || 16;
    }
    if (props.query && props.query.target && targets.value.some((t: any) => t.id === props.query!.target)) {
      form.target_id = props.query.target;
    } else if (!form.target_id && targets.value.length) {
      form.target_id = targets.value[0].id;
    }
    if (!formInitialized && props.query && props.query.strategy) {
      const found = strategies.value.find((s: any) => s.id === props.query!.strategy);
      if (found) applyStrategy(found, true);
    }
    formInitialized = true;
  } catch (e) {
    loadError.value = errorText(e);
  } finally {
    loading.value = false;
  }
}

async function loadStrategies() {
  try {
    const res: any = await api.get('/api/strategies');
    strategies.value = res.items || [];
    strategyLoadError.value = '';
    if (appliedStrategyId.value && !strategies.value.some((s: any) => s.id === appliedStrategyId.value)) {
      appliedStrategyId.value = '';
      appliedSnapshot.value = '';
    }
  } catch (e) {
    // 保留上次策略并显式提示，成功后自动清除
    strategyLoadError.value = errorText(e);
  }
}

watch(() => form.target_id, () => {
  formError.value = '';
});
watch([() => form.max_tokens, () => form.input_tokens], () => {
  if (contextExceeded.value) formError.value = validateParams();
  else if (formError.value.includes('超过最大上下文')) formError.value = '';
});

function setScenario(value: string) {
  form.cache_scenario = value;
  if (value === 'cold') form.warmup_count = 0;
  if (value === 'hot' && !form.warmup_count) form.warmup_count = 1;
}

function applyPreset(preset: any) {
  if (!preset) return;
  const maxC = Number(settings.value.max_dial_concurrency || 50);
  const next: any = { ...preset.params };
  next.concurrency = Math.min(next.concurrency, maxC);
  if (inputMaxAllowed.value !== null) next.input_tokens = Math.max(1, Math.min(next.input_tokens, inputMaxAllowed.value));
  Object.assign(form, next);
  appliedStrategyId.value = '';
  activePreset.value = preset.key;
  appliedSnapshot.value = currentParamsSnapshot();
  formError.value = '';
  toast(`已套用「${preset.label}」预设：${preset.desc}`, 'success', 2800);
}
function onPresetChange(key: string) {
  applyPreset(PRESETS.find((p) => p.key === key));
}

function buildParams(): any {
  const params: any = {
    stream: form.stream,
    cache_scenario: form.cache_scenario,
    input_tokens: Number(form.input_tokens),
    block_size: Number(form.block_size),
    warmup_count: Number(form.warmup_count),
    max_tokens: Number(form.max_tokens),
    temperature: Number(form.temperature),
    concurrency: Number(form.concurrency),
    ignore_eos: !!form.ignore_eos,
  };
  if (form.cache_scenario === 'target') params.hit_rate = Number(form.hit_rate);
  if (form.image_id) params.image_ids = [form.image_id];
  return params;
}

function validateParams(): string {
  if (Number(form.input_tokens) < 1) return '输入长度必须为正整数';
  if (Number(form.max_tokens) < 1) return 'max_tokens 必须为正整数';
  if (Number(form.max_tokens) > 8192) return 'max_tokens 应在 1–8192 之间';
  if (!(Number(form.block_size) >= 1 && Number(form.block_size) <= 256)) return 'block 大小应在 1–256 之间';
  if (form.cache_scenario !== 'cold' && Number(form.input_tokens) < Number(form.block_size)) {
    return `命中率场景要求输入长度不小于 block 大小 ${form.block_size}`;
  }
  if (form.cache_scenario === 'target' && !(Number(form.hit_rate) >= 0 && Number(form.hit_rate) <= 100)) {
    return '理论命中率应在 0–100 之间';
  }
  if (!(Number(form.warmup_count) >= 0 && Number(form.warmup_count) <= 20)) return '预热请求数应在 0–20 之间';
  if (!(Number(form.temperature) >= 0 && Number(form.temperature) <= 2)) return 'temperature 应在 0–2 之间';
  const maxC = Number(settings.value.max_dial_concurrency || 50);
  if (Number(form.concurrency) < 1 || Number(form.concurrency) > maxC) return `单轮并发应在 1–${maxC} 之间`;
  if (contextExceeded.value) return `输入长度 ${form.input_tokens} + max_tokens ${form.max_tokens} 超过最大上下文 ${maxModelLen.value}`;
  return '';
}

function validate(): string {
  if (!form.target_id) return '请先选择目标（若列表为空，请到「模型目标」页新增）';
  return validateParams();
}

async function startDial() {
  if (running.value) return;
  formError.value = validate();
  if (formError.value) return;
  running.value = true;
  try {
    const record: any = await api.post('/api/dials', { target_id: form.target_id, ...buildParams() });
    result.value = record;
    store.lastDialResult = record;
    store.dialRefresh++;
    if (record.status === 'success') toast(`拨测完成：成功率 ${record.success_rate}%${record.ttft_p95_ms != null ? '，TTFT P95 ' + Number(record.ttft_p95_ms).toFixed(1) + ' ms' : ''}`);
    else if (record.status === 'partial') toast('拨测部分成功，请查看诊断信息', 'warn', 5000);
    else toast('拨测失败，请查看诊断信息', 'error', 5000);
  } catch (e) {
    formError.value = errorText(e);
    toast(formError.value, 'error', 5000);
  } finally {
    running.value = false;
  }
}

// ---------------- 结果：结论 / 指标表 / 诊断 ----------------
const verdict = computed(() => {
  const r = result.value;
  if (!r) return null;
  const sr = hasNum(r.success_rate) ? Number(r.success_rate) : null;
  if (r.status === 'success') {
    return {
      tone: 'ok',
      text: `本轮拨测成功：${r.success_count ?? '—'} / ${r.total_count ?? '—'} 请求成功`
        + (hasNum(r.ttft_p95_ms) ? `，TTFT P95 ${fmtMs(r.ttft_p95_ms)}` : '')
        + (hasNum(r.per_gpu_gen_tps) ? `，每卡吞吐 ${fmtNum(r.per_gpu_gen_tps, 1)} tok/s` : ''),
    };
  }
  if (r.status === 'partial') {
    return { tone: 'warn', text: `本轮拨测部分成功：成功率 ${sr === null ? '—' : fmtPct(sr, 1)}，存在失败请求，请查看下方诊断。` };
  }
  return { tone: 'bad', text: `本轮拨测失败：成功率 ${sr === null ? '—' : fmtPct(sr, 1)}，请查看诊断与逐请求明细。` };
});

const resultKpis = computed(() => {
  const r = result.value;
  if (!r) return [];
  return [
    {
      label: '成功率',
      value: hasNum(r.success_rate) ? fmtNum(r.success_rate, 1) : null,
      unit: '%',
      tone: !hasNum(r.success_rate) ? '' : (Number(r.success_rate) >= 100 ? 'ok' : (Number(r.success_rate) > 0 ? 'warn' : 'bad')),
      tip: metricHelp.successRate,
      sub: hasNum(r.success_rate) ? `样本 ${r.success_count ?? '—'} / ${r.total_count ?? '—'} 请求` : '未提供',
    },
    {
      label: 'TTFT P95',
      value: r.stream && hasNum(r.ttft_p95_ms) ? fmtMs(r.ttft_p95_ms) : null,
      unit: '',
      tone: '',
      tip: metricHelp.ttft,
      sub: !r.stream ? '不适用（非流式）' : (hasNum(r.ttft_p95_ms) ? `P50 ${fmtMs(r.ttft_p50_ms)} · P99 ${fmtMs(r.ttft_p99_ms)}` : '未提供'),
    },
    {
      label: '每卡输出吞吐',
      value: hasNum(r.per_gpu_gen_tps) ? fmtNum(r.per_gpu_gen_tps, 1) : null,
      unit: 'tok/s',
      tone: '',
      tip: metricHelp.perGpu,
      sub: hasNum(r.per_gpu_gen_tps) ? `${r.gpu_count} 卡${r.gpu_count_confirmed ? '' : '（未确认，按 1 卡计）'}` : '未提供',
    },
    {
      label: '实际命中率',
      value: hasNum(r.actual_hit_rate) ? fmtNum(r.actual_hit_rate, 2) : null,
      unit: '%',
      tone: '',
      tip: metricHelp.hitActual,
      sub: hasNum(r.actual_hit_rate) ? `来源：${hitSourceLabel(r.actual_hit_rate_source)}` : '未提供（目标无缓存计费字段）',
    },
  ];
});

const metricRows = computed(() => {
  const r = result.value;
  if (!r) return [];
  const rows: any[] = [];
  const add = (label: string, value: string, note: string) => rows.push({ label, value, note });
  add('成功率', hasNum(r.success_rate) ? fmtPct(r.success_rate, 1) : '—', `${r.success_count ?? '—'} / ${r.total_count ?? '—'} 请求成功`);
  add('QPS', hasNum(r.qps) ? fmtNum(r.qps, 2) : '—', '成功请求 / 正式请求耗时');
  add('TTFT P50 / P95 / P99', r.stream ? [r.ttft_p50_ms, r.ttft_p95_ms, r.ttft_p99_ms].map((v: any) => (hasNum(v) ? fmtMs(v) : '—')).join(' / ') : '不适用（非流式）', '首 Token 延迟，仅流式可测');
  add('TPOT P50 / P95 / P99', r.stream ? [r.tpot_p50_ms, r.tpot_p95_ms, r.tpot_p99_ms].map((v: any) => (hasNum(v) ? fmtMs(v) : '—')).join(' / ') : '不适用（非流式）', '每输出 Token 时间，仅流式可测');
  add('E2E P50 / P95 / P99', [r.e2e_p50_ms, r.e2e_p95_ms, r.e2e_p99_ms].map((v: any) => (hasNum(v) ? fmtMs(v) : '—')).join(' / '), '端到端延迟');
  add('平均输出吞吐', hasNum(r.generation_tps) ? `${fmtNum(r.generation_tps, 1)} tok/s` : '—', '输出 Token 总数 / 正式耗时');
  add('每卡输出吞吐', hasNum(r.per_gpu_gen_tps) ? `${fmtNum(r.per_gpu_gen_tps, 1)} tok/s` : '—', `${r.gpu_count} 卡${r.gpu_count_confirmed ? '' : '（未确认，按 1 卡计）'}`);
  add('理论命中率', hasNum(r.theoretical_hit_rate) ? fmtPct(r.theoretical_hit_rate, 2) : '—', `block ${r.block_size || 16}；${r.theoretical_hit_rate_estimated ? '含估算成分' : '按共享前缀对齐计算'}`);
  add('实际命中率', hasNum(r.actual_hit_rate) ? fmtPct(r.actual_hit_rate, 2) : '—', `来源：${hitSourceLabel(r.actual_hit_rate_source)}`);
  add('命中率偏差', hasNum(r.deviation_pp) ? `${r.deviation_pp > 0 ? '+' : ''}${fmtNum(r.deviation_pp, 2)} pp` : '—', '实际 − 理论；Prometheus 口径仅展示差异');
  add('输入 / 输出 Token', `${fmtTokens(r.prompt_tokens_total)} / ${fmtTokens(r.completion_tokens_total)}`, `Token 来源：${r.token_source === 'estimated' ? '估算（无 usage）' : (r.token_source || '—')}`);
  add('缓存命中 Token', fmtTokens(r.cached_tokens_total), `有效样本 ${r.cached_tokens_samples ?? 0} 条`);
  add('并发 / 预热', `${r.concurrency} / ${r.warmup_count}`, `耗时 ${fmtMs(r.duration_ms)}`);
  return rows;
});

const diagnosticRows = computed(() => {
  const r = result.value;
  if (!r) return [];
  const list = (r.diagnostics || []).map((text: string) => ({ text, warn: /失败|百分点|高于|低于|超限|不可用|中断/.test(text) }));
  const es = r.error_summary || {};
  Object.keys(es).forEach((k) => {
    list.push({ text: `${k}：${es[k]}`, warn: true });
  });
  return list;
});

function applyStrategy(s: any, silent = false) {
  if (!s) return;
  const p = s.params || {};
  form.stream = p.stream !== false;
  form.cache_scenario = p.cache_scenario || 'cold';
  form.hit_rate = p.hit_rate !== undefined && p.hit_rate !== null ? p.hit_rate : 50;
  form.block_size = p.block_size || 16;
  form.warmup_count = p.warmup_count !== undefined && p.warmup_count !== null ? p.warmup_count : 0;
  form.max_tokens = p.max_tokens || 32;
  form.temperature = p.temperature !== undefined && p.temperature !== null ? p.temperature : 0;
  const maxC = Number(settings.value.max_dial_concurrency || 50);
  form.concurrency = Math.min(p.concurrency || 1, maxC);
  form.input_tokens = p.input_tokens || 512;
  if (inputMaxAllowed.value !== null) form.input_tokens = Math.max(1, Math.min(form.input_tokens, inputMaxAllowed.value));
  form.ignore_eos = p.ignore_eos !== false;
  const img = (p.image_ids || [])[0] || '';
  form.image_id = images.value.some((i: any) => i.id === img) ? img : '';
  appliedStrategyId.value = s.id;
  activePreset.value = '';
  appliedSnapshot.value = currentParamsSnapshot();
  formError.value = '';
  if (!silent) toast(`已套用拨测策略「${s.name}」`, 'success', 3000);
}

function onSelectStrategy(id: string) {
  const found = strategies.value.find((s: any) => s.id === id);
  if (found) applyStrategy(found);
  else appliedStrategyId.value = '';
}

function draftFromForm() {
  return {
    stream: form.stream,
    cache_scenario: form.cache_scenario,
    hit_rate: Number(form.hit_rate),
    input_tokens: Number(form.input_tokens),
    block_size: Number(form.block_size),
    warmup_count: Number(form.warmup_count),
    max_tokens: Number(form.max_tokens),
    temperature: Number(form.temperature),
    concurrency: Number(form.concurrency),
    ignore_eos: !!form.ignore_eos,
  };
}

function draftFromParams(p: any) {
  const params = p || {};
  return {
    stream: params.stream !== false,
    cache_scenario: params.cache_scenario || 'cold',
    hit_rate: params.hit_rate !== undefined && params.hit_rate !== null ? Number(params.hit_rate) : 50,
    input_tokens: params.input_tokens !== undefined && params.input_tokens !== null ? Number(params.input_tokens) : 512,
    block_size: params.block_size || 16,
    warmup_count: params.warmup_count !== undefined && params.warmup_count !== null ? Number(params.warmup_count) : 0,
    max_tokens: params.max_tokens || 32,
    temperature: params.temperature !== undefined && params.temperature !== null ? Number(params.temperature) : 0,
    concurrency: params.concurrency || 1,
    ignore_eos: params.ignore_eos !== false,
  };
}

function buildDraftParams(): any {
  const d = strategyModal.draft;
  const params: any = {
    stream: !!d.stream,
    cache_scenario: d.cache_scenario,
    input_tokens: Number(d.input_tokens),
    block_size: Number(d.block_size),
    warmup_count: Number(d.warmup_count),
    max_tokens: Number(d.max_tokens),
    temperature: Number(d.temperature),
    concurrency: Number(d.concurrency),
    ignore_eos: !!d.ignore_eos,
  };
  if (d.cache_scenario === 'target') params.hit_rate = Number(d.hit_rate);
  if (Array.isArray(strategyModal.image_ids) && strategyModal.image_ids.length) params.image_ids = [...strategyModal.image_ids];
  return params;
}

function validateDraftParams(): string {
  const d = strategyModal.draft;
  if (Number(d.input_tokens) < 1) return '输入长度必须为正整数';
  if (Number(d.max_tokens) < 1) return 'max_tokens 必须为正整数';
  if (Number(d.max_tokens) > 8192) return 'max_tokens 应在 1–8192 之间';
  if (!(Number(d.block_size) >= 1 && Number(d.block_size) <= 256)) return 'block 大小应在 1–256 之间';
  if (d.cache_scenario !== 'cold' && Number(d.input_tokens) < Number(d.block_size)) {
    return `命中率场景要求输入长度不小于 block 大小 ${d.block_size}`;
  }
  if (d.cache_scenario === 'target' && !(Number(d.hit_rate) >= 0 && Number(d.hit_rate) <= 100)) return '理论命中率应在 0–100 之间';
  if (!(Number(d.warmup_count) >= 0 && Number(d.warmup_count) <= 20)) return '预热请求数应在 0–20 之间';
  if (!(Number(d.temperature) >= 0 && Number(d.temperature) <= 2)) return 'temperature 应在 0–2 之间';
  const maxC = Number(settings.value.max_dial_concurrency || 50);
  if (Number(d.concurrency) < 1 || Number(d.concurrency) > maxC) return `单轮并发应在 1–${maxC} 之间`;
  return '';
}

function setDraftScenario(value: string) {
  const d = strategyModal.draft;
  d.cache_scenario = value;
  if (value === 'cold') d.warmup_count = 0;
  if (value === 'hot' && !d.warmup_count) d.warmup_count = 1;
}

function openCreateStrategy() {
  strategyError.value = '';
  strategyModal.id = '';
  strategyModal.name = `策略 ${strategies.value.length + 1}`;
  strategyModal.description = '';
  strategyModal.image_ids = form.image_id ? [form.image_id] : [];
  strategyModal.draft = draftFromForm();
  strategyModal.open = true;
}

function openSaveStrategy() {
  strategyError.value = '';
  strategyModal.id = '';
  strategyModal.name = appliedStrategy.value ? appliedStrategy.value.name + ' · 副本' : `策略 ${strategies.value.length + 1}`;
  strategyModal.description = '';
  strategyModal.image_ids = form.image_id ? [form.image_id] : [];
  strategyModal.draft = draftFromForm();
  strategyModal.open = true;
}

function openEditStrategy(s: any) {
  strategyError.value = '';
  strategyModal.id = s.id;
  strategyModal.name = s.name || '';
  strategyModal.description = s.description || '';
  const imgs = (s.params || {}).image_ids;
  strategyModal.image_ids = Array.isArray(imgs) ? [...imgs] : [];
  strategyModal.draft = draftFromParams(s.params);
  strategyModal.open = true;
}

function closeStrategyModal() {
  strategyModal.open = false;
  strategyError.value = '';
}

async function submitStrategy() {
  if (strategyModal.saving) return;
  const name = String(strategyModal.name || '').trim();
  if (!name) {
    strategyError.value = '请填写策略名称';
    toast(strategyError.value, 'warn');
    return;
  }
  const invalid = validateDraftParams();
  if (invalid) {
    strategyError.value = invalid;
    toast(invalid, 'warn');
    return;
  }
  const editingId = strategyModal.id;
  const payload: any = {
    name,
    description: String(strategyModal.description || '').trim(),
    params: buildDraftParams(),
  };
  strategyModal.saving = true;
  strategyError.value = '';
  try {
    if (editingId) await api.put('/api/strategies/' + editingId, payload);
    else await api.post('/api/strategies', payload);
    await loadStrategies();
    if (editingId && editingId === appliedStrategyId.value) {
      const updated = strategies.value.find((s: any) => s.id === editingId);
      if (updated) applyStrategy(updated, true);
    }
    if (editingId) toast('拨测策略已更新');
    else toast('拨测策略已创建，可在策略库点击「套用」使用', 'success', 3500);
    strategyModal.open = false;
  } catch (e) {
    strategyError.value = errorText(e);
    toast(strategyError.value, 'error', 6000);
  } finally {
    strategyModal.saving = false;
  }
}

function askDeleteStrategy(s: any) {
  delStrategy.strategy = s;
  delStrategy.open = true;
}

async function confirmDeleteStrategy() {
  if (!delStrategy.strategy || delStrategy.loading) return;
  delStrategy.loading = true;
  try {
    await api.del('/api/strategies/' + delStrategy.strategy.id);
    toast('拨测策略已删除');
    delStrategy.open = false;
    await loadStrategies();
  } catch (e) {
    toast(errorText(e), 'error', 6000);
  } finally {
    delStrategy.loading = false;
  }
}

function goPlans() {
  window.location.hash = '#/dial-management?tab=plans';
}

function applyHitPreset(v: number) { form.hit_rate = v; }
function clearStrategyKeyword() { strategyKeyword.value = ''; }
function triggerImagePick() { imageInput.value?.click(); }

async function onPickImage(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files && input.files[0];
  if (!file) return;
  uploading.value = true;
  try {
    const fd = new FormData();
    fd.append('file', file);
    const meta: any = await api.postForm('/api/images', fd);
    const res: any = await api.get('/api/images');
    images.value = res.items || [];
    form.image_id = meta.id;
    toast('图片已上传并选用');
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    uploading.value = false;
    if (imageInput.value) imageInput.value.value = '';
  }
}

onMounted(() => {
  loadAll();
  pollTimer = setInterval(loadStrategies, 15000);
});
onBeforeUnmount(() => { if (pollTimer) clearInterval(pollTimer); });
</script>

<template>
  <div class="fade-in">
    <div v-if="embedded" class="embedded-toolbar" style="justify-content: space-between">
      <span class="badge" :class="timeInfo ? 'badge-teal' : 'badge-muted'">{{ timeInfo ? timeInfo.time_slot : '时段未知' }}</span>
      <n-button type="primary" @click="startDial" :disabled="running || !form.target_id" :loading="running">{{ running ? '拨测执行中…' : '开始拨测' }}</n-button>
    </div>
    <PageHead v-else title="拨测策略" desc="单轮拨测并沉淀为可复用策略；策略只保存拨测参数，不绑定具体模型。">
      <template #actions>
        <span class="badge" :class="timeInfo ? 'badge-teal' : 'badge-muted'">{{ timeInfo ? timeInfo.time_slot : '时段未知' }}</span>
        <n-button @click="goPlans">前往拨测计划 →</n-button>
        <n-button type="primary" @click="startDial" :disabled="running || !form.target_id" :loading="running">{{ running ? '拨测执行中…' : '开始拨测' }}</n-button>
      </template>
    </PageHead>

    <Callout v-if="loadError" tone="bad" title="拨测配置加载失败">
      <div>原因：{{ loadError }}</div>
      <div>建议：确认本机平台进程仍在运行（端口 8765）后重试。</div>
      <div class="mt8"><n-button size="small" @click="loadAll">重试</n-button></div>
    </Callout>

    <Callout v-if="!loading && !targets.length" tone="warn" title="还没有可拨测的模型目标">
      请先到 <a href="#/targets">模型目标</a> 页新增 OpenAI 兼容模型服务（可点击「填入本机 vLLM 示例」快速开始）。
    </Callout>

    <div v-if="loading" class="card card-pad mb16"><LoadingBlock :rows="4" /></div>

    <template v-else>
      <div class="card card-pad mb16">
        <SectionHead title="拨测策略库" desc="策略只保存拨测参数，不绑定具体模型；可直接新增、编辑与套用，并在「拨测计划」中关联多个模型按生效时段复用">
          <template #actions>
            <n-button type="primary" size="small" @click="openCreateStrategy">新增拨测策略</n-button>
            <n-button size="small" @click="loadStrategies">刷新</n-button>
          </template>
        </SectionHead>

        <Callout v-if="strategyLoadError" tone="warn" title="拨测策略加载失败" class="mb12">
          <div>原因：{{ strategyLoadError }}。建议：确认平台进程仍在运行后重试；当前展示的可能不是最新策略。</div>
          <div class="mt8"><n-button size="small" @click="loadStrategies">重试</n-button></div>
        </Callout>

        <FilterBar>
          <span class="filter-label">搜索</span>
          <n-input class="filter-grow" v-model:value="strategyKeyword" placeholder="搜索策略名称、说明或参数摘要" clearable />
          <n-button size="small" quaternary @click="clearStrategyKeyword" :disabled="!strategyKeyword">清空</n-button>
          <span class="small muted">共 {{ filteredStrategies.length }} / {{ strategies.length }} 个策略</span>
        </FilterBar>

        <EmptyState v-if="!strategies.length && !strategyLoadError" title="还没有拨测策略" desc="点击「新增拨测策略」直接创建完整参数，或在拨测配置中调好参数后点击「保存当前配置为策略」；策略可在「拨测计划」中关联多个模型复用。">
          <n-button type="primary" @click="openCreateStrategy">新增拨测策略</n-button>
        </EmptyState>
        <EmptyState v-else-if="strategies.length && !filteredStrategies.length" title="没有匹配的策略" desc="可调整搜索关键词后重试。">
          <n-button @click="clearStrategyKeyword">清空搜索</n-button>
        </EmptyState>
        <div v-else-if="strategies.length" class="table-wrap">
          <table class="table dense strategies-table" aria-label="拨测策略列表">
            <thead>
              <tr><th>策略名称</th><th>参数摘要</th><th class="num">更新时间</th><th class="actions-col"></th></tr>
            </thead>
            <tbody>
              <tr v-for="s in filteredStrategies" :key="s.id" :class="{ selected: s.id === appliedStrategyId }">
                <td data-label="策略名称">
                  <div class="cell-strong">{{ s.name }}</div>
                  <div class="small muted" v-if="s.description">{{ s.description }}</div>
                </td>
                <td data-label="参数摘要" class="small">{{ strategySummary(s) }}</td>
                <td data-label="更新时间" class="num nowrap small mono">{{ fmtLocal(s.updated_at) }}</td>
                <td data-label="操作" class="actions-col">
                  <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:wrap">
                    <n-button size="small" quaternary :aria-label="'套用策略 ' + s.name" :disabled="s.id === appliedStrategyId && !strategyModified" @click="applyStrategy(s)">{{ s.id === appliedStrategyId ? (strategyModified ? '重新套用' : '已套用') : '套用' }}</n-button>
                    <n-button size="small" quaternary :aria-label="'编辑策略 ' + s.name" @click="openEditStrategy(s)">编辑</n-button>
                    <n-button size="small" quaternary :aria-label="'删除策略 ' + s.name" @click="askDeleteStrategy(s)">删除</n-button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card card-pad dial-config-card">
        <SectionHead title="拨测配置" desc="先选目标与模式，再套用预设/策略并微调，最后开始拨测或保存为策略" />

        <div class="dial-config-grid">
          <div class="flex-col dial-config-col" style="gap:14px">
            <SectionHead title="目标与模式" desc="先确定要测试的模型与请求方式；目标决定可用上下文与 GPU 口径" />
            <div class="form-row">
              <label>目标 <span style="color:var(--danger)">*</span></label>
              <n-select v-model:value="form.target_id" :options="targetOptions" placeholder="请选择目标" aria-label="选择拨测模型目标" />
              <span v-if="selectedTarget" class="form-hint">
                {{ selectedTarget.base_url }} · {{ selectedTarget.gpu_count }} 卡{{ selectedTarget.gpu_count_confirmed ? '' : '（未确认）' }}
                <template v-if="maxModelLen"> · 最大上下文 {{ maxModelLen }}</template>
                <template v-if="selectedTarget.capabilities && selectedTarget.capabilities.cache_usage_supported !== undefined"> · 缓存计费字段：{{ selectedTarget.capabilities.cache_usage_supported ? '支持' : '未探测到' }}</template>
              </span>
            </div>

            <div class="form-row">
              <label>请求模式</label>
              <n-radio-group v-model:value="form.stream">
                <n-radio-button :value="true">流式（测 TTFT/TPOT）</n-radio-button>
                <n-radio-button :value="false">非流式</n-radio-button>
              </n-radio-group>
            </div>

            <SectionHead title="预设与策略" desc="一键套用参数模板或已有策略，再按需微调；策略不绑定具体模型" />
            <div class="form-row">
              <label>参数预设</label>
              <n-radio-group :value="activePreset" @update:value="onPresetChange" style="width:100%">
                <n-radio-button v-for="p in PRESETS" :key="p.key" :value="p.key">{{ p.label }}</n-radio-button>
              </n-radio-group>
              <span class="form-hint">{{ activePresetDesc }}<template v-if="presetModified"> · 当前参数已修改</template></span>
            </div>

            <div class="form-row">
              <label>拨测策略</label>
              <n-select style="width:100%" :value="appliedStrategyId" :options="strategyOptions" aria-label="选择拨测策略" @update:value="onSelectStrategy" />
              <span v-if="appliedStrategy" class="form-hint">已套用「{{ appliedStrategy.name }}」：{{ strategySummary(appliedStrategy) }}<template v-if="strategyModified"> · 当前参数已修改</template></span>
              <span v-else class="form-hint">选择策略可一键填充右侧参数；也可在顶部策略库直接新增或编辑策略</span>
            </div>
          </div>

          <div class="flex-col dial-config-col" style="gap:14px">
            <SectionHead title="请求" desc="输入输出长度、采样参数与多模态" />
            <div class="form-grid">
              <div class="form-row">
                <label>输入长度（tokens） <MetricHelp :text="'目标输入 Token 数（含共享前缀与唯一后缀）；实际 prompt_tokens 以响应 usage 为准。'" left /></label>
                <n-input-number v-model:value="form.input_tokens" :min="1" :max="inputMaxAllowed === null ? undefined : inputMaxAllowed" :input-props="{ 'aria-label': '输入长度 tokens' }" />
                <div class="flex" style="gap:4px;margin-top:2px">
                  <n-button v-for="v in [256,512,1024,2048]" :key="v" size="tiny" quaternary @click="form.input_tokens = v">{{ v }}</n-button>
                </div>
              </div>
              <div class="form-row">
                <label>max_tokens</label>
                <n-input-number v-model:value="form.max_tokens" :min="1" :max="8192" :input-props="{ 'aria-label': '最大输出 tokens' }" />
              </div>
              <div class="form-row">
                <label>temperature</label>
                <n-input-number v-model:value="form.temperature" :min="0" :max="2" :step="0.1" :input-props="{ 'aria-label': '采样温度' }" />
              </div>
              <div class="form-row">
                <label>输出控制</label>
                <span class="switch">
                  <n-switch v-model:value="form.ignore_eos" :aria-label="'忽略 EOS'" />
                  <span class="small muted">忽略 EOS（按 max_tokens 完整输出）</span>
                </span>
              </div>
            </div>
            <div class="form-row">
              <label>附带图片（可选，多模态拨测）</label>
              <div class="flex" style="gap:6px;flex-wrap:wrap" v-if="images.length">
                <div v-for="img in images" :key="img.id" class="image-thumb" :class="{ selected: form.image_id === img.id }"
                  role="button" tabindex="0" :aria-label="'选择图片 ' + img.filename" :aria-pressed="form.image_id === img.id ? 'true' : 'false'"
                  @click="form.image_id = (form.image_id === img.id ? '' : img.id)" @keydown.enter.self.prevent="form.image_id = (form.image_id === img.id ? '' : img.id)" @keydown.space.self.prevent="form.image_id = (form.image_id === img.id ? '' : img.id)" :title="img.filename">
                  <img :src="img.url" :alt="img.filename" />
                  <span v-if="form.image_id === img.id" class="thumb-x" role="button" tabindex="0" aria-label="移除已选图片"
                    @click.stop="form.image_id = ''" @keydown.enter.self.prevent.stop="form.image_id = ''" @keydown.space.self.prevent.stop="form.image_id = ''">×</span>
                </div>
              </div>
              <div class="flex" style="gap:8px">
                <input ref="imageInput" type="file" accept="image/jpeg,image/png,image/webp,image/bmp" style="display:none" @change="onPickImage" aria-label="上传拨测图片" />
                <n-button size="small" @click="triggerImagePick" :disabled="uploading" :loading="uploading">{{ uploading ? '上传中' : '上传图片' }}</n-button>
                <span class="small muted" v-if="selectedImage">已选用：{{ selectedImage.filename }}（{{ (selectedImage.size_bytes / 1024).toFixed(0) }} KB）</span>
                <span class="small muted" v-else-if="!images.length">仅支持 jpg/png/webp/bmp，单张 ≤ {{ settings.max_image_size_mb || 10 }}MB</span>
              </div>
            </div>

            <SectionHead title="缓存" desc="前缀缓存场景与 block 对齐" />
            <div class="form-row">
              <label>缓存命中率场景 <MetricHelp :text="metricHelp.hitTheory" /></label>
              <n-radio-group :value="form.cache_scenario" @update:value="setScenario" style="width:100%">
                <n-radio-button value="cold" style="flex:1">冷缓存 0%</n-radio-button>
                <n-radio-button value="hot" style="flex:1">热缓存</n-radio-button>
                <n-radio-button value="target" style="flex:1">指定</n-radio-button>
              </n-radio-group>
              <template v-if="form.cache_scenario === 'target'">
                <div class="flex" style="gap:10px;margin-top:4px;align-items:center">
                  <n-slider v-model:value="form.hit_rate" :min="0" :max="100" :step="1" style="flex:1" aria-label="目标缓存命中率" />
                  <n-input-number v-model:value="form.hit_rate" :min="0" :max="100" style="width:96px" :input-props="{ 'aria-label': '目标缓存命中率百分比' }" />
                  <span class="small muted">%</span>
                </div>
                <div class="flex flex-wrap" style="gap:5px">
                  <n-button v-for="v in [0,25,50,80,95]" :key="v" size="tiny" quaternary @click="applyHitPreset(v)">{{ v }}%</n-button>
                </div>
              </template>
              <span class="form-hint">共享前缀按 block 对齐 + 唯一后缀；实际理论值以响应 prompt_tokens 复核</span>
            </div>

            <div class="form-grid">
              <div class="form-row">
                <label>Block 大小 <MetricHelp :text="'前缀缓存 block 对齐大小（默认 16），理论命中率 = floor(P/B)*B/T'" left /></label>
                <n-input-number v-model:value="form.block_size" :min="1" :max="256" :input-props="{ 'aria-label': '缓存 block 大小' }" />
                <span class="form-hint">默认 {{ settings.default_block_size || 16 }}</span>
              </div>
              <div class="form-row">
                <label>预热请求数 <MetricHelp :text="metricHelp.warmup" left /></label>
                <n-input-number v-model:value="form.warmup_count" :min="0" :max="20" :input-props="{ 'aria-label': '预热请求数' }" />
                <span class="form-hint">冷缓存场景默认 0</span>
              </div>
            </div>
          </div>

          <div class="flex-col dial-config-col" style="gap:14px">
            <SectionHead title="并发" desc="单轮并发数" />
            <div class="form-row">
              <label>单轮并发 <MetricHelp :text="metricHelp.concurrency" left /></label>
              <n-input-number v-model:value="form.concurrency" :min="1" :max="settings.max_dial_concurrency || 50" :input-props="{ 'aria-label': '单轮并发数' }" />
              <span class="form-hint">1–{{ settings.max_dial_concurrency || 50 }}，默认 1</span>
            </div>

            <Callout v-if="maxModelLen" :tone="contextExceeded ? 'bad' : 'info'" :title="contextExceeded ? '超出最大上下文' : '上下文占用'">
              最大上下文 {{ maxModelLen }}；当前输入 {{ form.input_tokens }} + max_tokens {{ form.max_tokens }} = {{ Number(form.input_tokens) + Number(form.max_tokens) }}。允许输入上限 {{ inputMaxAllowed }}。
            </Callout>

            <Callout v-if="formError" tone="bad" title="无法开始拨测">{{ formError }}</Callout>

            <n-button type="primary" size="large" style="width:100%" @click="startDial" :disabled="running || !form.target_id" :loading="running">{{ running ? '拨测执行中…' : '开始拨测' }}</n-button>
            <div class="flex" style="gap:8px;flex-wrap:wrap">
              <n-button size="small" style="flex:1" @click="openSaveStrategy">保存当前配置为策略</n-button>
              <n-button size="small" quaternary @click="goPlans">前往拨测计划 →</n-button>
            </div>
            <span class="form-hint">保存策略只记录上方拨测参数（不含模型目标）；在「拨测计划」中选择策略并关联多个模型，按生效时段自动调度。</span>
          </div>
        </div>
      </div>

      <div class="dial-result mt16">
        <template v-if="result">
          <div class="card card-pad">
            <SectionHead title="本轮结论" :desc="result.target_name + ' · ' + result.model_name + ' · ' + fmtLocal(result.created_at, true)">
              <template #actions>
                <StBadge :status="result.status" />
                <n-button size="small" type="primary" @click="openSaveStrategy">保存为策略</n-button>
              </template>
            </SectionHead>
            <Callout :tone="verdict && verdict.tone !== 'ok' ? verdict.tone : 'info'">{{ verdict ? verdict.text : '' }}</Callout>
            <div class="kpi-grid mt12">
              <Kpi v-for="k in resultKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :tone="k.tone" :tip="k.tip" :sub="k.sub" />
            </div>
            <div class="flex flex-wrap mt12" style="gap:6px">
              <span class="badge badge-muted">{{ result.stream ? '流式' : '非流式' }}</span>
              <span class="badge badge-muted">并发 {{ result.concurrency }}</span>
              <span class="badge badge-muted">预热 {{ result.warmup_count }}</span>
              <span class="badge badge-muted">{{ result.time_slot || '未知时段' }}</span>
              <span class="badge badge-muted" v-if="result.image_count">图片 {{ result.image_count }} 张</span>
            </div>
          </div>

          <div class="card card-pad">
            <SectionHead title="指标表" desc="缺失指标显示「—」并标注未提供，不等于 0" />
            <div class="table-wrap">
              <table class="table dense">
                <thead><tr><th>指标</th><th class="num">数值</th><th>口径与样本</th></tr></thead>
                <tbody>
                  <tr v-for="row in metricRows" :key="row.label">
                    <td class="cell-strong">{{ row.label }}</td>
                    <td class="num mono">{{ row.value }}</td>
                    <td class="small muted">{{ row.note }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="card card-pad">
            <SectionHead title="诊断" desc="平台根据本轮样本与服务端快照给出的解释" />
            <EmptyState v-if="!diagnosticRows.length" title="本轮没有诊断提示" desc="指标均在正常范围内，或目标未返回可诊断信息。" />
            <div v-else class="diag-list">
              <div v-for="(d, i) in diagnosticRows" :key="i" class="diag-item" :class="{ warn: d.warn }">
                <span class="diag-ico">{{ d.warn ? '!' : 'i' }}</span>
                <span>{{ d.text }}</span>
              </div>
            </div>
          </div>

          <details class="adv">
            <summary>完整明细（逐请求、服务端指标快照与命中率面板）</summary>
            <div class="adv-body">
              <DialResultPanel :record="result" />
            </div>
          </details>
        </template>

        <div v-else class="card result-placeholder">
          <div class="ph-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h4l2.5-6 4 12 2.5-6H20"/></svg>
          </div>
          <h3>准备开始第一轮拨测</h3>
          <p>按上方顺序操作：先在策略库选用或新增策略，再确认目标与请求模式并微调参数，最后开始拨测；结果满意后可在结果卡片保存为拨测策略。</p>
          <div class="section-steps mt20">
            <div class="step">
              <div class="step-num">1</div>
              <div class="step-title">选择目标与模式</div>
              <div class="step-desc">确认模型名、最大上下文与 GPU 卡数快照正确</div>
            </div>
            <div class="step">
              <div class="step-num">2</div>
              <div class="step-title">套用预设或策略</div>
              <div class="step-desc">从顶部策略库套用已有策略，或选择预设一键填入参数，再按需微调</div>
            </div>
            <div class="step">
              <div class="step-num">3</div>
              <div class="step-title">执行并沉淀策略</div>
              <div class="step-desc">先开始拨测看结果；满意后保存为策略，在拨测计划中定时复用</div>
            </div>
          </div>
          <Callout tone="info" title="口径说明">TTFT/TPOT 仅流式可测；非流式仅统计 E2E 与输出吞吐。实际命中率主口径为响应 usage.cached_tokens，Prometheus 指标仅作交叉参考。</Callout>
          <div class="card card-pad mt16">
            <SectionHead title="当前配置摘要" desc="随上方配置实时更新，便于启动前复核" />
            <div class="kv-list summary-list">
              <div class="kv"><span class="kv-k">目标</span><span class="kv-v truncate" :title="selectedTarget ? selectedTarget.name : ''">{{ selectedTarget ? selectedTarget.name : '未选择' }}</span></div>
              <div class="kv"><span class="kv-k">参数来源</span><span class="kv-v truncate" :title="configSourceLabel">{{ configSourceLabel }}</span></div>
              <div class="kv"><span class="kv-k">输出模式</span><span class="kv-v">{{ form.stream ? '流式' : '非流式' }}</span></div>
              <div class="kv"><span class="kv-k">输入 / 输出</span><span class="kv-v mono">{{ form.input_tokens }} / {{ form.max_tokens }} tokens</span></div>
              <div class="kv"><span class="kv-k">缓存场景</span><span class="kv-v">{{ form.cache_scenario === 'cold' ? '冷缓存' : (form.cache_scenario === 'hot' ? '热缓存' : ('指定 ' + form.hit_rate + '%')) }}</span></div>
              <div class="kv"><span class="kv-k">并发 / 预热</span><span class="kv-v mono">{{ form.concurrency }} / {{ form.warmup_count }}</span></div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <Modal v-if="strategyModal.open" :title="strategyModal.id ? '编辑拨测策略' : '新增拨测策略'"
      :subtitle="strategyModal.id ? '更新策略名称、说明与拨测参数；策略不绑定具体模型' : '设置策略名称、说明与拨测参数；策略不绑定具体模型，保存后可在策略库点击「套用」'" size="wide" @close="closeStrategyModal">
      <div class="flex-col" style="gap:14px">
        <div class="form-grid">
          <div class="form-row">
            <label>策略名称 <span style="color:var(--danger)">*</span></label>
            <n-input v-model:value="strategyModal.name" :maxlength="80" placeholder="例如：512 输入 · 冷缓存 · 并发 1" @keyup.enter="submitStrategy" />
          </div>
          <div class="form-row">
            <label>说明（可选）</label>
            <n-input v-model:value="strategyModal.description" :maxlength="500" placeholder="用途、场景备注等" />
          </div>
        </div>

        <div class="form-grid">
          <div class="form-row">
            <label>请求模式</label>
            <n-radio-group v-model:value="strategyModal.draft.stream">
              <n-radio-button :value="true">流式（测 TTFT/TPOT）</n-radio-button>
              <n-radio-button :value="false">非流式</n-radio-button>
            </n-radio-group>
          </div>
          <div class="form-row">
            <label>输入长度（tokens）</label>
            <n-input-number v-model:value="strategyModal.draft.input_tokens" :min="1" :input-props="{ 'aria-label': '策略输入长度 tokens' }" />
          </div>
          <div class="form-row">
            <label>max_tokens</label>
            <n-input-number v-model:value="strategyModal.draft.max_tokens" :min="1" :max="8192" :input-props="{ 'aria-label': '策略最大输出 tokens' }" />
          </div>
          <div class="form-row">
            <label>temperature</label>
            <n-input-number v-model:value="strategyModal.draft.temperature" :min="0" :max="2" :step="0.1" :input-props="{ 'aria-label': '策略采样温度' }" />
          </div>
          <div class="form-row">
            <label>Block 大小</label>
            <n-input-number v-model:value="strategyModal.draft.block_size" :min="1" :max="256" :input-props="{ 'aria-label': '策略缓存 block 大小' }" />
          </div>
          <div class="form-row">
            <label>预热请求数</label>
            <n-input-number v-model:value="strategyModal.draft.warmup_count" :min="0" :max="20" :input-props="{ 'aria-label': '策略预热请求数' }" />
          </div>
          <div class="form-row">
            <label>单轮并发</label>
            <n-input-number v-model:value="strategyModal.draft.concurrency" :min="1" :max="settings.max_dial_concurrency || 50" :input-props="{ 'aria-label': '策略单轮并发数' }" />
          </div>
          <div class="form-row">
            <label>输出控制</label>
            <span class="switch">
              <n-switch v-model:value="strategyModal.draft.ignore_eos" :aria-label="'策略忽略 EOS'" />
              <span class="small muted">忽略 EOS（按 max_tokens 完整输出）</span>
            </span>
          </div>
        </div>

        <div class="form-row">
          <label>缓存命中率场景</label>
          <n-radio-group :value="strategyModal.draft.cache_scenario" @update:value="setDraftScenario" style="width:100%">
            <n-radio-button value="cold" style="flex:1">冷缓存 0%</n-radio-button>
            <n-radio-button value="hot" style="flex:1">热缓存</n-radio-button>
            <n-radio-button value="target" style="flex:1">指定</n-radio-button>
          </n-radio-group>
          <template v-if="strategyModal.draft.cache_scenario === 'target'">
            <div class="flex" style="gap:10px;margin-top:4px;align-items:center">
              <n-slider v-model:value="strategyModal.draft.hit_rate" :min="0" :max="100" :step="1" style="flex:1" aria-label="策略目标缓存命中率" />
              <n-input-number v-model:value="strategyModal.draft.hit_rate" :min="0" :max="100" style="width:96px" :input-props="{ 'aria-label': '策略目标缓存命中率百分比' }" />
              <span class="small muted">%</span>
            </div>
          </template>
        </div>

        <Callout tone="info" title="参数摘要">{{ strategyModalPreview }}</Callout>
        <Callout v-if="strategyError" tone="bad" title="无法保存策略">{{ strategyError }}</Callout>
      </div>
      <template #footer>
        <n-button @click="closeStrategyModal" :disabled="strategyModal.saving">取消</n-button>
        <n-button type="primary" @click="submitStrategy" :disabled="strategyModal.saving" :loading="strategyModal.saving">{{ strategyModal.id ? '保存修改' : '保存策略' }}</n-button>
      </template>
    </Modal>

    <ConfirmDialog v-if="delStrategy.open" title="删除拨测策略" danger :loading="delStrategy.loading" confirm-text="确认删除"
      :message="delStrategy.strategy ? ('确定删除策略「' + delStrategy.strategy.name + '」吗？若仍有拨测计划引用该策略，删除会被阻止。') : ''"
      @cancel="delStrategy.open = false" @confirm="confirmDeleteStrategy" />
  </div>
</template>

<style scoped>
.dial-config-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
  align-items: start;
}
.dial-config-grid > * { min-width: 0; }
@media (max-width: 1180px) {
  .dial-config-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 860px) {
  .dial-config-grid { grid-template-columns: 1fr; }
}
</style>
