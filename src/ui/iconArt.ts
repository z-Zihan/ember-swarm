import type { MutationId } from '../systems/Mutations';
import { drawWeaponSprite, isWeaponIconId } from '../render/weaponSprites';
import type { PassiveId } from '../systems/Passives';
import type { UpgradeIcon } from '../systems/Upgrades';
import { baseWeaponOf } from '../weapons/registry';
import { EVOLVED_WEAPON_IDS, type WeaponId } from '../weapons/Weapon';
import { loadImage } from '../render/assets';

/**
 * AI 生成的图标（v0.7.3）：public/icons/ 下按 id 命名的 192px 圆形 WebP。
 * 调用方在图片未加载或没有对应图标时回退到几何线框图标。
 */
const base = import.meta.env.BASE_URL;

const WEAPON_ART: Readonly<Partial<Record<WeaponId, string>>> = {
  missile: 'weapon-missile',
  orbit: 'weapon-orbit',
  nova: 'weapon-nova',
  arc: 'weapon-arc',
  flamethrower: 'weapon-flamethrower',
  grenade: 'weapon-grenade',
  boomerang: 'weapon-boomerang',
  frost: 'weapon-frost',
  wolf: 'weapon-wolf',
  thorns: 'weapon-thorns',
};

const MUTATION_ART: Readonly<Record<MutationId, string>> = {
  swiftHorde: 'mutation-swiftHorde',
  armoredHorde: 'mutation-armoredHorde',
  stormRampage: 'mutation-stormRampage',
  eliteHunt: 'mutation-eliteHunt',
  dullRounds: 'mutation-dullRounds',
  greedPenalty: 'mutation-greedPenalty',
};

/** 没有生成图片的被动（追踪仪）：不在这里登记，drawIconArt 返回 false 后由 icons.ts 画几何图标 */
const PASSIVE_ART: Readonly<Partial<Record<PassiveId, string>>> = {
  swiftboots: 'passive-swiftboots',
  power: 'passive-power',
  cooldown: 'passive-cooldown',
  magnet: 'passive-magnet',
  armor: 'passive-armor',
  regen: 'passive-regen',
};

function srcFor(id: string): string | null {
  if (id in MUTATION_ART) return `${base}icons/${MUTATION_ART[id as MutationId]}.webp`;
  if (id in PASSIVE_ART) return `${base}icons/${PASSIVE_ART[id as PassiveId]}.webp`;
  if (EVOLVED_WEAPON_IDS.has(id as WeaponId)) id = baseWeaponOf(id as WeaponId);
  if (id in WEAPON_ART) return `${base}icons/${WEAPON_ART[id as WeaponId]}.webp`;
  return null;
}

const srcs = new Map<string, string | null>();
for (const id of [...Object.keys(MUTATION_ART), ...Object.keys(PASSIVE_ART), ...Object.keys(WEAPON_ART)]) {
  srcs.set(id, srcFor(id));
}

/**
 * 画一张生成图标（圆形裁切）。返回 false 表示该 id 没有图标或图片还没解码完成，调用方据此回退。
 * size 为圆的直径（世界/屏幕像素，由调用方决定）。
 */
export function drawIconArt(ctx: CanvasRenderingContext2D, id: UpgradeIcon | MutationId, cx: number, cy: number, size: number): boolean {
  // v1.0.5：武器用 3D 母模着色的专属图标（取代圆形 AI 图标 / 几何线框）
  if (isWeaponIconId(id) && drawWeaponSprite(ctx, id, cx, cy, size * 1.08)) return true;
  let src = srcs.get(id);
  if (src === undefined) {
    src = srcFor(id);
    srcs.set(id, src);
  }
  if (!src) return false;
  const img = loadImage(src);
  if (!img) return false;
  const r = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(img, cx - r, cy - r, size, size);
  ctx.restore();
  return true;
}
