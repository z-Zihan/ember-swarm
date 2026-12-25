import { defineConfig } from 'vite';
// 版本号唯一来源：package.json（标题屏左上角显示，方便确认线上是否已是新包）；Vite 自带 JSON 加载，无需 node 类型
import pkgJson from './package.json';
const pkg = pkgJson as { version: string };

// 原型阶段保持最小配置；base 设为相对路径，方便后续打包进 Electron/Steam 客户端时以 file:// 方式加载
export default defineConfig({
  base: './',
  // v1.8.0：把实际主包的摘要写进入口，浏览器和离线缓存都能识别返回 200 的截断脚本。
  plugins: [{
    name: 'ember-script-integrity',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const page = bundle['index.html'];
        if (page?.type !== 'asset' || typeof page.source !== 'string') this.error('找不到构建入口');
        const scripts = [...page.source.matchAll(/<script\b[^>]*\bsrc="\.\/(assets\/[^"]+\.js)"[^>]*>/g)];
        if (!scripts.length) this.error('找不到入口模块');
        for (const [tag, path] of scripts) {
          const chunk = path && bundle[path];
          if (!chunk || chunk.type !== 'chunk') this.error('找不到入口脚本');
          const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chunk.code));
          const digest = btoa(String.fromCharCode(...new Uint8Array(bytes)));
          page.source = page.source.replace(tag, tag.replace('<script', `<script integrity="sha256-${digest}"`));
        }
      },
    },
  }],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    target: 'es2022',
    // v1.8.0：发布包不生成源码映射，入口脚本也不再引用已删除的文件。
    sourcemap: false,
  },
});
