const { ref, reactive, computed, onMounted, onBeforeUnmount, watch } = window.Vue;
import { api } from '../api.js';
import { store, toast } from '../store.js';
import { MetricHelp, Modal, ConfirmDialog, EmptyState, LoadingBlock } from '../components.js';
import { DialResultPanel } from '../components-result.js';
import { Kpi, PageHead, SectionHead, FilterBar, StBadge, Callout } from '../ui.js';
import {
  errorText, fmtMs, fmtNum, fmtPct, fmtTokens, fmtTime, fmtDateTime, hitSourceLabel, metricHelp, slotBadgeClass,
} from '../utils.js';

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

export const DialView = {
  components: { MetricHelp, DialResultPanel, Modal, ConfirmDialog, EmptyState, LoadingBlock, Kpi, PageHead, SectionHead, FilterBar, StBadge, Callout },
  props: { query: { type: Object, default: () => ({}) }, embedded: { type: Boolean, default: false } },
  setup(props) {
    const loading = ref(true);
    const loadError = ref('');
    const targets = ref([]);
    const settings = ref({});
    const images = ref([]);
    const timeInfo = ref(null);
    const strategies = ref([]);
    const appliedStrategyId = ref('');
    const running = ref(false);
    const result = ref(store.lastDialResult || null);
    const formError = ref('');
    const uploading = ref(false);
    const imageInput = ref(null);
    const strategyError = ref('');
    const strategyKeyword = ref('');
    const activePreset = ref('');
    const presetSnapshot = ref(null);
    const advancedOpen = ref(false);
    let pollTimer = null;

    const strategyModal = reactive({ open: false, id: '', name: '', description: '', saving: false });
    const delStrategy = reactive({ open: false, strategy: null, loading: false });

    const form = reactive({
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

    const selectedTarget = computed(() => targets.value.find((t) => t.id === form.target_id) || null);
    const appliedStrategy = computed(() => strategies.value.find((s) => s.id === appliedStrategyId.value) || null);
    const maxModelLen = computed(() => (selectedTarget.value && selectedTarget.value.max_model_len) || null);
    const inputMaxAllowed = computed(() => (maxModelLen.value ? Math.max(0, maxModelLen.value - Number(form.max_tokens || 0)) : null));
    const contextExceeded = computed(() => inputMaxAllowed.value !== null && Number(form.input_tokens) + Number(form.max_tokens) > maxModelLen.value);
    const selectedImage = computed(() => images.value.find((i) => i.id === form.image_id) || null);
    const contextUsed = computed(() => Number(form.input_tokens || 0) + Number(form.max_tokens || 0));
    const contextPctRaw = computed(() => (maxModelLen.value ? (contextUsed.value / maxModelLen.value) * 100 : 0));
    const contextPctText = computed(() => contextPctRaw.value.toFixed(1));
    const contextBarWidth = computed(() => Math.min(100, Math.max(0, contextPctRaw.value)).toFixed(1) + '%');
    const contextTone = computed(() => (contextExceeded.value ? 'bad' : (contextPctRaw.value >= 80 ? 'warn' : 'normal')));

    const timeSlotInfo = computed(() => {
      const slot = timeInfo.value && timeInfo.value.time_slot;
      if (!slot) return { text: '时段未知', cls: 'badge-muted', tip: '尚未获取当前时段；手动拨测不受时段限制' };
      const nonWork = slot === '非工作时段';
      return {
        text: nonWork ? '非工作时段 · 仍可执行' : slot,
        cls: slotBadgeClass(slot),
        tip: nonWork ? '当前为非工作时段；手动拨测不受生效时段限制，可直接执行' : '当前时段：' + slot,
      };
    });

    const PARAM_KEYS = ['stream', 'cache_scenario', 'hit_rate', 'input_tokens', 'block_size', 'warmup_count', 'max_tokens', 'temperature', 'concurrency', 'ignore_eos'];

    function normParams(p) {
      const src = p || {};
      const cache = src.cache_scenario || 'cold';
      return {
        stream: src.stream !== false,
        cache_scenario: cache,
        hit_rate: cache === 'target' ? Number(src.hit_rate ?? 50) : 0,
        input_tokens: Number(src.input_tokens ?? 512),
        block_size: Number(src.block_size ?? 16),
        warmup_count: Number(src.warmup_count ?? 0),
        max_tokens: Number(src.max_tokens ?? 32),
        temperature: Number(src.temperature ?? 0),
        concurrency: Number(src.concurrency ?? 1),
        ignore_eos: src.ignore_eos !== false,
      };
    }

    function paramsDiffer(a, b) {
      return PARAM_KEYS.some((key) => {
        if (key === 'hit_rate') return a.cache_scenario === 'target' && Number(a.hit_rate) !== Number(b.hit_rate);
        if (key === 'cache_scenario') return a[key] !== b[key];
        if (key === 'stream' || key === 'ignore_eos') return !!a[key] !== !!b[key];
        return Number(a[key]) !== Number(b[key]);
      });
    }

    const currentParamsNorm = computed(() => normParams(form));
    const activePresetObj = computed(() => PRESETS.find((p) => p.key === activePreset.value) || null);
    const presetDirty = computed(() => !!(activePreset.value && presetSnapshot.value && paramsDiffer(currentParamsNorm.value, presetSnapshot.value)));
    const strategyDirty = computed(() => {
      if (!appliedStrategy.value) return false;
      const p = appliedStrategy.value.params || {};
      if (paramsDiffer(currentParamsNorm.value, normParams(p))) return true;
      const wantImg = (p.image_ids || [])[0] || '';
      const normImg = images.value.some((i) => i.id === wantImg) ? wantImg : '';
      return normImg !== (form.image_id || '');
    });
    const advancedSummary = computed(() => `block ${form.block_size} · 预热 ${form.warmup_count} · 并发 ${form.concurrency}`);

    function scenarioLabel(p) {
      if (p.cache_scenario === 'target') return '指定命中 ' + (p.hit_rate ?? 0) + '%';
      if (p.cache_scenario === 'hot') return '热缓存';
      return '冷缓存 0%';
    }

    function strategySummary(s) {
      const p = (s && s.params) || {};
      const stream = p.stream !== false ? '流式' : '非流式';
      return (p.concurrency || 1) + ' 并发 · ' + stream + ' · ' + scenarioLabel(p)
        + ' · 输入 ' + (p.input_tokens || 512) + ' / 输出 ' + (p.max_tokens || 32)
        + ' · block ' + (p.block_size || 16) + ' · 预热 ' + (p.warmup_count || 0);
    }

    const strategyModalPreview = computed(() => strategySummary({ params: buildParams() }));

    const filteredStrategies = computed(() => {
      const kw = strategyKeyword.value.trim().toLowerCase();
      if (!kw) return strategies.value;
      return strategies.value.filter((s) => `${s.name || ''} ${s.description || ''} ${strategySummary(s)}`.toLowerCase().includes(kw));
    });

    async function loadAll() {
      loading.value = true;
      loadError.value = '';
      try {
        const [tRes, sRes, iRes, timeRes, stRes] = await Promise.all([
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
        if (!form.block_size) form.block_size = settings.value.default_block_size || 16;
        form.max_tokens = settings.value.default_dial_max_tokens || 32;
        form.concurrency = settings.value.default_dial_concurrency || 1;
        form.warmup_count = settings.value.default_warmup_requests ?? 1;
        form.ignore_eos = settings.value.default_ignore_eos !== false;
        form.block_size = settings.value.default_block_size || 16;
        if (props.query && props.query.target && targets.value.some((t) => t.id === props.query.target)) {
          form.target_id = props.query.target;
        } else if (!form.target_id && targets.value.length) {
          form.target_id = targets.value[0].id;
        }
        if (props.query && props.query.strategy) {
          const found = strategies.value.find((s) => s.id === props.query.strategy);
          if (found) applyStrategy(found, true);
        }
      } catch (e) {
        loadError.value = errorText(e);
      } finally {
        loading.value = false;
      }
    }

    async function loadStrategies() {
      try {
        const res = await api.get('/api/strategies');
        strategies.value = res.items || [];
        if (appliedStrategyId.value && !strategies.value.some((s) => s.id === appliedStrategyId.value)) {
          appliedStrategyId.value = '';
        }
      } catch (e) { /* 静默刷新失败 */ }
    }

    watch(() => form.target_id, () => {
      formError.value = '';
    });
    watch(() => form.max_tokens, () => {
      if (contextExceeded.value) formError.value = `输入长度 + 最大输出超过最大上下文 ${maxModelLen.value}`;
    });
    function onAdvancedToggle(ev) {
      advancedOpen.value = !!(ev && ev.target && ev.target.open);
    }

    function setScenario(value) {
      form.cache_scenario = value;
      if (value === 'cold') form.warmup_count = 0;
      if (value === 'hot' && !form.warmup_count) form.warmup_count = 1;
    }

    function applyPreset(preset) {
      if (!preset) return;
      const maxC = Number(settings.value.max_dial_concurrency || 50);
      const next = { ...preset.params };
      next.concurrency = Math.min(next.concurrency, maxC);
      if (inputMaxAllowed.value !== null) next.input_tokens = Math.max(1, Math.min(next.input_tokens, inputMaxAllowed.value));
      Object.assign(form, next);
      appliedStrategyId.value = '';
      activePreset.value = preset.key;
      presetSnapshot.value = normParams(next);
      formError.value = '';
      toast(`已套用「${preset.label}」预设：${preset.desc}`, 'success', 2800);
    }

    function reapplyActivePreset() {
      const preset = activePresetObj.value;
      if (preset) applyPreset(preset);
    }

    function buildParams() {
      const params = {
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

    function validateParams() {
      if (Number(form.input_tokens) < 1) return '输入长度必须为正整数';
      if (Number(form.max_tokens) < 1) return '最大输出（max_tokens）必须为正整数';
      if (Number(form.max_tokens) > 8192) return '最大输出（max_tokens）应在 1–8192 之间';
      if (!(Number(form.block_size) >= 1 && Number(form.block_size) <= 256)) return '缓存块大小（block_size）应在 1–256 之间';
      if (form.cache_scenario !== 'cold' && Number(form.input_tokens) < Number(form.block_size)) {
        return `命中率场景要求输入长度不小于缓存块大小 ${form.block_size}`;
      }
      if (form.cache_scenario === 'target' && !(Number(form.hit_rate) >= 0 && Number(form.hit_rate) <= 100)) {
        return '理论命中率应在 0–100 之间';
      }
      if (!(Number(form.warmup_count) >= 0 && Number(form.warmup_count) <= 20)) return '预热请求数应在 0–20 之间';
      if (!(Number(form.temperature) >= 0 && Number(form.temperature) <= 2)) return '采样温度（temperature）应在 0–2 之间';
      const maxC = Number(settings.value.max_dial_concurrency || 50);
      if (Number(form.concurrency) < 1 || Number(form.concurrency) > maxC) return `单轮并发应在 1–${maxC} 之间`;
      if (contextExceeded.value) return `输入长度 ${form.input_tokens} + 最大输出 ${form.max_tokens} 超过最大上下文 ${maxModelLen.value}`;
      return '';
    }

    function validate() {
      if (!form.target_id) return '请先选择目标（若列表为空，请到「模型目标」页新增）';
      return validateParams();
    }

    async function startDial() {
      formError.value = validate();
      if (formError.value) {
        if (/block|预热|并发/.test(formError.value)) advancedOpen.value = true;
        return;
      }
      running.value = true;
      try {
        const record = await api.post('/api/dials', { target_id: form.target_id, ...buildParams() });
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
      const rows = [];
      const add = (label, value, note) => rows.push({ label, value, note });
      add('成功率', hasNum(r.success_rate) ? fmtPct(r.success_rate, 1) : '—', `${r.success_count ?? '—'} / ${r.total_count ?? '—'} 请求成功`);
      add('QPS', hasNum(r.qps) ? fmtNum(r.qps, 2) : '—', '成功请求 / 正式请求耗时');
      add('TTFT P50 / P95 / P99', r.stream ? [r.ttft_p50_ms, r.ttft_p95_ms, r.ttft_p99_ms].map((v) => (hasNum(v) ? fmtMs(v) : '—')).join(' / ') : '不适用（非流式）', '首 Token 延迟，仅流式可测');
      add('TPOT P50 / P95 / P99', r.stream ? [r.tpot_p50_ms, r.tpot_p95_ms, r.tpot_p99_ms].map((v) => (hasNum(v) ? fmtMs(v) : '—')).join(' / ') : '不适用（非流式）', '每输出 Token 时间，仅流式可测');
      add('E2E P50 / P95 / P99', [r.e2e_p50_ms, r.e2e_p95_ms, r.e2e_p99_ms].map((v) => (hasNum(v) ? fmtMs(v) : '—')).join(' / '), '端到端延迟');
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
      const list = (r.diagnostics || []).map((text) => ({ text, warn: /失败|百分点|高于|低于|超限|不可用|中断/.test(text) }));
      const es = r.error_summary || {};
      Object.keys(es).forEach((k) => {
        list.push({ text: `${k}：${es[k]}`, warn: true });
      });
      return list;
    });

    function applyStrategy(s, silent = false) {
      if (!s) return;
      const p = s.params || {};
      form.stream = p.stream !== false;
      form.cache_scenario = p.cache_scenario || 'cold';
      form.hit_rate = p.hit_rate !== undefined && p.hit_rate !== null ? p.hit_rate : 50;
      form.input_tokens = p.input_tokens || 512;
      form.block_size = p.block_size || 16;
      form.warmup_count = p.warmup_count !== undefined && p.warmup_count !== null ? p.warmup_count : 0;
      form.max_tokens = p.max_tokens || 32;
      form.temperature = p.temperature !== undefined && p.temperature !== null ? p.temperature : 0;
      form.concurrency = p.concurrency || 1;
      form.ignore_eos = p.ignore_eos !== false;
      const img = (p.image_ids || [])[0] || '';
      form.image_id = images.value.some((i) => i.id === img) ? img : '';
      appliedStrategyId.value = s.id;
      activePreset.value = '';
      presetSnapshot.value = null;
      formError.value = '';
      if (!silent) toast(`已套用拨测策略「${s.name}」`, 'success', 3000);
    }

    function reapplyAppliedStrategy() {
      if (appliedStrategy.value) applyStrategy(appliedStrategy.value);
    }

    function onSelectStrategy(id) {
      const found = strategies.value.find((s) => s.id === id);
      if (found) applyStrategy(found);
      else appliedStrategyId.value = '';
    }

    function openSaveStrategy() {
      strategyError.value = '';
      strategyModal.id = '';
      strategyModal.name = appliedStrategy.value ? appliedStrategy.value.name + ' · 副本' : `策略 ${strategies.value.length + 1}`;
      strategyModal.description = '';
      strategyModal.open = true;
    }

    function openEditStrategy(s) {
      strategyError.value = '';
      strategyModal.id = s.id;
      strategyModal.name = s.name || '';
      strategyModal.description = s.description || '';
      strategyModal.open = true;
    }

    function closeStrategyModal() {
      strategyModal.open = false;
      strategyError.value = '';
    }

    async function submitStrategy() {
      const name = String(strategyModal.name || '').trim();
      if (!name) {
        strategyError.value = '请填写策略名称';
        return;
      }
      const payload = { name, description: String(strategyModal.description || '').trim() };
      if (!strategyModal.id) {
        const invalid = validateParams();
        if (invalid) {
          strategyError.value = invalid;
          return;
        }
        payload.params = buildParams();
      }
      strategyModal.saving = true;
      strategyError.value = '';
      try {
        let saved;
        if (strategyModal.id) saved = await api.put('/api/strategies/' + strategyModal.id, payload);
        else saved = await api.post('/api/strategies', payload);
        await loadStrategies();
        if (!strategyModal.id && saved && saved.id) {
          appliedStrategyId.value = saved.id;
          activePreset.value = '';
          presetSnapshot.value = null;
        }
        toast(strategyModal.id ? '拨测策略已更新' : '拨测策略已保存，可在「拨测计划」中关联多个模型复用');
        strategyModal.open = false;
      } catch (e) {
        strategyError.value = errorText(e);
        toast(strategyError.value, 'error', 6000);
      } finally {
        strategyModal.saving = false;
      }
    }

    function askDeleteStrategy(s) {
      delStrategy.strategy = s;
      delStrategy.open = true;
    }

    async function confirmDeleteStrategy() {
      if (!delStrategy.strategy) return;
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

    function applyHitPreset(v) { form.hit_rate = v; }
    function clearStrategyKeyword() { strategyKeyword.value = ''; }

    const strategyLibrary = ref(null);
    function scrollToStrategies() {
      if (strategyLibrary.value && strategyLibrary.value.scrollIntoView) {
        strategyLibrary.value.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }

    async function onPickImage(ev) {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      uploading.value = true;
      try {
        const fd = new FormData();
        fd.append('file', file);
        const meta = await api.postForm('/api/images', fd);
        const res = await api.get('/api/images');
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

    return {
      loading, loadError, targets, settings, images, timeInfo, strategies, filteredStrategies, strategyKeyword,
      embedded: props.embedded,
      appliedStrategyId, appliedStrategy, running, result, formError, uploading, imageInput,
      strategyModal, delStrategy, strategyError, strategyModalPreview, PRESETS, activePreset, activePresetObj,
      presetDirty, strategyDirty, reapplyActivePreset, reapplyAppliedStrategy, advancedOpen, advancedSummary, onAdvancedToggle, timeSlotInfo,
      contextUsed, contextPctRaw, contextPctText, contextBarWidth, contextTone,
      form, selectedTarget, maxModelLen, inputMaxAllowed, contextExceeded, selectedImage,
      verdict, resultKpis, metricRows, diagnosticRows,
      loadAll, loadStrategies, setScenario, applyPreset, startDial, onPickImage, applyStrategy, onSelectStrategy,
      openSaveStrategy, openEditStrategy, closeStrategyModal, submitStrategy, askDeleteStrategy, confirmDeleteStrategy,
      strategySummary, goPlans, applyHitPreset, clearStrategyKeyword, strategyLibrary, scrollToStrategies,
      metricHelp, fmtLocal, fmtMs, fmtNum, fmtPct, hasNum,
    };
  },
  template: `
  <div class="fade-in">
    <div v-if="embedded" class="page-tabs-bar dial-command-bar">
      <slot name="tabs"></slot>
      <div class="dial-command-actions">
        <div class="embedded-toolbar">
          <span v-if="selectedTarget" class="dial-context-line" :title="selectedTarget.name + ' · ' + selectedTarget.model">
            <span class="mono">{{ selectedTarget.name }}</span><span aria-hidden="true">·</span><span>{{ form.stream ? '流式' : '非流式' }}</span>
          </span>
          <span class="badge" :class="timeSlotInfo.cls" :title="timeSlotInfo.tip">{{ timeSlotInfo.text }}</span>
          <button class="btn btn-primary" @click="startDial" :disabled="running || !form.target_id">
            <span v-if="running" class="spinner"></span>{{ running ? '拨测执行中…' : '开始拨测' }}
          </button>
        </div>
      </div>
    </div>
    <PageHead v-else title="拨测策略" desc="单轮拨测并沉淀为可复用策略；策略只保存拨测参数，不绑定具体模型。">
      <template #actions>
        <span class="badge" :class="timeSlotInfo.cls" :title="timeSlotInfo.tip">{{ timeSlotInfo.text }}</span>
        <button class="btn" @click="goPlans">前往拨测计划 →</button>
        <button class="btn btn-primary" @click="startDial" :disabled="running || !form.target_id">
          <span v-if="running" class="spinner"></span>{{ running ? '拨测执行中…' : '开始拨测' }}
        </button>
      </template>
    </PageHead>

    <Callout v-if="loadError" tone="bad" title="拨测配置加载失败">
      <div>原因：{{ loadError }}</div>
      <div>建议：确认本机平台进程仍在运行（端口 8765）后重试。</div>
      <div class="mt8"><button class="btn btn-sm" @click="loadAll">重试</button></div>
    </Callout>

    <Callout v-if="!loading && !targets.length" tone="warn" title="还没有可拨测的模型目标">
      请先到 <a href="#/targets">模型目标</a> 页新增 OpenAI 兼容模型服务（可点击「填入本机 vLLM 示例」快速开始）。
    </Callout>

    <div v-if="loading" class="card card-pad mb16"><LoadingBlock :rows="4" /></div>

    <div v-else class="dial-layout">
      <div class="card card-pad dial-form">
        <SectionHead title="拨测配置" desc="按场景、请求、缓存、并发分组；可一键套用预设或已有策略" />

        <div class="flex-col" style="gap:14px">
          <div class="form-row">
            <label>参数预设</label>
            <div class="segmented" style="width:100%">
              <button type="button" v-for="p in PRESETS" :key="p.key" :class="{ active: activePreset === p.key && !presetDirty }" :title="activePreset === p.key && presetDirty ? '当前参数已不同于该预设' : ''" @click="applyPreset(p)">{{ p.label }}</button>
            </div>
            <span v-if="activePresetObj && presetDirty" class="form-hint">
              <span class="dial-dirty-tag">已修改</span>当前参数已偏离「{{ activePresetObj.label }}」预设（{{ activePresetObj.desc }}）
              · <a href="javascript:void(0)" @click="reapplyActivePreset">恢复预设</a>
            </span>
            <span v-else class="form-hint">{{ activePresetObj ? activePresetObj.desc : '保守：低并发短输入；推荐：默认基线；激进：长输入高并发' }}</span>
          </div>

          <div class="form-row">
            <label>拨测策略</label>
            <div class="flex" style="gap:8px">
              <select class="input" :value="appliedStrategyId" @change="onSelectStrategy($event.target.value)" style="flex:1;min-width:0" aria-label="选择拨测策略">
                <option value="">不使用策略（手动配置）</option>
                <option v-for="s in strategies" :key="s.id" :value="s.id">{{ s.name }}</option>
              </select>
              <button type="button" class="btn btn-sm" @click="openSaveStrategy" title="将当前配置保存为拨测策略">保存为策略</button>
            </div>
            <span v-if="appliedStrategy" class="form-hint">
              已套用「{{ appliedStrategy.name }}」<template v-if="strategyDirty"> <span class="dial-dirty-tag">已修改</span></template>：{{ strategySummary(appliedStrategy) }}
              <template v-if="strategyDirty"> · <a href="javascript:void(0)" @click="reapplyAppliedStrategy">恢复策略值</a></template>
              · <a href="javascript:void(0)" @click="scrollToStrategies">查看策略库</a>
            </span>
            <span v-else class="form-hint">
              选择策略可一键填充下方参数；修改后可另存为新策略
              · <a href="javascript:void(0)" @click="scrollToStrategies">查看策略库</a>
            </span>
          </div>

          <SectionHead title="场景" desc="目标与请求模式" />
          <div class="form-row">
            <label>目标 <span style="color:var(--danger)">*</span></label>
            <select class="input" v-model="form.target_id" aria-label="选择拨测模型目标">
              <option value="" disabled>请选择目标</option>
              <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name }} · {{ t.model }}</option>
            </select>
            <span v-if="selectedTarget" class="form-hint">
              {{ selectedTarget.base_url }} · {{ selectedTarget.gpu_count }} 卡{{ selectedTarget.gpu_count_confirmed ? '' : '（未确认）' }}
              <template v-if="maxModelLen"> · 最大上下文 {{ maxModelLen }}</template>
              <template v-if="selectedTarget.capabilities && selectedTarget.capabilities.cache_usage_supported !== undefined"> · 缓存计费字段：{{ selectedTarget.capabilities.cache_usage_supported ? '支持' : '未探测到' }}</template>
            </span>
          </div>

          <div class="form-row">
            <label>请求模式</label>
            <div class="segmented">
              <button type="button" :class="{ active: form.stream }" @click="form.stream = true">流式（测 TTFT/TPOT）</button>
              <button type="button" :class="{ active: !form.stream }" @click="form.stream = false">非流式</button>
            </div>
          </div>

          <SectionHead title="请求" desc="输入长度、输出长度与采样参数" />
          <div class="form-grid">
            <div class="form-row">
              <label>输入长度（tokens） <MetricHelp :text="'目标输入 Token 数（含共享前缀与唯一后缀）；实际 prompt_tokens 以响应 usage 为准。'" left /></label>
              <div class="input-affix">
                <input class="input" type="number" min="1" v-model.number="form.input_tokens" :max="inputMaxAllowed || undefined" aria-label="输入长度 tokens" />
                <span class="input-affix-unit">tokens</span>
              </div>
              <div class="dial-chips" role="group" aria-label="快捷输入长度">
                <button type="button" v-for="v in [256,512,1024,2048]" :key="v" class="dial-chip" :class="{ active: Number(form.input_tokens) === v }" :aria-pressed="Number(form.input_tokens) === v" @click="form.input_tokens = v">{{ v }}</button>
              </div>
            </div>
            <div class="form-row">
              <label>最大输出（max_tokens）</label>
              <div class="input-affix">
                <input class="input" type="number" min="1" max="8192" v-model.number="form.max_tokens" aria-label="最大输出 tokens" />
                <span class="input-affix-unit">tokens</span>
              </div>
            </div>
            <div class="form-row">
              <label>采样温度（temperature）</label>
              <input class="input" type="number" min="0" max="2" step="0.1" v-model.number="form.temperature" aria-label="采样温度" />
            </div>
            <div class="form-row">
              <label>附带图片（可选）</label>
              <div class="flex" style="gap:6px;flex-wrap:wrap" v-if="images.length">
                <div v-for="img in images" :key="img.id" class="image-thumb" :class="{ selected: form.image_id === img.id }"
                  @click="form.image_id = (form.image_id === img.id ? '' : img.id)" :title="img.filename">
                  <img :src="img.url" :alt="img.filename" />
                  <span v-if="form.image_id === img.id" class="thumb-x" @click.stop="form.image_id = ''">×</span>
                </div>
              </div>
              <div class="flex" style="gap:8px">
                <input ref="imageInput" type="file" accept="image/jpeg,image/png,image/webp,image/bmp" style="display:none" @change="onPickImage" aria-label="上传拨测图片" />
                <button type="button" class="btn btn-sm" @click="imageInput && imageInput.click()" :disabled="uploading">
                  <span v-if="uploading" class="spinner"></span>{{ uploading ? '上传中' : '上传图片' }}
                </button>
                <span class="small muted" v-if="selectedImage">已选用：{{ selectedImage.filename }}（{{ (selectedImage.size_bytes / 1024).toFixed(0) }} KB）</span>
                <span class="small muted" v-else-if="!images.length">仅支持 jpg/png/webp/bmp，单张 ≤ {{ settings.max_image_size_mb || 10 }}MB</span>
              </div>
            </div>
          </div>

          <SectionHead title="缓存" desc="前缀缓存场景与理论命中率基线" />
          <div class="form-row">
            <label>缓存命中率场景 <MetricHelp :text="metricHelp.hitTheory" /></label>
            <div class="segmented" style="width:100%">
              <button type="button" :class="{ active: form.cache_scenario === 'cold' }" @click="setScenario('cold')" style="flex:1">冷缓存 0%</button>
              <button type="button" :class="{ active: form.cache_scenario === 'hot' }" @click="setScenario('hot')" style="flex:1">热缓存</button>
              <button type="button" :class="{ active: form.cache_scenario === 'target' }" @click="setScenario('target')" style="flex:1">指定</button>
            </div>
            <template v-if="form.cache_scenario === 'target'">
              <div class="flex" style="gap:10px;margin-top:4px">
                <input type="range" min="0" max="100" step="1" v-model.number="form.hit_rate" style="flex:1;accent-color:var(--primary)" aria-label="目标缓存命中率" />
                <div class="flex" style="gap:4px">
                  <input class="input" type="number" min="0" max="100" v-model.number="form.hit_rate" style="width:72px;height:32px" aria-label="目标缓存命中率百分比" />
                  <span class="small muted" style="align-self:center">%</span>
                </div>
              </div>
              <div class="dial-chips" role="group" aria-label="快捷命中率">
                <button type="button" v-for="v in [0,25,50,80,95]" :key="v" class="dial-chip" :class="{ active: Number(form.hit_rate) === v }" :aria-pressed="Number(form.hit_rate) === v" @click="applyHitPreset(v)">{{ v }}%</button>
              </div>
            </template>
            <span class="form-hint">共享前缀按 block 对齐 + 唯一后缀；实际理论值以响应 prompt_tokens 复核</span>
          </div>

          <details class="adv dial-advanced" :open="advancedOpen" @toggle="onAdvancedToggle">
            <summary>
              <span class="dial-adv-title">高级参数 · 缓存与并发</span>
              <span class="dial-adv-summary">{{ advancedSummary }}</span>
            </summary>
            <div class="adv-body">
              <div class="dial-adv-group">
                <div class="dial-adv-label">缓存对齐</div>
                <div class="form-grid">
                  <div class="form-row">
                    <label>块大小（block_size） <MetricHelp :text="'前缀缓存 block 对齐大小（默认 16），理论命中率 = floor(P/B)*B/T'" left /></label>
                    <div class="input-affix">
                      <input class="input" type="number" min="1" max="256" v-model.number="form.block_size" aria-label="缓存 block 大小" />
                      <span class="input-affix-unit">tokens</span>
                    </div>
                    <span class="form-hint">默认 {{ settings.default_block_size || 16 }}</span>
                  </div>
                  <div class="form-row">
                    <label>预热请求数 <MetricHelp :text="metricHelp.warmup" left /></label>
                    <div class="input-affix">
                      <input class="input" type="number" min="0" max="20" v-model.number="form.warmup_count" aria-label="预热请求数" />
                      <span class="input-affix-unit">次</span>
                    </div>
                    <span class="form-hint">冷缓存场景默认 0</span>
                  </div>
                </div>
              </div>
              <div class="dial-adv-group">
                <div class="dial-adv-label">并发与输出</div>
                <div class="form-grid">
                  <div class="form-row">
                    <label>单轮并发 <MetricHelp :text="metricHelp.concurrency" left /></label>
                    <input class="input" type="number" min="1" :max="settings.max_dial_concurrency || 50" v-model.number="form.concurrency" aria-label="单轮并发数" />
                    <span class="form-hint">1–{{ settings.max_dial_concurrency || 50 }}，默认 1</span>
                  </div>
                  <div class="form-row">
                    <label>输出控制</label>
                    <label class="switch">
                      <input type="checkbox" v-model="form.ignore_eos" /><span class="switch-track"></span>
                      忽略 EOS（按最大输出长度完整输出）
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </details>

          <div v-if="maxModelLen" class="ctx-meter" :class="'tone-' + contextTone">
            <div class="ctx-meter-head">
              <span class="ctx-meter-title">上下文占用</span>
              <span class="ctx-meter-val mono">{{ contextUsed }} / {{ maxModelLen }} tokens · {{ contextPctText }}%</span>
            </div>
            <div class="ctx-meter-track" role="progressbar" :aria-valuenow="Math.min(100, Math.round(contextPctRaw))" aria-valuemin="0" aria-valuemax="100" :aria-label="'上下文占用 ' + contextPctText + '%'">
              <div class="ctx-meter-fill" :style="{ width: contextBarWidth }"></div>
            </div>
            <div class="ctx-meter-foot">
              <span>输入 {{ form.input_tokens }} + 输出 {{ form.max_tokens }} = {{ contextUsed }}</span>
              <span v-if="contextExceeded" class="ctx-meter-bad">超出 {{ contextUsed - maxModelLen }} tokens</span>
              <span v-else>允许输入上限 {{ inputMaxAllowed }}</span>
            </div>
          </div>

          <Callout v-if="formError" tone="bad" title="无法开始拨测">{{ formError }}</Callout>
        </div>
      </div>

      <div class="dial-result">
        <template v-if="result">
          <div class="card card-pad">
            <SectionHead title="本轮结论" :desc="result.target_name + ' · ' + result.model_name + ' · ' + fmtLocal(result.created_at, true)">
              <template #actions>
                <StBadge :status="result.status" />
                <button class="btn btn-sm btn-primary" @click="openSaveStrategy">保存为策略</button>
              </template>
            </SectionHead>
            <Callout :tone="verdict.tone === 'ok' ? 'info' : verdict.tone">{{ verdict.text }}</Callout>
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

        <template v-else>
          <div class="card result-placeholder">
            <div class="ph-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h4l2.5-6 4 12 2.5-6H20"/></svg>
            </div>
            <h3>准备开始第一轮拨测</h3>
            <p>在上方配置目标与场景后点击「开始拨测」。建议先用「保守」预设测基线，再用「推荐」预设验证前缀缓存命中率与 TTFT 改善；拨测完成后可保存为拨测策略。</p>
            <ol class="dial-steps">
              <li><span class="dial-step-no">1</span><span><b>选择目标</b>确认模型名、最大上下文与 GPU 卡数快照</span></li>
              <li><span class="dial-step-no">2</span><span><b>设置场景</b>输入长度 512、block 16、预热 1 次，可对比理论/实际命中率</span></li>
              <li><span class="dial-step-no">3</span><span><b>保存策略</b>保存参数并在拨测计划中关联多个模型定时执行</span></li>
            </ol>
            <details class="adv dial-placeholder-note">
              <summary>指标口径说明</summary>
              <div class="adv-body">TTFT/TPOT 仅流式可测；非流式仅统计 E2E 与输出吞吐。实际命中率主口径为响应 usage.cached_tokens，Prometheus 指标仅作交叉参考。</div>
            </details>
            <div class="dial-summary">
              <div class="dial-summary-head"><span class="dial-summary-title">当前配置摘要</span><span>随表单实时更新</span></div>
              <div class="dial-summary-grid">
                <div class="kv"><span class="kv-k">目标</span><span class="kv-v" :title="selectedTarget ? selectedTarget.name : ''">{{ selectedTarget ? selectedTarget.name : '未选择' }}</span></div>
                <div class="kv"><span class="kv-k">输出模式</span><span class="kv-v">{{ form.stream ? '流式' : '非流式' }}</span></div>
                <div class="kv"><span class="kv-k">输入 / 输出</span><span class="kv-v mono">{{ form.input_tokens }} / {{ form.max_tokens }} tokens</span></div>
                <div class="kv"><span class="kv-k">缓存场景</span><span class="kv-v">{{ form.cache_scenario === 'cold' ? '冷缓存' : (form.cache_scenario === 'hot' ? '热缓存' : ('指定 ' + form.hit_rate + '%')) }}</span></div>
                <div class="kv"><span class="kv-k">并发 / 预热</span><span class="kv-v mono">{{ form.concurrency }} / {{ form.warmup_count }}</span></div>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>

    <div ref="strategyLibrary" class="card card-pad mt16 dial-strategy-library">
      <SectionHead title="拨测策略库" desc="策略只保存拨测参数，不绑定具体模型；在「拨测计划」中选择策略并关联多个模型，即可统一按固定间隔与生效时段调度">
        <template #actions>
          <button class="btn btn-sm" @click="loadStrategies">刷新</button>
        </template>
      </SectionHead>

      <FilterBar class="filter-embed">
        <input class="input filter-grow" v-model="strategyKeyword" placeholder="搜索策略名称、说明或参数摘要" aria-label="搜索拨测策略" />
        <button class="btn btn-sm btn-ghost" @click="clearStrategyKeyword" :disabled="!strategyKeyword">清空</button>
        <span class="small muted">共 {{ filteredStrategies.length }} / {{ strategies.length }} 个策略</span>
      </FilterBar>

      <EmptyState v-if="!strategies.length" title="还没有拨测策略" desc="完成参数配置后点击上方「保存为策略」，策略即可在「拨测计划」中关联多个模型复用。" />
      <EmptyState v-else-if="!filteredStrategies.length" title="没有匹配的策略" desc="可调整搜索关键词后重试。">
        <button class="btn" @click="clearStrategyKeyword">清空搜索</button>
      </EmptyState>
      <div v-else class="table-wrap">
        <table class="table dense">
          <thead>
            <tr><th>策略名称</th><th>参数摘要</th><th class="num">更新时间</th><th></th></tr>
          </thead>
          <tbody>
            <tr v-for="s in filteredStrategies" :key="s.id" :class="{ selected: s.id === appliedStrategyId }">
              <td>
                <div class="cell-strong">{{ s.name }}</div>
                <div class="small muted" v-if="s.description">{{ s.description }}</div>
              </td>
              <td class="small">{{ strategySummary(s) }}</td>
              <td class="num nowrap small mono">{{ fmtLocal(s.updated_at) }}</td>
              <td>
                <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:wrap">
                  <button class="btn btn-sm btn-ghost" @click="applyStrategy(s)">套用</button>
                  <button class="btn btn-sm btn-ghost" @click="openEditStrategy(s)">编辑</button>
                  <button class="btn btn-sm btn-ghost" @click="askDeleteStrategy(s)">删除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <Modal v-if="strategyModal.open" :title="strategyModal.id ? '编辑拨测策略' : '保存为拨测策略'"
      :subtitle="strategyModal.id ? '更新策略名称与说明，参数保持不变' : '保存当前拨测参数；策略不绑定具体模型'" @close="closeStrategyModal">
      <div class="flex-col" style="gap:14px">
        <div class="form-row">
          <label>策略名称 <span style="color:var(--danger)">*</span></label>
          <input class="input" v-model="strategyModal.name" maxlength="80" placeholder="例如：512 输入 · 冷缓存 · 并发 1" @keyup.enter="submitStrategy" />
        </div>
        <div class="form-row">
          <label>说明（可选）</label>
          <input class="input" v-model="strategyModal.description" maxlength="500" placeholder="用途、场景备注等" />
        </div>
        <Callout v-if="!strategyModal.id" tone="info" title="将保存当前配置">{{ strategyModalPreview }}</Callout>
        <Callout v-if="strategyError" tone="bad" title="无法保存策略">{{ strategyError }}</Callout>
      </div>
      <template #footer>
        <button class="btn" @click="closeStrategyModal" :disabled="strategyModal.saving">取消</button>
        <button class="btn btn-primary" @click="submitStrategy" :disabled="strategyModal.saving">
          <span v-if="strategyModal.saving" class="spinner"></span>{{ strategyModal.id ? '保存修改' : '保存策略' }}
        </button>
      </template>
    </Modal>

    <ConfirmDialog v-if="delStrategy.open" title="删除拨测策略" danger :loading="delStrategy.loading" confirm-text="确认删除"
      :message="delStrategy.strategy ? ('确定删除策略「' + delStrategy.strategy.name + '」吗？若仍有拨测计划引用该策略，删除会被阻止。') : ''"
      @cancel="delStrategy.open = false" @confirm="confirmDeleteStrategy" />
  </div>`,
};
