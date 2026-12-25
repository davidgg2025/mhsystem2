<script setup lang="ts">
import { computed } from 'vue';
import { NDrawer } from 'naive-ui';

const props = withDefaults(defineProps<{
  title?: string;
  subtitle?: string;
  size?: string; // wide | narrow | ''
  closeOnMask?: boolean;
}>(), {
  title: '',
  subtitle: '',
  size: '',
  closeOnMask: true,
});

const emit = defineEmits<{ (e: 'close'): void }>();

const close = () => emit('close');
const width = computed(() => (props.size === 'wide' ? 860 : props.size === 'narrow' ? 440 : 620));
const onMaskClick = () => { if (props.closeOnMask) close(); };
const onShowUpdate = (value: boolean) => { if (!value) close(); };
</script>

<template>
  <n-drawer
    :show="true"
    placement="right"
    :width="width"
    :mask-closable="closeOnMask"
    :close-on-esc="true"
    :trap-focus="true"
    :auto-focus="true"
    :on-esc="close"
    :on-mask-click="onMaskClick"
    @update:show="onShowUpdate"
  >
    <div
      class="drawer"
      :class="size"
      role="dialog"
      aria-modal="true"
      :aria-label="title || '详情抽屉'"
    >
      <div class="drawer-head">
        <div>
          <div class="drawer-title">{{ title }}</div>
          <div v-if="subtitle" class="drawer-sub">{{ subtitle }}</div>
        </div>
        <button class="modal-close" @click="close" title="关闭（Esc）" aria-label="关闭详情抽屉">×</button>
      </div>
      <div class="drawer-body" tabindex="0" role="region" :aria-label="`${title || '详情'}内容`">
        <slot />
      </div>
      <div v-if="$slots.footer" class="drawer-foot"><slot name="footer" /></div>
    </div>
  </n-drawer>
</template>
