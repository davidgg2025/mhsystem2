const { ref, reactive, computed, onMounted } = window.Vue;

import { api } from '../api.js';
import { toast } from '../store.js';
import { ConfirmDialog, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { PageHead, SectionHead, Callout } from '../ui.js';
import { errorText, metricHelp } from '../utils.js';

const WEEKDAYS = [
  { v: 0, label: '周一' }, { v: 1, label: '周二' }, { v: 2, label: '周三' }, { v: 3, label: '周四' },
  { v: 4, label: '周五' }, { v: 5, label: '周六' }, { v: 6, label: '周日' },
];

const MODULE_META = {
  dial: {
    title: '拨测设置',
    desc: '拨测默认参数、并发上限、SLO 阈值与记录保留；保存后立即生效，拨测告警由这里的 SLO 规则驱动。',
    saveLabel: '保存拨测设置',
    alertHash: '#/dial-alerts',
    alertLabel: '拨测告警',
    overviewHash: '#/history',
    overviewLabel: '拨测总览',
    sections: [
      { id: 'set-dial-default', label: '默认参数' },
      { id: 'set-dial-slo', label: 'SLO 与告警阈值' },
      { id: 'set-dial-retention', label: '数据保留' },
    ],
  },
  stress: {
    title: '压测设置',
    desc: '压测上限、样本与任务组规则、对比分析阈值、报告保留与任务模板；仅作用于压测模块。',
    saveLabel: '保存压测设置',
    alertHash: '#/stress-compare',
    alertLabel: '压测对比',
    overviewHash: '#/reports',
    overviewLabel: '压测总览',
    sections: [
      { id: 'set-stress-limit', label: '上限与样本' },
      { id: 'set-stress-group', label: '任务组规则' },
      { id: 'set-stress-compare', label: '对比阈值' },
      { id: 'set-templates', label: '任务模板' },
    ],
  },
  monitor: {
    title: '监测设置',
    desc: '监测采样、活跃时段、学习期、KV/排队阈值与数据保留；监测告警由这些阈值与采样状态驱动。',
    saveLabel: '保存监测设置',
    alertHash: '#/monitor-alerts',
    alertLabel: '监测告警',
    overviewHash: '#/monitor',
    overviewLabel: '监测总览',
    sections: [
      { id: 'set-monitor-run', label: '采样与时段' },
      { id: 'set-monitor-threshold', label: '健康阈值' },
      { id: 'set-monitor-retention', label: '数据保留' },
      { id: 'set-monitor-targets', label: '监测目标' },
    ],
  },
};

const DEFAULT_FORM = {
  // 拨测
  default_dial_max_tokens: 32,
  dial_interval_min_sec: 5,
  default_dial_concurrency: 1,
  max_dial_concurrency: 50,
  default_ignore_eos: true,
  default_block_size: 16,
  default_warmup_requests: 1,
  min_dial_sample: 30,
  max_inmemory_samples: 200000,
  dial_retention_days: 180,
  // 压测
  max_stress_concurrency: 200,
  max_stress_requests: 100000,
  stress_min_sample: 30,
  stress_group_max_children: 50,
  stress_min_group_requests: 100,
  stress_min_group_sec: 30,
  stress_default_duration_sec: 30,
  compare_diff_pct: 5.0,
  compare_success_pp: 0.5,
  compare_hit_pp: 1.0,
  report_retention_days: 90,
  // 监测
  monitoring_interval_sec: 15,
  raw_retention_days: 7,
  rollup_retention_days: 90,
  monitor_inference_probe_sec: 30,
  monitor_learning_samples: 10,
  monitor_auto_start: false,
  monitor_active_start: '00:00',
  monitor_active_end: '23:59',
  monitor_targets: [],
  // 共享 SLO
  slo: {
    success_rate_min: 95.0,
    ttft_p95_ms: 3000.0,
    tpot_p95_ms: 120.0,
    e2e_p95_ms: 15000.0,
    kv_cache_usage_max: 0.9,
    queue_max: 10,
    consecutive_fail_threshold: 3,
  },
};

function createModuleSettings(moduleKey) {
  const meta = MODULE_META[moduleKey];
  return {
    name: `${moduleKey[0].toUpperCase()}${moduleKey.slice(1)}SettingsView`,
    components: { ConfirmDialog, EmptyState, LoadingBlock, MetricHelp, PageHead, SectionHead, Callout },
    setup() {
      const loading = ref(true);
      const loadError = ref('');
      const saving = ref(false);
      const form = reactive(JSON.parse(JSON.stringify(DEFAULT_FORM)));
      const templates = ref([]);
      const templateForm = reactive({
        name: '',
        kind: 'single',
        description: '',
        config: '{\n  "concurrency": 1,\n  "input_tokens": 512,\n  "max_tokens": 32,\n  "duration_sec": 15\n}',
      });
      const pendingTemplate = ref(null);
      const targets = ref([]);
      const activeSection = ref(meta.sections[0].id);

      function fillForm(s) {
        Object.keys(DEFAULT_FORM).forEach((k) => {
          if (k === 'slo') return;
          if (s[k] !== undefined && s[k] !== null && !(Array.isArray(s[k]) && k !== 'monitor_targets')) {
            if (Array.isArray(s[k])) form[k] = [...s[k]];
            else form[k] = s[k];
          }
        });
        form.monitor_targets = Array.isArray(s.monitor_targets) ? [...s.monitor_targets] : [];
        Object.keys(DEFAULT_FORM.slo).forEach((k) => {
          if (s.default_slo && s.default_slo[k] !== undefined) form.slo[k] = s.default_slo[k];
        });
      }

      async function loadTemplates() {
        if (moduleKey !== 'stress') return;
        try {
          const res = await api.get('/api/templates');
          templates.value = (res && res.items) || [];
        } catch (e) {
          templates.value = [];
        }
      }

      async function load() {
        loading.value = true;
        loadError.value = '';
        try {
          const tasks = [api.get('/api/settings')];
          if (moduleKey === 'monitor') tasks.push(api.get('/api/targets'));
          if (moduleKey === 'stress') tasks.push(api.get('/api/templates'));
          const results = await Promise.allSettled(tasks);
          if (results[0].status !== 'fulfilled') throw results[0].reason;
          fillForm(results[0].value || {});
          if (moduleKey === 'monitor' && results[1] && results[1].status === 'fulfilled') {
            targets.value = (results[1].value && results[1].value.items) || [];
          }
          if (moduleKey === 'stress' && results[1] && results[1].status === 'fulfilled') {
            templates.value = (results[1].value && results[1].value.items) || [];
          }
        } catch (e) {
          loadError.value = errorText(e);
        } finally {
          loading.value = false;
        }
      }

      onMounted(load);

      function toggleWorkday() {}

      function toggleMonitorTarget(id) {
        const idx = form.monitor_targets.indexOf(id);
        if (idx >= 0) form.monitor_targets.splice(idx, 1);
        else form.monitor_targets.push(id);
      }

      function buildPayload() {
        if (moduleKey === 'dial') {
          if (Number(form.default_dial_concurrency) > Number(form.max_dial_concurrency)) {
            toast('默认单轮并发不能大于最大并发上限', 'warn');
            return null;
          }
          return {
            default_dial_max_tokens: Number(form.default_dial_max_tokens),
            dial_interval_min_sec: Number(form.dial_interval_min_sec),
            default_dial_concurrency: Number(form.default_dial_concurrency),
            max_dial_concurrency: Number(form.max_dial_concurrency),
            default_ignore_eos: !!form.default_ignore_eos,
            default_block_size: Number(form.default_block_size),
            default_warmup_requests: Number(form.default_warmup_requests),
            min_dial_sample: Number(form.min_dial_sample),
            max_inmemory_samples: Number(form.max_inmemory_samples),
            dial_retention_days: Number(form.dial_retention_days),
            default_slo: {
              success_rate_min: Number(form.slo.success_rate_min),
              ttft_p95_ms: Number(form.slo.ttft_p95_ms),
              tpot_p95_ms: Number(form.slo.tpot_p95_ms),
              e2e_p95_ms: Number(form.slo.e2e_p95_ms),
              consecutive_fail_threshold: Number(form.slo.consecutive_fail_threshold),
            },
          };
        }
        if (moduleKey === 'stress') {
          return {
            max_stress_concurrency: Number(form.max_stress_concurrency),
            max_stress_requests: Number(form.max_stress_requests),
            stress_min_sample: Number(form.stress_min_sample),
            stress_group_max_children: Number(form.stress_group_max_children),
            stress_min_group_requests: Number(form.stress_min_group_requests),
            stress_min_group_sec: Number(form.stress_min_group_sec),
            stress_default_duration_sec: Number(form.stress_default_duration_sec),
            compare_diff_pct: Number(form.compare_diff_pct),
            compare_success_pp: Number(form.compare_success_pp),
            compare_hit_pp: Number(form.compare_hit_pp),
            report_retention_days: Number(form.report_retention_days),
          };
        }
        if (Number(form.raw_retention_days) > Number(form.rollup_retention_days)) {
          toast('原始样本保留天数不应大于降采样保留天数', 'warn');
          return null;
        }
        return {
          monitoring_interval_sec: Number(form.monitoring_interval_sec),
          raw_retention_days: Number(form.raw_retention_days),
          rollup_retention_days: Number(form.rollup_retention_days),
          monitor_inference_probe_sec: Number(form.monitor_inference_probe_sec),
          monitor_learning_samples: Number(form.monitor_learning_samples),
          monitor_auto_start: !!form.monitor_auto_start,
          monitor_active_start: form.monitor_active_start,
          monitor_active_end: form.monitor_active_end,
          monitor_targets: [...form.monitor_targets],
          default_slo: {
            kv_cache_usage_max: Number(form.slo.kv_cache_usage_max),
            queue_max: Number(form.slo.queue_max),
          },
        };
      }

      async function save() {
        const payload = buildPayload();
        if (!payload) return;
        saving.value = true;
        try {
          const res = await api.put('/api/settings', payload);
          fillForm(res || {});
          toast(`${meta.title}已保存`);
        } catch (e) {
          toast(errorText(e), 'error', 6000);
        } finally {
          saving.value = false;
        }
      }

      async function saveTemplate() {
        let config = null;
        try {
          config = JSON.parse(templateForm.config);
        } catch (e) {
          return toast('模板配置不是合法 JSON', 'error');
        }
        if (!templateForm.name.trim()) return toast('请填写模板名称', 'warn');
        try {
          await api.post('/api/templates', {
            name: templateForm.name.trim(),
            kind: templateForm.kind,
            description: templateForm.description,
            config,
          });
          toast('模板已保存');
          templateForm.name = '';
          templateForm.description = '';
          await loadTemplates();
        } catch (e) {
          toast(errorText(e), 'error', 5000);
        }
      }

      async function confirmDeleteTemplate() {
        const item = pendingTemplate.value;
        if (!item) return;
        pendingTemplate.value = null;
        try {
          await api.del('/api/templates/' + item.id);
          toast('模板已删除');
          await loadTemplates();
        } catch (e) {
          toast(errorText(e), 'error');
        }
      }

      function jumpSection(id) {
        activeSection.value = id;
        const el = document.getElementById(id);
        if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }

      function go(hash) { window.location.hash = hash; }

      const targetOptions = computed(() => targets.value.map((t) => ({ id: t.id, name: t.name || t.id, model: t.model || '' })));

      return {
        meta, WEEKDAYS, loading, loadError, saving, form, templates, templateForm, pendingTemplate,
        targets, targetOptions, activeSection, load, save, saveTemplate, confirmDeleteTemplate,
        jumpSection, toggleMonitorTarget, toggleWorkday, go, metricHelp,
      };
    },
    template: `
  <div class="fade-in settings-page module-settings-page" :class="'module-settings-' + meta.title">
    <PageHead :title="meta.title" :desc="meta.desc">
      <template #actions>
        <button class="btn btn-ghost" @click="go(meta.overviewHash)">{{ meta.overviewLabel }}</button>
        <button class="btn btn-ghost" @click="go(meta.alertHash)">{{ meta.alertLabel }}</button>
        <button class="btn" @click="load" :disabled="saving || loading">重新加载</button>
        <button class="btn btn-primary" @click="save" :disabled="saving || loading">
          <span v-if="saving" class="spinner"></span>{{ saving ? '保存中' : meta.saveLabel }}
        </button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="5" /></div>
    <Callout v-else-if="loadError" tone="bad" title="设置加载失败">
      <div>{{ loadError }}</div>
      <button class="btn btn-sm mt8" @click="load">重试</button>
    </Callout>
    <div v-else class="settings-layout">
      <aside class="settings-toc" aria-label="设置分区导航">
        <div class="settings-toc-title">设置分区</div>
        <button v-for="s in meta.sections" :key="s.id" type="button" class="settings-toc-item"
          :class="{ active: activeSection === s.id }" :aria-current="activeSection === s.id ? 'true' : null"
          @click="jumpSection(s.id)">
          <span class="settings-toc-dot"></span><span>{{ s.label }}</span>
        </button>
        <div class="settings-toc-hint">仅作用于{{ meta.title.replace('设置', '') }}模块</div>
      </aside>
      <div class="settings-body">

      <!-- ================= 拨测设置 ================= -->
      <template v-if="meta.title === '拨测设置'">
        <SectionHead id="set-dial-default" title="默认参数" desc="新增拨测任务时的初始值与并发上限" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-default-max-tokens">默认 max_tokens</label><input id="settings-default-max-tokens" class="input" type="number" min="1" max="8192" aria-label="默认 max_tokens" v-model.number="form.default_dial_max_tokens" /></div>
            <div class="form-row"><label for="settings-default-concurrency">默认单轮并发 <MetricHelp :text="metricHelp.concurrency" /></label><input id="settings-default-concurrency" class="input" type="number" min="1" max="50" aria-label="默认单轮并发" v-model.number="form.default_dial_concurrency" /></div>
            <div class="form-row"><label for="settings-max-concurrency">最大单轮并发</label><input id="settings-max-concurrency" class="input" type="number" min="1" max="50" aria-label="最大单轮并发" v-model.number="form.max_dial_concurrency" /></div>
            <div class="form-row"><label for="settings-dial-interval">周期间隔下限（秒）</label><input id="settings-dial-interval" class="input" type="number" min="5" aria-label="周期间隔下限（秒）" v-model.number="form.dial_interval_min_sec" /></div>
            <div class="form-row"><label for="settings-default-block-size">默认 block 大小</label><input id="settings-default-block-size" class="input" type="number" min="1" max="256" aria-label="默认 block 大小" v-model.number="form.default_block_size" /></div>
            <div class="form-row"><label for="settings-default-warmup">默认预热请求数</label><input id="settings-default-warmup" class="input" type="number" min="0" max="20" aria-label="默认预热请求数" v-model.number="form.default_warmup_requests" /></div>
            <div class="form-row"><label for="settings-min-dial-sample">最小样本量提醒 <MetricHelp :text="'单任务请求数低于该值时标注「样本量不足，分位数仅供参考」；默认 30。'" /></label><input id="settings-min-dial-sample" class="input" type="number" min="1" aria-label="最小样本量提醒" v-model.number="form.min_dial_sample" /></div>
            <div class="form-row"><label for="settings-max-inmemory-samples">全量样本内存上限</label><input id="settings-max-inmemory-samples" class="input" type="number" min="100" aria-label="全量样本内存上限" v-model.number="form.max_inmemory_samples" /></div>
            <div class="form-row" style="justify-content:flex-end">
              <label for="settings-default-ignore-eos">默认 ignore_eos</label>
              <label class="switch"><input id="settings-default-ignore-eos" type="checkbox" aria-label="默认 ignore_eos" v-model="form.default_ignore_eos" /><span class="switch-track"></span><span class="small muted">{{ form.default_ignore_eos ? '开启' : '关闭' }}</span></label>
            </div>
          </div>
        </div>

        <SectionHead id="set-dial-slo" title="SLO 与拨测告警阈值" desc="拨测达标判定与告警触发条件；连续 3 次未达标会自动生成拨测告警" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-slo-success-rate">成功率下限（%）</label><input id="settings-slo-success-rate" class="input" type="number" step="0.1" aria-label="成功率下限（%）" v-model.number="form.slo.success_rate_min" /></div>
            <div class="form-row"><label for="settings-slo-ttft">TTFT P95 上限（ms）</label><input id="settings-slo-ttft" class="input" type="number" aria-label="TTFT P95 上限（ms）" v-model.number="form.slo.ttft_p95_ms" /></div>
            <div class="form-row"><label for="settings-slo-tpot">TPOT P95 上限（ms/token）</label><input id="settings-slo-tpot" class="input" type="number" aria-label="TPOT P95 上限（ms/token）" v-model.number="form.slo.tpot_p95_ms" /></div>
            <div class="form-row"><label for="settings-slo-e2e">E2E P95 上限（ms）</label><input id="settings-slo-e2e" class="input" type="number" aria-label="E2E P95 上限（ms）" v-model.number="form.slo.e2e_p95_ms" /></div>
            <div class="form-row"><label for="settings-slo-fail-threshold">连续未达标阈值（次）</label><input id="settings-slo-fail-threshold" class="input" type="number" min="1" aria-label="连续失败阈值" v-model.number="form.slo.consecutive_fail_threshold" /></div>
          </div>
          <Callout class="mt12" tone="info" title="拨测告警">
            <div>拨测任务连续未达到上述 SLO 时会在 <a href="#/dial-alerts">拨测告警</a> 中生成告警；确认、处理、关闭与静默均在拨测模块内闭环，不影响监测告警。</div>
          </Callout>
        </div>

        <SectionHead id="set-dial-retention" title="数据保留" desc="历史拨测记录的保留天数；超期数据可在系统设置的数据清理中按范围清理" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-dial-retention">拨测记录保留（天）</label><input id="settings-dial-retention" class="input" type="number" min="1" max="3650" aria-label="拨测记录保留（天）" v-model.number="form.dial_retention_days" /></div>
          </div>
        </div>
      </template>

      <!-- ================= 压测设置 ================= -->
      <template v-if="meta.title === '压测设置'">
        <SectionHead id="set-stress-limit" title="压测上限与样本" desc="保护被测服务不被压垮，同时保证分位数与吞吐统计有意义" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-max-stress-concurrency">压测最大并发</label><input id="settings-max-stress-concurrency" class="input" type="number" min="1" max="200" aria-label="压测最大并发" v-model.number="form.max_stress_concurrency" /></div>
            <div class="form-row"><label for="settings-max-stress-requests">单任务最大请求数</label><input id="settings-max-stress-requests" class="input" type="number" min="1" max="100000" aria-label="单任务最大请求数" v-model.number="form.max_stress_requests" /></div>
            <div class="form-row"><label for="settings-stress-min-sample">单任务最小样本量</label><input id="settings-stress-min-sample" class="input" type="number" min="1" aria-label="单任务最小样本量" v-model.number="form.stress_min_sample" /></div>
            <div class="form-row"><label for="settings-stress-duration">压测默认时长（秒）</label><input id="settings-stress-duration" class="input" type="number" min="1" aria-label="压测默认时长（秒）" v-model.number="form.stress_default_duration_sec" /></div>
          </div>
        </div>

        <SectionHead id="set-stress-group" title="任务组规则" desc="参数矩阵（并发 × 输入长度）任务组的子任务数量与最小样本约束" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-stress-group-children">任务组最大子任务数</label><input id="settings-stress-group-children" class="input" type="number" min="1" max="200" aria-label="任务组最大子任务数" v-model.number="form.stress_group_max_children" /></div>
            <div class="form-row"><label for="settings-stress-group-requests">任务组最小请求数</label><input id="settings-stress-group-requests" class="input" type="number" min="1" aria-label="任务组最小请求数" v-model.number="form.stress_min_group_requests" /></div>
            <div class="form-row"><label for="settings-stress-group-seconds">任务组最小样本秒数</label><input id="settings-stress-group-seconds" class="input" type="number" min="1" aria-label="任务组最小样本秒数" v-model.number="form.stress_min_group_sec" /></div>
          </div>
        </div>

        <SectionHead id="set-stress-compare" title="对比分析阈值" desc="压测对比页据此给出「差异明显 / 基本持平」结论；调大阈值可减少噪声误报" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-compare-diff-pct">对比相对差异阈值（%）</label><input id="settings-compare-diff-pct" class="input" type="number" min="0.5" max="100" step="0.5" aria-label="对比相对差异阈值（%）" v-model.number="form.compare_diff_pct" /></div>
            <div class="form-row"><label for="settings-compare-success-pp">对比成功率差异阈值（百分点）</label><input id="settings-compare-success-pp" class="input" type="number" min="0.1" max="100" step="0.1" aria-label="对比成功率差异阈值（百分点）" v-model.number="form.compare_success_pp" /></div>
            <div class="form-row"><label for="settings-compare-hit-pp">对比命中率差异阈值（百分点）</label><input id="settings-compare-hit-pp" class="input" type="number" min="0.1" max="100" step="0.1" aria-label="对比命中率差异阈值（百分点）" v-model.number="form.compare_hit_pp" /></div>
            <div class="form-row"><label for="settings-report-retention">报告文件保留（天）</label><input id="settings-report-retention" class="input" type="number" min="1" max="3650" aria-label="报告文件保留（天）" v-model.number="form.report_retention_days" /></div>
          </div>
          <Callout class="mt12" tone="info" title="对比分析入口">
            <div>在 <a href="#/stress-compare">压测对比</a> 页勾选 2–4 个任务即可查看结论、指标差异与配置差异，并导出 CSV。</div>
          </Callout>
        </div>

        <SectionHead id="set-templates" title="任务模板" desc="内置快速体检 / 容量评估矩阵 / 缓存命中率验证 / 基线对比；自定义模板可在压测页直接套用" />
        <div class="card card-pad mb16">
          <div class="flex-col" style="gap:8px" v-if="templates.length">
            <div v-for="t in templates" :key="t.id" class="flex between" style="gap:10px;border-bottom:1px solid var(--border);padding-bottom:6px">
              <div style="min-width:0">
                <div class="small" style="font-weight:600">{{ t.name }} <span class="badge badge-muted">{{ t.kind === 'group' ? '任务组' : '单任务' }}</span> <span v-if="t.builtin" class="badge badge-info">内置</span></div>
                <div class="small muted">{{ t.description || '无说明' }}</div>
              </div>
              <button v-if="!t.builtin" class="btn btn-sm btn-danger" @click="pendingTemplate = t">删除</button>
            </div>
          </div>
          <EmptyState v-else title="暂无模板" desc="可在此创建自定义模板，创建后可在压测页直接套用。" />
          <div class="form-grid g2 mt16">
            <div class="form-row"><label for="settings-template-name">模板名称</label><input id="settings-template-name" class="input" aria-label="模板名称" v-model="templateForm.name" placeholder="如：夜间容量基线" /></div>
            <div class="form-row"><label for="settings-template-kind">类型</label><select id="settings-template-kind" class="select" aria-label="模板类型" v-model="templateForm.kind"><option value="single">单任务</option><option value="group">任务组</option></select></div>
            <div class="form-row"><label for="settings-template-description">说明</label><input id="settings-template-description" class="input" aria-label="模板说明" v-model="templateForm.description" placeholder="可选" /></div>
            <div class="form-row span-2"><label for="settings-template-config">配置 JSON</label><textarea id="settings-template-config" class="input" rows="5" aria-label="模板配置 JSON" v-model="templateForm.config" style="font-family:Consolas,monospace"></textarea></div>
            <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end"><button class="btn btn-primary btn-sm" @click="saveTemplate">保存自定义模板</button></div>
          </div>
        </div>
      </template>

      <!-- ================= 监测设置 ================= -->
      <template v-if="meta.title === '监测设置'">
        <SectionHead id="set-monitor-run" title="采样与运行" desc="监测采样间隔、活跃时段与学习期；仅在活跃时段内按间隔采样" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-monitor-interval">监测采样间隔（秒）</label><input id="settings-monitor-interval" class="input" type="number" min="5" aria-label="监测采样间隔（秒）" v-model.number="form.monitoring_interval_sec" /></div>
            <div class="form-row"><label for="settings-monitor-probe">监测推理探活间隔（秒，0=关闭）</label><input id="settings-monitor-probe" class="input" type="number" min="0" aria-label="监测推理探活间隔（秒，0=关闭）" v-model.number="form.monitor_inference_probe_sec" /></div>
            <div class="form-row"><label for="settings-monitor-learning">监测学习期样本数</label><input id="settings-monitor-learning" class="input" type="number" min="1" max="1000" aria-label="监测学习期样本数" v-model.number="form.monitor_learning_samples" /></div>
            <div class="form-row"><label>监测活跃时段</label><div class="flex" style="gap:8px;align-items:center"><input class="input" type="time" aria-label="监测活跃时段开始" v-model="form.monitor_active_start" /><span class="muted">至</span><input class="input" type="time" aria-label="监测活跃时段结束" v-model="form.monitor_active_end" /></div></div>
            <div class="form-row" style="justify-content:flex-end">
              <label for="settings-monitor-auto-start">监测自动启动</label>
              <label class="switch"><input id="settings-monitor-auto-start" type="checkbox" aria-label="监测自动启动" v-model="form.monitor_auto_start" /><span class="switch-track"></span><span class="small muted">{{ form.monitor_auto_start ? '开启' : '关闭' }}</span></label>
            </div>
          </div>
        </div>

        <SectionHead id="set-monitor-threshold" title="健康阈值" desc="监测采样超过阈值时产生监测告警；延迟 SLO 阈值沿用拨测设置" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-slo-kv-cache">KV Cache 上限（0–1）</label><input id="settings-slo-kv-cache" class="input" type="number" step="0.05" min="0" max="1" aria-label="KV Cache 上限（0–1）" v-model.number="form.slo.kv_cache_usage_max" /></div>
            <div class="form-row"><label for="settings-slo-queue">队列长度上限</label><input id="settings-slo-queue" class="input" type="number" min="0" aria-label="队列长度上限" v-model.number="form.slo.queue_max" /></div>
          </div>
          <Callout class="mt12" tone="info" title="监测告警">
            <div>离线、状态异常与 KV/排队阈值超限会在 <a href="#/monitor-alerts">监测告警</a> 中生成告警；拨测 SLO 告警在 <a href="#/dial-alerts">拨测告警</a> 中独立处置。</div>
          </Callout>
        </div>

        <SectionHead id="set-monitor-retention" title="数据保留" desc="原始样本与 1 分钟聚合样本的保留天数" />
        <div class="card card-pad mb16">
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-raw-retention">监测原始样本保留（天）</label><input id="settings-raw-retention" class="input" type="number" min="1" aria-label="监测原始样本保留（天）" v-model.number="form.raw_retention_days" /></div>
            <div class="form-row"><label for="settings-rollup-retention">1 分钟聚合保留（天）</label><input id="settings-rollup-retention" class="input" type="number" min="1" aria-label="1 分钟聚合保留（天）" v-model.number="form.rollup_retention_days" /></div>
          </div>
        </div>

        <SectionHead id="set-monitor-targets" title="监测目标" desc="勾选需要常态监测的模型目标；启停监测请到监测总览操作" />
        <div class="card card-pad mb16">
          <EmptyState v-if="!targetOptions.length" title="暂无模型目标" desc="先到模型目标页登记服务，再回来选择监测目标。" />
          <div v-else class="monitor-target-grid">
            <label v-for="t in targetOptions" :key="t.id" class="monitor-target-option">
              <input type="checkbox" :aria-label="'监测目标：' + t.name" :checked="form.monitor_targets.includes(t.id)" @change="toggleMonitorTarget(t.id)" />
              <span class="monitor-target-name">{{ t.name }}</span>
              <span class="small muted mono">{{ t.model }}</span>
            </label>
          </div>
        </div>
      </template>

      </div>
    </div>

    <ConfirmDialog v-if="pendingTemplate" title="删除自定义模板" :message="'确认删除模板「' + pendingTemplate.name + '」？已使用该模板创建的任务不受影响。'"
      confirm-text="删除" danger @confirm="confirmDeleteTemplate" @cancel="pendingTemplate = null" />
  </div>`,
  };
}

export const DialSettingsView = createModuleSettings('dial');
export const StressSettingsView = createModuleSettings('stress');
export const MonitorSettingsView = createModuleSettings('monitor');
