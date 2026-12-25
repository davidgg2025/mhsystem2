// 全局外壳再导出：命令面板 / 通知中心 / 后台任务条 / 通知派生（实现位于 ./shell/ 下）
export { deriveNotifications, refreshNotifications } from './shell/notifications';
export { default as CommandPalette } from './shell/CommandPalette.vue';
export { default as NotificationCenter } from './shell/NotificationCenter.vue';
export { default as TaskBar } from './shell/TaskBar.vue';
