const { ref, computed, onMounted } = window.Vue;
import { api } from '../api.js';
import { Kpi, PageHead, SectionHead } from '../ui.js';
import { fmtTime, fmtDateTime } from '../utils.js';

const MODULES = [
  {
    key: 'dial',
    title: '拨测',
    tagline: '连通性 · 首 Token · 缓存命中',
    desc: '验证模型连通性、TTFT / TPOT 与缓存命中率；支持手动策略与定时计划，独立留存拨测历史与告警。',
    primary: { label: '进入拨测总览', hash: '#/history' },
    links: [
      { label: '拨测任务 / 计划', hash: '#/dial-management' },
      { label: '拨测告警', hash: '#/dial-alerts' },
      { label: '拨测设置', hash: '#/dial-settings' },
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
      { label: '压测任务', hash: '#/stress' },
      { label: '压测对比', hash: '#/stress-compare' },
      { label: '压测设置', hash: '#/stress-settings' },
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
      { label: '监测设置', hash: '#/monitor-settings' },
    ],
    icon: '<path d="M3 12h4l2-5 3 10 2-5h7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  },
];

const QUICK_LINKS = [
  { label: '模型目标', desc: '登记与探测 OpenAI 兼容服务', hash: '#/targets' },
  { label: '模型体验', desc: '多轮对话与图片输入验证', hash: '#/chat' },
  { label: '运营报告', desc: 'SLA、可用性与版本对比', hash: '#/operations' },
  { label: '时间日历', desc: '节假日与工作时段配置', hash: '#/calendar' },
  { label: '系统设置', desc: '平台共性配置：通知、备份与清理', hash: '#/settings' },
];

const ACTIVE_INCIDENT_STATUSES = ['open', 'acknowledged', 'in_progress'];
const FAILED_STRESS_STATUSES = ['failed', 'circuit_open', 'interrupted'];

function asList(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.items)) return res.items;
  return [];
}

function totalOf(res, list) {
  return (res && typeof res.total === 'number') ? res.total : list.length;
}

function incidentHash(inc) {
  const base = inc && inc.source === 'dial' ? '#/dial-alerts' : '#/monitor-alerts';
  return `${base}?id=${encodeURIComponent(inc.id)}`;
}

export const HomeView = {
  components: { Kpi, PageHead, SectionHead },
  setup() {
    const loading = ref(true);
    const data = ref({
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
      // 各模块接口互不依赖：任一失败只降级对应数字，不影响整页
      const results = await Promise.allSettled([
        api.get('/api/targets'),
        api.get('/api/monitor/overview'),
        api.get('/api/monitor/status'),
        api.get('/api/incidents?limit=30'),
        api.get('/api/incidents?status=open&limit=1'),
        api.get('/api/dials?limit=1&view=summary'),
        api.get('/api/dials?limit=5&status=failed&view=summary'),
        api.get('/api/stress/tasks?limit=10'),
        api.get('/api/reports?limit=30'),
      ]);
      const val = (i) => (results[i].status === 'fulfilled' ? results[i].value : null);
      const targets = asList(val(0));
      const monitor = asList(val(1));
      const monitorStatus = val(2);
      const incRes = val(3);
      const openRes = val(4);
      const dialRes = val(5);
      const failedRes = val(6);
      const stressRes = val(7);
      const reportsRes = val(8);
      const incidents = asList(incRes);
      const pendingIncidents = incidents.filter((inc) => ACTIVE_INCIDENT_STATUSES.includes(inc.status));
      const failedDials = asList(failedRes);
      const stressTasks = asList(stressRes);
      const reportItems = asList(reportsRes);
      const lastOpsReport = reportItems.find((item) => /^mh-ops-/.test(String(item.name || ''))) || null;
      data.value = {
        targets,
        monitor,
        monitorStatus,
        incidents,
        incidentsOpenTotal: totalOf(openRes, pendingIncidents),
        pendingIncidents,
        dialsTotal: totalOf(dialRes, []),
        lastDial: asList(dialRes)[0] || null,
        failedDials,
        stressTotal: totalOf(stressRes, stressTasks),
        lastStress: asList(stressRes)[0] || null,
        stressTasks,
        lastOpsReport,
        openEvents: monitor.reduce((acc, item) => acc + ((item.open_events || []).length), 0),
      };
      loading.value = false;
    }

    onMounted(load);

    const overview = computed(() => {
      const d = data.value;
      const targets = d.targets;
      const probed = targets.filter((t) => t.capabilities && t.capabilities.probed_at).length;
      const abnormal = targets.filter((t) => t.latest_dial && ['failed', 'partial'].includes(t.latest_dial.status)).length;
      const monitored = d.monitor.filter((m) => m.monitoring).length;
      const healthy = d.monitor.filter((m) => m.monitoring && ['healthy', 'ok'].includes(m.status)).length;
      const degraded = d.monitor.filter((m) => m.monitoring && ['degraded', 'warn', 'abnormal', 'unhealthy', 'offline'].includes(m.status)).length;
      const monitorRunning = !!(d.monitorStatus && d.monitorStatus.running);
      const runningStress = d.stressTasks.filter((t) => ['running', 'queued'].includes(t.status)).length;
      return {
        targets: targets.length,
        probed,
        abnormal,
        monitored,
        healthy,
        degraded,
        monitorRunning,
        runningStress,
        openEvents: d.openEvents,
        openIncidents: d.pendingIncidents.length || d.incidentsOpenTotal,
        dialsTotal: d.dialsTotal,
        stressTotal: d.stressTotal,
      };
    });

    const monitorAlertCount = computed(() => data.value.pendingIncidents.filter((inc) => inc.source !== 'dial').length);
    const dialAlertCount = computed(() => data.value.pendingIncidents.filter((inc) => inc.source === 'dial').length);
    const alertHash = computed(() => {
      if (monitorAlertCount.value > 0 || dialAlertCount.value === 0) return '#/monitor-alerts?status=open';
      return '#/dial-alerts?status=open';
    });

    const todoItems = computed(() => {
      const d = data.value;
      const items = [];
      // 待处置异常（来源到各自模块告警页）
      d.pendingIncidents.slice(0, 5).forEach((inc) => {
        const sev = String(inc.severity || '').toLowerCase();
        const sourceLabel = inc.source === 'dial' ? '拨测告警' : '监测告警';
        const when = inc.last_seen_at || inc.updated_at || inc.created_at || '';
        items.push({
          key: `inc:${inc.id}`,
          tone: sev === 'critical' || sev === 'high' ? 'bad' : 'warn',
          title: `待处置异常 · ${inc.title || inc.summary || inc.kind || inc.id}`,
          desc: `${inc.target_name || '未知目标'} · ${sourceLabel}${inc.status === 'in_progress' ? ' · 处理中' : ''}`,
          time: when ? fmtTime(when) : '',
          hash: incidentHash(inc),
        });
      });
      // 监测异常/亚健康目标
      d.monitor
        .filter((m) => m.monitoring && ['degraded', 'warn', 'abnormal', 'unhealthy', 'offline'].includes(m.status))
        .slice(0, 3)
        .forEach((m) => {
          const bad = ['abnormal', 'unhealthy', 'offline'].includes(m.status);
          const sample = m.latest_sample || {};
          items.push({
            key: `mon:${m.target_id}`,
            tone: bad ? 'bad' : 'warn',
            title: `监测${m.status_label || m.status} · ${m.target_name || m.target_id}`,
            desc: `健康分 ${m.score == null ? '—' : Math.round(m.score)} · 开放事件 ${(m.open_events || []).length} 条`,
            time: fmtTime(sample.sampled_at || sample.ts || ''),
            hash: '#/monitor?target=' + encodeURIComponent(m.target_id),
          });
        });
      // 最近失败拨测
      d.failedDials.slice(0, 3).forEach((row) => {
        items.push({
          key: `dial:${row.id}`,
          tone: 'bad',
          title: `拨测失败 · ${row.target_name || row.target_id || '目标'}`,
          desc: String(row.error_message || row.error_category || '拨测未成功，请查看错误详情'),
          time: fmtTime(row.created_at || ''),
          hash: '#/history?open=' + encodeURIComponent(row.id),
        });
      });
      // 最近失败/熔断压测
      d.stressTasks
        .filter((t) => FAILED_STRESS_STATUSES.includes(t.status))
        .slice(0, 3)
        .forEach((task) => {
          items.push({
            key: `stress:${task.id}`,
            tone: 'bad',
            title: `压测${task.status === 'circuit_open' ? '熔断' : (task.status === 'interrupted' ? '中断' : '失败')} · ${task.name || task.id}`,
            desc: String(task.error_message || (task.status === 'circuit_open' ? '达到熔断条件，任务已自动停止' : '请查看任务详情与错误分类')),
            time: fmtTime(task.finished_at || task.updated_at || task.created_at || ''),
            hash: '#/reports?open=' + encodeURIComponent(task.id),
          });
        });
      return items.slice(0, 8);
    });

    const lastReportText = computed(() => {
      const r = data.value.lastOpsReport;
      if (!r) return '尚未生成运营简报/报告';
      return `${r.name || '运营报告'}${r.modified_at ? ' · ' + fmtDateTime(r.modified_at) : ''}`;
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
      const map = { finished: '已完成', success: '已完成', running: '运行中', stopped: '已停止', failed: '失败', queued: '排队中' };
      return `${last.name || '压测任务'} · ${map[last.status] || last.status || '未知'}`;
    });

    const monitorSub = computed(() => {
      const o = overview.value;
      if (!o.monitored) return '尚未开始监测';
      return `健康 ${o.healthy} · 待关注 ${o.degraded} · 未监测 ${Math.max(0, o.targets - o.monitored)}`;
    });

    const incidentSub = computed(() => {
      const o = overview.value;
      if (!o.openIncidents) return '当前没有待处理告警';
      if (monitorAlertCount.value || dialAlertCount.value) {
        return `监测 ${monitorAlertCount.value} · 拨测 ${dialAlertCount.value}`;
      }
      return `待处理 ${o.openIncidents} 条`;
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
        unit: '个目标监测中',
        hint: monitorSub.value,
      },
    }));

    const go = (hash) => { window.location.hash = hash; };

    return {
      MODULES, QUICK_LINKS, loading, data, overview, monitorAlertCount, dialAlertCount, alertHash,
      todoItems, lastReportText, dialSub, stressSub, monitorSub, incidentSub, moduleMeta, go, load,
    };
  },
  template: `
  <div class="fade-in home-page">
    <PageHead title="工作台" desc="模型运营组件：汇总待处理异常、监测异常、失败拨测/压测与运行状态，三条链路仍相互独立，点击即可进入对应模块处理。">
      <template #actions>
        <button class="btn" @click="load" :disabled="loading"><span v-if="loading" class="spinner"></span>刷新</button>
        <button class="btn" @click="go('#/targets')">管理模型目标</button>
        <button class="btn btn-primary" @click="go('#/dial-management')">发起拨测</button>
      </template>
    </PageHead>

    <section class="card card-pad mb16 home-todo">
      <SectionHead title="今日运营待办" desc="按待处置异常、监测异常、失败拨测与失败压测汇总；空表示当前无需处理。">
        <template #actions>
          <button class="btn btn-sm btn-ghost" @click="go('#/operations')">运营报告</button>
          <button class="btn btn-sm" @click="go('#/monitor-settings')">监测设置</button>
        </template>
      </SectionHead>
      <div class="home-todo-stats">
        <button class="home-todo-stat" :class="{ 'is-bad': overview.openIncidents > 0 }" @click="go(alertHash)">
          <span class="home-todo-stat-value">{{ loading ? '—' : overview.openIncidents }}</span>
          <span class="home-todo-stat-label">待处置告警</span>
        </button>
        <button class="home-todo-stat" :class="{ 'is-warn': overview.degraded > 0 }" @click="go('#/monitor')">
          <span class="home-todo-stat-value">{{ loading ? '—' : overview.degraded }}</span>
          <span class="home-todo-stat-label">监测待关注</span>
        </button>
        <button class="home-todo-stat" :class="{ 'is-bad': data.failedDials.length > 0 }" @click="go('#/history')">
          <span class="home-todo-stat-value">{{ loading ? '—' : data.failedDials.length }}</span>
          <span class="home-todo-stat-label">最近失败拨测</span>
        </button>
        <button class="home-todo-stat" :class="{ 'is-ok': overview.monitorRunning || overview.runningStress > 0 }" @click="go(overview.monitorRunning ? '#/monitor' : '#/reports')">
          <span class="home-todo-stat-value">{{ loading ? '—' : ((overview.monitorRunning ? 1 : 0) + overview.runningStress) }}</span>
          <span class="home-todo-stat-label">运行中（监测/压测）</span>
        </button>
        <div class="home-todo-stat home-todo-stat-static">
          <span class="home-todo-stat-value home-todo-stat-value-sm">{{ loading ? '—' : (data.lastOpsReport ? '已归档' : '未生成') }}</span>
          <span class="home-todo-stat-label">最近运营报告</span>
        </div>
      </div>
      <div v-if="loading" class="home-todo-empty small muted">正在汇总各模块待办…</div>
      <div v-else-if="!todoItems.length" class="home-todo-empty">
        <div class="home-todo-empty-title">当前没有待处理事项</div>
        <div class="small muted">可以查看运营报告，或按计划进行拨测/压测验证；异常出现时会自动出现在这里。</div>
        <div class="home-todo-empty-actions">
          <button class="btn btn-sm btn-primary" @click="go('#/dial-management')">发起拨测</button>
          <button class="btn btn-sm" @click="go('#/stress')">发起压测</button>
          <button class="btn btn-sm btn-ghost" @click="go('#/operations')">查看运营报告</button>
        </div>
      </div>
      <div v-else class="home-todo-list">
        <button v-for="item in todoItems" :key="item.key" class="home-todo-item" @click="go(item.hash)">
          <span class="home-todo-dot" :class="'is-' + item.tone"></span>
          <span class="home-todo-main">
            <span class="home-todo-title">{{ item.title }}</span>
            <span class="home-todo-desc">{{ item.desc }}</span>
          </span>
          <span class="home-todo-time">{{ item.time }}</span>
          <span class="home-todo-arrow" aria-hidden="true">→</span>
        </button>
      </div>
      <div class="home-todo-foot small muted">
        最近运营报告：{{ lastReportText }}
        <span class="home-todo-foot-sep">·</span>
        监测{{ overview.monitorRunning ? '运行中' : '未开启' }}
        <span v-if="overview.runningStress"> · 压测运行中 {{ overview.runningStress }} 个</span>
      </div>
    </section>

    <div class="kpi-grid mb16 home-kpis">
      <a class="home-kpi-link" href="#/targets" title="前往模型目标">
        <Kpi label="模型目标" :value="loading ? null : overview.targets" unit="个"
          :sub="'已探测 ' + overview.probed + ' · 最近异常 ' + overview.abnormal"
          :tone="overview.abnormal > 0 ? 'warn' : ''" />
      </a>
      <a class="home-kpi-link" href="#/monitor" title="前往监测总览">
        <Kpi label="监测中" :value="loading ? null : overview.monitored" unit="个"
          :sub="monitorSub" :tone="overview.degraded > 0 ? 'warn' : (overview.monitored ? 'ok' : '')" />
      </a>
      <a class="home-kpi-link" :href="alertHash" title="前往模块告警页处置">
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
          <button class="btn btn-sm btn-primary" @click="go('#/targets')">去登记</button>
        </div>
        <div class="home-step">
          <span class="home-step-num">2</span>
          <div class="home-step-body">
            <div class="home-step-title">探测并拨测</div>
            <div class="small muted">探测服务能力后发起一轮拨测，确认连通性与 TTFT。</div>
          </div>
          <button class="btn btn-sm" @click="go('#/dial-management')">去拨测</button>
        </div>
        <div class="home-step">
          <span class="home-step-num">3</span>
          <div class="home-step-body">
            <div class="home-step-title">开启健康监测</div>
            <div class="small muted">按需开启常态监测或压测容量评估，异常会进入告警处置。</div>
          </div>
          <button class="btn btn-sm" @click="go('#/monitor-settings')">去配置监测</button>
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
          <span class="home-module-stat-value">{{ loading ? '—' : moduleMeta[m.key].stat }}</span>
          <span class="home-module-stat-unit">{{ moduleMeta[m.key].unit }}</span>
          <span class="home-module-stat-hint" :title="moduleMeta[m.key].hint">{{ moduleMeta[m.key].hint }}</span>
        </div>
        <p class="home-module-desc">{{ m.desc }}</p>
        <div class="home-module-actions">
          <button class="btn btn-sm btn-primary" @click="go(m.primary.hash)">{{ m.primary.label }}</button>
          <button v-for="l in m.links" :key="l.hash" class="btn btn-sm btn-ghost" @click="go(l.hash)">{{ l.label }}</button>
        </div>
      </div>
    </div>

    <div class="card card-pad mt16">
      <SectionHead title="其他入口" desc="基础配置与辅助工具" />
      <div class="home-quick-grid">
        <button v-for="q in QUICK_LINKS" :key="q.hash" class="home-quick" @click="go(q.hash)">
          <span class="home-quick-label">{{ q.label }}</span>
          <span class="home-quick-desc">{{ q.desc }}</span>
          <span class="home-quick-arrow" aria-hidden="true">→</span>
        </button>
      </div>
    </div>
  </div>`,
};
