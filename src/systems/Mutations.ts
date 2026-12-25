import type { LevelDef } from './Levels';
import { ENEMY_DEFS } from '../entities/Enemy';
import { randInt } from '../game/math';
import { TOKENS } from '../render/color';

/**
 * 开局异变：本局难度修正层（只影响本局，不写存档）。
 * 所有异变效果只在 computeMutationModifiers 里汇总成一组乘区，
 * 敌人侧由 World.spawnEnemy / Spawner / Storm 读取，玩家侧并入 Passives.computeModifiers，不各自硬乘。
 */

import { MUTATION_CATALOG, MUTATION_CATALOG_BY_ID, creditBonusOf, type MutationSpec } from './MutationCatalog';

export type MutationId = string;
export const MUTATION_IDS: readonly MutationId[] = MUTATION_CATALOG.map((m) => m.id);

/** 异变选择屏一次展示的数量（从池中随机抽取） */
export const MUTATION_OFFER_COUNT = 3;
/** 每启用 1 个异变的基础信用点加成（按难度档浮动：温和 15% / 普通 25% / 激进 40%） */
export const CREDIT_BONUS_PER_MUTATION = 0.25;

export interface MutationDef {
  readonly name: string;
  readonly description: string;
  readonly color: string;
}

export const MUTATION_DEFS: Readonly<Record<string, MutationDef>> = Object.fromEntries(
  MUTATION_CATALOG.map((m) => [m.id, { name: m.name, description: m.desc, color: m.color }]),
);

export function mutationDefOf(id: MutationId): MutationDef {
  return MUTATION_DEFS[id] ?? { name: id, description: '', color: TOKENS.steel };
}

/** 本局难度修正层：所有异变乘区都在这里，其他模块只读 */
export interface MutationModifiers {
  /** 敌人移速倍率（World.spawnEnemy 统一乘入，含 Boss 与分裂/召唤体） */
  readonly enemySpeedMul: number;
  /** 敌人生命倍率（同上） */
  readonly enemyHpMul: number;
  /** 敌人伤害倍率（Combat.hurtPlayer / 接触伤害） */
  readonly enemyDamageMul: number;
  /** 刷怪数量倍率（Spawner） */
  readonly enemySpawnMul: number;
  /** 敌人击退抗性增量（0~1） */
  readonly enemyKnockResistAdd: number;
  /** 敌人每秒回血比例（占最大生命） */
  readonly enemyRegenAdd: number;
  /** 词缀精英概率倍率（1 = 默认） */
  readonly eliteChanceMul: number;
  /** Boss 生命倍率 */
  readonly bossHpMul: number;
  /** 烬环收缩间隔倍率（1 = 默认） */
  readonly stormShrinkMul: number;
  /** 烬环外伤害倍率 */
  readonly stormDamageMul: number;
  /** 玩家武器伤害倍率（并入 Passives.computeModifiers） */
  readonly playerDamageMul: number;
  /** 玩家移速倍率 */
  readonly playerSpeedMul: number;
  /** 玩家冷却倍率（<1 更快） */
  readonly playerCooldownMul: number;
  /** 玩家拾取范围倍率 */
  readonly playerPickupMul: number;
  /** 玩家最大生命倍率 */
  readonly playerHpMul: number;
  /** 暴击率增量 */
  readonly playerCritAdd: number;
  /** 吸血增量 */
  readonly playerLifestealAdd: number;
  /** 护甲减伤增量（0.15 = 受伤 -15%） */
  readonly playerArmorAdd: number;
  /** 每秒回血 */
  readonly playerRegenAdd: number;
  /** 经验倍率 */
  readonly xpGainMul: number;
  /** 信用点倍率 */
  readonly creditMul: number;
  /** 宝箱掉率倍率 */
  readonly chestChanceMul: number;
  /** 回血倍率（宝箱/治疗） */
  readonly healMul: number;
  /** 额外复活次数 */
  readonly reviveCount: number;
  /** 视野收缩（0 无 / 1 开） */
  readonly nightVisionLoss: number;
  /** 波次间隔倍率 */
  readonly hordeIntervalMul: number;
  /** 远程敌人概率增量 */
  readonly rangedEnemyChanceAdd: number;
}

/** 无异变时的中性修正 */
export const NO_MUTATION: MutationModifiers = neutralModifiers();

function neutralModifiers(): MutationModifiers {
  return {
    enemySpeedMul: 1, enemyHpMul: 1, enemyDamageMul: 1, enemySpawnMul: 1, enemyKnockResistAdd: 0, enemyRegenAdd: 0,
    eliteChanceMul: 1, bossHpMul: 1, stormShrinkMul: 1, stormDamageMul: 1,
    playerDamageMul: 1, playerSpeedMul: 1, playerCooldownMul: 1, playerPickupMul: 1, playerHpMul: 1,
    playerCritAdd: 0, playerLifestealAdd: 0, playerArmorAdd: 0, playerRegenAdd: 0,
    xpGainMul: 1, creditMul: 1, chestChanceMul: 1, healMul: 1, reviveCount: 0, nightVisionLoss: 0, hordeIntervalMul: 1, rangedEnemyChanceAdd: 0,
  };
}

/** 倍率类键（累乘） */
const MUL_KEYS = new Set(['enemySpeedMul','enemyHpMul','enemyDamageMul','enemySpawnMul','eliteChanceMul','bossHpMul','stormShrinkMul','stormDamageMul','playerDamageMul','playerSpeedMul','playerCooldownMul','playerPickupMul','playerHpMul','xpGainMul','creditMul','chestChanceMul','healMul','hordeIntervalMul']);

export function computeMutationModifiers(ids: readonly MutationId[]): MutationModifiers {
  const out = neutralModifiers() as unknown as Record<string, number>;
  for (const id of ids) {
    const spec: MutationSpec | undefined = MUTATION_CATALOG_BY_ID.get(id);
    if (!spec) continue;
    for (const [k, v] of Object.entries(spec.effects)) {
      if (v === undefined) continue;
      out[k] = MUL_KEYS.has(k) ? (out[k] ?? 1) * v : (out[k] ?? 0) + v;
    }
  }
  return out as unknown as MutationModifiers;
}

/** 把一组倍率/增量（如关卡难度档）合入已有修饰：乘区相乘、增量相加 */
export function applyDifficultyTier(base: MutationModifiers, mods: Readonly<Record<string, number>>): MutationModifiers {
  const out = { ...base } as unknown as Record<string, number>;
  for (const [k, v] of Object.entries(mods)) {
    if (v === undefined) continue;
    out[k] = MUL_KEYS.has(k) ? (out[k] ?? 1) * v : (out[k] ?? 0) + v;
  }
  return out as unknown as MutationModifiers;
}

/** 本局结算信用点倍率：按每个异变的难度档加成（加法叠算） */
export function creditMultiplier(ids: readonly MutationId[]): number {
  let mul = 1;
  for (const id of ids) mul += creditBonusOf(MUTATION_CATALOG_BY_ID.get(id)?.tier ?? 'normal');
  return mul;
}

/** 从异变池不放回随机抽取 count 个，按池内顺序返回 */
export function rollMutationOffer(count: number = MUTATION_OFFER_COUNT, level?: LevelDef): MutationId[] {
  // v1.8.0：停止发放远程潮，保留目录和已签协议的结算
  // v1.8.0：按本关登场表判定，实战仍由刷怪器在各自登场后才加权。
  const ranged = level?.enemies.some(e => e.weight > 0 && ENEMY_DEFS[e.kind].ranged);
  const pool = MUTATION_IDS.filter(id => id !== 'rangedHorde' && (id !== 'ironRain' || ranged));
  const picked: MutationId[] = [];
  while (picked.length < count && pool.length > 0) {
    const id = pool.splice(randInt(0, pool.length - 1), 1)[0];
    if (id) picked.push(id);
  }
  return MUTATION_IDS.filter((id) => picked.includes(id));
}
