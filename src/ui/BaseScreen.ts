import { clamp, easeOutCubic } from '../game/math';
import type { Records } from '../game/save';
import { rgba, TOKENS } from '../render/color';
import { BASE_NODE_DEFS, BASE_NODE_IDS, baseNodeMaxLevel, baseNodePrice, type BaseNodeId } from '../systems/BaseTree';
import type { Input } from '../systems/Input';
import { drawCreditIcon } from './icons';
import { contains, dimScreen, drawKeyRow, drawPanel, drawRule, drawTag, drawText, measureText, type Rect } from './widgets';

/** 基地界面动作：尝试升级某节点 / 返回标题（是否买得起由 Game 调存档判定后回调 confirm / deny） */
export type BaseAction = { kind: 'buy'; id: BaseNodeId } | { kind: 'back' };

const CARD_W = 520;
const PAD = 26;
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

    const lx = x + 18;
    const rx = x + r.w - 16;
    // 第一行：名称 + 定位 | 价格
    drawText(ctx, def.name, lx, y + 24, { size: 17, weight: 700, spacing: 0.1, align: 'left', color: TOKENS.bone, alpha });
    const nameW = measureText(ctx, def.name, { size: 17, weight: 700, spacing: 0.1 });
    drawText(ctx, def.summary, lx + nameW + 12, y + 25, { size: 11, weight: 600, spacing: 0.2, align: 'left', color: TOKENS.steel, alpha });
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

    // 第三行：当前效果 → 下一级效果
    const effect = price === null ? def.effect(lv) : `${def.effect(lv)}  →  ${def.effect(lv + 1)}`;
    drawText(ctx, effect, lx, y + 68, { size: 12, align: 'left', color: rgba(TOKENS.bone, 0.85), alpha });
  }

  private layout(w: number, h: number): { cx: number; cy: number; cw: number } {
    const cw = Math.min(CARD_W, w - 32);
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(16, (h - CARD_H) / 2));
    const top = cy + PAD + HEAD_H;
    this.rects = BASE_NODE_IDS.map((_, i) => ({ x: cx + PAD, y: top + i * (NODE_H + NODE_GAP), w: cw - PAD * 2, h: NODE_H }));
    return { cx, cy, cw };
  }
}
