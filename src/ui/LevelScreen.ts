/**
 * 关卡选择屏（v1.1.0，子涵：「在哪里选择关卡」）：5 关卡片 + 每关 3 档难度。
 * 竖屏：上方关卡列表（可滚动，一关一行）、下方难度三选一 + 出征按钮。
 * 解锁规则：通关上一关（任意难度）解锁下一关；通关 N 档解锁本关 N+1 档。
 */
import { clamp } from '../game/math';
import type { Input } from '../systems/Input';
import { DIFFICULTIES, LEVELS, difficultyOf, type DifficultyTier } from '../systems/Levels';
import { BUILD_PREF_BY_ID } from '../systems/BuildPrefs';
import { contains, dimScreen, drawEmberButton, drawRule, drawTag, drawText, type Rect } from './widgets';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { ASSET, drawCover, loadImage } from '../render/assets';

export type LevelAction = 'back' | { kind: 'start'; level: number; tier: DifficultyTier } | { kind: 'base' };

const INPUT_DELAY = 0.25;
const ROW_H = 92;
const PAD = 14;

export class LevelScreen {
  private time = 0;
  private selected = 0;
  private tier: DifficultyTier = 0;
  private rows: Rect[] = [];
  private tierRects: Rect[] = [];
  private startRect: Rect | null = null;
  private baseRect: Rect | null = null;
  private backRect: Rect | null = null;
  private scroll = 0;
  private contentH = 0;
  private listH = 0;
  private progress: Record<string, number> = {};

  open(current: number, progress: Record<string, number>): void {
    this.selected = clamp(current, 0, LEVELS.length - 1);
    this.progress = progress;
    // 已通关的最高档默认选下一档（没通则普通）
    const cleared = progress[LEVELS[this.selected]?.id ?? ''] ?? 0;
    this.tier = (Math.min(2, cleared) as DifficultyTier);
    this.time = 0;
    this.scroll = 0;
  }

  private unlocked(i: number): boolean {
    if (i === 0) return true;
    return (this.progress[LEVELS[i - 1]?.id ?? ''] ?? 0) >= 1;
  }

  private tierUnlocked(i: number, t: DifficultyTier): boolean {
    const cleared = this.progress[LEVELS[i]?.id ?? ''] ?? 0;
    return t === 0 || cleared >= t;
  }

  update(dt: number, input: Input, w: number, h: number): LevelAction | null {
    this.time += dt;
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    if (input.pressedAny('Escape', 'Backspace')) return 'back';
    const maxScroll = Math.max(0, this.contentH - this.listH);
    if (input.wheelY !== 0) this.scroll = clamp(this.scroll + input.wheelY * 0.6, 0, maxScroll);
    if (input.dragDY !== 0) this.scroll = clamp(this.scroll - input.dragDY, 0, maxScroll);
    this.layout(w, h);

    if (input.pressedAny('ArrowDown', 'KeyS')) this.selected = Math.min(LEVELS.length - 1, this.selected + 1);
    if (input.pressedAny('ArrowUp', 'KeyW')) this.selected = Math.max(0, this.selected - 1);
    if (input.pressedAny('ArrowRight', 'KeyD') && this.tierUnlocked(this.selected, (this.tier + 1) as DifficultyTier)) this.tier = (this.tier + 1) as DifficultyTier;
    if (input.pressedAny('ArrowLeft', 'KeyA') && this.tier > 0) this.tier = (this.tier - 1) as DifficultyTier;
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
    for (let i = 0; i < this.rows.length; i++) {
      const r = this.rows[i];
      if (r && contains(r, click)) {
        if (!this.unlocked(i)) return null;
        this.selected = i;
        const cleared = this.progress[LEVELS[i]?.id ?? ''] ?? 0;
        this.tier = Math.min(2, cleared) as DifficultyTier;
        return null;
      }
    }
    return null;
  }

  private layout(w: number, h: number): void {
    const portrait = w < 640;
    const side = PAD;
    this.backRect = { x: w - side - 50, y: 14, w: 50, h: 40 };
    // 竖屏：列表在上（可滚动），下方固定难度行 + 出征 + 基地；横屏：列表左、详情右
    const footH = portrait ? 214 : 0;
    const listTop = portrait ? 106 : 92;
    this.listH = h - listTop - footH - 12;
    this.contentH = LEVELS.length * ROW_H;
    this.scroll = clamp(this.scroll, 0, Math.max(0, this.contentH - this.listH));
    const lw = portrait ? w - side * 2 : Math.min(w * 0.56, 520);
    this.rows = LEVELS.map((_, i) => ({ x: side, y: listTop + i * ROW_H - this.scroll, w: lw, h: ROW_H - 8 }));
    const fy = h - footH + 10;
    const n = DIFFICULTIES.length;
    const tw = (w - side * 2 - 8 * (n - 1)) / n;
    this.tierRects = DIFFICULTIES.map((_, i) => ({ x: side + i * (tw + 8), y: fy, w: tw, h: 36 }));
    this.startRect = { x: side, y: fy + 48, w: w - side * 2, h: 50 };
    this.baseRect = { x: side, y: fy + 108, w: w - side * 2, h: 40 };
    if (!portrait) {
      const dx = side + lw + 16;
      const dw = w - dx - side;
      this.tierRects = DIFFICULTIES.map((_, i) => ({ x: dx + i * (dw / n + 4), y: 220, w: dw / n - 8, h: 36 }));
      this.startRect = { x: dx, y: 270, w: dw, h: 50 };
      this.baseRect = { x: dx, y: 330, w: dw, h: 40 };
      this.listH = h - listTop - 12;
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

    // 标题
    drawTag(ctx, '战役', PAD, 30, { size: 11, bg: PALETTE.gold, color: TOKENS.ink, alpha: fade });
    drawText(ctx, '选择关卡', PAD, portrait ? 74 : 72, { size: portrait ? 32 : 40, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
    if (portrait) drawText(ctx, '通关解锁下一关 · 通关高难度解锁更高难度', PAD, 98, { size: 10, align: 'left', color: TOKENS.boneDim, alpha: fade });
    // 返回
    if (this.backRect) {
      const b = this.backRect;
      ctx.strokeStyle = rgba(TOKENS.bone, Math.min(1, 0.3 * fade));
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      drawText(ctx, '‹ 返回', b.x + b.w / 2, b.y + b.h / 2 + 1, { size: 12, align: 'center', color: TOKENS.boneDim, alpha: fade });
    }

    // 列表裁剪
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, portrait ? 106 : 92, w, this.listH);
    ctx.clip();
    LEVELS.forEach((lv, i) => {
      const r = this.rows[i];
      if (!r) return;
      const on = i === this.selected;
      const open = this.unlocked(i);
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
      // 地图缩略
      const thumb = loadImage(`${import.meta.env.BASE_URL}biomes/b${lv.biome}.webp`);
      if (thumb && thumb.complete && thumb.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = fade * (open ? 0.9 : 0.6);
        const s = 0.78;
        const sw = thumb.naturalWidth * s;
        ctx.drawImage(thumb, 0, 0, sw, sw, r.x + 8, r.y + 8, 56, 56);
        ctx.strokeStyle = rgba(TOKENS.bone, 0.25);
        ctx.strokeRect(r.x + 8.5, r.y + 8.5, 55, 55);
        ctx.restore();
      }
      const tx = r.x + 74;
      drawText(ctx, `${i + 1}. ${lv.name}`, tx, r.y + 26, { size: 16, weight: 800, color: open ? TOKENS.bone : TOKENS.boneDim, alpha: fade });
      drawText(ctx, open ? lv.sub : '通关上一关解锁', tx, r.y + 46, { size: 11, color: open ? TOKENS.boneDim : TOKENS.steel, alpha: fade });
      const prefName = BUILD_PREF_BY_ID.get(lv.pref)?.name ?? '';
      drawTag(ctx, `推荐 · ${prefName}`, tx, r.y + r.h - 24, { size: 10, bg: rgba(BUILD_PREF_BY_ID.get(lv.pref)?.color ?? '#888', 0.25), color: BUILD_PREF_BY_ID.get(lv.pref)?.color ?? '#888', alpha: fade });
      // 进度：三颗星
      let sx = r.x + r.w - 16;
      for (let k = 2; k >= 0; k--) {
        const got = cleared > k;
        ctx.save();
        ctx.globalAlpha = fade * (got ? 1 : 0.25);
        ctx.fillStyle = got ? difficultyOf(k as DifficultyTier).color : TOKENS.bone;
        ctx.beginPath();
        ctx.arc(sx, r.y + 20, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        sx -= 14;
      }
    });
    ctx.restore();

    // 难度三选一
    const lv = LEVELS[this.selected];
    if (lv) {
      const d = difficultyOf(this.tier);
      if (portrait) drawText(ctx, `${this.selected + 1}. ${lv.name} · 难度（通关解锁更高档，信用点 ×${d.creditMul.toFixed(1)}）`, PAD, (this.tierRects[0]?.y ?? 0) - 10, { size: 11, weight: 700, spacing: 0.1, align: 'left', color: d.color, alpha: fade });
    }
    this.tierRects.forEach((r, i) => {
      if (!r) return;
      const d = difficultyOf(i as DifficultyTier);
      const on = i === this.tier;
      const open = this.tierUnlocked(this.selected, i as DifficultyTier);
      ctx.save();
      ctx.globalAlpha = fade * (open ? 1 : 0.4);
      if (on) {
        ctx.fillStyle = rgba(d.color, 0.2);
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
      ctx.strokeStyle = on ? d.color : rgba(TOKENS.bone, 0.3);
      ctx.lineWidth = on ? 1.5 : 1;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.restore();
      drawText(ctx, open ? d.name : `${d.name} 🔒`, r.x + r.w / 2, r.y + r.h / 2 + 1, { size: 13, weight: 700, align: 'center', color: open ? (on ? d.color : TOKENS.bone) : TOKENS.steel, alpha: fade });
    });
    // 出征
    if (this.startRect) {
      drawEmberButton(ctx, this.startRect, true, fade, { cut: 12 });
      const label = `出征 · ${lv?.name ?? ''} · ${difficultyOf(this.tier).name}`;
      drawText(ctx, label, this.startRect.x + this.startRect.w / 2, this.startRect.y + this.startRect.h / 2 + 1, { size: 15, weight: 800, spacing: 0.14, align: 'center', color: TOKENS.ink, alpha: fade });
    }
    if (this.baseRect) {
      const b = this.baseRect;
      ctx.strokeStyle = rgba(TOKENS.bone, Math.min(1, 0.3 * fade));
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      drawText(ctx, '改装基地（花信用点）', b.x + b.w / 2, b.y + b.h / 2 + 1, { size: 12, align: 'center', color: TOKENS.boneDim, alpha: fade });
    }
    drawRule(ctx, PAD, portrait ? 110 : 88, w - PAD * 2, rgba(TOKENS.bone, 0.2), fade);
  }
}
