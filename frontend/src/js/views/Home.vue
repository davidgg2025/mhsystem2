<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { NButton } from 'naive-ui';
import { api } from '../api';
import { Kpi, PageHead, SectionHead } from '../ui.js';
import { fmtTime } from '../utils';

const MODULES = [
  {
    key: 'dial',
    title: '拨测管理',
    tagline: '连通性 · 首 Token · 定时计划',
    desc: '手动拨测与定时计划相互独立：策略只保存参数、可复用于多个目标；留存拨测总览、记录、告警、数据分析与运营报告。',
    primary: { label: '进入拨测总览', hash: '#/history' },
    links: [
      { label: '拨测策略', hash: '#/dial-strategies' },
      { label: '拨测测试', hash: '#/dial-test' },
      { label: '拨测计划', hash: '#/dial-plans' },
      { label: '拨测记录', hash: '#/dial-records' },
      { label: '拨测告警', hash: '#/dial-alerts' },
      { label: '数据分析', hash: '#/dial-analysis' },
      { label: '运营报告', hash: '#/dial-operations' },
    ],
    icon: '<path d="M4 8h14m0 0-3-3m3 3-3 3M20 16H6m0 0 3-3m-3 3 3 3" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    key: 'stress',
    title: '压测管理',
    tagline: '并发容量 · 吞吐拐点 · 数据分析',
    desc: '以压测策略为中心，一键发起容量评估并自动按档位分流，定位最佳并发与吞吐拐点；独立留存任务记录、数据分析与运营报告。',
    primary: { label: '进入压测总览', hash: '#/reports' },
    links: [
      { label: '压测策略', hash: '#/stress-strategies' },
      { label: '执行压测', hash: '#/stress-run' },
      { label: '压测记录', hash: '#/stress-records' },
      { label: '数据分析', hash: '#/stress-analysis' },
      { label: '运营报告', hash: '#/stress-operations' },
    ],
    icon: '<path d="M3 17l4-6 3 3 4-7 3 4 4-6M3 21h18" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    key: 'monitor',
    title: '监测管理',
    tagline: '健康分 · 采样历史 · 异常闭环',
    desc: '常态监测输出健康分、五维评分依据、采样历史与事件时间线；监测告警独立处置，并支持监测数据分析与运营报告。',
    primary: { label: '进入监测总览', hash: '#/monitor' },
    links: [
      { label: '监测告警', hash: '#/monitor-alerts' },
      { label: '数据分析', hash: '#/monitor-analysis' },
      { label: '运营报告', hash: '#/monitor-operations' },
    ],
    icon: '<path d="M3 12h4l2-5 3 10 2-5h7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  },
];

const OPEN_INCIDENT_STATUSES = ['open', 'acknowledged', 'in_progress'];
const MONITOR_FILTER = ['degraded', 'warn', 'abnormal', 'unhealthy', 'offline'];
const STRESS_BAD = ['failed', 'circuit_open', 'interrupted'];
const STRESS_LABELS: Record<string, string> = {
  finished: '已完成', success: '已完成', running: '运行中', queued: '排队中',
  stopped: '已停止', failed: '失败', circuit_open: '熔断', interrupted: '中断',
};

function asList(res: any): any[] {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.items)) return res.items;
  return [];
}

const loading = ref(true);
const data = ref<any>({
  targets: [],
  monitor: [],
  running: null,
  pendingIncidents: [],
  dialsTotal: 0,
  lastDial: null,
  failedDials: [],
  failedDialsTotal: 0,
  stressTotal: 0,
  lastStress: null,
  stressTasks: [],
  stressBadTasks: [],
  stressBadTotal: 0,
});

async function load() {
  loading.value = true;
  // 各模块接口互不依赖：任一失败只降级对应部分，不影响整页
  const results: any[] = await Promise.allSettled([
    api.get<any>('/api/targets'),
    api.get<any>('/api/monitor/overview'),
    api.get<any>('/api/running'),
    api.get<any>('/api/incidents?status=open&limit=200'),
    api.get<any>('/api/incidents?status=acknowledged&limit=200'),
    api.get<any>('/api/incidents?status=in_progress&limit=200'),
    api.get<any>('/api/dials?limit=1&view=summary'),
    api.get<any>('/api/dials?limit=5&status=failed&view=summary'),
    api.get<any>('/api/stress/tasks?limit=10'),
    api.get<any>('/api/stress/tasks?limit=5&status=failed'),
    api.get<any>('/api/stress/tasks?limit=5&status=circuit_open'),
    api.get<any>('/api/stress/tasks?limit=5&status=interrupted'),
  ]);
  const val = (i: number) => (results[i].status === 'fulfilled' ? results[i].value : null);
  const targets = asList(val(0));
  const monitor = asList(val(1));
  const dialRes = val(6);
  const failedDialRes = val(7);
  const stressRes = val(8);
  const failedDials = asList(failedDialRes);
  const stressTasks = asList(stressRes);
  const pendingMap = new Map<string, any>();
  [val(3), val(4), val(5)].forEach((res) => {
    asList(res).forEach((item: any) => {
      if (item && item.id && OPEN_INCIDENT_STATUSES.includes(String(item.status || ''))) pendingMap.set(String(item.id), item);
    });
  });
  const badStressMap = new Map<string, any>();
  const badStressRes = [val(9), val(10), val(11)];
  badStressRes.forEach((res) => {
    asList(res).forEach((item: any) => {
      if (item && item.id && STRESS_BAD.includes(String(item.status || ''))) badStressMap.set(String(item.id), item);
    });
  });
  const stressBadTasks = Array.from(badStressMap.values())
    .sort((a: any, b: any) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const stressBadTotal = badStressRes.reduce((acc: number, res: any) => {
    if (!res) return acc;
    return acc + (typeof res.total === 'number' ? res.total : asList(res).length);
  }, 0);
  data.value = {
    targets,
    monitor,
    running: val(2) || null,
    pendingIncidents: Array.from(pendingMap.values()),
    dialsTotal: dialRes && typeof dialRes.total === 'number' ? dialRes.total : asList(dialRes).length,
    lastDial: asList(dialRes)[0] || null,
    failedDials,
    failedDialsTotal: failedDialRes && typeof failedDialRes.total === 'number' ? failedDialRes.total : failedDials.length,
    stressTotal: stressRes && typeof stressRes.total === 'number' ? stressRes.total : stressTasks.length,
    lastStress: stressTasks[0] || null,
    stressTasks,
    stressBadTasks,
    stressBadTotal,
  };
  loading.value = false;
}

onMounted(load);

// 监测未在后台运行时，有最新采样（如演示数据）也视为已监测过，避免统计归零
function hasLatestSample(m: any): boolean {
  return !!(m && m.latest_sample && m.latest_sample.ts);
}

const overview = computed(() => {
  const d = data.value;
  const targets = d.targets;
  const probed = targets.filter((t: any) => t.capabilities && t.capabilities.probed_at).length;
  const abnormal = targets.filter((t: any) => t.latest_dial && ['failed', 'partial'].includes(t.latest_dial.status)).length;
  const monitoringCount = d.monitor.filter((m: any) => m.monitoring).length;
  const sampledCount = d.monitor.filter((m: any) => hasLatestSample(m)).length;
  const covered = d.monitor.filter((m: any) => m.monitoring || hasLatestSample(m));
  const monitored = covered.length;
  const healthy = covered.filter((m: any) => ['healthy', 'ok'].includes(m.status)).length;
  const degraded = covered.filter((m: any) => MONITOR_FILTER.includes(String(m.status || ''))).length;
  const running = d.running || {};
  const stressActive = !!(running.stress && running.stress.active);
  const plansRunning = ((running.plans && running.plans.running) || []).length;
  const monitorRunningTargets = ((running.monitor && running.monitor.running_targets) || []).length;
  return {
    targets: targets.length,
    probed,
    abnormal,
    monitored,
    monitoringCount,
    sampledCount,
    healthy,
    degraded,
    stressActive,
    plansRunning,
    monitorRunningTargets,
    runningTotal: (stressActive ? 1 : 0) + plansRunning + monitorRunningTargets,
    openIncidents: d.pendingIncidents.length,
    failedDialsTotal: d.failedDialsTotal,
    stressBad: d.stressBadTotal,
    dialsTotal: d.dialsTotal,
    stressTotal: d.stressTotal,
  };
});

const pendingBySource = computed(() => {
  const pending = data.value.pendingIncidents;
  return {
    monitor: pending.filter((i: any) => i.source !== 'dial').length,
    dial: pending.filter((i: any) => i.source === 'dial').length,
  };
});

const alertHash = computed(() => {
  const p = pendingBySource.value;
  if (p.dial > p.monitor) return '#/dial-alerts?status=open';
  return '#/monitor-alerts?status=open';
});

const runningHash = computed(() => {
  const o = overview.value;
  if (o.stressActive) return '#/stress-run';
  if (o.plansRunning > 0) return '#/dial-plans';
  if (o.monitorRunningTargets > 0) return '#/monitor';
  return '#/dial-plans';
});

const monitorAttention = computed(() => data.value.monitor.filter(
  (m: any) => (m.monitoring || hasLatestSample(m)) && MONITOR_FILTER.includes(String(m.status || ''))
));

const todoStats = computed(() => {
  const o = overview.value;
  const p = pendingBySource.value;
  const failedCount = o.failedDialsTotal;
  const badStress = data.value.stressBadTasks[0];
  const stressHint = o.stressBad > 0 && badStress
    ? `${badStress.name || '压测任务'} · ${STRESS_LABELS[badStress.status] || badStress.status}（共 ${o.stressBad} 个）`
    : (o.stressTotal ? '压测任务状态正常' : '暂无压测任务');
  return [
    { key: 'alerts', label: '待处置告警', value: loading.value ? '—' : o.openIncidents,
      hint: o.openIncidents ? `监测 ${p.monitor} · 拨测 ${p.dial}` : '暂无待处置告警',
      tone: o.openIncidents > 0 ? 'is-bad' : '', hash: alertHash.value },
    { key: 'monitor', label: '监测待关注', value: loading.value ? '—' : o.degraded,
      hint: o.monitoringCount
        ? `监测中 ${o.monitoringCount} 个目标` + (o.sampledCount ? ` · 已有 ${o.sampledCount} 个目标采样` : '')
        : (o.sampledCount ? `已有 ${o.sampledCount} 个目标采样` : '尚未开始监测'),
      tone: o.degraded > 0 ? 'is-warn' : '', hash: '#/monitor' },
    { key: 'dial', label: '失败拨测', value: loading.value ? '—' : failedCount,
      hint: p.dial ? `拨测告警 ${p.dial} 条待处置` : (o.dialsTotal ? `累计 ${o.dialsTotal} 条拨测记录` : '暂无拨测记录'),
      tone: failedCount > 0 ? 'is-warn' : '', hash: failedCount > 0 ? '#/dial-records?status=failed' : '#/dial-records' },
    { key: 'stress', label: '压测异常', value: loading.value ? '—' : o.stressBad,
      hint: stressHint, tone: o.stressBad > 0 ? 'is-warn' : '', hash: '#/stress-records' },
    { key: 'running', label: '运行中', value: loading.value ? '—' : o.runningTotal,
      hint: `压测 ${o.stressActive ? '运行中' : '空闲'} · 计划 ${o.plansRunning} 个 · 监测 ${o.monitorRunningTargets} 个目标`,
      tone: '', hash: runningHash.value },
  ];
});

const todoItems = computed(() => {
  const list: any[] = [];
  data.value.pendingIncidents.forEach((item: any) => {
    const source = String(item.source || 'monitor');
    const critical = item.severity === 'critical';
    list.push({
      key: 'inc-' + item.id,
      tag: source === 'dial' ? '拨测告警' : '监测告警',
      tone: critical ? 'is-bad' : 'is-warn',
      rank: critical ? 0 : 1,
      action: '去处理',
      title: item.title || item.summary || '待处理异常',
      meta: `${item.target_name || '未指定目标'} · ${fmtTime(item.last_seen_at || item.updated_at || item.created_at || '')}`,
      hash: `${source === 'dial' ? '#/dial-alerts' : '#/monitor-alerts'}?id=${encodeURIComponent(item.id)}`,
    });
  });
  monitorAttention.value.forEach((item: any) => {
    const labels: Record<string, string> = { healthy: '健康', degraded: '亚健康', abnormal: '异常', offline: '离线', learning: '学习中' };
    const label = labels[item.status] || item.status_label || item.status || '待关注';
    const bad = ['abnormal', 'offline', 'unhealthy'].includes(String(item.status || ''));
    list.push({
      key: 'mon-' + item.target_id,
      tag: '监测待关注',
      tone: bad ? 'is-bad' : 'is-warn',
      rank: bad ? 2 : 3,
      action: '查看详情',
      title: `${item.target_name || '目标'} · ${label}`,
      meta: item.score != null ? `健康分 ${Number(item.score).toFixed(1)} · 点击查看采样` : '点击查看监测详情',
      hash: `#/monitor?target=${encodeURIComponent(item.target_id)}`,
    });
  });
  data.value.failedDials.forEach((item: any) => {
    list.push({
      key: 'dial-' + item.id,
      tag: '失败拨测',
      tone: 'is-warn',
      rank: 4,
      action: '查看记录',
      title: `${item.target_name || '目标'} · ${item.error_category || '拨测失败'}`,
      meta: `${item.error_message || '状态失败'} · ${fmtTime(item.created_at || '')}`,
      hash: `#/dial-records?open=${encodeURIComponent(item.id)}`,
    });
  });
  data.value.stressBadTasks.forEach((item: any) => {
    list.push({
      key: 'stress-' + item.id,
      tag: '压测异常',
      tone: 'is-warn',
      rank: 5,
      action: '查看任务',
      title: item.name || item.id || '压测任务',
      meta: `${STRESS_LABELS[item.status] || item.status || '异常'} · ${fmtTime(item.created_at || '')}`,
      hash: `#/stress-records?open=${encodeURIComponent(item.id)}`,
    });
  });
  return list.sort((a, b) => a.rank - b.rank).slice(0, 6);
});

const dialSub = computed(() => {
  const last = data.value.lastDial;
  if (!last) return '暂无拨测记录';
  const when = fmtTime(last.created_at || '');
  return `${last.target_name || '目标'}${when ? ' · ' + when : ''}`;
});

const stressSub = computed(() => {
  const last = data.value.lastStress;
  if (!last) return '暂无压测任务';
  return `${last.name || '压测任务'} · ${STRESS_LABELS[last.status] || last.status || '未知'}`;
});

const monitorSub = computed(() => {
  const o = overview.value;
  if (!o.monitored) return '尚未开始监测';
  return `健康 ${o.healthy} · 待关注 ${o.degraded} · 未监测 ${Math.max(0, o.targets - o.monitored)}`;
});

const monitorKpiLabel = computed(() => {
  const o = overview.value;
  return (!loading.value && !o.monitoringCount && o.sampledCount) ? '已采样目标' : '监测中';
});

const incidentSub = computed(() => {
  const p = pendingBySource.value;
  if (!p.monitor && !p.dial) return '暂无待处置告警';
  return `监测 ${p.monitor} · 拨测 ${p.dial}`;
});

const moduleMeta = computed(() => ({
  dial: {
    stat: data.value.dialsTotal,
    unit: '条拨测记录',
    hint: dialSub.value,
  },
  stress: {
    stat: data.value.stressTotal,
    unit: '个压测任务',
    hint: stressSub.value,
  },
  monitor: {
    stat: overview.value.monitored,
    unit: overview.value.monitoringCount ? '个目标监测中' : '个目标已有采样',
    hint: monitorSub.value,
  },
}));

function go(hash?: string) {
  if (hash) window.location.hash = hash;
}
</script>

<template>
  <div class="fade-in home-page">
    <PageHead title="工作台" desc="模型运营组件：本地单机、离线的模型运营工作台；拨测管理、压测管理、监测管理三个模块各自独立，入口、数据与报告互不混淆。">
      <template #actions>
        <n-button @click="go('#/targets')">管理模型目标</n-button>
        <n-button type="primary" @click="go('#/dial-test')">发起拨测</n-button>
      </template>
    </PageHead>

    <div class="card card-pad mb16 home-todo-card">
      <SectionHead title="今日运营待办" desc="汇总待处置告警、监测待关注、失败拨测、异常压测与运行中任务；点击直达对应模块页签">
        <template #actions>
          <n-button size="small" :loading="loading" @click="load">刷新</n-button>
        </template>
      </SectionHead>
      <div class="home-todo-grid">
        <button v-for="s in todoStats" :key="s.key" class="home-todo-stat" @click="go(s.hash)">
          <span class="home-todo-stat-label">{{ s.label }}</span>
          <span class="home-todo-stat-value" :class="s.tone">{{ s.value }}</span>
          <span class="home-todo-stat-hint" :title="s.hint">{{ s.hint }}</span>
        </button>
      </div>
      <div v-if="loading" class="skeleton" style="height:110px"></div>
      <div v-else-if="!todoItems.length" class="home-todo-empty">暂无待办事项，运营状态良好。</div>
      <div v-else class="home-todo-list">
        <button v-for="t in todoItems" :key="t.key" class="home-todo-item" :class="t.tone" @click="go(t.hash)">
          <span class="home-todo-tag" :class="t.tone">{{ t.tag }}</span>
          <span class="home-todo-main">
            <span class="home-todo-title">{{ t.title }}</span>
            <span class="home-todo-meta">{{ t.meta }}</span>
          </span>
          <span class="home-todo-action">{{ t.action }}</span>
          <span class="home-todo-arrow" aria-hidden="true">→</span>
        </button>
      </div>
    </div>

    <div class="kpi-grid mb16 home-kpis">
      <a class="home-kpi-link" href="#/targets" title="前往模型目标">
        <Kpi label="模型目标" :value="loading ? null : overview.targets" unit="个"
          :sub="'已探测 ' + overview.probed + ' · 最近拨测异常 ' + overview.abnormal"
          :tone="overview.abnormal > 0 ? 'warn' : ''" />
      </a>
      <a class="home-kpi-link" href="#/monitor" title="前往监测总览">
        <Kpi :label="monitorKpiLabel" :value="loading ? null : overview.monitored" unit="个"
          :sub="monitorSub" :tone="overview.degraded > 0 ? 'warn' : (overview.monitored ? 'ok' : '')" />
      </a>
      <a class="home-kpi-link" :href="alertHash" title="前往告警处置">
        <Kpi label="待处理告警" :value="loading ? null : overview.openIncidents" unit="个"
          :sub="incidentSub" :tone="overview.openIncidents > 0 ? 'bad' : 'ok'" />
      </a>
      <a class="home-kpi-link" href="#/reports" title="前往压测总览">
        <Kpi label="压测任务" :value="loading ? null : overview.stressTotal" unit="个"
          :sub="stressSub + (overview.stressBad ? ' · 异常 ' + overview.stressBad + ' 个' : '')"
          :tone="overview.stressBad > 0 ? 'warn' : ''" />
      </a>
    </div>

    <div v-if="!loading && overview.targets === 0" class="card card-pad home-onboard mb16">
      <SectionHead title="三步开始使用" desc="首次使用建议按顺序完成，全部数据仅保存在本机" />
      <div class="home-steps">
        <div class="home-step">
          <span class="home-step-num">1</span>
          <div class="home-step-body">
            <div class="home-step-title">登记模型服务</div>
            <div class="small muted">选择接入类型（vLLM / Ollama / OpenAI 等），填写 Base URL 与模型名。</div>
          </div>
          <n-button size="small" type="primary" @click="go('#/targets')">去登记</n-button>
        </div>
        <div class="home-step">
          <span class="home-step-num">2</span>
          <div class="home-step-body">
            <div class="home-step-title">配置策略并拨测</div>
            <div class="small muted">拨测策略只保存参数、可复用于多个目标；在拨测测试中选择目标与策略发起一轮拨测。</div>
          </div>
          <n-button size="small" @click="go('#/dial-test')">去拨测</n-button>
        </div>
        <div class="home-step">
          <span class="home-step-num">3</span>
          <div class="home-step-body">
            <div class="home-step-title">开启监测或发起压测</div>
            <div class="small muted">在监测管理开启常态监测，或在压测管理发起容量评估；异常会进入对应模块的告警页签。</div>
          </div>
          <n-button size="small" @click="go('#/monitor')">去监测</n-button>
        </div>
      </div>
    </div>

    <div class="home-module-grid">
      <div v-for="m in MODULES" :key="m.key" class="card card-pad home-module">
        <div class="home-module-head">
          <div class="home-module-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" v-html="m.icon"></svg>
          </div>
          <div style="min-width:0">
            <div class="home-module-title">{{ m.title }}</div>
            <div class="home-module-tagline">{{ m.tagline }}</div>
          </div>
        </div>
        <div class="home-module-stat">
          <span class="home-module-stat-value">{{ loading ? '—' : moduleMeta[m.key as 'dial' | 'stress' | 'monitor'].stat }}</span>
          <span class="home-module-stat-unit">{{ moduleMeta[m.key as 'dial' | 'stress' | 'monitor'].unit }}</span>
          <span class="home-module-stat-hint" :title="moduleMeta[m.key as 'dial' | 'stress' | 'monitor'].hint">{{ moduleMeta[m.key as 'dial' | 'stress' | 'monitor'].hint }}</span>
        </div>
        <p class="home-module-desc">{{ m.desc }}</p>
        <div class="home-module-actions">
          <n-button size="small" type="primary" @click="go(m.primary.hash)">{{ m.primary.label }}</n-button>
          <n-button v-for="l in m.links" :key="l.hash" size="small" quaternary @click="go(l.hash)">{{ l.label }}</n-button>
        </div>
      </div>
    </div>
  </div>
</template>
