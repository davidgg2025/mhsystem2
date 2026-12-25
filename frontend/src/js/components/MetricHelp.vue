<script setup lang="ts">
withDefaults(defineProps<{ text?: string; left?: boolean }>(), {
  text: '',
  left: false,
});
</script>

<template>
  <span class="help" :class="{ left }" :data-tip="text" tabindex="0" role="note" :aria-label="text">?</span>
</template>
