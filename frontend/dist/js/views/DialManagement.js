import { PageHead } from '../ui.js';
import { DialView } from './Dial.js';
import { CalendarPlansView } from './CalendarPlans.js';

const { ref } = window.Vue;

export const DialManagementView = {
  components: { PageHead, DialView, CalendarPlansView },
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
    <PageHead title="拨测管理" desc="配置拨测策略，关联模型并按计划自动执行。" />
    <div class="page-tabs-bar">
      <div class="segmented page-tabs" role="tablist" aria-label="拨测管理页签">
        <button type="button" role="tab" :aria-selected="activeTab === 'strategies'" :class="{ active: activeTab === 'strategies' }" @click="setTab('strategies')">拨测策略</button>
        <button type="button" role="tab" :aria-selected="activeTab === 'plans'" :class="{ active: activeTab === 'plans' }" @click="setTab('plans')">拨测计划</button>
      </div>
    </div>
    <DialView v-if="activeTab === 'strategies'" embedded :query="query" />
    <CalendarPlansView v-else embedded :query="query" />
  </div>
  `,
};

