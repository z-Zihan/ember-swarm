import type { Enemy } from '../entities/Enemy';
import { levelValue, removeWhere } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { drawGlow } from '../render/glow';
import { damageEnemy } from '../systems/Combat';
import { chillEnemy } from '../systems/PassiveHooks';
import { CooldownWeapon, type StatLabel, type StatTable } from './Weapon';

type FrostStat = 'damage' | 'count' | 'pierce' | 'cooldown';

export const FROST_STATS: StatTable<FrostStat> = {
  damage: [9, 11, 14, 17, 21],
  count: [1, 1, 2, 2, 3],
  pierce: [2, 3, 3, 4, 5],
  cooldown: [1.2, 1.1, 1.0, 0.9, 0.8],
};

export const FROST_LABELS: Readonly<Record<FrostStat, StatLabel>> = {
  damage: { label: '伤害' },
  count: { label: '冰锥数' },
  pierce: { label: '穿透' },
  cooldown: { label: '冷却', unit: 's', decimals: 2 },
};

export const FROST_COLOR = '#9fdcff';

/** 命中减速：移速倍率与持续时间（不叠加，只刷新） */
export const FROST_SLOW_MUL = 0.55;
export const FROST_SLOW_TIME = 1.8;

const SPEED = 560;
const LIFE = 0.85;
/** 索敌范围：范围内有敌人则朝最近敌人发射，否则朝朝向 */
const RANGE = 460;
/** 长条 hitbox：冰锥长度与半宽 */
const LENGTH = 34;
const HALF_WIDTH = 5;
const KNOCKBACK = 50;
/** 多发冰锥之间的扇形夹角 */
const SPREAD = 0.16;

interface Spike {
  x: number;
  y: number;
  /** 飞行方向（单位向量） */
  dirX: number;
  dirY: number;
  life: number;
  pierce: number;
  readonly hit: Set<Enemy>;
}

const isSpikeDead = (s: Spike): boolean => s.life <= 0;

/** 霜牙：发射直线穿透冰锥，命中造成伤害并施加减速 */
export class Frost extends CooldownWeapon {
  override readonly id = 'frost' as const;
  // v1.8.0：整轮等待可由替换轴承和醒炉钟清空
  protected override cooldown = 0.5;
  private readonly spikes: Spike[] = [];
  private readonly scratch: Enemy[] = [];

  override deactivate(): void {
    this.spikes.length = 0;
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    this.cooldown -= dt;
    if (this.cooldown <= 0) {
      this.cooldown = levelValue(FROST_STATS.cooldown, this.level) * player.mods.cooldownMul;
      this.fire(world);
    }

    const damage = levelValue(FROST_STATS.damage, this.level);
    for (const s of this.spikes) {
      s.life -= dt;
      s.x += s.dirX * SPEED * dt;
      s.y += s.dirY * SPEED * dt;
      // (x, y) 为锥尖，锥身沿飞行反方向延伸 LENGTH；先粗筛再做线段距离精判
      const cx = s.x - s.dirX * LENGTH * 0.5;
      const cy = s.y - s.dirY * LENGTH * 0.5;
      for (const e of world.enemiesNear(cx, cy, LENGTH * 0.5 + HALF_WIDTH, this.scratch)) {
        if (s.hit.has(e)) continue;
        if (!hitsSpike(s, e)) continue;
        s.hit.add(e);
        damageEnemy(world, e, damage, s.dirX, s.dirY, KNOCKBACK, { weapon: this.id });
        chillEnemy(world, e, FROST_SLOW_TIME, FROST_SLOW_MUL);
        world.particles.burst(e.x, e.y, FROST_COLOR, 5, 160, { kind: 'shard', life: 0.35, size: 2, drag: 4 });
        world.particles.burst(e.x, e.y, '#e6f6ff', 3, 90, { kind: 'dot', life: 0.3, size: 1.4, drag: 3 });
        s.pierce--;
        if (s.pierce <= 0) {
          s.life = 0;
          break;
        }
      }
    }
    removeWhere(this.spikes, isSpikeDead);
  }

  private fire(world: World): void {
    const player = world.player;
    const target = world.findNearestEnemy(player.x, player.y, RANGE);
    const base = target
      ? Math.atan2(target.y - player.y, target.x - player.x)
      : Math.atan2(player.facing.y, player.facing.x);
    const count = levelValue(FROST_STATS.count, this.level);
    const pierce = levelValue(FROST_STATS.pierce, this.level);
    for (let i = 0; i < count; i++) {
      const a = base + (i - (count - 1) / 2) * SPREAD;
      const dirX = Math.cos(a);
      const dirY = Math.sin(a);
      this.spikes.push({
        x: player.x + dirX * (player.radius + LENGTH),
        y: player.y + dirY * (player.radius + LENGTH),
        dirX,
        dirY,
        life: LIFE,
        pierce,
        hit: new Set(),
      });
    }
    world.particles.burst(player.x, player.y, FROST_COLOR, 4, 120, { life: 0.2, size: 1.4 });
    world.audio.play('shoot');
  }

  override draw(ctx: CanvasRenderingContext2D): void {
    if (this.spikes.length === 0) return;
    ctx.save();
    const entryAlpha = ctx.globalAlpha;
    // 性能：拆为「辉光+冷雾（统一 lighter）」与「锥身（source-over）」两遍，避免逐根冰锥切换混合模式
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = HALF_WIDTH * 1.4;
    ctx.lineCap = 'round';
    for (const s of this.spikes) {
      const alpha = Math.min(1, s.life / 0.12);
      const bx = s.x - s.dirX * LENGTH;
      const by = s.y - s.dirY * LENGTH;
      drawGlow(ctx, FROST_COLOR, s.x - s.dirX * LENGTH * 0.35, s.y - s.dirY * LENGTH * 0.35, LENGTH * 0.75, entryAlpha * 0.55 * alpha);
      ctx.globalAlpha = entryAlpha;
      // 冷雾拖尾
      ctx.strokeStyle = rgba(FROST_COLOR, 0.3 * alpha);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - s.dirX * 18, by - s.dirY * 18);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = entryAlpha;

    for (const s of this.spikes) {
      const alpha = Math.min(1, s.life / 0.12);
      // 锥身：尖端 → 两翼 → 尾部内凹，冰白高光沿中线
      ctx.save();
      ctx.globalAlpha = entryAlpha * alpha;
      ctx.translate(s.x, s.y);
      ctx.rotate(Math.atan2(s.dirY, s.dirX));
      ctx.fillStyle = rgba('#d8f1ff', 0.9);
      ctx.strokeStyle = FROST_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-LENGTH * 0.7, -HALF_WIDTH);
      ctx.lineTo(-LENGTH, -HALF_WIDTH * 0.4);
      ctx.lineTo(-LENGTH * 0.88, 0);
      ctx.lineTo(-LENGTH, HALF_WIDTH * 0.4);
      ctx.lineTo(-LENGTH * 0.7, HALF_WIDTH);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(-2, 0);
      ctx.lineTo(-LENGTH * 0.75, 0);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
}

/** 敌人圆与冰锥线段（锥尖 → 锥尾）的距离判定 */
function hitsSpike(s: Spike, e: Enemy): boolean {
  // 投影到线段上：t ∈ [0, LENGTH]，从锥尖沿反方向
  const px = e.x - s.x;
  const py = e.y - s.y;
  const t = Math.max(0, Math.min(LENGTH, -(px * s.dirX + py * s.dirY)));
  const qx = s.x - s.dirX * t;
  const qy = s.y - s.dirY * t;
  const r = e.radius + HALF_WIDTH;
  const dx = e.x - qx;
  const dy = e.y - qy;
  return dx * dx + dy * dy <= r * r;
}
