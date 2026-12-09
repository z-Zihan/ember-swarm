/**
 * 武器 3D 精灵（v1.0.5）：
 * - public/wmodels/<母模>.webp：36 个 Hyper3D 低模渲染的单体图标（12 原型 × 3），局内作为环绕主角的浮游炮
 * - public/weapons/<weaponId>.webp：每把武器按自身颜色着色的专属图标（150 目录 + 10 手写 + 2 进化），用于卡片 / HUD
 * 母模按原型分配：目录武器 id 形如 g_<archetype>_<nn>，第 n 把用第 (n-1)%3 个母模；手写 10 把手工指定。
 */
import { loadImage } from './assets';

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

/** 武器 id → 母模 key */
export function weaponModelOf(id: string): string {
  if (HAND[id]) return HAND[id];
  const m = /^g_([a-z]+)_(\d+)$/.exec(id);
  return m?.[1] && m[2] ? `${m[1]}${(parseInt(m[2], 10) - 1) % 3}` : 'bolt0';
}

/** 是不是武器 id（图标层用来决定先试 3D 精灵） */
export function isWeaponIconId(id: string): boolean {
  return id in HAND || /^g_[a-z]+_\d+$/.test(id);
}

/** 画某把武器的专属图标（带深色圆底）；返回 false = 还没加载好 */
export function drawWeaponSprite(ctx: CanvasRenderingContext2D, id: string, cx: number, cy: number, size: number, round = true): boolean {
  const img = loadImage(`${base}weapons/${id}.webp`);
  if (!img || !img.complete || img.naturalWidth === 0) return false;
  const r = size / 2;
  ctx.save();
  if (round) {
    const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    g.addColorStop(0, 'rgba(40,36,30,0.95)');
    g.addColorStop(1, 'rgba(16,14,12,0.95)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.drawImage(img, cx - r, cy - r, size, size);
  ctx.restore();
  return true;
}

/** 画母模（局内浮游炮用，不裁圆）；返回 false = 没加载好 */
export function drawWeaponModel(ctx: CanvasRenderingContext2D, key: string, cx: number, cy: number, size: number, alpha = 1): boolean {
  const img = loadImage(`${base}wmodels/${key}.webp`);
  if (!img || !img.complete || img.naturalWidth === 0) return false;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
  return true;
}
