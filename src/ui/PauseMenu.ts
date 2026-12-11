import type { World } from '../game/World';

import { formatTime } from '../game/math';
import { PALETTE, rgba, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import { mutationDefOf } from '../systems/Mutations';
import { PASSIVE_DEFS, PASSIVE_IDS } from '../systems/Passives';
import { weaponDefOf } from '../weapons/registry';
import { drawSpeakerIcon } from './icons';
import {
  MIN_TOUCH,
  MenuList,
  SHORT_H,
  TYPE,
  contains,
  dimScreen,
  drawActionButton,
  drawEmberButton,
  drawPanel,
  drawRule,
  drawText,
  fitTextStyle,
  isPressed,
  measureText,
  quickPickEnabled,
  shortScale,
  toggleQuickPick,
  type Rect,
  type TextStyle,
  wrapText,
} from './widgets';

export type PauseAction = 'resume' | 'quit' | 'mute';

const CARD_W = 430;
const PAD = 24;
const ROW_H = 30;
const MENU_H = 48;
const MENU_GAP = 10;
/** 手机（窄屏）版：更紧的边距与行高，按钮加高到 50 便于点按 */
const N_PAD = 14;
const N_ROW_H = 26;
const N_MENU_H = 50;
/** 弃局原地二次确认倒计时（秒） */
const QUIT_CONFIRM_SEC = 3;

/** 卡片小标签（参考 .m-k） */
const KICKER: TextStyle = { size: TYPE.note, weight: 600, spacing: 0.24, align: 'left', color: TOKENS.steel };

/** 暂停菜单：细线卡片 + 静音开关 + 当前构筑一览 + 继续 / 危险弃局（3 秒二次确认） */
export class PauseMenu {
  private readonly menu = new MenuList<'resume' | 'quit'>([
    { label: '继续游戏', action: 'resume', hint: 'Esc', variant: 'primary' },
    { label: '返回标题', action: 'quit', variant: 'danger' },
  ]);
  private time = 0;
  private quitConfirmTimer = 0;
  /** 静音状态（由 main 同步 audio.muted） */
  muted = false;
  /** 标题行右端 44×44 静音按钮（虚拟坐标系下） */
  private muteRect: Rect = { x: 0, y: 0, w: MIN_TOUCH, h: MIN_TOUCH };
  /** v1.7.8 触屏专用开关，位于构筑滚动区与「继续游戏」之间。 */
  private quickPickRect: Rect | null = null;

  private scroll = 0;
  private maxScroll = 0;
  private buildRect: Rect = { x: 0, y: 0, w: 0, h: 0 };

  /** v1.7.8：打开暂停页的首帧就要布局，不能等下一次 update 才区分触屏。 */
  private isTouch = false;

  open(isTouch = false): void {
    this.isTouch = isTouch;
    this.scroll = 0;
    this.menu.selected = 0;
    this.time = 0;
    this.quitConfirmTimer = 0;
    this.menu.setLabel('quit', '返回标题');
  }

  /** 菜单与静音按钮布局（update 与 draw 共用，保证命中区与绘制一致） */
  private layoutCard(world: World, w: number, h: number): {
    narrow: boolean;
    pad: number;
    rowH: number;
    menuH: number;
    statCols: number;
    statRows: number;
    stats: readonly (typeof PASSIVE_IDS)[number][];
    cw: number;
    ch: number;
    cx: number;
    cy: number;
    ix: number;
    iw: number;
    menuY: number;
  } {
    const narrow = w < 640 || h < 520;
    const pad = narrow ? N_PAD : PAD;
    const rowH = narrow ? N_ROW_H : ROW_H;
    const menuH = narrow ? N_MENU_H : MENU_H;
    const stats = PASSIVE_IDS.filter((id) => world.player.passiveLevels[id] > 0);
    const statCols = narrow ? 1 : 2;
    const statRows = Math.max(1, Math.ceil(stats.length / statCols));
    const cw = Math.min(CARD_W, w - 28);
    const headH = narrow ? (this.perf ? 126 : 110) : 120;
    const preferredH =
      pad + headH + 34 + world.weapons.length * rowH + 10 + 24 + statRows * rowH + 10 + 24 + rowH + 10 + 24 + rowH + (narrow ? 16 : 24) + menuH * 2 + MENU_GAP + pad;
    // v1.7.8 复用菜单行高（缩放后仍 ≥ MIN_TOUCH）；非触屏不占行。
    const quickPickSpace = this.isTouch ? menuH + MENU_GAP : 0;
    const ch = Math.min(h - 20, preferredH + quickPickSpace);
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(10, (h - ch) / 2));
    const ix = cx + pad;
    const iw = cw - pad * 2;
    const menuY = cy + ch - pad - (menuH * 2 + MENU_GAP);
    this.quickPickRect = quickPickSpace ? { x: ix, y: menuY - quickPickSpace, w: iw, h: menuH } : null;
    // 静音按钮放卡片右上角标题行右端（44×44，绝不压大标题与信息行）
    const muteSize = Math.ceil(MIN_TOUCH / this.k);
    this.muteRect = { x: ix + iw - muteSize, y: cy + pad + 4, w: muteSize, h: muteSize };
    this.menu.layout(ix + iw / 2, menuY, iw, menuH, MENU_GAP);
    return { narrow, pad, rowH, menuH, statCols, statRows, stats, cw, ch, cx, cy, ix, iw, menuY };
  }

  /** 横屏矮屏（k<1）时按虚拟坐标布局，触点除以 k 再命中 */
  update(dt: number, input: Input, w: number, h: number, world: World): PauseAction | null {
    this.isTouch = input.isTouch;
    this.menu.showHints = input.showKeyHints;
    this.time += dt;
    if (this.quitConfirmTimer > 0) {
      this.quitConfirmTimer = Math.max(0, this.quitConfirmTimer - dt);
      if (this.quitConfirmTimer === 0) this.menu.setLabel('quit', '返回标题');
    }
    if (input.pressedAny('Escape')) return 'resume';
    this.k = this.scaleFor(w, h);
    this.layoutCard(world, w / this.k, h / this.k);
    if (contains(this.buildRect, { x: input.mouse.x / this.k, y: input.mouse.y / this.k })) {
      this.scroll = Math.max(0, Math.min(this.maxScroll, this.scroll + (input.wheelY - input.dragDY) / this.k));
    }

    // 先检查静音开关点击（不影响菜单其它点击）
    const peekClick = input.consumeClick();
    if (peekClick) {
      const pt = this.k === 1 ? peekClick : { x: peekClick.x / this.k, y: peekClick.y / this.k };
      if (contains(this.muteRect, pt)) return 'mute';
      if (this.quickPickRect && contains(this.quickPickRect, pt)) {
        toggleQuickPick();
        return null;
      }
      const rects = this.menu.getRects();
      const idx = rects.findIndex((r) => contains(r, pt));
      if (idx >= 0) {
        this.menu.selected = idx;
        return this.handleMenuAction(idx === 0 ? 'resume' : 'quit');
      }
      return null;
    }

    const act = this.k === 1 ? this.menu.update(input) : this.menu.updateScaled(input, this.k);
    return act ? this.handleMenuAction(act) : null;
  }

  private handleMenuAction(act: 'resume' | 'quit'): PauseAction | null {
    if (act === 'resume') return 'resume';
    // 弃局原地 3 秒二次确认，防止手机误触直接丢进度
    if (this.quitConfirmTimer > 0) {
      this.quitConfirmTimer = 0;
      this.menu.setLabel('quit', '返回标题');
      return 'quit';
    }
    this.quitConfirmTimer = QUIT_CONFIRM_SEC;
    this.menu.setLabel('quit', '再次点击放弃本局');
    return null;
  }

  /** 列表按内容自然高度排版，只缩放横屏且不缩小实际按钮触区。 */
  private scaleFor(w: number, h: number): number {
    return Math.max(MIN_TOUCH / MENU_H, shortScale(w, h, SHORT_H));
  }

  /** 当前缩放（横屏矮屏 <1） */
  k = 1;

  /** 性能信息（由 main 传入）：当前帧率 / 本局最低帧率 */
  perf: { fps: number; minFps: number; perfLevel?: number } | null = null;
  private stackPerf = false;

  draw(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    dimScreen(ctx, w, h, 0.66);
    const k = this.scaleFor(w, h);
    this.k = k;
    if (k < 1) {
      ctx.save();
      ctx.scale(k, k);
      this.drawCard(ctx, world, w / k, h / k);
      ctx.restore();
      return;
    }
    this.drawCard(ctx, world, w, h);
  }

  private drawCard(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    const L = this.layoutCard(world, w, h);
    const { narrow, pad, rowH, statCols, statRows, stats, cw, ch, cx, cy, ix, iw } = L;
    drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch }, TOKENS.signal, 1, 0.94);

    let y = cy + pad + 8;
    drawText(ctx, '撤入掩体 · 行动暂停', ix, y, KICKER);
    y += narrow ? 30 : 40;
    drawText(ctx, '已暂停', ix - 2, y, { size: TYPE.title, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone });

    // 右上 44×44 静音开关（手机端唯一音频开关入口）
    const mr = this.muteRect;
    const mPressed = isPressed(mr, this.k);
    drawEmberButton(ctx, mr, 'secondary', 1, { pressed: mPressed });
    drawSpeakerIcon(
      ctx,
      mr.x + mr.w / 2,
      mr.y + mr.h / 2 + (mPressed ? 1 : 0),
      9,
      this.muted,
      this.muted ? TOKENS.alarm : TOKENS.bone,
      1,
    );

    y += narrow ? 32 : 42;
    const wave = Math.max(0, world.spawner.wave) + 1;
    const lv = world.level ? `第 ${world.levelIndex + 1} 关 ${world.level.name}${world.difficultyTier ? ` · ${['', '困难', '噩梦'][world.difficultyTier]}` : ''} · ` : '';
    const waveText = `第 ${wave} 波`;
    const runText = `存活 ${formatTime(world.time)} · 击杀 ${world.kills} · LV ${world.player.level}`;
    const infoStyle = { size: TYPE.note, mono: true, spacing: 0.04, align: 'left', color: TOKENS.steel } as const;
    if (narrow) {
      drawText(ctx, lv.replace(/ · $/, ''), ix, y, fitTextStyle(ctx, lv, iw, infoStyle, 10.5));
      y += 16;
      drawText(ctx, `${waveText} · ${runText}`, ix, y, fitTextStyle(ctx, `${waveText} · ${runText}`, iw, infoStyle, 10.5));
    } else {
      const info = `${lv}${waveText} · ${runText}`;
      const perfText = this.perf ? `${this.perf.fps} FPS · 最低 ${this.perf.minFps}${(this.perf.perfLevel ?? 0) > 0 ? ` · 画质${this.perf.perfLevel}` : ''}` : '';
      const perfW = perfText ? measureText(ctx, perfText, { size: TYPE.note, mono: true, spacing: 0.06 }) + 16 : 0;
      this.stackPerf = !!perfText && measureText(ctx, info, { ...infoStyle, size: 10.5 }) + perfW > iw;
      drawText(ctx, info, ix, y, fitTextStyle(ctx, info, this.stackPerf ? iw : iw - perfW, infoStyle, 10.5));
    }
    if (this.perf) {
      const low = this.perf.minFps < 40;
      const plv = this.perf.perfLevel ?? 0;
      if (narrow || this.stackPerf) y += 16;
      const perfText = `${this.perf.fps} FPS · 最低 ${this.perf.minFps}${plv > 0 ? ` · 画质${plv}` : ''}`;
      drawText(ctx, perfText, ix + iw, y, fitTextStyle(ctx, perfText, iw, {
        size: TYPE.note,
        mono: true,
        spacing: 0.06,
        align: 'right',
        color: low ? PALETTE.hp : TOKENS.steel,
      }, 10.5));
    }
    y += 28;

    const buildBottom = this.quickPickRect?.y ?? L.menuY;
    this.buildRect = { x: ix, y, w: iw, h: Math.max(0, buildBottom - 8 - y) };
    const contentH = 4 * 24 + (world.weapons.length + statRows + 2) * rowH + 3 * 10;
    this.maxScroll = Math.max(0, contentH - this.buildRect.h + 1);
    this.scroll = Math.min(this.scroll, this.maxScroll);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, y, iw, this.buildRect.h);
    ctx.clip();
    ctx.translate(0, -this.scroll);
    // 武器
    y = this.section(ctx, '武器', ix, y, iw);
    for (const wpn of world.weapons) {
      const def = weaponDefOf(wpn.id);
      ctx.fillStyle = def.color;
      ctx.fillRect(ix, y + rowH / 2 - 3, 6, 6);
      drawText(ctx, def.name, ix + 16, y + rowH / 2, { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone });
      drawText(ctx, wpn.evolved ? '进化' : `LV ${wpn.level}`, ix + iw, y + rowH / 2, { size: 12, mono: true, align: 'right', color: TOKENS.bone });
      y += rowH;
      drawRule(ctx, ix, y, iw);
    }
    y += 10;

    // 当前被动 + 本班异变：两者都没有时合成一行，不让暂停页一半是「暂无 / 无」
    if (stats.length === 0 && world.mutations.length === 0) {
      y = this.section(ctx, '本局构筑', ix, y, iw);
      const tip = '还没有被动和异变。升级时优先拿道具或武器，出发前可在异变页加成。';
      const tipLines = wrapText(ctx, tip, iw, narrow ? 12 : 13);
      tipLines.slice(0, 3).forEach((tipLine, i) => drawText(ctx, tipLine, ix, y + rowH / 2 + i * 18, { size: narrow ? 12 : 13, align: 'left', color: TOKENS.boneDim }));
      y += rowH + (Math.min(3, tipLines.length) - 1) * 18;
      drawRule(ctx, ix, y, iw);
      y += 10;
    } else {
    // 当前被动
    y = this.section(ctx, `当前被动 ${stats.length}/${world.player.mods.passiveSlots}`, ix, y, iw);
    if (stats.length === 0) {
      drawText(ctx, '暂无', ix, y + rowH / 2, { size: 12, align: 'left', color: TOKENS.boneDim });
    }
    const colW = narrow ? iw : (iw - 20) / 2;
    stats.forEach((id, i) => {
      const def = PASSIVE_DEFS[id];
      const sx = ix + (i % statCols) * (colW + 20);
      const sy = y + Math.floor(i / statCols) * rowH + rowH / 2;
      ctx.fillStyle = def.color;
      ctx.fillRect(sx, sy - 3, 6, 6);
      drawText(ctx, def.name, sx + 16, sy, { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone });
      drawText(ctx, `LV ${world.player.passiveLevels[id]}`, sx + colW, sy, { size: 12, mono: true, align: 'right', color: TOKENS.bone });
    });
    y += statRows * rowH;
    drawRule(ctx, ix, y, iw);
    y += 10;

    // 本班异变
    y = this.section(ctx, '本班异变', ix, y, iw);
    if (world.mutations.length === 0) {
      drawText(ctx, '无', ix, y + rowH / 2, { size: 12, align: 'left', color: TOKENS.boneDim });
    }
    let mx = ix;
    for (const id of world.mutations) {
      const def = mutationDefOf(id);
      ctx.fillStyle = def.color;
      ctx.fillRect(mx, y + rowH / 2 - 3, 6, 6);
      const style: TextStyle = { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone };
      drawText(ctx, def.name, mx + 14, y + rowH / 2, style);
      mx += 14 + measureText(ctx, def.name, style) + 18;
    }
    y += rowH;
    drawRule(ctx, ix, y, iw);
    y += 10;
    }

    // 本班合约：修复 rowH/2 对齐，并按右侧状态宽度限宽防撞
    y = this.section(ctx, '本班合约', ix, y, iw);
    const contract = world.contract;
    const cdef = contract.def;
    const cyRow = y + rowH / 2;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(ix, cyRow - 3, 6, 6);
    const nameStyle: TextStyle = { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone };
    drawText(ctx, cdef.name, ix + 16, cyRow, nameStyle);
    const status = contract.done ? '已达成' : contract.failed ? '已失败' : cdef.progress(world) || '进行中';
    const statusStyle = {
      size: 12,
      mono: true,
      align: 'right' as const,
      color: contract.done ? TOKENS.signal : contract.failed ? TOKENS.steel : TOKENS.bone,
    };
    drawText(ctx, status, ix + iw, cyRow, statusStyle);
    const statusW = measureText(ctx, status, statusStyle);
    const descX = ix + 16 + measureText(ctx, cdef.name, nameStyle) + 10;
    const descMaxW = ix + iw - statusW - 10 - descX;
    if (descMaxW > 36) {
      drawText(ctx, cdef.description, descX, cyRow, fitTextStyle(ctx, cdef.description, descMaxW, {
        size: TYPE.note,
        align: 'left',
        color: TOKENS.boneDim,
      }, 10.5));
    }
    y += rowH;
    drawRule(ctx, ix, y, iw);

    ctx.restore();
    // 按钮（已在 layoutCard 中同步位置）
    if (this.quickPickRect) {
      drawActionButton(ctx, this.quickPickRect, `快速选卡：${quickPickEnabled() ? '开' : '关'}`, 'secondary', 1, { scale: this.k });
    }
    this.menu.draw(ctx, this.time, 1, this.k);
  }

  /** 分节标题：字距小标签 + 细线，返回下一行起点 */
  private section(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, w: number): number {
    drawText(ctx, label, x, y + 12, { ...KICKER, color: rgba(TOKENS.bone, 0.65) });
    drawRule(ctx, x, y + 24, w);
    return y + 24;
  }
}
