<script setup lang="ts">
import { computed } from 'vue';
import { NTag } from 'naive-ui';

type TagTone = 'default' | 'error' | 'info' | 'success' | 'warning';

const props = withDefaults(defineProps<{ status?: string }>(), { status: '' });

const map: Record<string, [string, string, TagTone]> = {
  success: ['成功', 'badge-success', 'success'],
  partial: ['部分成功', 'badge-warning', 'warning'],
  failed: ['失败', 'badge-danger', 'error'],
  running: ['运行中', 'badge-info', 'info'],
  interrupted: ['已中断', 'badge-muted', 'default'],
  ok: ['正常', 'badge-success', 'success'],
  warn: ['注意', 'badge-warning', 'warning'],
  error: ['异常', 'badge-danger', 'error'],
  idle: ['待拨测', 'badge-muted', 'default'],
};

const info = computed(() => {
  const v = map[props.status] || [props.status || '未知', 'badge-muted', 'default' as TagTone];
  return { label: v[0], cls: v[1], tone: v[2] as TagTone };
});
</script>

<template>
  <n-tag size="small" round :bordered="false" :type="info.tone">{{ info.label }}</n-tag>
</template>
