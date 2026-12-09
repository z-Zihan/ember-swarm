/**
 * 关卡选择屏（v1.1.1，子涵：「25 关，每关 3 分钟，每一关都仔细设计」）：
 * 顶部 5 个幕标签（每幕 5 关）→ 当前幕的 5 张关卡卡（地图缩略 / 名称 / 这条街坏在哪（story.brief）/ 规则 / 推荐流派 / 三颗星；
 * 每幕第 5 关是幕终关，底部另标这一幕「谁统治」（ACT_INFO.who））
 * → 底部难度三选一 + 出征 + 改装基地。竖屏 390×844 优先。
 * 解锁规则：通关上一关（任意难度）解锁下一关；通关 N 档解锁本关 N+1 档。
 */
import { clamp } from '../game/math';
import type { Input } from '../systems/Input';
import { ACT_INFO, ACT_NAMES, DIFFICULTIES, LEVELS, difficultyOf, type DifficultyTier } from '../systems/Levels';
import { BUILD_PREF_BY_ID } from '../systems/BuildPrefs';
import { contains, dimScreen, drawBackButton, drawEmberButton, backRectFor, drawTag, drawText, fitTextStyle, MIN_TOUCH, TAG_H, TYPE, type Rect } from './widgets';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { ASSET, drawCover, loadImage } from '../render/assets';

export type LevelAction = 'back' | { kind: 'start'; level: number; tier: DifficultyTier } | { kind: 'base' };

const INPUT_DELAY = 0.25;
const ROW_H = 92;
/** 矮屏（如 360×780）放不下 5 张标准行高时，行高最多收缩到这个值（再矮卡片里的三行字会挤） */
const MIN_ROW_H = 80;
const PAD = 14;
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
    this.selected = clamp(current, 0, LEVELS.length - 1);
    this.progress = progress;
    this.act = Math.floor(this.selected / PER_ACT);
    // 已通关的最高档默认选下一档（没通则普通）
    this.tier = Math.min(2, progress[LEVELS[this.selected]?.id ?? ''] ?? 0) as DifficultyTier;
    this.time = 0;
  }

  /** 第 i 关是否解锁（第 1 关永远解锁；之后要通关上一关） */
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
    const within = this.selected % PER_ACT;
    if (input.pressedAny('ArrowDown', 'KeyS') && within < PER_ACT - 1) this.selected += 1;
    if (input.pressedAny('ArrowUp', 'KeyW') && within > 0) this.selected -= 1;
    if (input.pressedAny('ArrowRight', 'KeyD') && this.tierUnlocked(this.selected, (this.tier + 1) as DifficultyTier)) this.tier = (this.tier + 1) as DifficultyTier;
    if (input.pressedAny('ArrowLeft', 'KeyA') && this.tier > 0) this.tier = (this.tier - 1) as DifficultyTier;
    if (input.pressedAny('Tab', 'PageDown')) this.setAct(this.act + 1);
    if (input.pressedAny('PageUp')) this.setAct(this.act - 1);
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return { kind: 'start', level: this.selected, tier: this.tier };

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

  private listTop = 0;
  /** 底部难度区顶边（竖屏），「xx · 难度」标题画在它上方 */
  private footY = 0;

  private layout(w: number, h: number): void {
    const portrait = w < 640;
    const side = PAD;
    this.backRect = backRectFor(w);
    const footH = portrait ? 206 : 0;
    const actY = portrait ? 106 : 92;
    const n = ACT_NAMES.length;
    const aw = (w - side * 2 - 6 * (n - 1)) / n;
    // 幕标签：视觉高 30，热区上下各扩 7 到 44（同一行里相邻标签只左右相邻，不互相抢触点）
    this.actRects = ACT_NAMES.map((_, i) => ({ x: side + i * (aw + 6), y: actY - 7, w: aw, h: MIN_TOUCH }));
    this.listTop = actY + 40;
    const lw = portrait ? w - side * 2 : Math.min(w * 0.56, 520);
    // 行高随屏幕高度收缩：5 张卡片必须整体落在底部「xx · 难度」标题上方（标题占 fy 上方 22px）
    const footTop = h - footH + 10 - 22;
    const rowH = portrait ? clamp(Math.floor((footTop - this.listTop) / PER_ACT), MIN_ROW_H, ROW_H) : ROW_H;
    this.rows = LEVELS.slice(this.act * PER_ACT, this.act * PER_ACT + PER_ACT).map((_, i) => ({ x: side, y: this.listTop + i * rowH, w: lw, h: rowH - 8 }));
    const fy = h - footH + 10;
    this.footY = fy;
    const tn = DIFFICULTIES.length;
    const tw = (w - side * 2 - 8 * (tn - 1)) / tn;
    // 难度三选一：视觉高 40，热区 44
    this.tierRects = DIFFICULTIES.map((_, i) => ({ x: side + i * (tw + 8), y: fy - 2, w: tw, h: MIN_TOUCH }));
    this.startRect = { x: side, y: fy + 48, w: w - side * 2, h: 50 };
    this.baseRect = { x: side, y: fy + 108, w: w - side * 2, h: MIN_TOUCH };
    if (!portrait) {
      const dx = side + lw + 16;
      const dw = w - dx - side;
      this.tierRects = DIFFICULTIES.map((_, i) => ({ x: dx + i * (dw / tn + 4), y: 218, w: dw / tn - 8, h: MIN_TOUCH }));
      this.startRect = { x: dx, y: 270, w: dw, h: 50 };
      this.baseRect = { x: dx, y: 330, w: dw, h: MIN_TOUCH };
    }
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    this.layout(w, h);
    const fade = clamp(this.time / 0.3, 0, 1);
    const portrait = w < 640;
    const img = loadImage(ASSET.title);
    if (img) {
      ctx.save();
      ctx.globalAlpha = fade * 0.7;
      drawCover(ctx, img, w, h, 1.04);
      ctx.restore();
    }
    dimScreen(ctx, w, h, fade * 0.7);

    // 标题。竖屏纵向节奏：左上角返回 + 角标行 26 → 标题 66 → 副标题 93 → 幕标签 106~136 → 卡片 144 起，
    // 相邻两行的字之间留 8~10px，不再只有几像素
    if (this.backRect) {
      drawBackButton(ctx, this.backRect, fade);
      drawTag(ctx, '战役', this.backRect.x + this.backRect.w + 10, portrait ? 26 : 30, { size: 11, bg: PALETTE.gold, variant: 'outline', h: TAG_H, alpha: fade });
    }
    const titleY = portrait ? 66 : 72;
    drawText(ctx, '选择关卡', PAD, titleY, { size: TYPE.title, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
    const done = LEVELS.filter((lv) => (this.progress[lv.id] ?? 0) >= 1).length;
    if (portrait) {
      // 副标题单行：放不下（小屏）时自动缩小字号，不换行、不出右边界
      const sub = `25 关 · 每关 3 分钟 · 已通关 ${done}/25 · 通关解锁下一关与更高难度`;
      drawText(ctx, sub, PAD, titleY + 27, fitTextStyle(ctx, sub, w - PAD * 2, { size: TYPE.note, align: 'left', color: TOKENS.boneDim, alpha: fade }));
    }

    // 幕标签
    ACT_NAMES.forEach((name, i) => {
      const hit = this.actRects[i];
      if (!hit) return;
      const r: Rect = { x: hit.x, y: hit.y + 7, w: hit.w, h: 30 };
      const on = i === this.act;
      const open = this.unlocked(i * PER_ACT);
      const first = LEVELS[i * PER_ACT];
      ctx.save();
      ctx.globalAlpha = fade * (open ? 1 : 0.45);
      ctx.fillStyle = on ? rgba(first?.color ?? PALETTE.gold, 0.22) : rgba(TOKENS.ink, 0.6);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = on ? (first?.color ?? PALETTE.gold) : rgba(TOKENS.bone, 0.22);
      ctx.lineWidth = on ? 1.5 : 1;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.restore();
      // 5 个幕标签在 360 宽下每个只有 61px：文字按标签宽度自适应（两侧各留 6px），不溢出到相邻标签
      const label = open ? `${i + 1} ${name}` : `${i + 1} 🔒`;
      drawText(ctx, label, r.x + r.w / 2, r.y + r.h / 2 + 1, fitTextStyle(ctx, label, r.w - 12, { size: 12, weight: on ? 800 : 600, align: 'center', color: on ? (first?.color ?? TOKENS.bone) : open ? TOKENS.bone : TOKENS.steel, alpha: fade }, 9));
    });

    // 关卡卡
    LEVELS.slice(this.act * PER_ACT, this.act * PER_ACT + PER_ACT).forEach((lv, i) => {
      const r = this.rows[i];
      if (!r) return;
      const idx = this.act * PER_ACT + i;
      const on = idx === this.selected;
      const open = this.unlocked(idx);
      const cleared = this.progress[lv.id] ?? 0;
      ctx.save();
      ctx.globalAlpha = fade * (open ? 1 : 0.45);
      ctx.fillStyle = on ? rgba(lv.color, 0.16) : rgba(TOKENS.ink, 0.55);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = on ? lv.color : rgba(TOKENS.bone, 0.18);
      ctx.lineWidth = on ? 1.5 : 1;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.fillStyle = lv.color;
      ctx.fillRect(r.x, r.y + 3, 3, r.h - 3);
      ctx.restore();
      // 缩略图：最矮的卡片（行高收缩到 80）里也上下各留 8px。每幕一张（v1.3），没加载到时回退旧的关卡底图
      const th = Math.min(56, r.h - 16);
      const base = import.meta.env.BASE_URL;
      const thumb = loadImage(`${base}biomes/act-${lv.act}.webp`) ?? loadImage(`${base}biomes/b${lv.biome}.webp`);
      const tx0 = r.x + 8;
      const ty0 = r.y + (r.h - th) / 2;
      if (thumb && thumb.complete && thumb.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = fade * (open ? 0.9 : 0.6);
        ctx.drawImage(thumb, tx0, ty0, th, th);
        ctx.strokeStyle = rgba(TOKENS.bone, 0.25);
        ctx.strokeRect(tx0 + 0.5, ty0 + 0.5, th - 1, th - 1);
        ctx.restore();
      }
      // 角上标幕名（缩略图底边一条深色条）
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = rgba(TOKENS.ink, 0.78);
      ctx.fillRect(tx0 + 1, ty0 + th - 15, th - 2, 14);
      ctx.restore();
      drawText(ctx, ACT_NAMES[lv.act] ?? '', tx0 + th / 2, ty0 + th - 8, { size: 9, weight: 700, spacing: 0.08, align: 'center', color: TOKENS.bone, alpha: fade });
      const tx = r.x + 18 + th;
      const pref = BUILD_PREF_BY_ID.get(lv.pref);
      // 右侧留出三颗星（最左一颗的左缘再留 10px）
      const textMaxW = r.x + r.w - 49 - 10 - tx;
      const name = `${idx + 1}. ${lv.name}`;
      drawText(ctx, name, tx, r.y + 22, fitTextStyle(ctx, name, textMaxW, { size: TYPE.cardTitle, weight: 800, align: 'left', color: open ? TOKENS.bone : TOKENS.boneDim, alpha: fade }));
      // v1.3 关名下三行：这条街坏在哪（story.brief）→ 规则（缩小一号，保留）→ 底部标签行。
      // 可用宽度 = 卡片右内边线（右留 12px）− 文字起点；放不下时自动缩小字号，绝不溢出
      const textRight = r.x + r.w - 12;
      // 未解锁的关也照常显示「这条街坏在哪」（后面几幕的故事要能提前读到），只把规则行换成解锁提示
      const storyText = lv.story.brief;
      drawText(ctx, storyText, tx, r.y + 40, fitTextStyle(ctx, storyText, textRight - tx, { size: TYPE.body, align: 'left', color: open ? TOKENS.boneDim : TOKENS.steel, alpha: fade }, 9.5));
      const ruleText = open ? lv.rule : '通关上一关解锁';
      drawText(ctx, ruleText, tx, r.y + 56, fitTextStyle(ctx, ruleText, textRight - tx, { size: 11, align: 'left', color: TOKENS.steel, alpha: fade }, 8.5));
      // 卡片底部一行：推荐标签与「3:00 · 1 Boss」在同一条中线上，标签右侧留 10px 再排时长
      const by = r.y + r.h - 13;
      let bx = tx;
      if (pref) bx += drawTag(ctx, `推荐 · ${pref.name}`, tx, by, { size: TYPE.note, bg: pref.color, variant: 'outline', h: TAG_H, alpha: fade }) + 10;
      // v1.3 幕终关（每幕第 5 关）：再标一句这一幕「谁统治」（ACT_INFO.who），接在推荐标签右侧
      const who = i === PER_ACT - 1 ? ACT_INFO[lv.act]?.who ?? '' : '';
      if (who) bx += drawTag(ctx, `幕终 · ${who}`, bx, by, { size: TYPE.note, bg: lv.color, variant: 'outline', h: TAG_H, alpha: fade }) + 10;
      // 时长写在幕终标签右侧；幕终行要放下「谁统治」，时长只留 Boss 数（每关 3 分钟写在副标题里）
      const dur = who ? `${lv.bosses.length} Boss` : `3:00 · ${lv.bosses.length} Boss`;
      drawText(ctx, dur, bx, by + 0.5, fitTextStyle(ctx, dur, textRight - bx, { size: TYPE.note, align: 'left', color: TOKENS.steel, alpha: fade }, 8.5));
      // 进度：三颗星
      let sx = r.x + r.w - 16;
      for (let k = 2; k >= 0; k--) {
        const got = cleared > k;
        ctx.save();
        ctx.globalAlpha = fade * (got ? 1 : 0.25);
        ctx.fillStyle = got ? difficultyOf(k as DifficultyTier).color : TOKENS.bone;
        ctx.beginPath();
        ctx.arc(sx, r.y + 22, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        sx -= 14;
      }
    });

    // 难度三选一
    const lv = LEVELS[this.selected];
    const d = difficultyOf(this.tier);
    if (lv && portrait) {
      // 「xx · 难度」标题：字底与下方难度按钮之间留 8px
      const y0 = this.footY - 13;
      drawText(ctx, `${this.selected + 1}. ${lv.name} · 难度`, PAD, y0, { size: 11, weight: 700, spacing: 0.1, align: 'left', color: d.color, alpha: fade });
      drawText(ctx, `难度 ×${d.creditMul.toFixed(2)}`, w - PAD, y0, { size: TYPE.note, weight: 700, mono: true, align: 'right', color: TOKENS.boneDim, alpha: fade });
    }
    this.tierRects.forEach((hit, i) => {
      if (!hit) return;
      // 视觉高 40，热区 44
      const r: Rect = { x: hit.x, y: hit.y + 2, w: hit.w, h: hit.h - 4 };
      const dd = difficultyOf(i as DifficultyTier);
      const on = i === this.tier;
      const open = this.tierUnlocked(this.selected, i as DifficultyTier);
      ctx.save();
      ctx.globalAlpha = fade * (open ? 1 : 0.4);
      if (on) {
        ctx.fillStyle = rgba(dd.color, 0.2);
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
      ctx.strokeStyle = on ? dd.color : rgba(TOKENS.bone, Math.min(1, 0.3));
      ctx.lineWidth = on ? 1.5 : 1;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.restore();
      drawText(ctx, open ? dd.name : `${dd.name} 🔒`, r.x + r.w / 2, r.y + r.h / 2 + 1, { size: TYPE.body, weight: 700, align: 'center', color: open ? (on ? dd.color : TOKENS.bone) : TOKENS.steel, alpha: fade });
    });
    if (this.startRect) {
      drawEmberButton(ctx, this.startRect, true, fade, { cut: 12 });
      const label = `出征 · ${this.selected + 1}. ${lv?.name ?? ''} · ${d.name}`;
      drawText(ctx, label, this.startRect.x + this.startRect.w / 2, this.startRect.y + this.startRect.h / 2 + 1, { size: 15, weight: 800, spacing: 0.14, align: 'center', color: TOKENS.ink, alpha: fade });
    }
    // 次按钮：描边（斜切深底），不是琥珀实底
    if (this.baseRect) {
      const b = this.baseRect;
      drawEmberButton(ctx, b, false, fade, { cut: 10 });
      drawText(ctx, '改装基地（花信用点）', b.x + b.w / 2, b.y + b.h / 2 + 1, { size: TYPE.body, weight: 700, spacing: 0.08, align: 'center', color: TOKENS.bone, alpha: fade });
    }
  }
}
