import type { Enemy } from '../entities/Enemy';
import { levelValue, removeWhere, TAU } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { damageEnemy } from '../systems/Combat';
import { Weapon, type StatLabel, type StatTable, type WeaponLayer } from './Weapon';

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

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  damage: number;
  fade: number;
  readonly hit: Set<Enemy>;
}

/** 烬灭新星：周期性以玩家为中心释放扩散冲击波，造成伤害并强力击退 */
export class Nova extends Weapon {
  override readonly id = 'nova' as const;
  override readonly layer: WeaponLayer = 'under';
  private cooldown = 1;
  private readonly waves: Shockwave[] = [];
  private readonly scratch: Enemy[] = [];

  override update(dt: number, world: World): void {
    const player = world.player;
    this.cooldown -= dt;
    if (this.cooldown <= 0) {
      this.cooldown = levelValue(NOVA_STATS.cooldown, this.level) * player.mods.cooldownMul;
      this.waves.push({
        x: player.x,
        y: player.y,
        r: 0,
        maxR: levelValue(NOVA_STATS.radius, this.level),
        damage: levelValue(NOVA_STATS.damage, this.level),
        fade: FADE_TIME,
        hit: new Set(),
      });
      world.camera.shake(0.12);
      world.audio.play('nova');
      world.particles.burst(player.x, player.y, NOVA_COLOR, 18, 380, { life: 0.4 });
    }

    for (const w of this.waves) {
      if (w.r < w.maxR) {
        w.r = Math.min(w.maxR, w.r + EXPAND_SPEED * dt);
        for (const e of world.enemiesNear(w.x, w.y, w.r, this.scratch)) {
          if (w.hit.has(e)) continue;
          w.hit.add(e);
          const dx = e.x - w.x;
          const dy = e.y - w.y;
          const d = Math.hypot(dx, dy) || 1;
          damageEnemy(world, e, w.damage, dx / d, dy / d, KNOCKBACK);
        }
      } else {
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
      // 内部填充：越往外越淡
      const grad = ctx.createRadialGradient(w.x, w.y, w.r * 0.6, w.x, w.y, w.r);
      grad.addColorStop(0, rgba(NOVA_COLOR, 0));
      grad.addColorStop(1, rgba(NOVA_COLOR, 0.25 * alpha * (1 - progress * 0.5)));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, TAU);
      ctx.fill();
      // 外环
      ctx.strokeStyle = rgba('#ffc977', 0.9 * alpha);
      ctx.lineWidth = 4 * (1 - progress) + 1.5;
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
