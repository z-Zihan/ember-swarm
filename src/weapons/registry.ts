import { Boomerang, BOOMERANG_COLOR, BOOMERANG_LABELS, BOOMERANG_PRIME, BOOMERANG_PRIME_COLOR, BOOMERANG_STATS } from './Boomerang';
import { ARC_COLOR, ARC_LABELS, ARC_PRIME, ARC_PRIME_COLOR, ARC_STATS, ChainArc } from './ChainArc';
import { Frost, FROST_COLOR, FROST_LABELS, FROST_PRIME, FROST_PRIME_COLOR, FROST_STATS } from './Frost';
import { FLAME_COLOR, FLAME_LABELS, FLAME_PRIME_COLOR, FLAME_STATS, Flamethrower } from './Flamethrower';
import { Grenade, GRENADE_COLOR, GRENADE_LABELS, GRENADE_PRIME, GRENADE_PRIME_COLOR, GRENADE_STATS } from './Grenade';
import type { PassiveId } from '../systems/Passives';
import { MagicMissile, MISSILE_COLOR, MISSILE_LABELS, MISSILE_PRIME, MISSILE_PRIME_COLOR, MISSILE_STATS } from './MagicMissile';
import { Nova, NOVA_COLOR, NOVA_LABELS, NOVA_PRIME, NOVA_PRIME_COLOR, NOVA_STATS } from './Nova';
import { ORBIT_COLOR, ORBIT_LABELS, ORBIT_PRIME, ORBIT_PRIME_COLOR, ORBIT_STATS, OrbitBlades } from './OrbitBlades';
import { SpiritWolf, WOLF_COLOR, WOLF_LABELS, WOLF_PRIME, WOLF_PRIME_COLOR, WOLF_STATS } from './SpiritWolf';
import { Thorns, THORNS_COLOR, THORNS_LABELS, THORNS_PRIME, THORNS_PRIME_COLOR, THORNS_STATS } from './Thorns';
import { describeLevelUp, EVOLVED_WEAPON_IDS, type Weapon, type WeaponId } from './Weapon';
import { CATALOG_WEAPONS, type CatalogWeapon } from './catalog/weapons';
import { V12_WEAPONS } from './catalog/weapons-v12';
import { V12_SPRITE_IDS } from './catalog/weapons-v12-art';
import { describeGeneric, GenericWeapon, type Archetype } from './catalog/GenericWeapon';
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
  // ── 进化形态：不进入新武器池，只能由进化获得（覆盖全部 10 把手写武器） ──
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
  nova_prime: {
    id: 'nova_prime',
    name: '烬环震荡',
    color: NOVA_PRIME_COLOR,
    summary: `双环连震并点燃灼烧 · 范围 +${Math.round((NOVA_PRIME.radiusMul - 1) * 100)}% · 伤害 +${Math.round((NOVA_PRIME.damageMul - 1) * 100)}% · 冷却 -${Math.round((1 - NOVA_PRIME.cooldownMul) * 100)}%`,
    describe: () => '',
    create: () => new Nova(true),
  },
  arc_prime: {
    id: 'arc_prime',
    name: '雷霆网',
    color: ARC_PRIME_COLOR,
    summary: `跳跃 +${ARC_PRIME.extraJumps}（满级连击 6 目标）· 伤害 +${Math.round((ARC_PRIME.damageMul - 1) * 100)}% · 冷却 -${Math.round((1 - ARC_PRIME.cooldownMul) * 100)}%`,
    describe: () => '',
    create: () => new ChainArc(true),
  },
  flamethrower_prime: {
    id: 'flamethrower_prime',
    name: '熔炉吐息',
    color: FLAME_PRIME_COLOR,
    summary: `双喷口烈焰 · 射程 +35% · 火团扩大 30% · 灼烧更猛`,
    describe: () => '',
    create: () => new Flamethrower(true),
  },
  grenade_prime: {
    id: 'grenade_prime',
    name: '集束榴弹',
    color: GRENADE_PRIME_COLOR,
    summary: `爆弹 +${GRENADE_PRIME.extraCount} · 落地分裂 ${GRENADE_PRIME.clusterCount} 枚子母爆片并附带灼烧`,
    describe: () => '',
    create: () => new Grenade(true),
  },
  boomerang_prime: {
    id: 'boomerang_prime',
    name: '回旋刃轮',
    color: BOOMERANG_PRIME_COLOR,
    summary: `回旋镖 +${BOOMERANG_PRIME.extraCount} · 体型扩大 30% · 伤害 +${Math.round((BOOMERANG_PRIME.damageMul - 1) * 100)}% · 回程附带冰缓`,
    describe: () => '',
    create: () => new Boomerang(true),
  },
  frost_prime: {
    id: 'frost_prime',
    name: '绝对零度',
    color: FROST_PRIME_COLOR,
    summary: `冰锥 +${FROST_PRIME.extraCount} · 穿透 +${FROST_PRIME.extraPierce} · 深度冰缓（移速降至 35%）`,
    describe: () => '',
    create: () => new Frost(true),
  },
  wolf_prime: {
    id: 'wolf_prime',
    name: '烬狼王群',
    color: WOLF_PRIME_COLOR,
    summary: `头狼 +${WOLF_PRIME.extraCount} · 伤害 +${Math.round((WOLF_PRIME.damageMul - 1) * 100)}% · 撕咬必灼烧 · 重生减半至 ${WOLF_PRIME.respawn}s`,
    describe: () => '',
    create: () => new SpiritWolf(true),
  },
  thorns_prime: {
    id: 'thorns_prime',
    name: '荆棘铁壁',
    color: THORNS_PRIME_COLOR,
    summary: `范围 +${Math.round((THORNS_PRIME.radiusMul - 1) * 100)}% · 伤害 +${Math.round((THORNS_PRIME.damageMul - 1) * 100)}% · 每次命中 ≥3 虫回复 1 生命`,
    describe: () => '',
    create: () => new Thorns(true),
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

/** 进化觉醒前缀 */
export const EVO_CATALOG_PREFIX = 'evo:';

/** 武器稀有度（目录武器与目录超构进化按基础武器稀有度，手写武器视为 common） */
export function weaponRarity(id: WeaponId): Rarity {
  return CATALOG_MAP.get(baseWeaponOf(id))?.rarity ?? 'common';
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
/** 武器的出处幕（升级池给本幕武器 ×2；卡面角标写「幕 · 出处」；进化形态继承基础武器出处） */
export function weaponOriginOf(id: WeaponId): WeaponOrigin {
  const base = baseWeaponOf(id);
  return CATALOG_MAP.get(base)?.origin ?? LEGACY_ORIGIN[base] ?? { act: -1, maker: '' };
}

/**
 * v1.2：某把「新武器」在给定流派下的权重倍率（本系 ×2，其它 ×1）。
 * 两个来源取较大者：原型标签（BuildPrefs.buildWeightMul：环绕=近战、带灼烧/冰缓=元素…）与武器自身的 pref。
 */
export function weaponPrefMul(id: WeaponId, pref: BuildPref): number {
  const base = baseWeaponOf(id);
  const c = CATALOG_MAP.get(base);
  const byArch = buildWeightMul(c?.archetype ?? LEGACY_ARCH_OF(base), c?.modifiers ?? [], pref);
  const byPref = pref !== 'free' && c?.pref === pref ? 2 : 1;
  return Math.max(byArch, byPref);
}

/** 旧版手写武器的原型（流派加权用） */
function LEGACY_ARCH_OF(id: WeaponId): string {
  switch (id.replace(/_prime$/, '')) {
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

const EVO_DEF_CACHE = new Map<string, WeaponDef>();

/** 查武器 def：先手写表，再目录表，最后支持目录武器超构觉醒 `evo:<baseId>`（记忆化缓存，热路径零分配） */
export function weaponDefOf(id: WeaponId): WeaponDef {
  if (id.startsWith(EVO_CATALOG_PREFIX)) {
    const cached = EVO_DEF_CACHE.get(id);
    if (cached) return cached;
    const baseId = id.slice(EVO_CATALOG_PREFIX.length);
    const c = CATALOG_MAP.get(baseId);
    if (c) {
      const def: WeaponDef = {
        id,
        name: `超构·${c.name}`,
        color: '#ffd98a',
        summary: '超构觉醒 · 伤害 +32%、数量提升、范围 +20%、冷却 -15%、随从生命 +35%',
        describe: () => '',
        origin: c.origin,
        create: () => new GenericWeapon(c, true),
      };
      EVO_DEF_CACHE.set(id, def);
      return def;
    }
  }
  const d = WEAPON_DEFS[id as keyof typeof WEAPON_DEFS] ?? CATALOG_DEFS[id];
  if (!d) throw new Error(`未注册的武器: ${id}`);
  return d;
}

/** 目录武器（13 原型）超构觉醒绑定被动与等级 */
export const CATALOG_EVO_PASSIVE: Readonly<Record<Archetype, { readonly passive: PassiveId; readonly passiveLevel: number }>> = {
  bolt: { passive: 'swiftboots', passiveLevel: 2 },
  missile: { passive: 'power', passiveLevel: 2 },
  orbit: { passive: 'swiftboots', passiveLevel: 2 },
  nova: { passive: 'armor', passiveLevel: 2 },
  chain: { passive: 'cooldown', passiveLevel: 2 },
  beam: { passive: 'power', passiveLevel: 2 },
  zone: { passive: 'magnet', passiveLevel: 2 },
  lob: { passive: 'magnet', passiveLevel: 2 },
  boomerang: { passive: 'swiftboots', passiveLevel: 2 },
  summon: { passive: 'regen', passiveLevel: 2 },
  turret: { passive: 'cooldown', passiveLevel: 2 },
  aura: { passive: 'armor', passiveLevel: 2 },
  burst: { passive: 'power', passiveLevel: 2 },
};

/** 查询某把目录武器的超构觉醒配方（非目录武器返回 null） */
export function catalogEvolutionFor(id: WeaponId): EvolutionDef | null {
  const c = CATALOG_MAP.get(id);
  if (!c) return null;
  const req = CATALOG_EVO_PASSIVE[c.archetype];
  return { from: c.id, to: `${EVO_CATALOG_PREFIX}${c.id}`, passive: req.passive, passiveLevel: req.passiveLevel };
}

/** 目录武器的 5 级数值表是否被 balance 覆盖（用于控制台自检） */
export const CATALOG_DPS_MUL = RARITY_MUL;

/**
 * 进化表：基础武器满级 + 指定被动达到等级 → 可进化为超形态（替换原武器，占同一格）。
 * 覆盖全部 10 把手写武器；全部 13 类目录武器通过 catalogEvolutionFor 接入超构觉醒。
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
  { from: 'nova', to: 'nova_prime', passive: 'armor', passiveLevel: 2 },
  { from: 'arc', to: 'arc_prime', passive: 'cooldown', passiveLevel: 2 },
  { from: 'flamethrower', to: 'flamethrower_prime', passive: 'power', passiveLevel: 2 },
  { from: 'grenade', to: 'grenade_prime', passive: 'magnet', passiveLevel: 2 },
  { from: 'boomerang', to: 'boomerang_prime', passive: 'swiftboots', passiveLevel: 2 },
  { from: 'frost', to: 'frost_prime', passive: 'cooldown', passiveLevel: 2 },
  { from: 'wolf', to: 'wolf_prime', passive: 'regen', passiveLevel: 2 },
  { from: 'thorns', to: 'thorns_prime', passive: 'armor', passiveLevel: 2 },
];

/** 武器所属的基础武器（手写进化形态 / 目录超构觉醒 → 原武器，其余返回自身） */
export function baseWeaponOf(id: WeaponId): WeaponId {
  if (id.startsWith(EVO_CATALOG_PREFIX)) return id.slice(EVO_CATALOG_PREFIX.length);
  return EVOLUTIONS.find((e) => e.to === id)?.from ?? id;
}

/** 武器栏上限 */
export const MAX_WEAPON_SLOTS = 4;
