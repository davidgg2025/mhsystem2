<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue';
import { NButton, NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '../api';
import { toast } from '../store';
import { Modal, ConfirmDialog, EmptyState, LoadingBlock } from '../components.js';
import { StBadge, Kpi, PageHead, SectionHead, Callout, Drawer } from '../ui.js';
import { fmtTime, slotBadgeClass, errorText, strategySummary } from '../utils';

const props = defineProps<{ query?: Record<string, string>; embedded?: boolean }>();

const ALL_SLOTS = ['工作时段', '非工作时段', '节假日', '特殊工作日'];
const embedded = computed(() => !!props.embedded);
// 计划执行状态：统一走 StBadge 的语义色
const RUN_STATUS: Record<string, any> = {
  running: { label: '运行中', tone: 'running', kpi: '' },
  success: { label: '成功', tone: 'success', kpi: 'ok' },
  partial: { label: '部分成功', tone: 'partial', kpi: 'warn' },
  failed: { label: '失败', tone: 'failed', kpi: 'bad' },
  skipped: { label: '已跳过', tone: 'skipped', kpi: '' },
  missed: { label: '已错过', tone: 'missed', kpi: 'warn' },
  cancelled: { label: '已取消', tone: 'cancelled', kpi: '' },
  paused: { label: '已暂停', tone: 'offline', kpi: '' },
  resumed: { label: '已恢复', tone: 'running', kpi: '' },
};

function runStatusLabel(status: string): string {
  const hit = RUN_STATUS[status];
  return hit ? hit.label : (status || '—');
}
function runStatusTone(status: string): string {
  const hit = RUN_STATUS[status];
  return hit ? hit.tone : 'unknown';
}
function runStatusKpiTone(status: string): string {
  const hit = RUN_STATUS[status];
  return hit ? hit.kpi : '';
}
function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
function fmtLocalDate(d: Date): string {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
    + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

const loading = ref(true);
const plansError = ref('');
const refreshing = ref(false);
const currentSlot = ref('');
const targets = ref<any[]>([]);
const strategies = ref<any[]>([]);
const plans = ref<any[]>([]);
const formError = ref('');
const targetFilter = ref('');
// 行内操作防连点：planId -> 'toggle' | 'run'
const actionBusy = ref<Record<string, string>>({});

const planModal = reactive({ open: false, id: '', saving: false });
const runsDrawer = reactive<{ open: boolean; plan: any; items: any[]; total: number; loading: boolean; error: string; slot: string }>({ open: false, plan: null, items: [], total: 0, loading: false, error: '', slot: '' });
const delState = reactive<{ open: boolean; plan: any; loading: boolean }>({ open: false, plan: null, loading: false });
const planForm = reactive<any>({
  strategy_id: '',
  name: '',
  interval_sec: 60,
  target_ids: [],
  active_slots: [],
});

let pollTimer: any = null;

const strategyOptions = computed(() => strategies.value.map((s: any) => ({ label: s.name, value: s.id })));
const slotFilterOptions = [
  { label: '全部时段', value: '' },
  ...ALL_SLOTS.map((s) => ({ label: s, value: s })),
];

function applyTimeInfo(info: any) {
  if (info) currentSlot.value = info.time_slot || '';
}

// ---------------- 计划与策略 ----------------
async function loadTargets() {
  try {
    const res: any = await api.get('/api/targets');
    targets.value = res.items || [];
  } catch (e) {
    // 目标列表失败不阻塞页面
  }
}

async function loadStrategies() {
  try {
    const res: any = await api.get('/api/strategies');
    strategies.value = res.items || [];
  } catch (e) {
    // 策略列表失败不阻塞页面
  }
}

async function loadPlans() {
  try {
    const res: any = await api.get('/api/plans');
    plans.value = res.items || [];
    plansError.value = '';
    if (res && res.time) applyTimeInfo(res.time);
  } catch (e) {
    plansError.value = errorText(e);
  }
}

async function pollPlans() {
  try {
    const res: any = await api.get('/api/plans');
    plans.value = res.items || [];
    if (res && res.time) applyTimeInfo(res.time);
  } catch (e) {
    // 轮询失败静默
  }
}

async function refreshAll() {
  refreshing.value = true;
  try {
    await loadPlans();
  } finally {
    refreshing.value = false;
  }
}

function targetName(id: string): string {
  const found = targets.value.find((t: any) => t.id === id);
  return found ? found.name : '已删除目标';
}

const selectedStrategy = computed(() => strategies.value.find((s: any) => s.id === planForm.strategy_id) || null);
const filteredTargets = computed(() => {
  const keyword = String(targetFilter.value || '').trim().toLowerCase();
  if (!keyword) return targets.value;
  return targets.value.filter((t: any) =>
    String(t.name || '').toLowerCase().includes(keyword)
    || String(t.model || '').toLowerCase().includes(keyword)
    || String(t.base_url || '').toLowerCase().includes(keyword));
});
const selectedTargets = computed(() => planForm.target_ids.map((id: string) => {
  const found = targets.value.find((t: any) => t.id === id);
  return found || { id, name: '已删除目标 ' + String(id).slice(0, 6), model: '', missing: true };
}));

function toggleTarget(id: string) {
  const idx = planForm.target_ids.indexOf(id);
  if (idx >= 0) planForm.target_ids.splice(idx, 1);
  else planForm.target_ids.push(id);
}
function toggleTargetChecked(id: string, checked: boolean) {
  const idx = planForm.target_ids.indexOf(id);
  if (checked && idx < 0) planForm.target_ids.push(id);
  if (!checked && idx >= 0) planForm.target_ids.splice(idx, 1);
}
function selectAllFiltered() {
  filteredTargets.value.forEach((t: any) => {
    if (!planForm.target_ids.includes(t.id)) planForm.target_ids.push(t.id);
  });
}
function clearTargets() {
  planForm.target_ids = [];
}
function toggleSlot(slot: string) {
  const idx = planForm.active_slots.indexOf(slot);
  if (idx >= 0) planForm.active_slots.splice(idx, 1);
  else planForm.active_slots.push(slot);
}

const conflicts = computed(() => {
  if (!planForm.target_ids.length) return [];
  const selected = new Set(planForm.target_ids);
  return plans.value
    .filter((p: any) => p.enabled && p.id !== planModal.id)
    .map((p: any) => {
      const pTargets = p.target_ids || (p.target_id ? [p.target_id] : []);
      return { plan: p, overlap: pTargets.filter((id: string) => selected.has(id)) };
    })
    .filter((x: any) => x.overlap.length);
});
const conflictText = computed(() => conflicts.value.map((c: any) => {
  const names = c.overlap.map((id: string) => targetName(id)).join('、');
  const planName = c.plan.name || String(c.plan.id || '').slice(0, 8);
  return '模型「' + names + '」已在启用计划「' + planName + '」内';
}).join('；'));

const planRows = computed(() => plans.value.map((p: any) => {
  const pTargets = p.targets && p.targets.length
    ? p.targets
    : (p.target_ids || []).map((id: string) => ({ id, name: targetName(id) }));
  const slots = p.active_slots || [];
  const nowSlot = currentSlot.value;
  return {
    id: p.id,
    name: p.name,
    displayName: p.name || ('计划 ' + String(p.id || '').slice(0, 8)),
    strategyName: p.strategy_name || (p.strategy && p.strategy.name) || '—',
    concurrency: p.concurrency || 1,
    targets: pTargets,
    targetsPreview: pTargets.slice(0, 3),
    targetCount: pTargets.length,
    moreCount: Math.max(0, pTargets.length - 3),
    allTargetNames: pTargets.map((t: any) => t.name).join('、'),
    missingTargets: pTargets.filter((t: any) => t.missing).map((t: any) => t.name),
    scheduleText: '每 ' + (p.interval_sec || 0) + ' 秒',
    slots,
    enabled: !!p.enabled,
    running: !!p.running,
    stateLabel: p.enabled ? '启用中' : '已暂停',
    stateTone: p.enabled ? 'ok' : 'offline',
    nextRaw: p.next_run_at || '',
    nextText: p.next_run_at ? fmtTime(p.next_run_at) : '—',
    lastStatus: p.last_status || '',
    lastLabel: p.last_status ? runStatusLabel(p.last_status) : '—',
    lastTone: p.last_status ? runStatusTone(p.last_status) : 'unknown',
    lastKpiTone: p.last_status ? runStatusKpiTone(p.last_status) : '',
    lastError: p.last_error || '',
    lastRunAt: p.last_run_at || '',
    runCount: p.run_count || 0,
    missedCount: p.missed_count || 0,
    skippedCount: p.skipped_count || 0,
    outOfSlot: !!slots.length && !!nowSlot && !slots.includes(nowSlot),
    currentSlot: nowSlot,
  };
}));

// 同一模型出现在多个启用计划内时，就地给出冲突提示
const enabledConflicts = computed(() => {
  const seen = new Map<string, string>();
  const out: any[] = [];
  planRows.value.filter((r: any) => r.enabled).forEach((row: any) => {
    row.targets.forEach((t: any) => {
      if (seen.has(t.id)) {
        out.push({ targetId: t.id, targetName: t.name, a: seen.get(t.id), b: row.displayName });
      } else {
        seen.set(t.id, row.displayName);
      }
    });
  });
  return out;
});

const planKpis = computed(() => {
  const rows = planRows.value;
  const enabledRows = rows.filter((r: any) => r.enabled);
  const modelIds = new Set<string>();
  rows.forEach((r: any) => r.targets.forEach((t: any) => modelIds.add(t.id)));
  const nextRows = enabledRows.filter((r: any) => r.nextRaw).sort((a: any, b: any) => String(a.nextRaw).localeCompare(String(b.nextRaw)));
  const next = nextRows.length ? nextRows[0] : null;
  const recent = rows.filter((r: any) => r.lastRunAt).sort((a: any, b: any) => String(b.lastRunAt).localeCompare(String(a.lastRunAt)))[0] || null;
  return [
    {
      label: '计划总数',
      value: rows.length,
      unit: '个',
      sub: '启用 ' + enabledRows.length + ' · 暂停 ' + (rows.length - enabledRows.length),
      tone: '',
      tip: '当前已保存的拨测计划数量；启用中的计划才会参与调度。',
    },
    {
      label: '关联模型数',
      value: modelIds.size,
      unit: '个',
      sub: '共 ' + targets.value.length + ' 个模型目标',
      tone: '',
      tip: '所有计划关联的模型目标去重后的数量；同一模型最多出现在一个启用计划内。',
    },
    {
      label: '最近下次执行',
      value: next ? next.nextText : null,
      unit: '',
      sub: next ? next.displayName : '未提供（没有启用中的计划）',
      tone: '',
      tip: '所有启用计划中最早的下次执行时间，按本机本地时间显示。',
    },
    {
      label: '最近一次结果',
      value: recent ? recent.lastLabel : null,
      unit: '',
      sub: recent ? (recent.displayName + ' · ' + fmtTime(recent.lastRunAt)) : '未提供（暂无执行记录）',
      tone: recent ? recent.lastKpiTone : '',
      tip: '按最近一次实际执行时间排序的计划结果；失败标红、部分成功与错过标黄。',
    },
  ];
});

const nextRunPreview = computed(() => {
  const sec = Number(planForm.interval_sec);
  if (!(sec >= 5)) return '间隔需 ≥ 5 秒';
  let text = '预计下次执行：约 ' + fmtLocalDate(new Date(Date.now() + sec * 1000)) + '（每 ' + sec + ' 秒）';
  if (planForm.active_slots.length) {
    const current = currentSlot.value;
    text += '；仅在 ' + planForm.active_slots.join('、') + ' 生效';
    if (current) {
      const inSlot = planForm.active_slots.includes(current);
      text += '（当前「' + current + '」' + (inSlot ? '在生效时段内' : '不在生效时段，将自动跳过') + '）';
    }
  } else {
    text += '；全部时段生效';
  }
  return text;
});

function closePlan() {
  planModal.open = false;
  formError.value = '';
}

function openCreate() {
  planModal.id = '';
  planModal.open = true;
  formError.value = '';
  targetFilter.value = '';
  Object.assign(planForm, {
    strategy_id: strategies.value.length ? strategies.value[0].id : '',
    name: '',
    interval_sec: 60,
    target_ids: [],
    active_slots: [],
  });
}

function openEdit(row: any) {
  // 表格行是投影对象，编辑需回查原始计划以保留策略、目标与时段
  const p = plans.value.find((x: any) => x.id === row.id) || row;
  planModal.id = p.id;
  planModal.open = true;
  formError.value = '';
  targetFilter.value = '';
  Object.assign(planForm, {
    strategy_id: p.strategy_id || (p.strategy && p.strategy.id) || '',
    name: p.name || '',
    interval_sec: p.interval_sec || 60,
    target_ids: (p.target_ids || (p.target_id ? [p.target_id] : [])).slice(),
    active_slots: (p.active_slots || []).slice(),
  });
}

function validateForm(): string {
  if (!strategies.value.length) return '还没有拨测策略，请先到「拨测策略」页保存策略';
  if (!planForm.strategy_id) return '请选择拨测策略';
  if (!planForm.target_ids.length) return '请至少关联一个模型目标';
  if (conflicts.value.length) return '模型目标冲突：' + conflictText.value;
  if (!(Number(planForm.interval_sec) >= 5)) return '周期间隔最小为 5 秒';
  return '';
}

async function submitPlan() {
  formError.value = validateForm();
  if (formError.value) {
    toast(formError.value, 'warn', 5000);
    return;
  }
  planModal.saving = true;
  try {
    const payload: any = {
      strategy_id: planForm.strategy_id,
      target_ids: planForm.target_ids.slice(),
      interval_sec: Number(planForm.interval_sec),
      active_slots: planForm.active_slots.slice(),
      mode: 'interval',
    };
    if (planForm.name) payload.name = planForm.name;
    if (planModal.id) await api.put('/api/plans/' + planModal.id, payload);
    else await api.post('/api/plans', payload);
    toast(planModal.id ? '计划已更新并重新计算下次执行' : '计划已创建并开始调度');
    planModal.open = false;
    await loadPlans();
  } catch (e) {
    formError.value = errorText(e);
    toast(formError.value, 'error', 6000);
  } finally {
    planModal.saving = false;
  }
}

async function togglePlan(p: any) {
  if (actionBusy.value[p.id]) return;
  actionBusy.value[p.id] = 'toggle';
  try {
    if (p.enabled) {
      await api.post('/api/plans/' + p.id + '/pause', {});
      toast('计划已暂停');
    } else {
      await api.post('/api/plans/' + p.id + '/resume', {});
      toast('计划已恢复');
    }
    await loadPlans();
  } catch (e) {
    toast(errorText(e), 'error', 5000);
  } finally {
    delete actionBusy.value[p.id];
  }
}

async function runNow(p: any) {
  if (actionBusy.value[p.id]) return;
  actionBusy.value[p.id] = 'run';
  try {
    await api.post('/api/plans/' + p.id + '/run-now', {});
    toast('已触发一次执行');
    await loadPlans();
  } catch (e) {
    toast(errorText(e), 'error', 5000);
  } finally {
    delete actionBusy.value[p.id];
  }
}

function askDelete(p: any) {
  delState.open = true;
  delState.plan = p;
}

async function confirmDelete() {
  if (!delState.plan) return;
  delState.loading = true;
  try {
    await api.del('/api/plans/' + delState.plan.id);
    toast('计划已删除');
    delState.open = false;
    await loadPlans();
  } catch (e) {
    toast(errorText(e), 'error', 5000);
  } finally {
    delState.loading = false;
  }
}

async function openRuns(p: any) {
  runsDrawer.open = true;
  runsDrawer.plan = p;
  runsDrawer.items = [];
  runsDrawer.total = 0;
  runsDrawer.slot = '';
  runsDrawer.error = '';
  await loadRuns();
}

async function loadRuns() {
  if (!runsDrawer.plan) return;
  runsDrawer.loading = true;
  runsDrawer.error = '';
  try {
    const res: any = await api.get('/api/plans/' + runsDrawer.plan.id + '/runs?limit=100');
    runsDrawer.items = res.items || [];
    runsDrawer.total = res.total || 0;
  } catch (e) {
    runsDrawer.items = [];
    runsDrawer.total = 0;
    runsDrawer.error = errorText(e);
  } finally {
    runsDrawer.loading = false;
  }
}

function closeRuns() {
  runsDrawer.open = false;
  runsDrawer.plan = null;
  runsDrawer.items = [];
  runsDrawer.error = '';
}

const runRows = computed(() => {
  let list = runsDrawer.items;
  if (runsDrawer.slot) list = list.filter((r: any) => r.time_slot === runsDrawer.slot);
  return list.map((r: any) => ({
    id: r.id || (r.scheduled_at + '-' + r.status),
    targetName: r.target_name || targetName(r.target_id),
    status: r.status,
    statusLabel: runStatusLabel(r.status),
    statusTone: runStatusTone(r.status),
    scheduledAt: r.scheduled_at,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    reason: r.reason || '',
    concurrency: r.concurrency || 1,
    timeSlot: r.time_slot || '',
    dialRecordId: r.dial_record_id || '',
  }));
});

function goDial() {
  window.location.hash = '#/dial';
}

onMounted(async () => {
  try {
    await Promise.all([loadTargets(), loadStrategies(), loadPlans()]);
  } finally {
    loading.value = false;
  }
  pollTimer = setInterval(pollPlans, 20000);
});

onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer);
});
</script>

<template>
  <div class="fade-in">
    <div v-if="embedded" class="embedded-toolbar">
      <n-button :loading="refreshing" :disabled="refreshing" @click="refreshAll">刷新</n-button>
      <n-button type="primary" @click="openCreate">新建计划</n-button>
    </div>
    <PageHead v-else title="拨测计划" desc="配置拨测策略的定时计划：一个计划选择一个策略并关联多个模型目标，可限定生效时段；支持暂停恢复、错过不补、重启接续。时间均为本机本地时间。">
      <template #actions>
        <n-button :loading="refreshing" :disabled="refreshing" @click="refreshAll">刷新</n-button>
        <n-button type="primary" @click="openCreate">新建计划</n-button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="4" /></div>

    <template v-else>
      <div>
        <div class="kpi-grid mb8">
          <Kpi v-for="k in planKpis" :key="k.label" v-bind="k" />
        </div>
        <div class="small muted mb16">口径：统计基于当前已保存的计划；「—」表示暂无对应数据，不等于 0。</div>

        <Callout v-if="plansError" tone="bad" title="计划列表加载失败" class="mb16">
          <div>{{ plansError }}</div>
          <div class="mt8">建议：确认本机服务仍在运行后重试；若持续失败请刷新页面。</div>
          <n-button size="small" class="mt8" @click="loadPlans">重试</n-button>
        </Callout>

        <Callout v-if="enabledConflicts.length" tone="warn" title="检测到模型冲突" class="mb16">
          <div v-for="c in enabledConflicts" :key="c.targetId + c.a + c.b">模型「{{ c.targetName }}」同时出现在启用计划「{{ c.a }}」与「{{ c.b }}」中；同一模型最多属于一个启用计划，请暂停其中一个。</div>
        </Callout>

        <div class="card card-pad">
          <SectionHead title="计划列表" desc="突出下次执行时间、生效时段、关联模型数与最近状态；跳过与失败原因就地展示" />

          <EmptyState v-if="!planRows.length && !plansError" title="还没有拨测计划" desc="新建计划后，系统会按固定间隔对关联的多个模型执行拨测策略并记录结果。">
            <n-button type="primary" @click="openCreate">新建计划</n-button>
          </EmptyState>

          <div v-else-if="planRows.length" class="table-wrap">
            <table class="table plans-table" aria-label="拨测计划列表">
              <thead>
                <tr>
                  <th>计划 / 策略</th><th>关联模型</th><th>调度</th><th>生效时段</th><th>状态</th>
                  <th>下次执行</th><th>最近状态</th><th class="actions-col"></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in planRows" :key="p.id">
                  <td data-label="计划 / 策略">
                    <div class="cell-strong truncate" :title="p.displayName">{{ p.displayName }}</div>
                    <div class="small muted meta truncate" :title="p.strategyName + ' · 并发 ' + p.concurrency">{{ p.strategyName }} · 并发 {{ p.concurrency }}</div>
                  </td>
                  <td data-label="关联模型">
                    <div class="small" style="font-weight:600">{{ p.targetCount }} 个模型</div>
                    <div class="chips">
                      <span v-for="t in p.targetsPreview" :key="t.id" class="badge badge-muted truncate" :title="t.name" style="font-weight:500;max-width:100%">{{ t.name }}</span>
                      <span v-if="p.moreCount" class="badge badge-info" :title="p.allTargetNames">+{{ p.moreCount }}</span>
                    </div>
                    <div class="small" v-if="p.missingTargets.length" style="color:var(--st-bad)">已删除目标：{{ p.missingTargets.join('、') }}</div>
                  </td>
                  <td data-label="调度" class="small mono nowrap">{{ p.scheduleText }}</td>
                  <td data-label="生效时段">
                    <div class="chips" v-if="p.slots.length">
                      <span v-for="s in p.slots" :key="s" class="badge badge-teal" style="font-weight:500">{{ s }}</span>
                    </div>
                    <span v-else class="small muted">全部时段</span>
                    <div class="small" v-if="p.enabled && p.outOfSlot" style="color:var(--st-warn)">当前「{{ p.currentSlot }}」不在生效时段，本轮将跳过</div>
                  </td>
                  <td data-label="状态">
                    <div class="flex" style="gap:5px;flex-wrap:wrap">
                      <StBadge :status="p.stateTone" :label="p.stateLabel" />
                      <StBadge v-if="p.running" status="running" label="运行中" />
                    </div>
                  </td>
                  <td data-label="下次执行" class="small mono nowrap">{{ p.nextText }}<span v-if="!p.nextRaw" class="muted"> 未提供</span></td>
                  <td data-label="最近状态">
                    <StBadge v-if="p.lastStatus" :status="p.lastTone" :label="p.lastLabel" />
                    <span v-else class="muted small nowrap">— 未提供</span>
                    <div class="small truncate" v-if="p.lastError" :title="p.lastError" style="color:var(--st-warn);max-width:220px">原因：{{ p.lastError }}</div>
                    <div class="small muted mono" v-if="p.lastRunAt">上次执行 {{ fmtTime(p.lastRunAt) }}</div>
                  </td>
                  <td class="actions-col" data-label="操作">
                    <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:nowrap">
                      <n-button size="small" quaternary :loading="actionBusy[p.id] === 'toggle'" :disabled="!!actionBusy[p.id]" @click="togglePlan(p)">{{ p.enabled ? '暂停' : '恢复' }}</n-button>
                      <n-button size="small" quaternary :loading="actionBusy[p.id] === 'run'" :disabled="p.running || !!actionBusy[p.id]" @click="runNow(p)">立即执行</n-button>
                      <details class="adv target-more plan-more">
                        <summary>更多</summary>
                        <div class="adv-body flex flex-wrap" style="gap:6px">
                          <n-button size="small" @click="openRuns(p)" title="查看执行历史与运行统计">历史</n-button>
                          <n-button size="small" @click="openEdit(p)">编辑</n-button>
                          <n-button size="small" type="error" @click="askDelete(p)">删除</n-button>
                        </div>
                      </details>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </template>

    <Modal v-if="planModal.open" :title="planModal.id ? '编辑拨测计划' : '新建拨测计划'"
      :subtitle="planModal.id ? '保存后立即按新配置重新计算下次执行时间' : '选择拨测策略、关联多个模型目标并限定生效时段'" size="modal-wide" @close="closePlan">
      <div class="flex-col" style="gap:14px">
        <Callout v-if="!strategies.length" tone="warn" title="还没有拨测策略">
          <div>请先到「拨测策略」页完成一次拨测并保存策略，再回来创建计划。</div>
          <n-button size="small" class="mt8" @click="goDial">前往拨测策略 →</n-button>
        </Callout>

        <div class="form-grid">
          <div class="form-row">
            <label>拨测策略 <span style="color:var(--danger)">*</span></label>
            <div class="flex" style="gap:8px">
              <n-select style="flex:1;min-width:0" v-model:value="planForm.strategy_id" :options="strategyOptions" placeholder="请选择拨测策略" />
              <n-button size="small" @click="goDial" title="前往拨测策略页管理">管理策略</n-button>
            </div>
            <span v-if="selectedStrategy" class="form-hint">{{ strategySummary(selectedStrategy) }}</span>
            <span v-else class="form-hint">策略只包含拨测参数，不绑定具体模型</span>
          </div>
          <div class="form-row">
            <label>计划名称</label>
            <n-input v-model:value="planForm.name" maxlength="80" placeholder="留空则按「模型名 + 策略」自动命名" />
          </div>
        </div>

        <div class="form-grid">
          <div class="form-row">
            <label>执行间隔（秒，≥5）</label>
            <n-input-number v-model:value="planForm.interval_sec" :min="5" :input-props="{ 'aria-label': '执行间隔（秒）' }" />
            <span class="form-hint">按上一轮结束时刻 + 间隔触发；单轮内按关联模型依次执行</span>
          </div>
          <div class="form-row">
            <label>生效时段</label>
            <div class="flex flex-wrap" style="gap:6px">
              <n-button v-for="slot in ALL_SLOTS" :key="slot" size="small"
                :type="planForm.active_slots.includes(slot) ? 'primary' : 'default'" @click="toggleSlot(slot)">{{ slot }}</n-button>
              <n-button v-if="planForm.active_slots.length" size="small" quaternary @click="planForm.active_slots = []">清空（全部时段）</n-button>
            </div>
            <span class="form-hint">不选择任意时段 = 全部时段生效；当前「{{ currentSlot || '—' }}」，不在生效时段时本轮旁路跳过并记录最近状态</span>
          </div>
        </div>

        <div class="form-row">
          <label>关联模型目标 <span style="color:var(--danger)">*</span> <span class="small muted" style="font-weight:400">已选 {{ planForm.target_ids.length }} / 共 {{ targets.length }} 个</span></label>
          <div class="target-picker">
            <div class="target-picker-toolbar">
              <n-input v-model:value="targetFilter" placeholder="搜索模型名称 / 模型名 / 地址" style="flex:1;min-width:160px" />
              <n-button size="small" @click="selectAllFiltered">全选当前列表</n-button>
              <n-button size="small" quaternary @click="clearTargets">清空已选</n-button>
            </div>
            <div v-if="selectedTargets.length" class="chips" style="padding:0 2px">
              <span v-for="t in selectedTargets" :key="t.id" class="badge" :class="t.missing ? 'badge-danger' : 'badge-info'">
                {{ t.name }}
                <n-button size="tiny" text class="chip-x" @click="toggleTarget(t.id)" title="移除">×</n-button>
              </span>
            </div>
            <div v-if="!filteredTargets.length" class="small muted" style="padding:6px 2px">没有匹配的模型目标</div>
            <div v-else class="target-picker-list">
              <label v-for="t in filteredTargets" :key="t.id" class="target-option" :class="{ selected: planForm.target_ids.includes(t.id) }">
                <n-checkbox :checked="planForm.target_ids.includes(t.id)" @update:checked="(v: boolean) => toggleTargetChecked(t.id, v)" />
                <span class="target-option-main">
                  <span class="target-option-name">{{ t.name }}</span>
                  <span class="target-option-sub">{{ t.model }} · {{ t.base_url }}</span>
                </span>
              </label>
            </div>
          </div>
          <span class="form-hint">一个计划可关联多个模型，调度时按选择顺序逐个执行；同一模型最多出现在一个启用中的计划内</span>
        </div>

        <Callout :tone="conflicts.length || formError ? 'bad' : 'info'" :title="conflicts.length ? '模型目标冲突' : (formError ? '无法保存' : '')">
          <span v-if="conflicts.length">{{ conflictText }}，请先暂停冲突计划或移除对应模型。</span>
          <span v-else-if="formError">{{ formError }}</span>
          <span v-else>{{ nextRunPreview }}</span>
        </Callout>
      </div>
      <template #footer>
        <n-button :disabled="planModal.saving" @click="closePlan">取消</n-button>
        <n-button type="primary" :loading="planModal.saving" @click="submitPlan">{{ planModal.id ? '保存修改' : '创建计划' }}</n-button>
      </template>
    </Modal>

    <Drawer v-if="runsDrawer.open" title="计划执行历史" size="wide"
      :subtitle="runsDrawer.plan ? (runsDrawer.plan.displayName + ' · ' + runsDrawer.plan.strategyName + ' · ' + runsDrawer.plan.targetCount + ' 个模型') : ''"
      @close="closeRuns">
      <div v-if="runsDrawer.plan" class="meta mb12">运行 {{ runsDrawer.plan.runCount }} · 错过 {{ runsDrawer.plan.missedCount }} · 跳过 {{ runsDrawer.plan.skippedCount }}</div>
      <div class="flex between flex-wrap mb12" style="gap:10px">
        <div class="small muted">共 {{ runsDrawer.total }} 条，展示最近 100 条<template v-if="runsDrawer.slot">（当前筛选 {{ runRows.length }} 条）</template></div>
        <n-select style="width:150px" v-model:value="runsDrawer.slot" :options="slotFilterOptions" />
      </div>
      <div v-if="runsDrawer.loading"><LoadingBlock :rows="4" /></div>
      <Callout v-else-if="runsDrawer.error" tone="bad" title="执行历史加载失败">
        <div>{{ runsDrawer.error }}</div>
        <div class="mt8">建议：确认计划仍然存在后重试。</div>
        <n-button size="small" class="mt8" @click="loadRuns">重试</n-button>
      </Callout>
      <EmptyState v-else-if="!runRows.length" title="暂无执行记录" desc="计划启用并到达执行时间后，这里会记录每一轮的状态与原因。" />
      <div v-else class="table-wrap">
        <table class="table dense">
          <thead>
            <tr><th>目标</th><th>状态</th><th>计划时间</th><th>实际开始</th><th>结束</th><th>原因</th><th class="num">并发</th><th>时间标签</th><th>拨测记录</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in runRows" :key="r.id">
              <td class="small nowrap">{{ r.targetName }}</td>
              <td><StBadge :status="r.statusTone" :label="r.statusLabel" /></td>
              <td class="small mono nowrap">{{ fmtTime(r.scheduledAt) }}</td>
              <td class="small mono nowrap">{{ r.startedAt ? fmtTime(r.startedAt) : '— 未提供' }}</td>
              <td class="small mono nowrap">{{ r.finishedAt ? fmtTime(r.finishedAt) : '— 未提供' }}</td>
              <td class="small" style="max-width:240px;white-space:normal">{{ r.reason || '—' }}</td>
              <td class="num small">{{ r.concurrency }}</td>
              <td><span class="badge" :class="slotBadgeClass(r.timeSlot)" v-if="r.timeSlot">{{ r.timeSlot }}</span><span v-else class="muted small">—</span></td>
              <td class="small mono">{{ r.dialRecordId ? r.dialRecordId.slice(0, 10) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <template #footer>
        <n-button type="primary" @click="closeRuns">关闭</n-button>
      </template>
    </Drawer>

    <ConfirmDialog v-if="delState.open" title="删除拨测计划" danger :loading="delState.loading" confirm-text="确认删除"
      :message="delState.plan ? ('确定删除计划「' + (delState.plan.name || delState.plan.id.slice(0, 8)) + '」吗？删除后不再调度，历史执行记录会保留。') : ''"
      @cancel="delState.open = false" @confirm="confirmDelete" />
  </div>
</template>
