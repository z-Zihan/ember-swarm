import { clamp, easeOutCubic } from '../game/math';
import type { Records } from '../game/save';
import { ASSET } from '../render/assets';
import { rgba, TOKENS } from '../render/color';
import { BASE_BRANCHES, BASE_NODE_DEFS, baseNodeMaxLevel, baseNodePrice, baseNodesOfBranch, basePrereqMissing, baseGoalStatus, getBaseTarget, setBaseTarget, type BaseBranch, type BaseNodeId } from '../systems/BaseTree';
import type { Input } from '../systems/Input';
import { baseNodeArtOf, drawNodeIcon } from './baseNodeArt';
import { drawCreditIcon } from './icons';
import {
  backRectFor,
  contains,
  drawKeyRow,
  drawPageHeader,
  drawPanel,
  drawScreenBackdrop,
  drawSegmentedTabs,
  drawTag,
  drawText,
  fitTextStyle,
  isPressed,
  measureText,
  MIN_TOUCH,
  PAGE_SIDE,
  TAG_H,
  tagSize,
  TYPE,
  wrapText,
  type Rect,
  roundPath,
  ellipsize,
} from './widgets';

/**
 * 基地改装屏动作：尝试升级某节点 / 返回标题。
 * 前置未满足时不发出 buy（屏内直接给出「需要 X n 级」反馈）；买不买得起由 Game 调存档判定后回调 confirm / deny。
 */
// v1.8.0：核对时只传节点。购买还需核实画面上的等级，避免按旧报价买到下一档。
export type BaseAction = { kind: 'buy'; id: BaseNodeId; level: number } | { kind: 'refresh'; id: BaseNodeId } | { kind: 'back' };

/** 打开后短暂屏蔽输入，避免标题画面的 Enter 连按直接购买 */
const INPUT_DELAY = 0.25;
/** 购买成功 / 失败反馈的持续时间 */
const FEEDBACK_TIME = 0.6;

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
  /** 淡入是否已结束（结束后底图不透明，下层标题页可省略不画） */
  get settled(): boolean { return this.time >= 0.35; }
  /** 触屏设备：隐藏底部键位提示 */
  private touch = false;
  /** 窄屏（手机竖屏）布局 */
  private narrow = false;
  /** 横屏手机（高 <520） */
  private short = false;
  private backRect: Rect | null = null;
  private tabScroll = 0;
  private tabViewport: Rect | null = null;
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
    this.tabScroll = 0;
    if (branch) this.branch = branch;
    this.feedback = {};
    this.recordsCache = null;
  }

  // v1.8.0：购买未确认时，所有节点先用于核对。新画面绘制前清掉旧报价。
  private needsCheck = false;
  get awaitingCheck(): boolean { return this.needsCheck; }
  refreshed(): void {
    this.needsCheck = false;
    this.recordsCache = null;
    this.feedback = {};
  }

  /** 升级成功反馈 */
  confirm(id: BaseNodeId): void {
    this.feedback[id] = { t: FEEDBACK_TIME, ok: true };
  }

  /** 信用点不足 / 已满级反馈 */
  deny(id: BaseNodeId, needsCheck = false): void {
    // v1.8.0：画面显示能买，实际却被拒绝时，也先核实最新余额和等级。
    const seen = this.recordsCache;
    const price = seen && baseNodePrice(id, seen.base[id]);
    this.needsCheck = needsCheck || !!seen && price !== null && seen.credits >= price;
    const reason = this.needsCheck ? '购买未确认，点一下核对' : undefined;
    this.feedback[id] = { t: FEEDBACK_TIME, ok: false, reason };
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

    const overTabs = this.tabViewport && contains(this.tabViewport, input.mouse);
    if (overTabs && (input.wheelY || input.dragDY)) {
      this.tabScroll += input.wheelY * 0.6 - input.dragDY;
      this.layout(w, h);
    }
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
    if (input.dragDY !== 0 && !overTabs) {
      if (!this.dragging) {
        this.dragging = true;
      }
      this.scroll -= input.dragDY;
    }
    const click = input.consumeClick();
    if (click) {
      this.dragging = false;
      if (this.backRect && contains(this.backRect, click)) return { kind: 'back' };
      const ti = !this.tabViewport || contains(this.tabViewport, click) ? this.tabRects.findIndex((r) => contains(r, click)) : -1;
      if (ti >= 0) {
        this.setBranch(BASE_BRANCHES[ti]!.id);
        return null;
      }
      // 点击的是列表里的哪一行（按内容坐标）
      if (!this.listRect || !contains(this.listRect, click)) return null;
      const i = this.visibleRects().findIndex((r) => contains(r, click));
      if (i < 0) return null;
      const row = this.rowIndexOf(i);
      this.focus = row;
      const hit = nodes[row];
      if (!hit) return null;
      // 行尾的 ☆：设为 / 取消改装目标（已升满的节点不显示也不响应）
      const vr = this.visibleRects()[i];
      const lvNow = this.recordsCache?.base[hit.id] ?? 0;
      if (vr && baseNodePrice(hit.id, lvNow) !== null && contains({ x: vr.x + vr.w - 40, y: vr.y + vr.h - 40, w: 40, h: 40 }, click)) {
        const next = getBaseTarget() === hit.id ? null : hit.id;
        // 本机不允许写存储时如实提示（目标只在这一次点击里没存下来）
        const saved = setBaseTarget(next);
        this.feedback[hit.id] = saved ? { t: FEEDBACK_TIME, ok: true } : { t: FEEDBACK_TIME, ok: false, reason: '本机浏览器不允许保存目标' };
        return null;
      }
      return this.tryBuy(hit.id);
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
    if (!this.recordsCache) return null;
    if (this.needsCheck) return { kind: 'refresh', id };
    const lv = this.recordsCache.base[id];
    if (baseNodePrice(id, lv) === null) {
      this.feedback[id] = { t: FEEDBACK_TIME, ok: false };
      return null;
    }
    const missing = basePrereqMissing(id, this.recordsCache.base);
    if (missing.length > 0) {
      this.feedback[id] = { t: FEEDBACK_TIME, ok: false, reason: `需要 ${missing.join('、')}` };
      return null;
    }
    return { kind: 'buy', id, level: lv };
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

    // 统一极暗底图，消除纯黑割裂
    drawScreenBackdrop(ctx, w, h, fade, ASSET.title);

    if (!this.narrow) {
      const { cx, cy, cw, ch } = this.panelRect;
      drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch }, TOKENS.signal, fade, 0.88);
    }
    this.drawHeader(ctx, w, fade, records, this.narrow);

    // 统一分段页签（6 分支）
    ctx.save();
    if (this.tabViewport) {
      const v = this.tabViewport;
      ctx.beginPath();
      ctx.rect(v.x, v.y, v.w, v.h);
      ctx.clip();
    }
    drawSegmentedTabs(
      ctx,
      this.tabRects,
      BASE_BRANCHES.map((b, i) => ({
        label: b.name,
        sub: !this.narrow && !this.short ? b.sub : undefined,
        active: b.id === this.branch,
        accent: b.color,
        hovered: this.hoverTab === i,
      })),
      fade,
      { textSize: this.narrow ? 12 : this.short ? 12 : 14, subSize: TYPE.note },
    );
    ctx.restore();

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
    if (this.needsCheck) {
      const hint = this.touch ? '点按改装核对存档 · 不扣信用点' : '按 Enter 核对存档 · 不扣信用点';
      drawText(ctx, hint, w / 2, h - 13, { ...label, align: 'center' });
    } else if (!this.touch) {
      const { cx, cy, cw, ch } = this.panelRect;
      drawKeyRow(ctx, KEY_HINTS, cx + cw - 20, cy + ch - 18, label);
    } else {
      drawText(ctx, '上下拖动查看 · 点按节点升级', w / 2, h - 13, { size: TYPE.note, weight: 500, spacing: 0.14, align: 'center', color: TOKENS.steel, alpha: fade });
    }
  }

  /** 统一子页顶栏：左上角 76×44 返回键 + 眉标 + 标题 + 持有信用点 */
  private drawHeader(ctx: CanvasRenderingContext2D, w: number, fade: number, records: Records, mobile: boolean): void {
    const left = mobile ? PAGE_SIDE : this.panelRect.cx;
    const right = mobile ? w - PAGE_SIDE : this.panelRect.cx + this.panelRect.cw;
    const titleY = this.short ? 64 : 74;
    const back = this.backRect ?? backRectFor(w);

    drawPageHeader(ctx, w, {
      title: '基地改装',
      tag: { text: '第七避难所', color: TOKENS.steel },
      eyebrow: '永久强化终端',
      backRect: back,
      titleY,
      left,
      right,
      alpha: fade,
    });

    // 持有信用点：对齐在标题行右端（不与左上返回键冲突）
    const creditText = records.credits.toLocaleString('en-US');
    const creditSize = mobile ? 20 : 24;
    const creditStyle = { size: creditSize, weight: 800, mono: true, align: 'right', color: TOKENS.signal, alpha: fade } as const;
    drawText(ctx, creditText, right, titleY + 1, creditStyle);
    const creditW = measureText(ctx, creditText, creditStyle);
    drawCreditIcon(ctx, right - creditW - (mobile ? 13 : 16), titleY, mobile ? 7 : 8, TOKENS.signal, fade);
    drawText(ctx, '持有信用点', right, back.y + back.h / 2, {
      size: TYPE.note,
      weight: 600,
      spacing: 0.16,
      align: 'right',
      color: TOKENS.steel,
      alpha: fade,
    });

    if (!this.short) {
      const goal = baseGoalStatus(records);
      const sub = this.needsCheck ? '购买未确认 · 点任一改装核对余额和等级' : goal ? goal.text : '效果从下一局开始 · 前两次购买就能改变操作习惯';
      drawText(ctx, sub, left, titleY + 24, fitTextStyle(ctx, sub, right - left, {
        size: TYPE.note,
        mono: true,
        spacing: 0.04,
        align: 'left',
        color: this.needsCheck ? TOKENS.alarm : goal ? (goal.ready ? TOKENS.signal : TOKENS.bone) : TOKENS.steel,
        alpha: fade,
      }, 10.5));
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
    const pressed = !locked && price !== null && isPressed(r);
    const x = Math.round(r.x + shake);
    const y = Math.round(r.y) + (pressed ? 1 : 0);
    const compact = this.narrow || this.short;
    // 未升满的节点行尾有 ☆：点亮 = 改装目标（页头和结算页会提醒离它还差多少信用点）
    const showStar = price !== null;
    const isGoal = showStar && getBaseTarget() === def.id;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pressed
      ? rgba(TOKENS.ink, 0.96)
      : activeK > 0
        ? rgba(def.color, 0.08 + 0.08 * activeK)
        : locked
          ? rgba(TOKENS.ink, 0.72)
          : rgba(TOKENS.ink2, 0.85);
    roundPath(ctx, x, y, r.w, r.h, 10);
    ctx.fill();
    if (fb?.ok && fbK > 0) {
      ctx.fillStyle = rgba(TOKENS.signal, 0.32 * fbK);
      ctx.fill();
    }
    ctx.strokeStyle = fb && !fb.ok && fbK > 0
      ? rgba(TOKENS.alarm, 0.45 + 0.55 * fbK)
      : isGoal
        ? rgba(TOKENS.signal, 0.75)
        : activeK > 0
          ? rgba(def.color, 0.85)
          : rgba('#ffffff', locked ? 0.06 : 0.1);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // 物件图（public/base/<id>.webp）：图片没就绪时什么都不画，卡片保持原样
    const artKey = baseNodeArtOf(def.id);
    if (artKey) drawNodeIcon(ctx, artKey, x, y, r.h, compact, locked, alpha);

    const artPad = baseNodeArtOf(def.id) ? (compact ? 56 : 52) : 0;
    const lx = x + (compact ? 12 : 16) + artPad;
    const rx = x + r.w - (compact ? 10 : 14);
    if (showStar) {
      drawText(ctx, isGoal ? '★' : '☆', rx, y + r.h - 18, { size: 16, align: 'right', color: isGoal ? TOKENS.signal : rgba(TOKENS.bone, 0.5), alpha });
    }
    const row1 = y + (this.short ? 16 : compact ? 20 : 20);

    // 先画右侧状态并记录宽度，确保左侧标题与刻度绝不撞右列
    let rightW = 0;
    if (this.needsCheck) {
      const opts = { size: TYPE.note, align: 'right' as const, bg: TOKENS.alarm, variant: 'outline' as const, h: TAG_H, alpha };
      rightW = drawTag(ctx, '核对存档', rx, row1, opts);
    } else if (locked) {
      const lockText = missing.join(' ');
      const opts = { size: TYPE.note, align: 'right' as const, bg: TOKENS.steel, variant: 'outline' as const, h: TAG_H, icon: 'lock' as const, alpha };
      rightW = tagSize(ctx, lockText, opts).w;
      drawTag(ctx, lockText, rx, row1, opts);
    } else if (price === null) {
      const opts = { size: TYPE.note, align: 'right' as const, bg: TOKENS.steel, variant: 'outline' as const, h: TAG_H, alpha };
      rightW = tagSize(ctx, '已满级', opts).w;
      drawTag(ctx, '已满级', rx, row1, opts);
    } else {
      const denied = fb && !fb.ok && fbK > 0;
      const priceColor = denied || !affordable ? TOKENS.alarm : TOKENS.signal;
      const priceText = price.toLocaleString('en-US');
      const ps = { size: compact ? 13 : 15, weight: 800, mono: true, align: 'right', color: priceColor, alpha } as const;
      const pw = measureText(ctx, priceText, ps);
      drawText(ctx, priceText, rx, row1, ps);
      drawCreditIcon(ctx, rx - pw - 10, row1, 5, priceColor, alpha);
      rightW = pw + 18;
    }

    const leftMaxX = rx - rightW - 10;
    const lvText = `等级 ${lv}/${max}`;
    const lvW = measureText(ctx, lvText, { size: TYPE.note, mono: true });
    const pipsW = 0;
    const baseNameSize = compact ? 14 : 15;
    const maxNameW = Math.max(56, leftMaxX - lx - pipsW - 10 - lvW - 6);
    const nameStyle = fitTextStyle(
      ctx,
      def.name,
      maxNameW,
      { size: baseNameSize, weight: 700, spacing: 0.06, align: 'left', color: locked ? TOKENS.muted : TOKENS.bone, alpha },
      11.5,
    );
    drawText(ctx, def.name, lx, row1, nameStyle);

    // 等级刻度（防撞：仅在不超过右侧界限时绘制刻度与数字）
    let px = lx + measureText(ctx, def.name, nameStyle) + 10;
    // 等级用文字「等级 0/5」表示（原来是一排小方块，看不清是几格）
    {
      if (px + lvW <= leftMaxX) {
        drawText(ctx, lvText, px, row1, { size: TYPE.note, mono: true, align: 'left', color: locked ? TOKENS.muted : TOKENS.boneDim, alpha });
      }
    }

    // 第二行：效果正文（≥12pt）
    const es = { size: 12, align: 'left' as const, color: locked ? TOKENS.muted : TOKENS.boneDim, alpha };
    const availW = r.w - (compact ? 24 : 32) - (showStar ? 26 : 0);
    let text: string;
    if (price === null) text = def.effect(lv);
    else if (lv === 0) text = def.effect(1);
    else text = `${def.effect(lv)} → ${def.effect(lv + 1)}`;
    // 行高够时显示两行；被截断时在末尾补省略号，不再把触发条件硬切掉
    const maxLines = r.h >= 62 ? 2 : 1;
    const allLines = wrapText(ctx, text, availW, es.size);
    const lines = allLines.slice(0, maxLines);
    if (allLines.length > maxLines && lines.length) lines[lines.length - 1] = ellipsize(ctx, `${lines[lines.length - 1]}…`, availW, { ...es, size: es.size });
    if (fb && !fb.ok && fbK > 0) lines.pop();
    const effectY = y + (this.short ? 35 : compact ? 40 : 42);
    lines.forEach((ln, i) => drawText(ctx, ln, lx, effectY + i * 15, es));

    // 失败原因
    if (fb && !fb.ok && fbK > 0) {
      const why = fb.reason ?? (price === null ? '已满级' : '信用点不足');
      drawText(ctx, why, rx - (showStar ? 26 : 0), effectY + lines.length * 15, { size: TYPE.note, weight: 700, spacing: 0.08, align: 'right', color: TOKENS.alarm, alpha: alpha * fbK });
    }
  }

  private panelRect = { cx: 0, cy: 0, cw: 0, ch: 0 };

  private layout(w: number, h: number): void {
    this.narrow = w < 640;
    this.short = !this.narrow && h < 520;
    const nodes = this.nodes();
    // 全端统一左上角 76×44 返回键
    this.backRect = backRectFor(w);

    this.tabViewport = null;
    if (this.narrow) {
      const pad = PAGE_SIDE;
      const tabY = 112;
      const tabH = MIN_TOUCH;
      const tabW = (w - pad * 2 - 5 * 4) / 6;
      this.tabRects = BASE_BRANCHES.map((_, i) => ({ x: pad + i * (tabW + 4), y: tabY, w: tabW, h: tabH }));
      const listY = tabY + tabH + 10;
      const listH = Math.max(120, h - listY - 26);
      this.listRect = { x: pad, y: listY, w: w - pad * 2, h: listH };
      const rowH = 72;
      const gap = 6;
      this.rects = nodes.map((_, i) => ({ x: pad, y: listY + i * (rowH + gap), w: w - pad * 2, h: rowH }));
      this.panelRect = { cx: pad, cy: 0, cw: w - pad * 2, ch: h };
      return;
    }

    const short = this.short;
    const cw = Math.min(short ? 760 : 880, w - 28);
    const cx = Math.round((w - cw) / 2);
    const cy = short ? 86 : 112;
    const ch = Math.max(240, h - cy - 16);
    this.panelRect = { cx, cy, cw, ch };
    const pad = short ? 14 : 22;
    const tabW = short ? 118 : 150;
    const tabH = short ? MIN_TOUCH : 58;
    const tabX = cx + pad;
    const tabY = short ? clamp(h - BASE_BRANCHES.length * tabH - 12, cy, cy + pad) : cy + pad;
    const gapT = short ? clamp(Math.floor((h - tabY - BASE_BRANCHES.length * tabH - 4) / (BASE_BRANCHES.length - 1)), 0, 5) : 8;
    const tabAreaH = h - tabY - 4;
    const tabContentH = BASE_BRANCHES.length * (tabH + gapT) - gapT;
    this.tabScroll = clamp(this.tabScroll, 0, Math.max(0, tabContentH - tabAreaH));
    if (tabContentH > tabAreaH) this.tabViewport = { x: tabX, y: tabY, w: tabW, h: tabAreaH };
    this.tabRects = BASE_BRANCHES.map((_, i) => ({ x: tabX, y: tabY + i * (tabH + gapT) - this.tabScroll, w: tabW, h: tabH }));
    const listX = tabX + tabW + (short ? 10 : 18);
    const listY = tabY;
    const listH = Math.max(120, ch - pad * 2 - (this.touch ? 0 : 22));
    const listW = cx + cw - pad - listX;
    this.listRect = { x: listX, y: listY, w: listW, h: listH };
    const rowH = short ? 52 : 64;
    const gap = short ? 4 : 6;
    this.rects = nodes.map((_, i) => ({ x: listX, y: listY + i * (rowH + gap), w: listW, h: rowH }));
  }
}
