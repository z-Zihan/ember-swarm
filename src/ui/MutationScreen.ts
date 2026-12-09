import { clamp, easeOutCubic } from '../game/math';
import { CONFIG } from '../game/config';
import { ASSET, drawCover, loadImage } from '../render/assets';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import type { Input } from '../systems/Input';
import { CREDIT_BONUS_PER_MUTATION, creditMultiplier, MUTATION_DEFS, type MutationId } from '../systems/Mutations';
import { drawMutationIcon } from './icons';
import { drawIconArt } from './iconArt';
import { contains, dimScreen, drawKey, drawKeyRow, drawRule, drawTag, drawText, measureText, wrapText, type Rect } from './widgets';

export type MutationAction = 'start' | 'back';

/** 卡片基准尺寸（1280×800 下）；窄屏按可用宽度缩窄，手机竖屏改为竖排全宽卡片 */
const CARD_W = 300;
const CARD_H = 304;
const CARD_GAP = 24;
const BUTTON_W = 300;
const BUTTON_H = 50;
/** 卡片与出发按钮的间距 */
const BUTTON_GAP = 24;
/** 打开后短暂屏蔽输入，避免标题画面的 Enter 连按直接出发 */
const INPUT_DELAY = 0.3;
/** 卡片依次入场的间隔 */
const STAGGER = 0.07;

const TOGGLE_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];

/** 标题行右侧的操作提示（触屏窄屏不显示） */
const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['1', '2', '3'], '切换'],
  [['←', '→'], '选择'],
  [['Enter'], '确认'],
  [['Esc'], '返回'],
];

/**
 * 开局异变选择屏：标题画面与正式开局之间（v0.7.2 与升级界面同一套视觉）。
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
  /** 当前是否为竖排（手机）布局，draw 与 layout 共用 */
  private vertical = false;
  /** 触屏设备：不画数字键帽与 Enter 键帽 */
  private touch = false;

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
    this.touch = !input.showKeyHints;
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
    const fade = clamp(this.time / 0.3, 0, 1);
    // narrow = 紧凑布局（竖屏手机或横屏手机），与 layout 的 this.vertical 一致
    const narrow = this.vertical;

    // 底图：暗色战场概念图 + 压暗 + 暗角（与升级界面一致）
    const img = loadImage(ASSET.levelup);
    if (img) {
      ctx.save();
      ctx.globalAlpha = fade * 0.7;
      drawCover(ctx, img, w, h, 1.04);
      ctx.restore();
    }
    dimScreen(ctx, w, h, fade * 0.66);
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(6,8,10,0)');
    vg.addColorStop(1, `rgba(6,8,10,${0.55 * fade})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);

    // 标题区（与升级界面同构）：角标行 → 大字 → 细线 + 琥珀短条
    const first = this.rects[0];
    const last = this.rects[this.rects.length - 1];
    const left = first?.x ?? w / 2 - 200;
    const right = last ? last.x + last.w : w / 2 + 200;
    const top = first?.y ?? h / 2;
    // 窄屏（竖屏手机 / 横屏手机）：标题区上提，避免卡片顶部被挤出屏幕
    const headerTop = narrow && top < 110;
    const tagY = headerTop ? top - 76 : top - 100;
    const titleY = headerTop ? top - 44 : narrow ? top - 62 : top - 54;
    const ruleY = headerTop ? top - 20 : top - 24;
    const tw = drawTag(ctx, '异变协议', left, tagY, { size: 12, alpha: fade });
    drawText(ctx, '出发前 · 可选 0~3 项', left + tw + 12, tagY, {
      size: 12,
      weight: 600,
      spacing: 0.26,
      align: 'left',
      color: TOKENS.boneDim,
      alpha: fade,
    });
    // 信用点倍率实时读数：宽屏在大字右侧，窄屏并入角标行右侧
    const mul = creditMultiplier(this.selected);
    const mulColor = this.chosen.size > 0 ? TOKENS.signal : TOKENS.boneDim;
    if (narrow) {
      drawText(ctx, `信用点倍率 ×${mul.toFixed(2)}`, right, tagY, { size: 12, weight: 600, mono: true, align: 'right', color: mulColor, alpha: fade });
    } else {
      drawText(ctx, `×${mul.toFixed(2)}`, right, top - 54, {
        size: 26,
        weight: 700,
        mono: true,
        align: 'right',
        color: mulColor,
        alpha: fade,
        shadow: true,
      });
      drawText(ctx, '信用点倍率', right - 96, top - 54, { size: 11, weight: 600, spacing: 0.26, align: 'right', color: TOKENS.steel, alpha: fade });
    }
    drawText(ctx, '选择本局异变', left - 2, titleY, {
      size: narrow ? 32 : 40,
      weight: 900,
      spacing: 0.16,
      align: 'left',
      color: TOKENS.bone,
      alpha: fade,
      shadow: true,
      glow: 'rgba(0,0,0,0.5)',
      glowBlur: 18,
    });
    drawRule(ctx, left, ruleY, right - left, rgba(TOKENS.bone, 0.22), fade);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(left, ruleY - 1, 80, 3);
    ctx.restore();
    // 触屏设备（含横屏手机）一律不显示键盘提示行
    drawKeyRow(ctx, narrow || this.touch ? [] : KEY_HINTS, right, top - 100, { size: 11, weight: 600, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: fade });

    this.offer.forEach((id, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, id, r, i);
    });
    this.drawButton(ctx, fade, narrow);
    this.drawContract(ctx, w, fade, narrow);
  }

  /** 出发按钮下方：本局合约（金色角标 + 名称 · 目标 · 奖励）；窄屏按宽度自动换行，奖励单独一行 */
  private drawContract(ctx: CanvasRenderingContext2D, w: number, alpha: number, narrow: boolean): void {
    if (!this.contract) return;
    const def = CONTRACT_DEFS[this.contract];
    const y = this.button.y + this.button.h + 22;
    const size = narrow ? 11 : 12;
    const tagW = measureText(ctx, '本局合约', { size: 11, weight: 800, spacing: 0.06 }) + 11;
    const style = { size, weight: 500, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha } as const;
    const text = narrow ? `${def.name} · ${def.description}` : `${def.name} · ${def.description} · 达成信用点 +${CONFIG.contract.bonus}`;
    const maxTextW = w - 24 - tagW - 10;
    const lines = narrow ? wrapText(ctx, text, maxTextW, size).slice(0, 2) : [text];
    if (narrow) {
      const total = Math.min(w - 24, tagW + 10 + Math.max(...lines.map((l) => measureText(ctx, l, style))));
      const x0 = w / 2 - total / 2;
      drawTag(ctx, '本局合约', x0, y, { size: 11, bg: PALETTE.gold, color: TOKENS.ink, alpha });
      lines.forEach((l, i) => drawText(ctx, l, x0 + tagW + 10, y + i * 16, style));
      drawText(ctx, `达成信用点 +${CONFIG.contract.bonus}`, x0 + tagW + 10, y + lines.length * 16, { ...style, color: PALETTE.gold });
      return;
    }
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
    const narrow = this.vertical;
    const pr = narrow ? 38 : 46;
    const cx = narrow ? x + 22 + pr : x + cw / 2;
    const iy = narrow ? y + ch / 2 : y + 108;
    const tx = narrow ? x + 22 + pr * 2 + 16 : x + 18;
    const tw = narrow ? x + cw - 18 - tx : cw - 36;

    ctx.save();
    ctx.globalAlpha = alpha;
    if (active) {
      ctx.shadowColor = rgba(accent, 0.55);
      ctx.shadowBlur = 28;
    }
    const grad = ctx.createLinearGradient(0, y, 0, y + ch);
    grad.addColorStop(0, rgba(TOKENS.ink2, 0.97));
    grad.addColorStop(1, rgba(TOKENS.ink, 0.97));
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, cw, ch);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = on || active ? accent : rgba(TOKENS.bone, 0.22);
    ctx.lineWidth = on ? 2 : active ? 1.5 : 1;
    ctx.strokeRect(x + 0.75, y + 0.75, cw - 1.5, ch - 1.5);
    const barGrad = ctx.createLinearGradient(x, 0, x + cw, 0);
    barGrad.addColorStop(0, accent);
    barGrad.addColorStop(1, rgba(accent, 0.15));
    ctx.fillStyle = barGrad;
    ctx.fillRect(x, y, cw, 4);
    if (active) {
      const L = 14;
      const o = -7;
      ctx.fillStyle = accent;
      for (const [ccx, ccy, sx, sy] of [
        [x + o, y + o, 1, 1],
        [x + cw - o, y + o, -1, 1],
        [x + o, y + ch - o, 1, -1],
        [x + cw - o, y + ch - o, -1, -1],
      ] as const) {
        ctx.fillRect(sx > 0 ? ccx : ccx - L, sy > 0 ? ccy : ccy - 2, L, 2);
        ctx.fillRect(sx > 0 ? ccx : ccx - 2, sy > 0 ? ccy : ccy - L, 2, L);
      }
    }
    ctx.restore();

    drawTag(ctx, on ? '已启用' : '异变', narrow ? tx : x + 16, narrow ? y + 22 : y + 26, { size: 11, bg: on ? TOKENS.signal : TOKENS.steel, alpha });
    if (!narrow && !this.touch) drawKey(ctx, String(i + 1), x + cw - 16, y + 26, { align: 'right', alpha, size: 11 });

    // 图标圆盘：异变色径向辉光 + 深色圆盘 + 细环
    ctx.save();
    ctx.globalAlpha = alpha;
    const gA = active || on ? 0.75 : 0.4;
    const glowGrad = ctx.createRadialGradient(cx, iy, 4, cx, iy, pr * 2.2);
    glowGrad.addColorStop(0, rgba(def.color, gA));
    glowGrad.addColorStop(0.45, rgba(def.color, gA * 0.35));
    glowGrad.addColorStop(1, rgba(def.color, 0));
    ctx.fillStyle = glowGrad;
    ctx.fillRect(cx - pr * 2.2, iy - pr * 2.2, pr * 4.4, pr * 4.4);
    ctx.fillStyle = rgba(TOKENS.ink, 0.85);
    ctx.beginPath();
    ctx.arc(cx, iy, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(def.color, active || on ? 0.9 : 0.5);
    ctx.lineWidth = active || on ? 2 : 1.2;
    ctx.beginPath();
    ctx.arc(cx, iy, pr, 0, Math.PI * 2);
    ctx.stroke();
    // 已启用：外圈实线光环；焦点：旋转虚线环
    ctx.lineWidth = 1;
    if (on) {
      ctx.strokeStyle = rgba(TOKENS.signal, 0.6);
      ctx.beginPath();
      ctx.arc(cx, iy, pr + 6, 0, Math.PI * 2);
      ctx.stroke();
    } else if (active) {
      ctx.strokeStyle = rgba(def.color, 0.5);
      ctx.setLineDash([3, 6]);
      ctx.lineDashOffset = -this.time * 12;
      ctx.beginPath();
      ctx.arc(cx, iy, pr + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (!drawIconArt(ctx, id, cx, iy, pr * 1.7)) drawMutationIcon(ctx, id, cx, iy, narrow ? 22 : 26, def.color);
    ctx.restore();

    const titleY = narrow ? y + 50 : y + 192;
    drawText(ctx, def.name, tx, titleY, {
      size: narrow ? 18 : 22,
      weight: 800,
      spacing: 0.1,
      align: 'left',
      color: TOKENS.bone,
      alpha,
      shadow: true,
    });
    const ruleY = titleY + 22;
    drawRule(ctx, tx, ruleY, tw, rgba(TOKENS.bone, 0.22), alpha);
    const lines = wrapText(ctx, def.description, tw, 13);
    const lh = narrow ? 18 : 20;
    lines.slice(0, narrow ? 2 : 4).forEach((line, li) => {
      drawText(ctx, line, tx, ruleY + 20 + li * lh, { size: 13, align: 'left', color: TOKENS.boneDim, alpha });
    });
    drawText(ctx, `信用点 +${Math.round(CREDIT_BONUS_PER_MUTATION * 100)}%`, narrow ? x + cw - 18 : x + 18, narrow ? y + 22 : y + ch - 20, {
      size: 11,
      weight: 600,
      spacing: 0.16,
      align: narrow ? 'right' : 'left',
      color: on ? TOKENS.signal : TOKENS.steel,
      alpha,
    });
  }

  /** 出发按钮：样式对齐 MenuList（焦点时琥珀实底）；窄屏文字居中、不画 Enter 键帽 */
  private drawButton(ctx: CanvasRenderingContext2D, alpha: number, narrow: boolean): void {
    const b = this.button;
    const active = this.focus >= this.offer.length && this.time >= INPUT_DELAY;
    const x = Math.round(b.x);
    const y = Math.round(b.y);
    const n = this.chosen.size;
    const label = n === 0 ? '直接出发' : `携 ${n} 项异变出发`;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (active) {
      ctx.shadowColor = rgba(TOKENS.signal, 0.5);
      ctx.shadowBlur = 22;
    }
    ctx.fillStyle = active ? TOKENS.signal : rgba(TOKENS.ink, 0.7);
    ctx.fillRect(x, y, b.w, b.h);
    ctx.shadowBlur = 0;
    if (!active) {
      ctx.strokeStyle = rgba(TOKENS.bone, 0.42);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, b.w - 1, b.h - 1);
    } else if (!narrow) {
      ctx.fillStyle = TOKENS.ink;
      ctx.fillRect(x + 12, y + b.h / 2 - 1, 8, 2);
    }
    ctx.restore();
    drawText(ctx, label, narrow ? x + b.w / 2 : x + 30, y + b.h / 2 + 1, {
      size: 16,
      weight: 700,
      spacing: 0.22,
      align: narrow ? 'center' : 'left',
      color: active ? TOKENS.ink : TOKENS.bone,
      alpha,
    });
    if (!narrow && !this.touch) drawKey(ctx, 'Enter', x + b.w - 12, y + b.h / 2, { align: 'right', alpha, color: active ? TOKENS.ink : TOKENS.bone });
  }

  /**
   * 卡片排列：宽屏横向居中（按可用宽度缩窄）；手机竖屏（w < 640）改为竖排全宽卡片
   * （左图标右文字），高度按剩余空间均分，保证描述不被挤成四五行。
   */
  private layout(w: number, h: number): void {
    const n = Math.max(1, this.offer.length);
    // 竖排（左图标右文字）卡片：竖屏手机按宽度判断，横屏手机按高度判断（一行三张放不下完整卡片）
    this.vertical = w < 640 || h < 520;
    if (w < 640) {
      const gap = 12;
      const side = 12;
      const cw = w - side * 2;
      const bw = Math.min(BUTTON_W, w - 40);
      const headerH = 118;
      const footH = 24 + BUTTON_H + 34;
      const ch = Math.max(110, Math.min(150, (h - headerH - footH - gap * (n - 1)) / n));
      const total = ch * n + gap * (n - 1);
      const y0 = Math.max(headerH, (h - total - BUTTON_GAP - BUTTON_H - 20) / 2 + 16);
      this.rects = this.offer.map((_, i) => ({ x: side, y: y0 + i * (ch + gap), w: cw, h: ch }));
      this.button = { x: (w - bw) / 2, y: y0 + total + BUTTON_GAP, w: bw, h: BUTTON_H };
      return;
    }
    if (h < 520) {
      // 横屏手机：一行三张紧凑卡片（高 150），标题区压到 96px，出发按钮与合约行放在卡片下方
      const gap = 12;
      const side = 12;
      const cw = (w - side * 2 - gap * (n - 1)) / n;
      const ch = Math.max(120, Math.min(150, h - 96 - (24 + BUTTON_H + 30) - 8));
      const bw = Math.min(BUTTON_W, w - 40);
      this.rects = this.offer.map((_, i) => ({ x: side + i * (cw + gap), y: 96, w: cw, h: ch }));
      this.button = { x: (w - bw) / 2, y: 96 + ch + 16, w: bw, h: BUTTON_H };
      return;
    }
    const cw = Math.min(CARD_W, (w - 80 - CARD_GAP * (n - 1)) / n);
    const x0 = (w - (cw * n + CARD_GAP * (n - 1))) / 2;
    const y = Math.max(140, (h - CARD_H - BUTTON_GAP - BUTTON_H) / 2 + 30);
    this.rects = this.offer.map((_, i) => ({ x: x0 + i * (cw + CARD_GAP), y, w: cw, h: CARD_H }));
    const bw = Math.min(BUTTON_W, w - 40);
    this.button = { x: (w - bw) / 2, y: y + CARD_H + BUTTON_GAP, w: bw, h: BUTTON_H };
  }
}
