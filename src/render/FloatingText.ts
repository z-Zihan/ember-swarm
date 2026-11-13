import { UI_FONT } from './color';

interface FloatText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  life: number;
  maxLife: number;
}

const LIFE = 0.7;

/** 飘字（伤害数字、回血提示等），超过上限时挤掉最旧的 */
export class FloatingTexts {
  private readonly items: FloatText[] = [];

  constructor(private readonly max: number) {}

  add(x: number, y: number, text: string, color: string, size = 13): void {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({ x: x + (Math.random() - 0.5) * 10, y, vy: -60, text, color, size, life: LIFE, maxLife: LIFE });
  }

  update(dt: number): void {
    for (const t of this.items) {
      t.life -= dt;
      t.y += t.vy * dt;
      t.vy *= Math.exp(-4 * dt);
    }
    let w = 0;
    for (const t of this.items) if (t.life > 0) this.items[w++] = t;
    this.items.length = w;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    for (const t of this.items) {
      const k = t.life / t.maxLife;
      // 出现时略微放大再回落，更有"弹"的感觉
      const pop = k > 0.8 ? 1 + (k - 0.8) * 2 : 1;
      ctx.globalAlpha = Math.min(1, k * 2.5);
      ctx.font = `bold ${Math.round(t.size * pop)}px ${UI_FONT}`;
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }
}
