/**
 * 外部图片资源（v0.7.1）：由 Seedream 生成、放在 public/ 的概念图。
 * 用 BASE_URL 拼路径，兼容 Vite 的相对 base（部署在任意目录 / 根目录都能加载）。
 * loadImage 返回 null 表示尚未解码完成，调用方跳过绘制即可（下一帧再试）。
 */
const cache = new Map<string, HTMLImageElement>();
/** 加载失败的图片下次调用时重试（原来失败一次就永远 null）；间隔逐次加倍，最长 8s */
const retryState = new Map<string, { at: number; tries: number }>();
/** 缓存上限：超过后删掉最早未在使用的条目（原来无上限，长时间挂机会一直涨） */
const CACHE_MAX = 320;

export function loadImage(src: string): HTMLImageElement | null {
  let img = cache.get(src);
  const now = performance.now();
  if (img && img.complete && img.naturalWidth === 0) {
    // 加载失败：到期后重试
    const rs = retryState.get(src) ?? { at: 0, tries: 0 };
    if (now >= rs.at) {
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
    img.src = src;
    cache.set(src, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

const base = import.meta.env.BASE_URL;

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
