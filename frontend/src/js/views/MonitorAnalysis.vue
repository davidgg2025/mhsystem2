<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { NButton } from 'naive-ui';
import { api } from '../api';
import { ChartBox, EmptyState, LoadingBlock } from '../components.js';
import { chartTheme } from '../components/chart';
import { Kpi, PageHead, SectionHead, StBadge, Callout } from '../ui.js';
import { fmtMs, fmtNum, fmtPct, fmtTime, errorText } from '../utils';
import { useSeq } from '../composables';

defineProps<{ query?: Record<string, any> }>();

const DIMENSIONS = [
  { key: 'availability', label: '可用性' },
  { key: 'latency', label: '延迟' },
  { key: 'pressure', label: '服务端压力' },
  { key: 'errors', label: '错误' },
  { key: 'stability', label: '吞吐稳定性' },
];

const STATUS_BADGE: Record<string, { status: string; label: string }> = {
  healthy: { status: 'ok', label: '健康' },
  degraded: { status: 'warn', label: '亚健康' },
  abnormal: { status: 'error', label: '异常' },
  offline: { status: 'error', label: '离线' },
  learning: { status: 'unknown', label: '学习中' },
};

function statusBadge(item: any): { status: string; label: string } {
  const status = String((item && item.status) || '');
  const hit = STATUS_BADGE[status];
  if (hit) return { status: hit.status, label: (item && item.status_label) || hit.label };
  return { status: 'unknown', label: (item && item.status_label) || status || '未监测' };
}

function hasNum(v: unknown): boolean {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

const loading = ref(true);
const error = ref('');
const overview = ref<any[]>([]);
const events = ref<any[]>([]);
const eventsTotal = ref(0);
const eventsLoading = ref(true);
const eventsError = ref('');
const overviewSeq = useSeq();
const eventsSeq = useSeq();

async function loadOverview() {
  const seq = overviewSeq.next();
  loading.value = true;
  error.value = '';
  try {
    const res: any = await api.get('/api/monitor/overview');
    if (!overviewSeq.isCurrent(seq)) return;
    overview.value = (res && res.items) || [];
  } catch (e) {
    if (!overviewSeq.isCurrent(seq)) return;
    error.value = errorText(e);
  } finally {
    if (overviewSeq.isCurrent(seq)) loading.value = false;
  }
}

async function loadEvents() {
  const seq = eventsSeq.next();
  eventsLoading.value = true;
  eventsError.value = '';
  try {
    const res: any = await api.get('/api/monitor/events?limit=200');
    if (!eventsSeq.isCurrent(seq)) return;
    events.value = (res && res.items) || [];
    eventsTotal.value = Number((res && res.total) || 0) || events.value.length;
  } catch (e) {
    if (!eventsSeq.isCurrent(seq)) return;
    events.value = [];
    eventsTotal.value = 0;
    eventsError.value = errorText(e);
  } finally {
    if (eventsSeq.isCurrent(seq)) eventsLoading.value = false;
  }
}

const cards = computed<any[]>(() => overview.value.map((item: any) => {
  const detail = (item && item.score_detail) || {};
  const latest = (item && item.latest_sample) || null;
  const metrics = (latest && latest.metrics) || {};
  const derived = (latest && latest.derived) || {};
  const dims = detail.dimensions || [];
  const dimMap: Record<string, any> = {};
  dims.forEach((d: any) => { if (d && d.key) dimMap[d.key] = d; });
  const rawScore = item && item.score !== null && item.score !== undefined ? item.score : detail.score;
  const hasScore = hasNum(rawScore);
  const server = derived.server || {};
  const hist = server.histograms || {};
  const ttftHist = hist.time_to_first_token_seconds || {};
  const ttftP95 = hasNum(metrics.ttft_p95_s) ? Number(metrics.ttft_p95_s) : (hasNum(ttftHist.p95) ? Number(ttftHist.p95) : null);
  const ttftAvg = hasNum(metrics.ttft_avg_s) ? Number(metrics.ttft_avg_s) : (hasNum(ttftHist.avg) ? Number(ttftHist.avg) : null);
  const ttftSec = ttftP95 !== null ? ttftP95 : ttftAvg;
  const kv = metrics.kv_cache_usage_perc;
  const queue = metrics.num_requests_waiting;
  return {
    id: item.target_id,
    name: item.target_name || item.target_id || '未命名目标',
    model: item.model || '',
    status: item.status || '',
    badge: statusBadge(item),
    score: hasScore ? Number(rawScore) : null,
    hasScore,
    dimMap,
    kvText: hasNum(kv) ? fmtPct(Number(kv) * 100, 1) : '—',
    queueText: hasNum(queue) ? String(queue) : '—',
    ttftText: ttftSec === null ? '—' : fmtMs(ttftSec * 1000),
    ttftNote: ttftP95 !== null ? '服务端 TTFT P95' : (ttftAvg !== null ? '服务端 TTFT 均值（P95 缺失）' : '未提供 TTFT'),
    lastAt: (latest && latest.ts) || '',
    openEvents: Array.isArray(item.open_events) ? item.open_events.length : 0,
  };
}));

const scoredCards = computed(() => cards.value
  .filter((c: any) => c.hasScore)
  .slice()
  .sort((a: any, b: any) => Number(b.score) - Number(a.score)));
const missingScoreCards = computed(() => cards.value.filter((c: any) => !c.hasScore));

const overviewStats = computed(() => {
  const list = cards.value;
  const scored = list.filter((c: any) => c.hasScore);
  const avgScore = scored.length
    ? scored.reduce((a: number, c: any) => a + Number(c.score), 0) / scored.length
    : null;
  // 需关注：非健康状态中已有健康分，或状态为离线 / 异常；学习期未评分且未离线不计
  const attention = list.filter((c: any) => {
    const status = String(c.status || '');
    if (status === 'healthy') return false;
    if (status === 'offline' || status === 'abnormal' || status === 'unhealthy') return true;
    return c.hasScore;
  }).length;
  return { total: list.length, scoredCount: scored.length, avgScore, attention };
});

const openEventCount = computed<number | null>(() => {
  if (eventsLoading.value || eventsError.value) return null;
  return events.value.filter((e: any) => e && e.status === 'open').length;
});

const kpiList = computed<any[]>(() => {
  const s = overviewStats.value;
  const eventsReady = !eventsLoading.value && !eventsError.value;
  const openCount = openEventCount.value;
  return [
    {
      label: '监测目标数',
      value: s.total,
      unit: '个',
      tone: '',
      tip: '模型目标总数（包含未开启监测的目标）。',
      sub: s.total ? ('有评分 ' + s.scoredCount + ' 个') : '暂无模型目标',
    },
    {
      label: '平均健康分',
      value: s.avgScore === null ? null : fmtNum(s.avgScore, 1),
      unit: '分',
      tone: s.avgScore === null ? '' : (s.avgScore >= 80 ? 'ok' : (s.avgScore >= 60 ? 'warn' : 'bad')),
      tip: '仅统计已有健康分的目标；学习期与未评分目标不参与平均，缺失显示「—」。',
      sub: s.avgScore === null ? '暂无健康分样本' : ('基于 ' + s.scoredCount + ' / ' + s.total + ' 个有分目标'),
    },
    {
      label: '需关注目标',
      value: s.attention,
      unit: '个',
      tone: s.attention > 0 ? 'warn' : (s.total ? 'ok' : ''),
      tip: '非健康状态中已有健康分，或状态为离线 / 异常的目标；学习期未评分且未离线不计。',
      sub: s.total ? (s.attention ? '非健康且已有评分，或离线 / 异常' : '当前无需要关注的目标') : '暂无模型目标',
    },
    {
      label: '近 200 条事件中开放事件',
      value: eventsReady ? openCount : null,
      unit: '条',
      tone: openCount ? 'warn' : '',
      tip: '拉取最近 200 条监测事件，统计其中状态为进行中（open）的事件数。',
      sub: eventsError.value
        ? '事件加载失败'
        : (eventsReady
          ? ('最近 ' + events.value.length + ' 条事件' + (eventsTotal.value > events.value.length ? '（共 ' + eventsTotal.value + ' 条）' : ''))
          : '事件加载中'),
    },
  ];
});

const scoreOption = computed<any>(() => {
  const ct = chartTheme();
  const list = scoredCards.value;
  if (!list.length) return null;
  return {
    color: [ct.c1],
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (v: any) => fmtNum(v, 1) + ' 分',
    },
    grid: { left: 12, right: 28, top: 12, bottom: 8, containLabel: true },
    xAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { color: ct.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: ct.grid } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: list.map((c: any) => c.name),
      axisLine: { lineStyle: { color: ct.axis } },
      axisTick: { show: false },
      axisLabel: { color: ct.muted, fontSize: 11, width: 150, overflow: 'truncate' },
    },
    series: [{
      name: '健康分',
      type: 'bar',
      barMaxWidth: 22,
      itemStyle: { borderRadius: [0, 4, 4, 0] },
      data: list.map((c: any) => Number(c.score)),
    }],
  };
});

const EVENT_KIND_LABELS: Record<string, string> = {
  offline: '目标离线',
  status: '健康状态',
  threshold_kv: '阈值 · KV',
  threshold_queue: '阈值 · 排队',
  threshold_running: '阈值 · 运行中',
  threshold_ttft: '阈值 · TTFT',
  threshold_itl: '阈值 · ITL',
  threshold_e2e: '阈值 · E2E',
  threshold_cache: '阈值 · 命中率',
  recover: '恢复记录',
};

const eventGroups = computed(() => {
  const map: Record<string, number> = {};
  events.value.forEach((e: any) => {
    const kind = String((e && e.kind) || 'unknown');
    map[kind] = (map[kind] || 0) + 1;
  });
  return Object.keys(map)
    .map((kind) => ({ kind, label: EVENT_KIND_LABELS[kind] || kind, count: map[kind] }))
    .sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label));
});

const eventOption = computed<any>(() => {
  const ct = chartTheme();
  const groups = eventGroups.value;
  if (!groups.length) return null;
  return {
    color: [ct.c3],
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (v: any) => v + ' 条',
    },
    grid: { left: 12, right: 28, top: 12, bottom: 8, containLabel: true },
    xAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: { color: ct.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: ct.grid } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: groups.map((g: any) => g.label),
      axisLine: { lineStyle: { color: ct.axis } },
      axisTick: { show: false },
      axisLabel: { color: ct.muted, fontSize: 11, width: 140, overflow: 'truncate' },
    },
    series: [{
      name: '事件数',
      type: 'bar',
      barMaxWidth: 20,
      itemStyle: { borderRadius: [0, 4, 4, 0] },
      data: groups.map((g: any) => g.count),
    }],
  };
});

const eventDesc = computed(() => {
  if (eventsLoading.value) return '正在加载最近 200 条监测事件…';
  if (eventsError.value) return '最近监测事件加载失败';
  const n = events.value.length;
  return '最近 ' + n + ' 条监测事件按类型汇总' + (eventsTotal.value > n ? '（共 ' + eventsTotal.value + ' 条）' : '');
});

function dimScore(card: any, key: string): string {
  const dim = card && card.dimMap ? card.dimMap[key] : null;
  if (!dim || !hasNum(dim.score)) return '—';
  return fmtNum(dim.score, 1);
}

function dimTitle(card: any, key: string): string {
  const dim = card && card.dimMap ? card.dimMap[key] : null;
  if (!dim) return '未提供该维度评分';
  const weight = hasNum(dim.weight) ? '满分 ' + dim.weight + ' 分' : '';
  const note = dim.note ? String(dim.note) : '';
  return [dim.label || key, weight, note].filter(Boolean).join(' · ');
}

onMounted(() => {
  loadOverview();
  loadEvents();
});
</script>

<template>
  <div class="fade-in">
    <PageHead title="数据分析" desc="基于监测快照与事件的只读分析；对比各目标健康分、五维表现与近期事件分布" />

    <Callout v-if="error" tone="bad" title="监测概览加载失败" class="mb16">
      <div>原因：{{ error }}</div>
      <div class="mt8"><n-button size="small" @click="loadOverview">重试</n-button></div>
    </Callout>

    <div v-if="loading" class="card card-pad mb16"><LoadingBlock :rows="5" /></div>
    <template v-else-if="!error">
      <div class="kpi-grid mb16">
        <Kpi v-for="k in kpiList" :key="k.label" v-bind="k" />
      </div>

      <div class="card card-pad mb16">
        <SectionHead title="目标健康分对比" desc="按健康分从高到低；仅绘制已有评分的目标，缺失分数单独说明，不按 0 处理" />
        <EmptyState v-if="!cards.length" title="暂无监测目标" desc="先到「模型目标」登记服务，并开启监测积累样本后查看健康分对比。" />
        <template v-else-if="scoreOption">
          <ChartBox :option="scoreOption" height="220px" />
          <div v-if="missingScoreCards.length" class="small muted mt8">
            {{ missingScoreCards.length }} 个目标暂无健康分（学习期或未监测），未纳入图表：{{ missingScoreCards.map((c: any) => c.name).join('、') }}
          </div>
        </template>
        <EmptyState v-else title="暂无健康分数据" desc="目标仍处于学习期或尚未完成采样评分；积累样本后会显示健康分对比。">
          <div v-if="missingScoreCards.length" class="small muted">暂无评分目标：{{ missingScoreCards.map((c: any) => c.name).join('、') }}</div>
        </EmptyState>
      </div>

      <div class="card card-pad mb16">
        <SectionHead title="五维表现对比" desc="维度得分为加权分（可用性 25 / 延迟 25 / 服务端压力 20 / 错误 15 / 吞吐稳定性 15）；缺失显示「—」，悬停可查看依据" />
        <EmptyState v-if="!cards.length" title="暂无监测目标" desc="登记目标并开启监测后，这里会对比各目标的五维得分与服务端指标。" />
        <div v-else class="table-wrap">
          <table class="table dense">
            <thead>
              <tr>
                <th>目标 / 模型</th><th>状态</th><th class="num">健康分</th>
                <th v-for="d in DIMENSIONS" :key="d.key" class="num">{{ d.label }}</th>
                <th class="num">KV</th><th class="num">TTFT</th><th class="num">排队</th><th class="num">最近采样</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in cards" :key="row.id">
                <td>
                  <div class="cell-strong truncate" :title="row.name">{{ row.name }}</div>
                  <div class="small muted mono truncate" :title="row.model">{{ row.model || '—' }}</div>
                </td>
                <td><StBadge :status="row.badge.status" :label="row.badge.label" /></td>
                <td class="num mono">{{ row.hasScore ? fmtNum(row.score, 1) : '—' }}</td>
                <td v-for="d in DIMENSIONS" :key="d.key" class="num mono" :title="dimTitle(row, d.key)">{{ dimScore(row, d.key) }}</td>
                <td class="num mono">{{ row.kvText }}</td>
                <td class="num mono" :title="row.ttftNote">{{ row.ttftText }}</td>
                <td class="num mono">{{ row.queueText }}</td>
                <td class="num nowrap small">{{ row.lastAt ? fmtTime(row.lastAt) : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="small muted mt8">TTFT 优先取服务端 P95，缺失时回退均值；KV 为最近采样瞬时值；「—」表示目标未提供该指标，不等于 0。</div>
      </div>
    </template>

    <div class="card card-pad">
      <SectionHead title="近期事件分布" :desc="eventDesc" />
      <div v-if="eventsLoading"><LoadingBlock :rows="3" /></div>
      <Callout v-else-if="eventsError" tone="bad" title="监测事件加载失败">
        <div>原因：{{ eventsError }}</div>
        <div class="mt8"><n-button size="small" @click="loadEvents">重试</n-button></div>
      </Callout>
      <ChartBox v-else-if="eventOption" :option="eventOption" height="220px" />
      <EmptyState v-else title="暂无监测事件" desc="出现离线、状态变化或阈值告警后，这里会按事件类型汇总最近记录。" />
    </div>
  </div>
</template>
