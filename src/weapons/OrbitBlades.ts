import type { Enemy } from '../entities/Enemy';
import { levelValue, TAU, type Vec2 } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { drawGlow } from '../render/glow';
import { damageEnemy } from '../systems/Combat';
import { Weapon, type StatLabel, type StatTable } from './Weapon';

type OrbitStat = 'damage' | 'count' | 'radius' | 'spin';

export const ORBIT_STATS: StatTable<OrbitStat> = {
  damage: [8, 10, 13, 16, 20],
  count: [2, 3, 3, 4, 5],
  radius: [62, 66, 74, 82, 92],
  spin: [3.0, 3.3, 3.6, 3.9, 4.4],
};

export const ORBIT_LABELS: Readonly<Record<OrbitStat, StatLabel>> = {
  damage: { label: '伤害' },
  count: { label: '刃数' },
  radius: { label: '半径' },
  spin: { label: '转速', decimals: 1 },
};

export const ORBIT_COLOR = '#b9cdd4';

/** 同一把刃对同一敌人的命中间隔 */
const HIT_INTERVAL = 0.35;
const BLADE_RADIUS = 12;
const KNOCKBACK = 150;

/** 环绕刃：数把光刃围绕玩家旋转，持续切割近身敌人 */
export class OrbitBlades extends Weapon {
  override readonly id = 'orbit' as const;
  private angle = 0;
  /** 敌人 → 下次可被命中的时间（世界时间） */
  private readonly nextHit = new Map<Enemy, number>();
  private readonly blades: Vec2[] = [];
  private readonly scratch: Enemy[] = [];
  private cleanupTimer = 0;

  override update(dt: number, world: World): void {
    const player = world.player;
    const count = levelValue(ORBIT_STATS.count, this.level);
    const radius = levelValue(ORBIT_STATS.radius, this.level);
    const damage = levelValue(ORBIT_STATS.damage, this.level);
    this.angle = (this.angle + levelValue(ORBIT_STATS.spin, this.level) * dt) % TAU;

    while (this.blades.length < count) this.blades.push({ x: 0, y: 0 });
    this.blades.length = count;

    for (let i = 0; i < count; i++) {
      const blade = this.blades[i] as Vec2;
      const a = this.angle + (i / count) * TAU;
      blade.x = player.x + Math.cos(a) * radius;
      blade.y = player.y + Math.sin(a) * radius;

      for (const e of world.enemiesNear(blade.x, blade.y, BLADE_RADIUS, this.scratch)) {
        if ((this.nextHit.get(e) ?? 0) > world.time) continue;
        this.nextHit.set(e, world.time + HIT_INTERVAL);
        // 击退方向：从玩家指向敌人（向外推开）
        const dx = e.x - player.x;
        const dy = e.y - player.y;
        const d = Math.hypot(dx, dy) || 1;
        damageEnemy(world, e, damage, dx / d, dy / d, KNOCKBACK);
      }
    }

    // 定期清理已死亡敌人的记录，防止 Map 无限增长
    this.cleanupTimer -= dt;
    if (this.cleanupTimer <= 0) {
      this.cleanupTimer = 2;
      for (const e of this.nextHit.keys()) if (e.dead) this.nextHit.delete(e);
    }
  }

  override draw(ctx: CanvasRenderingContext2D, world: World): void {
    const player = world.player;
    const radius = levelValue(ORBIT_STATS.radius, this.level);

    // 淡淡的轨道
    ctx.strokeStyle = rgba(ORBIT_COLOR, 0.08);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(player.x, player.y, radius, 0, TAU);
    ctx.stroke();

    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.blades.length; i++) {
      const b = this.blades[i] as Vec2;
      const a = this.angle + (i / this.blades.length) * TAU;
      drawGlow(ctx, ORBIT_COLOR, b.x, b.y, BLADE_RADIUS * 2.6, 0.55);

      // 拖尾：沿轨道往回画一段弧
      ctx.strokeStyle = rgba(ORBIT_COLOR, 0.35);
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(player.x, player.y, radius, a - 0.5, a);
      ctx.stroke();

      // 刃身：沿切线方向的细长菱形
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = '#f4f6f5';
      ctx.beginPath();
      ctx.moveTo(BLADE_RADIUS * 1.3, 0);
      ctx.lineTo(0, -BLADE_RADIUS * 0.35);
      ctx.lineTo(-BLADE_RADIUS * 1.3, 0);
      ctx.lineTo(0, BLADE_RADIUS * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
