<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { store, unreadCount, markRead, markAllRead } from '../store';
import { refreshNotifications } from './notifications';

const props = defineProps<{ go: (key: string, query?: Record<string, any>) => void }>();

const unread = computed(() => unreadCount());
const items = computed(() => store.notifications as any[]);

function openItem(n: any) {
  markRead(n.key);
  store.notifOpen = false;
  if (!n.route) return;
  const query = Object.assign({}, n.query || {});
  Object.keys(query).forEach((k) => {
    if (query[k] === undefined || query[k] === null || query[k] === '') delete query[k];
  });
  props.go(n.route, Object.keys(query).length ? query : undefined);
}
function toggle() {
  store.notifOpen = !store.notifOpen;
  if (store.notifOpen) refreshNotifications();
}
// 通知面板：Esc 关闭、点击面板外部关闭，避免必须精确点到「关闭」按钮
const root = ref<HTMLElement | null>(null);
function onDocMouseDown(e: MouseEvent) {
  if (!store.notifOpen) return;
  if (root.value && !root.value.contains(e.target as Node)) store.notifOpen = false;
}
function onEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && store.notifOpen) store.notifOpen = false;
}
onMounted(() => {
  document.addEventListener('mousedown', onDocMouseDown);
  document.addEventListener('keydown', onEsc);
});
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocMouseDown);
  document.removeEventListener('keydown', onEsc);
});
</script>

<template>
  <div style="position:relative" ref="root">
    <button class="icon-btn" @click="toggle" title="通知中心" :aria-label="unread ? ('通知中心，' + unread + ' 条未读') : '通知中心'">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
      <span v-if="unread" class="dot-count">{{ unread > 99 ? '99+' : unread }}</span>
    </button>
    <div v-if="store.notifOpen" class="notif-panel" @mousedown.stop>
      <div class="notif-head">
        <div class="notif-head-title">
          通知中心
          <span v-if="unread" class="st st-bad">{{ unread }} 条未读</span>
          <span v-else class="st st-ok">全部已读</span>
        </div>
        <div class="flex">
          <button class="btn btn-sm btn-ghost" @click="markAllRead()" :disabled="!unread">全部已读</button>
          <button class="btn btn-sm btn-ghost" @click="store.notifOpen = false">关闭</button>
        </div>
      </div>
      <div class="notif-list">
        <div v-if="!items.length" style="padding:26px 12px;text-align:center;color:var(--muted-2);font-size:13px">
          当前没有异常事件
        </div>
        <div v-for="n in items" :key="n.key" class="notif-item" :class="[n.tone, { unread: !n.read, silenced: n.silenced }]"
             role="button" tabindex="0" :aria-label="'打开通知：' + n.title"
             @click="openItem(n)" @keydown.enter="openItem(n)" @keydown.space.prevent="openItem(n)">
          <span class="notif-bar"></span>
          <div class="notif-main">
            <div class="notif-title">{{ n.title }} <span v-if="n.silenced" class="notif-silence">{{ n.silencedLabel }}</span></div>
            <div class="notif-desc">{{ n.desc }}</div>
            <div class="notif-time">{{ String(n.time || '').replace('T', ' ').slice(0, 19) }}</div>
          </div>
        </div>
      </div>
      <div class="notif-foot">
        <span class="small muted">与系统托盘告警同源</span>
        <button class="btn btn-sm btn-ghost" @click="store.notifOpen = false; go('monitor')">打开健康监测</button>
      </div>
    </div>
  </div>
</template>
