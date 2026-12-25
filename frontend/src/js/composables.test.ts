import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { createDebouncer, useDebounced, useSeq } from './composables';

describe('useSeq 请求序号守卫', () => {
  it('只认最后一次取号', () => {
    const seq = useSeq();
    const first = seq.next();
    expect(seq.isCurrent(first)).toBe(true);
    const second = seq.next();
    expect(seq.isCurrent(first)).toBe(false);
    expect(seq.isCurrent(second)).toBe(true);
  });

  it('invalidate 后旧请求失效，next 重新生效', () => {
    const seq = useSeq();
    const first = seq.next();
    seq.invalidate();
    expect(seq.isCurrent(first)).toBe(false);
    const second = seq.next();
    expect(seq.isCurrent(second)).toBe(true);
    expect(seq.isCurrent(first)).toBe(false);
  });

  it('不同守卫实例互不影响', () => {
    const a = useSeq();
    const b = useSeq();
    const sa = a.next();
    b.next();
    b.next();
    expect(a.isCurrent(sa)).toBe(true);
    expect(b.isCurrent(sa)).toBe(false);
  });
});

describe('createDebouncer 防抖器', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('延迟结束后只触发一次', () => {
    const fn = vi.fn();
    const d = createDebouncer(fn, 300);
    d.trigger();
    expect(d.pending()).toBe(true);
    vi.advanceTimersByTime(299);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(d.pending()).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('连续触发重置计时', () => {
    const fn = vi.fn();
    const d = createDebouncer(fn, 100);
    d.trigger();
    vi.advanceTimersByTime(80);
    d.trigger();
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('cancel 取消未触发调用，重复取消安全', () => {
    const fn = vi.fn();
    const d = createDebouncer(fn, 100);
    d.trigger();
    d.cancel();
    d.cancel();
    expect(d.pending()).toBe(false);
    vi.advanceTimersByTime(200);
    expect(fn).not.toHaveBeenCalled();
  });

  it('delay 为 0 仍在下一个定时器周期触发', () => {
    const fn = vi.fn();
    const d = createDebouncer(fn, 0);
    d.trigger();
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('useDebounced 作用域清理', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('作用域销毁时取消未触发调用', () => {
    const fn = vi.fn();
    const scope = effectScope();
    let d: ReturnType<typeof useDebounced> | null = null;
    scope.run(() => {
      d = useDebounced(fn, 100);
    });
    d!.trigger();
    expect(d!.pending()).toBe(true);
    scope.stop();
    expect(d!.pending()).toBe(false);
    vi.advanceTimersByTime(200);
    expect(fn).not.toHaveBeenCalled();
  });

  it('作用域存活时正常防抖触发', () => {
    const fn = vi.fn();
    const scope = effectScope();
    let d: ReturnType<typeof useDebounced> | null = null;
    scope.run(() => {
      d = useDebounced(fn, 50);
    });
    d!.trigger();
    vi.advanceTimersByTime(50);
    expect(fn).toHaveBeenCalledTimes(1);
    scope.stop();
  });
});
