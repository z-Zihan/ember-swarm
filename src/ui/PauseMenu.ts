import type { World } from '../game/World';
import { STAT_IDS } from '../entities/Player';
import { PALETTE } from '../render/color';
import type { Input } from '../systems/Input';
import { STAT_DEFS } from '../systems/Upgrades';
import { WEAPON_DEFS } from '../weapons/registry';
import { dimScreen, drawPanel, drawText, MenuList } from './widgets';

export type PauseAction = 'resume' | 'quit';

/** 暂停菜单：继续 / 返回标题，并展示当前构筑 */
export class PauseMenu {
  private readonly menu = new MenuList<PauseAction>([
    { label: '继续游戏', action: 'resume', hint: 'ESC' },
    { label: '返回标题', action: 'quit' },
  ]);
  private time = 0;

  open(): void {
    this.menu.selected = 0;
    this.time = 0;
  }

  update(dt: number, input: Input, w: number, h: number): PauseAction | null {
    this.time += dt;
    if (input.pressedAny('Escape')) return 'resume';
    this.menu.layout(w / 2, h / 2 + 70, 220, 46, 12);
    return this.menu.update(input);
  }

  draw(ctx: CanvasRenderingContext2D, world: World, w: number, h: number): void {
    dimScreen(ctx, w, h, 0.65);
    drawText(ctx, '已暂停', w / 2, h / 2 - 150, {
      size: 40,
      weight: 'bold',
      color: PALETTE.emberHot,
      glow: PALETTE.ember,
      glowBlur: 20,
    });

    // 当前构筑一览
    const pw = Math.min(460, w - 40);
    const px = (w - pw) / 2;
    const py = h / 2 - 110;
    drawPanel(ctx, { x: px, y: py, w: pw, h: 160 });
    drawText(ctx, '武器', px + 20, py + 22, { size: 13, align: 'left', color: PALETTE.textDim });
    world.weapons.forEach((wpn, i) => {
      const def = WEAPON_DEFS[wpn.id];
      drawText(ctx, `${def.name} Lv${wpn.level}`, px + 20, py + 48 + i * 24, { size: 14, align: 'left', color: def.color });
    });
    drawText(ctx, '属性', px + pw / 2 + 10, py + 22, { size: 13, align: 'left', color: PALETTE.textDim });
    let row = 0;
    for (const id of STAT_IDS) {
      const lv = world.player.statLevels[id];
      if (lv === 0) continue;
      const def = STAT_DEFS[id];
      const col = row % 2;
      const y = py + 48 + Math.floor(row / 2) * 24;
      drawText(ctx, `${def.name} ${lv}`, px + pw / 2 + 10 + col * 100, y, { size: 14, align: 'left', color: def.color });
      row++;
    }
    if (row === 0) drawText(ctx, '暂无', px + pw / 2 + 10, py + 48, { size: 14, align: 'left', color: PALETTE.textDim });

    this.menu.draw(ctx, this.time);
  }
}
