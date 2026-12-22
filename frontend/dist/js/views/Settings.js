const { ref, reactive, computed, onMounted, onUnmounted } = window.Vue;

// 设置页分区导航：页面较长（8 组设置），左侧吸顶目录直达对应分区
const SETTING_SECTIONS = [
  { id: 'set-default', label: '默认参数' },
  { id: 'set-templates', label: '任务模板' },
  { id: 'set-monitor', label: '监测与保留' },
  { id: 'set-notify', label: '告警推送' },
  { id: 'set-backup', label: '备份恢复' },
  { id: 'set-cleanup', label: '清理' },
  { id: 'set-audit', label: '最近操作留痕' },
  { id: 'set-system', label: '系统信息' },
];
import { api } from '../api.js';
import { toast } from '../store.js';
import { ConfirmDialog, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { StBadge, Kpi, PageHead, SectionHead, Callout } from '../ui.js';
import { fmtBytes, fmtDateTime, fmtDuration, slotBadgeClass, errorText, metricHelp } from '../utils.js';

const WEEKDAYS = [
  { v: 0, label: '周一' }, { v: 1, label: '周二' }, { v: 2, label: '周三' }, { v: 3, label: '周四' },
  { v: 4, label: '周五' }, { v: 5, label: '周六' }, { v: 6, label: '周日' },
];

const CLEANUP_SCOPES = [
  { v: 'dials', label: '拨测记录' },
  { v: 'stress', label: '压测任务' },
  { v: 'plan_runs', label: '计划执行历史' },
  { v: 'chat', label: '体验会话' },
  { v: 'reports', label: '报告文件' },
  { v: 'monitor', label: '监测样本' },
  { v: 'monitor_events', label: '已恢复事件' },
];

// 审计动作 → 人话；未收录的动作直接显示原始值，避免看不出记录的是什么
const AUDIT_ACTIONS = {
  'settings.update': '保存设置',
  'target.create': '新建模型目标',
  'target.update': '修改模型目标',
  'target.delete': '删除模型目标',
  'target.clone': '复制模型目标',
  'target.import_create': '导入新建目标',
  'target.import_update': '导入覆盖目标',
  'plan.create': '新建拨测计划',
  'plan.update': '修改拨测计划',
  'plan.delete': '删除拨测计划',
  'plan.pause': '暂停拨测计划',
  'plan.resume': '恢复拨测计划',
  'plan.run_now': '立即执行计划',
  'plan.cancel': '取消计划轮次',
  'strategy.create': '新建拨测策略',
  'strategy.update': '修改拨测策略',
  'strategy.delete': '删除拨测策略',
  'system.export': '导出整包数据',
  'system.restore': '导入恢复数据',
  'system.cleanup': '清理历史数据',
  'incident.create': '新建异常',
  'incident.ack': '认领异常',
  'incident.status': '变更异常状态',
  'incident.verify': '验证异常',
  'incident.silence': '静默异常',
  'notify_channels.save': '保存告警渠道',
  'notify_escalation.save': '保存告警升级',
  'usage.feedback': '提交使用反馈',
};

const AUDIT_OBJECTS = {
  target: '模型目标',
  plan: '拨测计划',
  strategy: '拨测策略',
  settings: '平台设置',
  system: '数据维护',
  incident: '异常',
  notify_channel: '告警渠道',
  usage: '使用分析',
};

export const SettingsView = {
  components: { ConfirmDialog, EmptyState, LoadingBlock, MetricHelp, StBadge, Kpi, PageHead, SectionHead, Callout },
  setup() {
    const loading = ref(true);
    const loadError = ref('');
    const saving = ref(false);
    const backing = ref(false);
    const exporting = ref(false);
    const restoring = ref(false);
    const cleaning = ref(false);
    const info = ref(null);
    const usage = ref(null);
    const backups = ref([]);
    const timeInfo = ref(null);
    const templates = ref([]);
    const auditItems = ref([]);
    const restoreFile = ref(null);
    const restoreInput = ref(null);
    const pendingRestore = ref(false);
    const pendingCleanup = ref(false);
    const pendingTemplate = ref(null);
    const cleanupForm = reactive({ days: 30, scopes: ['dials', 'stress', 'plan_runs', 'chat', 'reports', 'monitor_events'] });
    const templateForm = reactive({ name: '', kind: 'single', description: '', config: '{\n  "concurrency": 1,\n  "input_tokens": 512,\n  "max_tokens": 32,\n  "duration_sec": 15\n}' });
    const form = reactive({
      default_dial_max_tokens: 32,
      dial_interval_min_sec: 5,
      default_dial_concurrency: 1,
      max_dial_concurrency: 50,
      default_ignore_eos: true,
      default_block_size: 16,
      default_warmup_requests: 1,
      monitoring_interval_sec: 15,
      raw_retention_days: 7,
      rollup_retention_days: 90,
      min_dial_sample: 30,
      max_inmemory_samples: 200000,
      max_image_size_mb: 10,
      max_images_per_request: 4,
      max_stress_concurrency: 200,
      max_stress_requests: 100000,
      stress_min_sample: 30,
      stress_group_max_children: 50,
      stress_min_group_requests: 100,
      stress_min_group_sec: 30,
      stress_default_duration_sec: 30,
      compare_diff_pct: 5,
      compare_success_pp: 0.5,
      compare_hit_pp: 1,
      monitor_inference_probe_sec: 30,
      monitor_learning_samples: 10,
      monitor_auto_start: false,
      monitor_active_start: '00:00',
      monitor_active_end: '23:59',
      dial_retention_days: 180,
      report_retention_days: 90,
      work_start: '09:00',
      work_end: '18:00',
      workdays: [0, 1, 2, 3, 4],
      slo: {
        success_rate_min: 95, ttft_p95_ms: 3000, tpot_p95_ms: 120, e2e_p95_ms: 15000,
        kv_cache_usage_max: 0.9, queue_max: 10, consecutive_fail_threshold: 3,
      },
    });

    async function load() {
      loading.value = true;
      loadError.value = '';
      try {
        const [s, sys, bk, tm, tmpl, logs] = await Promise.all([
          api.get('/api/settings'),
          api.get('/api/system/info'),
          api.get('/api/system/backups'),
          api.get('/api/system/time'),
          api.get('/api/templates'),
          api.get('/api/audit?limit=10').catch(() => null),
        ]);
        info.value = sys;
        usage.value = sys.disk_usage || null;
        backups.value = bk.items || [];
        timeInfo.value = tm;
        templates.value = tmpl.items || [];
        auditItems.value = (logs && logs.items) || [];
        Object.assign(form, {
          default_dial_max_tokens: s.default_dial_max_tokens,
          dial_interval_min_sec: s.dial_interval_min_sec,
          default_dial_concurrency: s.default_dial_concurrency,
          max_dial_concurrency: s.max_dial_concurrency,
          default_ignore_eos: s.default_ignore_eos,
          default_block_size: s.default_block_size,
          default_warmup_requests: s.default_warmup_requests,
          monitoring_interval_sec: s.monitoring_interval_sec,
          raw_retention_days: s.raw_retention_days,
          rollup_retention_days: s.rollup_retention_days,
          min_dial_sample: s.min_dial_sample,
          max_inmemory_samples: s.max_inmemory_samples,
          max_image_size_mb: s.max_image_size_mb,
          max_images_per_request: s.max_images_per_request,
          max_stress_concurrency: s.max_stress_concurrency,
          max_stress_requests: s.max_stress_requests,
          stress_min_sample: s.stress_min_sample,
          stress_group_max_children: s.stress_group_max_children,
          stress_min_group_requests: s.stress_min_group_requests,
          stress_min_group_sec: s.stress_min_group_sec,
          stress_default_duration_sec: s.stress_default_duration_sec,
          compare_diff_pct: s.compare_diff_pct,
          compare_success_pp: s.compare_success_pp,
          compare_hit_pp: s.compare_hit_pp,
          monitor_inference_probe_sec: s.monitor_inference_probe_sec,
          monitor_learning_samples: s.monitor_learning_samples,
          monitor_auto_start: s.monitor_auto_start,
          monitor_active_start: s.monitor_active_start,
          monitor_active_end: s.monitor_active_end,
          dial_retention_days: s.dial_retention_days,
          report_retention_days: s.report_retention_days,
          work_start: s.work_start,
          work_end: s.work_end,
          workdays: [...(s.workdays || [0, 1, 2, 3, 4])],
          slo: { ...form.slo, ...(s.default_slo || {}) },
        });
      } catch (e) {
        loadError.value = errorText(e);
      } finally {
        loading.value = false;
      }
    }

    function toggleWorkday(v) {
      const idx = form.workdays.indexOf(v);
      if (idx >= 0) form.workdays.splice(idx, 1);
      else form.workdays.push(v);
      form.workdays.sort();
    }

    async function save() {
      if (!form.workdays.length) return toast('至少选择一个工作日', 'warn');
      saving.value = true;
      try {
        const payload = {
          default_dial_max_tokens: Number(form.default_dial_max_tokens),
          dial_interval_min_sec: Number(form.dial_interval_min_sec),
          default_dial_concurrency: Number(form.default_dial_concurrency),
          max_dial_concurrency: Number(form.max_dial_concurrency),
          default_ignore_eos: !!form.default_ignore_eos,
          default_block_size: Number(form.default_block_size),
          default_warmup_requests: Number(form.default_warmup_requests),
          monitoring_interval_sec: Number(form.monitoring_interval_sec),
          raw_retention_days: Number(form.raw_retention_days),
          rollup_retention_days: Number(form.rollup_retention_days),
          min_dial_sample: Number(form.min_dial_sample),
          max_inmemory_samples: Number(form.max_inmemory_samples),
          max_image_size_mb: Number(form.max_image_size_mb),
          max_images_per_request: Number(form.max_images_per_request),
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
          monitor_inference_probe_sec: Number(form.monitor_inference_probe_sec),
          monitor_learning_samples: Number(form.monitor_learning_samples),
          monitor_auto_start: !!form.monitor_auto_start,
          monitor_active_start: form.monitor_active_start,
          monitor_active_end: form.monitor_active_end,
          dial_retention_days: Number(form.dial_retention_days),
          report_retention_days: Number(form.report_retention_days),
          work_start: form.work_start,
          work_end: form.work_end,
          workdays: [...form.workdays],
          default_slo: {
            success_rate_min: Number(form.slo.success_rate_min),
            ttft_p95_ms: Number(form.slo.ttft_p95_ms),
            tpot_p95_ms: Number(form.slo.tpot_p95_ms),
            e2e_p95_ms: Number(form.slo.e2e_p95_ms),
            kv_cache_usage_max: Number(form.slo.kv_cache_usage_max),
            queue_max: Number(form.slo.queue_max),
            consecutive_fail_threshold: Number(form.slo.consecutive_fail_threshold),
          },
        };
        await api.put('/api/settings', payload);
        toast('设置已保存并即时生效');
        await load();
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      } finally {
        saving.value = false;
      }
    }

    async function backupNow() {
      backing.value = true;
      try {
        const res = await api.post('/api/system/backup');
        toast(`已生成备份：${res.backup.name}（${fmtBytes(res.backup.size_bytes)}）`);
        backups.value = res.items || [];
        const sys = await api.get('/api/system/info');
        info.value = sys;
        usage.value = sys.disk_usage || null;
      } catch (e) {
        toast(errorText(e), 'error');
      } finally {
        backing.value = false;
      }
    }

    async function exportArchive() {
      exporting.value = true;
      try {
        const name = await api.download('/api/system/export?include_images=true', { fallbackName: 'platform-backup.zip' });
        toast('已导出备份包：' + name);
      } catch (e) {
        toast(errorText(e), 'error', 5000);
      } finally {
        exporting.value = false;
      }
    }

    function pickRestore(event) {
      const file = event.target.files && event.target.files[0];
      restoreFile.value = file || null;
      if (file) pendingRestore.value = true;
    }

    async function confirmRestore() {
      if (!restoreFile.value) return;
      restoring.value = true;
      try {
        const fd = new FormData();
        fd.append('file', restoreFile.value);
        const res = await api.postForm('/api/system/restore', fd);
        toast('恢复完成：来自 schema v' + res.restored_from_version + '，已恢复图片 ' + res.images_restored + ' 个', 'success', 6000);
        pendingRestore.value = false;
        restoreFile.value = null;
        await load();
        setTimeout(() => window.location.reload(), 1200);
      } catch (e) {
        toast(errorText(e), 'error', 8000);
      } finally {
        restoring.value = false;
        if (restoreInput.value) restoreInput.value.value = '';
      }
    }

    async function confirmCleanup() {
      cleaning.value = true;
      try {
        const res = await api.post('/api/system/cleanup', { days: Number(cleanupForm.days), scopes: [...cleanupForm.scopes] });
        const parts = Object.entries(res.deleted || {}).map(([k, v]) => `${k}: ${v}`).join('，');
        toast(`清理完成（${res.days} 天前）：${parts}`, 'success', 6000);
        pendingCleanup.value = false;
        await load();
      } catch (e) {
        toast(errorText(e), 'error', 6000);
      } finally {
        cleaning.value = false;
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
        const res = await api.get('/api/templates');
        templates.value = res.items || [];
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
        const res = await api.get('/api/templates');
        templates.value = res.items || [];
      } catch (e) {
        toast(errorText(e), 'error');
      }
    }

    function actionLabel(action) {
      const key = String(action || '');
      return AUDIT_ACTIONS[key] || key || '—';
    }

    function objectLabel(type) {
      const key = String(type || '');
      return AUDIT_OBJECTS[key] || key || '—';
    }

    function fmtAuditTime(item) {
      if (!item) return '—';
      const raw = item.created_at || item.ts || '';
      return fmtDateTime(raw);
    }

    const latestBackup = computed(() => {
      const list = backups.value.filter((b) => b.created_at);
      if (!list.length) return null;
      return list.slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    });

    const sysKpis = computed(() => {
      const i = info.value;
      const u = usage.value;
      const latest = latestBackup.value;
      return [
        {
          label: '运行时长',
          value: i ? fmtDuration(i.uptime_sec) : null,
          unit: '',
          sub: i ? ('schema v' + i.schema_version + ' · ' + i.host + ':' + i.port) : '未提供（系统信息未加载）',
          tone: '',
          tip: '本机服务进程自启动以来的运行时长。',
        },
        {
          label: '数据占用',
          value: i ? fmtBytes(i.data_usage_bytes) : null,
          unit: '',
          sub: u ? ('数据库 ' + fmtBytes(u.db_bytes) + ' · 图片 ' + fmtBytes(u.images_bytes)) : '未提供（占用明细不可用）',
          tone: '',
          tip: '数据目录总占用；明细包含数据库、图片、报告与备份。',
        },
        {
          label: '备份文件',
          value: backups.value.length,
          unit: '个',
          sub: latest ? ('最近 ' + fmtDateTime(latest.created_at)) : '未提供（暂无备份文件）',
          tone: '',
          tip: '数据目录中保留的数据库备份文件数量。',
        },
        {
          label: '运行中监测目标',
          value: i ? (i.monitor_running || []).length : null,
          unit: '个',
          sub: i ? ('拨测计划 ' + (i.plans_count || 0) + ' 个 · 运行中计划拨测 ' + (i.running_plans ?? 0) + ' 个') : '未提供（系统信息未加载）',
          tone: '',
          tip: '当前处于监测运行状态的目标数量。',
        },
      ];
    });

    // ---------------- 告警推送渠道（独立于主设置保存） ----------------
    const channels = ref([]);
    const deliveries = ref([]);
    const channelDraft = reactive({ name: '', type: 'wecom', url: '' });
    // 各类型机器人的获取方式与常见坑：非技术用户照着填即可，避免配完一直失败
    const CHANNEL_GUIDE = {
      wecom: {
        title: '企业微信：群机器人',
        text: '值班群右上角「…」→「群机器人」→「添加机器人」→ 复制 Webhook 地址（域名 qyapi.weixin.qq.com，末尾带 key 参数）。企业微信不需要额外安全设置。',
      },
      dingtalk: {
        title: '钉钉：自定义机器人',
        text: '群设置 →「智能群助手」→「添加机器人」→「自定义」→ 安全设置选「自定义关键词」并填写「异常」。若勾选「加签」，平台无法生成签名，推送会返回 HTTP 403。',
      },
      feishu: {
        title: '飞书：自定义机器人',
        text: '群设置 →「群机器人」→「添加机器人」→「自定义机器人」→ 复制 Webhook 地址；安全设置选「自定义关键词」时请包含「异常」，否则飞书会拒收消息。',
      },
      generic: {
        title: '通用 Webhook',
        text: '任何接受 JSON POST 的地址都可以：正文为 {"msgtype":"text","text":{"content":"…"}}，平台按 2xx 判定成功。自建接收端常用于本机验证。',
      },
    };
    const channelGuide = computed(() => CHANNEL_GUIDE[channelDraft.type] || CHANNEL_GUIDE.generic);
    const CHANNEL_TYPE_LABEL = { wecom: '企业微信', dingtalk: '钉钉', feishu: '飞书', generic: '通用 Webhook' };
    const channelTypeText = (type) => CHANNEL_TYPE_LABEL[type] || type || '—';
    const lastTest = ref(null);
    const ESCALATION_SEVERITIES = [
      { value: 'critical', label: '严重' },
      { value: 'warning', label: '警告' },
      { value: 'info', label: '提示' },
    ];
    const escalation = reactive({
      enabled: false,
      after_minutes: 15,
      repeat_max: 2,
      severities: ['critical'],
      second_after_minutes: 30,
      second_channel_ids: [],
    });
    const savingEscalation = ref(false);

    async function loadNotify() {
      try {
        const [c, d, e] = await Promise.all([
          api.get('/api/notify/channels'),
          api.get('/api/notify/deliveries'),
          api.get('/api/notify/escalation').catch(() => null),
        ]);
        channels.value = c.items || [];
        deliveries.value = d.items || [];
        if (e) {
          escalation.enabled = !!e.enabled;
          escalation.after_minutes = Number(e.after_minutes) || 15;
          escalation.repeat_max = Number(e.repeat_max) || 0;
          escalation.severities = (e.severities || ['critical']).slice();
          escalation.second_after_minutes = Number(e.second_after_minutes) || 30;
          escalation.second_channel_ids = (e.second_channel_ids || []).slice();
        }
      } catch (e) { /* 通知配置不可用不应阻断设置页 */ }
    }

    async function saveEscalation() {
      savingEscalation.value = true;
      try {
        const res = await api.put('/api/notify/escalation', {
          enabled: escalation.enabled,
          after_minutes: escalation.after_minutes,
          repeat_max: escalation.repeat_max,
          severities: escalation.severities.slice(),
          second_after_minutes: escalation.second_after_minutes,
          second_channel_ids: escalation.second_channel_ids.slice(),
        });
        escalation.enabled = !!res.enabled;
        escalation.after_minutes = Number(res.after_minutes) || 15;
        escalation.repeat_max = Number(res.repeat_max) || 0;
        escalation.severities = (res.severities || []).slice();
        escalation.second_after_minutes = Number(res.second_after_minutes) || 30;
        escalation.second_channel_ids = (res.second_channel_ids || []).slice();
        toast('升级配置已保存');
      } catch (e) {
        toast(errorText(e), 'warn');
      } finally {
        savingEscalation.value = false;
      }
    }

    async function persistChannels(list) {
      try {
        const res = await api.put('/api/notify/channels', { channels: list });
        channels.value = res.items || [];
        return true;
      } catch (e) {
        toast(errorText(e), 'warn');
        return false;
      }
    }

    async function addChannel() {
      const name = String(channelDraft.name || '').trim();
      const url = String(channelDraft.url || '').trim();
      if (!name || !url) return toast('请填写渠道名称与 Webhook 地址', 'warn');
      const ok = await persistChannels([
        ...channels.value.map((c) => ({ ...c })),
        { name, type: channelDraft.type, url, enabled: true, events: [] },
      ]);
      if (ok) {
        channelDraft.name = '';
        channelDraft.url = '';
        toast('通知渠道已保存');
      }
    }

    async function removeChannel(id) {
      const ok = await persistChannels(channels.value.filter((c) => c.id !== id).map((c) => ({ ...c })));
      if (ok) toast('渠道已移除');
    }

    async function toggleChannel(item) {
      await persistChannels(channels.value.map((c) => ({ ...c, enabled: c.id === item.id ? !c.enabled : c.enabled })));
    }

    // 把后端错误翻译成能照着改的建议，而不是甩一个 HTTP 状态码
    function testFailureHint(raw) {
      const text = String(raw || '').toUpperCase();
      if (text.includes('403')) return '对方拒绝了这次推送：钉钉/飞书若开启「加签」或关键词不匹配会返回 403，请把安全设置改成「自定义关键词」并包含「异常」。';
      if (text.includes('404')) return '地址路径不对：请确认复制的是完整 Webhook 地址（含 key 或 token 部分），不要漏掉尾部参数。';
      if (text.includes('400')) return '对方拒收消息格式：多为关键词或安全设置不匹配，请在机器人安全设置里加入关键词「异常」。';
      if (text.includes('TIMEOUT') || text.includes('CONNECT')) return '连不上对方服务器：本机可能断网，或该地址需要代理（平台固定不走系统代理）。';
      if (text) return `对方返回 ${raw}，请核对地址与机器人的安全设置。`;
      return '没有收到响应，请核对 Webhook 地址是否完整。';
    }

    async function testChannel(id) {
      const item = channels.value.find((c) => c.id === id);
      const name = item ? item.name : id;
      try {
        const res = await api.post('/api/notify/test', { channel_id: id });
        lastTest.value = res.ok
          ? { name, ok: true, text: '测试消息已送达，该渠道可用。' }
          : { name, ok: false, text: testFailureHint(res.error) };
        toast(res.ok ? '测试消息已投递' : '投递失败，下方有原因与建议', res.ok ? 'ok' : 'warn');
        await loadNotify();
      } catch (e) {
        lastTest.value = { name, ok: false, text: errorText(e) };
        toast(errorText(e), 'warn');
      }
    }

    const activeSection = ref(SETTING_SECTIONS[0].id);
    function updateActiveSection() {
      // 滚到页面底部时最后一组无法顶到吸顶线，直接高亮最后一组
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        activeSection.value = SETTING_SECTIONS[SETTING_SECTIONS.length - 1].id;
        return;
      }
      let current = SETTING_SECTIONS[0].id;
      for (const s of SETTING_SECTIONS) {
        const el = document.getElementById(s.id);
        if (!el) continue;
        // 页面由窗口滚动：分组标题越过顶栏 + 吸顶目录（约 140px）即切换当前项
        if (el.getBoundingClientRect().top <= 140) current = s.id; else break;
      }
      activeSection.value = current;
    }
    function jumpSection(id) {
      const el = document.getElementById(id);
      if (!el) return;
      activeSection.value = id;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    onMounted(() => {
      load(); loadNotify();
      window.addEventListener('scroll', updateActiveSection, { passive: true });
      updateActiveSection();
    });
    onUnmounted(() => {
      window.removeEventListener('scroll', updateActiveSection);
    });
    return {
      SETTING_SECTIONS, activeSection, jumpSection,
      loading, loadError, saving, backing, exporting, restoring, cleaning, info, usage, backups, timeInfo, templates,
      auditItems, actionLabel, objectLabel, fmtAuditTime,
      restoreFile, restoreInput, pendingRestore, pendingCleanup, pendingTemplate, cleanupForm, templateForm, form,
      WEEKDAYS, CLEANUP_SCOPES, sysKpis, latestBackup,
      load, save, backupNow, exportArchive, pickRestore, confirmRestore, confirmCleanup, saveTemplate, confirmDeleteTemplate,
      toggleWorkday, fmtBytes, fmtDateTime, fmtDuration, slotBadgeClass, metricHelp,
      channels, deliveries, channelDraft, addChannel, removeChannel, toggleChannel, testChannel, loadNotify, channelGuide, lastTest, channelTypeText,
      ESCALATION_SEVERITIES, escalation, savingEscalation, saveEscalation,
    };
  },
  template: `
  <div class="fade-in settings-page">
    <PageHead title="设置" desc="修改下列默认参数后点击保存即时生效（端口仅可在启动前通过配置修改，运行期只读）。危险操作集中在红色区域并需二次确认。">
      <template #actions>
        <button class="btn" @click="load" :disabled="saving || loading">重新加载</button>
        <button class="btn btn-primary" @click="save" :disabled="saving || loading">
          <span v-if="saving" class="spinner"></span>{{ saving ? '保存中' : '保存全部设置' }}
        </button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="5" /></div>
    <Callout v-else-if="loadError" tone="bad" title="设置加载失败">
      <div>{{ loadError }}</div>
      <div class="mt8">建议：确认本机服务仍在运行后重试；若持续失败请刷新页面。</div>
      <button class="btn btn-sm mt8" @click="load">重试</button>
    </Callout>
    <template v-else>
      <div class="kpi-grid mb8">
        <Kpi v-for="k in sysKpis" :key="k.label" v-bind="k" />
      </div>
      <div class="small muted mb16">口径：以上为本机服务实时状态；「—」表示该项暂不可用，不等于 0。</div>

      <div class="settings-layout">
        <aside class="settings-toc" aria-label="设置分区导航">
          <div class="settings-toc-title">设置分区</div>
          <button v-for="s in SETTING_SECTIONS" :key="s.id" type="button" class="settings-toc-item"
            :class="{ active: activeSection === s.id }" :aria-current="activeSection === s.id ? 'true' : null"
            @click="jumpSection(s.id)">
            <span class="settings-toc-dot"></span><span>{{ s.label }}</span>
          </button>
          <div class="settings-toc-hint">共 {{ SETTING_SECTIONS.length }} 组 · 点击跳转</div>
        </aside>
      <div class="settings-body">

      <SectionHead id="set-default" title="默认参数" desc="拨测、压测与时间日历的默认值与上限，保存后即时生效" />
      <div class="grid g2 mb16" style="align-items:start">
        <div class="card card-pad">
          <SectionHead title="拨测默认值" desc="新增拨测表单的初始值" />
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

        <div class="card card-pad">
          <SectionHead title="时间日历与工作时段" desc="本地时间判定，优先级：节假日 → 特殊工作日/调休 → 工作日+工作时段 → 非工作时段" />
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-work-start">工作时段开始</label><input id="settings-work-start" class="input" type="time" aria-label="工作时段开始" v-model="form.work_start" /></div>
            <div class="form-row"><label for="settings-work-end">工作时段结束</label><input id="settings-work-end" class="input" type="time" aria-label="工作时段结束" v-model="form.work_end" /></div>
            <div class="form-row span-2">
              <label>当前时间标签</label>
              <div style="min-height:38px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <span v-if="timeInfo" class="badge" :class="slotBadgeClass(timeInfo.time_slot)">{{ timeInfo.time_slot }}</span>
                <span v-if="timeInfo" class="small muted">下次切换 {{ fmtDuration(timeInfo.next_switch_in_sec) }} 后</span>
                <span v-else class="muted small">— 未提供</span>
              </div>
            </div>
            <div class="form-row span-2">
              <label>工作日</label>
              <div class="flex flex-wrap" style="gap:10px;min-height:38px;align-items:center">
                <label v-for="d in WEEKDAYS" :key="d.v" class="flex" style="cursor:pointer;gap:5px">
                  <input type="checkbox" :aria-label="'工作日：' + d.label" :value="d.v" :checked="form.workdays.includes(d.v)" @change="toggleWorkday(d.v)" />{{ d.label }}
                </label>
              </div>
            </div>
          </div>
        </div>

        <div class="card card-pad">
          <SectionHead title="默认 SLO 与健康阈值" desc="用于新目标默认值、趋势参考线与后续健康评分" />
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-slo-success-rate">成功率下限（%）</label><input id="settings-slo-success-rate" class="input" type="number" step="0.1" aria-label="成功率下限（%）" v-model.number="form.slo.success_rate_min" /></div>
            <div class="form-row"><label for="settings-slo-ttft">TTFT P95 上限（ms）</label><input id="settings-slo-ttft" class="input" type="number" aria-label="TTFT P95 上限（ms）" v-model.number="form.slo.ttft_p95_ms" /></div>
            <div class="form-row"><label for="settings-slo-tpot">TPOT P95 上限（ms/token）</label><input id="settings-slo-tpot" class="input" type="number" aria-label="TPOT P95 上限（ms/token）" v-model.number="form.slo.tpot_p95_ms" /></div>
            <div class="form-row"><label for="settings-slo-e2e">E2E P95 上限（ms）</label><input id="settings-slo-e2e" class="input" type="number" aria-label="E2E P95 上限（ms）" v-model.number="form.slo.e2e_p95_ms" /></div>
            <div class="form-row"><label for="settings-slo-kv-cache">KV Cache 上限（0–1）</label><input id="settings-slo-kv-cache" class="input" type="number" step="0.05" aria-label="KV Cache 上限（0–1）" v-model.number="form.slo.kv_cache_usage_max" /></div>
            <div class="form-row"><label for="settings-slo-queue">队列长度上限</label><input id="settings-slo-queue" class="input" type="number" aria-label="队列长度上限" v-model.number="form.slo.queue_max" /></div>
            <div class="form-row"><label for="settings-slo-fail-threshold">连续失败阈值</label><input id="settings-slo-fail-threshold" class="input" type="number" aria-label="连续失败阈值" v-model.number="form.slo.consecutive_fail_threshold" /></div>
          </div>
        </div>

        <div class="card card-pad">
          <SectionHead title="压测与图片上限" desc="压测上限、最小样本量与图片限制即时生效" />
          <div class="form-grid g2">
            <div class="form-row"><label for="settings-max-stress-concurrency">压测最大并发</label><input id="settings-max-stress-concurrency" class="input" type="number" min="1" max="200" aria-label="压测最大并发" v-model.number="form.max_stress_concurrency" /></div>
            <div class="form-row"><label for="settings-max-stress-requests">单任务最大请求数</label><input id="settings-max-stress-requests" class="input" type="number" min="1" max="100000" aria-label="单任务最大请求数" v-model.number="form.max_stress_requests" /></div>
            <div class="form-row"><label for="settings-stress-min-sample">单任务最小样本量</label><input id="settings-stress-min-sample" class="input" type="number" min="1" aria-label="单任务最小样本量" v-model.number="form.stress_min_sample" /></div>
            <div class="form-row"><label for="settings-stress-duration">压测默认时长（秒）</label><input id="settings-stress-duration" class="input" type="number" min="1" aria-label="压测默认时长（秒）" v-model.number="form.stress_default_duration_sec" /></div>
            <div class="form-row"><label for="settings-stress-group-children">任务组最大子任务数</label><input id="settings-stress-group-children" class="input" type="number" min="1" max="200" aria-label="任务组最大子任务数" v-model.number="form.stress_group_max_children" /></div>
            <div class="form-row"><label for="settings-stress-group-requests">任务组最小请求数</label><input id="settings-stress-group-requests" class="input" type="number" min="1" aria-label="任务组最小请求数" v-model.number="form.stress_min_group_requests" /></div>
            <div class="form-row"><label for="settings-stress-group-seconds">任务组最小样本秒数</label><input id="settings-stress-group-seconds" class="input" type="number" min="1" aria-label="任务组最小样本秒数" v-model.number="form.stress_min_group_sec" /></div>
            <div class="form-row"><label for="settings-compare-diff-pct">对比相对差异阈值（%）</label><input id="settings-compare-diff-pct" class="input" type="number" min="0.5" max="100" step="0.5" aria-label="对比相对差异阈值（%）" v-model.number="form.compare_diff_pct" /></div>
            <div class="form-row"><label for="settings-compare-success-pp">对比成功率差异阈值（百分点）</label><input id="settings-compare-success-pp" class="input" type="number" min="0.1" max="100" step="0.1" aria-label="对比成功率差异阈值（百分点）" v-model.number="form.compare_success_pp" /></div>
            <div class="form-row"><label for="settings-compare-hit-pp">对比命中率差异阈值（百分点）</label><input id="settings-compare-hit-pp" class="input" type="number" min="0.1" max="100" step="0.1" aria-label="对比命中率差异阈值（百分点）" v-model.number="form.compare_hit_pp" /></div>
            <div class="form-row"><label for="settings-max-image-size">单张图片上限（MB）</label><input id="settings-max-image-size" class="input" type="number" min="1" max="100" aria-label="单张图片上限（MB）" v-model.number="form.max_image_size_mb" /></div>
            <div class="form-row"><label for="settings-max-images-request">单请求图片数上限</label><input id="settings-max-images-request" class="input" type="number" min="1" max="4" aria-label="单请求图片数上限" v-model.number="form.max_images_per_request" /></div>
          </div>
        </div>
      </div>

      <div class="card card-pad mb16">
        <SectionHead id="set-templates" title="任务模板" desc="内置快速体检 / 容量评估矩阵 / 缓存命中率验证 / 基线对比；自定义模板可在压测页直接套用" />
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

      <SectionHead id="set-monitor" title="监测与保留" desc="监测采样、保留期与活跃时段；原始/降采样保留期由监测中心按配置生效" />
      <div class="card card-pad mb16">
        <div class="form-grid g2">
          <div class="form-row"><label for="settings-monitor-interval">监测采样间隔（秒）</label><input id="settings-monitor-interval" class="input" type="number" min="5" aria-label="监测采样间隔（秒）" v-model.number="form.monitoring_interval_sec" /></div>
          <div class="form-row"><label for="settings-raw-retention">监测原始样本保留（天）</label><input id="settings-raw-retention" class="input" type="number" min="1" aria-label="监测原始样本保留（天）" v-model.number="form.raw_retention_days" /></div>
          <div class="form-row"><label for="settings-rollup-retention">1 分钟聚合保留（天）</label><input id="settings-rollup-retention" class="input" type="number" min="1" aria-label="1 分钟聚合保留（天）" v-model.number="form.rollup_retention_days" /></div>
          <div class="form-row"><label for="settings-monitor-probe">监测推理探活间隔（秒，0=关闭）</label><input id="settings-monitor-probe" class="input" type="number" min="0" aria-label="监测推理探活间隔（秒，0=关闭）" v-model.number="form.monitor_inference_probe_sec" /></div>
          <div class="form-row"><label for="settings-monitor-learning">监测学习期样本数</label><input id="settings-monitor-learning" class="input" type="number" min="1" max="1000" aria-label="监测学习期样本数" v-model.number="form.monitor_learning_samples" /></div>
          <div class="form-row"><label>监测活跃时段</label><div class="flex" style="gap:8px;align-items:center"><input class="input" type="time" aria-label="监测活跃时段开始" v-model="form.monitor_active_start" /><span class="muted">至</span><input class="input" type="time" aria-label="监测活跃时段结束" v-model="form.monitor_active_end" /></div></div>
          <div class="form-row"><label for="settings-dial-retention">拨测记录保留（天）</label><input id="settings-dial-retention" class="input" type="number" min="1" aria-label="拨测记录保留（天）" v-model.number="form.dial_retention_days" /></div>
          <div class="form-row"><label for="settings-report-retention">报告文件保留（天）</label><input id="settings-report-retention" class="input" type="number" min="1" aria-label="报告文件保留（天）" v-model.number="form.report_retention_days" /></div>
          <div class="form-row" style="justify-content:flex-end">
            <label for="settings-monitor-auto-start">监测自动启动</label>
            <label class="switch"><input id="settings-monitor-auto-start" type="checkbox" aria-label="监测自动启动" v-model="form.monitor_auto_start" /><span class="switch-track"></span><span class="small muted">{{ form.monitor_auto_start ? '开启' : '关闭' }}</span></label>
          </div>
        </div>
      </div>

      <SectionHead id="set-notify" title="告警推送" desc="Webhook 渠道（企业微信/钉钉/飞书/通用）；地址含密钥，页面仅显示掩码。异常认领与状态变更时自动推送">
        <template #actions>
          <button class="btn btn-sm btn-ghost" @click="loadNotify">刷新投递记录</button>
        </template>
      </SectionHead>
      <div class="card card-pad mb16">
        <EmptyState v-if="!channels.length" title="尚未配置通知渠道" desc="添加一个 Webhook 地址后，异常认领与状态变更会自动推送到值班群。" />
        <div v-else class="table-wrap mb12">
          <table class="table dense">
            <thead><tr><th>渠道</th><th>类型</th><th>地址</th><th>状态</th><th class="num">操作</th></tr></thead>
            <tbody>
              <tr v-for="c in channels" :key="c.id">
                <td class="cell-strong">{{ c.name }}</td>
                <td class="small">{{ channelTypeText(c.type) }}</td>
                <td class="small mono">{{ c.url }}</td>
                <td><StBadge :status="c.enabled ? 'ok' : 'idle'" :label="c.enabled ? '启用' : '停用'" /></td>
                <td class="num nowrap">
                  <button class="btn btn-sm" @click="testChannel(c.id)">测试</button>
                  <button class="btn btn-sm" @click="toggleChannel(c)">{{ c.enabled ? '停用' : '启用' }}</button>
                  <button class="btn btn-sm" @click="removeChannel(c.id)">删除</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="form-grid g2">
          <div class="form-row"><label for="notify-name">渠道名称</label><input id="notify-name" class="input" v-model="channelDraft.name" placeholder="如：值班群" /></div>
          <div class="form-row"><label for="notify-type">渠道类型</label><select id="notify-type" class="input" v-model="channelDraft.type"><option value="wecom">企业微信</option><option value="dingtalk">钉钉</option><option value="feishu">飞书</option><option value="generic">通用 Webhook</option></select></div>
          <div class="form-row span-2"><label for="notify-url">Webhook 地址（仅支持 http 或 https）</label><input id="notify-url" class="input mono" v-model="channelDraft.url" placeholder="填入机器人 Webhook 地址" /></div>
          <div class="form-row span-2"><Callout :title="channelGuide.title">{{ channelGuide.text }}</Callout></div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end"><button class="btn btn-primary btn-sm" @click="addChannel">添加渠道</button></div>
        </div>
        <div v-if="lastTest" class="small" style="margin-top:8px">
          <StBadge :status="lastTest.ok ? 'ok' : 'warn'" :label="lastTest.ok ? '测试成功' : '测试失败'" />
          <span class="muted"> {{ lastTest.name }}：{{ lastTest.text }}</span>
        </div>
        <div v-if="deliveries.length" class="small muted" style="margin-top:8px">
          <div>最近投递（最新在上）：</div>
          <div v-for="d in deliveries.slice(0, 3)" :key="d.at + d.channel_name + d.event">
            {{ fmtDateTime(d.at) }} · {{ d.channel_name }} · {{ d.event }} · {{ d.ok ? '成功' : '失败：' + (d.error || '未知原因') }}
          </div>
        </div>

        <div class="section-head" style="margin-top:16px">
          <div>
            <div class="section-title">超时升级</div>
            <div class="section-desc">未认领的异常超过设定时长后自动再次推送；默认关闭，已认领、进行中与静默中的异常不升级。</div>
          </div>
        </div>
        <div class="form-grid g2">
          <div class="form-row" style="justify-content:flex-end">
            <label for="notify-escalation-enabled">开启超时升级</label>
            <label class="switch">
              <input id="notify-escalation-enabled" type="checkbox" aria-label="开启超时升级" v-model="escalation.enabled" />
              <span class="switch-track"></span><span class="small muted">{{ escalation.enabled ? '开启' : '关闭' }}</span>
            </label>
          </div>
          <div class="form-row"><label for="notify-escalation-after">超时时长（分钟）</label><input id="notify-escalation-after" class="input" type="number" min="5" max="1440" aria-label="超时时长（分钟）" v-model.number="escalation.after_minutes" /></div>
          <div class="form-row"><label for="notify-escalation-repeat">最多升级次数</label><input id="notify-escalation-repeat" class="input" type="number" min="0" max="5" aria-label="最多升级次数" v-model.number="escalation.repeat_max" /></div>
          <div class="form-row">
            <label>升级的严重度</label>
            <div class="flex flex-wrap" style="gap:12px;align-items:center;min-height:38px">
              <label v-for="s in ESCALATION_SEVERITIES" :key="s.value" class="small flex" style="gap:6px;align-items:center">
                <input type="checkbox" :value="s.value" v-model="escalation.severities" />{{ s.label }}
              </label>
            </div>
          </div>
          <div class="form-row"><label for="notify-escalation-second-after">第二级等待（分钟）</label><input id="notify-escalation-second-after" class="input" type="number" min="5" max="2880" aria-label="第二级等待（分钟）" v-model.number="escalation.second_after_minutes" /></div>
          <div class="form-row">
            <label>第二级升级渠道</label>
            <div class="flex flex-wrap" style="gap:12px;align-items:center;min-height:38px">
              <label v-for="c in channels" :key="c.id" class="small flex" style="gap:6px;align-items:center">
                <input type="checkbox" :value="c.id" v-model="escalation.second_channel_ids" />{{ c.name }}
              </label>
              <span v-if="!channels.length" class="small muted">先在上方添加渠道后才能选择</span>
            </div>
          </div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end">
            <button class="btn btn-primary btn-sm" @click="saveEscalation" :disabled="savingEscalation">
              <span v-if="savingEscalation" class="spinner"></span>保存升级配置
            </button>
          </div>
        </div>
        <div class="small muted mt8">一级升级沿用「新开告警」订阅；开启第二级后，仍未认领的异常到点会只推送到你勾选的渠道（建议填负责人/值班长），且只推一次。投递记录中事件显示为 escalate / escalate2。</div>
      </div>

      <SectionHead id="set-backup" title="备份恢复" desc="备份使用 SQLite Online Backup API；整包导出包含数据库与图片库，可在同版本平台导入恢复" />
      <div class="card card-pad mb16">
        <div class="flex between flex-wrap mb12" style="gap:10px">
          <div class="flex flex-wrap" style="gap:10px">
            <button class="btn btn-sm btn-primary" @click="backupNow" :disabled="backing"><span v-if="backing" class="spinner"></span>{{ backing ? '备份中' : '立即备份' }}</button>
            <button class="btn btn-sm" @click="exportArchive" :disabled="exporting"><span v-if="exporting" class="spinner"></span>{{ exporting ? '导出中' : '导出整包（DB+图片）' }}</button>
          </div>
          <span class="small muted" v-if="restoreFile">已选择：{{ restoreFile.name }}</span>
        </div>

        <Callout v-if="info && info.startup_backup && info.startup_backup.error" tone="warn" title="启动自动备份失败" class="mb12">{{ info.startup_backup.error }}</Callout>
        <Callout v-else-if="info && info.startup_backup && info.startup_backup.created && info.startup_backup.created.length" tone="info" title="本次启动已自动备份" class="mb12">{{ info.startup_backup.created.join('、') }}</Callout>

        <div class="table-wrap" style="max-height:210px;overflow-y:auto" v-if="backups.length">
          <table class="table dense">
            <thead><tr><th>文件名</th><th class="num">大小</th><th>时间</th></tr></thead>
            <tbody>
              <tr v-for="b in backups" :key="b.name">
                <td class="mono small">{{ b.name }}</td>
                <td class="num small">{{ fmtBytes(b.size_bytes) }}</td>
                <td class="small muted nowrap">{{ fmtDateTime(b.created_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <EmptyState v-else title="暂无备份文件" desc="点击「立即备份」生成一份数据库备份。" />

        <div style="margin-top:16px;padding:14px;border:1px solid var(--st-bad-line);border-radius:12px;background:var(--st-bad-bg)">
          <div class="flex between flex-wrap" style="gap:10px;align-items:center">
            <div style="min-width:0">
              <div style="font-weight:700;color:var(--st-bad)">导入恢复（危险操作）</div>
              <div class="small" style="color:#7f1d1d;line-height:1.6">将使用备份包覆盖当前数据库与图片库，恢复前会自动生成 pre-restore 备份；需确保没有运行中的压测、监测或计划任务。</div>
            </div>
            <label class="btn btn-sm btn-danger-solid" style="cursor:pointer">
              <input ref="restoreInput" type="file" accept=".zip" aria-label="选择导入恢复备份包" style="display:none" @change="pickRestore" />
              导入恢复…
            </label>
          </div>
        </div>
      </div>

      <SectionHead id="set-cleanup" title="清理" desc="清理前自动备份；监测原始样本与 1 分钟聚合按各自保留期清理，未过期事件保留" />
      <div class="card card-pad mb16" style="border-color:var(--st-bad-line)">
        <Callout tone="bad" title="危险操作：删除的数据无法恢复" class="mb12">
          将删除所选范围内指定天数之前的数据，并在清理前自动备份；执行前请确认范围与天数。
        </Callout>
        <div class="form-grid g2">
          <div class="form-row"><label for="settings-cleanup-days">清理该天数之前的数据</label><input id="settings-cleanup-days" class="input" type="number" min="1" max="3650" aria-label="清理该天数之前的数据" v-model.number="cleanupForm.days" /></div>
          <div class="form-row span-2">
            <label>清理范围</label>
            <div class="flex flex-wrap" style="gap:12px;min-height:38px;align-items:center">
              <label v-for="s in CLEANUP_SCOPES" :key="s.v" class="flex" style="gap:5px;cursor:pointer"><input type="checkbox" :aria-label="'清理范围：' + s.label" :value="s.v" v-model="cleanupForm.scopes" />{{ s.label }}</label>
            </div>
          </div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end">
            <button class="btn btn-danger-solid btn-sm" @click="pendingCleanup = true" :disabled="cleaning || !cleanupForm.scopes.length">
              <span v-if="cleaning" class="spinner"></span>执行清理
            </button>
          </div>
        </div>
      </div>

      <SectionHead id="set-audit" title="最近操作留痕" desc="记录设置保存、模型目标与拨测计划变更、数据导出/恢复/清理等关键动作；只保存在本机数据库">
        <template #actions><span class="small muted">最近 {{ auditItems.length }} 条</span></template>
      </SectionHead>
      <div class="card card-pad mb16">
        <EmptyState v-if="!auditItems.length" title="暂无操作记录" desc="保存设置、修改拨测计划或执行数据维护后，会在这里留下记录。" />
        <div v-else class="table-wrap">
          <table class="table dense">
            <thead><tr><th>时间</th><th>操作</th><th>对象</th><th>操作者</th></tr></thead>
            <tbody>
              <tr v-for="a in auditItems" :key="a.id">
                <td class="num nowrap small">{{ fmtAuditTime(a) }}</td>
                <td class="cell-strong">{{ actionLabel(a.action) }}</td>
                <td class="small">{{ objectLabel(a.object_type) }}<span class="muted" v-if="a.object_id"> · {{ a.object_id }}</span></td>
                <td class="small muted">{{ a.actor || 'local' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <SectionHead id="set-system" title="系统信息" desc="本机服务状态、数据目录与离线约束" />
      <div class="grid g2" style="align-items:start">
        <div class="card card-pad">
          <SectionHead title="运行信息" desc="本机服务状态与数据目录">
            <template #actions>
              <StBadge status="ok" label="运行中" />
            </template>
          </SectionHead>
          <div class="kv-list" style="grid-template-columns:1fr" v-if="info">
            <div class="kv"><span class="kv-k">版本</span><span class="kv-v mono">{{ info.version }}</span></div>
            <div class="kv"><span class="kv-k">监听地址</span><span class="kv-v mono">{{ info.host }}:{{ info.port }}（仅回环）</span></div>
            <div class="kv"><span class="kv-k">数据目录</span><span class="kv-v mono" style="white-space:normal;word-break:break-all">{{ info.data_dir }}</span></div>
            <div class="kv"><span class="kv-k">数据结构版本</span><span class="kv-v mono">schema v{{ info.schema_version }}</span></div>
            <div class="kv"><span class="kv-k">数据占用</span><span class="kv-v mono">{{ fmtBytes(info.data_usage_bytes) }}</span></div>
            <div class="kv" v-if="usage"><span class="kv-k">占用明细</span><span class="kv-v small mono" style="white-space:normal">数据库 {{ fmtBytes(usage.db_bytes) }} · 图片 {{ fmtBytes(usage.images_bytes) }} · 报告 {{ fmtBytes(usage.reports_bytes) }} · 备份 {{ fmtBytes(usage.backups_bytes) }}</span></div>
            <div class="kv"><span class="kv-k">运行时长</span><span class="kv-v mono">{{ fmtDuration(info.uptime_sec) }}</span></div>
            <div class="kv"><span class="kv-k">运行中监测目标</span><span class="kv-v mono">{{ (info.monitor_running || []).length }} 个</span></div>
            <div class="kv"><span class="kv-k">拨测计划</span><span class="kv-v mono">{{ info.plans_count || 0 }} 个</span></div>
            <div class="kv"><span class="kv-k">运行中计划拨测</span><span class="kv-v mono">{{ info.running_plans ?? 0 }} 个</span></div>
            <div class="kv"><span class="kv-k">实例标识</span><span class="kv-v mono">{{ info.instance_id }}</span></div>
          </div>
          <EmptyState v-else title="暂无系统信息" desc="系统信息加载失败或暂不可用，可点击「重新加载」重试。" />
        </div>

        <div class="card card-pad">
          <SectionHead title="本机安全与离线约束" desc="面向内网单机部署的轻量防护" />
          <div class="flex-col" style="gap:9px">
            <Callout tone="info">仅监听 <b>127.0.0.1</b>；配置为非回环地址将启动失败。所有请求校验 Host 头（仅允许 127.0.0.1 / localhost），写操作需携带启动时生成的本地令牌。</Callout>
            <Callout tone="info">前端资源、字体、图表库全部本地打包，运行期无 CDN / 遥测 / 外部接口请求；访问目标服务忽略 HTTP_PROXY。</Callout>
            <Callout tone="info">时间戳统一以本地时间（naive ISO8601）存储；API Key 仅保存在本机 SQLite，展示、日志、报告与导出默认脱敏。</Callout>
            <Callout tone="warn" title="单进程运行约束">单进程单 worker 运行（压测互斥、周期调度与熔断状态保存在进程内存）；请勿使用多 worker 或 reload 模式启动。</Callout>
          </div>
        </div>
      </div>

      </div>
      </div>
      <div class="save-bar"><div class="small muted">修改后点击保存，参数即时生效</div><div class="save-bar-actions"><button class="btn" @click="load" :disabled="saving || loading">重新加载</button><button class="btn btn-primary" @click="save" :disabled="saving || loading">{{ saving ? '保存中' : '保存全部设置' }}</button></div></div>
    </template>

    <ConfirmDialog
      v-if="pendingRestore"
      title="导入恢复数据库"
      :message="'将使用备份包「' + (restoreFile ? restoreFile.name : '') + '」覆盖当前数据库与图片库。恢复前会自动生成 pre-restore 备份，但仍建议先导出当前整包。需确保没有运行中的压测、监测或计划任务。'"
      confirm-text="确认恢复"
      danger
      :loading="restoring"
      @confirm="confirmRestore"
      @cancel="pendingRestore = false"
    />
    <ConfirmDialog
      v-if="pendingCleanup"
      title="执行数据清理"
      :message="'将删除 ' + cleanupForm.days + ' 天前的所选范围数据（' + cleanupForm.scopes.join('、') + '），并在清理前自动备份。此操作不可撤销，是否继续？'"
      confirm-text="确认清理"
      danger
      :loading="cleaning"
      @confirm="confirmCleanup"
      @cancel="pendingCleanup = false"
    />
    <ConfirmDialog
      v-if="pendingTemplate"
      title="删除任务模板"
      :message="'确定删除模板「' + pendingTemplate.name + '」吗？删除后不可恢复。'"
      confirm-text="确认删除"
      danger
      @confirm="confirmDeleteTemplate"
      @cancel="pendingTemplate = null"
    />
  </div>`,
};
