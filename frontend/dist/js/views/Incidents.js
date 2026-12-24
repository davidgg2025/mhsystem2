// 异常处置工作台：列表筛选、详情抽屉、证据/建议/基线/变更、处置动作与事件时间线
const { ref, reactive, computed, onMounted, onBeforeUnmount, watch } = window.Vue;
import { api } from '../api.js';
import { toast, store, setSilenceMinutes } from '../store.js';
import { EmptyState, LoadingBlock } from '../components.js';
import { StBadge, Kpi, PageHead, SectionHead, FilterBar, Callout, Drawer } from '../ui.js';
import { errorText, fmtDuration, eventDetailText } from '../utils.js';

// ---------------- 语义映射 ----------------
const STATUS_META = {
  open: { label: '待处理', badge: 'failed', order: 0 },
  acknowledged: { label: '已确认', badge: 'warn', order: 1 },
  in_progress: { label: '处理中', badge: 'running', order: 2 },
  resolved: { label: '已解决', badge: 'ok', order: 4 },
  ignored: { label: '已忽略', badge: 'cancelled', order: 5 },
  false_positive: { label: '误报', badge: 'cancelled', order: 6 },
};

// 状态取值必须与后端一致：后端只接受 open/acknowledged/in_progress/resolved/ignored/false_positive
// 「静默」不是状态，而是 silenced_until 字段，因此不能作为状态筛选提交。
const STATUS_OPTIONS = [
  { v: '', label: '全部状态' },
  { v: 'open', label: '待处理' },
  { v: 'acknowledged', label: '已确认' },
  { v: 'in_progress', label: '处理中' },
  { v: 'resolved', label: '已解决' },
  { v: 'ignored', label: '已忽略' },
  { v: 'false_positive', label: '误报' },
];

const SEVERITY_BUCKETS = {
  critical: { label: '严重', badge: 'failed', rank: 0 },
  high: { label: '高', badge: 'failed', rank: 1 },
  medium: { label: '警告', badge: 'warn', rank: 2 },
  low: { label: '低', badge: 'idle', rank: 3 },
  unknown: { label: '未分级', badge: 'unknown', rank: 4 },
};

const SEVERITY_OPTIONS = [
  { v: '', label: '全部级别' },
  { v: 'critical', label: '严重' },
  { v: 'high', label: '高' },
  { v: 'medium', label: '警告' },
  { v: 'low', label: '提示' },
  { v: 'unknown', label: '未分级' },
];

// 需要填写关闭原因的状态
const CLOSING_STATUSES = ['resolved', 'ignored', 'false_positive'];

const STATUS_ACTIONS = [
  { key: 'in_progress', label: '标记处理中' },
  { key: 'resolved', label: '标记已解决' },
  { key: 'ignored', label: '忽略' },
  { key: 'false_positive', label: '标记误报' },
];

const TABS = [
  { key: 'actions', label: '处置' },
  { key: 'evidence', label: '证据与建议' },
  { key: 'baseline', label: '基线与变更' },
  { key: 'timeline', label: '事件时间线' },
];

// ---------------- 工具函数 ----------------
function toArray(res) {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.items)) return res.items;
  if (res && Array.isArray(res.data)) return res.data;
  if (res && Array.isArray(res.events)) return res.events;
  return [];
}

function hasNum(v) {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

function fmtValue(v) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (typeof v === 'object') {
    try {
      const s = JSON.stringify(v);
      return s.length > 160 ? `${s.slice(0, 157)}…` : s;
    } catch (e) {
      return '—';
    }
  }
  return String(v);
}

function fmtTime(iso) {
  if (!iso) return '—';
  const s = String(iso);
  return s.length >= 19 ? s.slice(0, 19).replace('T', ' ') : s.replace('T', ' ');
}

function sevBucket(raw) {
  const v = String(raw || '').toLowerCase();
  if (v === 'critical' || v === 'fatal' || v === 'p0') return 'critical';
  if (v === 'high' || v === 'error' || v === 'p1') return 'high';
  if (v === 'warning' || v === 'warn' || v === 'medium' || v === 'p2') return 'medium';
  if (v === 'low' || v === 'info' || v === 'p3') return 'low';
  return 'unknown';
}

function statusMeta(raw) {
  const key = String(raw || '').toLowerCase();
  return STATUS_META[key] || { label: raw ? String(raw) : '未知', badge: 'unknown', order: 9 };
}

// 拨测/压测通用状态中文名
function normalizeEvidence(raw) {
  if (raw === null || raw === undefined || raw === '') return { kind: 'none', rows: [], text: '' };
  if (typeof raw === 'string') return { kind: 'text', rows: [], text: raw };
  if (Array.isArray(raw)) {
    const rows = raw.map((it) => {
      if (it === null || it === undefined) return null;
      if (typeof it !== 'object') return { label: '证据', value: fmtValue(it), unit: '', note: '' };
      return {
        label: String(it.label || it.name || it.key || it.metric || '证据'),
        value: fmtValue(it.value !== undefined ? it.value : it.current),
        unit: it.unit ? String(it.unit) : '',
        note: it.note || it.source || it.detail || '',
      };
    }).filter(Boolean);
    return { kind: 'rows', rows, text: '' };
  }
  if (typeof raw === 'object') {
    const rows = Object.entries(raw).map(([k, v]) => ({ label: k, value: fmtValue(v), unit: '', note: '' }));
    return { kind: 'rows', rows, text: '' };
  }
  return { kind: 'text', rows: [], text: String(raw) };
}

function normalizeSuggestions(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((it) => {
    if (it === null || it === undefined) return null;
    if (typeof it !== 'object') return { title: String(it), detail: '', action: '' };
    return {
      title: String(it.title || it.label || it.name || '建议'),
      detail: String(it.detail || it.description || it.message || ''),
      action: String(it.action || it.command || ''),
    };
  }).filter(Boolean);
}

function normalizeBaseline(res) {
  if (!res || typeof res !== 'object') return null;
  const src = res.baseline && typeof res.baseline === 'object' ? res.baseline : res;
  const rows = [];
  const pushRow = (label, v) => {
    if (v === null || v === undefined) return;
    if (typeof v === 'object' && !Array.isArray(v)) {
      rows.push({
        label: String(label),
        baseline: v.baseline !== undefined ? v.baseline : (v.expected !== undefined ? v.expected : v.p50),
        current: v.current !== undefined ? v.current : v.value,
        delta: v.delta !== undefined ? v.delta : v.deviation,
        unit: v.unit || '',
        note: v.note || v.source || '',
      });
      return;
    }
    rows.push({ label: String(label), baseline: v, current: null, delta: null, unit: '', note: '' });
  };
  const metrics = src.metrics || res.metrics;
  if (Array.isArray(metrics)) {
    metrics.forEach((m) => pushRow(m && (m.metric || m.key || m.name), m));
  } else if (metrics && typeof metrics === 'object') {
    Object.entries(metrics).forEach(([k, v]) => pushRow(k, v));
  }
  const items = src.items || res.items;
  if (Array.isArray(items)) {
    items.forEach((it) => {
      if (!it || typeof it !== 'object') return;
      rows.push({
        label: String(it.metric || it.key || it.name || '指标'),
        baseline: it.baseline !== undefined ? it.baseline : it.expected,
        current: it.current !== undefined ? it.current : it.value,
        delta: it.delta !== undefined ? it.delta : it.deviation,
        unit: it.unit || '',
        note: it.note || '',
      });
    });
  }
  return {
    days: res.days || src.days || 7,
    sample: res.sample_count !== undefined ? res.sample_count : (src.sample_count !== undefined ? src.sample_count : res.samples),
    sufficient: res.sufficient !== undefined ? res.sufficient : (res.sample_sufficient !== undefined ? res.sample_sufficient : src.sufficient),
    rows,
  };
}

function normalizeChanges(res) {
  return toArray(res).map((it, idx) => {
    if (!it || typeof it !== 'object') return null;
    return {
      id: String(it.id || idx),
      ts: it.ts || it.changed_at || it.created_at || it.time || '',
      field: String(it.field || it.path || it.key || it.name || '变更'),
      oldValue: fmtValue(it.old_value !== undefined ? it.old_value : it.before),
      newValue: fmtValue(it.new_value !== undefined ? it.new_value : it.after),
      source: String(it.source || it.actor || it.origin || ''),
    };
  }).filter(Boolean);
}

function normalizeEvents(res) {
  return toArray(res).map((it, idx) => {
    if (!it || typeof it !== 'object') return null;
    return {
      id: String(it.id || idx),
      ts: it.ts || it.created_at || it.time || it.at || '',
      kind: String(it.kind || it.type || it.event || '事件'),
      title: String(it.title || it.message || it.kind || '事件'),
      detail: String(it.detail || it.message || it.note || ''),
      actor: String(it.actor || it.owner || it.user || ''),
    };
  }).filter(Boolean);
}

function normalizeAudit(res) {
  return toArray(res).map((it, idx) => {
    if (!it || typeof it !== 'object') return null;
    return {
      id: String(it.id || idx),
      ts: it.ts || it.created_at || it.time || '',
      action: String(it.action || it.operation || it.kind || '操作'),
      actor: String(it.actor || it.owner || it.user || ''),
      detail: fmtValue(it.detail !== undefined ? it.detail : (it.note !== undefined ? it.note : it.payload)),
    };
  }).filter(Boolean);
}

function defaultSilenceUntil() {
  const d = new Date(Date.now() + 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 批量静默与总览快捷静默共用同一套时长档位与本地时间格式
const SILENCE_OPTIONS = [15, 60, 240];
function silenceLabel(minutes) {
  if (minutes === 60) return '1 小时';
  if (minutes === 240) return '4 小时';
  return `${minutes} 分钟`;
}
function localIsoAfterMinutes(minutes) {
  const d = new Date(Date.now() + minutes * 60000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export const IncidentsView = {
  components: { EmptyState, LoadingBlock, StBadge, Kpi, PageHead, SectionHead, FilterBar, Callout, Drawer },
  props: {
    query: { type: Object, default: () => ({}) },
    // 模块专属告警页锁定来源（dial / monitor）；为空时按全局告警工作台（可切换来源）
    lockedSource: { type: String, default: '' },
  },
  setup(props) {
    // 异步回调可能在组件卸载后才完成，避免旧页面把地址栏改回自己的路由
    let alive = true;
    onBeforeUnmount(() => { alive = false; });
    const lockedSource = computed(() => (props.lockedSource === 'dial' || props.lockedSource === 'monitor' ? props.lockedSource : ''));
    const hashBase = computed(() => (lockedSource.value === 'dial' ? '#/dial-alerts' : lockedSource.value === 'monitor' ? '#/monitor-alerts' : '#/incidents'));
    const pageTitle = computed(() => {
      if (lockedSource.value === 'dial') return '拨测告警';
      if (lockedSource.value === 'monitor') return '监测告警';
      return '告警中心';
    });
    const pageDesc = computed(() => {
      if (lockedSource.value === 'dial') return '拨测 SLO 告警闭环：连续未达标自动产生告警，支持确认、处理、关闭、静默与关闭后验证。';
      if (lockedSource.value === 'monitor') return '监测事件告警闭环：离线、状态异常与 KV/排队阈值触发告警，支持确认、处理、关闭、静默与验证采样。';
      return '按来源分开处置：监测告警（离线/状态/阈值）与拨测告警（SLO 看门狗）；确认、处理、关闭、静默与验证都会写入事件时间线。';
    });
    const loading = ref(true);
    const refreshing = ref(false);
    const listError = ref('');
    const items = ref([]);
    const total = ref(0);
    const allItems = ref([]);
    const targets = ref([]);

    const filters = reactive({
      status: '',
      target_id: '',
      severity: '',
      source: lockedSource.value === 'dial' ? 'dial' : 'monitor',
      limit: 20,
      offset: 0,
    });

    const drawerOpen = ref(false);
    const selectedId = ref('');
    const activeTab = ref('actions');
    const detailLoading = ref(false);
    const detailError = ref('');
    const detail = ref(null);
    const events = ref([]);
    const eventsNote = ref('');
    const audit = ref([]);
    const auditNote = ref('');
    const baseline = ref(null);
    const baselineNote = ref('');
    const changes = ref([]);
    const changesNote = ref('');
    const submitting = ref('');
    // 处置后的即时验证：直接调用一次监测采样，结果留在抽屉里，不用跳走
    const verify = reactive({ busy: false, error: '', result: null });

    const form = reactive({ owner: '', note: '', close_reason: '', until: '' });
    const errors = reactive({ owner: '', close_reason: '', until: '' });
    // 批量处置：仅当前页未关闭的异常可勾选，step 控制二次确认/时长选择
    const selectedIds = ref([]);
    const batch = reactive({ step: '', busy: false, done: 0, total: 0 });

    // ---------------- 列表 ----------------
    const targetNameMap = computed(() => {
      const map = {};
      targets.value.forEach((t) => { map[t.id] = t.name || t.id; });
      return map;
    });

    function targetNameOf(it) {
      if (!it) return '—';
      if (it.target_name) return String(it.target_name);
      const id = it.target_id || (it.target && it.target.id);
      return id ? (targetNameMap.value[id] || String(id)) : '—';
    }

    function isSilenced(raw) {
      const until = String(raw.silenced_until || raw.silence_until || '');
      if (!until) return false;
      const ts = Date.parse(until.replace(' ', 'T'));
      return Number.isFinite(ts) ? ts > Date.now() : false;
    }

    function normalizeItem(raw) {
      const status = String(raw.status || 'open').toLowerCase();
      const sev = sevBucket(raw.severity || raw.level);
      return {
        id: String(raw.id),
        title: String(raw.title || raw.summary || raw.kind || '未命名异常'),
        status,
        statusMeta: statusMeta(status),
        severity: sev,
        severityMeta: SEVERITY_BUCKETS[sev],
        targetId: raw.target_id || (raw.target && raw.target.id) || '',
        targetName: targetNameOf(raw),
        owner: raw.owner ? String(raw.owner) : '',
        firstSeen: raw.first_seen_at || raw.created_at || raw.started_at || '',
        lastSeen: raw.last_seen_at || raw.updated_at || raw.created_at || '',
        silencedUntil: raw.silenced_until || raw.silence_until || '',
        silenced: isSilenced(raw),
        recurrenceCount: hasNum((raw.evidence || {}).recurrence_count) ? Number(raw.evidence.recurrence_count) : 0,
        closeReason: raw.close_reason ? String(raw.close_reason) : '',
        selectable: !['resolved', 'ignored', 'false_positive'].includes(status),
        raw,
      };
    }

    const visibleItems = computed(() => {
      const list = items.value.map(normalizeItem);
      // 级别由服务端筛选（保证分页总数准确），这里再兜一层，切换瞬间也不会闪出无关行
      let filtered = list;
      if (filters.severity) filtered = filtered.filter((x) => x.severity === filters.severity);
      return filtered.slice().sort((a, b) => {
        if (a.severityMeta.rank !== b.severityMeta.rank) return a.severityMeta.rank - b.severityMeta.rank;
        return String(b.lastSeen).localeCompare(String(a.lastSeen));
      });
    });

    const statusCounts = computed(() => {
      const counts = { open: 0, in_progress: 0, silenced: 0, total: allItems.value.length };
      allItems.value.forEach((raw) => {
        const s = String(raw.status || 'open').toLowerCase();
        if (s === 'open') counts.open += 1;
        else if (s === 'in_progress') counts.in_progress += 1;
        // 静默是独立字段：只有尚未关闭且在静默期内的异常才计入
        if (isSilenced(raw) && s !== 'resolved' && s !== 'ignored' && s !== 'false_positive') counts.silenced += 1;
      });
      return counts;
    });

    async function loadTargets() {
      try {
        const res = await api.get('/api/targets');
        targets.value = toArray(res);
      } catch (e) {
        targets.value = [];
      }
    }

    async function loadAll() {
      try {
        const res = await api.get(`/api/incidents?limit=200&source=${filters.source}`);
        allItems.value = toArray(res);
      } catch (e) {
        allItems.value = [];
      }
    }

    async function loadList(silent = false) {
      if (!silent) loading.value = true;
      refreshing.value = true;
      listError.value = '';
      try {
        const qs = new URLSearchParams();
        if (filters.status) qs.set('status', filters.status);
        if (filters.target_id) qs.set('target_id', filters.target_id);
        if (filters.severity) qs.set('severity', filters.severity);
        qs.set('source', filters.source);
        qs.set('limit', String(filters.limit));
        qs.set('offset', String(filters.offset));
        const res = await api.get(`/api/incidents?${qs.toString()}`);
        const arr = toArray(res);
        items.value = arr;
        total.value = res && hasNum(res.total) ? Number(res.total) : arr.length;
      } catch (e) {
        listError.value = errorText(e);
        items.value = [];
        total.value = 0;
      } finally {
        loading.value = false;
        refreshing.value = false;
      }
    }

    function applyFilters() {
      filters.offset = 0;
      loadList(true);
    }

    // 把当前筛选、页码和正在看的异常写回地址栏：刷新、收藏、从通知跳回来都能还原同一视图。
    // 用 replaceState 而不是改 location.hash，避免触发全局路由重新挂载整个页面。
    function syncHash() {
      if (!alive) return;
      // 仅当地址栏仍停留在本页时写回查询参数，避免卸载/跳转竞态把用户带回旧路由
      if ((window.location.hash || '').split('?')[0] !== hashBase.value.split('?')[0]) return;
      const qs = new URLSearchParams();
      if (filters.status) qs.set('status', filters.status);
      if (filters.target_id) qs.set('target_id', filters.target_id);
      if (filters.severity) qs.set('severity', filters.severity);
      if (!lockedSource.value && filters.source !== 'monitor') qs.set('source', filters.source);
      if (filters.offset > 0) qs.set('offset', String(filters.offset));
      if (drawerOpen.value && selectedId.value) qs.set('id', selectedId.value);
      const hash = `${hashBase.value}${qs.toString() ? '?' + qs.toString() : ''}`;
      if (window.location.hash !== hash) {
        window.history.replaceState(null, '', hash);
      }
    }

    // 下拉与复选框都走 v-model，这里统一 watch 触发请求：
    // 同一个控件上同时挂 @change 时，它会在 v-model 写回之前执行，导致请求漏掉刚选的值。
    let filtersReady = false;
    watch(
      () => [filters.status, filters.target_id, filters.severity],
      () => {
        if (!filtersReady) return;
        applyFilters();
        syncHash();
      }
    );

    function switchSource(src) {
      if (lockedSource.value) return;
      const next = src === 'dial' ? 'dial' : 'monitor';
      if (filters.source === next) return;
      filters.source = next;
    }

    watch(
      () => filters.source,
      () => {
        if (!filtersReady) return;
        filters.offset = 0;
        loadList(true);
        loadAll();
        syncHash();
      }
    );

    function resetFilters() {
      filters.status = '';
      filters.target_id = '';
      filters.severity = '';
      filters.offset = 0;
      loadList(true);
    }

    // 健康平台零异常时，引导用户查看历史已处置案例，避免"无从下手"。
    function showResolvedIncidents() {
      filters.status = 'resolved';
      filters.target_id = '';
      filters.severity = '';
      filters.offset = 0;
      loadList(true);
    }

    function changePage(delta) {
      const next = filters.offset + delta * filters.limit;
      if (next < 0) return;
      if (delta > 0 && filters.offset + filters.limit >= total.value) return;
      filters.offset = next;
      loadList(true);
      syncHash();
    }

    // ---------------- 批量处置 ----------------
    const selectableItems = computed(() => visibleItems.value.filter((it) => it.selectable));
    const selectedItems = computed(() => selectableItems.value.filter((it) => selectedIds.value.includes(it.id)));
    const allSelected = computed(() => selectableItems.value.length > 0 && selectedItems.value.length === selectableItems.value.length);

    function toggleOne(id) {
      if (selectedIds.value.includes(id)) selectedIds.value = selectedIds.value.filter((x) => x !== id);
      else selectedIds.value = selectedIds.value.concat([id]);
      batch.step = '';
    }
    function toggleAll() {
      selectedIds.value = allSelected.value ? [] : selectableItems.value.map((it) => it.id);
      batch.step = '';
    }
    function clearSelection() {
      selectedIds.value = [];
      batch.step = '';
    }

    // 列表刷新/筛选/翻页后，剔除已不在当前页或已关闭的勾选，避免批量动作作用在看不见的行上
    watch(visibleItems, (list) => {
      const valid = new Set(list.filter((it) => it.selectable).map((it) => it.id));
      const next = selectedIds.value.filter((id) => valid.has(id));
      if (next.length !== selectedIds.value.length) selectedIds.value = next;
      if (!next.length && batch.step) batch.step = '';
    });

    // 调用既有单条接口（路径写死，便于前端路由静态校验）：每条异常各自写入事件时间线与审计，失败项单独汇报并保留勾选。
    // 并发上限 4：SQLite 单连接串行落盘，并发过高只会排队；4 路已能把多条处置的总耗时压到约 1/4。
    async function postBatch(kind, ids, payload) {
      const ok = [];
      const failed = [];
      batch.done = 0;
      batch.total = ids.length;
      let cursor = 0;
      const worker = async () => {
        while (cursor < ids.length) {
          const id = ids[cursor++];
          try {
            if (kind === 'ack') {
              await api.post(`/api/incidents/${encodeURIComponent(id)}/ack`, payload);
            } else {
              await api.post(`/api/incidents/${encodeURIComponent(id)}/silence`, payload);
            }
            ok.push(id);
          } catch (e) {
            failed.push({ id, msg: errorText(e) });
          } finally {
            batch.done += 1;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, ids.length) }, () => worker()));
      // 并发完成后按原勾选顺序还原，失败提示与剩余勾选顺序保持稳定
      const order = new Map(ids.map((id, idx) => [id, idx]));
      ok.sort((a, b) => order.get(a) - order.get(b));
      failed.sort((a, b) => order.get(a.id) - order.get(b.id));
      return { ok, failed };
    }

    async function runBatchAck() {
      const ids = selectedItems.value.map((it) => it.id);
      if (!ids.length || batch.busy) return;
      batch.busy = true;
      try {
        const { ok, failed } = await postBatch('ack', ids, {
          owner: '本机值班',
          note: '异常工作台批量接手',
          actor: '批量操作',
        });
        if (failed.length) {
          toast(`已接手 ${ok.length} 条，失败 ${failed.length} 条：${failed[0].msg}`, 'warn', 6000);
          selectedIds.value = failed.map((f) => f.id);
        } else {
          toast(`已接手 ${ok.length} 条（负责人：本机值班）`);
          selectedIds.value = [];
        }
        batch.step = '';
        await Promise.all([loadList(true), loadAll()]);
      } finally {
        batch.busy = false;
      }
    }

    async function runBatchSilence(minutes) {
      const ids = selectedItems.value.map((it) => it.id);
      if (!ids.length || batch.busy) return;
      const mins = SILENCE_OPTIONS.includes(Number(minutes)) ? Number(minutes) : 60;
      batch.busy = true;
      try {
        const { ok, failed } = await postBatch('silence', ids, {
          until: localIsoAfterMinutes(mins),
          note: `异常工作台批量静默 ${silenceLabel(mins)}`,
          actor: '批量操作',
        });
        if (ok.length) setSilenceMinutes(mins);
        if (failed.length) {
          toast(`已静默 ${ok.length} 条，失败 ${failed.length} 条：${failed[0].msg}`, 'warn', 6000);
          selectedIds.value = failed.map((f) => f.id);
        } else {
          toast(`已静默 ${ok.length} 条（${silenceLabel(mins)}），到期自动恢复提醒`);
          selectedIds.value = [];
        }
        batch.step = '';
        await Promise.all([loadList(true), loadAll()]);
      } finally {
        batch.busy = false;
      }
    }

    // ---------------- 详情 ----------------
    const detailTargetId = computed(() => {
      const d = detail.value;
      if (!d) return '';
      return d.target_id || (d.target && d.target.id) || '';
    });
    const detailTargetName = computed(() => {
      const d = detail.value;
      if (!d) return '';
      if (d.target_name) return String(d.target_name);
      const id = detailTargetId.value;
      return id ? (targetNameMap.value[id] || String(id)) : '';
    });
    const detailStatus = computed(() => statusMeta(detail.value && detail.value.status));
    const detailSeverity = computed(() => SEVERITY_BUCKETS[sevBucket(detail.value && (detail.value.severity || detail.value.level))]);
    // 来源事件：异常由监测事件生成时会记录原事件编号，可跳回监测时间线核对现场
    const sourceEventId = computed(() => String((detail.value && detail.value.source_event_id) || ''));
    // 来源事件快照：进抽屉时按编号取一次，直接看到触发时的现场
    const sourceEvent = ref(null);
    const sourceEventLoading = ref(false);
    let sourceEventLoadedFor = '';
    async function loadSourceEvent() {
      const id = sourceEventId.value;
      if (!id || sourceEventLoadedFor === id) return;
      sourceEventLoadedFor = id;
      sourceEventLoading.value = true;
      try {
        sourceEvent.value = await api.get('/api/monitor/events/' + encodeURIComponent(id));
      } catch (e) {
        sourceEvent.value = null;
      } finally {
        sourceEventLoading.value = false;
      }
    }
    watch(sourceEventId, () => {
      sourceEvent.value = null;
      sourceEventLoadedFor = '';
      loadSourceEvent();
    }, { immediate: true });
    const sourceEventText = computed(() => (sourceEvent.value ? eventDetailText(sourceEvent.value.detail, '') : ''));
    const sourceEventDuration = computed(() => {
      const ev = sourceEvent.value;
      if (!ev) return '';
      if (ev.ended_at) return `持续 ${fmtDuration(ev.duration_sec || 0)}`;
      const start = Date.parse(ev.started_at);
      if (!Number.isFinite(start)) return '尚未恢复';
      return `已持续 ${fmtDuration(Math.max(0, (Date.now() - start) / 1000))}`;
    });
    // 触发时刻的最近一次采样（后端随事件带回），回答「当时有多糟」
    const triggerText = computed(() => {
      const s = sourceEvent.value && sourceEvent.value.trigger_sample;
      if (!s) return '';
      const statusMap = { healthy: '健康', degraded: '亚健康', abnormal: '异常', unhealthy: '异常', offline: '离线', learning: '学习期', unknown: '未知' };
      const parts = [];
      if (s.score !== null && s.score !== undefined) {
        parts.push(`健康分 ${Math.round(Number(s.score))}${s.status ? '（' + (statusMap[s.status] || s.status) + '）' : ''}`);
      } else if (s.status) {
        parts.push(`状态 ${statusMap[s.status] || s.status}`);
      }
      if (s.health_ok === false) parts.push('健康检查失败');
      if (s.health_ok !== false && s.health_latency_ms !== null && s.health_latency_ms !== undefined) {
        parts.push(`健康检查 ${Math.round(Number(s.health_latency_ms))}ms`);
      }
      if (s.kv_cache_usage_perc !== null && s.kv_cache_usage_perc !== undefined) {
        parts.push(`KV ${(Number(s.kv_cache_usage_perc) * 100).toFixed(1)}%`);
      }
      if (s.num_requests_waiting !== null && s.num_requests_waiting !== undefined) {
        parts.push(`排队 ${s.num_requests_waiting} / 运行 ${s.num_requests_running === null || s.num_requests_running === undefined ? 0 : s.num_requests_running}`);
      }
      if (s.ttft_avg_s !== null && s.ttft_avg_s !== undefined) {
        parts.push(`TTFT ${(Number(s.ttft_avg_s) * 1000).toFixed(0)}ms`);
      }
      if (s.avg_generation_throughput_toks_per_s !== null && s.avg_generation_throughput_toks_per_s !== undefined) {
        parts.push(`吞吐 ${Number(s.avg_generation_throughput_toks_per_s).toFixed(1)} token/s`);
      }
      if (!parts.length) return '';
      return `${parts.join(' · ')}（采样于 ${fmtTime(s.ts)}）`;
    });
    function openSourceEvent() {
      const eventId = sourceEventId.value;
      if (!eventId) return;
      const qs = new URLSearchParams();
      const tid = detailTargetId.value;
      if (tid) qs.set('target', tid);
      qs.set('event', eventId);
      window.location.hash = '#/monitor?' + qs.toString();
    }
    const evidence = computed(() => normalizeEvidence(detail.value && (detail.value.evidence || detail.value.evidences)));
    const suggestions = computed(() => normalizeSuggestions(detail.value && (detail.value.suggestions || detail.value.recommendations || detail.value.advice)));
    const isClosed = computed(() => detailStatus.value.order >= 4);
    // 「复发」：人工关闭后同一目标同一类型再次出现时，后端会记录上一条异常与关闭原因
    const recurrence = computed(() => {
      const ev = (detail.value && detail.value.evidence) || {};
      if (!ev || !ev.previous_incident_id) return null;
      return {
        previousId: String(ev.previous_incident_id),
        count: hasNum(ev.recurrence_count) ? Number(ev.recurrence_count) : null,
        reason: ev.previous_close_reason ? String(ev.previous_close_reason) : '',
        at: ev.previous_resolved_at || '',
      };
    });
    const drawerTitle = computed(() => (detail.value ? String(detail.value.title || detail.value.summary || '异常详情') : '异常详情'));
    const drawerSub = computed(() => {
      if (!detail.value) return '';
      const parts = [detailTargetName.value || '未关联目标', detailStatus.value.label, detailSeverity.value.label];
      return parts.filter(Boolean).join(' · ');
    });

    async function loadEvents(id) {
      eventsNote.value = '';
      try {
        const res = await api.get(`/api/incidents/${encodeURIComponent(id)}/events`);
        events.value = normalizeEvents(res);
      } catch (e) {
        events.value = [];
        eventsNote.value = errorText(e);
      }
    }

    async function loadAudit(id) {
      auditNote.value = '';
      try {
        const res = await api.get(`/api/audit?object_type=incident&object_id=${encodeURIComponent(id)}&limit=50&offset=0`);
        audit.value = normalizeAudit(res);
      } catch (e) {
        audit.value = [];
        auditNote.value = errorText(e);
      }
    }

    async function loadBaseline(targetId) {
      baselineNote.value = '';
      try {
        const res = await api.get(`/api/targets/${encodeURIComponent(targetId)}/baseline?days=7`);
        baseline.value = normalizeBaseline(res);
      } catch (e) {
        baseline.value = null;
        baselineNote.value = errorText(e);
      }
    }

    async function loadChanges(targetId) {
      changesNote.value = '';
      try {
        const res = await api.get(`/api/targets/${encodeURIComponent(targetId)}/changes`);
        changes.value = normalizeChanges(res);
      } catch (e) {
        changes.value = [];
        changesNote.value = errorText(e);
      }
    }

    async function openDetail(id) {
      if (!id || !alive) return;
      selectedId.value = String(id);
      drawerOpen.value = true;
      activeTab.value = 'actions';
      syncHash();
      detailLoading.value = true;
      detailError.value = '';
      detail.value = null;
      events.value = [];
      audit.value = [];
      baseline.value = null;
      changes.value = [];
      try {
        const res = await api.get(`/api/incidents/${encodeURIComponent(id)}`);
        detail.value = res && res.incident ? res.incident : res;
      } catch (e) {
        detailError.value = errorText(e);
      } finally {
        detailLoading.value = false;
      }
      if (!alive) return;
      const tid = detailTargetId.value;
      const isDialAlert = String((detail.value && detail.value.kind) || '') === 'slo';
      baselineNote.value = '';
      if (tid && isDialAlert) baselineNote.value = '拨测告警不展示监测基线';
      await Promise.all([
        loadEvents(String(id)),
        loadAudit(String(id)),
        tid && !isDialAlert ? loadBaseline(tid) : Promise.resolve(),
        tid ? loadChanges(tid) : Promise.resolve(),
      ]);
    }

    function closeDetail() {
      drawerOpen.value = false;
      selectedId.value = '';
      syncHash();
    }

    // ---------------- 处置动作 ----------------
    function clearErrors() {
      errors.owner = '';
      errors.close_reason = '';
      errors.until = '';
    }

    function markError(field, message) {
      errors[field] = message;
      toast(message, 'warn');
    }

    async function refreshAfterAction(id) {
      await Promise.all([loadList(true), loadAll(), loadEvents(id), loadAudit(id)]);
      try {
        const res = await api.get(`/api/incidents/${encodeURIComponent(id)}`);
        detail.value = res && res.incident ? res.incident : res;
      } catch (e) {
        /* 详情刷新失败不阻断：保留上一次详情 */
      }
    }

    async function submit(kind) {
      const id = selectedId.value;
      if (!id || submitting.value) return;
      clearErrors();
      let url = '';
      let payload = {};
      let doneLabel = '';
      if (kind === 'ack') {
        if (!form.owner.trim()) return markError('owner', '确认人不能为空');
        url = `/api/incidents/${encodeURIComponent(id)}/ack`;
        payload = { owner: form.owner.trim(), note: form.note.trim() };
        doneLabel = '已确认';
      } else if (kind === 'silence') {
        if (!form.until) return markError('until', '请选择静默截止时间');
        url = `/api/incidents/${encodeURIComponent(id)}/silence`;
        payload = { until: form.until.length === 16 ? `${form.until}:00` : form.until, note: form.note.trim() };
        doneLabel = '已静默';
      } else {
        if (CLOSING_STATUSES.includes(kind) && !form.close_reason.trim()) {
          return markError('close_reason', '关闭原因必填');
        }
        url = `/api/incidents/${encodeURIComponent(id)}/status`;
        payload = {
          status: kind,
          note: form.note.trim(),
          close_reason: form.close_reason.trim() ? form.close_reason.trim() : null,
        };
        doneLabel = kind === 'open' ? '已重新打开' : statusMeta(kind).label;
      }
      submitting.value = kind;
      try {
        await api.post(url, payload);
        toast(`已提交：${doneLabel}`);
        form.note = '';
        if (CLOSING_STATUSES.includes(kind)) form.close_reason = '';
        if (kind === 'silence') form.until = '';
        await refreshAfterAction(id);
        // 关闭后自动做一次验证采样：把"是否真的恢复"写进事件流，而不是只靠人工判断
        if (CLOSING_STATUSES.includes(kind)) await verifyAfterClose(id);
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      } finally {
        submitting.value = '';
      }
    }

    // ---------------- 验证与采样入口 ----------------
    function goVerifyDial() {
      const tid = detailTargetId.value;
      const qs = new URLSearchParams();
      qs.set('tab', 'strategies');
      if (tid) qs.set('target', tid);
      window.location.hash = `#/dial-management?${qs.toString()}`;
    }

    function goSampling() {
      window.location.hash = '#/monitor';
    }

    function goAllAlerts() {
      const qs = new URLSearchParams();
      if (filters.status) qs.set('status', filters.status);
      window.location.hash = '#/incidents' + (qs.toString() ? '?' + qs.toString() : '');
    }

    const SAMPLE_STATUS_LABEL = {
      healthy: '健康',
      degraded: '亚健康',
      abnormal: '异常',
      offline: '离线',
      unknown: '未知',
    };

    async function verifyAfterClose(id) {
      if (!id) return;
      verify.busy = true;
      verify.error = '';
      verify.result = null;
      try {
        const res = await api.post(`/api/incidents/${encodeURIComponent(id)}/verify`, {});
        const s = (res && res.sample) || {};
        verify.result = {
          status: s.status ? String(s.status) : 'unknown',
          score: s.score !== undefined ? s.score : null,
          healthOk: s.health_ok,
          latency: s.health_latency_ms !== undefined ? s.health_latency_ms : null,
          ts: s.ts || '',
          recovered: s.status === 'healthy' || s.status === 'degraded',
        };
        const label = SAMPLE_STATUS_LABEL[verify.result.status] || verify.result.status;
        if (verify.result.recovered) toast('关闭后验证：' + label);
        else toast('关闭后验证：' + label + '，问题可能仍存在，已按「复发」规则处理', 'warn', 6000);
      } catch (e) {
        verify.error = errorText(e);
        toast('关闭后验证失败：' + verify.error, 'warn', 5000);
      } finally {
        verify.busy = false;
        await refreshAfterAction(id);
      }
    }

    async function sampleNow() {
      const tid = detailTargetId.value;
      if (!tid || verify.busy) return;
      verify.busy = true;
      verify.error = '';
      verify.result = null;
      try {
        const res = await api.post(`/api/monitor/sample/${encodeURIComponent(tid)}`, {});
        verify.result = {
          status: res && res.status ? String(res.status) : 'unknown',
          score: res && res.score !== undefined ? res.score : null,
          healthOk: res && res.health_ok,
          latency: res && res.health_latency_ms !== undefined ? res.health_latency_ms : null,
          ts: (res && res.ts) || '',
        };
        toast('采样完成：' + (SAMPLE_STATUS_LABEL[verify.result.status] || verify.result.status));
        await refreshAfterAction(selectedId.value);
      } catch (e) {
        verify.error = errorText(e);
        toast(verify.error, 'error', 5000);
      } finally {
        verify.busy = false;
      }
    }

    onMounted(async () => {
      const q = props.query || {};
      if (q.status) filters.status = String(q.status);
      if (q.target_id) filters.target_id = String(q.target_id);
      if (q.severity) filters.severity = String(q.severity);
      if (lockedSource.value) filters.source = lockedSource.value;
      else if (q.source === 'dial' || q.source === 'monitor') filters.source = q.source;
      const offset = Number(q.offset);
      if (Number.isFinite(offset) && offset > 0) filters.offset = Math.floor(offset);
      form.until = defaultSilenceUntil();
      await Promise.all([loadTargets(), loadList(), loadAll()]);
      filtersReady = true;
      if (q.id) openDetail(String(q.id));
    });

    return {
      loading, refreshing, listError, items, total, allItems, targets, filters,
      visibleItems, statusCounts, STATUS_OPTIONS, SEVERITY_OPTIONS, STATUS_ACTIONS, TABS, CLOSING_STATUSES,
      drawerOpen, selectedId, activeTab, detailLoading, detailError, detail, events, eventsNote,
      audit, auditNote, baseline, baselineNote, changes, changesNote, submitting, form, errors, verify, SAMPLE_STATUS_LABEL,
      detailTargetId, detailTargetName, detailStatus, detailSeverity, evidence, suggestions,
      isClosed, recurrence, sourceEventId, openSourceEvent, sourceEvent, sourceEventLoading, sourceEventText, sourceEventDuration, triggerText,
      drawerTitle, drawerSub,
      loadList, applyFilters, resetFilters, switchSource, showResolvedIncidents, changePage, openDetail, closeDetail, submit,
      selectedIds, selectableItems, selectedItems, allSelected, toggleOne, toggleAll, clearSelection,
      batch, runBatchAck, runBatchSilence, SILENCE_OPTIONS, silenceLabel, store,
      goVerifyDial, goSampling, goAllAlerts, sampleNow,
      hasNum, fmtValue, fmtTime, lockedSource, pageTitle, pageDesc,
    };
  },
  template: `
  <div class="fade-in incidents-page">
    <PageHead :title="pageTitle" :desc="pageDesc">
      <template #actions>
        <div v-if="!lockedSource" class="segmented" role="group" aria-label="告警来源切换">
          <button type="button" :class="{ active: filters.source === 'monitor' }" :aria-pressed="filters.source === 'monitor' ? 'true' : 'false'"
                  @click="switchSource('monitor')">监测告警</button>
          <button type="button" :class="{ active: filters.source === 'dial' }" :aria-pressed="filters.source === 'dial' ? 'true' : 'false'"
                  @click="switchSource('dial')">拨测告警</button>
        </div>
        <button v-if="lockedSource" class="btn btn-sm btn-ghost" @click="goAllAlerts">全部告警</button>
        <button class="btn" @click="loadList(true)" :disabled="refreshing"><span v-if="refreshing" class="spinner"></span>刷新</button>
      </template>
    </PageHead>

    <div class="kpi-grid mb16">
      <Kpi label="待处理" :value="loading ? null : statusCounts.open" unit="个" :tone="statusCounts.open > 0 ? 'bad' : 'ok'"
        tip="最近 200 条异常中状态为「待处理」的数量。" :sub="'样本 ' + statusCounts.total + ' 条'" />
      <Kpi label="处理中" :value="loading ? null : statusCounts.in_progress" unit="个" tone=""
        tip="已被认领并处于处理中的异常数量。" sub="含已确认后进入处理流程的异常" />
      <Kpi label="已静默" :value="loading ? null : statusCounts.silenced" unit="个" tone=""
        tip="处于静默期内、暂不告警的异常数量。" sub="静默到期后自动恢复告警" />
      <Kpi label="当前页结果" :value="loading ? null : visibleItems.length" unit="条" tone=""
        tip="当前筛选条件下本页返回的异常条数；分页由服务端 limit/offset 控制。" :sub="'共 ' + total + ' 条 · 每页 ' + filters.limit" />
    </div>

    <div class="card card-pad">
      <SectionHead :title="filters.source === 'dial' ? '拨测告警列表' : '监测告警列表'" :desc="(filters.source === 'dial' ? '来自拨测 SLO 看守' : '来自监测事件') + '；按级别排序，状态 / 目标 / 级别 / 来源筛选均由服务端生效'">
        <template #actions>
          <span class="small muted">共 {{ visibleItems.length }} / {{ total }} 条</span>
        </template>
      </SectionHead>

      <FilterBar>
        <span class="filter-label">筛选</span>
        <select class="input" v-model="filters.status" aria-label="按状态筛选异常">
          <option v-for="o in STATUS_OPTIONS" :key="'s-' + o.v" :value="o.v">{{ o.label }}</option>
        </select>
        <select class="input" v-model="filters.target_id" aria-label="按目标筛选异常">
          <option value="">全部目标</option>
          <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name || t.id }}</option>
        </select>
        <select class="input" v-model="filters.severity" aria-label="按级别筛选异常">
          <option v-for="o in SEVERITY_OPTIONS" :key="'v-' + o.v" :value="o.v">{{ o.label }}</option>
        </select>
        <button class="btn btn-sm btn-ghost" @click="resetFilters">重置</button>
      </FilterBar>

      <Callout v-if="listError" tone="bad" title="异常列表加载失败">
        <div>原因：{{ listError }}</div>
        <div>建议：确认本机平台进程仍在运行后重试。</div>
        <div class="mt8"><button class="btn btn-sm" @click="loadList()">重试</button></div>
      </Callout>

      <div v-if="selectedItems.length" class="flex flex-wrap" style="gap:8px;align-items:center;margin-bottom:12px">
        <span class="small">已选 {{ selectedItems.length }} / {{ selectableItems.length }} 条可处置异常</span>
        <template v-if="batch.step === ''">
          <button class="btn btn-sm" :disabled="batch.busy" @click="batch.step = 'ack'">批量接手</button>
          <button class="btn btn-sm" :disabled="batch.busy" @click="batch.step = 'silence'">批量静默</button>
          <button class="btn btn-sm btn-ghost" :disabled="batch.busy" @click="clearSelection">取消选择</button>
        </template>
        <template v-else-if="batch.step === 'ack'">
          <span class="small">确认将 {{ selectedItems.length }} 条异常接手（负责人：本机值班）？</span>
          <button class="btn btn-sm btn-primary" :disabled="batch.busy" @click="runBatchAck">{{ batch.busy ? ('处理中 ' + batch.done + ' / ' + batch.total + '…') : '确认接手' }}</button>
          <button class="btn btn-sm" :disabled="batch.busy" @click="batch.step = ''">取消</button>
        </template>
        <template v-else-if="batch.step === 'silence'">
          <span class="small">静默时长（{{ selectedItems.length }} 条）：</span>
          <button v-for="m in SILENCE_OPTIONS" :key="m" class="btn btn-sm"
            :class="store.silenceMinutes === m ? 'btn-primary' : ''" :disabled="batch.busy"
            :aria-label="'批量静默 ' + silenceLabel(m)" @click="runBatchSilence(m)">{{ silenceLabel(m) }}</button>
          <span v-if="batch.busy" class="small muted">处理中 {{ batch.done }} / {{ batch.total }}…</span>
          <button class="btn btn-sm" :disabled="batch.busy" @click="batch.step = ''">取消</button>
        </template>
      </div>

      <div v-if="loading" class="card-pad"><LoadingBlock :rows="4" /></div>
      <EmptyState v-else-if="!visibleItems.length"
        title="没有符合条件的异常"
        desc="当前目标可能全部健康。可放宽筛选，或查看历史已处置案例熟悉处置流程。">
        <button class="btn" @click="resetFilters">重置筛选</button>
        <button class="btn btn-sm" @click="showResolvedIncidents">查看历史已处置异常</button>
      </EmptyState>
      <div v-else class="table-wrap">
        <table class="table dense">
          <thead>
            <tr>
              <th>
                <input type="checkbox" :checked="allSelected" :disabled="!selectableItems.length"
                  aria-label="全选当前页可处置异常" @change="toggleAll" />
              </th>
              <th>级别</th>
              <th>异常</th>
              <th>目标</th>
              <th>状态</th>
              <th>负责人</th>
              <th class="num">首次发现</th>
              <th class="num">最近更新</th>
              <th class="num actions-col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="it in visibleItems" :key="it.id" class="table-click" @click="openDetail(it.id)">
              <td @click.stop>
                <input type="checkbox" :checked="selectedIds.includes(it.id)" :disabled="!it.selectable"
                  :aria-label="'选择异常：' + it.title" @change="toggleOne(it.id)" />
              </td>
              <td><StBadge :status="it.severityMeta.badge" :label="it.severityMeta.label" /></td>
              <td>
                <div class="cell-strong">{{ it.title }}</div>
                <div class="small muted" v-if="it.closeReason">关闭原因：{{ it.closeReason }}</div>
                <div class="small muted" v-if="it.silenced">已静默至 {{ fmtTime(it.silencedUntil) }}</div>
                <div class="small muted" v-if="it.recurrenceCount">复发第 {{ it.recurrenceCount }} 次（同目标同类型此前已关闭）</div>
              </td>
              <td class="small"><div class="truncate" style="max-width:168px" :title="it.targetName">{{ it.targetName }}</div></td>
              <td><StBadge :status="it.statusMeta.badge" :label="it.statusMeta.label" /></td>
              <td class="small">{{ it.owner || '—' }}</td>
              <td class="num nowrap small">{{ fmtTime(it.firstSeen) }}</td>
              <td class="num nowrap small">{{ fmtTime(it.lastSeen) }}</td>
              <td class="num actions-col">
                <button class="btn btn-sm btn-primary" :aria-label="'处置异常：' + it.title" @click.stop="openDetail(it.id)">处置</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex between mt12" v-if="!loading && total > filters.limit">
        <span class="small muted">第 {{ Math.floor(filters.offset / filters.limit) + 1 }} 页 · 每页 {{ filters.limit }} 条</span>
        <div class="flex" style="gap:6px">
          <button class="btn btn-sm" @click="changePage(-1)" :disabled="filters.offset <= 0">上一页</button>
          <button class="btn btn-sm" @click="changePage(1)" :disabled="filters.offset + filters.limit >= total">下一页</button>
        </div>
      </div>
    </div>

    <Drawer v-if="drawerOpen" :title="drawerTitle" :subtitle="drawerSub" size="wide" @close="closeDetail">
      <div v-if="detailLoading" class="card-pad"><LoadingBlock :rows="4" /></div>
      <Callout v-else-if="detailError" tone="bad" title="异常详情加载失败">
        <div>原因：{{ detailError }}</div>
        <div class="mt8"><button class="btn btn-sm" @click="openDetail(selectedId)">重试</button></div>
      </Callout>
      <template v-else-if="detail">
        <div class="kv-list mb12">
          <div class="kv"><span class="kv-k">状态</span><span class="kv-v"><StBadge :status="detailStatus.badge" :label="detailStatus.label" /></span></div>
          <div class="kv"><span class="kv-k">级别</span><span class="kv-v"><StBadge :status="detailSeverity.badge" :label="detailSeverity.label" /></span></div>
          <div class="kv"><span class="kv-k">目标</span><span class="kv-v">{{ detailTargetName || '—' }}</span></div>
          <div class="kv" v-if="sourceEventId"><span class="kv-k">来源事件</span><span class="kv-v"><button class="btn btn-sm btn-ghost" @click="openSourceEvent">在监测时间线查看</button></span></div>
          <div class="kv"><span class="kv-k">负责人</span><span class="kv-v">{{ detail.owner || '—' }}</span></div>
          <div class="kv"><span class="kv-k">首次发现</span><span class="kv-v mono">{{ fmtTime(detail.first_seen_at || detail.created_at || detail.started_at) }}</span></div>
          <div class="kv"><span class="kv-k">最近更新</span><span class="kv-v mono">{{ fmtTime(detail.last_seen_at || detail.updated_at) }}</span></div>
          <div class="kv" v-if="detail.silenced_until || detail.silence_until"><span class="kv-k">静默至</span><span class="kv-v mono">{{ fmtTime(detail.silenced_until || detail.silence_until) }}</span></div>
          <div class="kv" v-if="detail.close_reason"><span class="kv-k">关闭原因</span><span class="kv-v">{{ detail.close_reason }}</span></div>
        </div>

        <div class="card card-pad mb12" v-if="sourceEventId">
          <div class="flex between" style="gap:8px">
            <div style="font-weight:600;font-size:13px">来源事件现场</div>
            <span class="small muted" v-if="sourceEventLoading">读取中…</span>
          </div>
          <template v-if="sourceEvent">
            <div class="small flex flex-wrap" style="gap:6px;margin-top:4px;align-items:center">
              <span style="font-weight:600">{{ sourceEvent.title || sourceEvent.kind || '监测事件' }}</span>
              <StBadge :status="sourceEvent.severity === 'critical' ? 'error' : 'warn'" :label="sourceEvent.severity === 'critical' ? '严重' : '警告'" />
              <StBadge :status="sourceEvent.status === 'open' ? 'error' : 'ok'" :label="sourceEvent.status === 'open' ? '进行中' : '已恢复'" />
            </div>
            <div class="small muted" style="margin-top:2px">
              {{ sourceEvent.target_name || detailTargetName || '目标' }} · 开始 {{ fmtTime(sourceEvent.started_at) }}
              · {{ sourceEvent.ended_at ? '结束 ' + fmtTime(sourceEvent.ended_at) : '尚未恢复' }} · {{ sourceEventDuration }}
            </div>
            <div class="small" v-if="sourceEventText" style="margin-top:4px">现场数据：{{ sourceEventText }}</div>
            <div class="small" v-if="triggerText" style="margin-top:4px">触发时采样：{{ triggerText }}</div>
            <div class="mt8"><button class="btn btn-sm" @click="openSourceEvent">查看监测时间线</button></div>
          </template>
          <div v-else-if="!sourceEventLoading" class="small muted" style="margin-top:4px">该事件详情已被清理，仅保留编号 {{ sourceEventId }}。</div>
        </div>

        <Callout v-if="recurrence" tone="warn" title="该异常为复发">
          <div>
            此前已被人工关闭<template v-if="recurrence.count"> {{ recurrence.count }} 次</template><template v-if="recurrence.at">，最近一次关闭于 {{ fmtTime(recurrence.at) }}</template>。
            若同一问题反复出现，建议从「基线与变更」核对是否有持续存在的配置或容量问题。
          </div>
          <div v-if="recurrence.reason">上次关闭原因：{{ recurrence.reason }}</div>
          <div class="mt8"><button class="btn btn-sm" @click="openDetail(recurrence.previousId)">查看上次异常</button></div>
        </Callout>

        <div class="page-tabs-bar">
          <div class="segmented page-tabs" role="tablist" aria-label="异常详情页签">
            <button v-for="t in TABS" :key="t.key" type="button" role="tab"
                    :id="'inc-tab-' + t.key" :aria-controls="'inc-panel-' + t.key"
                    :aria-selected="activeTab === t.key" :class="{ active: activeTab === t.key }"
                    @click="activeTab = t.key">{{ t.label }}</button>
          </div>
        </div>

        <div v-if="activeTab === 'actions'" id="inc-panel-actions" role="tabpanel" aria-labelledby="inc-tab-actions">
          <div v-if="isClosed" class="card card-pad mb12">
            <SectionHead title="该异常已关闭" desc="关闭时监测事件已同步收尾；若问题仍然存在，下一轮采样会作为「复发」重新建立异常。">
              <template #actions>
                <button class="btn btn-sm" @click="submit('open')" :disabled="!!submitting">重新打开</button>
              </template>
            </SectionHead>
            <div class="small muted">
              关闭原因：{{ detail.close_reason || '—' }}<template v-if="detail.closed_by"> · 处理人 {{ detail.closed_by }}</template>
            </div>
          </div>
          <div v-else class="card card-pad mb12">
            <SectionHead title="处置动作" desc="确认、处理中、解决、忽略与误报；解决/忽略/误报必须填写关闭原因" />
            <div class="form-grid g2">
              <div class="form-row">
                <label for="inc-owner">确认人（确认时必填）</label>
                <input id="inc-owner" class="input" aria-label="确认人" v-model="form.owner" placeholder="如：张三 / 值班运维"
                       :aria-invalid="errors.owner ? 'true' : 'false'" />
                <div class="field-error" v-if="errors.owner" role="alert">{{ errors.owner }}</div>
              </div>
              <div class="form-row">
                <label for="inc-until">静默截止时间（静默时必填）</label>
                <input id="inc-until" class="input" type="datetime-local" aria-label="静默截止时间" v-model="form.until"
                       :aria-invalid="errors.until ? 'true' : 'false'" />
                <div class="field-error" v-if="errors.until" role="alert">{{ errors.until }}</div>
              </div>
              <div class="form-row span-2">
                <label for="inc-note">处置备注</label>
                <textarea id="inc-note" class="input" rows="2" aria-label="处置备注" v-model="form.note" placeholder="记录判断依据、验证结论或后续动作"></textarea>
              </div>
              <div class="form-row span-2">
                <label for="inc-close-reason">关闭原因（解决 / 忽略 / 误报必填）</label>
                <textarea id="inc-close-reason" class="input" rows="2" aria-label="关闭原因" v-model="form.close_reason"
                          placeholder="如：已验证拨测恢复正常 / 阈值过敏感，非真实故障"
                          :aria-invalid="errors.close_reason ? 'true' : 'false'"></textarea>
                <div class="field-error" v-if="errors.close_reason" role="alert">{{ errors.close_reason }}</div>
              </div>
            </div>
            <div class="flex flex-wrap mt12" style="gap:8px">
              <button class="btn btn-primary" @click="submit('ack')" :disabled="!!submitting">确认接手</button>
              <button v-for="a in STATUS_ACTIONS" :key="a.key" class="btn" @click="submit(a.key)" :disabled="!!submitting">{{ a.label }}</button>
              <button class="btn btn-ghost" @click="submit('silence')" :disabled="!!submitting">静默</button>
            </div>
          </div>

          <div class="card card-pad">
            <SectionHead title="验证与采样" desc="处置前后建议各做一次验证：拨测确认服务可用，监测采样确认指标恢复">
              <template #actions>
                <button class="btn btn-sm btn-primary" @click="sampleNow()" :disabled="verify.busy || !detailTargetId">
                  <span v-if="verify.busy" class="spinner"></span>{{ verify.busy ? '采样中' : '立即采样验证' }}
                </button>
                <button class="btn btn-sm" @click="goVerifyDial">发起验证拨测</button>
                <button class="btn btn-sm" @click="goSampling">查看监测采样</button>
              </template>
            </SectionHead>
            <Callout v-if="verify.error" tone="bad" title="采样验证失败">
              <div>原因：{{ verify.error }}</div>
              <div class="mt8"><button class="btn btn-sm" @click="sampleNow()">重试</button></div>
            </Callout>
            <div v-else-if="verify.result" class="small">
              最近一次采样：状态 {{ SAMPLE_STATUS_LABEL[verify.result.status] || verify.result.status }}
              <template v-if="verify.result.score !== null && verify.result.score !== undefined"> · 健康分 {{ verify.result.score }}</template>
              <template v-if="verify.result.healthOk !== false && verify.result.latency !== null && verify.result.latency !== undefined"> · 探活延迟 {{ verify.result.latency }} ms</template>
              <template v-if="verify.result.ts"> · {{ fmtTime(verify.result.ts) }}</template>
            </div>
            <div class="small muted" v-else>验证拨测将在「拨测任务 · 拨测策略」打开；若未自动选中目标，请手动选择「{{ detailTargetName || '该目标' }}」。验证结论可写入上方处置备注。</div>
          </div>

        </div>

        <div v-else-if="activeTab === 'evidence'" id="inc-panel-evidence" role="tabpanel" aria-labelledby="inc-tab-evidence">
          <div class="card card-pad mb12">
            <SectionHead title="证据" desc="触发该异常时的观测值与来源" />
            <EmptyState v-if="evidence.kind === 'none'" title="暂无证据" desc="该异常未附带证据数据。" />
            <div v-else-if="evidence.kind === 'text'" class="small">{{ evidence.text }}</div>
            <div v-else class="table-wrap">
              <table class="table dense">
                <thead><tr><th>指标</th><th>观测值</th><th>来源 / 说明</th></tr></thead>
                <tbody>
                  <tr v-for="(row, idx) in evidence.rows" :key="'ev-' + idx">
                    <td class="cell-strong">{{ row.label }}</td>
                    <td class="mono">{{ row.value }}<template v-if="row.unit"> {{ row.unit }}</template></td>
                    <td class="small muted">{{ row.note || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div class="card card-pad">
            <SectionHead title="处置建议" desc="平台根据证据与基线给出的建议动作，仅供参考" />
            <EmptyState v-if="!suggestions.length" title="暂无建议" desc="该异常未附带处置建议。" />
            <ul class="advice-list" v-else>
              <li v-for="(s, idx) in suggestions" :key="'sg-' + idx">
                <div class="cell-strong">{{ s.title }}</div>
                <div class="small muted" v-if="s.detail">{{ s.detail }}</div>
                <div class="small mono" v-if="s.action">{{ s.action }}</div>
              </li>
            </ul>
          </div>
        </div>

        <div v-else-if="activeTab === 'baseline'" id="inc-panel-baseline" role="tabpanel" aria-labelledby="inc-tab-baseline">
          <div class="card card-pad mb12">
            <SectionHead title="目标基线（近 7 天）" desc="当前值与基线的偏离用于判断是否为真实异常">
              <template #actions>
                <span class="small muted" v-if="baseline">样本 {{ baseline.sample === null || baseline.sample === undefined ? '—' : baseline.sample }}</span>
              </template>
            </SectionHead>
            <EmptyState v-if="!baseline || !baseline.rows.length" :title="baselineNote ? '基线暂不可用' : '暂无基线数据'"
              :desc="baselineNote ? ('原因：' + baselineNote) : '该目标尚未积累足够的基线样本。'" />
            <template v-else>
              <div class="small muted mb8" v-if="baseline.sufficient === false">样本量不足，基线仅供参考。</div>
              <div class="table-wrap">
                <table class="table dense">
                  <thead><tr><th>指标</th><th class="num">基线</th><th class="num">当前</th><th class="num">偏离</th><th>说明</th></tr></thead>
                  <tbody>
                    <tr v-for="(row, idx) in baseline.rows" :key="'bl-' + idx">
                      <td class="cell-strong">{{ row.label }}</td>
                      <td class="num mono">{{ fmtValue(row.baseline) }}<template v-if="row.unit"> {{ row.unit }}</template></td>
                      <td class="num mono">{{ fmtValue(row.current) }}</td>
                      <td class="num mono">{{ fmtValue(row.delta) }}</td>
                      <td class="small muted">{{ row.note || '—' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </div>

          <div class="card card-pad">
            <SectionHead title="变更时间线" desc="目标配置或环境变更记录，用于定位异常诱因" />
            <EmptyState v-if="!changes.length" :title="changesNote ? '变更记录暂不可用' : '暂无变更记录'"
              :desc="changesNote ? ('原因：' + changesNote) : '该目标近期没有配置或环境变更。'" />
            <ol class="timeline" v-else>
              <li v-for="c in changes" :key="'ch-' + c.id" class="timeline-item">
                <div class="timeline-time mono">{{ fmtTime(c.ts) }}</div>
                <div class="timeline-body">
                  <div class="cell-strong">{{ c.field }}</div>
                  <div class="small">{{ c.oldValue }} → {{ c.newValue }}</div>
                  <div class="small muted" v-if="c.source">来源：{{ c.source }}</div>
                </div>
              </li>
            </ol>
          </div>
        </div>

        <div v-else id="inc-panel-timeline" role="tabpanel" aria-labelledby="inc-tab-timeline">
          <div class="card card-pad mb12">
            <SectionHead title="事件时间线" desc="异常从发现到关闭的完整过程" />
            <EmptyState v-if="!events.length" :title="eventsNote ? '事件暂不可用' : '暂无事件记录'"
              :desc="eventsNote ? ('原因：' + eventsNote) : '该异常尚未产生事件。'" />
            <ol class="timeline" v-else>
              <li v-for="e in events" :key="'evt-' + e.id" class="timeline-item">
                <div class="timeline-time mono">{{ fmtTime(e.ts) }}</div>
                <div class="timeline-body">
                  <div class="cell-strong">{{ e.title }}</div>
                  <div class="small" v-if="e.detail">{{ e.detail }}</div>
                  <div class="small muted">{{ e.kind }}<template v-if="e.actor"> · {{ e.actor }}</template></div>
                </div>
              </li>
            </ol>
          </div>
          <div class="card card-pad">
            <SectionHead title="操作审计" desc="对该异常执行过的写操作记录" />
            <EmptyState v-if="!audit.length" :title="auditNote ? '审计记录暂不可用' : '暂无审计记录'"
              :desc="auditNote ? ('原因：' + auditNote) : '尚未对该异常执行写操作。'" />
            <div v-else class="table-wrap">
              <table class="table dense">
                <thead><tr><th>时间</th><th>动作</th><th>操作人</th><th>详情</th></tr></thead>
                <tbody>
                  <tr v-for="a in audit" :key="'au-' + a.id">
                    <td class="nowrap small mono">{{ fmtTime(a.ts) }}</td>
                    <td class="cell-strong">{{ a.action }}</td>
                    <td class="small">{{ a.actor || '—' }}</td>
                    <td class="small muted truncate">{{ a.detail }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <button class="btn" @click="closeDetail">关闭</button>
      </template>
    </Drawer>
  </div>`,
};
