import type { Enemy } from '../entities/Enemy';
import { levelValue, removeWhere, TAU } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { canHitEnemy, damageEnemy } from '../systems/Combat';
import { onNovaEnd } from '../systems/PassiveHooks';
import { CooldownWeapon, type StatLabel, type StatTable, type WeaponLayer } from './Weapon';

type NovaStat = 'damage' | 'radius' | 'cooldown';

export const NOVA_STATS: StatTable<NovaStat> = {
  damage: [16, 22, 28, 36, 48],
  radius: [120, 140, 165, 190, 230],
  cooldown: [3.2, 2.9, 2.6, 2.3, 1.9],
};

export const NOVA_LABELS: Readonly<Record<NovaStat, StatLabel>> = {
  damage: { label: '伤害' },
  radius: { label: '范围' },
  cooldown: { label: '冷却', unit: 's', decimals: 1 },
};

export const NOVA_COLOR = '#ffb347';

/** 冲击波扩散速度（像素/秒） */
const EXPAND_SPEED = 540;
const KNOCKBACK = 380;
/** 到达最大半径后的淡出时长 */
const FADE_TIME = 0.18;
/** 内部填充渐变缓存：单位圆坐标系（内半径 0.6 → 外半径 1），按绘制上下文建一次 */
let fillGrad: CanvasGradient | null = null;
let fillGradCtx: CanvasRenderingContext2D | null = null;

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  damage: number;
  fade: number;
  readonly hit: Set<Enemy>;
  /** 已结算过「恰好命中一个」（脉搏校准器 P26） */
  counted: boolean;
}

/** 烬灭新星：周期性以玩家为中心释放扩散冲击波，造成伤害并强力击退 */
export class Nova extends CooldownWeapon {
  override readonly id = 'nova' as const;
  override readonly layer: WeaponLayer = 'under';
  // v1.8.0：整轮等待可由替换轴承和醒炉钟清空
  protected override cooldown = 1;
  /** A3 回响洞：脉冲计数 */
  private pulseCount = 0;
  private readonly waves: Shockwave[] = [];
  private readonly scratch: Enemy[] = [];

  override deactivate(): void {
    this.waves.length = 0;
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    this.cooldown -= dt;
    if (this.cooldown <= 0) {
      this.cooldown = levelValue(NOVA_STATS.cooldown, this.level) * player.mods.cooldownMul;
      this.waves.push({
        x: player.x,
        y: player.y,
        r: 0,
        maxR: levelValue(NOVA_STATS.radius, this.level) * world.player.mods.areaMul,
        damage: levelValue(NOVA_STATS.damage, this.level),
        fade: FADE_TIME,
        hit: new Set(),
        counted: false,
      });
      // A3 回响洞：每第 8 次脉冲追加一发 30% 伤害的回声
      const a3 = world.base('A3');
      if (a3 > 0) {
        this.pulseCount = (this.pulseCount + 1) % 8;
        if (this.pulseCount === 0) {
          const w0 = this.waves[this.waves.length - 1];
          if (w0) this.waves.push({ x: w0.x, y: w0.y, r: 0, maxR: w0.maxR * 0.7, damage: w0.damage * 0.3, fade: w0.fade, hit: new Set(), counted: true });
        }
      }
      world.camera.shake(0.12);
      world.audio.play('nova');
      world.particles.burst(player.x, player.y, NOVA_COLOR, 18, 380, { life: 0.4 });
    }

    for (const w of this.waves) {
      if (w.r < w.maxR) {
        w.r = Math.min(w.maxR, w.r + EXPAND_SPEED * dt);
        for (const e of world.enemiesNear(w.x, w.y, w.r, this.scratch)) {
          // v1.8.0：连锁先击杀的目标不占脉冲命中数
          if (w.hit.has(e) || !canHitEnemy(e)) continue;
          const dx = e.x - w.x;
          const dy = e.y - w.y;
          const d = Math.hypot(dx, dy) || 1;
          if (damageEnemy(world, e, w.damage, dx / d, dy / d, KNOCKBACK, { weapon: this.id }) > 0) w.hit.add(e);
        }
      } else {
        if (!w.counted) {
          w.counted = true;
          // v1.8.0：手写和目录脉冲共用独立目标计数
          onNovaEnd(world, this, levelValue(NOVA_STATS.cooldown, this.level), w.hit.size);
        }
        w.fade -= dt;
      }
    }
    removeWhere(this.waves, (w) => w.fade <= 0);
  }

  override draw(ctx: CanvasRenderingContext2D): void {
    ctx.globalCompositeOperation = 'lighter';
    for (const w of this.waves) {
      const alpha = w.r < w.maxR ? 1 : w.fade / FADE_TIME;
      const progress = w.r / w.maxR;
      // 内部填充：越往外越淡（缓存渐变 + scale(r)，强度走 globalAlpha）
      if (!fillGrad || fillGradCtx !== ctx) {
        const grad = ctx.createRadialGradient(0, 0, 0.6, 0, 0, 1);
        grad.addColorStop(0, rgba(NOVA_COLOR, 0));
        grad.addColorStop(1, rgba(NOVA_COLOR, 0.25));
        fillGrad = grad;
        fillGradCtx = ctx;
      }
      ctx.save();
      ctx.translate(w.x, w.y);
      ctx.scale(w.r, w.r);
      ctx.globalAlpha *= alpha * (1 - progress * 0.5);
      ctx.fillStyle = fillGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, TAU);
      ctx.fill();
      ctx.restore();
      // 外环（restore 后描同一条圆周，线宽不受 scale 影响）
      ctx.strokeStyle = rgba('#ffc977', 0.9 * alpha);
      ctx.lineWidth = 4 * (1 - progress) + 1.5;
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
