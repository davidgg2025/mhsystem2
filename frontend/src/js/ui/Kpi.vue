<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  label?: string;
  value?: string | number | null;
  unit?: string;
  sub?: string;
  tone?: string; // ok | warn | bad | ''
  tip?: string;
}>(), {
  label: '',
  value: null,
  unit: '',
  sub: '',
  tone: '',
  tip: '',
});

const empty = computed(() => props.value === null || props.value === undefined || props.value === '' || props.value === '—');
</script>

<template>
  <div class="kpi" :class="tone">
    <div class="kpi-label">
      <span>{{ label }}</span>
      <span v-if="tip" class="help" :data-tip="tip" tabindex="0" role="note" :aria-label="tip">?</span>
    </div>
    <div class="kpi-value">
      <span v-if="empty" class="kpi-empty">—</span>
      <span v-else>{{ value }}</span>
      <span v-if="unit && !empty" class="kpi-unit">{{ unit }}</span>
    </div>
    <div v-if="sub" class="kpi-sub">{{ sub }}</div>
  </div>
</template>
