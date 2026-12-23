/**
 * 关卡选择屏（v1.1.1，子涵：「25 关，每关 3 分钟，每一关都仔细设计」）：
 * 顶部 5 个幕标签（每幕 5 关）→ 当前幕的 5 张关卡卡（地图缩略 / 名称 / 这条街坏在哪（story.brief）/ 规则 / 推荐流派 / 三颗星；
 * 每幕第 5 关是幕终关，底部另标这一幕「谁统治」（ACT_INFO.who））
 * → 底部难度三选一 + 出征 + 改装基地。竖屏 390×844 优先。
 * 解锁规则：通关上一关（任意难度）解锁下一关；通关 N 档解锁本关 N+1 档。
 */
import { clamp } from '../game/math';
import { startWeaponBonusLevels } from '../game/config';
import type { Input } from '../systems/Input';
import { ACT_NAMES, DIFFICULTIES, LEVELS, difficultyOf, type DifficultyTier } from '../systems/Levels';
import { BUILD_PREF_BY_ID } from '../systems/BuildPrefs';
import {
  backRectFor,
  contains,
  drawActionButton,
  drawPageHeader,
  drawScreenBackdrop,
  drawSegmentedTabs,
  drawTag,
  drawText,
  fitTextStyle,
  ellipsize,
  isPressed,
  measureText,
  MIN_TOUCH,
  PAGE_SIDE,
  textDescent,
  TYPE,
  type Rect,
  roundPath,
} from './widgets';
import { rgba, TOKENS } from '../render/color';
import { ASSET, loadImage } from '../render/assets';

type Departure = { kind: 'start'; level: number; tier: DifficultyTier };
export type LevelAction = 'back' | Departure | { kind: 'base' };

// v1.8.0：标题、选关和进入对局前共用这个判定。关锁看上一关，档位看本关，不能用总局数推算。
export function departureFor(progress: Record<string, number>, level: number, requested: number): Departure | null {
  const current = LEVELS[level];
  const prev = LEVELS[level - 1];
  // v1.8.0：直接预览尚未规整的进度时，也只允许完整的非负档位。
  const cleared = (id: string) => Number.isFinite(progress[id]) ? Math.max(0, Math.floor(progress[id]!)) : 0;
  if (!current || (level !== 0 && (!prev || cleared(prev.id) < 1))) return null;
  const highest = Math.min(cleared(current.id), DIFFICULTIES.length - 1);
  const tier = clamp(Math.floor(requested) || 0, 0, highest) as DifficultyTier;
  return { kind: 'start', level, tier };
}

export function lockCondition(idx: number): string {
  const prev = LEVELS[idx - 1];
  return prev ? `通关「${prev.name}」后解锁` : '请选择已解锁的关卡';
}

const INPUT_DELAY = 0.25;
const ROW_H = 96;
/** 极矮屏（如 360×700）放不下 5 张标准行高时，行高按剩余空间收缩，保底 70 */
/** 未解锁关卡压成的短行高度 */
const LOCKED_ROW_H = MIN_TOUCH;
const MIN_ROW_H = 70;
const PAD = PAGE_SIDE;
const PER_ACT = 5;

export class LevelScreen {
  private time = 0;
  private selected = 0;
  private act = 0;
  private tier: DifficultyTier = 0;
  private preferred: DifficultyTier = 0;
  private rows: Rect[] = [];
  private actRects: Rect[] = [];
  private tierRects: Rect[] = [];
  private startRect: Rect | null = null;
  private baseRect: Rect | null = null;
  private backRect: Rect | null = null;
  private progress: Record<string, number> = {};

  open(current: number, progress: Record<string, number>): void {
    this.scroll = 0;
    this.selected = clamp(current, 0, LEVELS.length - 1);
    this.progress = progress;
    this.act = Math.floor(this.selected / PER_ACT);
    this.preferred = departureFor(progress, this.selected, 2)?.tier ?? 0;
    this.select(this.selected);
    this.time = 0;
  }

  // v1.8.0：锁关也可预览。经过低档关时只限制本关，回来仍用玩家手选的档。
  refresh(progress: Record<string, number>): void {
    this.progress = progress;
    this.select(this.selected);
  }

  private select(idx: number): void {
    this.selected = idx;
    this.tier = departureFor(this.progress, idx, this.preferred)?.tier ?? 0;
  }

  private unlocked(i: number): boolean {
    return departureFor(this.progress, i, 0) !== null;
  }

  private tierUnlocked(i: number, t: number): boolean {
    return departureFor(this.progress, i, t)?.tier === t;
  }

  private chooseTier(t: number): void {
    if (this.tierUnlocked(this.selected, t)) this.tier = this.preferred = t as DifficultyTier;
  }

  private setAct(a: number): void {
    this.act = clamp(a, 0, ACT_NAMES.length - 1);
    const first = this.act * PER_ACT;
    // 幕内默认选中：该幕第一关，或该幕里已解锁的最后一关
    let pick = first;
    for (let i = first; i < first + PER_ACT; i++) if (this.unlocked(i)) pick = i;
    this.select(pick);
    this.scroll = 0;
  }

  update(dt: number, input: Input, w: number, h: number): LevelAction | null {
    this.time += dt;
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    if (input.pressedAny('Escape', 'Backspace')) return 'back';
    const prior = this.selected;
    const within = this.selected % PER_ACT;
    if (input.pressedAny('ArrowDown', 'KeyS') && within < PER_ACT - 1) this.select(this.selected + 1);
    if (input.pressedAny('ArrowUp', 'KeyW') && within > 0) this.select(this.selected - 1);
    if (input.pressedAny('ArrowRight', 'KeyD')) this.chooseTier(this.tier + 1);
    if (input.pressedAny('ArrowLeft', 'KeyA')) this.chooseTier(this.tier - 1);
    if (input.pressedAny('Tab', 'PageDown')) this.setAct(this.act + 1);
    if (input.pressedAny('PageUp')) this.setAct(this.act - 1);
    // 键盘可以把光标移到未解锁的关卡上预览，但 Enter/空格不能出发
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return departureFor(this.progress, this.selected, this.tier);

    if (this.maxScroll > 0) {
      if (input.mouse.y >= this.listTop && input.mouse.y <= this.listBottom) this.scroll += input.wheelY - input.dragDY;
      const row = this.rows[this.selected % PER_ACT];
      if (prior !== this.selected && row) this.scroll += Math.min(0, row.y - this.listTop) + Math.max(0, row.y + row.h - this.listBottom);
      this.layout(w, h);
    }
    const click = input.consumeClick();
    if (!click) return null;
    if (this.backRect && contains(this.backRect, click)) return 'back';
    if (this.baseRect && contains(this.baseRect, click)) return { kind: 'base' };
    if (this.startRect && contains(this.startRect, click)) return departureFor(this.progress, this.selected, this.tier);
    for (let i = 0; i < this.tierRects.length; i++) {
      const r = this.tierRects[i];
      if (r && contains(r, click)) this.chooseTier(i);
    }
    for (let i = 0; i < this.actRects.length; i++) {
      const r = this.actRects[i];
      if (r && contains(r, click)) this.setAct(i);
    }
    if (click.y < this.listTop || click.y > this.listBottom) return null;
    for (let i = 0; i < this.rows.length; i++) {
      const r = this.rows[i];
      if (!r || !contains(r, click)) continue;
      const idx = this.act * PER_ACT + i;
      this.select(idx);
      return null;
    }
    return null;
  }

  private scroll = 0;
  private maxScroll = 0;
  private listBottom = 0;
  private listTop = 0;
  /** 底部难度区顶边（竖屏），「xx · 难度」标题画在它上方 */
  private footY = 0;

  private layout(w: number, h: number): void {
    const portrait = w < 640;
    const side = PAD;
    this.backRect = backRectFor(w);
    // v1.8.0：矮屏先保留幕、列表和出发键，收起重复的页标题。
    const actY = h < 390 ? 54 : 98;
    const n = ACT_NAMES.length;
    const aw = (w - side * 2 - 6 * (n - 1)) / n;
    // 幕分段页签：视觉与热区一致，高度 MIN_TOUCH(44)
    this.actRects = ACT_NAMES.map((_, i) => ({ x: side + i * (aw + 6), y: actY, w: aw, h: MIN_TOUCH }));
    this.listTop = actY + MIN_TOUCH + 8;

    const lw = portrait ? w - side * 2 : Math.min(w * 0.56, 540);
    // 竖屏底部区（由底边反算）：难度 44 + 间距 8 + 出征 50 + 间距 8 + 改装基地 46 + 底边距 12 = 168
    const fy = h - (h < 390 ? 158 : 168);
    this.footY = fy;
    const footTop = fy - (h < 335 ? 10 : 22);
    const rowGap = portrait && footTop - this.listTop < 420 ? 6 : 8;
    const rowH = portrait
      ? clamp(Math.floor((footTop - this.listTop) / PER_ACT), MIN_ROW_H, ROW_H)
      : clamp(Math.floor((h - this.listTop - 20) / PER_ACT), MIN_ROW_H, ROW_H);
    this.listBottom = portrait ? footTop : h - 20;
    // 未解锁的关压成短行，其余保持原高度；按顺序累加 y
    // 行宽 = 左栏宽 lw（桌面右栏放难度和出征按钮，列表不能横过去）
    const place = (scroll: number): number => {
      let y = this.listTop - scroll;
      this.rows = LEVELS.slice(this.act * PER_ACT, this.act * PER_ACT + PER_ACT).map((_lv, i) => {
        const open = this.unlocked(this.act * PER_ACT + i);
        const hgt = open ? rowH : LOCKED_ROW_H;
        const row = { x: side, y, w: lw, h: hgt };
        y += hgt + rowGap;
        return row;
      });
      return y - rowGap - this.listTop; // 内容总高（不含滚动）
    };
    const contentH = place(0);
    this.maxScroll = Math.max(0, contentH - (this.listBottom - this.listTop));
    this.scroll = clamp(this.scroll, 0, this.maxScroll);
    place(this.scroll);

    const tn = DIFFICULTIES.length;
    const tw = (w - side * 2 - 8 * (tn - 1)) / tn;
    this.tierRects = DIFFICULTIES.map((_, i) => ({ x: side + i * (tw + 8), y: fy, w: tw, h: MIN_TOUCH }));
    this.startRect = { x: side, y: fy + MIN_TOUCH + 8, w: w - side * 2, h: 50 };
    this.baseRect = { x: side, y: fy + MIN_TOUCH + 8 + 50 + 8, w: w - side * 2, h: 46 };

    if (!portrait) {
      const dx = side + lw + 18;
      const dw = w - dx - side;
      const dtw = (dw - 8 * (tn - 1)) / tn;
      const tierY = Math.min(this.listTop + 26, h - 168);
      this.tierRects = DIFFICULTIES.map((_, i) => ({ x: dx + i * (dtw + 8), y: tierY, w: dtw, h: MIN_TOUCH }));
      this.startRect = { x: dx, y: tierY + MIN_TOUCH + 12, w: dw, h: 50 };
      this.baseRect = { x: dx, y: tierY + MIN_TOUCH + 12 + 50 + 10, w: dw, h: 46 };
    }
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    this.layout(w, h);
    const fade = clamp(this.time / 0.3, 0, 1);
    const portrait = w < 640;

    drawScreenBackdrop(ctx, w, h, fade, ASSET.title);

    const done = LEVELS.filter((lv) => (this.progress[lv.id] ?? 0) >= 1).length;
    drawPageHeader(ctx, w, {
      title: h < 390 ? '' : '选择关卡',
      tag: { text: '战役', color: TOKENS.signal },
      eyebrow: w < 360 ? `约 3 分钟 · 已过 ${done}/25` : w < 390 ? `每关约 3 分钟 · 已过 ${done}/25` : `25 关 · 每关约 3 分钟 · 已通关 ${done}/25`,
      backRect: this.backRect ?? backRectFor(w),
      left: PAD,
      right: w - PAD,
      alpha: fade,
    });

    // 5 幕分段页签（统一 drawSegmentedTabs + 矢量锁，去 Emoji）
    drawSegmentedTabs(
      ctx,
      this.actRects,
      ACT_NAMES.map((name, i) => {
        const open = this.unlocked(i * PER_ACT);
        const first = LEVELS[i * PER_ACT];
        return {
          label: open ? `${i + 1} ${name}` : `${i + 1}`,
          active: i === this.act,
          accent: first?.color ?? TOKENS.signal,
          locked: !open,
        };
      }),
      fade,
      { textSize: 12 },
    );

    // 卡片只能在页签和底栏之间绘制和命中。
    ctx.save();
    ctx.beginPath();
    const firstRow = this.rows[0];
    ctx.rect(firstRow?.x ?? 0, this.listTop, firstRow?.w ?? 0, this.listBottom - this.listTop);
    ctx.clip();
    LEVELS.slice(this.act * PER_ACT, this.act * PER_ACT + PER_ACT).forEach((lv, i) => {
      const r = this.rows[i];
      if (!r) return;
      const idx = this.act * PER_ACT + i;
      const on = idx === this.selected;
      const open = this.unlocked(idx);
      const cleared = Math.min(3, this.progress[lv.id] ?? 0);
      const pressed = open && isPressed(r);
      const ry = r.y + (pressed ? 1 : 0);
      const compactCard = r.h < 76;

      if (!open) {
        ctx.save();
        ctx.globalAlpha = fade;
        // 未解锁：压成短行「关名 · 解锁条件」，不占一整张卡（列表里其它关因此更宽松）
        const lockedRowH = LOCKED_ROW_H;
        roundPath(ctx, r.x, ry, r.w, lockedRowH, 10);
        ctx.fillStyle = rgba('#ffffff', 0.03);
        ctx.fill();
        ctx.strokeStyle = on ? TOKENS.steel : rgba('#ffffff', 0.06);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = fade;
        const lockX = r.x + 14;
        drawText(ctx, `${idx + 1}. ${lv.name}`, lockX, ry + lockedRowH / 2 + 1, { size: 13, weight: 700, spacing: 0.06, align: 'left', color: TOKENS.boneDim, alpha: fade });
        const cond = lockCondition(idx);
        const condStyle = fitTextStyle(ctx, cond, r.x + r.w - 14 - lockX - measureText(ctx, `${idx + 1}. ${lv.name}`, { size: 13, weight: 700, spacing: 0.06 }) - 16, { size: TYPE.note, align: 'right', color: TOKENS.steel }, 10.5);
        drawText(ctx, cond, r.x + r.w - 14, ry + lockedRowH / 2 + 1, condStyle);
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.globalAlpha = fade;
      // 圆角卡片；当前关卡为关卡色描边，未解锁整体压暗
      roundPath(ctx, r.x, ry, r.w, r.h, 12);
      ctx.fillStyle = pressed
        ? '#101316'
        : on
          ? rgba(lv.color, 0.16)
          : open
            ? rgba('#ffffff', 0.055)
            : rgba('#ffffff', 0.025);
      ctx.fill();
      ctx.strokeStyle = on ? lv.color : open ? rgba('#ffffff', 0.1) : rgba('#ffffff', 0.05);
      ctx.lineWidth = on ? 1.5 : 1;
      ctx.stroke();
      ctx.restore();

      // 缩略图：去重印 5 次的 9px 幕名条，改清晰编号 01~05
      const th = Math.min(56, Math.max(44, r.h - 14));
      const base = import.meta.env.BASE_URL;
      const thumb = typeof Image !== 'undefined' ? (loadImage(`${base}biomes/act-${lv.act}.webp`) ?? loadImage(`${base}biomes/b${lv.biome}.webp`)) : null;
      const tx0 = r.x + 8;
      const ty0 = ry + (r.h - th) / 2;
      ctx.save();
      ctx.globalAlpha = fade * (open ? 0.92 : 0.45);
      if (thumb && thumb.complete && thumb.naturalWidth > 0) {
        ctx.drawImage(thumb, tx0, ty0, th, th);
      } else {
        ctx.fillStyle = rgba(TOKENS.ink, 0.85);
        ctx.fillRect(tx0, ty0, th, th);
      }
      roundPath(ctx, tx0, ty0, th, th, 8);
      ctx.strokeStyle = rgba('#ffffff', 0.12);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      // 左下角关卡编号（11px 等宽）
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = rgba(TOKENS.ink, 0.82);
      ctx.fillRect(tx0 + 1, ty0 + th - 16, 24, 15);
      ctx.restore();
      drawText(ctx, String(idx + 1).padStart(2, '0'), tx0 + 13, ty0 + th - 8, {
        size: TYPE.note,
        weight: 800,
        mono: true,
        align: 'center',
        color: open ? TOKENS.bone : TOKENS.muted,
        alpha: fade,
      });

      const tx = r.x + 16 + th;
      const pref = BUILD_PREF_BY_ID.get(lv.pref);
      const isBossStage = i === PER_ACT - 1;
      const textRight = r.x + r.w - 12;
      const prog = `已过 ${cleared} / 3 档`;
      const progressStyle = { size: TYPE.note, weight: 700, mono: true, align: 'right', color: cleared > 0 ? difficultyOf(Math.min(2, cleared - 1) as DifficultyTier).color : TOKENS.steel, alpha: fade } as const;
      const progressLeft = r.x + r.w - 14 - measureText(ctx, prog, progressStyle);

      // 第 1 行：关名（幕终关在关名右侧贴紧凑「幕终」描边标，不挤底行）
      const row1Y = ry + (compactCard ? 15 : 19);
      const bossTagW = isBossStage && progressLeft - tx > 168 ? 52 : 0;
      const nameMaxW = Math.max(80, progressLeft - tx - bossTagW - 6);
      const name = lv.name;
      const nameStyle = fitTextStyle(
        ctx,
        name,
        nameMaxW,
        { size: compactCard ? 15 : 16, weight: 800, align: 'left', color: open ? TOKENS.bone : TOKENS.boneDim, alpha: fade },
        12,
      );
      drawText(ctx, ellipsize(ctx, name, nameMaxW, nameStyle), tx, row1Y, nameStyle);
      if (bossTagW) {
        const nw = measureText(ctx, name, nameStyle);
        drawTag(ctx, '幕终', tx + nw + 8, row1Y, { size: TYPE.note, bg: open ? lv.color : TOKENS.muted, variant: 'outline', h: 18, alpha: fade });
      }

      // 第 2 行：这条街坏在哪（正文 ≥12pt）
      const row2Y = ry + (compactCard ? 33 : 39);
      const storyText = lv.story.brief;
      drawText(
        ctx,
        storyText,
        tx,
        row2Y,
        fitTextStyle(ctx, storyText, textRight - tx, { size: 12, align: 'left', color: open ? TOKENS.boneDim : TOKENS.steel, alpha: fade }, 11),
      );

      // 第 3 行（高足够时画规则行；极矮屏优先保底行清晰不压线）
      const supply = startWeaponBonusLevels(idx);
      const ruleText = open
        ? lv.rule + (supply > 0 ? ` · 补给：初始武器 +${supply} 级` : idx >= 6 ? ' · 补给：贴身初始武器 +1 级' : '')
        : '通关上一关解锁';
      const ruleStyle = fitTextStyle(ctx, ruleText, textRight - tx, { size: TYPE.note, align: 'left', color: open ? TOKENS.steel : TOKENS.muted, alpha: fade }, 10.5);
      const by = ry + r.h - 13;
      const ruleY = ry + 55;
      if (ruleY + textDescent(ctx, ruleText, ruleStyle) + 3 <= by - 9) {
        drawText(ctx, ruleText, tx, ruleY, ruleStyle);
      }

      // 底行：推荐流派描边标 + 时长/Boss 数
      let bx = tx;
      // v1.8.0：首关先交代关主和守圈，空间不够时推荐流派让位。
      if (pref && (idx !== 0 || textRight - bx >= 275)) {
        bx += drawTag(ctx, `推荐 · ${pref.name}`, tx, by, {
          size: TYPE.note,
          bg: open ? pref.color : TOKENS.muted,
          variant: 'outline',
          h: 18,
          alpha: fade,
        }) + 8;
      }
      const dur = !open ? '未解锁' : idx === 0 ? '1:45 关主来 · 击倒后守圈'
        : lv.bosses.length === 2 ? '关主 2 位（含副将）' : '关主 1 位';
      drawText(
        ctx,
        dur,
        bx,
        by + 0.5,
        fitTextStyle(ctx, dur, Math.max(40, textRight - bx), { size: TYPE.note, align: 'left', color: open ? TOKENS.steel : TOKENS.muted, alpha: fade }, 10.5),
      );

      // v1.8.0：档数和通关次数分开，标题给档数留出实测宽度。
      drawText(ctx, prog, r.x + r.w - 14, row1Y, progressStyle);
    });
    ctx.restore();

    // 难度三选一标题 + 统一分段控件
    const lv = LEVELS[this.selected];
    const d = difficultyOf(this.tier);
    if (lv && (!portrait || h >= 335)) {
      const titleX = portrait ? PAD : (this.tierRects[0]?.x ?? PAD);
      const titleRight = w - PAD;
      const y0 = (this.tierRects[0]?.y ?? this.footY) - 12;
      const heading = `${this.selected + 1}. ${lv.name} · 难度`;
      drawText(ctx, heading, titleX, y0, fitTextStyle(ctx, heading, titleRight - titleX - 88,
        { size: TYPE.note, weight: 700, align: 'left', color: d.color, alpha: fade }, 10.5));
      drawText(ctx, `难度 ×${d.creditMul.toFixed(2)}`, titleRight, y0, { size: TYPE.note, weight: 700, mono: true, align: 'right', color: TOKENS.boneDim, alpha: fade });
    }
    drawSegmentedTabs(
      ctx,
      this.tierRects,
      DIFFICULTIES.map((_, i) => {
        const dd = difficultyOf(i as DifficultyTier);
        const open = this.tierUnlocked(this.selected, i as DifficultyTier);
        return {
          label: dd.name,
          active: i === this.tier,
          accent: dd.color,
          locked: !open,
        };
      }),
      fade,
      { textSize: TYPE.body },
    );

    if (this.startRect) {
      const open = this.unlocked(this.selected);
      const label = open ? `选人出征 · ${this.selected + 1}. ${lv?.name ?? ''} · ${d.name}` : lockCondition(this.selected);
      drawActionButton(ctx, this.startRect, label, open ? 'primary' : 'disabled', fade, { cut: 12, arrow: true, size: 15, spacing: 0.12 });
    }
    if (this.baseRect) {
      drawActionButton(ctx, this.baseRect, '改装基地（花信用点）', 'secondary', fade, { cut: 10, size: 14, spacing: 0.1 });
    }
  }
}
