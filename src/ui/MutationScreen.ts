import { clamp, easeOutCubic } from '../game/math';
import { CONFIG } from '../game/config';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import type { Input } from '../systems/Input';
import { CREDIT_BONUS_PER_MUTATION, creditMultiplier, MUTATION_DEFS, type MutationId } from '../systems/Mutations';
import { drawMutationIcon } from './icons';
import { contains, dimScreen, drawKey, drawKeyRow, drawRule, drawTag, drawText, measureText, wrapText, type Rect } from './widgets';

export type MutationAction = 'start' | 'back';

const CARD_W = 228;
const CARD_H = 268;
const CARD_GAP = 20;
const BUTTON_W = 300;
const BUTTON_H = 46;
/** 卡片与出发按钮的间距 */
const BUTTON_GAP = 34;
/** 打开后短暂屏蔽输入，避免标题画面的 Enter 连按直接出发 */
const INPUT_DELAY = 0.3;
/** 卡片依次入场的间隔 */
const STAGGER = 0.07;

const TOGGLE_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];

/** 标题行右侧的操作提示 */
const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['1', '2', '3'], '切换'],
  [['←', '→'], '选择'],
  [['Enter'], '确认'],
  [['Esc'], '返回'],
];

/**
 * 开局异变选择屏：标题画面与正式开局之间。
 * 展示随机抽出的 3 个异变，可启用 0~3 个；焦点在卡片上时 Enter 切换启用，焦点在「出发」上时 Enter 开局。
 * 卡片 + 出发按钮共 n+1 个焦点位，←→ 循环切换，↓ 直达出发、↑ 回到卡片。
 */
export class MutationScreen {
  private offer: MutationId[] = [];
  private readonly chosen = new Set<MutationId>();
  private rects: Rect[] = [];
  private button: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** 焦点下标：0..n-1 为卡片，n 为出发按钮 */
  private focus = 0;
  /** 从出发按钮按 ↑ 时回到的卡片 */
  private lastCard = 0;
  private time = 0;
  /** 本局合约（进异变屏时已随机，同屏展示） */
  private contract: ContractId | null = null;

  open(offer: MutationId[], contract: ContractId | null = null): void {
    this.offer = offer;
    this.contract = contract;
    this.chosen.clear();
    this.focus = offer.length;
    this.lastCard = 0;
    this.time = 0;
  }

  /** 已启用的异变（按展示顺序） */
  get selected(): MutationId[] {
    return this.offer.filter((id) => this.chosen.has(id));
  }

  update(dt: number, input: Input, w: number, h: number): MutationAction | null {
    this.time += dt;
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    if (input.pressedAny('Escape', 'Backspace')) return 'back';
    const n = this.offer.length;
    const slots = n + 1;

    if (input.mouseMoved) {
      const i = this.rects.findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.setFocus(i);
      else if (contains(this.button, input.mouse)) this.focus = n;
    }
    if (input.pressedAny('ArrowLeft', 'KeyA')) this.setFocus((this.focus - 1 + slots) % slots);
    if (input.pressedAny('ArrowRight', 'KeyD')) this.setFocus((this.focus + 1) % slots);
    if (input.pressedAny('ArrowDown', 'KeyS')) this.focus = n;
    if (input.pressedAny('ArrowUp', 'KeyW') && this.focus === n && n > 0) this.focus = this.lastCard;

    for (let i = 0; i < n; i++) {
      const keys = TOGGLE_KEYS[i];
      if (keys && input.pressedAny(...keys)) {
        this.setFocus(i);
        this.toggle(i);
      }
    }
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) {
      if (this.focus >= n) return 'start';
      this.toggle(this.focus);
    }
    const click = input.consumeClick();
    if (click) {
      const i = this.rects.findIndex((r) => contains(r, click));
      if (i >= 0) {
        this.setFocus(i);
        this.toggle(i);
      } else if (contains(this.button, click)) {
        return 'start';
      }
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    this.layout(w, h);
    const fade = clamp(this.time / 0.25, 0, 1);
    dimScreen(ctx, w, h, fade * 0.7);

    // 标题区（与升级界面同构）：角标行 → 大字 → 细线 + 琥珀短条
    const first = this.rects[0];
    const last = this.rects[this.rects.length - 1];
    const left = first?.x ?? w / 2 - 200;
    const right = last ? last.x + last.w : w / 2 + 200;
    const top = first?.y ?? h / 2;
    const tw = drawTag(ctx, '异变协议', left, top - 92, { size: 12, alpha: fade });
    drawText(ctx, '出发前 · 可选 0~3 项', left + tw + 12, top - 92, {
      size: 12,
      weight: 600,
      spacing: 0.26,
      align: 'left',
      color: TOKENS.boneDim,
      alpha: fade,
    });
    drawText(ctx, '选择本局异变', left - 2, top - 50, {
      size: 38,
      weight: 900,
      spacing: 0.16,
      align: 'left',
      color: TOKENS.bone,
      alpha: fade,
      shadow: true,
    });
    drawRule(ctx, left, top - 22, right - left, rgba(TOKENS.bone, 0.2), fade);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(left, top - 23, 72, 3);
    ctx.restore();
    drawKeyRow(ctx, KEY_HINTS, right, top - 92, { size: 11, weight: 600, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: fade });

    // 信用点倍率实时读数
    const mul = creditMultiplier(this.selected);
    drawText(ctx, `×${mul.toFixed(2)}`, right, top - 48, {
      size: 26,
      weight: 700,
      mono: true,
      align: 'right',
      color: this.chosen.size > 0 ? TOKENS.signal : TOKENS.boneDim,
      alpha: fade,
      shadow: true,
    });
    drawText(ctx, '信用点倍率', right - 96, top - 48, { size: 11, weight: 600, spacing: 0.26, align: 'right', color: TOKENS.steel, alpha: fade });

    this.offer.forEach((id, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, id, r, i);
    });
    this.drawButton(ctx, fade);
    this.drawContract(ctx, w, fade);
  }

  /** 出发按钮下方一行：本局合约（金色角标 + 名称 · 目标 · 奖励） */
  private drawContract(ctx: CanvasRenderingContext2D, w: number, alpha: number): void {
    if (!this.contract) return;
    const def = CONTRACT_DEFS[this.contract];
    const y = this.button.y + this.button.h + 24;
    const text = `${def.name} · ${def.description} · 达成信用点 +${CONFIG.contract.bonus}`;
    const style = { size: 12, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha } as const;
    const tagW = measureText(ctx, '本局合约', { size: 11, weight: 800, spacing: 0.06 }) + 11;
    const total = tagW + 10 + measureText(ctx, text, style);
    const x0 = w / 2 - total / 2;
    drawTag(ctx, '本局合约', x0, y, { size: 11, bg: PALETTE.gold, color: TOKENS.ink, alpha });
    drawText(ctx, text, x0 + tagW + 10, y, style);
  }

  private setFocus(i: number): void {
    this.focus = i;
    if (i < this.offer.length) this.lastCard = i;
  }

  private toggle(i: number): void {
    const id = this.offer[i];
    if (!id) return;
    if (this.chosen.has(id)) this.chosen.delete(id);
    else this.chosen.add(id);
  }

  private drawCard(ctx: CanvasRenderingContext2D, id: MutationId, r: Rect, i: number): void {
    const local = this.time - i * STAGGER;
    if (local <= 0) return;
    const def = MUTATION_DEFS[id];
    const k = easeOutCubic(clamp(local / 0.35, 0, 1));
    const alpha = clamp(local / 0.2, 0, 1);
    const active = i === this.focus && this.time >= INPUT_DELAY;
    const on = this.chosen.has(id);
    const accent = on ? TOKENS.signal : def.color;
    const x = Math.round(r.x);
    const y = Math.round(r.y + (1 - k) * 24 - (active ? 6 : 0));
    const cw = Math.round(r.w);
    const ch = Math.round(r.h);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = active ? rgba(TOKENS.ink2, 0.96) : rgba(TOKENS.ink, 0.9);
    ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = on || active ? accent : rgba(TOKENS.bone, 0.2);
    ctx.lineWidth = on ? 2 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, cw, 3);
    // 焦点四角取景框
    if (active) {
      const L = 10;
      const o = -5;
      for (const [cx, cy, sx, sy] of [
        [x + o, y + o, 1, 1],
        [x + cw - o, y + o, -1, 1],
        [x + o, y + ch - o, 1, -1],
        [x + cw - o, y + ch - o, -1, -1],
      ] as const) {
        ctx.fillRect(sx > 0 ? cx : cx - L, sy > 0 ? cy : cy - 1.5, L, 1.5);
        ctx.fillRect(sx > 0 ? cx : cx - 1.5, sy > 0 ? cy : cy - L, 1.5, L);
      }
    }
    ctx.restore();

    drawTag(ctx, on ? '已启用' : '异变', x + 14, y + 24, { size: 11, bg: on ? TOKENS.signal : TOKENS.steel, alpha });
    drawKey(ctx, String(i + 1), x + cw - 14, y + 24, { align: 'right', alpha, size: 11 });

    // 图标：菱形细线框
    const iy = y + 92;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + cw / 2, iy);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = rgba(def.color, active || on ? 0.7 : 0.35);
    ctx.lineWidth = 1;
    ctx.strokeRect(-28, -28, 56, 56);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = alpha * (on || active ? 1 : 0.75);
    drawMutationIcon(ctx, id, x + cw / 2, iy, 20, def.color);
    ctx.restore();

    drawText(ctx, def.name, x + 18, y + 158, { size: 20, weight: 700, spacing: 0.12, align: 'left', color: TOKENS.bone, alpha });
    drawRule(ctx, x + 18, y + 178, cw - 36, rgba(TOKENS.bone, 0.2), alpha);
    const lines = wrapText(ctx, def.description, cw - 36, 13);
    lines.forEach((line, li) => {
      drawText(ctx, line, x + 18, y + 198 + li * 21, { size: 13, align: 'left', color: TOKENS.boneDim, alpha });
    });
    drawText(ctx, `信用点 +${Math.round(CREDIT_BONUS_PER_MUTATION * 100)}%`, x + 18, y + ch - 20, {
      size: 11,
      weight: 600,
      spacing: 0.16,
      align: 'left',
      color: on ? TOKENS.signal : TOKENS.steel,
      alpha,
    });
  }

  /** 出发按钮：样式对齐 MenuList（焦点时琥珀实底） */
  private drawButton(ctx: CanvasRenderingContext2D, alpha: number): void {
    const b = this.button;
    const active = this.focus >= this.offer.length && this.time >= INPUT_DELAY;
    const x = Math.round(b.x);
    const y = Math.round(b.y);
    const n = this.chosen.size;
    const label = n === 0 ? '直接出发' : `携 ${n} 项异变出发`;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = active ? TOKENS.signal : rgba(TOKENS.ink, 0.55);
    ctx.fillRect(x, y, b.w, b.h);
    if (!active) {
      ctx.strokeStyle = rgba(TOKENS.bone, 0.42);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, b.w - 1, b.h - 1);
    } else {
      ctx.fillStyle = TOKENS.ink;
      ctx.fillRect(x + 12, y + b.h / 2 - 1, 8, 2);
    }
    ctx.restore();
    drawText(ctx, label, x + 30, y + b.h / 2 + 1, {
      size: 15,
      weight: 600,
      spacing: 0.22,
      align: 'left',
      color: active ? TOKENS.ink : TOKENS.bone,
      alpha,
    });
    drawKey(ctx, 'Enter', x + b.w - 12, y + b.h / 2, { align: 'right', alpha, color: active ? TOKENS.ink : TOKENS.bone });
  }

  /** 卡片横向居中排列，窄屏时等比缩窄；出发按钮居中置于卡片下方 */
  private layout(w: number, h: number): void {
    const n = this.offer.length;
    const cw = Math.min(CARD_W, (w - 40 - CARD_GAP * (n - 1)) / Math.max(1, n));
    const total = cw * n + CARD_GAP * (n - 1);
    const x0 = (w - total) / 2;
    const y = Math.max(140, (h - CARD_H - BUTTON_GAP - BUTTON_H) / 2 + 40);
    this.rects = this.offer.map((_, i) => ({ x: x0 + i * (cw + CARD_GAP), y, w: cw, h: CARD_H }));
    const bw = Math.min(BUTTON_W, w - 40);
    this.button = { x: (w - bw) / 2, y: y + CARD_H + BUTTON_GAP, w: bw, h: BUTTON_H };
  }
}
