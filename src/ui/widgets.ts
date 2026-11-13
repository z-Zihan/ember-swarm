import type { Vec2 } from '../game/math';
import type { Input } from '../systems/Input';
import { PALETTE, rgba, UI_FONT } from '../render/color';

/** UI 通用组件与绘制工具（全部在屏幕空间、CSS 像素下工作） */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function contains(r: Rect, p: Vec2): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

export interface TextStyle {
  size: number;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  weight?: 'normal' | 'bold';
  /** 辉光颜色；UI 文字数量少，可以直接用 shadowBlur */
  glow?: string;
  glowBlur?: number;
  alpha?: number;
}

export function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, s: TextStyle): void {
  ctx.save();
  ctx.font = `${s.weight ?? 'normal'} ${s.size}px ${UI_FONT}`;
  ctx.textAlign = s.align ?? 'center';
  ctx.textBaseline = s.baseline ?? 'middle';
  ctx.fillStyle = s.color ?? PALETTE.text;
  ctx.globalAlpha = s.alpha ?? 1;
  if (s.glow) {
    ctx.shadowColor = s.glow;
    ctx.shadowBlur = s.glowBlur ?? 16;
  }
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** 按宽度自动换行（逐字切分，兼容中文） */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number): string[] {
  ctx.font = `normal ${size}px ${UI_FONT}`;
  const lines: string[] = [];
  let line = '';
  for (const ch of text) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** 半透明面板 */
export function drawPanel(ctx: CanvasRenderingContext2D, r: Rect, borderColor: string = PALETTE.panelBorder, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = rgba(PALETTE.panel, 0.92);
  ctx.strokeStyle = rgba(borderColor, 0.5);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, 10);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** 全屏暗色遮罩 */
export function dimScreen(ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number): void {
  ctx.fillStyle = `rgba(5,4,9,${alpha})`;
  ctx.fillRect(0, 0, w, h);
}

export interface MenuItem<A extends string> {
  label: string;
  action: A;
  /** 右侧快捷键提示 */
  hint?: string;
}

/**
 * 竖排菜单：支持鼠标悬停/点击 与 键盘 ↑↓/WS + Enter/Space。
 * 键盘导航为后续接入手柄预留了同样的交互模型。
 */
export class MenuList<A extends string> {
  selected = 0;
  private rects: Rect[] = [];

  constructor(private readonly items: readonly MenuItem<A>[]) {}

  layout(cx: number, top: number, width: number, height: number, gap: number): void {
    this.rects = this.items.map((_, i) => ({ x: cx - width / 2, y: top + i * (height + gap), w: width, h: height }));
  }

  update(input: Input): A | null {
    const n = this.items.length;
    if (input.mouseMoved) {
      const i = this.rects.findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.selected = i;
    }
    if (input.pressedAny('ArrowUp', 'KeyW')) this.selected = (this.selected - 1 + n) % n;
    if (input.pressedAny('ArrowDown', 'KeyS')) this.selected = (this.selected + 1) % n;
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return this.items[this.selected]?.action ?? null;
    const click = input.consumeClick();
    if (click) {
      const i = this.rects.findIndex((r) => contains(r, click));
      if (i >= 0) {
        this.selected = i;
        return this.items[i]?.action ?? null;
      }
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, time: number, alpha = 1): void {
    this.items.forEach((item, i) => {
      const r = this.rects[i];
      if (!r) return;
      const active = i === this.selected;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = active ? rgba(PALETTE.ember, 0.22) : rgba(PALETTE.panel, 0.75);
      ctx.strokeStyle = active ? PALETTE.ember : rgba(PALETTE.text, 0.18);
      ctx.lineWidth = active ? 2 : 1;
      if (active) {
        ctx.shadowColor = PALETTE.ember;
        ctx.shadowBlur = 14 + Math.sin(time * 5) * 4;
      }
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      drawText(ctx, item.label, r.x + r.w / 2, r.y + r.h / 2, {
        size: 18,
        weight: active ? 'bold' : 'normal',
        color: active ? PALETTE.emberHot : PALETTE.text,
        alpha,
      });
      if (item.hint) {
        drawText(ctx, item.hint, r.x + r.w - 14, r.y + r.h / 2, {
          size: 12,
          align: 'right',
          color: PALETTE.textDim,
          alpha,
        });
      }
    });
  }
}
