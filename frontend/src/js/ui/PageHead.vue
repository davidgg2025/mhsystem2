<script setup lang="ts">
withDefaults(defineProps<{ title?: string; desc?: string }>(), {
  title: '',
  desc: '',
});
</script>

<template>
  <div class="page-head">
    <div class="page-head-main">
      <h1 class="page-title"><slot name="title">{{ title }}</slot></h1>
      <div v-if="desc || $slots.desc" class="page-desc"><slot name="desc">{{ desc }}</slot></div>
    </div>
    <div class="page-actions"><slot name="actions" /></div>
  </div>
</template>
