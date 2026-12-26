<script setup lang="ts">
import { NButton, NDropdown } from 'naive-ui';
import type { DropdownOption } from 'naive-ui';

withDefaults(defineProps<{ options: DropdownOption[]; label?: string }>(), {
  label: '更多操作',
});

const emit = defineEmits<{ (e: 'select', key: string): void }>();
</script>

<template>
  <n-dropdown
    trigger="click"
    placement="bottom-end"
    :options="options"
    @select="(key: string | number) => emit('select', String(key))"
  >
    <n-button quaternary circle class="more-actions" :aria-label="label" :title="label">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="5" cy="12" r="1.7" />
        <circle cx="12" cy="12" r="1.7" />
        <circle cx="19" cy="12" r="1.7" />
      </svg>
    </n-button>
  </n-dropdown>
</template>
