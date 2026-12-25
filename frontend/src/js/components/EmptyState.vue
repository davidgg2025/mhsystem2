<script setup lang="ts">
import { NEmpty } from 'naive-ui';

withDefaults(defineProps<{ title?: string; desc?: string }>(), {
  title: '暂无数据',
  desc: '',
});
</script>

<template>
  <n-empty class="empty" :description="title">
    <template #extra>
      <div v-if="desc" class="empty-desc">{{ desc }}</div>
      <div style="margin-top:14px"><slot /></div>
    </template>
  </n-empty>
</template>
