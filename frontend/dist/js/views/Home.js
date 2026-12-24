const { ref, computed, onMounted } = window.Vue;
import { api } from '../api.js';
import { Kpi, PageHead, SectionHead, StBadge } from '../ui.js';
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

function asList(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.items)) return res.items;
  return [];
}

export const HomeView = {
  components: { Kpi, PageHead, SectionHead, StBadge },
  setup() {
    const loading = ref(true);
    const data = ref({
      targets: [],
      monitor: [],
      incidentsTotal: 0,
      dialsTotal: 0,
      lastDial: null,
      stressTotal: 0,
      lastStress: null,
      openEvents: 0,
    });

    async function load() {
      loading.value = true;
      // 各模块接口互不依赖：任一失败只降级对应数字，不影响整页
      const [t, mo, inc, dials, stress] = await Promise.allSettled([
        api.get('/api/targets'),
        api.get('/api/monitor/overview'),
        api.get('/api/incidents?status=open&limit=1'),
        api.get('/api/dials?limit=1&view=summary'),
        api.get('/api/stress/tasks?limit=1'),
      ]);
      const targets = t.status === 'fulfilled' ? asList(t.value) : [];
      const monitor = mo.status === 'fulfilled' ? asList(mo.value) : [];
      const incRes = inc.status === 'fulfilled' ? inc.value : null;
      const dialRes = dials.status === 'fulfilled' ? dials.value : null;
      const stressRes = stress.status === 'fulfilled' ? stress.value : null;
      data.value = {
        targets,
        monitor,
        incidentsTotal: (incRes && typeof incRes.total === 'number') ? incRes.total : asList(incRes).length,
        dialsTotal: (dialRes && typeof dialRes.total === 'number') ? dialRes.total : asList(dialRes).length,
        lastDial: dialRes ? asList(dialRes)[0] || null : null,
        stressTotal: (stressRes && typeof stressRes.total === 'number') ? stressRes.total : asList(stressRes).length,
        lastStress: stressRes ? asList(stressRes)[0] || null : null,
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
      const degraded = d.monitor.filter((m) => m.monitoring && ['degraded', 'warn', 'abnormal', 'unhealthy'].includes(m.status)).length;
      return {
        targets: targets.length,
        probed,
        abnormal,
        monitored,
        healthy,
        degraded,
        openEvents: d.openEvents,
        openIncidents: d.incidentsTotal,
        dialsTotal: d.dialsTotal,
        stressTotal: d.stressTotal,
      };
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
      if (o.openIncidents > 0) return `待处理 ${o.openIncidents} 条 · 点击进入告警中心`;
      return o.openEvents > 0 ? `监测未闭环事件 ${o.openEvents} 条` : '当前无待处理告警';
    });

    const attentionItems = computed(() => {
      const o = overview.value;
      const items = [];
      if (o.openIncidents > 0) {
        items.push({
          key: 'incidents', status: 'failed', badge: '待处理',
          title: `${o.openIncidents} 条告警尚未闭环`,
          desc: '认领、处置、静默或填写关闭原因',
          hash: '#/incidents?status=open', action: '处理告警',
        });
      }
      if (o.degraded > 0) {
        items.push({
          key: 'monitor', status: 'warn', badge: '关注',
          title: `${o.degraded} 个目标处于亚健康或异常`,
          desc: '查看健康分依据、阈值对比与事件时间线',
          hash: '#/monitor', action: '查看监测',
        });
      }
      if (o.abnormal > 0) {
        items.push({
          key: 'dials', status: 'warn', badge: '关注',
          title: `${o.abnormal} 个目标最近一次拨测异常`,
          desc: '核对成功率、TTFT 与错误分类',
          hash: '#/history', action: '查看拨测',
        });
      }
      return items;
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
      MODULES, QUICK_LINKS, loading, data, overview, dialSub, stressSub, monitorSub, incidentSub, attentionItems, moduleMeta, go,
    };
  },
  template: `
  <div class="fade-in home-page">
    <PageHead title="工作台" desc="模型健康管理系统：拨测、压测、监测三条链路相互独立，各自拥有总览、告警与历史查询。">
      <template #actions>
        <button class="btn" @click="go('#/targets')">管理模型目标</button>
        <button class="btn btn-primary" @click="go('#/dial-management')">发起拨测</button>
      </template>
    </PageHead>

    <section class="home-hero">
      <div class="home-hero-main">
        <div class="home-hero-kicker">LLM OPS WORKBENCH</div>
        <div class="home-hero-title">让每一次模型调用，都有据可查</div>
        <p class="home-hero-desc">统一登记 vLLM、SGLang、Ollama、OpenAI、DeepSeek 等 OpenAI 兼容推理服务，在一个本地工作台完成连通性拨测、容量压测与常态健康监测。</p>
        <div class="home-hero-actions">
          <button class="btn btn-primary" @click="go('#/targets')">＋ 登记模型目标</button>
          <button class="btn" @click="go('#/stress')">发起压测</button>
          <button class="btn btn-ghost" @click="go('#/monitor')">查看健康监测</button>
        </div>
      </div>
      <div class="home-hero-side">
        <div class="home-hero-chip"><span class="pulse-dot"></span>数据仅保存在本机</div>
        <div class="home-hero-metrics">
          <div class="home-hero-metric">
            <span class="home-hero-metric-label">模型目标</span>
            <span class="home-hero-metric-value">{{ loading ? '—' : overview.targets }}</span>
          </div>
          <div class="home-hero-metric">
            <span class="home-hero-metric-label">监测中</span>
            <span class="home-hero-metric-value">{{ loading ? '—' : overview.monitored }}</span>
          </div>
          <div class="home-hero-metric">
            <span class="home-hero-metric-label">待处理告警</span>
            <span class="home-hero-metric-value" :class="{ 'is-bad': overview.openIncidents > 0 }">{{ loading ? '—' : overview.openIncidents }}</span>
          </div>
        </div>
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
      <a class="home-kpi-link" href="#/incidents?status=open" title="前往告警处置">
        <Kpi label="待处理告警" :value="loading ? null : overview.openIncidents" unit="个"
          :sub="incidentSub" :tone="overview.openIncidents > 0 ? 'bad' : 'ok'" />
      </a>
      <a class="home-kpi-link" href="#/reports" title="前往压测总览">
        <Kpi label="压测任务" :value="loading ? null : overview.stressTotal" unit="个" :sub="stressSub" />
      </a>
    </div>

    <div v-if="!loading && attentionItems.length" class="card card-pad mb16">
      <SectionHead title="需要关注" desc="根据当前告警、监测状态与最近拨测自动汇总；处理完成后会从列表消失" />
      <div class="flex-col" style="gap:10px">
        <div v-for="it in attentionItems" :key="it.key" class="flex between" style="gap:12px;align-items:center;flex-wrap:wrap">
          <div class="flex" style="gap:8px;align-items:center;min-width:0;flex:1">
            <StBadge :status="it.status" :label="it.badge" />
            <span class="cell-strong">{{ it.title }}</span>
            <span class="small muted">{{ it.desc }}</span>
          </div>
          <button class="btn btn-sm" @click="go(it.hash)">{{ it.action }}</button>
        </div>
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
            <div class="small muted">按需开启常态监测或压测容量评估，异常会进入告警处置。</div>
          </div>
          <button class="btn btn-sm" @click="go('#/monitor')">去监测</button>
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
