import { clamp, easeOutCubic } from '../game/math';
import { CONFIG } from '../game/config';
import { ASSET, drawCover, loadImage } from '../render/assets';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import type { Input } from '../systems/Input';
import {CREDIT_BONUS_PER_MUTATION, creditMultiplier, type MutationId, mutationDefOf } from '../systems/Mutations';
import { drawMutationIcon } from './icons';
import { BUILD_PREFS, BUILD_PREF_BY_ID, type BuildPref } from '../systems/BuildPrefs';
import { backRectFor, contains, dimScreen, drawBackButton, drawEmberButton, drawKey, drawKeyRow, drawRule, drawTag, drawText, fitTextStyle, measureText, TAG_H, TYPE, wrapText, type Rect } from './widgets';

export type MutationAction = 'start' | 'back';

/** 卡片基准尺寸（1280×800 下）；窄屏按可用宽度缩窄，手机竖屏改为竖排全宽卡片 */
const CARD_W = 300;
const CARD_H = 304;
const CARD_GAP = 24;
const BUTTON_W = 300;
const BUTTON_H = 50;
/** 卡片与出发按钮的间距 */
const BUTTON_GAP = 24;
/** 打开后短暂屏蔽输入，避免标题画面的 Enter 连按直接出发 */
const INPUT_DELAY = 0.3;
/** 卡片依次入场的间隔 */
const STAGGER = 0.07;

const TOGGLE_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];

/** 标题行右侧的操作提示（触屏窄屏不显示） */
const KEY_HINTS: readonly (readonly [readonly string[], string])[] = [
  [['1', '2', '3'], '切换'],
  [['←', '→'], '选择'],
  [['Enter'], '确认'],
  [['Esc'], '返回'],
];

/**
 * 开局异变选择屏：标题画面与正式开局之间（v0.7.2 与升级界面同一套视觉）。
 * 展示随机抽出的 3 个异变，可启用 0~3 个；焦点在卡片上时 Enter 切换启用，焦点在「出发」上时 Enter 开局。
 * 卡片 + 出发按钮共 n+1 个焦点位，←→ 循环切换，↓ 直达出发、↑ 回到卡片。
 */
export class MutationScreen {
  private offer: MutationId[] = [];
  private readonly chosen = new Set<MutationId>();
  private rects: Rect[] = [];
  private button: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** 焦点下标：0..n-1 为卡片，n 为出发按钮 */
  private focus = 0;
  /** 从出发按钮按 ↑ 时回到的卡片 */
  private lastCard = 0;
  private time = 0;
  /** 本局合约（进异变屏时已随机，同屏展示） */
  private contract: ContractId | null = null;
  /** 当前是否为竖排（手机）布局，draw 与 layout 共用 */
  private vertical = false;
  /** 触屏设备：不画数字键帽与 Enter 键帽 */
  private touch = false;
  /** v1.0.8 流派偏好标签行（出发按钮上方）：当前选择 + 各标签热区 */
  buildPref: BuildPref = 'free';
  /** v1.1.0 标题旁的本关信息（「第 1 关 · 余烬荒原 · 困难」） */
  runLabel = '出发前 · 可选 0~3 项';
  private prefRects: Rect[] = [];
  /** 流派标签的热区（比视觉矩形高，见 layoutPrefs） */
  private prefHit: Rect[] = [];
  /** 出发按钮文字的实测宽度（drawButton 每帧更新，layout 下一帧用） */
  private buttonLabelW = 0;
  private prefHintY = 0;

  open(offer: MutationId[], contract: ContractId | null = null, defaultPref?: BuildPref): void {
    this.offer = offer;
    this.contract = contract;
    // v1.2.0：默认选中角色的擅长流派（调用方传入；玩家仍可点标签改）
    if (defaultPref) this.buildPref = defaultPref;
    this.chosen.clear();
    // 触屏：初始不预焦点任何项（避免入场时卡片上浮/切换高亮看起来在闪）
    this.focus = this.touch ? -1 : offer.length;
    this.lastCard = 0;
    this.time = 0;
    // 偏好：默认 = 本次出战角色的擅长流派（v1.2.0，见 open 的 defaultPref）；未传时保留上次选择
  }

  /** 已启用的异变（按展示顺序） */
  get selected(): MutationId[] {
    return this.offer.filter((id) => this.chosen.has(id));
  }

  update(dt: number, input: Input, w: number, h: number): MutationAction | null {
    this.time += dt;
    const wasTouch = this.touch;
    this.touch = !input.showKeyHints;
    if (this.touch && !wasTouch && this.focus === this.offer.length && this.time < INPUT_DELAY) this.focus = -1;
    this.layout(w, h);
    if (this.time < INPUT_DELAY) {
      input.consumeClick();
      return null;
    }
    if (input.pressedAny('Escape', 'Backspace')) return 'back';
    const n = this.offer.length;
    const slots = n + 1;

    if (input.mouseMoved) {
      const i = this.rects.findIndex((r) => contains(r, input.mouse));
      if (i >= 0) this.setFocus(i);
      else if (contains(this.button, input.mouse)) this.focus = n;
    }
    if (input.pressedAny('ArrowLeft', 'KeyA')) this.setFocus(this.focus < 0 ? n - 1 : (this.focus - 1 + slots) % slots);
    if (input.pressedAny('ArrowRight', 'KeyD')) this.setFocus(this.focus < 0 ? 0 : (this.focus + 1) % slots);
    if (input.pressedAny('ArrowDown', 'KeyS')) this.focus = n;
    if (input.pressedAny('ArrowUp', 'KeyW') && this.focus === n && n > 0) this.focus = this.lastCard;

    for (let i = 0; i < n; i++) {
      const keys = TOGGLE_KEYS[i];
      if (keys && input.pressedAny(...keys)) {
        this.setFocus(i);
        this.toggle(i);
      }
    }
    if (this.focus >= 0 && input.pressedAny('Enter', 'Space', 'NumpadEnter')) {
      if (this.focus >= n) return 'start';
      this.toggle(this.focus);
    }
    const click = input.consumeClick();
    if (click) {
      const pi = this.prefHit.findIndex((r) => contains(r, click));
      if (pi >= 0) {
        this.buildPref = BUILD_PREFS[pi]?.id ?? 'free';
        return null;
      }
      const i = this.rects.findIndex((r) => contains(r, click));
      if (i >= 0) {
        this.setFocus(i);
        this.toggle(i);
      } else if (contains(this.button, click)) {
        return 'start';
      }
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    this.layout(w, h);
    const fade = clamp(this.time / 0.3, 0, 1);
    // narrow = 紧凑布局（竖屏手机或横屏手机），与 layout 的 this.vertical 一致
    const narrow = this.vertical;

    // 底图：暗色战场概念图 + 压暗 + 暗角（与升级界面一致）
    const img = loadImage(ASSET.levelup);
    if (img) {
      ctx.save();
      ctx.globalAlpha = fade * 0.7;
      drawCover(ctx, img, w, h, 1.04);
      ctx.restore();
    }
    dimScreen(ctx, w, h, fade * 0.66);
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(6,8,10,0)');
    vg.addColorStop(1, `rgba(6,8,10,${0.55 * fade})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);

    // 标题区（与升级界面同构）：角标行 → 大字 → 细线 + 琥珀短条
    const first = this.rects[0];
    const last = this.rects[this.rects.length - 1];
    const left = first?.x ?? w / 2 - 200;
    const right = last ? last.x + last.w : w / 2 + 200;
    const top = first?.y ?? h / 2;
    // 窄屏（竖屏手机 / 横屏手机）：标题区上提，避免卡片顶部被挤出屏幕
    const headerTop = narrow && top < 110;
    const tagY = headerTop ? top - 76 : top - 100;
    const titleY = headerTop ? top - 44 : narrow ? top - 62 : top - 54;
    const ruleY = headerTop ? top - 20 : top - 24;
    // 返回按钮在左上角；角标行排在它右侧，标题放不到它下面时（横屏矮屏）整体右移
    const back = backRectFor(w);
    drawBackButton(ctx, back, fade);
    const tagX = Math.max(left, back.x + back.w + 10);
    const titleX = w < 640 ? left - 2 : Math.max(left - 2, back.x + back.w + 10);
    const tw = drawTag(ctx, '异变协议', tagX, tagY, { size: 11, bg: TOKENS.steel, variant: 'outline', h: TAG_H, alpha: fade });
    // 倍率读数（统一写法「异变 ×数值」）：宽屏在大字右侧，窄屏在角标行右端
    const mul = creditMultiplier(this.selected);
    const mulColor = this.chosen.size > 0 ? TOKENS.signal : TOKENS.boneDim;
    // 窄屏角标行左右两段（左：本局关卡；右：异变倍率）都单行显示，各按剩余宽度自适应字号，中间至少留 16px
    const labelX = tagX + tw + 12;
    const labelStyle = { size: TYPE.body, weight: 600, spacing: narrow ? 0.12 : 0.26, align: 'left', color: TOKENS.boneDim, alpha: fade } as const;
    const runLabel = this.runLabel ?? '出发前 · 可选 0~3 项';
    let labelMaxW = right - labelX;
    if (narrow) {
      const mulText = `异变 ×${mul.toFixed(2)}`;
      labelMaxW -= measureText(ctx, mulText, { size: TYPE.body, weight: 600, mono: true }) + 16;
      drawText(ctx, mulText, right, tagY, { size: TYPE.body, weight: 600, mono: true, align: 'right', color: mulColor, alpha: fade });
    } else {
      drawText(ctx, `异变 ×${mul.toFixed(2)}`, right, top - 54, {
        size: 22,
        weight: 700,
        mono: true,
        align: 'right',
        color: mulColor,
        alpha: fade,
        shadow: true,
      });
    }
    drawText(ctx, runLabel, labelX, tagY, fitTextStyle(ctx, runLabel, labelMaxW, labelStyle, 10));
    drawText(ctx, '选择这班的异变', titleX, titleY, {
      size: TYPE.title,
      weight: 900,
      spacing: 0.16,
      align: 'left',
      color: TOKENS.bone,
      alpha: fade,
      shadow: true,
      glow: 'rgba(0,0,0,0.5)',
      glowBlur: 18,
    });
    drawRule(ctx, left, ruleY, right - left, rgba(TOKENS.bone, 0.22), fade);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(left, ruleY - 1, 80, 3);
    ctx.restore();
    // 触屏设备（含横屏手机）一律不显示键盘提示行
    drawKeyRow(ctx, narrow || this.touch ? [] : KEY_HINTS, right, top - 100, { size: TYPE.note, weight: 600, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: fade });

    this.offer.forEach((id, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, id, r, i);
    });
    this.drawBuildPrefs(ctx, fade);
    this.drawButton(ctx, fade, narrow);
    this.drawContract(ctx, w, fade, narrow);
  }

  /** 出发按钮下方：本局合约（金色角标 + 名称 · 目标 · 奖励）；窄屏按宽度自动换行，奖励单独一行 */
  private drawContract(ctx: CanvasRenderingContext2D, w: number, alpha: number, narrow: boolean): void {
    if (!this.contract) return;
    const def = CONTRACT_DEFS[this.contract];
    const y = this.button.y + this.button.h + (narrow ? 14 : 22);
    const size = narrow ? 11 : 12;
    const tagW = measureText(ctx, '本班合约', { size: 11, weight: 800, spacing: 0.06 }) + 11;
    const style = { size, weight: 500, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha } as const;
    const text = narrow ? `${def.name} · ${def.description}` : `${def.name} · ${def.description} · 达成信用点 +${CONFIG.contract.bonus}`;
    const maxTextW = w - 24 - tagW - 10;
    const lines = narrow ? wrapText(ctx, text, maxTextW, size).slice(0, 2) : [text];
    if (narrow) {
      const total = Math.min(w - 24, tagW + 10 + Math.max(...lines.map((l) => measureText(ctx, l, style))));
      const x0 = w / 2 - total / 2;
      drawTag(ctx, '本班合约', x0, y, { size: 11, bg: PALETTE.gold, variant: 'outline', h: TAG_H, alpha });
      lines.forEach((l, i) => drawText(ctx, l, x0 + tagW + 10, y + i * 16, style));
      drawText(ctx, `达成信用点 +${CONFIG.contract.bonus}`, x0 + tagW + 10, y + lines.length * 16, { ...style, color: PALETTE.gold });
      return;
    }
    const total = tagW + 10 + measureText(ctx, text, style);
    const x0 = w / 2 - total / 2;
    drawTag(ctx, '本班合约', x0, y, { size: 11, bg: PALETTE.gold, variant: 'outline', h: TAG_H, alpha });
    drawText(ctx, text, x0 + tagW + 10, y, style);
  }

  private setFocus(i: number): void {
    this.focus = i;
    if (i < this.offer.length) this.lastCard = i;
  }

  private toggle(i: number): void {
    const id = this.offer[i];
    if (!id) return;
    if (this.chosen.has(id)) this.chosen.delete(id);
    else this.chosen.add(id);
  }

  private drawCard(ctx: CanvasRenderingContext2D, id: MutationId, r: Rect, i: number): void {
    const local = this.time - i * STAGGER;
    if (local <= 0) return;
    const def = mutationDefOf(id);
    const k = easeOutCubic(clamp(local / 0.35, 0, 1));
    const alpha = clamp(local / 0.2, 0, 1);
    const active = i === this.focus && this.time >= INPUT_DELAY && !(this.touch && this.focus < 0);
    const on = this.chosen.has(id);
    const accent = on ? TOKENS.signal : def.color;
    const x = Math.round(r.x);
    // 触屏：焦点卡片不再上浮（手指点选时上浮会显得在跳）
    const y = Math.round(r.y + (1 - k) * 24 - (active && !this.touch ? 6 : 0));
    const cw = Math.round(r.w);
    const ch = Math.round(r.h);
    const narrow = this.vertical;
    const pr = narrow ? 38 : 46;
    const cx = narrow ? x + 22 + pr : x + cw / 2;
    const iy = narrow ? y + ch / 2 : y + 108;
    const tx = narrow ? x + 22 + pr * 2 + 8 : x + 18;
    const tw = narrow ? x + cw - 16 - tx : cw - 36;

    ctx.save();
    ctx.globalAlpha = alpha;
    // ── 卡片底：深色 + 左侧异变色光柱渐隐（余烬协议的"能量条"感）──
    if (active || on) {
      // 替代 shadowBlur=18~26：双层半透明外框模拟柔和外发光
      ctx.strokeStyle = rgba(accent, on ? 0.16 : 0.12);
      ctx.lineWidth = on ? 10 : 8;
      ctx.strokeRect(x - 1, y - 1, cw + 2, ch + 2);
      ctx.strokeStyle = rgba(accent, on ? 0.32 : 0.24);
      ctx.lineWidth = 4;
      ctx.strokeRect(x - 0.5, y - 0.5, cw + 1, ch + 1);
    }
    const grad = ctx.createLinearGradient(0, y, 0, y + ch);
    grad.addColorStop(0, rgba(TOKENS.ink2, 0.98));
    grad.addColorStop(1, rgba(TOKENS.ink, 0.98));
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, cw, ch);
    // 左侧光柱：从异变色渐隐到透明，宽 ~70px
    const beam = ctx.createLinearGradient(x, 0, x + Math.min(90, cw * 0.3), 0);
    beam.addColorStop(0, rgba(accent, on ? 0.32 : active ? 0.22 : 0.13));
    beam.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = beam;
    ctx.fillRect(x, y, Math.min(90, cw * 0.3), ch);
    // 右下角淡淡的余烬纹理点（几颗小火星，静止，不闪）
    ctx.fillStyle = rgba(accent, on ? 0.5 : 0.28);
    const embers: readonly (readonly [number, number, number])[] = [
      [0.78, 0.3, 2],
      [0.86, 0.62, 1.5],
      [0.7, 0.8, 1.2],
      [0.92, 0.42, 1.2],
    ];
    for (const [ex, ey, er] of embers) {
      ctx.beginPath();
      ctx.arc(x + cw * ex, y + ch * ey, er, 0, Math.PI * 2);
      ctx.fill();
    }
    // 边框：已启用 = 琥珀 2px；焦点 = 异变色 1.5px；其它 = 细线
    ctx.strokeStyle = on ? TOKENS.signal : active ? accent : rgba(TOKENS.bone, 0.22);
    ctx.lineWidth = on ? 2 : active ? 1.5 : 1;
    ctx.strokeRect(x + 0.75, y + 0.75, cw - 1.5, ch - 1.5);
    // 顶部能量条：左实右虚（已启用时整条琥珀）
    const barGrad = ctx.createLinearGradient(x, 0, x + cw, 0);
    barGrad.addColorStop(0, on ? TOKENS.signal : accent);
    barGrad.addColorStop(on ? 1 : 0.55, on ? rgba(TOKENS.signal, 0.8) : rgba(accent, 0.1));
    ctx.fillStyle = barGrad;
    ctx.fillRect(x, y, cw, 3);
    // 左侧竖色条（异变身份色，3px，与其它卡片一致）
    ctx.fillStyle = on ? TOKENS.signal : accent;
    ctx.fillRect(x, y + 3, 3, ch - 3);
    // 底部一条细线做"厚度"
    ctx.fillStyle = rgba(TOKENS.bone, on ? 0.12 : 0.06);
    ctx.fillRect(x + 1, y + ch - 1, cw - 2, 1);
    if (active) {
      // 焦点：四角取景框
      const L = 14;
      const o = -7;
      ctx.fillStyle = accent;
      for (const [ccx, ccy, sx, sy] of [
        [x + o, y + o, 1, 1],
        [x + cw - o, y + o, -1, 1],
        [x + o, y + ch - o, 1, -1],
        [x + cw - o, y + ch - o, -1, -1],
      ] as const) {
        ctx.fillRect(sx > 0 ? ccx : ccx - L, sy > 0 ? ccy : ccy - 2, L, 2);
        ctx.fillRect(sx > 0 ? ccx : ccx - 2, sy > 0 ? ccy : ccy - L, 2, L);
      }
    }
    if (on) {
      // 已启用：右上角琥珀勾标
      const bx = x + cw - 26;
      const by = y + 14;
      ctx.fillStyle = TOKENS.signal;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + 12, by);
      ctx.lineTo(bx + 12, by + 12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = TOKENS.ink;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(bx + 3, by + 6);
      ctx.lineTo(bx + 5.5, by + 8.5);
      ctx.lineTo(bx + 9.5, by + 3.5);
      ctx.stroke();
    }
    ctx.restore();

    // 角标：已启用 = 实底琥珀（「已选中」）；其余描边
    drawTag(ctx, on ? '已启用' : '异变', narrow ? tx : x + 16, narrow ? y + 22 : y + 26, { size: 11, bg: on ? TOKENS.signal : TOKENS.steel, variant: on ? 'solid' : 'outline', h: TAG_H, alpha });
    if (!narrow && !this.touch) drawKey(ctx, String(i + 1), x + cw - 16, y + 26, { align: 'right', alpha, size: 11 });

    // 图标圆盘：异变色径向辉光 + 深色圆盘 + 细环
    ctx.save();
    ctx.globalAlpha = alpha;
    const gA = active || on ? 0.75 : 0.4;
    const glowGrad = ctx.createRadialGradient(cx, iy, 4, cx, iy, pr * 2.2);
    glowGrad.addColorStop(0, rgba(def.color, gA));
    glowGrad.addColorStop(0.45, rgba(def.color, gA * 0.35));
    glowGrad.addColorStop(1, rgba(def.color, 0));
    ctx.fillStyle = glowGrad;
    ctx.fillRect(cx - pr * 2.2, iy - pr * 2.2, pr * 4.4, pr * 4.4);
    ctx.fillStyle = rgba(TOKENS.ink, 0.85);
    ctx.beginPath();
    ctx.arc(cx, iy, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(def.color, active || on ? 0.9 : 0.5);
    ctx.lineWidth = active || on ? 2 : 1.2;
    ctx.beginPath();
    ctx.arc(cx, iy, pr, 0, Math.PI * 2);
    ctx.stroke();
    // 外圈：六边形符文环（缓慢旋转，焦点/启用时更亮）；已启用再叠一圈琥珀实环
    ctx.lineWidth = 1;
    const hexR = pr + 7;
    const spin = this.time * 0.35;
    ctx.strokeStyle = on ? rgba(TOKENS.signal, 0.85) : rgba(def.color, active ? 0.75 : 0.4);
    ctx.beginPath();
    for (let v = 0; v < 6; v++) {
      const a0 = spin + (v / 6) * Math.PI * 2;
      const px = cx + Math.cos(a0) * hexR;
      const py = iy + Math.sin(a0) * hexR;
      if (v === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    // 六个顶点的小刻点
    ctx.fillStyle = on ? TOKENS.signal : rgba(def.color, active ? 0.9 : 0.5);
    for (let v = 0; v < 6; v++) {
      const a0 = spin + (v / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a0) * hexR, iy + Math.sin(a0) * hexR, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (on) {
      ctx.strokeStyle = rgba(TOKENS.signal, 0.35);
      ctx.beginPath();
      ctx.arc(cx, iy, pr + 12, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 图标：每个异变一套专属轮廓（icons.ts drawMutationIcon），全部异变同一画法，不再混用生成图
    drawMutationIcon(ctx, id, cx, iy, narrow ? 24 : 28, def.color);
    ctx.restore();

    const titleY = narrow ? y + 50 : y + 192;
    drawText(ctx, def.name, tx, titleY, {
      size: TYPE.cardTitle,
      weight: 800,
      spacing: 0.1,
      align: 'left',
      color: TOKENS.bone,
      alpha,
      shadow: true,
    });
    const ruleY = titleY + 22;
    drawRule(ctx, tx, ruleY, tw, rgba(TOKENS.bone, 0.22), alpha);
    // 窄卡：描述 13 号字、最多 2 行
    const descSize = TYPE.body;
    const lines = wrapText(ctx, def.description, tw, descSize);
    const lh = narrow ? 18 : 20;
    lines.slice(0, narrow ? 2 : 4).forEach((line, li) => {
      drawText(ctx, line, tx, ruleY + 20 + li * lh, { size: descSize, align: 'left', color: TOKENS.boneDim, alpha });
    });
    // 信用点奖励：琥珀描边小胶囊（右上下方，避开勾标）
    const creditText = `信用点 +${Math.round(CREDIT_BONUS_PER_MUTATION * 100)}%`;
    // 窄卡：信用点胶囊放卡片底部右侧（避开标题行；横屏一行三卡时标题会顶到右边）
    const creditX = narrow ? x + cw - 14 : x + 18;
    const creditY = narrow ? y + ch - 16 : y + ch - 20;
    const ctw = measureText(ctx, creditText, { size: TYPE.note, weight: 700, spacing: 0.1, align: narrow ? 'right' : 'left' }) + 14;
    const cl = narrow ? creditX - ctw : creditX;
    ctx.save();
    ctx.globalAlpha = alpha * 0.9;
    ctx.strokeStyle = on ? TOKENS.signal : rgba(TOKENS.bone, 0.3);
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(cl) + 0.5, Math.round(creditY - 9) + 0.5, Math.round(ctw), 18);
    ctx.restore();
    drawText(ctx, creditText, narrow ? creditX - 7 : creditX + 7, creditY, {
      size: TYPE.note,
      weight: 700,
      spacing: 0.1,
      align: narrow ? 'right' : 'left',
      color: on ? TOKENS.signal : TOKENS.boneDim,
      alpha,
    });
  }

  /** v1.0.8 流派偏好标签行：选中项用该流派颜色描边 + 淡底，下方一行说明 */
  private drawBuildPrefs(ctx: CanvasRenderingContext2D, alpha: number): void {
    const narrow = this.vertical;
    this.prefRects.forEach((r, i) => {
      const def = BUILD_PREFS[i];
      if (!def) return;
      const on = def.id === this.buildPref;
      const x = Math.round(r.x);
      const y = Math.round(r.y);
      const w = Math.round(r.w);
      const h = Math.round(r.h);
      ctx.save();
      ctx.globalAlpha = alpha * (on ? 1 : 0.75);
      if (on) {
        ctx.fillStyle = rgba(def.color, 0.18);
        ctx.fillRect(x, y, w, h);
      }
      ctx.strokeStyle = on ? def.color : rgba(TOKENS.bone, 0.28);
      ctx.lineWidth = on ? 1.5 : 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.restore();
      drawText(ctx, def.short, x + w / 2, y + h / 2 + 1, { size: narrow ? 12 : TYPE.body, weight: 700, spacing: 0.12, align: 'center', color: on ? def.color : TOKENS.boneDim, alpha });
    });
    const cur = BUILD_PREF_BY_ID.get(this.buildPref);
    const label = `打法偏好 · ${cur?.name ?? '自由'}`;
    drawText(ctx, label, 12, this.prefHintY - 50, { size: TYPE.note, weight: 600, spacing: 0.2, align: 'left', color: TOKENS.steel, alpha });
    drawText(ctx, cur?.hint ?? '', 12, this.prefHintY, { size: TYPE.note, align: 'left', color: cur && this.buildPref !== 'free' ? cur.color : TOKENS.boneDim, alpha });
  }

  /** 出发按钮：样式对齐 MenuList（焦点时琥珀实底）；窄屏文字居中、不画 Enter 键帽 */
  private drawButton(ctx: CanvasRenderingContext2D, alpha: number, narrow: boolean): void {
    const b = this.button;
    const active = this.focus >= this.offer.length && this.time >= INPUT_DELAY;
    const x = Math.round(b.x);
    const y = Math.round(b.y);
    const n = this.chosen.size;
    // 倍率与右上角读数同源，写法统一为「异变 ×数值」
    const mul = creditMultiplier(this.selected);
    const label = n === 0 ? `无异变出发 · 异变 ×${mul.toFixed(2)}` : `携 ${n} 项出发 · 异变 ×${mul.toFixed(2)}`;
    this.buttonLabelW = measureText(ctx, label, { size: 16, weight: 700, spacing: 0.22 });
    drawEmberButton(ctx, { x, y, w: b.w, h: b.h }, active, alpha, { cut: 12 });
    // 文字前加一个「▶」出发符号（触屏上也保留，作为方向感）
    const sym = active ? TOKENS.ink : TOKENS.signal;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = sym;
    const sx = narrow ? x + b.w / 2 - measureText(ctx, label, { size: 16, weight: 700, spacing: 0.22 }) / 2 - 16 : x + 22;
    const sy = y + b.h / 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 6);
    ctx.lineTo(sx + 8, sy);
    ctx.lineTo(sx, sy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    drawText(ctx, label, narrow ? x + b.w / 2 + 6 : x + 38, y + b.h / 2 + 1, {
      size: 16,
      weight: 700,
      spacing: 0.22,
      align: narrow ? 'center' : 'left',
      color: active ? TOKENS.ink : TOKENS.bone,
      alpha,
    });
    if (!narrow && !this.touch) drawKey(ctx, 'Enter', x + b.w - 12, y + b.h / 2, { align: 'right', alpha, color: active ? TOKENS.ink : TOKENS.bone });
  }

  /**
   * 卡片排列：宽屏横向居中（按可用宽度缩窄）；手机竖屏（w < 640）改为竖排全宽卡片
   * （左图标右文字），高度按剩余空间均分，保证描述不被挤成四五行。
   */
  private layout(w: number, h: number): void {
    const n = Math.max(1, this.offer.length);
    // 竖排（左图标右文字）卡片：竖屏手机按宽度判断，横屏手机按高度判断（一行三张放不下完整卡片）
    this.vertical = w < 640 || h < 520;
    if (w < 640) {
      const gap = 12;
      const side = 12;
      const cw = w - side * 2;
      const bw = Math.min(BUTTON_W, w - 40);
      const headerH = 118;
      // 合约区：按钮下方 14px 起，最多两行 + 奖励行（16px 行距），底部再留 8px，不贴屏幕下沿
      const contractH = 44;
      const PREF_H = 78;
      // 从可视底边固定出发按钮与偏好区（Codex：矮屏不再把按钮推出屏外），剩余高度给卡片
      const buttonY = h - contractH - BUTTON_H - 16;
      const prefY = buttonY - PREF_H - 8;
      const avail = prefY - headerH - gap * (n - 1);
      const ch = Math.max(92, Math.min(150, avail / n));
      const total = ch * n + gap * (n - 1);
      const y0 = Math.max(headerH, prefY - total - 4);
      this.rects = this.offer.map((_, i) => ({ x: side, y: y0 + i * (ch + gap), w: cw, h: ch }));
      this.button = { x: (w - bw) / 2, y: buttonY, w: bw, h: BUTTON_H };
      this.layoutPrefs(w, prefY);
      return;
    }
    if (h < 520) {
      // 横屏手机：一行三张紧凑卡片（高 150），标题区压到 96px，出发按钮与合约行放在卡片下方
      const gap = 12;
      const side = 12;
      const cw = (w - side * 2 - gap * (n - 1)) / n;
      const ch = Math.max(120, Math.min(150, h - 96 - (24 + BUTTON_H + 30) - 8));
      const bw = Math.min(BUTTON_W, w - 40);
      this.rects = this.offer.map((_, i) => ({ x: side + i * (cw + gap), y: 96, w: cw, h: ch }));
      this.button = { x: (w - bw) / 2, y: 96 + ch + 72, w: bw, h: BUTTON_H };
      this.layoutPrefs(w, 96 + ch + 12);
      return;
    }
    const cw = Math.min(CARD_W, (w - 80 - CARD_GAP * (n - 1)) / n);
    const x0 = (w - (cw * n + CARD_GAP * (n - 1))) / 2;
    const y = Math.max(140, (h - CARD_H - BUTTON_GAP - BUTTON_H) / 2 + 30);
    this.rects = this.offer.map((_, i) => ({ x: x0 + i * (cw + CARD_GAP), y, w: cw, h: CARD_H }));
    // 桌面：文字后还要放 Enter 键帽，按钮宽度至少容下「▶ 文字 + 键帽」，避免键帽压字（文字宽度在 drawButton 里量）
    const need = 38 + this.buttonLabelW + 76;
    const bw = Math.min(Math.max(BUTTON_W, need), w - 40);
    this.button = { x: (w - bw) / 2, y: y + CARD_H + BUTTON_GAP + 56, w: bw, h: BUTTON_H };
    this.layoutPrefs(w, y + CARD_H + 10);
  }

  /** 流派标签行：一行 6 个胶囊，窄屏时等分宽度；下面一行提示文字 */
  private layoutPrefs(w: number, y: number): void {
    const side = 12;
      const n = BUILD_PREFS.length;
    const gap = 6;
    const cw = (w - side * 2 - gap * (n - 1)) / n;
    // 标题行(14) → 标签(30) → 说明(14)。标签视觉高 28，热区加高到 40（下面 16px 是说明文字，再高会盖住它）
    this.prefRects = BUILD_PREFS.map((_, i) => ({ x: side + i * (cw + gap), y: y + 24, w: cw, h: 28 }));
    this.prefHit = BUILD_PREFS.map((_, i) => ({ x: side + i * (cw + gap), y: y + 18, w: cw, h: 40 }));
    this.prefHintY = y + 66;
  }
}
