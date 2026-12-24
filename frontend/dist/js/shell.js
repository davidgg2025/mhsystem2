// 全局外壳组件：命令面板 / 通知中心 / 后台任务条
const { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } = window.Vue;
import { api } from './api.js';
import { store, setNotifications, unreadCount, markRead, markAllRead, toast } from './store.js';
import { fmtDuration, eventDetailText } from './utils.js';
import { StBadge } from './ui.js';

// ---------------- 通知派生（纯函数，便于复用与验证） ----------------
// data: { overview, plans, tasks, incidents } —— 任一缺失时安全跳过
export function deriveNotifications(data) {
  const out = [];
  const overview = (data && data.overview) || {};
  const items = overview.items || [];
  const incidents = (data && data.incidents) || [];
  const incidentList = (Array.isArray(incidents) ? incidents : incidents.items || []).filter(
    (inc) => inc && inc.id !== undefined && inc.id !== null
  );
  // 异常已覆盖的监测事件与目标状态不再重复提醒：一个离线问题只留一条可处置的异常通知
  const openIncidentIds = new Set(incidentList.map((inc) => String(inc.id)));
  const linkedEventIds = new Set(
    incidentList.map((inc) => String(inc.source_event_id || '')).filter(Boolean)
  );
  const incidentTargetIds = new Set(
    incidentList.map((inc) => String(inc.target_id || '')).filter(Boolean)
  );
  items.forEach((t) => {
    const status = t.status || '';
    const name = t.target_name || t.target_id || '未命名目标';
    const coveredByIncident = incidentTargetIds.has(String(t.target_id || ''));
    if (!coveredByIncident && (status === 'offline' || status === 'abnormal' || status === 'unhealthy')) {
      out.push({
        key: `target:${t.target_id}:${status}`,
        tone: 'bad',
        title: `${name} ${status === 'offline' ? '离线' : '异常'}`,
        desc: t.score === null || t.score === undefined ? '健康分不可用，建议立即探测连通性' : `健康分 ${t.score}，建议查看监测详情`,
        time: (t.latest_sample && t.latest_sample.ts) || null,
        route: 'monitor',
        query: { target: t.target_id },
      });
    } else if (!coveredByIncident && status === 'degraded') {
      out.push({
        key: `target:${t.target_id}:degraded`,
        tone: 'warn',
        title: `${name} 亚健康`,
        desc: `健康分 ${t.score === null || t.score === undefined ? '—' : t.score}，存在维度偏离阈值`,
        time: (t.latest_sample && t.latest_sample.ts) || null,
        route: 'monitor',
        query: { target: t.target_id },
      });
    }
    (t.open_events || []).slice(0, 3).forEach((ev) => {
      const linked = (ev.incident_id && openIncidentIds.has(String(ev.incident_id)))
        || (ev.id && linkedEventIds.has(String(ev.id)));
      if (linked) return;
      out.push({
        key: `event:${ev.id || `${t.target_id}:${ev.kind || ev.title}`}`,
        tone: ev.severity === 'critical' ? 'bad' : 'warn',
        title: `${name} · ${ev.title || ev.kind || '异常事件'}`,
        desc: eventDetailText(ev.detail, ev.message || '查看监测事件时间线'),
        time: ev.ts || ev.created_at || null,
        route: 'monitor',
        query: { target: t.target_id, event: ev.id || '' },
      });
    });
  });

  const plans = (data && data.plans) || [];
  (Array.isArray(plans) ? plans : plans.items || []).forEach((p) => {
    if (p.last_status === 'failed') {
      out.push({
        key: `plan:${p.id}:failed`,
        tone: 'bad',
        title: `计划「${p.name}」最近一轮失败`,
        desc: p.last_error || '查看计划执行历史定位原因',
        time: p.last_run_at || null,
        route: 'dial-management',
        query: { tab: 'plans', focus: p.id },
      });
    }
  });

  const tasks = (data && data.tasks) || [];
  (Array.isArray(tasks) ? tasks : tasks.items || []).forEach((task) => {
    const cb = task.circuit_breaker || {};
    if (cb && (cb.open || cb.triggered)) {
      out.push({
        key: `stress:${task.id}:circuit`,
        tone: 'bad',
        title: `压测「${task.name || task.id}」触发熔断`,
        desc: cb.reason || '成功率或错误率达到阈值，任务已自动停止',
        time: task.finished_at || task.started_at || null,
        route: 'stress',
        query: { focus: task.id },
      });
    }
  });

  incidentList.forEach((inc) => {
    const severity = String(inc.severity || inc.level || '').toLowerCase();
    // 静默中的异常仍列出，但加「已静默至 …」标注并沉到列表末尾，不干扰当前处置
    const silencedLabel = silencedText(inc.silenced_until);
    const baseDesc = inc.detail || inc.summary || '打开异常处置工作台确认并处置';
    out.push({
      key: `incident:${inc.id}`,
      tone: severity === 'critical' || severity === 'high' ? 'bad' : 'warn',
      title: `待处理异常 · ${inc.title || inc.summary || inc.kind || inc.id}`,
      desc: silencedLabel ? `${silencedLabel} · ${baseDesc}` : baseDesc,
      silenced: !!silencedLabel,
      silencedLabel: silencedLabel || '',
      time: inc.last_seen_at || inc.updated_at || inc.created_at || null,
      route: inc.source === 'dial' ? 'dial-alerts' : 'monitor-alerts',
      query: { id: inc.id, status: 'open' },
    });
  });

  // 未静默的在前、已静默的沉底（保持各自原有相对顺序）
  return out.filter((n) => !n.silenced).concat(out.filter((n) => n.silenced));
}

// 静默截止时间仍晚于当前时间才算静默中；过期自动恢复普通展示
function silencedText(until) {
  const raw = String(until || '');
  const t = Date.parse(raw.replace(' ', 'T'));
  if (!Number.isFinite(t) || t <= Date.now()) return '';
  return `已静默至 ${raw.replace('T', ' ').slice(5, 16)}`;
}

export async function refreshNotifications() {
  try {
    const [overview, plans, tasks, incidents] = await Promise.all([
      api.get('/api/monitor/overview').catch(() => null),
      api.get('/api/plans').catch(() => null),
      api.get('/api/stress/tasks?limit=20').catch(() => null),
      api.get('/api/incidents?status=open&limit=10').catch(() => null),
    ]);
    setNotifications(deriveNotifications({ overview, plans, tasks, incidents }));
  } catch (e) {
    /* 通知为辅助能力，失败不影响主流程 */
  }
}

// ---------------- 命令面板 ----------------
export const CommandPalette = {
  props: {
    items: { type: Array, default: () => [] },
    // 按记录检索：输入 ≥2 个字符时回调，返回可跳转的历史记录条目
    searchRecords: { type: Function, default: null },
  },
  emits: ['run', 'close'],
  setup(props, { emit }) {
    const query = ref('');
    const activeIndex = ref(0);
    const inputEl = ref(null);
    const panelEl = ref(null);
    const records = ref([]);
    const searching = ref(false);
    let previousFocus = null;
    let searchTimer = null;
    let searchSeq = 0;

    const staticFiltered = computed(() => {
      const q = query.value.trim().toLowerCase();
      const list = props.items.filter((it) => !it.hidden);
      if (!q) return list;
      // 最近访问只服务于「空查询直接回车」：一旦输入关键字就退场，避免和检索结果重复
      return list.filter((it) => {
        if (it.recentOnly) return false;
        const hay = `${it.label} ${it.group || ''} ${it.keywords || ''}`.toLowerCase();
        return hay.includes(q);
      });
    });

    // 记录检索结果排在静态操作之前：输入编号/名称时回车即可直达
    const filtered = computed(() => (records.value.length ? records.value.concat(staticFiltered.value) : staticFiltered.value));

    const grouped = computed(() => {
      const groups = [];
      const map = new Map();
      filtered.value.forEach((it, idx) => {
        const g = it.group || '操作';
        if (!map.has(g)) {
          const arr = [];
          map.set(g, arr);
          groups.push({ title: g, items: arr });
        }
        map.get(g).push({ ...it, _idx: idx });
      });
      return groups;
    });

    watch(query, (val) => {
      activeIndex.value = 0;
      const kw = String(val || '').trim();
      clearTimeout(searchTimer);
      searchSeq += 1;
      if (!props.searchRecords || kw.length < 2) {
        records.value = [];
        searching.value = false;
        return;
      }
      const seq = searchSeq;
      searching.value = true;
      // 240ms 防抖：连续输入时不打爆后端；seq 守卫丢弃过期响应
      searchTimer = setTimeout(async () => {
        try {
          const list = await props.searchRecords(kw);
          if (seq !== searchSeq) return;
          records.value = Array.isArray(list) ? list : [];
          activeIndex.value = 0;
        } catch (e) {
          if (seq === searchSeq) records.value = [];
        } finally {
          if (seq === searchSeq) searching.value = false;
        }
      }, 240);
    });

    function move(delta) {
      const n = filtered.value.length;
      if (!n) return;
      activeIndex.value = (activeIndex.value + delta + n) % n;
      nextTick(() => {
        const el = document.querySelector('.cmdk-item.active');
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
      });
    }

    function runActive() {
      const it = filtered.value[activeIndex.value];
      if (!it) return;
      emit('run', it);
    }

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); emit('close'); }
      else if (e.key === 'Tab') { e.preventDefault(); if (inputEl.value) inputEl.value.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); runActive(); }
    }

    onMounted(() => {
      previousFocus = document.activeElement;
      nextTick(() => { if (inputEl.value) inputEl.value.focus(); });
    });
    onBeforeUnmount(() => {
      clearTimeout(searchTimer);
      searchSeq += 1;
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    });

    return { query, activeIndex, inputEl, panelEl, grouped, filtered, records, searching, onKey, runActive, store };
  },
  template: `
    <div class="cmdk-mask" @mousedown.self="$emit('close')">
      <div ref="panelEl" class="cmdk" role="dialog" aria-modal="true" aria-label="命令面板" @keydown="onKey">
        <div class="cmdk-input-row">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input ref="inputEl" class="cmdk-input" v-model="query" placeholder="搜索页面、目标、计划或记录编号…" />
          <span class="kbd">Esc</span>
        </div>
        <div class="cmdk-list" tabindex="0" role="region" aria-label="命令搜索结果">
          <div v-if="searching" class="cmdk-group">正在检索记录…</div>
          <template v-if="grouped.length">
            <div v-for="g in grouped" :key="g.title">
              <div class="cmdk-group">{{ g.title }}</div>
              <div v-for="it in g.items" :key="it.id || it.label" class="cmdk-item" :class="{ active: it._idx === activeIndex }"
                   @mouseenter="activeIndex = it._idx" @click="$emit('run', it)">
                <span class="cmdk-ico" v-html="it.icon || ''"></span>
                <span class="cmdk-text">{{ it.label }}</span>
                <span v-if="it.hint" class="cmdk-hint">{{ it.hint }}</span>
              </div>
            </div>
          </template>
          <div v-else class="cmdk-empty">没有匹配的操作或记录，试试输入模型名称、任务名或记录编号</div>
        </div>
        <div class="cmdk-foot">
          <span><span class="kbd">↑</span> <span class="kbd">↓</span> 选择</span>
          <span><span class="kbd">Enter</span> 执行</span>
          <span style="margin-left:auto">Ctrl / ⌘ + K 随时呼出</span>
        </div>
      </div>
    </div>
  `,
};

// ---------------- 通知中心 ----------------
export const NotificationCenter = {
  props: { go: { type: Function, required: true } },
  setup(props) {
    const unread = computed(() => unreadCount());
    function openItem(n) {
      markRead(n.key);
      store.notifOpen = false;
      if (!n.route) return;
      const query = Object.assign({}, n.query || {});
      Object.keys(query).forEach((k) => {
        if (query[k] === undefined || query[k] === null || query[k] === '') delete query[k];
      });
      props.go(n.route, Object.keys(query).length ? query : undefined);
    }
    function toggle() {
      store.notifOpen = !store.notifOpen;
      if (store.notifOpen) refreshNotifications();
    }
    // 通知面板：Esc 关闭、点击面板外部关闭，避免必须精确点到「关闭」按钮
    const root = ref(null);
    function onDocMouseDown(e) {
      if (!store.notifOpen) return;
      if (root.value && !root.value.contains(e.target)) store.notifOpen = false;
    }
    function onEsc(e) {
      if (e.key === 'Escape' && store.notifOpen) store.notifOpen = false;
    }
    onMounted(() => {
      document.addEventListener('mousedown', onDocMouseDown);
      document.addEventListener('keydown', onEsc);
    });
    onBeforeUnmount(() => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onEsc);
    });
    return { store, unread, openItem, toggle, markAllRead, root };
  },
  template: `
    <div style="position:relative" ref="root">
      <button class="icon-btn" @click="toggle" title="通知中心" :aria-label="unread ? ('通知中心，' + unread + ' 条未读') : '通知中心'">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
        <span v-if="unread" class="dot-count">{{ unread > 99 ? '99+' : unread }}</span>
      </button>
      <div v-if="store.notifOpen" class="notif-panel" @mousedown.stop>
        <div class="notif-head">
          <div class="notif-head-title">
            通知中心
            <span v-if="unread" class="st st-bad">{{ unread }} 条未读</span>
            <span v-else class="st st-ok">全部已读</span>
          </div>
          <div class="flex">
            <button class="btn btn-sm btn-ghost" @click="markAllRead()" :disabled="!unread">全部已读</button>
            <button class="btn btn-sm btn-ghost" @click="store.notifOpen = false">关闭</button>
          </div>
        </div>
        <div class="notif-list">
          <div v-if="!store.notifications.length" style="padding:26px 12px;text-align:center;color:var(--muted-2);font-size:13px">
            当前没有异常事件
          </div>
          <div v-for="n in store.notifications" :key="n.key" class="notif-item" :class="[n.tone, { unread: !n.read, silenced: n.silenced }]"
               role="button" tabindex="0" :aria-label="'打开通知：' + n.title"
               @click="openItem(n)" @keydown.enter="openItem(n)" @keydown.space.prevent="openItem(n)">
            <span class="notif-bar"></span>
            <div class="notif-main">
              <div class="notif-title">{{ n.title }} <span v-if="n.silenced" class="notif-silence">{{ n.silencedLabel }}</span></div>
              <div class="notif-desc">{{ n.desc }}</div>
              <div class="notif-time">{{ String(n.time || '').replace('T', ' ').slice(0, 19) }}</div>
            </div>
          </div>
        </div>
        <div class="notif-foot">
          <span class="small muted">与系统托盘告警同源</span>
          <button class="btn btn-sm btn-ghost" @click="store.notifOpen = false; go('monitor')">打开健康监测</button>
        </div>
      </div>
    </div>
  `,
};

// ---------------- 底部后台任务条 ----------------
export const TaskBar = {
  components: { StBadge },
  props: { running: { type: Object, default: null }, go: { type: Function, required: true } },
  setup(props) {
    const cancelling = ref('');

    const stressItems = computed(() => {
      const r = props.running || {};
      const s = r.stress || {};
      const list = Array.isArray(s.stress) ? s.stress.slice() : [];
      if (s.group && !list.length) {
        const g = s.group;
        const children = (g.children || g.items || []).filter((c) => c.status === 'running');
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

    const planItems = computed(() => {
      const p = (props.running || {}).plans || {};
      return p.running || [];
    });

    const monitorCount = computed(() => {
      const m = (props.running || {}).monitor;
      if (!m) return 0;
      return (m.running_targets || []).length;
    });

    const total = computed(() => stressItems.value.length + planItems.value.length + (monitorCount.value ? 1 : 0));

    async function cancelTask(item) {
      if (cancelling.value) return;
      cancelling.value = item.id;
      try {
        await api.post(`/api/stress/tasks/${item.id}/cancel`);
        toast('已请求取消，任务将在 2 秒内停止', 'warn');
      } catch (e) {
        toast(e.message || '取消失败', 'error');
      } finally {
        cancelling.value = '';
      }
    }

    async function cancelPlan(item) {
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
        toast(e.message || '停止失败', 'error');
      } finally {
        cancelling.value = '';
      }
    }

    function toggle() {
      store.taskbarCollapsed = !store.taskbarCollapsed;
    }

    return { store, stressItems, planItems, monitorCount, total, cancelling, cancelTask, cancelPlan, toggle, fmtDuration };
  },
  template: `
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
  `,
};
