import { CONFIG } from '../game/config';
import { randRange, TAU } from '../game/math';

/** 宝石档位颜色：蓝（小）/ 绿（中）/ 红（大） */
export const GEM_COLORS = ['#5ad1ff', '#6dff8a', '#ff4d7a'] as const;
export type GemTier = 0 | 1 | 2;

/** 经验宝石 */
export class Gem {
  vx: number;
  vy: number;
  /** 一旦进入拾取范围就持续吸向玩家 */
  magnet = false;
  /** 吸附速度（逐渐加速） */
  magnetSpeed = 0;
  dead = false;
  age = 0;

  constructor(
    public x: number,
    public y: number,
    public value: number,
  ) {
    // 掉落时向外弹出一点，增加"爆金币"的感觉
    const a = randRange(0, TAU);
    const s = randRange(30, 110);
    this.vx = Math.cos(a) * s;
    this.vy = Math.sin(a) * s;
  }

  get tier(): GemTier {
    return this.value >= 20 ? 2 : this.value >= 4 ? 1 : 0;
  }

  get radius(): number {
    return 4 + this.tier * 1.5;
  }

  get color(): string {
    return GEM_COLORS[this.tier];
  }

  update(dt: number, targetX: number, targetY: number): void {
    this.age += dt;
    if (this.magnet) {
      this.magnetSpeed += CONFIG.gem.magnetAccel * dt;
      const dx = targetX - this.x;
      const dy = targetY - this.y;
      const d = Math.hypot(dx, dy) || 1;
      const step = Math.min(d, this.magnetSpeed * dt);
      this.x += (dx / d) * step;
      this.y += (dy / d) * step;
    }
    const decay = Math.exp(-6 * dt);
    this.vx *= decay;
    this.vy *= decay;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
}
