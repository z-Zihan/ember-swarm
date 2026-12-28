import { CONFIG } from '../game/config';
import type { SynergyDef } from './Synergies';
import { bigChestHealRatioAt, chestHealRatioAt, passiveSlotsAt, type BaseLevels } from './BaseTree';
import { NO_ITEM_BONUSES, type ItemBonuses } from './Items';
import type { MutationModifiers } from './Mutations';

/**
 * 被动道具：定义、每级数值与玩家属性修正层（playerModifiers）。
 * 所有属性加成只在 computeModifiers 里按乘区结算一次，
 * 武器 / 战斗 / 拾取只读取结果，不各自硬乘。
 */

export const PASSIVE_IDS = ['swiftboots', 'power', 'cooldown', 'magnet', 'armor', 'regen', 'homing'] as const;
export type PassiveId = (typeof PASSIVE_IDS)[number];

/** 被动默认最高等级（个别被动在 PassiveDef.max 里另设） */
export const PASSIVE_MAX_LEVEL = 5;

/** 某个被动的最高等级 */
export function passiveMaxLevel(id: PassiveId): number {
  return PASSIVE_DEFS[id].max ?? PASSIVE_MAX_LEVEL;
}

/** 疾风之靴：每级移速 +6% */
const SWIFT_STEP = 0.06;
/** 余烬核心：每级全武器伤害 +8% */
const POWER_STEP = 0.08;
/** 冷却晶簇：每级冷却 ×0.95（乘法叠算） */
const COOLDOWN_STEP = 0.05;
/** 冷却倍率下限 */
const COOLDOWN_FLOOR = 0.6;
/** 磁石：每级拾取范围 +18% */
const MAGNET_STEP = 0.18;
/** 甲壳：每级接触伤害 ×0.94（乘法叠算） */
const ARMOR_STEP = 0.06;
/** 再生苔：回复间隔与每次回复量 = BASE + STEP × 等级
 * v1.2.0：每级回血量减半（0.5+0.5×等级 → 0.25+0.25×等级），且受伤后 3 秒内不生效（见 Player.regenHeld） */
export const REGEN_INTERVAL = 5;
const REGEN_BASE = 0.25;
const REGEN_STEP = 0.25;
/** 追踪仪（稀有，最高 3 级）：每级给追踪类武器恢复 50% 转弯率 */
const HOMING_STEP = 0.5;
const HOMING_MAX_LEVEL = 3;
/** 再生类回血在受伤后的失效时长（秒） */
export const REGEN_HOLD = 3;

export interface PassiveDef {
  readonly name: string;
  readonly color: string;
  /** 最高等级（缺省 PASSIVE_MAX_LEVEL） */
  readonly max?: number;
  /** 升级卡稀有度（缺省无角标）；稀有的被动在升级池里权重更低 */
  readonly rarity?: 1 | 2 | 3 | 4 | 5;
  /** 升到 toLevel 时的描述 */
  describe(toLevel: number): string;
}

/** 百分比文案：0.06 → "6%" */
function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

export const PASSIVE_DEFS: Readonly<Record<PassiveId, PassiveDef>> = {
  swiftboots: {
    name: '疾风之靴',
    color: '#e8e4da',
    describe: (lv) => `移动速度 +${pct(SWIFT_STEP * lv)}（每级 +${pct(SWIFT_STEP)}）`,
  },
  power: {
    name: '余烬核心',
    color: '#d2622a',
    describe: (lv) => `全部武器伤害 +${pct(POWER_STEP * lv)}（每级 +${pct(POWER_STEP)}）`,
  },
  cooldown: {
    name: '冷却晶簇',
    color: '#ffb347',
    describe: (lv) => `武器冷却 ×${cooldownMul(lv).toFixed(2)}（每级 -${pct(COOLDOWN_STEP)}，乘法叠算）`,
  },
  magnet: {
    name: '磁石',
    color: '#8d9aa3',
    describe: (lv) => `拾取范围 +${pct(MAGNET_STEP * lv)}（每级 +${pct(MAGNET_STEP)}）`,
  },
  armor: {
    name: '甲壳',
    color: '#b4bec6',
    describe: (lv) => `受到的接触伤害 -${pct(1 - armorMul(lv))}（每级 -${pct(ARMOR_STEP)}，乘法叠算）`,
  },
  regen: {
    name: '再生苔',
    color: '#b4cf9a',
    describe: (lv) => `每 ${REGEN_INTERVAL} 秒回复 ${regenAmount(lv)} 生命（受伤后 ${REGEN_HOLD} 秒内不生效）`,
  },
  homing: {
    name: '追踪仪',
    color: '#ffb454',
    max: HOMING_MAX_LEVEL,
    rarity: 3,
    describe: (lv) => `追踪类武器的子弹恢复 ${pct(HOMING_STEP * lv)} 转弯率，会转向追击目标（每级 +${pct(HOMING_STEP)}）。只对追踪类武器生效`,
  },
};

function cooldownMul(lv: number): number {
  return Math.max(COOLDOWN_FLOOR, Math.pow(1 - COOLDOWN_STEP, lv));
}

function armorMul(lv: number): number {
  return Math.pow(1 - ARMOR_STEP, lv);
}

function regenAmount(lv: number): number {
  return lv > 0 ? REGEN_BASE + REGEN_STEP * lv : 0;
}

export type PassiveLevels = Record<PassiveId, number>;

export function emptyPassiveLevels(): PassiveLevels {
  return { swiftboots: 0, power: 0, cooldown: 0, magnet: 0, armor: 0, regen: 0, homing: 0 };
}

/** 玩家属性修正层：所有乘区都在这里，其他模块只读 */
export interface PlayerModifiers {
  /** 移速倍率 */
  readonly speedMul: number;
  /** 全武器伤害倍率（含灼烧） */
  readonly damageMul: number;
  /** 武器冷却倍率（越小越快；每子步由 World.update 就地并入技能 buff） */
  cooldownMul: number;
  /** 拾取范围倍率 */
  readonly pickupMul: number;
  /** 接触伤害承受倍率 */
  readonly contactDamageMul: number;
  /** 每 REGEN_INTERVAL 秒回复量（0 = 无） */
  readonly regenPerTick: number;
  /** 被动栏位上限（基地「扩容背包」） */
  readonly passiveSlots: number;
  /** 普通 / 大宝箱回血比例（基地「开箱技巧」） */
  readonly chestHealRatio: number;
  /** 最大生命倍率（异变） */
  readonly hpMul: number;
  /** 暴击率（0~1，异变加成） */
  readonly critAdd: number;
  /** 吸血比例（异变加成） */
  readonly lifestealAdd: number;
  /** 护甲减伤（0~1，异变加成） */
  readonly armorAdd: number;
  /** 每秒回血（异变加成） */
  readonly regenPerSec: number;
  readonly bigChestHealRatio: number;
  /** 追踪类武器的转弯率倍率（0 = 默认直线飞行；被动「追踪仪」每级 +50%） */
  readonly homingMul: number;
  /** 范围乘区（新星 / 荆棘领域 / 环绕刃 / 榴弹），协同套装可放大；每子步由 World.update 就地并入技能 buff */
  areaMul: number;
  /** 额外幽狼/随从数（协同「领地」+ 道具召唤名额） */
  readonly extraWolves: number;
  /** 仅来自协同「领地」的额外随从数（避免目录召唤物重复叠加道具 summonCountAdd） */
  readonly extraSynergySummons: number;
  // ── v1.2 道具专属乘区（Items.ts；玩家侧 9 个键已并入上面同名字段，这里是其余战斗键） ──
  /** 治疗倍率（Player.heal） */
  readonly healMul: number;
  /** 闪避率增量（World.hurtPlayer） */
  readonly dodgeAdd: number;
  readonly summonDamageMul: number;
  readonly summonSpeedMul: number;
  /** 额外召唤物数量（取整后生效） */
  readonly summonCountAdd: number;
  readonly turretDamageMul: number;
  /** 炮台射击间隔倍率（<1 更快） */
  readonly turretFireRateMul: number;
  /** 荆棘 / 反伤倍率（Thorns 武器、技能 thorn） */
  readonly thornsMul: number;
  /** 近战/光环/脉冲范围乘区（含协同范围 × 近战道具范围；每子步由 World 就地并入主动技能 buff） */
  meleeAreaMul: number;
  /** 击退倍率（Combat.damageEnemy） */
  readonly knockMul: number;
  /** 弹速 / 弹体倍率（Projectile 构造） */
  readonly projSpeedMul: number;
  readonly projSizeMul: number;
  /** 暴击伤害倍率（Combat.damageEnemy） */
  readonly critDamageMul: number;
  /** 灼烧 / 冰缓强度倍率（Combat.tickBurn / Enemy.slowMul） */
  readonly burnMul: number;
  readonly chillMul: number;
  /** 区域范围倍率（zone / lob 原型、手写榴弹） */
  readonly zoneAreaMul: number;
}

/**
 * 结算玩家属性乘区。mutation 为本局异变的玩家侧乘区（迟缓弹头 / 贪婪惩罚），
 * base 为局外基地改装等级（淬火核心 / 扩容背包 / 开箱技巧），均与被动加成相乘；缺省视为无异变 / 未改装。
 * items 为本局道具汇总乘区（v1.2，Items.itemBonuses）：倍率键继续相乘、增量键继续相加；缺省视为没有道具。
 */
export function computeModifiers(
  lv: Readonly<PassiveLevels>,
  mutation?: Partial<MutationModifiers>,
  base?: Readonly<BaseLevels>,
  synergies: readonly SynergyDef[] = [],
  items: ItemBonuses = NO_ITEM_BONUSES,
): PlayerModifiers {
  let synDamage = 1;
  let synCooldown = 1;
  let synArea = 1;
  let extraWolves = 0;
  for (const s of synergies) {
    synDamage *= s.damageMul ?? 1;
    synCooldown *= s.cooldownMul ?? 1;
    synArea *= s.areaMul ?? 1;
    extraWolves += s.extraWolves ?? 0;
  }
  return {
    speedMul: (1 + lv.swiftboots * SWIFT_STEP) * (mutation?.playerSpeedMul ?? 1) * items.playerSpeedMul,
    damageMul:
      (1 + lv.power * POWER_STEP) * (mutation?.playerDamageMul ?? 1) * (1 + (base?.damage ?? 0) * CONFIG.base.damage.step) * synDamage * items.playerDamageMul,
    cooldownMul: cooldownMul(lv.cooldown) * synCooldown * (mutation?.playerCooldownMul ?? 1) * items.playerCooldownMul,
    pickupMul: (1 + lv.magnet * MAGNET_STEP) * (mutation?.playerPickupMul ?? 1) * items.playerPickupMul,
    contactDamageMul: Math.max(0.1, armorMul(lv.armor) * (1 - (mutation?.playerArmorAdd ?? 0)) * (1 - items.playerArmorAdd)),
    regenPerTick: regenAmount(lv.regen),
    homingMul: HOMING_STEP * lv.homing,
    passiveSlots: passiveSlotsAt(base?.slots ?? 0),
    chestHealRatio: chestHealRatioAt(base?.chest ?? 0),
    bigChestHealRatio: bigChestHealRatioAt(base?.chest ?? 0),
    hpMul: (mutation?.playerHpMul ?? 1) * items.playerHpMul,
    critAdd: (mutation?.playerCritAdd ?? 0) + items.playerCritAdd,
    lifestealAdd: (mutation?.playerLifestealAdd ?? 0) + items.playerLifestealAdd,
    armorAdd: (mutation?.playerArmorAdd ?? 0) + items.playerArmorAdd,
    regenPerSec: (mutation?.playerRegenAdd ?? 0) + items.playerRegenAdd,
    // 手写近战武器（新星 / 荆棘 / 环绕刃）都读 areaMul，道具的近战范围直接并进去；榴弹改读 zoneAreaMul
    areaMul: synArea * items.meleeAreaMul,
    extraWolves: extraWolves + Math.floor(items.summonCountAdd + 1e-9),
    extraSynergySummons: extraWolves,
    healMul: items.healMul,
    dodgeAdd: items.dodgeAdd,
    summonDamageMul: items.summonDamageMul,
    summonSpeedMul: items.summonSpeedMul,
    summonCountAdd: items.summonCountAdd,
    turretDamageMul: items.turretDamageMul,
    turretFireRateMul: items.turretFireRateMul,
    thornsMul: items.thornsMul,
    meleeAreaMul: synArea * items.meleeAreaMul,
    knockMul: items.knockMul,
    projSpeedMul: items.projSpeedMul,
    projSizeMul: items.projSizeMul,
    critDamageMul: items.critDamageMul,
    burnMul: items.burnMul,
    chillMul: items.chillMul,
    zoneAreaMul: items.zoneAreaMul,
  };
}
