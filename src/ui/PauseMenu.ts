import type { World } from '../game/World';

import { formatTime } from '../game/math';
import { PALETTE, rgba, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import {mutationDefOf } from '../systems/Mutations';
import { PASSIVE_DEFS, PASSIVE_IDS } from '../systems/Passives';
import { weaponDefOf } from '../weapons/registry';
import { dimScreen, drawPanel, drawRule, drawText, fitTextStyle, measureText, MenuList, SHORT_H, shortScale, TYPE, type TextStyle } from './widgets';

export type PauseAction = 'resume' | 'quit';

const CARD_W = 430;
const PAD = 26;
const ROW_H = 30;
const MENU_H = 46;
const MENU_GAP = 10;
/** 手机（窄屏）版：更紧的边距与行高，按钮加高到 52 便于点按 */
const N_PAD = 14;
const N_ROW_H = 24;
const N_MENU_H = 52;

/** 卡片小标签（参考 .m-k） */
const KICKER: TextStyle = { size: TYPE.note, weight: 600, spacing: 0.28, align: 'left', color: TOKENS.steel };

/** 暂停菜单：细线卡片 + 当前构筑一览 + 继续 / 返回标题 */
export class PauseMenu {
  private readonly menu = new MenuList<PauseAction>([
    { label: '继续游戏', action: 'resume', hint: 'Esc' },
    { label: '返回标题', action: 'quit' },
  ]);
  private time = 0;

  open(): void {
    this.menu.selected = 0;
    this.time = 0;
  }

  /** 菜单位置在 draw 中随卡片高度布局，这里沿用上一帧的结果。
   * 横屏矮屏（k<1）时菜单按虚拟坐标布局，触点除以 k 再命中 */
  update(dt: number, input: Input, w: number, h: number, world: World): PauseAction | null {
    this.menu.showHints = input.showKeyHints;
    this.time += dt;
    if (input.pressedAny('Escape')) return 'resume';
    this.k = this.scaleFor(world, w, h);
    return this.k === 1 ? this.menu.update(input) : this.menu.updateScaled(input, this.k);
  }

  /** 横屏矮屏的整卡缩放系数（放得下为 1）；update 与 draw 共用，保证命中区与绘制一致 */
  private scaleFor(world: World, w: number, h: number): number {
    if (h >= SHORT_H) return 1;
    // 以「虚拟高度」下的紧凑参数算卡高：竖屏手机宽 <640 也是紧凑，横屏手机在虚拟坐标里按 600 高算
    return shortScale(w, h, this.computeCardH(world, w, 600));
  }

  /** 当前缩放（横屏矮屏 <1） */
  k = 1;

  /** 整卡高度（窄屏用紧凑参数）；与 drawCard 共用 */
  private computeCardH(world: World, w: number, h: number): number {
    const narrow = w < 640 || h < 520;
    const pad = narrow ? N_PAD : PAD;
    const rowH = narrow ? N_ROW_H : ROW_H;
    const menuH = narrow ? N_MENU_H : MENU_H;
    const stats = PASSIVE_IDS.filter((id) => world.player.passiveLevels[id] > 0);
    const statCols = narrow ? 1 : 2;
    const statRows = Math.max(1, Math.ceil(stats.length / statCols));
    // 窄屏：标题区多两行（本局信息拆两行 + 帧率一行；关卡行太长，与帧率同排会叠字）。帧率只在 ?debug 时显示，平时少 15px
    const headH = narrow ? (this.perf ? 123 : 108) : 120;
    return pad + headH + 34 + world.weapons.length * rowH + 10 + 24 + statRows * rowH + 10 + 24 + rowH + 10 + 24 + rowH + 24 + menuH * 2 + MENU_GAP + pad;
  }

  /** 性能信息（由 main 传入）：当前帧率 / 本局最低帧率，显示在暂停菜单里方便手机上排查卡顿 */
  perf: { fps: number; minFps: number; perfLevel?: number } | null = null;
  /** 宽屏卡片里信息行与帧率同排放不下：帧率改画在下一行 */
  private stackPerf = false;

  draw(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    dimScreen(ctx, w, h, 0.62);
    const k = this.scaleFor(world, w, h);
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

    const narrow = w < 640 || h < 520;
    const pad = narrow ? N_PAD : PAD;
    const rowH = narrow ? N_ROW_H : ROW_H;
    const menuH = narrow ? N_MENU_H : MENU_H;
    const stats = PASSIVE_IDS.filter((id) => world.player.passiveLevels[id] > 0);
    // 手机：被动一列（两列在 390 宽下名字会挤）
    const statCols = narrow ? 1 : 2;
    const statRows = Math.max(1, Math.ceil(stats.length / statCols));
    const cw = Math.min(CARD_W, w - 32);
    // 武器 / 被动 / 本局异变 / 本局合约四节 + 菜单（标题区高度与 computeCardH 同算）
    const headH = narrow ? (this.perf ? 123 : 108) : 120;
    const ch =
      pad + headH + 34 + world.weapons.length * rowH + 10 + 24 + statRows * rowH + 10 + 24 + rowH + 10 + 24 + rowH + 24 + menuH * 2 + MENU_GAP + pad;
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(10, (h - ch) / 2));
    drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch });

    const ix = cx + pad;
    const iw = cw - pad * 2;
    let y = cy + pad + 8;
    drawText(ctx, '撤入掩体 · 行动暂停', ix, y, KICKER);
    y += narrow ? 30 : 42;
    drawText(ctx, '已暂停', ix - 2, y, { size: TYPE.title, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone });
    y += narrow ? 32 : 42;
    const wave = Math.max(0, world.spawner.wave) + 1;
    const lv = world.level ? `第 ${world.levelIndex + 1} 关 ${world.level.name}${world.difficultyTier ? ` · ${['', '困难', '噩梦'][world.difficultyTier]}` : ''} · ` : '';
    // 本局信息单行显示（不换行）。窄屏卡片里一行放不下（约 410px），拆成两行：
    // 上行 = 关卡 + 难度 + 波次，下行 = 存活 / 击杀 / 等级；两行都按卡片内宽自适应字号，不出右沿
    const waveText = `第 ${wave} 波`;
    const runText = `存活 ${formatTime(world.time)} · 击杀 ${world.kills} · LV ${world.player.level}`;
    const infoStyle = { size: TYPE.note, mono: true, spacing: 0.04, align: 'left', color: TOKENS.steel } as const;
    if (narrow) {
      // lv 以「 · 」结尾（宽屏用来接波次）；窄屏波次另起一行，去掉行尾的分隔符
      drawText(ctx, lv.replace(/ · $/, ''), ix, y, fitTextStyle(ctx, lv, iw, infoStyle, 9));
      y += 15;
      drawText(ctx, `${waveText} · ${runText}`, ix, y, fitTextStyle(ctx, `${waveText} · ${runText}`, iw, infoStyle, 9));
    } else {
      const info = `${lv}${waveText} · ${runText}`;
      // 宽屏：帧率同排靠右，信息行只用到「卡片内宽 − 帧率宽度 − 16px」
      const perfText = this.perf ? `${this.perf.fps} FPS · 最低 ${this.perf.minFps}${(this.perf.perfLevel ?? 0) > 0 ? ` · 画质${this.perf.perfLevel}` : ''}` : '';
      const perfW = perfText ? measureText(ctx, perfText, { size: 10, mono: true, spacing: 0.06 }) + 16 : 0;
      // 信息行缩到下限字号后仍放不下帧率（横屏手机卡片很窄）：帧率改到下一行右对齐，不叠字
      this.stackPerf = !!perfText && measureText(ctx, info, { ...infoStyle, size: 9 }) + perfW > iw;
      drawText(ctx, info, ix, y, fitTextStyle(ctx, info, this.stackPerf ? iw : iw - perfW, infoStyle, 9));
    }
    // 帧率：仅 ?debug 时显示（触屏没有 F3，调试时这里是唯一的性能出口）：宽屏在信息行右端；窄屏（或放不下时）单独占下一行（右对齐）
    if (this.perf) {
      const low = this.perf.minFps < 40;
      const plv = this.perf.perfLevel ?? 0;
      if (narrow || this.stackPerf) y += 15;
      const perfText = `${this.perf.fps} FPS · 最低 ${this.perf.minFps}${plv > 0 ? ` · 画质${plv}` : ''}`;
      drawText(ctx, perfText, ix + iw, y, fitTextStyle(ctx, perfText, iw, {
        size: 10,
        mono: true,
        spacing: 0.06,
        align: 'right',
        color: low ? PALETTE.hp : TOKENS.steel,
      }));
    }
    y += 28;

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

    // 当前被动：两列
    // 栏位上限随基地「扩容背包」变化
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

    // 本局异变：彩色方点 + 名称，一行排开
    y = this.section(ctx, '本局异变', ix, y, iw);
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

    // 本局合约：名称 + 目标（左），进度 / 达成状态（右）
    y = this.section(ctx, '本局合约', ix, y, iw);
    const contract = world.contract;
    const cdef = contract.def;
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(ix, y + rowH / 2 - 3, 6, 6);
    const nameStyle: TextStyle = { size: narrow ? 13 : 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone };
    drawText(ctx, cdef.name, ix + 16, y + ROW_H / 2, nameStyle);
    drawText(ctx, cdef.description, ix + 16 + measureText(ctx, cdef.name, nameStyle) + 12, y + rowH / 2, {
      size: 10,
      align: 'left',
      color: TOKENS.boneDim,
    });
    const status = contract.done ? '已达成' : contract.failed ? '已失败' : cdef.progress(world) || '进行中';
    drawText(ctx, status, ix + iw, y + rowH / 2, {
      size: 12,
      mono: true,
      align: 'right',
      color: contract.done ? PALETTE.gold : contract.failed ? TOKENS.steel : TOKENS.bone,
    });
    y += rowH;
    drawRule(ctx, ix, y, iw);
    y += narrow ? 16 : 24;

    this.menu.layout(ix + iw / 2, y, iw, menuH, MENU_GAP);
    this.menu.draw(ctx, this.time);
  }

  /** 分节标题：字距小标签 + 细线，返回下一行起点 */
  private section(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, w: number): number {
    drawText(ctx, label, x, y + 12, { ...KICKER, color: rgba(TOKENS.bone, 0.6) });
    drawRule(ctx, x, y + 24, w);
    return y + 24;
  }
}
