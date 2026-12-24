const { ref, computed, onMounted } = window.Vue;
import { api } from '../api.js';
import { Kpi, PageHead, SectionHead, Callout } from '../ui.js';
import { fmtTime } from '../utils.js';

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

const PENDING_STATUSES = ['open', 'acknowledged', 'in_progress'];
const WATCH_STATUSES = ['degraded', 'abnormal', 'unhealthy', 'offline'];
const STRESS_BAD = ['failed', 'circuit_open', 'interrupted'];

const STATUS_LABELS = {
  finished: '已完成', success: '已完成', running: '运行中', queued: '排队中',
  stopped: '已停止', failed: '失败', circuit_open: '已熔断', interrupted: '已中断',
  pending: '待执行', cancelled: '已取消',
};

function asList(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.items)) return res.items;
  return [];
}

function shortTime(value) {
  const text = fmtTime(value || '');
  return text || '';
}

export const HomeView = {
  components: { Kpi, PageHead, SectionHead, Callout },
  setup() {
    const loading = ref(true);
    const data = ref({
      targets: [],
      monitor: [],
      monitorStatus: null,
      incidents: [],
      pendingIncidents: [],
      dialsTotal: 0,
      lastDial: null,
      failedDials: [],
      stressTotal: 0,
      lastStress: null,
      stressTasks: [],
      opsReport: null,
      loadErrors: [],
    });

    async function load() {
      loading.value = true;
      // 各模块接口互不依赖：任一失败只降级对应部分，不影响整页
      const results = await Promise.allSettled([
        api.get('/api/targets'),
        api.get('/api/monitor/overview'),
        api.get('/api/monitor/status'),
        api.get('/api/incidents?limit=30'),
        api.get('/api/dials?limit=1&view=summary'),
        api.get('/api/dials?limit=5&status=failed&view=summary'),
        api.get('/api/stress/tasks?limit=10'),
        api.get('/api/reports?limit=30'),
      ]);
      const pick = (i) => (results[i].status === 'fulfilled' ? results[i].value : null);
      const loadErrors = results
        .map((r, i) => (r.status === 'rejected' ? String(i) : ''))
        .filter(Boolean);

      const targetRes = pick(0);
      const monitorRes = pick(1);
      const statusRes = pick(2);
      const incidentRes = pick(3);
      const dialRes = pick(4);
      const failedDialRes = pick(5);
      const stressRes = pick(6);
      const reportRes = pick(7);

      const targets = asList(targetRes);
      const monitor = asList(monitorRes);
      const incidents = asList(incidentRes);
      const pendingIncidents = incidents.filter((inc) => PENDING_STATUSES.includes(String(inc.status || '')));
      const failedDials = asList(failedDialRes);
      const stressTasks = asList(stressRes);
      const reports = asList(reportRes);
      const opsReport = reports.find((r) => String(r.name || '').startsWith('mh-ops-')) || null;

      data.value = {
        targets,
        monitor,
        monitorStatus: statusRes || null,
        incidents,
        pendingIncidents,
        dialsTotal: (dialRes && typeof dialRes.total === 'number') ? dialRes.total : asList(dialRes).length,
        lastDial: dialRes ? asList(dialRes)[0] || null : null,
        failedDials,
        stressTotal: (stressRes && typeof stressRes.total === 'number') ? stressRes.total : stressTasks.length,
        lastStress: stressTasks[0] || null,
        stressTasks,
        opsReport,
        loadErrors,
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
      const watchTargets = d.monitor
        .filter((m) => WATCH_STATUSES.includes(String(m.status || '')))
        .sort((a, b) => String(a.status || '').localeCompare(String(b.status || '')));
      const runningStress = d.stressTasks.filter((t) => ['running', 'queued'].includes(String(t.status || '')));
      const badStress = d.stressTasks.filter((t) => STRESS_BAD.includes(String(t.status || '')));
      return {
        targets: targets.length,
        probed,
        abnormal,
        monitored,
        healthy,
        watchTargets,
        badStress,
        runningStress,
        monitorRunning: !!(d.monitorStatus && d.monitorStatus.running),
        pendingTotal: d.pendingIncidents.length,
        dialsTotal: d.dialsTotal,
        stressTotal: d.stressTotal,
      };
    });

    const alertHash = computed(() => {
      const monitorPending = data.value.pendingIncidents.filter((i) => String(i.source || '') !== 'dial').length;
      const dialPending = data.value.pendingIncidents.length - monitorPending;
      if (monitorPending > 0 || dialPending === 0) return '#/monitor-alerts?status=open';
      return '#/dial-alerts?status=open';
    });

    const todoItems = computed(() => {
      const items = [];
      data.value.pendingIncidents.forEach((inc) => {
        const source = String(inc.source || '');
        const isDial = source === 'dial';
        const when = shortTime(inc.last_seen_at || inc.updated_at || inc.created_at);
        items.push({
          key: 'inc:' + inc.id,
          title: '待处置告警 · ' + (inc.title || inc.summary || inc.kind || '异常'),
          sub: [inc.target_name || '', when].filter(Boolean).join(' · '),
          tone: ['critical', 'high'].includes(String(inc.severity || '')) ? 'bad' : 'warn',
          hash: (isDial ? '#/dial-alerts?id=' : '#/monitor-alerts?id=') + encodeURIComponent(inc.id),
        });
      });
      overview.value.watchTargets.forEach((m) => {
        const last = m.latest_sample && m.latest_sample.ts ? shortTime(m.latest_sample.ts) : '';
        items.push({
          key: 'mon:' + m.target_id,
          title: '监测待关注 · ' + (m.target_name || m.target_id),
          sub: [m.status_label || m.status || '', m.score === null || m.score === undefined ? '' : '健康分 ' + m.score, last].filter(Boolean).join(' · '),
          tone: ['abnormal', 'unhealthy', 'offline'].includes(String(m.status || '')) ? 'bad' : 'warn',
          hash: '#/monitor?target=' + encodeURIComponent(m.target_id),
        });
      });
      data.value.failedDials.forEach((d) => {
        items.push({
          key: 'dial:' + d.id,
          title: '最近失败拨测 · ' + (d.target_name || '未命名目标'),
          sub: [d.error_message || d.error_category || '拨测失败', shortTime(d.created_at)].filter(Boolean).join(' · '),
          tone: 'bad',
          hash: '#/history?open=' + encodeURIComponent(d.id),
        });
      });
      overview.value.badStress.forEach((t) => {
        items.push({
          key: 'stress:' + t.id,
          title: '压测任务异常 · ' + (t.name || '压测任务'),
          sub: [STATUS_LABELS[t.status] || t.status || '', t.target_name || '', shortTime(t.finished_at || t.started_at)].filter(Boolean).join(' · '),
          tone: String(t.status) === 'interrupted' ? 'warn' : 'bad',
          hash: '#/reports?open=' + encodeURIComponent(t.id),
        });
      });
      return items.slice(0, 8);
    });

    const dialSub = computed(() => {
      const last = data.value.lastDial;
      if (!last) return '暂无拨测记录';
      const when = shortTime(last.created_at || '');
      return `${last.target_name || '目标'}${when ? ' · ' + when : ''}`;
    });

    const stressSub = computed(() => {
      const last = data.value.lastStress;
      if (!last) return '暂无压测任务';
      return `${last.name || '压测任务'} · ${STATUS_LABELS[last.status] || last.status || '未知'}`;
    });

    const monitorSub = computed(() => {
      const o = overview.value;
      if (!o.monitored) return '尚未开始监测';
      return `健康 ${o.healthy} · 待关注 ${o.watchTargets.length} · 未监测 ${Math.max(0, o.targets - o.monitored)}`;
    });

    const moduleMeta = computed(() => ({
      dial: { stat: data.value.dialsTotal, unit: '条拨测记录', hint: dialSub.value },
      stress: { stat: data.value.stressTotal, unit: '个压测任务', hint: stressSub.value },
      monitor: { stat: overview.value.monitored, unit: '个目标监测中', hint: monitorSub.value },
    }));

    const reportSub = computed(() => {
      const r = data.value.opsReport;
      if (!r) return '暂无运营报告';
      return `${r.name}${r.modified_at ? ' · ' + shortTime(r.modified_at) : ''}`;
    });

    const runningCount = computed(() => {
      const o = overview.value;
      return o.runningStress.length + (o.monitorRunning ? 1 : 0);
    });

    const go = (hash) => { window.location.hash = hash; };

    return {
      MODULES, QUICK_LINKS, loading, data, overview, alertHash, todoItems,
      dialSub, stressSub, monitorSub, reportSub, runningCount, moduleMeta, go,
    };
  },
  template: `
  <div class="fade-in home-page">
    <PageHead title="工作台" desc="模型运营组件：辅助模型运营项目组日常工作的本地单机工作台；拨测、压测、监测三条链路相互独立，各模块概览与告警独立维护。">
      <template #actions>
        <button class="btn" @click="go('#/targets')">管理模型目标</button>
        <button class="btn btn-primary" @click="go('#/dial-management')">发起拨测</button>
      </template>
    </PageHead>

    <div class="card card-pad home-todo mb16">
      <SectionHead title="今日运营待办" desc="汇总待处置告警、监测待关注目标、最近失败拨测与异常压测任务；点击条目直达对应处置页">
        <template #actions>
          <button class="btn btn-sm btn-ghost" @click="load()" :disabled="loading">刷新</button>
        </template>
      </SectionHead>

      <div class="home-todo-stats">
        <button class="home-todo-stat" :class="{ 'is-bad': overview.pendingTotal > 0 }" @click="go(alertHash)">
          <span class="home-todo-stat-num">{{ loading ? '—' : overview.pendingTotal }}</span>
          <span class="home-todo-stat-label">待处置告警</span>
        </button>
        <button class="home-todo-stat" :class="{ 'is-warn': overview.watchTargets.length > 0 }" @click="go('#/monitor')">
          <span class="home-todo-stat-num">{{ loading ? '—' : overview.watchTargets.length }}</span>
          <span class="home-todo-stat-label">监测待关注</span>
        </button>
        <button class="home-todo-stat" :class="{ 'is-bad': data.failedDials.length > 0 }" @click="go('#/history')">
          <span class="home-todo-stat-num">{{ loading ? '—' : data.failedDials.length }}</span>
          <span class="home-todo-stat-label">最近失败拨测</span>
        </button>
        <button class="home-todo-stat" :class="{ 'is-ok': runningCount > 0 }" @click="go('#/stress')">
          <span class="home-todo-stat-num">{{ loading ? '—' : runningCount }}</span>
          <span class="home-todo-stat-label">运行中</span>
        </button>
        <button class="home-todo-stat" @click="go('#/operations')">
          <span class="home-todo-stat-num home-todo-stat-text">{{ loading ? '—' : (data.opsReport ? '已生成' : '暂无') }}</span>
          <span class="home-todo-stat-label">最近运营报告</span>
        </button>
      </div>

      <Callout v-if="data.loadErrors.length && !loading" tone="warn" title="部分数据加载失败" class="mt12">
        部分模块接口暂不可用，已降级展示其余内容；可点击右上角「刷新」重试。
      </Callout>

      <div v-if="loading" class="home-todo-empty small muted">正在汇总今日待办…</div>
      <div v-else-if="!todoItems.length" class="home-todo-empty">
        暂无待办事项，运营状态良好。
      </div>
      <div v-else class="home-todo-list">
        <button v-for="item in todoItems" :key="item.key" class="home-todo-item" :class="'is-' + item.tone" @click="go(item.hash)">
          <span class="home-todo-dot" aria-hidden="true"></span>
          <span class="home-todo-body">
            <span class="home-todo-title">{{ item.title }}</span>
            <span class="home-todo-sub">{{ item.sub || '点击查看详情' }}</span>
          </span>
          <span class="home-todo-arrow" aria-hidden="true">→</span>
        </button>
      </div>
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
            <div class="small muted">按需开启常态监测或压测容量评估，异常会进入对应模块告警处置。</div>
          </div>
          <button class="btn btn-sm" @click="go('#/monitor')">去监测</button>
        </div>
      </div>
    </div>

    <div class="kpi-grid mb16 home-kpis">
      <a class="home-kpi-link" :href="alertHash" title="前往告警处置">
        <Kpi label="待处置告警" :value="loading ? null : overview.pendingTotal" unit="个"
          :sub="'待处理异常与告警'" :tone="overview.pendingTotal > 0 ? 'bad' : 'ok'" />
      </a>
      <a class="home-kpi-link" href="#/monitor" title="前往监测总览">
        <Kpi label="监测中" :value="loading ? null : overview.monitored" unit="个"
          :sub="monitorSub" :tone="overview.watchTargets.length > 0 ? 'warn' : (overview.monitored ? 'ok' : '')" />
      </a>
      <a class="home-kpi-link" href="#/history" title="前往拨测总览">
        <Kpi label="拨测记录" :value="loading ? null : overview.dialsTotal" unit="条"
          :sub="dialSub" :tone="data.failedDials.length > 0 ? 'warn' : ''" />
      </a>
      <a class="home-kpi-link" href="#/reports" title="前往压测总览">
        <Kpi label="压测任务" :value="loading ? null : overview.stressTotal" unit="个" :sub="stressSub" />
      </a>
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
      <SectionHead title="其他入口" desc="基础配置与辅助工具">
        <template #actions>
          <span class="small muted" v-if="data.opsReport">最近报告：{{ reportSub }}</span>
        </template>
      </SectionHead>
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
