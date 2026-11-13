import { CONFIG } from '../game/config';
import { randRange, TAU } from '../game/math';
import { PALETTE, rgba } from './color';
import { drawGlow } from './glow';

/** 屏幕空间的氛围余烬粒子 */
interface Ember {
  x: number;
  y: number;
  /** 视差深度 0.2~1，越大越"近"：移动越快、越亮越大 */
  z: number;
  vy: number;
  phase: number;
  size: number;
}

/**
 * 背景层：暗色底 + 世界网格 + 视差余烬 + 暗角。
 * 余烬在屏幕空间中模拟，随相机移动做视差偏移，营造纵深感。
 */
export class Background {
  private readonly embers: Ember[] = [];
  private w = 0;
  private h = 0;
  private vignette: HTMLCanvasElement | null = null;
  private lastCamX = 0;
  private lastCamY = 0;
  private time = 0;

  resize(w: number, h: number): void {
    const first = this.embers.length === 0;
    this.w = w;
    this.h = h;
    if (first) {
      for (let i = 0; i < CONFIG.render.emberCount; i++) {
        this.embers.push({
          x: randRange(0, w),
          y: randRange(0, h),
          z: randRange(0.2, 1),
          vy: randRange(10, 40),
          phase: randRange(0, TAU),
          size: randRange(0.8, 2.2),
        });
      }
    }
    this.vignette = this.buildVignette(w, h);
  }

  update(dt: number, camX: number, camY: number): void {
    this.time += dt;
    const dx = camX - this.lastCamX;
    const dy = camY - this.lastCamY;
    this.lastCamX = camX;
    this.lastCamY = camY;
    // 相机瞬移（开新局）时不做视差，避免余烬"甩飞"
    const jump = Math.abs(dx) > 200 || Math.abs(dy) > 200;
    const margin = 20;
    for (const e of this.embers) {
      if (!jump) {
        e.x -= dx * e.z * 0.6;
        e.y -= dy * e.z * 0.6;
      }
      e.y -= e.vy * e.z * dt;
      e.x += Math.sin(this.time * 0.8 + e.phase) * 8 * dt;
      // 越界后从另一侧绕回
      if (e.y < -margin) e.y += this.h + margin * 2;
      if (e.y > this.h + margin) e.y -= this.h + margin * 2;
      if (e.x < -margin) e.x += this.w + margin * 2;
      if (e.x > this.w + margin) e.x -= this.w + margin * 2;
    }
  }

  /** 底色 + 网格（网格对齐世界坐标，体现移动感） */
  drawBase(ctx: CanvasRenderingContext2D, camX: number, camY: number): void {
    const { w, h } = this;
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(0, 0, w, h);

    const size = CONFIG.render.gridSize;
    const ox = (((w / 2 - camX) % size) + size) % size;
    const oy = (((h / 2 - camY) % size) + size) % size;
    ctx.strokeStyle = rgba(PALETTE.ember, 0.045);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = ox; x < w; x += size) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, h);
    }
    for (let y = oy; y < h; y += size) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(w, Math.round(y) + 0.5);
    }
    ctx.stroke();
  }

  drawEmbers(ctx: CanvasRenderingContext2D): void {
    ctx.globalCompositeOperation = 'lighter';
    for (const e of this.embers) {
      const flicker = 0.55 + 0.45 * Math.sin(this.time * 3 + e.phase * 5);
      const color = e.z > 0.7 ? PALETTE.emberHot : PALETTE.ember;
      drawGlow(ctx, color, e.x, e.y, e.size * 4 * e.z + 2, 0.5 * flicker * e.z);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  drawVignette(ctx: CanvasRenderingContext2D): void {
    if (this.vignette) ctx.drawImage(this.vignette, 0, 0, this.w, this.h);
  }

  private buildVignette(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(w));
    c.height = Math.max(1, Math.floor(h));
    const g = c.getContext('2d');
    if (!g) return c;
    const r = Math.hypot(w, h) / 2;
    const grad = g.createRadialGradient(w / 2, h / 2, r * 0.35, w / 2, h / 2, r);
    grad.addColorStop(0, 'rgba(5,4,9,0)');
    grad.addColorStop(1, 'rgba(5,4,9,0.85)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    return c;
  }
}
