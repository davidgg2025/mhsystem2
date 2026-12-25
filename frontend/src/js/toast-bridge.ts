// 把全局 toast() 接到 Naive UI 的 message API；未绑定（如单测）时回落到旧 ToastStack。
interface MessageLike {
  success(text: string, options?: Record<string, unknown>): unknown;
  error(text: string, options?: Record<string, unknown>): unknown;
  warning(text: string, options?: Record<string, unknown>): unknown;
  info(text: string, options?: Record<string, unknown>): unknown;
}

let messageApi: MessageLike | null = null;

export function bindMessage(api: MessageLike | null): void {
  messageApi = api;
}

export function naiveToast(type: string, text: string, duration: number): boolean {
  if (!messageApi) return false;
  const options = { duration, closable: false, keepAliveOnHover: false };
  if (type === 'error') messageApi.error(text, options);
  else if (type === 'warn' || type === 'warning') messageApi.warning(text, options);
  else if (type === 'info') messageApi.info(text, options);
  else messageApi.success(text, options);
  return true;
}
