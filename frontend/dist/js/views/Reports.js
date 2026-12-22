const { ref, reactive, computed, onMounted, watch } = window.Vue;
import { api } from '../api.js';
import { toast } from '../store.js';
import { Modal, ConfirmDialog, ChartBox, EmptyState, LoadingBlock } from '../components.js';
import { StBadge, Kpi, PageHead, SectionHead, FilterBar, Callout, Drawer } from '../ui.js';
import {
  fmtMs, fmtNum, fmtPct, fmtTime, fmtDuration, slotBadgeClass, errorText,
} from '../utils.js';

// 配置差异的中文标签与影响说明（对比页高亮用）
const CONFIG_LABELS = {
  concurrency: ['并发', '并发不同会直接改变排队与吞吐，指标差异不可归因于时段。'],
  input_tokens: ['输入长度', '输入长度影响 Prefill 耗时与 TTFT。'],
  max_tokens: ['输出长度', '输出长度影响 Decode 耗时、TPOT 与总吞吐。'],
  hit_rate: ['理论命中率', '命中率档位不同会改变缓存命中与 TTFT。'],
  stream: ['流式', '流式与非流式的 TTFT/TPOT 口径不同，不可直接比较。'],
  qps_limit: ['QPS 上限', '限速会限制实际并发压力。'],
  ramp_up_sec: ['斜坡升温', '斜坡会改变前段样本的负载水平。'],
  warmup_count: ['预热请求数', '预热影响缓存就绪状态与前段命中率。'],
  block_size: ['Block 大小', 'block 大小影响理论命中率计算口径。'],
};

function configLabel(key) {
  const hit = CONFIG_LABELS[key];
  return hit ? hit[0] : key;
}
function configNote(key) {
  const hit = CONFIG_LABELS[key];
  return hit ? hit[1] : '该配置存在差异，指标差异可能由配置而非时段造成。';
}

function badgeStatus(status) {
  if (status === 'circuit_open') return 'error';
  return status || 'unknown';
}

const STATUS_LABELS = {
  success: '成功',
  partial: '部分成功',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
  circuit_open: '已熔断',
  running: '运行中',
  queued: '排队中',
  skipped: '已跳过',
  unknown: '未知',
};

function statusLabel(status) {
  return STATUS_LABELS[status] || status || '未知';
}

// 压测历史与对比：列表检索、详情、报告下载、2–4 个任务横向对比
export const ReportsView = {
  components: { Modal, ConfirmDialog, ChartBox, EmptyState, LoadingBlock, StBadge, Kpi, PageHead, SectionHead, FilterBar, Callout, Drawer },
  props: { query: { type: Object, default: () => ({}) } },
  setup(props) {
    const targets = ref([]);
    const items = ref([]);
    const total = ref(0);
    const page = ref(0);
    const pageSize = 20;
    const loading = ref(true);
    const error = ref('');
    const filters = reactive({ target_id: '', status: '', kind: '', keyword: '' });
    const detail = reactive({ open: false, loading: false, error: '', record: null, report: null, reportBusy: false });
    // 报告为请求时现生成，下载期间禁用按钮避免重复触发多次生成
    const downloading = ref('');
    const delState = reactive({ open: false, record: null, loading: false });
    const rerunState = reactive({ open: false, record: null, loading: false });
    const compareState = reactive({ open: false, loading: false, error: '', data: null });
    const selected = ref([]);
    // 正在为哪一行查找同配置任务（按钮显示 loading，避免重复点击）
    const peerBusy = ref('');
    // 地址栏同步开关：挂载时先按深链回填筛选，回填过程不写地址栏、也不触发额外请求
    let hashReady = false;

    const STATUS_OPTIONS = [
      ['success', '成功'], ['partial', '部分成功'], ['failed', '失败'], ['cancelled', '已取消'],
      ['interrupted', '已中断'], ['circuit_open', '已熔断'], ['running', '运行中'], ['queued', '排队中'],
    ];

    async function loadTargets() {
      try {
        const res = await api.get('/api/targets');
        targets.value = res.items || [];
      } catch (e) { /* 目标列表失败不影响记录展示 */ }
    }

    function listQuery() {
      const params = new URLSearchParams();
      params.set('limit', String(pageSize));
      params.set('offset', String(page.value * pageSize));
      if (filters.target_id) params.set('target_id', filters.target_id);
      if (filters.status) params.set('status', filters.status);
      if (filters.kind) params.set('kind', filters.kind);
      if (filters.keyword && String(filters.keyword).trim()) params.set('keyword', String(filters.keyword).trim());
      return params.toString();
    }

    // 导出当前筛选下的压测任务（CSV，UTF-8 BOM），与列表口径一致
    async function exportTasks() {
      const qs = listQuery().replace(/(^|&)limit=[^&]*/, '').replace(/(^|&)offset=[^&]*/, '').replace(/^&|&$/g, '');
      try {
        const name = await api.download('/api/stress/tasks.csv' + (qs ? '?' + qs : ''), {
          fallbackName: 'stress-tasks.csv',
        });
        toast(`已导出：${name}`);
      } catch (e) {
        toast(errorText(e), 'error');
      }
    }

    async function loadList() {
      loading.value = true;
      error.value = '';
      try {
        const res = await api.get('/api/stress/tasks?' + listQuery());
        items.value = res.items || [];
        total.value = res.total || 0;
      } catch (e) {
        error.value = errorText(e);
        items.value = [];
        total.value = 0;
      } finally {
        loading.value = false;
      }
    }

    // 把筛选、页码与正在查看的任务写回地址栏：刷新、收藏、从通知或总览跳回来都能还原同一视图。
    // 用 replaceState 而不是改 location.hash，避免触发全局路由重新挂载整个页面。
    function syncHash() {
      if (!hashReady) return;
      const qs = new URLSearchParams();
      if (filters.target_id) qs.set('target_id', filters.target_id);
      if (filters.status) qs.set('status', filters.status);
      if (filters.kind) qs.set('kind', filters.kind);
      const kw = String(filters.keyword || '').trim();
      if (kw) qs.set('keyword', kw);
      if (page.value > 0) qs.set('page', String(page.value + 1));
      if (detail.open && detailId) qs.set('open', String(detailId));
      if (compareState.open && selected.value.length >= 2) qs.set('compare', selected.value.slice(0, 4).join(','));
      const hash = `#/reports${qs.toString() ? '?' + qs.toString() : ''}`;
      if ((window.location.hash || '').split('?')[0] !== '#/reports') return;
      if (window.location.hash !== hash) {
        window.history.replaceState(null, '', hash);
      }
    }

    function applyFilters() {
      page.value = 0;
      loadList();
      syncHash();
    }

    // 下拉只保留 v-model，由 watch 触发查询：同一控件上挂 @change 会在 v-model 写回前执行，请求会漏掉刚选的值
    watch(
      () => [filters.target_id, filters.status, filters.kind],
      () => {
        if (!hashReady) return;
        applyFilters();
      }
    );

    // 关键词逐字输入，300ms 防抖后查询，避免每敲一个字就打一次接口
    let keywordTimer = null;
    watch(
      () => filters.keyword,
      () => {
        if (!hashReady) return;
        if (keywordTimer) clearTimeout(keywordTimer);
        keywordTimer = setTimeout(() => applyFilters(), 300);
      }
    );
    function nextPage() {
      if ((page.value + 1) * pageSize < total.value) { page.value++; loadList(); syncHash(); }
    }
    function prevPage() {
      if (page.value > 0) { page.value--; loadList(); syncHash(); }
    }

    // 名称检索已由服务端完成（命中全部历史，而不仅当前页）
    const rows = computed(() => {
      return items.value.map((it) => {
        const s = it.summary || {};
        return {
          raw: it,
          id: it.id,
          name: it.name || '（未命名）',
          kind: it.kind,
          kindLabel: it.kind === 'group' ? '任务组' : '单任务',
          target_name: it.target_name || '',
          model_name: it.model_name || '',
          status: it.status,
          concurrency: it.concurrency,
          gpu_count: it.gpu_count || 1,
          success_rate: s.success_rate,
          qps: s.qps,
          per_gpu_gen_tps: s.per_gpu_gen_tps,
          sample_count: it.sample_count,
          sample_sufficient: it.sample_sufficient,
          time_slot: it.time_slot,
          created_at: it.created_at,
          duration_sec: it.duration_sec,
          selectable: it.status !== 'running',
        };
      });
    });
    const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

    // ---------------- 详情 ----------------
    let detailId = '';
    async function openDetail(id) {
      detailId = id;
      detail.open = true;
      detail.loading = true;
      detail.error = '';
      detail.record = null;
      detail.report = null;
      syncHash();
      try {
        detail.record = await api.get('/api/stress/tasks/' + id);
      } catch (e) {
        detail.error = errorText(e);
        toast(errorText(e), 'error');
      } finally {
        detail.loading = false;
      }
    }
    function closeDetail() {
      detail.open = false;
      detailId = '';
      syncHash();
    }
    function retryDetail() {
      if (detailId) openDetail(detailId);
    }

    async function refreshReportPath() {
      if (!detail.record) return;
      detail.reportBusy = true;
      try {
        detail.report = await api.get(`/api/stress/tasks/${detail.record.id}/report/info`);
        toast('报告路径已刷新');
      } catch (e) {
        toast(errorText(e), 'error');
      } finally {
        detail.reportBusy = false;
      }
    }

    const reportPath = computed(() => {
      if (detail.report && detail.report.html_path) return detail.report.html_path;
      const r = detail.record;
      return r && r.report_html_path ? r.report_html_path : '';
    });
    const reportDir = computed(() => (detail.report && detail.report.reports_dir ? detail.report.reports_dir : ''));

    const detailDiagnostics = computed(() => {
      const r = detail.record;
      const list = r && r.diagnostics ? r.diagnostics : [];
      return list.map((d) => (typeof d === 'string'
        ? { severity: 'info', title: d, detail: '' }
        : { severity: d.severity || 'info', title: d.title || '诊断', detail: d.detail || '' }));
    });

    const detailSuggestions = computed(() => {
      const r = detail.record;
      if (!r || r.kind !== 'group') return [];
      const rec = (r.summary && r.summary.recommendation) || r.recommendation || {};
      return [].concat(rec.reasons || [], rec.suggestions || []);
    });

    function diagClass(severity) {
      if (severity === 'critical') return 'bad';
      if (severity === 'warning') return 'warn';
      return 'info';
    }

    const detailSummaryRows = computed(() => {
      const r = detail.record;
      if (!r) return [];
      const s = r.summary || {};
      if (r.kind === 'group') {
        return [
          { label: '子任务数', value: String((s.rows || []).length || (r.children || []).length || 0), sub: '矩阵展开后的档位数量' },
          { label: '总样本量', value: String(r.sample_count || 0), sub: r.sample_sufficient ? '样本量充足' : '样本量不足' },
          { label: '最佳并发', value: recValue(s, 'best_concurrency'), sub: '满足 SLO 且每卡吞吐最高' },
          { label: '最大安全并发', value: recValue(s, 'max_safe_concurrency'), sub: '成功率达标最高档位' },
          { label: '吞吐拐点', value: recValue(s, 'knee'), sub: '增益 <10% 且 TTFT 上升 >20%' },
          { label: '总时长', value: fmtDuration(r.duration_sec || 0), sub: '各子任务累计正式耗时' },
        ];
      }
      return [
        { label: '成功率', value: fmtPct(s.success_rate, 2), sub: `${s.success_count || 0} / ${s.total_count || 0} 成功` },
        { label: 'QPS', value: fmtNum(s.qps, 3), sub: '成功请求 / 正式耗时' },
        { label: 'TTFT P50 / P95 / P99', value: `${fmtMs(s.ttft_p50_ms)} / ${fmtMs(s.ttft_p95_ms)} / ${fmtMs(s.ttft_p99_ms)}`, sub: '仅流式可测' },
        { label: 'TPOT P50 / P95 / P99', value: `${fmtMs(s.tpot_p50_ms)} / ${fmtMs(s.tpot_p95_ms)} / ${fmtMs(s.tpot_p99_ms)}`, sub: '毫秒/输出 Token' },
        { label: 'E2E P95', value: fmtMs(s.e2e_p95_ms), sub: '端到端延迟' },
        { label: '输出吞吐', value: `${fmtNum(s.generation_tps, 2)} tok/s`, sub: `每卡 ${fmtNum(s.per_gpu_gen_tps, 2)} tok/s` },
        { label: '理论 / 实际命中率', value: `${fmtPct(s.theoretical_hit_rate, 2)} / ${fmtPct(s.actual_hit_rate, 2)}`, sub: s.actual_hit_rate_source || '无数据' },
        { label: '样本量', value: String(s.total_count || r.sample_count || 0), sub: r.sample_sufficient ? '样本量充足' : '低于最小样本量，仅供参考' },
      ];
    });

    function recValue(summary, key) {
      const rec = (summary && summary.recommendation) || {};
      if (key === 'knee') return rec.knee ? String(rec.knee.concurrency) : '未出现';
      const v = rec[key];
      return v == null ? '—' : String(v);
    }

    const detailGroupRows = computed(() => {
      const r = detail.record;
      if (!r || r.kind !== 'group') return [];
      const s = r.summary || {};
      return s.rows || [];
    });

    const detailChartOption = computed(() => {
      const r = detail.record;
      const ts = r && r.timeseries ? r.timeseries : [];
      if (!ts.length) return null;
      return {
        tooltip: { trigger: 'axis' },
        legend: { top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: '#64748b', fontSize: 12 } },
        grid: { left: 12, right: 20, top: 40, bottom: 8, containLabel: true },
        xAxis: {
          type: 'value', name: '秒', min: 0,
          nameTextStyle: { color: '#94a3b8', fontSize: 11 },
          axisLine: { lineStyle: { color: '#e2e8f0' } },
          axisLabel: { color: '#94a3b8', fontSize: 11 },
          splitLine: { show: false },
        },
        yAxis: [
          { type: 'value', name: 'ms', nameTextStyle: { color: '#94a3b8', fontSize: 11 }, axisLabel: { color: '#94a3b8', fontSize: 11 }, splitLine: { lineStyle: { color: '#eef2f7' } } },
          { type: 'value', name: 'QPS / %', nameTextStyle: { color: '#94a3b8', fontSize: 11 }, axisLabel: { color: '#94a3b8', fontSize: 11 }, splitLine: { show: false } },
        ],
        series: [
          { name: 'TTFT P95', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2.2 }, color: '#2563eb', data: ts.map((b) => [b.t, b.ttft_p95_ms]) },
          { name: 'QPS', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, color: '#0d9488', yAxisIndex: 1, data: ts.map((b) => [b.t, b.qps]) },
          { name: '实际命中率', type: 'line', smooth: true, symbol: 'none', lineStyle: { width: 2 }, color: '#f59e0b', yAxisIndex: 1, data: ts.map((b) => [b.t, b.actual_hit_rate]) },
        ],
      };
    });

    // ---------------- 对比 ----------------
    function toggleSelect(id) {
      const idx = selected.value.indexOf(id);
      if (idx >= 0) {
        selected.value.splice(idx, 1);
        return;
      }
      if (selected.value.length >= 4) {
        toast('最多选择 4 个任务进行对比', 'warn');
        return;
      }
      selected.value.push(id);
    }
    function clearSelect() {
      selected.value = [];
    }

    async function runCompare() {
      if (selected.value.length < 2) {
        toast('请至少勾选 2 个已完成任务', 'warn');
        return;
      }
      compareState.open = true;
      compareState.loading = true;
      compareState.error = '';
      compareState.data = null;
      syncHash();
      try {
        compareState.data = await api.get('/api/stress/compare?ids=' + selected.value.join(','));
      } catch (e) {
        compareState.error = errorText(e);
      } finally {
        compareState.loading = false;
      }
    }

    // 与同配置任务对比：由后端在同目标、同类型、非运行中的任务里找配置差异最少的一个，
    // 找到后自动勾选并直接打开对比弹窗；没有候选时只提示，不改动当前勾选。
    async function compareWithPeer(row) {
      if (peerBusy.value) return;
      peerBusy.value = row.id;
      try {
        const res = await api.get(`/api/stress/tasks/${encodeURIComponent(row.id)}/similar`);
        const peer = res && res.peer;
        if (!peer || !peer.id) {
          toast((res && res.reason) || '没有找到同配置的已完成任务，可手动勾选对比', 'warn');
          return;
        }
        selected.value = [row.id, peer.id];
        if (res.exact) {
          toast(`已匹配同配置任务：${peer.name}`);
        } else {
          const labels = (res.config_diffs || []).map((k) => configLabel(k)).join('、');
          toast(`未找到完全同配置，已选最接近的「${peer.name}」（差异：${labels}）`, 'warn');
        }
        await runCompare();
      } catch (e) {
        toast(errorText(e), 'error');
      } finally {
        peerBusy.value = '';
      }
    }

    // 对比结果导出 CSV：以当前对比弹窗里的任务顺序为准
    async function exportCompareCsv() {
      const tasks = (compareState.data && compareState.data.tasks) || [];
      const ids = tasks.map((t) => t.id).filter(Boolean);
      if (ids.length < 2) {
        toast('请先对比至少两个任务', 'warn');
        return;
      }
      try {
        const name = await api.download('/api/stress/compare.csv?ids=' + encodeURIComponent(ids.join(',')), {
          fallbackName: 'stress-compare.csv',
        });
        toast(`已导出：${name}`);
      } catch (e) {
        toast(errorText(e), 'error');
      }
    }

    function closeCompare() {
      compareState.open = false;
      syncHash();
    }

    function fmtCell(v) {
      if (v === null || v === undefined || v === '') return '—';
      if (typeof v === 'boolean') return v ? '是' : '否';
      if (typeof v === 'number') return Number.isInteger(v) ? String(v) : fmtNum(v, 2);
      return String(v);
    }

    // 对比结论（后端 verdict）：把关键指标差异与配置差异对齐，缺失时降级为空结论不报错
    const compareVerdict = computed(() => {
      const d = compareState.data;
      const v = (d && d.verdict) || null;
      if (!v) return { comparable: true, headline: '', notes: [], highlights: [], tone: 'info' };
      const notes = v.notes || [];
      const levels = notes.map((n) => n.level);
      const tone = v.comparable === false || levels.includes('bad') ? 'bad' : (levels.includes('warn') ? 'warn' : 'info');
      return { ...v, notes, highlights: v.highlights || [], tone };
    });

    // 阈值来自后端 verdict.thresholds（设置页可调），缺失时回退默认口径
    const compareThresholdDesc = computed(() => {
      const th = compareVerdict.value.thresholds || {};
      const diff = th.diff_pct !== undefined ? th.diff_pct : 5;
      const succ = th.success_pp !== undefined ? th.success_pp : 0.5;
      const hit = th.hit_pp !== undefined ? th.hit_pp : 1;
      return `相对差异 ≥ ${diff}%（QPS/吞吐/三项 P95）、成功率 ≥ ${succ} 个百分点、命中率 ≥ ${hit} 个百分点；归因按配置差异对齐`;
    });

    const compareText = computed(() => {
      const d = compareState.data;
      if (!d) return '';
      const lines = [];
      lines.push(`压测任务对比（生成于 ${fmtTime(d.generated_at)}）`);
      (d.tasks || []).forEach((t, i) => {
        lines.push(`#${i + 1} ${t.name} · ${t.target_name} · ${t.kind === 'group' ? '任务组' : '单任务'} · ${statusLabel(t.status)} · ${t.gpu_count || 1} 卡`);
      });
      if (d.verdict && d.verdict.headline) {
        lines.push(`结论：${d.verdict.headline}`);
        (d.verdict.notes || []).forEach((n) => lines.push(`  · ${n.text}`));
        (d.verdict.highlights || []).forEach((h) => lines.push(`  - ${h.label}：${h.text}（${h.note}）`));
      }
      lines.push('指标对比：');
      (d.metrics || []).forEach((m) => {
        lines.push(`  ${m.label}：` + (m.values || []).map((v) => fmtCell(v)).join(' / '));
      });
      if ((d.server_metrics || []).length) {
        lines.push('服务端指标（请求后）：');
        d.server_metrics.forEach((m) => {
          lines.push(`  ${m.label}：` + (m.values || []).map((v) => fmtCell(v)).join(' / '));
        });
      }
      if ((d.config_diffs || []).length) {
        lines.push('配置差异：');
        d.config_diffs.forEach((c) => {
          lines.push(`  ${c.key}：` + (c.values || []).map((v) => fmtCell(v)).join(' / '));
        });
      } else {
        lines.push('配置差异：无显著差异');
      }
      return lines.join('\n');
    });

    // ---------------- 报告下载 / 复跑 / 删除 ----------------
    async function download(id, format) {
      const tokenKey = `${id}:${format}`;
      if (downloading.value) return;
      downloading.value = tokenKey;
      try {
        const name = await api.download(`/api/stress/tasks/${id}/report?format=${format}`, {
          fallbackName: format === 'html' ? 'stress-report.html' : 'stress-report.csv',
        });
        toast('已开始下载 ' + name);
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      } finally {
        downloading.value = '';
      }
    }
    function isDownloading(id, format) {
      return downloading.value === `${id}:${format}`;
    }

    function askRerun(record) {
      rerunState.open = true;
      rerunState.record = record;
    }
    async function confirmRerun() {
      if (!rerunState.record) return;
      rerunState.loading = true;
      try {
        await api.post(`/api/stress/tasks/${rerunState.record.id}/rerun`, {});
        toast('已按原配置重新启动，可到「压测」页查看实时进度');
        rerunState.open = false;
        await loadList();
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      } finally {
        rerunState.loading = false;
      }
    }

    function askDelete(record) {
      delState.open = true;
      delState.record = record;
    }
    async function confirmDelete() {
      if (!delState.record) return;
      delState.loading = true;
      try {
        await api.del('/api/stress/tasks/' + delState.record.id);
        toast('压测任务已删除');
        const idx = selected.value.indexOf(delState.record.id);
        if (idx >= 0) selected.value.splice(idx, 1);
        if (detail.open && detail.record && detail.record.id === delState.record.id) closeDetail();
        delState.open = false;
        await loadList();
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      } finally {
        delState.loading = false;
      }
    }

    function fallbackCopy(value) {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        toast('已复制到剪贴板');
      } catch (e) {
        toast('复制失败，请手动选择文本', 'warn');
      }
    }
    function copyText(value) {
      const text = String(value == null ? '' : value);
      if (!text) { toast('暂无可复制内容', 'warn'); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => toast('已复制到剪贴板')).catch(() => fallbackCopy(text));
      } else {
        fallbackCopy(text);
      }
    }
    function copyCompare() {
      copyText(compareText.value);
    }

    function goComparePage() {
      const ids = selected.value.filter(Boolean);
      window.location.hash = ids.length >= 2 ? `#/stress-compare?ids=${ids.map(encodeURIComponent).join(',')}` : '#/stress-compare';
    }

    const goStress = () => { window.location.hash = '#/stress'; };

    onMounted(async () => {
      const q = props.query || {};
      if (q.target_id) filters.target_id = String(q.target_id);
      if (q.status) filters.status = String(q.status);
      if (q.kind) filters.kind = String(q.kind);
      if (q.keyword) filters.keyword = String(q.keyword);
      // 页码按 1 开始写进地址栏，界面内部从 0 开始计数
      const qPage = Number(q.page);
      if (Number.isFinite(qPage) && qPage > 1) page.value = Math.floor(qPage) - 1;
      await Promise.all([loadTargets(), loadList()]);
      hashReady = true;
      if (q.open) openDetail(String(q.open));
      if (q.compare) {
        const ids = String(q.compare).split(',').filter((x) => x.length);
        if (ids.length >= 2 && ids.length <= 4) {
          selected.value = ids.slice(0, 4);
          runCompare();
        }
      }
    });

    // ---------------- v2：报告封面化与对比差异说明 ----------------
    const detailConclusion = computed(() => {
      const r = detail.record;
      if (!r) return '';
      const s = r.summary || {};
      if (r.kind === 'group') {
        const rec = (s.recommendation || r.recommendation || {});
        const parts = [];
        if (rec.best_concurrency != null) parts.push(`建议生产并发取 ${rec.best_concurrency}`);
        if (rec.max_safe_concurrency != null) parts.push(`安全上限 ${rec.max_safe_concurrency}`);
        if (rec.knee && rec.knee.concurrency != null) parts.push(`超过 ${rec.knee.concurrency} 并发后扩容收益下降`);
        return parts.length ? parts.join('，') + '。' : '未能给出推荐并发：请检查各档位样本量与失败原因。';
      }
      if (s.success_rate == null) return '该任务没有可用于统计的样本。';
      if (s.success_rate >= 99) return `本轮 ${s.total_count || 0} 条请求全部达标，成功率 ${fmtPct(s.success_rate, 2)}。`;
      return `本轮成功率 ${fmtPct(s.success_rate, 2)}，存在 ${(s.total_count || 0) - (s.success_count || 0)} 条失败请求。`;
    });

    const detailKpis = computed(() => {
      const r = detail.record;
      if (!r) return [];
      const s = r.summary || {};
      const sampleSub = r.sample_sufficient === false ? '样本量不足，结论仅供参考' : '样本量充足';
      if (r.kind === 'group') {
        const rec = (s.recommendation || r.recommendation || {});
        const per = rec.per_gpu || {};
        return [
          { label: '最佳并发', value: rec.best_concurrency == null ? null : String(rec.best_concurrency), unit: '并发', tip: '满足 SLO 且每卡吞吐最高的档位。', sub: '满足 SLO 且每卡吞吐最高', tone: 'ok' },
          { label: '最大安全并发', value: rec.max_safe_concurrency == null ? null : String(rec.max_safe_concurrency), unit: '并发', tip: '成功率仍达标的最高并发档位。', sub: '成功率达标最高档位', tone: '' },
          { label: '吞吐拐点', value: rec.knee && rec.knee.concurrency != null ? String(rec.knee.concurrency) : null, unit: '并发', tip: '吞吐增益 <10% 且 TTFT 上升 >20% 的档位。', sub: rec.knee ? '增益 <10% 且 TTFT 上升 >20%' : '未出现明显拐点', tone: '' },
          { label: '每卡推荐并发', value: per.best_concurrency_per_gpu == null ? null : fmtNum(per.best_concurrency_per_gpu, 2), unit: '并发/卡', tip: '最佳并发 ÷ 目标 GPU 卡数快照。', sub: `${per.gpu_count || r.gpu_count || 1} 卡归一`, tone: '' },
          { label: '总样本量', value: r.sample_count == null ? null : String(r.sample_count), unit: '条', tip: '各档位样本量之和；单档不足时不参与推荐。', sub: sampleSub, tone: r.sample_sufficient === false ? 'warn' : '' },
        ];
      }
      const sr = s.success_rate == null ? null : Number(s.success_rate);
      return [
        { label: '成功率', value: sr, unit: '%', tip: '成功请求数 / 本轮总请求数。', sub: `${s.success_count || 0} / ${s.total_count || 0} 成功`, tone: sr === null ? '' : (sr >= 99 ? 'ok' : (sr >= 90 ? 'warn' : 'bad')) },
        { label: 'QPS', value: s.qps == null ? null : Number(s.qps), unit: '请求/秒', tip: '成功请求数 / 正式耗时（秒）。', sub: '成功请求 / 正式耗时', tone: '' },
        { label: 'TTFT P95', value: s.ttft_p95_ms == null ? null : Number(s.ttft_p95_ms), unit: 'ms', tip: '首 Token 延迟 P95；仅流式可测。', sub: s.ttft_p95_ms == null ? '未提供（非流式或无成功样本）' : `P50 ${fmtMs(s.ttft_p50_ms)} · P99 ${fmtMs(s.ttft_p99_ms)}`, tone: '' },
        { label: '输出吞吐', value: s.generation_tps == null ? null : Number(s.generation_tps), unit: 'tok/s', tip: '输出 Token 总数 / 正式耗时。', sub: s.generation_tps == null ? '未提供（无输出 Token 样本）' : `每卡 ${fmtNum(s.per_gpu_gen_tps, 2)} tok/s`, tone: '' },
        { label: '实际命中率', value: s.actual_hit_rate == null ? null : Number(s.actual_hit_rate), unit: '%', tip: '主口径为响应 usage.cached_tokens；不可用时降级为 Prometheus 口径并标注。', sub: s.actual_hit_rate == null ? '未提供（目标未返回 cached_tokens）' : `理论 ${fmtPct(s.theoretical_hit_rate, 2)} · 来源 ${s.actual_hit_rate_source || '未提供'}`, tone: '' },
        { label: '样本量', value: s.total_count == null ? null : String(s.total_count), unit: '条', tip: '样本量不足时结论仅供参考。', sub: sampleSub, tone: r.sample_sufficient === false ? 'warn' : '' },
      ];
    });

    const diffRows = computed(() => {
      const d = compareState.data;
      const list = d && d.config_diffs ? d.config_diffs : [];
      return list.map((c) => ({
        key: c.key,
        label: configLabel(c.key),
        note: configNote(c.key),
        values: c.values || [],
        text: (c.values || []).map((v) => fmtCell(v)).join(' / '),
      }));
    });

    return {
      targets, items, total, page, pageSize, loading, error, filters, detail, delState, rerunState, downloading,
      compareState, selected, STATUS_OPTIONS, rows, totalPages, reportPath, reportDir,
      detailSummaryRows, detailGroupRows, detailChartOption, compareText, compareVerdict, compareThresholdDesc, detailDiagnostics, detailSuggestions, diagClass,
      loadList, applyFilters, nextPage, prevPage, openDetail, closeDetail, refreshReportPath, retryDetail, closeCompare,
      toggleSelect, clearSelect, runCompare, compareWithPeer, peerBusy, exportTasks, exportCompareCsv, fmtCell, download, isDownloading, askRerun, confirmRerun, askDelete, confirmDelete,
      copyText, copyCompare, goComparePage, goStress, fmtMs, fmtNum, fmtPct, fmtTime, fmtDuration, slotBadgeClass,
      badgeStatus, detailConclusion, detailKpis, diffRows, statusLabel,
    };
  },
  template: `
  <div class="fade-in reports-page">
    <PageHead title="压测总览" desc="压测任务总览、历史查询、报告导出与横向对比（仅压测数据）；详情在右侧抽屉呈现，报告可一键导出。">
      <template #actions>
        <button class="btn" @click="applyFilters">刷新</button>
        <button class="btn" @click="exportTasks">导出 CSV</button>
        <button class="btn" @click="goComparePage">对比分析</button>
        <button class="btn btn-primary" :disabled="selected.length < 2" @click="runCompare">快速对比（{{ selected.length }}）</button>
      </template>
    </PageHead>

    <FilterBar>
      <span class="filter-label">筛选</span>
      <input class="input filter-grow" v-model="filters.keyword" placeholder="检索名称 / 目标 / 模型" />
      <select class="input" v-model="filters.target_id" style="width:190px" aria-label="按模型目标筛选报告">
        <option value="">全部目标</option>
        <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name }}</option>
      </select>
      <select class="input" v-model="filters.kind" style="width:118px" aria-label="按任务类型筛选报告">
        <option value="">全部类型</option>
        <option value="single">单任务</option>
        <option value="group">任务组</option>
      </select>
      <select class="input" v-model="filters.status" style="width:128px" aria-label="按任务状态筛选报告">
        <option value="">全部状态</option>
        <option v-for="s in STATUS_OPTIONS" :key="s[0]" :value="s[0]">{{ s[1] }}</option>
      </select>
    </FilterBar>

    <div class="card card-pad">
      <SectionHead title="压测记录"
        :desc="'共 ' + total + ' 条 · 第 ' + (page + 1) + ' / ' + totalPages + ' 页' + (filters.keyword ? ' · 名称检索「' + filters.keyword + '」' : '')">
        <template #actions>
          <StBadge v-if="selected.length" status="unknown" :label="'已选 ' + selected.length + ' / 4'" />
          <button class="btn btn-sm btn-ghost" v-if="selected.length" @click="clearSelect">清空选择</button>
        </template>
      </SectionHead>

      <Callout v-if="error" tone="bad" title="记录加载失败" class="mb12">
        原因：{{ error }}。建议：确认平台进程仍在运行后重试；若筛选条件过严，可先清空筛选。
        <div style="margin-top:8px"><button class="btn btn-sm" @click="loadList">重试</button></div>
      </Callout>
      <div v-if="loading"><LoadingBlock :rows="4" /></div>
      <EmptyState v-else-if="!rows.length" title="暂无压测记录" desc="到「压测」页发起单任务或参数矩阵，结束后会自动出现在这里。">
        <button class="btn btn-primary" @click="goStress">去压测</button>
      </EmptyState>
      <template v-else>
        <div class="table-wrap">
          <table class="table dense">
            <thead>
              <tr>
                <th style="width:34px"></th><th>名称 / 模型与目标</th><th>类型</th><th>状态</th><th class="num">并发</th>
                <th class="num">成功率</th><th class="num">QPS</th><th class="num">每卡吞吐</th><th class="num">样本</th><th>创建时间 / 时段</th><th class="actions-col"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.id" class="table-click" @click="openDetail(row.id)">
                <td @click.stop>
                  <input type="checkbox" :checked="selected.indexOf(row.id) >= 0" :disabled="!row.selectable" @change="toggleSelect(row.id)" :aria-label="'选择报告 ' + (row.name || row.id)" />
                </td>
                <td>
                  <div class="cell-strong truncate" :title="row.name">{{ row.name }}</div>
                  <div class="small muted mono truncate" :title="row.model_name + (row.target_name ? ' · ' + row.target_name : '')">{{ row.model_name }}<template v-if="row.target_name"> · {{ row.target_name }}</template></div>
                </td>
                <td><span class="badge" :class="row.kind === 'group' ? 'badge-purple' : 'badge-info'">{{ row.kindLabel }}</span></td>
                <td><StBadge :status="badgeStatus(row.status)" :label="statusLabel(row.status)" /></td>
                <td class="num">{{ row.concurrency == null ? '—' : row.concurrency }}</td>
                <td class="num">{{ fmtPct(row.success_rate, 1) }}</td>
                <td class="num">{{ fmtNum(row.qps, 2) }}</td>
                <td class="num">{{ fmtNum(row.per_gpu_gen_tps, 1) }}</td>
                <td class="num">
                  <span :class="row.sample_sufficient ? '' : 'muted'">{{ row.sample_count || 0 }}</span>
                  <span v-if="!row.sample_sufficient" class="badge badge-warning" style="margin-left:4px">不足</span>
                </td>
                <td class="nowrap">
                  <div class="mono small">{{ fmtTime(row.created_at) }}</div>
                  <span class="badge" :class="slotBadgeClass(row.time_slot)" style="margin-top:2px">{{ row.time_slot || '—' }}</span>
                </td>
                <td class="actions-col" @click.stop>
                  <div class="flex" style="gap:4px;justify-content:flex-end">
                    <button class="btn btn-sm btn-ghost" @click="openDetail(row.id)">详情</button>
                    <button class="btn btn-sm btn-ghost" :disabled="!!peerBusy || !row.selectable" @click="compareWithPeer(row)">
                      <span v-if="peerBusy === row.id" class="spinner"></span>同配置对比
                    </button>
                    <button class="btn btn-sm btn-ghost" @click="download(row.id, 'html')" :disabled="!!downloading">
                      <span v-if="isDownloading(row.id, 'html')" class="spinner"></span>HTML
                    </button>
                    <button class="btn btn-sm btn-ghost" @click="download(row.id, 'csv')" :disabled="!!downloading">
                      <span v-if="isDownloading(row.id, 'csv')" class="spinner"></span>CSV
                    </button>
                    <button class="btn btn-sm btn-ghost" @click="askRerun(row.raw)">复跑</button>
                    <button class="btn btn-sm btn-ghost" style="color:var(--danger)" @click="askDelete(row.raw)">删除</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="flex between mt12">
          <span class="small muted">每页 {{ pageSize }} 条 · 成功/失败等状态均可勾选对比（运行中除外）</span>
          <div class="flex">
            <button class="btn btn-sm" @click="prevPage" :disabled="page === 0">上一页</button>
            <span class="small muted" style="padding:0 8px">{{ page + 1 }} / {{ totalPages }}</span>
            <button class="btn btn-sm" @click="nextPage" :disabled="(page + 1) * pageSize >= total">下一页</button>
          </div>
        </div>
      </template>
    </div>

    <Drawer v-if="detail.open" title="压测报告" size="wide"
      :subtitle="detail.record ? (detail.record.name + ' · ' + (detail.record.target_name || '') + ' · ' + fmtTime(detail.record.finished_at || detail.record.created_at) + '（本地时间）') : '加载中…'"
      @close="closeDetail">
      <div v-if="detail.loading"><LoadingBlock :rows="5" /></div>
      <Callout v-else-if="detail.error" tone="bad" title="任务详情加载失败">
        原因：{{ detail.error }}。建议：确认平台进程仍在运行后重试；若任务已被删除，请关闭后刷新列表。
        <div style="margin-top:8px"><button class="btn btn-sm" @click="retryDetail">重试</button></div>
      </Callout>
      <div v-else-if="detail.record" class="flex-col" style="gap:16px">
        <div class="flex flex-wrap" style="gap:6px">
          <StBadge :status="badgeStatus(detail.record.status)" :label="statusLabel(detail.record.status)" />
          <StBadge status="unknown" :label="detail.record.kind === 'group' ? '任务组' : '单任务'" />
          <StBadge status="unknown" :label="detail.record.time_slot || '未知时段'" />
          <StBadge status="unknown" :label="(detail.record.gpu_count || 1) + ' 卡'" />
          <StBadge :status="detail.record.sample_sufficient ? 'ok' : 'warn'" :label="detail.record.sample_sufficient ? '样本充足' : '样本不足'" />
          <StBadge v-if="detail.record.degraded" status="warn" label="桶级降级聚合" />
        </div>

        <Callout :tone="detail.record.sample_sufficient === false ? 'warn' : 'info'" title="结论">
          {{ detailConclusion }}
          <div class="small muted" style="margin-top:4px">
            {{ detail.record.target_name }} · {{ detail.record.model_name }} · 并发 {{ detail.record.concurrency == null ? '—' : detail.record.concurrency }} · 时长 {{ fmtDuration(detail.record.duration_sec || 0) }}
          </div>
        </Callout>

        <div class="card card-pad">
          <SectionHead title="关键指标" desc="显示「—」表示目标未提供该指标，不等于 0；样本不足时结论仅供参考" />
          <div class="kpi-grid">
            <Kpi v-for="k in detailKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
          </div>
        </div>

        <div class="card card-pad" v-if="detailDiagnostics.length || detailSuggestions.length">
          <SectionHead title="依据 · 诊断与建议" />
          <div class="flex-col" style="gap:8px">
            <Callout v-for="(d, i) in detailDiagnostics" :key="i" :tone="diagClass(d.severity)" :title="d.title">
              <div v-if="d.detail" class="small" style="margin-top:3px">{{ d.detail }}</div>
            </Callout>
            <Callout v-for="(s, i) in detailSuggestions" :key="'s' + i" tone="info" title="建议">{{ s }}</Callout>
          </div>
        </div>

        <div class="card card-pad">
          <details class="adv">
            <summary>明细 · 指标汇总表</summary>
            <div class="adv-body">
              <div class="table-wrap">
                <table class="table dense">
                  <thead><tr><th>指标</th><th class="num">数值</th><th>说明</th></tr></thead>
                  <tbody>
                    <tr v-for="row in detailSummaryRows" :key="row.label">
                      <td class="nowrap">{{ row.label }}</td>
                      <td class="num mono">{{ row.value }}</td>
                      <td class="small muted">{{ row.sub }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        </div>

        <div class="card card-pad" v-if="detailChartOption">
          <details class="adv">
            <summary>明细 · 时间序列（TTFT P95 / QPS / 实际命中率）</summary>
            <div class="adv-body"><ChartBox :option="detailChartOption" height="250px" /></div>
          </details>
        </div>
        <Callout v-else-if="detail.record.kind !== 'group'" tone="info" title="无时间序列数据">
          该任务没有时间序列数据（可能未产生成功样本）。
        </Callout>

        <div class="card card-pad" v-if="detailGroupRows.length">
          <SectionHead title="参数矩阵" desc="样本不足的档位不参与推荐" />
          <div class="table-wrap">
            <table class="table dense">
              <thead>
                <tr><th>档位</th><th>状态</th><th class="num">并发</th><th class="num">成功率</th><th class="num">QPS</th><th class="num">每卡吞吐</th><th class="num">TTFT P95</th><th class="num">TPOT P95</th><th class="num">实际命中</th><th class="num">样本</th></tr>
              </thead>
              <tbody>
                <tr v-for="r in detailGroupRows" :key="r.id">
                  <td>
                    <div class="small cell-strong">{{ r.label }}</div>
                    <div class="small muted">输入 {{ r.input_tokens }} · 输出 {{ r.max_tokens }} · 命中 {{ r.hit_rate }}%</div>
                  </td>
                  <td><StBadge :status="badgeStatus(r.status)" :label="statusLabel(r.status)" /></td>
                  <td class="num">{{ r.concurrency == null ? '—' : r.concurrency }}</td>
                  <td class="num">{{ fmtPct(r.success_rate, 1) }}</td>
                  <td class="num">{{ fmtNum(r.qps, 2) }}</td>
                  <td class="num">{{ fmtNum(r.per_gpu_gen_tps, 1) }}</td>
                  <td class="num">{{ fmtMs(r.ttft_p95_ms) }}</td>
                  <td class="num">{{ fmtMs(r.tpot_p95_ms) }}</td>
                  <td class="num">{{ fmtPct(r.actual_hit_rate, 1) }}</td>
                  <td class="num">
                    <span :class="r.sample_sufficient ? '' : 'muted'">{{ r.sample_count == null ? '—' : r.sample_count }}</span>
                    <StBadge v-if="r.sample_sufficient === false" status="warn" label="不足" style="margin-left:4px" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card card-pad">
          <SectionHead title="报告导出" desc="HTML/CSV 生成在数据目录 reports 下；路径可直接复制">
            <template #actions>
              <button class="btn btn-sm" @click="refreshReportPath" :disabled="detail.reportBusy">
                <span v-if="detail.reportBusy" class="spinner"></span>{{ detail.reportBusy ? '生成中' : '生成 / 刷新路径' }}
              </button>
            </template>
          </SectionHead>
          <div v-if="reportPath" class="small mono" style="word-break:break-all">{{ reportPath }}</div>
          <div v-else class="small muted">尚未生成报告文件，点击右上角按钮生成。</div>
          <div v-if="reportDir" class="small muted mt8" style="word-break:break-all">目录：{{ reportDir }}</div>
          <div class="flex flex-wrap mt12" style="gap:6px">
            <button class="btn btn-sm" @click="copyText(reportPath)">复制路径</button>
            <button class="btn btn-sm" @click="download(detail.record.id, 'html')" :disabled="!!downloading">
              <span v-if="isDownloading(detail.record.id, 'html')" class="spinner"></span>下载 HTML
            </button>
            <button class="btn btn-sm" @click="download(detail.record.id, 'csv')" :disabled="!!downloading">
              <span v-if="isDownloading(detail.record.id, 'csv')" class="spinner"></span>下载 CSV
            </button>
          </div>
        </div>
      </div>
      <template #footer>
        <button class="btn btn-danger" v-if="detail.record" @click="askDelete(detail.record)">删除该任务</button>
        <button class="btn" v-if="detail.record" @click="askRerun(detail.record)">复跑</button>
        <button class="btn btn-primary" @click="detail.open = false">关闭</button>
      </template>
    </Drawer>

    <Modal v-if="compareState.open" title="历史任务对比" :subtitle="compareState.data ? ('生成于 ' + fmtTime(compareState.data.generated_at)) : '加载中…'" size="modal-xl" @close="closeCompare">
      <div v-if="compareState.loading"><LoadingBlock :rows="5" /></div>
      <Callout v-else-if="compareState.error" tone="bad" title="对比数据加载失败">
        原因：{{ compareState.error }}。建议：确认所选任务仍然存在且未被删除，然后重新勾选 2–4 个任务再试。
        <div style="margin-top:8px"><button class="btn btn-sm" @click="runCompare">重试</button></div>
      </Callout>
      <div v-else-if="compareState.data" class="flex-col" style="gap:16px">
        <Callout :tone="compareVerdict.tone" title="对比结论">
          <div v-if="compareVerdict.headline">{{ compareVerdict.headline }}</div>
          <ul v-if="compareVerdict.notes.length" class="small" style="margin:6px 0 0 18px; padding:0">
            <li v-for="(n, i) in compareVerdict.notes" :key="i">{{ n.text }}</li>
          </ul>
        </Callout>

        <div class="card card-pad" v-if="compareVerdict.highlights.length">
          <SectionHead title="关键差异与归因" :desc="compareThresholdDesc" />
          <div class="table-wrap">
            <table class="table dense">
              <thead>
                <tr>
                  <th>指标</th>
                  <th v-for="(t, i) in compareState.data.tasks" :key="t.id">#{{ i + 1 }}</th>
                  <th>归因</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="h in compareVerdict.highlights" :key="h.key">
                  <td class="nowrap">{{ h.label }}</td>
                  <td v-for="(v, i) in h.values" :key="i" class="num">{{ fmtCell(v) }}</td>
                  <td class="small">
                    <template v-if="h.level === 'warn'">
                      <StBadge status="warn" label="与配置差异相关" />
                      <span class="muted" style="margin-left:6px">{{ h.note }}</span>
                    </template>
                    <span v-else class="muted">配置无关 · {{ h.note }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="table-wrap">
          <table class="table dense">
            <thead>
              <tr>
                <th>任务</th>
                <th v-for="(t, i) in compareState.data.tasks" :key="t.id">#{{ i + 1 }}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>名称</td>
                <td v-for="t in compareState.data.tasks" :key="t.id">{{ t.name }}</td>
              </tr>
              <tr>
                <td>目标</td>
                <td v-for="t in compareState.data.tasks" :key="t.id">{{ t.target_name }}</td>
              </tr>
              <tr>
                <td>类型 / 状态</td>
                <td v-for="t in compareState.data.tasks" :key="t.id">{{ t.kind === 'group' ? '任务组' : '单任务' }} · {{ statusLabel(t.status) }}</td>
              </tr>
              <tr>
                <td>GPU 卡数</td>
                <td v-for="t in compareState.data.tasks" :key="t.id">{{ t.gpu_count || 1 }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="card card-pad">
          <SectionHead title="配置差异" desc="高亮项表示各任务配置不同，指标差异不可直接归因于时段" />
          <div v-if="diffRows.length" class="table-wrap">
            <table class="table dense">
              <thead><tr><th>配置项</th><th>各任务取值</th><th>差异说明</th></tr></thead>
              <tbody>
                <tr v-for="c in diffRows" :key="c.key" class="selected">
                  <td class="nowrap"><StBadge status="warn" :label="c.label" /></td>
                  <td class="mono small">{{ c.text }}</td>
                  <td class="small muted">{{ c.note }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <Callout v-else tone="info" title="无显著配置差异">
            参与对比的任务关键配置一致，指标差异可主要归因于运行时段与负载。
          </Callout>
        </div>

        <div class="card card-pad">
          <SectionHead title="指标并列" desc="每卡归一化指标按任务创建时的卡数快照计算" />
          <div class="table-wrap">
            <table class="table dense">
              <thead>
                <tr>
                  <th>指标</th>
                  <th v-for="(t, i) in compareState.data.tasks" :key="t.id">#{{ i + 1 }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="m in compareState.data.metrics" :key="m.key">
                  <td class="nowrap">{{ m.label }}</td>
                  <td v-for="(v, i) in m.values" :key="i" class="num">{{ fmtCell(v) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card card-pad" v-if="compareState.data.server_metrics && compareState.data.server_metrics.length">
          <details class="adv">
            <summary>明细 · 服务端指标（请求后快照）</summary>
            <div class="adv-body">
              <div class="table-wrap">
                <table class="table dense">
                  <thead>
                    <tr>
                      <th>指标</th>
                      <th v-for="(t, i) in compareState.data.tasks" :key="t.id">#{{ i + 1 }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="m in compareState.data.server_metrics" :key="m.key">
                      <td class="nowrap">{{ m.label }}</td>
                      <td v-for="(v, i) in m.values" :key="i" class="num">{{ fmtCell(v) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        </div>
      </div>
      <template #footer>
        <button class="btn" @click="copyCompare">复制对比结论</button>
        <button class="btn" @click="exportCompareCsv">导出对比 CSV</button>
        <button class="btn btn-primary" @click="closeCompare">关闭</button>
      </template>
    </Modal>

    <ConfirmDialog v-if="delState.open" title="删除压测任务" danger :loading="delState.loading" confirm-text="确认删除"
      :message="'确定删除该压测任务及其时间序列与报告记录吗？删除后无法恢复。'"
      @cancel="delState.open = false" @confirm="confirmDelete" />

    <ConfirmDialog v-if="rerunState.open" title="复跑任务" :loading="rerunState.loading" confirm-text="确认复跑"
      :message="'将按该任务的原配置立即重新启动压测；若当前已有任务运行，后端会拒绝启动。'"
      @cancel="rerunState.open = false" @confirm="confirmRerun" />
  </div>`,
};

