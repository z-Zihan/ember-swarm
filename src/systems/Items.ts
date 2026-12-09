/**
 * 道具（v1.2，子涵 2026-12-09：「道具种类还是太少，来来回回就那么几个」）。
 *
 * - 可重复获得的「装备类道具」：Codex 批 + CC 批，效果完全相同的已合并（只留 id 最小的一件，v1.3：400 → 328 件），同一道具最多升到 max 级；
 * - 每件带出处（v1.3）：homeAct（-1 = 通用，每幕都出）、flavor（街坊班组留下的物件）、benefit（受益对象，见 ItemBenefit.ts）；
 *   名字 = 本幕物件 + 用途（按主效果键定用途词），不再用手写名字与材料词；
 * - desc 不再手写，由 effects 生成（见 effectText / itemLevelDesc），数值与实际一致；
 * - 效果只用 ITEM_EFFECT_KEYS 里的 32 个键：倍率键按等级累乘、增量键按等级累加（见 itemBonuses）；
 * - 玩家身上记 items: Record<id, level>；道具以「道具」类升级卡出现（key = `item:<id>`，见 Upgrades.itemOption）；
 * - 玩家侧键在 Passives.computeModifiers 并入 PlayerModifiers；世界侧 8 个键由 World.refreshItemMods 并入 difficulty；
 *   其余战斗键在各自的结算点乘入（见各处「v1.2 道具」注释）。
 *
 * Items.ts 的数据层只引类型与 ItemBenefit.ts（后者也只引类型），避免和 Rewards / Combat / 注册表形成模块环。
 */
import type { BuildPref } from './BuildPrefs';
import { BENEFIT_BY_KEY, BENEFIT_SELF, itemPrimaryKeyOf } from './ItemBenefit';

export type ItemEffectKey =
  | 'playerDamageMul' | 'playerSpeedMul' | 'playerCooldownMul' | 'playerPickupMul' | 'playerHpMul'
  | 'playerCritAdd' | 'playerLifestealAdd' | 'playerArmorAdd' | 'playerRegenAdd'
  | 'xpGainMul' | 'creditMul' | 'chestChanceMul' | 'healMul' | 'dodgeAdd'
  | 'summonDamageMul' | 'summonSpeedMul' | 'summonCountAdd' | 'turretDamageMul' | 'turretFireRateMul'
  | 'thornsMul' | 'meleeAreaMul' | 'knockMul' | 'projSpeedMul' | 'projSizeMul' | 'critDamageMul'
  | 'burnMul' | 'chillMul' | 'zoneAreaMul'
  | 'enemySpeedMul' | 'eliteChanceMul' | 'enemyKnockResistAdd' | 'hordeIntervalMul';

export type ItemEffects = Readonly<Partial<Record<ItemEffectKey, number>>>;

/** 全部效果键（32 个）；道具数据里出现其它键会在 tsc 阶段报错 */
export const ITEM_EFFECT_KEYS: readonly ItemEffectKey[] = [
  'playerDamageMul', 'playerSpeedMul', 'playerCooldownMul', 'playerPickupMul', 'playerHpMul',
  'playerCritAdd', 'playerLifestealAdd', 'playerArmorAdd', 'playerRegenAdd',
  'xpGainMul', 'creditMul', 'chestChanceMul', 'healMul', 'dodgeAdd',
  'summonDamageMul', 'summonSpeedMul', 'summonCountAdd', 'turretDamageMul', 'turretFireRateMul',
  'thornsMul', 'meleeAreaMul', 'knockMul', 'projSpeedMul', 'projSizeMul', 'critDamageMul',
  'burnMul', 'chillMul', 'zoneAreaMul',
  'enemySpeedMul', 'eliteChanceMul', 'enemyKnockResistAdd', 'hordeIntervalMul',
];

/** 增量键（按等级累加）；其余都是倍率键（按等级累乘） */
export const ITEM_ADD_KEYS: ReadonlySet<string> = new Set<ItemEffectKey>([
  'playerCritAdd', 'playerLifestealAdd', 'playerArmorAdd', 'playerRegenAdd', 'dodgeAdd', 'summonCountAdd', 'enemyKnockResistAdd',
]);

/** 世界侧键：由 World 并入 difficulty（刷怪 / 敌人 / 结算读取那里） */
export const ITEM_WORLD_KEYS: readonly ItemEffectKey[] = ['xpGainMul', 'creditMul', 'chestChanceMul', 'hordeIntervalMul', 'eliteChanceMul', 'enemySpeedMul', 'enemyKnockResistAdd'];

export type ItemRarity = 1 | 2 | 3 | 4 | 5;

export interface ItemDef {
  readonly id: string;
  readonly name: string;
  readonly rarity: ItemRarity;
  /** 流派归属：升级池里玩家选了该流派时，这张道具卡权重 ×2 */
  readonly pref: BuildPref;
  /** 最高等级 */
  readonly max: number;
  /** 每级效果 */
  readonly effects: ItemEffects;
  /** 卡面文案（由 effects 生成，不手写） */
  readonly desc: string;
  /** 卡面主色（按稀有度） */
  readonly color: string;
  /** 出处幕（0~4）；-1 = 通用件，每一幕的升级池都出 */
  readonly homeAct: number;
  /** 物件来历：街坊班组撤走前留下的东西，一句话 */
  readonly flavor: string;
  /** 受益对象（炮塔 / 随从 / 反伤来源 / 近战武器 / 区域武器 / 灼烧武器 / 冰缓武器 / 全部武器 / 自身） */
  readonly benefit: string;
}

/** 道具主色（与 Rewards.RARITY_COLOR 同值；这里不 import Rewards 以免模块环） */
export const ITEM_RARITY_COLOR: Readonly<Record<ItemRarity, string>> = { 1: '#B9B5AC', 2: '#8BCAA1', 3: '#93BFFF', 4: '#C9A6F1', 5: '#FFD878' };

/** 一行道具数据（名字、文案、出处都由 effects 推出来，见 finalizeItems） */
interface ItemRow {
  readonly id: string;
  readonly rarity: ItemRarity;
  readonly pref: BuildPref;
  readonly max: number;
  readonly effects: ItemEffects;
}

const I = (id: string, rarity: ItemRarity, pref: BuildPref, max: number, effects: ItemEffects): ItemRow => ({
  id, rarity, pref, max, effects,
});

/** Codex 批：设计稿数据（i001 ~ i200） */
const CODEX_ROWS: readonly ItemRow[] = [
  I('i001', 1, 'melee', 3, { meleeAreaMul: 1.06 }),
  I('i002', 1, 'melee', 3, { thornsMul: 1.11 }),
  I('i003', 1, 'melee', 3, { knockMul: 1.12 }),
  I('i004', 1, 'melee', 3, { thornsMul: 1.12 }),
  I('i005', 1, 'melee', 3, { meleeAreaMul: 1.07 }),
  I('i006', 1, 'melee', 3, { knockMul: 1.13 }),
  I('i007', 1, 'melee', 3, { meleeAreaMul: 1.08 }),
  I('i008', 1, 'melee', 3, { thornsMul: 1.13 }),
  I('i009', 1, 'melee', 3, { knockMul: 1.14 }),
  I('i010', 1, 'melee', 3, { knockMul: 1.1, playerHpMul: 1.06 }),
  I('i011', 1, 'ranged', 3, { projSpeedMul: 1.08 }),
  I('i012', 1, 'ranged', 3, { projSizeMul: 1.06 }),
  I('i013', 1, 'ranged', 3, { critDamageMul: 1.1 }),
  I('i014', 1, 'ranged', 3, { projSpeedMul: 1.09 }),
  I('i015', 1, 'ranged', 3, { projSizeMul: 1.07 }),
  I('i016', 1, 'ranged', 3, { critDamageMul: 1.11 }),
  I('i017', 1, 'ranged', 3, { projSpeedMul: 1.1 }),
  I('i018', 1, 'ranged', 3, { projSizeMul: 1.08 }),
  I('i019', 1, 'ranged', 3, { critDamageMul: 1.12 }),
  I('i020', 1, 'ranged', 3, { projSpeedMul: 1.08, playerSpeedMul: 1.04 }),
  I('i021', 1, 'summon', 3, { summonDamageMul: 1.08 }),
  I('i022', 1, 'summon', 3, { summonSpeedMul: 1.05 }),
  I('i023', 1, 'summon', 3, { summonDamageMul: 1.09 }),
  I('i024', 1, 'summon', 3, { summonSpeedMul: 1.06 }),
  I('i025', 1, 'summon', 3, { summonCountAdd: 0.34 }),
  I('i026', 1, 'summon', 3, { summonDamageMul: 1.1 }),
  I('i027', 1, 'summon', 3, { summonSpeedMul: 1.07 }),
  I('i028', 1, 'summon', 3, { summonDamageMul: 1.11 }),
  I('i029', 1, 'summon', 3, { summonSpeedMul: 1.08 }),
  I('i030', 1, 'summon', 3, { summonDamageMul: 1.08, playerArmorAdd: 0.03 }),
  I('i031', 1, 'element', 3, { burnMul: 1.1 }),
  I('i032', 1, 'element', 3, { chillMul: 1.1 }),
  I('i033', 1, 'element', 3, { zoneAreaMul: 1.08 }),
  I('i034', 1, 'element', 3, { burnMul: 1.11 }),
  I('i035', 1, 'element', 3, { chillMul: 1.11 }),
  I('i036', 1, 'element', 3, { zoneAreaMul: 1.09 }),
  I('i037', 1, 'element', 3, { burnMul: 1.12 }),
  I('i038', 1, 'element', 3, { chillMul: 1.12 }),
  I('i039', 1, 'element', 3, { zoneAreaMul: 1.1 }),
  I('i040', 1, 'element', 3, { burnMul: 1.1, playerRegenAdd: 0.1 }),
  I('i041', 1, 'engineer', 3, { turretDamageMul: 1.1 }),
  I('i042', 1, 'engineer', 3, { turretFireRateMul: 0.95 }),
  I('i044', 1, 'engineer', 3, { playerCooldownMul: 0.96 }),
  I('i045', 1, 'engineer', 3, { turretDamageMul: 1.11 }),
  I('i046', 1, 'engineer', 3, { turretFireRateMul: 0.94 }),
  I('i048', 1, 'engineer', 3, { playerCooldownMul: 0.95 }),
  I('i049', 1, 'engineer', 3, { turretDamageMul: 1.12 }),
  I('i050', 1, 'engineer', 3, { zoneAreaMul: 1.08, playerPickupMul: 1.15 }),
  I('i051', 1, 'free', 3, { healMul: 1.1 }),
  I('i052', 1, 'free', 3, { playerSpeedMul: 1.04 }),
  I('i053', 1, 'free', 3, { creditMul: 1.06 }),
  I('i054', 1, 'free', 3, { playerPickupMul: 1.16 }),
  I('i055', 1, 'free', 3, { xpGainMul: 1.06 }),
  I('i056', 1, 'free', 3, { playerHpMul: 1.07 }),
  I('i057', 1, 'free', 3, { playerArmorAdd: 0.03 }),
  I('i058', 1, 'free', 3, { playerRegenAdd: 0.12 }),
  I('i059', 1, 'free', 3, { chestChanceMul: 1.09 }),
  I('i060', 1, 'free', 3, { dodgeAdd: 0.02 }),
  I('i061', 2, 'melee', 3, { knockMul: 1.14, enemyKnockResistAdd: -0.1 }),
  I('i062', 2, 'melee', 3, { meleeAreaMul: 1.08, playerSpeedMul: 1.04 }),
  I('i063', 2, 'melee', 3, { thornsMul: 1.14, playerArmorAdd: 0.03 }),
  I('i064', 2, 'melee', 3, { knockMul: 1.16 }),
  I('i065', 2, 'melee', 3, { meleeAreaMul: 1.09 }),
  I('i066', 2, 'melee', 3, { thornsMul: 1.16 }),
  I('i067', 2, 'melee', 3, { knockMul: 1.15, enemySpeedMul: 0.97 }),
  I('i068', 2, 'melee', 3, { meleeAreaMul: 1.07, knockMul: 1.13 }),
  I('i069', 2, 'melee', 3, { thornsMul: 1.13, healMul: 1.12 }),
  I('i070', 2, 'melee', 3, { meleeAreaMul: 1.08, playerPickupMul: 1.18 }),
  I('i071', 2, 'ranged', 3, { projSpeedMul: 1.11, projSizeMul: 1.06 }),
  I('i072', 2, 'ranged', 3, { critDamageMul: 1.13, playerCritAdd: 0.02 }),
  I('i073', 2, 'ranged', 3, { projSizeMul: 1.09 }),
  I('i074', 2, 'ranged', 3, { projSpeedMul: 1.12 }),
  I('i075', 2, 'ranged', 3, { critDamageMul: 1.15 }),
  I('i076', 2, 'ranged', 3, { projSpeedMul: 1.1, creditMul: 1.08 }),
  I('i077', 2, 'ranged', 3, { projSizeMul: 1.07, knockMul: 1.12 }),
  I('i078', 2, 'ranged', 3, { critDamageMul: 1.12, xpGainMul: 1.07 }),
  I('i079', 2, 'ranged', 3, { projSpeedMul: 1.11, dodgeAdd: 0.02 }),
  I('i080', 2, 'ranged', 3, { projSizeMul: 1.08, critDamageMul: 1.11 }),
  I('i081', 2, 'summon', 3, { summonSpeedMul: 1.06, summonDamageMul: 1.09 }),
  I('i082', 2, 'summon', 3, { summonCountAdd: 0.34, healMul: 1.1 }),
  I('i083', 2, 'summon', 3, { summonDamageMul: 1.12 }),
  I('i084', 2, 'summon', 3, { summonSpeedMul: 1.09 }),
  I('i085', 2, 'summon', 3, { summonDamageMul: 1.1, creditMul: 1.08 }),
  I('i086', 2, 'summon', 3, { summonSpeedMul: 1.07, playerSpeedMul: 1.04 }),
  I('i087', 2, 'summon', 3, { turretDamageMul: 1.12, summonDamageMul: 1.08 }),
  I('i088', 2, 'summon', 3, { summonCountAdd: 0.34, playerPickupMul: 1.16 }),
  I('i089', 2, 'summon', 3, { summonDamageMul: 1.11, xpGainMul: 1.06 }),
  I('i090', 2, 'summon', 3, { summonSpeedMul: 1.06, hordeIntervalMul: 1.07 }),
  I('i091', 2, 'element', 3, { burnMul: 1.13, zoneAreaMul: 1.08 }),
  I('i092', 2, 'element', 3, { chillMul: 1.13, enemySpeedMul: 0.97 }),
  I('i093', 2, 'element', 3, { zoneAreaMul: 1.11 }),
  I('i094', 2, 'element', 3, { burnMul: 1.15 }),
  I('i095', 2, 'element', 3, { chillMul: 1.15 }),
  I('i096', 2, 'element', 3, { zoneAreaMul: 1.09, hordeIntervalMul: 1.06 }),
  I('i097', 2, 'element', 3, { burnMul: 1.12, chillMul: 1.12 }),
  I('i098', 2, 'element', 3, { chillMul: 1.12, zoneAreaMul: 1.09 }),
  I('i099', 2, 'element', 3, { burnMul: 1.13, playerSpeedMul: 1.04 }),
  I('i100', 2, 'element', 3, { zoneAreaMul: 1.1, playerHpMul: 1.06 }),
  I('i101', 2, 'engineer', 3, { turretFireRateMul: 0.94, turretDamageMul: 1.1 }),
  I('i102', 2, 'engineer', 3, { turretDamageMul: 1.15 }),
  I('i103', 2, 'engineer', 3, { zoneAreaMul: 1.1, enemySpeedMul: 0.97 }),
  I('i104', 2, 'engineer', 3, { playerCooldownMul: 0.94 }),
  I('i105', 2, 'engineer', 3, { turretFireRateMul: 0.93 }),
  I('i106', 2, 'engineer', 3, { turretDamageMul: 1.12, creditMul: 1.09 }),
  I('i107', 2, 'engineer', 3, { zoneAreaMul: 1.11, playerPickupMul: 1.17 }),
  I('i108', 2, 'engineer', 3, { playerCooldownMul: 0.96, hordeIntervalMul: 1.08 }),
  I('i109', 2, 'engineer', 3, { turretFireRateMul: 0.94, playerArmorAdd: 0.03 }),
  I('i110', 2, 'engineer', 3, { turretDamageMul: 1.13, knockMul: 1.12 }),
  I('i111', 2, 'free', 3, { creditMul: 1.1, playerPickupMul: 1.16 }),
  I('i112', 2, 'free', 3, { healMul: 1.15, playerRegenAdd: 0.12 }),
  I('i113', 2, 'free', 3, { playerDamageMul: 1.05, creditMul: 1.08 }),
  I('i114', 2, 'free', 3, { dodgeAdd: 0.02, playerSpeedMul: 1.05 }),
  I('i115', 2, 'free', 3, { playerHpMul: 1.08, healMul: 1.11 }),
  I('i116', 2, 'free', 3, { xpGainMul: 1.08, playerSpeedMul: 1.04 }),
  I('i117', 2, 'free', 3, { chestChanceMul: 1.13, playerPickupMul: 1.18 }),
  I('i118', 2, 'free', 3, { playerLifestealAdd: 0.01 }),
  I('i119', 2, 'free', 3, { playerCritAdd: 0.03 }),
  I('i120', 2, 'free', 3, { playerArmorAdd: 0.04, playerHpMul: 1.06 }),
  I('i121', 3, 'melee', 3, { thornsMul: 1.17, playerHpMul: 1.09 }),
  I('i122', 3, 'melee', 3, { meleeAreaMul: 1.1, knockMul: 1.17 }),
  I('i123', 3, 'melee', 3, { knockMul: 1.19, eliteChanceMul: 0.88 }),
  I('i124', 3, 'melee', 3, { thornsMul: 1.16, playerLifestealAdd: 0.01 }),
  I('i125', 3, 'melee', 3, { meleeAreaMul: 1.1, dodgeAdd: 0.03 }),
  I('i126', 3, 'melee', 3, { knockMul: 1.18, chillMul: 1.15 }),
  I('i127', 3, 'melee', 3, { thornsMul: 1.17, meleeAreaMul: 1.09 }),
  I('i128', 3, 'melee', 3, { meleeAreaMul: 1.1, playerCritAdd: 0.03 }),
  I('i129', 3, 'ranged', 3, { projSpeedMul: 1.13, playerCooldownMul: 0.95 }),
  I('i130', 3, 'ranged', 3, { projSizeMul: 1.1, knockMul: 1.17 }),
  I('i131', 3, 'ranged', 3, { critDamageMul: 1.16, playerCritAdd: 0.03 }),
  I('i132', 3, 'ranged', 3, { projSpeedMul: 1.13, enemySpeedMul: 0.96 }),
  I('i133', 3, 'ranged', 3, { projSizeMul: 1.1, burnMul: 1.16 }),
  I('i134', 3, 'ranged', 3, { critDamageMul: 1.17, creditMul: 1.12 }),
  I('i135', 3, 'ranged', 3, { projSpeedMul: 1.13, playerSpeedMul: 1.06 }),
  I('i136', 3, 'ranged', 3, { projSizeMul: 1.1, critDamageMul: 1.15 }),
  I('i137', 3, 'summon', 3, { summonDamageMul: 1.13, summonSpeedMul: 1.08 }),
  I('i138', 3, 'summon', 3, { summonCountAdd: 0.34, xpGainMul: 1.1 }),
  I('i139', 3, 'summon', 3, { summonSpeedMul: 1.09, chillMul: 1.16 }),
  I('i140', 3, 'summon', 3, { summonDamageMul: 1.13, healMul: 1.18 }),
  I('i141', 3, 'summon', 3, { summonSpeedMul: 1.09, playerPickupMul: 1.24 }),
  I('i142', 3, 'summon', 3, { turretDamageMul: 1.16, summonCountAdd: 0.34 }),
  I('i143', 3, 'summon', 3, { summonDamageMul: 1.13, eliteChanceMul: 0.85 }),
  I('i144', 3, 'summon', 3, { summonCountAdd: 0.34, playerArmorAdd: 0.05 }),
  I('i145', 3, 'element', 3, { burnMul: 1.17, playerLifestealAdd: 0.01 }),
  I('i146', 3, 'element', 3, { chillMul: 1.17, hordeIntervalMul: 1.1 }),
  I('i147', 3, 'element', 3, { zoneAreaMul: 1.12, enemySpeedMul: 0.96 }),
  I('i148', 3, 'element', 3, { burnMul: 1.16, playerCritAdd: 0.03 }),
  I('i149', 3, 'element', 3, { chillMul: 1.16, zoneAreaMul: 1.12 }),
  I('i150', 3, 'element', 3, { zoneAreaMul: 1.12, eliteChanceMul: 0.86 }),
  I('i151', 3, 'element', 3, { burnMul: 1.16, chillMul: 1.16 }),
  I('i152', 3, 'engineer', 3, { turretDamageMul: 1.17, creditMul: 1.12 }),
  I('i153', 3, 'engineer', 3, { turretFireRateMul: 0.92, hordeIntervalMul: 1.1 }),
  I('i154', 3, 'engineer', 3, { zoneAreaMul: 1.12, turretDamageMul: 1.15 }),
  I('i155', 3, 'engineer', 3, { playerCooldownMul: 0.94, turretFireRateMul: 0.93 }),
  I('i156', 3, 'engineer', 3, { turretDamageMul: 1.16, playerRegenAdd: 0.22 }),
  I('i158', 3, 'engineer', 3, { playerCooldownMul: 0.94, xpGainMul: 1.1 }),
  I('i159', 3, 'free', 3, { creditMul: 1.12, chestChanceMul: 1.15 }),
  I('i160', 3, 'free', 3, { playerLifestealAdd: 0.01, healMul: 1.19 }),
  I('i161', 3, 'free', 3, { dodgeAdd: 0.03, playerPickupMul: 1.24 }),
  I('i162', 3, 'free', 3, { xpGainMul: 1.1, playerCritAdd: 0.03 }),
  I('i163', 3, 'free', 3, { playerArmorAdd: 0.05, playerRegenAdd: 0.22 }),
  I('i164', 3, 'free', 3, { playerSpeedMul: 1.06, playerDamageMul: 1.07 }),
  I('i165', 3, 'free', 3, { playerCritAdd: 0.04, playerHpMul: 1.09 }),
  I('i166', 4, 'melee', 3, { knockMul: 1.23, hordeIntervalMul: 1.13 }),
  I('i167', 4, 'melee', 3, { thornsMul: 1.19, playerRegenAdd: 0.28 }),
  I('i168', 4, 'melee', 3, { meleeAreaMul: 1.11, playerDamageMul: 1.09 }),
  I('i169', 4, 'melee', 3, { knockMul: 1.22, enemyKnockResistAdd: -0.1 }),
  I('i170', 4, 'ranged', 3, { projSpeedMul: 1.14, critDamageMul: 1.18 }),
  I('i171', 4, 'ranged', 3, { projSizeMul: 1.11, playerDamageMul: 1.09 }),
  I('i172', 4, 'ranged', 3, { critDamageMul: 1.19, playerCritAdd: 0.04 }),
  I('i173', 4, 'ranged', 3, { projSpeedMul: 1.14, playerCooldownMul: 0.93 }),
  I('i174', 4, 'summon', 3, { summonCountAdd: 0.34, summonSpeedMul: 1.09 }),
  I('i175', 4, 'summon', 3, { summonDamageMul: 1.14, turretDamageMul: 1.18 }),
  I('i176', 4, 'summon', 3, { summonSpeedMul: 1.1, enemySpeedMul: 0.95 }),
  I('i177', 4, 'summon', 3, { summonDamageMul: 1.14, playerLifestealAdd: 0.02 }),
  I('i178', 4, 'element', 3, { burnMul: 1.19, creditMul: 1.14 }),
  I('i179', 4, 'element', 3, { chillMul: 1.19, enemySpeedMul: 0.95 }),
  I('i180', 4, 'element', 3, { zoneAreaMul: 1.14, playerCooldownMul: 0.93 }),
  I('i181', 4, 'element', 3, { burnMul: 1.18, zoneAreaMul: 1.14 }),
  I('i182', 4, 'element', 3, { chillMul: 1.18, eliteChanceMul: 0.8 }),
  I('i183', 4, 'engineer', 3, { turretFireRateMul: 0.91, playerCooldownMul: 0.93 }),
  I('i184', 4, 'engineer', 3, { turretDamageMul: 1.19, zoneAreaMul: 1.13 }),
  I('i185', 4, 'engineer', 3, { zoneAreaMul: 1.14, hordeIntervalMul: 1.13 }),
  I('i186', 4, 'engineer', 3, { playerCooldownMul: 0.93, playerSpeedMul: 1.07 }),
  I('i187', 4, 'free', 3, { creditMul: 1.14, xpGainMul: 1.11 }),
  I('i188', 4, 'free', 3, { playerRegenAdd: 0.28, playerHpMul: 1.11 }),
  I('i189', 4, 'free', 3, { chestChanceMul: 1.18, playerPickupMul: 1.28 }),
  I('i190', 4, 'free', 3, { dodgeAdd: 0.04, playerSpeedMul: 1.07 }),
  I('i191', 5, 'melee', 3, { knockMul: 1.25, meleeAreaMul: 1.12 }),
  I('i192', 5, 'melee', 3, { thornsMul: 1.2, playerArmorAdd: 0.06 }),
  I('i193', 5, 'ranged', 3, { critDamageMul: 1.2, playerCritAdd: 0.05 }),
  I('i194', 5, 'ranged', 3, { projSpeedMul: 1.15, projSizeMul: 1.12 }),
  I('i195', 5, 'summon', 3, { summonDamageMul: 1.15, summonCountAdd: 0.34 }),
  I('i196', 5, 'element', 3, { burnMul: 1.2, chillMul: 1.2 }),
  I('i197', 5, 'engineer', 3, { turretDamageMul: 1.2, turretFireRateMul: 0.9 }),
  I('i198', 5, 'engineer', 3, { playerCooldownMul: 0.92, hordeIntervalMul: 1.15 }),
  I('i199', 5, 'free', 3, { playerLifestealAdd: 0.02, playerDamageMul: 1.1 }),
  I('i200', 5, 'free', 3, { creditMul: 1.15, chestChanceMul: 1.2 }),
];

/** CC 批：独立设计（i201 ~ i400）；每级数值随稀有度放大，倍率键累乘、增量键累加 */
const CC_ROWS: readonly ItemRow[] = [
  I('i201', 1, 'melee', 3, { meleeAreaMul: 1.04 }),
  I('i202', 2, 'melee', 3, { thornsMul: 1.055, enemyKnockResistAdd: -0.024 }),
  I('i203', 3, 'melee', 3, { knockMul: 1.078 }),
  I('i204', 1, 'melee', 3, { enemyKnockResistAdd: -0.03 }),
  I('i205', 2, 'melee', 3, { playerArmorAdd: 0.014, thornsMul: 1.048 }),
  I('i206', 3, 'melee', 3, { meleeAreaMul: 1.042, knockMul: 1.055 }),
  I('i207', 1, 'melee', 3, { thornsMul: 1.06 }),
  I('i208', 2, 'melee', 3, { knockMul: 1.055, playerArmorAdd: 0.012 }),
  I('i209', 4, 'melee', 3, { enemyKnockResistAdd: -0.036, meleeAreaMul: 1.042 }),
  I('i210', 1, 'melee', 3, { playerArmorAdd: 0.015 }),
  I('i211', 2, 'melee', 3, { meleeAreaMul: 1.046 }),
  I('i212', 4, 'melee', 3, { thornsMul: 1.072, enemyKnockResistAdd: -0.032 }),
  I('i213', 1, 'melee', 3, { knockMul: 1.06 }),
  I('i214', 2, 'melee', 3, { enemyKnockResistAdd: -0.028, meleeAreaMul: 1.032 }),
  I('i215', 4, 'melee', 3, { playerArmorAdd: 0.022 }),
  I('i217', 3, 'melee', 3, { thornsMul: 1.062, enemyKnockResistAdd: -0.027 }),
  I('i218', 5, 'melee', 3, { knockMul: 1.084, playerArmorAdd: 0.018 }),
  I('i219', 2, 'melee', 3, { enemyKnockResistAdd: -0.034 }),
  I('i220', 3, 'melee', 3, { playerArmorAdd: 0.016, thornsMul: 1.055 }),
  I('i227', 1, 'ranged', 3, { projSizeMul: 1.04 }),
  I('i228', 2, 'ranged', 3, { critDamageMul: 1.055, playerDamageMul: 1.032 }),
  I('i229', 4, 'ranged', 3, { playerCritAdd: 0.022 }),
  I('i230', 1, 'ranged', 3, { playerDamageMul: 1.04 }),
  I('i231', 2, 'ranged', 3, { projSpeedMul: 1.037, critDamageMul: 1.048 }),
  I('i232', 4, 'ranged', 3, { projSizeMul: 1.048, playerCritAdd: 0.016 }),
  I('i233', 1, 'ranged', 3, { critDamageMul: 1.06 }),
  I('i234', 3, 'ranged', 3, { playerCritAdd: 0.016, projSpeedMul: 1.036 }),
  I('i235', 5, 'ranged', 3, { playerDamageMul: 1.056, projSizeMul: 1.049 }),
  I('i237', 3, 'ranged', 3, { projSizeMul: 1.052 }),
  I('i239', 2, 'ranged', 3, { playerCritAdd: 0.014, projSpeedMul: 1.032 }),
  I('i240', 3, 'ranged', 3, { playerDamageMul: 1.042, projSizeMul: 1.036 }),
  I('i241', 1, 'ranged', 3, { projSpeedMul: 1.04 }),
  I('i242', 2, 'ranged', 3, { projSizeMul: 1.037, playerCritAdd: 0.012 }),
  I('i243', 3, 'ranged', 3, { critDamageMul: 1.062, playerDamageMul: 1.036 }),
  I('i244', 1, 'ranged', 3, { playerCritAdd: 0.015 }),
  I('i245', 2, 'ranged', 3, { playerDamageMul: 1.046 }),
  I('i246', 4, 'ranged', 3, { projSpeedMul: 1.048, critDamageMul: 1.063 }),
  I('i253', 2, 'summon', 3, { summonCountAdd: 0.34, turretFireRateMul: 0.968 }),
  I('i254', 3, 'summon', 3, { turretDamageMul: 1.062, zoneAreaMul: 1.046 }),
  I('i255', 1, 'summon', 3, { turretFireRateMul: 0.96 }),
  I('i256', 2, 'summon', 3, { zoneAreaMul: 1.046, summonSpeedMul: 1.024 }),
  I('i257', 3, 'summon', 3, { summonDamageMul: 1.052, summonCountAdd: 0.34 }),
  I('i258', 1, 'summon', 3, { summonSpeedMul: 1.03 }),
  I('i259', 2, 'summon', 3, { summonCountAdd: 0.39 }),
  I('i263', 4, 'summon', 3, { summonDamageMul: 1.075 }),
  I('i266', 4, 'summon', 3, { turretDamageMul: 1.072, zoneAreaMul: 1.052 }),
  I('i269', 4, 'summon', 3, { summonDamageMul: 1.06, summonCountAdd: 0.36 }),
  I('i271', 3, 'summon', 3, { summonCountAdd: 0.44 }),
  I('i272', 5, 'summon', 3, { turretDamageMul: 1.084, zoneAreaMul: 1.061 }),
  I('i273', 2, 'summon', 3, { turretFireRateMul: 0.963, summonDamageMul: 1.04 }),
  I('i274', 3, 'summon', 3, { zoneAreaMul: 1.052, summonSpeedMul: 1.027 }),
  I('i275', 1, 'summon', 3, { summonDamageMul: 1.05 }),
  I('i276', 2, 'summon', 3, { summonSpeedMul: 1.028, turretDamageMul: 1.048 }),
  I('i277', 3, 'summon', 3, { summonCountAdd: 0.35, turretFireRateMul: 0.964 }),
  I('i278', 1, 'summon', 3, { turretDamageMul: 1.06 }),
  I('i279', 2, 'element', 3, { playerCooldownMul: 0.972, chillMul: 1.048 }),
  I('i280', 4, 'element', 3, { burnMul: 1.072, zoneAreaMul: 1.052 }),
  I('i281', 1, 'element', 3, { chillMul: 1.06 }),
  I('i282', 2, 'element', 3, { zoneAreaMul: 1.046, burnMul: 1.048 }),
  I('i283', 4, 'element', 3, { playerCooldownMul: 0.964, chillMul: 1.063 }),
  I('i284', 1, 'element', 3, { burnMul: 1.06 }),
  I('i285', 2, 'element', 3, { chillMul: 1.069 }),
  I('i286', 4, 'element', 3, { zoneAreaMul: 1.06, burnMul: 1.063 }),
  I('i287', 1, 'element', 3, { playerCooldownMul: 0.97 }),
  I('i288', 3, 'element', 3, { burnMul: 1.062, zoneAreaMul: 1.046 }),
  I('i289', 5, 'element', 3, { chillMul: 1.084, playerCooldownMul: 0.963 }),
  I('i291', 3, 'element', 3, { playerCooldownMul: 0.969, chillMul: 1.055 }),
  I('i294', 3, 'element', 3, { zoneAreaMul: 1.052, burnMul: 1.055 }),
  I('i296', 2, 'element', 3, { burnMul: 1.055, zoneAreaMul: 1.04 }),
  I('i297', 3, 'element', 3, { chillMul: 1.078 }),
  I('i298', 1, 'element', 3, { zoneAreaMul: 1.05 }),
  I('i305', 3, 'melee', 3, { dodgeAdd: 0.012, playerHpMul: 1.036 }),
  I('i306', 5, 'summon', 3, { playerLifestealAdd: 0.008, playerArmorAdd: 0.018 }),
  I('i307', 2, 'melee', 3, { playerHpMul: 1.046 }),
  I('i308', 3, 'summon', 3, { playerArmorAdd: 0.016, healMul: 1.046 }),
  I('i309', 1, 'melee', 3, { playerRegenAdd: 0.08 }),
  I('i310', 2, 'summon', 3, { healMul: 1.046, playerLifestealAdd: 0.005 }),
  I('i311', 3, 'melee', 3, { dodgeAdd: 0.016 }),
  I('i312', 1, 'summon', 3, { playerLifestealAdd: 0.006 }),
  I('i313', 2, 'melee', 3, { playerHpMul: 1.037, playerRegenAdd: 0.064 }),
  I('i317', 4, 'melee', 3, { dodgeAdd: 0.014, playerHpMul: 1.042 }),
  I('i320', 4, 'free', 3, { playerArmorAdd: 0.018, healMul: 1.052 }),
  I('i323', 4, 'free', 3, { dodgeAdd: 0.018 }),
  I('i325', 3, 'free', 3, { playerHpMul: 1.042, playerRegenAdd: 0.073 }),
  I('i326', 5, 'free', 3, { playerArmorAdd: 0.021, healMul: 1.061 }),
  I('i327', 2, 'free', 3, { playerRegenAdd: 0.092 }),
  I('i328', 3, 'free', 3, { healMul: 1.052, playerLifestealAdd: 0.005 }),
  I('i329', 1, 'engineer', 3, { creditMul: 1.05 }),
  I('i330', 2, 'engineer', 3, { chestChanceMul: 1.055, xpGainMul: 1.032 }),
  I('i331', 3, 'ranged', 3, { playerPickupMul: 1.156 }),
  I('i332', 1, 'engineer', 3, { xpGainMul: 1.04 }),
  I('i333', 2, 'ranged', 3, { creditMul: 1.046, playerPickupMul: 1.097 }),
  I('i334', 4, 'engineer', 3, { chestChanceMul: 1.072, xpGainMul: 1.042 }),
  I('i335', 1, 'ranged', 3, { playerPickupMul: 1.12 }),
  I('i336', 2, 'engineer', 3, { xpGainMul: 1.037, chestChanceMul: 1.048 }),
  I('i337', 4, 'ranged', 3, { creditMul: 1.06, playerPickupMul: 1.126 }),
  I('i338', 1, 'engineer', 3, { chestChanceMul: 1.06 }),
  I('i339', 2, 'ranged', 3, { playerPickupMul: 1.138 }),
  I('i340', 4, 'engineer', 3, { xpGainMul: 1.048, chestChanceMul: 1.063 }),
  I('i342', 3, 'engineer', 3, { chestChanceMul: 1.062, xpGainMul: 1.036 }),
  I('i343', 5, 'ranged', 3, { playerPickupMul: 1.168, creditMul: 1.061 }),
  I('i345', 3, 'free', 3, { creditMul: 1.052, playerPickupMul: 1.109 }),
  I('i348', 3, 'free', 3, { xpGainMul: 1.042, chestChanceMul: 1.055 }),
  I('i351', 4, 'engineer', 3, { hordeIntervalMul: 1.06, enemySpeedMul: 0.968 }),
  I('i353', 2, 'engineer', 3, { enemySpeedMul: 0.966 }),
  I('i354', 4, 'engineer', 3, { eliteChanceMul: 0.928, enemyKnockResistAdd: -0.032 }),
  I('i355', 1, 'engineer', 3, { hordeIntervalMul: 1.05 }),
  I('i356', 2, 'engineer', 3, { enemyKnockResistAdd: -0.028, eliteChanceMul: 0.952 }),
  I('i357', 4, 'engineer', 3, { enemySpeedMul: 0.955 }),
  I('i358', 1, 'engineer', 3, { eliteChanceMul: 0.94 }),
  I('i359', 3, 'engineer', 3, { hordeIntervalMul: 1.052, enemySpeedMul: 0.973 }),
  I('i360', 5, 'engineer', 3, { enemyKnockResistAdd: -0.042, eliteChanceMul: 0.926 }),
  I('i362', 3, 'engineer', 3, { eliteChanceMul: 0.938, enemyKnockResistAdd: -0.027 }),
  I('i365', 3, 'engineer', 3, { enemySpeedMul: 0.961 }),
  I('i367', 2, 'engineer', 3, { hordeIntervalMul: 1.046, enemySpeedMul: 0.976 }),
  I('i368', 3, 'engineer', 3, { enemyKnockResistAdd: -0.031, eliteChanceMul: 0.945 }),
  I('i369', 1, 'engineer', 3, { enemySpeedMul: 0.97 }),
  I('i370', 2, 'engineer', 3, { eliteChanceMul: 0.945, enemyKnockResistAdd: -0.024 }),
  I('i376', 3, 'element', 3, { playerSpeedMul: 1.031, playerDamageMul: 1.036 }),
  I('i377', 5, 'element', 3, { playerCooldownMul: 0.958, knockMul: 1.074 }),
  I('i378', 2, 'element', 3, { playerDamageMul: 1.037, playerSpeedMul: 1.024 }),
  I('i379', 3, 'element', 3, { knockMul: 1.062, playerCooldownMul: 0.973 }),
  I('i380', 1, 'element', 3, { playerSpeedMul: 1.03 }),
  I('i381', 2, 'element', 3, { playerCooldownMul: 0.966 }),
  I('i382', 3, 'element', 3, { playerDamageMul: 1.042, playerSpeedMul: 1.027 }),
  I('i384', 2, 'free', 3, { playerSpeedMul: 1.028, playerDamageMul: 1.032 }),
  I('i385', 3, 'free', 3, { playerCooldownMul: 0.961 }),
  I('i387', 2, 'free', 3, { knockMul: 1.055, playerCooldownMul: 0.976 }),
  I('i388', 4, 'free', 3, { playerSpeedMul: 1.036, playerDamageMul: 1.042 }),
  I('i391', 4, 'free', 3, { knockMul: 1.072, playerCooldownMul: 0.968 }),
  I('i394', 4, 'free', 3, { playerDamageMul: 1.048, playerSpeedMul: 1.032 }),
];

/** 道具最高等级 */
export const ITEM_MAX_LEVEL = 3;

/** 增量键里按「百分点」计的（0.014 = 1.4 个百分点） */
const POINT_KEYS: ReadonlySet<string> = new Set<ItemEffectKey>([
  'playerCritAdd', 'playerLifestealAdd', 'playerArmorAdd', 'dodgeAdd', 'enemyKnockResistAdd',
]);

/** 一个效果键的数值文案：倍率 → ±x%（一位小数，5.5% 就写 5.5%）；增量 → ±x 点；生命再生 → ±x／秒 */
function effectText(k: ItemEffectKey, v: number): string {
  if (k === 'summonCountAdd') return `+${+v.toFixed(3)}`;
  if (k === 'playerRegenAdd') return `${v >= 0 ? '+' : ''}${+v.toFixed(3)}／秒`;
  if (POINT_KEYS.has(k)) return `${v >= 0 ? '+' : ''}${+(v * 100).toFixed(2)} 点`;
  if (ITEM_ADD_KEYS.has(k)) return `${v >= 0 ? '+' : ''}${+v.toFixed(3)}`;
  const pct = +((v - 1) * 100).toFixed(1);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

const ITEM_EFFECT_NAME: Readonly<Record<ItemEffectKey, string>> = {
  playerDamageMul: '伤害', playerSpeedMul: '移速', playerCooldownMul: '冷却', playerPickupMul: '拾取范围', playerHpMul: '生命上限',
  playerCritAdd: '暴击率', playerLifestealAdd: '吸血', playerArmorAdd: '护甲', playerRegenAdd: '生命再生',
  xpGainMul: '经验收益', creditMul: '信用点收益', chestChanceMul: '宝箱出现率', healMul: '治疗量', dodgeAdd: '闪避率',
  summonDamageMul: '随从伤害', summonSpeedMul: '随从移速', summonCountAdd: '召唤名额', turretDamageMul: '炮塔伤害', turretFireRateMul: '炮塔射击间隔',
  thornsMul: '反伤', meleeAreaMul: '近战范围', knockMul: '击退', projSpeedMul: '弹速', projSizeMul: '弹体大小', critDamageMul: '暴击伤害',
  burnMul: '灼烧', chillMul: '冰缓', zoneAreaMul: '区域范围',
  enemySpeedMul: '敌人移速', eliteChanceMul: '精英出现率', enemyKnockResistAdd: '敌人击退抗性', hordeIntervalMul: '虫潮间隔',
};

// ───────────────────────── 出处（v1.3）─────────────────────────

/** 流派效果键 → 归属幕（五幕轮流认领：烬土=火与巢，盐与铁=铁与撞，霜与瓷=冰与区域，炉火=炮塔与泵，环城=税关与准星）；通用键不在此表，记 -1 */
const KEY_ACT: Readonly<Partial<Record<ItemEffectKey, number>>> = {
  burnMul: 0, summonDamageMul: 0, summonSpeedMul: 0, summonCountAdd: 0,
  meleeAreaMul: 1, thornsMul: 1, knockMul: 1, enemyKnockResistAdd: 1,
  chillMul: 2, zoneAreaMul: 2, projSizeMul: 2,
  turretDamageMul: 3, turretFireRateMul: 3, hordeIntervalMul: 3, enemySpeedMul: 3, projSpeedMul: 3,
  critDamageMul: 4, playerCritAdd: 4, playerLifestealAdd: 4, playerRegenAdd: 4, chestChanceMul: 4, eliteChanceMul: 4,
};

/** 每幕的物件词（名字的前半：「本幕物件 + 用途」）；通用件用巡线班组那套 */
const ACT_OBJECTS: readonly (readonly string[])[] = [
  ['哨站', '巢口', '灰窑', '哨塔', '旧灶', '中继灯'],
  ['车场', '隘口', '盐田', '盐井', '前哨', '盐仓'],
  ['渠口', '瓷宫', '冰窖', '水闸', '温室', '泵房'],
  ['泵站', '管道', '炉心', '炉口', '压力房', '油库'],
  ['税关', '吊桥', '内廷', '外环', '总闸', '值班台'],
];
const COMMON_OBJECTS: readonly string[] = ['巡线', '换班', '班组', '回执', '值班台', '避难所'];
/** 同幕同用途的件数超过「物件词 × 用途词」时，加一个字区分 */
const NAME_VARIANTS: readonly string[] = ['旧', '厚'];

/**
 * 主效果键 → 用途词（名字的后半）。件数多的键给几个同义词轮流用，免得一幕里一排同名。
 */
const USE_BY_KEY: Readonly<Record<ItemEffectKey, readonly string[]>> = {
  playerDamageMul: ['悬赏单', '决斗筹', '工牌'],
  playerSpeedMul: ['草鞋', '靴底', '鞋带'],
  playerCooldownMul: ['沙漏', '打卡钟', '怀钟', '换岗牌'],
  playerPickupMul: ['捞钩', '长夹', '拾物钩'],
  playerHpMul: ['口粮', '补给砖', '干粮'],
  playerCritAdd: ['击锤', '瞄具', '准星'],
  playerLifestealAdd: ['吮血环', '换血囊', '血针'],
  playerArmorAdd: ['护心片', '厚手套', '护膝'],
  playerRegenAdd: ['手炉', '药贴', '暖袋'],
  xpGainMul: ['残页', '教习牌', '识字本'],
  creditMul: ['钱夹', '零钱袋', '账本'],
  chestChanceMul: ['钥匙', '钥匙胚', '撬棍'],
  healMul: ['绷带', '针包', '药囊'],
  dodgeAdd: ['滑底袜', '软垫', '影鞋'],
  summonDamageMul: ['饲块', '饵饼', '磨牙石', '舔砖'],
  summonSpeedMul: ['引路铃', '脚环', '赶群哨'],
  summonCountAdd: ['育蛹匣', '点卵册', '育儿匣'],
  turretDamageMul: ['齿座', '配重梁', '塔楔', '齿环'],
  turretFireRateMul: ['短簧', '快轮', '增压表'],
  thornsMul: ['挡肩', '护肘', '披领', '刺冠'],
  meleeAreaMul: ['长柄', '伸缩节', '撑杆'],
  knockMul: ['撞木', '门槌', '摆球', '撞角'],
  projSpeedMul: ['导流片', '顺风扣', '风管', '箭羽'],
  projSizeMul: ['扩口圈', '宽模', '撑圈'],
  critDamageMul: ['准星镜', '测距珠', '复眼镜'],
  burnMul: ['火镰', '火折', '火炭', '灯芯'],
  chillMul: ['冰盘', '冰盐包', '蓄冰罐'],
  zoneAreaMul: ['筛盘', '扬斗', '铺料铲', '漏灰筛'],
  enemySpeedMul: ['铁丝网', '绊线', '路障'],
  eliteChanceMul: ['惊鸟铃', '威慑牌', '稻草人'],
  enemyKnockResistAdd: ['拒马钩', '倒刺', '烟饼'],
  hordeIntervalMul: ['驱虫铃', '信号旗', '蚊香'],
};

/** 主效果键 → 物件来历（32 句，物件口吻） */
const FLAVOR_BY_KEY: Readonly<Record<ItemEffectKey, string>> = {
  playerDamageMul: '前班的裁纸刀，磨过还能用。',
  playerSpeedMul: '巡线员留下的鞋底，还没跑烂。',
  playerCooldownMul: '卡过一次的沙漏，漏得比从前快。',
  playerPickupMul: '捞沟里零件用的钩子，顺手。',
  playerHpMul: '一砖压紧的口粮，掰开能吃两天。',
  playerCritAdd: '点验用的击锤，敲哪中都响。',
  playerLifestealAdd: '接血的小环，内圈还没擦。',
  playerArmorAdd: '从旧岗亭撬下的护心片。',
  playerRegenAdd: '揣了一路的手炉，还有点温。',
  xpGainMul: '值班手册撕下的一页，字还认得。',
  creditMul: '找零用的钱夹，夹层里有票根。',
  chestChanceMul: '没上交的备用钥匙，齿口还全。',
  healMul: '绷带是前班洗过的，干净。',
  dodgeAdd: '底子打滑的袜子，贴墙走用。',
  summonDamageMul: '喂巡线兽的饲块，它们认这个味。',
  summonSpeedMul: '引路铃一响，它们就跟上。',
  summonCountAdd: '渠边捡的育蛹匣，里面还有空的。',
  turretDamageMul: '备用齿座，换上就能接着打。',
  turretFireRateMul: '钟铺剩下的短簧，正合炮塔的口。',
  thornsMul: '挡肩上全是旧划痕，替人挨过。',
  meleeAreaMul: '接长了的柄，够得着更远。',
  knockMul: '破门用的撞木，一头磨圆了。',
  projSpeedMul: '导流片是从风机上拆的。',
  projSizeMul: '扩口圈卡上去，弹头就大一圈。',
  critDamageMul: '税关的准星镜，划线还没花。',
  burnMul: '火镰是哨站淘汰的，打得出火星。',
  chillMul: '冰窖里捞出的盘，一直没化。',
  zoneAreaMul: '大一号的筛盘，铺得开。',
  enemySpeedMul: '一段铁丝网，虫得绕着走。',
  eliteChanceMul: '惊鸟铃，挂在线杆上管用。',
  enemyKnockResistAdd: '拒马钩专勾虫的腿。',
  hordeIntervalMul: '驱虫铃摇一下，虫潮晚一点来。',
};

/** 效果的归并键：键排序后的 JSON（与书写顺序无关） */
function effectKey(effects: ItemEffects): string {
  return JSON.stringify(Object.keys(effects).sort().map((k) => [k, effects[k as ItemEffectKey]]));
}

/**
 * 合并 + 起名：效果完全相同的只留 id 最小的一件；再按「幕物件 + 用途」起名，
 * 同幕同用途的依次换物件词，用完了加一个字（旧 / 厚 / 长 / 短）。
 */
function finalizeItems(rows: readonly ItemRow[]): ItemDef[] {
  const kept = new Map<string, ItemRow>();
  for (const r of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    const k = effectKey(r.effects);
    if (!kept.has(k)) kept.set(k, r);
  }
  const used = new Map<string, number>();
  const out: ItemDef[] = [];
  for (const r of kept.values()) {
    const key = itemPrimaryKeyOf(r.effects);
    const act = KEY_ACT[key] ?? -1;
    const slot = `${act}:${key}`;
    const n = used.get(slot) ?? 0;
    used.set(slot, n + 1);
    const objects = act >= 0 ? (ACT_OBJECTS[act] ?? COMMON_OBJECTS) : COMMON_OBJECTS;
    const uses = USE_BY_KEY[key] ?? ['工具'];
    const combos = objects.length * uses.length;
    const variant = n >= combos ? (NAME_VARIANTS[Math.floor(n / combos) % NAME_VARIANTS.length] ?? '') : '';
    const name = `${variant}${objects[n % objects.length] ?? '班组'}${uses[Math.floor(n / objects.length) % uses.length] ?? '工具'}`;
    out.push({
      id: r.id, name, rarity: r.rarity, pref: r.pref, max: r.max, effects: r.effects,
      desc: effectsDesc(r.effects), color: ITEM_RARITY_COLOR[r.rarity],
      homeAct: act, flavor: FLAVOR_BY_KEY[key], benefit: BENEFIT_BY_KEY[key] ?? BENEFIT_SELF,
    });
  }
  return out;
}

export const ITEM_DEFS: readonly ItemDef[] = finalizeItems([...CODEX_ROWS, ...CC_ROWS]);
export const ITEM_BY_ID: ReadonlyMap<string, ItemDef> = new Map(ITEM_DEFS.map((d) => [d.id, d]));
export const ITEM_IDS: readonly string[] = ITEM_DEFS.map((d) => d.id);

/** 某一幕出勤的道具（本幕件 + 通用件）；onlyHome = 只算本幕件 */
export function itemsForAct(act: number, onlyHome = false): readonly ItemDef[] {
  return ITEM_DEFS.filter((d) => d.homeAct === act || (!onlyHome && d.homeAct < 0));
}

/** 玩家身上的道具等级表（id → 等级，0 / 缺省 = 未持有） */
export type ItemLevels = Record<string, number>;

export function emptyItems(): ItemLevels {
  return {};
}

/** 全部效果键的中性值：倍率 1、增量 0 */
export type ItemBonuses = { readonly [K in ItemEffectKey]: number };

function neutralBonuses(): ItemBonuses {
  const out = {} as Record<string, number>;
  for (const k of ITEM_EFFECT_KEYS) out[k] = ITEM_ADD_KEYS.has(k) ? 0 : 1;
  return out as ItemBonuses;
}

/** 没有道具时的中性乘区（Player 字段初始化用） */
export const NO_ITEM_BONUSES: ItemBonuses = neutralBonuses();

/** 把道具等级表汇总成一组乘区：倍率键 = Π v^level，增量键 = Σ v×level */
export function itemBonuses(items: Readonly<ItemLevels>): ItemBonuses {
  const out = neutralBonuses() as unknown as Record<string, number>;
  for (const [id, lv] of Object.entries(items)) {
    const def = ITEM_BY_ID.get(id);
    if (!def || lv <= 0) continue;
    for (const [k, v] of Object.entries(def.effects)) {
      if (v === undefined) continue;
      out[k] = ITEM_ADD_KEYS.has(k) ? (out[k] ?? 0) + v * lv : (out[k] ?? 1) * Math.pow(v, lv);
    }
  }
  return out as ItemBonuses;
}

/** 道具升到 toLevel 时的卡面文案：每级效果 + 升后的累计结果（数值全部由 effects 算出） */
export function itemLevelDesc(def: ItemDef, toLevel: number): string {
  if (toLevel <= 1) return def.desc;
  const total = itemBonuses({ [def.id]: toLevel });
  const parts: string[] = [];
  for (const [k, v] of Object.entries(def.effects)) {
    if (v === undefined) continue;
    const key = k as ItemEffectKey;
    if (key === 'summonCountAdd') {
      parts.push(`${ITEM_EFFECT_NAME[key]}：${summonSlotsText(v, toLevel, def.max)}`);
      continue;
    }
    parts.push(`${ITEM_EFFECT_NAME[key]} ${effectText(key, v)}／级，升后累计 ${effectText(key, total[key])}`);
  }
  return parts.join('；');
}

/** 每级效果的文案（升级卡第一行） */
function effectsDesc(effects: ItemEffects): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(effects)) {
    if (v === undefined) continue;
    const key = k as ItemEffectKey;
    parts.push(key === 'summonCountAdd' ? `${ITEM_EFFECT_NAME[key]}：${summonSlotsText(v, 1, ITEM_MAX_LEVEL)}` : `${ITEM_EFFECT_NAME[key]} ${effectText(key, v)}／级`);
  }
  return parts.join(' · ');
}

/** 召唤名额：按等级累加、满 1 个多一只，所以写「再升 N 级多 1 只」 */
function summonSlotsText(add: number, level: number, max: number): string {
  const have = Math.floor(add * level + 1e-9);
  const needLevel = Math.ceil((have + 1) / add - 1e-9);
  const more = needLevel - level;
  if (more <= 0 || needLevel > max) return `${max} 级共多 ${Math.floor(add * max + 1e-9)} 只`;
  return `再升 ${more} 级多 1 只`;
}

/** 世界侧乘区（交给 Mutations.applyDifficultyTier 叠到 difficulty 上） */
export function itemWorldEffects(b: ItemBonuses): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of ITEM_WORLD_KEYS) {
    const neutral = ITEM_ADD_KEYS.has(k) ? 0 : 1;
    if (b[k] !== neutral) out[k] = b[k];
  }
  return out;
}

// ───────────────────────── 图标 ─────────────────────────

/** FNV-1a：用 id 选形状，保证同一道具每次画出来都一样、不同道具大概率不同 */
export function itemHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * 道具类别图（v1.2.0，子涵：「有个道具就是一个绿色的光圈 / 方框，很 low」）。
 * 道具不可能每件出一张图：按 effects 的首键归到 23 类，每类一张物件图 public/items/<key>.webp
 * （暗色圆底、物件本身不带稀有度色）。同类道具靠「类别图 + 稀有度角标 + 名字」区分。
 */
const ITEM_CATEGORY_BY_KEY: Readonly<Record<ItemEffectKey, string>> = {
  thornsMul: 'thorns',
  playerSpeedMul: 'speed', dodgeAdd: 'speed',
  playerCooldownMul: 'cooldown',
  playerPickupMul: 'pickup',
  playerHpMul: 'hp',
  playerCritAdd: 'crit', critDamageMul: 'crit',
  playerLifestealAdd: 'lifesteal',
  playerArmorAdd: 'armor',
  playerRegenAdd: 'heal', healMul: 'heal',
  xpGainMul: 'xp',
  creditMul: 'credit',
  chestChanceMul: 'chest',
  summonDamageMul: 'summonAtk',
  summonCountAdd: 'summonCount', summonSpeedMul: 'summonCount',
  turretDamageMul: 'turret', turretFireRateMul: 'turret',
  meleeAreaMul: 'melee',
  knockMul: 'knock', enemyKnockResistAdd: 'knock',
  projSpeedMul: 'proj', projSizeMul: 'proj',
  burnMul: 'burn',
  chillMul: 'chill',
  zoneAreaMul: 'zone',
  hordeIntervalMul: 'horde', enemySpeedMul: 'horde', eliteChanceMul: 'horde',
  playerDamageMul: 'damage',
};

/** 道具 → 类别图的 key（按 effects 首键；没有效果时归到 damage） */
export function itemCategory(def: ItemDef): string {
  const first = Object.keys(def.effects)[0] as ItemEffectKey | undefined;
  return (first && ITEM_CATEGORY_BY_KEY[first]) || 'damage';
}

/** 全部类别图的 key（public/items/<key>.webp） */
export const ITEM_CATEGORIES: readonly string[] = [...new Set(Object.values(ITEM_CATEGORY_BY_KEY))];

const artCache = new Map<string, HTMLImageElement>();

/** 类别图缓存（与 summonSprites 同一套做法：按需建 img，没解码完返回 null）。无 DOM 的测试环境直接返回 null */
function itemArt(key: string): HTMLImageElement | null {
  if (typeof document === 'undefined') return null;
  let el = artCache.get(key);
  if (!el) {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    el = document.createElement('img');
    el.decoding = 'async';
    el.src = `${base}items/${key}.webp`;
    artCache.set(key, el);
  }
  return el.complete && el.naturalWidth > 0 ? el : null;
}

/**
 * 画「类别物件图 + 稀有度角标」，圆心 (cx, cy)、直径 size。返回 false = 图还没加载好，调用方回退到几何图标。
 * 角标 = 稀有度色细环 + 右上角小方牌（牌内点数 = 稀有度），颜色不烘进图里。
 */
export function drawItemArt(ctx: CanvasRenderingContext2D, key: string, cx: number, cy: number, size: number, color: string, rarity: number): boolean {
  const img = itemArt(key);
  if (!img) return false;
  ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
  drawRarityBadge(ctx, cx, cy, size / 2, color, rarity);
  return true;
}

/** 稀有度角标：以 (cx, cy) 为圆心、r 为图标半径 */
export function drawRarityBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, rarity: number): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = Math.max(1.2, r * 0.05);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.95, 0, Math.PI * 2);
  ctx.stroke();
  // 右上角（-45°）小方牌
  const a = -Math.PI / 4;
  const side = r * 0.5;
  ctx.globalAlpha = 1;
  ctx.translate(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
  ctx.rotate(a + Math.PI / 4);
  const h = side / 2;
  const k = side * 0.22;
  ctx.beginPath();
  ctx.moveTo(-h + k, -h);
  ctx.lineTo(h - k, -h);
  ctx.quadraticCurveTo(h, -h, h, -h + k);
  ctx.lineTo(h, h - k);
  ctx.quadraticCurveTo(h, h, h - k, h);
  ctx.lineTo(-h + k, h);
  ctx.quadraticCurveTo(-h, h, -h, h - k);
  ctx.lineTo(-h, -h + k);
  ctx.quadraticCurveTo(-h, -h, -h + k, -h);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  // 牌内点数 = 稀有度（1~5）
  const dots = Math.max(1, Math.min(5, Math.round(rarity)));
  const pr = Math.max(0.9, side * 0.075);
  const pitch = side * 0.17;
  ctx.fillStyle = 'rgba(20,17,14,0.9)';
  for (let i = 0; i < dots; i++) {
    const row = i < 3 ? 0 : 1;
    const col = i < 3 ? i : i - 3;
    const n = row === 0 ? Math.min(3, dots) : dots - 3;
    ctx.beginPath();
    ctx.arc((col - (n - 1) / 2) * pitch, (row - (dots > 3 ? 0.5 : 0)) * pitch, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 道具图标：以 (0, 0) 为中心、外接直径约 size（调用方负责 translate 到卡片中心）。
 * v1.2.0：优先画类别物件图（public/items/<类别>.webp）并叠稀有度角标；图没加载好时回退到原来的几何图标
 * （底形 + 内纹由 id 哈希决定，颜色按稀有度），保证卡片上永远不会是空的。
 */
export function itemIcon(ctx: CanvasRenderingContext2D, id: string, size: number): void {
  const def = ITEM_BY_ID.get(id);
  const color = def?.color ?? ITEM_RARITY_COLOR[1];
  const rarity = def?.rarity ?? 1;
  if (def && drawItemArt(ctx, itemCategory(def), 0, 0, size, color, rarity)) return;
  const h = itemHash(id);
  const s = size * 0.5;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, s * 0.16);
  // 底：深色圆盘 + 稀有度描边（史诗 / 传说再加一圈细环）
  ctx.fillStyle = 'rgba(22,19,16,0.92)';
  ctx.beginPath();
  ctx.arc(0, 0, s, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  if ((def?.rarity ?? 1) >= 4) {
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1, s * 0.06);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.84, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = Math.max(1.5, s * 0.14);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  const r = s * 0.58;
  // 底形（8 种）：由 id 哈希选
  const shape = h % 8;
  ctx.beginPath();
  if (shape === 0) polygon(ctx, r, 6, Math.PI / 6);            // 六边形
  else if (shape === 1) polygon(ctx, r, 3, -Math.PI / 2);      // 三角
  else if (shape === 2) polygon(ctx, r, 4, 0);                 // 菱形
  else if (shape === 3) ctx.rect(-r * 0.85, -r * 0.7, r * 1.7, r * 1.4); // 方牌
  else if (shape === 4) ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2); // 圆环
  else if (shape === 5) star(ctx, r, r * 0.45, 5, -Math.PI / 2); // 五角星
  else if (shape === 6) {                                      // 盾形
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.8, -r * 0.55);
    ctx.lineTo(r * 0.7, r * 0.35);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.7, r * 0.35);
    ctx.lineTo(-r * 0.8, -r * 0.55);
    ctx.closePath();
  } else {                                                     // 齿轮：八齿
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rr = i % 2 === 0 ? r : r * 0.72;
      if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
  }
  ctx.globalAlpha = 0.22;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.stroke();
  // 内纹（6 种）：由 id 哈希的另一段选
  const mark = Math.floor(h / 8) % 6;
  const q = r * 0.5;
  ctx.beginPath();
  if (mark === 0) ctx.arc(0, 0, q * 0.42, 0, Math.PI * 2);        // 圆点
  else if (mark === 1) { ctx.moveTo(-q, -q); ctx.lineTo(q, q); }   // 斜杠
  else if (mark === 2) { ctx.moveTo(0, -q); ctx.lineTo(0, q); ctx.moveTo(-q, 0); ctx.lineTo(q, 0); } // 十字
  else if (mark === 3) { ctx.moveTo(-q, q); ctx.lineTo(0, -q); ctx.lineTo(q, q); ctx.closePath(); } // 上箭头
  else if (mark === 4) { ctx.moveTo(-q * 0.9, q * 0.5); ctx.lineTo(0, -q * 0.6); ctx.lineTo(q * 0.9, q * 0.5); } // 山形
  else { ctx.moveTo(-q, 0); ctx.lineTo(0, -q * 0.8); ctx.lineTo(q, 0); ctx.lineTo(0, q * 0.8); ctx.closePath(); } // 小菱形
  if (mark === 0 || mark === 3 || mark === 5) ctx.fill();
  else ctx.stroke();
  // 传说：四角小星点
  if ((def?.rarity ?? 1) === 5) {
    ctx.fillStyle = '#fff3cf';
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      ctx.beginPath();
      ctx.arc(sx * s * 0.72, sy * s * 0.72, Math.max(1.2, s * 0.08), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function polygon(ctx: CanvasRenderingContext2D, r: number, n: number, rot: number): void {
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, outer: number, inner: number, n: number, rot: number): void {
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? outer : inner;
    if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
}
