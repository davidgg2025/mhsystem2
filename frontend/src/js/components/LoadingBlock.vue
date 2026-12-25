<script setup lang="ts">
import { NSkeleton } from 'naive-ui';

withDefaults(defineProps<{ rows?: number }>(), { rows: 3 });
</script>

<template>
  <div class="flex-col" style="gap:10px">
    <n-skeleton v-for="i in rows" :key="i" class="skeleton" :height="i === 1 ? 22 : 46" :sharp="false" />
  </div>
</template>
