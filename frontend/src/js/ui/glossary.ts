// 术语与口径速查
export const GLOSSARY: Array<{ term: string; desc: string }> = [
  { term: '健康分', desc: '由可用性 25、延迟 25、服务端压力 20、错误 15、吞吐稳定性 15 五个维度加权；缺失维度会归一化并在依据中标注，不参与评分的维度不会拉低分数。' },
  { term: 'TTFT', desc: '首 Token 延迟：请求发出到收到首个有效内容块的时间。仅流式可测，非流式显示"不适用"。' },
  { term: 'TPOT / TPS', desc: '每输出 Token 时间 = (E2E − TTFT) / (输出 Token − 1)；TPS = 1000 / TPOT，单位 token/s。' },
  { term: 'E2E', desc: '端到端延迟：请求发出到响应完全结束的总耗时。' },
  { term: '分位数口径', desc: 'P50/P95/P99 使用 nearest-rank 算法，仅统计成功且非空样本。' },
  { term: '理论命中率', desc: 'floor(P / B) × B / T，P 为共享前缀 Token 数，B 为 block 大小，T 为实际 prompt_tokens。' },
  { term: '实际命中率', desc: '主口径为响应 usage 的 Σcached_tokens / Σprompt_tokens；目标不支持时降级为 Prometheus 口径并标注来源。' },
  { term: '每卡吞吐', desc: '总吞吐 ÷ 目标 GPU 卡数快照（在任务创建时记录，事后修改卡数不影响历史）。卡数未确认按 1 卡并标注。' },
  { term: '样本量与降级', desc: '单任务默认 ≥30 请求，任务组每档 ≥100 请求或 ≥30 秒；不足会标注且不参与推荐。超上限的全量样本降级为 1 秒桶近似并标注 degraded。' },
  { term: '熔断', desc: '压测中成功率、429、5xx、超时或连续连接失败达到阈值时自动停止，用于保护目标服务。' },
  { term: '时段标签', desc: '节假日 → 特殊工作日/调休 → 工作日工作时段 → 非工作时段，按本机本地时间判定。' },
];
