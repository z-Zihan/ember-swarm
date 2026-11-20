import { clamp, easeOutCubic } from '../game/math';
import { PALETTE, rgba, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import type { UpgradeOption } from '../systems/Upgrades';
import { drawUpgradeIcon } from './icons';
import { contains, dimScreen, drawKey, drawKeyRow, drawRule, drawTag, drawText, wrapText, type Rect } from './widgets';

const CARD_W = 228;
const CARD_H = 300;
const CARD_GAP = 20;
/** 打开后短暂屏蔽输入，避免战斗中连按的按键误选卡片 */
const INPUT_DELAY = 0.35;
/** 卡片依次入场的间隔 */
const STAGGER = 0.07;

const PICK_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];

/** 标题行右侧的操作提示 */
const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['1', '2', '3'], '直接选择'],
  [['←', '→'], '切换'],
  [['Enter'], '确认'],
];

/** 卡片品质：决定角标文字与描边颜色 */
interface Quality {
  label: string;
  color: string;
}

/** 由升级项推导品质（纯展示用）：进化 / 强化金卡 > 新武器 > 武器强化 > 被动 > 恢复 */
function qualityOf(opt: UpgradeOption): Quality {
  switch (opt.kind) {
    case 'evolve':
      return { label: '进化', color: PALETTE.gold };
    case 'boost':
      return { label: '强化', color: PALETTE.gold };
    case 'heal':
      return { label: '恢复', color: PALETTE.heal };
    case 'weapon':
      return opt.tag === '新武器' ? { label: '新武器', color: TOKENS.signal } : { label: '武器强化', color: TOKENS.bone };
    case 'passive':
      return { label: '被动', color: TOKENS.steel };
  }
}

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
    const fade = clamp(t / 0.25, 0, 1);
    dimScreen(ctx, w, h, fade * 0.66);

    // 标题区（参考 .m-eyebrow + .m-h）：角标行 → 大字 → 细线 + 琥珀短条
    const first = this.rects[0];
    const last = this.rects[this.rects.length - 1];
    const left = first?.x ?? w / 2 - 200;
    const right = last ? last.x + last.w : w / 2 + 200;
    const top = first?.y ?? h / 2;
    const tw = drawTag(ctx, `LV ${level}`, left, top - 92, { size: 12, mono: true, alpha: fade });
    drawText(ctx, '幸存者等级提升', left + tw + 12, top - 92, {
      size: 12,
      weight: 600,
      spacing: 0.26,
      align: 'left',
      color: TOKENS.boneDim,
      alpha: fade,
    });
    drawText(ctx, '选择强化', left - 2, top - 50, {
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

    this.options.forEach((opt, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, opt, r, i);
    });

    drawKeyRow(ctx, KEY_HINTS, right, top - 50, { size: 11, weight: 600, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: fade });
  }

  private drawCard(ctx: CanvasRenderingContext2D, opt: UpgradeOption, r: Rect, i: number): void {
    const local = this.time - i * STAGGER;
    if (local <= 0) return;
    const k = easeOutCubic(clamp(local / 0.35, 0, 1));
    const alpha = clamp(local / 0.2, 0, 1);
    const active = i === this.selected && this.time >= INPUT_DELAY;
    const q = qualityOf(opt);
    const evolve = opt.kind === 'evolve';
    // 进化卡与强化金卡共用金色描边视觉，靠角标文字（进化 / 强化）区分
    const golden = evolve || opt.kind === 'boost';
    // 自下而上滑入；选中项再抬起一点
    const x = Math.round(r.x);
    const y = Math.round(r.y + (1 - k) * 24 - (active ? 6 : 0));
    const cw = Math.round(r.w);
    const ch = Math.round(r.h);

    ctx.save();
    ctx.globalAlpha = alpha;
    // 底板 + 细线框（选中时换成品质色）
    ctx.fillStyle = active ? rgba(TOKENS.ink2, 0.96) : rgba(TOKENS.ink, 0.9);
    ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = active || golden ? q.color : rgba(TOKENS.bone, 0.2);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
    if (golden) {
      // 进化卡 / 强化金卡：常驻金色双描边，外圈呼吸闪烁
      ctx.globalAlpha = alpha * (0.45 + 0.35 * Math.sin(this.time * 4));
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 2, y - 2, cw + 4, ch + 4);
      ctx.globalAlpha = alpha;
    }
    // 顶部品质色条
    ctx.fillStyle = q.color;
    ctx.fillRect(x, y, cw, 3);
    // 选中时四角加取景框
    if (active) {
      const L = 10;
      const o = -5;
      ctx.fillStyle = q.color;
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

    // 角标：左上品质，右上快捷键
    drawTag(ctx, q.label, x + 14, y + 24, { size: 11, bg: q.color, alpha });
    drawKey(ctx, String(i + 1), x + cw - 14, y + 24, { align: 'right', alpha, size: 11 });

    // 图标：菱形细线框内的几何图标
    const iy = y + 96;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + cw / 2, iy);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = rgba(opt.color, active ? 0.7 : 0.35);
    ctx.lineWidth = 1;
    ctx.strokeRect(-30, -30, 60, 60);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = alpha;
    drawUpgradeIcon(ctx, opt.icon, x + cw / 2, iy, 22, opt.color);
    ctx.restore();

    // 标题 + 等级变化
    drawText(ctx, opt.title, x + 18, y + 166, {
      size: 20,
      weight: 700,
      spacing: 0.12,
      align: 'left',
      color: TOKENS.bone,
      alpha,
    });
    if (opt.tag.startsWith('Lv')) {
      drawText(ctx, opt.tag.toUpperCase(), x + cw - 18, y + 167, { size: 11, mono: true, align: 'right', color: q.color, alpha });
      if (!evolve && golden) {
        drawText(ctx, '★ 双倍强化 ★', x + cw / 2, y + 145, { size: 10, weight: 700, spacing: 0.3, color: q.color, alpha });
      }
    } else if (evolve) {
      drawText(ctx, '超形态', x + cw - 18, y + 167, { size: 11, weight: 700, spacing: 0.2, align: 'right', color: q.color, alpha });
      drawText(ctx, '★ 武器觉醒 ★', x + cw / 2, y + 145, { size: 10, weight: 700, spacing: 0.3, color: q.color, alpha });
    }
    drawRule(ctx, x + 18, y + 186, cw - 36, rgba(TOKENS.bone, 0.2), alpha);

    const lines = wrapText(ctx, opt.description, cw - 36, 13);
    lines.forEach((line, li) => {
      drawText(ctx, line, x + 18, y + 206 + li * 21, { size: 13, align: 'left', color: TOKENS.boneDim, alpha });
    });
  }

  /** 卡片横向居中排列，窄屏时等比缩窄 */
  private layout(w: number, h: number): void {
    const n = this.options.length;
    const cw = Math.min(CARD_W, (w - 40 - CARD_GAP * (n - 1)) / Math.max(1, n));
    const total = cw * n + CARD_GAP * (n - 1);
    const x0 = (w - total) / 2;
    const y = Math.max(140, (h - CARD_H) / 2 + 30);
    this.rects = this.options.map((_, i) => ({ x: x0 + i * (cw + CARD_GAP), y, w: cw, h: CARD_H }));
  }
}
