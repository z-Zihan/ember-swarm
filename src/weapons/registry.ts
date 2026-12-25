import { Boomerang, BOOMERANG_COLOR, BOOMERANG_LABELS, BOOMERANG_STATS } from './Boomerang';
import { ARC_COLOR, ARC_LABELS, ARC_STATS, ChainArc } from './ChainArc';
import { Frost, FROST_COLOR, FROST_LABELS, FROST_STATS } from './Frost';
import { FLAME_COLOR, FLAME_LABELS, FLAME_STATS, Flamethrower } from './Flamethrower';
import { Grenade, GRENADE_COLOR, GRENADE_LABELS, GRENADE_STATS } from './Grenade';
import type { PassiveId } from '../systems/Passives';
import { MagicMissile, MISSILE_COLOR, MISSILE_LABELS, MISSILE_PRIME, MISSILE_PRIME_COLOR, MISSILE_STATS } from './MagicMissile';
import { Nova, NOVA_COLOR, NOVA_LABELS, NOVA_STATS } from './Nova';
import { ORBIT_COLOR, ORBIT_LABELS, ORBIT_PRIME, ORBIT_PRIME_COLOR, ORBIT_STATS, OrbitBlades } from './OrbitBlades';
import { SpiritWolf, WOLF_COLOR, WOLF_LABELS, WOLF_STATS } from './SpiritWolf';
import { Thorns, THORNS_COLOR, THORNS_LABELS, THORNS_STATS } from './Thorns';
import { describeLevelUp, EVOLVED_WEAPON_IDS, type Weapon, type WeaponId } from './Weapon';
import { CATALOG_WEAPONS, type CatalogWeapon } from './catalog/weapons';
import { V12_WEAPONS } from './catalog/weapons-v12';
import { V12_SPRITE_IDS } from './catalog/weapons-v12-art';
import { describeGeneric, GenericWeapon } from './catalog/GenericWeapon';
import { ACT_MAKER, actByName, assignOrigins, describeWeapon, MISSILE_AIM, type WeaponOrigin } from './catalog/describe';
import { RARITY_MUL, type Rarity } from './catalog/balance';
import { buildWeightMul, type BuildPref } from '../systems/BuildPrefs';

/** 武器注册表：新增武器只需实现 Weapon 子类并在此登记 */
export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  readonly color: string;
  /** 获得新武器时展示的简介 */
  readonly summary: string;
  /** 升到 toLevel 时的描述（fromLevel 缺省为 toLevel - 1） */
  describe(toLevel: number, fromLevel?: number): string;
  /** 出处（v1.3）：目录武器带在目录项上；手写武器见 LEGACY_ORIGIN */
  readonly origin?: WeaponOrigin;
  create(): Weapon;
}

export const WEAPON_DEFS: Readonly<Record<WeaponId, WeaponDef>> = {
  missile: {
    id: 'missile',
    name: '余烬飞弹',
    color: MISSILE_COLOR,
    // v1.8.0：开火时也会分火，飞行方式仍取决于追踪仪。
    summary: `${MISSILE_AIM}，直线飞行；装上被动「追踪仪」后才会转弯追踪`,
    describe: (lv, from) => describeLevelUp(MISSILE_STATS, MISSILE_LABELS, lv, from),
    create: () => new MagicMissile(),
  },
  orbit: {
    id: 'orbit',
    name: '环绕刃',
    color: ORBIT_COLOR,
    summary: '光刃环绕自身旋转，切割靠近的敌人',
    describe: (lv, from) => describeLevelUp(ORBIT_STATS, ORBIT_LABELS, lv, from),
    create: () => new OrbitBlades(),
  },
  nova: {
    id: 'nova',
    name: '烬灭新星',
    color: NOVA_COLOR,
    summary: '周期性释放冲击波，伤害并击退周围敌人',
    describe: (lv, from) => describeLevelUp(NOVA_STATS, NOVA_LABELS, lv, from),
    create: () => new Nova(),
  },
  arc: {
    id: 'arc',
    name: '震荡电弧',
    color: ARC_COLOR,
    summary: '链式闪电命中最近的敌人，并在附近敌人间连续跳跃',
    describe: (lv, from) => describeLevelUp(ARC_STATS, ARC_LABELS, lv, from),
    create: () => new ChainArc(),
  },
  flamethrower: {
    id: 'flamethrower',
    name: '烬火喷射',
    color: FLAME_COLOR,
    summary: '朝最近的虫持续锥形喷火，命中附加可叠加的灼烧',
    describe: (lv, from) => describeLevelUp(FLAME_STATS, FLAME_LABELS, lv, from),
    create: () => new Flamethrower(),
  },
  grenade: {
    id: 'grenade',
    name: '破片榴弹',
    color: GRENADE_COLOR,
    summary: '向附近的敌人抛出榴弹，落地爆炸并击退周围敌人',
    describe: (lv, from) => describeLevelUp(GRENADE_STATS, GRENADE_LABELS, lv, from),
    create: () => new Grenade(),
  },
  boomerang: {
    id: 'boomerang',
    name: '烬木回旋镖',
    color: BOOMERANG_COLOR,
    summary: '掷出回旋镖，飞出固定距离后折返，去程回程都穿透伤害',
    describe: (lv, from) => describeLevelUp(BOOMERANG_STATS, BOOMERANG_LABELS, lv, from),
    create: () => new Boomerang(),
  },
  frost: {
    id: 'frost',
    name: '霜牙',
    color: FROST_COLOR,
    summary: '朝最近的敌人发射穿透冰锥，命中使敌人大幅减速',
    describe: (lv, from) => describeLevelUp(FROST_STATS, FROST_LABELS, lv, from),
    create: () => new Frost(),
  },
  wolf: {
    id: 'wolf',
    name: '烬狼',
    color: WOLF_COLOR,
    summary: '召唤幽狼随行，自动扑咬附近的敌人；倒下后会重生',
    describe: (lv, from) => describeLevelUp(WOLF_STATS, WOLF_LABELS, lv, from),
    create: () => new SpiritWolf(),
  },
  thorns: {
    id: 'thorns',
    name: '荆棘领域',
    color: THORNS_COLOR,
    summary: '身周展开尖刺领域，区内敌人持续受伤并减速',
    describe: (lv, from) => describeLevelUp(THORNS_STATS, THORNS_LABELS, lv, from),
    create: () => new Thorns(),
  },
  // ── 进化形态：不进入新武器池，只能由进化获得 ──
  missile_prime: {
    id: 'missile_prime',
    name: '箭雨风暴',
    color: MISSILE_PRIME_COLOR,
    summary: `每轮扇形齐射 ${MISSILE_PRIME.countMin}~${MISSILE_PRIME.countMax} 发飞弹，单发伤害 ×${MISSILE_PRIME.damageMul}`,
    describe: () => '',
    create: () => new MagicMissile(true),
  },
  orbit_prime: {
    id: 'orbit_prime',
    name: '剑刃风暴',
    color: ORBIT_PRIME_COLOR,
    summary: `刃数 +${ORBIT_PRIME.extraCount} · 转速 +${Math.round((ORBIT_PRIME.spinMul - 1) * 100)}% · 半径 +${Math.round((ORBIT_PRIME.radiusMul - 1) * 100)}%，刃体更大`,
    describe: () => '',
    create: () => new OrbitBlades(true),
  },
};

/** v1.2 新增的 400 把目录武器（weapons-v12.ts：Codex 200 + CC 200） */
/** 全部数据驱动目录武器（v0.9 的 156 把 + v1.2 的 400 把） */
const ALL_CATALOG: readonly CatalogWeapon[] = [...CATALOG_WEAPONS, ...V12_WEAPONS];
// v1.3 出处：关键词归不进幕的补到各原型把数最少的幕，保证每幕每原型 ≥3 把（只在汇总时跑一次）
assignOrigins(ALL_CATALOG);
/** 目录武器（全部 550 把）：id → 目录项 */
export const CATALOG_MAP: ReadonlyMap<string, CatalogWeapon> = new Map(ALL_CATALOG.map((w) => [w.id, w]));
/**
 * 有专属图标（public/weapons/<id>.webp）的目录武器 = v0.9 的 156 把 + weapons-v12 的全部 400 把（V12_SPRITE_IDS）。
 * 专属图没加载好时，图标层回退到母模组合，不画空圈。
 */
export const CATALOG_SPRITE_IDS: ReadonlySet<string> = new Set([...CATALOG_WEAPONS.map((w) => w.id), ...V12_SPRITE_IDS]);

/** 目录武器 def：数值描述由预算表生成，create 走通用引擎 */
function catalogDef(c: CatalogWeapon): WeaponDef {
  return {
    id: c.id as WeaponId,
    name: c.name,
    color: c.color,
    summary: describeWeapon(c, 1),
    describe: (lv, from) => describeGeneric(c, lv, from),
    origin: c.origin,
    create: () => new GenericWeapon(c),
  };
}

/** 目录武器 def 表（与 WEAPON_DEFS 合并使用） */
export const CATALOG_DEFS: Readonly<Record<string, WeaponDef>> = Object.fromEntries(ALL_CATALOG.map((c) => [c.id, catalogDef(c)]));

/** 武器稀有度（目录武器有，手写武器视为 common） */
export function weaponRarity(id: WeaponId): Rarity {
  return CATALOG_MAP.get(id)?.rarity ?? 'common';
}

/** 稀有度在抽卡里的权重：越稀有越少见 */
export const RARITY_WEIGHT: Readonly<Record<Rarity, number>> = { common: 100, uncommon: 60, rare: 34, epic: 16, legendary: 6 };

/** 可在升级中作为新武器获得的基础武器（不含进化形态）；含目录武器 */
export const WEAPON_IDS = (Object.keys(WEAPON_DEFS) as WeaponId[]).filter((id) => !EVOLVED_WEAPON_IDS.has(id));
export const ALL_WEAPON_IDS: readonly WeaponId[] = [...WEAPON_IDS, ...ALL_CATALOG.map((c) => c.id as WeaponId)];

/** 手写武器的出处：按名字关键词归幕，归不进的轮流分 */
const LEGACY_ORIGIN: Readonly<Record<string, WeaponOrigin>> = (() => {
  const out: Record<string, WeaponOrigin> = {};
  let rotate = 0;
  for (const id of WEAPON_IDS) {
    const act = actByName(WEAPON_DEFS[id]?.name ?? '');
    const a: 0 | 1 | 2 | 3 | 4 = act !== -1 ? act : ((rotate++ % ACT_MAKER.length) as 0 | 1 | 2 | 3 | 4);
    out[id] = { act: a, maker: ACT_MAKER[a] ?? '' };
  }
  return out;
})();
/** 武器的出处幕（升级池给本幕武器 ×2；卡面角标写「幕 · 出处」） */
export function weaponOriginOf(id: WeaponId): WeaponOrigin {
  return CATALOG_MAP.get(id)?.origin ?? LEGACY_ORIGIN[id] ?? { act: -1, maker: '' };
}

/**
 * v1.2：某把「新武器」在给定流派下的权重倍率（本系 ×2，其它 ×1）。
 * 两个来源取较大者：原型标签（BuildPrefs.buildWeightMul：环绕=近战、带灼烧/冰缓=元素…）与武器自身的 pref。
 */
export function weaponPrefMul(id: WeaponId, pref: BuildPref): number {
  const c = CATALOG_MAP.get(id);
  const byArch = buildWeightMul(c?.archetype ?? LEGACY_ARCH_OF(id), c?.modifiers ?? [], pref);
  const byPref = pref !== 'free' && c?.pref === pref ? 2 : 1;
  return Math.max(byArch, byPref);
}

/** 旧版手写武器的原型（流派加权用） */
function LEGACY_ARCH_OF(id: WeaponId): string {
  switch (id) {
    case 'missile': return 'missile';
    case 'orbit': return 'orbit';
    case 'boomerang': return 'boomerang';
    case 'nova': return 'nova';
    case 'arc': return 'chain';
    case 'frost': return 'bolt';
    case 'flamethrower': return 'beam';
    case 'grenade': return 'lob';
    case 'thorns': return 'aura';
    case 'wolf': return 'summon';
    default: return '';
  }
}

/** 查武器 def：先手写表，再目录表 */
export function weaponDefOf(id: WeaponId): WeaponDef {
  const d = WEAPON_DEFS[id as keyof typeof WEAPON_DEFS] ?? CATALOG_DEFS[id];
  if (!d) throw new Error(`未注册的武器: ${id}`);
  return d;
}

/** 目录武器的 5 级数值表是否被 balance 覆盖（用于控制台自检） */
export const CATALOG_DPS_MUL = RARITY_MUL;

/**
 * 进化表：基础武器满级 + 指定被动达到等级 → 可进化为超形态（替换原武器，占同一格）。
 * 新增进化线只需在此登记并实现对应武器。
 */
export interface EvolutionDef {
  readonly from: WeaponId;
  readonly to: WeaponId;
  readonly passive: PassiveId;
  readonly passiveLevel: number;
}

export const EVOLUTIONS: readonly EvolutionDef[] = [
  { from: 'missile', to: 'missile_prime', passive: 'power', passiveLevel: 3 },
  { from: 'orbit', to: 'orbit_prime', passive: 'swiftboots', passiveLevel: 3 },
];

/** 武器所属的基础武器（进化形态 → 原武器，其余返回自身） */
export function baseWeaponOf(id: WeaponId): WeaponId {
  return EVOLUTIONS.find((e) => e.to === id)?.from ?? id;
}

/** 武器栏上限 */
export const MAX_WEAPON_SLOTS = 4;
