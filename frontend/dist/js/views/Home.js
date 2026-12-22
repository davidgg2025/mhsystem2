import { PageHead, SectionHead, Callout } from '../ui.js';

const MODULES = [
  {
    key: 'dial',
    title: '拨测',
    desc: '验证模型连通性、首 Token 延迟（TTFT）与缓存命中率；支持策略与定时计划，独立留存拨测历史与告警。',
    primary: { label: '进入拨测总览', hash: '#/history' },
    links: [
      { label: '拨测管理（策略 / 计划）', hash: '#/dial-management' },
      { label: '拨测告警', hash: '#/incidents?source=dial' },
    ],
  },
  {
    key: 'stress',
    title: '压测',
    desc: '单任务与参数矩阵容量评估，定位最佳并发与吞吐拐点；压测任务、报告与对比独立成链，不受拨测/监测影响。',
    primary: { label: '进入压测总览', hash: '#/reports' },
    links: [
      { label: '压测执行（单任务 / 任务组）', hash: '#/stress' },
    ],
  },
  {
    key: 'monitor',
    title: '监测',
    desc: '常态健康分、五维评分依据、采样历史与事件时间线；监测告警独立处置，不混入拨测告警。',
    primary: { label: '进入监测总览', hash: '#/monitor' },
    links: [
      { label: '监测告警处置', hash: '#/incidents?source=monitor' },
    ],
  },
];

const QUICK_LINKS = [
  { label: '模型目标', desc: '登记与探测 vLLM 服务，三个模块共用基础配置', hash: '#/targets' },
  { label: '模型体验', desc: '多轮对话与图片输入，人工验证模型响应', hash: '#/chat' },
  { label: '运营报告', desc: 'SLA、可用性、容量与模型版本对比，周报月报导出', hash: '#/operations' },
  { label: '时间日历', desc: '维护节假日与调休，查看工作时段', hash: '#/calendar' },
  { label: '设置', desc: '默认参数、告警推送、备份恢复与系统信息', hash: '#/settings' },
];

export const HomeView = {
  components: { PageHead, SectionHead, Callout },
  setup() {
    const go = (hash) => { window.location.hash = hash; };
    return { MODULES, QUICK_LINKS, go };
  },
  template: `
  <div class="fade-in">
    <PageHead title="工作台" desc="模型健康管理系统：拨测、压测、监测三条链路相互独立，各自拥有总览、告警与历史查询。">
    </PageHead>

    <Callout tone="info" title="三个模块独立运行">
      <div>压测运行时不会阻塞拨测计划，监测采样也不再受压测影响；各模块只读写自己的数据与告警。</div>
      <div class="mt8">
        <button class="btn btn-sm btn-primary" @click="go('#/targets')">登记模型目标</button>
      </div>
    </Callout>

    <div class="grid g2 mt16">
      <div v-for="m in MODULES" :key="m.key" class="card card-pad">
        <SectionHead :title="m.title" :desc="m.desc">
          <template #actions>
            <button class="btn btn-sm btn-primary" @click="go(m.primary.hash)">{{ m.primary.label }}</button>
          </template>
        </SectionHead>
        <div class="flex flex-wrap" style="gap:8px">
          <button v-for="l in m.links" :key="l.hash" class="btn btn-sm btn-ghost" @click="go(l.hash)">{{ l.label }}</button>
        </div>
      </div>
    </div>

    <div class="card card-pad mt16">
      <SectionHead title="其他入口" desc="基础配置与辅助工具">
      </SectionHead>
      <div class="grid g2">
        <div v-for="q in QUICK_LINKS" :key="q.hash" class="flex between" style="align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--border-soft);border-radius:10px">
          <div style="min-width:0">
            <div class="cell-strong">{{ q.label }}</div>
            <div class="small muted">{{ q.desc }}</div>
          </div>
          <button class="btn btn-sm" @click="go(q.hash)">进入</button>
        </div>
      </div>
    </div>
  </div>`,
};
