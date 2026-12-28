import type { Enemy } from '../entities/Enemy';
import { levelValue, TAU } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { drawEffectGlow } from '../render/effectSprites';
import { damageEnemy } from '../systems/Combat';
import { MAX_WEAPON_LEVEL, Weapon, type StatLabel, type StatTable, type WeaponId, type WeaponLayer } from './Weapon';

type ThornsStat = 'damage' | 'radius';

export const THORNS_STATS: StatTable<ThornsStat> = {
  damage: [3, 4, 5, 7, 9],
  radius: [68, 76, 86, 98, 112],
};

export const THORNS_LABELS: Readonly<Record<ThornsStat, StatLabel>> = {
  damage: { label: '伤害' },
  radius: { label: '半径' },
};

export const THORNS_COLOR = '#c2413a';
export const THORNS_PRIME_COLOR = '#ff6b4a';
export const THORNS_PRIME = {
  radiusMul: 1.3,
  damageMul: 1.5,
  slowMul: 0.7,
  healPulse: 1,
} as const;

/** 区内敌人的结算间隔 */
const TICK = 0.5;
/** 区内减速：移速 ×0.85（与霜牙减速取更强者，不叠乘） */
export const THORNS_SLOW_MUL = 0.85;
/** 离开领域后减速的残留时长（每帧在区内都会刷新） */
const SLOW_LINGER = 0.15;
const KNOCKBACK = 0;
/** 地面尖刺的缓转速度（弧度/秒） */
const SPIN = 0.35;
/** 地面晕染渐变缓存：单位圆坐标系（内半径 0.35 → 外半径 1），按绘制上下文建一次 */
let groundGrad: CanvasGradient | null = null;
let groundGradCtx: CanvasRenderingContext2D | null = null;
/** 每次结算最多为多少个敌人冒火花（防止大群时粒子爆量） */
const MAX_SPARKS = 12;

/** 荆棘领域：以玩家为圆心的跟随尖刺区，区内敌人持续受伤并减速；prime=true 进化为「荆棘铁壁」 */
export class Thorns extends Weapon {
  override readonly id: WeaponId;
  override readonly layer: WeaponLayer = 'under';
  private tick = TICK;
  private angle = 0;
  /** 结算瞬间的脉冲亮度，用于视觉反馈 */
  private pulse = 0;
  private readonly scratch: Enemy[] = [];

  constructor(private readonly prime = false) {
    super();
    this.id = prime ? 'thorns_prime' : 'thorns';
    if (prime) this.level = MAX_WEAPON_LEVEL;
  }

  override deactivate(): void {
    this.pulse = 0;
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    const radius = levelValue(THORNS_STATS.radius, this.level) * (this.prime ? THORNS_PRIME.radiusMul : 1) * player.mods.areaMul;
    this.angle = (this.angle + SPIN * dt) % TAU;
    this.pulse = Math.max(0, this.pulse - dt * 4);

    const slowMul = this.prime ? THORNS_PRIME.slowMul : THORNS_SLOW_MUL;
    const inside = world.enemiesNear(player.x, player.y, radius, this.scratch);
    for (const e of inside) {
      e.snareMul = Math.min(e.snareMul, slowMul);
      e.snareTime = Math.max(e.snareTime, SLOW_LINGER);
    }

    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = TICK * player.mods.cooldownMul;
    if (inside.length === 0) return;
    this.pulse = 1;
    const damage = levelValue(THORNS_STATS.damage, this.level) * (this.prime ? THORNS_PRIME.damageMul : 1) * player.mods.thornsMul; // v1.2 道具：荆棘伤害
    let sparks = 0;
    let struck = 0;
    // inside 是本武器私有的 scratch，结算中击杀敌人不会改动它
    for (const e of inside) {
      if (e.dead) continue;
      struck++;
      if (sparks++ < MAX_SPARKS) {
        world.particles.burst(e.x, e.y + e.radius * 0.6, this.prime ? THORNS_PRIME_COLOR : '#ff7a3d', 3, 90, { life: 0.22, size: 1.3 });
      }
      damageEnemy(world, e, damage, 0, 0, KNOCKBACK, { weapon: this.id });
    }
    // 超构进化「荆棘铁壁」：单跳命中 ≥3 只虫时汲取微量生机回复自身
    if (this.prime && struck >= 3) player.heal(THORNS_PRIME.healPulse, true);
  }

  override draw(ctx: CanvasRenderingContext2D, world: World): void {
    const player = world.player;
    if (player.dead) return;
    const color = this.prime ? THORNS_PRIME_COLOR : THORNS_COLOR;
    const radius = levelValue(THORNS_STATS.radius, this.level) * (this.prime ? THORNS_PRIME.radiusMul : 1) * player.mods.areaMul;
    const { x, y } = player;
    // v1.6.1：焦裂地面贴图（暗红）垫在原来的渐变之下；贴图没就绪时不画
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = this.prime ? 0.6 : 0.5;
    drawEffectGlow(ctx, 'zone', color, x, y, radius * 1.12);
    ctx.restore();

    // 底色：中心透明、边缘暗红的地面晕染（缓存渐变 + scale(radius)，强度走 globalAlpha）
    if (!groundGrad || groundGradCtx !== ctx) {
      const grad = ctx.createRadialGradient(0, 0, 0.35, 0, 0, 1);
      grad.addColorStop(0, rgba(THORNS_COLOR, 0));
      grad.addColorStop(1, rgba(THORNS_COLOR, 1));
      groundGrad = grad;
      groundGradCtx = ctx;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(radius, radius);
    ctx.globalAlpha *= 0.14 + this.pulse * 0.1;
    ctx.fillStyle = groundGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, TAU);
    ctx.fill();
    ctx.restore();

    // 路径点在添加时已按当时的变换落定，restore 后直接描同一条圆周（线宽不受 scale 影响）
    ctx.strokeStyle = rgba(color, 0.35 + this.pulse * 0.3);
    ctx.lineWidth = this.prime ? 2 : 1.5;
    ctx.stroke();

    // 外圈尖刺：沿圆周朝外，数量随半径增加
    const outer = Math.round(radius / 7);
    ctx.fillStyle = rgba(this.prime ? '#9e2a1c' : '#7a1f1c', 0.55 + this.pulse * 0.25);
    ctx.beginPath();
    for (let i = 0; i < outer; i++) {
      const a = this.angle + (i / outer) * TAU;
      const len = i % 2 === 0 ? 11 : 7;
      spikePath(ctx, x, y, a, radius - 4, len, 0.06);
    }
    ctx.fill();

    // 内圈稀疏小刺：反向缓转，增加层次
    const inner = Math.round(radius / 14);
    ctx.fillStyle = rgba(color, 0.3 + this.pulse * 0.2);
    ctx.beginPath();
    for (let i = 0; i < inner; i++) {
      const a = -this.angle * 1.4 + ((i + 0.5) / inner) * TAU;
      spikePath(ctx, x, y, a, radius * 0.62, 6, 0.09);
    }
    ctx.fill();
  }
}

/** 在半径 base 处添加一根朝外的三角尖刺子路径（halfAngle 为刺根宽度对应的半角） */
function spikePath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  a: number,
  base: number,
  len: number,
  halfAngle: number,
): void {
  ctx.moveTo(cx + Math.cos(a - halfAngle) * base, cy + Math.sin(a - halfAngle) * base);
  ctx.lineTo(cx + Math.cos(a) * (base + len), cy + Math.sin(a) * (base + len));
  ctx.lineTo(cx + Math.cos(a + halfAngle) * base, cy + Math.sin(a + halfAngle) * base);
  ctx.closePath();
}
