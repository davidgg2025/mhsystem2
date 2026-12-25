<script setup lang="ts">
import { NAlert } from 'naive-ui';
import Drawer from './Drawer.vue';
import { GLOSSARY } from './glossary';

withDefaults(defineProps<{ open?: boolean }>(), { open: false });
const emit = defineEmits<{ (e: 'close'): void }>();
</script>

<template>
  <Drawer v-if="open" title="术语与口径速查" subtitle="平台所有指标的计算方式与判定规则" size="narrow" @close="emit('close')">
    <n-alert type="info" :bordered="false" style="margin-bottom:8px">
      平台指标均标注<b>口径来源</b>与<b>样本量</b>；显示"—"表示目标未提供该指标，不等于 0。
    </n-alert>
    <div v-for="g in GLOSSARY" :key="g.term" class="glossary-item">
      <div class="glossary-term">{{ g.term }}</div>
      <div class="glossary-desc">{{ g.desc }}</div>
    </div>
  </Drawer>
</template>
