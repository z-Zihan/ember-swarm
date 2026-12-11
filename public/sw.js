// v1.7.11：入口地址按注册范围计算，兼容站点根目录和子目录部署。
const CACHE_NAME = 'ember-swarm-v1';
const SCOPE_URL = new URL(self.registration.scope);
const INDEX_URL = new URL('index.html', SCOPE_URL);

// v1.7.11：安装时不预取任何文件，直接进入激活流程。
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

// v1.7.11：激活时删除旧缓存，然后接管范围内已打开的页面。
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

// v1.7.11：只读当前版本的缓存；缓存不可用时按未命中处理。
async function readCache(key) {
  try {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(key);
  } catch {
    return undefined;
  }
}

// v1.7.11：只缓存成功响应的副本；空间不足等写入错误不丢弃已取得的网络响应。
async function fetchAndCache(request, key) {
  let response;
  try {
    response = await fetch(request);
  } catch {
    return undefined;
  }
  // 由浏览器继续处理手动重定向，不把重定向当成页面或资源缓存。
  if (response.type === 'opaqueredirect') return response;
  if (!response.ok) return undefined;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, response.clone());
  } catch {
    // 本次仍可在线使用，下次请求再尝试缓存。
  }
  return response;
}

// v1.7.11：页面网络优先，其次使用已缓存的页面；从未缓存过才显示离线提示。
async function servePage(request, key) {
  const online = await fetchAndCache(request, key);
  if (online) return online;
  const cached = await readCache(key);
  if (cached) return cached;
  if (key !== INDEX_URL.href) {
    const entry = await readCache(INDEX_URL.href);
    if (entry) return entry;
  }
  return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><p>离线中：第一次打开本游戏需要联网</p></html>', {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

// v1.7.11：资源缓存优先；图片加载失败时返回透明像素，其它资源失败返回 503。
async function serveAsset(request, url) {
  const cached = await readCache(request);
  if (cached) {
    // 文件名带哈希的构建产物内容不会变，直接用缓存；其它文件（public 下的图片等）先用缓存、后台更新，下次打开就是新图。
    if (url.pathname.includes('/assets/')) return cached;
    void fetchAndCache(request, request);
    return cached;
  }
  const online = await fetchAndCache(request, request);
  if (online) return online;
  if (request.destination === 'image' || /\.(?:png|webp|jpe?g|gif|svg|avif|ico)$/i.test(url.pathname)) {
    const pixel = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=');
    return new Response(Uint8Array.from(pixel, (ch) => ch.charCodeAt(0)), {
      headers: { 'Content-Type': 'image/png' },
    });
  }
  return new Response(null, { status: 503 });
}

// v1.7.11：仅接管同源 GET。更新检查通过普通 fetch 读取入口，也必须走页面策略。
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== SCOPE_URL.origin) return;
  const isEntry = url.pathname === SCOPE_URL.pathname || url.pathname === INDEX_URL.pathname;
  if (request.mode === 'navigate' || isEntry) {
    // 目录入口、index.html 及其查询串共用一份离线页面，联网时仍请求原始 URL。
    event.respondWith(servePage(request, isEntry ? INDEX_URL.href : request));
  } else {
    event.respondWith(serveAsset(request, url));
  }
});
