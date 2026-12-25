<script setup lang="ts">
import { computed } from 'vue';
import { NAlert } from 'naive-ui';

const props = withDefaults(defineProps<{
  tone?: string; // info | warn | bad | ''
  title?: string;
}>(), {
  tone: '',
  title: '',
});

const alertType = computed<'error' | 'warning' | 'info'>(() => {
  if (props.tone === 'bad') return 'error';
  if (props.tone === 'warn') return 'warning';
  return 'info';
});
</script>

<template>
  <n-alert :type="alertType" :title="title || undefined" :show-icon="true" :bordered="false">
    <slot />
  </n-alert>
</template>
