<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { NButton, NButtonGroup, NInput, NInputNumber, NRadioButton, NRadioGroup, NSelect, NSlider, NSwitch } from 'naive-ui';
import { api } from '../api';
import { store, toast } from '../store';
import { MetricHelp, Modal, ConfirmDialog, EmptyState, LoadingBlock } from '../components.js';
import { DialResultPanel } from '../components-result.js';
import { Kpi, PageHead, SectionHead, FilterBar, StBadge, Callout } from '../ui.js';
import {
  errorText, fmtMs, fmtNum, fmtPct, fmtTokens, fmtLocalTime, hitSourceLabel, metricHelp, strategySummary, slotBadgeClass,
} from '../utils';

const props = defineProps<{ query?: Record<string, string>; embedded?: boolean; section?: string }>();
const section = computed(() => props.section || 'all');
const showStrategies = computed(() => section.value !== 'test');
const showTest = computed(() => section.value !== 'strategies');
const pageTitle = computed(() => (section.value === 'strategies' ? '拨测策略' : '拨测测试'));
const pageDesc = computed(() => (section.value === 'strategies'
  ? '以拨测策略为中心管理拨测参数；所有参数在「新增 / 编辑」弹窗中维护，策略只保存参数、不绑定具体模型，可在「拨测计划」中关联多个模型复用。'
  : '选择模型目标与已维护的拨测策略后发起单轮拨测，查看结论、指标与诊断；参数修改请到「拨测策略」页签的编辑弹窗。'));
const PICK_KEY = 'mh.dial.strategy';

function hasNum(v: any): boolean {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

// 后端返回 naive 本地时间；带时区的时间统一换算为本机时间（实现见 utils.fmtLocalTime）
const fmtLocal = fmtLocalTime;

const loading = ref(true);
const loadError = ref('');
const targetId = ref('');
const targets = ref<any[]>([]);
const settings = ref<any>({});
const images = ref<any[]>([]);
const timeInfo = ref<any>(null);
const strategies = ref<any[]>([]);
const selectedStrategyId = ref('');
const running = ref(false);
const result = ref<any>(store.lastDialResult || null);
const formError = ref('');
const uploading = ref(false);
const imageInput = ref<HTMLInputElement | null>(null);
const strategyError = ref('');
const strategyLoadError = ref('');
const strategyKeyword = ref('');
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

const selectedTarget = computed(() => targets.value.find((t: any) => t.id === targetId.value) || null);
const selectedStrategy = computed(() => strategies.value.find((s: any) => s.id === selectedStrategyId.value) || null);
const selectedParams = computed(() => (selectedStrategy.value ? normalizeParams(selectedStrategy.value.params) : null));
const maxModelLen = computed(() => (selectedTarget.value && selectedTarget.value.max_model_len) || null);
const inputMaxAllowed = computed(() => (maxModelLen.value && selectedParams.value ? Math.max(0, maxModelLen.value - Number(selectedParams.value.max_tokens || 0)) : null));
const contextExceeded = computed(() => !!(maxModelLen.value && selectedParams.value && Number(selectedParams.value.input_tokens) + Number(selectedParams.value.max_tokens) > maxModelLen.value));
const selectedImages = computed(() => {
  const ids = (selectedParams.value && selectedParams.value.image_ids) || [];
  return ids.map((id: string) => images.value.find((i: any) => i.id === id)).filter(Boolean);
});

const targetOptions = computed(() => targets.value.map((t: any) => ({ value: t.id, label: `${t.name} · ${t.model}` })));
const strategyOptions = computed(() => strategies.value.map((s: any) => ({ value: s.id, label: s.name })));

const strategyModalPreview = computed(() => strategySummary({ params: buildDraftParams() }));

const filteredStrategies = computed(() => {
  const kw = strategyKeyword.value.trim().toLowerCase();
  if (!kw) return strategies.value;
  return strategies.value.filter((s: any) => `${s.name || ''} ${s.description || ''} ${strategySummary(s)}`.toLowerCase().includes(kw));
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
      strategyModal.draft = defaultDraft();
    }
    if (props.query && props.query.target && targets.value.some((t: any) => t.id === props.query!.target)) {
      targetId.value = props.query.target;
    } else if (!targetId.value && targets.value.length) {
      targetId.value = targets.value[0].id;
    }
    if (!formInitialized) {
      const wanted = props.query && props.query.strategy;
      let stored = '';
      try { stored = localStorage.getItem(PICK_KEY) || ''; } catch (e) { stored = ''; }
      const found = (wanted && strategies.value.find((s: any) => s.id === wanted))
        || (stored && strategies.value.find((s: any) => s.id === stored))
        || null;
      if (found) selectedStrategyId.value = found.id;
      else if (strategies.value.length) selectedStrategyId.value = strategies.value[0].id;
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
    if (selectedStrategyId.value && !strategies.value.some((s: any) => s.id === selectedStrategyId.value)) {
      selectedStrategyId.value = '';
    }
  } catch (e) {
    // 保留上次策略并显式提示，成功后自动清除
    strategyLoadError.value = errorText(e);
  }
}

watch([targetId, selectedStrategyId], () => {
  formError.value = '';
});

function selectStrategy(s: any) {
  if (!s) return;
  selectedStrategyId.value = s.id;
  formError.value = '';
  if (section.value === 'strategies') {
    window.location.hash = '#/dial-test?strategy=' + encodeURIComponent(s.id);
    return;
  }
  toast(`已选用拨测策略「${s.name}」`, 'success', 2500);
}

function defaultDraft() {
  return {
    stream: true,
    cache_scenario: 'cold',
    hit_rate: 50,
    input_tokens: 512,
    block_size: Number(settings.value.default_block_size || 16),
    warmup_count: Number(settings.value.default_warmup_requests ?? 1),
    max_tokens: Number(settings.value.default_dial_max_tokens || 32),
    temperature: 0,
    concurrency: Number(settings.value.default_dial_concurrency || 1),
    ignore_eos: settings.value.default_ignore_eos !== false,
  };
}

function normalizeParams(p: any): any {
  const x = p || {};
  return {
    stream: x.stream !== false,
    cache_scenario: x.cache_scenario || 'cold',
    hit_rate: x.hit_rate !== undefined && x.hit_rate !== null ? Number(x.hit_rate) : 50,
    input_tokens: x.input_tokens !== undefined && x.input_tokens !== null ? Number(x.input_tokens) : 512,
    block_size: Number(x.block_size || 16),
    warmup_count: x.warmup_count !== undefined && x.warmup_count !== null ? Number(x.warmup_count) : 0,
    max_tokens: Number(x.max_tokens || 32),
    temperature: x.temperature !== undefined && x.temperature !== null ? Number(x.temperature) : 0,
    concurrency: Number(x.concurrency || 1),
    ignore_eos: x.ignore_eos !== false,
    image_ids: Array.isArray(x.image_ids) ? x.image_ids.filter((id: any) => typeof id === 'string' && id) : [],
  };
}

function buildParamsFromStrategy(s: any): any {
  const p = normalizeParams((s && s.params) || {});
  const params: any = {
    stream: p.stream,
    cache_scenario: p.cache_scenario,
    input_tokens: p.input_tokens,
    block_size: p.block_size,
    warmup_count: p.warmup_count,
    max_tokens: p.max_tokens,
    temperature: p.temperature,
    concurrency: p.concurrency,
    ignore_eos: p.ignore_eos,
  };
  if (p.cache_scenario === 'target') params.hit_rate = p.hit_rate;
  if (p.image_ids.length) params.image_ids = p.image_ids.slice();
  return params;
}

function validateParams(p: any, withContext = true): string {
  if (Number(p.input_tokens) < 1) return '输入长度必须为正整数';
  if (Number(p.max_tokens) < 1) return 'max_tokens 必须为正整数';
  if (Number(p.max_tokens) > 8192) return 'max_tokens 应在 1–8192 之间';
  if (!(Number(p.block_size) >= 1 && Number(p.block_size) <= 256)) return 'block 大小应在 1–256 之间';
  if (p.cache_scenario !== 'cold' && Number(p.input_tokens) < Number(p.block_size)) {
    return `命中率场景要求输入长度不小于 block 大小 ${p.block_size}`;
  }
  if (p.cache_scenario === 'target' && !(Number(p.hit_rate) >= 0 && Number(p.hit_rate) <= 100)) {
    return '理论命中率应在 0–100 之间';
  }
  if (!(Number(p.warmup_count) >= 0 && Number(p.warmup_count) <= 20)) return '预热请求数应在 0–20 之间';
  if (!(Number(p.temperature) >= 0 && Number(p.temperature) <= 2)) return 'temperature 应在 0–2 之间';
  const maxC = Number(settings.value.max_dial_concurrency || 50);
  if (Number(p.concurrency) < 1 || Number(p.concurrency) > maxC) return `单轮并发应在 1–${maxC} 之间`;
  if (withContext && contextExceeded.value && selectedParams.value) {
    return `输入长度 ${selectedParams.value.input_tokens} + max_tokens ${selectedParams.value.max_tokens} 超过最大上下文 ${maxModelLen.value}`;
  }
  return '';
}

function validate(): string {
  if (!targetId.value) return '请先选择目标（若列表为空，请到「模型目标」页新增）';
  if (!selectedStrategy.value) return showStrategies.value ? '请先选择拨测策略（可在上方策略库新增或选择已有策略）' : '请先选择拨测策略（可在「拨测策略」页签新增或选用）';
  return validateParams(selectedParams.value);
}

async function startDial() {
  if (running.value) return;
  formError.value = validate();
  if (formError.value) return;
  running.value = true;
  try {
    const record: any = await api.post('/api/dials', { target_id: targetId.value, ...buildParamsFromStrategy(selectedStrategy.value) });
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

function draftFromParams(p: any) {
  const params = normalizeParams(p);
  return {
    stream: params.stream,
    cache_scenario: params.cache_scenario,
    hit_rate: params.hit_rate,
    input_tokens: params.input_tokens,
    block_size: params.block_size,
    warmup_count: params.warmup_count,
    max_tokens: params.max_tokens,
    temperature: params.temperature,
    concurrency: params.concurrency,
    ignore_eos: params.ignore_eos,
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
  const maxImages = Number(settings.value.max_images_per_request || 4);
  if (Array.isArray(strategyModal.image_ids) && strategyModal.image_ids.length > maxImages) {
    return `单请求最多选择 ${maxImages} 张图片`;
  }
  return '';
}

function setDraftScenario(value: string) {
  const d = strategyModal.draft;
  d.cache_scenario = value;
  if (value === 'cold') d.warmup_count = 0;
  if (value === 'hot' && !d.warmup_count) d.warmup_count = 1;
}

function toggleDraftImage(id: string) {
  const idx = strategyModal.image_ids.indexOf(id);
  if (idx >= 0) {
    strategyModal.image_ids.splice(idx, 1);
    return;
  }
  const maxImages = Number(settings.value.max_images_per_request || 4);
  if (strategyModal.image_ids.length >= maxImages) {
    toast(`单请求最多选择 ${maxImages} 张图片`, 'warn');
    return;
  }
  strategyModal.image_ids.push(id);
}

function openCreateStrategy() {
  strategyError.value = '';
  strategyModal.id = '';
  strategyModal.name = `策略 ${strategies.value.length + 1}`;
  strategyModal.description = '';
  strategyModal.image_ids = [];
  strategyModal.draft = defaultDraft();
  strategyModal.open = true;
}

function openEditStrategy(s: any) {
  if (!s) return;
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
    const saved: any = editingId ? await api.put('/api/strategies/' + editingId, payload) : await api.post('/api/strategies', payload);
    await loadStrategies();
    if (!editingId && !selectedStrategyId.value && saved && saved.id) {
      selectedStrategyId.value = saved.id;
    }
    if (editingId) toast('拨测策略已更新');
    else toast('拨测策略已创建，可在本页选用并开始拨测', 'success', 3500);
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
  window.location.hash = '#/dial-plans';
}
function goDialStrategies() {
  window.location.hash = '#/dial-strategies';
}

watch(selectedStrategyId, (id) => {
  if (id) {
    try { localStorage.setItem(PICK_KEY, id); } catch (e) { /* 忽略存储失败 */ }
  }
});

function applyHitPreset(v: number) { strategyModal.draft.hit_rate = v; }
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
    if (meta && meta.id && strategyModal.image_ids.indexOf(meta.id) < 0) {
      const maxImages = Number(settings.value.max_images_per_request || 4);
      if (strategyModal.image_ids.length < maxImages) strategyModal.image_ids.push(meta.id);
    }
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
    <PageHead v-if="!embedded" :title="pageTitle" :desc="pageDesc">
      <template #actions>
        <span class="badge" :class="timeInfo ? slotBadgeClass(timeInfo.time_slot) : 'badge-muted'">{{ timeInfo ? timeInfo.time_slot : '时段未知' }}</span>
        <n-button v-if="showStrategies && section === 'all'" @click="goPlans">前往拨测计划 →</n-button>
        <n-button v-if="section === 'test'" @click="goDialStrategies">拨测策略 →</n-button>
      </template>
    </PageHead>

    <Callout v-if="loadError" tone="bad" title="拨测页面加载失败">
      <div>原因：{{ loadError }}</div>
      <div>建议：确认本机平台进程仍在运行（端口 8765）后重试。</div>
      <div class="mt8"><n-button size="small" @click="loadAll">重试</n-button></div>
    </Callout>

    <Callout v-if="showTest && !loading && !targets.length" tone="warn" title="还没有可拨测的模型目标">
      请先到 <a href="#/targets">模型目标</a> 页新增 OpenAI 兼容模型服务（可点击「填入本机 vLLM 示例」快速开始）。
    </Callout>

    <div v-if="loading" class="card card-pad mb16"><LoadingBlock :rows="4" /></div>

    <template v-else>
      <div v-if="showStrategies" class="card card-pad mb16">
        <SectionHead title="拨测策略库" desc="策略只保存拨测参数，不绑定具体模型；所有参数在「新增 / 编辑」弹窗中维护，点「选用」后到「拨测测试」发起拨测（也可在「拨测计划」中关联多个模型按时段复用）">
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

        <EmptyState v-if="!strategies.length && !strategyLoadError" title="还没有拨测策略" desc="点击「新增拨测策略」在弹窗中维护完整参数；策略保存后可在此选用执行，也可在「拨测计划」中关联多个模型复用。">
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
              <tr v-for="s in filteredStrategies" :key="s.id" :class="{ selected: s.id === selectedStrategyId }">
                <td data-label="策略名称">
                  <div class="cell-strong">{{ s.name }} <span v-if="s.id === selectedStrategyId" class="badge badge-info">已选用</span></div>
                  <div class="small muted" v-if="s.description">{{ s.description }}</div>
                </td>
                <td data-label="参数摘要" class="small">{{ strategySummary(s) }}</td>
                <td data-label="更新时间" class="num nowrap small mono">{{ fmtLocal(s.updated_at) }}</td>
                <td data-label="操作" class="actions-col">
                  <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:nowrap">
                    <n-button size="small" quaternary :aria-label="'选用策略 ' + s.name" :disabled="s.id === selectedStrategyId" @click="selectStrategy(s)">{{ s.id === selectedStrategyId ? '已选用' : '选用' }}</n-button>
                    <n-button size="small" quaternary :aria-label="'编辑策略 ' + s.name" @click="openEditStrategy(s)">编辑</n-button>
                    <n-button size="small" quaternary :aria-label="'删除策略 ' + s.name" @click="askDeleteStrategy(s)">删除</n-button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-if="showTest" class="card card-pad mb16 dial-run-card">
        <SectionHead title="执行拨测" desc="选择模型目标与拨测策略后开始；所有拨测参数统一在策略库的「新增 / 编辑」弹窗中维护，本页不直接改配置" />

        <div class="dial-run-grid">
          <div class="flex-col" style="gap:14px">
            <div class="form-row">
              <label>目标 <span style="color:var(--danger)">*</span></label>
              <n-select v-model:value="targetId" :options="targetOptions" placeholder="请选择目标" aria-label="选择拨测模型目标" />
              <span v-if="selectedTarget" class="form-hint">
                {{ selectedTarget.base_url }} · {{ selectedTarget.gpu_count }} 卡{{ selectedTarget.gpu_count_confirmed ? '' : '（未确认）' }}
                <template v-if="maxModelLen"> · 最大上下文 {{ maxModelLen }}</template>
                <template v-if="selectedTarget.capabilities && selectedTarget.capabilities.cache_usage_supported !== undefined"> · 缓存计费字段：{{ selectedTarget.capabilities.cache_usage_supported ? '支持' : '未探测到' }}</template>
              </span>
            </div>

            <div class="form-row">
              <label>拨测策略 <span style="color:var(--danger)">*</span></label>
              <n-select v-model:value="selectedStrategyId" :options="strategyOptions" placeholder="请选择拨测策略" aria-label="选择拨测策略" />
              <div class="flex flex-wrap" style="gap:6px" v-if="selectedStrategy">
                <n-button size="small" @click="openEditStrategy(selectedStrategy)">编辑当前策略</n-button>
                <span class="small muted" style="align-self:center">参数在弹窗中修改，保存后此处立即生效</span>
              </div>
              <span v-else class="form-hint">{{ showStrategies ? '暂无已选策略：请在上方策略库「新增拨测策略」，或点击已有策略的「选用」' : '暂无已选策略：请先到「拨测策略」页签新增或选用策略' }}</span>
            </div>

            <div v-if="selectedStrategy && selectedParams" class="run-summary">
              <div class="flex between" style="gap:8px;align-items:baseline">
                <span style="font-weight:600;font-size:13px">{{ selectedStrategy.name }}</span>
                <span class="badge badge-teal">已选用</span>
              </div>
              <div class="small muted mt8" style="line-height:1.6">{{ strategySummary(selectedStrategy) }}</div>
              <div class="flex flex-wrap mt8" style="gap:6px">
                <span class="badge badge-muted">{{ selectedParams.stream ? '流式（测 TTFT/TPOT）' : '非流式' }}</span>
                <span class="badge badge-muted">输入 {{ selectedParams.input_tokens }} / 输出 {{ selectedParams.max_tokens }}</span>
                <span class="badge badge-muted">{{ selectedParams.cache_scenario === 'cold' ? '冷缓存 0%' : (selectedParams.cache_scenario === 'hot' ? '热缓存' : '命中率 ' + selectedParams.hit_rate + '%') }}</span>
                <span class="badge badge-muted">block {{ selectedParams.block_size }} · 预热 {{ selectedParams.warmup_count }}</span>
                <span class="badge badge-muted">并发 {{ selectedParams.concurrency }}</span>
                <span class="badge badge-muted">{{ selectedParams.ignore_eos ? '忽略 EOS' : '遵循 EOS' }}</span>
                <span v-if="selectedImages.length" class="badge badge-muted">
                  图片 {{ selectedImages.length }} 张{{ selectedImages[0] ? '（' + selectedImages[0].filename + '）' : '' }}
                </span>
              </div>
            </div>
          </div>

          <div class="flex-col" style="gap:14px">
            <Callout v-if="maxModelLen && selectedParams" :tone="contextExceeded ? 'bad' : 'info'" :title="contextExceeded ? '超出最大上下文' : '上下文占用'">
              最大上下文 {{ maxModelLen }}；当前输入 {{ selectedParams.input_tokens }} + max_tokens {{ selectedParams.max_tokens }} = {{ Number(selectedParams.input_tokens) + Number(selectedParams.max_tokens) }}。允许输入上限 {{ inputMaxAllowed }}。
              <template v-if="contextExceeded"> 请点「编辑当前策略」调小输入或输出长度。</template>
            </Callout>

            <Callout v-if="formError" tone="bad" title="无法开始拨测">{{ formError }}</Callout>

            <Callout tone="info" title="执行摘要">
              <span v-if="!selectedStrategy || !selectedParams" class="muted">请选择拨测策略后查看执行摘要。</span>
              <span v-else>
                目标 {{ selectedTarget ? selectedTarget.name : '未选择' }} · 策略「{{ selectedStrategy.name }}」
                · {{ selectedParams.stream ? '流式' : '非流式' }} · 并发 {{ selectedParams.concurrency }} · 预热 {{ selectedParams.warmup_count }}
              </span>
            </Callout>

            <div class="dial-run-meta">
              <span class="badge" :class="timeInfo ? slotBadgeClass(timeInfo.time_slot) : 'badge-muted'">{{ timeInfo ? timeInfo.time_slot : '时段未知' }}</span>
              <span class="small muted">{{ timeInfo && timeInfo.time_slot !== '工作时段' ? '当前不在工作时段，点击开始仍会发起真实拨测' : '开始后将按所选策略发起真实拨测' }}</span>
            </div>
            <n-button type="primary" size="large" style="width:100%" @click="startDial" :disabled="running || !targetId || !selectedStrategy" :loading="running">{{ running ? '拨测执行中…' : '开始拨测' }}</n-button>
            <n-button size="small" quaternary @click="goPlans">前往拨测计划 →</n-button>
            <span class="form-hint">策略只记录拨测参数（不含模型目标）；在「拨测计划」中选择策略并关联多个模型，按生效时段自动调度。</span>
          </div>
        </div>
      </div>

      <div v-if="showTest" class="dial-result mt16">
        <template v-if="result">
          <div class="card card-pad">
            <SectionHead title="本轮结论" :desc="result.target_name + ' · ' + result.model_name + ' · ' + fmtLocal(result.created_at, true)">
              <template #actions>
                <StBadge :status="result.status" />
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
          <h2>准备开始第一轮拨测</h2>
          <p>以拨测策略为中心：策略的完整参数只在「新增 / 编辑」弹窗中维护；本页确认目标与策略后直接开始拨测。</p>
          <div class="section-steps mt20">
            <div class="step">
              <div class="step-num">1</div>
              <div class="step-title">在策略库新增或编辑策略</div>
              <div class="step-desc">输入输出、缓存、并发、预热与图片等参数统一在弹窗中维护，策略不绑定具体模型</div>
            </div>
            <div class="step">
              <div class="step-num">2</div>
              <div class="step-title">选择目标与选用策略</div>
              <div class="step-desc">确认模型名、最大上下文与 GPU 卡数快照，点击策略「选用」即可准备执行</div>
            </div>
            <div class="step">
              <div class="step-num">3</div>
              <div class="step-title">开始拨测并定时复用</div>
              <div class="step-desc">查看本轮结论、指标与诊断；同一策略可在「拨测计划」中关联多个模型复用</div>
            </div>
          </div>
          <Callout tone="info" title="口径说明">TTFT/TPOT 仅流式可测；非流式仅统计 E2E 与输出吞吐。实际命中率主口径为响应 usage.cached_tokens，Prometheus 指标仅作交叉参考。</Callout>
          <div class="card card-pad mt16">
            <SectionHead title="当前选用摘要" desc="随所选策略实时更新，便于启动前复核" />
            <div class="kv-list summary-list">
              <div class="kv"><span class="kv-k">目标</span><span class="kv-v truncate" :title="selectedTarget ? selectedTarget.name : ''">{{ selectedTarget ? selectedTarget.name : '未选择' }}</span></div>
              <div class="kv"><span class="kv-k">选用策略</span><span class="kv-v truncate" :title="selectedStrategy ? selectedStrategy.name : ''">{{ selectedStrategy ? selectedStrategy.name : '未选择' }}</span></div>
              <div class="kv"><span class="kv-k">输出模式</span><span class="kv-v">{{ selectedParams ? (selectedParams.stream ? '流式' : '非流式') : '—' }}</span></div>
              <div class="kv"><span class="kv-k">输入 / 输出</span><span class="kv-v mono">{{ selectedParams ? selectedParams.input_tokens + ' / ' + selectedParams.max_tokens + ' tokens' : '—' }}</span></div>
              <div class="kv"><span class="kv-k">缓存场景</span><span class="kv-v">{{ !selectedParams ? '—' : (selectedParams.cache_scenario === 'cold' ? '冷缓存' : (selectedParams.cache_scenario === 'hot' ? '热缓存' : ('指定 ' + selectedParams.hit_rate + '%'))) }}</span></div>
              <div class="kv"><span class="kv-k">并发 / 预热</span><span class="kv-v mono">{{ selectedParams ? selectedParams.concurrency + ' / ' + selectedParams.warmup_count : '—' }}</span></div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <Modal v-if="strategyModal.open" :title="strategyModal.id ? '编辑拨测策略' : '新增拨测策略'"
      :subtitle="strategyModal.id ? '更新策略名称、说明与完整拨测参数；策略不绑定具体模型' : '设置策略名称、说明与完整拨测参数；策略不绑定具体模型，保存后可在本页选用并开始拨测'" size="wide" @close="closeStrategyModal">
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

        <div class="modal-section-title">请求参数</div>
        <div class="form-grid">
          <div class="form-row">
            <label>请求模式</label>
            <n-radio-group v-model:value="strategyModal.draft.stream">
              <n-radio-button :value="true">流式（测 TTFT/TPOT）</n-radio-button>
              <n-radio-button :value="false">非流式</n-radio-button>
            </n-radio-group>
          </div>
          <div class="form-row">
            <label>输入长度（tokens） <MetricHelp :text="'目标输入 Token 数（含共享前缀与唯一后缀）；实际 prompt_tokens 以响应 usage 为准。'" left /></label>
            <n-input-number v-model:value="strategyModal.draft.input_tokens" :min="1" style="width:100%" :input-props="{ 'aria-label': '策略输入长度 tokens' }" />
            <div class="flex" style="gap:4px;margin-top:2px">
              <n-button v-for="v in [256,512,1024,2048]" :key="v" size="tiny" quaternary @click="strategyModal.draft.input_tokens = v">{{ v }}</n-button>
            </div>
            <span class="form-hint">启动时会按所选目标最大上下文校验输入 + max_tokens</span>
          </div>
          <div class="form-row">
            <label>max_tokens</label>
            <n-input-number v-model:value="strategyModal.draft.max_tokens" :min="1" :max="8192" style="width:100%" :input-props="{ 'aria-label': '策略最大输出 tokens' }" />
          </div>
          <div class="form-row">
            <label>temperature</label>
            <n-input-number v-model:value="strategyModal.draft.temperature" :min="0" :max="2" :step="0.1" style="width:100%" :input-props="{ 'aria-label': '策略采样温度' }" />
          </div>
          <div class="form-row">
            <label>单轮并发 <MetricHelp :text="metricHelp.concurrency" left /></label>
            <n-input-number v-model:value="strategyModal.draft.concurrency" :min="1" :max="settings.max_dial_concurrency || 50" style="width:100%" :input-props="{ 'aria-label': '策略单轮并发数' }" />
            <span class="form-hint">1–{{ settings.max_dial_concurrency || 50 }}，默认 1</span>
          </div>
          <div class="form-row">
            <label>输出控制</label>
            <span class="switch">
              <n-switch v-model:value="strategyModal.draft.ignore_eos" :aria-label="'策略忽略 EOS'" />
              <span class="small muted">忽略 EOS（按 max_tokens 完整输出）</span>
            </span>
          </div>
        </div>

        <div class="modal-section-title">缓存</div>
        <div class="form-row">
          <label>缓存命中率场景 <MetricHelp :text="metricHelp.hitTheory" /></label>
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
            <div class="flex flex-wrap" style="gap:5px">
              <n-button v-for="v in [0,25,50,80,95]" :key="v" size="tiny" quaternary @click="applyHitPreset(v)">{{ v }}%</n-button>
            </div>
          </template>
          <span class="form-hint">共享前缀按 block 对齐 + 唯一后缀；实际理论值以响应 prompt_tokens 复核</span>
        </div>
        <div class="form-grid">
          <div class="form-row">
            <label>Block 大小 <MetricHelp :text="'前缀缓存 block 对齐大小（默认 16），理论命中率 = floor(P/B)*B/T'" left /></label>
            <n-input-number v-model:value="strategyModal.draft.block_size" :min="1" :max="256" style="width:100%" :input-props="{ 'aria-label': '策略缓存 block 大小' }" />
            <span class="form-hint">默认 {{ settings.default_block_size || 16 }}</span>
          </div>
          <div class="form-row">
            <label>预热请求数 <MetricHelp :text="metricHelp.warmup" left /></label>
            <n-input-number v-model:value="strategyModal.draft.warmup_count" :min="0" :max="20" style="width:100%" :input-props="{ 'aria-label': '策略预热请求数' }" />
            <span class="form-hint">冷缓存场景默认 0</span>
          </div>
        </div>

        <div class="modal-section-title">多模态（可选）</div>
        <div class="form-row">
          <label>附带图片（多模态拨测，可多选）</label>
          <div class="flex" style="gap:6px;flex-wrap:wrap" v-if="images.length">
            <div v-for="img in images" :key="img.id" class="image-thumb" :class="{ selected: strategyModal.image_ids.indexOf(img.id) >= 0 }"
              role="button" tabindex="0" :aria-label="'策略选择图片 ' + img.filename" :aria-pressed="strategyModal.image_ids.indexOf(img.id) >= 0 ? 'true' : 'false'"
              @click="toggleDraftImage(img.id)" @keydown.enter.self.prevent="toggleDraftImage(img.id)" @keydown.space.self.prevent="toggleDraftImage(img.id)" :title="img.filename">
              <img :src="img.url" :alt="img.filename" />
              <span v-if="strategyModal.image_ids.indexOf(img.id) >= 0" class="thumb-x" role="button" tabindex="0" aria-label="移除已选图片"
                @click.stop="toggleDraftImage(img.id)" @keydown.enter.self.prevent.stop="toggleDraftImage(img.id)" @keydown.space.self.prevent.stop="toggleDraftImage(img.id)">×</span>
            </div>
          </div>
          <span v-else class="small muted">图片库为空，仅支持 jpg/png/webp/bmp，单张 ≤ {{ settings.max_image_size_mb || 10 }}MB</span>
          <div class="flex" style="gap:8px">
            <input ref="imageInput" type="file" accept="image/jpeg,image/png,image/webp,image/bmp" style="display:none" @change="onPickImage" aria-label="上传拨测图片" />
            <n-button size="small" @click="triggerImagePick" :disabled="uploading" :loading="uploading">{{ uploading ? '上传中' : '上传图片' }}</n-button>
            <span class="small muted" style="align-self:center">已选 {{ strategyModal.image_ids.length }} / {{ settings.max_images_per_request || 4 }} 张</span>
          </div>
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
.dial-run-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
.dial-run-grid > * { min-width: 0; }
@media (max-width: 960px) {
  .dial-run-grid { grid-template-columns: 1fr; }
}
.run-summary { border: 1px solid var(--border-soft); border-radius: 10px; padding: 10px 12px; background: var(--surface-soft); }
.modal-section-title { font-size: 12px; font-weight: 600; color: var(--text-2); margin-top: 2px; }
.dial-run-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 2px 0; }
@media (min-width: 1361px) {
  .strategies-table td.actions-col { white-space: nowrap; }
  .strategies-table td.actions-col .flex { flex-wrap: nowrap !important; }
  .strategies-table td.actions-col .n-button { padding: 0 8px; }
}
</style>
