/**
 * 道具的受益对象（v1.3，plan-final 第 1 节）：一件道具的效果要有人接才生效。
 *
 * - 主效果键 = effects 里第一个「流派效果键」（没有则取第一个键，即纯通用件）；
 *   名字、来历、归属幕、受益对象、「需要」都按它定；
 * - 受益对象分 6 组要先有东西接：炮塔 / 随从 / 反伤来源 / 近战武器 / 区域武器 / 灼烧或冰缓武器；
 *   升级池里当前没有这东西时，这张道具卡权重 ×0.25，卡面写「需要：炮塔」；只缺其中一条效果时写「炮塔伤害部分需要：炮塔」（见 Upgrades）；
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

/** 效果键 → 卡面文案里的名字（道具描述与「X部分需要」都用它；放在这里是因为 Items.ts 要在模块顶层调用本文件的函数，不能反向 import） */
// v1.8.0：效果、受益对象、缺少对象三处共用炮台叫法。
export const ITEM_EFFECT_NAME: Readonly<Record<ItemEffectKey, string>> = {
  playerDamageMul: '伤害', playerSpeedMul: '移速', playerCooldownMul: '冷却', playerPickupMul: '拾取范围', playerHpMul: '生命上限',
  playerCritAdd: '暴击率', playerLifestealAdd: '吸血', playerArmorAdd: '护甲', playerRegenAdd: '生命再生',
  // v1.8.0：只提高经验折算出的信用点，存活时间和其他奖励不吃这个倍率。
  xpGainMul: '经验收益', creditMul: '经验折算', chestChanceMul: '宝箱出现率', healMul: '治疗量', dodgeAdd: '闪避率',
  summonDamageMul: '随从伤害', summonSpeedMul: '随从移速', summonCountAdd: '召唤名额', turretDamageMul: '炮台伤害', turretFireRateMul: '炮台射击间隔',
  thornsMul: '反伤', meleeAreaMul: '近战范围', knockMul: '击退', projSpeedMul: '弹速', projSizeMul: '弹体大小', critDamageMul: '暴击伤害',
  burnMul: '灼烧', chillMul: '冰缓', zoneAreaMul: '区域范围',
  enemySpeedMul: '敌人移速', eliteChanceMul: '精英出现率', enemyKnockResistAdd: '敌人击退抗性', hordeIntervalMul: '虫潮间隔',
};

/** 流派效果键 → 受益对象（缺省 = 自身） */
export const BENEFIT_BY_KEY: Readonly<Record<ItemEffectKey, string>> = {
  turretDamageMul: '炮台', turretFireRateMul: '炮台',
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
  turretDamageMul: '炮台', turretFireRateMul: '炮台',
  summonDamageMul: '随从', summonSpeedMul: '随从', summonCountAdd: '随从',
  thornsMul: '反伤来源',
  meleeAreaMul: '近战武器',
  zoneAreaMul: '区域武器',
  burnMul: '灼烧武器', chillMul: '冰缓武器',
  critDamageMul: '暴击来源', projSpeedMul: '射击武器', projSizeMul: '射击武器', playerCooldownMul: '吃冷却加成的武器',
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

export function weaponArch(w: { id: string; arch?: Archetype }): Archetype | undefined {
  return w.arch ?? LEGACY_ARCH[w.id.replace(/_prime$/, '')];
}

// v1.8.0：回程票和脉搏校准器的发牌、补位与卡面都认实际攻击原型
export function refundTargets(w: World, key: 'reward:P01' | 'reward:P26'): World['weapons'] {
  const arch = key === 'reward:P01' ? 'boomerang' : 'nova';
  return w.weapons.filter(weapon => weaponArch(weapon) === arch);
}

function weaponMods(w: { id: string; spec?: { modifiers?: readonly string[] } }): readonly string[] {
  return w.spec?.modifiers ?? [];
}

/** 从真正读取乘区的攻击来源取对象；返回武器编号或角色技能名，由界面翻译武器名。 */
export function effectTargets(world: World, key: ItemEffectKey): string[] {
  // v1.8.0：满掉率时该词条无收益。复合道具的其余词条仍逐项独立判断。
  if (key === 'chestChanceMul' && !canRaiseChestChance(world.difficulty.chestChanceMul)) return [];
  const skill = world.character.skill;
  const pass = world.character.passiveKey;
  const targets = world.weapons.filter(w => {
    const arch = weaponArch(w);
    switch (key) {
      case 'turretDamageMul': case 'turretFireRateMul': return arch === 'turret';
      case 'summonDamageMul': case 'summonSpeedMul': case 'summonCountAdd': return arch === 'summon';
      case 'thornsMul': return w.id === 'thorns';
      case 'meleeAreaMul': return arch === 'orbit' || arch === 'nova' || arch === 'aura' || w.id === 'grenade';
      case 'zoneAreaMul': return arch === 'zone' || arch === 'lob';
      case 'burnMul': return weaponMods(w).includes('burn') || LEGACY_BURN.has(w.id) || (arch === 'summon' && world.character.id === 'beast');
      case 'chillMul': return weaponMods(w).some(m => ['chill','slowzone'].includes(m)) || LEGACY_CHILL.has(w.id);
      case 'projSpeedMul': case 'projSizeMul': return emitsProjectile(w);
      case 'playerCooldownMul': return w.id !== 'orbit' && w.id !== 'orbit_prime' && w.id !== 'thorns';
      case 'critDamageMul': return (world.player.character?.mods.crit ?? 0) + world.player.mods.critAdd > 0 || (world.rewards.owned.has('P13') && w === world.weapons[0] && emitsProjectile(w));
      default: return BENEFIT_BY_KEY[key] === BENEFIT_ALL;
    }
  }).map(w => w.id as string);
  if ((key.startsWith('turret') && skill.kind === 'turret') ||
      ((key === 'summonSpeedMul' || key === 'summonDamageMul') && skill.kind === 'summon') ||
      ((key === 'projSpeedMul' || key === 'projSizeMul') && (skill.kind === 'barrage' || skill.kind === 'turret')) ||
      (key === 'burnMul' && (skill.kind === 'meteor' || pass === 'burnTouch' || (skill.kind === 'summon' && (world.character.id === 'beast' || world.base('T4') > 0)))) || (key === 'chillMul' && skill.kind === 'freeze')) targets.push(skill.name);
  if ((pass === 'thorn' && key === 'thornsMul') || (BENEFIT_BY_KEY[key] === BENEFIT_SELF && key !== 'playerCooldownMul')) targets.push(world.character.name);
  if (skill.kind !== 'summon' && (key === 'summonDamageMul' || key === 'summonSpeedMul') && world.skill.passive.minions.length) targets.push('临时僚机');
  if (key === 'burnMul' && world.rewards.owned.has('P02')) targets.push('折角地图');
  return targets;
}

/** 能从武器更新里射出通用弹体，才吃弹速、弹体和开火钩子。 */
export function emitsProjectile(w: {id: string; arch?: Archetype}): boolean {
  return weaponArch(w) === 'missile' || (!!w.arch && ['bolt','burst','boomerang','turret'].includes(w.arch));
}

// v1.8.0：风向袖标延长弹体寿命，按固定距离折返的镖不会因此飞得更远
export function benefitsFromSleeve(w: { id: string; arch?: Archetype }): boolean {
  return emitsProjectile(w) && weaponArch(w) !== 'boomerang';
}

// v1.8.0：开局赠品、升级候选和已持有物件的受益检查用同一个概率上限。
export function canRaiseChestChance(chance = 1): boolean {
  return chance < 1;
}

export function hasBeneficiary(world: World, key: ItemEffectKey): boolean {
  return effectTargets(world, key).length > 0;
}

/** 缺的受益对象（'' = 不缺）。升级池用它给权重打折，卡面用它写「需要：X」。
 * 一件道具带几条效果、只缺主效果这一条的受益对象时（其余几条现在就生效）：写明是哪一部分需要，如「炮塔伤害部分需要：炮塔」，不把整件说成没用。 */
export function itemNeeds(def: ItemDef, world: World): string {
  const key = itemPrimaryKey(def);
  if (hasBeneficiary(world, key)) return '';
  const target = NEEDS_BY_KEY[key] ?? '';
  const keys = Object.keys(def.effects) as ItemEffectKey[];
  const onlyThisMissing = keys.length > 1 && keys.every((k) => k === key || hasBeneficiary(world, k));
  return target && onlyThisMissing ? `${ITEM_EFFECT_NAME[key]}部分需要：${target}` : target;
}
