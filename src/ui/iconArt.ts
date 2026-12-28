import { drawWeaponSprite, isWeaponIconId } from '../render/weaponSprites';
import type { PassiveId } from '../systems/Passives';
import type { UpgradeIcon } from '../systems/Upgrades';
import { baseWeaponOf } from '../weapons/registry';
import { isEvolvedWeaponId, type WeaponId } from '../weapons/Weapon';
import { loadImage } from '../render/assets';
import type { MutationId } from '../systems/Mutations';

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

const UPGRADE_ART: Readonly<Record<'heal' | 'supply', string>> = {
  heal: 'upgrade-heal',
  supply: 'upgrade-supply',
};

/** 七个被动都有生成图（v1.3 补了追踪仪） */
const PASSIVE_ART: Readonly<Partial<Record<PassiveId, string>>> = {
  swiftboots: 'passive-swiftboots',
  power: 'passive-power',
  cooldown: 'passive-cooldown',
  magnet: 'passive-magnet',
  armor: 'passive-armor',
  regen: 'passive-regen',
  homing: 'passive-homing',
};

/**
 * v1.6.5（子涵：异变卡片的图标也换成生图）：51 种异变都有生成的圆盘徽章图
 * `public/icons/mutation-<id>.webp`（192px，与被动 / 道具图标同一套画法）；没有对应文件时回退到线框图标。
 */
const MUTATION_ART_IDS: ReadonlySet<string> = new Set([
  'swiftHorde', 'sprinters', 'crawlers', 'denseHorde', 'endlessTide', 'trickle', 'swarmMind', 'regenerating', 'frenzy', 'rangedHorde',
  'armoredHorde', 'ironHide', 'glassCannon', 'savage', 'brutal', 'titan', 'eliteHunt', 'eliteParade', 'bossRush', 'twinBoss',
  'stormRampage', 'stormFury', 'burningEdge', 'calmStorm', 'dullRounds', 'rustyBlades', 'greedPenalty', 'shortArms', 'heavyBoots',
  'slowHands', 'frailBody', 'noHealing', 'scarceLoot', 'darkNight', 'adrenaline', 'quickdraw', 'keenEye', 'vampiric', 'thickSkin',
  'fastLearner', 'regenerator', 'secondWind', 'lucky', 'hoarder', 'apocalypse', 'ironRain', 'bloodMoon', 'famine', 'hunters',
  'glassFortress', 'overcharge',
]);

function srcFor(id: string): string | null {
  if (MUTATION_ART_IDS.has(id)) return `${base}icons/mutation-${id}.webp`;
  if (id in UPGRADE_ART) return `${base}icons/${UPGRADE_ART[id as 'heal' | 'supply']}.webp`;
  if (id in PASSIVE_ART) return `${base}icons/${PASSIVE_ART[id as PassiveId]}.webp`;
  if (isEvolvedWeaponId(id as WeaponId)) id = baseWeaponOf(id as WeaponId);
  if (id in WEAPON_ART) return `${base}icons/${WEAPON_ART[id as WeaponId]}.webp`;
  return null;
}

const srcs = new Map<string, string | null>();
for (const id of [...Object.keys(UPGRADE_ART), ...Object.keys(PASSIVE_ART), ...Object.keys(WEAPON_ART)]) {
  srcs.set(id, srcFor(id));
}

/**
 * 画一张生成图标（圆形裁切）。返回 false 表示该 id 没有图标或图片还没解码完成，调用方据此回退。
 * size 为圆的直径（世界/屏幕像素，由调用方决定）。
 */
export function drawIconArt(ctx: CanvasRenderingContext2D, id: UpgradeIcon, cx: number, cy: number, size: number): boolean {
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

const MUTATION_SRC: ReadonlyMap<string, string> = new Map(
  [...MUTATION_ART_IDS].map((id) => [id, `${base}icons/mutation-${id}.webp`]),
);

/**
 * v1.6.5：异变的生成图标（圆形裁切到 radius）。返回 false = 没有图或还没解码完成，调用方回退到线框图标。
 */
export function drawMutationArt(ctx: CanvasRenderingContext2D, id: MutationId, cx: number, cy: number, radius: number, alpha = 1): boolean {
  const src = MUTATION_SRC.get(id);
  if (!src) return false;
  const img = loadImage(src);
  if (!img) return false;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.restore();
  return true;
}
