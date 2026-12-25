<script setup lang="ts">
import { computed } from 'vue';
import {
  NConfigProvider,
  NMessageProvider,
  NNotificationProvider,
  NDialogProvider,
  darkTheme,
  zhCN,
  dateZhCN,
  type GlobalThemeOverrides,
} from 'naive-ui';
import { App as LegacyApp } from './js/app.js';
import NaiveBridge from './NaiveBridge.vue';
import { store } from './js/store';

const isDark = computed(() => store.themeEffective === 'dark');

const themeOverrides: GlobalThemeOverrides = {
  common: {
    primaryColor: '#2f6fed',
    primaryColorHover: '#4a82f5',
    primaryColorPressed: '#245bcc',
    borderRadius: '8px',
  },
};
</script>

<template>
  <n-config-provider
    :theme="isDark ? darkTheme : null"
    :theme-overrides="themeOverrides"
    :locale="zhCN"
    :date-locale="dateZhCN"
  >
    <n-message-provider>
      <NaiveBridge />
      <n-notification-provider>
        <n-dialog-provider>
          <LegacyApp />
        </n-dialog-provider>
      </n-notification-provider>
    </n-message-provider>
  </n-config-provider>
</template>
