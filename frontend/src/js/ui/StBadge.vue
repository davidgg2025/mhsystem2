<script setup lang="ts">
import { computed } from 'vue';
import { NTag } from 'naive-ui';
import { statusTone } from './status';

type TagTone = 'default' | 'error' | 'info' | 'success' | 'warning';

const props = withDefaults(defineProps<{ status?: string; label?: string }>(), {
  status: 'unknown',
  label: '',
});

const info = computed(() => {
  const base = statusTone(props.status);
  return { cls: base.cls, label: props.label || base.label };
});

const tone = computed<TagTone>(() => {
  const cls = info.value.cls;
  if (cls === 'ok' || cls === 'st-ok') return 'success';
  if (cls === 'warn' || cls === 'st-warn') return 'warning';
  if (cls === 'bad' || cls === 'st-bad') return 'error';
  if (cls === 'run' || cls === 'st-run') return 'info';
  return 'default';
});
</script>

<template>
  <n-tag size="small" round :bordered="false" :type="tone" class="st-tag" :class="'st-tag--' + tone">{{ info.label }}</n-tag>
</template>
