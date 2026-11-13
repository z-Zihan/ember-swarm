import { clamp, easeOutBack } from '../game/math';
import { PALETTE, rgba } from '../render/color';
import type { Input } from '../systems/Input';
import type { UpgradeOption } from '../systems/Upgrades';
import { drawUpgradeIcon } from './icons';
import { contains, dimScreen, drawText, wrapText, type Rect } from './widgets';

const CARD_W = 220;
const CARD_H = 280;
const CARD_GAP = 24;
/** 打开后短暂屏蔽输入，避免战斗中连按的按键误选卡片 */
const INPUT_DELAY = 0.35;
/** 卡片依次弹出的间隔 */
const STAGGER = 0.07;

const PICK_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];

/** 升级选卡界面：1/2/3、←→ + Enter 或鼠标点击选择 */
export class LevelUpScreen {
  private options: UpgradeOption[] = [];
  private rects: Rect[] = [];
  private selected = 0;
  private time = 0;

  open(options: UpgradeOption[]): void {
    this.options = options;
    this.selected = 0;
    this.time = 0;
  }

  update(dt: number, input: Input, w: number, h: number): UpgradeOption | null {
    this.time += dt;
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    const n = this.options.length;
    if (n === 0) return null;

    if (input.mouseMoved) {
      const i = this.rects.findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.selected = i;
    }
    if (input.pressedAny('ArrowLeft', 'KeyA')) this.selected = (this.selected - 1 + n) % n;
    if (input.pressedAny('ArrowRight', 'KeyD')) this.selected = (this.selected + 1) % n;

    for (let i = 0; i < n; i++) {
      const keys = PICK_KEYS[i];
      if (keys && input.pressedAny(...keys)) return this.options[i] ?? null;
    }
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return this.options[this.selected] ?? null;
    const click = input.consumeClick();
    if (click) {
      const i = this.rects.findIndex((r) => contains(r, click));
      if (i >= 0) return this.options[i] ?? null;
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, level: number): void {
    this.layout(w, h);
    const t = this.time;
    dimScreen(ctx, w, h, clamp(t / 0.25, 0, 1) * 0.6);

    const top = this.rects[0]?.y ?? h / 2;
    drawText(ctx, '升 级 ！', w / 2, top - 70, {
      size: 40,
      weight: 'bold',
      color: PALETTE.emberHot,
      glow: PALETTE.ember,
      glowBlur: 22 + Math.sin(t * 4) * 6,
    });
    drawText(ctx, `等级 ${level} · 选择一项强化`, w / 2, top - 32, { size: 14, color: PALETTE.textDim });

    this.options.forEach((opt, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, opt, r, i);
    });
  }

  private drawCard(ctx: CanvasRenderingContext2D, opt: UpgradeOption, r: Rect, i: number): void {
    const local = this.time - i * STAGGER;
    if (local <= 0) return;
    const scale = easeOutBack(clamp(local / 0.35, 0, 1));
    const alpha = clamp(local / 0.2, 0, 1);
    const active = i === this.selected && this.time >= INPUT_DELAY;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;

    ctx.save();
    ctx.translate(cx, cy + (active ? -6 : 0));
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    // 卡面
    ctx.fillStyle = active ? rgba(opt.color, 0.14) : rgba(PALETTE.panel, 0.94);
    ctx.strokeStyle = active ? opt.color : rgba(opt.color, 0.45);
    ctx.lineWidth = active ? 2.5 : 1.5;
    if (active) {
      ctx.shadowColor = opt.color;
      ctx.shadowBlur = 18 + Math.sin(this.time * 5) * 5;
    }
    ctx.beginPath();
    ctx.roundRect(-r.w / 2, -r.h / 2, r.w, r.h, 12);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    const top = -r.h / 2;
    drawText(ctx, String(i + 1), -r.w / 2 + 16, top + 18, { size: 13, weight: 'bold', color: PALETTE.textDim, alpha });
    drawText(ctx, opt.tag, r.w / 2 - 14, top + 18, { size: 12, align: 'right', color: opt.color, alpha });
    drawUpgradeIcon(ctx, opt.icon, 0, top + 82, 28, opt.color);
    drawText(ctx, opt.title, 0, top + 142, { size: 20, weight: 'bold', color: PALETTE.text, alpha });

    const lines = wrapText(ctx, opt.description, r.w - 32, 13);
    lines.forEach((line, li) => {
      drawText(ctx, line, 0, top + 176 + li * 20, { size: 13, color: PALETTE.textDim, alpha });
    });
    ctx.restore();
  }

  /** 卡片横向居中排列，窄屏时等比缩窄 */
  private layout(w: number, h: number): void {
    const n = this.options.length;
    const cw = Math.min(CARD_W, (w - 40 - CARD_GAP * (n - 1)) / Math.max(1, n));
    const total = cw * n + CARD_GAP * (n - 1);
    const x0 = (w - total) / 2;
    const y = Math.max(130, (h - CARD_H) / 2 + 30);
    this.rects = this.options.map((_, i) => ({ x: x0 + i * (cw + CARD_GAP), y, w: cw, h: CARD_H }));
  }
}
