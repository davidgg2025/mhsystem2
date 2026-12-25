// 应用入口：标准 Vue 运行时构建（无运行时模板编译）。
import './styles.css';
import { createApp } from 'vue';
import App from './App.vue';

createApp(App).mount('#app');
