import { defineConfig } from 'vite';
// 版本号唯一来源：package.json（标题屏左上角显示，方便确认线上是否已是新包）；Vite 自带 JSON 加载，无需 node 类型
import pkgJson from './package.json';
const pkg = pkgJson as { version: string };

// 原型阶段保持最小配置；base 设为相对路径，方便后续打包进 Electron/Steam 客户端时以 file:// 方式加载
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
