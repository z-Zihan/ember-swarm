import type { Enemy } from '../entities/Enemy';
import { Projectile } from '../entities/Projectile';
import { resolveBulletLook } from '../render/bulletLook';
import { levelValue, randInt, randRange } from '../game/math';
import type { World } from '../game/World';
import { MAX_WEAPON_LEVEL, CooldownWeapon, type StatLabel, type StatTable, type WeaponId } from './Weapon';

type MissileStat = 'damage' | 'count' | 'pierce' | 'cooldown';

export const MISSILE_STATS: StatTable<MissileStat> = {
  // v0.7：开局手感——射速翻倍 + 自带穿透，前两分钟能一线打穿一排余烬虫
  // v1.2.0 平衡：满配纸面 DPS 原为 22/56/76/158/325，是同稀有度目录飞弹预算（14/22/34/47/62）的 1.6~5.2 倍，
  // 且 3 分钟内玩家约 10 级、飞弹已满级；单发伤害下调 25%~30%（原 12/14/17/21/26）。
  // v1.3.1 平衡：Lv5 单发 19→11（单体 DPS 237.5→137.5），保留穿透清群优势但不再碾压目录武器
  damage: [8, 9, 10, 10, 11],
  count: [1, 2, 2, 3, 4],
  pierce: [2, 2, 3, 3, 4],
  cooldown: [0.55, 0.5, 0.45, 0.4, 0.32],
};

export const MISSILE_LABELS: Readonly<Record<MissileStat, StatLabel>> = {
  damage: { label: '伤害' },
  count: { label: '飞弹数' },
  pierce: { label: '穿透' },
  cooldown: { label: '冷却', unit: 's', decimals: 2 },
};

export const MISSILE_COLOR = '#ffb454'; // v1.0.8：原来是米白 #e8e4da，开场子弹一片白

const SPEED = 440;
const LIFE = 1.5;
/** 索敌范围 */
const RANGE = 520;
/** 追踪转弯率（弧度/秒）。v1.2.0：子弹默认直线飞行，这里的满值只在装了被动「追踪仪」后按 homingMul 恢复（0 = 不转向） */
const TURN_RATE = 7;
/** 子弹默认直线飞行时的瞄准散布（弧度）；有追踪时放大散布，靠转弯收回来 */
const SPREAD_STRAIGHT = 0.08;
const SPREAD_HOMING = 0.35;
const RADIUS = 6;
const KNOCKBACK = 90;
/** 同一轮多发飞弹之间的发射间隔，形成连射节奏 */
const VOLLEY_GAP = 0.06;

/** 箭雨风暴（余烬飞弹进化）：高密扇形齐射，单体 Boss DPS 稳超 Lv5（修复原 0.85× 造成 -23.6% 负提升陷阱） */
export const MISSILE_PRIME = {
  /** 每轮齐射发数（含两端） */
  countMin: 7,
  countMax: 8,
  /** 单发伤害相对满级 11 的倍率（≥1.0，保障进化正收益） */
  damageMul: 1.0,
  /** 扇形总张角（弧度） */
  fanArc: 1.15,
  /** 冷却（秒，仍受冷却倍率影响） */
  cooldown: 0.54,
} as const;

/** 箭雨风暴配色：淡金 */
export const MISSILE_PRIME_COLOR = '#ffd98a';

/** 余烬飞弹：瞄准最近的敌人发射飞弹（默认直线飞行；装了被动「追踪仪」后才会转向追踪）；prime=true 时为进化形态「箭雨风暴」 */
export class MagicMissile extends CooldownWeapon {
  override readonly id: WeaponId;
  // v1.8.0：整轮等待可由替换轴承和醒炉钟清空
  protected override cooldown = 0.4;
  /** 当前轮次剩余待发射的飞弹 */
  private queued = 0;
  private volleyTimer = 0;
  private readonly targets: Enemy[] = [];

  constructor(private readonly prime = false) {
    super();
    this.id = prime ? 'missile_prime' : 'missile';
    if (prime) this.level = MAX_WEAPON_LEVEL;
  }

  override deactivate(): void {
    this.queued = 0;
    this.volleyTimer = 0;
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    // v1.8.0：飞弹和进化共用索敌间隔，已排队的连发照常推进
    const ready = this.advanceCooldown(dt);
    if (this.prime) {
      if (ready) this.updatePrime(world);
      return;
    }

    if (this.queued === 0 && ready) {
      world.nearestEnemies(player.x, player.y, RANGE, levelValue(MISSILE_STATS.count, this.level), this.targets);
      if (this.targets.length === 0) {
        this.retryAfter(); // 没有目标时短间隔重试
        return;
      }
      this.queued = levelValue(MISSILE_STATS.count, this.level);
      this.volleyTimer = 0;
      this.cooldown = levelValue(MISSILE_STATS.cooldown, this.level) * player.mods.cooldownMul;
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

  /** 箭雨风暴：冷却到点后朝最近敌人方向一次性扇形齐射，各发分配不同目标 */
  private updatePrime(world: World): void {
    const player = world.player;
    const count = randInt(MISSILE_PRIME.countMin, MISSILE_PRIME.countMax);
    world.nearestEnemies(player.x, player.y, RANGE, count, this.targets);
    if (this.targets.length === 0) {
      this.retryAfter();
      return;
    }
    this.cooldown = MISSILE_PRIME.cooldown * player.mods.cooldownMul;
    const first = this.targets[0] as Enemy;
    const center = Math.atan2(first.y - player.y, first.x - player.x);
    const damage = Math.round(levelValue(MISSILE_STATS.damage, this.level) * MISSILE_PRIME.damageMul);
    const pierce = levelValue(MISSILE_STATS.pierce, this.level);
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) - 0.5 : 0;
      world.projectiles.push(
        new Projectile({
          x: player.x,
          y: player.y,
          angle: center + t * MISSILE_PRIME.fanArc,
          speed: SPEED,
          damage,
          radius: RADIUS,
          life: LIFE,
          pierce,
          homingAssisted: player.mods.homingMul > 0,
          turnRate: TURN_RATE * player.mods.homingMul,
          color: MISSILE_PRIME_COLOR,
          knockback: KNOCKBACK,
          target: this.targets[i % this.targets.length] ?? null,
          visual: resolveBulletLook(MISSILE_PRIME_COLOR, 'missile', [], undefined, this.id),
          weapon: this.id,
        }),
      );
    }
    world.particles.burst(player.x, player.y, MISSILE_PRIME_COLOR, 8, 180, { life: 0.25, size: 1.8 });
    world.audio.play('shoot');
  }

  private fire(world: World, index: number): void {
    const player = world.player;
    // 目标按距离排序；多发时依次分配给不同目标，目标不足则循环
    const live = this.targets.filter((e) => !e.dead);
    const target = live.length > 0 ? (live[index % live.length] ?? null) : null;
    const baseAngle = target
      ? Math.atan2(target.y - player.y, target.x - player.x)
      : Math.atan2(player.facing.y, player.facing.x);
    const homing = player.mods.homingMul > 0;
    world.projectiles.push(
      new Projectile({
        x: player.x,
        y: player.y,
        angle: baseAngle + randRange(-1, 1) * (homing ? SPREAD_HOMING : SPREAD_STRAIGHT),
        speed: SPEED,
        damage: levelValue(MISSILE_STATS.damage, this.level),
        radius: RADIUS,
        life: LIFE,
        pierce: levelValue(MISSILE_STATS.pierce, this.level),
        homingAssisted: homing,
        turnRate: TURN_RATE * player.mods.homingMul,
        color: MISSILE_COLOR,
        knockback: KNOCKBACK,
        target,
        visual: resolveBulletLook(MISSILE_COLOR, 'missile', [], undefined, this.id),
          weapon: this.id,
      }),
    );
    world.particles.burst(player.x, player.y, MISSILE_COLOR, 3, 140, { life: 0.2, size: 1.5 });
    world.audio.play('shoot');
  }
}
