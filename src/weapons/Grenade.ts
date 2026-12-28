import type { Enemy } from '../entities/Enemy';
import { levelValue, randRange, removeWhere, TAU } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { drawGlow } from '../render/glow';
import { applyBurn, damageEnemy } from '../systems/Combat';
import { CooldownWeapon, MAX_WEAPON_LEVEL, type StatLabel, type StatTable, type WeaponId } from './Weapon';

type GrenadeStat = 'damage' | 'count' | 'radius';

export const GRENADE_STATS: StatTable<GrenadeStat> = {
  damage: [20, 26, 32, 40, 50],
  count: [1, 1, 2, 2, 3],
  radius: [55, 65, 75, 85, 95],
};

export const GRENADE_LABELS: Readonly<Record<GrenadeStat, StatLabel>> = {
  damage: { label: '伤害' },
  count: { label: '爆弹数' },
  radius: { label: '爆炸半径' },
};

export const GRENADE_COLOR = '#d9b26a';
export const GRENADE_PRIME_COLOR = '#ffd98a';
export const GRENADE_PRIME = {
  extraCount: 1,
  cooldownMul: 0.78,
  radiusMul: 1.18,
  clusterCount: 3,
  clusterRadiusMul: 0.65,
  clusterDmgMul: 0.55,
} as const;

const COOLDOWN = 2.4;
/** 索敌范围：只向近距离的敌人抛射 */
const RANGE = 340;
/** 候选目标数量，从中随机挑选 */
const CANDIDATES = 8;
/** 飞行时长与抛物线最高点 */
const FLIGHT_TIME = 0.6;
const ARC_HEIGHT = 70;
const KNOCKBACK = 260;
/** 同一轮多枚榴弹的出手间隔 */
const VOLLEY_GAP = 0.12;

interface Shell {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  t: number;
  spin: number;
}

/** 破片榴弹：向附近随机敌人抛出榴弹，落地小范围爆炸并击退；prime=true 进化为「集束榴弹」 */
export class Grenade extends CooldownWeapon {
  override readonly id: WeaponId;
  // v1.8.0：整轮等待可由替换轴承和醒炉钟清空
  protected override cooldown = 1;
  private queued = 0;
  private volleyTimer = 0;
  private readonly shells: Shell[] = [];
  private readonly targets: Enemy[] = [];
  private readonly scratch: Enemy[] = [];

  constructor(private readonly prime = false) {
    super();
    this.id = prime ? 'grenade_prime' : 'grenade';
    if (prime) this.level = MAX_WEAPON_LEVEL;
  }

  override deactivate(): void {
    this.shells.length = 0;
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    // v1.8.0：空场只等待索敌，不影响在途榴弹
    if (this.advanceCooldown(dt) && this.queued === 0) {
      if (!world.findNearestEnemy(player.x, player.y, RANGE)) {
        this.retryAfter(0.15); // 没有目标时短间隔重试
      } else {
        this.queued = levelValue(GRENADE_STATS.count, this.level) + (this.prime ? GRENADE_PRIME.extraCount : 0);
        this.volleyTimer = 0;
        this.cooldown = COOLDOWN * (this.prime ? GRENADE_PRIME.cooldownMul : 1) * player.mods.cooldownMul;
      }
    }

    if (this.queued > 0) {
      this.volleyTimer -= dt;
      if (this.volleyTimer <= 0) {
        this.volleyTimer = VOLLEY_GAP;
        this.queued--;
        this.throwShell(world);
      }
    }

    for (const s of this.shells) {
      s.t += dt / FLIGHT_TIME;
      if (s.t >= 1) this.explode(world, s);
    }
    removeWhere(this.shells, (s) => s.t >= 1);
  }

  private throwShell(world: World): void {
    const player = world.player;
    world.nearestEnemies(player.x, player.y, RANGE, CANDIDATES, this.targets);
    const target = this.targets[Math.floor(Math.random() * this.targets.length)];
    if (!target) return;
    this.shells.push({
      sx: player.x,
      sy: player.y,
      // 落点带少许散布
      tx: target.x + randRange(-12, 12),
      ty: target.y + randRange(-12, 12),
      t: 0,
      spin: randRange(-12, 12),
    });
    world.audio.play('shoot');
  }

  private explode(world: World, s: Shell): void {
    const color = this.prime ? GRENADE_PRIME_COLOR : GRENADE_COLOR;
    const radius = levelValue(GRENADE_STATS.radius, this.level) * (this.prime ? GRENADE_PRIME.radiusMul : 1) * world.player.mods.areaMul * world.player.mods.zoneAreaMul; // v1.2 道具：区域范围
    const damage = levelValue(GRENADE_STATS.damage, this.level);
    for (const e of world.enemiesNear(s.tx, s.ty, radius, this.scratch)) {
      const dx = e.x - s.tx;
      const dy = e.y - s.ty;
      const d = Math.hypot(dx, dy) || 1;
      damageEnemy(world, e, damage, dx / d, dy / d, KNOCKBACK, { weapon: this.id });
      if (this.prime) applyBurn(e, damage * 0.3, world);
    }
    world.camera.shake(this.prime ? 0.16 : 0.12);
    world.audio.play('boom');
    world.particles.burst(s.tx, s.ty, color, this.prime ? 20 : 16, radius * 5, { life: 0.4, size: 2 });
    world.particles.burst(s.tx, s.ty, '#ffc977', 6, 140, { kind: 'dot', life: 0.5, size: 3, drag: 3 });
    world.particles.ring(s.tx, s.ty, color, radius, 0.3, this.prime ? 5 : 4);

    // 超构进化「集束榴弹」：主爆后向四周散落 3 枚子母破片二次引爆
    if (this.prime) {
      const subR = radius * GRENADE_PRIME.clusterRadiusMul;
      const subDmg = damage * GRENADE_PRIME.clusterDmgMul;
      for (let i = 0; i < GRENADE_PRIME.clusterCount; i++) {
        const a = (i / GRENADE_PRIME.clusterCount) * TAU + randRange(-0.3, 0.3);
        const cx = s.tx + Math.cos(a) * (radius * 0.72);
        const cy = s.ty + Math.sin(a) * (radius * 0.72);
        for (const e of world.enemiesNear(cx, cy, subR, this.scratch)) {
          const dx = e.x - cx;
          const dy = e.y - cy;
          const d = Math.hypot(dx, dy) || 1;
          damageEnemy(world, e, subDmg, dx / d, dy / d, KNOCKBACK * 0.5, { weapon: this.id });
        }
        world.particles.ring(cx, cy, '#ff8a3d', subR, 0.25, 3);
      }
    }
  }

  override draw(ctx: CanvasRenderingContext2D): void {
    const color = this.prime ? GRENADE_PRIME_COLOR : GRENADE_COLOR;
    for (const s of this.shells) {
      const x = s.sx + (s.tx - s.sx) * s.t;
      const gy = s.sy + (s.ty - s.sy) * s.t;
      const h = Math.sin(s.t * Math.PI) * ARC_HEIGHT;
      // 地面阴影 + 落点提示
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(x, gy, 6, 3, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(color, 0.25 * s.t);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(s.tx, s.ty, 10 + 6 * s.t, 0, TAU);
      ctx.stroke();

      // 弹体：带引信火花的小圆壳
      const y = gy - h;
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, color, x, y, 14, 0.7);
      ctx.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(s.t * s.spin);
      ctx.fillStyle = '#3a3024';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, this.prime ? 6 : 5, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffc977';
      ctx.fillRect(-1, -8, 2, 3);
      ctx.restore();
    }
  }
}
