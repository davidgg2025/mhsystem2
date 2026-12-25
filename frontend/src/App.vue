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

const FONT_STACK = '"Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif';

// 对齐 styles.css 的 CSS token：浅色 / 深色两套 Naive UI 主题覆盖
const themeOverrides = computed<GlobalThemeOverrides>(() => {
  if (isDark.value) {
    return {
      common: {
        fontFamily: FONT_STACK,
        borderRadius: '8px',
        primaryColor: '#5e6ad2',
        primaryColorHover: '#6b76dd',
        primaryColorPressed: '#4f5bc4',
        primaryColorSuppl: '#8b93f8',
        infoColor: '#a5b4fc',
        infoColorHover: '#b8c4ff',
        infoColorPressed: '#8b9cf8',
        infoColorSuppl: '#a5b4fc',
        successColor: '#4ade80',
        successColorHover: '#6de695',
        successColorPressed: '#36c96b',
        successColorSuppl: '#4ade80',
        warningColor: '#fbbf24',
        warningColorHover: '#fcc94a',
        warningColorPressed: '#e5aa1c',
        warningColorSuppl: '#fbbf24',
        errorColor: '#f87171',
        errorColorHover: '#fa8a8a',
        errorColorPressed: '#e45c5c',
        errorColorSuppl: '#f87171',
        textColor1: '#f4f6fa',
        textColor2: '#dfe4ec',
        textColor3: '#95a0b2',
        placeholderColor: '#95a0b2',
        borderColor: '#2b3340',
        dividerColor: '#222934',
        cardColor: '#161a21',
        modalColor: '#161a21',
        tableColor: '#161a21',
        popoverColor: '#1c212a',
        inputColor: '#1c212a',
        actionColor: '#1c212a',
        tableHeaderColor: '#1c212a',
        hoverColor: '#242b36',
        pressedColor: '#2d3644',
      },
      Empty: {
        textColor: '#95a0b2',
        iconColor: '#6f7888',
        extraTextColor: '#bfc7d4',
      },
    };
  }
  return {
    common: {
      fontFamily: FONT_STACK,
      borderRadius: '8px',
      primaryColor: '#5e6ad2',
      primaryColorHover: '#6b76dd',
      primaryColorPressed: '#4f5bc4',
      primaryColorSuppl: '#5e6ad2',
      infoColor: '#4f5bc4',
      infoColorHover: '#5e6ad2',
      infoColorPressed: '#4550ad',
      infoColorSuppl: '#4f5bc4',
      successColor: '#187233',
      successColorHover: '#1c8440',
      successColorPressed: '#12602a',
      successColorSuppl: '#187233',
      warningColor: '#8a4b00',
      warningColorHover: '#a05a00',
      warningColorPressed: '#703d00',
      warningColorSuppl: '#8a4b00',
      errorColor: '#b92f34',
      errorColorHover: '#cc3a40',
      errorColorPressed: '#9a272b',
      errorColorSuppl: '#b92f34',
      textColor1: '#101113',
      textColor2: '#2c2e33',
      textColor3: '#5f636b',
      placeholderColor: '#6e737c',
      borderColor: '#e3e4e6',
      dividerColor: '#efeff0',
      cardColor: '#ffffff',
      modalColor: '#ffffff',
      popoverColor: '#ffffff',
      inputColor: '#ffffff',
      tableColor: '#ffffff',
      tableHeaderColor: '#f7f9fc',
      actionColor: '#f3f4f5',
      hoverColor: '#f3f4f5',
      pressedColor: '#ececee',
    },
    Empty: {
      textColor: '#5f636b',
      iconColor: '#8b8f96',
      extraTextColor: '#45474d',
    },
  };
});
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
