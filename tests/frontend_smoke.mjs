#!/usr/bin/env node
// 前端冒烟测试（零依赖）
//
// 阶段一（静态）：必需文件存在、全部 JS 通过 node --check、新路由已注册、无外部依赖、无字体文件。
// 阶段二（渲染）：启动本地静态服务 + API 桩，使用系统 Chrome/Edge（CDP，无第三方依赖）
//                逐个路由校验：唯一 h1、页面标题正确、无 .alert-danger、无控制台错误、无外部请求。
//
// 用法：
//   node tests/frontend_smoke.mjs                # 静态 + 浏览器（浏览器缺失时自动 SKIP）
//   node tests/frontend_smoke.mjs --no-browser   # 仅静态检查
//   node tests/frontend_smoke.mjs --require-browser  # 浏览器不可用时视为失败
//   node tests/frontend_smoke.mjs --verbose      # 打印每个路由的 h1 与请求明细

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'frontend', 'dist');
const SRC = path.join(ROOT, 'frontend', 'src');
const ARGV = new Set(process.argv.slice(2));
const REQUIRE_BROWSER = ARGV.has('--require-browser');
const NO_BROWSER = ARGV.has('--no-browser');
const VERBOSE = ARGV.has('--verbose');
// 模拟「后端 P0 接口尚未实现」：异常/审计/基线/变更接口返回 404，验证前端降级不报错
const MISSING_BACKEND = ARGV.has('--backend-missing');

const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail, skipped: false });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
function skip(name, detail = '') {
  results.push({ name, ok: true, detail, skipped: true });
  console.log(`SKIP  ${name}${detail ? ` — ${detail}` : ''}`);
}
function fail(name, detail) {
  record(name, false, detail);
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ============================================================
// 阶段一：静态检查
// ============================================================

// 前端源码（迁移期仍在 src/js；迁入 Vue SFC 后同步更新）与构建产物
const REQUIRED_SOURCE = [
  'js/app.js',
  'js/shell.js',
  'js/store.ts',
  'js/views/Home.vue',
  'js/views/Operations.vue',
  'js/views/Settings.vue',
  'js/views/Incidents.vue',
  'js/views/Calendar.vue',
  'js/views/Targets.vue',
  'js/views/Monitor.vue',
  'js/views/Stress.vue',
  'js/views/DialAnalysis.vue',
  'js/views/MonitorAnalysis.vue',
  'js/components/VersionCompareTable.vue',
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function staticChecks() {
  if (!fs.existsSync(DIST)) {
    fail('前端目录存在', DIST);
    return;
  }
  record('前端目录存在', true, DIST);

  const indexHtml = path.join(DIST, 'index.html');
  const assetsDir = path.join(DIST, 'assets');
  const assetFiles = fs.existsSync(assetsDir) ? walk(assetsDir) : [];
  const jsFiles = assetFiles.filter((f) => f.endsWith('.js'));
  const cssFiles = assetFiles.filter((f) => f.endsWith('.css'));
  const distReady = fs.existsSync(indexHtml) && jsFiles.length > 0 && cssFiles.length > 0;
  record(
    '构建产物齐全',
    distReady,
    distReady
      ? `index.html + ${jsFiles.length} 个 JS + ${cssFiles.length} 个 CSS`
      : '缺少 dist/index.html 或 dist/assets/（请执行 cd frontend && npm run build）',
  );

  const missingSource = REQUIRED_SOURCE.filter((rel) => !fs.existsSync(path.join(SRC, rel)));
  record(
    '前端源码文件齐全',
    missingSource.length === 0,
    missingSource.length ? `缺失：${missingSource.join(', ')}` : `${REQUIRED_SOURCE.length} 个文件`,
  );

  // 语法检查：构建产物为 ESM，经 stdin 按 module 解析（Vite 产物没有 package.json 声明时也能识别）
  const broken = [];
  jsFiles.forEach((file) => {
    const r = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      encoding: 'utf8',
      input: fs.readFileSync(file, 'utf8'),
    });
    if (r.status !== 0) broken.push(`${path.relative(ROOT, file)}: ${(r.stderr || '').split('\n')[0]}`);
  });
  record('全部构建 JS 通过语法检查', broken.length === 0, broken.length ? broken.join(' | ') : `${jsFiles.length} 个文件`);

  // 路由注册（迁移期源码仍在 src/js；只保留最低限度的契约，页面行为由阶段二真实渲染验证）
  const app = fs.readFileSync(path.join(SRC, 'js', 'app.js'), 'utf8');
  const routeChecks = [
    ['VIEWS 注册 incidents', /incidents:\s*IncidentsView/],
    ['VIEWS 注册 calendar', /calendar:\s*CalendarView/],
    ['NAV 含时间日历', /key:\s*'calendar'/],
    ['NAV 含异常处置', /key:\s*'incidents'/],
    ['VIEWS 注册 dial-analysis', /'dial-analysis':\s*DialAnalysisView/],
    ['VIEWS 注册 monitor-analysis', /'monitor-analysis':\s*MonitorAnalysisView/],
    ['MODULES 含三个业务模块', /label:\s*'拨测管理'[\s\S]*label:\s*'压测管理'[\s\S]*label:\s*'监测管理'/],
    ['MODULES 含拨测 9 个页签', /'dial-operations'[\s\S]*'dial-settings'/],
  ];
  routeChecks.forEach(([name, re]) => record(name, re.test(app)));

  // 无外部依赖（离线可用）
  // A) index.html 与构建 CSS 中的 http(s) 地址只允许回环地址或 SVG 命名空间
  const isLocal = (u) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(u)
    || /^http:\/\/www\.w3\.org\//.test(u);
  const offenders = [];
  [indexHtml, ...cssFiles].forEach((file) => {
    if (!fs.existsSync(file)) return;
    const rel = path.relative(DIST, file);
    const text = fs.readFileSync(file, 'utf8');
    (text.match(/https?:\/\/[^\s'"`)<>]+/g) || []).forEach((m) => {
      if (!isLocal(m)) offenders.push(`${rel}: ${m}`);
    });
  });
  record('入口与样式无外部 URL（离线可用）', offenders.length === 0, offenders.slice(0, 5).join(' | '));

  // B) 任意产物都不得通过 fetch / import / src / href / url() 加载外部地址
  const loaders = [
    /fetch\(\s*['"`]https?:\/\//,
    /import\s[^'"]*from\s*['"]https?:\/\//,
    /(?:src|href)\s*=\s*['"]https?:\/\//,
    /url\(\s*['"]?https?:\/\//,
  ];
  const loadOffenders = [];
  walk(DIST).forEach((file) => {
    const ext = path.extname(file).toLowerCase();
    if (!['.js', '.css', '.html'].includes(ext)) return;
    const text = fs.readFileSync(file, 'utf8');
    loaders.forEach((re) => {
      const m = re.exec(text);
      if (m && !isLocal(m[0].replace(/^[^h]*/, ''))) {
        loadOffenders.push(`${path.relative(ROOT, file)}: ${m[0].slice(0, 60)}`);
      }
    });
  });
  record('无外部资源加载（脚本/样式/字体/接口）', loadOffenders.length === 0, loadOffenders.slice(0, 5).join(' | '));

  // 无字体文件 / @font-face
  const fontFiles = walk(DIST).filter((f) => ['.woff', '.woff2', '.ttf', '.otf', '.eot'].includes(path.extname(f).toLowerCase()));
  record('无字体文件', fontFiles.length === 0, fontFiles.map((f) => path.relative(ROOT, f)).join(', '));
  const css = cssFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  record('构建 CSS 无 @font-face', !/@font-face/.test(css));

  // index.html 仅本地资源
  const html = fs.readFileSync(indexHtml, 'utf8');
  record('index.html 无外链脚本/样式', !/<(script|link)[^>]+(src|href)=["']https?:/i.test(html));

}

// ============================================================
// 阶段二：浏览器渲染
// ============================================================

const NOW = new Date();
const pad = (n) => String(n).padStart(2, '0');
const iso = (offsetMin = 0) => {
  const d = new Date(NOW.getTime() + offsetMin * 60000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const today = iso().slice(0, 10);

const TARGET = {
  id: 'T1',
  name: '目标-01',
  model: 'qwen2-vl-2b-awq',
  base_url: 'http://127.0.0.1:8000/v1',
  gpu_count: 2,
  gpu_count_confirmed: true,
  gpu_model: 'A100',
  has_api_key: false,
  metrics_enabled: true,
  monitoring: true,
  latest_dial: {
    id: 'D1',
    status: 'success',
    success_rate: 100,
    ttft_p95_ms: 120,
    per_gpu_gen_tps: 30.5,
    created_at: iso(-30),
    total_count: 32,
    success_count: 32,
  },
};

const INCIDENT = {
  id: 'INC-1',
  title: 'TTFT P95 持续高于基线',
  summary: '近 30 分钟 TTFT P95 高于基线 80%',
  status: 'open',
  severity: 'critical',
  target_id: 'T1',
  target_name: '目标-01',
  owner: '',
  first_seen_at: iso(-45),
  last_seen_at: iso(-5),
  created_at: iso(-45),
  updated_at: iso(-5),
  source_event_id: 'E2',
  evidence: [
    { label: 'TTFT P95', value: 180, unit: 'ms', source: '监测采样' },
    { label: '基线 TTFT P95', value: 100, unit: 'ms', source: '7 天基线' },
  ],
  suggestions: [
    { title: '确认是否存在压测或批量任务', detail: '压测期间采样会被标记为 during_stress', action: '查看压测任务' },
    '执行一次验证拨测确认当前延迟',
  ],
};

// 监测事件时间线：E1 未关联处置单，E2 已关联 INC-1；E9 只存在于单条查询（历史事件兜底展示）
// 模拟后端记住静默截止时间：静默接口写入，过期即视为取消
let incidentSilencedUntil = null;
function incidentView() {
  return { ...INCIDENT, silenced_until: incidentSilencedUntil };
}

// 异常列表页的第二条（低级别）异常，用于验证批量勾选；仅 limit=20 的列表请求返回，不影响总览/通知/命令面板等其余拉取
const INCIDENT_2 = {
  id: 'INC-2',
  title: 'KV Cache 占用持续偏高',
  summary: 'KV Cache 连续 3 次采样高于 80%',
  status: 'open',
  severity: 'warning',
  target_id: 'T1',
  target_name: '目标-01',
  owner: '',
  first_seen_at: iso(-70),
  last_seen_at: iso(-20),
  created_at: iso(-70),
  updated_at: iso(-20),
  source_event_id: '',
  evidence: [],
  suggestions: [],
};

const MONITOR_EVENTS = [
  { id: 'E1', title: 'TTFT 偏高', severity: 'warning', status: 'open', started_at: iso(-40), ended_at: null, duration_sec: 2400, during_stress: false, time_slot: '工作时段', kind: 'latency' },
  { id: 'E2', title: 'KV Cache 占用超出阈值', severity: 'critical', status: 'open', started_at: iso(-25), ended_at: null, duration_sec: 1500, during_stress: false, time_slot: '工作时段', kind: 'threshold_kv', incident_id: 'INC-1', detail: { kv_cache_usage_perc: 0.82, threshold: 0.8 },
    trigger_sample: { ts: iso(-25), score: 62, status: 'degraded', health_ok: true, health_latency_ms: 218, kv_cache_usage_perc: 0.82, num_requests_waiting: 3, num_requests_running: 2, ttft_avg_s: 0.18, avg_generation_throughput_toks_per_s: 120.5, during_stress: false, time_slot: '工作时段' } },
];
const MONITOR_EVENT_ARCHIVED = {
  id: 'E9', title: '历史事件（已归档）', severity: 'info', status: 'closed', kind: 'recover',
  target_id: 'T1', target_name: '目标-01', started_at: iso(-7200), ended_at: iso(-7000),
  duration_sec: 200, during_stress: false, time_slot: '工作时段', incident_id: '',
};

function apiFixture(method, pathname, url, body) {
  const p = pathname;
  if (MISSING_BACKEND && (
    /^\/api\/incidents(\/|$)/.test(p)
    || p === '/api/audit'
    || /^\/api\/targets\/[^/]+\/(changes|baseline)$/.test(p)
  )) {
    return { __status: 404, error: { code: 'NOT_FOUND', message: '接口尚未实现' } };
  }
  if (method === 'POST' && p === '/api/calendar/day') return { ok: true };
  if (method === 'GET' && p === '/api/calendar') {
    const year = Number(url.searchParams.get('year'));
    const month = Number(url.searchParams.get('month'));
    if (year && month) {
      const days = [];
      for (let day = 1; day <= 3; day += 1) {
        const d = new Date(year, month - 1, day);
        days.push({
          date: `${year}-${pad(month)}-${pad(day)}`, day, weekday: (d.getDay() + 6) % 7,
          is_weekend: d.getDay() === 0 || d.getDay() === 6, day_type: 'normal',
          time_slot: d.getDay() === 0 || d.getDay() === 6 ? '非工作时段' : '工作时段',
        });
      }
      return { year, month, work_start: '09:00', work_end: '18:00', workdays: [0, 1, 2, 3, 4], days };
    }
    const nowInfo = {
      now: iso(), time_slot: '工作时段', work_start: '09:00', work_end: '18:00',
      workdays: [0, 1, 2, 3, 4], holidays: [], special_workdays: [],
      next_switch_at: iso(60), next_switch_label: '非工作时段', next_switch_in_sec: 3600,
    };
    const upcoming = [0, 1, 2].map((offset) => ({
      date: iso(offset * 1440).slice(0, 10), weekday: offset, time_slot: offset ? '非工作时段' : '工作时段',
    }));
    return { now: nowInfo, upcoming };
  }
  if (p === '/api/system/time') {
    return { now: iso(), time_slot: '工作时段', next_switch_in_sec: 3600, next_switch_label: '非工作时段' };
  }
  if (p === '/api/health') return { app: 'mhsystem', version: '0.1.0', instance_id: 'smoke', host: '127.0.0.1', port: 8765, mode: 'prod' };
  if (p === '/api/mode') {
    const base = {
      mode: 'prod', mode_label: '生产模式', base_data_dir: '/tmp/data', data_dir: '/tmp/data',
      demo_data_dir: '/tmp/data/demo', demo_seeded: false,
    };
    if (method === 'POST') {
      const target = body && body.mode === 'demo' ? 'demo' : 'prod';
      return {
        ...base,
        mode: target,
        mode_label: target === 'demo' ? '演示模式' : '生产模式',
        data_dir: target === 'demo' ? '/tmp/data/demo' : '/tmp/data',
        demo_seeded: target === 'demo',
        switched: true,
      };
    }
    return base;
  }
  if (method === 'POST' && p === '/api/mode/demo/reset') {
    return {
      mode: 'demo', mode_label: '演示模式', base_data_dir: '/tmp/data', data_dir: '/tmp/data/demo',
      demo_data_dir: '/tmp/data/demo', demo_seeded: true, reset: true,
    };
  }
  if (p === '/api/running') {
    return { stress: { stress: [] }, plans: { running: [] }, monitor: { running_targets: [] }, periodic: { running: [] } };
  }
  if (p === '/api/system/info') {
    return {
      version: '0.1.0', host: '127.0.0.1', port: 8765, data_dir: '/tmp/data', schema_version: 3,
      mode: 'prod', base_data_dir: '/tmp/data', demo_seeded: false,
      data_usage_bytes: 1024, uptime_sec: 120, monitor_running: [], plans_count: 0, running_plans: 0,
      instance_id: 'smoke', disk_usage: { db_bytes: 512, images_bytes: 0, reports_bytes: 0, backups_bytes: 0 },
    };
  }
  if (p === '/api/system/backups') return { items: [] };
  if (p === '/api/templates') {
    return {
      items: [
        {
          id: 'builtin-quick-check',
          name: '快速体检',
          description: '低并发短时压测，快速确认连通性、首 Token 延迟与输出吞吐。',
          kind: 'single',
          builtin: true,
          config: { concurrency: 1, input_tokens: 256, max_tokens: 32, cache_scenario: 'cold', duration_sec: 10, stream: true, warmup_count: 0, qps_limit: 0 },
        },
        {
          id: 'custom-stress-a',
          name: '夜间容量基线',
          description: '演示自定义压测策略',
          kind: 'group',
          builtin: false,
          config: {
            matrix: { concurrency: [1, 4, 8], input_tokens: [512], max_tokens: [64], hit_rates: [0], duration_sec: 30 },
            cooldown_sec: 2,
            fail_strategy: 'continue',
          },
        },
      ],
    };
  }
  if (p === '/api/settings') {
    return {
      default_dial_max_tokens: 32, dial_interval_min_sec: 5, default_dial_concurrency: 1, max_dial_concurrency: 50,
      default_ignore_eos: true, default_block_size: 16, default_warmup_requests: 1, monitoring_interval_sec: 15,
      raw_retention_days: 7, rollup_retention_days: 90, min_dial_sample: 30, max_inmemory_samples: 200000,
      max_image_size_mb: 10, max_images_per_request: 4, max_stress_concurrency: 200, max_stress_requests: 100000,
      stress_min_sample: 30, stress_group_max_children: 50, stress_min_group_requests: 100, stress_min_group_sec: 30,
      stress_default_duration_sec: 30, compare_diff_pct: 5, compare_success_pp: 0.5, compare_hit_pp: 1,
      monitor_inference_probe_sec: 30, monitor_learning_samples: 10,
      monitor_auto_start: false, monitor_active_start: '00:00', monitor_active_end: '23:59',
      dial_retention_days: 180, report_retention_days: 90, work_start: '09:00', work_end: '18:00',
      workdays: [0, 1, 2, 3, 4],
      default_slo: {
        success_rate_min: 95, ttft_p95_ms: 3000, tpot_p95_ms: 120, e2e_p95_ms: 15000,
        kv_cache_usage_max: 0.9, queue_max: 10, consecutive_fail_threshold: 3,
      },
    };
  }
  if (p === '/api/reports') return { items: [{ name: 'stress-demo.html', format: 'html', size_bytes: 1024, modified_at: iso() }], total: 1 };
  if (p === '/api/reports/operations') {
    return {
      days: 30, since: iso(-43200), generated_at: iso(),
      scope: { target_id: '', all_targets: true },
      sla: {
        availability_pct: 98.5, available_samples: 197, unavailable_samples: 3,
        counted_samples: 200, excluded_stress_samples: 2, excluded_learning_samples: 1,
        sample_sufficient: true, min_samples: 30,
        note: '口径：status ∈ {healthy, degraded} 计为可用；样本不足不给出百分比。',
      },
      incidents: {
        total: 3, open: 1, resolved: 2, mttr_hours: 2.4, mttr_sample_count: 2,
        by_severity: { warning: 3 }, by_target: { '目标-01': 3 },
        note: '口径：已解决异常的恢复耗时中位数。',
      },
      capacity: {
        kv_usage_pct: 65, kv_headroom_pct: 35, queue_waiting: 2,
        load_state: 'active', idle_only: false, by_target: [],
        note: '口径：余量 = 100 − KV Cache 占用率。',
      },
      trend: [], data_quality: { sample_count: 200, counted_sample_count: 200, note: '样本不足按 null 处理。' },
    };
  }
  if (p === '/api/reports/model-versions') {
    return {
      days: 30, target_id: null, generated_at: iso(), truncated: false, notes: [],
      summary: { targets: 2, changed_targets: 1 },
      items: [{
        target_id: 'T1', target_name: '目标-01', changed: true, last_at: iso(-10),
        versions: [
          { model_name: 'qwen2.5-vl-7b', rounds: 4, requests: 120, success_rate: 100, ttft_p95_ms: 110, tpot_p95_ms: 9, e2e_p95_ms: 850, per_gpu_gen_tps: 80, actual_hit_rate: 65, last_at: iso(-10) },
          { model_name: 'qwen2-vl-2b-awq', rounds: 3, requests: 90, success_rate: 96.7, ttft_p95_ms: 120, tpot_p95_ms: 10, e2e_p95_ms: 900, per_gpu_gen_tps: 72, actual_hit_rate: 60, last_at: iso(-3600) },
        ],
        comparison: {
          latest_model: 'qwen2.5-vl-7b', previous_model: 'qwen2-vl-2b-awq',
          success_rate_delta_pp: 3.3, ttft_p95_ms_delta: -10, tpot_p95_ms_delta: -1,
          e2e_p95_ms_delta: -50, per_gpu_gen_tps_delta_pct: 11.1, actual_hit_rate_delta_pp: 5,
        },
      }],
    };
  }
  if (p === '/api/notify/channels') return { items: [] };
  if (p === '/api/notify/deliveries') return { items: [] };
  if (p === '/api/notify/test') return { ok: true };
  if (p === '/api/notify/escalation') {
    const base = { enabled: false, after_minutes: 15, repeat_max: 2, severities: ['critical'], second_after_minutes: 30, second_channel_ids: [] };
    return method === 'PUT' ? { ...base, enabled: true } : base;
  }
  if (p === '/api/targets') return { items: [TARGET] };
  // 目标详情接口返回完整目标：抽屉标题依赖 name/model/base_url，缺字段会让详情退化成占位标题
  if (p === '/api/targets/' + TARGET.id) return TARGET;
  if (p === '/api/plans') return { items: [] };
  if (p === '/api/strategies') {
    return {
      items: [
        {
          id: 'st-demo',
          name: '演示拨测策略',
          description: '演示用拨测参数策略',
          params: {
            stream: true,
            cache_scenario: 'cold',
            input_tokens: 512,
            block_size: 16,
            warmup_count: 0,
            max_tokens: 32,
            temperature: 0,
            concurrency: 1,
            ignore_eos: true,
          },
          created_at: iso(-3600),
          updated_at: iso(-1800),
        },
      ],
    };
  }
  if (p === '/api/dials/trend') return { items: [{ target_name: '目标-01', created_at: iso(-60), ttft_p95_ms: 120 }] };
  if (p === '/api/dials') {
    const kw = String(url.searchParams.get('keyword') || '').trim().toLowerCase();
    const dial = {
      id: 'D1', target_id: 'T1', target_name: '目标-01', model_name: 'qwen2-vl-2b-awq', status: 'success', stream: true,
      ttft_p95_ms: 120, tpot_p95_ms: 10, e2e_p95_ms: 900, concurrency: 1, cache_scenario: 'cold',
      created_at: `${today}T09:00:00`, total_count: 32, success_count: 32, success_rate: 100,
    };
    // 与真实后端一致：keyword 只匹配目标名/模型名
    const hit = !kw || `${dial.target_name} ${dial.model_name}`.toLowerCase().includes(kw);
    return { items: hit ? [dial] : [] };
  }
  // 拨测详情：历史与趋势页深链（?open=D1）会直接请求该接口
  const dialDetail = /^\/api\/dials\/([^/]+)$/.exec(p);
  if (dialDetail) {
    return {
      id: dialDetail[1], target_id: 'T1', target_name: '目标-01', model_name: 'qwen2-vl-2b-awq',
      status: 'success', stream: true, time_slot: '工作时段', cache_scenario: 'cold',
      concurrency: 1, warmup_count: 1, gpu_count: 1, gpu_count_confirmed: true,
      created_at: `${today}T09:00:00`, duration_ms: 1400, input_tokens_target: 512, max_tokens: 32,
      total_count: 32, success_count: 32, success_rate: 100, qps: 22.8,
      ttft_p50_ms: 110, ttft_p95_ms: 120, ttft_p99_ms: 130,
      tpot_p50_ms: 9, tpot_p95_ms: 10, tpot_p99_ms: 11,
      e2e_p50_ms: 850, e2e_p95_ms: 900, e2e_p99_ms: 950,
      theoretical_hit_rate: 45.6, actual_hit_rate: 44.1, deviation_pp: 1.5,
      actual_hit_rate_source: 'response_usage', token_source: 'usage', block_size: 16,
      requests: [], diagnostics: [], server_metrics_before: null, server_metrics_after: null,
    };
  }
  if (p === '/api/stress/tasks') {
    const kw = String(url.searchParams.get('keyword') || '').trim().toLowerCase();
    const task = { id: 'S1', name: '压测-01', target_name: '目标-01', status: 'finished', best_concurrency: 4, started_at: iso(-120), finished_at: iso(-90) };
    // 与真实后端一致：keyword 匹配名称/目标/模型
    const hit = !kw || `${task.name} ${task.target_name} qwen2-vl-2b-awq`.toLowerCase().includes(kw);
    return { items: hit ? [task] : [] };
  }
  // 同配置对比：S1 精确匹配 S2，其余返回无候选，供断言「一键对比」与原因提示
  const similarPeer = /^\/api\/stress\/tasks\/([^/]+)\/similar$/.exec(p);
  if (similarPeer) {
    const id = similarPeer[1];
    if (id === 'S1') {
      return {
        task_id: 'S1',
        peer: { id: 'S2', name: '压测-02', status: 'success', target_name: '目标-01', model_name: 'qwen2-vl-2b-awq', created_at: iso(-60), finished_at: iso(-30) },
        config_diffs: [],
        exact: true,
      };
    }
    return { task_id: id, peer: null, config_diffs: [], exact: false, reason: '没有其他同目标、同类型的已完成任务可直接对比' };
  }
  // 压测详情：报告与对比页深链（?open=S1）会直接请求该接口
  const taskDetail = /^\/api\/stress\/tasks\/([^/]+)$/.exec(p);
  if (taskDetail) {
    return {
      id: taskDetail[1], name: '压测-01', kind: 'single', target_id: 'T1', target_name: '目标-01',
      model_name: 'qwen2-vl-2b-awq', status: 'finished', concurrency: 4, gpu_count: 1,
      created_at: iso(-120), finished_at: iso(-90), duration_sec: 30,
      sample_count: 120, sample_sufficient: true, time_slot: '工作时段',
      summary: {
        success_rate: 100, success_count: 120, total_count: 120, qps: 3.2,
        ttft_p50_ms: 80, ttft_p95_ms: 120, ttft_p99_ms: 140,
        tpot_p50_ms: 8, tpot_p95_ms: 9, tpot_p99_ms: 10, e2e_p95_ms: 900,
        generation_tps: 350, per_gpu_gen_tps: 350,
        theoretical_hit_rate: 45.6, actual_hit_rate: 44.1, actual_hit_rate_source: 'response_usage',
      },
      diagnostics: [], report_html_path: '', requests: [],
    };
  }
  // 压测对比：报告与对比页深链（?compare=S1,S2）会直接请求该接口
  if (p === '/api/stress/compare') {
    const ids = String(url.searchParams.get('ids') || '').split(',').filter((x) => x.length);
    return {
      generated_at: iso(),
      tasks: ids.map((id) => ({ id, name: '任务-' + id, target_name: '目标-01', kind: 'single', status: 'success', gpu_count: 1 })),
      metrics: [
        { key: 'success_rate', label: '成功率', values: ids.map(() => 100) },
        { key: 'qps', label: 'QPS', values: ids.map(() => 3.2) },
      ],
      server_metrics: [],
      config_diffs: [],
      verdict: {
        comparable: true,
        headline: '关键差异与配置不同有关，建议先对齐配置再复测。',
        notes: [
          { level: 'warn', text: '配置差异 1 项：并发。' },
          { level: 'warn', text: '1 项关键指标差异可由配置差异解释，先对齐配置再比较时段与环境。' },
        ],
        highlights: [{
          key: 'ttft_p95_ms', label: 'TTFT P95', unit: 'ms', direction: 'lower',
          values: ids.map((_, i) => 120 + i * 60), best_index: 0, worst_index: 1, diff_pct: 33.3,
          text: '#1 最优（120 ms），#2 最差（180 ms），相差 33.3%',
          attributable: ['concurrency'], level: 'warn', note: '可能由配置差异解释：并发',
        }],
        thresholds: { diff_pct: 5.0, success_pp: 0.5, hit_pp: 1.0 },
      },
    };
  }
  if (p === '/api/stress/compare.csv') {
    const ids = String(url.searchParams.get('ids') || '').split(',').filter((x) => x.length);
    const columns = ['指标'].concat(ids.map((id, idx) => `#${idx + 1} 任务-${id}（${id}）`));
    const rows = [
      '\ufeff' + columns.join(','),
      ['成功率(%)'].concat(ids.map(() => 100)).join(','),
      ['QPS'].concat(ids.map(() => 3.2)).join(','),
    ];
    return { __csv: rows.join('\r\n') + '\r\n', __name: 'stress-compare-20261222-1600.csv' };
  }
  if (p === '/api/monitor/status') {
    return {
      configured_targets: ['T1'], running_targets: ['T1'], interval_sec: 15, inference_probe_sec: 30,
      learning_samples: 10, active_window: '00:00–23:59', auto_start: false,
    };
  }
  if (p === '/api/monitor/overview') {
    return {
      items: [{
        target_id: 'T1', target_name: '目标-01', status: 'degraded', status_label: '亚健康', score: 72,
        monitoring: true, latest_sample: { ts: iso(-2), during_stress: false },
        open_events: [{ id: 'E1', title: 'TTFT 偏高', severity: 'warning', detail: 'P95 高于阈值', started_at: iso(-40), ts: iso(-40) }],
      }],
    };
  }
  if (p === '/api/incidents') {
    const status = url.searchParams.get('status');
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || 20);
    // 总数给 45 条：让分页条可见，用来验证「页码写回地址栏 + 深链还原」
    const closed = status && status !== 'open';
    let items = closed ? [] : (offset === 0 ? [incidentView()] : []);
    // 异常列表页（每页 20 条）多给一条低级别异常，用于批量勾选验证
    if (!closed && offset === 0 && limit === 20) items = items.concat([{ ...INCIDENT_2, silenced_until: null }]);
    return { items, total: closed ? 0 : 45 };
  }
  // 监测事件时间线：支持类型/状态筛选与分页，供深链定位、筛选写回地址栏等断言使用
  if (p === '/api/monitor/events') {
    const kind = url.searchParams.get('kind');
    const status = url.searchParams.get('status');
    const severity = url.searchParams.get('severity');
    const limit = Number(url.searchParams.get('limit') || 100);
    const offset = Number(url.searchParams.get('offset') || 0);
    const items = MONITOR_EVENTS.filter((e) => (!kind || e.kind === kind)
      && (!status || e.status === status)
      && (!severity || e.severity === severity));
    return { items: items.slice(offset, offset + limit), total: items.length };
  }
  // CSV 导出：用 __csv 让静态服务返回真正的文本响应（其余接口仍是 JSON）
  if (p === '/api/monitor/events.csv') {
    const rows = [
      '\ufeff事件编号,目标,类型,级别,状态,标题,开始时间,结束时间,持续秒数,处置单',
      'E2,目标-01,threshold_kv,critical,进行中,KV Cache 占用超出阈值,2026-12-22 14:39:38,,1500,INC-1',
    ];
    return { __csv: rows.join('\r\n') + '\r\n', __name: 'monitor-events-20261222-1500.csv' };
  }
  if (p === '/api/dials.csv') {
    const rows = [
      '\ufeff记录编号,目标,模型,时间标签,状态,触发来源,并发,成功率(%),TTFT P95(ms)',
      'R1,目标-01,qwen2-mock,工作时段,success,manual,2,100,120',
    ];
    return { __csv: rows.join('\r\n') + '\r\n', __name: 'dial-records-20261222-1600.csv' };
  }
  if (p === '/api/stress/tasks.csv') {
    const rows = [
      '\ufeff任务编号,名称,类型,目标,模型,状态,并发',
      'TASK1,冒烟任务,单任务,目标-01,qwen2-mock,completed,2',
    ];
    return { __csv: rows.join('\r\n') + '\r\n', __name: 'stress-tasks-20261222-1600.csv' };
  }
  let m = /^\/api\/monitor\/events\/([^/]+)$/.exec(p);
  if (m) {
    const hit = MONITOR_EVENTS.find((e) => e.id === m[1]) || (m[1] === MONITOR_EVENT_ARCHIVED.id ? MONITOR_EVENT_ARCHIVED : null);
    return hit || { __status: 404, error: { code: 'NOT_FOUND', message: '监测事件不存在' } };
  }
  m = /^\/api\/incidents\/([^/]+)\/events$/.exec(p);
  if (m) {
    return {
      items: [
        { id: 'EV1', ts: iso(-45), kind: 'detected', title: '异常被发现', detail: 'TTFT P95 超过基线阈值', actor: 'monitor' },
        { id: 'EV2', ts: iso(-5), kind: 'notified', title: '已通知', detail: '托盘告警', actor: 'system' },
      ],
    };
  }
  m = /^\/api\/incidents\/([^/]+)\/(ack|status|silence)$/.exec(p);
  if (m) {
    if (m[2] === 'silence') {
      let until = '';
      try {
        // 静态服务已把请求体解析成对象；兼容字符串形态便于直接复用
        const data = typeof body === 'string' ? JSON.parse(body || '{}') : (body || {});
        until = String(data.until || '');
      } catch (e) { until = ''; }
      incidentSilencedUntil = until || null;
    }
    return { ok: true, id: m[1], action: m[2] };
  }
  m = /^\/api\/incidents\/([^/]+)$/.exec(p);
  if (m) return { incident: incidentView(), ...incidentView() };
  if (p === '/api/audit') {
    return { items: [{ id: 'A1', ts: iso(-10), created_at: iso(-10), action: 'settings.update', object_type: 'settings', object_id: '', actor: 'local' }] };
  }
  m = /^\/api\/targets\/([^/]+)\/changes$/.exec(p);
  if (m) {
    return { items: [{ id: 'C1', ts: iso(-90), field: 'gpu_count', old_value: 1, new_value: 2, source: 'ops' }] };
  }
  m = /^\/api\/targets\/([^/]+)\/baseline$/.exec(p);
  if (m) {
    return {
      days: 7, sample_count: 240, sufficient: true,
      metrics: { ttft_p95_ms: { baseline: 100, current: 180, delta: 80, unit: 'ms', note: '基线窗口 7 天' } },
    };
  }
  if (method === 'POST') return { ok: true };
  return { items: [] };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        let body = null;
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'); } catch (e) { body = null; }
        let payload;
        try {
          payload = apiFixture(req.method, url.pathname, url, body);
        } catch (e) {
          payload = { error: { code: 'SMOKE_FIXTURE_ERROR', message: String(e && e.message) } };
        }
        const text = JSON.stringify(payload);
        const status = payload && payload.__status ? payload.__status : 200;
        if (payload && payload.__csv !== undefined) {
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${payload.__name || 'export.csv'}"`,
            'Cache-Control': 'no-store',
          });
          res.end(payload.__csv);
          return;
        }
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(text);
      });
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    let body = fs.readFileSync(file);
    const ext = path.extname(file).toLowerCase();
    if (ext === '.html') {
      body = Buffer.from(body.toString('utf8').replace('__LOCAL_TOKEN__', 'smoke-local-token'), 'utf8');
    }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  });

  // 极简 WebSocket 握手：让使用 /api/ws 的页面不产生连接错误
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '', '',
    ].join('\r\n'));
    socket.on('error', () => {});
    socket.on('data', () => {});
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

function findBrowser() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    const prefixes = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA,
    ].filter(Boolean);
    prefixes.forEach((p) => {
      candidates.push(path.join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
      candidates.push(path.join(p, 'Chromium', 'Application', 'chrome.exe'));
    });
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    candidates.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/snap/bin/chromium');
  }
  return candidates.find((c) => c && fs.existsSync(c)) || null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8')); } catch (e) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
        else resolve(msg.result);
        return;
      }
      if (msg.method) {
        const list = this.handlers.get(msg.method) || [];
        list.forEach((h) => h(msg.params || {}));
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP 超时：${method}`));
        }
      }, 30000);
    });
  }

  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(handler);
  }
}

async function connectCDP(port) {
  const tryNew = async (method) => {
    const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  let target;
  try {
    target = await tryNew('PUT');
  } catch (e) {
    target = await tryNew('GET');
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('无法连接 CDP WebSocket')), { once: true });
  });
  return new CDP(ws);
}

const ROUTES = [
  { key: 'dashboard', title: '工作台', h1: '工作台' },
  { key: 'targets', title: '模型目标' },
  { key: 'history', title: '拨测总览' },
  { key: 'dial-strategies', title: '拨测策略', h1: '拨测策略' },
  { key: 'dial-test', title: '拨测测试', h1: '拨测测试' },
  { key: 'dial-plans', title: '拨测计划', h1: '拨测计划' },
  { key: 'dial-records', title: '拨测记录', h1: '拨测记录' },
  { key: 'dial-alerts', title: '拨测告警', h1: '拨测告警' },
  { key: 'dial-analysis', title: '数据分析', h1: '数据分析' },
  { key: 'dial-operations', title: '运营报告', h1: '运营报告' },
  { key: 'dial-settings', title: '拨测设置', h1: '拨测设置' },
  { key: 'reports', title: '压测总览' },
  { key: 'stress-strategies', title: '压测策略', h1: '压测策略' },
  { key: 'stress-run', title: '执行压测', h1: '执行压测' },
  { key: 'stress-records', title: '压测记录', h1: '压测记录' },
  { key: 'stress-analysis', title: '数据分析', h1: '数据分析' },
  { key: 'stress-operations', title: '运营报告', h1: '运营报告' },
  { key: 'stress-settings', title: '压测设置', h1: '压测设置' },
  { key: 'monitor', title: '监测总览' },
  { key: 'monitor-alerts', title: '监测告警', h1: '监测告警' },
  { key: 'monitor-analysis', title: '数据分析', h1: '数据分析' },
  { key: 'monitor-operations', title: '运营报告', h1: '运营报告' },
  { key: 'monitor-settings', title: '监测设置', h1: '监测设置' },
  { key: 'incidents', title: '告警中心', h1: '告警中心' },
  { key: 'chat', title: '模型体验' },
  { key: 'calendar', title: '时间日历', h1: '时间日历' },
  { key: 'settings', title: '系统设置', h1: '系统设置' },
];

async function browserChecks() {
  const browserPath = findBrowser();
  if (!browserPath) {
    const msg = '未找到 Chrome/Edge（可用 CHROME_PATH 指定）';
    if (REQUIRE_BROWSER) fail('浏览器渲染检查', msg);
    else skip('浏览器渲染检查', msg);
    return;
  }

  const { server, base } = await startServer();
  const port = await freePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-smoke-'));
  const chromeArgs = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--mute-audio',
    '--disable-dev-shm-usage',
    '--remote-allow-origins=*',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  if (process.platform !== 'win32') chromeArgs.unshift('--no-sandbox');

  const child = spawn(browserPath, chromeArgs, { stdio: 'ignore' });
  let cdp = null;
  const cleanup = async () => {
    try { if (cdp && cdp.ws) cdp.ws.close(); } catch (e) { /* ignore */ }
    try { child.kill(); } catch (e) { /* ignore */ }
    try { server.close(); } catch (e) { /* ignore */ }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };

  try {
    // 等待 DevTools 就绪
    let ready = false;
    for (let i = 0; i < 100; i += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (res.ok) { ready = true; break; }
      } catch (e) { /* 等待 */ }
      await sleep(150);
    }
    if (!ready) throw new Error('浏览器 DevTools 未就绪');

    cdp = await connectCDP(port);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');

    let consoleErrors = [];
    let requests = [];
    let postUrls = [];
    let postBodies = [];
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'assert') {
        const text = (p.args || []).map((a) => (a.value !== undefined ? String(a.value) : (a.description || a.type))).join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {};
      consoleErrors.push(`未捕获异常：${(d.exception && d.exception.description) || d.text || 'unknown'}`);
    });
    cdp.on('Log.entryAdded', (p) => {
      const e = p.entry || {};
      if (e.level === 'error') consoleErrors.push(`${e.text || ''}${e.url ? ` (${e.url})` : ''}`);
    });
    cdp.on('Network.requestWillBeSent', (p) => {
      if (p.request && p.request.url) {
        requests.push(p.request.url);
        if (p.request.method === 'POST') {
          postUrls.push(p.request.url);
          postBodies.push({ url: p.request.url, data: p.request.postData || '' });
        }
      }
    });

    const evaluate = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) {
        throw new Error(`页面脚本异常：${(r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text}`);
      }
      return r.result.value;
    };

    const waitFor = async (expression, timeout = 12000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try {
          if (await evaluate(expression)) return true;
        } catch (e) { /* 页面尚未就绪 */ }
        await sleep(150);
      }
      return false;
    };

    const snapshot = `(() => {
      const h1s = [...document.querySelectorAll('h1')];
      const main = document.getElementById('main-content');
      const issues = [];
      const ids = {};
      document.querySelectorAll('[id]').forEach((el) => { ids[el.id] = (ids[el.id] || 0) + 1; });
      Object.keys(ids).forEach((id) => { if (ids[id] > 1) issues.push('重复 id: ' + id); });
      const named = (el) => {
        const aria = el.getAttribute('aria-label');
        if (aria && aria.trim()) return true;
        const by = el.getAttribute('aria-labelledby');
        if (by && document.getElementById(by)) return true;
        if (el.id) {
          try { if (document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) return true; } catch (e) { /* ignore */ }
        }
        if (el.closest('label')) return true;
        if (el.getAttribute('title')) return true;
        // 与 axe-core 的 label 规则一致：placeholder 可作为可访问名称的回退
        if (el.getAttribute('placeholder') && el.getAttribute('placeholder').trim()) return true;
        return (el.textContent || '').trim().length > 0;
      };
      document.querySelectorAll('input, select, textarea').forEach((el) => {
        if (el.type === 'hidden') return;
        if (!named(el)) issues.push('表单控件缺少可访问名称: ' + String(el.outerHTML).slice(0, 70));
      });
      document.querySelectorAll('button').forEach((el) => {
        if (!named(el)) issues.push('按钮缺少可访问名称: ' + String(el.outerHTML).slice(0, 70));
      });
      document.querySelectorAll('a[href]').forEach((el) => {
        if (!(el.textContent || '').trim() && !el.getAttribute('aria-label')) issues.push('空链接: ' + String(el.outerHTML).slice(0, 70));
      });
      document.querySelectorAll('img').forEach((el) => {
        if (!el.hasAttribute('alt')) issues.push('图片缺少 alt');
      });
      if (!document.documentElement.getAttribute('lang')) issues.push('html 缺少 lang');
      return {
        h1Count: h1s.length,
        h1Text: h1s.map((h) => h.textContent.trim()).join(' | '),
        alertDanger: document.querySelectorAll('.alert-danger').length,
        skeletons: document.querySelectorAll('.skeleton').length,
        mainChildren: main ? main.children.length : 0,
        title: document.title,
        a11y: issues,
      };
    })()`;

    const settleExpr = (route) => `(document.title.startsWith(${JSON.stringify(route.title)})
      && document.querySelectorAll('h1').length === 1
      && document.querySelectorAll('.skeleton').length === 0)`;

    // 首次完整加载
    consoleErrors = [];
    requests = [];
    await cdp.send('Page.navigate', { url: `${base}/#/dashboard` });
    const firstReady = await waitFor(settleExpr(ROUTES[0]));
    record('首次加载总览页', firstReady);
    await sleep(600);

    for (const route of ROUTES) {
      consoleErrors = [];
      requests = [];
      if (route.key !== 'dashboard') {
        await evaluate(`window.location.hash = '#/${route.key}'`);
      }
      const ok = await waitFor(settleExpr(route));
      await sleep(500);
      const info = await evaluate(snapshot);
      const problems = [];
      if (!ok) problems.push('页面未在超时内就绪');
      if (info.h1Count !== 1) problems.push(`h1 数量为 ${info.h1Count}`);
      if (!info.h1Text) problems.push('h1 文本为空');
      if (route.h1 && !info.h1Text.includes(route.h1)) problems.push(`h1 未包含「${route.h1}」（实际：${info.h1Text}）`);
      if (info.alertDanger > 0) problems.push(`存在 ${info.alertDanger} 个 .alert-danger`);
      if (info.a11y && info.a11y.length) problems.push(`可访问性问题：${info.a11y.slice(0, 3).join(' ; ')}`);
      if (consoleErrors.length) {
        const errs = MISSING_BACKEND
          ? consoleErrors.filter((e) => !/Failed to load resource/.test(e))
          : consoleErrors;
        if (errs.length) problems.push(`控制台错误：${errs.slice(0, 3).join(' ; ')}`);
      }
      const external = requests.filter((u) => !u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('about:'));
      if (external.length) problems.push(`外部请求：${external.slice(0, 3).join(' , ')}`);
      record(`路由渲染 #/${route.key}`, problems.length === 0, problems.length ? problems.join(' | ') : (VERBOSE ? `h1=「${info.h1Text}」 请求 ${requests.length} 个` : ''));
    }

    // 策略库中心化：压测/拨测策略库置顶、可直接新增；配置全部在编辑弹窗，执行与策略分页签
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/stress-strategies'`);
    await waitFor(settleExpr({ title: '压测策略' }));
    await sleep(500);
    const stressLibLayout = await evaluate(`(() => {
      const txt = document.body.innerText || '';
      const cards = document.querySelectorAll('.strategy-card').length;
      const runCard = !!document.querySelector('.stress-run-card');
      const resultCard = !!document.querySelector('.dial-result');
      const oldLayout = !!document.querySelector('.dial-layout');
      const noInlineConfig = !txt.includes('输入长度档位') && !txt.includes('任务名称（可选）');
      const addBtn = [...document.querySelectorAll('button')].some((b) => (b.innerText || '').trim() === '新增压测策略');
      return { ok: txt.includes('压测策略库') && cards >= 2 && !runCard && !resultCard && noInlineConfig && !oldLayout && addBtn,
        cards, runCard, resultCard, noInlineConfig, oldLayout, addBtn };
    })()`);
    record('压测策略页以策略库为中心且不直接配置参数', stressLibLayout.ok, JSON.stringify(stressLibLayout));
    const stressModal = await evaluate(`(async () => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '新增压测策略');
      if (!btn) return 'no-button';
      btn.click();
      await new Promise((r) => setTimeout(r, 500));
      const title = (document.querySelector('.modal-title') || {}).textContent || '';
      const modal = document.querySelector('.n-modal');
      const text = modal ? (modal.innerText || '') : '';
      const inputs = modal ? modal.querySelectorAll('input').length : 0;
      const cancel = modal ? [...modal.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '取消') : null;
      const ok = title.trim() === '新增压测策略' && !!modal && inputs >= 15 && !!cancel
        && text.includes('策略名称') && text.includes('并发') && text.includes('斜坡升温')
        && text.includes('熔断') && text.includes('数据集') && text.includes('图片库');
      if (cancel) cancel.click();
      await new Promise((r) => setTimeout(r, 300));
      return ok ? 'ok' : ('bad|title=' + title + '|inputs=' + inputs);
    })()`);
    record('压测策略页可直接新增压测策略（弹窗含完整配置项）', stressModal === 'ok', stressModal);
    const stressEdit = await evaluate(`(async () => {
      const btn = document.querySelector('button[aria-label="编辑策略 夜间容量基线"]');
      if (!btn) return 'no-button';
      btn.click();
      await new Promise((r) => setTimeout(r, 500));
      const title = ((document.querySelector('.modal-title') || {}).textContent || '').trim();
      const modal = document.querySelector('.n-modal');
      const text = modal ? (modal.innerText || '') : '';
      const inputs = modal ? modal.querySelectorAll('input').length : 0;
      const cancel = modal ? [...modal.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '取消') : null;
      const ok = title === '编辑压测策略' && inputs >= 15
        && text.includes('斜坡升温') && text.includes('熔断') && text.includes('数据集') && text.includes('图片库');
      if (cancel) cancel.click();
      await new Promise((r) => setTimeout(r, 300));
      return ok ? 'ok' : ('bad|title=' + title + '|inputs=' + inputs);
    })()`);
    record('压测策略编辑弹窗包含与本页一致的完整配置项', stressEdit === 'ok', stressEdit);
    if (consoleErrors.length) record('压测策略库交互无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('压测策略库交互无控制台错误', true);

    // 执行压测页只保留目标/策略/执行与结果，不重复策略库
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/stress-run'`);
    await waitFor(settleExpr({ title: '执行压测' }));
    await sleep(500);
    const stressRunLayout = await evaluate(`(() => {
      const txt = document.body.innerText || '';
      const runCard = !!document.querySelector('.stress-run-card');
      const resultCard = !!document.querySelector('.dial-result');
      const lib = document.querySelectorAll('.strategy-card').length;
      const noInlineConfig = !txt.includes('输入长度档位') && !txt.includes('任务名称（可选）');
      const order = (() => {
        const run = document.querySelector('.stress-run-card');
        const res = document.querySelector('.dial-result');
        return !!(run && res && (run.compareDocumentPosition(res) & Node.DOCUMENT_POSITION_FOLLOWING));
      })();
      return { ok: runCard && resultCard && lib === 0 && noInlineConfig && order && txt.includes('执行压测'),
        runCard, resultCard, lib, noInlineConfig, order };
    })()`);
    record('执行压测页仅保留执行区与结果区', stressRunLayout.ok, JSON.stringify(stressRunLayout));
    const stressRunClean = await evaluate(`(() => {
      const txt = document.body.innerText || '';
      const headBtns = [...document.querySelectorAll('.page-head button')].map((b) => (b.innerText || '').trim()).filter(Boolean);
      const ok = headBtns.length === 0 && !txt.includes('启动摘要') && !txt.includes('前往执行压测') && !txt.includes('压测策略 →');
      return { ok, headBtns };
    })()`);
    record('执行压测页移除与子页签重复的导航与重复摘要', stressRunClean.ok, JSON.stringify(stressRunClean));
    if (consoleErrors.length) record('执行压测页无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('执行压测页无控制台错误', true);

    consoleErrors = [];
    await evaluate(`window.location.hash = '#/dial-strategies'`);
    await waitFor(settleExpr({ title: '拨测策略' }));
    await sleep(500);
    const dialLibLayout = await evaluate(`(() => {
      const txt = document.body.innerText || '';
      const runCard = !!document.querySelector('.dial-run-card');
      const resultCard = !!document.querySelector('.dial-result');
      const oldLayout = !!document.querySelector('.dial-layout');
      const table = !!document.querySelector('.strategies-table');
      const noInlineConfig = !txt.includes('缓存命中率场景') && !txt.includes('单轮并发');
      const addBtn = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '新增拨测策略');
      return { ok: txt.includes('拨测策略库') && !runCard && !resultCard && noInlineConfig && !oldLayout && table && !!addBtn,
        runCard, resultCard, noInlineConfig, oldLayout, table, addBtn: !!addBtn };
    })()`);
    record('拨测策略页以策略库为中心且不直接配置参数', dialLibLayout.ok, JSON.stringify(dialLibLayout));
    const dialStratClean = await evaluate(`(() => {
      const headBtns = [...document.querySelectorAll('.page-head button')].map((b) => (b.innerText || '').trim()).filter(Boolean);
      const selectedRow = document.querySelector('.strategies-table tr.selected');
      const selectedBtns = selectedRow ? [...selectedRow.querySelectorAll('button')].map((b) => (b.innerText || '').trim()) : [];
      const filterClear = [...document.querySelectorAll('.filter-bar button')].some((b) => (b.innerText || '').trim() === '清空');
      const ok = headBtns.length === 0 && !selectedBtns.includes('已选用') && !filterClear;
      return { ok, headBtns, selectedBtns, filterClear };
    })()`);
    record('拨测策略页移除重复导航、已选用按钮与清空按钮', dialStratClean.ok, JSON.stringify(dialStratClean));
    const dialModal = await evaluate(`(async () => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '新增拨测策略');
      if (!btn) return 'no-button';
      btn.click();
      await new Promise((r) => setTimeout(r, 500));
      const title = ((document.querySelector('.modal-title') || {}).textContent || '').trim();
      const modal = document.querySelector('.n-modal');
      const text = modal ? (modal.innerText || '') : '';
      const inputs = modal ? modal.querySelectorAll('input').length : 0;
      const cancel = modal ? [...modal.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '取消') : null;
      const ok = title === '新增拨测策略' && inputs >= 8 && !!cancel && text.includes('输入长度')
        && text.includes('缓存命中率场景') && text.includes('附带图片') && text.includes('单轮并发');
      if (cancel) cancel.click();
      await new Promise((r) => setTimeout(r, 300));
      return ok ? 'ok' : ('bad|title=' + title + '|inputs=' + inputs);
    })()`);
    record('拨测策略页可直接新增拨测策略（弹窗含完整配置项）', dialModal === 'ok', dialModal);
    const dialEdit = await evaluate(`(async () => {
      const btn = document.querySelector('button[aria-label="编辑策略 演示拨测策略"]');
      if (!btn) return 'no-button';
      btn.click();
      await new Promise((r) => setTimeout(r, 500));
      const title = ((document.querySelector('.modal-title') || {}).textContent || '').trim();
      const modal = document.querySelector('.n-modal');
      const text = modal ? (modal.innerText || '') : '';
      const cancel = modal ? [...modal.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '取消') : null;
      const ok = title === '编辑拨测策略' && text.includes('缓存命中率场景') && text.includes('附带图片');
      if (cancel) cancel.click();
      await new Promise((r) => setTimeout(r, 300));
      return ok ? 'ok' : ('bad|title=' + title);
    })()`);
    record('拨测策略编辑弹窗包含与本页一致的完整配置项', dialEdit === 'ok', dialEdit);
    if (consoleErrors.length) record('拨测策略库交互无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('拨测策略库交互无控制台错误', true);

    // 拨测测试页只保留目标/策略/执行与结果
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/dial-test'`);
    await waitFor(settleExpr({ title: '拨测测试' }));
    await sleep(500);
    const dialTestLayout = await evaluate(`(() => {
      const txt = document.body.innerText || '';
      const runCard = !!document.querySelector('.dial-run-card');
      const resultCard = !!document.querySelector('.dial-result');
      const table = !!document.querySelector('.strategies-table');
      const noInlineConfig = !txt.includes('缓存命中率场景') && !txt.includes('单轮并发');
      const order = (() => {
        const run = document.querySelector('.dial-run-card');
        const res = document.querySelector('.dial-result');
        return !!(run && res && (run.compareDocumentPosition(res) & Node.DOCUMENT_POSITION_FOLLOWING));
      })();
      return { ok: runCard && resultCard && !table && noInlineConfig && order && txt.includes('拨测测试'),
        runCard, resultCard, table, noInlineConfig, order };
    })()`);
    record('拨测测试页仅保留执行区与结果区', dialTestLayout.ok, JSON.stringify(dialTestLayout));
    const dialTestClean = await evaluate(`(() => {
      const txt = document.body.innerText || '';
      const headBtns = [...document.querySelectorAll('.page-head button')].map((b) => (b.innerText || '').trim()).filter(Boolean);
      const ok = headBtns.length === 0 && !txt.includes('执行摘要') && !txt.includes('当前选用摘要') && !txt.includes('前往拨测计划');
      return { ok, headBtns };
    })()`);
    record('拨测测试页移除与子页签重复的导航与重复摘要', dialTestClean.ok, JSON.stringify(dialTestClean));
    if (consoleErrors.length) record('拨测测试页无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('拨测测试页无控制台错误', true);

    // 深链/刷新直达非总览页时，不应先挂载总览并拉取整套大列表
    consoleErrors = [];
    requests = [];
    await cdp.send('Page.navigate', { url: `${base}/#/targets` });
    const directReady = await waitFor(settleExpr({ title: '模型目标' }), 12000);
    await sleep(700);
    const targetCalls = requests.filter((u) => u.endsWith('/api/targets')).length;
    const dialListCalls = requests.filter((u) => /\/api\/dials\?limit=200/.test(u)).length;
    record('深链直达目标页不预加载总览数据', directReady && targetCalls === 1 && dialListCalls === 0,
      `目标请求=${targetCalls}，总览大列表请求=${dialListCalls}`);
    if (consoleErrors.length) record('深链直达无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('深链直达无控制台错误', true);

    // 异常详情抽屉：焦点锁定 + 页签 + Esc 关闭
    if (MISSING_BACKEND) {
      skip('抽屉与 P0 交互校验', '--backend-missing（异常/审计接口返回 404，仅校验路由降级）');
    } else {
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/incidents'`);
    await waitFor(`!document.querySelector('.drawer')`, 6000);
    await sleep(200);
    // 抽屉选中项写回地址栏：刷新/收藏能回到同一条异常；关闭后要移掉编号
    const clickedRow = await evaluate(`(async () => {
      const row = document.querySelector('tr.table-click');
      if (!row) return 'no-row';
      row.click();
      await new Promise((r) => setTimeout(r, 600));
      return window.location.hash;
    })()`);
    record('点击异常行后地址栏写入编号', typeof clickedRow === 'string' && clickedRow.includes('id=INC-1'), `hash=${clickedRow}`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    const hashCleared = await waitFor(`!document.querySelector('.drawer') && !window.location.hash.includes('id=')`, 6000);
    record('关闭抽屉后地址栏移除编号', hashCleared, `hash=${await evaluate('window.location.hash')}`);
    // 页码深链：请求必须带 offset，页面标签要显示第 2 页
    requests = [];
    await evaluate(`window.location.hash = '#/incidents?offset=20'`);
    const pageRestored = await waitFor(`document.body.innerText.includes('第 2 页')`, 8000);
    record('深链页码还原到第 2 页', pageRestored);
    const offsetSent = requests.some((u) => u.includes('/api/incidents?') && u.includes('offset=20'));
    record('第 2 页请求带 offset=20', offsetSent, `请求=${requests.filter((u) => u.includes('/api/incidents?')).join(' | ') || '无'}`);
    await evaluate(`window.location.hash = '#/incidents'`);
    await waitFor(`!document.querySelector('.drawer')`, 6000);
    await sleep(200);
    await evaluate(`window.location.hash = '#/incidents?id=INC-1'`);
    const drawerOpen = await waitFor(`!!document.querySelector('.drawer') && !!document.querySelector('.drawer [role="tablist"]')`, 12000);
    await sleep(400);
    const focusLocked = drawerOpen ? await evaluate(`(() => { const d = document.querySelector('.drawer'); return !!d && d.contains(document.activeElement); })()`) : false;
    record('异常详情抽屉渲染', drawerOpen, drawerOpen ? '' : '未找到 .drawer 或页签');
    record('抽屉焦点锁定在面板内', focusLocked);
    const tabCount = drawerOpen ? await evaluate(`document.querySelectorAll('.drawer [role="tab"]').length`) : 0;
    record('抽屉包含处置/证据/基线/时间线页签', tabCount >= 4, `页签数 ${tabCount}`);
    if (drawerOpen) {
      await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
      const closed = await waitFor(`!document.querySelector('.drawer')`, 6000);
      record('Esc 关闭抽屉', closed);
    }
    if (consoleErrors.length) record('抽屉交互无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('抽屉交互无控制台错误', true);

    // 拨测记录深链：筛选、页码与正在查看的记录都写回地址栏
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/dial-records'`);
    await waitFor(settleExpr({ title: '拨测记录' }), 12000);
    await sleep(400);
    const histClicked = await evaluate(`(async () => {
      const row = document.querySelector('tr.table-click');
      if (!row) return 'no-row';
      row.click();
      await new Promise((r) => setTimeout(r, 700));
      return window.location.hash;
    })()`);
    record('点击历史记录后地址栏写入记录编号', typeof histClicked === 'string' && histClicked.includes('open=D1'), `hash=${histClicked}`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    const histClosed = await waitFor(`!document.querySelector('.drawer') && !window.location.hash.includes('open=')`, 6000);
    record('关闭历史抽屉后地址栏移除编号', histClosed, `hash=${await evaluate('window.location.hash')}`);
    // 带筛选 + 页码 + 记录编号的深链：请求要带筛选与 offset，抽屉要直接还原
    requests = [];
    await evaluate(`window.location.hash = '#/history?status=success&page=2&open=D1'`);
    const histRestored = await waitFor(`(() => { const t = document.querySelector('.drawer .drawer-title'); return !!t && t.innerText.includes('拨测详情'); })()`, 12000);
    record('历史深链还原详情抽屉', histRestored);
    const histQuerySent = requests.some((u) => u.includes('/api/dials?') && u.includes('status=success') && u.includes('offset=50'));
    record('历史深链带筛选与页码请求', histQuerySent, `请求=${requests.filter((u) => u.includes('/api/dials?')).join(' | ') || '无'}`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    await waitFor(`!document.querySelector('.drawer')`, 6000);
    if (consoleErrors.length) record('历史深链无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('历史深链无控制台错误', true);

    // 压测记录深链：正在查看的压测任务写回地址栏，深链可还原
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/stress-records'`);
    await waitFor(settleExpr({ title: '压测记录' }), 12000);
    await sleep(400);
    const repClicked = await evaluate(`(async () => {
      const row = document.querySelector('tr.table-click');
      if (!row) return 'no-row';
      row.click();
      await new Promise((r) => setTimeout(r, 700));
      return window.location.hash;
    })()`);
    record('点击报告任务后地址栏写入任务编号', typeof repClicked === 'string' && repClicked.includes('open=S1'), `hash=${repClicked}`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    const repClosed = await waitFor(`!document.querySelector('.drawer') && !window.location.hash.includes('open=')`, 6000);
    record('关闭报告抽屉后地址栏移除编号', repClosed, `hash=${await evaluate('window.location.hash')}`);
    await evaluate(`window.location.hash = '#/stress-records?open=S1'`);
    const repRestored = await waitFor(`(() => { const t = document.querySelector('.drawer .drawer-title'); return !!t && t.innerText.includes('压测报告'); })()`, 12000);
    record('报告深链还原详情抽屉', repRestored);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    await waitFor(`!document.querySelector('.drawer')`, 6000);
    if (consoleErrors.length) record('报告深链无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('报告深链无控制台错误', true);

    // 旧报告对比深链兼容：自动跳转压测数据分析页并渲染结论与归因
    await evaluate(`window.location.hash = '#/reports?compare=S1,S2'`);
    const cmpRedirected = await waitFor(`decodeURIComponent(window.location.hash).includes('stress-analysis?ids=S1,S2')
      && document.body.innerText.includes('对比结论') && document.body.innerText.includes('关键差异与归因')`, 12000);
    record('旧报告对比深链跳转数据分析页并渲染结论归因', cmpRedirected, `hash=${await evaluate('window.location.hash')}`);

    // 命令面板按记录检索：输入关键字命中异常，回车直达异常深链并打开详情
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/dashboard'`);
    await waitFor(settleExpr(ROUTES[0]), 12000);
    await sleep(300);
    await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))`);
    const paletteOpen = await waitFor(`!!document.querySelector('.cmdk-input')`, 6000);
    record('Ctrl+K 打开命令面板', paletteOpen);
    // 最近访问：空查询时置顶刚看过的页面，直接回车即可回到原处
    const recentTop = await evaluate(`(() => {
      const g = [...document.querySelectorAll('.cmdk-group')].find((el) => el.innerText.includes('最近访问'));
      if (!g) return 'no-group';
      const it = document.querySelector('.cmdk-item');
      return it ? it.innerText : 'no-item';
    })()`);
    record('命令面板空查询置顶最近访问', typeof recentTop === 'string' && /工作台/.test(recentTop), `首项=${recentTop}`);
    await evaluate(`(() => {
      const input = document.querySelector('.cmdk-input');
      if (!input) return 'no-input';
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'TTFT');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return input.value;
    })()`);
    const recSearch = await waitFor(
      `[...document.querySelectorAll('.cmdk-group')].some((g) => g.innerText.includes('异常记录'))`,
      12000
    );
    record('命令面板按记录检索命中异常', recSearch);
    const recentHidden = await evaluate(`![...document.querySelectorAll('.cmdk-group')].some((g) => g.innerText.includes('最近访问'))`);
    record('输入关键字后隐藏最近访问', recentHidden);
    const recFirst = await evaluate(`(() => { const it = document.querySelector('.cmdk-item'); return it ? it.innerText : ''; })()`);
    record('记录检索结果排在操作之前', /TTFT|异常/.test(recFirst), `首项=${recFirst}`);
    await evaluate(`(() => { const input = document.querySelector('.cmdk-input'); if (input) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    const recJumped = await waitFor(`window.location.hash.includes('/monitor-alerts?id=INC-1')`, 6000);
    record('记录检索回车跳转异常深链', recJumped, `hash=${await evaluate('window.location.hash')}`);
    const recDrawer = await waitFor(`(() => { const d = document.querySelector('.drawer'); return !!d && d.innerText.includes('TTFT P95 持续高于基线'); })()`, 12000);
    record('记录检索跳转后打开异常详情', recDrawer);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    await waitFor(`!document.querySelector('.drawer')`, 6000);
    // 最近访问：刚跳转到的异常深链成为首项，回车即回到该记录
    await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))`);
    await waitFor(`!!document.querySelector('.cmdk-input')`, 6000);
    const recentIncident = await evaluate(`(() => { const it = document.querySelector('.cmdk-item'); return it ? it.innerText : ''; })()`);
    record('最近访问置顶最新记录深链', /监测告警/.test(recentIncident) && /INC-1/.test(recentIncident), `首项=${recentIncident}`);
    await evaluate(`(() => { const input = document.querySelector('.cmdk-input'); if (input) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    const recentClosed = await waitFor(`!document.querySelector('.cmdk-input')`, 6000);
    const recentHash = await evaluate('window.location.hash');
    record('最近访问回车关闭面板并停留当前记录', recentClosed && recentHash.includes('/monitor-alerts?id=INC-1'), `hash=${recentHash}`);
    if (consoleErrors.length) record('命令面板记录检索无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('命令面板记录检索无控制台错误', true);

    // 监测页单条事件深链：通知点击带 target+event，高亮并可取消定位
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/monitor?target=T1&event=E2'`);
    const evFocus = await waitFor(`(() => { const el = document.querySelector('.event-focus'); return !!el && el.innerText.includes('KV Cache'); })()`, 15000);
    record('监测事件深链高亮对应条目', evFocus);
    const evHash = await evaluate('window.location.hash');
    record('监测事件深链保留 target 与 event', evHash.includes('target=T1') && evHash.includes('event=E2'), `hash=${evHash}`);
    const evCleared = await evaluate(`(async () => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '取消定位');
      if (!btn) return 'no-button';
      btn.click();
      await new Promise((r) => setTimeout(r, 600));
      return (document.querySelector('.event-focus') ? 'still' : 'cleared') + '|' + window.location.hash;
    })()`);
    record('取消定位后移除高亮与 event 参数', evCleared === 'cleared|#/monitor?target=T1', `结果=${evCleared}`);
    await evaluate(`window.location.hash = '#/monitor?target=T1&event=NOPE'`);
    const evMissing = await waitFor(`document.body.innerText.includes('找不到通知指向的事件')`, 15000);
    record('事件被清理时给出提示', evMissing);
    // 404 是被测场景本身（事件已不存在），浏览器必然记录一条网络错误，这里只关注真正的运行时错误
    const evMissingErrors = consoleErrors.filter((msg) => !String(msg).includes('/api/monitor/events/NOPE'));
    if (evMissingErrors.length) record('监测事件深链无控制台错误', false, evMissingErrors.slice(0, 3).join(' ; '));
    else record('监测事件深链无控制台错误', true);

    // 时间线筛选与历史事件兜底：类型筛选写回地址栏；不在当前页的事件单独展示
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/monitor?target=T1'`);
    await waitFor(settleExpr({ title: '监测总览' }), 15000);
    await waitFor(`!!document.querySelector('[aria-label="按事件类型筛选"]')`, 12000);
    const pickEventOption = (ariaLabel, optionText) => evaluate(`(async () => {
      const sel = document.querySelector('[aria-label="${ariaLabel}"]');
      if (!sel) return 'no-select';
      (sel.querySelector('.n-base-selection') || sel).click();
      await new Promise((r) => setTimeout(r, 400));
      const opts = [...document.querySelectorAll('.n-base-select-option')];
      const hit = opts.find((o) => (o.innerText || '').trim() === ${JSON.stringify(optionText)});
      if (!hit) return 'no-option:' + opts.map((o) => o.innerText).join(',');
      hit.click();
      await new Promise((r) => setTimeout(r, 1100));
      return window.location.hash;
    })()`);
    const kindHash = await pickEventOption('按事件类型筛选', '阈值 · KV');
    record('事件类型筛选写入地址栏', String(kindHash).includes('ekind=threshold_kv'), `hash=${kindHash}`);
    const listed = await evaluate(`[...document.querySelectorAll('[id^="monitor-event-"]')].map((el) => el.innerText)`);
    record('类型筛选只保留匹配事件', Array.isArray(listed) && listed.length === 1 && listed[0].includes('KV Cache'), JSON.stringify(listed));
    await pickEventOption('按事件类型筛选', '全部类型');
    const allAgain = await evaluate(`[...document.querySelectorAll('[id^="monitor-event-"]')].length`);
    record('清空类型筛选恢复全部事件', allAgain === 2, `条数=${allAgain}`);
    const sevHash = await pickEventOption('按事件级别筛选', '严重');
    record('事件级别筛选写入地址栏', String(sevHash).includes('eseverity=critical'), `hash=${sevHash}`);
    const sevListed = await evaluate(`[...document.querySelectorAll('[id^="monitor-event-"]')].map((el) => el.innerText)`);
    record('级别筛选只保留严重事件', Array.isArray(sevListed) && sevListed.length === 1 && sevListed[0].includes('KV Cache'), JSON.stringify(sevListed));
    requests.length = 0;
    await evaluate(`(async () => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').trim() === '导出 CSV');
      if (b) b.click();
      await new Promise((r) => setTimeout(r, 1000));
    })()`);
    const csvReq = requests.filter((u) => String(u).includes('/api/monitor/events.csv'));
    record('导出 CSV 带上当前筛选参数', csvReq.length > 0 && String(csvReq[0]).includes('severity=critical'), csvReq[0] || 'no-request');
    const toastText = await evaluate(`[...document.querySelectorAll('.toast, .n-message')].map((t) => t.innerText).join(' | ')`);
    record('导出后提示已生成文件', String(toastText).includes('已导出') && String(toastText).includes('.csv'), toastText);
    await evaluate(`window.location.hash = '#/monitor?target=T1&event=E9'`);
    const archived = await waitFor(`(() => { const el = document.getElementById('monitor-event-E9'); return !!el && el.innerText.includes('历史事件（已归档）'); })()`, 15000);
    record('历史事件不在当前页时单独展示', archived);
    const archivedHint = await waitFor(`document.body.innerText.includes('该事件不在当前页，已单独展示')`, 8000);
    record('单独展示时给出说明', archivedHint);
    const archHash = await evaluate('window.location.hash');
    record('历史事件定位保留 event 参数', String(archHash).includes('event=E9'), `hash=${archHash}`);
    if (consoleErrors.length) record('事件筛选与兜底无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('事件筛选与兜底无控制台错误', true);

    // 拨测记录与压测记录的 CSV 导出入口：都带当前筛选并给出落地提示
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/dial-records?status=success'`);
    await waitFor(`!!document.body.innerText.includes('导出 CSV')`, 20000);
    requests.length = 0;
    await evaluate(`(async () => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').trim() === '导出 CSV');
      if (b) b.click();
      await new Promise((r) => setTimeout(r, 1200));
    })()`);
    const dialsCsvReq = requests.filter((u) => String(u).includes('/api/dials.csv'));
    record('拨测历史导出带上筛选参数',
      dialsCsvReq.length > 0 && String(dialsCsvReq[0]).includes('status=success'), dialsCsvReq[0] || 'no-request');
    const dialsToast = await evaluate(`[...document.querySelectorAll('.toast, .n-message')].map((t) => t.innerText).join(' | ')`);
    record('拨测历史导出给出提示', String(dialsToast).includes('dial-records'), dialsToast);
    await evaluate(`window.location.hash = '#/stress-records'`);
    await waitFor(`!!document.body.innerText.includes('导出 CSV')`, 20000);
    requests.length = 0;
    await evaluate(`(async () => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').trim() === '导出 CSV');
      if (b) b.click();
      await new Promise((r) => setTimeout(r, 1200));
    })()`);
    const tasksCsvReq = requests.filter((u) => String(u).includes('/api/stress/tasks.csv'));
    record('压测记录页导出压测任务 CSV', tasksCsvReq.length > 0, tasksCsvReq[0] || 'no-request');
    const tasksToast = await evaluate(`[...document.querySelectorAll('.toast, .n-message')].map((t) => t.innerText).join(' | ')`);
    record('压测记录页导出给出提示', String(tasksToast).includes('stress-tasks'), tasksToast);
    if (consoleErrors.length) record('导出入口无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('导出入口无控制台错误', true);

    // 同配置对比：点行内「同配置对比」→ 查同配置任务 → 自动跳转独立对比页
    consoleErrors = [];
    requests.length = 0;
    await evaluate(`(async () => {
      const btn = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').trim() === '同配置对比');
      if (btn) btn.click();
      await new Promise((r) => setTimeout(r, 1400));
    })()`);
    const similarReq = requests.filter((u) => String(u).includes('/api/stress/tasks/S1/similar'));
    record('同配置对比先查同配置任务', similarReq.length > 0, similarReq[0] || 'no-request');
    const peerToast = await evaluate(`[...document.querySelectorAll('.toast, .n-message')].map((t) => t.innerText).join(' | ')`);
    record('同配置对比提示匹配结果', String(peerToast).includes('已匹配同配置任务：压测-02'), peerToast);
    const peerPage = await waitFor(`window.location.hash.includes('stress-analysis')
      && document.body.innerText.includes('任务-S1') && document.body.innerText.includes('任务-S2')`, 12000);
    record('同配置对比跳转数据分析页', peerPage, `hash=${await evaluate('window.location.hash')}`);
    const similarCmp = requests.filter((u) => String(u).includes('/api/stress/compare?'));
    record('同配置对比自动带上两个任务', similarCmp.length > 0 && String(similarCmp[0]).includes('ids=S1,S2'), similarCmp[0] || 'no-request');
    if (consoleErrors.length) record('同配置对比无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('同配置对比无控制台错误', true);

    // 事件 ↔ 异常互跳：监测事件直达对应处置单，处置单再跳回监测时间线
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/monitor?target=T1&event=E2'`);
    await waitFor(`document.querySelector('.event-focus')`, 15000);
    const jumpInc = await evaluate(`(async () => {
      const box = document.querySelector('.event-focus');
      const btn = box ? [...box.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '在异常处置查看') : null;
      if (!btn) return 'no-button';
      btn.click();
      await new Promise((r) => setTimeout(r, 900));
      return window.location.hash;
    })()`);
    record('监测事件可跳到对应异常处置单', typeof jumpInc === 'string' && jumpInc.includes('/monitor-alerts?id=INC-1'), `hash=${jumpInc}`);
    const incDrawer = await waitFor(`(() => { const d = document.querySelector('.drawer'); return !!d && d.innerText.includes('TTFT P95 持续高于基线'); })()`, 12000);
    record('事件跳转后打开异常详情抽屉', incDrawer);
    const snapshot = await waitFor(`(() => {
      const d = document.querySelector('.drawer');
      return !!d && d.innerText.includes('来源事件现场') && d.innerText.includes('KV 使用率 82.0%');
    })()`, 12000);
    const snapshotText = snapshot ? '' : await evaluate(`(() => { const d = document.querySelector('.drawer'); return d ? d.innerText.replace(/\\n/g, ' | ').slice(0, 200) : 'no-drawer'; })()`);
    record('抽屉内展示来源事件现场快照', snapshot, snapshotText);
    const triggerLine = await waitFor(`(() => {
      const d = document.querySelector('.drawer');
      if (!d) return false;
      const t = d.innerText;
      return t.includes('触发时采样：健康分 62（亚健康）') && t.includes('KV 82.0%') && t.includes('排队 3 / 运行 2');
    })()`, 10000);
    const triggerDebug = triggerLine ? '' : await evaluate(`(() => { const d = document.querySelector('.drawer'); return d ? d.innerText.replace(/\\n/g, ' | ').slice(0, 300) : 'no-drawer'; })()`);
    record('抽屉展示触发时采样要点', triggerLine, triggerDebug);
    const backToEvent = await evaluate(`(async () => {
      const btn = [...document.querySelectorAll('.drawer button')].find((b) => (b.innerText || '').trim() === '在监测时间线查看');
      if (!btn) return 'no-button';
      btn.click();
      await new Promise((r) => setTimeout(r, 900));
      return window.location.hash;
    })()`);
    record('异常详情可跳回监测时间线', typeof backToEvent === 'string' && backToEvent.includes('/monitor?') && backToEvent.includes('event=E2'), `hash=${backToEvent}`);
    const backFocus = await waitFor(`(() => { const el = document.querySelector('.event-focus'); return !!el && el.innerText.includes('KV Cache'); })()`, 15000);
    record('跳回监测后定位到来源事件', backFocus);
    if (consoleErrors.length) record('事件异常互跳无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('事件异常互跳无控制台错误', true);

    // 模型目标深链：筛选与正在查看的目标写回地址栏，深链可还原
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/targets'`);
    await waitFor(settleExpr({ title: '模型目标' }), 12000);
    await waitFor(`document.querySelectorAll('.target-item').length > 0`, 12000);
    await sleep(300);
    const tgtClicked = await evaluate(`(async () => {
      const btns = [...document.querySelectorAll('.target-item button')];
      const btn = btns.find((b) => (b.innerText || '').trim() === '详情');
      if (!btn) return 'no-button';
      btn.click();
      await new Promise((r) => setTimeout(r, 700));
      return window.location.hash;
    })()`);
    record('点击目标详情后地址栏写入 focus', typeof tgtClicked === 'string' && tgtClicked.includes('focus=T1'), `hash=${tgtClicked}`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    const tgtClosed = await waitFor(`!document.querySelector('.drawer') && !window.location.hash.includes('focus=')`, 6000);
    record('关闭目标抽屉后地址栏移除 focus', tgtClosed, `hash=${await evaluate('window.location.hash')}`);
    await evaluate(`window.location.hash = '#/targets?status=unprobed&keyword=' + encodeURIComponent('目标') + '&focus=T1'`);
    const tgtRestored = await waitFor(`(() => { const t = document.querySelector('.drawer .drawer-title'); return !!t && t.innerText.includes('目标-01'); })()`, 12000);
    record('目标深链还原详情抽屉', tgtRestored, tgtRestored ? '' : `hash=${await evaluate('window.location.hash')} drawer=${await evaluate(`document.querySelectorAll('.drawer').length`)} title=${await evaluate(`(document.querySelector('.drawer .drawer-title') || {}).innerText || 'no-title'`)} sub=${await evaluate(`(document.querySelector('.drawer .drawer-sub') || {}).innerText || ''`)}`);
    const tgtFilterRestored = await evaluate(`(async () => {
      const input = document.querySelector('input[placeholder^="搜索目标"]');
      const select = document.querySelector('[aria-label="按拨测状态筛选目标"]');
      return (input ? input.value : '') + '|' + (select ? (select.innerText || '').trim() : '');
    })()`);
    record('目标深链还原筛选条件', tgtFilterRestored === '目标|未探测', `实际=${tgtFilterRestored}`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
    await waitFor(`!document.querySelector('.drawer')`, 6000);
    if (consoleErrors.length) record('目标深链无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('目标深链无控制台错误', true);

    // 系统设置仅保留平台共性配置；模块专属设置拆到各模块设置页
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/settings'`);
    await waitFor(settleExpr({ title: '系统设置' }));
    await sleep(400);
    const notifyVisible = await evaluate(`document.body.innerText.includes('告警通知') ? 'ok' : 'missing'`);
    record('系统设置页显示告警通知配置', notifyVisible === 'ok', notifyVisible === 'ok' ? '' : '未找到告警通知区');
    const sysNoModule = await evaluate(`(() => {
      const ids = ['settings-default-max-tokens', 'settings-compare-diff-pct', 'settings-monitor-interval'];
      return ids.every((id) => !document.getElementById(id)) ? 'clean' : 'still-there';
    })()`);
    record('系统设置不包含模块专属设置', sysNoModule === 'clean', sysNoModule);
    const sysLinks = await evaluate(`(() => {
      return ['dial-settings', 'stress-settings', 'monitor-settings'].every((h) => !!document.querySelector('.settings-body a[href="#/' + h + '"]')) ? 'ok' : 'missing';
    })()`);
    record('系统设置提供模块设置快捷入口', sysLinks === 'ok', sysLinks);
    if (consoleErrors.length) record('系统设置无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('系统设置无控制台错误', true);

    // 压测设置页承载对比阈值，压测策略迁移到压测任务页策略库
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/stress-settings'`);
    await waitFor(settleExpr({ title: '压测设置' }));
    await sleep(400);
    const cmpInputs = await evaluate(`(() => {
      const ids = ['settings-compare-diff-pct', 'settings-compare-success-pp', 'settings-compare-hit-pp'];
      return ids.map((id) => { const el = document.getElementById(id); return el ? String(el.value) : 'missing'; }).join(' / ');
    })()`);
    record('压测设置页显示对比阈值默认值', cmpInputs === '5 / 0.5 / 1', cmpInputs);
    const stressTplMoved = await evaluate(`(() => {
      const txt = document.body.innerText || '';
      const noOld = !document.getElementById('settings-template-config');
      const moved = txt.includes('压测策略（原任务模板）在「压测策略」页签的策略库中维护');
      const link = [...document.querySelectorAll('button')].some((b) => (b.innerText || '').trim().startsWith('前往压测策略'));
      return { ok: noOld && moved && link, noOld, moved, link };
    })()`);
    record('压测设置页移除任务模板并提示迁移到策略库', stressTplMoved.ok, JSON.stringify(stressTplMoved));
    if (consoleErrors.length) record('压测设置页无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('压测设置页无控制台错误', true);

    // 拨测设置页：SLO / 保留 / 并发
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/dial-settings'`);
    await waitFor(settleExpr({ title: '拨测设置' }));
    await sleep(400);
    const dialSetIds = await evaluate(`(() => {
      const ids = ['settings-slo-success-rate', 'settings-slo-ttft', 'settings-dial-retention', 'settings-max-concurrency'];
      return ids.every((id) => !!document.getElementById(id)) ? 'ok' : 'missing';
    })()`);
    record('拨测设置页包含并发/SLO/保留项', dialSetIds === 'ok', dialSetIds);
    if (consoleErrors.length) record('拨测设置页无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('拨测设置页无控制台错误', true);

    // 监测设置页：采样 / 阈值 / 保留 / 监测目标
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/monitor-settings'`);
    await waitFor(settleExpr({ title: '监测设置' }));
    await sleep(400);
    const monSetIds = await evaluate(`(() => {
      const ids = ['settings-monitor-interval', 'settings-slo-kv-cache', 'settings-raw-retention'];
      return ids.every((id) => !!document.getElementById(id)) ? 'ok' : 'missing';
    })()`);
    record('监测设置页包含采样/阈值/保留项', monSetIds === 'ok', monSetIds);
    const monTargets = await evaluate(`document.querySelectorAll('.monitor-target-option').length > 0 ? 'ok' : 'missing'`);
    record('监测设置页可选监测目标', monTargets === 'ok', monTargets);
    if (consoleErrors.length) record('监测设置页无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('监测设置页无控制台错误', true);

    // 模块专属告警页：锁定来源，不再展示来源切换
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/dial-alerts'`);
    await waitFor(settleExpr({ title: '拨测告警' }));
    await sleep(400);
    const dialAlertLock = await evaluate(`(() => {
      const sw = document.querySelector('[aria-label="告警来源切换"]');
      const h1 = (document.querySelector('h1') || {}).textContent || '';
      return !sw && h1.includes('拨测告警') ? 'ok' : 'bad';
    })()`);
    record('拨测告警页锁定拨测来源', dialAlertLock === 'ok', dialAlertLock);
    await evaluate(`window.location.hash = '#/monitor-alerts'`);
    await waitFor(settleExpr({ title: '监测告警' }));
    await sleep(400);
    const monAlertLock = await evaluate(`(() => {
      const sw = document.querySelector('[aria-label="告警来源切换"]');
      const h1 = (document.querySelector('h1') || {}).textContent || '';
      return !sw && h1.includes('监测告警') ? 'ok' : 'bad';
    })()`);
    record('监测告警页锁定监测来源', monAlertLock === 'ok', monAlertLock);
    if (consoleErrors.length) record('模块告警页无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('模块告警页无控制台错误', true);

    // 压测数据分析页：深链自动加载对比结论与差异归因
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/stress-analysis?ids=S1,S2'`);
    await waitFor(settleExpr({ title: '数据分析' }), 12000);
    const comparePageReady = await waitFor(`document.body.innerText.includes('对比结论') && document.body.innerText.includes('关键差异与归因')`, 8000);
    record('压测数据分析页渲染对比结论与归因', comparePageReady);
    const compareHash = await evaluate(`window.location.hash`);
    record('压测数据分析页保留任务选择深链', String(compareHash).includes('stress-analysis') && String(compareHash).includes('S1'), String(compareHash));
    if (consoleErrors.length) record('压测数据分析页无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('压测数据分析页无控制台错误', true);

    // ---------------- P0 交互校验 ----------------
    const readyExpr = `(document.querySelectorAll('h1').length === 1 && document.querySelectorAll('.skeleton').length === 0)`;

    // 异常列表条目 + 关闭原因必填 + 状态提交
    consoleErrors = [];
    postUrls = [];
    await evaluate(`window.location.hash = '#/incidents'`);
    await waitFor(readyExpr);
    await sleep(400);
    const hasIncidentRow = await evaluate(`document.body.innerText.includes('TTFT P95 持续高于基线')`);
    record('异常列表渲染异常条目', hasIncidentRow);

    // 批量处置：勾选两条异常 → 批量接手（二次确认不发请求）→ 批量静默（三档时长，记住选择）
    postUrls = [];
    postBodies.length = 0;
    requests.length = 0;
    const batchUi = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const boxes = () => [...document.querySelectorAll('tbody [role="checkbox"]')];
      for (let i = 0; i < 40 && boxes().length < 2; i++) await sleep(100);
      const all = document.querySelector('thead [role="checkbox"]');
      if (!all) return 'no-all';
      all.click();
      await sleep(200);
      const bar1 = document.body.innerText.includes('已选 2 / 2 条可处置异常');
      const rowChecked = boxes().every((b) => b.getAttribute('aria-checked') === 'true');
      all.click();
      await sleep(150);
      const cleared = !document.body.innerText.includes('已选 ');
      boxes()[0].click();
      boxes()[1].click();
      await sleep(200);
      const bar2 = document.body.innerText.includes('已选 2 / 2 条可处置异常');
      return { bar1, rowChecked, cleared, bar2 };
    })()`);
    record('异常列表支持全选与逐条勾选',
      !!batchUi && batchUi.bar1 && batchUi.rowChecked && batchUi.cleared && batchUi.bar2, JSON.stringify(batchUi));
    const ackCancel = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const btn = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '批量接手');
      if (!btn) return 'no-button';
      btn.click();
      await sleep(200);
      const confirmText = document.body.innerText.includes('确认将 2 条异常接手（负责人：本机值班）？');
      const cancel = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '取消');
      if (cancel) cancel.click();
      await sleep(200);
      return confirmText ? 'ok' : 'no-confirm-text';
    })()`);
    record('批量接手先二次确认且可取消', ackCancel === 'ok' && postUrls.filter((u) => u.includes('/ack')).length === 0, ackCancel);
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const open = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '批量接手');
      if (open) open.click();
      await sleep(200);
      const ok = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '确认接手');
      if (ok) ok.click();
      await sleep(1600);
    })()`);
    const batchAckBodies = postBodies.filter((p) => String(p.url).includes('/ack'));
    const batchAckUrls = batchAckBodies.map((p) => String(p.url)).sort();
    const batchAckOwnerOk = batchAckBodies.every((p) => {
      try { return JSON.parse(p.data || '{}').owner === '本机值班'; } catch (e) { return false; }
    });
    record('批量接手逐条提交并携带负责人',
      batchAckBodies.length === 2 && batchAckOwnerOk
      && batchAckUrls[0].includes('/api/incidents/INC-1/ack') && batchAckUrls[1].includes('/api/incidents/INC-2/ack'),
      batchAckUrls.join(' | '));
    const batchAckToast = await evaluate(`[...document.querySelectorAll('.toast, .n-message')].map((t) => t.innerText).join(' | ')`);
    record('批量接手给出汇总提示', String(batchAckToast).includes('已接手 2 条'), batchAckToast);
    postBodies.length = 0;
    postUrls = [];
    const silCancel = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const all = document.querySelector('thead [role="checkbox"]');
      if (all) all.click();
      await sleep(200);
      const open = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '批量静默');
      if (!open) return 'no-button';
      open.click();
      await sleep(200);
      const labels = [...document.querySelectorAll('button')].map((b) => (b.innerText || '').trim());
      const hasOptions = ['15 分钟', '1 小时', '4 小时', '取消'].every((l) => labels.includes(l));
      const cancel = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '取消');
      if (cancel) cancel.click();
      await sleep(200);
      return hasOptions ? 'ok' : 'options=' + labels.join(',');
    })()`);
    record('批量静默提供三档时长且取消不发请求', silCancel === 'ok' && postBodies.filter((p) => String(p.url).includes('/silence')).length === 0, silCancel);
    const selAfterCancel = await evaluate(`document.body.innerText.includes('已选 2 / 2 条可处置异常')`);
    record('取消批量静默后保持勾选', selAfterCancel === true);
    await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const open = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '批量静默');
      if (open) open.click();
      await sleep(200);
      const hour = [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === '1 小时');
      if (hour) hour.click();
      await sleep(1600);
    })()`);
    const batchSilBodies = postBodies.filter((p) => String(p.url).includes('/silence'));
    const silUntilOk = batchSilBodies.length === 2 && batchSilBodies.every((p) => {
      try {
        const data = JSON.parse(p.data || '{}');
        const diff = (new Date(String(data.until).replace('T', ' ')).getTime() - Date.now()) / 60000;
        return Math.abs(Math.round(diff) - 60) <= 1 && String(data.note || '').includes('批量静默 1 小时');
      } catch (e) { return false; }
    });
    record('批量静默逐条提交正确截止时间', silUntilOk, batchSilBodies.map((p) => String(p.url)).join(' | '));
    const batchSilToast = await evaluate(`[...document.querySelectorAll('.toast, .n-message')].map((t) => t.innerText).join(' | ')`);
    record('批量静默给出汇总提示', String(batchSilToast).includes('已静默 2 条（1 小时）'), batchSilToast);
    const batchStored = await evaluate(`window.localStorage.getItem('mh.silenceMinutes')`);
    record('批量静默记住所选时长', batchStored === null || String(batchStored) === '60', String(batchStored));
    if (consoleErrors.length) record('异常批量处置无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('异常批量处置无控制台错误', true);

    await evaluate(`window.location.hash = '#/incidents?id=INC-1'`);
    await waitFor(`!!document.querySelector('.drawer #inc-close-reason')`, 12000);
    await sleep(400);
    const blocked = await evaluate(`(async () => {
      const btns = [...document.querySelectorAll('.drawer button')];
      const target = btns.find((b) => b.textContent.trim() === '标记已解决');
      if (!target) return 'no-button';
      target.click();
      await new Promise((r) => setTimeout(r, 500));
      const alert = document.querySelector('.drawer [role="alert"]');
      return alert && alert.textContent.includes('关闭原因') ? 'blocked' : 'not-blocked';
    })()`);
    const statusPostsBefore = postUrls.filter((u) => u.includes('/status')).length;
    record('未填关闭原因时拦截提交', blocked === 'blocked' && statusPostsBefore === 0, `校验=${blocked}，提交次数=${statusPostsBefore}`);

    const submitted = await evaluate(`(async () => {
      const el = document.querySelector('#inc-close-reason');
      if (!el) return 'no-field';
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(el, '已验证拨测恢复正常');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
      const btns = [...document.querySelectorAll('.drawer button')];
      const target = btns.find((b) => b.textContent.trim() === '标记已解决');
      if (!target) return 'no-button';
      target.click();
      await new Promise((r) => setTimeout(r, 900));
      return 'clicked';
    })()`);
    const statusPosted = postUrls.some((u) => u.includes('/api/incidents/INC-1/status'));
    record('填写关闭原因后提交状态变更', submitted === 'clicked' && statusPosted, `结果=${submitted}，已提交=${statusPosted}`);
    if (consoleErrors.length) record('异常处置交互无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('异常处置交互无控制台错误', true);

    // 模块化信息架构：侧栏三个模块入口 + 模块内横向子页签 + 旧路由兼容
    consoleErrors = [];
    await evaluate(`window.location.hash = '#/dial-test'`);
    await waitFor(settleExpr({ title: '拨测测试' }));
    await sleep(350);
    const navAndTabs = await evaluate(`(() => {
      const navLabels = [...document.querySelectorAll('.sidebar .nav-item .nav-label')].map((el) => (el.innerText || '').trim());
      const hasModules = ['拨测管理', '压测管理', '监测管理'].every((n) => navLabels.includes(n));
      const noLegacyOps = !navLabels.includes('运营报告') && !navLabels.includes('压测对比');
      const tabLabels = [...document.querySelectorAll('.module-tabs button')].map((el) => (el.innerText || '').trim());
      const dialTabs = tabLabels.join('|') === '拨测总览|拨测策略|拨测测试|拨测计划|拨测记录|拨测告警|数据分析|运营报告|拨测设置';
      const active = ((document.querySelector('.module-tabs button.active') || {}).innerText || '').trim();
      const navActive = ((document.querySelector('.sidebar .nav-item.active .nav-label') || {}).innerText || '').trim();
      return { ok: hasModules && noLegacyOps && dialTabs && active === '拨测测试' && navActive === '拨测管理',
        navLabels, tabLabels, active, navActive };
    })()`);
    record('侧栏为三个模块入口且无独立运营报告', navAndTabs.ok, JSON.stringify(navAndTabs));

    await evaluate(`window.location.hash = '#/dashboard'`);
    await waitFor(settleExpr({ title: '工作台' }));
    await sleep(350);
    const homeFresh = await evaluate(`(() => {
      const cards = [...document.querySelectorAll('.home-module')];
      const titles = cards.map((c) => (c.querySelector('.home-module-title')?.innerText || '').trim());
      const links = cards.map((c) => [...c.querySelectorAll('.home-module-actions button')].map((b) => (b.innerText || '').trim()));
      const stats = [...document.querySelectorAll('.home-todo-stat-label')].map((el) => (el.innerText || '').trim());
      const hasAnalysisAndOps = links.length === 3 && links.every((arr) => arr.includes('数据分析') && arr.includes('运营报告'));
      const coreLinks = links[0]?.includes('拨测记录') && links[0]?.includes('拨测计划') && links[1]?.includes('执行压测');
      const ok = titles.join('|') === '拨测管理|压测管理|监测管理' && hasAnalysisAndOps && !!coreLinks
        && stats.join('|') === '待处置告警|监测待关注|失败拨测|压测异常|运行中';
      return { ok, titles, stats, linkCounts: links.map((arr) => arr.length) };
    })()`);
    record('工作台模块卡片与待办统计对齐三模块实际页签', homeFresh.ok, JSON.stringify(homeFresh));

    await evaluate(`window.location.hash = '#/reports'`);
    await waitFor(settleExpr({ title: '压测总览' }));
    await sleep(300);
    const stressTabs = await evaluate(`[...document.querySelectorAll('.module-tabs button')].map((el) => (el.innerText || '').trim()).join('|')`);
    record('压测管理子页签与顺序', stressTabs === '压测总览|压测策略|执行压测|压测记录|数据分析|运营报告|压测设置', stressTabs);
    const overviewClean = await evaluate(`(() => {
      const headBtns = [...document.querySelectorAll('.page-head button')].map((b) => (b.innerText || '').trim()).filter(Boolean);
      const txt = document.body.innerText || '';
      const ok = headBtns.length === 1 && headBtns[0] === '刷新' && !txt.includes('查看全部记录 →');
      return { ok, headBtns };
    })()`);
    record('压测总览页移除与子页签重复的导航按钮', overviewClean.ok, JSON.stringify(overviewClean));

    await evaluate(`window.location.hash = '#/monitor'`);
    await waitFor(settleExpr({ title: '监测总览' }));
    await sleep(300);
    const monitorTabs = await evaluate(`[...document.querySelectorAll('.module-tabs button')].map((el) => (el.innerText || '').trim()).join('|')`);
    record('监测管理子页签与顺序', monitorTabs === '监测总览|监测告警|数据分析|运营报告|监测设置', monitorTabs);
    const monitorClean = await evaluate(`(() => {
      const headBtns = [...document.querySelectorAll('.page-head button')].map((b) => (b.innerText || '').trim()).filter(Boolean);
      const txt = document.body.innerText || '';
      const ok = headBtns.every((t) => t === '开始监测' || t === '停止监测') && !txt.includes('修改监测配置') && !txt.includes('去监测设置');
      return { ok, headBtns };
    })()`);
    record('监测总览页移除与子页签重复的菜单与配置按钮', monitorClean.ok, JSON.stringify(monitorClean));
    const noDupTitle = await evaluate(`(() => {
      const h1 = document.querySelector('.page-head .page-title');
      const r = h1 ? h1.getBoundingClientRect() : null;
      const activeTab = (document.querySelector('.module-tabs button.active')?.textContent || '').trim();
      const hidden = !!h1 && !!r && r.width <= 1 && r.height <= 1 && activeTab === (h1.textContent || '').trim();
      const descVisible = !!document.querySelector('.page-head .page-desc')?.offsetParent;
      return { ok: hidden && descVisible, hidden, descVisible, activeTab };
    })()`);
    record('模块页签下不再重复显示同名标题（说明与操作保留）', noDupTitle.ok, JSON.stringify(noDupTitle));
    await evaluate(`(() => { const t = [...document.querySelectorAll('.module-tabs button')].find((b) => (b.innerText || '').trim() === '数据分析'); if (t) t.click(); })()`);
    const tabClicked = await waitFor(`window.location.hash === '#/monitor-analysis' && document.title.startsWith('数据分析')`, 8000);
    record('点击横向子页签切换到数据分析', tabClicked, `hash=${await evaluate('window.location.hash')}`);

    const legacyChecks = [
      ['#/dial-management?tab=plans', '#/dial-plans', '拨测计划'],
      ['#/dial-management?tab=strategies', '#/dial-strategies', '拨测策略'],
      ['#/stress', '#/stress-run', '执行压测'],
      ['#/stress-compare', '#/stress-analysis', '数据分析'],
      ['#/operations', '#/dial-operations', '运营报告'],
      ['#/history?open=D1', '#/dial-records?open=D1', '拨测记录'],
    ];
    for (const [from, to, title] of legacyChecks) {
      await evaluate(`window.location.hash = '${from}'`);
      const ok = await waitFor(`window.location.hash === '${to}' && document.title.startsWith('${title}')`, 8000);
      record(`旧路由 ${from} 兼容跳转`, ok, `hash=${await evaluate('window.location.hash')}`);
    }
    if (consoleErrors.length) record('模块页签与旧路由无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('模块页签与旧路由无控制台错误', true);

    await evaluate(`window.location.hash = '#/calendar'`);
    const calendarReady = await waitFor(`document.title.startsWith('时间日历') && !!document.querySelector('.calendar-page .cal-split') && document.querySelectorAll('.skeleton').length === 0`, 12000);
    await sleep(350);
    const calendarContent = await evaluate(`(() => {
      const root = document.querySelector('.calendar-page');
      if (!root) return 'no-calendar';
      const text = root.innerText;
      return text.includes('月度日历') && text.includes('未来时段') && !text.includes('计划列表') ? 'ok' : 'unexpected';
    })()`);
    record('时间日历独立页面渲染', calendarReady && calendarContent === 'ok', `结果=${calendarContent}`);

    await evaluate(`window.location.hash = '#/dial-management?tab=calendar'`);
    const redirected = await waitFor(`window.location.hash === '#/calendar' && document.title.startsWith('时间日历')`, 8000);
    record('旧时间日历深链重定向到独立页面', redirected, redirected ? '' : `hash=${await evaluate('window.location.hash')}`);
    if (consoleErrors.length) record('时间日历交互无控制台错误', false, consoleErrors.slice(0, 3).join(' ; '));
    else record('时间日历交互无控制台错误', true);
    }
  } catch (e) {
    fail('浏览器渲染检查', e && e.message ? e.message : String(e));
  } finally {
    await cleanup();
  }
}

// ============================================================
// 主流程
// ============================================================

async function main() {
  console.log('== 前端冒烟测试 ==');
  console.log(`仓库：${ROOT}`);
  staticChecks();
  if (NO_BROWSER) {
    skip('浏览器渲染检查', '--no-browser');
  } else {
    await browserChecks();
  }

  const failed = results.filter((r) => !r.ok);
  const skipped = results.filter((r) => r.skipped);
  console.log('');
  console.log(`总计 ${results.length} 项：通过 ${results.length - failed.length - skipped.length}，跳过 ${skipped.length}，失败 ${failed.length}`);
  if (failed.length) {
    failed.forEach((r) => console.log(`  FAIL  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error('冒烟测试执行失败：', e);
  process.exitCode = 1;
});
