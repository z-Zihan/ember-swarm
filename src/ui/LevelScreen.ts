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

export type LevelAction = 'back' | { kind: 'start'; level: number; tier: DifficultyTier } | { kind: 'base' };

const INPUT_DELAY = 0.25;
const ROW_H = 96;
/** 极矮屏（如 360×700）放不下 5 张标准行高时，行高按剩余空间收缩，保底 70 */
/** 未解锁关卡压成的短行高度 */
const LOCKED_ROW_H = 40;
const MIN_ROW_H = 70;
const PAD = PAGE_SIDE;
const PER_ACT = 5;

export class LevelScreen {
  private time = 0;
  private selected = 0;
  private act = 0;
  private tier: DifficultyTier = 0;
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
    // 已通关的最高档默认选下一档（没通则普通）
    this.tier = Math.min(2, progress[LEVELS[this.selected]?.id ?? ''] ?? 0) as DifficultyTier;
    this.time = 0;
  }

  /** 第 i 关是否解锁（第 1 关永远解锁；之后要通关上一关） */
  /** 锁定关右侧的解锁条件：上一关通关（普通 / 困难 / 噩梦三档星数） */
  private lockCondition(idx: number): string {
    const prev = LEVELS[idx - 1];
    if (!prev) return '通关上一关后解锁';
    const got = this.progress[prev.id] ?? 0;
    const names = ['普通', '困难', '噩梦'];
    return got >= 1 ? `上一关已通关 · 还需通关${names[Math.min(2, got)] ?? ''}` : `通关「${prev.name}」后解锁`;
  }

  private unlocked(i: number): boolean {
    if (i === 0) return true;
    const prev = LEVELS[i - 1];
    return !!prev && (this.progress[prev.id] ?? 0) >= 1;
  }

  private tierUnlocked(i: number, t: DifficultyTier): boolean {
    const cleared = this.progress[LEVELS[i]?.id ?? ''] ?? 0;
    return t === 0 || cleared >= t;
  }

  private setAct(a: number): void {
    this.act = clamp(a, 0, ACT_NAMES.length - 1);
    const first = this.act * PER_ACT;
    // 幕内默认选中：该幕第一关，或该幕里已解锁的最后一关
    let pick = first;
    for (let i = first; i < first + PER_ACT; i++) if (this.unlocked(i)) pick = i;
    this.selected = pick;
    this.tier = Math.min(2, this.progress[LEVELS[pick]?.id ?? ''] ?? 0) as DifficultyTier;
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
    if (input.pressedAny('ArrowDown', 'KeyS') && within < PER_ACT - 1) this.selected += 1;
    if (input.pressedAny('ArrowUp', 'KeyW') && within > 0) this.selected -= 1;
    if (input.pressedAny('ArrowRight', 'KeyD') && this.tierUnlocked(this.selected, (this.tier + 1) as DifficultyTier)) this.tier = (this.tier + 1) as DifficultyTier;
    if (input.pressedAny('ArrowLeft', 'KeyA') && this.tier > 0) this.tier = (this.tier - 1) as DifficultyTier;
    if (input.pressedAny('Tab', 'PageDown')) this.setAct(this.act + 1);
    if (input.pressedAny('PageUp')) this.setAct(this.act - 1);
    // 键盘可以把光标移到未解锁的关卡上预览，但 Enter/空格不能出发
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter') && this.unlocked(this.selected)) return { kind: 'start', level: this.selected, tier: this.tier };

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
    if (this.startRect && contains(this.startRect, click)) return { kind: 'start', level: this.selected, tier: this.tier };
    for (let i = 0; i < this.tierRects.length; i++) {
      const r = this.tierRects[i];
      if (r && contains(r, click) && this.tierUnlocked(this.selected, i as DifficultyTier)) this.tier = i as DifficultyTier;
    }
    for (let i = 0; i < this.actRects.length; i++) {
      const r = this.actRects[i];
      if (r && contains(r, click) && this.unlocked(i * PER_ACT)) this.setAct(i);
    }
    if (click.y < this.listTop || click.y > this.listBottom) return null;
    for (let i = 0; i < this.rows.length; i++) {
      const r = this.rows[i];
      if (!r || !contains(r, click)) continue;
      const idx = this.act * PER_ACT + i;
      if (!this.unlocked(idx)) return null;
      this.selected = idx;
      this.tier = Math.min(2, this.progress[LEVELS[idx]?.id ?? ''] ?? 0) as DifficultyTier;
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
    const actY = 98;
    const n = ACT_NAMES.length;
    const aw = (w - side * 2 - 6 * (n - 1)) / n;
    // 幕分段页签：视觉与热区一致，高度 MIN_TOUCH(44)
    this.actRects = ACT_NAMES.map((_, i) => ({ x: side + i * (aw + 6), y: actY, w: aw, h: MIN_TOUCH }));
    this.listTop = actY + MIN_TOUCH + 8;

    const lw = portrait ? w - side * 2 : Math.min(w * 0.56, 540);
    // 竖屏底部区（由底边反算）：难度 44 + 间距 8 + 出征 50 + 间距 8 + 改装基地 46 + 底边距 12 = 168
    const fy = h - 168;
    this.footY = fy;
    const footTop = fy - 22;
    const rowGap = portrait && footTop - this.listTop < 420 ? 6 : 8;
    const prevScroll = this.scroll;
    const rowH = portrait
      ? clamp(Math.floor((footTop - this.listTop) / PER_ACT), MIN_ROW_H, ROW_H)
      : clamp(Math.floor((h - this.listTop - 20) / PER_ACT), MIN_ROW_H, ROW_H);
    this.listBottom = portrait ? footTop - (this.act === 0 ? 0 : 0) : h - 20;
    // 未解锁的关压成短行，其余保持原高度；按顺序累加 y
    let rowY = this.listTop - this.scroll;
    this.rows = LEVELS.slice(this.act * PER_ACT, this.act * PER_ACT + PER_ACT).map((_lv, i) => {
      const open = this.unlocked(this.act * PER_ACT + i);
      const hgt = open ? rowH : LOCKED_ROW_H;
      const row = { x: side, y: rowY, w: w - side * 2, h: hgt };
      rowY += hgt + rowGap;
      return row;
    });
    this.maxScroll = Math.max(0, rowY - rowGap - this.listBottom);
    this.scroll = clamp(this.scroll, 0, this.maxScroll);
    if (this.scroll !== prevScroll) {
      // 滚动量变了就按新值重排一次（y 里已减 this.scroll，直接重算）
      rowY = this.listTop - this.scroll;
      for (const row of this.rows) { row.y = rowY; rowY += row.h + rowGap; }
    }

    const tn = DIFFICULTIES.length;
    const tw = (w - side * 2 - 8 * (tn - 1)) / tn;
    this.tierRects = DIFFICULTIES.map((_, i) => ({ x: side + i * (tw + 8), y: fy, w: tw, h: MIN_TOUCH }));
    this.startRect = { x: side, y: fy + MIN_TOUCH + 8, w: w - side * 2, h: 50 };
    this.baseRect = { x: side, y: fy + MIN_TOUCH + 8 + 50 + 8, w: w - side * 2, h: 46 };

    if (!portrait) {
      const dx = side + lw + 18;
      const dw = w - dx - side;
      const dtw = (dw - 8 * (tn - 1)) / tn;
      const tierY = this.listTop + 26;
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
      title: '选择关卡',
      tag: { text: '战役', color: TOKENS.signal },
      eyebrow: `25 关 · 每关 3 分钟 · 已通关 ${done}/25`,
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
      const cleared = this.progress[lv.id] ?? 0;
      const pressed = open && isPressed(r);
      const ry = r.y + (pressed ? 1 : 0);
      const compactCard = r.h < 76;

      ctx.save();
      ctx.globalAlpha = fade;
      if (!open) {
        // 未解锁：压成短行「关名 · 解锁条件」，不占一整张卡（列表里其它关因此更宽松）
        const lockedRowH = LOCKED_ROW_H;
        roundPath(ctx, r.x, ry, r.w, lockedRowH, 10);
        ctx.fillStyle = rgba('#ffffff', 0.03);
        ctx.fill();
        ctx.strokeStyle = rgba('#ffffff', 0.06);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = fade;
        const lockX = r.x + 14;
        drawText(ctx, `${idx + 1}. ${lv.name}`, lockX, ry + lockedRowH / 2 + 1, { size: 13, weight: 700, spacing: 0.06, align: 'left', color: TOKENS.boneDim, alpha: fade });
        const cond = this.lockCondition(idx);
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
      const starsLeft = r.x + r.w - 56;

      // 第 1 行：关名（幕终关在关名右侧贴紧凑「幕终」描边标，不挤底行）
      const row1Y = ry + (compactCard ? 15 : 19);
      const bossTagW = isBossStage ? 42 : 0;
      const nameMaxW = Math.max(80, starsLeft - tx - bossTagW - 6);
      const name = lv.name;
      const nameStyle = fitTextStyle(
        ctx,
        name,
        nameMaxW,
        { size: compactCard ? 15 : 16, weight: 800, align: 'left', color: open ? TOKENS.bone : TOKENS.boneDim, alpha: fade },
        12,
      );
      drawText(ctx, name, tx, row1Y, nameStyle);
      if (isBossStage) {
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
        ? lv.rule + (supply > 0 ? ` · 补给：初武 +${supply} 级` : idx >= 6 ? ' · 补给：贴身初武 +1 级' : '')
        : '通关上一关解锁';
      const ruleStyle = fitTextStyle(ctx, ruleText, textRight - tx, { size: TYPE.note, align: 'left', color: open ? TOKENS.steel : TOKENS.muted, alpha: fade }, 10.5);
      const by = ry + r.h - 13;
      const ruleY = ry + 55;
      if (ruleY + textDescent(ctx, ruleText, ruleStyle) + 3 <= by - 9) {
        drawText(ctx, ruleText, tx, ruleY, ruleStyle);
      }

      // 底行：推荐流派描边标 + 时长/Boss 数
      let bx = tx;
      if (pref) {
        bx += drawTag(ctx, `推荐 · ${pref.name}`, tx, by, {
          size: TYPE.note,
          bg: open ? pref.color : TOKENS.muted,
          variant: 'outline',
          h: 18,
          alpha: fade,
        }) + 8;
      }
      const dur = open ? `3:00 · ${lv.bosses.length} Boss` : '未解锁';
      drawText(
        ctx,
        dur,
        bx,
        by + 0.5,
        fitTextStyle(ctx, dur, Math.max(40, textRight - bx), { size: TYPE.note, align: 'left', color: open ? TOKENS.steel : TOKENS.muted, alpha: fade }, 10.5),
      );

      // 进度：文字「已通关 0 / 3」（原来是三颗看不懂的圆点）
      {
        const prog = `通关 ${cleared} / 3`;
        drawText(ctx, prog, r.x + r.w - 14, row1Y, { size: TYPE.note, weight: 700, mono: true, align: 'right', color: cleared > 0 ? difficultyOf(Math.min(2, cleared - 1) as DifficultyTier).color : TOKENS.steel, alpha: fade });
      }
      let sx = r.x + r.w - 16;
      for (let k = 2; k >= 0; k--) {
        const got = cleared > k;
        ctx.save();
        ctx.globalAlpha = fade * (got ? 1 : 0.25);
        ctx.fillStyle = got ? difficultyOf(k as DifficultyTier).color : TOKENS.bone;
        ctx.beginPath();
        ctx.arc(sx, row1Y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        sx -= 13;
      }
    });
    ctx.restore();

    // 难度三选一标题 + 统一分段控件
    const lv = LEVELS[this.selected];
    const d = difficultyOf(this.tier);
    if (lv) {
      const titleX = portrait ? PAD : (this.tierRects[0]?.x ?? PAD);
      const titleRight = portrait ? w - PAD : w - PAD;
      const y0 = (this.tierRects[0]?.y ?? this.footY) - 12;
      drawText(ctx, `${this.selected + 1}. ${lv.name} · 难度`, titleX, y0, { size: TYPE.note, weight: 700, spacing: 0.1, align: 'left', color: d.color, alpha: fade });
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
      const label = `选人出征 · ${this.selected + 1}. ${lv?.name ?? ''} · ${d.name}`;
      drawActionButton(ctx, this.startRect, label, 'primary', fade, { cut: 12, arrow: true, size: 15, spacing: 0.12 });
    }
    if (this.baseRect) {
      drawActionButton(ctx, this.baseRect, '改装基地（花信用点）', 'secondary', fade, { cut: 10, size: 14, spacing: 0.1 });
    }
  }
}
