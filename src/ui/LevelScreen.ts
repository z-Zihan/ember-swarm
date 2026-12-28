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
import { ACT_INFO, ACT_NAMES, DIFFICULTIES, LEVELS, difficultyOf, type DifficultyTier } from '../systems/Levels';
import { BOSSES, FACTION_ECOLOGY } from '../systems/Bosses';
import { BUILD_PREF_BY_ID } from '../systems/BuildPrefs';
import {
  backRectFor,
  contains,
  drawActionButton,
  drawPageHeader,
  drawPanel,
  drawRule,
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
  revealOffset,
  TYPE,
  type Rect,
  roundPath,
  wrapText,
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

  // v1.8.0：打开或切换选择只定位一次，后续拖动不把玩家拉回原行。
  private reveal = false;
  private storyRow: number | null = null;

  open(current: number, progress: Record<string, number>): void {
    this.scroll = 0;
    this.storyRow = null;
    this.selected = clamp(current, 0, LEVELS.length - 1);
    this.progress = progress;
    this.act = Math.floor(this.selected / PER_ACT);
    this.preferred = departureFor(progress, this.selected, 2)?.tier ?? 0;
    this.select(this.selected);
    this.time = 0;
  }

  // v1.8.0：锁关也可预览。经过低档关时只限制本关，回来仍用玩家手选的档。
  refresh(progress: Record<string, number>): void {
    // v1.8.0：别页只改了余额时保留玩家的滚动位置。关锁变化才会改变行高。
    const first = this.act * PER_ACT;
    for (let i = first; i <= this.selected; i++) {
      if (this.unlocked(i) !== (departureFor(progress, i, 0) !== null)) this.reveal = true;
    }
    this.progress = progress;
    this.tier = departureFor(progress, this.selected, this.preferred)?.tier ?? 0;
  }

  private select(idx: number): void {
    this.reveal = true;
    if (this.selected !== idx) this.storyRow = null;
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
      this.storyRow = this.storyRow === idx ? null : idx;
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
    const tiny = portrait && h < 368;
    const actY = h < 390 || (portrait && h < 410) ? 54 : 98;
    const oldTop = this.listTop;
    const oldBottom = this.listBottom;
    const n = ACT_NAMES.length;
    const aw = (w - side * 2 - 6 * (n - 1)) / n;
    // 幕分段页签：视觉与热区一致，高度 MIN_TOUCH(44)
    this.actRects = ACT_NAMES.map((_, i) => ({ x: side + i * (aw + 6), y: actY, w: aw, h: MIN_TOUCH }));
    this.listTop = actY + MIN_TOUCH + (tiny ? 4 : 8);

    const lw = portrait ? w - side * 2 : Math.min(w * 0.56, 540);
    // 竖屏底部区（由底边反算）：难度 44 + 间距 8 + 出征 50 + 间距 8 + 改装基地 46 + 底边距 12 = 168
    // v1.8.0：最矮屏也给列表留一整行。收小底栏间距和按键留白，触区仍至少 44。
    const fy = h - (tiny ? 144 : h < 390 ? 158 : 168);
    this.footY = fy;
    const footTop = fy - (h < 340 ? 4 : 22);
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
    if (this.reveal || oldTop !== this.listTop || oldBottom !== this.listBottom) {
      this.reveal = false;
      const row = this.rows[this.selected % PER_ACT];
      if (row) this.scroll += revealOffset({ ...row, y: row.y - this.scroll },
        { ...row, y: this.listTop, h: this.listBottom - this.listTop });
    }
    this.scroll = clamp(this.scroll, 0, this.maxScroll);
    place(this.scroll);

    const tn = DIFFICULTIES.length;
    const tw = (w - side * 2 - 8 * (tn - 1)) / tn;
    this.tierRects = DIFFICULTIES.map((_, i) => ({ x: side + i * (tw + 8), y: fy, w: tw, h: MIN_TOUCH }));
    const gap = tiny ? 4 : 8;
    this.startRect = { x: side, y: fy + MIN_TOUCH + gap, w: w - side * 2, h: tiny ? MIN_TOUCH : 50 };
    this.baseRect = { x: side, y: this.startRect.y + this.startRect.h + gap, w: w - side * 2, h: tiny ? MIN_TOUCH : 46 };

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
      title: this.listTop < 150 ? '' : '选择关卡',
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
      // 锻造黑曜关卡卡：深暖曜渐变 + 选中态左能量竖条 + 内部氛围光 + 顶边玻璃高光
      roundPath(ctx, r.x, ry, r.w, r.h, 12);
      const cGrad = ctx.createLinearGradient(0, ry, 0, ry + r.h);
      if (pressed) {
        cGrad.addColorStop(0, '#141720');
        cGrad.addColorStop(1, '#0e1017');
      } else if (on) {
        cGrad.addColorStop(0, '#262938');
        cGrad.addColorStop(1, '#171924');
      } else {
        cGrad.addColorStop(0, '#1e212d');
        cGrad.addColorStop(1, '#13151e');
      }
      ctx.fillStyle = cGrad;
      ctx.fill();
      ctx.save();
      roundPath(ctx, r.x, ry, r.w, r.h, 12);
      ctx.clip();
      if (on) {
        const beam = ctx.createLinearGradient(r.x, ry, r.x + r.w * 0.55, ry);
        beam.addColorStop(0, rgba(lv.color, 0.2));
        beam.addColorStop(1, rgba(lv.color, 0));
        ctx.fillStyle = beam;
        ctx.fillRect(r.x, ry, r.w * 0.55, r.h);
        ctx.fillStyle = lv.color;
        ctx.fillRect(r.x, ry + 6, 3.5, r.h - 12);
      }
      ctx.fillStyle = rgba('#ffe9cc', on ? 0.18 : 0.1);
      ctx.fillRect(r.x, ry, r.w, 1);
      ctx.restore();
      ctx.strokeStyle = on ? rgba(lv.color, 0.85) : rgba('#ffe0b8', 0.12);
      ctx.lineWidth = on ? 1.5 : 1;
      roundPath(ctx, r.x, ry, r.w, r.h, 12, 0.5);
      ctx.stroke();
      ctx.restore();

      // 缩略图：剪裁圆角框 + 地形实景图 + 底部渐变衬底编号
      // v1.8.0：幕终两位关主的时间最长，优先压缩缩略图，整条规则不裁切。
      const ruleWidth = measureText(ctx, lv.rule, { size: 10.5 });
      const th = Math.min(56, r.h - 14, Math.max(26, Math.floor(r.w - 28 - ruleWidth)));
      const base = import.meta.env.BASE_URL;
      const thumb = typeof Image !== 'undefined' ? (loadImage(`${base}biomes/act-${lv.act}.webp`) ?? loadImage(`${base}biomes/b${lv.biome}.webp`)) : null;
      const tx0 = r.x + (th === 26 ? 4 : 10);
      const ty0 = ry + (r.h - th) / 2;
      ctx.save();
      ctx.globalAlpha = fade;
      roundPath(ctx, tx0, ty0, th, th, 8);
      ctx.save();
      ctx.clip();
      if (thumb && thumb.complete && thumb.naturalWidth > 0) {
        ctx.drawImage(thumb, tx0, ty0, th, th);
      } else {
        ctx.fillStyle = rgba(TOKENS.ink, 0.85);
        ctx.fillRect(tx0, ty0, th, th);
      }
      // 底部柔和暗角衬托关卡编号
      const nv = ctx.createLinearGradient(0, ty0 + th - 20, 0, ty0 + th);
      nv.addColorStop(0, 'rgba(9,10,14,0)');
      nv.addColorStop(1, 'rgba(9,10,14,0.88)');
      ctx.fillStyle = nv;
      ctx.fillRect(tx0, ty0 + th - 20, th, 20);
      ctx.restore();
      roundPath(ctx, tx0, ty0, th, th, 8, 0.5);
      ctx.strokeStyle = on ? rgba(lv.color, 0.65) : rgba('#ffe0b8', 0.22);
      ctx.lineWidth = 1;
      ctx.stroke();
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

      // v1.8.0：关名、进度和规则必须可读。两行放不下时，点开本行用推荐位读故事。
      const row2Y = ry + (compactCard ? 33 : 39);
      const by = ry + r.h - 13;
      const supply = startWeaponBonusLevels(idx);
      const bonus = supply > 0 ? `初始武器 +${supply} 级` : '';
      const width = textRight - tx;
      const full = lv.rule + (bonus ? ` · 补给：${bonus}` : '');
      const ruleStyle = fitTextStyle(ctx, full, width, { size: TYPE.note, align: 'left', color: TOKENS.steel, alpha: fade }, 10.5);
      const moveBonus = !!bonus && measureText(ctx, full, ruleStyle) > width;
      const rule = moveBonus ? lv.rule : full;
      const both = ry + 55 + textDescent(ctx, rule, ruleStyle) + 3 <= by - 9;
      const detail = !both && on && this.storyRow === idx;
      // 最长双王行收掉缩略图后的部分空隙，保留编号和完整关主名。
      const ruleX = Math.min(tx, r.x + r.w - 4 - ruleWidth);
      drawText(ctx, rule, ruleX, both ? ry + 55 : row2Y, ruleStyle);
      if (both || detail) {
        const story = lv.story.brief;
        drawText(ctx, story, tx, both ? row2Y : by,
          fitTextStyle(ctx, story, width, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade }, 11));
      }
      drawText(ctx, prog, r.x + r.w - 14, row1Y, progressStyle);
      if (detail) return;

      // 底行：推荐流派描边标 + 时长/Boss 数
      let bx = tx;
      // v1.8.0：首关先交代关主和守圈，空间不够时推荐流派让位。
      if (moveBonus) {
        const style = { size: 11, align: 'left', color: TOKENS.boneDim, alpha: fade } as const;
        drawText(ctx, bonus, tx, by, style);
        bx += measureText(ctx, bonus, style) + 8;
      } else if (pref && (idx !== 0 || textRight - bx >= 275)) {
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
    });
    ctx.restore();

    // 难度三选一标题 + 统一分段控件
    const lv = LEVELS[this.selected];
    const d = difficultyOf(this.tier);
    if (lv && (!portrait || h >= 340)) {
      const titleX = portrait ? PAD : (this.tierRects[0]?.x ?? PAD);
      const titleRight = w - PAD;
      const y0 = (this.tierRects[0]?.y ?? this.footY) - 12;
      // v1.8.0：难度只提高经验换来的信用点。普通档不重复写中性倍率。
      const rate = d.creditMul === 1 ? '' : `经验换信用点 ×${d.creditMul.toFixed(2)}`;
      const rateStyle = { size: TYPE.note, weight: 700, align: 'right', color: TOKENS.boneDim, alpha: fade } as const;
      const room = titleRight - titleX - measureText(ctx, rate, rateStyle) - 8;
      const heading = `${this.selected + 1}. ${lv.name} · 难度`;
      const style = fitTextStyle(ctx, heading, room, { ...rateStyle, align: 'left', color: d.color }, 10.5);
      drawText(ctx, measureText(ctx, heading, style) <= room ? heading : '难度', titleX, y0, style);
      if (rate) drawText(ctx, rate, titleRight, y0, rateStyle);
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

    // 桌面右栏底部：战区情报与生态档案（紧凑贴合文案高度，叠加剪裁地形氛围图，把关卡、虫群生态与关主串成闭环）
    if (!portrait && lv && this.baseRect && w >= 860) {
      const py = this.baseRect.y + this.baseRect.h + 14;
      const ph = Math.min(186, h - py - 18);
      if (ph >= 136) {
        const panel = { x: this.baseRect.x, y: py, w: this.baseRect.w, h: ph };
        drawPanel(ctx, panel, lv.color, fade, 0.92);
        // 右侧剪裁地形氛围图（极低透明度，不抢文字，但一眼辨识当前战区风貌）
        const base = import.meta.env.BASE_URL;
        const thumb = typeof Image !== 'undefined' ? (loadImage(`${base}biomes/act-${lv.act}.webp`) ?? loadImage(`${base}biomes/b${lv.biome}.webp`)) : null;
        if (thumb && thumb.complete && thumb.naturalWidth > 0) {
          ctx.save();
          roundPath(ctx, panel.x, panel.y, panel.w, panel.h, 12);
          ctx.clip();
          ctx.globalAlpha = fade * 0.16;
          const sh = panel.h;
          const sw = Math.min(panel.w * 0.55, sh * (thumb.naturalWidth / Math.max(1, thumb.naturalHeight)));
          ctx.drawImage(thumb, panel.x + panel.w - sw, panel.y, sw, sh);
          const mask = ctx.createLinearGradient(panel.x + panel.w - sw, 0, panel.x + panel.w, 0);
          mask.addColorStop(0, 'rgba(16,18,25,1)');
          mask.addColorStop(0.45, 'rgba(16,18,25,0.45)');
          mask.addColorStop(1, 'rgba(16,18,25,0.12)');
          ctx.globalAlpha = fade;
          ctx.fillStyle = mask;
          ctx.fillRect(panel.x + panel.w - sw, panel.y, sw, sh);
          ctx.restore();
        }
        const px = panel.x + 16;
        const pw = panel.w - 32;
        let cy = panel.y + 22;
        const actInfo = ACT_INFO[lv.act];
        drawTag(ctx, `第 ${lv.act + 1} 幕 · ${actInfo?.name ?? ACT_NAMES[lv.act] ?? ''}`, px, cy, {
          size: 11,
          bg: lv.color,
          variant: 'outline',
          h: 20,
          alpha: fade,
        });
        const bossNames = lv.bosses.map((b) => BOSSES[b]?.name ?? '').filter(Boolean).join(' / ');
        if (bossNames) {
          const bStyle = fitTextStyle(ctx, `关主 · ${bossNames}`, pw * 0.58, {
            size: 12,
            weight: 700,
            align: 'right',
            color: TOKENS.signalHot,
            alpha: fade,
          }, 10.5);
          drawText(ctx, `关主 · ${bossNames}`, panel.x + panel.w - 16, cy, bStyle);
        }
        cy += 23;
        drawText(ctx, `${this.selected + 1}. ${lv.name}`, px, cy, { size: 17, weight: 900, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha: fade });
        cy += 19;
        drawRule(ctx, px, cy, pw, rgba('#ffe2ba', 0.14), fade);
        cy += 16;
        const bioLines = wrapText(ctx, lv.story.brief, pw, 12.5).slice(0, 2);
        bioLines.forEach((line) => {
          if (cy > panel.y + panel.h - 16) return;
          drawText(ctx, line, px, cy, { size: 12.5, align: 'left', color: TOKENS.boneDim, alpha: fade });
          cy += 17;
        });
        const faction = BOSSES[lv.bosses.at(-1) ?? -1]?.faction;
        const eco = faction ? FACTION_ECOLOGY[faction] : undefined;
        if (eco && cy + 18 < panel.y + panel.h) {
          cy += 6;
          const ecoStyle = { size: 11.5, align: 'left' as const, color: TOKENS.steel, alpha: fade };
          for (const line of wrapText(ctx, `生态链：${eco.swarmRole} · ${eco.bossLink}`, pw, 11.5).slice(0, 3)) {
            if (cy > panel.y + panel.h - 14) break;
            drawText(ctx, line, px, cy, ecoStyle);
            cy += 16;
          }
        }
      }
    }
  }
}
