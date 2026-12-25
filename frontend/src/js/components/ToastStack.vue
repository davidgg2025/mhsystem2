<script setup lang="ts">
import { store, removeToast } from '../store';
</script>

<template>
  <div class="toast-stack">
    <div v-for="t in store.toasts" :key="t.id" class="toast" :class="t.type" @click="removeToast(t.id)">
      <span class="toast-ico">{{ t.type === 'error' ? '✕' : t.type === 'warn' ? '!' : '✓' }}</span>
      <span>{{ t.message }}</span>
    </div>
  </div>
</template>
