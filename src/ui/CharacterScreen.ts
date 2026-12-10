/**
 * 主角选择屏（v0.9）：20 个主角的网格 + 详情卡。
 * 手机：上方 4 列网格（竖屏）/ 10 列（横屏），下方详情；桌面：左侧网格 + 右侧详情。
 * 点一下 = 选中并看详情；点「出战」= 确认（触屏两段式，和选卡一致，避免误触）。
 */
import { clamp, easeOutCubic } from '../game/math';
import { drawHeroSprite, HERO_PORTRAIT_FRAME, heroSpriteReady } from '../render/heroSprites';
import type { Input } from '../systems/Input';
import { CHARACTERS, CHARACTER_BY_ID, DEFAULT_CHARACTER_ID, describeMods, type CharacterSpec } from '../systems/Characters';
import { ACT_INFO } from '../systems/Levels';
import { backRectFor, drawBackButton, drawEmberButton, drawRule, drawTag, drawText, measureText, TAG_H, TYPE, wrapText, type Rect, type TextStyle } from './widgets';
import { AFFINITY_DAMAGE_MUL, BUILD_PREF_BY_ID } from '../systems/BuildPrefs';
import { weaponDefOf } from '../weapons/registry';
import { drawSkillArt } from './skillArt';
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
    this.contentH = rows * (cell + 10) - 10;
    // 竖屏：20 个头像共 5 行，放得下时整排露出 4 行，不再只露 3 行半；放不下才滚动
    const full = this.contentH;
    this.gridH = portrait ? Math.min(full, Math.max(cell + 10, Math.round(h * 0.56) - top)) : h - top - 120;
    this.scroll = clamp(this.scroll, 0, Math.max(0, this.contentH - this.gridH));
    const x0 = portrait ? side : 32;
    const y0 = top - this.scroll;
    this.cells = CHARACTERS.map((_, i) => {
      const r = Math.floor(i / cols);
      const c = i % cols;
      return { x: x0 + c * (cell + 10), y: y0 + r * (cell + 10), w: cell, h: cell };
    });
    this.detailY = portrait ? top + this.gridH + 10 : top;
    const dx = portrait ? side : 32 + gridW + 28;
    const dw = portrait ? w - side * 2 : w - dx - 32;
    const dh = portrait ? h - this.detailY - 84 : h - top - 120;
    this.detailRect = { x: dx, y: this.detailY, w: dw, h: dh };
    // 出战按钮：详情下方
    const bw = Math.min(240, dw);
    const bh = 52;
    this.startRect = { x: portrait ? (w - bw) / 2 : dx + dw - bw, y: portrait ? h - 70 : this.detailY + dh + 16, w: bw, h: bh };
    this.backRect = backRectFor(w);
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
    // 返回在左上角，眉标排在它右侧；标题下移到 66（返回按钮底边 50），网格仍从 92 起
    const b = this.backRect;
    if (b) drawBackButton(ctx, b, fade);
    drawText(ctx, '第七避难所 · 出击名单', b ? b.x + b.w + 10 : SIDE, 22, { size: TYPE.note, weight: 600, spacing: 0.28, align: 'left', color: TOKENS.steel, alpha: fade });
    const titleY = portrait ? 66 : 56;
    drawText(ctx, '选择主角', SIDE - 1, titleY, { size: TYPE.title, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: fade });
    const cur = CHARACTER_BY_ID.get(this.selected);
    if (cur) drawText(ctx, `已选：${cur.name}`, portrait ? w - SIDE : SIDE + 220, titleY, { size: TYPE.note, weight: 600, spacing: 0.12, align: portrait ? 'right' : 'left', color: TOKENS.signal, alpha: fade });

    // 网格（裁剪滚动）
    const gridTop = portrait ? 92 : 84;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, gridTop, w, this.gridH);
    ctx.clip();
    this.cells.forEach((r, i) => {
      const c = CHARACTERS[i];
      if (!c || r.y + r.h < gridTop || r.y > gridTop + this.gridH) return;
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
      drawText(ctx, c.name, r.x + r.w / 2, y + r.h - 15, { size: portrait ? 12 : TYPE.body, weight: 700, spacing: 0.1, align: 'center', color: sel ? TOKENS.bone : TOKENS.boneDim, alpha });
      ctx.restore();
    });
    ctx.restore();
    // 底部渐隐（内容可滚动时），提示下面还有。渐隐带 48px，提示文字下面再垫一块深色底：
    // 否则半透明的头像/名字会透出来和提示文字叠在一起
    if (this.contentH > this.gridH) {
      const gy = (portrait ? 92 : 84) + this.gridH;
      // 竖屏底部渐隐带收到 22px：原来 48px 会把第 4 行头像的名字压暗
      const band = portrait ? 22 : 48;
      const g = ctx.createLinearGradient(0, gy - band, 0, gy);
      g.addColorStop(0, 'rgba(11,13,15,0)');
      g.addColorStop(0.5, 'rgba(11,13,15,0.7)');
      g.addColorStop(1, 'rgba(11,13,15,0.92)');
      ctx.fillStyle = g;
      ctx.fillRect(0, gy - band, w, band);
      if (this.scroll < this.contentH - this.gridH - 4) {
        const hintStyle = { size: TYPE.note, weight: 600, spacing: 0.2, align: 'center', color: TOKENS.boneDim, alpha: fade } as const;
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
    let y = r.y + 13;
    // 详情面板压缩后（竖屏 4 行头像全露出时约 250~282 高）：正文 13 号、行高 16，
    // 逐行按卡片底边做预算，放不下的行直接省略，绝不画出卡片外
    const lh = 16;
    const bottom = r.y + r.h - 4;
    const dim: TextStyle = { size: TYPE.body, align: 'left', color: TOKENS.boneDim, alpha: fade };
    /** 画一行；会越过卡片底边时不画并返回 false */
    const line = (text: string, tx: number, style: TextStyle): boolean => {
      if (y + 8 > bottom) return false;
      drawText(ctx, text, tx, y, style);
      return true;
    };
    /** 折行后逐行画，最多 maxLines 行 */
    const wrapped = (text: string, width: number, style: TextStyle, maxLines: number): void => {
      for (const l of wrapText(ctx, text, width, style.size ?? TYPE.body).slice(0, maxLines)) {
        if (!line(l, x, style)) break;
        y += lh;
      }
    };
    /** 「标签 + 内容」一行：标签描边、内容与标签同一条中线；内容可折到 maxLines 行 */
    const tagRow = (label: string, color: string, text: string, textColor: string, maxLines: number, iconId?: string): void => {
      if (y + 10 > bottom) return;
      const tw = drawTag(ctx, label, x, y, { size: TYPE.note, bg: color, variant: 'outline', h: TAG_H, alpha: fade });
      // 带技能图的一行：标签后先留一个图标位（图片没加载好时留空，文字位置不跳）
      const icon = iconId !== undefined;
      if (icon) {
        ctx.save();
        ctx.globalAlpha = fade;
        drawSkillArt(ctx, iconId, x + tw + 8 + TAG_H / 2, y, TAG_H / 2);
        ctx.restore();
      }
      const tx = x + tw + 8 + (icon ? TAG_H + 6 : 0);
      const lines = wrapText(ctx, text, x + iw - tx, TYPE.body).slice(0, maxLines);
      lines.forEach((l, i) => {
        if (y + i * lh + 8 <= bottom) drawText(ctx, l, tx, y + i * lh, { ...dim, color: textColor, weight: 700 });
      });
      y += Math.max(TAG_H + 4, lines.length * lh + 4);
    };
    // 名字 + 称号
    drawText(ctx, c.name, x, y, { size: TYPE.cardTitle, weight: 900, spacing: 0.1, align: 'left', color: TOKENS.bone, alpha: fade });
    const nw = measureText(ctx, c.name, { size: TYPE.cardTitle, weight: 900, spacing: 0.1 });
    drawText(ctx, c.title, x + nw + 12, y + 1, { size: TYPE.note, weight: 500, spacing: 0.2, align: 'left', color: c.color, alpha: fade });
    y += lh + 6;
    // v1.3 出身：这一幕来的（homeAct），附一句在出身幕开局会播的 homeLine
    // （多出的这一行靠收紧面板内边距腾位置：顶边 16→13、简介后 6→2、属性后 8→4、分隔线前后 22→18）
    const home = ACT_INFO[c.homeAct];
    tagRow(`出身 · ${home?.name ?? ''}`, home?.color ?? TOKENS.steel, c.homeLine, TOKENS.bone, 2);
    // 简介（最多 2 行）
    wrapped(c.desc, iw, dim, 2);
    y += 2;
    // v1.3 初始武器：开局自带的那一把
    tagRow('初始武器', TOKENS.bone, weaponDefOf(c.startWeapon).name, TOKENS.bone, 1);
    // v1.2.0 擅长流派：异变屏默认选中它，用本系武器伤害 +10%
    const pref = BUILD_PREF_BY_ID.get(c.affinity);
    if (pref) {
      const extra = c.affinity !== 'free' ? ` · 本系武器伤害 +${Math.round((AFFINITY_DAMAGE_MUL - 1) * 100)}%` : '';
      tagRow('擅长', pref.color, `${pref.name}${extra}`, pref.color, 2);
    }
    if (y + 14 > bottom) return;
    drawRule(ctx, x, y, iw, rgba(TOKENS.bone, 0.2), fade);
    y += 18;
    // 属性
    if (line('属性', x, { size: TYPE.note, weight: 600, spacing: 0.3, align: 'left', color: TOKENS.steel, alpha: fade })) {
      y += lh;
      wrapped(describeMods(c), iw, { ...dim, color: TOKENS.bone }, 2);
    }
    y += 4;
    // 被动
    tagRow('被动', TOKENS.steel, c.passive, TOKENS.bone, 2);
    // 技能
    tagRow('技能', c.color, `${c.skill.name} · 冷却 ${c.skill.cooldown}s`, c.color, 1, c.id);
    wrapped(c.skill.desc, iw, dim, 2);
  }
}

function contains(r: Rect, p: { x: number; y: number }): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}
