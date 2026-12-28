import type { Enemy } from '../entities/Enemy';
import { levelValue, randRange, removeWhere, type Vec2 } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { drawGlow } from '../render/glow';
import { damageEnemy } from '../systems/Combat';
import { CooldownWeapon, MAX_WEAPON_LEVEL, type StatLabel, type StatTable, type WeaponId } from './Weapon';

type ArcStat = 'damage' | 'jumps' | 'cooldown';

export const ARC_STATS: StatTable<ArcStat> = {
  damage: [14, 17, 21, 26, 32],
  jumps: [2, 2, 3, 3, 3],
  cooldown: [1.4, 1.3, 1.15, 1.0, 0.85],
};

export const ARC_LABELS: Readonly<Record<ArcStat, StatLabel>> = {
  damage: { label: '伤害' },
  jumps: { label: '跳跃' },
  cooldown: { label: '冷却', unit: 's', decimals: 2 },
};

export const ARC_COLOR = '#9fd4ff';
export const ARC_PRIME_COLOR = '#d6eeff';
export const ARC_PRIME = {
  extraJumps: 2,
  damageMul: 1.35,
  rangeMul: 1.25,
  cooldownMul: 0.8,
} as const;

/** 首个目标的索敌范围 */
const RANGE = 380;
/** 每次跳跃的搜索半径 */
const JUMP_RANGE = 130;
/** 电弧视觉存在时间 */
const BOLT_LIFE = 0.08;
/** 折线每段的平均长度与横向抖动 */
const SEGMENT = 16;
const JITTER = 9;
const KNOCKBACK = 40;

interface Bolt {
  readonly points: Vec2[];
  life: number;
}

/** 震荡电弧：命中最近的敌人后，向附近未命中的敌人连续跳跃；prime=true 进化为「雷霆网」 */
export class ChainArc extends CooldownWeapon {
  override readonly id: WeaponId;
  // v1.8.0：整轮等待可由替换轴承和醒炉钟清空
  protected override cooldown = 0.6;
  private readonly bolts: Bolt[] = [];
  /** 本次链条已命中的敌人，保证同一条链不会重复结算 */
  private readonly chained = new Set<Enemy>();

  constructor(private readonly prime = false) {
    super();
    this.id = prime ? 'arc_prime' : 'arc';
    if (prime) this.level = MAX_WEAPON_LEVEL;
  }

  override deactivate(): void {
    this.bolts.length = 0;
  }

  override update(dt: number, world: World): void {
    for (const b of this.bolts) b.life -= dt;
    removeWhere(this.bolts, (b) => b.life <= 0);

    // v1.8.0：空场只等待索敌
    if (!this.advanceCooldown(dt)) return;
    const player = world.player;
    const range = RANGE * (this.prime ? ARC_PRIME.rangeMul : 1);
    let target = world.findNearestEnemy(player.x, player.y, range);
    if (!target) {
      this.retryAfter(); // 没有目标时短间隔重试
      return;
    }
    const baseCd = levelValue(ARC_STATS.cooldown, this.level) * (this.prime ? ARC_PRIME.cooldownMul : 1);
    this.cooldown = baseCd * player.mods.cooldownMul;

    const damage = levelValue(ARC_STATS.damage, this.level) * (this.prime ? ARC_PRIME.damageMul : 1);
    const jumps = levelValue(ARC_STATS.jumps, this.level) + (this.prime ? ARC_PRIME.extraJumps : 0);
    const color = this.prime ? ARC_PRIME_COLOR : ARC_COLOR;
    this.chained.clear();
    let fromX = player.x;
    let fromY = player.y;
    // 1 次主目标 + jumps 次跳跃
    for (let i = 0; i <= jumps && target; i++) {
      this.chained.add(target);
      this.bolts.push({ points: jaggedLine(fromX, fromY, target.x, target.y), life: BOLT_LIFE });
      const dx = target.x - fromX;
      const dy = target.y - fromY;
      const d = Math.hypot(dx, dy) || 1;
      fromX = target.x;
      fromY = target.y;
      damageEnemy(world, target, damage, dx / d, dy / d, KNOCKBACK, { weapon: this.id });
      world.particles.burst(fromX, fromY, color, this.prime ? 6 : 4, 180, { life: 0.18, size: 1.4 });
      target = world.findNearestEnemy(fromX, fromY, JUMP_RANGE * (this.prime ? 1.15 : 1), this.chained);
    }
    world.audio.play('zap');
  }

  override draw(ctx: CanvasRenderingContext2D): void {
    if (this.bolts.length === 0) return;
    const color = this.prime ? ARC_PRIME_COLOR : ARC_COLOR;
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const b of this.bolts) {
      const alpha = b.life / BOLT_LIFE;
      // 外层光晕 + 内层亮芯
      for (const [width, strokeColor] of [
        [this.prime ? 7 : 6, rgba(color, 0.35 * alpha)],
        [this.prime ? 2.5 : 2, rgba('#f4fbff', alpha)],
      ] as const) {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let i = 0; i < b.points.length; i++) {
          const p = b.points[i] as Vec2;
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      const end = b.points[b.points.length - 1];
      if (end) drawGlow(ctx, color, end.x, end.y, this.prime ? 22 : 18, alpha * 0.8);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** 生成两点之间的锯齿折线（端点固定，中间点沿法线随机偏移） */
function jaggedLine(x0: number, y0: number, x1: number, y1: number): Vec2[] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const steps = Math.max(2, Math.round(len / SEGMENT));
  const points: Vec2[] = [{ x: x0, y: y0 }];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const off = randRange(-JITTER, JITTER);
    points.push({ x: x0 + dx * t + nx * off, y: y0 + dy * t + ny * off });
  }
  points.push({ x: x1, y: y1 });
  return points;
}
