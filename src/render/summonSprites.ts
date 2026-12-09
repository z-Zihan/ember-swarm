/**
 * 召唤物 3D 精灵（v1.0.8）：public/summons/<key>.webp 是 Hyper3D polygen 低模经 three.js
 * 渲染的 8 帧俯视序列（frame 0 头朝右、顺时针每帧 45°），与主角精灵同一套约定。
 * 未加载时返回 false，调用方回退到色块。
 *
 * 注意：本模块只被 GenericWeapon.draw() 调用，自带图片缓存，不依赖 assets.ts
 * （assets.ts 顶层读 import.meta.env，武器逻辑层在测试环境里不应被它拖垮）。
 */
const cache = new Map<string, HTMLImageElement>();

function img(key: string): HTMLImageElement | null {
  if (typeof document === 'undefined') return null;
  let el = cache.get(key);
  if (!el) {
    el = document.createElement('img');
    el.src = `${import.meta.env.BASE_URL}summons/${key}.webp`;
    cache.set(key, el);
  }
  return el;
}

export function summonSpriteReady(key: string): boolean {
  const el = img(key);
  return !!el && el.complete && el.naturalWidth > 0;
}

/** 画一帧召唤物精灵，中心在 (x, y)，边长 size。返回 false = 没有贴图。 */
export function drawSummonSprite(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, size: number, angle: number, alpha = 1): boolean {
  const el = img(key);
  if (!el || !el.complete || el.naturalWidth === 0) return false;
  const cell = el.naturalHeight;
  // 朝向角 → 帧（0 朝右 = frame 0，顺时针每帧 45°）
  const norm = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const frame = Math.round(norm / ((Math.PI * 2) / 8)) % 8;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.drawImage(el, frame * cell, 0, cell, cell, x - size / 2, y - size / 2, size, size);
  ctx.restore();
  return true;
}
