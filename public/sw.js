// v1.8.0：同源下的不同部署目录独立缓存。入口是唯一的版本指针，最后一次写入才切换。
const SCOPE = new URL(self.registration.scope);
const INDEX = new URL('index.html', SCOPE).href;
const PREVIOUS = new URL('.previous-index', SCOPE).href;
const ALTERNATE = PREVIOUS + '.next';
const SLOT = 'X-Ember-Previous';
// v1.8.0：上版自带保留顺序，主入口遗失时也能在两个槽中选最近的完整版本。
const ORDER = 'X-Ember-Order';
const PREFIX = 'ember-swarm:' + SCOPE.href + ':';
const CACHE = PREFIX + 'v2';
const inScope = (url) => url.origin === SCOPE.origin && url.pathname.startsWith(SCOPE.pathname);

async function cached(key, name = CACHE) {
  try { return await (await caches.open(name)).match(key); }
  catch { return undefined; }
}

// v1.8.0：入口响应同时指定上版所在的槽。旧缓存没有标记，沿用原来的上版位置。
function previousKey(page) {
  const slot = page?.headers.get(SLOT);
  return slot === 'none' ? null : slot === 'next' ? ALTERNATE : PREVIOUS;
}

function indexed(page, previous) {
  const entry = new Response(page.body, { headers: page.headers });
  // 重新封装的是浏览器已解压的正文。
  entry.headers.delete('Content-Encoding');
  entry.headers.delete('Content-Length');
  entry.headers.set(SLOT, previous === null ? 'none' : previous === ALTERNATE ? 'next' : 'first');
  return entry;
}

function orderOf(page) {
  const order = Number(page?.headers.get(ORDER));
  return Number.isSafeInteger(order) && order > 0 ? order : 0;
}

async function entries(lookup = cached) {
  const current = await lookup(INDEX);
  const marker = current?.headers.get(SLOT);
  if (marker === 'first' || marker === 'next' || marker === 'none') {
    const key = previousKey(current);
    return [current, key ? await lookup(key) : undefined];
  }
  // v1.8.0：导航容忍单槽读错。安装、清理和发布沿用严格读取，异常时不改缓存。
  // 两槽只存曾经生效的入口，准备中的新版不在其中。早期双槽没有序号，按缓存写入次序找最近一份。
  const slots = [await lookup(PREVIOUS), await lookup(ALTERNATE)];
  if (slots[0] && slots[1] && orderOf(slots[0]) === orderOf(slots[1])) {
    try {
      const keys = (await (await caches.open(CACHE)).keys()).map((request) => request.url);
      if (keys.indexOf(ALTERNATE) > keys.indexOf(PREVIOUS)) slots.reverse();
    } catch { /* 无法排序时仍逐个验包 */ }
  } else slots.sort((a, b) => orderOf(b) - orderOf(a));
  for (const slot of slots) {
    if (await complete(slot, CACHE, lookup)) return [current, slot];
  }
  return [current, undefined];
}

async function network(request) {
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response.ok && !response.redirected) return response;
  } catch { /* 离线 */ }
  return undefined;
}

// 只认构建入口的同目录模块，不把正文、注释和预载路径误当主脚本。
async function modules(page) {
  if (!page || !page.headers.get('Content-Type')?.includes('text/html')) return [];
  const html = (await page.clone().text()).replace(/<!--[\s\S]*?-->/g, '');
  const sources = [];
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    if (!/\stype\s*=\s*["']module["']/i.test(tag)) continue;
    const src = tag.match(/\ssrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!src) continue;
    let url;
    try { url = new URL(src, INDEX); }
    catch { return []; }
    if (!inScope(url) || !url.pathname.startsWith(SCOPE.pathname + 'assets/') || !url.pathname.endsWith('.js')) return [];
    const integrity = tag.match(/\sintegrity\s*=\s*["'](sha256-[A-Za-z0-9+/]{43}=)["']/i)?.[1];
    sources.push({ url: url.href, integrity });
  }
  return sources;
}

// v1.8.0：按构建时的摘要检查真实字节。只有旧版缓存没有摘要，可按原来的入口和脚本配对回退。
const LEGACY = 'ember-swarm-v1';
const versionOf = (scripts) => scripts.map(({ url }) => url).join('\n');
async function validScript(response, integrity, legacy = false) {
  if (!response?.ok || !/(?:java|ecma)script/i.test(response.headers.get('Content-Type') ?? '')) return false;
  const bytes = await response.clone().arrayBuffer();
  if (!bytes.byteLength) return false;
  if (!integrity) return legacy && !/^\s*</.test(new TextDecoder().decode(bytes));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return integrity === 'sha256-' + btoa(String.fromCharCode(...new Uint8Array(digest)));
}

async function complete(page, name = CACHE, lookup = cached) {
  try {
    const scripts = await modules(page);
    if (!scripts.length) return false;
    for (const { url, integrity } of scripts) {
      if (!await validScript(await lookup(url, name), integrity, name === LEGACY)) return false;
    }
    return true;
  } catch (error) {
    // v1.8.0：缓存命中后正文仍可能读错。导航继续试上版，发布时必须中止以免误删有效入口。
    if (lookup !== cached) throw error;
    return false;
  }
}

// v1.8.0：旧入口还会直接请求已下载的图片，范围内的原缓存也应能离线使用。
async function cachedAsset(request) {
  return await cached(request) ?? await caches.match(request, { cacheName: LEGACY });
}

async function legacyPage() {
  if (!(await caches.keys()).includes(LEGACY)) return;
  const page = await cached(INDEX, LEGACY);
  if (await complete(page, LEGACY)) return page;
}

// v1.8.0：准备阶段暂存验证过的脚本，避免修复损坏主包时提前激活旧入口。
let publishing = Promise.resolve();
// v1.8.0：另一页可能在入口检查期间移走损坏的版本，此时不能继续沿用手里的旧入口。
let detached = 0;
function serialized(work) {
  publishing = publishing.then(work).catch(() => false);
  return publishing;
}

async function prepare(expected) {
  const page = await network(INDEX);
  const scripts = await modules(page);
  if (!scripts.length || (expected && expected !== versionOf(scripts))) return false;
  const downloads = new Map();
  for (const { url, integrity } of scripts) {
    if (!integrity) return false;
    const hit = await cached(url);
    if (await validScript(hit, integrity)) continue;
    const script = await network(url);
    if (!await validScript(script, integrity)) return false;
    downloads.set(url, script);
  }
  return { page, downloads };
}

async function publish(prepared, expires) {
  if (!prepared || Date.now() >= expires) return false;
  const { page, downloads } = prepared;
  const cache = await caches.open(CACHE);
  // v1.8.0：发布时入口或脚本读取异常必须中止，不能当作缓存损坏移走现行版本。
  const verify = (entry) => complete(entry, CACHE, (url) => cache.match(url));
  const [old, fallback] = await entries((key) => cache.match(key));
  const intact = await verify(old);
  const owners = downloads.size ? [...await modules(old), ...await modules(fallback)] : [];
  let current = old;
  // v1.8.0：坏入口仍指着待修脚本。先固定玩家正在使用的完整上版，避免修包本身激活坏入口。
  // 下载和摘要校验已在独立内存中完成。此后写入的脚本在最终替换入口前不会被导航选中。
  if (!intact) {
    if (await verify(fallback)) {
      current = indexed(fallback, null);
      await cache.put(INDEX, current.clone());
    } else if (old) {
      if (!await cache.delete(INDEX)) return false;
      current = undefined;
    }
    detached++;
  }
  if (current && versionOf(await modules(current)) === versionOf(await modules(page))) {
    // v1.8.0：另一页已确认同版时按现有脚本复验，即使准备时重复下载，也要保留不同的上版。
    return await verify(page) && Date.now() < expires;
  }
  if (Date.now() >= expires) return false;
  // v1.8.0：准备时可能漏读缓存。覆盖前按实际生效的两份入口核对，保留仍在使用的同名脚本。
  for (const [url, script] of downloads) {
    for (const owner of owners) {
      if (owner.url === url && await validScript(await cache.match(url), owner.integrity)) return false;
    }
    await cache.put(url, script);
  }
  if (!await complete(page) || Date.now() >= expires) return false;
  // v1.8.0：只写未被引用的槽。超时、拒写或进程中断时，原入口仍指向原上版，无需回滚。
  const slot = current ? (previousKey(current) === PREVIOUS ? ALTERNATE : PREVIOUS) : null;
  if (slot) {
    // v1.8.0：顺序和旧页面同一次写入，不依赖设备时钟，也不另写可能失配的索引。
    const archived = indexed(current, previousKey(current));
    archived.headers.set(ORDER, String(Math.max(orderOf(current), orderOf(fallback)) + 1));
    await cache.put(slot, archived);
  }
  const next = indexed(page, slot);
  if (Date.now() >= expires) return false;
  await cache.put(INDEX, next);
  return true;
}

function bootstrap() {
  return serialized(async () => {
    const cache = await caches.open(CACHE);
    const [current, previous] = await entries((key) => cache.match(key));
    if (await complete(current)) return true;
    // 新缓存尚无入口时才自动安装。已有完整上版的页面继续等待玩家确认。
    if (await complete(previous)) return false;
    return publish(await prepare(), Infinity);
  });
}

let candidate;
// v1.8.0：首次打开就补存入口和主包，首次导航发出的标题图请求也补一次。
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await bootstrap();
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await self.clients.claim();
    await Promise.all(['keyart-title.jpg', 'heroes/survivor.webp', 'favicon.png', 'manifest.webmanifest'].map(async (file) => {
      const url = new URL(file, SCOPE).href;
      if (!await cached(url)) await fetchAsset(url);
    }));
    // 老页面可能还在读上版资源。没有在用的窗口时才回收本目录的旧缓存。
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.some((client) => inScope(new URL(client.url))) || !await complete(await cached(INDEX))) return;
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
  })().catch(() => {}));
});

// v1.8.0：缓存命中时的后台刷新让位给当前画面缺图，避免重连后同时回源。
let refreshing = 0;
async function refreshImage(request) {
  if (refreshing >= 2) return;
  refreshing++;
  try { await fetchAsset(request); }
  finally { refreshing--; }
}

// v1.8.0：检查只读，应用必须重新核对玩家确认的模块清单。
self.addEventListener('message', (event) => {
  const port = event.ports[0];
  if (!port) return;
  if (event.data?.type === 'image') {
    event.waitUntil((async () => {
      const url = new URL(event.data.src);
      if (!inScope(url) || !/\.(webp|png|jpe?g)$/i.test(url.pathname)) return port.postMessage(null);
      const hit = await cachedAsset(url.href);
      const response = hit ?? await fetchAsset(url.href);
      port.postMessage(response.ok ? await response.blob() : null);
      if (hit) await refreshImage(url.href);
    })().catch(() => port.postMessage(null)));
    return;
  }
  event.waitUntil((async () => {
    if (event.data?.type === 'check') return versionOf(await modules(await network(INDEX)));
    const { type, version, token, expires } = event.data ?? {};
    if (type === 'prepare' && version && token && Number.isFinite(expires)) {
      return serialized(async () => {
        const page = await prepare(version);
        if (!page || Date.now() >= expires) return false;
        candidate = { page, token, expires, client: event.source?.id };
        return true;
      });
    }
    if (type === 'commit' && token) {
      return serialized(async () => {
        if (candidate?.token !== token || candidate.client !== event.source?.id) return false;
        const ready = candidate;
        candidate = undefined;
        return publish(ready.page, ready.expires);
      });
    }
    return false;
  })().then((result) => port.postMessage(result), () => port.postMessage(false)));
});

async function pruneScripts() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (windows.some((client) => inScope(new URL(client.url)))) return;
  const job = publishing;
  await job;
  const cache = await caches.open(CACHE);
  // v1.8.0：和导航使用同一对入口。读取中断或缺入口时不清理仍可能用于回退的脚本。
  const [current, previous] = await entries((key) => cache.match(key));
  const live = await modules(current), backup = await modules(previous);
  if (!live.length || (previousKey(current) && !backup.length)) return;
  const keep = new Set([...live, ...backup].map(({ url }) => url));
  for (const key of await cache.keys()) {
    if (job !== publishing) return;
    const url = new URL(key.url);
    if (url.pathname.startsWith(SCOPE.pathname + 'assets/') && url.pathname.endsWith('.js') && !keep.has(url.href)) {
      await cache.delete(key);
    }
  }
}

async function servePage() {
  const seen = detached;
  for (const page of await entries()) {
    if (await complete(page)) return seen === detached ? page : servePage();
  }
  if (await bootstrap()) return cached(INDEX);
  const fallback = await legacyPage();
  if (fallback) return fallback;
  return await network(INDEX) ?? new Response('<!doctype html><meta charset="utf-8"><p>离线中：第一次打开本游戏需要联网</p>', {
    status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

async function fetchAsset(request) {
  const response = await network(request);
  // v1.8.0：缺图返回失败，画布才能改画矢量轮廓。
  if (!response) return new Response(null, { status: 503 });
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  } catch { /* 空间不足时仍可在线使用 */ }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !inScope(url)) return;
  if (url.pathname === SCOPE.pathname || url.pathname === new URL(INDEX).pathname) {
    if (request.mode === 'navigate') {
      event.respondWith(servePage());
      // 没有旧窗口时才清理更早的散列脚本，始终保留最近两份完整入口引用的包。
      event.waitUntil(pruneScripts().catch(() => {}));
    }
    // 普通入口请求直接走网络，检查失败也不能改动离线版本。
    return;
  }
  if (url.pathname.startsWith(SCOPE.pathname + 'assets/') && url.pathname.endsWith('.js')) {
    // 脚本只能由完整发布流程写入，普通资源请求不能预先污染待切换版本。
    event.respondWith((async () => {
      const hit = await cached(request);
      if (hit) return hit;
      const fallback = await legacyPage();
      if ((await modules(fallback)).some((entry) => entry.url === url.href)) {
        const script = await cached(request, LEGACY);
        if (script) return script;
      }
      return await network(request) ?? new Response(null, { status: 503 });
    })());
    return;
  }
  const hit = cachedAsset(request);
  event.respondWith(hit.then((response) => response ?? fetchAsset(request)));
  if (request.destination === 'image') {
    event.waitUntil(hit.then((response) => response && refreshImage(request)));
  }
});
