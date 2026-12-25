<script setup lang="ts">
import { ref } from 'vue';
import { NButton } from 'naive-ui';
import { PageHead } from '../ui.js';
import DialView from './Dial.vue';
import CalendarPlansView from './CalendarPlans.vue';

const props = defineProps<{ query?: Record<string, string> }>();

const activeTab = ref(props.query && props.query.tab === 'plans' ? 'plans' : 'strategies');

function setTab(tab: string) {
  activeTab.value = tab;
  const params = new URLSearchParams();
  params.set('tab', tab);
  if (props.query && props.query.focus) params.set('focus', props.query.focus);
  window.history.replaceState(null, '', '#/dial-management?' + params.toString());
}

function go(hash: string) {
  window.location.hash = hash;
}
</script>

<template>
  <div class="fade-in dial-management">
    <PageHead title="拨测任务" desc="以拨测策略库为中心管理拨测参数与定时计划，按生效时段自动执行；拨测设置与告警同属拨测模块。">
      <template #actions>
        <n-button size="small" quaternary @click="go('#/dial-alerts')">拨测告警</n-button>
        <n-button size="small" quaternary @click="go('#/dial-settings')">拨测设置</n-button>
      </template>
    </PageHead>
    <div class="page-tabs-bar">
      <div class="segmented page-tabs" role="tablist" aria-label="拨测任务页签">
        <button type="button" role="tab" :aria-selected="activeTab === 'strategies'" :class="{ active: activeTab === 'strategies' }" @click="setTab('strategies')">拨测策略</button>
        <button type="button" role="tab" :aria-selected="activeTab === 'plans'" :class="{ active: activeTab === 'plans' }" @click="setTab('plans')">拨测计划</button>
      </div>
    </div>
    <DialView v-if="activeTab === 'strategies'" embedded :query="query" />
    <CalendarPlansView v-else embedded :query="query" />
  </div>
</template>
