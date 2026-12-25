import { randRange } from '../game/math';
import type { Ally } from '../game/Ally';

export type EnemyKind =
  | 'swarmer'
  | 'brute'
  | 'elite'
  | 'boss'
  | 'mantis'
  | 'spitter'
  | 'bomber'
  | 'splitter'
  | 'healer'
  | 'shieldbearer'
  | 'phantom'
  | 'slime'
  | 'broodmother'
  | 'screamer'
  // v0.7 新敌种：裂角兽（长距冲锋）/ 孕巢虫（边走边孵余烬虫）/ 焰魄（死亡裂成三枚焰屑）
  | 'charger'
  | 'carrier'
  | 'wisp'
  // v0.7.1 新敌种：织网者（边走边布减速蛛网）/ 哨戒晶（爬到射程内锚定开火）/ 跃虫（高频短跳）/ 再生蛹（掉血后自愈）
  | 'weaver'
  | 'sentry'
  // v0.9 新 Boss：雷冠 / 冰骸 / 血侯 / 骸甲 / 焰蛹 / 烬神
  | 'thorncrown'
  | 'icegiant'
  | 'bloodlord'
  | 'bonefort'
  | 'emberbrood'
  | 'embergod'
  // v1.0 外环远征（Codex）：折脊兽 / 拾迹螟 / 百叶圣甲 / 环钥女爵 / 经纬寡妇 / 秤腹仲裁者 / 封瓷祭主 / 铰冠帝蠊
  | 'foldbeast'
  | 'tracemoth'
  | 'louverbeetle'
  | 'keyduchess'
  | 'weaverwidow'
  | 'scalearbiter'
  | 'sealpriest'
  | 'jawemperor'
  | 'leaper'
  | 'regen';
/** 以静态甲壳层表现共通材质的敌种，不改变各自的预警色。 */
export const CINDER_SHELL_KINDS: ReadonlySet<EnemyKind> = new Set([
  'elite', 'sentry', 'healer', 'shieldbearer', 'screamer', 'broodmother', 'emberbrood',
]);

export type EnemyShape = 'triangle' | 'hexagon' | 'diamond' | 'star' | 'blade' | 'pod';

/** 冲刺参数：不同敌人可以有不同的蓄力/冲刺节奏 */
export interface DashProfile {
  // v1.8.0：突袭附带的一次性冲锋，不依赖循环间隔
  readonly once?: boolean;
  /** 蓄力时长 */
  readonly windup: number;
  /** 冲刺时长 */
  readonly duration: number;
  /** 冲刺速度倍率 */
  readonly speedMul: number;
  /** 只有距离玩家足够近时才会发动冲刺 */
  readonly triggerRange: number;
}

/** 远程型：保持距离并周期性发射敌方子弹 */
export interface RangedProfile {
  /** 与玩家保持的距离区间 [近, 远] */
  readonly keepMin: number;
  readonly keepMax: number;
  /** 射击间隔（秒） */
  readonly fireInterval: number;
  /** 只在该距离内开火 */
  readonly fireRange: number;
  readonly shotDamage: number;
  readonly shotSpeed: number;
  readonly shotLife: number;
}

/** 自爆型：靠近玩家后点燃引信，倒计时结束自爆 */
export interface BombProfile {
  /** 进入该半径触发引信 */
  readonly fuseRange: number;
  /** 引信时长（红色闪烁警告） */
  readonly fuseTime: number;
  readonly blastRadius: number;
  readonly blastDamage: number;
}

/** 分裂型：死亡时裂成若干只派生小体（派生体不带 split，不会二次分裂） */
export interface SplitProfile {
  readonly count: number;
  readonly child: EnemyDef;
}

/** 治疗型：与玩家保持距离（不开火），周期性给半径内友军回血 */
export interface HealProfile {
  readonly keepMin: number;
  readonly keepMax: number;
  /** 治疗间隔（秒） */
  readonly interval: number;
  readonly radius: number;
  /** 单次回复量 = 目标最大生命 × ratio */
  readonly ratio: number;
  /** 单次最多治疗的友军数量 */
  readonly maxTargets: number;
}

/** 护盾型：朝向前方 arc（半角）以内来的伤害乘 mul */
export interface ShieldProfile {
  readonly halfArc: number;
  readonly mul: number;
}

/** 虚化型：每 period 秒中有 duration 秒虚化（免伤、不可选中、不造成接触伤害） */
export interface PhaseProfile {
  readonly period: number;
  readonly duration: number;
}

/** 水洼型：死亡时在原地留下减速水洼 */
export interface PuddleProfile {
  readonly radius: number;
  readonly duration: number;
  /** 玩家在水洼内的移速倍率 */
  readonly slowMul: number;
  /** true = 蛛网外观（织网者），缺省为冰蛞蝓的冰水洼 */
  readonly web?: boolean;
}

/** 锚定：哨戒晶爬到该距离内就停下不再移动（击退照常生效），原地开火 */
export interface AnchorProfile {
  readonly range: number;
}

/** 拖痕：每隔 interval 秒在脚下留一个水洼（织网者的蛛网） */
export interface TrailProfile {
  readonly interval: number;
  readonly puddle: PuddleProfile;
}

/** 自愈：受伤后 delay 秒内不回，之后每秒回复最大生命的 ratio */
export interface RegenProfile {
  readonly ratio: number;
  readonly delay: number;
}

/**
 * 尖叫型：靠近到 triggerRange 内停下蓄力尖叫，蓄满后在身边召唤一圈余烬虫。
 * 蓄力期间可被打断（单次重伤 / 击退 / 霜牙减速），打断后硬直易伤，再冷却后重试。
 */
export interface ScreamProfile {
  /** 与玩家保持的距离区间 [近, 远]：远端即蓄力触发距离 */
  readonly keepMin: number;
  readonly triggerRange: number;
  /** 蓄力通道时长（秒） */
  readonly channel: number;
  /** 蓄力预警波纹的最大半径 */
  readonly ringRadius: number;
  /** 尖叫完成时召唤的余烬虫数量区间（受 maxEnemies 约束） */
  readonly summonMin: number;
  readonly summonMax: number;
  /** 打断阈值：单次伤害（结算后）≥ 该值 */
  readonly interruptDamage: number;
  /** 打断阈值：单次有效击退速度（已乘击退抗性）≥ 该值 */
  readonly interruptKnockback: number;
  /** 打断后的硬直时长与硬直期间的受伤倍率 */
  readonly stagger: number;
  readonly staggerDamageMul: number;
  /** 尖叫完成 / 硬直结束后，到下次可蓄力的冷却（秒） */
  readonly cooldown: number;
}

/** 母巢型 Boss：孵卵 / 弹幕环两个技能轮替 */
export interface BroodProfile {
  /** 两次技能之间的间隔（秒） */
  readonly interval: number;
  /** 技能前摇（预警）时长 */
  readonly tell: number;
  readonly hatchMin: number;
  readonly hatchMax: number;
  /** 卵的孵化时长 */
  readonly eggTime: number;
  readonly ringMin: number;
  readonly ringMax: number;
  readonly ringSpeed: number;
  readonly ringDamage: number;
  readonly ringLife: number;
}

/** 敌人模板（静态数值），实例化时再乘以波次倍率 */
export interface EnemyDef {
  readonly kind: EnemyKind;
  readonly name: string;
  readonly hp: number;
  readonly speed: number;
  readonly radius: number;
  /** 接触伤害 */
  readonly damage: number;
  /** 掉落经验总量 */
  readonly xp: number;
  readonly color: string;
  readonly shape: EnemyShape;
  /** 击退抗性 0~1，1 表示完全免疫 */
  readonly knockbackResist: number;
  /** 击杀后是否掉落回血宝箱 */
  readonly dropsChest: boolean;
  /** 冲刺间隔（秒），0 表示不会冲刺 */
  readonly dashInterval: number;
  /** 召唤小怪间隔（秒），0 表示不召唤 */
  readonly summonInterval: number;
  /** 击杀时的屏幕震动强度 */
  readonly killShake: number;
  /** 自定义冲刺参数，缺省用 DEFAULT_DASH */
  readonly dash?: DashProfile;
  readonly ranged?: RangedProfile;
  readonly bomb?: BombProfile;
  readonly split?: SplitProfile;
  readonly heal?: HealProfile;
  readonly shield?: ShieldProfile;
  readonly phase?: PhaseProfile;
  readonly puddle?: PuddleProfile;
  readonly brood?: BroodProfile;
  readonly scream?: ScreamProfile;
  readonly anchor?: AnchorProfile;
  readonly trail?: TrailProfile;
  readonly regen?: RegenProfile;
  /** 零散刷怪的解锁时间（秒，v0.6 起新敌种在此登记；旧敌种仍走 Spawner 的波次公式） */
  readonly unlockTime?: number;
  /** Boss 级：血条走 HUD、不参与精英词缀 */
  readonly isBoss?: boolean;
}

/** 默认冲刺参数（精英 / Boss） */
export const DEFAULT_DASH: DashProfile = {
  windup: 0.55,
  duration: 0.45,
  speedMul: 3.4,
  triggerRange: 480,
};

/** 分裂者死亡后裂出的小分裂体：同 kind 派生，小、快、低血低伤，不再分裂 */
export const SPLITTER_MINI: EnemyDef = {
  kind: 'splitter',
  name: '分裂体',
  hp: 10,
  speed: 135,
  radius: 8,
  damage: 5,
  xp: 1,
  color: '#f08f7a',
  shape: 'triangle',
  knockbackResist: 0,
  dropsChest: false,
  dashInterval: 0,
  summonInterval: 0,
  killShake: 0.03,
};

/** 焰魄死亡后裂出的小焰屑：同 kind 派生，极快极脆，不再分裂 */
export const WISP_MINI: EnemyDef = {
  kind: 'wisp',
  name: '焰屑',
  hp: 5,
  speed: 150,
  radius: 6,
  damage: 4,
  xp: 1,
  color: '#ffb25a',
  shape: 'diamond',
  knockbackResist: 0,
  dropsChest: false,
  dashInterval: 0,
  summonInterval: 0,
  killShake: 0.02,
};

export const ENEMY_DEFS: Readonly<Record<EnemyKind, EnemyDef>> = {
  swarmer: {
    kind: 'swarmer',
    name: '余烬虫',
    hp: 7,
    speed: 100,
    radius: 9,
    damage: 5,
    xp: 1,
    color: '#d2622a',
    shape: 'triangle',
    knockbackResist: 0,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.035,
  },
  brute: {
    kind: 'brute',
    name: '熔壳兽',
    hp: 46,
    speed: 52,
    radius: 18,
    damage: 14,
    xp: 4,
    color: '#8d9aa3',
    shape: 'hexagon',
    knockbackResist: 0.65,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.1,
  },
  elite: {
    kind: 'elite',
    name: '炽焰精英',
    hp: 240,
    speed: 80,
    radius: 17,
    damage: 18,
    xp: 15,
    color: '#ffb347',
    shape: 'diamond',
    knockbackResist: 0.5,
    dropsChest: true,
    dashInterval: 4.5,
    summonInterval: 0,
    killShake: 0.3,
  },
  boss: {
    kind: 'boss',
    name: '烬王',
    hp: 2300,
    speed: 62,
    radius: 44,
    damage: 20,
    xp: 120,
    color: '#ff5a40',
    shape: 'star',
    knockbackResist: 0.95,
    dropsChest: true,
    dashInterval: 6,
    summonInterval: 7,
    killShake: 1,
    isBoss: true,
  },
  mantis: {
    kind: 'mantis',
    name: '迅螳',
    hp: 22,
    speed: 150,
    radius: 11,
    damage: 9,
    xp: 2,
    color: '#b9cdd4',
    shape: 'blade',
    knockbackResist: 0.1,
    dropsChest: false,
    dashInterval: 2.2,
    summonInterval: 0,
    killShake: 0.06,
    // 短蓄力、短距离的高频小冲刺
    dash: { windup: 0.3, duration: 0.22, speedMul: 3, triggerRange: 260 },
  },
  spitter: {
    kind: 'spitter',
    name: '荆棘炮',
    hp: 30,
    speed: 95,
    radius: 12,
    damage: 6,
    xp: 3,
    color: '#9cc46a',
    shape: 'star',
    knockbackResist: 0.2,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.06,
    ranged: {
      keepMin: 260,
      keepMax: 340,
      fireInterval: 2.6,
      fireRange: 420,
      shotDamage: 7,
      shotSpeed: 230,
      shotLife: 3,
    },
  },
  bomber: {
    kind: 'bomber',
    name: '自爆蛹',
    hp: 26,
    speed: 70,
    radius: 13,
    damage: 6,
    xp: 2,
    color: '#ff5a40',
    shape: 'pod',
    knockbackResist: 0.3,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.08,
    bomb: { fuseRange: 55, fuseTime: 0.6, blastRadius: 70, blastDamage: 22 },
  },
  splitter: {
    kind: 'splitter',
    name: '分裂者',
    hp: 34,
    speed: 85,
    radius: 14,
    damage: 9,
    xp: 3,
    color: '#e2796b',
    shape: 'pod',
    knockbackResist: 0.25,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.08,
    split: { count: 2, child: SPLITTER_MINI },
  },
  healer: {
    kind: 'healer',
    name: '妨愈虫',
    hp: 40,
    speed: 70,
    radius: 13,
    damage: 5,
    xp: 4,
    color: '#6fe0a0',
    shape: 'pod',
    knockbackResist: 0.2,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.07,
    // 治疗量保守：每 3.2s 给至多 5 只友军回 8% 最大生命
    heal: { keepMin: 220, keepMax: 300, interval: 3.2, radius: 170, ratio: 0.08, maxTargets: 5 },
  },
  shieldbearer: {
    kind: 'shieldbearer',
    name: '护盾兵',
    hp: 90,
    speed: 46,
    radius: 17,
    damage: 13,
    xp: 5,
    color: '#7fa6c9',
    shape: 'hexagon',
    knockbackResist: 0.7,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.12,
    // 正面 180°（半角 90°）减伤 85%
    shield: { halfArc: Math.PI / 2, mul: 0.15 },
  },
  phantom: {
    kind: 'phantom',
    name: '幻影',
    hp: 28,
    speed: 100,
    radius: 12,
    damage: 10,
    xp: 3,
    color: '#a58cff',
    shape: 'diamond',
    knockbackResist: 0.15,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.06,
    phase: { period: 3, duration: 1.2 },
  },
  slime: {
    kind: 'slime',
    name: '冰蛞蝓',
    hp: 36,
    speed: 50,
    radius: 14,
    damage: 5,
    xp: 3,
    color: '#7fd8f0',
    shape: 'pod',
    knockbackResist: 0.35,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.07,
    puddle: { radius: 70, duration: 4, slowMul: 0.65 },
  },
  broodmother: {
    kind: 'broodmother',
    name: '烬之母',
    hp: 1800,
    speed: 46,
    radius: 50,
    damage: 18,
    xp: 260,
    color: '#d8475e',
    shape: 'star',
    knockbackResist: 0.97,
    dropsChest: true,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 1,
    isBoss: true,
    brood: {
      interval: 4.2,
      tell: 0.8,
      hatchMin: 4,
      hatchMax: 6,
      eggTime: 0.6,
      ringMin: 12,
      ringMax: 18,
      ringSpeed: 170,
      ringDamage: 12,
      ringLife: 4.5,
    },
  },
  thorncrown: {
    kind: 'thorncrown',
    name: '雷冠',
    hp: 2000,
    speed: 72,
    radius: 40,
    damage: 18,
    xp: 200,
    color: '#c9b6ff',
    shape: 'star',
    knockbackResist: 0.95,
    dropsChest: true,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 1,
    isBoss: true,
  },
  icegiant: {
    kind: 'icegiant',
    name: '冰骸',
    hp: 1950,
    speed: 50,
    radius: 52,
    damage: 20,
    xp: 260,
    color: '#8fd3ff',
    shape: 'hexagon',
    knockbackResist: 0.97,
    dropsChest: true,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 1,
    isBoss: true,
  },
  bloodlord: {
    kind: 'bloodlord',
    name: '血侯',
    hp: 2300,
    speed: 66,
    radius: 42,
    damage: 22,
    xp: 320,
    color: '#ff5a6e',
    shape: 'diamond',
    knockbackResist: 0.95,
    dropsChest: true,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 1,
    isBoss: true,
  },
  bonefort: {
    kind: 'bonefort',
    name: '骸甲',
    hp: 1750,
    speed: 44,
    radius: 56,
    damage: 20,
    xp: 380,
    color: '#b7c2cc',
    shape: 'hexagon',
    knockbackResist: 0.98,
    dropsChest: true,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 1,
    isBoss: true,
  },
  emberbrood: {
    kind: 'emberbrood',
    name: '焰蛹',
    hp: 1650,
    speed: 52,
    radius: 48,
    damage: 14,
    xp: 440,
    color: '#ff8a3d',
    shape: 'star',
    knockbackResist: 0.95,
    dropsChest: true,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 1,
    isBoss: true,
  },
  embergod: {
    kind: 'embergod',
    name: '烬神',
    hp: 3500,
    speed: 58,
    radius: 60,
    damage: 24,
    xp: 600,
    color: '#ffd166',
    shape: 'star',
    knockbackResist: 0.99,
    dropsChest: true,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 1.2,
    isBoss: true,
  },
  foldbeast: { kind: 'foldbeast', name: '折脊兽', hp: 1500, speed: 44, radius: 50, damage: 20, xp: 220, color: '#7a6a55', shape: 'hexagon', knockbackResist: 0.97, dropsChest: true, dashInterval: 0, summonInterval: 0, killShake: 1, isBoss: true },
  tracemoth: { kind: 'tracemoth', name: '拾迹螟', hp: 2300, speed: 70, radius: 42, damage: 20, xp: 220, color: '#c9b8a8', shape: 'diamond', knockbackResist: 0.95, dropsChest: true, dashInterval: 0, summonInterval: 0, killShake: 1, isBoss: true },
  louverbeetle: { kind: 'louverbeetle', name: '百叶圣甲', hp: 2400, speed: 0, radius: 48, damage: 22, xp: 240, color: '#e8d9a8', shape: 'hexagon', knockbackResist: 0.98, dropsChest: true, dashInterval: 0, summonInterval: 0, killShake: 1, isBoss: true, anchor: { range: 99999 } },
  keyduchess: { kind: 'keyduchess', name: '环钥女爵', hp: 2600, speed: 0, radius: 44, damage: 22, xp: 240, color: '#d86a7a', shape: 'diamond', knockbackResist: 0.98, dropsChest: true, dashInterval: 0, summonInterval: 0, killShake: 1, isBoss: true, anchor: { range: 99999 } },
  weaverwidow: { kind: 'weaverwidow', name: '经纬寡妇', hp: 2800, speed: 52, radius: 46, damage: 22, xp: 260, color: '#b04050', shape: 'blade', knockbackResist: 0.97, dropsChest: true, dashInterval: 0, summonInterval: 0, killShake: 1, isBoss: true },
  scalearbiter: { kind: 'scalearbiter', name: '秤腹仲裁者', hp: 3100, speed: 48, radius: 52, damage: 24, xp: 280, color: '#c9a060', shape: 'pod', knockbackResist: 0.98, dropsChest: true, dashInterval: 0, summonInterval: 0, killShake: 1, isBoss: true },
  sealpriest: { kind: 'sealpriest', name: '封瓷祭主', hp: 3000, speed: 0, radius: 48, damage: 24, xp: 300, color: '#f0ece0', shape: 'hexagon', knockbackResist: 0.99, dropsChest: true, dashInterval: 0, summonInterval: 0, killShake: 1, isBoss: true, anchor: { range: 99999 } },
  jawemperor: { kind: 'jawemperor', name: '铰冠帝蠊', hp: 3700, speed: 58, radius: 50, damage: 26, xp: 320, color: '#3a2e2a', shape: 'blade', knockbackResist: 0.98, dropsChest: true, dashInterval: 0, summonInterval: 0, killShake: 1.1, isBoss: true },
  screamer: {
    kind: 'screamer',
    name: '尖叫者',
    hp: 30,
    speed: 95,
    radius: 13,
    damage: 6,
    // 与其他敌种一致：生命/移速在生成时乘波次倍率，经验按原值掉落（再乘血月潮等事件倍率）
    xp: 4,
    color: '#e0566a',
    shape: 'blade',
    knockbackResist: 0.2,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.07,
    // 第 4 分钟起进入零散刷怪（权重见 Spawner.waveParams，与荆棘炮同档）
    unlockTime: 240,
    scream: {
      // 260px 内停下蓄力；贴得太近（<180px）先后撤
      keepMin: 180,
      triggerRange: 260,
      channel: 1.5,
      ringRadius: 220,
      summonMin: 6,
      summonMax: 8,
      interruptDamage: 15,
      // 环绕刃 / 新星 / 榴弹 / 烬狼能击退打断，余烬飞弹（90×0.8=72）不够
      interruptKnockback: 90,
      stagger: 2,
      staggerDamageMul: 1.5,
      cooldown: 6,
    },
  },
  // ── v0.7 新敌种 ──
  charger: {
    kind: 'charger',
    name: '裂角兽',
    hp: 48,
    speed: 58,
    radius: 17,
    damage: 16,
    xp: 4,
    color: '#f0a63a',
    shape: 'hexagon',
    knockbackResist: 0.5,
    dropsChest: false,
    // 长蓄力 + 长距离直线冲锋：预警明显，躲开很有成就感，撞到很痛
    dashInterval: 4.5,
    summonInterval: 0,
    killShake: 0.12,
    dash: { windup: 0.75, duration: 0.55, speedMul: 4.6, triggerRange: 380 },
  },
  carrier: {
    kind: 'carrier',
    name: '孕巢虫',
    hp: 70,
    speed: 42,
    radius: 18,
    damage: 8,
    xp: 5,
    color: '#9be07a',
    shape: 'pod',
    knockbackResist: 0.45,
    dropsChest: false,
    dashInterval: 0,
    // 边爬边孵：每 5.5s 在身边放一圈余烬虫，优先击杀目标
    summonInterval: 5.5,
    killShake: 0.1,
  },
  wisp: {
    kind: 'wisp',
    name: '焰魄',
    hp: 16,
    speed: 128,
    radius: 9,
    damage: 7,
    xp: 2,
    color: '#ffd27a',
    shape: 'diamond',
    knockbackResist: 0.05,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.05,
    // 飘得快、一碰就碎，碎成三枚更快的焰屑：清群时的"爆米花"
    split: { count: 3, child: WISP_MINI },
  },
  // ── v0.7.1 新敌种 ──
  leaper: {
    kind: 'leaper',
    name: '跃虫',
    hp: 20,
    speed: 112,
    radius: 11,
    damage: 9,
    xp: 2,
    color: '#ff6f91',
    shape: 'blade',
    knockbackResist: 0.1,
    dropsChest: false,
    // 高频短跳：蓄力很短、跳得很快，像蝗虫一样一波波扑过来
    dashInterval: 2,
    summonInterval: 0,
    killShake: 0.05,
    dash: { windup: 0.32, duration: 0.26, speedMul: 5.2, triggerRange: 320 },
  },
  weaver: {
    kind: 'weaver',
    name: '织网者',
    hp: 30,
    speed: 88,
    radius: 13,
    damage: 7,
    xp: 3,
    color: '#c9a7ff',
    shape: 'star',
    knockbackResist: 0.15,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.06,
    // 边走边铺蛛网：玩家踩到减速，逼你绕路走位
    trail: { interval: 1.6, puddle: { radius: 46, duration: 3.5, slowMul: 0.7, web: true } },
  },
  sentry: {
    kind: 'sentry',
    name: '哨戒晶',
    hp: 60,
    speed: 46,
    radius: 15,
    damage: 6,
    xp: 4,
    color: '#7fb4ff',
    shape: 'hexagon',
    knockbackResist: 0.85,
    dropsChest: false,
    dashInterval: 0,
    summonInterval: 0,
    killShake: 0.1,
    // 爬进射程后锚定，远程点射：优先拆掉的远程威胁
    anchor: { range: 380 },
    ranged: {
      keepMin: 0,
      keepMax: 0,
      fireInterval: 2.8,
      fireRange: 560,
      shotDamage: 8,
      shotSpeed: 280,
      shotLife: 2.5,
    },
  },
  regen: {
    kind: 'regen',
    name: '再生蛹',
    hp: 44,
    speed: 60,
    radius: 14,
    damage: 8,
    xp: 3,
    color: '#e07bff',
    shape: 'pod',
    knockbackResist: 0.3,
    dropsChest: false,
    dashInterval: 0,
       summonInterval: 0,
    killShake: 0.07,
    // 受伤 1.5s 后每秒回 8% 最大生命：拖字诀打不死，要集火
    regen: { ratio: 0.08, delay: 1.5 },
  },
};

// ───────────────────────── 精英词缀 ─────────────────────────

export type EliteAffix = 'swift' | 'volatile' | 'vampiric' | 'armored';

export interface AffixDef {
  readonly id: EliteAffix;
  readonly name: string;
  readonly color: string;
  /** 视觉变体：体型倍率与碰撞半径倍率一致 */
  readonly variant: VisualVariant;
}

/** 精英化倍率：血量 / 经验 / 碰撞半径 */
export const ELITE_HP_MUL = 3.2;
export const ELITE_XP_MUL = 4;
export const ELITE_RADIUS_MUL = 1.35;
/** 迅捷：移速倍率 */
export const SWIFT_SPEED_MUL = 1.5;
/** 坚甲：受伤倍率 */
export const ARMORED_DAMAGE_MUL = 0.6;
/** 吸血：命中玩家时回复最大生命的比例 */
export const VAMPIRIC_HEAL_RATIO = 0.3;
/** 爆炸：死亡后预警时长 / 半径 / 伤害 = 接触伤害 × 倍率 */
export const VOLATILE_DELAY = 0.8;
export const VOLATILE_RADIUS = 90;
export const VOLATILE_DAMAGE_MUL = 2;

function affix(id: EliteAffix, name: string, color: string): AffixDef {
  return { id, name, color, variant: { id: `affix.${id}`, auraColor: color, scale: ELITE_RADIUS_MUL, horns: true } };
}

export const AFFIX_DEFS: Readonly<Record<EliteAffix, AffixDef>> = {
  swift: affix('swift', '迅捷', '#5fe3e8'),
  volatile: affix('volatile', '爆炸', '#ff6a3d'),
  vampiric: affix('vampiric', '吸血', '#d0407a'),
  armored: affix('armored', '坚甲', '#b4bec6'),
};

export const AFFIX_IDS: readonly EliteAffix[] = ['swift', 'volatile', 'vampiric', 'armored'];

/**
 * 视觉变体（精英词缀的视觉钩子）：只影响绘制，不影响任何数值。
 * elite 种类自动挂上 ELITE_VARIANT；精英词缀怪挂各自词缀的变体（见 AFFIX_DEFS）。
 */
export interface VisualVariant {
  /** 缓存键的一部分：同 kind + 同 id 共享一张静态层贴图 */
  readonly id: string;
  /** 光环颜色（drawGlow 外圈 + 光环描边） */
  readonly auraColor: string;
  /** 视觉体型倍率（碰撞半径不变） */
  readonly scale: number;
  /** 是否在头顶加角刺 */
  readonly horns: boolean;
}

/** 精英默认变体：琥珀光环 + 1.3x 体型 + 角刺 */
export const ELITE_VARIANT: VisualVariant = {
  id: 'elite',
  auraColor: '#ffc977',
  scale: 1.3,
  horns: true,
};

/** 烬之母弹幕环的子弹颜色（模拟与绘制共用） */
export const BROOD_SHOT_COLOR = '#ff7a8c';
/** 妨愈虫治疗光束/粒子颜色 */
export const HEAL_BEAM_COLOR = '#7dffb0';

/** 尖叫者被打断时的飘字/白闪颜色 */
export const SCREAM_COLOR = '#ff3b4a';

/** 尖叫阶段：待机（含冷却）→ 蓄力通道 → 完成召唤回到待机；蓄力被打断则进入硬直 */
export type ScreamPhase = 'idle' | 'channel' | 'stagger';

/** 冲刺阶段：待机 → 蓄力（减速+预警）→ 冲刺 */
export type DashPhase = 'idle' | 'windup' | 'dash';

/** 引信燃烧期间的移速倍率 */
const FUSE_SPEED_MUL = 0.25;
/** 远程型在保持区间内的横移速度倍率 */
const STRAFE_SPEED_MUL = 0.45;

export class Enemy {
  x: number;
  y: number;
  /** 击退速度（独立于自主移动，逐渐衰减） */
  vx = 0;
  vy = 0;
  hp: number;
  readonly maxHp: number;
  readonly speed: number;
  readonly damage: number;
  readonly radius: number;
  /** 掉落经验（精英词缀会放大） */
  readonly xp: number;
  /** 精英词缀（undefined 为普通怪） */
  readonly affix: AffixDef | undefined;

  /** 受击闪白计时 */
  /** v1.2.0：持续伤害（区域/光环）的小数累计器，见 damageEnemy 的 fractional */
  fracDmg = 0;
  flash = 0;
  /** 护盾格挡闪光计时（纯绘制） */
  blockFlash = 0;
  /** 存活时长，用于出生淡入与动画 */
  age = 0;
  /** 朝向角，用于绘制 */
  angle = 0;
  dead = false;
  /** v1.7.7 分火：最近 FOCUS_HOLD 秒内有多少我方单位 / 弹体把它选为目标（见 World.decayFocus） */
  focus = 0;
  /** focus 最后一次增加的时刻（world.time，秒） */
  focusAt = -10;

  dashPhase: DashPhase = 'idle';
  // v1.8.0：接触在移动之后判定，要区分刚蓄好力和冲完最后一步
  dashedThisStep = false;
  dashTimer: number;
  dashDirX = 0;
  dashDirY = 0;
  summonTimer: number;
  dashProfile: DashProfile;
  /** 织网者的布网计时（World 侧结算，见 def.trail） */
  trailTimer = 0;
  /** 自愈被压制的剩余时间：受伤时置为 regen.delay，归零后开始回血 */
  regenHold = 0;

  /** 远程型射击计时 */
  fireTimer: number;
  /** 远程型横移方向（1 / -1），让它绕着玩家游走 */
  strafeDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;

  /** 可选视觉变体（精英光环/角刺等），纯渲染用 */
  visualVariant: VisualVariant | undefined;

  /** 自爆引信：-1 表示未点燃，>=0 为剩余时间 */
  fuse = -1;

  /** 治疗型：距下次治疗的剩余时间 */
  healTimer: number;
  /** 虚化型：周期时钟（随机初相，避免同屏幻影同步闪烁） */
  phaseClock: number;
  /** v1.6.4 仇恨：正在追的我方召唤物（炮台 / 宠物）；null = 追玩家。Boss 不吃嘲讽 */
  ally: Ally | null = null;
  /** 距下一次寻找召唤物的剩余时间（0.25s 缓存，错开随机初相） */
  allyScan = Math.random() * 0.3;
  /** 这一帧正在贴着召唤物打（记 world.time，接触结算据此不打玩家） */
  allyTouch = -1;

  /** 母巢：距下次技能的剩余时间、下一个技能（true=孵卵） */
  skillTimer: number;
  nextHatch = true;

  /** 尖叫者：当前阶段与阶段计时（idle 时为距可蓄力的冷却，channel / stagger 时为剩余时长） */
  screamPhase: ScreamPhase = 'idle';
  screamTimer: number;

  /** 灼烧：当前总 DPS（多次命中叠加，有上限）、剩余时长、跳伤计时、未结算的小数伤害 */
  burnDps = 0;
  burnTime = 0;
  burnTick = 0;
  burnCarry = 0;

  /**
   * 减速：霜牙（chill）与荆棘领域（snare）各占一个槽位，各自只刷新不叠加；
   * 两者同时生效时取更强的一个，不叠乘。mul 为移速倍率，time 为剩余时长。
   */
  chillMul = 1;
  chillTime = 0;
  /** v1.2 道具：冰缓强度倍率（World 每帧写入，>1 = 减速更深） */
  chillAmp = 1;
  /** 本帧冰缓刚结束（World 读取后清零；冷凝鞋钉 P05 用） */
  chillEnded = false;
  /** 灰烬病历 P11：满血首个异常已翻倍过 */
  statusFirstDone = false;
  /** 蜂蜡保险 P03：本场首次受伤已封顶 */
  waxDone = false;
  /** 僵直（封瓷解印后 1.5s） */
  stun = 0;
  /** 标记粉：剩余秒数与加成（首次命中 +50% 后清零） */
  marked = 0;
  markBonus = 0.5;
  /** 击退抗性的实例级增量（异变「蜂群意志」）；结算时与 def.knockbackResist 相加后封顶 0.95 */
  knockResistAdd = 0;
  /** Boss 阶段移速倍率（BossSystem 写入；默认 1） */
  bossSpeedMul = 1;
  /** 有效击退抗性 */
  get knockResist(): number {
    return Math.min(0.95, this.def.knockbackResist + this.knockResistAdd);
  }
  snareMul = 1;
  snareTime = 0;

  constructor(
    readonly def: EnemyDef,
    x: number,
    y: number,
    hpMul = 1,
    speedMul = 1,
    affix?: EliteAffix,
  ) {
    this.x = x;
    this.y = y;
    const a = affix ? AFFIX_DEFS[affix] : undefined;
    this.affix = a;
    this.maxHp = Math.round(def.hp * hpMul * (a ? ELITE_HP_MUL : 1));
    this.hp = this.maxHp;
    this.speed = def.speed * speedMul * randRange(0.92, 1.08) * (affix === 'swift' ? SWIFT_SPEED_MUL : 1);
    this.damage = def.damage;
    this.radius = def.radius * (a ? ELITE_RADIUS_MUL : 1);
    this.xp = def.xp * (a ? ELITE_XP_MUL : 1);
    this.healTimer = def.heal ? def.heal.interval * randRange(0.6, 1) : 0;
    this.phaseClock = def.phase ? randRange(0, def.phase.period) : 0;
    this.skillTimer = def.brood ? def.brood.interval : 0;
    // 首次蓄力前留 1~2s 走位时间，避免一出屏就开叫
    this.screamTimer = def.scream ? randRange(1, 2) : 0;
    this.dashTimer = def.dashInterval * randRange(0.6, 1);
    this.summonTimer = def.summonInterval;
    this.dashProfile = def.dash ?? DEFAULT_DASH;
    this.fireTimer = def.ranged ? def.ranged.fireInterval * randRange(0.5, 1) : 0;
    this.trailTimer = def.trail ? def.trail.interval * randRange(0.5, 1) : 0;
    this.visualVariant = a ? a.variant : def.kind === 'elite' ? ELITE_VARIANT : undefined;
  }

  /** 虚化中：免疫伤害、不可被选中、不造成接触伤害 */
  get phased(): boolean {
    const phase = this.def.phase;
    return phase !== undefined && this.phaseClock % phase.period >= phase.period - phase.duration;
  }

  /** 虚化进度 0~1（0 = 实体，1 = 完全虚化），带 0.15s 过渡，纯绘制用 */
  get phaseFade(): number {
    const phase = this.def.phase;
    if (!phase) return 0;
    const t = this.phaseClock % phase.period;
    const start = phase.period - phase.duration;
    if (t < start) return Math.max(0, 1 - t / 0.15);
    return Math.min(1, (t - start) / 0.15);
  }

  /** 母巢技能前摇中（绘制预警） */
  get casting(): boolean {
    const brood = this.def.brood;
    return brood !== undefined && this.skillTimer < brood.tell;
  }

  /** 尖叫蓄力进度 0~1（非蓄力中为 0），绘制预警波纹与张嘴幅度用 */
  get screamCharge(): number {
    const scream = this.def.scream;
    if (!scream || this.screamPhase !== 'channel') return 0;
    return 1 - Math.max(0, this.screamTimer) / scream.channel;
  }

  /** 尖叫者硬直中（受伤 ×staggerDamageMul） */
  get staggered(): boolean {
    return this.screamPhase === 'stagger';
  }

  get burning(): boolean {
    return this.burnTime > 0;
  }

  /** 被霜牙冻结减速中（绘制淡蓝色调） */
  get chilled(): boolean {
    return this.chillTime > 0;
  }

  /** 当前生效的减速倍率（多来源取最小值） */
  get slowMul(): number {
    // Boss 对冰缓/蛛网有 50% 抗性（霜巫不能把 Boss 冻成木桩）
    const b = this.def.isBoss ? 0.5 : 0;
    const c = this.chillTime > 0 ? Math.max(0.05, 1 - (1 - this.chillMul) * (1 - b) * this.chillAmp) : 1;
    const sn = this.snareTime > 0 ? 1 - (1 - this.snareMul) * (1 - b) : 1;
    return Math.min(c, sn);
  }

  get fusing(): boolean {
    return this.fuse >= 0;
  }

  /** 清除灼烧状态（死亡或灼烧结束时调用） */
  clearBurn(): void {
    this.burnDps = 0;
    this.burnTime = 0;
    this.burnTick = 0;
    this.burnCarry = 0;
  }

  update(dt: number, targetX: number, targetY: number, knockDecay = Math.exp(-9 * dt), stopAtTarget = false): void {
    this.age += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.blockFlash = Math.max(0, this.blockFlash - dt);
    const wasChill = this.chillTime > 0;
    this.chillTime = Math.max(0, this.chillTime - dt);
    if (wasChill && this.chillTime === 0) this.chillEnded = true;
    // v1.8.0：裂角兽也按移动前的状态记冲锋，蓄力末帧不算，冲刺末帧仍算。
    if (this.isBoss || this.def.kind === 'charger') this.dashedThisStep = this.dashPhase === 'dash' && this.stun <= 0;
    if (this.stun > 0) { this.stun = Math.max(0, this.stun - dt); return; }
    if (this.marked > 0) this.marked = Math.max(0, this.marked - dt);
    this.snareTime = Math.max(0, this.snareTime - dt);
    // 自愈：受伤后 regenHold 秒内不回血，之后按比例缓慢回复
    if (this.def.regen) {
      this.regenHold = Math.max(0, this.regenHold - dt);
      if (this.regenHold <= 0 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * this.def.regen.ratio * dt);
    }

    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const dist = Math.hypot(dx, dy) || 1;
    let dirX = dx / dist;
    let dirY = dy / dist;
    let speed = this.speed;

    if (this.def.phase) this.phaseClock += dt;

    const ranged = this.def.ranged;
    // 治疗型复用远程型的保持距离走位，但不开火
    const keep = ranged ?? this.def.heal;
    if (keep) {
      // 远程型：太远就靠近，太近就后撤，区间内绕着玩家横移
      if (dist < keep.keepMin) {
        dirX = -dirX;
        dirY = -dirY;
      } else if (dist <= keep.keepMax) {
        const tx = -dirY * this.strafeDir;
        const ty = dirX * this.strafeDir;
        dirX = tx;
        dirY = ty;
        speed *= STRAFE_SPEED_MUL;
      }
    }

    const bomb = this.def.bomb;
    if (bomb) {
      if (this.fuse < 0 && dist < bomb.fuseRange) this.fuse = bomb.fuseTime;
      if (this.fuse >= 0) {
        // 引信燃烧：几乎停下，倒计时结束由 World 结算爆炸
        speed *= FUSE_SPEED_MUL;
        this.fuse = Math.max(0, this.fuse - dt);
      }
    }

    const scream = this.def.scream;
    if (scream) {
      if (this.screamPhase !== 'idle') {
        // 蓄力与硬直期间原地不动（击退照常生效）
        speed = 0;
      } else if (dist < scream.keepMin) {
        dirX = -dirX;
        dirY = -dirY;
      } else if (dist <= scream.triggerRange) {
        // 冷却中在射程内缓慢横移，冷却结束由 World 开始蓄力
        const tx = -dirY * this.strafeDir;
        const ty = dirX * this.strafeDir;
        dirX = tx;
        dirY = ty;
        speed *= STRAFE_SPEED_MUL;
      }
    }

    // 锚定型（哨戒晶）：进入锚定距离后不再自主移动，原地开火（击退照常）
    if (this.def.anchor && dist < this.def.anchor.range) speed = 0;

    // v1.8.0：追到匿踪前的位置就停下，不截断已经锁定的冲锋和击退
    const chasing = stopAtTarget && !keep && !scream && this.dashPhase === 'idle';
    const dash = this.dashProfile;
    if (dash.once || this.def.dashInterval > 0 || this.dashPhase !== 'idle') {
      // v1.8.0：突袭锁定目标方向，不能被远程后撤、横移或哨戒晶锚定抵消
      if (dash.once && this.dashPhase !== 'idle') {
        dirX = dx / dist;
        dirY = dy / dist;
        speed = this.speed;
      }
      switch (this.dashPhase) {
        case 'idle':
          this.dashTimer -= dt;
          if (this.dashTimer <= 0 && dist < dash.triggerRange) {
            this.dashPhase = 'windup';
            this.dashTimer = dash.windup;
          }
          break;
        case 'windup':
          // 蓄力期间持续锁定方向，给玩家留出反应时间
          this.dashDirX = dirX;
          this.dashDirY = dirY;
          speed *= 0.15;
          this.dashTimer -= dt;
          if (this.dashTimer <= 0) {
            this.dashPhase = 'dash';
            this.dashTimer = dash.duration;
          }
          break;
        case 'dash':
          dirX = this.dashDirX;
          dirY = this.dashDirY;
          speed *= dash.speedMul;
          this.dashTimer -= dt;
          if (this.dashTimer <= 0) {
            this.dashPhase = 'idle';
            this.dashTimer = dash.once ? Infinity : (this.def.dashInterval || 999) * randRange(0.8, 1.2);
          }
          break;
      }
    }

    // 减速只作用于自主移动，不影响击退；Boss 阶段移速在此乘入
    speed *= this.slowMul * this.bossSpeedMul;
    if (chasing && speed * dt > dist) speed = dist / dt;
    this.x += (dirX * speed + this.vx) * dt;
    this.y += (dirY * speed + this.vy) * dt;
    this.vx *= knockDecay;
    this.vy *= knockDecay;
    // 远程型始终面朝玩家（而非移动方向）
    // 尖叫者进入射程 / 蓄力 / 硬直时同样面朝玩家
    const faceTarget = keep !== undefined || (scream !== undefined && (this.screamPhase !== 'idle' || dist <= scream.triggerRange));
    this.angle = faceTarget ? Math.atan2(dy, dx) : Math.atan2(dirY, dirX);
  }

  get isBoss(): boolean {
    return this.def.isBoss === true;
  }

  /** 由死亡派生的小分裂体 / 小焰屑（不会二次分裂） */
  get isMini(): boolean {
    return this.def === SPLITTER_MINI || this.def === WISP_MINI;
  }
}
