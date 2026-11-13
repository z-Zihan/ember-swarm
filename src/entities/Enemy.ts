import { randRange } from '../game/math';

export type EnemyKind = 'swarmer' | 'brute' | 'elite' | 'boss';
export type EnemyShape = 'triangle' | 'hexagon' | 'diamond' | 'star';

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
}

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
};

/** 冲刺阶段：待机 → 蓄力（减速+预警）→ 冲刺 */
export type DashPhase = 'idle' | 'windup' | 'dash';

const DASH_WINDUP = 0.55;
const DASH_DURATION = 0.45;
const DASH_SPEED_MUL = 3.4;
/** 只有距离玩家足够近时才会发动冲刺 */
const DASH_TRIGGER_RANGE = 480;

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
  }

  update(dt: number, targetX: number, targetY: number): void {
    this.age += dt;
    this.flash = Math.max(0, this.flash - dt);

    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const dist = Math.hypot(dx, dy) || 1;
    let dirX = dx / dist;
    let dirY = dy / dist;
    let speed = this.speed;

    if (this.def.dashInterval > 0) {
      switch (this.dashPhase) {
        case 'idle':
          this.dashTimer -= dt;
          if (this.dashTimer <= 0 && dist < DASH_TRIGGER_RANGE) {
            this.dashPhase = 'windup';
            this.dashTimer = DASH_WINDUP;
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
            this.dashTimer = DASH_DURATION;
          }
          break;
        case 'dash':
          dirX = this.dashDirX;
          dirY = this.dashDirY;
          speed *= DASH_SPEED_MUL;
          this.dashTimer -= dt;
          if (this.dashTimer <= 0) {
            this.dashPhase = 'idle';
            this.dashTimer = this.def.dashInterval * randRange(0.8, 1.2);
          }
          break;
      }
    }

    this.x += (dirX * speed + this.vx) * dt;
    this.y += (dirY * speed + this.vy) * dt;
    const decay = Math.exp(-9 * dt);
    this.vx *= decay;
    this.vy *= decay;
    this.angle = Math.atan2(dirY, dirX);
  }

  get isBoss(): boolean {
    return this.def.kind === 'boss';
  }
}
