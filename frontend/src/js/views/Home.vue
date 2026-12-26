<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { NButton } from 'naive-ui';
import { api } from '../api';
import { Kpi, PageHead, SectionHead } from '../ui.js';
import { fmtTime } from '../utils';

const MODULES = [
  {
    key: 'dial',
    title: '拨测',
    tagline: '连通性 · 首 Token · 缓存命中',
    desc: '验证模型连通性、TTFT / TPOT 与缓存命中率；支持手动策略与定时计划，独立留存拨测历史与告警。',
    primary: { label: '进入拨测总览', hash: '#/history' },
    links: [
      { label: '拨测测试', hash: '#/dial-test' },
      { label: '拨测策略', hash: '#/dial-strategies' },
      { label: '拨测计划', hash: '#/dial-plans' },
      { label: '拨测告警', hash: '#/dial-alerts' },
    ],
    icon: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    key: 'stress',
    title: '压测',
    tagline: '并发容量 · 吞吐拐点 · 横向对比',
    desc: '单任务与参数矩阵容量评估，定位最佳并发与吞吐拐点；压测任务、报告与对比独立成链，不受拨测/监测影响。',
    primary: { label: '进入压测总览', hash: '#/reports' },
    links: [
      { label: '执行压测', hash: '#/stress-run' },
      { label: '压测策略', hash: '#/stress-strategies' },
      { label: '压测记录', hash: '#/stress-records' },
      { label: '数据分析', hash: '#/stress-analysis' },
    ],
    icon: '<path d="M3 17l4-6 3 3 4-7 3 4 4-6M3 21h18" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    key: 'monitor',
    title: '监测',
    tagline: '健康分 · 采样历史 · 异常闭环',
    desc: '常态健康分、五维评分依据、采样历史与事件时间线；监测告警独立处置，不混入拨测告警。',
    primary: { label: '进入监测总览', hash: '#/monitor' },
    links: [
      { label: '监测告警', hash: '#/monitor-alerts' },
      { label: '数据分析', hash: '#/monitor-analysis' },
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
  monitorStatus: null,
  incidents: [],
  incidentsOpenTotal: 0,
  pendingIncidents: [],
  dialsTotal: 0,
  lastDial: null,
  failedDials: [],
  stressTotal: 0,
  lastStress: null,
  stressTasks: [],
  lastOpsReport: null,
  openEvents: 0,
});

async function load() {
  loading.value = true;
  // 各模块接口互不依赖：任一失败只降级对应部分，不影响整页
  const results: any[] = await Promise.allSettled([
    api.get<any>('/api/targets'),
    api.get<any>('/api/monitor/overview'),
    api.get<any>('/api/monitor/status'),
    api.get<any>('/api/incidents?limit=30'),
    api.get<any>('/api/incidents?status=open&limit=1'),
    api.get<any>('/api/dials?limit=1&view=summary'),
    api.get<any>('/api/dials?limit=5&status=failed&view=summary'),
    api.get<any>('/api/stress/tasks?limit=10'),
    api.get<any>('/api/reports?limit=30'),
  ]);
  const val = (i: number) => (results[i].status === 'fulfilled' ? results[i].value : null);
  const targets = asList(val(0));
  const monitor = asList(val(1));
  const monitorStatus = val(2);
  const incidentRes = val(3);
  const openRes = val(4);
  const dialRes = val(5);
  const failedDialRes = val(6);
  const stressRes = val(7);
  const reportRes = val(8);
  const incidents = asList(incidentRes);
  const stressTasks = asList(stressRes);
  const reports = asList(reportRes);
  data.value = {
    targets,
    monitor,
    monitorStatus,
    incidents,
    incidentsOpenTotal: openRes && typeof openRes.total === 'number' ? openRes.total : asList(openRes).length,
    pendingIncidents: incidents.filter((item) => OPEN_INCIDENT_STATUSES.includes(String(item.status || ''))),
    dialsTotal: dialRes && typeof dialRes.total === 'number' ? dialRes.total : asList(dialRes).length,
    lastDial: asList(dialRes)[0] || null,
    failedDials: asList(failedDialRes),
    stressTotal: stressRes && typeof stressRes.total === 'number' ? stressRes.total : stressTasks.length,
    lastStress: stressTasks[0] || null,
    stressTasks,
    lastOpsReport: reports.find((item) => String(item.name || '').startsWith('mh-ops')) || reports[0] || null,
    openEvents: monitor.reduce((acc: number, item: any) => acc + ((item.open_events || []).length), 0),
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
  const monitorRunning = !!(d.monitorStatus && d.monitorStatus.running);
  const stressRunning = d.stressTasks.filter((t: any) => t.status === 'running').length;
  return {
    targets: targets.length,
    probed,
    abnormal,
    monitored,
    monitoringCount,
    sampledCount,
    healthy,
    degraded,
    monitorRunning,
    stressRunning,
    runningTotal: (monitorRunning ? 1 : 0) + stressRunning,
    openEvents: d.openEvents,
    openIncidents: d.incidentsOpenTotal || d.pendingIncidents.length,
    dialsTotal: d.dialsTotal,
    stressTotal: d.stressTotal,
  };
});

const alertHash = computed(() => {
  const pending = data.value.pendingIncidents;
  const monitorPending = pending.filter((i: any) => i.source !== 'dial').length;
  const dialPending = pending.filter((i: any) => i.source === 'dial').length;
  if (monitorPending > 0 || dialPending === 0) return '#/monitor-alerts?status=open';
  return '#/dial-alerts?status=open';
});

const monitorAttention = computed(() => data.value.monitor.filter(
  (m: any) => (m.monitoring || hasLatestSample(m)) && MONITOR_FILTER.includes(String(m.status || ''))
));

const todoStats = computed(() => {
  const o = overview.value;
  const failedCount = data.value.failedDials.length;
  const errCount = data.value.pendingIncidents.filter((i: any) => i.source === 'dial').length;
  const report = data.value.lastOpsReport;
  return [
    { key: 'alerts', label: '待处置告警', value: loading.value ? '—' : o.openIncidents, hint: '点击前往模块告警页', tone: o.openIncidents > 0 ? 'is-bad' : '', hash: alertHash.value },
    { key: 'monitor', label: '监测待关注', value: loading.value ? '—' : o.degraded,
      hint: o.monitoringCount
        ? `监测中 ${o.monitoringCount} 个目标` + (o.sampledCount ? ` · 已有 ${o.sampledCount} 个目标采样` : '')
        : (o.sampledCount ? `已有 ${o.sampledCount} 个目标采样` : '尚未开始监测'),
      tone: o.degraded > 0 ? 'is-warn' : '', hash: '#/monitor' },
    { key: 'dial', label: '最近失败拨测', value: loading.value ? '—' : failedCount, hint: errCount ? `拨测告警 ${errCount} 条待处置` : (o.dialsTotal ? `累计 ${o.dialsTotal} 条记录` : '暂无拨测记录'), tone: failedCount > 0 ? 'is-warn' : '', hash: '#/dial-records' },
    { key: 'running', label: '运行中', value: loading.value ? '—' : o.runningTotal, hint: `监测 ${o.monitorRunning ? '运行中' : '已停止'} · 压测 ${o.stressRunning} 个`, tone: '', hash: '#/monitor' },
    { key: 'report', label: '最近运营报告', value: loading.value ? '—' : (report ? '已有' : '暂无'), hint: report ? report.name : '可在各模块运营报告页生成简报', tone: '', hash: '#/dial-operations' },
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
  data.value.stressTasks.filter((t: any) => STRESS_BAD.includes(String(t.status || ''))).forEach((item: any) => {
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
  const o = overview.value;
  return `开放监测事件 ${o.openEvents} 条`;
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
    <PageHead title="工作台" desc="模型运营组件：辅助模型运营工程师日常工作的本地单机工作台；拨测、压测、监测三条链路相互独立。">
      <template #actions>
        <n-button @click="go('#/targets')">管理模型目标</n-button>
        <n-button type="primary" @click="go('#/dial-test')">发起拨测</n-button>
      </template>
    </PageHead>

    <div class="card card-pad mb16 home-todo-card">
      <SectionHead title="今日运营待办" desc="汇总待处置告警、监测待关注目标、最近失败拨测与异常压测；点击条目直达处置页">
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
          :sub="'已探测 ' + overview.probed + ' · 最近异常 ' + overview.abnormal"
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
        <Kpi label="压测任务" :value="loading ? null : overview.stressTotal" unit="个" :sub="stressSub" />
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
            <div class="home-step-title">探测并拨测</div>
            <div class="small muted">探测服务能力后发起一轮拨测，确认连通性与 TTFT。</div>
          </div>
          <n-button size="small" @click="go('#/dial-test')">去拨测</n-button>
        </div>
        <div class="home-step">
          <span class="home-step-num">3</span>
          <div class="home-step-body">
            <div class="home-step-title">开启健康监测</div>
            <div class="small muted">按需开启常态监测或压测容量评估，异常会进入告警处置。</div>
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
