import { clamp, formatTime } from '../game/math';
import type { RunSubmitResult } from '../game/save';
import { PALETTE, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import { MUTATION_DEFS, type MutationId } from '../systems/Mutations';
import { drawCreditIcon } from './icons';
import { dimScreen, drawPanel, drawRule, drawTag, drawText, MenuList, shortScale } from './widgets';

export type GameOverAction = 'retry' | 'menu';

/** 一局的结算数据 */
export interface RunSummary {
  time: number;
  kills: number;
  level: number;
  submit: RunSubmitResult;
  /** 本局启用的异变 */
  mutations: readonly MutationId[];
  /** 本局结算信用点倍率（Phase G 信用点系统读取） */
  creditMul: number;
  /** 本局是否撤离成功（胜利结算）；缺省视为死亡结算 */
  evacuated?: boolean;
  /** 撤离信用点倍率（撤离成功为 2，否则 1） */
  evacMul?: number;
  /** 本局合约与达成状态（bonus 为已计入信用点的奖励） */
  contract?: { id: ContractId; done: boolean; bonus: number };
}

const CARD_W = 430;
const PAD = 26;
const ROW_H = 36;
const MENU_H = 46;
const MENU_GAP = 10;
/** 窄屏（手机）：按钮加高到 52 便于点按 */
const N_MENU_H = 52;
/** 底部注脚行高（历史最佳 / 本局异变） */
const NOTE_H = 20;
/** 数据表行数：存活时间 / 击杀数 / 等级 / 信用点 / 本局合约 */
const CARD_H = PAD + 112 + 50 + ROW_H * 5 + 40 + NOTE_H + MENU_H * 2 + MENU_GAP + PAD;
/** 撤离成功的标题色（金） */
const VICTORY_COLOR = PALETTE.gold;

/** 按存活时间给出的评级（纯展示） */
function ratingOf(time: number): string {
  if (time >= 300) return '破晓者';
  if (time >= 180) return '老兵';
  if (time >= 60) return '坚守者';
  return '初燃';
}

/** 结算界面：避难所简报卡——评级 + 本局数据 + 破纪录角标 + 再来一局 / 返回标题 */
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
    this.menu.showHints = input.showKeyHints;
    const k = shortScale(w, h, CARD_H + 32);
    this.k = k;
    // 横屏矮屏：按虚拟尺寸布局，触点按 k 换算到虚拟坐标
    const { ix, iw, menuY } = this.layout(w / k, h / k);
    this.menu.layout(ix + iw / 2, menuY, iw, this.menuH, MENU_GAP);
    // 淡入期间不响应，避免死亡瞬间的按键直接触发重开（0.35s：再长会让「快速点再来一局」看起来没反应）
    if (this.time < 0.35) {
      input.consumeClick();
      return null;
    }
    if (k === 1) return this.menu.update(input);
    return this.menu.updateScaled(input, k);
  }

  /** 当前整体缩放（横屏矮屏 <1） */
  private k = 1;

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const s = this.summary;
    if (!s) return;
    const fade = clamp(this.time / 0.6, 0, 1);
    dimScreen(ctx, w, h, 0.66 * fade);
    this.k = shortScale(w, h, CARD_H + 32);
    if (this.k < 1) {
      ctx.save();
      ctx.scale(this.k, this.k);
      this.drawCard(ctx, w / this.k, h / this.k, fade);
      ctx.restore();
      return;
    }
    this.drawCard(ctx, w, h, fade);
  }

  private drawCard(ctx: CanvasRenderingContext2D, w: number, h: number, fade: number): void {
    const s = this.summary;
    if (!s) return;

    const { cx, cy, cw, ix, iw, menuY } = this.layout(w, h);
    // 撤离成功：金色卡片 + 「撤离成功」标题；死亡结算保持原样
    const won = s.evacuated === true;
    drawPanel(ctx, { x: cx, y: cy, w: cw, h: CARD_H }, won ? VICTORY_COLOR : PALETTE.boss, fade);

    let y = cy + PAD + 8;
    drawText(ctx, won ? '避难所简报 · 幸存者已撤离' : '避难所简报 · 幸存者信号丢失', ix, y, {
      size: 12,
      weight: 600,
      spacing: 0.28,
      align: 'left',
      color: TOKENS.steel,
      alpha: fade,
    });
    y += 46;
    drawText(ctx, won ? '撤离成功' : '余烬熄灭', ix - 2, y, {
      size: 50,
      weight: 900,
      spacing: 0.08,
      align: 'left',
      color: won ? VICTORY_COLOR : PALETTE.boss,
      alpha: fade,
    });
    y += 58;

    // 评级（参考 .m-rating）
    drawText(ctx, '生存评级', ix, y, { size: 13, weight: 500, spacing: 0.18, align: 'left', color: TOKENS.steel, alpha: fade });
    drawText(ctx, ratingOf(s.time), ix + iw, y - 2, {
      size: 34,
      weight: 900,
      spacing: 0.08,
      align: 'right',
      color: TOKENS.signal,
      alpha: fade,
    });
    y += 34;

    // 数据表：细线分隔，标签拉字距、数值等宽
    const rows: [string, string, boolean][] = [
      ['存活时间', formatTime(s.time), s.submit.newBestTime],
      ['击杀数', s.kills.toLocaleString('en-US'), s.submit.newBestKills],
      ['等级', `LV ${s.level}`, false],
    ];
    drawRule(ctx, ix, y, iw, undefined, fade);
    rows.forEach(([label, value, best], i) => {
      // 数据行依次亮起
      const a = fade * clamp((this.time - 0.4 - i * 0.12) / 0.25, 0, 1);
      const ry = y + i * ROW_H + ROW_H / 2;
      drawText(ctx, label, ix, ry, { size: 13, weight: 500, spacing: 0.18, align: 'left', color: TOKENS.steel, alpha: a });
      drawText(ctx, value, ix + iw, ry, { size: 17, mono: true, align: 'right', color: TOKENS.bone, alpha: a });
      if (best) drawTag(ctx, '新纪录', ix + iw - 96, ry, { size: 11, align: 'right', alpha: a });
      drawRule(ctx, ix, y + (i + 1) * ROW_H, iw, undefined, fade);
    });
    y += ROW_H * 3;

    // 信用点入账：图标 + 本局所得（左），持有总额（右）
    {
      const a = fade * clamp((this.time - 0.8) / 0.3, 0, 1);
      const ry = y + ROW_H / 2;
      drawCreditIcon(ctx, ix + 7, ry, 7, TOKENS.signal, a);
      drawText(ctx, `信用点 +${s.submit.creditsGained.toLocaleString('en-US')}`, ix + 22, ry, {
        size: 15,
        weight: 700,
        spacing: 0.08,
        align: 'left',
        color: TOKENS.signal,
        alpha: a,
      });
      drawText(ctx, `持有 ${s.submit.records.credits.toLocaleString('en-US')}`, ix + iw, ry, {
        size: 13,
        mono: true,
        align: 'right',
        color: TOKENS.steel,
        alpha: a,
      });
      // 撤离奖励角标：倍率乘在含合约奖励的总和上
      const evacMul = s.evacMul ?? 1;
      if (won && evacMul > 1) drawTag(ctx, `撤离奖励 ×${evacMul}`, ix + iw - 110, ry, { size: 11, align: 'right', alpha: a });
      drawRule(ctx, ix, y + ROW_H, iw, undefined, fade);
    }
    y += ROW_H;

    // 本局合约：名称（左）+ 达成状态（右）
    {
      const a = fade * clamp((this.time - 0.95) / 0.3, 0, 1);
      const ry = y + ROW_H / 2;
      const c = s.contract;
      const name = c ? CONTRACT_DEFS[c.id].name : '无';
      drawText(ctx, '本局合约', ix, ry, { size: 13, weight: 500, spacing: 0.18, align: 'left', color: TOKENS.steel, alpha: a });
      drawText(ctx, name, ix + 86, ry, { size: 14, weight: 600, spacing: 0.08, align: 'left', color: TOKENS.bone, alpha: a });
      const status = c?.done ? `达成 · 信用点 +${c.bonus}` : '未达成';
      drawText(ctx, status, ix + iw, ry, {
        size: 13,
        weight: 600,
        mono: true,
        align: 'right',
        color: c?.done ? PALETTE.gold : TOKENS.steel,
        alpha: a,
      });
      drawRule(ctx, ix, y + ROW_H, iw, undefined, fade);
    }
    y += ROW_H + 18;

    const rec = s.submit.records;
    drawText(ctx, `历史最佳 ${formatTime(rec.bestTime)} · ${rec.bestKills} 击杀 · 共 ${rec.runs} 局`, ix, y, {
      size: 11,
      mono: true,
      spacing: 0.04,
      align: 'left',
      color: TOKENS.steel,
      alpha: fade,
    });
    y += NOTE_H;
    // 本局异变（左）+ 信用点倍率（右）
    const muts = s.mutations.map((id) => MUTATION_DEFS[id].name).join('·');
    const noteColor = s.mutations.length > 0 ? TOKENS.signal : TOKENS.steel;
    drawText(ctx, `异变 ${muts || '无'}`, ix, y, { size: 11, mono: true, spacing: 0.04, align: 'left', color: noteColor, alpha: fade });
    drawText(ctx, `信用点 ×${s.creditMul.toFixed(2)}`, ix + iw, y, {
      size: 11,
      mono: true,
      spacing: 0.04,
      align: 'right',
      color: noteColor,
      alpha: fade,
    });

    this.menu.layout(ix + iw / 2, menuY, iw, this.menuH, MENU_GAP);
    this.menu.draw(ctx, this.time, fade);
  }

  /** 菜单按钮高度：手机 52，桌面 46 */
  private get menuH(): number {
    return this.narrow ? N_MENU_H : MENU_H;
  }

  private narrow = false;

  private layout(w: number, h: number): { cx: number; cy: number; cw: number; ix: number; iw: number; menuY: number } {
    this.narrow = w < 640 || h < 520;
    const mh = this.menuH;
    const cw = Math.min(CARD_W, w - 32);
    const cx = Math.round((w - cw) / 2);
    const cy = Math.round(Math.max(16, (h - CARD_H) / 2));
    return { cx, cy, cw, ix: cx + PAD, iw: cw - PAD * 2, menuY: cy + CARD_H - PAD - (mh * 2 + MENU_GAP) };
  }
}
