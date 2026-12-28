import { requestWorker } from '../game/storageGuard';

/**
 * 外部图片资源（v0.7.1）：由 Seedream 生成、放在 public/ 的概念图。
 * 用 BASE_URL 拼路径，兼容 Vite 的相对 base（部署在任意目录 / 根目录都能加载）。
 * loadImage 返回 null 表示尚未解码完成，调用方跳过绘制即可（下一帧再试）。
 */
const cache = new Map<string, HTMLImageElement>();
/** 已通过 img.decode() 异步解码完成的图片集合：避免大图首帧绘制时主线程同步解码卡 20~60ms */
const decoded = new WeakSet<HTMLImageElement>();
// v1.8.0：消息还没返回时，空的图片元素不能当作加载失败。
const waiting = new WeakSet<HTMLImageElement>();
/** v1.7.8：按路径等就绪，失败换图重试时不丢监听；成功后一次性清掉。 */
const readyCallbacks = new Map<string, Set<() => void>>();
/** v1.7.8：标题图即使下载成功也可能解码失败，沿用加载失败的退避重试。 */
const failedDecode = new WeakSet<HTMLImageElement>();
/** 加载失败的图片下次调用时重试（原来失败一次就永远 null）；间隔逐次加倍，最长 8s */
const retryState = new Map<string, { at: number; tries: number }>();
/** 缓存上限：超过后删掉最早未在使用的条目（原来无上限，长时间挂机会一直涨） */
const CACHE_MAX = 320;

/** v1.7.8：启动预热期间只登记缺图；传 null 恢复按需加载。单独使用渲染模块时默认不延迟。 */
let preloadQueue: Set<string> | null = null;
export function setImagePreloadQueue(queue: Set<string> | null): void {
  preloadQueue = queue;
}

// v1.8.0：离线也先读一次本地缓存，失败后等联网再补图。服务停机时仍按退避间隔探测。
// v1.8.0：恢复联网只解除退避，由当前画面按需补图，最多同时重试四张。
let retrying = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    for (const state of retryState.values()) state.at = 0;
    for (const src of readyCallbacks.keys()) if (retryState.has(src)) loadImage(src);
  });
}

export function loadImage(src: string, onReady?: () => void): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  let img = cache.get(src);
  if (img && img.complete && img.naturalWidth > 0 && decoded.has(img)) {
    // 命中时刷新 LRU 位置，避免高频战斗特效/图标被 FIFO 误逐
    cache.delete(src);
    cache.set(src, img);
    onReady?.();
    return img;
  }
  if (onReady) {
    let callbacks = readyCallbacks.get(src);
    if (!callbacks) {
      callbacks = new Set();
      readyCallbacks.set(src, callbacks);
    }
    callbacks.add(onReady);
  }
  if (img && waiting.has(img)) return null;
  if (!img && preloadQueue && src !== ASSET.title) {
    preloadQueue.add(src);
    return null;
  }
  const now = performance.now();
  if (img && img.complete && (img.naturalWidth === 0 || failedDecode.has(img))) {
    // 加载失败：到期后重试
    const rs = retryState.get(src) ?? { at: 0, tries: 0 };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      retryState.set(src, rs);
      return null;
    }
    if (now >= rs.at && retrying < 4) {
      const tries = rs.tries + 1;
      retryState.set(src, { at: now + Math.min(8000, 500 * 2 ** Math.min(4, tries - 1)), tries });
      cache.delete(src);
      img = undefined;
    } else return null;
  }
  if (!img) {
    if (cache.size >= CACHE_MAX) {
      const first = cache.keys().next().value;
      if (first !== undefined) cache.delete(first);
    }
    img = new Image();
    img.decoding = 'async';
    cache.set(src, img);
    const el = img;
    const ready = (): void => {
      if (el.naturalWidth === 0 || cache.get(src) !== el) return;
      // v1.8.0：拒绝旧缓存的透明像素和不能按八个正方形切帧的条带。
      if ((el.naturalWidth === 1 && el.naturalHeight === 1)
        || (/(?:^|\/)(?:heroes|bosses|summons)\//.test(src) && el.naturalWidth !== 8 * el.naturalHeight)) {
        failedDecode.add(el);
        return;
      }
      retryState.delete(src);
      decoded.add(el);
      const callbacks = readyCallbacks.get(src);
      if (!callbacks) return;
      readyCallbacks.delete(src);
      for (const callback of callbacks) callback();
    };
    const afterLoad = (): void => {
      if (el.complete) ready();
      else el.addEventListener('load', ready, { once: true });
    };
    const decode = (url: string): void => {
      el.src = url;
      if (typeof el.decode === 'function') {
        el.decode().then(afterLoad, () => {
          if (src === ASSET.title) failedDecode.add(el);
          else afterLoad();
        });
      } else afterLoad();
    };
    // v1.8.0：离线缓存直接交付图片或缺失状态，避免浏览器反复为已知缺图报网络错误。
    if (import.meta.env.PROD && typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
      waiting.add(el);
      const retry = retryState.has(src);
      if (retry) retrying++;
      void requestWorker({ type: 'image', src: new URL(src, document.baseURI).href }).then((result) => {
        if (retry) retrying--;
        waiting.delete(el);
        if (cache.get(src) !== el) return;
        if (result === null) {
          failedDecode.add(el);
          if (!retryState.has(src)) retryState.set(src, { at: performance.now() + 1500, tries: 2 });
        } else if (result instanceof Blob) {
          const url = URL.createObjectURL(result);
          const release = (): void => URL.revokeObjectURL(url);
          el.addEventListener('load', release, { once: true });
          el.addEventListener('error', release, { once: true });
          decode(url);
        } else decode(src);
      });
    } else decode(src);
  }
  return img.complete && img.naturalWidth > 0 && decoded.has(img) ? img : null;
}

const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

export const ASSET = {
  /** 标题屏主视觉：幸存者 + 火狼面对虫群 */
  title: `${base}keyart-title.jpg`,
  /** 升级 / 异变等菜单的暗色底图 */
  levelup: `${base}keyart-levelup.jpg`,
} as const;

/**
 * 以 cover 方式绘制图片（铺满 w×h、居中裁切），可选缓慢的 Ken Burns 呼吸。
 * 返回 false 表示图片还没加载好。
 */
export function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  zoom = 1,
  panX = 0,
  panY = 0,
): void {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (iw === 0 || ih === 0) return;
  const s = Math.max(w / iw, h / ih) * zoom;
  const dw = iw * s;
  const dh = ih * s;
  ctx.drawImage(img, (w - dw) / 2 + panX, (h - dh) / 2 + panY, dw, dh);
}
