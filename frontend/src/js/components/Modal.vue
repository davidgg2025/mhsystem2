<script setup lang="ts">
import { computed, type CSSProperties } from 'vue';
import { NModal, NCard } from 'naive-ui';
import { modalWidth, modalCardSize } from './modal';

const props = withDefaults(defineProps<{
  title?: string;
  subtitle?: string;
  size?: string;
  closeOnMask?: boolean;
}>(), {
  title: '',
  subtitle: '',
  size: '',
  closeOnMask: true,
});

const emit = defineEmits<{ (e: 'close'): void }>();

const close = () => emit('close');
const width = computed(() => modalWidth(props.size));
const cardSize = computed<'medium' | 'large'>(() => modalCardSize(props.size));
const contentStyle: CSSProperties = { maxHeight: '68vh', overflowY: 'auto' };

function onShowUpdate(value: boolean) {
  if (!value) close();
}
</script>

<template>
  <n-modal
    :show="true"
    :mask-closable="closeOnMask"
    :close-on-esc="true"
    :auto-focus="true"
    transform-origin="center"
    :style="{ width }"
    @update:show="onShowUpdate"
  >
    <n-card
      :size="cardSize"
      closable
      role="dialog"
      aria-modal="true"
      :aria-label="title || '对话框'"
      :content-style="contentStyle"
      @close="close"
    >
      <template #header>
        <div>
          <div class="modal-title">{{ title }}</div>
          <div v-if="subtitle" class="modal-sub">{{ subtitle }}</div>
        </div>
      </template>
      <slot />
      <template v-if="$slots.footer" #footer><slot name="footer" /></template>
    </n-card>
  </n-modal>
</template>
