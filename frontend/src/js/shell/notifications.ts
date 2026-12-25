// 通知派生（纯函数，便于复用与验证）与拉取
import { api } from '../api';
import { setNotifications } from '../store';
import { eventDetailText } from '../utils';

export interface DerivedNotification {
  key: string;
  tone: 'bad' | 'warn';
  title: string;
  desc: string;
  time: string | null;
  route: string;
  query: Record<string, any>;
  silenced?: boolean;
  silencedLabel?: string;
}

// 静默截止时间仍晚于当前时间才算静默中；过期自动恢复普通展示
function silencedText(until: unknown): string {
  const raw = String(until || '');
  const t = Date.parse(raw.replace(' ', 'T'));
  if (!Number.isFinite(t) || t <= Date.now()) return '';
  return `已静默至 ${raw.replace('T', ' ').slice(5, 16)}`;
}

// data: { overview, plans, tasks, incidents } —— 任一缺失时安全跳过
export function deriveNotifications(data: any): DerivedNotification[] {
  const out: DerivedNotification[] = [];
  const overview = (data && data.overview) || {};
  const items = overview.items || [];
  const incidents = (data && data.incidents) || [];
  const incidentList: any[] = (Array.isArray(incidents) ? incidents : incidents.items || []).filter(
    (inc: any) => inc && inc.id !== undefined && inc.id !== null
  );
  // 异常已覆盖的监测事件与目标状态不再重复提醒：一个离线问题只留一条可处置的异常通知
  const openIncidentIds = new Set(incidentList.map((inc) => String(inc.id)));
  const linkedEventIds = new Set(
    incidentList.map((inc) => String(inc.source_event_id || '')).filter(Boolean)
  );
  const incidentTargetIds = new Set(
    incidentList.map((inc) => String(inc.target_id || '')).filter(Boolean)
  );
  items.forEach((t: any) => {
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
    (t.open_events || []).slice(0, 3).forEach((ev: any) => {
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
  (Array.isArray(plans) ? plans : plans.items || []).forEach((p: any) => {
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
  (Array.isArray(tasks) ? tasks : tasks.items || []).forEach((task: any) => {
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

export async function refreshNotifications(): Promise<void> {
  try {
    const [overview, plans, tasks, incidents] = await Promise.all([
      api.get('/api/monitor/overview').catch(() => null),
      api.get('/api/plans').catch(() => null),
      api.get('/api/stress/tasks?limit=20').catch(() => null),
      api.get('/api/incidents?status=open&limit=10').catch(() => null),
    ]);
    setNotifications(deriveNotifications({ overview, plans, tasks, incidents }) as any);
  } catch (e) {
    /* 通知为辅助能力，失败不影响主流程 */
  }
}
