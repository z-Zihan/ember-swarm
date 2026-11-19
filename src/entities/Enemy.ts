import { randRange } from '../game/math';

export type EnemyKind = 'swarmer' | 'brute' | 'elite' | 'boss' | 'mantis' | 'spitter' | 'bomber';
export type EnemyShape = 'triangle' | 'hexagon' | 'diamond' | 'star' | 'blade' | 'pod';

/** 冲刺参数：不同敌人可以有不同的蓄力/冲刺节奏 */
export interface DashProfile {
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
}

/** 默认冲刺参数（精英 / Boss） */
export const DEFAULT_DASH: DashProfile = {
  windup: 0.55,
  duration: 0.45,
  speedMul: 3.4,
  triggerRange: 480,
};

export const ENEMY_DEFS: Readonly<Record<EnemyKind, EnemyDef>> = {
  swarmer: {
    kind: 'swarmer',
    name: '余烬虫',
    hp: 8,
    speed: 118,
    radius: 9,
    damage: 6,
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
    hp: 55,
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
    hp: 3600,
    speed: 62,
    radius: 44,
    damage: 30,
    xp: 120,
    color: '#ff5a40',
    shape: 'star',
    knockbackResist: 0.95,
    dropsChest: true,
    dashInterval: 6,
    summonInterval: 7,
    killShake: 1,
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
      fireInterval: 2.4,
      fireRange: 420,
      shotDamage: 10,
      shotSpeed: 240,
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
};

/**
 * 视觉变体（精英词缀的视觉钩子）：只影响绘制，不影响任何数值。
 * 暂由 elite 种类自动挂上 ELITE_VARIANT；后续词缀系统可为任意敌人挂不同 id/光环色的变体。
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

  /** 受击闪白计时 */
  flash = 0;
  /** 存活时长，用于出生淡入与动画 */
  age = 0;
  /** 朝向角，用于绘制 */
  angle = 0;
  dead = false;

  dashPhase: DashPhase = 'idle';
  dashTimer: number;
  dashDirX = 0;
  dashDirY = 0;
  summonTimer: number;
  readonly dashProfile: DashProfile;

  /** 远程型射击计时 */
  fireTimer: number;
  /** 远程型横移方向（1 / -1），让它绕着玩家游走 */
  strafeDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;

  /** 可选视觉变体（精英光环/角刺等），纯渲染用 */
  visualVariant: VisualVariant | undefined;

  /** 自爆引信：-1 表示未点燃，>=0 为剩余时间 */
  fuse = -1;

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
  snareMul = 1;
  snareTime = 0;

  constructor(
    readonly def: EnemyDef,
    x: number,
    y: number,
    hpMul = 1,
    speedMul = 1,
  ) {
    this.x = x;
    this.y = y;
    this.maxHp = Math.round(def.hp * hpMul);
    this.hp = this.maxHp;
    this.speed = def.speed * speedMul * randRange(0.92, 1.08);
    this.damage = def.damage;
    this.radius = def.radius;
    this.dashTimer = def.dashInterval * randRange(0.6, 1);
    this.summonTimer = def.summonInterval;
    this.dashProfile = def.dash ?? DEFAULT_DASH;
    this.fireTimer = def.ranged ? def.ranged.fireInterval * randRange(0.5, 1) : 0;
    this.visualVariant = def.kind === 'elite' ? ELITE_VARIANT : undefined;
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
    return Math.min(this.chillTime > 0 ? this.chillMul : 1, this.snareTime > 0 ? this.snareMul : 1);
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

  update(dt: number, targetX: number, targetY: number): void {
    this.age += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.chillTime = Math.max(0, this.chillTime - dt);
    this.snareTime = Math.max(0, this.snareTime - dt);

    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const dist = Math.hypot(dx, dy) || 1;
    let dirX = dx / dist;
    let dirY = dy / dist;
    let speed = this.speed;

    const ranged = this.def.ranged;
    if (ranged) {
      // 远程型：太远就靠近，太近就后撤，区间内绕着玩家横移
      if (dist < ranged.keepMin) {
        dirX = -dirX;
        dirY = -dirY;
      } else if (dist <= ranged.keepMax) {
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

    if (this.def.dashInterval > 0) {
      const dash = this.dashProfile;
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
            this.dashTimer = this.def.dashInterval * randRange(0.8, 1.2);
          }
          break;
      }
    }

    // 减速只作用于自主移动，不影响击退
    speed *= this.slowMul;
    this.x += (dirX * speed + this.vx) * dt;
    this.y += (dirY * speed + this.vy) * dt;
    const decay = Math.exp(-9 * dt);
    this.vx *= decay;
    this.vy *= decay;
    // 远程型始终面朝玩家（而非移动方向）
    this.angle = ranged ? Math.atan2(dy, dx) : Math.atan2(dirY, dirX);
  }

  get isBoss(): boolean {
    return this.def.kind === 'boss';
  }
}
