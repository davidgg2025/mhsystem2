// 统一状态语义：全站、托盘、通知共用同一套词与色
const STATUS_MAP: Record<string, [string, string]> = {
  healthy: ['健康', 'st-ok'],
  ok: ['正常', 'st-ok'],
  success: ['成功', 'st-ok'],
  degraded: ['亚健康', 'st-warn'],
  warn: ['注意', 'st-warn'],
  partial: ['部分成功', 'st-warn'],
  abnormal: ['异常', 'st-bad'],
  unhealthy: ['异常', 'st-bad'],
  error: ['异常', 'st-bad'],
  failed: ['失败', 'st-bad'],
  offline: ['离线', 'st-off'],
  interrupted: ['已中断', 'st-off'],
  idle: ['待拨测', 'st-off'],
  running: ['运行中', 'st-run'],
  queued: ['排队中', 'st-run'],
  cancelled: ['已取消', 'st-off'],
  skipped: ['已跳过', 'st-off'],
  missed: ['已错过', 'st-warn'],
  unknown: ['未知', 'st-unknown'],
};

export function statusTone(status: string | null | undefined): { label: string; cls: string } {
  const hit = status ? STATUS_MAP[status] : undefined;
  if (hit) return { label: hit[0], cls: hit[1] };
  return { label: status || '未知', cls: 'st-unknown' };
}
