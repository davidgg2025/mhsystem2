import * as Vue from 'vue';
import * as echarts from './echarts';

// 迁移期兼容层：存量零构建视图直接读取 window.Vue / window.echarts。
// 全部迁入 Vue SFC 后删除本文件，并去掉 vite.config.ts 里的运行时编译器 alias。
(window as unknown as { Vue: typeof Vue }).Vue = Vue;
(window as unknown as { echarts: typeof echarts }).echarts = echarts;
