import {
  fmtMs, fmtNum, fmtPct, fmtTokens, fmtTime, fmtDuration, slotBadgeClass, statusInfo,
  scenarioLabel, hitSourceLabel, triggerLabel, metricHelp, hitBarColor,
} from './utils.js';
import { MetricHelp } from './components.js';

const StatusBadgeInline = {
  props: { status: String },
  template: `<span class="badge dot" :class="statusInfo(status).cls">{{ statusInfo(status).label }}</span>`,
  setup() { return { statusInfo }; },
};

export const DialResultPanel = {
  components: { MetricHelp, StatusBadgeInline },
  props: { record: { type: Object, required: true } },
  setup(props) {
    const fmtVal = (v, digits = 2, suffix = '') => {
      if (v === null || v === undefined || isNaN(Number(v))) return '—';
      return `${Number(v).toFixed(digits)}${suffix}`;
    };
    const snapVal = (snap, key) => {
      const m = (snap && snap.metrics) || {};
      const v = m[key];
      if (v === null || v === undefined) return '—';
      return Number(v);
    };
    const snapDelta = (key) => {
      const b = snapVal(props.record.server_metrics_before, key);
      const a = snapVal(props.record.server_metrics_after, key);
      if (typeof b !== 'number' || typeof a !== 'number') return null;
      return a - b;
    };
    const fmtSnap = (key, kind = 'num') => {
      const b = snapVal(props.record.server_metrics_before, key);
      const a = snapVal(props.record.server_metrics_after, key);
      const f = (v) => {
        if (typeof v !== 'number') return '—';
        if (kind === 'pct') return `${(v * 100).toFixed(1)}%`;
        if (kind === 'ms') return fmtMs(v * 1000);
        return fmtNum(v, 2);
      };
      if (typeof b !== 'number' && typeof a !== 'number') return '—';
      return `${f(b)} → ${f(a)}`;
    };
    const diagIsWarn = (text) => /失败|百分点|高于|低于|超限|不可用|中断/.test(text);
    const visibleRequests = () => {
      const list = props.record.requests || [];
      return list.slice(0, 80);
    };
    const firstPreview = () => {
      const r = (props.record.requests || []).find((x) => x.output_preview);
      return r ? r.output_preview : '';
    };
    const metricsAvailable = () => Boolean(props.record.server_metrics_before && props.record.server_metrics_before.available);
    const afterSnap = () => props.record.server_metrics_after || {};
    const hasNum = (v) => typeof v === 'number' && isFinite(v);
    const histRows = () => Object.entries(afterSnap().histograms || {}).map(([name, h]) => ({
      name, avg: h.avg, p50: h.p50, p95: h.p95, p99: h.p99, count: h.count,
    }));
    const familyRows = () => Object.entries(afterSnap().families || {}).map(([name, f]) => ({
      name, type: f.type, samples: f.samples, sum: f.sum, avg: f.avg, max: f.max,
    }));
    const groupRows = () => {
      const g = afterSnap().groups || {};
      const out = [];
      [['request_success_by_reason', '完成原因'], ['http_requests_by_status', 'HTTP 状态'], ['http_requests_by_handler', 'HTTP 接口']].forEach(([key, label]) => {
        const data = g[key] || {};
        const text = Object.entries(data).map(([k, v]) => k + ': ' + fmtNum(v, 0)).join('、');
        if (text) out.push({ label, text });
      });
      if ((g.engines || []).length) out.push({ label: '引擎', text: g.engines.join('、') });
      return out;
    };
    const cacheConfigText = () => {
      const cc = afterSnap().cache_config || {};
      return ['block_size', 'enable_prefix_caching', 'cache_dtype', 'gpu_memory_utilization']
        .filter((k) => cc[k] !== undefined && cc[k] !== null && cc[k] !== '')
        .map((k) => k + '=' + cc[k]).join(' · ');
    };
    const procText = () => {
      const p = afterSnap().process || {};
      const parts = [];
      if (hasNum(p.resident_memory_bytes)) parts.push('RSS ' + fmtNum(p.resident_memory_bytes / 1048576, 0) + ' MB');
      if (hasNum(p.open_fds)) parts.push('FD ' + fmtNum(p.open_fds, 0) + '/' + fmtNum(p.max_fds, 0));
      if (hasNum(p.cpu_seconds_total)) parts.push('CPU 累计 ' + fmtNum(p.cpu_seconds_total, 1) + ' s');
      return parts.join(' · ');
    };
    const httpText = () => {
      const h = afterSnap().http || {};
      const parts = [];
      if (hasNum(h.requests_total)) parts.push('请求 ' + fmtNum(h.requests_total, 0));
      if (hasNum(h.request_duration_avg_s)) parts.push('平均 ' + fmtMs(Number(h.request_duration_avg_s) * 1000));
      if (hasNum(h.request_duration_p95_s)) parts.push('P95 ' + fmtMs(Number(h.request_duration_p95_s) * 1000));
      return parts.join(' · ');
    };
    return {
      fmtMs, fmtNum, fmtPct, fmtTokens, fmtTime, fmtDuration, slotBadgeClass, statusInfo,
      scenarioLabel, hitSourceLabel, triggerLabel, metricHelp, hitBarColor, fmtVal, fmtSnap, snapDelta,
      diagIsWarn, visibleRequests, firstPreview, metricsAvailable,
      histRows, familyRows, groupRows, cacheConfigText, procText, httpText,
    };
  },
  template: `
  <div class="flex-col" style="gap:16px">
    <div class="card card-pad">
      <div class="flex between flex-wrap" style="align-items:flex-start;gap:12px">
        <div>
          <div class="flex flex-wrap" style="gap:8px">
            <StatusBadgeInline :status="record.status" />
            <span class="badge" :class="slotBadgeClass(record.time_slot)">{{ record.time_slot || '未知时段' }}</span>
            <span class="badge badge-muted">{{ scenarioLabel(record.cache_scenario) }}<template v-if="record.cache_scenario === 'target'"> {{ record.target_hit_rate }}%</template></span>
            <span class="badge badge-muted">{{ record.stream ? '流式' : '非流式' }}</span>
            <span class="badge badge-muted">并发 {{ record.concurrency }}</span>
            <span class="badge badge-muted" v-if="record.image_count">图片 {{ record.image_count }} 张</span>
            <span class="badge badge-muted" v-if="record.trigger_source && record.trigger_source !== 'manual'">{{ triggerLabel(record.trigger_source) }}</span>
          </div>
          <div class="mt8" style="font-size:15px;font-weight:700">{{ record.target_name }}</div>
          <div class="small muted mono">{{ record.model_name }} · {{ record.created_at }}</div>
        </div>
        <div class="right small muted">
          <div>耗时 {{ fmtMs(record.duration_ms) }} · 预热 {{ record.warmup_count }} 次</div>
          <div style="margin-top:2px">输入目标 {{ record.input_tokens_target || '—' }} tokens · max_tokens {{ record.max_tokens }}</div>
          <div style="margin-top:2px">GPU 卡数 {{ record.gpu_count }}<span v-if="!record.gpu_count_confirmed">（未确认，按 1 卡计）</span></div>
        </div>
      </div>

      <div v-if="record.diagnostics && record.diagnostics.length" class="diag-list mt16">
        <div v-for="(d, i) in record.diagnostics" :key="i" class="diag-item" :class="{ warn: diagIsWarn(d) }">
          <span class="diag-ico">{{ diagIsWarn(d) ? '!' : 'i' }}</span>
          <span>{{ d }}</span>
        </div>
      </div>
    </div>

    <div class="metric-grid">
      <div class="metric-box" :class="record.success_rate === 100 ? 'highlight' : (record.success_rate > 0 ? 'warn' : 'bad')">
        <div class="metric-box-label">成功率 <MetricHelp :text="metricHelp.successRate" /></div>
        <div class="metric-box-value">{{ fmtPct(record.success_rate, 1) }}</div>
        <div class="metric-box-sub">{{ record.success_count }} / {{ record.total_count }} 成功</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">QPS <MetricHelp :text="metricHelp.qps" left /></div>
        <div class="metric-box-value">{{ fmtNum(record.qps, 2) }}</div>
        <div class="metric-box-sub">成功请求 / 正式耗时</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">平均输出吞吐 <MetricHelp :text="metricHelp.outputTps" left /></div>
        <div class="metric-box-value">{{ fmtNum(record.generation_tps, 1) }}<span class="stat-unit">tok/s</span></div>
        <div class="metric-box-sub">每卡 {{ fmtNum(record.per_gpu_gen_tps, 1) }} tok/s</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">并发 / 单轮规模 <MetricHelp :text="metricHelp.concurrency" /></div>
        <div class="metric-box-value">{{ record.concurrency }}<span class="stat-unit">并发</span></div>
        <div class="metric-box-sub">{{ fmtDuration((record.duration_ms || 0) / 1000) }} · {{ record.total_count }} 请求</div>
      </div>
    </div>

    <div class="grid g3">
      <div class="latency-col">
        <div class="flex between"><span class="latency-k" style="font-weight:700;color:var(--text)">TTFT 首 Token 延迟 <MetricHelp :text="metricHelp.ttft" /></span></div>
        <template v-if="record.stream">
          <div class="latency-row"><span class="latency-k">P50</span><span class="latency-v">{{ fmtMs(record.ttft_p50_ms) }}</span></div>
          <div class="latency-row"><span class="latency-k">P95</span><span class="latency-v">{{ fmtMs(record.ttft_p95_ms) }}</span></div>
          <div class="latency-row"><span class="latency-k">P99</span><span class="latency-v">{{ fmtMs(record.ttft_p99_ms) }}</span></div>
        </template>
        <div v-else class="small muted" style="padding:8px 0">非流式模式不适用</div>
      </div>
      <div class="latency-col">
        <div class="flex between"><span class="latency-k" style="font-weight:700;color:var(--text)">TPOT 每 Token 时间 <MetricHelp :text="metricHelp.tpot" left /></span></div>
        <template v-if="record.stream">
          <div class="latency-row"><span class="latency-k">P50</span><span class="latency-v">{{ fmtMs(record.tpot_p50_ms) }}</span></div>
          <div class="latency-row"><span class="latency-k">P95</span><span class="latency-v">{{ fmtMs(record.tpot_p95_ms) }}</span></div>
          <div class="latency-row"><span class="latency-k">P99</span><span class="latency-v">{{ fmtMs(record.tpot_p99_ms) }}</span></div>
        </template>
        <div v-else class="small muted" style="padding:8px 0">非流式模式不适用</div>
      </div>
      <div class="latency-col">
        <div class="flex between"><span class="latency-k" style="font-weight:700;color:var(--text)">E2E 端到端延迟 <MetricHelp :text="metricHelp.e2e" left /></span></div>
        <div class="latency-row"><span class="latency-k">P50</span><span class="latency-v">{{ fmtMs(record.e2e_p50_ms) }}</span></div>
        <div class="latency-row"><span class="latency-k">P95</span><span class="latency-v">{{ fmtMs(record.e2e_p95_ms) }}</span></div>
        <div class="latency-row"><span class="latency-k">P99</span><span class="latency-v">{{ fmtMs(record.e2e_p99_ms) }}</span></div>
      </div>
    </div>

    <div class="card card-pad">
      <div class="card-header">
        <div>
          <div class="card-title">缓存命中率 <MetricHelp :text="metricHelp.hitActual" /></div>
          <div class="card-sub">理论值按共享前缀 block 对齐计算；实际值主口径为响应 usage.cached_tokens，Prometheus 指标仅交叉参考</div>
        </div>
        <div class="flex" style="gap:6px">
          <span class="badge" v-if="record.deviation_pp !== null && record.deviation_pp !== undefined" :class="hitBarColor(record.deviation_pp)">
            偏差 {{ record.deviation_pp > 0 ? '+' : '' }}{{ fmtNum(record.deviation_pp, 2) }} pp
          </span>
          <span class="badge" :class="record.actual_hit_rate === null || record.actual_hit_rate === undefined ? 'badge-muted' : 'badge-teal'">
            数据来源：{{ hitSourceLabel(record.actual_hit_rate_source) }}
          </span>
        </div>
      </div>
      <div class="hit-panel">
        <div class="hit-row">
          <div class="hit-name">理论命中率 <MetricHelp :text="metricHelp.hitTheory" left /></div>
          <div class="hit-track"><div class="hit-fill theory" :style="{ width: Math.max(0, Math.min(100, record.theoretical_hit_rate || 0)) + '%' }"></div></div>
          <div class="hit-val">{{ fmtPct(record.theoretical_hit_rate, 2) }}<span v-if="record.theoretical_hit_rate_estimated" title="含估算成分">*</span></div>
        </div>
        <div class="hit-row">
          <div class="hit-name">实际命中率 <MetricHelp :text="metricHelp.hitActual" left /></div>
          <div class="hit-track"><div class="hit-fill actual" :style="{ width: Math.max(0, Math.min(100, record.actual_hit_rate || 0)) + '%' }"></div></div>
          <div class="hit-val">{{ fmtPct(record.actual_hit_rate, 2) }}</div>
        </div>
        <div class="hit-row" v-if="record.prometheus_hit_rate !== null && record.prometheus_hit_rate !== undefined">
          <div class="hit-name">Prom 交叉参考 <MetricHelp :text="metricHelp.hitProm" left /></div>
          <div class="hit-track"><div class="hit-fill prom" :style="{ width: Math.max(0, Math.min(100, record.prometheus_hit_rate || 0)) + '%' }"></div></div>
          <div class="hit-val">{{ fmtPct(record.prometheus_hit_rate, 2) }}</div>
        </div>
        <div class="small muted" style="line-height:1.7">
          共享前缀对齐块 {{ record.block_size || 16 }} tokens / 块；实际命中按 Σcached / Σprompt 加权。
          <span v-if="record.theoretical_hit_rate_estimated">标注 * 表示含图片或 /tokenize 不可用，理论值基于实际 prompt_tokens 估算。</span>
          <span v-if="record.actual_hit_rate_source === 'prometheus'">当前实际命中率来自 Prometheus 指标口径（可能为 block 级），与理论值差异仅展示、不作异常判定。</span>
        </div>
      </div>
    </div>

    <div class="grid g4">
      <div class="metric-box">
        <div class="metric-box-label">输入 Token 总量 <MetricHelp :text="metricHelp.promptTokens" left /></div>
        <div class="metric-box-value">{{ fmtTokens(record.prompt_tokens_total) }}</div>
        <div class="metric-box-sub">每卡输入速率 {{ fmtNum(record.per_gpu_prompt_tps, 1) }} tok/s</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">输出 Token 总量 <MetricHelp :text="metricHelp.completionTokens" left /></div>
        <div class="metric-box-value">{{ fmtTokens(record.completion_tokens_total) }}</div>
        <div class="metric-box-sub">Token 来源：{{ record.token_source === 'estimated' ? '估算（无 usage）' : (record.token_source || '—') }}</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">缓存命中 Token <MetricHelp :text="metricHelp.cachedTokens" left /></div>
        <div class="metric-box-value">{{ fmtTokens(record.cached_tokens_total) }}</div>
        <div class="metric-box-sub">有效样本 {{ record.cached_tokens_samples || 0 }} 条</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">每卡请求吞吐 <MetricHelp :text="metricHelp.perGpu" left /></div>
        <div class="metric-box-value">{{ fmtNum(record.per_gpu_rps, 3) }}</div>
        <div class="metric-box-sub">每卡生成 {{ fmtNum(record.per_gpu_gen_tps, 1) }} tok/s</div>
      </div>
    </div>

    <div class="card card-pad" v-if="record.requests && record.requests.length">
      <div class="card-header">
        <div>
          <div class="card-title">逐请求明细</div>
          <div class="card-sub">最多展示前 80 条；分位数基于全部成功且非空样本</div>
        </div>
        <span class="badge badge-muted">共 {{ record.requests.length }} 条</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>#</th><th>结果</th><th>TTFT</th><th>TPOT</th><th>TPS</th><th>E2E</th>
              <th>输入</th><th>输出</th><th>缓存</th><th>错误</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in visibleRequests()" :key="r.index">
              <td class="num">{{ r.index }}</td>
              <td><span class="badge" :class="r.success ? 'badge-success' : 'badge-danger'">{{ r.success ? '成功' : '失败' }}</span></td>
              <td class="num">{{ fmtMs(r.ttft_ms) }}</td>
              <td class="num">{{ fmtMs(r.tpot_ms) }}</td>
              <td class="num">{{ fmtNum(r.tps, 1) }}</td>
              <td class="num">{{ fmtMs(r.e2e_ms) }}</td>
              <td class="num">{{ r.prompt_tokens ?? '—' }}</td>
              <td class="num">{{ r.completion_tokens ?? '—' }}</td>
              <td class="num">{{ r.cached_tokens ?? '—' }}</td>
              <td style="max-width:220px;color:var(--danger)" class="small">{{ r.error_type ? (r.error_type + '：' + (r.error_message || '')) : '' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <details class="adv mt12" v-if="firstPreview()">
        <summary>查看第一条成功响应预览</summary>
        <div class="adv-body small" style="white-space:pre-wrap;color:var(--text-2);line-height:1.7">{{ firstPreview() }}</div>
      </details>
    </div>

    <div class="card card-pad">
      <div class="card-header">
        <div>
          <div class="card-title">服务端指标快照</div>
          <div class="card-sub">请求前后各抓取一次 /metrics（2 秒超时），缺失指标显示「—」，不臆断</div>
        </div>
        <span class="badge" :class="metricsAvailable() ? 'badge-success' : 'badge-muted'">{{ metricsAvailable() ? '已采集' : '不可用' }}</span>
      </div>
      <div v-if="!metricsAvailable()" class="alert alert-info">
        <span>i</span>
        <span>{{ (record.server_metrics_before && record.server_metrics_before.reason) || '未获取到服务端指标（可能未启用 /metrics 或目标不支持）' }}</span>
      </div>
      <div v-else class="grid g4" style="gap:10px">
        <div class="tm"><div class="tm-label">运行中 / 等待请求</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('num_requests_running', 'num') }} / {{ fmtSnap('num_requests_waiting', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">KV Cache 使用率</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('kv_cache_usage_perc', 'pct') }}</div></div>
        <div class="tm"><div class="tm-label">队列平均耗时</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('request_queue_time_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">Prefill 平均耗时</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('request_prefill_time_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">Decode 平均耗时</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('request_decode_time_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">TTFT 均值（直方图）</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('ttft_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">ITL / 每 Token 耗时</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('itl_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">E2E 延迟均值</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('e2e_latency_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">前缀缓存 hits 增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('prefix_cache_hits_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">前缀缓存 queries 增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('prefix_cache_queries_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">成功请求增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('request_success_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">抢占次数</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('num_preemptions_total', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">输入 / 输出 Token 增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('prompt_tokens_total') ?? '—' }} / {{ snapDelta('generation_tokens_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">平均输入 / 输出 tokens</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('request_prompt_tokens_avg', 'num') }} / {{ fmtSnap('request_generation_tokens_avg', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">每调度迭代平均 tokens</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('iteration_tokens_avg', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">block_size（服务端）</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('cache_block_size', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">外部前缀缓存命中增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('external_prefix_cache_hits_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">多模态缓存命中增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('mm_cache_hits_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">引擎休眠状态</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('engine_sleep_state', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">HTTP 请求累计</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('http_requests_total', 'num') }}</div></div>
      </div>
      <div v-if="record.server_metrics_before && record.server_metrics_before.label_matched === false" class="small muted mt8">
        指标 label 中未匹配到模型名 {{ record.model_name }}，当前展示为全部模型汇总值。
      </div>
      <details class="adv mt12" v-if="metricsAvailable() && (histRows().length || groupRows().length || familyRows().length)">
        <summary>全量指标明细（直方图分位数、分组与指标族）</summary>
        <div class="adv-body flex-col" style="gap:12px">
          <div v-if="cacheConfigText()" class="small muted">cache_config：{{ cacheConfigText() }}</div>
          <div v-if="procText()" class="small muted">进程资源：{{ procText() }}</div>
          <div v-if="httpText()" class="small muted">HTTP 接口：{{ httpText() }}（实例级）</div>
          <div v-if="groupRows().length" class="flex-col" style="gap:4px">
            <div v-for="(g, i) in groupRows()" :key="i" class="small"><b>{{ g.label }}：</b>{{ g.text }}</div>
          </div>
          <div v-if="histRows().length" class="table-wrap">
            <table class="table">
              <thead><tr><th>直方图（请求后）</th><th>均值</th><th>P50</th><th>P95</th><th>P99</th><th>样本</th></tr></thead>
              <tbody>
                <tr v-for="h in histRows()" :key="h.name">
                  <td class="mono small">{{ h.name }}</td>
                  <td class="num">{{ fmtNum(h.avg, 4) }}</td>
                  <td class="num">{{ fmtNum(h.p50, 4) }}</td>
                  <td class="num">{{ fmtNum(h.p95, 4) }}</td>
                  <td class="num">{{ fmtNum(h.p99, 4) }}</td>
                  <td class="num">{{ fmtNum(h.count, 0) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="familyRows().length" class="table-wrap" style="max-height:260px;overflow-y:auto">
            <table class="table">
              <thead><tr><th>其余指标族</th><th>类型</th><th>样本</th><th>合计</th><th>均值</th><th>最大</th></tr></thead>
              <tbody>
                <tr v-for="f in familyRows()" :key="f.name">
                  <td class="mono small">{{ f.name }}</td>
                  <td class="small">{{ f.type || '—' }}</td>
                  <td class="num">{{ fmtNum(f.samples, 0) }}</td>
                  <td class="num">{{ fmtNum(f.sum, 2) }}</td>
                  <td class="num">{{ fmtNum(f.avg, 2) }}</td>
                  <td class="num">{{ fmtNum(f.max, 2) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="small muted">以上为服务端 /metrics 原样解析结果（实例级口径，可能包含其他业务流量）；缺失项显示 —。</div>
        </div>
      </details>
    </div>
  </div>`,
};
