import { describe, expect, it } from 'vitest';
import { deriveNotifications } from './notifications';

describe('deriveNotifications', () => {
  it('缺失数据时安全返回空列表', () => {
    expect(deriveNotifications(null)).toEqual([]);
    expect(deriveNotifications({})).toEqual([]);
    expect(deriveNotifications({ overview: { items: [] }, plans: null, tasks: [], incidents: [] })).toEqual([]);
  });

  it('目标异常/亚健康、计划失败与压测熔断各自生成通知', () => {
    const out = deriveNotifications({
      overview: {
        items: [
          { target_id: 't1', target_name: '目标A', status: 'offline', score: null, latest_sample: { ts: '2026-12-25T10:00:00' }, open_events: [] },
          { target_id: 't2', status: 'degraded', score: 72, latest_sample: { ts: '2026-12-25T09:00:00' }, open_events: [] },
          { target_id: 't3', target_name: '健康目标', status: 'healthy', open_events: [] },
        ],
      },
      plans: [
        { id: 'p1', name: '每日计划', last_status: 'failed', last_error: '超时', last_run_at: '2026-12-25T08:00:00' },
        { id: 'p2', name: '正常计划', last_status: 'ok' },
      ],
      tasks: [
        { id: 's1', name: '容量压测', circuit_breaker: { triggered: true, reason: '429 过多' }, finished_at: '2026-12-25T07:00:00' },
        { id: 's2', circuit_breaker: { open: false } },
      ],
    });
    expect(out.map((n) => n.key)).toEqual(['target:t1:offline', 'target:t2:degraded', 'plan:p1:failed', 'stress:s1:circuit']);
    expect(out[0]).toMatchObject({
      tone: 'bad',
      title: '目标A 离线',
      desc: '健康分不可用，建议立即探测连通性',
      route: 'monitor',
      query: { target: 't1' },
    });
    expect(out[1].title).toBe('t2 亚健康');
    expect(out[1].desc).toContain('健康分 72');
    expect(out[2]).toMatchObject({
      tone: 'bad',
      title: '计划「每日计划」最近一轮失败',
      desc: '超时',
      route: 'dial-management',
      query: { tab: 'plans', focus: 'p1' },
    });
    expect(out[3]).toMatchObject({
      tone: 'bad',
      title: '压测「容量压测」触发熔断',
      desc: '429 过多',
      route: 'stress',
      query: { focus: 's1' },
    });
  });

  it('异常已覆盖的目标状态与关联事件不重复提醒，静默异常沉底', () => {
    const out = deriveNotifications({
      overview: {
        items: [
          {
            target_id: 't1',
            target_name: '目标A',
            status: 'offline',
            score: 10,
            latest_sample: { ts: '2026-12-25T10:00:00' },
            open_events: [
              { id: 'e1', title: '离线事件', severity: 'critical', ts: '2026-12-25T10:01:00' },
              { id: 'e2', title: 'KV 超限', detail: { kv_cache_usage_perc: 0.9, threshold: 0.85 }, severity: 'warn', ts: '2026-12-25T10:02:00' },
            ],
          },
        ],
      },
      incidents: [
        {
          id: 'i1',
          title: '目标B异常',
          severity: 'critical',
          target_id: 't9',
          source_event_id: 'e1',
          created_at: '2026-12-25T11:00:00',
          source: 'dial',
        },
        {
          id: 'i2',
          title: '目标A离线',
          severity: 'high',
          target_id: 't1',
          source_event_id: 'e1',
          silenced_until: '2099-01-02T03:04:05',
          created_at: '2026-12-25T08:00:00',
        },
      ],
    });
    // 目标 t1 被异常覆盖；事件 e1 通过 source_event_id 关联；e2 无关联仍提醒
    const keys = out.map((n) => n.key);
    expect(keys).not.toContain('target:t1:offline');
    expect(keys).not.toContain('event:e1');
    expect(keys).toContain('event:e2');

    const event = out.find((n) => n.key === 'event:e2')!;
    expect(event).toMatchObject({
      tone: 'warn',
      title: '目标A · KV 超限',
      route: 'monitor',
      query: { target: 't1', event: 'e2' },
    });
    expect(event.desc).toContain('KV 使用率 90.0%');

    const dialIncident = out.find((n) => n.key === 'incident:i1')!;
    expect(dialIncident).toMatchObject({
      tone: 'bad',
      title: '待处理异常 · 目标B异常',
      route: 'dial-alerts',
      query: { id: 'i1', status: 'open' },
    });

    // 静默未过期的异常排在最后，并带「已静默至」标注
    expect(out[out.length - 1].key).toBe('incident:i2');
    expect(out[out.length - 1].silenced).toBe(true);
    expect(out[out.length - 1].silencedLabel).toBe('已静默至 01-02 03:04');
    expect(out[out.length - 1].desc).toContain('已静默至 01-02 03:04');
    expect(out[out.length - 1].route).toBe('monitor-alerts');
  });

  it('过期静默恢复普通展示', () => {
    const out = deriveNotifications({
      incidents: [{ id: 'i3', title: '历史异常', severity: 'warn', target_id: 't3', silenced_until: '2000-01-01T00:00:00' }],
    });
    expect(out).toHaveLength(1);
    expect(out[0].silenced).toBe(false);
    expect(out[0].silencedLabel).toBe('');
    expect(out[0].title).toBe('待处理异常 · 历史异常');
  });
});
