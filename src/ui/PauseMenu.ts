import type { World } from '../game/World';
import { formatTime } from '../game/math';
import { PALETTE, rgba, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import { MUTATION_DEFS } from '../systems/Mutations';
import { PASSIVE_DEFS, PASSIVE_IDS } from '../systems/Passives';
import { WEAPON_DEFS } from '../weapons/registry';
import { dimScreen, drawPanel, drawRule, drawText, measureText, MenuList, type TextStyle } from './widgets';

export type PauseAction = 'resume' | 'quit';

const CARD_W = 430;
const PAD = 26;
const ROW_H = 30;
const MENU_H = 46;
const MENU_GAP = 10;

/** 卡片小标签（参考 .m-k） */
const KICKER: TextStyle = { size: 12, weight: 600, spacing: 0.28, align: 'left', color: TOKENS.steel };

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

  /** 菜单位置在 draw 中随卡片高度布局，这里沿用上一帧的结果 */
  update(dt: number, input: Input, _w: number, _h: number): PauseAction | null {
    this.menu.showHints = input.showKeyHints;
    this.time += dt;
    if (input.pressedAny('Escape')) return 'resume';
    return this.menu.update(input);
  }

  draw(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    dimScreen(ctx, w, h, 0.62);

    const stats = PASSIVE_IDS.filter((id) => world.player.passiveLevels[id] > 0);
    const statRows = Math.max(1, Math.ceil(stats.length / 2));
    const cw = Math.min(CARD_W, w - 32);
    // 武器 / 被动 / 本局异变 / 本局合约四节 + 菜单
    const ch =
      PAD + 120 + 34 + world.weapons.length * ROW_H + 24 + statRows * ROW_H + 10 + 24 + ROW_H + 10 + 24 + ROW_H + 24 + MENU_H * 2 + MENU_GAP + PAD;
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(16, (h - ch) / 2));
    drawPanel(ctx, { x: cx, y: cy, w: cw, h: ch });

    const ix = cx + PAD;
    const iw = cw - PAD * 2;
    let y = cy + PAD + 8;
    drawText(ctx, '撤入掩体 · 行动暂停', ix, y, KICKER);
    y += 42;
    drawText(ctx, '已暂停', ix - 2, y, { size: 48, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone });
    y += 42;
    const wave = Math.max(0, world.spawner.wave) + 1;
    drawText(ctx, `第 ${wave} 波 · 存活 ${formatTime(world.time)} · 击杀 ${world.kills} · LV ${world.player.level}`, ix, y, {
      size: 11,
      mono: true,
      spacing: 0.04,
      align: 'left',
      color: TOKENS.steel,
    });
    y += 28;

    // 武器
    y = this.section(ctx, '武器', ix, y, iw);
    for (const wpn of world.weapons) {
      const def = WEAPON_DEFS[wpn.id];
      ctx.fillStyle = def.color;
      ctx.fillRect(ix, y + ROW_H / 2 - 3, 6, 6);
      drawText(ctx, def.name, ix + 16, y + ROW_H / 2, { size: 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone });
      drawText(ctx, wpn.evolved ? '进化' : `LV ${wpn.level}`, ix + iw, y + ROW_H / 2, { size: 13, mono: true, align: 'right', color: TOKENS.bone });
      y += ROW_H;
      drawRule(ctx, ix, y, iw);
    }
    y += 10;

    // 当前被动：两列
    // 栏位上限随基地「扩容背包」变化
    y = this.section(ctx, `当前被动 ${stats.length}/${world.player.mods.passiveSlots}`, ix, y, iw);
    if (stats.length === 0) {
      drawText(ctx, '暂无', ix, y + ROW_H / 2, { size: 13, align: 'left', color: TOKENS.boneDim });
    }
    const colW = (iw - 20) / 2;
    stats.forEach((id, i) => {
      const def = PASSIVE_DEFS[id];
      const sx = ix + (i % 2) * (colW + 20);
      const sy = y + Math.floor(i / 2) * ROW_H + ROW_H / 2;
      ctx.fillStyle = def.color;
      ctx.fillRect(sx, sy - 3, 6, 6);
      drawText(ctx, def.name, sx + 16, sy, { size: 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone });
      drawText(ctx, `LV ${world.player.passiveLevels[id]}`, sx + colW, sy, { size: 13, mono: true, align: 'right', color: TOKENS.bone });
    });
    y += statRows * ROW_H;
    drawRule(ctx, ix, y, iw);
    y += 10;

    // 本局异变：彩色方点 + 名称，一行排开
    y = this.section(ctx, '本局异变', ix, y, iw);
    if (world.mutations.length === 0) {
      drawText(ctx, '无', ix, y + ROW_H / 2, { size: 13, align: 'left', color: TOKENS.boneDim });
    }
    let mx = ix;
    for (const id of world.mutations) {
      const def = MUTATION_DEFS[id];
      ctx.fillStyle = def.color;
      ctx.fillRect(mx, y + ROW_H / 2 - 3, 6, 6);
      const style: TextStyle = { size: 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone };
      drawText(ctx, def.name, mx + 14, y + ROW_H / 2, style);
      mx += 14 + measureText(ctx, def.name, style) + 18;
    }
    y += ROW_H;
    drawRule(ctx, ix, y, iw);
    y += 10;

    // 本局合约：名称 + 目标（左），进度 / 达成状态（右）
    y = this.section(ctx, '本局合约', ix, y, iw);
    const contract = world.contract;
    const cdef = contract.def;
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(ix, y + ROW_H / 2 - 3, 6, 6);
    const nameStyle: TextStyle = { size: 14, weight: 500, spacing: 0.08, align: 'left', color: TOKENS.bone };
    drawText(ctx, cdef.name, ix + 16, y + ROW_H / 2, nameStyle);
    drawText(ctx, cdef.description, ix + 16 + measureText(ctx, cdef.name, nameStyle) + 12, y + ROW_H / 2, {
      size: 11,
      align: 'left',
      color: TOKENS.boneDim,
    });
    const status = contract.done ? '已达成' : contract.failed ? '已失败' : cdef.progress(world) || '进行中';
    drawText(ctx, status, ix + iw, y + ROW_H / 2, {
      size: 13,
      mono: true,
      align: 'right',
      color: contract.done ? PALETTE.gold : contract.failed ? TOKENS.steel : TOKENS.bone,
    });
    y += ROW_H;
    drawRule(ctx, ix, y, iw);
    y += 24;

    this.menu.layout(ix + iw / 2, y, iw, MENU_H, MENU_GAP);
    this.menu.draw(ctx, this.time);
  }

  /** 分节标题：字距小标签 + 细线，返回下一行起点 */
  private section(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, w: number): number {
    drawText(ctx, label, x, y + 12, { ...KICKER, size: 11, color: rgba(TOKENS.bone, 0.6) });
    drawRule(ctx, x, y + 24, w);
    return y + 24;
  }
}
