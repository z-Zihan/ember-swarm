import { clamp, wrapAngle } from '../game/math';
import type { Enemy } from './Enemy';

export interface ProjectileInit {
  x: number;
  y: number;
  angle: number;
  speed: number;
  damage: number;
  radius: number;
  life: number;
  /** 可命中的敌人数量 */
  pierce: number;
  /** 追踪转向速度（弧度/秒），0 为直线飞行 */
  turnRate: number;
  color: string;
  knockback: number;
  target: Enemy | null;
  /** 命中回调（目录武器用它附加灼烧/冰缓/吸血/处决等修饰） */
  onHit?: (world: import('../game/World').World, enemy: Enemy, dmg: number, dx: number, dy: number) => void;
}

/** 通用投射物（目前用于飞弹，后续新武器可复用） */
export class Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly speed: number;
  readonly damage: number;
  readonly radius: number;
  life: number;
  pierce: number;
  /** 烫手纪念币：本轮必暴击 */
  crit?: boolean;
  /** 影印弹（空仓铃 / 空白模具 / 回声火柴）：仅用于区分视觉 */
  echo?: boolean;
  /** 三脚底座 P16：本轮伤害倍率 */
  dmgMul?: number;
  readonly turnRate: number;
  readonly color: string;
  readonly knockback: number;
  target: Enemy | null;
  readonly onHit?: (world: import('../game/World').World, enemy: Enemy, dmg: number, dx: number, dy: number) => void;
  /** 已命中过的敌人，防止同一发对同一目标重复结算 */
  readonly hitSet = new Set<Enemy>();
  dead = false;
  age = 0;

  constructor(init: ProjectileInit) {
    this.x = init.x;
    this.y = init.y;
    this.speed = init.speed;
    this.vx = Math.cos(init.angle) * init.speed;
    this.vy = Math.sin(init.angle) * init.speed;
    this.damage = init.damage;
    this.radius = init.radius;
    this.life = init.life;
    this.pierce = init.pierce;
    this.turnRate = init.turnRate;
    this.color = init.color;
    this.knockback = init.knockback;
    this.target = init.target;
    this.onHit = init.onHit;
  }

  update(dt: number): void {
    this.age += dt;
    this.life -= dt;
    if (this.life <= 0) {
      this.dead = true;
      return;
    }
    const t = this.target;
    if (t && !t.dead && this.turnRate > 0) {
      const current = Math.atan2(this.vy, this.vx);
      const desired = Math.atan2(t.y - this.y, t.x - this.x);
      const maxTurn = this.turnRate * dt;
      const angle = current + clamp(wrapAngle(desired - current), -maxTurn, maxTurn);
      this.vx = Math.cos(angle) * this.speed;
      this.vy = Math.sin(angle) * this.speed;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
}
