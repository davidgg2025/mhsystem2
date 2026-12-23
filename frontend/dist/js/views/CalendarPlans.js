const { ref, reactive, computed, onMounted, onBeforeUnmount } = window.Vue;
import { api } from '../api.js';
import { toast } from '../store.js';
import { Modal, ConfirmDialog, EmptyState, LoadingBlock } from '../components.js';
import { StBadge, Kpi, PageHead, SectionHead, Callout, Drawer } from '../ui.js';
import { fmtTime, slotBadgeClass, errorText } from '../utils.js';

const ALL_SLOTS = ['工作时段', '非工作时段', '节假日', '特殊工作日'];
// 计划执行状态：统一走 StBadge 的语义色
const RUN_STATUS = {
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

function runStatusLabel(status) {
  const hit = RUN_STATUS[status];
  return hit ? hit.label : (status || '—');
}
function runStatusTone(status) {
  const hit = RUN_STATUS[status];
  return hit ? hit.tone : 'unknown';
}
function runStatusKpiTone(status) {
  const hit = RUN_STATUS[status];
  return hit ? hit.kpi : '';
}
function pad2(n) {
  return String(n).padStart(2, '0');
}
function fmtLocalDate(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
    + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

export const CalendarPlansView = {
  components: { Modal, ConfirmDialog, EmptyState, LoadingBlock, StBadge, Kpi, PageHead, SectionHead, Callout, Drawer },
  props: { query: { type: Object, default: () => ({}) }, embedded: { type: Boolean, default: false } },
  setup(props) {
    const loading = ref(true);
    const plansError = ref('');
    const refreshing = ref(false);
    const currentSlot = ref('');
    const targets = ref([]);
    const strategies = ref([]);
    const plans = ref([]);
    const formError = ref('');
    const targetFilter = ref('');

    const planModal = reactive({ open: false, id: '', saving: false });
    const runsDrawer = reactive({ open: false, plan: null, items: [], total: 0, loading: false, error: '', slot: '' });
    const delState = reactive({ open: false, plan: null, loading: false });
    const planForm = reactive({
      strategy_id: '',
      name: '',
      interval_sec: 60,
      target_ids: [],
      active_slots: [],
    });

    let pollTimer = null;

    function applyTimeInfo(info) {
      if (info) currentSlot.value = info.time_slot || '';
    }

    // ---------------- 计划与策略 ----------------
    async function loadTargets() {
      try {
        const res = await api.get('/api/targets');
        targets.value = res.items || [];
      } catch (e) {
        // 目标列表失败不阻塞页面
      }
    }

    async function loadStrategies() {
      try {
        const res = await api.get('/api/strategies');
        strategies.value = res.items || [];
      } catch (e) {
        // 策略列表失败不阻塞页面
      }
    }

    async function loadPlans() {
      try {
        const res = await api.get('/api/plans');
        plans.value = res.items || [];
        plansError.value = '';
        if (res && res.time) applyTimeInfo(res.time);
      } catch (e) {
        plansError.value = errorText(e);
      }
    }

    async function pollPlans() {
      try {
        const res = await api.get('/api/plans');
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

    function targetName(id) {
      const found = targets.value.find((t) => t.id === id);
      return found ? found.name : '已删除目标';
    }

    function scenarioLabel(p) {
      if (p.cache_scenario === 'target') return '指定命中 ' + (p.hit_rate ?? 0) + '%';
      if (p.cache_scenario === 'hot') return '热缓存';
      return '冷缓存 0%';
    }

    function strategySummary(s) {
      const p = (s && s.params) || {};
      const stream = p.stream !== false ? '流式' : '非流式';
      return (p.concurrency || 1) + ' 并发 · ' + stream + ' · ' + scenarioLabel(p)
        + ' · 输入 ' + (p.input_tokens || 512) + ' / 输出 ' + (p.max_tokens || 32)
        + ' · block ' + (p.block_size || 16) + ' · 预热 ' + (p.warmup_count || 0);
    }

    const selectedStrategy = computed(() => strategies.value.find((s) => s.id === planForm.strategy_id) || null);
    const filteredTargets = computed(() => {
      const keyword = String(targetFilter.value || '').trim().toLowerCase();
      if (!keyword) return targets.value;
      return targets.value.filter((t) =>
        String(t.name || '').toLowerCase().includes(keyword)
        || String(t.model || '').toLowerCase().includes(keyword)
        || String(t.base_url || '').toLowerCase().includes(keyword));
    });
    const selectedTargets = computed(() => planForm.target_ids.map((id) => {
      const found = targets.value.find((t) => t.id === id);
      return found || { id, name: '已删除目标 ' + String(id).slice(0, 6), model: '', missing: true };
    }));

    function toggleTarget(id) {
      const idx = planForm.target_ids.indexOf(id);
      if (idx >= 0) planForm.target_ids.splice(idx, 1);
      else planForm.target_ids.push(id);
    }
    function selectAllFiltered() {
      filteredTargets.value.forEach((t) => {
        if (!planForm.target_ids.includes(t.id)) planForm.target_ids.push(t.id);
      });
    }
    function clearTargets() {
      planForm.target_ids = [];
    }
    function toggleSlot(slot) {
      const idx = planForm.active_slots.indexOf(slot);
      if (idx >= 0) planForm.active_slots.splice(idx, 1);
      else planForm.active_slots.push(slot);
    }

    const conflicts = computed(() => {
      if (!planForm.target_ids.length) return [];
      const selected = new Set(planForm.target_ids);
      return plans.value
        .filter((p) => p.enabled && p.id !== planModal.id)
        .map((p) => {
          const pTargets = p.target_ids || (p.target_id ? [p.target_id] : []);
          return { plan: p, overlap: pTargets.filter((id) => selected.has(id)) };
        })
        .filter((x) => x.overlap.length);
    });
    const conflictText = computed(() => conflicts.value.map((c) => {
      const names = c.overlap.map((id) => targetName(id)).join('、');
      const planName = c.plan.name || String(c.plan.id || '').slice(0, 8);
      return '模型「' + names + '」已在启用计划「' + planName + '」内';
    }).join('；'));

    const planRows = computed(() => plans.value.map((p) => {
      const pTargets = p.targets && p.targets.length
        ? p.targets
        : (p.target_ids || []).map((id) => ({ id, name: targetName(id) }));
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
        allTargetNames: pTargets.map((t) => t.name).join('、'),
        missingTargets: pTargets.filter((t) => t.missing).map((t) => t.name),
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
      const seen = new Map();
      const out = [];
      planRows.value.filter((r) => r.enabled).forEach((row) => {
        row.targets.forEach((t) => {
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
      const enabledRows = rows.filter((r) => r.enabled);
      const modelIds = new Set();
      rows.forEach((r) => r.targets.forEach((t) => modelIds.add(t.id)));
      const nextRows = enabledRows.filter((r) => r.nextRaw).sort((a, b) => String(a.nextRaw).localeCompare(String(b.nextRaw)));
      const next = nextRows.length ? nextRows[0] : null;
      const recent = rows.filter((r) => r.lastRunAt).sort((a, b) => String(b.lastRunAt).localeCompare(String(a.lastRunAt)))[0] || null;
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

    function openEdit(row) {
      // 表格行是投影对象，编辑需回查原始计划以保留策略、目标与时段
      const p = plans.value.find((x) => x.id === row.id) || row;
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

    function validateForm() {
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
        const payload = {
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

    async function togglePlan(p) {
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
      }
    }

    async function runNow(p) {
      try {
        await api.post('/api/plans/' + p.id + '/run-now', {});
        toast('已触发一次执行');
        await loadPlans();
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      }
    }

    function askDelete(p) {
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

    async function openRuns(p) {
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
        const res = await api.get('/api/plans/' + runsDrawer.plan.id + '/runs?limit=100');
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
      if (runsDrawer.slot) list = list.filter((r) => r.time_slot === runsDrawer.slot);
      return list.map((r) => ({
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

    return {
      loading, plansError, refreshing, embedded: props.embedded,
      targets, strategies, plans, formError, targetFilter, planModal, runsDrawer,
      delState, planForm, ALL_SLOTS, planRows, planKpis, enabledConflicts,
      runRows, currentSlot, filteredTargets, selectedTargets, selectedStrategy, conflicts, conflictText,
      nextRunPreview, loadPlans, loadStrategies, refreshAll, toggleTarget, selectAllFiltered, clearTargets, toggleSlot,
      strategySummary, openCreate, openEdit, closePlan, submitPlan, togglePlan, runNow, askDelete, confirmDelete,
      openRuns, loadRuns, closeRuns, goDial,
      fmtTime, slotBadgeClass,
    };
  },
  template: `
  <div class="fade-in">
    <div v-if="embedded" class="page-tabs-bar dial-command-bar">
      <slot name="tabs"></slot>
      <div class="dial-command-actions">
        <div class="embedded-toolbar">
          <button class="btn" @click="refreshAll" :disabled="refreshing"><span v-if="refreshing" class="spinner"></span>刷新</button>
          <button class="btn btn-primary" @click="openCreate">新建计划</button>
        </div>
      </div>
    </div>
    <PageHead v-else title="拨测计划" desc="配置拨测策略的定时计划：一个计划选择一个策略并关联多个模型目标，可限定生效时段；支持暂停恢复、错过不补、重启接续。时间均为本机本地时间。">
      <template #actions>
        <button class="btn" @click="refreshAll" :disabled="refreshing"><span v-if="refreshing" class="spinner"></span>刷新</button>
        <button class="btn btn-primary" @click="openCreate">新建计划</button>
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
          <button class="btn btn-sm mt8" @click="loadPlans">重试</button>
        </Callout>

        <Callout v-if="enabledConflicts.length" tone="warn" title="检测到模型冲突" class="mb16">
          <div v-for="c in enabledConflicts" :key="c.targetId + c.a + c.b">模型「{{ c.targetName }}」同时出现在启用计划「{{ c.a }}」与「{{ c.b }}」中；同一模型最多属于一个启用计划，请暂停其中一个。</div>
        </Callout>

        <div class="card card-pad">
          <SectionHead title="计划列表" desc="突出下次执行时间、生效时段、关联模型数与最近状态；跳过与失败原因就地展示" />

          <EmptyState v-if="!planRows.length && !plansError" title="还没有拨测计划" desc="新建计划后，系统会按固定间隔对关联的多个模型执行拨测策略并记录结果。">
            <button class="btn btn-primary" @click="openCreate">新建计划</button>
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
                  <td>
                    <div class="cell-strong truncate" :title="p.displayName">{{ p.displayName }}</div>
                    <div class="small muted meta truncate" :title="p.strategyName + ' · 并发 ' + p.concurrency">{{ p.strategyName }} · 并发 {{ p.concurrency }}</div>
                  </td>
                  <td>
                    <div class="small" style="font-weight:600">{{ p.targetCount }} 个模型</div>
                    <div class="chips">
                      <span v-for="t in p.targetsPreview" :key="t.id" class="badge badge-muted truncate" :title="t.name" style="font-weight:500;max-width:100%">{{ t.name }}</span>
                      <span v-if="p.moreCount" class="badge badge-info" :title="p.allTargetNames">+{{ p.moreCount }}</span>
                    </div>
                    <div class="small" v-if="p.missingTargets.length" style="color:var(--st-bad)">已删除目标：{{ p.missingTargets.join('、') }}</div>
                  </td>
                  <td class="small mono nowrap">{{ p.scheduleText }}</td>
                  <td>
                    <div class="chips" v-if="p.slots.length">
                      <span v-for="s in p.slots" :key="s" class="badge badge-teal" style="font-weight:500">{{ s }}</span>
                    </div>
                    <span v-else class="small muted">全部时段</span>
                    <div class="small" v-if="p.enabled && p.outOfSlot" style="color:var(--st-warn)">当前「{{ p.currentSlot }}」不在生效时段，本轮将跳过</div>
                  </td>
                  <td>
                    <div class="flex" style="gap:5px;flex-wrap:wrap">
                      <StBadge :status="p.stateTone" :label="p.stateLabel" />
                      <StBadge v-if="p.running" status="running" label="运行中" />
                    </div>
                  </td>
                  <td class="small mono nowrap">{{ p.nextText }}<span v-if="!p.nextRaw" class="muted"> 未提供</span></td>
                  <td>
                    <StBadge v-if="p.lastStatus" :status="p.lastTone" :label="p.lastLabel" />
                    <span v-else class="muted small nowrap">— 未提供</span>
                    <div class="small truncate" v-if="p.lastError" :title="p.lastError" style="color:var(--st-warn);max-width:220px">原因：{{ p.lastError }}</div>
                    <div class="small muted mono" v-if="p.lastRunAt">上次执行 {{ fmtTime(p.lastRunAt) }}</div>
                  </td>
                  <td class="actions-col">
                    <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:nowrap">
                      <button class="btn btn-sm btn-ghost" @click="togglePlan(p)">{{ p.enabled ? '暂停' : '恢复' }}</button>
                      <button class="btn btn-sm btn-ghost" @click="runNow(p)" :disabled="p.running">立即执行</button>
                      <details class="adv target-more plan-more">
                        <summary>更多</summary>
                        <div class="adv-body flex flex-wrap" style="gap:6px">
                          <button class="btn btn-sm" @click="openRuns(p)" title="查看执行历史与运行统计">历史</button>
                          <button class="btn btn-sm" @click="openEdit(p)">编辑</button>
                          <button class="btn btn-sm btn-danger" @click="askDelete(p)">删除</button>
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
          <button type="button" class="btn btn-sm mt8" @click="goDial">前往拨测策略 →</button>
        </Callout>

        <div class="form-grid">
          <div class="form-row">
            <label>拨测策略 <span style="color:var(--danger)">*</span></label>
            <div class="flex" style="gap:8px">
              <select class="input" v-model="planForm.strategy_id" style="flex:1;min-width:0">
                <option value="" disabled>请选择拨测策略</option>
                <option v-for="s in strategies" :key="s.id" :value="s.id">{{ s.name }}</option>
              </select>
              <button type="button" class="btn btn-sm" @click="goDial" title="前往拨测策略页管理">管理策略</button>
            </div>
            <span v-if="selectedStrategy" class="form-hint">{{ strategySummary(selectedStrategy) }}</span>
            <span v-else class="form-hint">策略只包含拨测参数，不绑定具体模型</span>
          </div>
          <div class="form-row">
            <label>计划名称</label>
            <input class="input" v-model="planForm.name" maxlength="80" placeholder="留空则按「模型名 + 策略」自动命名" />
          </div>
        </div>

        <div class="form-grid">
          <div class="form-row">
            <label>执行间隔（秒，≥5）</label>
            <input class="input" type="number" min="5" v-model.number="planForm.interval_sec" />
            <span class="form-hint">按上一轮结束时刻 + 间隔触发；单轮内按关联模型依次执行</span>
          </div>
          <div class="form-row">
            <label>生效时段</label>
            <div class="flex flex-wrap" style="gap:6px">
              <button type="button" v-for="slot in ALL_SLOTS" :key="slot" class="btn btn-sm"
                :class="planForm.active_slots.includes(slot) ? 'btn-primary' : ''" @click="toggleSlot(slot)">{{ slot }}</button>
              <button v-if="planForm.active_slots.length" type="button" class="btn btn-sm btn-ghost" @click="planForm.active_slots = []">清空（全部时段）</button>
            </div>
            <span class="form-hint">不选择任意时段 = 全部时段生效；当前「{{ currentSlot || '—' }}」，不在生效时段时本轮旁路跳过并记录最近状态</span>
          </div>
        </div>

        <div class="form-row">
          <label>关联模型目标 <span style="color:var(--danger)">*</span> <span class="small muted" style="font-weight:400">已选 {{ planForm.target_ids.length }} / 共 {{ targets.length }} 个</span></label>
          <div class="target-picker">
            <div class="target-picker-toolbar">
              <input class="input" v-model="targetFilter" placeholder="搜索模型名称 / 模型名 / 地址" style="flex:1;min-width:160px" />
              <button type="button" class="btn btn-sm" @click="selectAllFiltered">全选当前列表</button>
              <button type="button" class="btn btn-sm btn-ghost" @click="clearTargets">清空已选</button>
            </div>
            <div v-if="selectedTargets.length" class="chips" style="padding:0 2px">
              <span v-for="t in selectedTargets" :key="t.id" class="badge" :class="t.missing ? 'badge-danger' : 'badge-info'">
                {{ t.name }}
                <button type="button" class="chip-x" @click="toggleTarget(t.id)" title="移除">×</button>
              </span>
            </div>
            <div v-if="!filteredTargets.length" class="small muted" style="padding:6px 2px">没有匹配的模型目标</div>
            <div v-else class="target-picker-list">
              <label v-for="t in filteredTargets" :key="t.id" class="target-option" :class="{ selected: planForm.target_ids.includes(t.id) }">
                <input type="checkbox" :checked="planForm.target_ids.includes(t.id)" @change="toggleTarget(t.id)" />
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
        <button class="btn" @click="closePlan" :disabled="planModal.saving">取消</button>
        <button class="btn btn-primary" @click="submitPlan" :disabled="planModal.saving">
          <span v-if="planModal.saving" class="spinner"></span>{{ planModal.id ? '保存修改' : '创建计划' }}
        </button>
      </template>
    </Modal>

    <Drawer v-if="runsDrawer.open" title="计划执行历史" size="wide"
      :subtitle="runsDrawer.plan ? (runsDrawer.plan.displayName + ' · ' + runsDrawer.plan.strategyName + ' · ' + runsDrawer.plan.targetCount + ' 个模型') : ''"
      @close="closeRuns">
      <div v-if="runsDrawer.plan" class="meta mb12">运行 {{ runsDrawer.plan.runCount }} · 错过 {{ runsDrawer.plan.missedCount }} · 跳过 {{ runsDrawer.plan.skippedCount }}</div>
      <div class="flex between flex-wrap mb12" style="gap:10px">
        <div class="small muted">共 {{ runsDrawer.total }} 条，展示最近 100 条</div>
        <select class="select" v-model="runsDrawer.slot" style="width:150px">
          <option value="">全部时段</option>
          <option value="工作时段">工作时段</option>
          <option value="非工作时段">非工作时段</option>
          <option value="节假日">节假日</option>
          <option value="特殊工作日">特殊工作日</option>
        </select>
      </div>
      <div v-if="runsDrawer.loading"><LoadingBlock :rows="4" /></div>
      <Callout v-else-if="runsDrawer.error" tone="bad" title="执行历史加载失败">
        <div>{{ runsDrawer.error }}</div>
        <div class="mt8">建议：确认计划仍然存在后重试。</div>
        <button class="btn btn-sm mt8" @click="loadRuns">重试</button>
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
        <button class="btn btn-primary" @click="closeRuns">关闭</button>
      </template>
    </Drawer>

    <ConfirmDialog v-if="delState.open" title="删除拨测计划" danger :loading="delState.loading" confirm-text="确认删除"
      :message="delState.plan ? ('确定删除计划「' + (delState.plan.name || delState.plan.id.slice(0, 8)) + '」吗？删除后不再调度，历史执行记录会保留。') : ''"
      @cancel="delState.open = false" @confirm="confirmDelete" />
  </div>`,
};
