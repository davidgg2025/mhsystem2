<script setup lang="ts">
import { ref, reactive, computed, onMounted, onUnmounted } from 'vue';
import { NButton, NCheckbox, NInput, NInputNumber, NSelect, NSwitch, NTimePicker } from 'naive-ui';
import { api } from '../api';
import { toast } from '../store';
import { ConfirmDialog, EmptyState, LoadingBlock, MetricHelp } from '../components.js';
import { StBadge, Kpi, PageHead, SectionHead, Callout } from '../ui.js';
import { fmtBytes, fmtDateTime, fmtDuration, slotBadgeClass, errorText, metricHelp } from '../utils';

// 设置页分区导航：页面较长（8 组设置），左侧吸顶目录直达对应分区
const SETTING_SECTIONS = [
  { id: 'set-mode', label: '运行模式' },
  { id: 'set-work', label: '工作时间' },
  { id: 'set-limits', label: '通用限制' },
  { id: 'set-notify', label: '告警通知' },
  { id: 'set-backup', label: '备份恢复' },
  { id: 'set-cleanup', label: '数据清理' },
  { id: 'set-audit', label: '操作留痕' },
  { id: 'set-system', label: '系统信息' },
];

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
const AUDIT_ACTIONS: Record<string, string> = {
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
  'mode.switch': '切换运行模式',
  'mode.reset_demo': '重置演示数据',
};

const AUDIT_OBJECTS: Record<string, string> = {
  target: '模型目标',
  plan: '拨测计划',
  strategy: '拨测策略',
  settings: '平台设置',
  system: '数据维护',
  incident: '异常',
  notify_channel: '告警渠道',
  usage: '使用分析',
  mode: '运行模式',
};

const CHANNEL_GUIDE: Record<string, { title: string; text: string }> = {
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
const CHANNEL_TYPE_LABEL: Record<string, string> = { wecom: '企业微信', dingtalk: '钉钉', feishu: '飞书', generic: '通用 Webhook' };
const ESCALATION_SEVERITIES = [
  { value: 'critical', label: '严重' },
  { value: 'warning', label: '警告' },
  { value: 'info', label: '提示' },
];
const CHANNEL_TYPE_OPTIONS = Object.entries(CHANNEL_TYPE_LABEL).map(([value, label]) => ({ value, label }));
const WEEKDAY_OPTIONS = WEEKDAYS.map((d) => ({ value: d.v, label: d.label }));
const CLEANUP_SCOPE_OPTIONS = CLEANUP_SCOPES.map((s) => ({ value: s.v, label: s.label }));

const loading = ref(true);
const loadError = ref('');
const saving = ref(false);
const backing = ref(false);
const exporting = ref(false);
const restoring = ref(false);
const cleaning = ref(false);
const info = ref<any>(null);
const usage = ref<any>(null);
const backups = ref<any[]>([]);
const timeInfo = ref<any>(null);
const auditItems = ref<any[]>([]);
const restoreFile = ref<File | null>(null);
const restoreInput = ref<HTMLInputElement | null>(null);
const pendingRestore = ref(false);
const pendingCleanup = ref(false);
const modeInfo = ref<any>(null);
const switchingMode = ref<'' | 'prod' | 'demo'>('');
const pendingMode = ref<'' | 'prod' | 'demo'>('');
const resettingDemo = ref(false);
const pendingResetDemo = ref(false);
const cleanupForm = reactive<any>({ days: 30, scopes: ['dials', 'stress', 'plan_runs', 'chat', 'reports', 'monitor', 'monitor_events'] });
// 系统设置只保留平台共性配置：工作时段、通用限制、告警通知、备份恢复、数据清理、操作留痕、系统信息
const form = reactive<any>({
  max_image_size_mb: 10,
  max_images_per_request: 4,
  work_start: '09:00',
  work_end: '18:00',
  workdays: [0, 1, 2, 3, 4],
});

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const [s, sys, bk, tm, logs, md]: any[] = await Promise.all([
      api.get('/api/settings'),
      api.get('/api/system/info'),
      api.get('/api/system/backups'),
      api.get('/api/system/time'),
      api.get('/api/audit?limit=10').catch(() => null),
      api.get('/api/mode').catch(() => null),
    ]);
    modeInfo.value = md;
    info.value = sys;
    usage.value = sys.disk_usage || null;
    backups.value = bk.items || [];
    timeInfo.value = tm;
    auditItems.value = (logs && logs.items) || [];
    Object.assign(form, {
      max_image_size_mb: s.max_image_size_mb,
      max_images_per_request: s.max_images_per_request,
      work_start: s.work_start,
      work_end: s.work_end,
      workdays: [...(s.workdays || [0, 1, 2, 3, 4])],
    });
  } catch (e) {
    loadError.value = errorText(e);
  } finally {
    loading.value = false;
    // 内容渲染后再按滚动位置计算当前分区，避免加载前误判为页面底部
    setTimeout(updateActiveSection, 0);
  }
}

function toggleWorkday(v: number) {
  const idx = form.workdays.indexOf(v);
  if (idx >= 0) form.workdays.splice(idx, 1);
  else form.workdays.push(v);
  form.workdays.sort();
}

// ---------------- 运行模式（生产 / 演示） ----------------
const modeLoaded = computed(() => !!(modeInfo.value || (info.value && info.value.mode)));
const modeCurrent = computed<'prod' | 'demo'>(() => {
  const m = (modeInfo.value && modeInfo.value.mode) || (info.value && info.value.mode);
  return m === 'demo' ? 'demo' : 'prod';
});
const modeLabel = computed(() => (modeCurrent.value === 'demo' ? '演示模式' : '生产模式'));
const prodDataDir = computed(() => {
  const m = modeInfo.value || {};
  return m.base_data_dir || (info.value && (info.value.base_data_dir || info.value.data_dir)) || '';
});
const demoDataDir = computed(() => (modeInfo.value && modeInfo.value.demo_data_dir) || '');
const demoSeeded = computed(() => !!(modeInfo.value ? modeInfo.value.demo_seeded : (info.value && info.value.demo_seeded)));

function askSwitchMode(target: 'prod' | 'demo') {
  if (!modeLoaded.value || switchingMode.value || target === modeCurrent.value) return;
  pendingMode.value = target;
}

const modeConfirm = computed(() => {
  if (pendingMode.value === 'demo') {
    return {
      title: '切换到演示模式',
      message: '切换后将使用与生产隔离的预置演示数据（模型目标、拨测、压测、监测、告警、报告等，首次进入自动生成，不会主动发起真实请求）。\n生产模式下的日常运营数据不会被修改；页面会自动刷新并加载演示数据。确认切换？',
      confirmText: '切换到演示模式',
      danger: false,
    };
  }
  return {
    title: '切换到生产模式',
    message: '切换后将使用日常运营数据，页面会自动刷新。\n演示数据保留在独立目录中，不会被删除。确认切换？',
    confirmText: '切换到生产模式',
    danger: false,
  };
});

async function confirmSwitchMode() {
  const target = pendingMode.value;
  if (!target || switchingMode.value) return;
  switchingMode.value = target;
  try {
    await api.post('/api/mode', { mode: target });
    pendingMode.value = '';
    toast(target === 'demo' ? '已切换到演示模式，页面即将刷新' : '已切换到生产模式，页面即将刷新');
    setTimeout(() => window.location.reload(), 300);
  } catch (e) {
    toast(errorText(e), 'error', 6000);
    pendingMode.value = '';
    switchingMode.value = '';
  }
}

function askResetDemo() {
  if (resettingDemo.value || switchingMode.value) return;
  pendingResetDemo.value = true;
}

async function confirmResetDemo() {
  if (resettingDemo.value) return;
  resettingDemo.value = true;
  try {
    await api.post('/api/mode/demo/reset');
    pendingResetDemo.value = false;
    toast('演示数据已重置为初始预置数据，页面即将刷新');
    setTimeout(() => window.location.reload(), 300);
  } catch (e) {
    toast(errorText(e), 'error', 6000);
    pendingResetDemo.value = false;
  } finally {
    resettingDemo.value = false;
  }
}

async function save() {
  if (saving.value) return;
  if (!form.workdays.length) return toast('至少选择一个工作日', 'warn');
  saving.value = true;
  try {
    const payload = {
      max_image_size_mb: Number(form.max_image_size_mb),
      max_images_per_request: Number(form.max_images_per_request),
      work_start: form.work_start,
      work_end: form.work_end,
      workdays: [...form.workdays],
    };
    await api.put('/api/settings', payload);
    toast('系统设置已保存并即时生效');
    await load();
  } catch (e) {
    toast(errorText(e), 'error', 5000);
  } finally {
    saving.value = false;
  }
}

async function backupNow() {
  if (backing.value) return;
  backing.value = true;
  try {
    const res: any = await api.post('/api/system/backup');
    toast(`已生成备份：${res.backup.name}（${fmtBytes(res.backup.size_bytes)}）`);
    backups.value = res.items || [];
    const sys: any = await api.get('/api/system/info');
    info.value = sys;
    usage.value = sys.disk_usage || null;
  } catch (e) {
    toast(errorText(e), 'error');
  } finally {
    backing.value = false;
  }
}

async function exportArchive() {
  if (exporting.value) return;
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

function pickRestore(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files && input.files[0];
  restoreFile.value = file || null;
  if (file) pendingRestore.value = true;
}
function triggerRestorePick() {
  restoreInput.value?.click();
}

async function confirmRestore() {
  if (!restoreFile.value || restoring.value) return;
  restoring.value = true;
  try {
    const fd = new FormData();
    fd.append('file', restoreFile.value);
    const res: any = await api.postForm('/api/system/restore', fd);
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
  if (cleaning.value) return;
  cleaning.value = true;
  try {
    const res: any = await api.post('/api/system/cleanup', { days: Number(cleanupForm.days), scopes: [...cleanupForm.scopes] });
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

function actionLabel(action: string): string {
  const key = String(action || '');
  return AUDIT_ACTIONS[key] || key || '—';
}

function objectLabel(type: string): string {
  const key = String(type || '');
  return AUDIT_OBJECTS[key] || key || '—';
}

function fmtAuditTime(item: any): string {
  if (!item) return '—';
  const raw = item.created_at || item.ts || '';
  return fmtDateTime(raw);
}

const latestBackup = computed(() => {
  const list = backups.value.filter((b: any) => b.created_at);
  if (!list.length) return null;
  return list.slice().sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)))[0];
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
const channels = ref<any[]>([]);
const deliveries = ref<any[]>([]);
const channelDraft = reactive({ name: '', type: 'wecom', url: '' });
const channelGuide = computed(() => CHANNEL_GUIDE[channelDraft.type] || CHANNEL_GUIDE.generic);
const channelTypeText = (type: string): string => CHANNEL_TYPE_LABEL[type] || type || '—';
const lastTest = ref<any>(null);
const escalation = reactive<any>({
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
    const [c, d, e]: any[] = await Promise.all([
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
  if (savingEscalation.value) return;
  savingEscalation.value = true;
  try {
    const res: any = await api.put('/api/notify/escalation', {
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

async function persistChannels(list: any[]): Promise<boolean> {
  try {
    const res: any = await api.put('/api/notify/channels', { channels: list });
    channels.value = res.items || [];
    return true;
  } catch (e) {
    toast(errorText(e), 'warn');
    return false;
  }
}

const channelBusy = ref(false);
const testingChannelId = ref('');

async function addChannel() {
  if (channelBusy.value) return;
  const name = String(channelDraft.name || '').trim();
  const url = String(channelDraft.url || '').trim();
  if (!name || !url) return toast('请填写渠道名称与 Webhook 地址', 'warn');
  channelBusy.value = true;
  try {
    const ok = await persistChannels([
      ...channels.value.map((c: any) => ({ ...c })),
      { name, type: channelDraft.type, url, enabled: true, events: [] },
    ]);
    if (ok) {
      channelDraft.name = '';
      channelDraft.url = '';
      toast('通知渠道已保存');
    }
  } finally {
    channelBusy.value = false;
  }
}

async function removeChannel(id: string) {
  if (channelBusy.value) return;
  channelBusy.value = true;
  try {
    const ok = await persistChannels(channels.value.filter((c: any) => c.id !== id).map((c: any) => ({ ...c })));
    if (ok) toast('渠道已移除');
  } finally {
    channelBusy.value = false;
  }
}

async function toggleChannel(item: any) {
  if (channelBusy.value) return;
  channelBusy.value = true;
  try {
    await persistChannels(channels.value.map((c: any) => ({ ...c, enabled: c.id === item.id ? !c.enabled : c.enabled })));
  } finally {
    channelBusy.value = false;
  }
}

// 把后端错误翻译成能照着改的建议，而不是甩一个 HTTP 状态码
function testFailureHint(raw: string): string {
  const text = String(raw || '').toUpperCase();
  if (text.includes('403')) return '对方拒绝了这次推送：钉钉/飞书若开启「加签」或关键词不匹配会返回 403，请把安全设置改成「自定义关键词」并包含「异常」。';
  if (text.includes('404')) return '地址路径不对：请确认复制的是完整 Webhook 地址（含 key 或 token 部分），不要漏掉尾部参数。';
  if (text.includes('400')) return '对方拒收消息格式：多为关键词或安全设置不匹配，请在机器人安全设置里加入关键词「异常」。';
  if (text.includes('TIMEOUT') || text.includes('CONNECT')) return '连不上对方服务器：本机可能断网，或该地址需要代理（平台固定不走系统代理）。';
  if (text) return `对方返回 ${raw}，请核对地址与机器人的安全设置。`;
  return '没有收到响应，请核对 Webhook 地址是否完整。';
}

async function testChannel(id: string) {
  if (testingChannelId.value) return;
  testingChannelId.value = id;
  const item = channels.value.find((c: any) => c.id === id);
  const name = item ? item.name : id;
  try {
    const res: any = await api.post('/api/notify/test', { channel_id: id });
    lastTest.value = res.ok
      ? { name, ok: true, text: '测试消息已送达，该渠道可用。' }
      : { name, ok: false, text: testFailureHint(res.error) };
    toast(res.ok ? '测试消息已投递' : '投递失败，下方有原因与建议', res.ok ? 'ok' : 'warn');
    await loadNotify();
  } catch (e) {
    lastTest.value = { name, ok: false, text: errorText(e) };
    toast(errorText(e), 'warn');
  } finally {
    testingChannelId.value = '';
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
function jumpSection(id: string) {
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
</script>

<template>
  <div class="fade-in settings-page">
    <PageHead title="系统设置" desc="平台共性配置：工作时间、通用限制、告警通知、备份恢复、数据清理、操作留痕与系统信息；拨测/压测/监测专属设置已移至各模块设置。">
      <template #actions>
        <n-button @click="load" :disabled="saving || loading">重新加载</n-button>
        <n-button type="primary" @click="save" :disabled="saving || loading" :loading="saving">{{ saving ? '保存中' : '保存系统设置' }}</n-button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="5" /></div>
    <Callout v-else-if="loadError" tone="bad" title="设置加载失败">
      <div>{{ loadError }}</div>
      <div class="mt8">建议：确认本机服务仍在运行后重试；若持续失败请刷新页面。</div>
      <n-button size="small" class="mt8" @click="load">重试</n-button>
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
            :class="{ active: activeSection === s.id }" :aria-current="activeSection === s.id ? 'true' : undefined"
            @click="jumpSection(s.id)">
            <span class="settings-toc-dot"></span><span>{{ s.label }}</span>
          </button>
          <div class="settings-toc-hint">共 {{ SETTING_SECTIONS.length }} 组 · 点击跳转</div>
        </aside>
      <div class="settings-body">

      <SectionHead id="set-mode" title="运行模式" desc="生产模式使用日常运营数据；演示模式使用与生产隔离的预置演示数据，首次进入自动生成，不会主动发起真实请求" />
      <div class="card card-pad mb16">
        <div class="flex between flex-wrap" style="gap:12px;align-items:center">
          <div class="flex flex-wrap" style="gap:8px;align-items:center">
            <span class="small muted">当前模式</span>
            <StBadge :status="modeCurrent === 'demo' ? 'warn' : 'ok'" :label="modeLabel" />
            <span v-if="modeCurrent === 'demo'" class="small muted">预置演示数据 · 与生产数据隔离</span>
            <span v-else-if="demoSeeded" class="small muted">演示数据已生成（独立目录）</span>
          </div>
          <div class="flex flex-wrap" style="gap:8px;align-items:center">
            <div class="segmented" role="group" aria-label="运行模式">
              <button type="button" :class="{ active: modeCurrent === 'prod' }"
                :disabled="!modeLoaded || !!switchingMode" :aria-pressed="modeCurrent === 'prod'"
                @click="askSwitchMode('prod')">生产模式</button>
              <button type="button" :class="{ active: modeCurrent === 'demo' }"
                :disabled="!modeLoaded || !!switchingMode" :aria-pressed="modeCurrent === 'demo'"
                @click="askSwitchMode('demo')">演示模式</button>
            </div>
            <span v-if="switchingMode" class="small muted" role="status">切换中…</span>
            <n-button v-if="modeCurrent === 'demo'" size="small" quaternary type="error"
              :disabled="resettingDemo || !!switchingMode" :loading="resettingDemo"
              @click="askResetDemo" aria-label="重置演示数据">重置演示数据</n-button>
          </div>
        </div>
        <div class="small muted mt12" style="line-height:1.8">
          <div><b>生产模式</b>：使用日常运营数据（数据目录 <span class="mono">{{ prodDataDir || (info && info.data_dir) || '—' }}</span>）。</div>
          <div><b>演示模式</b>：使用与生产隔离的预置演示数据（模型目标、拨测、压测、监测、告警、报告等），首次进入自动生成，不会主动发起真实请求；演示数据目录 <span class="mono">{{ demoDataDir || '—' }}</span>。</div>
          <div>切换模式后页面将自动刷新并加载对应数据；切换前需先停止运行中的压测、拨测、监测与计划任务。</div>
          <div v-if="!modeLoaded">运行模式信息暂不可用，当前按生产模式展示；可点击「重新加载」重试。</div>
        </div>
      </div>

      <SectionHead id="set-work" title="工作时间与日历" desc="平台统一的工作时段与工作日判定：节假日 → 特殊工作日/调休 → 工作日+工作时段 → 非工作时段" />
      <div class="card card-pad mb16">
        <div class="form-grid g2">
          <div class="form-row">
            <label>工作时段开始</label>
            <n-time-picker v-model:formatted-value="form.work_start" value-format="HH:mm" format="HH:mm" aria-label="工作时段开始" />
          </div>
          <div class="form-row">
            <label>工作时段结束</label>
            <n-time-picker v-model:formatted-value="form.work_end" value-format="HH:mm" format="HH:mm" aria-label="工作时段结束" />
          </div>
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
              <n-checkbox v-for="d in WEEKDAY_OPTIONS" :key="d.value" :checked="form.workdays.includes(d.value)"
                @update:checked="() => toggleWorkday(d.value)" :aria-label="'工作日：' + d.label">{{ d.label }}</n-checkbox>
            </div>
          </div>
        </div>
        <Callout class="mt12" tone="info" title="节假日与调休">
          <div>节假日与特殊工作日请在 <a href="#/calendar">时间日历</a> 页面维护；拨测计划、监测活跃时段与报告时间标签都会引用该工作时间。</div>
        </Callout>
      </div>

      <SectionHead id="set-limits" title="通用限制" desc="平台级输入限制：图片输入大小与数量，作用于模型体验与图片附件" />
      <div class="card card-pad mb16">
        <div class="form-grid g2">
          <div class="form-row"><label for="settings-max-image-size">单张图片上限（MB）</label><n-input-number v-model:value="form.max_image_size_mb" :min="1" :max="100" :input-props="{ id: 'settings-max-image-size', 'aria-label': '单张图片上限（MB）' }" /></div>
          <div class="form-row"><label for="settings-max-images-request">单请求图片数上限</label><n-input-number v-model:value="form.max_images_per_request" :min="1" :max="4" :input-props="{ id: 'settings-max-images-request', 'aria-label': '单请求图片数上限' }" /></div>
        </div>
        <Callout class="mt12" tone="info" title="模块专属设置已独立">
          <div>拨测默认值、SLO 阈值与保留在 <a href="#/dial-settings">拨测设置</a>；压测上限与对比阈值在 <a href="#/stress-settings">压测设置</a>（压测策略在「压测策略」页签）；监测采样、健康阈值与保留在 <a href="#/monitor-settings">监测设置</a>。</div>
        </Callout>
      </div>

      <SectionHead id="set-notify" title="告警通知" desc="平台共用：拨测告警与监测告警共用 Webhook 渠道（企业微信/钉钉/飞书/通用）；地址含密钥页面仅显示掩码，告警认领与状态变更时自动推送">
        <template #actions>
          <n-button size="small" quaternary @click="loadNotify">刷新投递记录</n-button>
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
                  <n-button size="small" @click="testChannel(c.id)" :loading="testingChannelId === c.id" :disabled="!!testingChannelId">测试</n-button>
                  <n-button size="small" @click="toggleChannel(c)" :disabled="channelBusy">{{ c.enabled ? '停用' : '启用' }}</n-button>
                  <n-button size="small" @click="removeChannel(c.id)" :disabled="channelBusy">删除</n-button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="form-grid g2">
          <div class="form-row"><label for="notify-name">渠道名称</label><n-input v-model:value="channelDraft.name" placeholder="如：值班群" :input-props="{ id: 'notify-name', 'aria-label': '渠道名称' }" /></div>
          <div class="form-row"><label for="notify-type">渠道类型</label><n-select v-model:value="channelDraft.type" :options="CHANNEL_TYPE_OPTIONS" :input-props="{ id: 'notify-type', 'aria-label': '渠道类型' }" /></div>
          <div class="form-row span-2"><label for="notify-url">Webhook 地址（仅支持 http 或 https）</label><n-input class="mono" v-model:value="channelDraft.url" placeholder="填入机器人 Webhook 地址" :input-props="{ id: 'notify-url', 'aria-label': 'Webhook 地址' }" /></div>
          <div class="form-row span-2"><Callout :title="channelGuide.title">{{ channelGuide.text }}</Callout></div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end"><n-button type="primary" size="small" @click="addChannel" :disabled="channelBusy" :loading="channelBusy">添加渠道</n-button></div>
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
            <span class="switch">
              <n-switch v-model:value="escalation.enabled" :aria-label="'开启超时升级'" />
              <span class="small muted">{{ escalation.enabled ? '开启' : '关闭' }}</span>
            </span>
          </div>
          <div class="form-row"><label for="notify-escalation-after">超时时长（分钟）</label><n-input-number v-model:value="escalation.after_minutes" :min="5" :max="1440" :input-props="{ id: 'notify-escalation-after', 'aria-label': '超时时长（分钟）' }" /></div>
          <div class="form-row"><label for="notify-escalation-repeat">最多升级次数</label><n-input-number v-model:value="escalation.repeat_max" :min="0" :max="5" :input-props="{ id: 'notify-escalation-repeat', 'aria-label': '最多升级次数' }" /></div>
          <div class="form-row">
            <label>升级的严重度</label>
            <div class="flex flex-wrap" style="gap:12px;align-items:center;min-height:38px">
              <n-checkbox v-for="s in ESCALATION_SEVERITIES" :key="s.value" :checked="escalation.severities.includes(s.value)"
                @update:checked="(v: boolean) => { const i = escalation.severities.indexOf(s.value); if (v && i < 0) escalation.severities.push(s.value); if (!v && i >= 0) escalation.severities.splice(i, 1); }">
                {{ s.label }}
              </n-checkbox>
            </div>
          </div>
          <div class="form-row"><label for="notify-escalation-second-after">第二级等待（分钟）</label><n-input-number v-model:value="escalation.second_after_minutes" :min="5" :max="2880" :input-props="{ id: 'notify-escalation-second-after', 'aria-label': '第二级等待（分钟）' }" /></div>
          <div class="form-row">
            <label>第二级升级渠道</label>
            <div class="flex flex-wrap" style="gap:12px;align-items:center;min-height:38px">
              <n-checkbox v-for="c in channels" :key="c.id" :checked="escalation.second_channel_ids.includes(c.id)"
                @update:checked="(v: boolean) => { const i = escalation.second_channel_ids.indexOf(c.id); if (v && i < 0) escalation.second_channel_ids.push(c.id); if (!v && i >= 0) escalation.second_channel_ids.splice(i, 1); }">
                {{ c.name }}
              </n-checkbox>
              <span v-if="!channels.length" class="small muted">先在上方添加渠道后才能选择</span>
            </div>
          </div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end">
            <n-button type="primary" size="small" @click="saveEscalation" :disabled="savingEscalation" :loading="savingEscalation">保存升级配置</n-button>
          </div>
        </div>
        <div class="small muted mt8">一级升级沿用「新开告警」订阅；开启第二级后，仍未认领的异常到点会只推送到你勾选的渠道（建议填负责人/值班长），且只推一次。投递记录中事件显示为 escalate / escalate2。</div>
      </div>

      <SectionHead id="set-backup" title="备份恢复" desc="备份使用 SQLite Online Backup API；整包导出包含数据库与图片库，可在同版本平台导入恢复" />
      <div class="card card-pad mb16">
        <div class="flex between flex-wrap mb12" style="gap:10px">
          <div class="flex flex-wrap" style="gap:10px">
            <n-button size="small" type="primary" @click="backupNow" :disabled="backing" :loading="backing">{{ backing ? '备份中' : '立即备份' }}</n-button>
            <n-button size="small" @click="exportArchive" :disabled="exporting" :loading="exporting">{{ exporting ? '导出中' : '导出整包（DB+图片）' }}</n-button>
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
              <div class="small" style="color:var(--danger);line-height:1.6">将使用备份包覆盖当前数据库与图片库，恢复前会自动生成 pre-restore 备份；需确保没有运行中的压测、监测或计划任务。</div>
            </div>
            <n-button size="small" type="error" @click="triggerRestorePick">导入恢复…</n-button>
            <input ref="restoreInput" type="file" accept=".zip" aria-label="选择导入恢复备份包" style="display:none" @change="pickRestore" />
          </div>
        </div>
      </div>

      <SectionHead id="set-cleanup" title="清理" desc="清理前自动备份；监测原始样本与 1 分钟聚合按各自保留期清理，未过期事件保留" />
      <div class="card card-pad mb16" style="border-color:var(--st-bad-line)">
        <Callout tone="bad" title="危险操作：删除的数据无法恢复" class="mb12">
          将删除所选范围内指定天数之前的数据，并在清理前自动备份；执行前请确认范围与天数。
        </Callout>
        <div class="form-grid g2">
          <div class="form-row"><label for="settings-cleanup-days">清理该天数之前的数据</label><n-input-number v-model:value="cleanupForm.days" :min="1" :max="3650" :input-props="{ id: 'settings-cleanup-days', 'aria-label': '清理该天数之前的数据' }" /></div>
          <div class="form-row span-2">
            <label>清理范围</label>
            <div class="flex flex-wrap" style="gap:12px;min-height:38px;align-items:center">
              <n-checkbox v-for="s in CLEANUP_SCOPE_OPTIONS" :key="s.value" :checked="cleanupForm.scopes.includes(s.value)"
                @update:checked="(v: boolean) => { const i = cleanupForm.scopes.indexOf(s.value); if (v && i < 0) cleanupForm.scopes.push(s.value); if (!v && i >= 0) cleanupForm.scopes.splice(i, 1); }"
                :aria-label="'清理范围：' + s.label">{{ s.label }}</n-checkbox>
            </div>
          </div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end">
            <n-button type="error" size="small" @click="pendingCleanup = true" :disabled="cleaning || !cleanupForm.scopes.length" :loading="cleaning">执行清理</n-button>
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
      <div class="save-bar"><div class="small muted">修改后点击保存，参数即时生效</div><div class="save-bar-actions"><n-button @click="load" :disabled="saving || loading">重新加载</n-button><n-button type="primary" @click="save" :disabled="saving || loading" :loading="saving">{{ saving ? '保存中' : '保存系统设置' }}</n-button></div></div>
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
      v-if="pendingMode"
      :title="modeConfirm.title"
      :message="modeConfirm.message"
      :confirm-text="modeConfirm.confirmText"
      :danger="modeConfirm.danger"
      :loading="!!switchingMode"
      @confirm="confirmSwitchMode"
      @cancel="pendingMode = ''"
    />
    <ConfirmDialog
      v-if="pendingResetDemo"
      title="重置演示数据"
      message="将清空并重写演示数据为初始预置内容，演示模式下的所有改动都会被丢弃；仅影响演示数据，不影响生产数据。确认重置？"
      confirm-text="确认重置"
      danger
      :loading="resettingDemo"
      @confirm="confirmResetDemo"
      @cancel="pendingResetDemo = false"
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
  </div>
</template>
