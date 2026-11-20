/**
 * 全局数值配置。
 * 与平衡性相关的"全局"常量集中在此；武器、敌人各自的数值表放在对应模块中，
 * 后续可整体迁移为 JSON 数据驱动。
 */
export const CONFIG = {
  /** 单个模拟子步的最大时长（秒），帧时间较长时拆成多个子步，保证碰撞稳定 */
  maxSubstep: 1 / 60,
  /** 单帧可处理的最大时长，防止切后台回来后时间"爆炸" */
  maxFrameTime: 0.1,

  player: {
    radius: 13,
    maxHp: 100,
    speed: 165,
    pickupRange: 70,
    /** 受击后的无敌时间 */
    invulnTime: 0.5,
  },

  gem: {
    /** 吸附加速度 */
    magnetAccel: 1500,
    /** 场上宝石上限，超出后合并到已有宝石，避免性能问题 */
    maxCount: 350,
  },

  chest: {
    /** 宝箱回复比例（按最大生命） */
    healRatio: 0.3,
    radius: 14,
    /** 大宝箱（第二 Boss 掉落）：回复比例与半径 */
    bigHealRatio: 0.6,
    bigRadius: 22,
  },

  waves: {
    /** 每波时长（秒） */
    duration: 60,
    /** Boss 时间表（秒）：依次为烬王、烬之母，每个只触发一次 */
    bossTimes: [300, 600],
    /** 场上敌人数量上限 */
    maxEnemies: 420,
    /** 刷怪点距离屏幕边缘的额外距离 */
    spawnMargin: 70,
  },

  /**
   * 风暴收缩圈（烬环）：以出生点 (0,0) 为圆心的安全区，按固定节拍乘法收缩。
   *
   * 平衡护栏（Boss 战必须在圈内打）：要求 300s / 600s Boss 出现时安全半径 ≥ 0.55 × 1500 = 825px。
   * 规格原定 R0 = 1500 时按 12%/分钟 收缩：300s 只剩 0.88^5 ≈ 0.528 R0 ≈ 792px，
   * 600s 已触底 0.30 R0 = 450px，两档都不够。保留「每分钟 12%、下限 0.30、约第 10 分钟到位」的节奏，
   * 改为放大 R0 = 2800：300s ≈ 0.528 × 2800 ≈ 1478px（≈0.99 × 1500），
   * 600s 触底 0.30 × 2800 = 840px（≈0.56 × 1500），两档均满足 ≥ 825px。
   */
  storm: {
    /** 初始安全半径（px），见上方护栏说明 */
    initialRadius: 2800,
    /** 收缩节拍（秒）：与波次时长一致，每波开始时收缩一次 */
    shrinkInterval: 60,
    /** 每次收缩后的半径比例（0.88 = 收缩 12%，乘法累计） */
    shrinkRatio: 0.88,
    /** 半径下限（相对 R0）：0.88^10 ≈ 0.279 < 0.30，即第 10 次收缩（600s）触底 */
    minRatio: 0.3,
    /** 每次收缩的过渡时长（秒）：边界在此时间内缓动到新半径，避免瞬间吞没玩家 */
    shrinkDuration: 4,
    /** 圈外烬烧：每秒损失最大生命的比例（真实伤害，无视甲壳减免与无敌帧） */
    outsideDpsRatio: 0.06,
    /** 圈外烬烧跳伤间隔（秒）：每跳 = 最大生命 × 6% × 0.5 */
    outsideTick: 0.5,
    /** 刷怪 / 事件落点钳制时距边界的内缩量（px），保证落点完整处于圈内 */
    spawnInset: 48,
  },

  /**
   * 信用点（CREDIT）：跨局累积的元货币，每局结束结算一次。
   * credits = floor(本局累计经验 × xpRatio × 异变倍率 + 存活秒数 × perSecond)
   */
  credits: {
    /** 本局累计经验 → 信用点的折算比例（再乘异变信用点倍率） */
    xpRatio: 0.5,
    /** 每存活 1 秒获得的信用点（不吃异变倍率） */
    perSecond: 1,
  },

  /**
   * 基地改装树 v1：花信用点永久强化，等级写入存档。
   * 每个节点的最高等级 = prices 长度；效果只在 Passives.computeModifiers 中结算。
   */
  base: {
    /** 淬火核心：全局武器伤害 +5%/级，最高 5 级 */
    damage: {
      step: 0.05,
      prices: [150, 300, 600, 1000, 1600],
    },
    /** 扩容背包：被动栏位 6 → 7 → 8 → 9，最高 3 级 */
    slots: {
      /** 未改装时的被动栏位数 */
      baseSlots: 6,
      step: 1,
      prices: [200, 450, 900],
    },
    /** 开箱技巧：宝箱回血比例 +8%/级（普通宝箱 0.3 → 0.7 封顶），最高 5 级 */
    chest: {
      step: 0.08,
      /** 普通宝箱回血比例上限 */
      cap: 0.7,
      /** 大宝箱同样吃加成，上限为回满 */
      bigCap: 1,
      prices: [120, 240, 480, 800, 1300],
    },
  },

  render: {
    gridSize: 64,
    emberCount: 90,
    maxParticles: 1800,
    maxFloatTexts: 90,
  },
} as const;

/** 从 level 升到 level+1 所需经验 */
export function xpToNextLevel(level: number): number {
  const n = level - 1;
  return Math.floor(5 + n * 6 + Math.pow(n, 1.6) * 1.5);
}
