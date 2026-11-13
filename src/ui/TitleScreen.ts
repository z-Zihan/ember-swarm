import { clamp, TAU } from '../game/math';
import type { Records } from '../game/save';
import { formatTime } from '../game/math';
import { ENEMY_DEFS } from '../entities/Enemy';
import { PALETTE, rgba } from '../render/color';
import { polygonPath, starPath } from '../render/shapes';
import type { Input } from '../systems/Input';
import { dimScreen, drawPanel, drawText, MenuList } from './widgets';

export type TitleAction = 'start';

const CONTROLS: readonly [string, string][] = [
  ['WASD / 方向键', '移动'],
  ['自动', '武器会自动攻击附近的敌人'],
  ['1 / 2 / 3 或 点击', '升级时选择强化'],
  ['ESC', '暂停 / 继续'],
  ['M', '静音开关'],
  ['F3', '显示性能信息'],
];

const TIPS: readonly string[] = [
  '击杀敌人会掉落经验宝石，靠近即可吸附拾取',
  '金色精英会冲刺，击败后掉落回血宝箱',
  '每 60 秒一波，难度递增；第 5 分钟 Boss 降临',
];

/** 标题画面：开始游戏 / 操作说明 */
export class TitleScreen {
  private readonly menu = new MenuList<'start' | 'help'>([
    { label: '开始游戏', action: 'start', hint: 'Enter' },
    { label: '操作说明', action: 'help' },
  ]);
  private showHelp = false;
  private time = 0;

  update(dt: number, input: Input, w: number, h: number): TitleAction | null {
    this.time += dt;
    if (this.showHelp) {
      if (input.pressedAny('Escape', 'Enter', 'Space', 'Backspace') || input.consumeClick()) this.showHelp = false;
      return null;
    }
    this.menu.layout(w / 2, h * 0.58, 240, 48, 14);
    const action = this.menu.update(input);
    if (action === 'help') {
      this.showHelp = true;
      return null;
    }
    return action;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, records: Records): void {
    const t = this.time;
    this.drawDecor(ctx, w, h);

    const ty = h * 0.3;
    drawText(ctx, 'EMBER SWARM', w / 2, ty, {
      size: clamp(w * 0.075, 40, 84),
      weight: 'bold',
      color: PALETTE.emberHot,
      glow: PALETTE.ember,
      glowBlur: 30 + Math.sin(t * 2) * 8,
    });
    drawText(ctx, '余 烬 虫 群', w / 2, ty + clamp(w * 0.05, 34, 58), {
      size: clamp(w * 0.022, 16, 26),
      color: PALETTE.text,
      alpha: 0.85,
    });

    this.menu.draw(ctx, t);

    if (records.runs > 0) {
      drawText(ctx, `最佳存活 ${formatTime(records.bestTime)}  ·  最多击杀 ${records.bestKills}`, w / 2, h * 0.58 + 140, {
        size: 13,
        color: PALETTE.textDim,
      });
    }
    drawText(ctx, 'WASD 移动 · 武器自动攻击 · M 静音', w / 2, h - 30, { size: 12, color: PALETTE.textDim });

    if (this.showHelp) this.drawHelp(ctx, w, h);
  }

  /** 标题背景装饰：几只缓慢环绕的敌人剪影 */
  private drawDecor(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const t = this.time;
    const cx = w / 2;
    const cy = h * 0.42;
    const defs = [ENEMY_DEFS.swarmer, ENEMY_DEFS.brute, ENEMY_DEFS.elite, ENEMY_DEFS.swarmer, ENEMY_DEFS.brute];
    defs.forEach((def, i) => {
      const a = t * 0.15 + (i / defs.length) * TAU;
      const r = Math.min(w, h) * 0.42;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r * 0.55;
      ctx.strokeStyle = rgba(def.color, 0.25);
      ctx.lineWidth = 2;
      if (def.shape === 'hexagon') polygonPath(ctx, x, y, def.radius * 1.5, 6, t);
      else if (def.shape === 'diamond') polygonPath(ctx, x, y, def.radius * 1.5, 4, a);
      else polygonPath(ctx, x, y, def.radius * 1.5, 3, a + Math.PI);
      ctx.stroke();
    });
    ctx.strokeStyle = rgba(ENEMY_DEFS.boss.color, 0.08);
    ctx.lineWidth = 2;
    starPath(ctx, cx, cy, Math.min(w, h) * 0.3, Math.min(w, h) * 0.17, 7, t * 0.05);
    ctx.stroke();
  }

  private drawHelp(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    dimScreen(ctx, w, h, 0.6);
    const pw = Math.min(520, w - 40);
    const ph = 380;
    const px = (w - pw) / 2;
    const py = (h - ph) / 2;
    drawPanel(ctx, { x: px, y: py, w: pw, h: ph });
    drawText(ctx, '操作说明', w / 2, py + 36, { size: 22, weight: 'bold', color: PALETTE.emberHot });
    CONTROLS.forEach(([key, desc], i) => {
      const y = py + 80 + i * 30;
      drawText(ctx, key, px + 40, y, { size: 14, align: 'left', color: PALETTE.xp, weight: 'bold' });
      drawText(ctx, desc, px + pw - 40, y, { size: 14, align: 'right' });
    });
    TIPS.forEach((tip, i) => {
      drawText(ctx, `· ${tip}`, px + 40, py + 275 + i * 24, { size: 12, align: 'left', color: PALETTE.textDim });
    });
    drawText(ctx, '按任意键或点击返回', w / 2, py + ph - 18, { size: 12, color: PALETTE.textDim });
  }
}
