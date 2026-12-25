import { onScopeDispose } from 'vue';

export interface SeqGuard {
  /** 发起新请求前取号，返回值作为本次请求序号 */
  next(): number;
  /** 响应回来时校验是否仍是最新请求 */
  isCurrent(seq: number): boolean;
  /** 主动作废旧请求（如关闭详情时） */
  invalidate(): void;
}

// 请求序号守卫：快速切换筛选/目标时只接受最后一次请求的结果
export function useSeq(): SeqGuard {
  let current = 0;
  return {
    next(): number {
      current += 1;
      return current;
    },
    isCurrent(seq: number): boolean {
      return seq === current;
    },
    invalidate(): void {
      current += 1;
    },
  };
}

export interface Debouncer {
  /** 重新计时，延迟结束后触发一次 */
  trigger(): void;
  /** 取消尚未触发的调用 */
  cancel(): void;
  /** 是否有尚未触发的调用 */
  pending(): boolean;
}

export function createDebouncer(fn: () => void, delay = 300): Debouncer {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const trigger = () => {
    cancel();
    timer = setTimeout(() => {
      timer = null;
      fn();
    }, delay);
  };
  return { trigger, cancel, pending: () => timer !== null };
}

// 组件内使用：作用域销毁时自动取消未触发的防抖，避免离开页面后仍发请求
export function useDebounced(fn: () => void, delay = 300): Debouncer {
  const debouncer = createDebouncer(fn, delay);
  onScopeDispose(debouncer.cancel);
  return debouncer;
}
