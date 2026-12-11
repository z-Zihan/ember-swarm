import { clamp, easeOutCubic } from '../game/math';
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
  drawActionButton,
  drawKey,
  drawKeyRow,
  drawPageHeader,
  drawRule,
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
  runLabel = '出发前 · 可选 0~3 项';
  difficultyLabel = '';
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
      if (contains(this.backRect, click)) return 'back';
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
    const narrow = this.vertical;
    const portrait = w < 640;

    // 底图：统一极暗底图 + 暗角
    drawScreenBackdrop(ctx, w, h, fade, ASSET.levelup);

    // 统一子页顶栏：返回键左上 76×44（与 update 判定矩形同源）、角标/眉标居中 y=30、大标题 y=74
    const first = this.rects[0];
    const last = this.rects[this.rects.length - 1];
    const left = portrait ? PAGE_SIDE : (first?.x ?? PAGE_SIDE);
    const right = portrait ? w - PAGE_SIDE : (last ? last.x + last.w : w - PAGE_SIDE);
    const mul = creditMultiplier(this.selected);
    const mulColor = this.chosen.size > 0 ? TOKENS.signal : TOKENS.boneDim;
    const mulText = `异变 ×${mul.toFixed(2)}`;
    const runLabel = this.runLabel ?? '出发前 · 可选 0~3 项';
    const shortLandscape = !portrait && h < 520;

    drawPageHeader(ctx, w, {
      title: '选择这班的异变',
      tag: portrait ? undefined : { text: '异变协议', color: TOKENS.steel },
      eyebrow: portrait ? runLabel : `${runLabel} · ${this.difficultyLabel}`,
      topRight: portrait ? { text: this.difficultyLabel, color: TOKENS.boneDim } : shortLandscape ? { text: mulText, color: mulColor, mono: true } : undefined,
      titleRight: portrait || !shortLandscape ? { text: mulText, color: mulColor, mono: true, size: portrait ? TYPE.body : 22 } : undefined,
      backRect: this.backRect,
      titleY: shortLandscape ? 66 : 74,
      left,
      right,
      rule: true,
      alpha: fade,
    });

    // 触屏设备（含横屏手机）一律不显示键盘提示行
    if (!narrow && !this.touch) {
      drawKeyRow(ctx, KEY_HINTS, right, this.backRect.y + this.backRect.h / 2, {
        size: TYPE.note,
        weight: 600,
        spacing: 0.16,
        align: 'right',
        color: TOKENS.steel,
        alpha: fade,
      });
    }

    if (this.offer.length === 0 && this.button) {
      // 兜底：没有任何候选时说明原因，而不是留一片空白让人以为没加载完
      const top = (shortLandscape ? 98 : 108);
      const bottom = this.button.y - 96;
      const box = { x: left, y: Math.max(top, (top + bottom) / 2 - 56), w: right - left, h: Math.min(112, bottom - top) };
      if (box.h > 60) {
        drawPanel(ctx, box, null, fade, 0.8);
        drawText(ctx, '这一班没有可选的异变', box.x + box.w / 2, box.y + box.h / 2 - 12, { size: TYPE.cardTitle, weight: 700, align: 'center', color: TOKENS.bone, alpha: fade });
        drawText(ctx, '直接出发即可，信用点倍率 ×1.00', box.x + box.w / 2, box.y + box.h / 2 + 16, { size: TYPE.body, weight: 500, align: 'center', color: TOKENS.steel, alpha: fade });
      }
    }
    this.offer.forEach((id, i) => {
      const r = this.rects[i];
      if (r) this.drawCard(ctx, id, r, i);
    });
    this.drawBuildPrefs(ctx, fade);
    this.drawButton(ctx, fade, narrow);
    this.drawContract(ctx, w, fade, narrow);
  }

  /** 出发按钮下方：本局合约（琥珀角标 + 名称 · 目标 · 奖励）；窄屏按宽度自动换行，奖励单独一行 */
  private drawContract(ctx: CanvasRenderingContext2D, w: number, alpha: number, narrow: boolean): void {
    if (!this.contract) return;
    const def = CONTRACT_DEFS[this.contract];
    const y = this.button.y + this.button.h + (narrow ? 14 : 20);
    const size = narrow ? TYPE.note : 12;
    const tagW = measureText(ctx, '本班合约', { size: TYPE.note, weight: 800, spacing: 0.06 }) + 12;
    const style = { size, weight: 500, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha } as const;
    const text = narrow ? `${def.name} · ${def.description}` : `${def.name} · ${def.description} · 达成信用点 +${CONFIG.contract.bonus}`;
    const maxTextW = w - PAGE_SIDE * 2 - tagW - 10;
    const lines = narrow ? wrapText(ctx, text, maxTextW, size).slice(0, 2) : [text];
    if (narrow) {
      const total = Math.min(w - PAGE_SIDE * 2, tagW + 10 + Math.max(...lines.map((l) => measureText(ctx, l, style))));
      const x0 = w / 2 - total / 2;
      drawTag(ctx, '本班合约', x0, y, { size: TYPE.note, bg: TOKENS.signal, variant: 'outline', h: TAG_H, alpha });
      lines.forEach((l, i) => drawText(ctx, l, x0 + tagW + 10, y + i * 15, style));
      drawText(ctx, `达成信用点 +${CONFIG.contract.bonus}`, x0 + tagW + 10, y + lines.length * 15, { ...style, color: TOKENS.signal });
      return;
    }
    const total = tagW + 10 + measureText(ctx, text, style);
    const x0 = w / 2 - total / 2;
    drawTag(ctx, '本班合约', x0, y, { size: TYPE.note, bg: TOKENS.signal, variant: 'outline', h: TAG_H, alpha });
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
    // 先写代价、再写换来什么：让异变成为知情的风险选择（宽度不够时退回一句原文）
    const descSize = narrow ? TYPE.note : TYPE.body;
    const lh = narrow ? 18 : 20;
    const trade = mutationTradeoff(id);
    const bonus = mutationCreditBonus(id);
    const costText = trade.cost.length ? trade.cost.join('、') : '没有额外代价';
    const gainText = [...trade.gain, `信用点 +${Math.round(bonus * 100)}%`].join('、');
    const maxLines = narrow ? 2 : 4;
    const rows = [
      { head: '代价', body: costText, headColor: '#ff9583', bodyColor: TOKENS.bone },
      { head: '换来', body: gainText, headColor: TOKENS.signal, bodyColor: TOKENS.boneDim },
    ];
    let li = 0;
    for (const row of rows) {
      if (li >= maxLines) break;
      const headW = measureText(ctx, row.head, { size: descSize, weight: 800, spacing: 0.04 });
      const bodyLines = wrapText(ctx, row.body, Math.max(40, tw - headW - 6), descSize);
      // 两项各保底一行：代价折成两行时不能把「换来」整项挤掉
      const room = Math.max(1, Math.min(maxLines - (narrow ? 1 : 2), maxLines - li));
      bodyLines.slice(0, room).forEach((line, bi) => {
        const ly = ruleY + 20 + (li++) * lh;
        const clipped = bi === room - 1 && bodyLines.length > room;
        if (clipped) line = line.slice(0, Math.max(1, line.length - 1)) + '…';
        if (bi === 0) drawText(ctx, row.head, tx, ly, { size: descSize, weight: 800, spacing: 0.04, align: 'left', color: row.headColor, alpha });
        drawText(ctx, line, tx + headW + 6, ly, { size: descSize, weight: 500, align: 'left', color: row.bodyColor, alpha });
      });
    }
  }

  /** 流派偏好分段行：统一走 drawSegmentedTabs（触区 44px），下方一行说明 */
  private drawBuildPrefs(ctx: CanvasRenderingContext2D, alpha: number): void {
    const narrow = this.vertical;
    const items = BUILD_PREFS.map((def) => ({
      label: def.short,
      active: def.id === this.buildPref,
      accent: def.color,
    }));
    drawSegmentedTabs(ctx, this.prefRects, items, alpha, {
      textSize: narrow ? 12 : TYPE.body,
      hitRects: this.prefHit,
    });
    const cur = BUILD_PREF_BY_ID.get(this.buildPref);
    const label = `打法偏好 · ${cur?.name ?? '自由'}`;
    const lx = this.prefRects[0]?.x ?? PAGE_SIDE;
    drawText(ctx, label, lx, this.prefLabelY, { size: TYPE.note, weight: 600, spacing: 0.18, align: 'left', color: TOKENS.steel, alpha });
    drawText(ctx, cur?.hint ?? '', lx, this.prefHintY, { size: TYPE.note, align: 'left', color: cur && this.buildPref !== 'free' ? cur.color : TOKENS.boneDim, alpha });
  }

  /** 出发按钮：本屏唯一主按钮，恒为琥珀实底 primary（修复手机端永暗问题），▶ 与文字整体居中 */
  private drawButton(ctx: CanvasRenderingContext2D, alpha: number, narrow: boolean): void {
    const b = this.button;
    const focused = !this.touch && this.focus >= this.offer.length && this.time >= INPUT_DELAY;
    const n = this.chosen.size;
    const mul = creditMultiplier(this.selected);
    const label = n === 0 ? `无异变出发 · 异变 ×${mul.toFixed(2)}` : `携 ${n} 项出发 · 异变 ×${mul.toFixed(2)}`;
    this.buttonLabelW = measureText(ctx, label, { size: 15, weight: 800, spacing: 0.16 });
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

  private prefLabelY = 0;

  /**
   * 卡片排列：宽屏横向居中；手机竖屏（w < 640）竖排全宽卡片（左右对称 14px，与出发按钮同宽）。
   * 列表区高度由剩余空间反算，确保 360×700 / 390×844 / 1280×720 全部不溢出、不重叠。
   */
  private layout(w: number, h: number): void {
    const n = Math.max(1, this.offer.length);
    this.backRect = backRectFor(w);
    this.vertical = w < 640 || h < 520;
    if (w < 640) {
      const gap = 10;
      const side = PAGE_SIDE;
      const cw = w - side * 2;
      const headerH = 108;
      const contractH = 44;
      const prefH = 86;
      const buttonY = h - contractH - BUTTON_H - 12;
      const prefY = buttonY - prefH - 10;
      const avail = prefY - headerH - gap * (n - 1);
      const ch = Math.max(88, Math.min(150, Math.floor(avail / n)));
      const total = ch * n + gap * (n - 1);
      const y0 = Math.max(headerH, prefY - total - 8);
      this.rects = this.offer.map((_, i) => ({ x: side, y: y0 + i * (ch + gap), w: cw, h: ch }));
      this.button = { x: side, y: buttonY, w: cw, h: BUTTON_H };
      this.layoutPrefs(side, cw, prefY);
      return;
    }
    if (h < 520) {
      const gap = 12;
      const side = PAGE_SIDE;
      const headerH = 98;
      const prefH = 80;
      const contractH = 26;
      const buttonY = h - contractH - BUTTON_H - 8;
      const prefY = buttonY - prefH - 6;
      const ch = Math.max(108, Math.min(148, prefY - headerH - 8));
      const cw = (w - side * 2 - gap * (n - 1)) / n;
      const bw = Math.min(BUTTON_W + 40, w - side * 2);
      this.rects = this.offer.map((_, i) => ({ x: side + i * (cw + gap), y: headerH, w: cw, h: ch }));
      this.button = { x: (w - bw) / 2, y: buttonY, w: bw, h: BUTTON_H };
      this.layoutPrefs(side, w - side * 2, prefY);
      return;
    }
    const headerH = 112;
    const prefH = 86;
    const contractH = 38;
    const cw = Math.min(CARD_W, (w - 80 - CARD_GAP * (n - 1)) / n);
    const totalW = cw * n + CARD_GAP * (n - 1);
    const x0 = (w - totalW) / 2;
    const maxCardH = h - headerH - prefH - BUTTON_GAP - BUTTON_H - contractH - 16;
    const ch = Math.min(CARD_H, Math.max(210, maxCardH));
    const blockH = ch + 14 + prefH + 12 + BUTTON_H + contractH;
    const y = Math.max(headerH, Math.round(headerH + (h - headerH - blockH) / 2));
    this.rects = this.offer.map((_, i) => ({ x: x0 + i * (cw + CARD_GAP), y, w: cw, h: ch }));
    const prefY = y + ch + 14;
    this.layoutPrefs(x0, totalW, prefY);
    const need = 48 + this.buttonLabelW + 76;
    const bw = Math.min(Math.max(BUTTON_W, need), totalW);
    this.button = { x: (w - bw) / 2, y: prefY + prefH + 12, w: bw, h: BUTTON_H };
  }

  /** 流派标签行：一行 6 个分段，触区与视觉高度均为 MIN_TOUCH(44) 不重叠下方说明 */
  private layoutPrefs(x0: number, width: number, y: number): void {
    const n = BUILD_PREFS.length;
    const gap = 4;
    const cw = (width - gap * (n - 1)) / n;
    this.prefLabelY = y + 8;
    const tabY = y + 20;
    this.prefRects = BUILD_PREFS.map((_, i) => ({ x: x0 + i * (cw + gap), y: tabY, w: cw, h: MIN_TOUCH }));
    this.prefHit = this.prefRects;
    this.prefHintY = tabY + MIN_TOUCH + 12;
  }
}
