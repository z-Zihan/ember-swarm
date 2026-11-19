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
