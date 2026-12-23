/**
 * 成就系统（v1.0.8）：26 个成就，达成给信用点。
 *
 * 设计约束（手机竖屏）：
 *  - 成就只在结算时检测（不逐帧扫），避免局内开销；
 *  - 少数「局内即时」成就（首次 Boss 击杀 / 首次进化）通过 world.onEvent 在达成瞬间触发 toast；
 *  - 存档字段 `achievements: Record<id, 解锁时间戳>`，旧档缺失视为空。
 */

import { CHARACTERS } from './Characters';

export type AchievementId =
  | 'firstRun' | 'firstEvac' | 'firstBoss' | 'firstEvolution'
  | 'kills100' | 'kills1000' | 'kills10000'
  | 'survive10' | 'survive15' | 'survive20'
  | 'bosses5' | 'bosses10'
  | 'runs10' | 'runs50' | 'runs100'
  | 'oneChar' | 'allChars'
  | 'maxWeapon' | 'sixWeapons'
  | 'baseHalf' | 'baseFull' | 'firstBase'
  | 'credits5000' | 'credits20000'
  | 'loneWolf' | 'noDamage';

export interface AchievementDef {
  readonly id: AchievementId;
  readonly name: string;
  readonly desc: string;
  /** 达成奖励（信用点） */
  readonly reward: number;
  /** 分组（成就页按组显示） */
  readonly group: 'combat' | 'survival' | 'boss' | 'arsenal' | 'base' | 'special';
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'firstRun', name: '迈出第一步', desc: '完成第一局', reward: 50, group: 'combat' },
  // v1.8.0：跨局累计与本局合约分开说，保留旧档标识和奖励。
  { id: 'kills100', name: '虫群清道夫', desc: '所有对局共击杀 100 只', reward: 80, group: 'combat' },
  { id: 'kills1000', name: '烬海屠夫', desc: '所有对局共击杀 1,000 只', reward: 200, group: 'combat' },
  { id: 'kills10000', name: '灭绝者', desc: '所有对局共击杀 10,000 只', reward: 600, group: 'combat' },
  { id: 'survive10', name: '烬土通线', desc: '通关第 1 幕（第 5 关）', reward: 100, group: 'survival' },
  { id: 'survive15', name: '霜渠通线', desc: '通关第 3 幕（第 15 关）', reward: 150, group: 'survival' },
  { id: 'survive20', name: '环线全亮', desc: '通关第 5 幕（第 25 关）', reward: 250, group: 'survival' },
  { id: 'firstEvac', name: '活着回来', desc: '第一次撤离成功', reward: 200, group: 'survival' },
  { id: 'firstBoss', name: '巨兽倒下', desc: '击败第一位关主', reward: 80, group: 'boss' },
  { id: 'bosses5', name: '猎兽人', desc: '累计击败 5 位关主', reward: 150, group: 'boss' },
  { id: 'bosses10', name: '巨兽克星', desc: '累计击败 10 位关主', reward: 300, group: 'boss' },
  { id: 'firstEvolution', name: '武器进化', desc: '第一次进化武器', reward: 100, group: 'arsenal' },
  { id: 'maxWeapon', name: '满级', desc: '把一把武器升到满级', reward: 120, group: 'arsenal' },
  { id: 'sixWeapons', name: '全副武装', desc: '武器栏装满 4 把', reward: 150, group: 'arsenal' },
  { id: 'firstBase', name: '第一次改装', desc: '在基地解锁任意一个改装节点', reward: 50, group: 'base' },
  { id: 'oneChar', name: '专属风格', desc: '用同一位主角完成 10 局', reward: 120, group: 'special' },
  { id: 'allChars', name: '全员集结', desc: '用过全部 20 位主角', reward: 500, group: 'special' },
  { id: 'runs10', name: '常客', desc: '完成 10 局', reward: 80, group: 'survival' },
  { id: 'runs50', name: '老练的守夜人', desc: '完成 50 局', reward: 200, group: 'survival' },
  { id: 'runs100', name: '百战', desc: '完成 100 局', reward: 500, group: 'survival' },
  { id: 'baseHalf', name: '筑巢', desc: '基地改装解锁 27 个节点等级', reward: 150, group: 'base' },
  { id: 'baseFull', name: '堡垒', desc: '基地改装全部满级', reward: 800, group: 'base' },
  { id: 'credits5000', name: '小有积蓄', desc: '累计获得 5,000 信用点', reward: 100, group: 'base' },
  { id: 'credits20000', name: '富甲一方', desc: '累计获得 20,000 信用点', reward: 400, group: 'base' },
  { id: 'loneWolf', name: '独狼', desc: '只用 1 把武器通关任意关', reward: 200, group: 'special' },
  { id: 'noDamage', name: '无伤', desc: '无伤通关任意关', reward: 300, group: 'special' },
];

export const ACHIEVEMENT_BY_ID: ReadonlyMap<string, AchievementDef> = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

export const ACHIEVEMENT_GROUP_NAMES: Readonly<Record<AchievementDef['group'], string>> = {
  combat: '战斗',
  survival: '生存',
  boss: '关主',
  arsenal: '军械',
  base: '基地',
  special: '特殊',
};

/** 结算时的统计快照（由 main 从 world + records 组装） */
export interface AchievementStats {
  readonly time: number;
  readonly kills: number;
  readonly evacuated: boolean;
  readonly bossesKilled: number;
  readonly weaponCount: number;
  readonly maxedWeapons: number;
  readonly evolvedThisRun: boolean;
  readonly damageTaken: number;
  readonly characterId: string;
  /** 跨局累计（来自 records） */
  readonly totalKills: number;
  readonly totalBosses: number;
  readonly totalCreditsEarned: number;
  readonly runs: number;
  readonly charRuns: Record<string, number>;
  readonly baseLevels: number;
  readonly baseMaxed: boolean;
  readonly evacs: number;
  /** 历史上解锁过的进化武器数 */
  readonly evolutions: number;
  /** 关卡进度（不改存档结构，直接读取 records.levelProgress） */
  readonly levelProgress?: Readonly<Record<string, number>>;
  /** 本局是否通关 */
  readonly clearedThisRun?: boolean;
}

/** 检查所有成就，返回本次新达成的 id 列表（未解锁且条件满足） */
export function checkAchievements(stats: AchievementStats, unlocked: ReadonlySet<string>): AchievementId[] {
  const has = (id: AchievementId): boolean => unlocked.has(id);
  const out: AchievementId[] = [];
  const ok = (id: AchievementId, cond: boolean): void => {
    if (cond && !has(id)) out.push(id);
  };
  ok('firstRun', stats.runs >= 1);
  ok('runs10', stats.runs >= 10);
  ok('runs50', stats.runs >= 50);
  ok('runs100', stats.runs >= 100);
  ok('kills100', stats.totalKills >= 100);
  ok('kills1000', stats.totalKills >= 1000);
  ok('kills10000', stats.totalKills >= 10000);
  // v1.8.0：仅旧生存统计可按时间核算；新结算始终传入关卡进度，空表也算。
  const lp = stats.levelProgress;
  ok('survive10', lp ? (lp.l05 ?? 0) >= 1 : stats.time >= 600);
  ok('survive15', lp ? (lp.l15 ?? 0) >= 1 : stats.time >= 900);
  ok('survive20', lp ? (lp.l25 ?? 0) >= 1 : stats.time >= 1200);
  ok('firstEvac', stats.evacuated || stats.evacs >= 1);
  ok('firstBoss', stats.totalBosses >= 1);
  ok('bosses5', stats.totalBosses >= 5);
  ok('bosses10', stats.totalBosses >= 10);
  ok('firstEvolution', stats.evolvedThisRun || stats.evolutions >= 1);
  ok('maxWeapon', stats.maxedWeapons >= 1);
  ok('sixWeapons', stats.weaponCount >= 4);
  // v1.8.0：角色表也保留每关难度奖励的领取情况，两项成就都只查角色目录。
  ok('oneChar', CHARACTERS.some((c) => (stats.charRuns[c.id] ?? 0) >= 10));
  ok('allChars', CHARACTERS.filter((c) => (stats.charRuns[c.id] ?? 0) >= 1).length >= CHARACTERS.length);
  ok('firstBase', stats.baseLevels >= 1);
  ok('baseHalf', stats.baseLevels >= 27);
  ok('baseFull', stats.baseMaxed);
  ok('credits5000', stats.totalCreditsEarned >= 5000);
  ok('credits20000', stats.totalCreditsEarned >= 20000);
  const cleared = Boolean(stats.clearedThisRun || stats.evacuated);
  ok('loneWolf', cleared && stats.weaponCount === 1);
  ok('noDamage', cleared && stats.damageTaken === 0);
  return out;
}

/**
 * 累计型成就的进度（供成就页「下一个」显示）：返回 {cur, max} 或 null（非累计型 / 已算不出）。
 * 只用存档里的量，不依赖单局数据。
 */
export function achievementProgressOf(id: string, records: { totalKills?: number; totalBosses?: number; totalCredits?: number; runs?: number; evacs?: number; charRuns?: Record<string, number>; base?: Record<string, number>; evolutions?: unknown[]; levelProgress?: Record<string, number> }): { cur: number; max: number } | null {
  const r = records;
  switch (id) {
    case 'kills100': return { cur: r.totalKills ?? 0, max: 100 };
    case 'kills1000': return { cur: r.totalKills ?? 0, max: 1000 };
    case 'kills10000': return { cur: r.totalKills ?? 0, max: 10000 };
    case 'runs10': return { cur: r.runs ?? 0, max: 10 };
    case 'runs50': return { cur: r.runs ?? 0, max: 50 };
    case 'runs100': return { cur: r.runs ?? 0, max: 100 };
    case 'bosses5': return { cur: r.totalBosses ?? 0, max: 5 };
    case 'bosses10': return { cur: r.totalBosses ?? 0, max: 10 };
    case 'credits5000': return { cur: r.totalCredits ?? 0, max: 5000 };
    case 'credits20000': return { cur: r.totalCredits ?? 0, max: 20000 };
    case 'baseHalf': return { cur: Object.values(r.base ?? {}).reduce((a, b) => a + b, 0), max: 27 };
    default: return null;
  }
}

export function achievementReward(ids: readonly AchievementId[]): number {
  let sum = 0;
  for (const id of ids) sum += ACHIEVEMENT_BY_ID.get(id)?.reward ?? 0;
  return sum;
}
