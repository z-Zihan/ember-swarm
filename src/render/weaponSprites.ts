/**
 * 武器 3D 精灵（v1.0.5）：
 * - public/wmodels/<母模>.webp：36 个 Hyper3D 低模渲染的单体图标（12 原型 × 3），局内作为环绕主角的浮游炮
 * - public/weapons/<weaponId>.webp：每把武器按自身颜色着色的专属图标（156 目录 + 10 手写 + 2 进化 + 400 把 weapons-v12），用于卡片 / HUD
 *   专属图没加载好时，weapons-v12 武器走 drawComposedWeapon（母模 × 配色 × 配件）顶上。
 * 母模按原型分配：目录武器 id 形如 g_<archetype>_<nn>，第 n 把用第 (n-1)%3 个母模；手写 10 把手工指定。
 */
import type { WeaponId } from '../weapons/Weapon';
import { loadImage } from './assets';
import { CATALOG_SPRITE_IDS, weaponDefOf } from '../weapons/registry';

const base = import.meta.env.BASE_URL;

const HAND: Readonly<Record<string, string>> = {
  missile: 'missile0',
  missile_prime: 'missile0',
  orbit: 'orbit1',
  orbit_prime: 'orbit2',
  nova: 'nova1',
  arc: 'chain0',
  flamethrower: 'beam2',
  grenade: 'lob1',
  boomerang: 'boomerang0',
  frost: 'beam1',
  wolf: 'summon0',
  thorns: 'zone1',
};

/** 剥离目录超构觉醒前缀 evo:，使进化体完整复用母模与 3D 武器精灵 */
function stripEvo(id: string): string {
  return id.startsWith('evo:') ? id.slice(4) : id;
}

/** 武器 id → 母模 key */
export function weaponModelOf(id: string): string {
  const baseId = stripEvo(id);
  if (HAND[baseId]) return HAND[baseId];
  const m = /^g_([a-z]+)_(\d+)$/.exec(baseId);
  return m?.[1] && m[2] ? `${m[1]}${(parseInt(m[2], 10) - 1) % 3}` : 'bolt0';
}

/** 是不是武器 id（图标层用来决定先试 3D 精灵） */
export function isWeaponIconId(id: string): boolean {
  const baseId = stripEvo(id);
  return baseId in HAND || /^g_[a-z]+_\d+$/.test(baseId);
}

/** 武器图标深色圆底预渲染画布（全局只建一次，消除手机 HUD 每帧 6 次 createRadialGradient） */
let roundBgCanvas: HTMLCanvasElement | null = null;
function getRoundBg(): HTMLCanvasElement | null {
  if (roundBgCanvas) return roundBgCanvas;
  if (typeof document === 'undefined') return null;
  const S = 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  const r = S / 2;
  const grad = g.createRadialGradient(r, r, r * 0.2, r, r, r);
  grad.addColorStop(0, 'rgba(40,36,30,0.95)');
  grad.addColorStop(1, 'rgba(16,14,12,0.95)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(r, r, r, 0, Math.PI * 2);
  g.fill();
  roundBgCanvas = c;
  return c;
}

function drawRoundBg(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number): void {
  const bg = getRoundBg();
  const r = size / 2;
  if (bg) {
    ctx.drawImage(bg, cx - r, cy - r, size, size);
    return;
  }
  ctx.fillStyle = 'rgba(24,22,19,0.95)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

const weaponSrcCache = new Map<string, string>();
function weaponSrcOf(id: string): string {
  let s = weaponSrcCache.get(id);
  if (!s) {
    s = `${base}weapons/${stripEvo(id)}.webp`;
    weaponSrcCache.set(id, s);
  }
  return s;
}

const modelSrcCache = new Map<string, string>();
function modelSrcOf(key: string): string {
  let s = modelSrcCache.get(key);
  if (!s) {
    s = `${base}wmodels/${key}.webp`;
    modelSrcCache.set(key, s);
  }
  return s;
}

/** 画某把武器的专属图标（带深色圆底）；支持 evo:<id> 超构武器复用原型精灵并叠加金色外环；返回 false = 还没加载好 */
export function drawWeaponSprite(ctx: CanvasRenderingContext2D, id: string, cx: number, cy: number, size: number, round = true): boolean {
  const evolvedEvo = id.startsWith('evo:');
  const baseId = stripEvo(id);
  const r = size / 2;
  const img = CATALOG_SPRITE_IDS.has(baseId) || HAND[baseId] ? loadImage(weaponSrcOf(baseId)) : null;
  if (!(img && img.complete && img.naturalWidth > 0)) {
    // 没有专属图，或专属图还没加载好 / 加载失败：目录武器用所在原型的 3D 母模（局内浮游炮同一套）顶上，
    // 保证卡片 / HUD 上不是空圈；手写武器交给调用方回退到几何线框
    if (HAND[baseId] || !/^g_[a-z]+_\d+$/.test(baseId)) return false;
    const model = loadImage(modelSrcOf(weaponModelOf(baseId)));
    if (!model || !model.complete || model.naturalWidth === 0) return false;
    if (round) drawRoundBg(ctx, cx, cy, size);
    drawComposedWeapon(ctx, baseId, model, cx, cy, size);
    if (evolvedEvo) {
      ctx.save();
      ctx.strokeStyle = '#ffd98a';
      ctx.lineWidth = Math.max(1.2, size * 0.06);
      ctx.beginPath();
      ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    return true;
  }
  if (round) drawRoundBg(ctx, cx, cy, size);
  ctx.drawImage(img, cx - r, cy - r, size, size);
  if (evolvedEvo) {
    ctx.save();
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = Math.max(1.2, size * 0.06);
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  return true;
}

const TINT_MAX = 64;
const TINT_SIZE = 96;
const tintBuckets = new Map<string, Map<string, HTMLCanvasElement>>();
let tintTotal = 0;

/** 切局时释放武器母模着色缓存 */
export function clearWeaponTintCache(): void {
  for (const bucket of tintBuckets.values()) {
    for (const c of bucket.values()) {
      c.width = 0;
      c.height = 0;
    }
  }
  tintBuckets.clear();
  tintTotal = 0;
}

function evictOldestModelTint(): void {
  for (const [src, bucket] of tintBuckets) {
    const first = bucket.entries().next();
    if (!first.done) {
      const [col, canvas] = first.value;
      canvas.width = 0;
      canvas.height = 0;
      bucket.delete(col);
      tintTotal--;
      if (bucket.size === 0) tintBuckets.delete(src);
      return;
    }
  }
}

/** 母模按武器自身配色着色（'color' 混合：只换色相与饱和度，保留模型的明暗）；单条 LRU 淘汰，避免整池清空尖峰 */
function tintedModel(model: HTMLImageElement, color: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  let bucket = tintBuckets.get(model.src);
  let c = bucket?.get(color);
  if (c) {
    bucket!.delete(color);
    bucket!.set(color, c);
    return c;
  }
  while (tintTotal >= TINT_MAX) evictOldestModelTint();
  c = document.createElement('canvas');
  const tw = Math.min(TINT_SIZE, model.naturalWidth);
  const th = Math.min(TINT_SIZE, model.naturalHeight);
  c.width = tw;
  c.height = th;
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(model, 0, 0, tw, th);
  g.globalCompositeOperation = 'color';
  g.globalAlpha = 0.9;
  g.fillStyle = color;
  g.fillRect(0, 0, tw, th);
  // 混合模式在透明底上等同直接覆盖：着色后用模型本身当遮罩，把四角的透明通道还原回去
  g.globalCompositeOperation = 'destination-in';
  g.globalAlpha = 1;
  g.drawImage(model, 0, 0, tw, th);
  if (!bucket) {
    bucket = new Map();
    tintBuckets.set(model.src, bucket);
  }
  bucket.set(color, c);
  tintTotal++;
  return c;
}

/**
 * v1.2.0（子涵：「很多武器没有生成图片」）：weapons-v12 的 400 把没有专属图，原来同一原型内只是母模 3 选 1，
 * 图标大量重复。这里按「archetype + id」组合出差异：母模 × 武器配色 × 附加小配件（瞄具 / 弹鼓 / 炮管 / 护木，由 id 哈希选）。
 */
function drawComposedWeapon(ctx: CanvasRenderingContext2D, id: string, model: HTMLImageElement, cx: number, cy: number, size: number): void {
  const tinted = tintedModel(model, weaponDefOf(id as WeaponId).color) ?? model;
  ctx.drawImage(tinted, cx - size / 2, cy - size / 2, size, size);
  // FNV-1a：用 id 选配件，同一把武器每次画出来都一样
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const u = size / 128;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(u, u);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  switch (h % 4) {
    case 0: { // 瞄具：顶部的小望远镜 + 琥珀镜片
      ctx.translate(0, -25);
      ctx.fillStyle = '#2b2e34';
      ctx.beginPath();
      ctx.roundRect(-15, -5, 30, 10, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffcf7a';
      ctx.beginPath();
      ctx.arc(12, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4a4f57';
      ctx.fillRect(-3, 5, 6, 6);
      break;
    }
    case 1: { // 弹鼓：下部的圆鼓 + 铆钉
      ctx.translate(2, 24);
      ctx.fillStyle = '#3a332c';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#8a6a43';
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#c9b07a';
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 9, Math.sin(a) * 9, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 2: { // 加长炮管：右前方的炮管 + 炮口环
      ctx.translate(30, 6);
      ctx.fillStyle = '#23262b';
      ctx.beginPath();
      ctx.roundRect(-11, -4, 24, 8, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#8a6a43';
      ctx.fillRect(9, -5, 4, 10);
      break;
    }
    default: { // 护木：中下部的木质护木 + 两道箍
      ctx.translate(-6, 16);
      ctx.fillStyle = '#6b4a2b';
      ctx.beginPath();
      ctx.roundRect(-14, -5.5, 28, 11, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2b2e34';
      ctx.fillRect(-7, -5.5, 3, 11);
      ctx.fillRect(5, -5.5, 3, 11);
    }
  }
  ctx.restore();
}

/** 画母模（局内浮游炮用，不裁圆）；模型图没加载好时画一个矢量替身，不让浮游炮凭空消失 */
export function drawWeaponModel(ctx: CanvasRenderingContext2D, key: string, cx: number, cy: number, size: number, alpha = 1, fallbackColor?: string): boolean {
  const img = loadImage(modelSrcOf(key));
  if (!img || !img.complete || img.naturalWidth === 0) {
    drawWeaponFallback(ctx, cx, cy, size, alpha, fallbackColor ?? '#c9a86a');
    return false;
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
  return true;
}

/** 矢量替身：小型浮游炮轮廓（机身 + 炮管 + 尾灯），与真实母模的视角一致（朝右） */
function drawWeaponFallback(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, alpha: number, color: string): void {
  const s = size / 26;
  ctx.save();
  ctx.globalAlpha = alpha * 0.95;
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  // 炮管
  ctx.fillStyle = '#3a3d44';
  ctx.fillRect(2, -2.2, 11, 4.4);
  ctx.fillStyle = '#1f2126';
  ctx.fillRect(11, -3, 3, 6);
  // 机身
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-11, 0);
  ctx.lineTo(-6, -7);
  ctx.lineTo(4, -6);
  ctx.lineTo(5, 6);
  ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // 亮面
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(-6, -6, 10, 2.4);
  // 尾灯
  ctx.fillStyle = '#ffcf7a';
  ctx.beginPath();
  ctx.arc(-10.5, 0, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
