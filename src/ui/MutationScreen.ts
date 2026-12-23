import { contractGoal, fieldText } from './reviewCopy';
import { clamp } from '../game/math';
import { CONFIG } from '../game/config';
import { ASSET } from '../render/assets';
import { rgba, TOKENS } from '../render/color';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import type { Input } from '../systems/Input';
import { mutationCreditBonus, mutationTradeoff } from '../systems/MutationCatalog';
import { creditMultiplier, type MutationId, mutationDefOf } from '../systems/Mutations';
import { drawMutationDebuffMark, drawMutationIcon } from './icons';
import { drawMutationArt } from './iconArt';
import { BUILD_PREFS, BUILD_PREF_BY_ID, type BuildPref } from '../systems/BuildPrefs';
import {
  backRectFor,
  contains,
  CONFIRM_KEYS,
  revealOffset,
  drawActionButton,
  drawKey,
  drawKeyRow,
  drawPageHeader,
  drawRule,
  fitTextStyle,
  drawScreenBackdrop,
  drawSegmentedTabs,
  drawTag,
  drawText,
  measureText,
  MIN_TOUCH,
  PAGE_SIDE,
  TAG_H,
  TYPE,
  wrapText,
  type Rect,
  roundPath,
  drawPanel,
} from './widgets';

export type MutationAction = 'start' | 'back';

/** 卡片基准尺寸（1280×800 下）；窄屏按可用宽度缩窄，手机竖屏改为竖排全宽卡片 */
const CARD_W = 300;
const CARD_H = 304;
const CARD_GAP = 24;
const BUTTON_W = 300;
const BUTTON_H = 50;
/** 打开后短暂屏蔽输入，避免标题画面的 Enter 连按直接出发 */
const INPUT_DELAY = 0.3;
/** 卡片依次入场的间隔 */
const STAGGER = 0.07;

const TOGGLE_KEYS: readonly (readonly string[])[] = [
  ['Digit1', 'Numpad1'],
  ['Digit2', 'Numpad2'],
  ['Digit3', 'Numpad3'],
];
const CARD_KEYS = ['ArrowUp', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyD'];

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
  private backRect: Rect = backRectFor(0);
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
  runLabel = '出发前准备';
  difficultyLabel = '';
  // 选项的绘制与命中共用一组矩形。
  private prefHit: Rect[] = [];
  // v1.8.0：偏好默认只读，展开才放出标签触区。卡片在独立窗口里滚动。
  private expanded = false;
  private compactContract = false;
  private prefToggle: Rect | null = null;
  private cardView: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private scroll = 0;
  private maxScroll = 0;

  open(offer: MutationId[], contract: ContractId | null = null, defaultPref?: BuildPref): void {
    this.offer = offer;
    this.contract = contract;
    // v1.2.0：默认选中角色的擅长流派（调用方传入；玩家仍可点标签改）
    if (defaultPref) this.buildPref = defaultPref;
    this.chosen.clear();
    this.expanded = false;
    this.scroll = 0;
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

    const oldScroll = this.scroll;
    const oldFocus = this.focus;
    if (this.maxScroll > 0) {
      const wheel = input.wheelY && contains(this.cardView, input.mouse) ? input.wheelY : 0;
      const drag = input.dragStart && contains(this.cardView, input.dragStart) ? input.dragDY : 0;
      if (wheel || drag) {
        this.scroll = clamp(this.scroll + wheel - drag, 0, this.maxScroll);
        this.layout(w, h);
      }
    }
    const scrolled = oldScroll !== this.scroll;
    if (scrolled) input.cancelTap();
    if (input.mouseMoved && !scrolled) {
      const i = contains(this.cardView, input.mouse) ? this.rects.findIndex((r) => contains(r, input.mouse)) : -1;
      if (i >= 0) this.setFocus(i);
      else if (contains(this.button, input.mouse)) this.focus = n;
    }
    if (input.pressedAny('ArrowLeft', 'KeyA')) this.setFocus(this.focus < 0 ? n - 1 : (this.focus - 1 + slots) % slots);
    if (input.pressedAny('ArrowRight', 'KeyD')) this.setFocus(this.focus < 0 ? 0 : (this.focus + 1) % slots);
    if (input.pressedAny('ArrowDown', 'KeyS')) this.focus = n;
    if (input.pressedAny('ArrowUp', 'KeyW') && this.focus === n && n > 0) this.focus = this.lastCard;

    // v1.8.0：数字键、方向键和三种确认键共用可见性判定，露出卡片的当帧不切换。
    const digit = TOGGLE_KEYS.findIndex(keys => input.pressedAny(...keys));
    if (digit >= n) return null;
    if (digit >= 0) this.setFocus(digit);
    const confirm = input.pressedAny(...CONFIRM_KEYS);
    if (digit >= 0 || confirm || input.pressedAny(...CARD_KEYS)) {
      input.cancelPendingTouch();
      const focused = this.rects[this.focus];
      const dy = focused ? revealOffset(focused, this.cardView) : 0;
      if (dy) {
        this.scroll += dy;
        this.layout(w, h);
        return null;
      }
      if (scrolled || (digit < 0 && (!confirm || oldFocus !== this.focus))) return null;
      if (this.focus === n) return 'start';
      if (focused) this.toggle(this.focus);
      return null;
    }
    const click = input.consumeClick();
    if (click) {
      if (contains(this.backRect, click)) return 'back';
      if (this.prefToggle && contains(this.prefToggle, click)) {
        this.expanded = !this.expanded;
        this.layout(w, h);
        return null;
      }
      const pi = this.prefHit.findIndex((r) => contains(r, click));
      if (pi >= 0) {
        this.buildPref = BUILD_PREFS[pi]?.id ?? 'free';
        this.expanded = false;
        this.layout(w, h);
        return null;
      }
      const i = contains(this.cardView, click) ? this.rects.findIndex((r) => contains(r, click)) : -1;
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
    const narrow = this.vertical;

    // 底图：统一极暗底图 + 暗角
    drawScreenBackdrop(ctx, w, h, fade, ASSET.levelup);

    // v1.8.0：关名和难度占眉标行，选择规则不再被关名覆盖。
    const { x: left, w: width } = this.cardView;
    const right = left + width;
    const short = h < 420;
    drawPageHeader(ctx, w, {
      title: '选择异变',
      eyebrow: this.runLabel,
      topRight: { text: w < 375 ? this.difficultyLabel.split(' / ')[0]! : this.difficultyLabel, color: TOKENS.boneDim },
      titleRight: { text: '异变可选 0～3 项 · 再点取消', color: TOKENS.signal, size: w < 360 ? 12 : 14 },
      backRect: this.backRect,
      titleY: short ? 62 : 74,
      left, right, alpha: fade,
    });

    // 触屏设备（含横屏手机）一律不显示键盘提示行
    if (!narrow && !this.touch && width >= 900) {
      drawKeyRow(ctx, KEY_HINTS, right - 160, this.backRect.y + this.backRect.h / 2, {
        size: TYPE.note,
        weight: 600,
        spacing: 0.16,
        align: 'right',
        color: TOKENS.steel,
        alpha: fade,
      });
    }

    const view = this.cardView;
    ctx.save();
    ctx.beginPath();
    ctx.rect(view.x - 5, view.y, view.w + 10, view.h);
    ctx.clip();
    if (!this.offer.length) {
      drawPanel(ctx, view, null, fade, 0.8);
      drawText(ctx, '本局没有异变，直接出发即可', w / 2, view.y + view.h / 2, { size: 15, weight: 700, color: TOKENS.bone, alpha: fade });
    }
    this.offer.forEach((id, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, id, r, i);
    });
    if (this.maxScroll > 0) {
      const size = view.h * view.h / (view.h + this.maxScroll);
      ctx.fillStyle = TOKENS.signal;
      ctx.fillRect(right + 3, view.y + (view.h - size) * this.scroll / this.maxScroll, 2, size);
    }
    ctx.restore();
    this.drawBuildPrefs(ctx, fade);
    this.drawButton(ctx, fade, narrow);
    this.drawContract(ctx, w, fade, w < 640);
  }

  /** 出发按钮下方：本局合约（琥珀角标 + 名称 · 目标 · 奖励）；窄屏按宽度自动换行，奖励单独一行 */
  private drawContract(ctx: CanvasRenderingContext2D, w: number, alpha: number, narrow: boolean): void {
    if (!this.contract) return;
    const def = CONTRACT_DEFS[this.contract];
    if (narrow && this.compactContract) {
      const text = `${def.name} · ${contractGoal(def)}`;
      const y = this.button.y + this.button.h + 10;
      drawText(ctx, text, w / 2, y, fitTextStyle(ctx, text, w - 20, { size: 12, color: TOKENS.bone, alpha }, 10.5));
      drawText(ctx, `本局合约 · 达成信用点 +${CONFIG.contract.bonus}`, w / 2, y + 15, { size: 12, color: TOKENS.signal, alpha });
      return;
    }
    const y = this.button.y + this.button.h + (narrow ? 14 : 17);
    const size = narrow ? TYPE.note : 12;
    const tagW = measureText(ctx, '本局合约', { size: TYPE.note, weight: 800, spacing: 0.06 }) + 12;
    const style = { size, weight: 500, spacing: 0, align: 'left', color: TOKENS.bone, alpha } as const;
    const text = narrow ? `${def.name} · ${contractGoal(def)}` : `${def.name} · ${contractGoal(def)} · 达成信用点 +${CONFIG.contract.bonus}`;
    const maxTextW = w - PAGE_SIDE * 2 - tagW - 10;
    const lines = narrow ? wrapText(ctx, text, maxTextW - 12, size, 500).slice(0, 2) : [text];
    if (narrow) {
      const total = Math.min(w - PAGE_SIDE * 2, tagW + 10 + Math.max(...lines.map((l) => measureText(ctx, l, style))));
      const x0 = w / 2 - total / 2;
      drawTag(ctx, '本局合约', x0, y, { size: TYPE.note, bg: TOKENS.signal, variant: 'outline', h: TAG_H, alpha });
      lines.forEach((l, i) => drawText(ctx, l, x0 + tagW + 10, y + i * 15, style));
      drawText(ctx, `达成信用点 +${CONFIG.contract.bonus}`, x0 + tagW + 10, y + lines.length * 15, { ...style, color: TOKENS.signal });
      return;
    }
    const total = tagW + 10 + measureText(ctx, text, style);
    const x0 = w / 2 - total / 2;
    drawTag(ctx, '本局合约', x0, y, { size: TYPE.note, bg: TOKENS.signal, variant: 'outline', h: TAG_H, alpha });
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

    const alpha = clamp(local / 0.2, 0, 1);
    const active = i === this.focus && this.time >= INPUT_DELAY && !(this.touch && this.focus < 0);
    const on = this.chosen.has(id);
    const accent = on ? TOKENS.signal : def.color;
    const x = Math.round(r.x);
    // v1.8.0：只淡入，不偏移卡片，确保边缘触区和显示的位置一致。
    const y = Math.round(r.y);
    const cw = Math.round(r.w);
    const ch = Math.round(r.h);
    const narrow = this.vertical;
    const small = narrow && (cw < 285 || ch < 128);
    const pr = narrow ? (small ? (cw < 235 ? 0 : 22) : 36) : 46;
    const cx = narrow ? x + 16 + pr : x + cw / 2;
    const iy = narrow ? y + ch / 2 : y + 108;
    const tx = narrow ? x + (pr ? 32 + pr * 2 : 10) : x + 18;
    const tw = x + cw - (narrow ? 10 : 18) - tx;

    ctx.save();
    ctx.globalAlpha = alpha;
    // ── 卡片底：深色 + 左侧异变色光柱渐隐（克制发光，契合值班台终端）──
    const grad = ctx.createLinearGradient(0, y, 0, y + ch);
    grad.addColorStop(0, rgba(TOKENS.ink2, 0.98));
    grad.addColorStop(1, rgba(TOKENS.ink, 0.98));
    ctx.fillStyle = grad;
    roundPath(ctx, x, y, cw, ch, 12);
    ctx.fill();
    // 左侧光柱：从异变色渐隐到透明，宽 ~70px
    const beam = ctx.createLinearGradient(x, 0, x + Math.min(90, cw * 0.3), 0);
    beam.addColorStop(0, rgba(accent, on ? 0.32 : active ? 0.22 : 0.13));
    beam.addColorStop(1, rgba(accent, 0));
    ctx.save();
    roundPath(ctx, x, y, cw, ch, 12);
    ctx.clip();
    ctx.fillStyle = beam;
    ctx.fillRect(x, y, Math.min(90, cw * 0.3), ch);
    ctx.restore();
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
    ctx.strokeStyle = on ? TOKENS.signal : active ? accent : rgba('#ffffff', 0.1);
    ctx.lineWidth = on ? 2 : active ? 1.5 : 1;
    roundPath(ctx, x, y, cw, ch, 12, 0.5);
    ctx.stroke();
    // 顶部能量条：左实右虚（已启用时整条琥珀）
    const barGrad = ctx.createLinearGradient(x, 0, x + cw, 0);
    barGrad.addColorStop(0, on ? TOKENS.signal : accent);
    barGrad.addColorStop(on ? 1 : 0.55, on ? rgba(TOKENS.signal, 0.8) : rgba(accent, 0.1));
    ctx.save();
    roundPath(ctx, x, y, cw, ch, 12);
    ctx.clip();
    ctx.fillStyle = barGrad;
    ctx.fillRect(x, y, cw, 3);
    ctx.restore();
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
    // v1.8.0：空框和勾占同一位置，键帽向左让出这一格。
    const bx = x + cw - 32;
    const by = y + 11;
    ctx.strokeStyle = on ? TOKENS.signal : TOKENS.steel;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, by, 18, 18);
    if (on) {
      ctx.fillStyle = TOKENS.signal;
      ctx.fillRect(bx, by, 18, 18);
      ctx.strokeStyle = TOKENS.ink;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(bx + 3, by + 9);
      ctx.lineTo(bx + 7, by + 13);
      ctx.lineTo(bx + 15, by + 5);
      ctx.stroke();
    }
    ctx.restore();
    if (!small) drawTag(ctx, on ? '已启用' : '异变', narrow ? tx : x + 16, y + 22, { size: 11, bg: on ? TOKENS.signal : TOKENS.steel, variant: on ? 'solid' : 'outline', h: TAG_H, alpha });
    else if (on && cw >= 285) drawText(ctx, '已启用', bx - 8, y + 20, { size: 11, align: 'right', color: TOKENS.signal, alpha });
    if (!narrow && !this.touch) drawKey(ctx, String(i + 1), bx - 12, y + 22, { align: 'right', alpha, size: 11 });

    if (pr) {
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
      // 外圈：静止仪表刻度环（12 刻度点 + 细环，契合值班台终端）；已启用再叠一圈琥珀实环
      ctx.lineWidth = 1;
      const ringR = pr + 6;
      ctx.strokeStyle = on ? rgba(TOKENS.signal, 0.72) : rgba(def.color, active ? 0.6 : 0.3);
      ctx.beginPath();
      ctx.arc(cx, iy, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = on ? TOKENS.signal : rgba(def.color, active ? 0.85 : 0.45);
      for (let v = 0; v < 12; v++) {
        const a0 = (v / 12) * Math.PI * 2;
        const tickR = v % 3 === 0 ? 1.8 : 1.0;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a0) * ringR, iy + Math.sin(a0) * ringR, tickR, 0, Math.PI * 2);
        ctx.fill();
      }
      if (on) {
        ctx.strokeStyle = rgba(TOKENS.signal, 0.32);
        ctx.beginPath();
        ctx.arc(cx, iy, pr + 11, 0, Math.PI * 2);
        ctx.stroke();
      }
      // 图标：v1.6.5（子涵：异变卡片的图标也换成生图）每种异变一张生成的圆盘徽章图，铺满圆盘；
      // 未选中的卡片图标压暗，图片没加载好时回退到线框轮廓。「削弱玩家」类照旧压一道警报红斜杠
      const lit = active || on;
      if (drawMutationArt(ctx, id, cx, iy, pr, alpha * (lit ? 1 : 0.6))) {
        ctx.globalAlpha = alpha;
        drawMutationDebuffMark(ctx, id, cx, iy, pr * 0.62);
      } else {
        ctx.globalAlpha = alpha;
        drawMutationIcon(ctx, id, cx, iy, narrow ? 24 : 28, def.color);
      }
      ctx.restore();
    }
    const titleY = narrow ? y + (small ? 19 : 49) : y + 192;
    drawText(ctx, fieldText(def.name), tx, titleY, {
      size: small ? 16 : TYPE.cardTitle,
      weight: 800,
      spacing: 0.1,
      align: 'left',
      color: TOKENS.bone,
      alpha,
      shadow: true,
    });
    const ruleY = titleY + (small ? 12 : narrow ? 14 : 19);
    drawRule(ctx, tx, ruleY, tw, rgba(TOKENS.bone, 0.22), alpha);
    // 先写代价、再写换来什么：让异变成为知情的风险选择（宽度不够时退回一句原文）
    const descSize = narrow ? TYPE.note : TYPE.body;
    const lh = small ? 14 : narrow ? 15 : 18;
    const trade = mutationTradeoff(id);
    const bonus = mutationCreditBonus(id);
    // v1.8.0：黑潮镜头拉近，边缘变暗，实际能看见的范围变小。
    const costText = id === 'darkNight' ? '看得更近，四周变暗' : trade.cost.length ? trade.cost.join('、') : '没有额外代价';
    const gainText = [...trade.gain, `信用点 +${Math.round(bonus * 100)}%`].join('、');
    const maxLines = 4;
    const rows = [
      { head: '代价', body: costText, headColor: '#ff9583', bodyColor: TOKENS.bone },
      { head: '换来', body: gainText, headColor: TOKENS.signal, bodyColor: TOKENS.boneDim },
    ];
    let li = 0;
    for (const row of rows) {
      if (li >= maxLines) break;
      const headW = measureText(ctx, row.head, { size: descSize, weight: 800, spacing: 0.04 });
      const bodyLines = wrapText(ctx, row.body, Math.max(40, tw - headW - 18), descSize, 500);
      // v1.8.0：共用四行，给收益至少留一行，让「末日」的三项代价在横屏也能读全。
      const room = maxLines - li - (li === 0 ? 1 : 0);
      bodyLines.slice(0, room).forEach((line, bi) => {
        const ly = ruleY + (small ? 11 : 14) + (li++) * lh;
        const clipped = bi === room - 1 && bodyLines.length > room;
        if (clipped) line = line.slice(0, Math.max(1, line.length - 1)) + '…';
        if (bi === 0) drawText(ctx, row.head, tx, ly, { size: descSize, weight: 800, spacing: 0.04, align: 'left', color: row.headColor, alpha });
        drawText(ctx, line, tx + headW + 6, ly, { size: descSize, weight: 500, align: 'left', color: row.bodyColor, alpha });
      });
    }
  }

  private drawBuildPrefs(ctx: CanvasRenderingContext2D, alpha: number): void {
    const cur = BUILD_PREF_BY_ID.get(this.buildPref);
    const x = this.cardView.x;
    const toggle = this.prefToggle;
    if (toggle) {
      const style = { size: 12, align: 'left', color: TOKENS.boneDim, alpha } as const;
      drawText(ctx, `流派偏好 · ${cur?.name ?? '自由'}`, x, toggle.y + 12,
        { ...style, size: 14, weight: 700, color: TOKENS.bone });
      const hint = this.expanded ? (cur?.hint ?? '') : '影响升级时更常见的卡';
      const width = toggle.x - x - 8;
      const styleFit = fitTextStyle(ctx, hint, width, style, 11);
      drawText(ctx, measureText(ctx, hint, styleFit) > width ? '影响升级时更常见的卡' : hint, x, toggle.y + 33, styleFit);
      drawActionButton(ctx, toggle, this.expanded ? '收起' : '更改', 'secondary', alpha, { size: 14, spacing: 0 });
    }
    if (!this.expanded) return;
    drawSegmentedTabs(ctx, this.prefHit, BUILD_PREFS.map(def => ({
      label: def.short, active: def.id === this.buildPref, accent: def.color,
    })), alpha, { textSize: 12, hitRects: this.prefHit });
  }

  /** 出发按钮：本屏唯一主按钮，恒为琥珀实底 primary（修复手机端永暗问题），▶ 与文字整体居中 */
  private drawButton(ctx: CanvasRenderingContext2D, alpha: number, narrow: boolean): void {
    const b = this.button;
    const focused = !this.touch && this.focus >= this.offer.length && this.time >= INPUT_DELAY;
    const n = this.chosen.size;
    const mul = creditMultiplier(this.selected);
    const label = n === 0 ? `无异变出发 · 异变 ×${mul.toFixed(2)}` : `携 ${n} 项出发 · 异变 ×${mul.toFixed(2)}`;
    drawActionButton(ctx, b, label, 'primary', alpha, {
      cut: 12,
      hovered: focused,
      arrow: true,
      size: 15,
      spacing: 0.16,
      hint: 'Enter',
      showHint: !narrow && !this.touch,
    });
  }

  // v1.8.0：先放返回、选择规则、出发、合约和偏好。卡片空间不足时只滚动列表，
  // 收紧图标和装饰，勾选框、代价、收益与点击都留在同一裁剪窗口内。
  private layout(w: number, h: number): void {
    const n = Math.max(1, this.offer.length);
    const stacked = w < 640;
    const short = h < 420;
    this.backRect = backRectFor(w);
    const width = Math.min(w - PAGE_SIDE * 2, CARD_W * 3 + CARD_GAP * 2);
    const x = (w - width) / 2;
    const bw = stacked ? width : BUTTON_W + 60;
    this.compactContract = stacked && short;
    const buttonY = h - BUTTON_H - (stacked && !short ? 56 : 34);
    this.button = { x: (w - bw) / 2, y: buttonY, w: bw, h: BUTTON_H };
    // 极矮屏展开时直接用选项替换偏好行，点当前值即可收起，始终能看全一张卡。
    const replace = this.expanded && h < 368;
    const prefY = buttonY - 8 - MIN_TOUCH - (this.expanded && !replace ? MIN_TOUCH + 4 : 0);
    this.prefToggle = replace ? null : { x: x + width - 72, y: prefY, w: 72, h: MIN_TOUCH };
    const tabW = (width - 4 * (BUILD_PREFS.length - 1)) / BUILD_PREFS.length;
    this.prefHit = this.expanded ? BUILD_PREFS.map((_, i) => ({
      x: x + i * (tabW + 4), y: buttonY - 8 - MIN_TOUCH, w: tabW, h: MIN_TOUCH,
    })) : [];

    const top = short ? 82 : 102;
    const height = prefY - top - 8;
    this.cardView = { x, y: top, w: width, h: height };
    const gap = stacked ? 8 : w < 800 ? 12 : CARD_GAP;
    const cw = stacked ? width : (width - gap * (n - 1)) / n;
    this.vertical = stacked || height < CARD_H || cw < 260;
    const rows = stacked ? n : 1;
    const ch = this.vertical ? clamp(Math.floor((height - gap * (rows - 1)) / rows), 94, 150) : CARD_H;
    const total = rows * ch + gap * (rows - 1);
    this.maxScroll = Math.max(0, total - height);
    this.scroll = clamp(this.scroll, 0, this.maxScroll);
    const y = top + Math.max(0, Math.floor((height - total) / 2)) - this.scroll;
    this.rects = this.offer.map((_, i) => ({
      x: stacked ? x : x + i * (cw + gap), y: stacked ? y + i * (ch + gap) : y, w: cw, h: ch,
    }));
  }
}
