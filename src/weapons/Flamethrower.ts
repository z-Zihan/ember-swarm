import type { Enemy } from '../entities/Enemy';
import { levelValue, randRange, removeWhere, TAU } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { drawGlow } from '../render/glow';
import { applyBurn, damageEnemy } from '../systems/Combat';
import { Weapon, type StatLabel, type StatTable } from './Weapon';

type FlameStat = 'damage' | 'interval' | 'cone';

export const FLAME_STATS: StatTable<FlameStat> = {
  damage: [3, 4, 5, 6, 8],
  interval: [0.12, 0.11, 0.1, 0.09, 0.08],
  cone: [0.35, 0.4, 0.45, 0.5, 0.58],
};

export const FLAME_LABELS: Readonly<Record<FlameStat, StatLabel>> = {
  damage: { label: '伤害' },
  interval: { label: '喷射间隔', unit: 's', decimals: 2 },
  cone: { label: '锥角', unit: 'rad', decimals: 2 },
};

export const FLAME_COLOR = '#ff8a3d';

const SPEED = 330;
/** 单团火焰的存在时间 */
const LIFE = 0.35;
const RADIUS_START = 6;
const RADIUS_END = 18;
const DRAG = 2.2;
const KNOCKBACK = 25;
/** 场上火焰团上限（防止极端情况下堆积） */
const MAX_FLAMES = 60;

interface Flame {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  damage: number;
  /** 每团火焰对同一敌人只结算一次 */
  readonly hit: Set<Enemy>;
}

/** 烬火喷射：朝最近的虫锥形持续喷火（无目标时朝移动方向），命中附加可叠加的灼烧 */
export class Flamethrower extends Weapon {
  override readonly id = 'flamethrower' as const;
  private timer = 0;
  private readonly flames: Flame[] = [];
  private readonly scratch: Enemy[] = [];

  override deactivate(): void {
    this.flames.length = 0;
    this.timer = 0;
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    this.timer -= dt;
    if (this.timer <= 0 && this.flames.length < MAX_FLAMES) {
      this.timer = levelValue(FLAME_STATS.interval, this.level) * player.mods.cooldownMul;
      const cone = levelValue(FLAME_STATS.cone, this.level);
      const target = world.nearestEnemies(player.x, player.y, 200, 1, this.scratch)[0];
      const baseAngle = target
        ? Math.atan2(target.y - player.y, target.x - player.x)
        : Math.atan2(player.facing.y, player.facing.x);
      const a = baseAngle + randRange(-cone, cone);
      const speed = SPEED * randRange(0.85, 1.1);
      this.flames.push({
        x: player.x + Math.cos(a) * player.radius,
        y: player.y + Math.sin(a) * player.radius,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        age: 0,
        damage: levelValue(FLAME_STATS.damage, this.level),
        hit: new Set(),
      });
      world.audio.play('flame');
    }

    const decay = Math.exp(-DRAG * dt);
    for (const f of this.flames) {
      f.age += dt;
      f.vx *= decay;
      f.vy *= decay;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      const r = flameRadius(f.age);
      for (const e of world.enemiesNear(f.x, f.y, r, this.scratch)) {
        if (f.hit.has(e)) continue;
        f.hit.add(e);
        const s = Math.hypot(f.vx, f.vy) || 1;
        damageEnemy(world, e, f.damage, f.vx / s, f.vy / s, KNOCKBACK, { weapon: this.id });
        applyBurn(e, f.damage, world);
      }
    }
    removeWhere(this.flames, (f) => f.age >= LIFE);
  }

  override draw(ctx: CanvasRenderingContext2D): void {
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.flames) {
      const t = f.age / LIFE; // 0 → 1
      const r = flameRadius(f.age);
      // 由白热 → 橙 → 暗红渐变消散
      drawGlow(ctx, t < 0.35 ? '#ffc977' : FLAME_COLOR, f.x, f.y, r * 2.2, (1 - t) * 0.9);
      ctx.fillStyle = rgba(t < 0.25 ? '#fff1c9' : '#ff5a20', (1 - t) * 0.55);
      ctx.beginPath();
      ctx.arc(f.x, f.y, r * 0.6, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

function flameRadius(age: number): number {
  return RADIUS_START + (RADIUS_END - RADIUS_START) * Math.min(1, age / LIFE);
}
