import { loadImage } from './assets';

/**
 * 场景里的宝箱 / 补给箱实物图（v1.6）：public/pickups/<key>.webp，128×128 透明底，正上方略俯视。
 * 原来这两个是程序画的线框方盒（与写实虫子、写实道具图不是一路）。没加载好时返回 false，调用方回退到线框。
 */
export type PickupSpriteKey = 'chest' | 'crate';

function img(key: PickupSpriteKey): HTMLImageElement | null {
  if (typeof document === 'undefined') return null;
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return loadImage(`${base}pickups/${key}.webp`);
}

/** 开局预热，避免第一次见到宝箱时先闪一帧线框 */
export function prewarmPickupSprites(): void {
  img('chest');
  img('crate');
}

/** 以 (x, y) 为中心画一张边长 size 的实物图；返回 false = 贴图没就绪 */
export function drawPickupSprite(ctx: CanvasRenderingContext2D, key: PickupSpriteKey, x: number, y: number, size: number, alpha = 1): boolean {
  const el = img(key);
  if (!el || !el.complete || el.naturalWidth === 0) return false;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.drawImage(el, x - size / 2, y - size / 2, size, size);
  ctx.restore();
  return true;
}
