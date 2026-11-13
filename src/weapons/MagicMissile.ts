import type { Enemy } from '../entities/Enemy';
import { Projectile } from '../entities/Projectile';
import { levelValue, randRange } from '../game/math';
import type { World } from '../game/World';
import { Weapon, type StatLabel, type StatTable } from './Weapon';

type MissileStat = 'damage' | 'count' | 'pierce' | 'cooldown';

export const MISSILE_STATS: StatTable<MissileStat> = {
  damage: [10, 12, 15, 18, 23],
  count: [1, 2, 2, 3, 4],
  pierce: [1, 1, 2, 2, 3],
  cooldown: [1.0, 0.9, 0.8, 0.7, 0.55],
};

export const MISSILE_LABELS: Readonly<Record<MissileStat, StatLabel>> = {
  damage: { label: '伤害' },
  count: { label: '飞弹数' },
  pierce: { label: '穿透' },
  cooldown: { label: '冷却', unit: 's', decimals: 2 },
};

export const MISSILE_COLOR = '#e8e4da';

const SPEED = 440;
const LIFE = 1.5;
/** 索敌范围 */
const RANGE = 520;
const TURN_RATE = 7;
const RADIUS = 6;
const KNOCKBACK = 90;
/** 同一轮多发飞弹之间的发射间隔，形成连射节奏 */
const VOLLEY_GAP = 0.06;

/** 余烬飞弹：自动锁定最近的敌人，发射追踪飞弹 */
export class MagicMissile extends Weapon {
  override readonly id = 'missile' as const;
  private cooldown = 0.4;
  /** 当前轮次剩余待发射的飞弹 */
  private queued = 0;
  private volleyTimer = 0;
  private readonly targets: Enemy[] = [];

  override update(dt: number, world: World): void {
    const player = world.player;
    this.cooldown -= dt;

    if (this.queued === 0 && this.cooldown <= 0) {
      world.nearestEnemies(player.x, player.y, RANGE, levelValue(MISSILE_STATS.count, this.level), this.targets);
      if (this.targets.length === 0) {
        this.cooldown = 0.1; // 没有目标时短间隔重试
        return;
      }
      this.queued = levelValue(MISSILE_STATS.count, this.level);
      this.volleyTimer = 0;
      this.cooldown = levelValue(MISSILE_STATS.cooldown, this.level) * player.cooldownMul;
    }

    if (this.queued > 0) {
      this.volleyTimer -= dt;
      if (this.volleyTimer <= 0) {
        this.volleyTimer = VOLLEY_GAP;
        const index = levelValue(MISSILE_STATS.count, this.level) - this.queued;
        this.queued--;
        this.fire(world, index);
      }
    }
  }

  private fire(world: World, index: number): void {
    const player = world.player;
    // 目标按距离排序；多发时依次分配给不同目标，目标不足则循环
    const live = this.targets.filter((e) => !e.dead);
    const target = live.length > 0 ? (live[index % live.length] ?? null) : null;
    const baseAngle = target
      ? Math.atan2(target.y - player.y, target.x - player.x)
      : Math.atan2(player.facing.y, player.facing.x);
    world.projectiles.push(
      new Projectile({
        x: player.x,
        y: player.y,
        angle: baseAngle + randRange(-0.35, 0.35),
        speed: SPEED,
        damage: levelValue(MISSILE_STATS.damage, this.level),
        radius: RADIUS,
        life: LIFE,
        pierce: levelValue(MISSILE_STATS.pierce, this.level),
        turnRate: TURN_RATE,
        color: MISSILE_COLOR,
        knockback: KNOCKBACK,
        target,
      }),
    );
    world.particles.burst(player.x, player.y, MISSILE_COLOR, 3, 140, { life: 0.2, size: 1.5 });
    world.audio.play('shoot');
  }
}
