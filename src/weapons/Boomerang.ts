import type { Enemy } from '../entities/Enemy';
import { levelValue, removeWhere, TAU } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { drawGlow } from '../render/glow';
import { canHitEnemy, damageEnemy } from '../systems/Combat';
import { onReturnHit } from '../systems/PassiveHooks';
import { CooldownWeapon, MAX_WEAPON_LEVEL, type StatLabel, type StatTable, type WeaponId } from './Weapon';

type BoomerangStat = 'damage' | 'count' | 'cooldown';

export const BOOMERANG_STATS: StatTable<BoomerangStat> = {
  damage: [12, 15, 18, 22, 27],
  // 1 级 1 把，每 2 级 +1 把
  count: [1, 1, 2, 2, 3],
  cooldown: [1.6, 1.5, 1.4, 1.3, 1.15],
};

export const BOOMERANG_LABELS: Readonly<Record<BoomerangStat, StatLabel>> = {
  damage: { label: '伤害' },
  count: { label: '回旋镖数' },
  cooldown: { label: '冷却', unit: 's', decimals: 2 },
};

export const BOOMERANG_COLOR = '#e0894a';
export const BOOMERANG_PRIME_COLOR = '#ffd98a';
export const BOOMERANG_PRIME = {
  extraCount: 2,
  radiusMul: 1.3,
  damageMul: 1.25,
  chillMul: 0.72,
} as const;

/** 出手初速，去程匀减速，恰好在 THROW_DIST 处停下 */
const SPEED = 480;
/** 去程固定距离 */
const THROW_DIST = 220;
const DECEL = (SPEED * SPEED) / (2 * THROW_DIST);
/** 回程最高速度（略快于出手，保证追得上移动中的玩家） */
const RETURN_SPEED = SPEED * 1.15;
/** 索敌范围：范围内有敌人则朝最近敌人出手，否则朝朝向 */
const RANGE = 360;
const RADIUS = 13;
/** 自转角速度（弧度/秒） */
const SPIN = 18;
const KNOCKBACK = 70;
/** 多把回旋镖之间的夹角 */
const SPREAD = 0.42;
/** 安全上限：飞行超过该时长直接回收 */
const MAX_LIFE = 4;
/** 余烬尾迹的生成间隔 */
const TRAIL_GAP = 0.03;

interface Rang {
  x: number;
  y: number;
  /** 飞行方向（单位向量）与当前速率 */
  dirX: number;
  dirY: number;
  speed: number;
  returning: boolean;
  age: number;
  spin: number;
  trail: number;
  /** 当前这一程已命中的敌人；折返时清空，回程可再次命中 */
  readonly hit: Set<Enemy>;
}

/** 烬木回旋镖：飞出固定距离后折返回到手中，去程回程都穿透造成伤害；prime=true 进化为「回旋刃轮」 */
export class Boomerang extends CooldownWeapon {
  override readonly id: WeaponId;
  // v1.8.0：整轮等待可由替换轴承和醒炉钟清空
  protected override cooldown = 0.5;
  private readonly rangs: Rang[] = [];
  private readonly scratch: Enemy[] = [];

  constructor(private readonly prime = false) {
    super();
    this.id = prime ? 'boomerang_prime' : 'boomerang';
    if (prime) this.level = MAX_WEAPON_LEVEL;
  }

  override deactivate(): void {
    this.rangs.length = 0;
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    // 飞行期间不提前扣减冷却，确保接住后开始正常冷却且 P01（回程票）返还能真正缩短下一轮间隔
    if (this.rangs.length === 0) this.cooldown -= dt;
    if (this.cooldown <= 0 && this.rangs.length === 0) {
      this.cooldown = levelValue(BOOMERANG_STATS.cooldown, this.level) * player.mods.cooldownMul;
      this.throwVolley(world);
    }

    const color = this.prime ? BOOMERANG_PRIME_COLOR : BOOMERANG_COLOR;
    const hitRadius = RADIUS * (this.prime ? BOOMERANG_PRIME.radiusMul : 1);
    const damage = levelValue(BOOMERANG_STATS.damage, this.level) * (this.prime ? BOOMERANG_PRIME.damageMul : 1);
    for (const r of this.rangs) {
      r.age += dt;
      if (!r.returning) {
        r.speed -= DECEL * dt;
        if (r.speed <= 0) {
          r.speed = 0;
          r.returning = true;
          r.hit.clear();
        }
      } else {
        // 回程：持续朝玩家当前位置加速
        const dx = player.x - r.x;
        const dy = player.y - r.y;
        const d = Math.hypot(dx, dy) || 1;
        r.dirX = dx / d;
        r.dirY = dy / d;
        r.speed = Math.min(RETURN_SPEED, r.speed + DECEL * dt);
        if (d < player.radius + hitRadius) r.age = MAX_LIFE; // 接住
      }
      r.x += r.dirX * r.speed * dt;
      r.y += r.dirY * r.speed * dt;
      r.spin += SPIN * dt;

      for (const e of world.enemiesNear(r.x, r.y, hitRadius, this.scratch)) {
        if (r.hit.has(e) || !canHitEnemy(e)) continue;
        // v1.8.0：先结算磨边台加成后的实伤，击杀也算本次命中
        const dealt = damageEnemy(world, e, damage * (1 + 0.06 * world.base('F5')), r.dirX, r.dirY, KNOCKBACK, { weapon: this.id });
        if (dealt <= 0) continue;
        r.hit.add(e);
        if (r.returning) {
          if (this.prime) {
            e.chillTime = Math.max(e.chillTime, 1.4);
            e.chillMul = Math.min(e.chillMul, BOOMERANG_PRIME.chillMul);
          }
          // v1.8.0：回程票和联动由统一的回程命中事件派发
          onReturnHit(world, this, levelValue(BOOMERANG_STATS.cooldown, this.level), e, r.x, r.y);
        }
      }

      r.trail -= dt;
      if (r.trail <= 0) {
        r.trail = TRAIL_GAP;
        world.particles.burst(r.x, r.y, color, 1, 40, { kind: 'dot', life: 0.35, size: 1.6, drag: 3 });
      }
    }
    removeWhere(this.rangs, (r) => r.age >= MAX_LIFE);
  }

  private throwVolley(world: World): void {
    const player = world.player;
    const target = world.findNearestEnemy(player.x, player.y, RANGE);
    const base = target
      ? Math.atan2(target.y - player.y, target.x - player.x)
      : Math.atan2(player.facing.y, player.facing.x);
    const count = levelValue(BOOMERANG_STATS.count, this.level) + (this.prime ? BOOMERANG_PRIME.extraCount : 0);
    for (let i = 0; i < count; i++) {
      // 以目标方向为中心对称散开
      const a = base + (i - (count - 1) / 2) * SPREAD;
      this.rangs.push({
        x: player.x,
        y: player.y,
        dirX: Math.cos(a),
        dirY: Math.sin(a),
        speed: SPEED,
        returning: false,
        age: 0,
        spin: Math.random() * TAU,
        trail: 0,
        hit: new Set(),
      });
    }
    world.audio.play('shoot');
  }

  override draw(ctx: CanvasRenderingContext2D): void {
    const color = this.prime ? BOOMERANG_PRIME_COLOR : BOOMERANG_COLOR;
    const rad = RADIUS * (this.prime ? BOOMERANG_PRIME.radiusMul : 1);
    for (const r of this.rangs) {
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, color, r.x, r.y, rad * 2.4, 0.6);
      ctx.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.rotate(r.spin);
      // 十字回旋镖：四片弯刃，深色木芯 + 余烬描边
      ctx.fillStyle = '#3b2418';
      ctx.strokeStyle = color;
      ctx.lineWidth = this.prime ? 2 : 1.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU;
        const c = Math.cos(a);
        const s = Math.sin(a);
        // 每片刃：根部宽、尖端向旋转方向弯
        ctx.moveTo(c * 3 - s * 3, s * 3 + c * 3);
        ctx.quadraticCurveTo(c * rad * 0.7 + s * 4, s * rad * 0.7 - c * 4, c * rad + s * 4, s * rad - c * 4);
        ctx.quadraticCurveTo(c * rad * 0.6 - s * 1, s * rad * 0.6 + c * 1, c * 3 + s * 3, s * 3 - c * 3);
      }
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = rgba('#ffc977', 0.9);
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
}
