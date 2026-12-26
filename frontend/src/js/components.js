// 通用组件再导出（实现位于 ./components/ 下的 SFC 与 TS 模块，无运行时模板编译）
import { defineAsyncComponent } from 'vue';
export { default as MetricHelp } from './components/MetricHelp.vue';
export { default as StatusBadge } from './components/StatusBadge.vue';
export { default as Modal } from './components/Modal.vue';
export { default as ConfirmDialog } from './components/ConfirmDialog.vue';
export { default as ToastStack } from './components/ToastStack.vue';
// 图表组件按需加载：非图表页面不下载 ECharts
export const ChartBox = defineAsyncComponent(() => import('./components/ChartBox.vue'));
export { default as EmptyState } from './components/EmptyState.vue';
export { default as LoadingBlock } from './components/LoadingBlock.vue';
