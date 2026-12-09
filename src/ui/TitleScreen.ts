import { clamp, formatTime, TAU } from '../game/math';
import type { Records } from '../game/save';
import { ENEMY_DEFS } from '../entities/Enemy';
import { rgba, TOKENS } from '../render/color';
import { polygonPath, starPath } from '../render/shapes';
import type { Input } from '../systems/Input';
import { drawKey, drawKeyRow, drawRule, drawTag, drawText, measureText, MenuList, type TextStyle } from './widgets';

export type TitleAction = 'start' | 'base';

/** 版本角标 */
const VERSION = 'v0.7';

const CONTROLS: readonly [string, string][] = [
  ['WASD / 方向键', '移动'],
  ['自动', '武器会自动攻击附近的敌人'],
  ['1 / 2 / 3 或 点击', '升级时选择强化'],
  ['B', '标题画面进入基地改装'],
  ['ESC', '暂停 / 继续'],
  ['M', '静音开关'],
  ['F3', '显示性能信息'],
];

const TIPS: readonly string[] = [
  '击杀敌人会掉落经验宝石，靠近即可吸附拾取',
  '琥珀色精英会冲刺，击败后掉落回血宝箱',
  '每 60 秒一波，难度递增；第 5 分钟烬王降临',
];

/** 右下角操作速览（参考 .m-legend），每行若干 [键帽..., 说明] */
const LEGEND: readonly (readonly [readonly string[], string])[][] = [
  [
    [['W', 'A', 'S', 'D'], '移动'],
    [['1', '2', '3'], '选择强化'],
  ],
  [
    [['Esc'], '暂停'],
    [['M'], '静音'],
    [['F3'], '性能'],
  ],
];

/** 标题区各元素的竖向位置（由下往上排版，与 update 共用） */
interface TitleLayout {
  left: number;
  bars: number;
  titleSize: number;
  eyebrowY: number;
  titleY: number;
  subY: number;
  premiseY: number;
  menuY: number;
  noteY: number;
}

const MENU_W = 248;
const MENU_H = 46;
const MENU_GAP = 10;
/** 标题菜单项数（排版用） */
const MENU_COUNT = 3;

/**
 * 标题画面：电影标题卡式排版。
 * 上下黑边 + 左侧/底部渐变压暗，文字压在左下角，右侧留给缓慢环绕的虫群剪影。
 */
export class TitleScreen {
  private readonly menu = new MenuList<'start' | 'base' | 'help'>([
    { label: '开始游戏', action: 'start', hint: 'Enter' },
    { label: '基地改装', action: 'base', hint: 'B' },
    { label: '操作说明', action: 'help' },
  ]);
  private showHelp = false;
  /** 说明面板滑入进度 0~1 */
  private helpK = 0;
  private time = 0;

  update(dt: number, input: Input, w: number, h: number): TitleAction | null {
    this.time += dt;
    this.helpK = clamp(this.helpK + (this.showHelp ? dt : -dt) * 5, 0, 1);
    if (this.showHelp) {
      if (input.pressedAny('Escape', 'Enter', 'Space', 'Backspace') || input.consumeClick()) this.showHelp = false;
      return null;
    }
    const L = this.layout(w, h);
    this.menu.layout(L.left + MENU_W / 2, L.menuY, MENU_W, MENU_H, MENU_GAP);
    // 专门键：B 直达基地改装
    if (input.pressedAny('KeyB')) return 'base';
    const action = this.menu.update(input);
    if (action === 'help') {
      this.showHelp = true;
      return null;
    }
    return action;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, records: Records): void {
    const L = this.layout(w, h);
    // 入场：黑边先滑入，文字随后淡入
    const intro = clamp((this.time - 0.15) / 0.8, 0, 1);

    this.drawDecor(ctx, w, h);
    this.drawScrim(ctx, w, h);
    this.drawBars(ctx, w, h, L.bars);

    // 角标行（参考 .m-eyebrow）
    const eyebrow: TextStyle = { size: 12, weight: 600, spacing: 0.24, align: 'left', color: TOKENS.bone, alpha: intro, shadow: true };
    let x = L.left;
    x += drawTag(ctx, VERSION, x, L.eyebrowY, { size: 13, mono: true, alpha: intro }) + 14;
    drawText(ctx, '第七避难所', x, L.eyebrowY, eyebrow);
    x += measureText(ctx, '第七避难所', eyebrow) + 14;
    if (w > 560) drawText(ctx, '余烬纪元 · 第 47 夜 · 03:12', x, L.eyebrowY, { ...eyebrow, color: TOKENS.boneDim });

    // 大标题 + 英文陪衬（参考 .m-word / .m-subtitle）
    drawText(ctx, '余烬虫群', L.left - L.titleSize * 0.04, L.titleY, {
      size: L.titleSize,
      weight: 900,
      spacing: 0.08,
      align: 'left',
      color: TOKENS.bone,
      alpha: intro,
      glow: 'rgba(0,0,0,0.45)',
      glowBlur: 30,
    });
    drawText(ctx, 'EMBER SWARM', L.left, L.subY, {
      size: Math.round(L.titleSize * 0.22),
      weight: 600,
      spacing: 0.42,
      align: 'left',
      color: TOKENS.signal,
      alpha: intro,
      shadow: true,
    });

    // 一句话前提：上方细线 + 琥珀短条（参考 .m-premise）
    const premiseW = Math.min(520, w - L.left * 2);
    drawRule(ctx, L.left, L.premiseY - 22, premiseW, rgba(TOKENS.bone, 0.2), intro);
    ctx.save();
    ctx.globalAlpha = intro;
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(L.left, L.premiseY - 24, 72, 3);
    ctx.restore();
    drawText(ctx, '虫群吞没了地表。守住避难所的信号，活到天亮。', L.left, L.premiseY, {
      size: clamp(w * 0.0155, 15, 20),
      weight: 500,
      spacing: 0.03,
      align: 'left',
      color: rgba(TOKENS.bone, 0.9),
      alpha: intro,
      shadow: true,
    });

    this.menu.draw(ctx, this.time, intro);

    // 等宽注脚：战绩或基础操作
    const credits = `信用点 ${records.credits.toLocaleString('en-US')}`;
    const note =
      records.runs > 0
        ? `最佳存活 ${formatTime(records.bestTime)} · 最多击杀 ${records.bestKills} · 共 ${records.runs} 局 · ${credits}`
        : 'WASD 移动 · 武器自动攻击 · M 静音';
    drawText(ctx, note, L.left, L.noteY, { size: 11, mono: true, spacing: 0.04, align: 'left', color: TOKENS.steel, alpha: intro });

    if (w >= 1000 && h >= 560) this.drawLegend(ctx, w, h - L.bars - 28, intro * (1 - this.helpK));
    if (this.helpK > 0) this.drawHelp(ctx, w, h, L.bars);
  }

  /** 由下往上排版：注脚 → 菜单 → 前提 → 英文副标 → 大标题 → 角标行 */
  private layout(w: number, h: number): TitleLayout {
    const bars = clamp(h * 0.055, 14, 52);
    const left = Math.max(24, w * 0.055);
    const titleSize = Math.round(clamp(Math.min(w * 0.11, h * 0.17), 48, 148));
    const noteY = h - bars - clamp(h * 0.05, 18, 56);
    const menuY = noteY - 26 - (MENU_H * MENU_COUNT + MENU_GAP * (MENU_COUNT - 1));
    const premiseY = menuY - 30;
    const subY = premiseY - 50;
    const titleY = subY - titleSize * 0.22 - titleSize * 0.42;
    const eyebrowY = titleY - titleSize * 0.5 - 18;
    return { left, bars, titleSize, eyebrowY, titleY, subY, premiseY, menuY, noteY };
  }

  /** 阅读用压暗：左侧横向 + 底部纵向两层渐变（参考 title 的 .m-veil） */
  private drawScrim(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const gx = ctx.createLinearGradient(0, 0, w, 0);
    gx.addColorStop(0, 'rgba(6,8,10,0.82)');
    gx.addColorStop(0.38, 'rgba(6,8,10,0.5)');
    gx.addColorStop(0.72, 'rgba(6,8,10,0)');
    ctx.fillStyle = gx;
    ctx.fillRect(0, 0, w, h);
    const gy = ctx.createLinearGradient(0, h, 0, 0);
    gy.addColorStop(0, 'rgba(6,8,10,0.7)');
    gy.addColorStop(0.46, 'rgba(6,8,10,0)');
    ctx.fillStyle = gy;
    ctx.fillRect(0, 0, w, h);
  }

  /** 上下电影黑边，开场时从屏幕外滑入 */
  private drawBars(ctx: CanvasRenderingContext2D, w: number, h: number, bars: number): void {
    const k = 1 - Math.pow(1 - clamp(this.time / 0.7, 0, 1), 3);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, bars * k);
    ctx.fillRect(0, h - bars * k, w, bars * k);
  }

  /** 操作速览：右对齐的键帽行 */
  private drawLegend(ctx: CanvasRenderingContext2D, w: number, bottom: number, alpha: number): void {
    const label: TextStyle = { size: 12, weight: 500, spacing: 0.16, align: 'right', color: rgba(TOKENS.bone, 0.78), alpha, shadow: true };
    const right = w - Math.max(24, w * 0.045);
    LEGEND.forEach((row, ri) => drawKeyRow(ctx, row, right, bottom - (LEGEND.length - 1 - ri) * 28, label));
  }

  /** 场景装饰：右侧缓慢环绕的虫群剪影 + 巨大的烬王星形轮廓 */
  private drawDecor(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const t = this.time;
    const cx = w * 0.68;
    const cy = h * 0.44;
    const defs = [ENEMY_DEFS.swarmer, ENEMY_DEFS.brute, ENEMY_DEFS.elite, ENEMY_DEFS.swarmer, ENEMY_DEFS.brute, ENEMY_DEFS.swarmer];
    defs.forEach((def, i) => {
      const a = t * 0.15 + (i / defs.length) * TAU;
      const r = Math.min(w, h) * 0.38;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r * 0.55;
      ctx.strokeStyle = rgba(def.color, 0.32);
      ctx.lineWidth = 1.5;
      if (def.shape === 'hexagon') polygonPath(ctx, x, y, def.radius * 1.5, 6, t);
      else if (def.shape === 'diamond') polygonPath(ctx, x, y, def.radius * 1.5, 4, a);
      else polygonPath(ctx, x, y, def.radius * 1.5, 3, a + Math.PI);
      ctx.stroke();
    });
    ctx.strokeStyle = rgba(ENEMY_DEFS.boss.color, 0.1);
    ctx.lineWidth = 1.5;
    starPath(ctx, cx, cy, Math.min(w, h) * 0.3, Math.min(w, h) * 0.17, 7, t * 0.05);
    ctx.stroke();
    ctx.strokeStyle = rgba(TOKENS.bone, 0.05);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(w, h) * 0.34, 0, TAU);
    ctx.stroke();
  }

  /** 操作说明：右侧滑入的细线面板（参考 .panel） */
  private drawHelp(ctx: CanvasRenderingContext2D, w: number, h: number, bars: number): void {
    const k = 1 - Math.pow(1 - this.helpK, 3);
    ctx.fillStyle = `rgba(6,8,10,${0.5 * k})`;
    ctx.fillRect(0, 0, w, h);

    const pw = Math.min(440, w);
    const px = Math.round(w - pw * k);
    const top = bars;
    const ph = h - bars * 2;
    ctx.fillStyle = rgba(TOKENS.ink, 0.95);
    ctx.fillRect(px, top, pw, ph);
    ctx.fillStyle = rgba(TOKENS.bone, 0.2);
    ctx.fillRect(px, top, 1, ph);

    const ix = px + 26;
    const iw = pw - 52;
    // 页签式标题：琥珀下划线
    drawText(ctx, '操作说明', ix, top + 34, { size: 15, weight: 600, spacing: 0.22, align: 'left', color: TOKENS.bone });
    ctx.fillStyle = TOKENS.signal;
    ctx.fillRect(ix, top + 52, measureText(ctx, '操作说明', { size: 15, weight: 600, spacing: 0.22 }), 3);
    drawRule(ctx, px, top + 54, pw);
    drawKey(ctx, 'Esc', px + pw - 26, top + 34, { align: 'right' });

    drawText(ctx, '键位', ix, top + 86, { size: 11, weight: 600, spacing: 0.26, align: 'left', color: TOKENS.steel });
    drawRule(ctx, ix, top + 98, iw);
    CONTROLS.forEach(([key, desc], i) => {
      const y = top + 118 + i * 34;
      drawText(ctx, key, ix, y, { size: 12, weight: 500, spacing: 0.12, align: 'left', color: TOKENS.steel });
      drawText(ctx, desc, ix + iw, y, { size: 13, align: 'right', color: TOKENS.bone });
      drawRule(ctx, ix, y + 17, iw);
    });

    const tipsTop = top + 118 + CONTROLS.length * 34 + 22;
    drawText(ctx, '生存要点', ix, tipsTop, { size: 11, weight: 600, spacing: 0.26, align: 'left', color: TOKENS.steel });
    drawRule(ctx, ix, tipsTop + 12, iw);
    TIPS.forEach((tip, i) => {
      drawText(ctx, tip, ix, tipsTop + 34 + i * 24, { size: 11, mono: true, align: 'left', color: TOKENS.steel });
    });
    drawText(ctx, '按任意键或点击返回', ix, top + ph - 24, { size: 11, weight: 600, spacing: 0.2, align: 'left', color: TOKENS.boneDim });
  }
}
