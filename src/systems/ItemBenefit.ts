/**
 * 道具的受益对象（v1.3，plan-final 第 1 节）：一件道具的效果要有人接才生效。
 *
 * - 主效果键 = effects 里第一个「流派效果键」（没有则取第一个键，即纯通用件）；
 *   名字、来历、归属幕、受益对象、「需要」都按它定；
 * - 受益对象分 6 组要先有东西接：炮塔 / 随从 / 反伤来源 / 近战武器 / 区域武器 / 灼烧或冰缓武器；
 *   升级池里当前没有这东西时，这张道具卡权重 ×0.25，卡面写「需要：炮塔」（见 Upgrades）；
 * - 其余流派键（击退、弹速、暴击…）写「全部武器」，纯属性键写「自身」。
 *
 * 本文件不在模块顶层 import 运行时模块（只用类型），和 Items.ts 一样不参与 Rewards / Combat / 注册表的模块环。
 */
import type { World } from '../game/World';
import type { ItemDef, ItemEffectKey, ItemEffects } from './Items';
import type { Archetype } from '../weapons/catalog/GenericWeapon';

/** 受益对象文案 */
export const BENEFIT_SELF = '自身';
export const BENEFIT_ALL = '全部武器';

/** 流派效果键 → 受益对象（缺省 = 自身） */
export const BENEFIT_BY_KEY: Readonly<Record<ItemEffectKey, string>> = {
  turretDamageMul: '炮塔', turretFireRateMul: '炮塔',
  summonDamageMul: '随从', summonSpeedMul: '随从', summonCountAdd: '随从',
  thornsMul: '反伤来源',
  meleeAreaMul: '近战武器',
  zoneAreaMul: '区域武器',
  burnMul: '灼烧武器', chillMul: '冰缓武器',
  knockMul: BENEFIT_ALL, projSpeedMul: BENEFIT_ALL, projSizeMul: BENEFIT_ALL, critDamageMul: BENEFIT_ALL,
  playerCritAdd: BENEFIT_ALL, playerLifestealAdd: BENEFIT_ALL, playerDamageMul: BENEFIT_ALL,
  playerSpeedMul: BENEFIT_SELF, playerCooldownMul: BENEFIT_SELF, playerPickupMul: BENEFIT_SELF, playerHpMul: BENEFIT_SELF,
  playerArmorAdd: BENEFIT_SELF, playerRegenAdd: BENEFIT_SELF,
  xpGainMul: BENEFIT_SELF, creditMul: BENEFIT_SELF, chestChanceMul: BENEFIT_SELF, healMul: BENEFIT_SELF, dodgeAdd: BENEFIT_SELF,
  enemySpeedMul: BENEFIT_SELF, eliteChanceMul: BENEFIT_SELF, enemyKnockResistAdd: BENEFIT_SELF, hordeIntervalMul: BENEFIT_SELF,
};

/** 需要场上先有受益对象的键 → 缺什么（卡面「需要：X」） */
export const NEEDS_BY_KEY: Readonly<Partial<Record<ItemEffectKey, string>>> = {
  turretDamageMul: '炮塔', turretFireRateMul: '炮塔',
  summonDamageMul: '随从', summonSpeedMul: '随从', summonCountAdd: '随从',
  thornsMul: '反伤来源',
  meleeAreaMul: '近战武器',
  zoneAreaMul: '区域武器',
  burnMul: '灼烧武器', chillMul: '冰缓武器',
};

/** 通用效果键（每件带它的道具每幕都出，homeAct = -1） */
export const GENERIC_ITEM_KEYS: ReadonlySet<string> = new Set<ItemEffectKey>([
  'playerDamageMul', 'playerSpeedMul', 'playerCooldownMul', 'playerPickupMul', 'playerHpMul',
  'playerArmorAdd', 'healMul', 'dodgeAdd', 'xpGainMul', 'creditMul',
]);

/** 道具的主效果键：第一个流派效果键；纯通用件取第一个键 */
export function itemPrimaryKeyOf(effects: ItemEffects): ItemEffectKey {
  for (const k of Object.keys(effects)) if (!GENERIC_ITEM_KEYS.has(k)) return k as ItemEffectKey;
  return (Object.keys(effects)[0] ?? 'playerDamageMul') as ItemEffectKey;
}

export function itemPrimaryKey(def: ItemDef): ItemEffectKey {
  return itemPrimaryKeyOf(def.effects);
}

/** 受益对象（卡面「受益：X」） */
export function itemBenefit(def: ItemDef): string {
  return BENEFIT_BY_KEY[itemPrimaryKey(def)] ?? BENEFIT_SELF;
}

/** 手写武器的原型（目录武器的原型从实例上的 arch 读） */
const LEGACY_ARCH: Readonly<Record<string, Archetype>> = {
  missile: 'missile', orbit: 'orbit', nova: 'nova', arc: 'chain', frost: 'bolt', flamethrower: 'beam',
  grenade: 'lob', boomerang: 'boomerang', wolf: 'summon', thorns: 'aura',
};

/** 手写武器里带灼烧 / 冰缓的 */
const LEGACY_BURN = new Set(['flamethrower']);
const LEGACY_CHILL = new Set(['frost']);

function weaponArch(w: { id: string; arch?: Archetype }): Archetype | undefined {
  return w.arch ?? LEGACY_ARCH[w.id];
}

function weaponMods(w: { id: string; spec?: { modifiers?: readonly string[] } }): readonly string[] {
  return w.spec?.modifiers ?? [];
}

/** 带某个修饰的武器（目录武器看 modifiers，手写武器按 id） */
function hasWeaponWithMod(world: World, mod: 'burn' | 'chill'): boolean {
  const legacy = mod === 'burn' ? LEGACY_BURN : LEGACY_CHILL;
  return world.weapons.some((w) => weaponMods(w).includes(mod) || legacy.has(w.id));
}

/** 这一局里，某条效果键现在有没有东西接它 */
export function hasBeneficiary(world: World, key: ItemEffectKey): boolean {
  const skill = world.character.skill.kind;
  const arches = world.weapons.map((w) => weaponArch(w));
  const ids = world.weapons.map((w) => w.id);
  switch (key) {
    case 'turretDamageMul':
    case 'turretFireRateMul':
      return arches.includes('turret') || skill === 'turret';
    case 'summonDamageMul':
    case 'summonSpeedMul':
    case 'summonCountAdd':
      return arches.includes('summon') || ids.includes('wolf') || skill === 'summon';
    case 'thornsMul':
      return ids.includes('thorns') || skill === 'fortify' || world.character.passiveKey === 'thorn';
    case 'meleeAreaMul':
      return arches.some((a) => a === 'orbit' || a === 'nova' || a === 'aura');
    case 'zoneAreaMul':
      return arches.some((a) => a === 'zone' || a === 'lob');
    case 'burnMul':
      return hasWeaponWithMod(world, 'burn');
    case 'chillMul':
      return hasWeaponWithMod(world, 'chill');
    default:
      return true;
  }
}

/** 缺的受益对象（'' = 不缺）。升级池用它给权重打折，卡面用它写「需要：X」 */
export function itemNeeds(def: ItemDef, world: World): string {
  const key = itemPrimaryKey(def);
  if (hasBeneficiary(world, key)) return '';
  return NEEDS_BY_KEY[key] ?? '';
}
