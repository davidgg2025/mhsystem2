<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { NButton } from 'naive-ui';
import { api } from '../api';
import { ChartBox, EmptyState, LoadingBlock } from '../components.js';
import VersionCompareTable from '../components/VersionCompareTable.vue';
import { chartTheme } from '../components/chart';
import { Kpi, PageHead, SectionHead, Callout } from '../ui.js';
import { fmtMs, fmtNum, fmtTime, errorText } from '../utils';
import { useSeq } from '../composables';

const props = defineProps<{ query?: Record<string, any> }>();

const RANGES = [
  { key: '24h', label: '24 小时' },
  { key: '7d', label: '7 天' },
  { key: 'all', label: '全部' },
];
const initialRange = String((props.query && props.query.range) || '');
const range = ref(RANGES.some((r) => r.key === initialRange) ? initialRange : '24h');
const rangeLabel = computed(() => (RANGES.find((r) => r.key === range.value) || RANGES[0]).label);

const loading = ref(true);
const error = ref('');
const trendItems = ref<any[]>([]);
const versionCompare = ref<any>(null);
const versionLoading = ref(true);
const versionError = ref('');
const trendSeq = useSeq();

function hasNum(v: unknown): boolean {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}
function nums(items: any[], field: string): number[] {
  return items.filter((x: any) => hasNum(x && x[field])).map((x: any) => Number(x[field]));
}
function avgOf(list: number[]): number | null {
  if (!list.length) return null;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

async function loadTrend() {
  const seq = trendSeq.next();
  loading.value = true;
  error.value = '';
  try {
    const res: any = await api.get('/api/dials/trend?range=' + range.value + '&limit=2000');
    if (!trendSeq.isCurrent(seq)) return;
    trendItems.value = (res && res.items) || [];
  } catch (e) {
    if (!trendSeq.isCurrent(seq)) return;
    trendItems.value = [];
    error.value = errorText(e);
  } finally {
    if (trendSeq.isCurrent(seq)) loading.value = false;
  }
}

// 模型版本对比独立加载：失败只局部降级，不阻塞趋势与目标表
async function loadVersions() {
  versionLoading.value = true;
  versionError.value = '';
  try {
    const res: any = await api.get('/api/reports/model-versions?days=30');
    versionCompare.value = res || null;
  } catch (e) {
    versionCompare.value = null;
    versionError.value = errorText(e);
  } finally {
    versionLoading.value = false;
  }
}

const sortedItems = computed(() => trendItems.value
  .slice()
  .sort((a: any, b: any) => String((a && a.created_at) || '').localeCompare(String((b && b.created_at) || ''))));

const kpiList = computed<any[]>(() => {
  const items = sortedItems.value;
  const rates = nums(items, 'success_rate');
  const rateAvg = avgOf(rates);
  const ttfts = nums(items, 'ttft_p95_ms');
  const ttftAvg = avgOf(ttfts);
  const ttftWorst = ttfts.length ? Math.max.apply(null, ttfts) : null;
  const hits = nums(items, 'actual_hit_rate');
  const hitAvg = avgOf(hits);
  return [
    {
      label: '样本轮次',
      value: items.length ? items.length : null,
      unit: '轮',
      tone: '',
      tip: '当前时间范围内的拨测轮次数量；下方趋势与目标对比基于同一批样本（最多 2000 条）。',
      sub: rangeLabel.value + (items.length ? ' · 最多 2000 条' : ' · 暂无拨测样本'),
    },
    {
      label: '平均成功率',
      value: rateAvg === null ? null : fmtNum(rateAvg, 1),
      unit: '%',
      tone: rateAvg === null ? '' : (rateAvg >= 99 ? 'ok' : (rateAvg >= 95 ? 'warn' : 'bad')),
      tip: '各轮成功率的算术平均；无成功率样本时显示「—」，不按 0 处理。',
      sub: rateAvg === null ? '暂无成功率样本' : ('有值 ' + rates.length + ' 轮' + (rates.length < items.length ? '（其余缺失）' : '')),
    },
    {
      label: 'TTFT P95',
      value: ttftAvg === null ? null : fmtMs(ttftAvg),
      unit: '',
      tone: '',
      tip: '各轮 TTFT P95 的算术平均（仅流式且有值样本）；不对整体请求重算分位数。',
      sub: ttftAvg === null ? '暂无流式 TTFT 样本' : ('有值 ' + ttfts.length + ' 轮 · 最差 ' + fmtMs(ttftWorst)),
    },
    {
      label: '平均实际命中率',
      value: hitAvg === null ? null : fmtNum(hitAvg, 1),
      unit: '%',
      tone: '',
      tip: '各轮实际命中率的算术平均；目标未返回缓存命中数据时显示「—」，不按 0 处理。',
      sub: hitAvg === null ? '暂无命中率样本' : ('有值 ' + hits.length + ' 轮'),
    },
  ];
});

const trendOption = computed<any>(() => {
  const ct = chartTheme();
  const items = sortedItems.value;
  if (!items.length) return null;
  const ratePoints = items
    .filter((x: any) => hasNum(x.success_rate))
    .map((x: any) => [x.created_at, Number(x.success_rate)]);
  const ttftPoints = items
    .filter((x: any) => hasNum(x.ttft_p95_ms))
    .map((x: any) => [x.created_at, Number(x.ttft_p95_ms)]);
  if (!ratePoints.length && !ttftPoints.length) return null;
  const series: any[] = [];
  if (ratePoints.length) {
    series.push({
      name: '成功率',
      type: 'line',
      smooth: true,
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 5,
      lineStyle: { width: 2 },
      color: ct.c1,
      yAxisIndex: 0,
      data: ratePoints,
      tooltip: { valueFormatter: (v: any) => Number(v).toFixed(1) + '%' },
    });
  }
  if (ttftPoints.length) {
    series.push({
      name: 'TTFT P95',
      type: 'line',
      smooth: true,
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 5,
      lineStyle: { width: 2 },
      color: ct.c2,
      yAxisIndex: 1,
      data: ttftPoints,
      tooltip: { valueFormatter: (v: any) => fmtMs(v) },
    });
  }
  return {
    color: [ct.c1, ct.c2],
    tooltip: { trigger: 'axis' },
    legend: {
      top: 0,
      left: 0,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: ct.text, fontSize: 12 },
    },
    grid: { left: 12, right: 20, top: 38, bottom: 24, containLabel: true },
    xAxis: {
      type: 'time',
      axisLine: { lineStyle: { color: ct.axis } },
      axisLabel: { color: ct.muted, fontSize: 11, hideOverlap: true },
      splitLine: { show: false },
    },
    yAxis: [
      {
        type: 'value',
        name: '成功率 (%)',
        min: 0,
        max: 100,
        nameTextStyle: { color: ct.muted, fontSize: 11 },
        axisLabel: { color: ct.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: ct.grid } },
      },
      {
        type: 'value',
        name: 'TTFT P95 (ms)',
        nameTextStyle: { color: ct.muted, fontSize: 11 },
        axisLabel: { color: ct.muted, fontSize: 11 },
        splitLine: { show: false },
      },
    ],
    series,
  };
});

const targetRows = computed(() => {
  const groups: Record<string, any> = {};
  sortedItems.value.forEach((it: any) => {
    const tid = String((it && it.target_id) || '');
    if (!tid) return;
    if (!groups[tid]) {
      groups[tid] = {
        id: tid,
        name: (it && it.target_name) || tid,
        model: (it && it.model_name) || '',
        rounds: 0,
        rates: [] as number[],
        ttfts: [] as number[],
        hits: [] as number[],
        lastAt: '',
      };
    }
    const g = groups[tid];
    g.rounds += 1;
    if (it.target_name) g.name = it.target_name;
    if (it.model_name) g.model = it.model_name;
    if (hasNum(it.success_rate)) g.rates.push(Number(it.success_rate));
    if (hasNum(it.ttft_p95_ms)) g.ttfts.push(Number(it.ttft_p95_ms));
    if (hasNum(it.actual_hit_rate)) g.hits.push(Number(it.actual_hit_rate));
    const ts = String((it && it.created_at) || '');
    if (ts && ts > g.lastAt) g.lastAt = ts;
  });
  return Object.keys(groups)
    .map((key) => {
      const g = groups[key];
      return {
        id: g.id,
        name: g.name,
        model: g.model,
        rounds: g.rounds,
        successRate: avgOf(g.rates),
        ttftMax: g.ttfts.length ? Math.max.apply(null, g.ttfts) : null,
        hitAvg: avgOf(g.hits),
        lastAt: g.lastAt,
      };
    })
    .sort((a, b) => {
      const ar = a.successRate === null ? -1 : a.successRate;
      const br = b.successRate === null ? -1 : b.successRate;
      if (br !== ar) return br - ar;
      return b.rounds - a.rounds;
    });
});

onMounted(() => {
  loadTrend();
  loadVersions();
});
watch(range, () => loadTrend());
</script>

<template>
  <div class="fade-in">
    <PageHead title="数据分析" desc="基于拨测趋势与模型版本对比的只读分析；按目标与模型版本观察成功率、延迟与缓存命中变化" />

    <div class="filter-bar mb16">
      <span class="filter-label">分析范围</span>
      <div class="segmented" role="group" aria-label="拨测分析时间范围">
        <button v-for="r in RANGES" :key="r.key" type="button" :class="{ active: range === r.key }" :aria-pressed="range === r.key" @click="range = r.key">{{ r.label }}</button>
      </div>
      <span class="small muted">当前范围：{{ rangeLabel }} · 指标取自拨测趋势样本，缺失显示「—」</span>
    </div>

    <div v-if="loading" class="card card-pad mb16"><LoadingBlock :rows="5" /></div>
    <Callout v-else-if="error" tone="bad" title="拨测趋势数据加载失败" class="mb16">
      <div>原因：{{ error }}</div>
      <div class="mt8"><n-button size="small" @click="loadTrend">重试</n-button></div>
    </Callout>

    <template v-else>
      <div class="kpi-grid mb16">
        <Kpi v-for="k in kpiList" :key="k.label" v-bind="k" />
      </div>

      <div class="card card-pad mb16">
        <SectionHead title="成功率与 TTFT 趋势"
          :desc="'按时间展示成功率（左轴 %）与 TTFT P95（右轴 ms）；样本 ' + sortedItems.length + ' 轮 · 范围 ' + rangeLabel" />
        <ChartBox v-if="trendOption" :option="trendOption" height="280px" />
        <EmptyState v-else title="暂无可绘制的趋势数据" desc="所选范围内还没有带成功率或 TTFT 的拨测样本。" />
      </div>

      <div class="card card-pad mb16">
        <SectionHead title="按目标表现对比"
          desc="按当前范围聚合，按平均成功率从高到低排序；TTFT P95 取各轮最大值（最差轮）；缺失指标显示「—」，不按 0 处理" />
        <EmptyState v-if="!targetRows.length" title="暂无目标表现数据" desc="所选范围内还没有拨测样本，或样本缺少目标信息。" />
        <div v-else class="table-wrap">
          <table class="table dense">
            <thead>
              <tr><th>目标 / 模型</th><th class="num">轮次</th><th class="num">平均成功率</th><th class="num">TTFT P95（最差）</th><th class="num">平均实际命中率</th><th class="num">最近拨测</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in targetRows" :key="row.id">
                <td>
                  <div class="cell-strong truncate" :title="row.name">{{ row.name }}</div>
                  <div class="small muted mono truncate" :title="row.model">{{ row.model || '—' }}</div>
                </td>
                <td class="num mono">{{ row.rounds }}</td>
                <td class="num mono">{{ row.successRate === null ? '—' : fmtNum(row.successRate, 1) + '%' }}</td>
                <td class="num mono">{{ row.ttftMax === null ? '—' : fmtMs(row.ttftMax) }}</td>
                <td class="num mono">{{ row.hitAvg === null ? '—' : fmtNum(row.hitAvg, 1) + '%' }}</td>
                <td class="num nowrap small">{{ row.lastAt ? fmtTime(row.lastAt) : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <div v-if="versionLoading" class="card card-pad"><LoadingBlock :rows="3" /></div>
    <Callout v-else-if="versionError" tone="warn" title="模型版本对比加载失败">
      <div>原因：{{ versionError }}</div>
      <div class="mt8"><n-button size="small" @click="loadVersions">重试</n-button></div>
    </Callout>
    <VersionCompareTable v-else :data="versionCompare" />
  </div>
</template>
