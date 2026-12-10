/**
 * 主角 3D 精灵（v1.0.5）：public/heroes/<characterId>.webp 是 Hyper3D 模型经 three.js 渲染的
 * 8 帧俯视序列（frame 0 头朝右、顺时针每帧 45°；frame 2 正对镜头，用作选角页立绘）。
 * 未加载 / 没有对应文件时返回 false，调用方回退到矢量画法。
 */
import { loadImage } from './assets';

const base = import.meta.env.BASE_URL;
export const HERO_FRAMES = 8;
/** 选角页 / 详情用的正面帧（头朝屏幕下方） */
export const HERO_PORTRAIT_FRAME = 2;

const whiteCache = new Map<string, HTMLCanvasElement>();

/** 按需预载当前出战主角贴图 */
export function preloadHeroSprite(id: string): void {
  loadImage(`${base}heroes/${id}.webp`);
}

/** 切局时释放主角纯白剪影画布 */
export function clearHeroWhiteCache(): void {
  for (const c of whiteCache.values()) {
    c.width = 0;
    c.height = 0;
  }
  whiteCache.clear();
}

function whiteSilhouette(src: HTMLImageElement, key: string): HTMLCanvasElement {
  const hit = whiteCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = src.naturalWidth;
  c.height = src.naturalHeight;
  const g = c.getContext('2d');
  if (g) {
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
  }
  whiteCache.set(key, c);
  return c;
}

/** 图片是否已就绪（选角页用它决定画精灵还是回退圆点） */
export function heroSpriteReady(id: string): boolean {
  const img = loadImage(`${base}heroes/${id}.webp`);
  return !!img && img.complete && img.naturalWidth > 0;
}

/** 朝向角 → 帧（0 朝右 = frame 0，顺时针） */
export function heroFrameFor(angle: number): number {
  const norm = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return Math.round(norm / ((Math.PI * 2) / HERO_FRAMES)) % HERO_FRAMES;
}

/**
 * 画一帧主角精灵，中心在 (x, y)，边长 size（保持正方）。flash > 0 时叠一层白色剪影。
 * 返回 false = 没有贴图（调用方回退）。
 */
export function drawHeroSprite(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, size: number, frame: number, flash = 0): boolean {
  const src = `${base}heroes/${id}.webp`;
  const img = loadImage(src);
  if (!img || !img.complete || img.naturalWidth === 0) return false;
  const cell = img.naturalHeight;
  ctx.drawImage(img, frame * cell, 0, cell, cell, x - size / 2, y - size / 2, size, size);
  if (flash > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.7, flash);
    ctx.drawImage(whiteSilhouette(img, src), frame * cell, 0, cell, cell, x - size / 2, y - size / 2, size, size);
    ctx.restore();
  }
  return true;
}
