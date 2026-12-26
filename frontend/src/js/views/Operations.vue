<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { NButton } from 'naive-ui';
import { api } from '../api';
import { ChartBox, EmptyState, LoadingBlock } from '../components.js';
import VersionCompareTable from '../components/VersionCompareTable.vue';
import { chartTheme } from '../components/chart';
import { Kpi, PageHead, SectionHead, StBadge, Callout, statusTone } from '../ui.js';
import { fmtMs, fmtNum, fmtTime, errorText } from '../utils';
import { toast } from '../store';

const props = withDefaults(defineProps<{ scope?: string; query?: Record<string, any> }>(), {
  scope: 'all',
  query: () => ({}),
});

function hasNum(v: unknown): boolean {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

function toArray(res: any): any[] {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.items)) return res.items;
  return [];
}

function bestConcurrency(task: any): number | null {
  if (!task || typeof task !== 'object') return null;
  const summary = task.summary || {};
  const recommendation = task.recommendation || summary.recommendation || {};
  const candidates = [
    task.best_concurrency,
    task.recommended_concurrency,
    recommendation.best_concurrency,
    summary.best_concurrency,
  ];
  for (let i = 0; i < candidates.length; i += 1) {
    if (hasNum(candidates[i])) return Number(candidates[i]);
  }
  return null;
}

const loading = ref(true);
const refreshing = ref(false);
const error = ref('');
const targets = ref<any[]>([]);
const dials = ref<any[]>([]);
const timeInfo = ref<any>(null);
const monitor = ref<any>(null);
const recentStress = ref<any[]>([]);
const incidents = ref<any[]>([]);
const settings = ref<any>(null);
const operations = ref<any>(null);
const versionCompare = ref<any>(null);
const briefBusy = ref(false);
const briefResult = ref<any>(null);

// 模块运营报告：dial=拨测管理、stress=压测管理、monitor=监测管理、all=全局（保持全部内容）
const scopeKey = computed<'dial' | 'stress' | 'monitor' | 'all'>(() => {
  const raw = String(props.scope || 'all');
  return raw === 'dial' || raw === 'stress' || raw === 'monitor' ? raw : 'all';
});
const pageDesc = computed(() => {
  if (scopeKey.value === 'dial') {
    return '拨测管理模块只读运营汇总：SLA 达成、容量摘要、模型版本对比与异常趋势；支持周报/月报导出。';
  }
  if (scopeKey.value === 'stress') {
    return '压测管理模块只读运营汇总：最近压测任务摘要、异常任务与容量摘要；支持周报/月报导出。';
  }
  if (scopeKey.value === 'monitor') {
    return '监测管理模块只读运营汇总：监测口径运营概览、目标可用性与健康状态、异常趋势；支持周报/月报导出。';
  }
  return '面向模型运营工程师的只读汇总：SLA、可用性、异常趋势、容量摘要、模型版本对比与每日运营简报；指标口径随页展示，缺失不按 0 处理。';
});
const showMonitorOverview = computed(() => scopeKey.value === 'all' || scopeKey.value === 'monitor');
const showSla = computed(() => scopeKey.value === 'all' || scopeKey.value === 'dial');
const showAvailability = computed(() => scopeKey.value === 'all' || scopeKey.value === 'monitor');
const showIncidentTrend = computed(() => scopeKey.value === 'all' || scopeKey.value === 'dial' || scopeKey.value === 'monitor');
const showCapacity = computed(() => scopeKey.value === 'all' || scopeKey.value === 'dial' || scopeKey.value === 'stress');
const showVersion = computed(() => scopeKey.value === 'all' || scopeKey.value === 'dial');
const showStressSummary = computed(() => scopeKey.value === 'stress');

async function load(silent = false) {
  if (!silent) loading.value = true;
  refreshing.value = true;
  error.value = '';
  try {
    const [tRes, dRes, timeRes, mRes, sRes, incRes, setRes, verRes] = await Promise.all([
      api.get<any>('/api/targets'),
      api.get<any>('/api/dials?limit=200&view=summary'),
      api.get<any>('/api/system/time'),
      api.get<any>('/api/monitor/overview').catch(() => null),
      api.get<any>('/api/stress/tasks?limit=20').catch(() => ({ items: [] })),
      api.get<any>('/api/incidents?limit=200').catch(() => null),
      api.get<any>('/api/settings').catch(() => null),
      api.get<any>('/api/reports/model-versions?days=30').catch(() => null),
    ]);
    targets.value = tRes.items || [];
    dials.value = dRes.items || [];
    timeInfo.value = timeRes;
    monitor.value = mRes;
    recentStress.value = sRes.items || [];
    incidents.value = toArray(incRes);
    settings.value = setRes;
    versionCompare.value = verRes;
    api.get<any>('/api/reports/operations?days=30')
      .then((res) => { operations.value = res; })
      .catch(() => { operations.value = null; });
  } catch (e) {
    error.value = errorText(e);
  } finally {
    loading.value = false;
    refreshing.value = false;
  }
}

const today = computed(() => (timeInfo.value && timeInfo.value.now ? String(timeInfo.value.now).slice(0, 10) : ''));
const todayDials = computed(() => dials.value.filter((d) => String(d.created_at || '').startsWith(today.value)));
const todayStats = computed(() => {
  let ok = 0;
  let total = 0;
  let rounds = 0;
  todayDials.value.forEach((d: any) => {
    if (!hasNum(d.total_count)) return;
    rounds += 1;
    total += Number(d.total_count) || 0;
    ok += Number(d.success_count) || 0;
  });
  return { ok, total, rounds, rate: total > 0 ? (ok / total) * 100 : null };
});
const ttftToday = computed(() => {
  const list = todayDials.value.filter((d: any) => d.stream && hasNum(d.ttft_p95_ms));
  if (!list.length) return null;
  return Math.max.apply(null, list.map((d: any) => Number(d.ttft_p95_ms)));
});
const ttftSampleCount = computed(() => todayDials.value.filter((d: any) => d.stream && hasNum(d.ttft_p95_ms)).length);

const slo = computed(() => {
  const s = (settings.value && settings.value.default_slo) || {};
  return {
    success_rate_min: hasNum(s.success_rate_min) ? Number(s.success_rate_min) : null,
    ttft_p95_ms: hasNum(s.ttft_p95_ms) ? Number(s.ttft_p95_ms) : null,
  };
});
const slaRows = computed(() => {
  const rows: any[] = [];
  const rate = todayStats.value.rate;
  rows.push({
    key: 'success_rate',
    label: '拨测成功率（今日）',
    target: slo.value.success_rate_min === null ? '未配置' : `≥ ${slo.value.success_rate_min}%`,
    current: rate === null ? '—' : `${fmtNum(rate, 1)}%`,
    ok: rate === null || slo.value.success_rate_min === null ? null : rate >= slo.value.success_rate_min,
    note: rate === null ? '今日尚无拨测样本' : `样本 ${todayStats.value.rounds} 轮 / ${todayStats.value.total} 请求`,
  });
  rows.push({
    key: 'ttft',
    label: 'TTFT P95（今日最差）',
    target: slo.value.ttft_p95_ms === null ? '未配置' : `≤ ${slo.value.ttft_p95_ms} ms`,
    current: ttftToday.value === null ? '—' : fmtMs(ttftToday.value),
    ok: ttftToday.value === null || slo.value.ttft_p95_ms === null ? null : ttftToday.value <= slo.value.ttft_p95_ms,
    note: ttftToday.value === null ? '今日无流式拨测样本' : `样本 ${ttftSampleCount.value} 轮`,
  });
  return rows;
});

const healthItems = computed<any[]>(() => (monitor.value && monitor.value.items) || []);
const healthMap = computed<Record<string, any>>(() => {
  const map: Record<string, any> = {};
  healthItems.value.forEach((item: any) => { map[item.target_id] = item; });
  return map;
});
const availability = computed(() => {
  const items = healthItems.value;
  const total = items.length;
  const online = items.filter((i: any) => String(i.status || '') !== 'offline').length;
  const monitoring = items.filter((i: any) => i.monitoring).length;
  return { total, online, monitoring, pct: total ? (online / total) * 100 : null };
});
function healthScoreOf(item: any): number | null {
  const raw = item && item.score !== null && item.score !== undefined
    ? item.score
    : (item && item.score_detail ? item.score_detail.score : null);
  return hasNum(raw) ? Number(raw) : null;
}
const avgHealthScore = computed(() => {
  const vals = healthItems.value.map((item: any) => healthScoreOf(item)).filter((v: number | null) => v !== null) as number[];
  if (!vals.length) return null;
  return vals.reduce((a: number, b: number) => a + b, 0) / vals.length;
});
const scoredHealthCount = computed(() => healthItems.value.filter((item: any) => healthScoreOf(item) !== null).length);
const availabilityRows = computed(() => healthItems.value.map((item: any) => ({
  id: item.target_id,
  name: item.target_name || item.target_id || '未命名目标',
  status: item.status || 'unknown',
  label: item.status_label || (item.status ? statusTone(item.status).label : '未评估'),
  score: healthScoreOf(item),
  monitoring: !!item.monitoring,
  lastSample: (item.latest_sample && item.latest_sample.ts) || null,
})));

// 异常趋势按模块隔离：拨测只看 source=dial，监测看 source!==dial
const scopedIncidents = computed(() => {
  const list = incidents.value;
  if (scopeKey.value === 'dial') return list.filter((it: any) => it && it.source === 'dial');
  if (scopeKey.value === 'monitor') return list.filter((it: any) => it && it.source !== 'dial');
  return list;
});

const incidentTrend = computed(() => {
  const days: any[] = [];
  const now = new Date();
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 86400000);
    const p = (n: number) => String(n).padStart(2, '0');
    days.push({ day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, count: 0 });
  }
  const index: Record<string, any> = {};
  days.forEach((d: any) => { index[d.day] = d; });
  scopedIncidents.value.forEach((it: any) => {
    const ts = String((it && (it.created_at || it.first_seen_at || it.started_at)) || '').slice(0, 10);
    if (index[ts]) index[ts].count += 1;
  });
  return days;
});
const incidentTrendTotal = computed(() => incidentTrend.value.reduce((a: number, b: any) => a + b.count, 0));
const incidentTrendOption = computed<any>(() => {
  const ct = chartTheme();
  const points = incidentTrend.value;
  if (!points.some((p: any) => p.count > 0)) return null;
  return {
    color: [ct.c1],
    tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${v} 条` },
    grid: { left: 12, right: 12, top: 18, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      data: points.map((p: any) => p.day.slice(5)),
      axisLine: { lineStyle: { color: ct.axis } },
      axisLabel: { color: ct.muted, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      axisLabel: { color: ct.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: ct.grid } },
    },
    series: [{ name: '新增异常', type: 'bar', barMaxWidth: 26, itemStyle: { borderRadius: [4, 4, 0, 0] }, data: points.map((p: any) => p.count) }],
  };
});

const capacityRows = computed(() => {
  const stressMap: Record<string, number> = {};
  recentStress.value.forEach((task: any) => {
    const name = task && (task.target_name || task.target_id);
    if (!name) return;
    const best = bestConcurrency(task);
    if (best !== null) stressMap[name] = best;
  });
  return targets.value.map((t: any) => {
    const d = t.latest_dial || null;
    const h = healthMap.value[t.id] || null;
    return {
      id: t.id,
      name: t.name,
      model: t.model,
      gpuCount: t.gpu_count,
      gpuConfirmed: !!t.gpu_count_confirmed,
      perGpu: d && hasNum(d.per_gpu_gen_tps) ? Number(d.per_gpu_gen_tps) : null,
      bestConcurrency: stressMap[t.name] === undefined ? null : stressMap[t.name],
      health: h,
    };
  });
});
const capacityAvgPerGpu = computed(() => {
  const vals = capacityRows.value.map((r: any) => r.perGpu).filter((v: number | null) => v !== null);
  if (!vals.length) return null;
  return vals.reduce((a: number, b: number) => a + b, 0) / vals.length;
});

const opsSummary = computed(() => {
  const o = operations.value;
  if (!o) return null;
  const sla = o.sla || {};
  const inc = o.incidents || {};
  const cap = o.capacity || {};
  return {
    availability: sla.availability_pct === null ? null : Number(sla.availability_pct),
    sampleCount: Number(sla.counted_samples || 0),
    sufficient: !!sla.sample_sufficient,
    mttrHours: inc.mttr_hours === null ? null : Number(inc.mttr_hours),
    incidentCount: Number(inc.total || 0),
    openCount: Number(inc.open || 0),
    kvHeadroom: cap.kv_headroom_pct === null ? null : Number(cap.kv_headroom_pct),
    idleOnly: !!cap.idle_only,
    note: sla.note || '',
    days: Number(o.days || 30),
  };
});

const STRESS_STATUS_LABELS: Record<string, string> = {
  success: '成功',
  partial: '部分成功',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
  circuit_open: '已熔断',
  running: '运行中',
  queued: '排队中',
  skipped: '已跳过',
};
function stressStatusLabel(status: any): string {
  const s = String(status || '');
  return STRESS_STATUS_LABELS[s] || s || '未知';
}
function stressBadgeStatus(status: any): string {
  const s = String(status || '');
  return s === 'circuit_open' ? 'error' : (s || 'unknown');
}
const stressRows = computed(() => recentStress.value.map((task: any) => {
  const s = task && task.summary ? task.summary : {};
  return {
    id: task && task.id,
    name: (task && task.name) || '（未命名）',
    kind: (task && task.kind) || 'single',
    kindLabel: task && task.kind === 'group' ? '任务组' : '单任务',
    statusLabel: stressStatusLabel(task && task.status),
    badgeStatus: stressBadgeStatus(task && task.status),
    concurrency: hasNum(task && task.concurrency) ? Number(task.concurrency) : null,
    successRate: hasNum(s.success_rate) ? Number(s.success_rate) : null,
    perGpu: hasNum(s.per_gpu_gen_tps) ? Number(s.per_gpu_gen_tps) : null,
    createdAt: (task && task.created_at) || '',
  };
}));
const stressStats = computed(() => {
  const list = recentStress.value;
  const abnormalStatuses = ['failed', 'partial', 'interrupted', 'circuit_open'];
  const abnormal = list.filter((task: any) => abnormalStatuses.includes(String((task && task.status) || ''))).length;
  let best: number | null = null;
  list.forEach((task: any) => {
    const val = bestConcurrency(task);
    if (val !== null && (best === null || val > best)) best = val;
  });
  return { total: list.length, abnormal, best };
});
function openStressRecord(id: any) {
  if (!id) return;
  window.location.hash = '#/stress-records?open=' + encodeURIComponent(String(id));
}

const kpis = computed<any[]>(() => {
  const scope = scopeKey.value;
  if (scope === 'dial') {
    const rate = todayStats.value.rate;
    const ttft = ttftToday.value;
    return [
      {
        label: '今日拨测成功率',
        value: rate === null ? null : fmtNum(rate, 1),
        unit: '%',
        tone: rate === null ? '' : (rate >= 99 ? 'ok' : (rate >= 95 ? 'warn' : 'bad')),
        tip: '今日各轮拨测成功请求数 ÷ 总请求数；无样本时显示「—」，不按 0 处理。',
        sub: rate === null ? '今日尚无拨测样本' : ('样本 ' + todayStats.value.rounds + ' 轮 / ' + todayStats.value.total + ' 请求'),
      },
      {
        label: '今日最差 TTFT P95',
        value: ttft === null ? null : fmtMs(ttft),
        unit: '',
        tone: ttft === null || slo.value.ttft_p95_ms === null ? '' : (ttft > slo.value.ttft_p95_ms ? 'bad' : 'ok'),
        tip: '今日流式拨测各轮 TTFT P95 的最大值（最差轮）；无流式样本显示「—」。',
        sub: ttft === null ? '今日无流式拨测样本' : ('样本 ' + ttftSampleCount.value + ' 轮' + (slo.value.ttft_p95_ms === null ? '' : ' · SLO ' + slo.value.ttft_p95_ms + ' ms')),
      },
      {
        label: '平均每卡吞吐',
        value: capacityAvgPerGpu.value === null ? null : fmtNum(capacityAvgPerGpu.value, 1),
        unit: 't/s',
        tone: '',
        tip: '各目标最近一轮拨测每卡吞吐的算术平均。',
        sub: capacityAvgPerGpu.value === null ? '暂无每卡吞吐样本' : '按目标最近一轮拨测计算',
      },
    ];
  }
  if (scope === 'monitor') {
    const pct = availability.value.pct;
    const avgScore = avgHealthScore.value;
    return [
      {
        label: '目标在线率',
        value: pct === null ? null : fmtNum(pct, 1),
        unit: '%',
        tone: pct === null ? '' : (pct >= 99 ? 'ok' : (pct >= 90 ? 'warn' : 'bad')),
        tip: '未离线目标数 ÷ 评估目标数（当前快照，不含历史样本）。',
        sub: availability.value.total ? (availability.value.online + ' / ' + availability.value.total + ' 个目标在线 · 监测中 ' + availability.value.monitoring) : '暂无评估目标',
      },
      {
        label: '近 7 天新增异常',
        value: incidentTrendTotal.value,
        unit: '条',
        tone: incidentTrendTotal.value > 0 ? 'warn' : 'ok',
        tip: '仅统计监测来源（source 不为 dial）的异常，按首次发现时间落入近 7 天。',
        sub: '来源：监测异常（最多 200 条）',
      },
      {
        label: '平均健康分',
        value: avgScore === null ? null : fmtNum(avgScore, 1),
        unit: '分',
        tone: avgScore === null ? '' : (avgScore >= 80 ? 'ok' : (avgScore >= 60 ? 'warn' : 'bad')),
        tip: '仅统计已有健康分的目标；学习中与未评分目标不参与平均，缺失显示「—」。',
        sub: avgScore === null ? '暂无健康分样本' : ('基于 ' + scoredHealthCount.value + ' / ' + healthItems.value.length + ' 个有分目标'),
      },
    ];
  }
  if (scope === 'stress') {
    const st = stressStats.value;
    return [
      {
        label: '最近压测任务数',
        value: st.total,
        unit: '个',
        tone: '',
        tip: '最近压测任务列表（最多 20 条）的条数。',
        sub: '来源：最近 20 个压测任务',
      },
      {
        label: '异常任务数',
        value: st.abnormal,
        unit: '个',
        tone: st.abnormal > 0 ? 'warn' : 'ok',
        tip: '最近任务中状态为失败、部分成功、已中断或已熔断的数量。',
        sub: st.abnormal > 0 ? '含失败 / 部分成功 / 中断 / 熔断' : '最近任务均正常或进行中',
      },
      {
        label: '最佳推荐并发',
        value: st.best,
        unit: '并发',
        tone: '',
        tip: '最近压测任务中推荐并发（best_concurrency）的最大值，缺失显示「—」。',
        sub: st.best === null ? '暂无推荐并发数据' : '取最近任务中的最高推荐值',
      },
    ];
  }
  return [
    {
      label: '目标在线率',
      value: availability.value.pct === null ? null : fmtNum(availability.value.pct, 1),
      unit: '%',
      tone: availability.value.pct === null ? '' : (availability.value.pct >= 99 ? 'ok' : (availability.value.pct >= 90 ? 'warn' : 'bad')),
      tip: '未离线目标数 ÷ 评估目标数（当前快照，不含历史样本）。',
      sub: availability.value.total ? (availability.value.online + ' / ' + availability.value.total + ' 个目标在线 · 监测中 ' + availability.value.monitoring) : '暂无评估目标',
    },
    {
      label: '近 7 天新增异常',
      value: incidentTrendTotal.value,
      unit: '条',
      tone: incidentTrendTotal.value > 0 ? 'warn' : 'ok',
      tip: '按异常首次发现时间统计的近 7 天新增数量。',
      sub: '来源：异常记录（最多 200 条）',
    },
    {
      label: '平均每卡吞吐',
      value: capacityAvgPerGpu.value === null ? null : fmtNum(capacityAvgPerGpu.value, 1),
      unit: 't/s',
      tone: '',
      tip: '各目标最近一轮拨测每卡吞吐的算术平均。',
      sub: capacityAvgPerGpu.value === null ? '暂无每卡吞吐样本' : '按目标最近一轮拨测计算',
    },
  ];
});

const briefDesc = computed(() => {
  const res = briefResult.value;
  if (!res) return '';
  let text = '归档文件：' + ((res.files || []).join('、'));
  if (res.push_status === 'sent') text += ` · 已推送 ${res.delivered}/${res.pushed} 个渠道`;
  else if (res.push_status === 'partial') text += ` · 部分推送成功 ${res.delivered}/${res.pushed} 个渠道`;
  else if (res.push_status === 'failed') text += ' · 推送失败（已归档）';
  else if (res.push_status === 'no_channels') text += ' · 未配置推送渠道';
  if (res.window) text += ' · 统计窗口：' + res.window;
  return text;
});

function go(hash: string) { window.location.hash = hash; }
async function exportReport(days: number, format: string) {
  try {
    const name = await api.download(`/api/reports/operations/export?days=${days}&format=${format}`, {
      fallbackName: `mh-ops-${format}.${format}`,
    });
    toast(`已导出并归档 ${name}`);
  } catch (e) {
    toast(errorText(e), 'error');
  }
}

async function generateBrief() {
  if (briefBusy.value) return;
  briefBusy.value = true;
  try {
    const res: any = await api.post('/api/reports/operations/brief', { push: true });
    briefResult.value = res || null;
    const files = (res && res.files) || [];
    let pushText = '，未配置推送渠道';
    if (res && res.push_status === 'sent') pushText = `，已推送 ${res.delivered}/${res.pushed} 个渠道`;
    else if (res && res.push_status === 'partial') pushText = `，部分推送成功 ${res.delivered}/${res.pushed} 个渠道`;
    else if (res && res.push_status === 'failed') pushText = '，推送失败（已归档）';
    toast(`已生成今日简报：${files[0] || '已归档'}${pushText}`);
    load(true);
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    briefBusy.value = false;
  }
}

onMounted(() => load());
</script>

<template>
  <div class="fade-in">
    <PageHead title="运营报告" :desc="pageDesc">
      <template #actions>
        <n-button v-if="!showMonitorOverview" size="small" quaternary @click="exportReport(7, 'csv')" title="导出近 7 天运营周报 CSV，并自动归档到数据目录 reports">导出周报</n-button>
        <n-button v-if="!showMonitorOverview" size="small" quaternary @click="exportReport(30, 'html')" title="导出近 30 天运营月报 HTML，并自动归档到数据目录 reports">导出月报</n-button>
        <n-button type="primary" :loading="briefBusy" @click="generateBrief">生成今日简报</n-button>
        <n-button :loading="refreshing" @click="load(true)">刷新</n-button>
      </template>
    </PageHead>

    <div v-if="briefResult" class="card card-pad mb16">
      <SectionHead title="今日运营简报" :desc="briefDesc" />
      <pre class="brief-text">{{ briefResult.text }}</pre>
    </div>

    <Callout v-if="error" tone="bad" title="运营报告数据加载失败">
      <div>原因：{{ error }}</div>
      <div class="mt8"><n-button size="small" @click="load()">重试</n-button></div>
    </Callout>

    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="5" /></div>

    <template v-else-if="!error">
      <div class="kpi-grid kpi-grid-3 mb16">
        <Kpi v-for="k in kpis" :key="k.label" v-bind="k" />
      </div>

      <div v-if="showStressSummary" class="card card-pad mb12">
        <SectionHead title="压测任务摘要" desc="最近压测任务（最多 20 条）；成功率与每卡吞吐来自任务汇总，缺失显示「—」；点击行查看任务报告">
          <template #actions>
            <n-button size="small" quaternary @click="go('#/stress-records')">查看全部记录</n-button>
          </template>
        </SectionHead>
        <EmptyState v-if="!stressRows.length" title="暂无压测任务" desc="到「执行压测」页发起单任务或参数矩阵后，这里会显示最近任务摘要。" />
        <div v-else class="table-wrap">
          <table class="table dense">
            <thead><tr><th>名称</th><th>类型</th><th>状态</th><th class="num">并发</th><th class="num">成功率</th><th class="num">每卡吞吐</th><th>创建时间</th></tr></thead>
            <tbody>
              <tr v-for="row in stressRows" :key="row.id" class="table-click" tabindex="0"
                  @click="openStressRecord(row.id)" @keydown.enter.self.prevent="openStressRecord(row.id)" @keydown.space.self.prevent="openStressRecord(row.id)">
                <td class="cell-strong">{{ row.name }}</td>
                <td><span class="badge" :class="row.kind === 'group' ? 'badge-purple' : 'badge-info'">{{ row.kindLabel }}</span></td>
                <td><StBadge :status="row.badgeStatus" :label="row.statusLabel" /></td>
                <td class="num mono">{{ row.concurrency === null ? '—' : row.concurrency }}</td>
                <td class="num mono">{{ row.successRate === null ? '—' : fmtNum(row.successRate, 1) + '%' }}</td>
                <td class="num mono">{{ row.perGpu === null ? '—' : fmtNum(row.perGpu, 1) + ' t/s' }}</td>
                <td class="small nowrap">{{ row.createdAt ? fmtTime(row.createdAt) : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card card-pad mb16" v-if="showMonitorOverview && opsSummary">
        <SectionHead :title="'运营概览（监测口径 · 近 ' + opsSummary.days + ' 天）'" desc="基于常态监测样本与异常记录聚合；「—」表示样本不足，不按 0 处理">
          <template #actions>
            <n-button size="small" quaternary @click="exportReport(7, 'csv')" title="导出近 7 天运营周报 CSV，并自动归档到数据目录 reports">导出周报</n-button>
            <n-button size="small" quaternary @click="exportReport(30, 'html')" title="导出近 30 天运营月报 HTML，并自动归档到数据目录 reports">导出月报</n-button>
          </template>
        </SectionHead>
        <div class="kpi-grid mb12">
          <Kpi label="采样可用率" :value="opsSummary.availability === null ? null : fmtNum(opsSummary.availability, 2)" unit="%"
            :tone="opsSummary.availability === null ? '' : (opsSummary.availability >= 99 ? 'ok' : (opsSummary.availability >= 90 ? 'warn' : 'bad'))"
            tip="监测样本口径：健康/亚健康计为可用；异常/离线计为不可用；学习中样本不计入。"
            :sub="opsSummary.sufficient ? ('有效样本 ' + opsSummary.sampleCount + ' 条') : ('样本不足 ' + opsSummary.sampleCount + '/30')" />
          <Kpi label="异常平均恢复 MTTR" :value="opsSummary.mttrHours === null ? null : fmtNum(opsSummary.mttrHours, 1)" unit="小时" tone=""
            tip="已解决异常的恢复耗时中位数，少于 3 例不显示。"
            :sub="opsSummary.mttrHours === null ? '样本不足或未解决' : 'resolved − first seen 中位数'" />
          <Kpi :label="'近 ' + opsSummary.days + ' 天新增异常'" :value="opsSummary.incidentCount" unit="条" :tone="opsSummary.openCount > 0 ? 'warn' : 'ok'"
            tip="窗口内首次发生的异常数量；不含更早发生但仍在处理的记录。" :sub="'其中待处理 ' + opsSummary.openCount + ' 条'" />
          <Kpi label="容量余量" :value="opsSummary.kvHeadroom === null ? null : fmtNum(opsSummary.kvHeadroom, 1)" unit="%"
            :tone="opsSummary.kvHeadroom === null ? '' : (opsSummary.kvHeadroom >= 40 ? 'ok' : (opsSummary.kvHeadroom >= 20 ? 'warn' : 'bad'))"
            tip="KV Cache 最紧张目标的剩余空间 = 100 − 当前占用率。"
            :sub="opsSummary.kvHeadroom === null ? '暂无监测样本' : (opsSummary.idleOnly ? '仅空载样本，仅供参考' : '取最紧张目标')" />
        </div>
        <div class="small muted">{{ opsSummary.note }}</div>
      </div>

      <div v-if="showSla || showAvailability" :class="showSla && showAvailability ? 'grid g2 mb12' : 'mb12'" style="align-items:start">
        <div v-if="showSla" class="card card-pad">
          <SectionHead title="SLA 达成" desc="当前值与默认 SLO 目标对比；「—」表示暂无样本" />
          <div class="table-wrap">
            <table class="table dense">
              <thead><tr><th>指标</th><th>目标</th><th class="num">当前</th><th>结论</th><th>说明</th></tr></thead>
              <tbody>
                <tr v-for="row in slaRows" :key="row.key">
                  <td class="cell-strong">{{ row.label }}</td>
                  <td class="small">{{ row.target }}</td>
                  <td class="num mono">{{ row.current }}</td>
                  <td>
                    <StBadge v-if="row.ok === true" status="ok" label="达标" />
                    <StBadge v-else-if="row.ok === false" status="failed" label="未达标" />
                    <StBadge v-else status="unknown" label="无法判定" />
                  </td>
                  <td class="small muted">{{ row.note }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-if="showAvailability" class="card card-pad">
          <SectionHead title="可用性" desc="各目标当前监测状态与最近采样时间" />
          <EmptyState v-if="!availabilityRows.length" title="暂无监测数据" desc="开启健康监测后，这里会显示各目标的可用性状态。" />
          <div v-else class="table-wrap">
            <table class="table dense">
              <thead><tr><th>目标</th><th>状态</th><th class="num">健康分</th><th>监测</th><th class="num">最近采样</th></tr></thead>
              <tbody>
                <tr v-for="row in availabilityRows" :key="row.id">
                  <td class="cell-strong">{{ row.name }}</td>
                  <td><StBadge :status="row.status" :label="row.label" /></td>
                  <td class="num mono">{{ row.score === null ? '—' : fmtNum(row.score, 1) }}</td>
                  <td class="small">{{ row.monitoring ? '监测中' : '未开启' }}</td>
                  <td class="num nowrap small">{{ row.lastSample ? fmtTime(row.lastSample) : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div v-if="showIncidentTrend" class="card card-pad mb12">
        <SectionHead title="异常趋势" :desc="'近 7 天新增异常数量（按首次发现时间）' + (scopeKey === 'dial' ? ' · 仅拨测来源' : (scopeKey === 'monitor' ? ' · 仅监测来源' : ''))" />
        <ChartBox v-if="incidentTrendOption" :option="incidentTrendOption" height="200px" />
        <EmptyState v-else title="近 7 天没有新增异常" desc="出现异常后，这里会显示按天分布的趋势。" />
      </div>

      <div v-if="showCapacity" class="card card-pad">
        <SectionHead title="容量摘要" desc="每卡吞吐来自最近一轮拨测；推荐并发来自最近压测任务（若提供）" />
        <EmptyState v-if="!capacityRows.length" title="暂无目标" desc="登记目标并完成拨测后，这里会显示容量摘要。" />
        <div v-else class="table-wrap">
          <table class="table dense">
            <thead><tr><th>目标</th><th>模型</th><th class="num">GPU 卡数</th><th class="num">每卡吞吐</th><th class="num">推荐并发</th></tr></thead>
            <tbody>
              <tr v-for="row in capacityRows" :key="row.id">
                <td class="cell-strong">{{ row.name }}</td>
                <td class="small mono">{{ row.model || '—' }}</td>
                <td class="num mono">{{ row.gpuCount }}<template v-if="!row.gpuConfirmed">（未确认）</template></td>
                <td class="num mono">{{ row.perGpu === null ? '—' : fmtNum(row.perGpu, 1) + ' t/s' }}</td>
                <td class="num mono">{{ row.bestConcurrency === null ? '—' : row.bestConcurrency }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <VersionCompareTable v-if="showVersion" :data="versionCompare" class="mt12" />
    </template>
  </div>
</template>
