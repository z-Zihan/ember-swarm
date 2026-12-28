import type { Enemy } from '../entities/Enemy';
import { levelValue, TAU, type Vec2 } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { drawEffectSolid } from '../render/effectSprites';
import { drawGlow } from '../render/glow';
import { damageEnemy } from '../systems/Combat';
import { MAX_WEAPON_LEVEL, Weapon, type StatLabel, type StatTable, type WeaponId } from './Weapon';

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

/** 剑刃风暴（环绕刃进化）：在满级数值上的加成 */
export const ORBIT_PRIME = {
  /** 额外刃数 */
  extraCount: 4,
  spinMul: 1.5,
  radiusMul: 1.2,
  /** 刃体（命中判定与绘制）放大倍率 */
  bladeScale: 1.5,
} as const;

/** 剑刃风暴配色：淡金 */
export const ORBIT_PRIME_COLOR = '#ffd98a';

/** 环绕刃：数把光刃围绕玩家旋转，持续切割近身敌人；prime=true 时为进化形态「剑刃风暴」 */
export class OrbitBlades extends Weapon {
  override readonly id: WeaponId;
  private angle = 0;
  /** 敌人 → 下次可被命中的时间（世界时间） */
  private readonly nextHit = new Map<Enemy, number>();
  private readonly blades: Vec2[] = [];
  private readonly scratch: Enemy[] = [];
  private cleanupTimer = 0;
  /** 范围乘区（协同「刃舞」），每帧从玩家乘区同步 */
  private areaMul = 1;
  /** F5 磨边台 / F6 碎星夹 */
  private edgeMul = 1;
  private pushForce = 0;
  private readonly pushCd = new Map<import('../entities/Enemy').Enemy, number>();
  /** 合页背心 P28：低血时轨道收紧 / 转速翻倍 */
  private tightMul = 1;
  private fastMul = 1;

  constructor(private readonly prime = false) {
    super();
    this.id = prime ? 'orbit_prime' : 'orbit';
    if (prime) this.level = MAX_WEAPON_LEVEL;
  }

  private get count(): number {
    return levelValue(ORBIT_STATS.count, this.level) + (this.prime ? ORBIT_PRIME.extraCount : 0);
  }

  private get radius(): number {
    return levelValue(ORBIT_STATS.radius, this.level) * (this.prime ? ORBIT_PRIME.radiusMul : 1) * this.areaMul * this.tightMul;
  }

  private get spin(): number {
    return levelValue(ORBIT_STATS.spin, this.level) * (this.prime ? ORBIT_PRIME.spinMul : 1) * this.fastMul;
  }

  private get bladeRadius(): number {
    return BLADE_RADIUS * (this.prime ? ORBIT_PRIME.bladeScale : 1);
  }

  override deactivate(): void {
    this.blades.length = 0;
    this.nextHit.clear();
    this.pushCd.clear();
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    // 协同「刃舞」的范围乘区
    this.areaMul = player.mods.areaMul;
    this.edgeMul = 1 + 0.06 * world.base('F5');
    this.pushForce = 8 * world.base('F6');
    const tight = world.rewards.orbitTightenLeft > 0;
    this.tightMul = tight ? 1 - (world.rewards.owned.has('P28') ? 0.4 : 0) : 1;
    this.fastMul = tight ? 2 : 1;
    const count = this.count;
    const radius = this.radius;
    const bladeR = this.bladeRadius;
    const damage = levelValue(ORBIT_STATS.damage, this.level);
    this.angle = (this.angle + this.spin * dt) % TAU;

    while (this.blades.length < count) this.blades.push({ x: 0, y: 0 });
    this.blades.length = count;

    for (let i = 0; i < count; i++) {
      const blade = this.blades[i] as Vec2;
      const a = this.angle + (i / count) * TAU;
      blade.x = player.x + Math.cos(a) * radius;
      blade.y = player.y + Math.sin(a) * radius;

      for (const e of world.enemiesNear(blade.x, blade.y, bladeR, this.scratch)) {
        if ((this.nextHit.get(e) ?? 0) > world.time) continue;
        this.nextHit.set(e, world.time + HIT_INTERVAL);
        // 击退方向：从玩家指向敌人（向外推开）
        const dx = e.x - player.x;
        const dy = e.y - player.y;
        const d = Math.hypot(dx, dy) || 1;
        // F6 碎星夹：首次碰到普通敌时推开 8r（同一敌 4 秒内不重复）
        if (this.pushForce > 0 && !e.def.isBoss && world.time - (this.pushCd.get(e) ?? -1e9) > 4) {
          this.pushCd.set(e, world.time);
          e.vx += (dx / d) * this.pushForce * 9;
          e.vy += (dy / d) * this.pushForce * 9;
        }
        damageEnemy(world, e, damage * this.edgeMul, dx / d, dy / d, KNOCKBACK, { weapon: this.id });
      }
    }

    // 定期清理已死亡敌人的记录，防止 Map 无限增长
    this.cleanupTimer -= dt;
    if (this.cleanupTimer <= 0) {
      this.cleanupTimer = 2;
      for (const e of this.nextHit.keys()) if (e.dead) this.nextHit.delete(e);
      for (const e of this.pushCd.keys()) if (e.dead) this.pushCd.delete(e);
    }
  }

  override draw(ctx: CanvasRenderingContext2D, world: World): void {
    const player = world.player;
    const radius = this.radius;
    const R = this.bladeRadius;
    const color = this.prime ? ORBIT_PRIME_COLOR : ORBIT_COLOR;

    // 淡淡的轨道
    ctx.strokeStyle = rgba(color, this.prime ? 0.16 : 0.08);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(player.x, player.y, radius, 0, TAU);
    ctx.stroke();

    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.blades.length; i++) {
      const b = this.blades[i] as Vec2;
      const a = this.angle + (i / this.blades.length) * TAU;
      drawGlow(ctx, color, b.x, b.y, R * 2.6, 0.55);

      // 拖尾：沿轨道往回画一段弧
      ctx.strokeStyle = rgba(color, 0.35);
      ctx.lineWidth = this.prime ? 8 : 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(player.x, player.y, radius, a - 0.5, a);
      ctx.stroke();

      // v1.6.1：刃身换成三刃环绕物实物图（自转）；贴图没就绪时恢复 lighter 画细长菱形
      ctx.globalCompositeOperation = 'source-over';
      if (drawEffectSolid(ctx, 'orb', this.prime ? ORBIT_PRIME_COLOR : color, b.x, b.y, R * 3.4, world.time * (this.prime ? 9 : 6))) continue;
      ctx.globalCompositeOperation = 'lighter';

      // 刃身：沿切线方向的细长菱形
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = '#f4f6f5';
      ctx.beginPath();
      ctx.moveTo(R * 1.3, 0);
      ctx.lineTo(0, -R * 0.35);
      ctx.lineTo(-R * 1.3, 0);
      ctx.lineTo(0, R * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
