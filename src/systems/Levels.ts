/**
 * 关卡与难度（v1.1.0，子涵：「不同的关卡有不同的敌人和 Boss，每一关都有难度系统」）。
 *
 * 结构：
 *  - 5 关，每关一局（15 分钟 3 个 Boss + 第 15 分钟通关 Boss），通关后可继续远征；
 *  - 每关固定地图、敌人池（基础种类 + 本关特色种类 + 权重）、Boss 时间表、主推流派（只影响升级池主推，不限制选择）；
 *  - 每关 3 档难度（普通 / 困难 / 噩梦）：数值走 MutationModifiers（和异变协议叠加），
 *    行为差异用 flags（困难：远程混编 +25%；噩梦：精英预警冲锋 + 烬环加速）；
 *  - 存档 levelProgress[levelId] = 已通关的最高难度档（0 未通 / 1 普通 / 2 困难 / 3 噩梦）；
 *    通关 N 档解锁 N+1 档，通关普通解锁下一关。
 */

import type { EnemyKind } from '../entities/Enemy';
import type { WeaponId } from '../weapons/Weapon';
import type { PassiveId } from './Passives';
import type { BuildPref } from './BuildPrefs';

export type DifficultyTier = 0 | 1 | 2;
export type LevelId = 'ashen' | 'salt' | 'frost' | 'foundry' | 'crown';

export interface LevelEnemyEntry {
  readonly kind: EnemyKind;
  /** 从第几分钟开始出现 */
  readonly from: number;
  /** 池内相对权重 */
  readonly weight: number;
}

export interface LevelDef {
  readonly id: LevelId;
  readonly name: string;
  readonly sub: string;
  /** 背景贴图序号（public/biomes/b<N>.webp） */
  readonly biome: number;
  /** 本关敌人池（swarmer 永远在） */
  readonly enemies: readonly LevelEnemyEntry[];
  /** 3 个 Boss（5 / 10 / 15 分钟），对应 BOSSES 下标 */
  readonly bosses: readonly [number, number, number];
  /** 主推武器 / 被动（章节主推权重，不限制选择） */
  readonly weapons: readonly WeaponId[];
  readonly passives: readonly PassiveId[];
  /** 推荐流派（只做展示） */
  readonly pref: BuildPref;
  readonly color: string;
}

export interface DifficultyDef {
  readonly tier: DifficultyTier;
  readonly name: string;
  readonly color: string;
  /** 并入 MutationModifiers 的倍率（与玩家选的异变叠加） */
  readonly mods: Readonly<Record<string, number>>;
  /** 行为开关 */
  readonly rangedMixAdd: number;
  /** 噩梦：精英突袭带预警冲锋 */
  readonly eliteCharge: boolean;
  /** 信用点倍率 */
  readonly creditMul: number;
}

export const DIFFICULTIES: readonly DifficultyDef[] = [
  { tier: 0, name: '普通', color: '#9aa0a8', mods: {}, rangedMixAdd: 0, eliteCharge: false, creditMul: 1 },
  { tier: 1, name: '困难', color: '#ffb454', mods: { enemyHpMul: 1.25, enemyDamageMul: 1.2, bossHpMul: 1.2 }, rangedMixAdd: 0.25, eliteCharge: false, creditMul: 1.5 },
  { tier: 2, name: '噩梦', color: '#ff5f7a', mods: { enemyHpMul: 1.6, enemyDamageMul: 1.45, enemySpawnMul: 1.2, bossHpMul: 1.5, eliteChanceMul: 1.6 }, rangedMixAdd: 0.35, eliteCharge: true, creditMul: 2.2 },
];

export const LEVELS: readonly LevelDef[] = [
  {
    id: 'ashen', name: '余烬荒原', sub: '虫群的起点', biome: 1, color: '#ffb454', pref: 'ranged',
    enemies: [
      { kind: 'wisp', from: 0, weight: 0.6 }, { kind: 'leaper', from: 1, weight: 0.5 }, { kind: 'splitter', from: 2, weight: 1 },
      { kind: 'brute', from: 3, weight: 1 }, { kind: 'slime', from: 4, weight: 0.8 }, { kind: 'charger', from: 6, weight: 0.8 },
      { kind: 'bomber', from: 8, weight: 0.6 },
    ],
    bosses: [0, 8, 2],
    weapons: ['flamethrower', 'grenade', 'nova'],
    passives: ['power', 'cooldown'],
  },
  {
    id: 'salt', name: '盐壳前哨', sub: '远程与织网', biome: 2, color: '#e8d9a8', pref: 'melee',
    enemies: [
      { kind: 'spitter', from: 0, weight: 1 }, { kind: 'weaver', from: 1, weight: 0.8 }, { kind: 'sentry', from: 3, weight: 0.7 },
      { kind: 'shieldbearer', from: 4, weight: 0.8 }, { kind: 'swarmer', from: 0, weight: 1 }, { kind: 'healer', from: 6, weight: 0.6 },
      { kind: 'phantom', from: 8, weight: 0.6 },
    ],
    bosses: [7, 3, 11],
    weapons: ['frost', 'thorns', 'wolf'],
    passives: ['armor', 'regen'],
  },
  {
    id: 'frost', name: '霜眠谷', sub: '缓慢与再生', biome: 4, color: '#5fb8e8', pref: 'element',
    enemies: [
      { kind: 'slime', from: 0, weight: 1 }, { kind: 'regen', from: 1, weight: 0.8 }, { kind: 'splitter', from: 2, weight: 1 },
      { kind: 'carrier', from: 4, weight: 0.7 }, { kind: 'mantis', from: 5, weight: 0.9 }, { kind: 'wisp', from: 6, weight: 0.6 },
      { kind: 'screamer', from: 7, weight: 0.6 },
    ],
    bosses: [5, 4, 9],
    weapons: ['frost', 'wolf', 'boomerang'],
    passives: ['regen', 'armor'],
  },
  {
    id: 'foundry', name: '焦糖泵站', sub: '精英与厚甲', biome: 5, color: '#ff7a3c', pref: 'engineer',
    enemies: [
      { kind: 'brute', from: 0, weight: 1 }, { kind: 'shieldbearer', from: 1, weight: 0.8 }, { kind: 'regen', from: 2, weight: 0.7 },
      { kind: 'sentry', from: 3, weight: 0.8 }, { kind: 'carrier', from: 5, weight: 0.7 }, { kind: 'healer', from: 6, weight: 0.6 },
      { kind: 'charger', from: 7, weight: 0.8 }, { kind: 'broodmother', from: 9, weight: 0.4 },
    ],
    bosses: [10, 12, 6],
    weapons: ['grenade', 'missile', 'thorns'],
    passives: ['power', 'armor'],
  },
  {
    id: 'crown', name: '缺齿环城', sub: '烬王的王座', biome: 9, color: '#ff5f7a', pref: 'summon',
    enemies: [
      { kind: 'phantom', from: 0, weight: 0.8 }, { kind: 'charger', from: 1, weight: 0.8 }, { kind: 'weaver', from: 2, weight: 0.7 },
      { kind: 'sentry', from: 3, weight: 0.8 }, { kind: 'healer', from: 4, weight: 0.6 }, { kind: 'carrier', from: 5, weight: 0.7 },
      { kind: 'broodmother', from: 6, weight: 0.5 }, { kind: 'screamer', from: 7, weight: 0.6 },
    ],
    bosses: [13, 14, 1],
    weapons: ['missile', 'orbit', 'boomerang'],
    passives: ['power', 'swiftboots'],
  },
];

export const LEVEL_BY_ID: ReadonlyMap<string, LevelDef> = new Map(LEVELS.map((l) => [l.id, l]));

/** 第 index 关（0 起）；越界取最后一关 */
export function levelAt(index: number): LevelDef {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, index))] as LevelDef;
}

export function difficultyOf(tier: DifficultyTier): DifficultyDef {
  return DIFFICULTIES[tier] ?? DIFFICULTIES[0] as DifficultyDef;
}

/** 某分钟（局内时间）已解锁的本关敌人种类及权重 */
export function levelEnemyPool(level: LevelDef, minutes: number): readonly { value: EnemyKind; weight: number }[] {
  const out: { value: EnemyKind; weight: number }[] = [{ value: 'swarmer', weight: 1 }];
  for (const e of level.enemies) if (minutes >= e.from && e.kind !== 'swarmer') out.push({ value: e.kind, weight: e.weight });
  return out;
}
