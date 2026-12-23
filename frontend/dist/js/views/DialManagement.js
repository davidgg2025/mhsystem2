import { PageHead } from '../ui.js';
import { DialView } from './Dial.js';
import { CalendarPlansView } from './CalendarPlans.js';

const { ref } = window.Vue;

// 页签条由两个已嵌入的子视图共用：各自渲染命令栏（页签 + 本页操作），避免跨组件移动 DOM
const DialTabs = {
  props: { active: { type: String, default: 'strategies' } },
  emits: ['select'],
  template: `
    <div class="segmented page-tabs" role="tablist" aria-label="拨测任务页签">
      <button type="button" role="tab" :aria-selected="active === 'strategies'" :class="{ active: active === 'strategies' }" @click="$emit('select', 'strategies')">拨测策略</button>
      <button type="button" role="tab" :aria-selected="active === 'plans'" :class="{ active: active === 'plans' }" @click="$emit('select', 'plans')">拨测计划</button>
    </div>
  `,
};

export const DialManagementView = {
  components: { PageHead, DialView, CalendarPlansView, DialTabs },
  props: { query: { type: Object, default: () => ({}) } },
  setup(props) {
    const activeTab = ref(props.query && props.query.tab === 'plans' ? 'plans' : 'strategies');

    function setTab(tab) {
      activeTab.value = tab;
      const params = new URLSearchParams();
      params.set('tab', tab);
      if (props.query && props.query.focus) params.set('focus', props.query.focus);
      window.history.replaceState(null, '', '#/dial-management?' + params.toString());
    }

    return { activeTab, setTab };
  },
  template: `
  <div class="fade-in dial-management">
    <PageHead title="拨测任务" desc="管理拨测策略与定时计划，按生效时段自动执行；拨测设置与告警同属拨测模块。" />
    <DialView v-if="activeTab === 'strategies'" embedded :query="query">
      <template #tabs><DialTabs :active="activeTab" @select="setTab" /></template>
    </DialView>
    <CalendarPlansView v-else embedded :query="query">
      <template #tabs><DialTabs :active="activeTab" @select="setTab" /></template>
    </CalendarPlansView>
  </div>
  `,
};

