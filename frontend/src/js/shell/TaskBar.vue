<script setup lang="ts">
import { ref, computed } from 'vue';
import { api } from '../api';
import { store, toast } from '../store';
import { fmtDuration } from '../utils';
import StBadge from '../ui/StBadge.vue';

const props = withDefaults(defineProps<{
  running?: Record<string, any> | null;
  go: (key: string, query?: Record<string, any>) => void;
}>(), {
  running: null,
});

const cancelling = ref('');

const stressItems = computed<any[]>(() => {
  const r = props.running || {};
  const s = r.stress || {};
  const list: any[] = Array.isArray(s.stress) ? s.stress.slice() : [];
  if (s.group && !list.length) {
    const g = s.group;
    const children = (g.children || g.items || []).filter((c: any) => c.status === 'running');
    list.push({
      id: g.id,
      kind: 'group',
      name: g.name || '任务组',
      target_name: g.target_name,
      progress_pct: g.progress_pct,
      elapsed_sec: g.elapsed_sec,
      success_rate: g.success_rate,
      extra: children.length ? `子任务 ${children.length} 个运行中` : '',
    });
  }
  return list;
});

const planItems = computed<any[]>(() => {
  const p = (props.running || {}).plans || {};
  return p.running || [];
});

const monitorCount = computed(() => {
  const m = (props.running || {}).monitor;
  if (!m) return 0;
  return (m.running_targets || []).length;
});

const total = computed(() => stressItems.value.length + planItems.value.length + (monitorCount.value ? 1 : 0));

async function cancelTask(item: any) {
  if (cancelling.value) return;
  cancelling.value = item.id;
  try {
    await api.post(`/api/stress/tasks/${item.id}/cancel`);
    toast('已请求取消，任务将在 2 秒内停止', 'warn');
  } catch (e) {
    toast((e as { message?: string } | null)?.message || '取消失败', 'error');
  } finally {
    cancelling.value = '';
  }
}

async function cancelPlan(item: any) {
  const planId = item && item.plan_id;
  if (!planId || cancelling.value) return;
  cancelling.value = `plan:${planId}`;
  try {
    await api.post(`/api/plans/${planId}/cancel`, {
      mode: 'stop_round',
      reason: '从后台任务条停止本轮',
      operator: 'local',
    });
    toast('已停止该计划当前轮次，计划保持启用', 'warn');
  } catch (e) {
    toast((e as { message?: string } | null)?.message || '停止失败', 'error');
  } finally {
    cancelling.value = '';
  }
}

function toggle() {
  store.taskbarCollapsed = !store.taskbarCollapsed;
}
</script>

<template>
  <div v-if="total" class="taskbar" :class="{ collapsed: store.taskbarCollapsed }">
    <div class="taskbar-handle" @click="toggle" role="button" tabindex="0" @keydown.enter="toggle" @keydown.space.prevent="toggle">
      <span class="pulse-dot"></span>
      <span class="tb-title">后台任务 {{ total }}</span>
      <span v-if="stressItems.length">压测 {{ stressItems.length }}</span>
      <span v-if="planItems.length">计划拨测 {{ planItems.length }}</span>
      <span v-if="monitorCount">监测 {{ monitorCount }}</span>
      <span class="tb-spacer"></span>
      <span>{{ store.taskbarCollapsed ? '展开' : '收起' }}</span>
    </div>
    <div class="taskbar-body" v-show="!store.taskbarCollapsed">
      <div v-for="t in stressItems" :key="t.id" class="tb-item">
        <div class="tb-main">
          <div class="tb-name">
            <StBadge status="running" :label="t.kind === 'group' ? '任务组' : '压测'" />
            <span>{{ t.name || '未命名任务' }}</span>
          </div>
          <div class="tb-meta">
            {{ t.target_name || '—' }}
            <template v-if="t.elapsed_sec !== undefined && t.elapsed_sec !== null"> · 已运行 {{ fmtDuration(t.elapsed_sec) }}</template>
            <template v-if="t.success_rate !== undefined && t.success_rate !== null"> · 成功率 {{ t.success_rate }}%</template>
            <template v-if="t.extra"> · {{ t.extra }}</template>
          </div>
        </div>
        <div class="tb-progress" v-if="t.progress_pct !== null && t.progress_pct !== undefined">
          <div class="progress"><div class="progress-bar" :style="{ width: t.progress_pct + '%' }"></div></div>
          <div class="tb-meta" style="text-align:right;margin-top:4px">{{ t.progress_pct }}%</div>
        </div>
        <button class="btn" @click="go('stress')">查看</button>
        <button class="btn" @click="cancelTask(t)" :disabled="cancelling === t.id">取消</button>
      </div>
      <div v-for="p in planItems" :key="p.run_id || p.plan_id" class="tb-item">
        <div class="tb-main">
          <div class="tb-name">
            <StBadge status="running" label="计划拨测" />
            <span>{{ p.plan_name || p.plan_id }}</span>
          </div>
          <div class="tb-meta">{{ p.target_name || '多模型轮次' }}</div>
        </div>
        <button class="btn" @click="go('dial-management', { tab: 'plans' })">查看</button>
        <button class="btn" @click="cancelPlan(p)" :disabled="cancelling === 'plan:' + p.plan_id">停止本轮</button>
      </div>
      <div v-if="monitorCount" class="tb-item">
        <div class="tb-main">
          <div class="tb-name">
            <StBadge status="ok" label="常态监测" />
            <span>{{ monitorCount }} 个目标监测中</span>
          </div>
          <div class="tb-meta">按固定间隔采样 /health 与 /metrics</div>
        </div>
        <button class="btn" @click="go('monitor')">查看</button>
      </div>
    </div>
  </div>
</template>
