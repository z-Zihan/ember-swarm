/**
 * 异变目录（v0.9）：50 种开局异变，数据驱动。
 * 每个异变 = 名字 / 颜色 / 一组效果（effect key → 倍率或增量），所有效果在 Mutations.computeMutationModifiers
 * 里累乘/累加成 MutationModifiers，各模块只读乘区。信用点加成按异变的「难度档」给：温和 +15% / 普通 +25% / 激进 +40%。
 */
import { PALETTE, TOKENS } from '../render/color';

export type MutationTier = 'mild' | 'normal' | 'hard';

/** 效果键：与 MutationModifiers 一一对应（倍率类用 mul，增量类用 add） */
export type EffectKey =
  | 'enemySpeedMul'
  | 'enemyHpMul'
  | 'enemyDamageMul'
  | 'enemySpawnMul'
  | 'enemyKnockResistAdd'
  | 'enemyRegenAdd'
  | 'eliteChanceMul'
  | 'bossHpMul'
  | 'stormShrinkMul'
  | 'stormDamageMul'
  | 'playerDamageMul'
  | 'playerSpeedMul'
  | 'playerCooldownMul'
  | 'playerPickupMul'
  | 'playerHpMul'
  | 'playerCritAdd'
  | 'playerLifestealAdd'
  | 'playerArmorAdd'
  | 'playerRegenAdd'
  | 'xpGainMul'
  | 'creditMul'
  | 'chestChanceMul'
  | 'healMul'
  | 'reviveCount'
  | 'nightVisionLoss'
  | 'hordeIntervalMul'
  | 'rangedEnemyChanceAdd';

export interface MutationSpec {
  readonly id: string;
  readonly name: string;
  readonly desc: string;
  readonly color: string;
  readonly tier: MutationTier;
  readonly effects: Readonly<Partial<Record<EffectKey, number>>>;
}

const TIER_CREDIT: Readonly<Record<MutationTier, number>> = { mild: 0.15, normal: 0.25, hard: 0.4 };

/** 异变难度档对应的信用点加成 */
export function creditBonusOf(tier: MutationTier): number {
  return TIER_CREDIT[tier];
}

/** 按异变 id 返回该异变的真实信用点加成（如 0.15 / 0.25 / 0.40）；供界面卡面接线使用 */
export function mutationCreditBonus(id: string): number {
  const spec = MUTATION_CATALOG_BY_ID.get(id);
  return creditBonusOf(spec?.tier ?? 'normal');
}

const pct = (v: number): string => (v >= 1 ? `+${Math.round((v - 1) * 100)}%` : `-${Math.round((1 - v) * 100)}%`);
const add = (v: number): string => `+${Math.round(v * 100)}%`;

/** 每个效果键的中文名与写法 */
const FX: Readonly<Record<string, { label: string; fmt: (v: number) => string; bad: (v: number) => boolean }>> = {
  enemySpeedMul: { label: '敌人移速', fmt: pct, bad: (v) => v > 1 },
  enemyHpMul: { label: '敌人生命', fmt: pct, bad: (v) => v > 1 },
  enemyDamageMul: { label: '敌人伤害', fmt: pct, bad: (v) => v > 1 },
  enemySpawnMul: { label: '刷怪数量', fmt: pct, bad: (v) => v > 1 },
  enemyKnockResistAdd: { label: '敌人击退抗性', fmt: add, bad: (v) => v > 0 },
  enemyRegenAdd: { label: '敌人每秒回血', fmt: (v) => `+${Math.round(v * 100)}%`, bad: (v) => v > 0 },
  eliteChanceMul: { label: '精英出现率', fmt: pct, bad: (v) => v > 1 },
  bossHpMul: { label: '关主生命', fmt: pct, bad: (v) => v > 1 },
  stormShrinkMul: { label: '烬环收缩间隔', fmt: pct, bad: (v) => v < 1 },
  stormDamageMul: { label: '烬环伤害', fmt: pct, bad: (v) => v > 1 },
  playerDamageMul: { label: '武器伤害', fmt: pct, bad: (v) => v < 1 },
  playerSpeedMul: { label: '移速', fmt: pct, bad: (v) => v < 1 },
  playerCooldownMul: { label: '武器冷却', fmt: pct, bad: (v) => v > 1 },
  playerPickupMul: { label: '拾取范围', fmt: pct, bad: (v) => v < 1 },
  playerHpMul: { label: '最大生命', fmt: pct, bad: (v) => v < 1 },
  playerCritAdd: { label: '暴击率', fmt: add, bad: (v) => v < 0 },
  playerLifestealAdd: { label: '吸血', fmt: add, bad: (v) => v < 0 },
  playerArmorAdd: { label: '护甲（受伤减免）', fmt: add, bad: (v) => v < 0 },
  playerRegenAdd: { label: '每秒回血', fmt: (v) => `${Math.abs(v).toFixed(1).replace(/\.0$/, '')} 生命`, bad: (v) => v < 0 },
  xpGainMul: { label: '经验', fmt: pct, bad: (v) => v < 1 },
  // v1.8.0：囤积的独立乘数和异变档位加成分开标明。
  creditMul: { label: '经验折算', fmt: (v) => `×${v.toFixed(2)}`, bad: (v) => v < 1 },
  chestChanceMul: { label: '宝箱掉率', fmt: pct, bad: (v) => v < 1 },
  healMul: { label: '治疗效果', fmt: pct, bad: (v) => v < 1 },
  reviveCount: { label: '复活次数', fmt: (v) => `${v > 0 ? '+' : ''}${v} 次`, bad: (v) => v < 0 },
  nightVisionLoss: { label: '看得更近，四周变暗', fmt: () => '', bad: (v) => v > 0 },
  hordeIntervalMul: { label: '波次间隔', fmt: pct, bad: (v) => v < 1 },
  // v1.8.0：只提高已登场的远程种类在零散增援中的相对权重
  rangedEnemyChanceAdd: { label: '远程增援权重', fmt: add, bad: (v) => v > 0 },
};

/** 把一个异变的效果拆成「代价」（让这局更难的）与「换来」（对玩家有利的），供卡片直接显示 */
export function mutationTradeoff(id: string): { cost: string[]; gain: string[] } {
  const spec = MUTATION_CATALOG_BY_ID.get(id);
  const cost: string[] = [];
  const gain: string[] = [];
  if (spec) {
    for (const [key, raw] of Object.entries(spec.effects)) {
      const fx = FX[key];
      if (!fx || raw === undefined) continue;
      const v = Number(raw);
      // 中性值不显示：倍率类的中性是 1，增量类的中性是 0
      const neutral = /Mul$/.test(key) ? 1 : 0;
      if (!Number.isFinite(v) || v === neutral) continue;
      // v1.8.0：选择页从收益项取字，血月的上限不能只写在目录里，也不能套给嗜血
      const cap = id === 'bloodMoon' && key === 'playerLifestealAdd' ? ' 每秒限2点' : '';
      // v1.8.0：黑潮等没有数值的代价直接用短句，选卡时无需按编号另写一份。
      const value = fx.fmt(v);
      const text = value ? `${fx.label} ${value}${cap}`.replace('+-', '-') : fx.label;
      (fx.bad(v) ? cost : gain).push(text);
    }
  }
  return { cost, gain };
}

// 色板：按效果类别偏色
const C_ENEMY = '#c98a5a';
const C_SPEED = '#8fb8d8';
const C_TANK = '#b4bec6';
const C_STORM = '#ff7a45';
const C_PLAYER = '#e0d6c2';
const C_ECON = '#e6c15a';
const C_DARK = '#a876d8';
const C_BLOOD = '#d84848';
const C_GREEN = '#8fcf7a';

// v1.8.0：选择、暂停与结算共用异变名，旧档仍按原编号识别。
export const MUTATION_CATALOG: readonly MutationSpec[] = [
  // ───────── 敌方：速度/数量 ─────────
  { id: 'swiftHorde', name: '疾风虫群', desc: '敌人移速 +25%', color: C_SPEED, tier: 'normal', effects: { enemySpeedMul: 1.25 } },
  { id: 'sprinters', name: '狂奔者', desc: '敌人移速 +40%，但生命 -15%', color: C_SPEED, tier: 'normal', effects: { enemySpeedMul: 1.4, enemyHpMul: 0.85 } },
  { id: 'crawlers', name: '匍匐潮', desc: '敌人移速 -20%，数量 +35%', color: C_SPEED, tier: 'mild', effects: { enemySpeedMul: 0.8, enemySpawnMul: 1.35 } },
  { id: 'denseHorde', name: '密集虫潮', desc: '刷怪数量 +50%', color: C_ENEMY, tier: 'hard', effects: { enemySpawnMul: 1.5 } },
  { id: 'endlessTide', name: '无尽潮', desc: '波次间隔缩短 30%（更快进入下一波）', color: C_ENEMY, tier: 'hard', effects: { hordeIntervalMul: 0.7 } },
  { id: 'trickle', name: '涓流', desc: '刷怪数量 -25%，但敌人生命 +30%', color: C_TANK, tier: 'mild', effects: { enemySpawnMul: 0.75, enemyHpMul: 1.3 } },
  { id: 'swarmMind', name: '蜂群意志', desc: '敌人受击退 -50%', color: C_ENEMY, tier: 'normal', effects: { enemyKnockResistAdd: 0.5 } },
  { id: 'regenerating', name: '再生潮', desc: '敌人每秒回复 1% 生命', color: C_GREEN, tier: 'normal', effects: { enemyRegenAdd: 0.01 } },
  { id: 'frenzy', name: '狂乱', desc: '敌人移速 +15%、伤害 +20%', color: C_BLOOD, tier: 'hard', effects: { enemySpeedMul: 1.15, enemyDamageMul: 1.2 } },
  { id: 'rangedHorde', name: '远程潮', desc: '已登场的远程增援权重 +30%', color: C_ENEMY, tier: 'normal', effects: { rangedEnemyChanceAdd: 0.3 } },

  // ───────── 敌方：坦度/伤害 ─────────
  { id: 'armoredHorde', name: '厚甲虫群', desc: '敌人生命 +35%', color: C_TANK, tier: 'normal', effects: { enemyHpMul: 1.35 } },
  { id: 'ironHide', name: '铁壳', desc: '敌人生命 +60%，但移速 -15%', color: C_TANK, tier: 'hard', effects: { enemyHpMul: 1.6, enemySpeedMul: 0.85 } },
  { id: 'glassCannon', name: '玻璃炮', desc: '敌人生命 -30%，伤害 +50%', color: C_BLOOD, tier: 'normal', effects: { enemyHpMul: 0.7, enemyDamageMul: 1.5 } },
  { id: 'savage', name: '凶蛮', desc: '敌人伤害 +30%', color: C_BLOOD, tier: 'normal', effects: { enemyDamageMul: 1.3 } },
  { id: 'brutal', name: '残暴', desc: '敌人伤害 +50%', color: C_BLOOD, tier: 'hard', effects: { enemyDamageMul: 1.5 } },
  { id: 'titan', name: '泰坦', desc: '敌人生命 +100%', color: C_TANK, tier: 'hard', effects: { enemyHpMul: 2 } },

  // ───────── 精英 / Boss ─────────
  { id: 'eliteHunt', name: '精英猎场', desc: '词缀精英概率 ×2.5', color: TOKENS.alarm, tier: 'normal', effects: { eliteChanceMul: 2.5 } },
  { id: 'eliteParade', name: '精英巡游', desc: '词缀精英概率 ×4，但普通敌人生命 -20%', color: TOKENS.alarm, tier: 'hard', effects: { eliteChanceMul: 4, enemyHpMul: 0.8 } },
  { id: 'bossRush', name: '关主 狂潮', desc: '关主 生命 +50%', color: PALETTE.boss, tier: 'hard', effects: { bossHpMul: 1.5 } },
  { id: 'twinBoss', name: '双子王', desc: '关主 生命 +30%、敌人伤害 +20%', color: PALETTE.boss, tier: 'hard', effects: { bossHpMul: 1.3, enemyDamageMul: 1.2 } },

  // ───────── 烬环 ─────────
  { id: 'stormRampage', name: '烬环失控', desc: '烬环收缩间隔 -25%', color: C_STORM, tier: 'normal', effects: { stormShrinkMul: 0.75 } },
  { id: 'stormFury', name: '烬环暴怒', desc: '烬环收缩间隔 -40%', color: C_STORM, tier: 'hard', effects: { stormShrinkMul: 0.6 } },
  { id: 'burningEdge', name: '灼热边缘', desc: '烬环外伤害 +50%', color: C_STORM, tier: 'normal', effects: { stormDamageMul: 1.5 } },
  { id: 'calmStorm', name: '静烬', desc: '烬环收缩间隔 +30%，但敌人生命 +20%', color: C_STORM, tier: 'mild', effects: { stormShrinkMul: 1.3, enemyHpMul: 1.2 } },

  // ───────── 玩家：削弱 ─────────
  { id: 'dullRounds', name: '迟缓弹头', desc: '全部武器伤害 -15%', color: TOKENS.rust, tier: 'normal', effects: { playerDamageMul: 0.85 } },
  { id: 'rustyBlades', name: '锈刃', desc: '全部武器伤害 -25%', color: TOKENS.rust, tier: 'hard', effects: { playerDamageMul: 0.75 } },
  { id: 'greedPenalty', name: '贪婪惩罚', desc: '拾取范围 -35%', color: TOKENS.steel, tier: 'normal', effects: { playerPickupMul: 0.65 } },
  { id: 'shortArms', name: '短臂', desc: '拾取范围 -50%', color: TOKENS.steel, tier: 'hard', effects: { playerPickupMul: 0.5 } },
  { id: 'heavyBoots', name: '铁靴', desc: '移速 -20%', color: TOKENS.steel, tier: 'normal', effects: { playerSpeedMul: 0.8 } },
  { id: 'slowHands', name: '迟手', desc: '冷却 +25%', color: TOKENS.steel, tier: 'normal', effects: { playerCooldownMul: 1.25 } },
  { id: 'frailBody', name: '孱弱', desc: '最大生命 -30%', color: C_PLAYER, tier: 'hard', effects: { playerHpMul: 0.7 } },
  { id: 'noHealing', name: '禁疗', desc: '宝箱回血 -50%', color: C_PLAYER, tier: 'normal', effects: { healMul: 0.5 } },
  { id: 'scarceLoot', name: '匮乏', desc: '宝箱掉率 -40%', color: C_ECON, tier: 'normal', effects: { chestChanceMul: 0.6 } },
  // v1.8.0：黑潮提高镜头缩放倍率，边缘暗角同时加重。
  { id: 'darkNight', name: '黑潮', desc: '镜头拉近，能看见的战场变小，四周更暗。', color: C_DARK, tier: 'normal', effects: { nightVisionLoss: 1 } },

  // ───────── 玩家：增强（用来对冲，算"温和"档） ─────────
  { id: 'adrenaline', name: '肾上腺素', desc: '移速 +15%，但敌人移速 +10%', color: C_PLAYER, tier: 'mild', effects: { playerSpeedMul: 1.15, enemySpeedMul: 1.1 } },
  { id: 'quickdraw', name: '快枪手', desc: '冷却 -15%，但伤害 -10%', color: C_PLAYER, tier: 'mild', effects: { playerCooldownMul: 0.85, playerDamageMul: 0.9 } },
  { id: 'keenEye', name: '鹰眼', desc: '暴击率 +12%，但最大生命 -15%', color: C_PLAYER, tier: 'mild', effects: { playerCritAdd: 0.12, playerHpMul: 0.85 } },
  { id: 'vampiric', name: '嗜血', desc: '获得 3% 吸血，但最大生命 -15%', color: C_BLOOD, tier: 'normal', effects: { playerLifestealAdd: 0.03, playerHpMul: 0.85 } },
  { id: 'thickSkin', name: '厚皮', desc: '受伤 -15%（护甲），但移速 -10%', color: C_PLAYER, tier: 'mild', effects: { playerArmorAdd: 0.15, playerSpeedMul: 0.9 } },
  { id: 'fastLearner', name: '速学', desc: '经验 +30%，但敌人生命 +15%', color: C_ECON, tier: 'mild', effects: { xpGainMul: 1.3, enemyHpMul: 1.15 } },
  { id: 'regenerator', name: '再生者', desc: '每秒回复 0.6 生命，但敌人生命 +15%', color: C_GREEN, tier: 'mild', effects: { playerRegenAdd: 0.6, enemyHpMul: 1.15 } },
  { id: 'secondWind', name: '回光返照', desc: '额外 1 次复活，但敌人伤害 +25%', color: C_DARK, tier: 'hard', effects: { reviveCount: 1, enemyDamageMul: 1.25 } },
  { id: 'lucky', name: '幸运', desc: '宝箱掉率 +50%，但刷怪数量 +15%', color: C_ECON, tier: 'mild', effects: { chestChanceMul: 1.5, enemySpawnMul: 1.15 } },
  { id: 'hoarder', name: '囤积', desc: '信用点 +30%，但刷怪 +20%', color: C_ECON, tier: 'normal', effects: { creditMul: 1.3, enemySpawnMul: 1.2 } },

  // ───────── 组合型（高难度） ─────────
  { id: 'apocalypse', name: '末日', desc: '敌人生命 +40%、伤害 +30%、移速 +15%', color: C_DARK, tier: 'hard', effects: { enemyHpMul: 1.4, enemyDamageMul: 1.3, enemySpeedMul: 1.15 } },
  { id: 'ironRain', name: '铁雨', desc: '已登场的远程增援权重 +40%，敌人伤害 +25%', color: C_ENEMY, tier: 'hard', effects: { rangedEnemyChanceAdd: 0.4, enemyDamageMul: 1.25 } },
  // v1.8.0：只限制血月额外提供的回血
  { id: 'bloodMoon', name: '血月', desc: '吸血 +5%（每秒最多回 2 点），敌人再生 +2%', color: C_BLOOD, tier: 'hard', effects: { playerLifestealAdd: 0.05, enemyRegenAdd: 0.02 } },
  { id: 'famine', name: '饥荒', desc: '拾取 -40%、宝箱 -40%', color: C_ECON, tier: 'hard', effects: { playerPickupMul: 0.6, chestChanceMul: 0.6 } },
  { id: 'hunters', name: '猎手', desc: '精英概率 ×3、关主 生命 +30%', color: TOKENS.alarm, tier: 'hard', effects: { eliteChanceMul: 3, bossHpMul: 1.3 } },
  { id: 'glassFortress', name: '玻璃堡垒', desc: '伤害 +30%，最大生命 -30%', color: C_PLAYER, tier: 'hard', effects: { playerDamageMul: 1.3, playerHpMul: 0.7 } },
  { id: 'overcharge', name: '过载', desc: '冷却 -30%、伤害 -20%、生命 -15%', color: C_DARK, tier: 'normal', effects: { playerCooldownMul: 0.7, playerDamageMul: 0.8, playerHpMul: 0.85 } },
];

export const MUTATION_CATALOG_BY_ID: ReadonlyMap<string, MutationSpec> = new Map(MUTATION_CATALOG.map((m) => [m.id, m]));
