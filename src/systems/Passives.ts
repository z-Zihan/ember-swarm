import { CONFIG } from '../game/config';
import type { SynergyDef } from './Synergies';
import { bigChestHealRatioAt, chestHealRatioAt, passiveSlotsAt, type BaseLevels } from './BaseTree';
import type { MutationModifiers } from './Mutations';

/**
 * 被动道具：定义、每级数值与玩家属性修正层（playerModifiers）。
 * 所有属性加成只在 computeModifiers 里按乘区结算一次，
 * 武器 / 战斗 / 拾取只读取结果，不各自硬乘。
 */

export const PASSIVE_IDS = ['swiftboots', 'power', 'cooldown', 'magnet', 'armor', 'regen'] as const;
export type PassiveId = (typeof PASSIVE_IDS)[number];

export const PASSIVE_MAX_LEVEL = 5;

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
/** 再生苔：回复间隔与每次回复量 = BASE + STEP × 等级 */
export const REGEN_INTERVAL = 5;
const REGEN_BASE = 0.5;
const REGEN_STEP = 0.5;

export interface PassiveDef {
  readonly name: string;
  readonly color: string;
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
    describe: (lv) => `每 ${REGEN_INTERVAL} 秒回复 ${regenAmount(lv)} 生命`,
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
  return { swiftboots: 0, power: 0, cooldown: 0, magnet: 0, armor: 0, regen: 0 };
}

/** 玩家属性修正层：所有乘区都在这里，其他模块只读 */
export interface PlayerModifiers {
  /** 移速倍率 */
  readonly speedMul: number;
  /** 全武器伤害倍率（含灼烧） */
  readonly damageMul: number;
  /** 武器冷却倍率（越小越快） */
  readonly cooldownMul: number;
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
  /** 范围乘区（新星 / 荆棘领域 / 环绕刃 / 榴弹），协同套装可放大 */
  readonly areaMul: number;
  /** 额外幽狼数（协同「领地」） */
  readonly extraWolves: number;
}

/**
 * 结算玩家属性乘区。mutation 为本局异变的玩家侧乘区（迟缓弹头 / 贪婪惩罚），
 * base 为局外基地改装等级（淬火核心 / 扩容背包 / 开箱技巧），均与被动加成相乘；缺省视为无异变 / 未改装。
 */
export function computeModifiers(
  lv: Readonly<PassiveLevels>,
  mutation?: Partial<MutationModifiers>,
  base?: Readonly<BaseLevels>,
  synergies: readonly SynergyDef[] = [],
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
    speedMul: (1 + lv.swiftboots * SWIFT_STEP) * (mutation?.playerSpeedMul ?? 1),
    damageMul:
      (1 + lv.power * POWER_STEP) * (mutation?.playerDamageMul ?? 1) * (1 + (base?.damage ?? 0) * CONFIG.base.damage.step) * synDamage,
    cooldownMul: cooldownMul(lv.cooldown) * synCooldown * (mutation?.playerCooldownMul ?? 1),
    pickupMul: (1 + lv.magnet * MAGNET_STEP) * (mutation?.playerPickupMul ?? 1),
    contactDamageMul: Math.max(0.1, armorMul(lv.armor) * (1 - (mutation?.playerArmorAdd ?? 0))),
    regenPerTick: regenAmount(lv.regen),
    passiveSlots: passiveSlotsAt(base?.slots ?? 0),
    chestHealRatio: chestHealRatioAt(base?.chest ?? 0),
    bigChestHealRatio: bigChestHealRatioAt(base?.chest ?? 0),
    hpMul: mutation?.playerHpMul ?? 1,
    critAdd: mutation?.playerCritAdd ?? 0,
    lifestealAdd: mutation?.playerLifestealAdd ?? 0,
    armorAdd: mutation?.playerArmorAdd ?? 0,
    regenPerSec: mutation?.playerRegenAdd ?? 0,
    areaMul: synArea,
    extraWolves,
  };
}
