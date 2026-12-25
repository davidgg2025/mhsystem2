import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    // 迁移期：存量视图用字符串模板，需要带运行时编译器的 Vue 构建；
    // 全部迁入 SFC 后改回默认运行时构建以减小体积。
    alias: {
      vue: 'vue/dist/vue.esm-bundler.js',
    },
  },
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
