import { easeOutCubic, randRange, TAU } from '../game/math';
import { drawGlow } from './glow';
import { drawEffectGlow, drawEffectSolid } from './effectSprites';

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
  friendly: boolean;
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
  friendly?: boolean;
  kind?: ParticleKind;
  life?: number;
  size?: number;
  drag?: number;
}

/** 视野外粒子的保守包围半径（dot 辉光 / spark 拖尾 / shard 都远小于它） */
const CULL_PAD = 24;

/**
 * 对象池化的粒子系统。
 * - 超过上限时丢弃新粒子；ring（冲击环）是玩法提示（尖叫召唤圈、治疗脉冲、母巢弹幕前摇、撤离圈），
 *   满载时改为替换最旧的非 ring 粒子，保证绝不丢失
 * - 视口剔除：视野外的粒子只计寿命、不推进运动、不绘制（视野由 World 每子步按相机设置）
 * - spark / shard 仍逐颗绘制：实测（Chrome，最坏场景 1800 粒子）按颜色×alpha 分桶合并 path
 *   的 CPU 记录耗时是逐颗绘制的 2~4 倍，GPU 侧在 20 倍火花量下也无瓶颈，合批无收益故未采用
 */
export class ParticleSystem {
  // v1.8.0：生成时标明武器来源，复用粒子也重新赋值。敌方预警和暴击保留原亮度。
  weaponEffects = false;
  private readonly items: Particle[] = [];
  private readonly pool: Particle[] = [];
  /** 最旧非 ring 粒子的查找起点（items[0..hint) 全是 ring），满载替换时用 */
  private evictHint = 0;

  // 视口（世界坐标），默认无限大：未设置视野时不剔除
  private viewL = -Infinity;
  private viewT = -Infinity;
  private viewR = Infinity;
  private viewB = Infinity;

  private maxLimit: number;

  constructor(private readonly max: number) {
    this.maxLimit = max;
  }

  /** 按当前性能档位动态调节粒子上限（0 正常 / 1 降为 600 / 2 降为 300） */
  setMax(limit: number): void {
    this.maxLimit = Math.max(50, Math.min(this.max, limit));
  }

  get count(): number {
    return this.items.length;
  }

  /** 设置视野矩形（世界坐标，已含边距） */
  setView(l: number, t: number, r: number, b: number): void {
    this.viewL = l;
    this.viewT = t;
    this.viewR = r;
    this.viewB = b;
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
    friendly = this.weaponEffects,
  ): void {
    let p: Particle;
    if (this.items.length >= this.maxLimit) {
      if (kind !== 'ring') return;
      const victim = this.oldestNonRing();
      if (victim < 0) return;
      // 原地替换：加色混合与顺序无关，ring 在第二遍统一绘制，位置不影响观感
      p = this.items[victim] as Particle;
    } else {
      p = this.pool.pop() ?? ({} as Particle);
      this.items.push(p);
    }
    p.kind = kind;
    p.friendly = friendly;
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
  }

  /** 最旧的非 ring 粒子下标（items 保持生成顺序），没有则 -1 */
  private oldestNonRing(): number {
    const items = this.items;
    for (let i = this.evictHint; i < items.length; i++) {
      if ((items[i] as Particle).kind !== 'ring') {
        // 替换后该位变成 ring，下次从下一位继续找
        this.evictHint = i + 1;
        return i;
      }
    }
    this.evictHint = items.length;
    return -1;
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
      this.emit(kind, x, y, Math.cos(a) * s, Math.sin(a) * s, life * randRange(0.6, 1.2), size * randRange(0.7, 1.3), color, drag, opts.friendly);
    }
  }

  ring(x: number, y: number, color: string, radius: number, life = 0.35, width = 3, friendly = this.weaponEffects): void {
    // ring 用 vx 字段存线宽，避免为少量类型扩展字段
    this.emit('ring', x, y, width, 0, life, radius, color, 0, friendly);
  }

  /** 粒子包围圆是否与视野相交（ring 按最终半径 + 线宽判定） */
  private inView(p: Particle): boolean {
    const r = p.kind === 'ring' ? p.size + p.vx : CULL_PAD;
    return p.x + r > this.viewL && p.x - r < this.viewR && p.y + r > this.viewT && p.y - r < this.viewB;
  }

  /** 低功耗：只推进寿命，不算运动（多子步时由 World 置真） */
  lowPower = false;

  update(dt: number): void {
    const items = this.items;
    let w = 0;
    // 粒子 drag 高度集中在 0/2/3/4 等少数常量，复用上一次 Math.exp 结果减少超越函数调用
    let lastDrag = -1;
    let lastDecay = 1;
    for (let i = 0; i < items.length; i++) {
      const p = items[i] as Particle;
      p.life -= dt;
      if (p.life <= 0) {
        this.pool.push(p);
        continue;
      }
      // 视野外：只计寿命，不推进运动
      if (!this.lowPower && p.kind !== 'ring' && this.inView(p)) {
        if (p.drag !== lastDrag) {
          lastDrag = p.drag;
          lastDecay = p.drag === 0 ? 1 : Math.exp(-p.drag * dt);
        }
        p.vx *= lastDecay;
        p.vy *= lastDecay;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      items[w++] = p;
    }
    items.length = w;
    this.evictHint = 0;
  }

  draw(ctx: CanvasRenderingContext2D, px = Infinity, py = Infinity, zoom = 1): void {
    const near = (40 / zoom) ** 2;
    // 先画正常混合的实体碎屑（碎片/灰尘），再叠加发光类粒子；视野外的粒子跳过
    let solid = false;
    for (const p of this.items) {
      if ((p.kind !== 'shard' && p.kind !== 'dust') || !this.inView(p)) continue;
      const t = p.life / p.maxLife; // 1 → 0
      if (p.kind === 'shard') {
        const a = Math.atan2(p.vy, p.vx) + p.spin * (p.maxLife - p.life);
        const s = p.size;
        const c = Math.cos(a) * s;
        const n = Math.sin(a) * s;
        ctx.globalAlpha = Math.min(1, t * 2);
        // v1.6.12：碎片换成甲壳碎片图（按体色着色）；图没就绪时退回三角色块
        if (drawEffectSolid(ctx, 'shard', p.color, p.x, p.y, s * 3.6, a)) continue;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(p.x + c, p.y + n);
        ctx.lineTo(p.x - c * 0.6 - n * 0.7, p.y - n * 0.6 + c * 0.7);
        ctx.lineTo(p.x - c * 0.6 + n * 0.5, p.y - n * 0.6 - c * 0.5);
        ctx.fill();
      } else {
        ctx.globalAlpha = t * 0.45;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - t * 0.6), 0, TAU);
        ctx.fill();
      }
      solid = true;
    }
    if (solid) ctx.globalAlpha = 1;

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const p of this.items) {
      if (p.kind === 'shard' || p.kind === 'dust' || !this.inView(p)) continue;
      const t = p.life / p.maxLife;
      const light = p.friendly && (p.x - px) ** 2 + (p.y - py) ** 2 <= near ? 0.32 : 1;
      switch (p.kind) {
        case 'spark':
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = Math.min(1, t * 1.5) * light;
          ctx.lineWidth = p.size * t + 0.5;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
          ctx.stroke();
          break;
        case 'dot':
          // v1.6.9：大颗的（爆发、开箱、撤离）换成四角星芒贴图，小颗的余烬仍是光点
          ctx.globalAlpha = light;
          if (p.size >= 2.5 && drawEffectGlow(ctx, 'spark', p.color, p.x, p.y, p.size * 4.2 * (0.5 + t * 0.5))) break;
          drawGlow(ctx, p.color, p.x, p.y, p.size * 3 * (0.4 + t * 0.6), t * light);
          break;
        case 'ring': {
          const r = p.size * easeOutCubic(1 - t);
          // v1.6.9：冲击环换成带火边的环形贴图（按颜色着色）；贴图没加载好才退回细线圆
          ctx.globalAlpha = light;
          if (drawEffectGlow(ctx, 'shock', p.color, p.x, p.y, r)) break;
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = t * light;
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
    this.evictHint = 0;
  }
}
