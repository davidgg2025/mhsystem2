// 应用入口：compat 必须先于存量视图求值，先挂好 window.Vue / window.echarts。
import './compat';
import './styles.css';
import { createApp } from 'vue';
import App from './App.vue';

createApp(App).mount('#app');
