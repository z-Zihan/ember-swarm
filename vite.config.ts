import { defineConfig } from 'vite';

// 原型阶段保持最小配置；base 设为相对路径，方便后续打包进 Electron/Steam 客户端时以 file:// 方式加载
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
