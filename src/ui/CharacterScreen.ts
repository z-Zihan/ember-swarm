/**
 * 主角选择屏（v0.9）：20 个主角的网格 + 详情卡。
 * 手机：上方 4 列网格（竖屏）/ 10 列（横屏），下方详情；桌面：左侧网格 + 右侧详情。
 * 点头像看详情，再点底部按钮确认。
 */
import { clamp, easeOutCubic } from '../game/math';
import { startWeaponBonusLevels, startWeaponMeleeBonus } from '../game/config';
import { drawHeroSprite, HERO_PORTRAIT_FRAME, heroSpriteReady } from '../render/heroSprites';
import type { Input } from '../systems/Input';
import { CHARACTERS, CHARACTER_BY_ID, DEFAULT_CHARACTER_ID, describeMods, shiftAdvice, type CharacterSpec } from '../systems/Characters';
import { ACT_INFO, LEVELS, levelAt, type LevelDef } from '../systems/Levels';
import { itemsForAct } from '../systems/Items';
import { ITEM_EFFECT_NAME } from '../systems/ItemBenefit';
import { effectText, heroKeepsakeOf, itemBonuses, type ItemEffectKey } from '../systems/Items';
import { BOSSES } from '../systems/Bosses';
import {
  backRectFor,
  contains,
  drawActionButton,
  drawPageHeader,
  drawScreenBackdrop,
  drawTag,
  drawText,
  ellipsize,
  fitTextStyle,
  measureText,
  PAGE_SIDE,
  TAG_H,
  TYPE,
  wrapText,
  type Rect,
  type TextStyle,
  drawPanel,
  roundPath,
} from './widgets';
import { AFFINITY_DAMAGE_MUL, BUILD_PREF_BY_ID } from '../systems/BuildPrefs';
import { weaponDefOf } from '../weapons/registry';
import { drawSkillArt } from './skillArt';
import { ASSET } from '../render/assets';
import { rgba, TOKENS } from '../render/color';

export type CharacterAction = 'back' | { kind: 'pick'; id: string };

const SIDE = PAGE_SIDE;

export class CharacterScreen {
  selected = DEFAULT_CHARACTER_ID;
  private time = 0;
  private cells: Rect[] = [];
  private startRect: Rect | null = null;
  private backRect: Rect | null = null;
  private scroll = 0;
  private contentH = 0;
  private forLevel = false;
  private hasGift = false;

  // v1.8.0：绘制裁剪、点选、滚轮和触屏起点统一用这个可见窗口。
  private inGrid(p: { x: number; y: number }): boolean {
    const left = this.cells[0]?.x ?? 0;
    return p.x >= left && p.x < left + this.gridW && p.y >= this.gridTop && p.y < this.gridTop + this.gridH;
  }

  private level = levelAt(0);

  open(current: string, level: LevelDef, forLevel = false): void {
    this.forLevel = forLevel;
    this.storyOpen = false;
    this.storyRect = null;
    // v1.8.0：与出身幕开局的赠送池一致，通用道具不算本幕赠品。
    this.hasGift = itemsForAct(level.act, true).some(item => item.rarity === 1);
    this.level = level;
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
    if (input.wheelY && this.inGrid(input.mouse)) this.scroll = clamp(this.scroll + input.wheelY * 0.6, 0, maxScroll);
    if (input.dragDY && input.dragStart && this.inGrid(input.dragStart)) {
      this.scroll = clamp(this.scroll - input.dragDY, 0, maxScroll);
    }
    // 滚动量本帧变了：重排一次，否则格子坐标比滚动晚一帧，抬手那一下的点击会对不上
    this.layout(w, h);

    const click = input.consumeClick();
    if (click) {
      if (this.backRect && contains(this.backRect, click)) return 'back';
      if (this.storyRect && contains(this.storyRect, click)) {
        this.storyOpen = !this.storyOpen;
        return null;
      }
      if (this.startRect && contains(this.startRect, click)) {
        // v1.8.0：确认后按入口回标题或去选异变。
        return { kind: 'pick', id: this.selected };
      }
      // cells 在 layout 里已经按 scroll 偏移过（y0 = top - scroll），这里直接用屏幕坐标比较；
      // 原来又加了一次 scroll，列表滚动后点哪一格都会偏到下面的格子（子涵 12-09 反馈）
      // v1.8.0：只允许点裁剪区内可见的头像，避免详情卡空白处选中被盖住的下一行。
      if (!this.inGrid(click) || (click.bounds && (!this.inGrid(click.bounds.min) || !this.inGrid(click.bounds.max)))) return null;
      for (let i = 0; i < this.cells.length; i++) {
        const r = this.cells[i];
        if (!r || this.time <= Math.min(i, 5) * 0.01) continue;
        if (contains(r, click)) {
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
  private gridW = 0;
  private detailY = 0;

  private gridTop = 100;

  private layout(w: number, h: number): void {
    // v1.8.0：矮屏把头像与详情并排，窄屏用一至两列，给详情和出战留出独立区域。
    const split = w < 640 && (h < 440 || (h < 520 && w > h));
    const portrait = w < 640 && !split;
    // 桌面减少列数（头像更大），手机保持 4 列
    const cols = portrait ? 4 : split ? (w < 390 ? 1 : 2) : w < 1100 ? 5 : 7;
    const side = w < 640 ? SIDE : 28;
    const top = 100;
    this.gridTop = top;
    // 竖屏：网格占上方，详情卡在下方，底部固定 50px 全宽主按钮；桌面：左网格 + 右详情
    const gridW = portrait ? w - side * 2 : split ? Math.min(w * 0.49, w - 270) : Math.min(w * 0.56, 760, w - 340);
    this.gridW = gridW;
    const cell = Math.floor((gridW - (cols - 1) * 10) / cols);
    const rows = Math.ceil(CHARACTERS.length / cols);
    this.contentH = rows * (cell + 10) - 10;
    const full = this.contentH;
    const bh = 50;
    const btnY = portrait ? h - bh - 14 : 0;
    // 竖屏给详情卡和本局建议留足空间，其余归网格滚动；窄屏上「本局建议 / 出身」会折成两行，要留更高
    const detailMin = w < 380 ? 340 : 275;
    this.gridH = portrait
      ? Math.min(full, Math.max(cell + 10, Math.min(Math.round(h * 0.54) - top, btnY - top - 12 - detailMin - 10)))
      : h - top - (split ? 14 : 90);
    this.scroll = clamp(this.scroll, 0, Math.max(0, this.contentH - this.gridH));
    const x0 = side;
    const y0 = top - this.scroll;
    this.cells = CHARACTERS.map((_, i) => {
      const r = Math.floor(i / cols);
      const c = i % cols;
      return { x: x0 + c * (cell + 10), y: y0 + r * (cell + 10), w: cell, h: cell };
    });
    this.detailY = portrait ? top + this.gridH + 10 : top;
    const dx = portrait ? side : side + gridW + (split ? 16 : 24);
    const dw = w - dx - side;
    const dh = (portrait ? btnY - 12 : h - (h < 360 ? 74 : 90)) - this.detailY;
    // 旋转后的第一帧仍可能收到旧画面的点击，丢弃旧触区，等当前详情重新绘出。
    if (dx !== this.detailRect.x || this.detailY !== this.detailRect.y || dw !== this.detailRect.w || dh !== this.detailRect.h) this.storyRect = null;
    this.detailRect = { x: dx, y: this.detailY, w: dw, h: dh };
    // 出战主按钮：竖屏全宽 w-28 与全站主 CTA 齐平；桌面右对齐详情卡下方
    const bw = portrait ? w - SIDE * 2 : Math.min(280, dw);
    this.startRect = {
      x: portrait ? SIDE : dx + dw - bw,
      y: portrait ? btnY : this.detailY + dh + 14,
      w: bw,
      h: bh,
    };
    this.backRect = backRectFor(w);
  }

  private detailRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** 「出身」折叠区（点击展开/收起），选中别的角色时收起 */
  private storyRect: Rect | null = null;
  private storyOpen = false;
  private storyOpenFor = '';

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    this.layout(w, h);
    const fade = easeOutCubic(clamp(this.time / 0.3, 0, 1));
    drawScreenBackdrop(ctx, w, h, fade, ASSET.title);
    const portrait = w < 640;
    const cur = CHARACTER_BY_ID.get(this.selected);

    // v1.8.0：提示借用眉标，不再盖住最后一排可点的头像和名字。
    const more = this.scroll < this.contentH - this.gridH - 4;
    // 统一子页顶栏：返回键 (14, 8, 76, 44)、眉标 y=30、大标题 y=74（消除竖屏贴死与桌面重叠）
    drawPageHeader(ctx, w, {
      title: '选择主角',
      tag: more ? undefined : { text: '出击名单', color: TOKENS.steel },
      eyebrow: more ? `上推看其余主角 · ${CHARACTERS.length} 位` : '第七避难所',
      titleRight: cur ? { text: `已选：${cur.name}`, color: TOKENS.signal, size: TYPE.body } : undefined,
      backRect: this.backRect ?? backRectFor(w),
      left: portrait ? SIDE : 28,
      right: portrait ? w - SIDE : w - 28,
      alpha: fade,
    });

    // 网格（裁剪滚动）
    const gt = this.gridTop;
    const gx = this.cells[0]?.x ?? 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(gx - 1, gt, this.gridW + 2, this.gridH);
    ctx.clip();
    this.cells.forEach((r, i) => {
      const c = CHARACTERS[i];
      if (!c || r.y + r.h < gt - 20 || r.y > gt + this.gridH + 20) return;
      const sel = c.id === this.selected;
      const k = easeOutCubic(clamp((this.time - Math.min(i, 5) * 0.01) / 0.16, 0, 1));
      const alpha = fade * k;
      const y = r.y;
      ctx.save();
      ctx.globalAlpha = alpha;
      // 锻造黑曜队员卡：深暖黑曜石渐变 + 选中态顶能量条 + 柔和顶高光 + 角色色外框
      roundPath(ctx, r.x, y, r.w, r.h, 12);
      const cGrad = ctx.createLinearGradient(0, y, 0, y + r.h);
      if (sel) {
        cGrad.addColorStop(0, '#2a2d3d');
        cGrad.addColorStop(1, '#181b26');
      } else {
        cGrad.addColorStop(0, '#1d202b');
        cGrad.addColorStop(1, '#12141c');
      }
      ctx.fillStyle = cGrad;
      ctx.fill();
      ctx.save();
      roundPath(ctx, r.x, y, r.w, r.h, 12);
      ctx.clip();
      if (sel) {
        const topGlow = ctx.createLinearGradient(0, y, 0, y + r.h * 0.55);
        topGlow.addColorStop(0, rgba(c.color, 0.28));
        topGlow.addColorStop(1, rgba(c.color, 0));
        ctx.fillStyle = topGlow;
        ctx.fillRect(r.x, y, r.w, r.h * 0.55);
        ctx.fillStyle = c.color;
        ctx.fillRect(r.x + 8, y, r.w - 16, 3);
      } else {
        ctx.fillStyle = 'rgba(255,240,220,0.09)';
        ctx.fillRect(r.x, y, r.w, 1);
      }
      ctx.restore();
      ctx.strokeStyle = sel ? rgba(c.color, 0.92) : rgba('#ffe0b8', 0.11);
      ctx.lineWidth = sel ? 1.8 : 1;
      roundPath(ctx, r.x, y, r.w, r.h, 12, 0.5);
      ctx.stroke();
      // 头像：黑曜圆盘徽章 + 角色立绘
      const cx = r.x + r.w / 2;
      const cy = y + r.h * 0.44;
      const pr = Math.min(r.w, r.h) * 0.2;
      ctx.save();
      ctx.translate(cx, cy);
      if (heroSpriteReady(c.id)) {
        ctx.fillStyle = sel ? rgba(c.color, 0.2) : 'rgba(10,11,16,0.58)';
        ctx.beginPath();
        ctx.arc(0, 0, pr * 2.02, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = sel ? rgba(c.color, 0.78) : rgba('#ffe0b8', 0.14);
        ctx.lineWidth = sel ? 1.4 : 1;
        ctx.stroke();
        drawHeroSprite(ctx, c.id, 0, pr * 0.25, pr * 4.2, HERO_PORTRAIT_FRAME, 0);
        ctx.restore();
      } else {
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
    // 滚动提示
    if (this.contentH > this.gridH) {
      const trackH = this.gridH;
      const thumbH = Math.max(30, (this.gridH / this.contentH) * trackH);
      const ty = gt + (this.scroll / (this.contentH - this.gridH)) * (trackH - thumbH);
      ctx.fillStyle = rgba(TOKENS.bone, 0.18);
      ctx.fillRect(gx + this.gridW + 6, gt, 2, trackH);
      ctx.fillStyle = rgba(TOKENS.bone, 0.5);
      ctx.fillRect(gx + this.gridW + 6, ty, 2, thumbH);
    }

    // 详情
    if (cur) this.drawDetail(ctx, cur, this.detailRect, fade);
    // 出战主按钮（统一走 drawActionButton，琥珀实底 + 居中 ▶ + 按下态）
    const s = this.startRect;
    if (s) {
      drawActionButton(ctx, s, this.forLevel ? '下一步 · 选异变' : '设为主角 · 回标题', 'primary', fade, { cut: 12, arrow: true, size: 15, spacing: 0.16 });
    }
  }

  private drawDetail(ctx: CanvasRenderingContext2D, c: CharacterSpec, r: Rect, fade: number): void {
    // 锻造黑曜详情卡 + 顶部角色色能量条 + 剪裁右上角角色氛围光（彻底修复原版圆晕溢出卡片边框）
    ctx.save();
    ctx.globalAlpha = fade;
    drawPanel(ctx, r, c.color, fade, 0.94);
    ctx.save();
    roundPath(ctx, r.x, r.y, r.w, r.h, 12);
    ctx.clip();
    ctx.fillStyle = c.color;
    ctx.fillRect(r.x, r.y, r.w, 3);
    const rg = ctx.createRadialGradient(r.x + r.w - 64, r.y + 64, 8, r.x + r.w - 64, r.y + 64, 150);
    rg.addColorStop(0, rgba(c.color, 0.22));
    rg.addColorStop(1, rgba(c.color, 0));
    ctx.fillStyle = rg;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.restore();
    ctx.restore();
    const pad = 16;
    const x = r.x + pad + 2;
    // 右侧留给角色立绘（增加 14px 安全边距防止与台词紧贴）
    const compact = r.h < 260 || (r.w < 300 && r.h < 305);
    const ps = compact ? 0 : r.w > 520 ? 144 : 84;
    const iw = r.w - pad * 2 - 4 - (ps > 0 ? ps + 16 : 0);
    const fullW = r.w - pad * 2 - 4;
    const portraitBottom = ps > 0 ? r.y + pad + ps + 8 : r.y;
    if (ps > 0 && heroSpriteReady(c.id)) {
      const mcx = r.x + r.w - pad - ps / 2;
      const mcy = r.y + pad + ps / 2 + 2;
      const mr = ps * 0.46;
      ctx.save();
      ctx.globalAlpha = fade;
      // 蚀刻黑曜立绘底座（双层细环 + 内暖光环）
      const med = ctx.createRadialGradient(mcx, mcy, mr * 0.15, mcx, mcy, mr * 1.15);
      med.addColorStop(0, rgba(c.color, 0.24));
      med.addColorStop(0.75, rgba('#101219', 0.85));
      med.addColorStop(1, rgba('#101219', 0));
      ctx.fillStyle = med;
      ctx.beginPath();
      ctx.arc(mcx, mcy, mr * 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = rgba(c.color, 0.55);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mcx, mcy, mr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rgba('#ffe5c2', 0.16);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mcx, mcy, mr + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      drawHeroSprite(ctx, c.id, mcx, mcy + 3, ps * 0.96, HERO_PORTRAIT_FRAME, 0);
    }
    let y = r.y + 15;
    // v1.8.0：矮卡收紧行距，补高触区后保留技能行的位置。
    const lh = compact ? 15 : 17;
    // v1.8.0：给出身留完整触区。展开时为故事留出正文空间，矮屏也能看见。
    if (this.storyOpenFor !== c.id) { this.storyOpen = false; this.storyOpenFor = c.id; }
    const end = Math.min(r.y + r.h + 10, this.startRect!.y - 1);
    const storyTop = this.storyOpen ? Math.max(r.y + 54, end - 128) : end - 44;
    let bottom = storyTop - 2;
    const dim: TextStyle = { size: 12, align: 'left', color: TOKENS.boneDim, alpha: fade };
    /** 当前行可用宽度：越过右侧立绘底边后自动放宽至整卡内宽，减少折行与截断 */
    const availWAt = (cy: number): number => (cy > portraitBottom ? fullW : iw);
    /** 画一行；会越过卡片底边时不画并返回 false */
    const line = (text: string, tx: number, style: TextStyle): boolean => {
      if (y + 8 > bottom) return false;
      drawText(ctx, text, tx, y, style);
      return true;
    };
    /** 折行后逐行画，最多 maxLines 行 */
    const wrapped = (text: string, style: TextStyle, maxLines: number): void => {
      const w0 = availWAt(y);
      for (const l of wrapText(ctx, text, w0, style.size ?? 12, style.weight ?? 'normal').slice(0, maxLines)) {
        if (!line(l, x, style)) break;
        y += lh;
      }
    };
    /** 「标签 + 内容」一行：按实际 700 粗体宽度折行，彻底修复台词撞立绘问题；可选技能小图标 */
    const tagRow = (label: string, color: string, text: string, textColor: string, maxLines: number, iconId?: string): void => {
      if (y + 10 > bottom) return;
      const tw = drawTag(ctx, label, x, y, { size: TYPE.note, bg: color, variant: 'outline', h: TAG_H, alpha: fade });
      // 带技能图的一行：标签后先留一个图标位（图片没加载好时留空，文字位置不跳）
      const icon = iconId !== undefined && availWAt(y) >= tw + TAG_H + 14 + measureText(ctx, text, { size: 12, weight: 700 });
      if (icon) {
        ctx.save();
        ctx.globalAlpha = fade;
        drawSkillArt(ctx, iconId, x + tw + 8 + TAG_H / 2, y, TAG_H / 2);
        ctx.restore();
      }
      const tx = x + tw + 8 + (icon ? TAG_H + 6 : 0);
      const maxW = Math.max(60, x + availWAt(y) - tx);
      const lines = wrapText(ctx, text, maxW, 12, 700).slice(0, maxLines);
      lines.forEach((l, i) => {
        if (y + i * lh + 8 <= bottom) drawText(ctx, l, tx, y + i * lh, { ...dim, color: textColor, weight: 700 });
      });
      y += Math.max(TAG_H, lines.length * lh) + (compact ? 0 : 4);
    };
    // 名字 + 称号
    drawText(ctx, c.name, x, y, { size: TYPE.cardTitle, weight: 900, spacing: 0.1, align: 'left', color: TOKENS.bone, alpha: fade });
    const nw = measureText(ctx, c.name, { size: TYPE.cardTitle, weight: 900, spacing: 0.1 });
    // v1.8.0：保留主角名，称号和出身用班组口吻。
    drawText(ctx, c.title, x + nw + 12, y + 1, { size: TYPE.note, weight: 500, spacing: 0.16, align: 'left', color: c.color, alpha: fade });
    y += lh + 7;
    const lv = this.level;
    const home = ACT_INFO[c.homeAct];
    const boss = BOSSES[lv.bosses.at(-1) ?? 0];
    // v1.8.0：短卡优先放下完整技能名和冷却时间，避免被多行的建议或被动挤掉。
    const skill = () => tagRow('技能', c.color, `${c.skill.name} · 冷却 ${c.skill.cooldown}s`, c.color, 1, c.id);
    if (compact) skill();
    // v1.8.0：空属性换成卡片的出手句。极矮屏优先保住技能、开局武器和赠品，建议让位。
    const hasMods = Object.entries(c.mods).some(([key, value]) => value !== (key === 'crit' ? 0 : 1));
    const weapon = weaponDefOf(c.startWeapon);
    const action = weapon.summary.split(/[。；]/, 1)[0]!;
    const compactAction = compact && !hasMods;
    const index = Math.max(0, LEVELS.indexOf(lv));
    const supply = startWeaponBonusLevels(index) + startWeaponMeleeBonus(index, c.startWeapon);
    const starter = () => tagRow('初始武器', TOKENS.bone, weapon.name + (supply > 0 ? ` · ${compactAction ? '' : '本局补给：'}开局 +${supply} 级` : ''), lv.color, 1);
    const behavior = () => {
      const labeled = `开火方式 · ${action}`;
      const phrase = compactAction || measureText(ctx, labeled, { ...dim, size: 11 }) > availWAt(y) ? action : labeled;
      const style = fitTextStyle(ctx, phrase, availWAt(y), dim, 11);
      if (measureText(ctx, phrase, style) <= availWAt(y) && line(phrase, x, style)) y += lh;
    };
    if (compactAction) { starter(); behavior(); }
    // 首屏只放对出战有用的：路线、建议、开局武器、擅长、技能、被动、属性；出身故事收进底部折叠区
    const route = c.homeAct === lv.act
      ? (this.hasGift ? '回老家 · 开局送普通道具' : '回老家')
      : `来自${home?.name ?? '外地'} · 去外地支援`;
    // 赠品说明整句放在一起，窄屏把关名挪到上一行。
    const trip = `${lv.name} · ${route}`;
    const tripStyle = { ...dim, color: lv.color, weight: 700 };
    if (measureText(ctx, trip, tripStyle) > availWAt(y)) {
      if (!compactAction || y + lh + 8 <= bottom) wrapped(lv.name, tripStyle, 1);
      wrapped(route, tripStyle, 1);
    } else wrapped(trip, tripStyle, 1);
    tagRow('本局建议', lv.color, shiftAdvice(c, lv, boss?.name ?? '关主'), TOKENS.bone, 3);
    if (!compactAction) starter();
    // 擅长流派
    const pref = BUILD_PREF_BY_ID.get(c.affinity);
    if (pref) {
      const extra = c.affinity !== 'free' ? ` · 本系武器伤害 +${Math.round((AFFINITY_DAMAGE_MUL - 1) * 100)}%` : '';
      tagRow('擅长', pref.color, `${pref.name}${extra}`, pref.color, 2);
    }
    // 被动
    tagRow('天赋', TOKENS.steel, c.passive, TOKENS.bone, 2);
    // 技能
    if (!compact) skill();
    wrapped(c.skill.desc, dim, 2);
    // v1.8.0：技能和实有属性优先，有余量才补整句。
    if (hasMods && line('属性', x, { size: TYPE.note, weight: 600, spacing: 0.24, align: 'left', color: TOKENS.steel, alpha: fade })) {
      y += lh;
      wrapped(describeMods(c), { ...dim, color: TOKENS.bone }, 2);
    }
    if (!compactAction) behavior();
    // 角色专属信物（在余量充足且未展开故事时展示，让玩家一眼看到主角与专属升级卡的羁绊）
    const keepsake = heroKeepsakeOf(c.id);
    if (keepsake && !compact && !this.storyOpen && y + lh + 12 <= bottom) {
      y += 4;
      const bonus = itemBonuses({ [keepsake.id]: 1 });
      const effSummary = (Object.keys(keepsake.effects) as ItemEffectKey[])
        .map((k) => `${ITEM_EFFECT_NAME[k]} ${effectText(k, bonus[k] ?? 0)}`)
        .slice(0, 2)
        .join('，');
      tagRow('专属信物', TOKENS.signalHot, `${keepsake.name}${effSummary ? ` · ${effSummary}` : ''}`, TOKENS.signalHot, 2);
    }
    y += 4;
    // 出身故事：折叠（首屏不占地方；点一下展开）
    const rowY = Math.min(y, storyTop + 12);
    const tw = drawTag(ctx, this.storyOpen ? '出身 ▴' : '出身 ▾', x, rowY, { size: TYPE.note, bg: home?.color ?? TOKENS.steel, variant: 'outline', h: TAG_H, alpha: fade });
    const brief = this.storyOpen ? '' : c.homeLine;
    // v1.8.0：窄横屏收起时让摘要留在卡内，点开后读完整台词。
    const briefW = Math.max(40, availWAt(rowY) - tw - 8);
    const briefStyle = fitTextStyle(ctx, brief, briefW, { size: 12, weight: 500, spacing: 0.04, align: 'left', color: TOKENS.boneDim, alpha: fade }, 10.5);
    drawText(ctx, ellipsize(ctx, brief, briefW, briefStyle), x + tw + 8, rowY, briefStyle);
    this.storyRect = { x, y: rowY - 12, w: availWAt(rowY), h: 44 };
    y = rowY + TAG_H + 6;
    if (this.storyOpen) {
      bottom = r.y + r.h - 6;
      tagRow(`出身 · ${home?.name ?? ''}`, home?.color ?? TOKENS.steel, c.homeLine, TOKENS.bone, 3);
      wrapped(c.desc, dim, 4);
      this.storyRect.h = end - this.storyRect.y;
    }
  }
}
