const { ref, reactive, computed, onMounted, watch } = window.Vue;
import { api } from '../api.js';
import { toast } from '../store.js';
import { ConfirmDialog, ChartBox, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { DialResultPanel } from '../components-result.js';
import { StBadge, Kpi, PageHead, SectionHead, FilterBar, Callout, Drawer } from '../ui.js';
import {
  fmtMs, fmtNum, fmtPct, fmtTime, slotBadgeClass, scenarioLabel, errorText, metricHelp, triggerLabel,
} from '../utils.js';

const RANGES = [
  { key: '1h', label: '1 小时' },
  { key: '24h', label: '24 小时' },
  { key: '7d', label: '7 天' },
  { key: 'all', label: '全部' },
];

// 趋势可叠加序列：ms 与 % 分属两条纵轴，避免口径混用
const METRICS = [
  { key: 'ttft', label: 'TTFT P95', field: 'ttft_p95_ms', axis: 'ms', color: '#2563eb', help: metricHelp.ttft },
  { key: 'tpot', label: 'TPOT P95', field: 'tpot_p95_ms', axis: 'ms', color: '#7c3aed', help: metricHelp.tpot },
  { key: 'e2e', label: 'E2E P95', field: 'e2e_p95_ms', axis: 'ms', color: '#0ea5e9', help: metricHelp.e2e },
  { key: 'success', label: '成功率', field: 'success_rate', axis: '%', color: '#15803d', help: metricHelp.successRate },
  { key: 'theory', label: '理论命中率', field: 'theoretical_hit_rate', axis: '%', color: '#b45309', help: metricHelp.hitTheory },
  { key: 'actual', label: '实际命中率', field: 'actual_hit_rate', axis: '%', color: '#0d9488', help: metricHelp.hitActual },
];
const METRIC_MAP = METRICS.reduce((acc, m) => { acc[m.key] = m; return acc; }, {});

function nums(items, field) {
  return items
    .filter((x) => typeof x[field] === 'number' && isFinite(x[field]))
    .map((x) => x[field]);
}
function avgOf(list) {
  if (!list.length) return null;
  return list.reduce((a, b) => a + b, 0) / list.length;
}
function medianOf(list) {
  if (!list.length) return null;
  const sorted = list.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// 数值单元格：缺失值统一显示「—」并标注「未提供」，数字使用 tabular-nums
const MetricCell = {
  props: {
    value: { type: [Number, String], default: null },
    kind: { type: String, default: 'ms' },
    digits: { type: Number, default: 1 },
    why: { type: String, default: '目标未提供该指标' },
  },
  computed: {
    missing() {
      return this.value === null || this.value === undefined || this.value === '' || isNaN(Number(this.value));
    },
    text() {
      if (this.missing) return '—';
      if (this.kind === 'ms') return fmtMs(this.value);
      if (this.kind === 'pct') return fmtPct(this.value, this.digits);
      if (this.kind === 'num') return fmtNum(this.value, this.digits);
      return String(this.value);
    },
  },
  template: `<span class="nowrap" :title="missing ? why : ''">{{ text }}<span v-if="missing" class="muted" style="font-size:11px"> 未提供</span></span>`,
};

export const HistoryView = {
  components: {
    ConfirmDialog, ChartBox, EmptyState, LoadingBlock, MetricHelp, DialResultPanel,
    StBadge, Kpi, PageHead, SectionHead, FilterBar, Callout, Drawer, MetricCell,
  },
  props: { query: { type: Object, default: () => ({}) } },
  setup(props) {
    const targets = ref([]);
    const dials = ref([]);
    const total = ref(0);
    const page = ref(0);
    const pageSize = 50;
    const loading = ref(true);
    const trendLoading = ref(true);
    const error = ref('');
    const trendError = ref('');
    const trendItems = ref([]);
    const trendRange = ref('24h');
    const selectedMetrics = ref(['ttft']);
    const keyword = ref('');
    const showDetail = ref(true);
    const filters = reactive({ target_id: '', time_slot: '', status: '' });
    const detail = reactive({ open: false, loading: false, error: '', id: '', record: null });
    const delState = reactive({ open: false, record: null, loading: false });
    // 地址栏同步开关：挂载时先按深链回填筛选，回填过程不写地址栏、也不触发额外请求
    let hashReady = false;

    async function loadTargets() {
      try {
        const res = await api.get('/api/targets');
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
      loading.value = true;
      error.value = '';
      try {
        const res = await api.get('/api/dials?' + dialQuery());
        dials.value = res.items || [];
        total.value = res.total || 0;
      } catch (e) {
        error.value = errorText(e);
      } finally {
        loading.value = false;
      }
    }

    async function loadTrend() {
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
        const res = await api.get('/api/dials/trend?' + params.toString());
        trendItems.value = res.items || [];
      } catch (e) {
        trendItems.value = [];
        trendError.value = errorText(e);
      } finally {
        trendLoading.value = false;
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
      const hash = `#/history${qs.toString() ? '?' + qs.toString() : ''}`;
      if ((window.location.hash || '').split('?')[0] !== '#/history') return;
      if (window.location.hash !== hash) {
        window.history.replaceState(null, '', hash);
      }
    }

    function applyFilters() {
      page.value = 0;
      refreshAll();
      syncHash();
    }

    // 下拉只保留 v-model，由 watch 触发查询：同一控件上挂 @change 会在 v-model 写回前执行，请求会漏掉刚选的值
    watch(
      () => [filters.target_id, filters.time_slot, filters.status],
      () => {
        if (!hashReady) return;
        applyFilters();
      }
    );

    // 关键词逐字输入，300ms 防抖后由服务端检索（覆盖全部历史，不再只筛当前页）
    let keywordTimer = null;
    watch(keyword, () => {
      if (!hashReady) return;
      if (keywordTimer) clearTimeout(keywordTimer);
      keywordTimer = setTimeout(() => applyFilters(), 300);
    });

    function resetFilters() {
      filters.target_id = '';
      filters.time_slot = '';
      filters.status = '';
      keyword.value = '';
      applyFilters();
    }

    function nextPage() {
      if ((page.value + 1) * pageSize < total.value) { page.value++; loadDials(); syncHash(); }
    }
    function prevPage() {
      if (page.value > 0) { page.value--; loadDials(); syncHash(); }
    }

    function toggleMetric(key) {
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

    async function openDetail(id) {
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

    function askDelete(record) {
      delState.open = true;
      delState.record = record;
    }

    // 抽屉层级高于确认框：从抽屉内发起删除时先收起抽屉，避免确认框被遮挡
    function askDeleteFromDrawer(record) {
      closeDetail();
      askDelete(record);
    }

    async function confirmDelete() {
      if (!delState.record) return;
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

    const selectedTarget = computed(() => targets.value.find((t) => t.id === filters.target_id) || null);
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
      const abnormal = items.filter((x) => x.status === 'failed' || x.status === 'interrupted').length;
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
              : '理论均值 ' + fmtNum(theoryAvg, 1) + '% · 偏差 ' + (dev > 0 ? '+' : '') + fmtNum(dev, 1) + ' pp'),
          tone: '',
          tip: metricHelp.hitActual,
        },
      ];
    });

    const trendOption = computed(() => {
      const items = trendItems.value;
      if (!items.length) return null;
      const keys = selectedMetrics.value;
      const hasMs = keys.some((k) => METRIC_MAP[k].axis === 'ms');
      const hasPct = keys.some((k) => METRIC_MAP[k].axis === '%');
      const series = [];
      keys.forEach((key) => {
        const m = METRIC_MAP[key];
        const data = items
          .filter((x) => x[m.field] !== null && x[m.field] !== undefined)
          .map((x) => [x.created_at, x[m.field]]);
        if (!data.length) return;
        const s = {
          name: m.label,
          type: 'line',
          smooth: true,
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { width: 2.2 },
          color: m.color,
          yAxisIndex: m.axis === '%' ? (hasMs ? 1 : 0) : 0,
          data,
          tooltip: {
            valueFormatter: (v) => (m.axis === '%' ? Number(v).toFixed(1) + '%' : fmtMs(v)),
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
            lineStyle: { type: 'dashed', color: '#f59e0b', width: 1.2 },
            label: { formatter: 'SLO ' + threshold + ' ms', color: '#b45309', fontSize: 11, position: 'insideEndTop' },
            data: [{ yAxis: threshold }],
          };
        }
      }

      const yAxis = [];
      if (hasMs) {
        yAxis.push({
          type: 'value',
          name: 'ms',
          nameTextStyle: { color: '#94a3b8', fontSize: 11 },
          axisLabel: { color: '#94a3b8', fontSize: 11 },
          splitLine: { lineStyle: { color: '#eef2f7' } },
        });
      }
      if (hasPct) {
        yAxis.push({
          type: 'value',
          name: '%',
          nameTextStyle: { color: '#94a3b8', fontSize: 11 },
          axisLabel: { color: '#94a3b8', fontSize: 11 },
          splitLine: { show: !hasMs, lineStyle: { color: '#eef2f7' } },
          min: 0,
          max: 100,
        });
      }

      return {
        tooltip: { trigger: 'axis' },
        legend: { top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: '#64748b', fontSize: 12 } },
        grid: { left: 12, right: 20, top: 38, bottom: 48, containLabel: true },
        dataZoom: [
          { type: 'inside', throttle: 80 },
          {
            type: 'slider',
            height: 20,
            bottom: 8,
            brushSelect: false,
            borderColor: 'transparent',
            fillerColor: 'rgba(37, 99, 235, .12)',
            handleStyle: { color: '#2563eb' },
            textStyle: { color: '#94a3b8', fontSize: 10 },
          },
        ],
        xAxis: {
          type: 'time',
          axisLine: { lineStyle: { color: '#e2e8f0' } },
          axisLabel: { color: '#94a3b8', fontSize: 11, hideOverlap: true },
          splitLine: { show: false },
        },
        yAxis,
        series,
      };
    });

    watch(() => trendRange.value, () => loadTrend());

    const goDial = () => { window.location.hash = '#/dial'; };
    const goDialAlerts = () => { window.location.hash = '#/dial-alerts'; };
    const goDialSettings = () => { window.location.hash = '#/dial-settings'; };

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
      if (q.open) openDetail(String(q.open));
    });

    return {
      targets, dials, visibleDials, total, page, pageSize, loading, trendLoading, error, trendError,
      trendItems, trendRange, selectedMetrics, keyword, showDetail, filters, detail, delState,
      RANGES, METRICS, METRIC_MAP, selectedTarget, selectedMetricHelp, totalPages, rangeLabel, targetLabel,
      kpiList, trendOption, goDial, goDialAlerts, goDialSettings,
      loadDials, loadTrend, refreshAll, exportDials, applyFilters, resetFilters, nextPage, prevPage, toggleMetric,
      openDetail, closeDetail, askDelete, askDeleteFromDrawer, confirmDelete,
      fmtMs, fmtNum, fmtPct, fmtTime, slotBadgeClass, scenarioLabel, triggerLabel, metricHelp,
    };
  },
  template: `
  <div class="fade-in">
    <PageHead title="拨测总览" desc="拨测 KPI 总览、指标趋势与历史记录查询（仅拨测数据）；按目标、时间标签与状态检索，先看结论再明细。">
      <template #actions>
        <button class="btn" @click="refreshAll">刷新</button>
        <button class="btn" @click="exportDials">导出 CSV</button>
        <button class="btn" @click="goDialAlerts">拨测告警</button>
        <button class="btn" @click="goDialSettings">拨测设置</button>
        <button class="btn btn-primary" @click="goDial">发起拨测</button>
      </template>
    </PageHead>

    <div class="kpi-grid mb8">
      <Kpi v-for="k in kpiList" :key="k.label" v-bind="k" />
    </div>
    <div class="small muted mb16">口径：以上指标基于当前筛选与时间范围内的拨测轮次计算；「—」表示目标未提供该指标，不等于 0。</div>

    <FilterBar>
      <span class="filter-label">目标</span>
      <select class="select" style="width:200px" v-model="filters.target_id" aria-label="按模型目标筛选历史">
        <option value="">全部目标</option>
        <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name }}</option>
      </select>
      <span class="filter-label">时段</span>
      <select class="select" style="width:130px" v-model="filters.time_slot" aria-label="按时间标签筛选历史">
        <option value="">全部时段</option>
        <option value="工作时段">工作时段</option>
        <option value="非工作时段">非工作时段</option>
        <option value="节假日">节假日</option>
        <option value="特殊工作日">特殊工作日</option>
      </select>
      <span class="filter-label">状态</span>
      <select class="select" style="width:120px" v-model="filters.status" aria-label="按拨测状态筛选历史">
        <option value="">全部状态</option>
        <option value="success">成功</option>
        <option value="partial">部分成功</option>
        <option value="failed">失败</option>
        <option value="interrupted">已中断</option>
      </select>
      <input class="input filter-grow" v-model="keyword" placeholder="检索目标 / 模型" />
      <button class="btn" @click="applyFilters">查询</button>
      <button class="btn btn-ghost" @click="resetFilters">重置</button>
    </FilterBar>

    <div class="card card-pad mb16">
      <SectionHead title="指标趋势" :desc="(selectedTarget ? ('目标：' + selectedTarget.name + '；单序列时显示 SLO 阈值参考线') : '全部目标；选择单个目标后单序列可显示 SLO 阈值参考线') + ' · 样本 ' + trendItems.length + ' 轮'">
        <template #title>
          <span>指标趋势</span>
          <MetricHelp :text="selectedMetricHelp" />
        </template>
        <template #actions>
          <div class="segmented" role="group" aria-label="叠加序列">
            <button v-for="m in METRICS" :key="m.key" type="button" :class="{ active: selectedMetrics.includes(m.key) }" @click="toggleMetric(m.key)">{{ m.label }}</button>
          </div>
          <div class="segmented" role="group" aria-label="时间范围">
            <button v-for="r in RANGES" :key="r.key" type="button" :class="{ active: trendRange === r.key }" @click="trendRange = r.key">{{ r.label }}</button>
          </div>
        </template>
      </SectionHead>

      <div v-if="trendLoading"><LoadingBlock :rows="3" /></div>
      <Callout v-else-if="trendError" tone="bad" title="趋势数据加载失败">
        <div>{{ trendError }}</div>
        <div class="mt8">建议：确认本机服务仍在运行后重试；若持续失败请缩短时间范围或减少筛选条件。</div>
        <button class="btn btn-sm mt8" @click="loadTrend">重试</button>
      </Callout>
      <template v-else-if="trendOption">
        <ChartBox :option="trendOption" height="280px" />
        <div class="small muted mt8">可多选序列叠加（ms 与 % 分属左右纵轴）；拖动底部滑块或在图上滚轮可缩放区间。</div>
      </template>
      <EmptyState v-else title="暂无可绘制的趋势数据" desc="所选范围或筛选条件下尚无对应指标的非空记录。">
        <button class="btn" @click="resetFilters">重置筛选</button>
      </EmptyState>
    </div>

    <div class="card card-pad">
      <SectionHead title="拨测记录明细" :desc="'共 ' + total + ' 条 · 第 ' + (page + 1) + ' / ' + totalPages + ' 页 · 点击任意行查看完整指标、逐请求明细与服务端快照'">
        <template #actions>
          <span class="badge badge-muted" v-if="filters.time_slot">时间标签：{{ filters.time_slot }}</span>
          <button class="btn btn-sm" @click="showDetail = !showDetail">{{ showDetail ? '收起明细' : '展开明细' }}</button>
        </template>
      </SectionHead>

      <div v-show="showDetail">
        <Callout v-if="error" tone="bad" title="拨测记录加载失败" class="mb12">
          <div>{{ error }}</div>
          <div class="mt8">建议：确认本机服务仍在运行后重试；若为筛选条件问题可先重置筛选。</div>
          <button class="btn btn-sm mt8" @click="loadDials">重试</button>
        </Callout>
        <div v-if="loading"><LoadingBlock :rows="4" /></div>
        <EmptyState v-else-if="!dials.length" title="暂无拨测记录" desc="到「拨测策略」页选择目标发起一轮拨测，结果会自动出现在这里。">
          <button class="btn btn-primary" @click="goDial">去拨测</button>
        </EmptyState>
        <EmptyState v-else-if="!visibleDials.length" title="没有匹配的拨测记录" desc="可清除关键词、放宽状态或时段筛选，再继续查找。">
          <button class="btn" @click="keyword = ''">清除关键词</button>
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
                <tr v-for="d in visibleDials" :key="d.id" class="table-click" @click="openDetail(d.id)">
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
                      <button class="btn btn-sm btn-ghost" @click="openDetail(d.id)">详情</button>
                      <button class="btn btn-sm btn-ghost" style="color:var(--danger)" @click="askDelete(d)">删除</button>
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
              <button class="btn btn-sm" @click="prevPage" :disabled="page === 0">上一页</button>
              <span class="small muted" style="padding:0 8px">{{ page + 1 }} / {{ totalPages }}</span>
              <button class="btn btn-sm" @click="nextPage" :disabled="(page + 1) * pageSize >= total">下一页</button>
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
        <button class="btn btn-sm mt8" @click="openDetail(detail.id)">重试</button>
      </Callout>
      <DialResultPanel v-else-if="detail.record" :record="detail.record" />
      <EmptyState v-else title="未找到该记录" desc="记录可能已被删除，可返回列表刷新后重试。" />
      <template #footer>
        <button class="btn btn-danger" v-if="detail.record" @click="askDeleteFromDrawer(detail.record)">删除该记录</button>
        <button class="btn btn-primary" @click="closeDetail">关闭</button>
      </template>
    </Drawer>

    <ConfirmDialog v-if="delState.open" title="删除拨测记录" danger :loading="delState.loading" confirm-text="确认删除"
      :message="'确定删除这条拨测记录吗？删除后无法恢复。'"
      @cancel="delState.open = false" @confirm="confirmDelete" />
  </div>`,
};
