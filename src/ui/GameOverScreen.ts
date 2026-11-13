import { clamp, formatTime } from '../game/math';
import type { RunSubmitResult } from '../game/save';
import { PALETTE } from '../render/color';
import type { Input } from '../systems/Input';
import { dimScreen, drawPanel, drawText, MenuList } from './widgets';

export type GameOverAction = 'retry' | 'menu';

/** 一局的结算数据 */
export interface RunSummary {
  time: number;
  kills: number;
  level: number;
  submit: RunSubmitResult;
}

/** 结算界面：本局数据 + 破纪录提示 + 再来一局 / 返回标题 */
export class GameOverScreen {
  private readonly menu = new MenuList<GameOverAction>([
    { label: '再来一局', action: 'retry', hint: 'Enter' },
    { label: '返回标题', action: 'menu' },
  ]);
  private summary: RunSummary | null = null;
  private time = 0;

  open(summary: RunSummary): void {
    this.summary = summary;
    this.menu.selected = 0;
    this.time = 0;
  }

  update(dt: number, input: Input, w: number, h: number): GameOverAction | null {
    this.time += dt;
    this.menu.layout(w / 2, h / 2 + 90, 220, 46, 12);
    // 淡入期间不响应，避免死亡瞬间的按键直接触发重开
    if (this.time < 0.6) {
      input.consumeClick();
      return null;
    }
    return this.menu.update(input);
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const s = this.summary;
    if (!s) return;
    const fade = clamp(this.time / 0.6, 0, 1);
    dimScreen(ctx, w, h, 0.7 * fade);

    drawText(ctx, '余烬熄灭', w / 2, h / 2 - 160, {
      size: 44,
      weight: 'bold',
      color: PALETTE.boss,
      glow: PALETTE.boss,
      glowBlur: 24,
      alpha: fade,
    });

    const pw = Math.min(400, w - 40);
    const px = (w - pw) / 2;
    const py = h / 2 - 110;
    drawPanel(ctx, { x: px, y: py, w: pw, h: 170 }, PALETTE.panelBorder, fade);

    const rows: [string, string, boolean][] = [
      ['存活时间', formatTime(s.time), s.submit.newBestTime],
      ['击杀数', String(s.kills), s.submit.newBestKills],
      ['等级', String(s.level), false],
    ];
    rows.forEach(([label, value, best], i) => {
      const y = py + 34 + i * 34;
      drawText(ctx, label, px + 30, y, { size: 15, align: 'left', color: PALETTE.textDim, alpha: fade });
      drawText(ctx, value, px + pw - 30, y, { size: 18, weight: 'bold', align: 'right', alpha: fade });
      if (best) {
        drawText(ctx, '新纪录', px + pw - 100, y, { size: 12, align: 'right', color: PALETTE.gold, glow: PALETTE.gold, alpha: fade });
      }
    });
    const rec = s.submit.records;
    drawText(ctx, `最佳 ${formatTime(rec.bestTime)} · ${rec.bestKills} 击杀 · 共 ${rec.runs} 局`, w / 2, py + 145, {
      size: 12,
      color: PALETTE.textDim,
      alpha: fade,
    });

    this.menu.draw(ctx, this.time, fade);
  }
}
