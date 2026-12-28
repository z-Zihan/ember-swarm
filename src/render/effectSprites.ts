import { loadImage } from './assets';

/**
 * 局内特效贴图（v1.6.1，子涵：「有的技能或者武器还是就是一个纯色的圈」）。
 * 卡片 / HUD 上的武器图早就有，但局内的光环、地面区域、环绕物、冲击波一直是代码画的纯色圆。
 * - public/fx/aura.webp：黑底符文光环（灰度，发光部分越亮越强）
 * - public/fx/zone.webp：黑底焦裂地面（灰度）
 * - public/fx/orb.webp：透明底的三刃环绕物（白芯，按武器配色着色）
 * - public/fx/ebullet.webp：黑底白芯光球（灰度，v1.6.3 敌方子弹，按弹体颜色着色）
 * 黑底灰度图用「乘法着色 + 叠加」画：黑底在叠加模式下不添色，亮处变成武器色；第三张沿用武器母模的着色法。
 * 贴图没加载好时各函数返回 false，调用方回退到原来的纯色画法。
 */
export type GlowKey = 'aura' | 'zone' | 'ebullet' | 'shock' | 'spark' | 'web' | 'print' | 'cone';
export type SolidKey = 'orb' | 'chest' | 'crate' | 'evac' | 'decoy' | 'shard';

const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

const ALL_KEYS: readonly (GlowKey | SolidKey)[] = [
  'aura', 'zone', 'orb', 'chest', 'crate', 'evac', 'ebullet',
  'shock', 'spark', 'web', 'print', 'decoy', 'cone', 'shard',
];

const IMG_SRC: Readonly<Record<string, string>> = Object.fromEntries(
  ALL_KEYS.map((k) => [k, `${base}${k === 'chest' || k === 'crate' || k === 'evac' ? 'pickups' : 'fx'}/${k}.webp`]),
);

function img(key: string): HTMLImageElement | null {
  if (typeof document === 'undefined') return null;
  return loadImage(IMG_SRC[key]!);
}

/** 开局预热 */
export function prewarmEffectSprites(): void {
  for (const k of ALL_KEYS) img(k);
}

/** 二级 LRU 缓存（按贴图 key → color）：满额仅淘汰 1 条最久未用，避免整池清空导致尖峰卡顿 */
const tintBuckets = new Map<string, Map<string, HTMLCanvasElement>>();
const TINT_MAX = 96;
let tintTotal = 0;

/** 切局时释放着色缓存 */
export function clearEffectTintCache(): void {
  for (const bucket of tintBuckets.values()) {
    for (const c of bucket.values()) {
      c.width = 0;
      c.height = 0;
    }
  }
  tintBuckets.clear();
  tintTotal = 0;
}

function evictOldestTint(): void {
  for (const [k, bucket] of tintBuckets) {
    const first = bucket.entries().next();
    if (!first.done) {
      const [col, canvas] = first.value;
      canvas.width = 0;
      canvas.height = 0;
      bucket.delete(col);
      tintTotal--;
      if (bucket.size === 0) tintBuckets.delete(k);
      return;
    }
  }
}

function tinted(key: string, color: string, glow: boolean): HTMLCanvasElement | null {
  let bucket = tintBuckets.get(key);
  let c = bucket?.get(color);
  if (c) {
    // LRU：命中移到桶尾
    bucket!.delete(color);
    bucket!.set(color, c);
    return c;
  }
  const el = img(key);
  if (!el || !el.complete || el.naturalWidth === 0) return null;
  const cap = glow ? 512 : 256;
  const w = Math.min(cap, el.naturalWidth);
  const h = Math.min(cap, el.naturalHeight);
  c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(el, 0, 0, w, h);
  g.fillStyle = color;
  if (glow) {
    // 黑底灰度：白色处变成武器色，黑色保持黑（叠加模式下等于透明）
    g.globalCompositeOperation = 'multiply';
    g.fillRect(0, 0, w, h);
  } else {
    // 透明底：只换色相与饱和度，保留模型明暗；再用原图当遮罩还原透明通道
    g.globalCompositeOperation = 'color';
    g.globalAlpha = 0.92;
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-in';
    g.globalAlpha = 1;
    g.drawImage(el, 0, 0, w, h);
  }
  while (tintTotal >= TINT_MAX) evictOldestTint();
  if (!bucket) {
    bucket = new Map();
    tintBuckets.set(key, bucket);
  }
  bucket.set(color, c);
  tintTotal++;
  return c;
}

/**
 * v1.6.12：画一道按颜色着色的锥形光束底色（叠加混合由调用方负责）。
 * 贴图 fx/cone.webp 尖端在左边缘、轴在竖直正中；这里把它拉伸成「长 len、张角 2×half」的锥形。返回 false = 贴图没就绪。
 */
export function drawEffectCone(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, angle: number, len: number, half: number): boolean {
  const c = tinted('cone', color, true);
  if (!c) return false;
  const w = 2 * len * Math.tan(half) * 1.25 + len * 0.06;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.drawImage(c, 0, -w / 2, len, w);
  ctx.restore();
  return true;
}

/** 光环半径 / 区域半径在贴图里占整张图的比例（出图时定好的） */
const GLOW_RADIUS: Readonly<Record<Exclude<GlowKey, 'cone'>, number>> = { aura: 0.45, zone: 0.47, ebullet: 0.4, shock: 0.66, spark: 0.16, web: 0.88, print: 0.6 };

/**
 * 画一张按颜色着色的发光贴图（叠加混合）。radius 是世界单位下的圆半径；返回 false = 贴图没就绪。
 * 调用方负责 globalAlpha 与混合模式之外的状态；这里只做平移 / 旋转。
 */
export function drawEffectGlow(ctx: CanvasRenderingContext2D, key: GlowKey, color: string, x: number, y: number, radius: number, rot = 0): boolean {
  const c = tinted(key, color, true);
  if (!c) return false;
  const size = radius / GLOW_RADIUS[key as Exclude<GlowKey, 'cone'>];
  const half = size * 0.5;
  if (rot !== 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.drawImage(c, -half, -half, size, size);
    ctx.restore();
  } else {
    ctx.drawImage(c, x - half, y - half, size, size);
  }
  return true;
}

/** 画一个按颜色着色的实体小图（边长 size）；tint 省略时画原图 */
export function drawEffectSolid(ctx: CanvasRenderingContext2D, key: SolidKey, color: string | undefined, x: number, y: number, size: number, rot = 0): boolean {
  let c: CanvasImageSource | null;
  if (color) {
    c = tinted(key, color, false);
  } else {
    const el = img(key);
    c = el && el.complete && el.naturalWidth > 0 ? el : null;
  }
  if (!c) return false;
  const half = size * 0.5;
  if (rot !== 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.drawImage(c, -half, -half, size, size);
    ctx.restore();
  } else {
    ctx.drawImage(c, x - half, y - half, size, size);
  }
  return true;
}
