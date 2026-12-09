/**
 * 流派偏好（v1.0.8，Codex + 审阅者评审后的轻量版）。
 *
 * 设计：
 *  - 不做开局五选一的全屏（异变屏在手机上放不下），只在出发按钮上方放一行可横滑的标签，默认「自由」；
 *  - 武器带可多选的「打法标签」（元素炮台同时是「元素」和「工程」），偏好只对「新武器」候选加权，
 *    已持有武器的升级卡、进化、联动、补给不受影响（保证不会因为偏好而拿不到关键进化）；
 *  - 不替换角色初始武器（角色身份由自带武器 + 被动 + 技能构成，替换会和基地 F3/F4/F8/F9 打架）；
 *  - 本系 ×2、其它 ×1（不惩罚非本系），不承诺「三张里必有本系」。
 */

export type BuildTag = 'melee' | 'ranged' | 'summon' | 'element' | 'engineer';

export type BuildPref = BuildTag | 'free';

export interface BuildPrefDef {
  readonly id: BuildPref;
  readonly name: string;
  readonly short: string;
  /** 标签行下面的一句话说明 */
  readonly hint: string;
  readonly color: string;
}

export const BUILD_PREFS: readonly BuildPrefDef[] = [
  { id: 'free', name: '自由', short: '自由', hint: '不干预升级候选，按角色成长自然发展', color: '#9aa0a8' },
  { id: 'melee', name: '近战', short: '近战', hint: '贴身环绕刃 / 回旋镖 / 新星 / 荆棘，更多近身新武器', color: '#ff8a3d' },
  { id: 'ranged', name: '远程', short: '远程', hint: '直线弹 / 追踪弹 / 光束 / 齐射，更多远程新武器', color: '#ffd36a' },
  { id: 'summon', name: '召唤', short: '召唤', hint: '猎犬 / 鸦群 / 傀儡 / 狼群，更多召唤新武器', color: '#e25ae2' },
  { id: 'element', name: '元素', short: '元素', hint: '灼烧 / 冰缓 / 连锁，更多带元素效果的武器', color: '#5fb8e8' },
  { id: 'engineer', name: '工程', short: '工程', hint: '区域 / 抛掷 / 光环 / 炮台，更多阵地型武器', color: '#51cda3' },
];

export const BUILD_PREF_BY_ID: ReadonlyMap<string, BuildPrefDef> = new Map(BUILD_PREFS.map((b) => [b.id, b]));

/** 武器原型 → 打法标签（可多个） */
const ARCH_TAGS: Readonly<Record<string, readonly BuildTag[]>> = {
  orbit: ['melee'],
  boomerang: ['melee', 'ranged'],
  nova: ['melee', 'element'],
  aura: ['melee', 'engineer'],
  bolt: ['ranged'],
  missile: ['ranged'],
  beam: ['ranged', 'element'],
  burst: ['ranged'],
  chain: ['ranged', 'element'],
  lob: ['ranged', 'engineer'],
  zone: ['engineer', 'element'],
  summon: ['summon'],
  turret: ['engineer', 'summon'],
};

/**
 * 某把武器在给定偏好下的权重倍率：本系 ×2，其它 ×1。
 * 有元素修饰（灼烧/冰缓）的武器也算「元素」；召唤原型的武器同时算「召唤」。
 */
export function buildWeightMul(archetype: string, mods: readonly string[], pref: BuildPref): number {
  if (pref === 'free') return 1;
  const tags = new Set<BuildTag>(ARCH_TAGS[archetype] ?? []);
  if (mods.includes('burn') || mods.includes('chill')) tags.add('element');
  return tags.has(pref) ? 2 : 1;
}
