import { clamp, easeOutCubic } from '../game/math';
import type { Records } from '../game/save';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { BASE_NODE_DEFS, BASE_NODE_IDS, baseNodeMaxLevel, baseNodePrice, type BaseNodeId } from '../systems/BaseTree';
import type { Input } from '../systems/Input';
import { drawCreditIcon } from './icons';
import { contains, dimScreen, drawKeyRow, drawPanel, drawRule, drawTag, drawText, measureText, type Rect } from './widgets';

/** 基地界面动作：尝试升级某节点 / 返回标题（是否买得起由 Game 调存档判定后回调 confirm / deny） */
export type BaseAction = { kind: 'buy'; id: BaseNodeId } | { kind: 'back' };

const CARD_W = 520;
const PAD = 26;
/** 窄屏（手机）版：更紧的标题区 / 节点高度，右上角返回按钮 */
const N_HEAD_H = 96;
const N_NODE_GAP = 8;
const N_PAD = 14;
const BACK_BTN = 40;
/** 标题区高度（角标 + 大标题 + 说明） */
const HEAD_H = 132;
const NODE_H = 84;
const NODE_GAP = 10;
const FOOT_H = 44;
const CARD_H = PAD + HEAD_H + BASE_NODE_IDS.length * (NODE_H + NODE_GAP) - NODE_GAP + FOOT_H + PAD;
/** 打开后短暂屏蔽输入，避免标题画面的 Enter 连按直接购买 */
const INPUT_DELAY = 0.25;
/** 购买成功 / 失败反馈的持续时间 */
const FEEDBACK_TIME = 0.6;
/** 等级刻度方格尺寸 */
const PIP = 10;

const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['↑', '↓'], '选择'],
  [['Enter'], '升级'],
  [['Esc'], '返回'],
];

/**
 * 基地改装屏：标题画面的子界面，花信用点永久升级基地节点。
 * 焦点在节点列表上循环；Enter / 点击 = 升级，Esc / Backspace = 返回标题。
 * 钱不够时价格标红并左右抖动，升级成功时节点闪琥珀色。
 */
export class BaseScreen {
  private focus = 0;
  private time = 0;
  /** 触屏设备：隐藏底部键位提示 */
  private touch = false;
  /** 窄屏（手机）布局：竖排紧凑卡片 + 右上角返回按钮 */
  private narrow = false;
  private backRect: Rect | null = null;
  private rects: Rect[] = [];
  /** 每个节点的反馈计时与类型 */
  private readonly feedback: Partial<Record<BaseNodeId, { t: number; ok: boolean }>> = {};

  open(): void {
    this.time = 0;
    this.focus = 0;
    for (const id of BASE_NODE_IDS) delete this.feedback[id];
  }

  /** 升级成功反馈 */
  confirm(id: BaseNodeId): void {
    this.feedback[id] = { t: FEEDBACK_TIME, ok: true };
  }

  /** 信用点不足 / 已满级反馈 */
  deny(id: BaseNodeId): void {
    this.feedback[id] = { t: FEEDBACK_TIME, ok: false };
  }

  update(dt: number, input: Input, w: number, h: number): BaseAction | null {
    this.time += dt;
    this.touch = !input.showKeyHints;
    for (const id of BASE_NODE_IDS) {
      const fb = this.feedback[id];
      if (fb) fb.t = Math.max(0, fb.t - dt);
    }
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    if (input.pressedAny('Escape', 'Backspace')) return { kind: 'back' };
    // 手机：右上角返回按钮的按下高亮
    this.backHot = this.backRect !== null && contains(this.backRect, input.mouse);
    const n = BASE_NODE_IDS.length;
    if (input.mouseMoved) {
      const i = this.rects.findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.focus = i;
    }
    if (input.pressedAny('ArrowUp', 'KeyW')) this.focus = (this.focus - 1 + n) % n;
    if (input.pressedAny('ArrowDown', 'KeyS')) this.focus = (this.focus + 1) % n;
    const id = BASE_NODE_IDS[this.focus];
    if (id && input.pressedAny('Enter', 'Space', 'NumpadEnter')) return { kind: 'buy', id };
    const click = input.consumeClick();
    if (click) {
      if (this.backRect && contains(this.backRect, click)) return { kind: 'back' };
      const i = this.rects.findIndex((r) => contains(r, click));
      const hit = BASE_NODE_IDS[i];
      if (hit) {
        this.focus = i;
        return { kind: 'buy', id: hit };
      }
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, records: Records): void {
    const fade = easeOutCubic(clamp(this.time / 0.35, 0, 1));
    if (this.narrow) {
      this.drawNarrow(ctx, w, h, records, fade);
      return;
    }
    dimScreen(ctx, w, h, 0.6 * fade);
    const { cx, cy, cw } = this.layout(w, h);
    drawPanel(ctx, { x: cx, y: cy, w: cw, h: CARD_H }, TOKENS.signal, fade);

    const ix = cx + PAD;
    const iw = cw - PAD * 2;
    let y = cy + PAD + 8;
    drawText(ctx, '第七避难所 · 基地改装', ix, y, { size: 12, weight: 600, spacing: 0.28, align: 'left', color: TOKENS.steel, alpha: fade });
    y += 46;
    drawText(ctx, '基地改装', ix - 2, y, { size: 44, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });

    // 右上：持有信用点
    const creditText = records.credits.toLocaleString('en-US');
    const creditStyle = { size: 26, weight: 800, mono: true, align: 'right', color: TOKENS.signal, alpha: fade } as const;
    drawText(ctx, creditText, ix + iw, y, creditStyle);
    const cwText = measureText(ctx, creditText, creditStyle);
    drawCreditIcon(ctx, ix + iw - cwText - 16, y, 9, TOKENS.signal, fade);
    drawText(ctx, '持有信用点', ix + iw, y - 30, { size: 11, weight: 600, spacing: 0.22, align: 'right', color: TOKENS.steel, alpha: fade });
    y += 40;
    drawText(ctx, '每局结算获得信用点，永久强化下一次出击', ix, y, {
      size: 11,
      mono: true,
      spacing: 0.04,
      align: 'left',
      color: TOKENS.steel,
      alpha: fade,
    });
    drawRule(ctx, ix, cy + PAD + HEAD_H - 12, iw, undefined, fade);

    BASE_NODE_IDS.forEach((id, i) => {
      const r = this.rects[i];
      if (r) this.drawNode(ctx, id, r, i === this.focus, records, fade * clamp((this.time - 0.08 * i) / 0.25, 0, 1));
    });

    const label = { size: 12, weight: 500, spacing: 0.16, align: 'right', color: rgba(TOKENS.bone, 0.78), alpha: fade } as const;
    if (!this.touch) drawKeyRow(ctx, KEY_HINTS, ix + iw, cy + CARD_H - PAD - 12, label);
  }

  /** 手机版：整屏不透明面板（不再透出标题菜单），紧凑标题区 + 竖排节点 + 右上角返回按钮 */
  private drawNarrow(ctx: CanvasRenderingContext2D, w: number, h: number, records: Records, fade: number): void {
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    const pad = N_PAD;
    const ix = pad;
    const iw = w - pad * 2;
    // 标题区
    let y = 22;
    drawText(ctx, '第七避难所', ix, y, { size: 10, weight: 600, spacing: 0.28, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, '基地改装', ix - 1, y + 34, { size: 30, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
    // 持有信用点（标题右侧，给返回按钮让位）
    const creditText = records.credits.toLocaleString('en-US');
    const creditStyle = { size: 18, weight: 800, mono: true, align: 'right', color: TOKENS.signal, alpha: fade } as const;
    const creditRight = w - pad - BACK_BTN - 14;
    drawText(ctx, creditText, creditRight, y + 36, creditStyle);
    drawCreditIcon(ctx, creditRight - measureText(ctx, creditText, creditStyle) - 12, y + 36, 7, TOKENS.signal, fade);
    drawText(ctx, '信用点', creditRight, y + 16, { size: 10, weight: 600, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: fade });
    // 返回按钮（左箭头 + 文字）
    const b = this.backRect;
    if (b) {
      const hot = this.backHot;
      ctx.save();
      ctx.globalAlpha = fade * (hot ? 1 : 0.75);
      ctx.fillStyle = rgba(TOKENS.bone, hot ? 0.14 : 0.07);
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = rgba(TOKENS.bone, hot ? 0.5 : 0.28);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w) - 1, Math.round(b.h) - 1);
      ctx.restore();
      // 左箭头
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.strokeStyle = TOKENS.bone;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const ax = b.x + 12;
      const ay = b.y + b.h / 2;
      ctx.beginPath();
      ctx.moveTo(ax + 4, ay - 6);
      ctx.lineTo(ax - 3, ay);
      ctx.lineTo(ax + 4, ay + 6);
      ctx.stroke();
      ctx.restore();
      drawText(ctx, '返回', b.x + 22, b.y + b.h / 2 + 1, { size: 12, weight: 700, spacing: 0.12, align: 'left', color: TOKENS.bone, alpha: fade });
    }
    drawText(ctx, '每局结算获得信用点 · 永久强化', ix, y + 62, { size: 10, mono: true, spacing: 0.04, align: 'left', color: TOKENS.steel, alpha: fade });
    drawRule(ctx, ix, N_HEAD_H - 6, iw, undefined, fade);

    BASE_NODE_IDS.forEach((id, i) => {
      const r = this.rects[i];
      if (r) this.drawNode(ctx, id, r, i === this.focus, records, fade * clamp((this.time - 0.08 * i) / 0.25, 0, 1));
    });
    // 底部说明
    drawText(ctx, '点按节点升级', w / 2, h - 16, { size: 10, weight: 500, spacing: 0.2, align: 'center', color: rgba(TOKENS.bone, 0.5), alpha: fade });
  }

  private backHot = false;

  private drawNode(ctx: CanvasRenderingContext2D, id: BaseNodeId, r: Rect, active: boolean, records: Records, alpha: number): void {
    const def = BASE_NODE_DEFS[id];
    const lv = records.base[id];
    const max = baseNodeMaxLevel(id);
    const price = baseNodePrice(id, lv);
    const affordable = price !== null && records.credits >= price;
    const fb = this.feedback[id];
    const fbK = fb ? fb.t / FEEDBACK_TIME : 0;
    // 失败时整行左右抖动
    const shake = fb && !fb.ok ? Math.sin(fb.t * 60) * 5 * fbK : 0;
    const x = Math.round(r.x + shake);
    const y = Math.round(r.y);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = active ? rgba(TOKENS.signal, 0.12) : rgba(TOKENS.ink, 0.55);
    ctx.fillRect(x, y, r.w, r.h);
    // 成功时闪琥珀
    if (fb?.ok && fbK > 0) {
      ctx.fillStyle = rgba(TOKENS.signal, 0.35 * fbK);
      ctx.fillRect(x, y, r.w, r.h);
    }
    ctx.strokeStyle = fb && !fb.ok && fbK > 0 ? rgba(TOKENS.alarm, 0.4 + 0.6 * fbK) : active ? TOKENS.signal : rgba(TOKENS.bone, 0.24);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, r.w - 1, r.h - 1);
    // 左侧节点色竖条
    ctx.fillStyle = def.color;
    ctx.fillRect(x, y, 3, r.h);
    ctx.restore();

    const narrow = this.narrow;
    const lx = x + (narrow ? 14 : 18);
    const rx = x + r.w - (narrow ? 12 : 16);
    // 第一行：名称 + 定位 | 价格
    const nameSize = narrow ? 15 : 17;
    drawText(ctx, def.name, lx, y + (narrow ? 22 : 24), { size: nameSize, weight: 700, spacing: 0.1, align: 'left', color: TOKENS.bone, alpha });
    const nameW = measureText(ctx, def.name, { size: nameSize, weight: 700, spacing: 0.1 });
    drawText(ctx, def.summary, lx + nameW + 10, y + (narrow ? 23 : 25), { size: 10, weight: 600, spacing: 0.2, align: 'left', color: TOKENS.steel, alpha });
    if (price === null) {
      drawTag(ctx, '已满级', rx, y + 24, { size: 11, align: 'right', bg: TOKENS.steel, alpha });
    } else {
      const denied = fb && !fb.ok && fbK > 0;
      const priceColor = denied || !affordable ? TOKENS.alarm : TOKENS.signal;
      const priceText = price.toLocaleString('en-US');
      const ps = { size: 16, weight: 800, mono: true, align: 'right', color: priceColor, alpha } as const;
      drawText(ctx, priceText, rx, y + 24, ps);
      drawCreditIcon(ctx, rx - measureText(ctx, priceText, ps) - 12, y + 24, 6, priceColor, alpha);
      if (denied) drawText(ctx, '信用点不足', rx, y + 46, { size: 11, weight: 700, spacing: 0.12, align: 'right', color: TOKENS.alarm, alpha: alpha * fbK });
    }

    // 第二行：等级刻度
    for (let l = 0; l < max; l++) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = l < lv ? def.color : rgba(TOKENS.bone, 0.14);
      ctx.fillRect(lx + l * (PIP + 4), y + 41, PIP, PIP);
      ctx.restore();
    }
    drawText(ctx, `LV ${lv}/${max}`, lx + max * (PIP + 4) + 8, y + 46, { size: 11, mono: true, align: 'left', color: TOKENS.boneDim, alpha });

    // 第三行：当前效果 → 下一级效果（窄屏：两行分别显示，避免溢出）
    if (this.narrow) {
      const es = { size: 11, align: 'left', color: rgba(TOKENS.bone, 0.85), alpha } as const;
      if (price === null) {
        drawText(ctx, def.effect(lv), lx, y + 70, es);
      } else {
        drawText(ctx, def.effect(lv), lx, y + 66, { ...es, color: rgba(TOKENS.bone, 0.6) });
        drawText(ctx, `→ ${def.effect(lv + 1)}`, lx, y + 82, { ...es, color: TOKENS.signal });
      }
      return;
    }
    const effect = price === null ? def.effect(lv) : `${def.effect(lv)}  →  ${def.effect(lv + 1)}`;
    drawText(ctx, effect, lx, y + 68, { size: 12, align: 'left', color: rgba(TOKENS.bone, 0.85), alpha });
  }

  private layout(w: number, h: number): { cx: number; cy: number; cw: number } {
    // 窄屏 = 竖屏手机（宽 <640）或横屏手机（高 <520，桌面卡片 ~480 高放不下）
    this.narrow = w < 640 || h < 520;
    if (this.narrow) {
      const cw = w - N_PAD * 2;
      const top = N_HEAD_H + 4;
      // 节点高度按剩余空间均分（保证三张卡都在屏内），上限 100
      const avail = h - top - 28 - N_NODE_GAP * (BASE_NODE_IDS.length - 1);
      const nh = Math.max(60, Math.min(100, avail / BASE_NODE_IDS.length));
      if (h < 520 && w >= 640) {
        // 横屏手机：三张卡并排一行，各占 1/3
        const gap = 10;
        const kw = (cw - gap * (BASE_NODE_IDS.length - 1)) / BASE_NODE_IDS.length;
        const kh = Math.max(120, Math.min(h - top - 24, 200));
        this.rects = BASE_NODE_IDS.map((_, i) => ({ x: N_PAD + i * (kw + gap), y: top, w: kw, h: kh }));
      } else {
        this.rects = BASE_NODE_IDS.map((_, i) => ({ x: N_PAD, y: top + i * (nh + N_NODE_GAP), w: cw, h: nh }));
      }
      this.backRect = { x: w - N_PAD - BACK_BTN - 10, y: 14, w: BACK_BTN + 10, h: BACK_BTN };
      return { cx: N_PAD, cy: 0, cw };
    }
    const cw = Math.min(CARD_W, w - 32);
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(16, (h - CARD_H) / 2));
    const top = cy + PAD + HEAD_H;
    this.rects = BASE_NODE_IDS.map((_, i) => ({ x: cx + PAD, y: top + i * (NODE_H + NODE_GAP), w: cw - PAD * 2, h: NODE_H }));
    return { cx, cy, cw };
  }
}
