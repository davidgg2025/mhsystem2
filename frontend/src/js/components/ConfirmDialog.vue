<script setup lang="ts">
import { NButton } from 'naive-ui';
import Modal from './Modal.vue';

withDefaults(defineProps<{
  title?: string;
  message?: string;
  confirmText?: string;
  danger?: boolean;
  loading?: boolean;
}>(), {
  title: '请确认',
  message: '',
  confirmText: '确认',
  danger: false,
  loading: false,
});

const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>();
</script>

<template>
  <Modal :title="title" @close="emit('cancel')">
    <div style="font-size:13.5px;color:var(--text-2);line-height:1.7;white-space:pre-line;">{{ message }}</div>
    <template #footer>
      <n-button :disabled="loading" @click="emit('cancel')">取消</n-button>
      <n-button :type="danger ? 'error' : 'primary'" :loading="loading" @click="emit('confirm')">{{ confirmText }}</n-button>
    </template>
  </Modal>
</template>
