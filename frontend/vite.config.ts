import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  // 全部视图与共享组件均为 SFC，使用标准 Vue 运行时构建（不引运行时模板编译器）
  define: {
    __VUE_OPTIONS_API__: 'true',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'naive-ui',
              test: /node_modules[\\/](naive-ui|vueuc|vooks|seemly|treemate|evtd|vdirs|@css-render|css-render|@juggle|async-validator|date-fns|lodash-es)[\\/]/,
              priority: 30,
            },
            {
              name: 'echarts',
              test: /node_modules[\\/](echarts|zrender)[\\/]/,
              priority: 20,
            },
            {
              name: 'vue',
              test: /node_modules[\\/](@vue|vue)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
