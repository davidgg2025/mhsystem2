<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { init, type EChartsType } from '../../echarts';
import { withChartDefaults } from './chart';
import { store } from '../store';

const props = withDefaults(defineProps<{
  option?: Record<string, any> | null;
  height?: string;
}>(), {
  option: null,
  height: '260px',
});

const el = ref<HTMLElement | null>(null);
let chart: EChartsType | null = null;
let ro: ResizeObserver | null = null;

function render() {
  if (!el.value) return;
  if (!chart) chart = init(el.value, null, { renderer: 'canvas' });
  if (props.option) chart.setOption(withChartDefaults(props.option) as any, true);
  else chart.clear();
}

function resize() {
  if (chart) chart.resize();
}

onMounted(() => {
  nextTick(render);
  window.addEventListener('resize', resize);
  if (window.ResizeObserver && el.value) {
    ro = new window.ResizeObserver(resize);
    ro.observe(el.value);
  }
});
watch(() => props.option, () => nextTick(render), { deep: true });
watch(() => store.themeEffective, () => nextTick(render));
onBeforeUnmount(() => {
  window.removeEventListener('resize', resize);
  if (ro) { ro.disconnect(); ro = null; }
  if (chart) { chart.dispose(); chart = null; }
});
</script>

<template>
  <div ref="el" class="chart-box" :style="{ height }"></div>
</template>
