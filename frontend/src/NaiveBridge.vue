<script setup lang="ts">
import { useMessage } from 'naive-ui';
import { bindMessage } from './js/toast-bridge';

// 必须在 NMessageProvider 内部求值，才能拿到带主题的 message 实例
bindMessage(useMessage());
</script>

<template>
  <span hidden />
</template>
