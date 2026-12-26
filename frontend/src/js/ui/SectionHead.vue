<script setup lang="ts">
withDefaults(defineProps<{ title?: string; desc?: string }>(), {
  title: '',
  desc: '',
});
</script>

<template>
  <div class="section-head">
    <div>
      <h2 class="section-title"><slot name="title">{{ title }}</slot></h2>
      <div v-if="desc" class="section-desc">{{ desc }}</div>
    </div>
    <div class="flex flex-wrap"><slot name="actions" /></div>
  </div>
</template>
