export function fmtMs(v: unknown): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(2)} s`;
  if (Math.abs(n) < 10) return `${n.toFixed(2)} ms`;
  return `${n.toFixed(1)} ms`;
}

export function fmtNum(v: unknown, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toFixed(digits);
}

export function fmtPct(v: unknown, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return `${Number(v).toFixed(digits)}%`;
}

export function fmtTokens(v: unknown): string {
  if (v === null || v === undefined) return '—';
  return Number(v).toLocaleString('zh-CN');
}

export function fmtBytes(v: unknown): string {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// 本地 naive ISO 时间（YYYY-MM-DDTHH:mm:ss），与后端持久化口径一致；禁止用 toISOString（UTC）
export function localIso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
    + `T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

// 本地时间展示（YYYY-MM-DD HH:mm:ss），用于表单预览等本机时间文案
export function localDateTime(d: Date = new Date()): string {
  return localIso(d).replace('T', ' ');
}

// 展示后端时间：无时区按 naive 原样截取，带时区（Z/±hh:mm）换算成本地时间
export function fmtLocalTime(iso: unknown, withDate = false): string {
  if (!iso) return '—';
  const s = String(iso);
  const hasTz = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(s);
  if (!hasTz) return withDate ? fmtDateTime(s) : fmtTime(s);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '—';
  const mdhm = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return withDate ? `${d.getFullYear()}-${mdhm}` : mdhm;
}

export function fmtTime(iso: unknown): string {
  if (!iso) return '—';
  const s = String(iso);
  if (s.length >= 19) return s.slice(5, 19).replace('T', ' ');
  return s;
}

export function fmtDateTime(iso: unknown): string {
  if (!iso) return '—';
  return String(iso).replace('T', ' ');
}

export function fmtDuration(sec: unknown): string {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h} 小时 ${m} 分`;
  if (m > 0) return `${m} 分 ${r} 秒`;
  return `${r} 秒`;
}

export function slotClass(slot: string): string {
  if (slot === '工作时段') return 'work';
  if (slot === '节假日' || slot === '特殊工作日') return 'holiday';
  return 'off';
}

export function slotBadgeClass(slot: string): string {
  if (slot === '工作时段') return 'badge-success';
  if (slot === '节假日') return 'badge-warning';
  if (slot === '特殊工作日') return 'badge-purple';
  if (slot === '非工作时段') return 'badge-info';
  return 'badge-muted';
}

export function statusInfo(status: string | null | undefined): { label: string; cls: string } {
  const map: Record<string, { label: string; cls: string }> = {
    success: { label: '成功', cls: 'badge-success' },
    partial: { label: '部分成功', cls: 'badge-warning' },
    failed: { label: '失败', cls: 'badge-danger' },
    running: { label: '运行中', cls: 'badge-info' },
    interrupted: { label: '已中断', cls: 'badge-muted' },
    ok: { label: '正常', cls: 'badge-success' },
    warn: { label: '注意', cls: 'badge-warning' },
    error: { label: '异常', cls: 'badge-danger' },
    idle: { label: '待拨测', cls: 'badge-muted' },
  };
  return (status && map[status]) || { label: status || '未知', cls: 'badge-muted' };
}

export function scenarioLabel(scenario: string | null | undefined): string {
  const map: Record<string, string> = { cold: '冷缓存', hot: '热缓存', target: '指定命中率' };
  return (scenario && map[scenario]) || scenario || '—';
}

export interface DialParamsLike {
  stream?: boolean;
  cache_scenario?: string;
  hit_rate?: number | null;
  input_tokens?: number;
  max_tokens?: number;
  block_size?: number;
  warmup_count?: number;
  concurrency?: number;
}

// 拨测参数摘要里的缓存场景文案（与总览的 scenarioLabel 区分：这里带命中率）
export function dialScenarioLabel(p: DialParamsLike | null | undefined): string {
  if (!p) return '冷缓存 0%';
  if (p.cache_scenario === 'target') return `指定命中 ${p.hit_rate ?? 0}%`;
  if (p.cache_scenario === 'hot') return '热缓存';
  return '冷缓存 0%';
}

export function strategySummary(s: { params?: DialParamsLike | null } | null | undefined): string {
  const p = (s && s.params) || {};
  const stream = p.stream !== false ? '流式' : '非流式';
  return `${p.concurrency || 1} 并发 · ${stream} · ${dialScenarioLabel(p)}`
    + ` · 输入 ${p.input_tokens || 512} / 输出 ${p.max_tokens || 32}`
    + ` · block ${p.block_size || 16} · 预热 ${p.warmup_count ?? 0}`;
}

export function hitSourceLabel(source: string | null | undefined): string {
  const map: Record<string, string> = {
    response_usage: '响应 usage.cached_tokens',
    prometheus: 'Prometheus 指标',
    both: '响应 usage + Prometheus',
  };
  return (source && map[source]) || '无数据';
}

export function triggerLabel(t: string | null | undefined): string {
  const map: Record<string, string> = { manual: '手动', periodic: '周期', scheduled: '计划', template: '模板' };
  return (t && map[t]) || t || '—';
}

export function errorText(err: unknown): string {
  if (!err) return '未知错误';
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) return String((err as { message?: unknown }).message);
  return String(err);
}

// 监测事件的结构化 detail 翻成人话：待办与通知里不显示原始 JSON
const EVENT_DETAIL_LABELS: Record<string, string> = {
  consecutive_failures: '连续失败',
  score: '健康分',
  previous_status: '此前状态',
  kv_cache_usage_perc: 'KV 使用率',
  num_requests_waiting: '排队请求',
  threshold: '阈值',
  status: '状态',
  close_reason: '结束原因',
};

export function eventDetailText(detail: unknown, fallback = ''): string {
  if (typeof detail === 'string' && detail.trim()) return detail.trim();
  if (!detail || typeof detail !== 'object') return fallback;
  const obj = detail as Record<string, unknown>;
  const isRatio = (key: string) => key === 'kv_cache_usage_perc'
    || (key === 'threshold' && obj.kv_cache_usage_perc !== undefined);
  const bits: string[] = [];
  Object.keys(obj).forEach((key) => {
    if (bits.length >= 3) return;
    const value = obj[key];
    if (value === null || value === undefined || value === '') return;
    const label = EVENT_DETAIL_LABELS[key] || key;
    if (isRatio(key) && !Number.isNaN(Number(value))) bits.push(`${label} ${fmtPct(Number(value) * 100, 1)}`);
    else if (typeof value === 'number') bits.push(`${label} ${String(Number(value.toFixed(1)))}`);
    else bits.push(`${label} ${String(value)}`);
  });
  return bits.length ? bits.join(' · ') : fallback;
}

export function parseHeadersText(text: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  String(text || '').split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const idx = trimmed.indexOf(':');
    if (idx <= 0) return;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (key) out[key] = value;
  });
  return out;
}

export function headersToText(obj: unknown): string {
  if (!obj || typeof obj !== 'object') return '';
  return Object.entries(obj as Record<string, unknown>).map(([k, v]) => `${k}: ${v}`).join('\n');
}

export const metricHelp: Record<string, string> = {
  ttft: 'TTFT（首 Token 延迟）：从请求发出到收到首个有效内容 chunk 的时间，仅流式模式可测；非流式显示“不适用”且不参与分位数。分位数使用 nearest-rank 算法，仅统计成功且非空样本。',
  tpot: 'TPOT（每输出 Token 时间）= (E2E − TTFT) / max(1, completion_tokens − 1)，单位 ms/token；TPS = 1000 / TPOT。仅流式可测。',
  tps: 'TPS（每输出 Token 速度）= 1000 / TPOT，单位 token/s。非流式模式不计算 TPOT/TPS，仅统计 E2E 与输出吞吐。',
  e2e: 'E2E（端到端延迟）：从请求发出到响应完全结束（流式读到 [DONE]）的总耗时。',
  hitTheory: '理论命中率 = floor(P / B) × B / T。P 为共享前缀 Token 数（含模板开销），B 为 block 大小（默认 16），T 为实际 prompt_tokens。共享前缀 + 唯一后缀用于隔离请求间干扰。',
  hitActual: '实际命中率主口径：响应 usage.prompt_tokens_details.cached_tokens 的 Token 加权值（Σcached / Σprompt）。目标不支持该字段时降级为 Prometheus 指标口径并标注；两者均不可用为“无数据”。',
  hitProm: 'Prometheus 指标口径：推理引擎 prefix_cache_hits/queries 增量或命中率 gauge（vLLM / SGLang 等）。不同引擎与版本可能为 block 级口径，仅作交叉参考，不参与 >5 个百分点的异常判定。',
  deviation: '命中率偏差 = 实际命中率 − 理论命中率（百分点）。仅当实际值来自响应 usage 口径时，|偏差| > 5 个百分点才提示可能原因；Prometheus 口径仅展示差异。',
  concurrency: '单轮并发：同一拨测轮次同时发出的请求数（1–50）。每轮所有请求共享同一前缀，各自携带唯一后缀。',
  concurrencyStress: '压测并发：同时保持的在途请求数（1–200，上限受设置项约束）。数值越高对服务端压力越大，建议结合成功率与延迟分位数确定最佳并发。',
  warmup: '预热请求数：正式计数前先发送的共享前缀请求，用于让推理引擎前缀缓存进入就绪状态；预热请求不计入统计结果。',
  perGpu: '每卡归一化：每卡吞吐 = 总吞吐 ÷ 目标 GPU 卡数快照（在拨测/任务创建时记录，事后修改目标卡数不影响历史记录）。卡数未确认时按 1 卡计算并标注。',
  kvCache: 'KV Cache 使用率：来自目标 /metrics 的 kv_cache_usage_perc 或 gpu_cache_usage_perc，反映显存中 KV 缓存占用比例。',
  promptTokens: '输入 Token：来自响应 usage.prompt_tokens；若目标未返回 usage 则为估算值并标注 token_source=estimated。',
  completionTokens: '输出 Token：来自响应 usage.completion_tokens；含图片时输入 Token 以响应 usage 为准。',
  cachedTokens: '缓存命中 Token：来自响应 usage.prompt_tokens_details.cached_tokens（兼容 DeepSeek 的 prompt_cache_hit_tokens 等口径）。部分引擎在命中为 0 时省略该字段，目标确认支持缓存计费时按 0 处理。',
  successRate: '成功率 = 成功请求数 / 本轮总请求数。失败分类包含连接失败、超时、4xx、429、5xx、解析失败、超长等。',
  qps: 'QPS = 成功请求数 / 本轮正式请求耗时（秒）。',
  outputTps: '平均输出吞吐 = 输出 Token 总数 / 正式请求耗时（秒），单位 token/s；每卡值再除以 GPU 卡数。',
  timeSlot: '本地时间标签，判定优先级：节假日 → 特殊工作日/调休 → 工作日+工作时段 → 非工作时段。时间按本机本地时间存储（naive ISO8601）。',
  serverRunning: '服务端正在处理的请求数（vLLM /metrics 的 num_requests_running，实例级口径，可能包含其他业务流量）；持续升高通常表示并发压力增大。',
  serverWaiting: '排队等待调度的请求数（num_requests_waiting）；持续大于 0 说明并发已超过当前处理能力，超过健康阈值会生成监测告警。',
  serverKv: 'KV Cache 使用率（kv_cache_usage_perc 或 gpu_cache_usage_perc），反映显存中 KV 缓存占用比例；接近上限时新请求可能被抢占或排队。',
  serverTtft: '服务端观测的 TTFT 首 Token 延迟（time_to_first_token_seconds 直方图）：均值是平均首 Token 耗时，P95 是 95% 请求不超过的耗时，单位 ms。',
  serverItl: '服务端观测的 ITL 相邻输出 Token 间隔（inter_token_latency_seconds 直方图）：反映解码阶段逐 Token 生成速度，均值越小越流畅，P95 用于观察长尾卡顿。',
  serverE2e: '服务端观测的 E2E 端到端请求耗时（e2e_request_latency_seconds 直方图）：包含排队、预填充与解码的完整耗时，单位 ms。',
  serverTpot: '每输出 Token 耗时（time_per_output_token_seconds），约等于 ITL；数值越小表示解码吞吐越高，单位 ms/token。',
  serverTokens: '服务端观测到的平均输入 / 输出 Token 数（request_prompt_tokens / request_generation_tokens），用于判断请求构成与上下文长度变化。',
  serverIterTokens: '服务端每次解码迭代处理的平均 Token 数（iteration_tokens_total 直方图均值），反映批处理规模；过小可能表示并发利用率不足。',
  serverPrefixHit: '前缀缓存命中率（prefix_cache_hits / prefix_cache_queries 或缓存命中率 gauge），反映共享前缀复用程度；低于配置的健康下限时会产生监测告警。',
  serverSuccessTotal: '累计成功请求数（request_success_total）；单调递增，斜率反映成功处理吞吐，服务重启后可能归零。',
  serverPreemptions: '累计抢占次数（num_preemptions_total）；持续增长通常意味着 KV Cache 压力过大或并发过高，被抢占请求会重新排队。',
  serverExternalCache: '累计缓存命中：外部前缀缓存（external_prefix_cache_hits_total）与多模态缓存（mm_cache_hits_total）的命中次数。',
  serverBlockSize: '服务端 block_size（来自 cache_config_info），属于静态配置，不随时间变化，因此只展示当前值、不做趋势图。',
  serverSleepState: '引擎休眠状态（engine_sleep_state）：0 表示运行中，非 0 表示被调度框架休眠/挂起；趋势图用于确认服务是否被意外休眠。',
  serverHttp: 'HTTP 层请求累计数（http_requests_total）与平均耗时（http_request_duration_seconds），用于交叉核对调用量与接口层耗时。',
  serverProc: '进程资源：RSS 为常驻内存（process_resident_memory_bytes），FD 为打开文件描述符数（process_open_fds）；持续上涨可能提示内存或句柄泄漏。',
  serverSnapshot: '实例级口径：来自目标 /metrics 的原始观测，可能包含其他业务流量；缺失指标显示 —，不会被当作 0。',
  serverThreshold: '健康阈值在「监测设置 → 健康阈值」中配置（0 表示不启用）；超过上限或低于下限会生成监测告警，并在趋势图中以虚线标出。',
  serverTrendRange: '趋势随上方所选时间范围（1 小时 / 24 小时 / 7 天 / 30 天 / 90 天）切换；超过 24 小时自动使用 1 分钟聚合口径。',
};

export function hitBarColor(deviation: number | null | undefined): string {
  if (deviation === null || deviation === undefined) return 'badge-muted';
  return Math.abs(deviation) > 5 ? 'badge-warning' : 'badge-success';
}
