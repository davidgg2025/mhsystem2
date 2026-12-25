import { describe, expect, it } from 'vitest';
import {
  dialScenarioLabel,
  errorText,
  eventDetailText,
  fmtDuration,
  fmtLocalTime,
  fmtMs,
  fmtNum,
  fmtPct,
  fmtTime,
  localDateTime,
  localIso,
  headersToText,
  hitBarColor,
  hitSourceLabel,
  parseHeadersText,
  scenarioLabel,
  slotBadgeClass,
  statusInfo,
  strategySummary,
  triggerLabel,
} from './utils';

describe('数值与时间格式', () => {
  it('缺失值显示为 — 而不是 0', () => {
    expect(fmtMs(null)).toBe('—');
    expect(fmtMs(undefined)).toBe('—');
    expect(fmtNum(null)).toBe('—');
    expect(fmtPct(Number.NaN)).toBe('—');
    expect(fmtTime('')).toBe('—');
  });

  it('按量级格式化毫秒', () => {
    expect(fmtMs(5)).toBe('5.00 ms');
    expect(fmtMs(20)).toBe('20.0 ms');
    expect(fmtMs(1500)).toBe('1.50 s');
  });

  it('百分比与时长', () => {
    expect(fmtPct(99.94)).toBe('99.9%');
    expect(fmtDuration(0)).toBe('0 秒');
    expect(fmtDuration(65)).toBe('1 分 5 秒');
    expect(fmtDuration(3660)).toBe('1 小时 1 分');
  });

  it('时间戳截取本地时间', () => {
    expect(fmtTime('2026-12-25T19:00:00')).toBe('12-25 19:00:00');
  });

  it('本地 naive ISO 时间不受 UTC 偏移影响且补零', () => {
    expect(localIso(new Date(2026, 0, 2, 3, 4, 5))).toBe('2026-01-02T03:04:05');
    expect(localIso(new Date(2026, 11, 25, 19, 0, 0))).toBe('2026-12-25T19:00:00');
    expect(localDateTime(new Date(2026, 11, 25, 9, 8, 7))).toBe('2026-12-25 09:08:07');
  });

  it('本地时间展示兼容 naive 与带时区时间', () => {
    expect(fmtLocalTime('2026-12-25T19:05:09')).toBe('12-25 19:05:09');
    expect(fmtLocalTime('2026-12-25T19:05:09', true)).toBe('2026-12-25 19:05:09');
    expect(fmtLocalTime('', true)).toBe('—');
    expect(fmtLocalTime(null)).toBe('—');
    expect(fmtLocalTime('2026-13-45T99:99:99Z')).toBe('—');
    expect(fmtLocalTime('2026-12-25T19:05:09Z')).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(fmtLocalTime('2026-12-25T19:05:09+08:00', true)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
});

describe('状态与语义标签', () => {
  it('时间标签映射到统一状态色', () => {
    expect(slotBadgeClass('工作时段')).toBe('badge-success');
    expect(slotBadgeClass('节假日')).toBe('badge-warning');
    expect(slotBadgeClass('特殊工作日')).toBe('badge-purple');
    expect(slotBadgeClass('非工作时段')).toBe('badge-info');
    expect(slotBadgeClass('未知')).toBe('badge-muted');
  });

  it('未知状态回退为原文与 muted', () => {
    expect(statusInfo('weird')).toEqual({ label: 'weird', cls: 'badge-muted' });
    expect(statusInfo(null)).toEqual({ label: '未知', cls: 'badge-muted' });
  });

  it('场景/命中率来源/触发方式标签', () => {
    expect(scenarioLabel('hot')).toBe('热缓存');
    expect(hitSourceLabel('response_usage')).toBe('响应 usage.cached_tokens');
    expect(hitSourceLabel(null)).toBe('无数据');
    expect(triggerLabel('scheduled')).toBe('计划');
    expect(hitBarColor(null)).toBe('badge-muted');
    expect(hitBarColor(5)).toBe('badge-success');
    expect(hitBarColor(-5.1)).toBe('badge-warning');
  });

  it('拨测策略摘要按参数补齐默认值', () => {
    expect(dialScenarioLabel({ cache_scenario: 'target', hit_rate: 80 })).toBe('指定命中 80%');
    expect(dialScenarioLabel(null)).toBe('冷缓存 0%');
    expect(strategySummary({ params: { cache_scenario: 'hot', concurrency: 4, input_tokens: 512, max_tokens: 64, stream: true } }))
      .toBe('4 并发 · 流式 · 热缓存 · 输入 512 / 输出 64 · block 16 · 预热 0');
    expect(strategySummary(null)).toBe('1 并发 · 流式 · 冷缓存 0% · 输入 512 / 输出 32 · block 16 · 预热 0');
  });
});

describe('错误与结构化明细', () => {
  it('错误信息提取', () => {
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText({ message: 'bad' })).toBe('bad');
    expect(errorText(null)).toBe('未知错误');
  });

  it('事件明细翻成人话并按比例格式化', () => {
    expect(eventDetailText({ score: 72.34, consecutive_failures: 3 })).toBe('健康分 72.3 · 连续失败 3');
    expect(eventDetailText({ kv_cache_usage_perc: 0.85, threshold: 0.9 })).toBe('KV 使用率 85.0% · 阈值 90.0%');
    expect(eventDetailText('人工备注')).toBe('人工备注');
    expect(eventDetailText(null, '无明细')).toBe('无明细');
  });
});

describe('请求头文本解析', () => {
  it('逐行解析并忽略空行与非法行', () => {
    expect(parseHeadersText('X-A: 1\n\n bad\nX-B: two')).toEqual({ 'X-A': '1', 'X-B': 'two' });
    expect(headersToText({ 'X-A': '1', 'X-B': '2' })).toBe('X-A: 1\nX-B: 2');
    expect(headersToText(null)).toBe('');
  });
});
