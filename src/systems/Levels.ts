/**
 * 关卡与难度（v1.1.0，子涵：「不同的关卡有不同的敌人和 Boss，每一关都有难度系统」）。
 *
 * 结构：
 *  - 25 关 = 5 幕 × 5 关，每关 3 分钟：关主 Boss 在 bossTimes 到场（普通关 1:45；幕终关 1:00 副将 + 2:00 关主），
 *    关主倒地部署撤离信标，坚守 10 秒即通关；通关解锁下一关；
 *  - 每关固定地图、规则修正（mods：冲锋加速 / 远程混编 / 厚甲 / 精英频发 / 刷怪加速 …）、敌人池（含登场秒数）、
 *    Boss、主推流派（只影响升级池主推，不限制选择）；关卡序号自带成长（敌人血量每关 +6%、伤害 +5%）；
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
export type LevelId = string;

export interface LevelEnemyEntry {
  readonly kind: EnemyKind;
  /** 从第几秒开始出现（关卡 3 分钟） */
  readonly from: number;
  /** 池内相对权重 */
  readonly weight: number;
}

export interface LevelDef {
  readonly id: LevelId;
  readonly name: string;
  readonly sub: string;
  /** 所属幕（0~4，每幕 5 关） */
  readonly act: number;
  /** 背景贴图序号（public/biomes/b<N>.webp） */
  readonly biome: number;
  /** 本关敌人池（swarmer 永远在） */
  readonly enemies: readonly LevelEnemyEntry[];
  /** 本关 Boss（对应 BOSSES 下标），最后一个倒地即通关 */
  readonly bosses: readonly number[];
  /** 与 bosses 一一对应的到场秒数 */
  readonly bossTimes: readonly number[];
  /** 关卡规则一句话（关卡屏展示） */
  readonly rule: string;
  /** 关卡规则修正（并入 MutationModifiers，与难度档、异变叠加） */
  readonly mods: Readonly<Record<string, number>>;
  /** 远程混编加成（难度档之外） */
  readonly rangedMixAdd: number;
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

/** 幕名（每幕 5 关） */
export const ACT_NAMES = ['烬土', '盐与铁', '霜与瓷', '炉火', '环城'] as const;

export const LEVELS: readonly LevelDef[] = [
  // ── 第 1 幕 · 烬土 ──
  { id: 'l01', act: 0, name: '哨站外围', sub: '虫群的起点', biome: 1, color: '#ffb454', pref: 'free',
    rule: '焰魄会追人，别直线跑', enemies: [{ kind: 'wisp', from: 30, weight: 0.5 }], bosses: [6], bossTimes: [105], mods: {}, rangedMixAdd: 0,
    weapons: ['flamethrower', 'nova'], passives: ['power'] },
  { id: 'l02', act: 0, name: '焰魄小径', sub: '焰魄成群飘来', biome: 1, color: '#ffb454', pref: 'ranged',
    rule: '焰魄密度翻倍 + 远程混编 20%', enemies: [{ kind: 'wisp', from: 0, weight: 1.2 }, { kind: 'leaper', from: 40, weight: 0.5 }], bosses: [2], bossTimes: [105], mods: { enemySpawnMul: 1.1 }, rangedMixAdd: 0.2,
    weapons: ['arc', 'missile'], passives: ['power', 'cooldown'] },
  { id: 'l03', act: 0, name: '裂角坡', sub: '裂角兽蓄力冲锋', biome: 1, color: '#ff9a5c', pref: 'melee',
    rule: '全部敌人移速 +8%', enemies: [{ kind: 'leaper', from: 20, weight: 0.6 }, { kind: 'charger', from: 45, weight: 0.9 }], bosses: [1], bossTimes: [105], mods: { enemySpeedMul: 1.08 }, rangedMixAdd: 0,
    weapons: ['nova', 'thorns'], passives: ['armor', 'power'] },
  { id: 'l04', act: 0, name: '自爆谷', sub: '自爆蛹贴脸引爆', biome: 1, color: '#ffcf6a', pref: 'element',
    rule: '刷怪 +10%', enemies: [{ kind: 'bomber', from: 20, weight: 1 }, { kind: 'splitter', from: 45, weight: 0.8 }], bosses: [5], bossTimes: [105], mods: { enemySpawnMul: 1.1 }, rangedMixAdd: 0,
    weapons: ['frost', 'grenade'], passives: ['power'] },
  { id: 'l05', act: 0, name: '烬王巢穴', sub: '幕终 · 烬王', biome: 1, color: '#ff7a3c', pref: 'engineer',
    rule: '1:00 雷冠、2:00 烬王；熔壳兽厚甲', enemies: [{ kind: 'brute', from: 20, weight: 0.7 }, { kind: 'charger', from: 50, weight: 0.8 }, { kind: 'wisp', from: 0, weight: 0.5 }], bosses: [2, 0], bossTimes: [60, 120], mods: { enemyHpMul: 1.1 }, rangedMixAdd: 0.1,
    weapons: ['grenade', 'orbit'], passives: ['power', 'armor'] },
  // ── 第 2 幕 · 盐与铁 ──
  { id: 'l06', act: 1, name: '盐壳前哨', sub: '荆棘炮远程压制', biome: 2, color: '#e8d9a8', pref: 'melee',
    rule: '远程混编 +30%，先拔哨戒晶', enemies: [{ kind: 'spitter', from: 0, weight: 1 }, { kind: 'sentry', from: 40, weight: 0.6 }], bosses: [3], bossTimes: [105], mods: {}, rangedMixAdd: 0.3,
    weapons: ['wolf', 'thorns'], passives: ['armor', 'regen'] },
  { id: 'l07', act: 1, name: '织网盐田', sub: '织网者放慢你', biome: 2, color: '#d8e0c8', pref: 'summon',
    rule: '玩家移速 -5%，幻影绕后', enemies: [{ kind: 'weaver', from: 0, weight: 0.9 }, { kind: 'spitter', from: 30, weight: 0.6 }, { kind: 'phantom', from: 60, weight: 0.6 }], bosses: [8], bossTimes: [105], mods: { playerSpeedMul: 0.95 }, rangedMixAdd: 0.1,
    weapons: ['wolf', 'thorns'], passives: ['cooldown', 'power'] },
  { id: 'l08', act: 1, name: '护盾隘口', sub: '护盾兵挡路', biome: 2, color: '#c8b890', pref: 'engineer',
    rule: '敌人血量 +12%，后面有妨愈虫', enemies: [{ kind: 'shieldbearer', from: 0, weight: 1 }, { kind: 'spitter', from: 20, weight: 0.5 }, { kind: 'healer', from: 45, weight: 0.6 }], bosses: [4], bossTimes: [105], mods: { enemyHpMul: 1.12 }, rangedMixAdd: 0.1,
    weapons: ['grenade', 'orbit'], passives: ['armor', 'power'] },
  { id: 'l09', act: 1, name: '倾轨车场', sub: '高速突袭', biome: 3, color: '#b8c4cc', pref: 'ranged',
    rule: '刷怪 +15%', enemies: [{ kind: 'charger', from: 0, weight: 0.9 }, { kind: 'mantis', from: 30, weight: 0.9 }, { kind: 'carrier', from: 60, weight: 0.6 }], bosses: [9], bossTimes: [105], mods: { enemySpawnMul: 1.15 }, rangedMixAdd: 0,
    weapons: ['missile', 'arc'], passives: ['cooldown', 'power'] },
  { id: 'l10', act: 1, name: '装甲调车场', sub: '幕终 · 百叶圣甲', biome: 3, color: '#9aa8b0', pref: 'element',
    rule: '1:00 骸甲、2:00 百叶圣甲；敌人血量 +15%', enemies: [{ kind: 'brute', from: 0, weight: 0.8 }, { kind: 'shieldbearer', from: 30, weight: 0.7 }, { kind: 'sentry', from: 45, weight: 0.5 }], bosses: [5, 10], bossTimes: [60, 120], mods: { enemyHpMul: 1.15 }, rangedMixAdd: 0.1,
    weapons: ['frost', 'grenade'], passives: ['power', 'armor'] },
  // ── 第 3 幕 · 霜与瓷 ──
  { id: 'l11', act: 2, name: '褪色瓷渠', sub: '冰蛞蝓冻慢你', biome: 4, color: '#a8d8e8', pref: 'element',
    rule: '玩家移速 -5%，再生蛹会复活', enemies: [{ kind: 'slime', from: 0, weight: 1 }, { kind: 'regen', from: 30, weight: 0.8 }, { kind: 'wisp', from: 0, weight: 0.4 }], bosses: [11], bossTimes: [105], mods: { playerSpeedMul: 0.95 }, rangedMixAdd: 0,
    weapons: ['frost', 'arc'], passives: ['power', 'regen'] },
  { id: 'l12', act: 2, name: '再生温室', sub: '再生与治愈', biome: 8, color: '#8fd0a8', pref: 'summon',
    rule: '敌人血量 +20%', enemies: [{ kind: 'regen', from: 0, weight: 0.9 }, { kind: 'carrier', from: 30, weight: 0.7 }, { kind: 'healer', from: 60, weight: 0.6 }], bosses: [12], bossTimes: [105], mods: { enemyHpMul: 1.2 }, rangedMixAdd: 0,
    weapons: ['wolf', 'orbit'], passives: ['cooldown', 'power'] },
  { id: 'l13', act: 2, name: '冰渠回廊', sub: '幻影穿墙', biome: 4, color: '#78c0e0', pref: 'melee',
    rule: '全部敌人移速 +8%', enemies: [{ kind: 'slime', from: 0, weight: 0.6 }, { kind: 'phantom', from: 20, weight: 0.9 }, { kind: 'screamer', from: 50, weight: 0.7 }], bosses: [14], bossTimes: [105], mods: { enemySpeedMul: 1.08 }, rangedMixAdd: 0,
    weapons: ['thorns', 'nova'], passives: ['armor', 'power'] },
  { id: 'l14', act: 2, name: '蜡足温室', sub: '虫海战术', biome: 8, color: '#c0e8d0', pref: 'engineer',
    rule: '刷怪 +20%', enemies: [{ kind: 'carrier', from: 0, weight: 0.8 }, { kind: 'splitter', from: 30, weight: 0.8 }, { kind: 'mantis', from: 60, weight: 0.8 }], bosses: [3], bossTimes: [105], mods: { enemySpawnMul: 1.2 }, rangedMixAdd: 0,
    weapons: ['grenade', 'nova'], passives: ['cooldown', 'armor'] },
  { id: 'l15', act: 2, name: '祭主的瓷宫', sub: '幕终 · 烬神', biome: 4, color: '#e0e8f0', pref: 'ranged',
    rule: '1:00 封瓷祭主、2:00 烬神；信用点 +20%', enemies: [{ kind: 'slime', from: 0, weight: 0.6 }, { kind: 'shieldbearer', from: 30, weight: 0.6 }, { kind: 'screamer', from: 50, weight: 0.5 }], bosses: [14, 7], bossTimes: [60, 120], mods: { creditMul: 1.2 }, rangedMixAdd: 0.1,
    weapons: ['missile', 'frost'], passives: ['power', 'cooldown'] },
  // ── 第 4 幕 · 炉火 ──
  { id: 'l16', act: 3, name: '焦糖泵站', sub: '自爆蛹开路', biome: 5, color: '#ff8a3c', pref: 'engineer',
    rule: '远程混编 +15%', enemies: [{ kind: 'bomber', from: 0, weight: 0.9 }, { kind: 'brute', from: 30, weight: 0.8 }, { kind: 'charger', from: 60, weight: 0.7 }], bosses: [13], bossTimes: [105], mods: {}, rangedMixAdd: 0.15,
    weapons: ['grenade', 'flamethrower'], passives: ['armor', 'power'] },
  { id: 'l17', act: 3, name: '熔渣管道', sub: '一路爆点', biome: 5, color: '#ff6a2c', pref: 'melee',
    rule: '敌人伤害 +12%', enemies: [{ kind: 'charger', from: 0, weight: 0.9 }, { kind: 'bomber', from: 20, weight: 0.8 }, { kind: 'screamer', from: 50, weight: 0.5 }], bosses: [8], bossTimes: [105], mods: { enemyDamageMul: 1.12 }, rangedMixAdd: 0,
    weapons: ['nova', 'thorns'], passives: ['armor', 'regen'] },
  { id: 'l18', act: 3, name: '倒钟市场', sub: '阴影里的伏击', biome: 6, color: '#c0a070', pref: 'ranged',
    rule: '精英出现率 ×1.6', enemies: [{ kind: 'phantom', from: 0, weight: 0.9 }, { kind: 'weaver', from: 20, weight: 0.7 }, { kind: 'sentry', from: 45, weight: 0.6 }], bosses: [2], bossTimes: [105], mods: { eliteChanceMul: 1.6 }, rangedMixAdd: 0.1,
    weapons: ['missile', 'arc'], passives: ['cooldown', 'power'] },
  { id: 'l19', act: 3, name: '血月集市', sub: '虫群不散', biome: 6, color: '#b06060', pref: 'summon',
    rule: '刷怪 +20%', enemies: [{ kind: 'screamer', from: 0, weight: 0.7 }, { kind: 'healer', from: 20, weight: 0.6 }, { kind: 'wisp', from: 0, weight: 0.8 }, { kind: 'brute', from: 50, weight: 0.5 }], bosses: [4], bossTimes: [105], mods: { enemySpawnMul: 1.2 }, rangedMixAdd: 0,
    weapons: ['wolf', 'thorns'], passives: ['power', 'regen'] },
  { id: 'l20', act: 3, name: '仲裁者的炉心', sub: '幕终 · 秤腹仲裁者', biome: 5, color: '#ff5f3c', pref: 'element',
    rule: '1:00 百叶圣甲、2:00 秤腹仲裁者；敌人血量 +25%', enemies: [{ kind: 'brute', from: 0, weight: 0.8 }, { kind: 'shieldbearer', from: 30, weight: 0.7 }, { kind: 'bomber', from: 45, weight: 0.6 }, { kind: 'healer', from: 60, weight: 0.5 }], bosses: [10, 13], bossTimes: [60, 120], mods: { enemyHpMul: 1.25 }, rangedMixAdd: 0.1,
    weapons: ['frost', 'grenade'], passives: ['power', 'armor'] },
  // ── 第 5 幕 · 环城 ──
  { id: 'l21', act: 4, name: '外环税关', sub: '层层设防', biome: 7, color: '#8a9098', pref: 'engineer',
    rule: '远程混编 +35%', enemies: [{ kind: 'sentry', from: 0, weight: 0.9 }, { kind: 'spitter', from: 20, weight: 0.8 }, { kind: 'shieldbearer', from: 40, weight: 0.7 }], bosses: [11], bossTimes: [105], mods: {}, rangedMixAdd: 0.35,
    weapons: ['grenade', 'orbit'], passives: ['armor', 'cooldown'] },
  { id: 'l22', act: 4, name: '税关吊桥', sub: '高速包抄', biome: 7, color: '#7a8088', pref: 'summon',
    rule: '全部敌人移速 +10%', enemies: [{ kind: 'weaver', from: 0, weight: 0.8 }, { kind: 'phantom', from: 20, weight: 0.9 }, { kind: 'charger', from: 40, weight: 0.8 }], bosses: [12], bossTimes: [105], mods: { enemySpeedMul: 1.1 }, rangedMixAdd: 0,
    weapons: ['wolf', 'nova'], passives: ['power', 'cooldown'] },
  { id: 'l23', act: 4, name: '缺齿环城·外环', sub: '全远程阵', biome: 9, color: '#ff5f7a', pref: 'ranged',
    rule: '敌人血量 +30%', enemies: [{ kind: 'spitter', from: 0, weight: 1 }, { kind: 'sentry', from: 20, weight: 0.8 }, { kind: 'shieldbearer', from: 40, weight: 0.6 }, { kind: 'healer', from: 60, weight: 0.5 }], bosses: [0], bossTimes: [105], mods: { enemyHpMul: 1.3 }, rangedMixAdd: 0.3,
    weapons: ['missile', 'arc'], passives: ['power', 'armor'] },
  { id: 'l24', act: 4, name: '环城内廷', sub: '暗处全是眼', biome: 9, color: '#e05a8a', pref: 'melee',
    rule: '刷怪 +25%', enemies: [{ kind: 'phantom', from: 0, weight: 0.9 }, { kind: 'screamer', from: 20, weight: 0.7 }, { kind: 'regen', from: 40, weight: 0.7 }, { kind: 'carrier', from: 60, weight: 0.6 }], bosses: [14], bossTimes: [105], mods: { enemySpawnMul: 1.25 }, rangedMixAdd: 0.1,
    weapons: ['thorns', 'nova'], passives: ['armor', 'power'] },
  { id: 'l25', act: 4, name: '铰冠帝蠊的王座', sub: '终关', biome: 9, color: '#ff3c5c', pref: 'free',
    rule: '1:00 秤腹仲裁者、2:00 铰冠帝蠊；信用点 +50%', enemies: [{ kind: 'brute', from: 0, weight: 0.6 }, { kind: 'charger', from: 20, weight: 0.7 }, { kind: 'spitter', from: 40, weight: 0.6 }, { kind: 'phantom', from: 60, weight: 0.6 }, { kind: 'screamer', from: 80, weight: 0.5 }], bosses: [13, 15], bossTimes: [60, 120], mods: { creditMul: 1.5 }, rangedMixAdd: 0.2,
    weapons: ['missile', 'grenade', 'wolf'], passives: ['power', 'armor'] },
];

/** 关卡序号成长：每往上一关，敌人血量 +6%、伤害 +5%（v1.2.0：3% → 5%，后期关卡的接触伤害要追得上回血）、Boss 血量 +4% */
export function levelScaling(index: number): Readonly<Record<string, number>> {
  // v1.2.0 Boss 血量成长放缓（Codex 评审 + 自动试玩：11~15 级构筑 Boss 出场后 95 秒只能打掉一半）：
  // 关卡序号带来的 Boss 血量倍率由 +4%/关 改为 +1.6%/关（基础 4800 不变；第 9 关 10784 → 约 9200）
  return { enemyHpMul: 1 + 0.06 * index, enemyDamageMul: 1 + 0.05 * index, bossHpMul: 1 + 0.4 * 0.04 * index };
}

/** 关卡模式撤离坚守时长（秒） */
export const LEVEL_EVAC_HOLD = 10;

/** 关卡模式波次事件：1:00 起每 60 秒一次 */
export const LEVEL_EVENT_START = 60;
export const LEVEL_EVENT_INTERVAL = 60;

export function levelEnemyPool(level: LevelDef, seconds: number): readonly { value: EnemyKind; weight: number }[] {
  const out: { value: EnemyKind; weight: number }[] = [{ value: 'swarmer', weight: 1 }];
  for (const e of level.enemies) if (seconds >= e.from && e.kind !== 'swarmer') out.push({ value: e.kind, weight: e.weight });
  return out;
}

export function levelAt(index: number): LevelDef {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, Math.floor(index)))] as LevelDef;
}

export function difficultyOf(tier: DifficultyTier): DifficultyDef {
  return (DIFFICULTIES[tier] ?? DIFFICULTIES[0]) as DifficultyDef;
}
