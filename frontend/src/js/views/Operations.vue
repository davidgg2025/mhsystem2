<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { NButton } from 'naive-ui';
import { api } from '../api';
import { ChartBox, EmptyState, LoadingBlock } from '../components.js';
import { chartTheme } from '../components/chart';
import { Kpi, PageHead, SectionHead, StBadge, Callout, statusTone } from '../ui.js';
import { fmtMs, fmtNum, fmtTime, fmtDateTime, errorText } from '../utils';
import { toast } from '../store';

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
  const candidates = [task.best_concurrency, task.recommended_concurrency, task.summary && task.summary.best_concurrency];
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
const availabilityRows = computed(() => healthItems.value.map((item: any) => ({
  id: item.target_id,
  name: item.target_name || item.target_id || '未命名目标',
  status: item.status || 'unknown',
  label: item.status_label || (item.status ? statusTone(item.status).label : '未评估'),
  score: hasNum(item.score) ? Number(item.score) : null,
  monitoring: !!item.monitoring,
  lastSample: (item.latest_sample && item.latest_sample.ts) || null,
})));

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
  incidents.value.forEach((it: any) => {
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

const versionRows = computed(() => {
  const items = (versionCompare.value && versionCompare.value.items) || [];
  return items.filter((it: any) => it && it.changed);
});
const versionMeta = computed(() => {
  const o = versionCompare.value || {};
  const s = o.summary || {};
  return { days: Number(o.days || 30), targets: Number(s.targets || 0), changed: Number(s.changed_targets || 0), truncated: !!o.truncated };
});
function versionDeltas(cmp: any): { label: string; text: string; tone: string }[] {
  if (!cmp) return [];
  const out: { label: string; text: string; tone: string }[] = [];
  const push = (label: string, value: unknown, unit: string, betterWhenPositive: boolean) => {
    if (!hasNum(value)) return;
    const num = Number(value);
    const sign = num > 0 ? '+' : '';
    const tone = num === 0 ? '' : ((num > 0) === betterWhenPositive ? 'ok' : 'bad');
    out.push({ label, text: `${sign}${fmtNum(num, 1)}${unit}`, tone });
  };
  push('成功率', cmp.success_rate_delta_pp, ' pp', true);
  push('TTFT P95', cmp.ttft_p95_ms_delta, ' ms', false);
  push('每卡吞吐', cmp.per_gpu_gen_tps_delta_pct, '%', true);
  push('命中率', cmp.actual_hit_rate_delta_pp, ' pp', true);
  return out;
}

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
    <PageHead title="运营报告" desc="面向模型运营工程师的只读汇总：SLA、可用性、异常趋势、容量摘要、模型版本对比与每日运营简报；指标口径随页展示，缺失不按 0 处理。">
      <template #actions>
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
        <Kpi label="目标在线率" :value="availability.pct === null ? null : fmtNum(availability.pct, 1)" unit="%"
          :tone="availability.pct === null ? '' : (availability.pct >= 99 ? 'ok' : (availability.pct >= 90 ? 'warn' : 'bad'))"
          tip="未离线目标数 ÷ 评估目标数（当前快照，不含历史样本）。" :sub="availability.total ? (availability.online + ' / ' + availability.total + ' 个目标在线 · 监测中 ' + availability.monitoring) : '暂无评估目标'" />
        <Kpi label="近 7 天新增异常" :value="incidentTrendTotal" unit="条" :tone="incidentTrendTotal > 0 ? 'warn' : 'ok'"
          tip="按异常首次发现时间统计的近 7 天新增数量。" sub="来源：异常记录（最多 200 条）" />
        <Kpi label="平均每卡吞吐" :value="capacityAvgPerGpu === null ? null : fmtNum(capacityAvgPerGpu, 1)" unit="t/s" tone=""
          tip="各目标最近一轮拨测每卡吞吐的算术平均。" :sub="capacityAvgPerGpu === null ? '暂无每卡吞吐样本' : '按目标最近一轮拨测计算'" />
      </div>

      <div class="card card-pad mb16" v-if="opsSummary">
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

      <div class="grid g2 mb12" style="align-items:start">
        <div class="card card-pad">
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

        <div class="card card-pad">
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

      <div class="card card-pad mb12">
        <SectionHead title="异常趋势" desc="近 7 天新增异常数量（按首次发现时间）" />
        <ChartBox v-if="incidentTrendOption" :option="incidentTrendOption" height="200px" />
        <EmptyState v-else title="近 7 天没有新增异常" desc="出现异常后，这里会显示按天分布的趋势。" />
      </div>

      <div class="card card-pad">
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

      <div class="card card-pad mt12">
        <SectionHead :title="'模型版本对比（近 ' + versionMeta.days + ' 天）'" desc="同一目标更换模型名后，按拨测记录对比各版本表现；成功率按请求加权，延迟与吞吐为各轮平均，缺失指标显示「—」">
          <template #actions>
            <span class="small muted">已切换版本的目标 {{ versionMeta.changed }} / {{ versionMeta.targets }} 个</span>
          </template>
        </SectionHead>
        <Callout v-if="versionMeta.truncated" tone="info" title="窗口内拨测记录超过 5000 条">
          仅统计最近 5000 条拨测记录，结论可能偏向近期版本。
        </Callout>
        <EmptyState v-if="!versionRows.length" title="近 30 天没有模型版本变化" desc="当同一目标切换模型名并完成拨测后，这里会自动对比新旧版本的成功率、TTFT 与每卡吞吐。" />
        <div v-else class="table-wrap">
          <table class="table dense">
            <thead>
              <tr><th>目标 / 模型版本</th><th>轮次 / 请求</th><th class="num">成功率</th><th class="num">TTFT P95</th><th class="num">每卡吞吐</th><th class="num">命中率</th><th>最近拨测</th></tr>
            </thead>
            <tbody>
              <template v-for="it in versionRows" :key="it.target_id">
                <tr v-for="(v, idx) in it.versions" :key="it.target_id + ':' + v.model_name">
                  <td>
                    <span :class="idx === 0 ? 'cell-strong' : 'small muted'">{{ it.target_name || it.target_id }}</span>
                    <span class="mono" style="margin-left:8px">{{ v.model_name }}</span>
                    <span style="margin-left:6px"><StBadge v-if="idx === 0" status="running" label="最新" /></span>
                  </td>
                  <td class="small">{{ v.rounds }} 轮<template v-if="v.requests !== null && v.requests !== undefined"> / {{ v.requests }} 请求</template></td>
                  <td class="num mono">{{ v.success_rate === null ? '—' : fmtNum(v.success_rate, 1) + '%' }}</td>
                  <td class="num mono">{{ v.ttft_p95_ms === null ? '—' : fmtMs(v.ttft_p95_ms) }}</td>
                  <td class="num mono">{{ v.per_gpu_gen_tps === null ? '—' : fmtNum(v.per_gpu_gen_tps, 1) + ' t/s' }}</td>
                  <td class="num mono">{{ v.actual_hit_rate === null ? '—' : fmtNum(v.actual_hit_rate, 1) + '%' }}</td>
                  <td class="small nowrap">{{ v.last_at ? fmtDateTime(v.last_at) : '—' }}</td>
                </tr>
                <tr v-if="it.comparison">
                  <td colspan="7" class="small muted">
                    最新「{{ it.comparison.latest_model }}」对比上一版本「{{ it.comparison.previous_model }}」：
                    <template v-if="versionDeltas(it.comparison).length">
                      <span v-for="d in versionDeltas(it.comparison)" :key="d.label" class="mono"
                            :style="{ marginLeft: '10px', color: d.tone === 'ok' ? 'var(--st-ok)' : (d.tone === 'bad' ? 'var(--st-bad)' : 'inherit') }">{{ d.label }} {{ d.text }}</span>
                    </template>
                    <template v-else>两版本均缺少可对比指标</template>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>
