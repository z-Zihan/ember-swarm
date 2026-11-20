import { CONFIG } from '../game/config';
import { randInt } from '../game/math';
import { PALETTE, TOKENS } from '../render/color';
import { DEFAULT_AFFIX_CHANCE, type AffixChanceTable } from './Spawner';

/**
 * 开局异变：本局难度修正层（只影响本局，不写存档）。
 * 所有异变效果只在 computeMutationModifiers 里汇总成一组乘区，
 * 敌人侧由 World.spawnEnemy / Spawner / Storm 读取，玩家侧并入 Passives.computeModifiers，不各自硬乘。
 */

export const MUTATION_IDS = ['swiftHorde', 'armoredHorde', 'stormRampage', 'eliteHunt', 'dullRounds', 'greedPenalty'] as const;
export type MutationId = (typeof MUTATION_IDS)[number];

/** 异变选择屏一次展示的数量（从池中随机抽取） */
export const MUTATION_OFFER_COUNT = 3;
/** 每启用 1 个异变，本局结算信用点倍率 +25%（信用点系统 Phase G 落地） */
export const CREDIT_BONUS_PER_MUTATION = 0.25;

/** 疾风尸群：敌人移速 +25% */
const SWIFT_HORDE_SPEED_MUL = 1.25;
/** 厚甲尸群：敌人生命 +35% */
const ARMORED_HORDE_HP_MUL = 1.35;
/** 烬环失控：烬环收缩节拍 60s → 45s */
const STORM_RAMPAGE_INTERVAL = 45;
/** 精英猎场：零散刷怪升级为词缀精英的概率（5 分钟后 / 10 分钟后），默认 6% / 12% */
const ELITE_HUNT_AFFIX: AffixChanceTable = { mid: 0.15, late: 0.25 };
/** 迟缓弹头：玩家武器伤害 -15% */
const DULL_ROUNDS_DAMAGE_MUL = 0.85;
/** 贪婪惩罚：拾取半径 -35% */
const GREED_PICKUP_MUL = 0.65;

export interface MutationDef {
  readonly name: string;
  readonly description: string;
  readonly color: string;
}

export const MUTATION_DEFS: Readonly<Record<MutationId, MutationDef>> = {
  swiftHorde: { name: '疾风尸群', description: `敌人移动速度 +${pctUp(SWIFT_HORDE_SPEED_MUL)}`, color: TOKENS.bone },
  armoredHorde: { name: '厚甲尸群', description: `敌人生命 +${pctUp(ARMORED_HORDE_HP_MUL)}`, color: '#b4bec6' },
  stormRampage: {
    name: '烬环失控',
    description: `烬环收缩间隔 ${CONFIG.storm.shrinkInterval}s → ${STORM_RAMPAGE_INTERVAL}s`,
    color: PALETTE.burn,
  },
  eliteHunt: {
    name: '精英猎场',
    description: `词缀精英概率 ${pct(DEFAULT_AFFIX_CHANCE.mid)} / ${pct(DEFAULT_AFFIX_CHANCE.late)} → ${pct(ELITE_HUNT_AFFIX.mid)} / ${pct(ELITE_HUNT_AFFIX.late)}`,
    color: TOKENS.alarm,
  },
  dullRounds: { name: '迟缓弹头', description: `全部武器伤害 -${pctDown(DULL_ROUNDS_DAMAGE_MUL)}`, color: TOKENS.rust },
  greedPenalty: { name: '贪婪惩罚', description: `拾取范围 -${pctDown(GREED_PICKUP_MUL)}`, color: TOKENS.steel },
};

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function pctUp(mul: number): string {
  return pct(mul - 1);
}

function pctDown(mul: number): string {
  return pct(1 - mul);
}

/** 本局难度修正层：所有异变乘区都在这里，其他模块只读 */
export interface MutationModifiers {
  /** 敌人移速倍率（World.spawnEnemy 统一乘入，含 Boss 与分裂/召唤体） */
  readonly enemySpeedMul: number;
  /** 敌人生命倍率（同上） */
  readonly enemyHpMul: number;
  /** 烬环收缩节拍（秒）；null = 沿用 CONFIG.storm.shrinkInterval */
  readonly stormShrinkInterval: number | null;
  /** 词缀精英概率表；null = 沿用 Spawner 默认 */
  readonly affixChance: AffixChanceTable | null;
  /** 玩家武器伤害倍率（并入 Passives.computeModifiers） */
  readonly playerDamageMul: number;
  /** 玩家拾取范围倍率（并入 Passives.computeModifiers） */
  readonly playerPickupMul: number;
}

/** 无异变时的中性修正 */
export const NO_MUTATION: MutationModifiers = {
  enemySpeedMul: 1,
  enemyHpMul: 1,
  stormShrinkInterval: null,
  affixChance: null,
  playerDamageMul: 1,
  playerPickupMul: 1,
};

export function computeMutationModifiers(ids: readonly MutationId[]): MutationModifiers {
  const has = (id: MutationId): boolean => ids.includes(id);
  return {
    enemySpeedMul: has('swiftHorde') ? SWIFT_HORDE_SPEED_MUL : 1,
    enemyHpMul: has('armoredHorde') ? ARMORED_HORDE_HP_MUL : 1,
    stormShrinkInterval: has('stormRampage') ? STORM_RAMPAGE_INTERVAL : null,
    affixChance: has('eliteHunt') ? ELITE_HUNT_AFFIX : null,
    playerDamageMul: has('dullRounds') ? DULL_ROUNDS_DAMAGE_MUL : 1,
    playerPickupMul: has('greedPenalty') ? GREED_PICKUP_MUL : 1,
  };
}

/** 本局结算信用点倍率：每个异变 +25%（加法叠算） */
export function creditMultiplier(ids: readonly MutationId[]): number {
  return 1 + ids.length * CREDIT_BONUS_PER_MUTATION;
}

/** 从异变池不放回随机抽取 count 个，按池内顺序返回 */
export function rollMutationOffer(count: number = MUTATION_OFFER_COUNT): MutationId[] {
  const pool = [...MUTATION_IDS];
  const picked: MutationId[] = [];
  while (picked.length < count && pool.length > 0) {
    const id = pool.splice(randInt(0, pool.length - 1), 1)[0];
    if (id) picked.push(id);
  }
  return MUTATION_IDS.filter((id) => picked.includes(id));
}
