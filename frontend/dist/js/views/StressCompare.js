const { ref, reactive, computed, onMounted, watch } = window.Vue;

import { api } from '../api.js';
import { toast } from '../store.js';
import { EmptyState, LoadingBlock } from '../components.js';
import { StBadge, PageHead, SectionHead, Callout } from '../ui.js';
import { fmtNum, fmtTime, errorText } from '../utils.js';

// 配置差异的中文标签与影响说明（与压测总览快捷对比保持一致口径）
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

const STATUS_LABELS = {
  success: '成功', partial: '部分成功', failed: '失败', cancelled: '已取消',
  interrupted: '已中断', circuit_open: '已熔断', running: '运行中', queued: '排队中',
  skipped: '已跳过', unknown: '未知',
};

function configLabel(key) {
  const hit = CONFIG_LABELS[key];
  return hit ? hit[0] : key;
}
function configNote(key) {
  const hit = CONFIG_LABELS[key];
  return hit ? hit[1] : '该配置存在差异，指标差异可能由配置而非时段造成。';
}
function statusLabel(status) {
  return STATUS_LABELS[status] || status || '未知';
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

export const StressCompareView = {
  components: { EmptyState, LoadingBlock, StBadge, PageHead, SectionHead, Callout },
  props: { query: { type: Object, default: () => ({}) } },
  setup(props) {
    const loading = ref(true);
    const loadError = ref('');
    const tasks = ref([]);
    const keyword = ref('');
    const selected = ref([]);
    const peerBusy = ref('');
    const compare = reactive({ loading: false, error: '', data: null });
    let hashReady = false;

    const rows = computed(() => {
      const kw = String(keyword.value || '').trim().toLowerCase();
      return tasks.value
        .filter((t) => (kw ? `${t.name} ${t.target_name || ''} ${t.id}`.toLowerCase().includes(kw) : true))
        .map((t) => ({
          id: String(t.id),
          raw: t,
          name: t.name || t.id,
          targetName: t.target_name || '—',
          kind: t.kind === 'group' ? '任务组' : '单任务',
          status: t.status || 'unknown',
          statusLabel: statusLabel(t.status),
          concurrency: t.config && t.config.concurrency !== undefined ? t.config.concurrency : '—',
          createdAt: t.created_at || '',
          selectable: t.status !== 'running' && t.status !== 'queued',
        }));
    });

    function syncHash() {
      if (!hashReady) return;
      const qs = new URLSearchParams();
      if (selected.value.length) qs.set('ids', selected.value.join(','));
      const hash = `#/stress-compare${qs.toString() ? '?' + qs.toString() : ''}`;
      if ((window.location.hash || '').split('?')[0] !== '#/stress-compare') return;
      if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    }

    function toggleSelect(id, selectable) {
      if (!selectable) return;
      const idx = selected.value.indexOf(id);
      if (idx >= 0) {
        selected.value.splice(idx, 1);
        syncHash();
        return;
      }
      if (selected.value.length >= 4) {
        toast('最多选择 4 个任务进行对比', 'warn');
        return;
      }
      selected.value.push(id);
      syncHash();
    }

    function clearSelect() {
      selected.value = [];
      compare.data = null;
      compare.error = '';
      syncHash();
    }

    async function loadTasks() {
      loading.value = true;
      loadError.value = '';
      try {
        const res = await api.get('/api/stress/tasks?limit=100');
        tasks.value = (res && res.items) || [];
      } catch (e) {
        loadError.value = errorText(e);
        tasks.value = [];
      } finally {
        loading.value = false;
      }
    }

    async function runCompare() {
      const ids = selected.value.filter(Boolean);
      if (ids.length < 2) {
        toast('请至少勾选 2 个已完成任务', 'warn');
        return;
      }
      compare.loading = true;
      compare.error = '';
      compare.data = null;
      try {
        compare.data = await api.get('/api/stress/compare?ids=' + ids.map(encodeURIComponent).join(','));
        syncHash();
      } catch (e) {
        compare.error = errorText(e);
      } finally {
        compare.loading = false;
      }
    }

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
        selected.value = [row.id, String(peer.id)];
        if (res.exact) toast(`已匹配同配置任务：${peer.name}`);
        else {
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

    async function exportCompareCsv() {
      const ids = ((compare.data && compare.data.tasks) || []).map((t) => t.id).filter(Boolean);
      if (ids.length < 2) return;
      try {
        const name = await api.download('/api/stress/compare.csv?ids=' + encodeURIComponent(ids.join(',')), {
          fallbackName: 'stress-compare.csv',
        });
        toast(`已导出：${name}`);
      } catch (e) {
        toast(errorText(e), 'error');
      }
    }

    function fmtCell(v) {
      if (v === null || v === undefined || v === '') return '—';
      if (typeof v === 'boolean') return v ? '是' : '否';
      if (typeof v === 'number') return Number.isInteger(v) ? String(v) : fmtNum(v, 2);
      return String(v);
    }

    const verdict = computed(() => {
      const v = (compare.data && compare.data.verdict) || null;
      if (!v) return { comparable: true, headline: '', notes: [], highlights: [], tone: 'info' };
      const notes = v.notes || [];
      const levels = notes.map((n) => n.level);
      const tone = v.comparable === false || levels.includes('bad') ? 'bad' : (levels.includes('warn') ? 'warn' : 'info');
      return { ...v, notes, highlights: v.highlights || [], tone };
    });

    const thresholdDesc = computed(() => {
      const th = verdict.value.thresholds || {};
      const diff = th.diff_pct !== undefined ? th.diff_pct : 5;
      const succ = th.success_pp !== undefined ? th.success_pp : 0.5;
      const hit = th.hit_pp !== undefined ? th.hit_pp : 1;
      return `相对差异 ≥ ${diff}%（QPS/吞吐/三项 P95）、成功率 ≥ ${succ} 个百分点、命中率 ≥ ${hit} 个百分点；归因按配置差异对齐`;
    });

    const diffRows = computed(() => {
      const list = (compare.data && compare.data.config_diffs) || [];
      return list.map((c) => ({
        key: c.key,
        label: configLabel(c.key),
        note: configNote(c.key),
        text: (c.values || []).map((v) => fmtCell(v)).join(' / '),
      }));
    });

    const compareText = computed(() => {
      const d = compare.data;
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

    function go(hash) { window.location.hash = hash; }
    function copyCompare() { copyText(compareText.value); }

    onMounted(async () => {
      const q = props.query || {};
      const raw = String(q.ids || q.compare || '').split(',').map((s) => s.trim()).filter(Boolean);
      selected.value = Array.from(new Set(raw)).slice(0, 4);
      await loadTasks();
      hashReady = true;
      if (selected.value.length >= 2) await runCompare();
    });

    watch(selected, (val) => { if (!compare.loading) syncHash(); }, { deep: true });

    return {
      loading, loadError, tasks, keyword, rows, selected, peerBusy, compare, verdict, thresholdDesc,
      diffRows, compareText, loadTasks, toggleSelect, clearSelect, runCompare, compareWithPeer,
      exportCompareCsv, fmtCell, copyCompare, go, statusLabel, fmtTime,
    };
  },
  template: `
  <div class="fade-in stress-compare-page">
    <PageHead title="压测对比" desc="勾选 2–4 个压测任务，自动对齐配置差异、对比关键指标并给出结论；支持复制结论与导出 CSV。">
      <template #actions>
        <button class="btn btn-ghost" @click="go('#/stress')">发起压测</button>
        <button class="btn btn-ghost" @click="go('#/stress-settings')">对比阈值</button>
        <button class="btn" @click="loadTasks" :disabled="loading">刷新任务</button>
        <button class="btn" @click="copyCompare" :disabled="!compare.data">复制结论</button>
        <button class="btn btn-primary" @click="exportCompareCsv" :disabled="!compare.data">导出 CSV</button>
      </template>
    </PageHead>

    <div class="compare-flow mb16">
      <div class="compare-step"><span class="compare-step-num">1</span><div><strong>选择任务</strong><span>勾选 2–4 个已完成任务，自动记住选择</span></div></div>
      <div class="compare-step"><span class="compare-step-num">2</span><div><strong>开始对比</strong><span>按阈值对齐指标并识别配置差异</span></div></div>
      <div class="compare-step"><span class="compare-step-num">3</span><div><strong>查看结论</strong><span>复制归因结论或导出 CSV 复盘</span></div></div>
    </div>

    <div class="card card-pad mb16">
      <SectionHead title="选择对比任务" desc="仅列出非运行中任务；也可点击「同配置对比」自动匹配最接近的历史任务">
        <template #actions>
          <span class="small muted">已选 {{ selected.length }} / 4</span>
          <button class="btn btn-sm btn-ghost" v-if="selected.length" @click="clearSelect">清空</button>
          <button class="btn btn-sm btn-primary" :disabled="selected.length < 2 || compare.loading" @click="runCompare">
            <span v-if="compare.loading" class="spinner"></span>开始对比（{{ selected.length }}）
          </button>
        </template>
      </SectionHead>
      <div class="flex mb12" style="gap:8px;flex-wrap:wrap">
        <input class="input compare-search" v-model="keyword" placeholder="搜索任务名 / 目标 / ID" aria-label="搜索压测任务" />
        <span class="small muted" style="align-self:center">共 {{ rows.length }} 个任务可选（最多显示最近 100 个）</span>
      </div>
      <div v-if="loading" class="card card-pad"><LoadingBlock :rows="4" /></div>
      <Callout v-else-if="loadError" tone="bad" title="任务列表加载失败">
        <div>{{ loadError }}</div>
        <button class="btn btn-sm mt8" @click="loadTasks">重试</button>
      </Callout>
      <EmptyState v-else-if="!rows.length" title="暂无可对比的压测任务" desc="先到压测任务页发起一次压测，完成后再回来对比。">
        <button class="btn btn-primary btn-sm" @click="go('#/stress')">前往压测任务</button>
      </EmptyState>
      <div v-else class="table-wrap compare-picker">
        <table class="table dense">
          <thead>
            <tr><th style="width:36px"></th><th>任务</th><th>目标</th><th>类型</th><th>并发</th><th>状态</th><th>创建时间</th><th class="num">操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id" :class="{ selected: selected.includes(row.id) }">
              <td>
                <input type="checkbox" :checked="selected.includes(row.id)" :disabled="!row.selectable"
                  :aria-label="'选择压测任务 ' + row.name" @change="toggleSelect(row.id, row.selectable)" />
              </td>
              <td>
                <div class="cell-strong">{{ row.name }}</div>
                <div class="small muted mono">{{ row.id }}</div>
              </td>
              <td class="small">{{ row.targetName }}</td>
              <td class="small">{{ row.kind }}</td>
              <td class="num">{{ row.concurrency }}</td>
              <td><StBadge :status="row.status === 'success' ? 'ok' : (row.status === 'failed' ? 'error' : row.status)" :label="row.statusLabel" /></td>
              <td class="small muted nowrap">{{ row.createdAt ? fmtTime(row.createdAt) : '—' }}</td>
              <td class="num nowrap">
                <button class="btn btn-sm btn-ghost" :disabled="!row.selectable || !!peerBusy" @click="compareWithPeer(row)">
                  {{ peerBusy === row.id ? '匹配中…' : '同配置对比' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-if="compare.loading" class="card card-pad"><LoadingBlock :rows="5" /></div>
    <Callout v-else-if="compare.error" tone="bad" title="对比数据加载失败">
      <div>原因：{{ compare.error }}。建议：确认所选任务仍然存在且未被删除，然后重新勾选 2–4 个任务再试。</div>
      <button class="btn btn-sm mt8" @click="runCompare">重试</button>
    </Callout>
    <EmptyState v-else-if="!compare.data && rows.length" title="还没有对比结果" desc="在上方勾选 2–4 个任务后点击「开始对比」，即可查看关键指标差异、配置归因与结论。"></EmptyState>
    <div v-else-if="compare.data" class="flex-col" style="gap:16px">
      <Callout :tone="verdict.tone" title="对比结论">
        <div v-if="verdict.headline" class="compare-headline">{{ verdict.headline }}</div>
        <ul v-if="verdict.notes.length" class="small" style="margin:6px 0 0 18px; padding:0">
          <li v-for="(n, i) in verdict.notes" :key="i">{{ n.text }}</li>
        </ul>
        <div class="small muted mt8">生成于 {{ fmtTime(compare.data.generated_at) }} · 阈值：{{ thresholdDesc }}</div>
      </Callout>

      <div class="card card-pad" v-if="verdict.highlights.length">
        <SectionHead title="关键差异与归因" :desc="thresholdDesc" />
        <div class="table-wrap">
          <table class="table dense">
            <thead>
              <tr><th>指标</th><th v-for="(t, i) in compare.data.tasks" :key="t.id">#{{ i + 1 }}</th><th>归因</th></tr>
            </thead>
            <tbody>
              <tr v-for="h in verdict.highlights" :key="h.key">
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

      <div class="card card-pad">
        <SectionHead title="参与对比的任务" desc="按勾选顺序编号；每卡归一化指标按任务创建时的卡数快照计算" />
        <div class="table-wrap">
          <table class="table dense">
            <thead>
              <tr><th>任务</th><th v-for="(t, i) in compare.data.tasks" :key="t.id">#{{ i + 1 }}</th></tr>
            </thead>
            <tbody>
              <tr><td>名称</td><td v-for="t in compare.data.tasks" :key="t.id">{{ t.name }}</td></tr>
              <tr><td>目标</td><td v-for="t in compare.data.tasks" :key="t.id">{{ t.target_name }}</td></tr>
              <tr><td>类型 / 状态</td><td v-for="t in compare.data.tasks" :key="t.id">{{ t.kind === 'group' ? '任务组' : '单任务' }} · {{ statusLabel(t.status) }}</td></tr>
              <tr><td>GPU 卡数</td><td v-for="t in compare.data.tasks" :key="t.id">{{ t.gpu_count || 1 }}</td></tr>
            </tbody>
          </table>
        </div>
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
              <tr><th>指标</th><th v-for="(t, i) in compare.data.tasks" :key="t.id">#{{ i + 1 }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="m in compare.data.metrics" :key="m.key">
                <td class="nowrap">{{ m.label }}</td>
                <td v-for="(v, i) in m.values" :key="i" class="num">{{ fmtCell(v) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card card-pad" v-if="compare.data.server_metrics && compare.data.server_metrics.length">
        <details class="adv">
          <summary>明细 · 服务端指标（请求后快照）</summary>
          <div class="adv-body">
            <div class="table-wrap">
              <table class="table dense">
                <thead>
                  <tr><th>指标</th><th v-for="(t, i) in compare.data.tasks" :key="t.id">#{{ i + 1 }}</th></tr>
                </thead>
                <tbody>
                  <tr v-for="m in compare.data.server_metrics" :key="m.key">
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
  </div>`,
};
