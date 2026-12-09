/**
 * 主角选择屏（v0.9）：20 个主角的网格 + 详情卡。
 * 手机：上方 4 列网格（竖屏）/ 10 列（横屏），下方详情；桌面：左侧网格 + 右侧详情。
 * 点一下 = 选中并看详情；点「出战」= 确认（触屏两段式，和选卡一致，避免误触）。
 */
import { clamp, easeOutCubic } from '../game/math';
import { drawHeroSprite, HERO_PORTRAIT_FRAME, heroSpriteReady } from '../render/heroSprites';
import type { Input } from '../systems/Input';
import { CHARACTERS, CHARACTER_BY_ID, DEFAULT_CHARACTER_ID, describeMods, type CharacterSpec } from '../systems/Characters';
import { drawEmberButton, drawRule, drawTag, drawText, measureText, wrapText, type Rect } from './widgets';
import { AFFINITY_DAMAGE_MUL, BUILD_PREF_BY_ID } from '../systems/BuildPrefs';
import { PALETTE, rgba, TOKENS } from '../render/color';

export type CharacterAction = 'back' | { kind: 'pick'; id: string };

const SIDE = 14;

export class CharacterScreen {
  selected = DEFAULT_CHARACTER_ID;
  private time = 0;
  private cells: Rect[] = [];
  private startRect: Rect | null = null;
  private backRect: Rect | null = null;
  private scroll = 0;
  private contentH = 0;
  private dragStartY: number | null = null;

  open(current: string): void {
    this.selected = current;
    this.time = 0;
    this.scroll = 0;
  }

  update(dt: number, input: Input, w: number, h: number): CharacterAction | null {
    this.time += dt;
    this.layout(w, h);
    if (this.time < 0.25) {
      input.consumeClick();
      // 守卫期只拦点击（避免从标题带来的误触），方向键/确认键正常响应
    } else if (input.pressedAny('Escape', 'Backspace')) return 'back';

    // 滚动：鼠标滚轮 / 触屏拖动
    const maxScroll = Math.max(0, this.contentH - this.gridH);
    if (input.wheelY !== 0) this.scroll = clamp(this.scroll + input.wheelY * 0.6, 0, maxScroll);
    // dragDY 是「本帧」的位移（Input.endFrame 每帧清零），必须逐帧累加；
    // 原来用「起点 − 本帧位移」会把滚动拉回起点，表现为手机上滑不动
    if (input.dragDY !== 0) {
      if (this.dragStartY === null) {
        this.dragStartY = 0;
      }
      this.scroll = clamp(this.scroll - input.dragDY, 0, maxScroll);
    } else this.dragStartY = null;
    // 滚动量本帧变了：重排一次，否则格子坐标比滚动晚一帧，抬手那一下的点击会对不上
    this.layout(w, h);

    const click = input.consumeClick();
    if (click) {
      if (this.backRect && contains(this.backRect, click)) return 'back';
      if (this.startRect && contains(this.startRect, click)) {
        // Codex：点头像只预览，点具名按钮直接出战（不再"再点一次"）
        return { kind: 'pick', id: this.selected };
      }
      // cells 在 layout 里已经按 scroll 偏移过（y0 = top - scroll），这里直接用屏幕坐标比较；
      // 原来又加了一次 scroll，列表滚动后点哪一格都会偏到下面的格子（子涵 12-09 反馈）
      const cy = click.y;
      for (let i = 0; i < this.cells.length; i++) {
        const r = this.cells[i];
        if (!r) continue;
        if (click.x >= r.x && click.x <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
          const c = CHARACTERS[i];
          if (c && c.id !== this.selected) this.selected = c.id;
          return null;
        }
      }
    }
    // 键盘：左右切换
    const idx = CHARACTERS.findIndex((c) => c.id === this.selected);
    if (input.pressedAny('ArrowRight', 'KeyD')) {
      const n = CHARACTERS[(idx + 1) % CHARACTERS.length];
      if (n) this.selected = n.id;
    }
    if (input.pressedAny('ArrowLeft', 'KeyA')) {
      const n = CHARACTERS[(idx - 1 + CHARACTERS.length) % CHARACTERS.length];
      if (n) this.selected = n.id;
    }
    if (input.pressedAny('Enter', 'Space')) return { kind: 'pick', id: this.selected };
    return null;
  }

  private gridH = 0;
  private detailY = 0;

  private layout(w: number, h: number): void {
    const portrait = w < 640;
    const cols = portrait ? 4 : w < 1100 ? 6 : 10;
    const side = portrait ? SIDE : 32;
    const top = portrait ? 92 : 84;
    // 竖屏：网格占上方 ~52%，详情在下方；桌面：网格在左，详情在右
    const gridW = portrait ? w - side * 2 : Math.min(w * 0.56, 760);
    const cell = Math.floor((gridW - (cols - 1) * 10) / cols);
    const rows = Math.ceil(CHARACTERS.length / cols);
    this.contentH = rows * (cell + 10);
    this.gridH = portrait ? Math.max(cell + 10, h * 0.5 - top) : h - top - 120;
    this.scroll = clamp(this.scroll, 0, Math.max(0, this.contentH - this.gridH));
    const x0 = portrait ? side : 32;
    const y0 = top - this.scroll;
    this.cells = CHARACTERS.map((_, i) => {
      const r = Math.floor(i / cols);
      const c = i % cols;
      return { x: x0 + c * (cell + 10), y: y0 + r * (cell + 10), w: cell, h: cell };
    });
    this.detailY = portrait ? top + this.gridH + 14 : top;
    const dx = portrait ? side : 32 + gridW + 28;
    const dw = portrait ? w - side * 2 : w - dx - 32;
    const dh = portrait ? h - this.detailY - 84 : h - top - 120;
    this.detailRect = { x: dx, y: this.detailY, w: dw, h: dh };
    // 出战按钮：详情下方
    const bw = Math.min(240, dw);
    const bh = 52;
    this.startRect = { x: portrait ? (w - bw) / 2 : dx + dw - bw, y: portrait ? h - 70 : this.detailY + dh + 16, w: bw, h: bh };
    this.backRect = { x: w - SIDE - 50, y: 14, w: 50, h: 40 };
  }

  private detailRect: Rect = { x: 0, y: 0, w: 0, h: 0 };

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const fade = easeOutCubic(clamp(this.time / 0.3, 0, 1));
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    const portrait = w < 640;
    // 标题
    drawText(ctx, '第七避难所 · 出击名单', SIDE, 22, { size: 10, weight: 600, spacing: 0.28, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, '选择主角', SIDE - 1, 56, { size: portrait ? 30 : 40, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
    const cur = CHARACTER_BY_ID.get(this.selected);
    if (cur) drawText(ctx, `已选：${cur.name}`, portrait ? w - SIDE - 64 : SIDE + 220, 56, { size: 11, weight: 600, spacing: 0.12, align: portrait ? 'right' : 'left', color: TOKENS.signal, alpha: fade });
    // 返回
    const b = this.backRect;
    if (b) {
      ctx.save();
      ctx.globalAlpha = fade * 0.8;
      ctx.strokeStyle = rgba(TOKENS.bone, 0.3);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w) - 1, Math.round(b.h) - 1);
      ctx.strokeStyle = TOKENS.bone;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const ax = b.x + 14;
      const ay = b.y + b.h / 2;
      ctx.beginPath();
      ctx.moveTo(ax + 4, ay - 6);
      ctx.lineTo(ax - 3, ay);
      ctx.lineTo(ax + 4, ay + 6);
      ctx.stroke();
      ctx.restore();
      drawText(ctx, '返回', b.x + 24, b.y + b.h / 2 + 1, { size: 12, weight: 700, spacing: 0.12, align: 'left', color: TOKENS.bone, alpha: fade });
    }

    // 网格（裁剪滚动）
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, portrait ? 92 : 84, w, this.gridH);
    ctx.clip();
    this.cells.forEach((r, i) => {
      const c = CHARACTERS[i];
      if (!c || r.y + r.h < 84 - this.scroll || r.y > 84 + this.gridH + this.scroll) return;
      const sel = c.id === this.selected;
      const k = easeOutCubic(clamp((this.time - i * 0.02) / 0.3, 0, 1));
      const alpha = fade * k;
      const y = r.y + (1 - k) * 12;
      ctx.save();
      ctx.globalAlpha = alpha;
      // 底
      ctx.fillStyle = sel ? rgba(c.color, 0.18) : rgba(TOKENS.ink2, 0.9);
      ctx.fillRect(r.x, y, r.w, r.h);
      // 左竖色条
      ctx.fillStyle = c.color;
      ctx.fillRect(r.x, y + 3, 3, r.h - 3);
      // 边
      ctx.strokeStyle = sel ? c.color : rgba(TOKENS.bone, 0.2);
      ctx.lineWidth = sel ? 2 : 1;
      ctx.strokeRect(r.x + 0.75, y + 0.75, r.w - 1.5, r.h - 1.5);
      // 头像：画一个小人（用玩家画法）
      const cx = r.x + r.w / 2;
      const cy = y + r.h * 0.46;
      const pr = Math.min(r.w, r.h) * 0.2;
      ctx.save();
      ctx.translate(cx, cy);
      // v1.0.5：3D 角色立绘（正面帧）；贴图未就绪时回退到「外圈 + 核心」圆点
      if (heroSpriteReady(c.id)) {
        ctx.fillStyle = rgba(c.color, sel ? 0.22 : 0.08);
        ctx.beginPath();
        ctx.arc(0, 0, pr * 2.05, 0, Math.PI * 2);
        ctx.fill();
        drawHeroSprite(ctx, c.id, 0, pr * 0.25, pr * 4.4, HERO_PORTRAIT_FRAME, 0);
        ctx.restore();
      } else {
      // 玩家配色的简化版：外圈 + 核心
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c.coreColor;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = sel ? c.coreColor : rgba(TOKENS.bone, 0.3);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, pr * 1.25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      }
      // 名字
      drawText(ctx, c.name, r.x + r.w / 2, y + r.h - 16, { size: portrait ? 12 : 13, weight: 700, spacing: 0.1, align: 'center', color: sel ? TOKENS.bone : TOKENS.boneDim, alpha });
      ctx.restore();
    });
    ctx.restore();
    // 底部渐隐（内容可滚动时），提示下面还有。渐隐带 48px，提示文字下面再垫一块深色底：
    // 否则半透明的头像/名字会透出来和提示文字叠在一起
    if (this.contentH > this.gridH) {
      const gy = (portrait ? 92 : 84) + this.gridH;
      const g = ctx.createLinearGradient(0, gy - 48, 0, gy);
      g.addColorStop(0, 'rgba(11,13,15,0)');
      g.addColorStop(0.5, 'rgba(11,13,15,0.7)');
      g.addColorStop(1, 'rgba(11,13,15,0.92)');
      ctx.fillStyle = g;
      ctx.fillRect(0, gy - 48, w, 48);
      if (this.scroll < this.contentH - this.gridH - 4) {
        const hintStyle = { size: 10, weight: 600, spacing: 0.2, align: 'center', color: TOKENS.boneDim, alpha: fade } as const;
        const hintW = measureText(ctx, '▾ 下滑查看更多', hintStyle);
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.fillStyle = PALETTE.panel;
        ctx.fillRect(w / 2 - hintW / 2 - 10, gy - 22, hintW + 20, 20);
        ctx.restore();
        drawText(ctx, '▾ 下滑查看更多', w / 2, gy - 12, hintStyle);
      }
    }
    // 滚动提示
    if (this.contentH > this.gridH) {
      const trackH = this.gridH;
      const thumbH = Math.max(30, (this.gridH / this.contentH) * trackH);
      const ty = (portrait ? 92 : 84) + (this.scroll / (this.contentH - this.gridH)) * (trackH - thumbH);
      ctx.fillStyle = rgba(TOKENS.bone, 0.18);
      ctx.fillRect(w - 6, portrait ? 92 : 84, 2, trackH);
      ctx.fillStyle = rgba(TOKENS.bone, 0.5);
      ctx.fillRect(w - 6, ty, 2, thumbH);
    }

    // 详情
    if (cur) this.drawDetail(ctx, cur, this.detailRect, fade);
    // 出战按钮
    const s = this.startRect;
    if (s) {
      drawEmberButton(ctx, s, true, fade, { cut: 10 });
      drawText(ctx, `▶ 以${cur?.name ?? ''}出战`, s.x + s.w / 2, s.y + s.h / 2 + 1, { size: 15, weight: 700, spacing: 0.2, align: 'center', color: TOKENS.ink, alpha: fade });
    }
  }

  private drawDetail(ctx: CanvasRenderingContext2D, c: CharacterSpec, r: Rect, fade: number): void {
    const portrait = r.w > 520 ? false : true;
    // 底卡
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = rgba(TOKENS.ink, 0.85);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = rgba(c.color, 0.5);
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    ctx.fillStyle = c.color;
    ctx.fillRect(r.x, r.y, 3, r.h);
    ctx.restore();
    const pad = 14;
    const x = r.x + pad + 4;
    // 右侧留给角色立绘
    const ps = r.w > 520 ? 150 : r.h > 150 ? 84 : 0;
    const iw = r.w - pad * 2 - 4 - (ps > 0 ? ps + 6 : 0);
    if (ps > 0 && heroSpriteReady(c.id)) {
      ctx.save();
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = rgba(c.color, 0.1);
      ctx.beginPath();
      ctx.arc(r.x + r.w - pad - ps / 2, r.y + pad + ps / 2 - 2, ps / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      drawHeroSprite(ctx, c.id, r.x + r.w - pad - ps / 2, r.y + pad + ps / 2 + 2, ps, HERO_PORTRAIT_FRAME, 0);
    }
    let y = r.y + 18;
    // 名字 + 称号
    drawText(ctx, c.name, x, y, { size: portrait ? 20 : 24, weight: 900, spacing: 0.1, align: 'left', color: TOKENS.bone, alpha: fade });
    const nw = measureText(ctx, c.name, { size: portrait ? 20 : 24, weight: 900, spacing: 0.1 });
    drawText(ctx, c.title, x + nw + 12, y + 1, { size: 11, weight: 500, spacing: 0.2, align: 'left', color: c.color, alpha: fade });
    y += 20;
    // 简介
    const intro = wrapText(ctx, c.desc, iw, 12);
    for (const line of intro.slice(0, portrait ? 3 : 4)) {
      y += 16;
      drawText(ctx, line, x, y, { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade });
    }
    y += 14;
    // v1.2.0 擅长流派：异变屏默认选中它，用本系武器伤害 +10%
    const pref = BUILD_PREF_BY_ID.get(c.affinity);
    if (pref) {
      const tagW = drawTag(ctx, '擅长', x, y, { size: 10, bg: pref.color, alpha: fade });
      drawText(ctx, pref.name, x + tagW + 6, y, { size: 12, weight: 700, spacing: 0.1, align: 'left', color: pref.color, alpha: fade });
      if (c.affinity !== 'free') {
        drawText(ctx, `本系武器伤害 +${Math.round((AFFINITY_DAMAGE_MUL - 1) * 100)}%`, x + tagW + 6 + measureText(ctx, pref.name, { size: 12, weight: 700, spacing: 0.1 }) + 10, y, { size: 11, align: 'left', color: TOKENS.boneDim, alpha: fade });
      }
      y += 22;
    }
    drawRule(ctx, x, y, iw, rgba(TOKENS.bone, 0.2), fade);
    // 属性
    y += 16;
    drawText(ctx, '属性', x, y, { size: 10, weight: 600, spacing: 0.3, align: 'left', color: TOKENS.steel, alpha: fade });
    const mods = describeMods(c);
    const modLines = wrapText(ctx, mods, iw, 11);
    for (const line of modLines.slice(0, 2)) {
      y += 15;
      drawText(ctx, line, x, y, { size: 11, align: 'left', color: TOKENS.bone, alpha: fade });
    }
    // 被动
    y += 18;
    drawTag(ctx, '被动', x, y, { size: 10, bg: TOKENS.steel, alpha: fade });
    const pl = wrapText(ctx, c.passive, iw - 54, 11);
    pl.slice(0, 2).forEach((line, i) => drawText(ctx, line, x + 54, y + i * 15, { size: 11, align: 'left', color: TOKENS.bone, alpha: fade }));
    y += Math.max(15, pl.slice(0, 2).length * 15) + 14;
    // 技能
    drawTag(ctx, '技能', x, y, { size: 10, bg: c.color, color: TOKENS.ink, alpha: fade });
    drawText(ctx, `${c.skill.name} · 冷却 ${c.skill.cooldown}s`, x + 54, y, { size: 12, weight: 700, spacing: 0.1, align: 'left', color: c.color, alpha: fade });
    y += 18;
    const sl = wrapText(ctx, c.skill.desc, iw, 11);
    for (const line of sl.slice(0, 2)) {
      drawText(ctx, line, x, y, { size: 11, align: 'left', color: TOKENS.boneDim, alpha: fade });
      y += 15;
    }
  }
}

function contains(r: Rect, p: { x: number; y: number }): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}
