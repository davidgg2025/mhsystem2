<script setup lang="ts">
import { computed } from 'vue';
import { EmptyState } from '../components.js';
import { Callout, SectionHead, StBadge } from '../ui.js';
import { fmtDateTime, fmtMs, fmtNum } from '../utils';

const props = defineProps<{ data: any }>();

function hasNum(v: unknown): boolean {
  return v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
}

const versionRows = computed(() => {
  const items = (props.data && props.data.items) || [];
  return items.filter((it: any) => it && it.changed);
});

const versionMeta = computed(() => {
  const o = props.data || {};
  const s = o.summary || {};
  return {
    days: Number(o.days || 30),
    targets: Number(s.targets || 0),
    changed: Number(s.changed_targets || 0),
    truncated: !!o.truncated,
  };
});

function versionDeltas(cmp: any): { label: string; text: string; tone: string }[] {
  if (!cmp) return [];
  const out: { label: string; text: string; tone: string }[] = [];
  const push = (label: string, value: unknown, unit: string, betterWhenPositive: boolean) => {
    if (!hasNum(value)) return;
    const num = Number(value);
    const sign = num > 0 ? '+' : '';
    const tone = num === 0 ? '' : ((num > 0) === betterWhenPositive ? 'ok' : 'bad');
    out.push({ label, text: `${sign}${fmtNum(num, 1)}${unit}`, tone });
  };
  push('成功率', cmp.success_rate_delta_pp, ' pp', true);
  push('TTFT P95', cmp.ttft_p95_ms_delta, ' ms', false);
  push('每卡吞吐', cmp.per_gpu_gen_tps_delta_pct, '%', true);
  push('命中率', cmp.actual_hit_rate_delta_pp, ' pp', true);
  return out;
}
</script>

<template>
  <div class="card card-pad">
    <SectionHead :title="'模型版本对比（近 ' + versionMeta.days + ' 天）'" desc="同一目标更换模型名后，按拨测记录对比各版本表现；成功率按请求加权，延迟与吞吐为各轮平均，缺失指标显示「—」">
      <template #actions>
        <span class="small muted">已切换版本的目标 {{ versionMeta.changed }} / {{ versionMeta.targets }} 个</span>
      </template>
    </SectionHead>
    <Callout v-if="versionMeta.truncated" tone="info" title="窗口内拨测记录超过 5000 条">
      仅统计最近 5000 条拨测记录，结论可能偏向近期版本。
    </Callout>
    <EmptyState v-if="!versionRows.length" title="近 30 天没有模型版本变化" desc="当同一目标切换模型名并完成拨测后，这里会自动对比新旧版本的成功率、TTFT 与每卡吞吐。" />
    <div v-else class="table-wrap">
      <table class="table dense">
        <thead>
          <tr><th>目标 / 模型版本</th><th>轮次 / 请求</th><th class="num">成功率</th><th class="num">TTFT P95</th><th class="num">每卡吞吐</th><th class="num">命中率</th><th>最近拨测</th></tr>
        </thead>
        <tbody>
          <template v-for="it in versionRows" :key="it.target_id">
            <tr v-for="(v, idx) in it.versions" :key="it.target_id + ':' + v.model_name">
              <td>
                <span :class="idx === 0 ? 'cell-strong' : 'small muted'">{{ it.target_name || it.target_id }}</span>
                <span class="mono" style="margin-left:8px">{{ v.model_name }}</span>
                <span style="margin-left:6px"><StBadge v-if="idx === 0" status="running" label="最新" /></span>
              </td>
              <td class="small">{{ v.rounds }} 轮<template v-if="v.requests !== null && v.requests !== undefined"> / {{ v.requests }} 请求</template></td>
              <td class="num mono">{{ v.success_rate === null ? '—' : fmtNum(v.success_rate, 1) + '%' }}</td>
              <td class="num mono">{{ v.ttft_p95_ms === null ? '—' : fmtMs(v.ttft_p95_ms) }}</td>
              <td class="num mono">{{ v.per_gpu_gen_tps === null ? '—' : fmtNum(v.per_gpu_gen_tps, 1) + ' t/s' }}</td>
              <td class="num mono">{{ v.actual_hit_rate === null ? '—' : fmtNum(v.actual_hit_rate, 1) + '%' }}</td>
              <td class="small nowrap">{{ v.last_at ? fmtDateTime(v.last_at) : '—' }}</td>
            </tr>
            <tr v-if="it.comparison">
              <td colspan="7" class="small muted">
                最新「{{ it.comparison.latest_model }}」对比上一版本「{{ it.comparison.previous_model }}」：
                <template v-if="versionDeltas(it.comparison).length">
                  <span v-for="d in versionDeltas(it.comparison)" :key="d.label" class="mono"
                        :style="{ marginLeft: '10px', color: d.tone === 'ok' ? 'var(--st-ok)' : (d.tone === 'bad' ? 'var(--st-bad)' : 'inherit') }">{{ d.label }} {{ d.text }}</span>
                </template>
                <template v-else>两版本均缺少可对比指标</template>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>
