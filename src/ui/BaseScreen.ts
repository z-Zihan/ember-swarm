import { clamp, easeOutCubic } from '../game/math';
import type { Records } from '../game/save';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { BASE_BRANCHES, BASE_NODE_DEFS, baseNodeMaxLevel, baseNodePrice, baseNodesOfBranch, basePrereqMissing, type BaseBranch, type BaseNodeId } from '../systems/BaseTree';
import type { Input } from '../systems/Input';
import { drawCreditIcon } from './icons';
import { contains, dimScreen, drawKeyRow, drawPanel, drawTag, drawText, measureText, wrapText, type Rect } from './widgets';

/**
 * 基地改装屏动作：尝试升级某节点 / 返回标题。
 * 前置未满足时不发出 buy（屏内直接给出「需要 X n 级」反馈）；买不买得起由 Game 调存档判定后回调 confirm / deny。
 */
export type BaseAction = { kind: 'buy'; id: BaseNodeId } | { kind: 'back' };

/** 打开后短暂屏蔽输入，避免标题画面的 Enter 连按直接购买 */
const INPUT_DELAY = 0.25;
/** 购买成功 / 失败反馈的持续时间 */
const FEEDBACK_TIME = 0.6;
/** 等级刻度方格尺寸 */
const PIP = 9;

const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['↑', '↓'], '选择'],
  [['←', '→'], '换分支'],
  [['Enter'], '升级'],
  [['Esc'], '返回'],
];

/**
 * 基地改装屏（v1.0.4 六分支 53 节点）：标题画面的子界面，花信用点永久升级基地节点。
 * 左侧（手机：顶部）六个分支页签；右侧（手机：下方可拖动列表）是当前分支的节点。
 * Enter / 点击节点 = 升级；前置未满足的节点显示锁与所需前置；Esc / Backspace = 返回标题。
 */
export class BaseScreen {
  private branch: BaseBranch = 'F';
  private focus = 0;
  private time = 0;
  /** 触屏设备：隐藏底部键位提示 */
  private touch = false;
  /** 窄屏（手机竖屏）布局 */
  private narrow = false;
  /** 横屏手机（高 <520） */
  private short = false;
  private backRect: Rect | null = null;
  private tabRects: Rect[] = [];
  private listRect: Rect | null = null;
  private rects: Rect[] = [];
  /** 列表滚动偏移（像素） */
  private scroll = 0;
  private dragging = false;
  private downAt: { x: number; y: number } | null = null;
  /** 每个节点的反馈计时与类型 */
  private feedback: Partial<Record<BaseNodeId, { t: number; ok: boolean; reason?: string }>> = {};

  open(branch?: BaseBranch): void {
    this.time = 0;
    this.focus = 0;
    this.scroll = 0;
    if (branch) this.branch = branch;
    this.feedback = {};
  }

  /** 升级成功反馈 */
  confirm(id: BaseNodeId): void {
    this.feedback[id] = { t: FEEDBACK_TIME, ok: true };
  }

  /** 信用点不足 / 已满级反馈 */
  deny(id: BaseNodeId): void {
    this.feedback[id] = { t: FEEDBACK_TIME, ok: false };
  }

  private nodes() {
    return baseNodesOfBranch(this.branch);
  }

  update(dt: number, input: Input, w: number, h: number): BaseAction | null {
    this.time += dt;
    this.touch = !input.showKeyHints;
    for (const id in this.feedback) {
      const fb = this.feedback[id as BaseNodeId];
      if (fb) fb.t = Math.max(0, fb.t - dt);
    }
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    if (input.pressedAny('Escape', 'Backspace')) return { kind: 'back' };
    const nodes = this.nodes();
    const n = nodes.length;
    const bi = BASE_BRANCHES.findIndex((b) => b.id === this.branch);

    // 滚轮 / 触屏拖动
    if (input.wheelY && this.listRect && contains(this.listRect, input.mouse)) this.scroll += input.wheelY * 0.6;
    // 分支切换
    if (input.pressedAny('ArrowLeft', 'KeyA', 'BracketLeft', 'KeyQ')) this.setBranch(BASE_BRANCHES[(bi - 1 + BASE_BRANCHES.length) % BASE_BRANCHES.length]!.id);
    if (input.pressedAny('ArrowRight', 'KeyD', 'BracketRight', 'KeyE')) this.setBranch(BASE_BRANCHES[(bi + 1) % BASE_BRANCHES.length]!.id);
    if (input.pressedAny('Tab')) this.setBranch(BASE_BRANCHES[(bi + 1) % BASE_BRANCHES.length]!.id);

    if (input.mouseMoved && !this.dragging) {
      const ti = this.tabRects.findIndex((r) => contains(r, input.mouse));
      if (ti >= 0) this.hoverTab = ti;
      const i = this.visibleRects().findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.focus = this.rowIndexOf(i);
    }
    if (input.pressedAny('ArrowUp', 'KeyW')) {
      this.focus = (this.focus - 1 + n) % n;
      this.scrollToFocus();
    }
    if (input.pressedAny('ArrowDown', 'KeyS')) {
      this.focus = (this.focus + 1) % n;
      this.scrollToFocus();
    }
    const cur = nodes[this.focus];
    if (cur && input.pressedAny('Enter', 'Space', 'NumpadEnter')) return this.tryBuy(cur.id);
    // 触屏拖动列表
    // dragDY 是本帧位移（每帧清零），逐帧累加
    if (input.dragDY !== 0) {
      if (!this.dragging) {
        this.dragging = true;
      }
      this.scroll -= input.dragDY;
    }
    const click = input.consumeClick();
    if (click) {
      this.dragging = false;
      if (this.backRect && contains(this.backRect, click)) return { kind: 'back' };
      const ti = this.tabRects.findIndex((r) => contains(r, click));
      if (ti >= 0) {
        this.setBranch(BASE_BRANCHES[ti]!.id);
        return null;
      }
      // 点击的是列表里的哪一行（按内容坐标）
      const i = this.visibleRects().findIndex((r) => contains(r, click));
      if (i < 0) return null;
      const row = this.rowIndexOf(i);
      this.focus = row;
      const hit = nodes[row];
      if (hit) return this.tryBuy(hit.id);
    }
    void this.downAt;
    return null;
  }

  private hoverTab = -1;

  private setBranch(id: BaseBranch): void {
    if (id === this.branch) return;
    this.branch = id;
    this.focus = 0;
    this.scroll = 0;
  }

  /** 发起购买：前置不满足时屏内直接反馈，不打到存档 */
  private tryBuy(id: BaseNodeId): BaseAction | null {
    const lv = this.recordsCache?.base[id] ?? 0;
    if (baseNodePrice(id, lv) === null) {
      this.feedback[id] = { t: FEEDBACK_TIME, ok: false };
      return null;
    }
    const missing = basePrereqMissing(id, this.recordsCache?.base ?? ({} as never));
    if (missing.length > 0) {
      this.feedback[id] = { t: FEEDBACK_TIME, ok: false, reason: `需要 ${missing.join('、')}` };
      return null;
    }
    return { kind: 'buy', id };
  }

  /** draw 时缓存的记录（tryBuy 判前置用） */
  private recordsCache: Records | null = null;

  /** 可见行矩形 = 实际行矩形按 scroll 平移后的位置（点击判定用） */
  private visibleRects(): Rect[] {
    return this.rects.map((r) => ({ ...r, y: r.y - this.scroll }));
  }

  private rowIndexOf(visibleIndex: number): number {
    // rects 只包含分支内的全部节点，顺序与 nodes() 一致
    return visibleIndex;
  }

  private scrollToFocus(): void {
    const r = this.rects[this.focus];
    if (!r || !this.listRect) return;
    const top = r.y - this.scroll;
    const bottom = top + r.h;
    if (top < this.listRect.y) this.scroll -= this.listRect.y - top;
    else if (bottom > this.listRect.y + this.listRect.h) this.scroll += bottom - (this.listRect.y + this.listRect.h);
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, records: Records): void {
    this.recordsCache = records;
    const fade = easeOutCubic(clamp(this.time / 0.35, 0, 1));
    this.layout(w, h);
    // 列表高度限制滚动范围
    const lastRow = this.rects[this.rects.length - 1];
    const contentH = lastRow ? lastRow.y + lastRow.h - (this.listRect?.y ?? 0) : 0;
    const maxScroll = Math.max(0, contentH - (this.listRect?.h ?? 0));
    this.scroll = clamp(this.scroll, 0, maxScroll);

    if (this.narrow) {
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = PALETTE.panel;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      this.drawHeader(ctx, w, fade, records, true);
    } else {
      dimScreen(ctx, w, h, 0.6 * fade);
      const { cx, cy, cw, ch } = this.panelRect;
      drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch }, TOKENS.signal, fade);
      this.drawHeader(ctx, w, fade, records, false);
    }

    // 分支页签
    BASE_BRANCHES.forEach((b, i) => {
      const r = this.tabRects[i];
      if (!r) return;
      const on = b.id === this.branch;
      const hot = this.hoverTab === i && !on;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = on ? rgba(b.color, 0.22) : hot ? rgba(TOKENS.bone, 0.08) : 'rgba(0,0,0,0.18)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      if (on) {
        ctx.fillStyle = b.color;
        ctx.fillRect(r.x, r.y + r.h - 3, r.w, 3);
      }
      ctx.strokeStyle = on ? rgba(b.color, 0.7) : rgba(TOKENS.bone, 0.14);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w) - 1, Math.round(r.h) - 1);
      ctx.restore();
      const nameSize = this.narrow ? 13 : this.short ? 12 : 15;
      drawText(ctx, b.name, r.x + r.w / 2, r.y + (this.narrow || this.short ? r.h / 2 + 1 : r.h / 2 - 7), { size: nameSize, weight: 800, spacing: 0.12, align: 'center', color: on ? TOKENS.bone : rgba(TOKENS.bone, 0.72), alpha: fade });
      if (!this.narrow && !this.short) drawText(ctx, b.sub, r.x + r.w / 2, r.y + r.h / 2 + 12, { size: 10, weight: 500, spacing: 0.06, align: 'center', color: on ? rgba(b.color, 0.95) : TOKENS.steel, alpha: fade });
    });

    // 节点列表（裁剪到列表区域）
    const list = this.listRect;
    if (list) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(list.x, list.y, list.w, list.h);
      ctx.clip();
      const nodes = this.nodes();
      nodes.forEach((def, i) => {
        const r = this.rects[i];
        if (!r) return;
        const vr = { ...r, y: r.y - this.scroll };
        if (vr.y + vr.h < list.y || vr.y > list.y + list.h) return;
        this.drawNode(ctx, def, vr, i === this.focus && !this.touch ? 1 : i === this.focus ? 0.6 : 0, records, fade * clamp((this.time - 0.05 * i) / 0.25, 0, 1));
      });
      // 滚动提示
      if (maxScroll > 0) {
        const k = this.scroll / maxScroll;
        ctx.fillStyle = rgba(TOKENS.bone, 0.18);
        ctx.fillRect(list.x + list.w - 3, list.y + 4, 3, list.h - 8);
        ctx.fillStyle = rgba(TOKENS.signal, 0.8);
        const th = Math.max(24, (list.h - 8) * Math.min(1, list.h / contentH));
        ctx.fillRect(list.x + list.w - 3, list.y + 4 + (list.h - 8 - th) * k, 3, th);
      }
      ctx.restore();
    }

    const label = { size: 12, weight: 500, spacing: 0.16, align: 'right', color: rgba(TOKENS.bone, 0.78), alpha: fade } as const;
    if (!this.touch) {
      const { cx, cy, cw, ch } = this.panelRect;
      drawKeyRow(ctx, KEY_HINTS, cx + cw - 24, cy + ch - 22, label);
    } else {
      drawText(ctx, '上下拖动查看 · 点按节点升级', w / 2, h - 14, { size: 10, weight: 500, spacing: 0.2, align: 'center', color: rgba(TOKENS.bone, 0.5), alpha: fade });
    }
  }

  /** 标题区：角标 + 大标题 + 持有信用点（手机：右上角返回按钮） */
  private drawHeader(ctx: CanvasRenderingContext2D, w: number, fade: number, records: Records, mobile: boolean): void {
    const { cx, cy, cw } = this.panelRect;
    const ix = mobile ? 14 : cx + 26;
    const iw = mobile ? w - 28 : cw - 52;
    let y = mobile ? 20 : cy + 34;
    drawText(ctx, '第七避难所', ix, y, { size: 10, weight: 600, spacing: 0.28, align: 'left', color: TOKENS.steel, alpha: fade });
    const titleSize = this.short ? 26 : mobile ? 30 : 40;
    y += this.short ? 30 : mobile ? 34 : 44;
    drawText(ctx, '基地改装', ix - 1, y, { size: titleSize, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade, shadow: true });
    // 持有信用点
    const creditText = records.credits.toLocaleString('en-US');
    const creditSize = mobile ? 18 : 26;
    const creditRight = mobile ? w - 14 - 72 : ix + iw;
    const creditStyle = { size: creditSize, weight: 800, mono: true, align: 'right', color: TOKENS.signal, alpha: fade } as const;
    drawText(ctx, creditText, creditRight, y, creditStyle);
    drawCreditIcon(ctx, creditRight - measureText(ctx, creditText, creditStyle) - (mobile ? 12 : 16), y, mobile ? 7 : 9, TOKENS.signal, fade);
    drawText(ctx, '持有信用点', creditRight, y - (mobile ? 26 : 30), { size: 10, weight: 600, spacing: 0.22, align: 'right', color: TOKENS.steel, alpha: fade });
    drawText(ctx, '效果从下一局开始 · 前两次购买就能改变操作习惯', ix, y + 26, { size: 10, mono: true, spacing: 0.04, align: 'left', color: TOKENS.steel, alpha: fade });
    // 返回按钮（手机 / 短屏）
    const b = this.backRect;
    if (b) {
      ctx.save();
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = rgba(TOKENS.bone, 0.08);
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = rgba(TOKENS.bone, 0.3);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w) - 1, Math.round(b.h) - 1);
      ctx.restore();
      drawText(ctx, '‹ 返回', b.x + b.w / 2, b.y + b.h / 2 + 1, { size: 12, weight: 700, spacing: 0.1, align: 'center', color: TOKENS.bone, alpha: fade });
    }
  }

  private drawNode(ctx: CanvasRenderingContext2D, def: (typeof BASE_NODE_DEFS)[BaseNodeId], r: Rect, activeK: number, records: Records, alpha: number): void {
    const lv = records.base[def.id] ?? 0;
    const max = baseNodeMaxLevel(def.id);
    const price = baseNodePrice(def.id, lv);
    const affordable = price !== null && records.credits >= price;
    const missing = basePrereqMissing(def.id, records.base);
    const locked = missing.length > 0;
    const fb = this.feedback[def.id];
    const fbK = fb ? fb.t / FEEDBACK_TIME : 0;
    const shake = fb && !fb.ok ? Math.sin(fb.t * 60) * 5 * fbK : 0;
    const x = Math.round(r.x + shake);
    const y = Math.round(r.y);
    const compact = this.narrow || this.short;

    ctx.save();
    ctx.globalAlpha = alpha * (locked ? 0.78 : 1);
    ctx.fillStyle = activeK > 0 ? rgba(def.color, 0.08 + 0.1 * activeK) : rgba(TOKENS.ink, 0.55);
    ctx.fillRect(x, y, r.w, r.h);
    if (fb?.ok && fbK > 0) {
      ctx.fillStyle = rgba(TOKENS.signal, 0.35 * fbK);
      ctx.fillRect(x, y, r.w, r.h);
    }
    ctx.strokeStyle = fb && !fb.ok && fbK > 0 ? rgba(TOKENS.alarm, 0.4 + 0.6 * fbK) : activeK > 0 ? rgba(def.color, 0.9) : rgba(TOKENS.bone, 0.2);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, r.w - 1, r.h - 1);
    ctx.fillStyle = def.color;
    ctx.fillRect(x, y, 3, r.h);
    ctx.restore();

    const lx = x + (compact ? 12 : 16);
    const rx = x + r.w - (compact ? 10 : 14);
    const row1 = y + (this.short ? 15 : compact ? 16 : 17);
    const nameSize = compact ? 13 : 15;
    drawText(ctx, def.name, lx, row1, { size: nameSize, weight: 700, spacing: 0.08, align: 'left', color: locked ? rgba(TOKENS.bone, 0.6) : TOKENS.bone, alpha });
    // 等级刻度
    let px = lx + measureText(ctx, def.name, { size: nameSize, weight: 700, spacing: 0.08 }) + 10;
    for (let l = 0; l < max; l++) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = l < lv ? def.color : rgba(TOKENS.bone, 0.16);
      ctx.fillRect(px + l * (PIP + 3), row1 - PIP / 2, PIP, PIP);
      ctx.restore();
    }
    px += max * (PIP + 3) + 4;
    drawText(ctx, `${lv}/${max}`, px, row1, { size: 10, mono: true, align: 'left', color: TOKENS.boneDim, alpha });
    // 右侧：价格 / 满级 / 锁
    if (locked) {
      drawTag(ctx, `🔒 ${missing.join(' ')}`, rx, row1, { size: 10, align: 'right', bg: TOKENS.alarm, alpha });
    } else if (price === null) {
      drawTag(ctx, '已满级', rx, row1, { size: 10, align: 'right', bg: TOKENS.steel, alpha });
    } else {
      const denied = fb && !fb.ok && fbK > 0;
      const priceColor = denied || !affordable ? TOKENS.alarm : TOKENS.signal;
      const priceText = price.toLocaleString('en-US');
      const ps = { size: compact ? 13 : 15, weight: 800, mono: true, align: 'right', color: priceColor, alpha } as const;
      drawText(ctx, priceText, rx, row1, ps);
      drawCreditIcon(ctx, rx - measureText(ctx, priceText, ps) - 10, row1, 5, priceColor, alpha);
    }
    // 第二行：效果（当前 → 下一级），窄屏换行最多两行
    const es = { size: compact ? 10.5 : 11.5, align: 'left' as const, color: rgba(TOKENS.bone, 0.85), alpha };
    const availW = r.w - (compact ? 24 : 32);
    let text: string;
    if (price === null) text = def.effect(lv);
    else if (lv === 0) text = def.effect(1);
    else text = `${def.effect(lv)} → ${def.effect(lv + 1)}`;
    const lines = wrapText(ctx, text, availW, es.size).slice(0, compact ? 2 : 1);
    lines.forEach((ln, i) => drawText(ctx, ln, lx, y + (this.short ? 32 : compact ? 34 : 40) + i * (compact ? 13 : 14), es));
    // 失败原因
    if (fb && !fb.ok && fbK > 0) {
      const why = fb.reason ?? (price === null ? '已满级' : '信用点不足');
      drawText(ctx, why, rx, y + r.h - (compact ? 9 : 12), { size: 10, weight: 700, spacing: 0.1, align: 'right', color: TOKENS.alarm, alpha: alpha * fbK });
    }
  }

  private panelRect = { cx: 0, cy: 0, cw: 0, ch: 0 };

  private layout(w: number, h: number): void {
    this.narrow = w < 640;
    this.short = !this.narrow && h < 520;
    const nodes = this.nodes();
    const n = nodes.length;
    if (this.narrow) {
      // 竖屏手机：整屏面板；顶部标题 92 + 页签 44；列表占余下空间，可拖动
      const pad = 12;
      const tabY = 96;
      const tabH = 44;
      const tabW = (w - pad * 2 - 5 * 4) / 6;
      this.tabRects = BASE_BRANCHES.map((_, i) => ({ x: pad + i * (tabW + 4), y: tabY, w: tabW, h: tabH }));
      const listY = tabY + tabH + 8;
      const listH = h - listY - 28;
      this.listRect = { x: pad, y: listY, w: w - pad * 2, h: listH };
      const rowH = 62;
      const gap = 6;
      this.rects = nodes.map((_, i) => ({ x: pad, y: listY + i * (rowH + gap), w: w - pad * 2, h: rowH }));
      this.backRect = { x: w - pad - 70, y: 16, w: 70, h: 32 };
      this.panelRect = { cx: pad, cy: 0, cw: w - pad * 2, ch: h };
      return;
    }
    const short = this.short;
    const cw = Math.min(short ? 760 : 860, w - 24);
    const cx = Math.round((w - cw) / 2);
    const headH = short ? 62 : 124;
    const ch = Math.min(h - 16, headH + (short ? 48 : 52) * n + (short ? 4 : 5) * (n - 1) + (short ? 16 : 40));
    const cy = Math.round(Math.max(8, (h - ch) / 2));
    this.panelRect = { cx, cy, cw, ch };
    const pad = short ? 14 : 26;
    const tabW = short ? 118 : 150;
    const tabH = short ? 48 : 62;
    const tabX = cx + pad;
    const tabY = cy + headH;
    const gapT = short ? 5 : 8;
    this.tabRects = BASE_BRANCHES.map((_, i) => ({ x: tabX, y: tabY + i * (tabH + gapT), w: tabW, h: tabH }));
    const listX = tabX + tabW + (short ? 10 : 18);
    const listY = tabY;
    const listH = ch - headH - (short ? 12 : 44);
    const listW = cx + cw - pad - listX;
    this.listRect = { x: listX, y: listY, w: listW, h: listH };
    const rowH = short ? 48 : 52;
    const gap = short ? 4 : 5;
    this.rects = nodes.map((_, i) => ({ x: listX, y: listY + i * (rowH + gap), w: listW, h: rowH }));
    this.backRect = short ? { x: cx + cw - pad - 70, y: cy + 16, w: 70, h: 30 } : null;
  }
}
