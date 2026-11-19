import { easeOutCubic, randRange, TAU } from '../game/math';
import { drawGlow } from './glow';

/**
 * 粒子类型：
 * - spark：沿速度方向拉长的线段火花
 * - dot：带辉光的小圆点（余烬）
 * - ring：扩散的冲击环
 * - shard：翻滚的三角碎片（敌人死亡碎裂），正常混合，保留体色
 * - dust：脚下扬起的暗色灰尘，正常混合，逐渐变大变淡
 */
export type ParticleKind = 'spark' | 'dot' | 'ring' | 'shard' | 'dust';

interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  /** spark/dot：粗细；ring：最终半径 */
  size: number;
  color: string;
  /** 速度阻尼 */
  drag: number;
  /** shard：角速度（弧度/秒）；其余类型为 0 */
  spin: number;
}

export interface BurstOptions {
  kind?: ParticleKind;
  life?: number;
  size?: number;
  drag?: number;
}

/** 对象池化的粒子系统，超过上限时丢弃新粒子 */
export class ParticleSystem {
  private readonly items: Particle[] = [];
  private readonly pool: Particle[] = [];

  constructor(private readonly max: number) {}

  get count(): number {
    return this.items.length;
  }

  emit(
    kind: ParticleKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    size: number,
    color: string,
    drag = 3,
  ): void {
    if (this.items.length >= this.max) return;
    const p = this.pool.pop() ?? ({} as Particle);
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = life;
    p.maxLife = life;
    p.size = size;
    p.color = color;
    p.drag = drag;
    p.spin = kind === 'shard' ? randRange(-16, 16) : 0;
    this.items.push(p);
  }

  /** 从一点向四周随机喷射 */
  burst(x: number, y: number, color: string, count: number, speed: number, opts: BurstOptions = {}): void {
    const kind = opts.kind ?? 'spark';
    const life = opts.life ?? 0.45;
    const size = opts.size ?? 2;
    const drag = opts.drag ?? 4;
    for (let i = 0; i < count; i++) {
      const a = randRange(0, TAU);
      const s = speed * randRange(0.3, 1);
      this.emit(kind, x, y, Math.cos(a) * s, Math.sin(a) * s, life * randRange(0.6, 1.2), size * randRange(0.7, 1.3), color, drag);
    }
  }

  ring(x: number, y: number, color: string, radius: number, life = 0.35, width = 3): void {
    // ring 用 vx 字段存线宽，避免为少量类型扩展字段
    this.emit('ring', x, y, width, 0, life, radius, color, 0);
  }

  update(dt: number): void {
    const items = this.items;
    let w = 0;
    for (let i = 0; i < items.length; i++) {
      const p = items[i] as Particle;
      p.life -= dt;
      if (p.life <= 0) {
        this.pool.push(p);
        continue;
      }
      if (p.kind !== 'ring') {
        const decay = Math.exp(-p.drag * dt);
        p.vx *= decay;
        p.vy *= decay;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      items[w++] = p;
    }
    items.length = w;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    // 先画正常混合的实体碎屑（碎片/灰尘），再叠加发光类粒子
    let solid = false;
    for (const p of this.items) {
      const t = p.life / p.maxLife; // 1 → 0
      if (p.kind === 'shard') {
        const a = Math.atan2(p.vy, p.vx) + p.spin * (p.maxLife - p.life);
        const s = p.size;
        const c = Math.cos(a) * s;
        const n = Math.sin(a) * s;
        ctx.globalAlpha = Math.min(1, t * 2);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(p.x + c, p.y + n);
        ctx.lineTo(p.x - c * 0.6 - n * 0.7, p.y - n * 0.6 + c * 0.7);
        ctx.lineTo(p.x - c * 0.6 + n * 0.5, p.y - n * 0.6 - c * 0.5);
        ctx.fill();
        solid = true;
      } else if (p.kind === 'dust') {
        ctx.globalAlpha = t * 0.45;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - t * 0.6), 0, TAU);
        ctx.fill();
        solid = true;
      }
    }
    if (solid) ctx.globalAlpha = 1;

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const p of this.items) {
      const t = p.life / p.maxLife; // 1 → 0
      switch (p.kind) {
        case 'spark': {
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = Math.min(1, t * 1.5);
          ctx.lineWidth = p.size * t + 0.5;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          ctx.stroke();
          break;
        }
        case 'dot':
          drawGlow(ctx, p.color, p.x, p.y, p.size * 3 * (0.4 + t * 0.6), t);
          break;
        case 'ring': {
          const r = p.size * easeOutCubic(1 - t);
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = t;
          ctx.lineWidth = p.vx * t + 0.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, TAU);
          ctx.stroke();
          break;
        }
        default:
          break;
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  clear(): void {
    for (const p of this.items) this.pool.push(p);
    this.items.length = 0;
  }
}
