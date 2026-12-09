import { clamp, formatTime } from '../game/math';
import type { Records } from '../game/save';
import { ASSET, drawCover, loadImage } from '../render/assets';
import { rgba, TOKENS } from '../render/color';
import type { Input } from '../systems/Input';
import { drawKey, drawKeyRow, drawRule, drawTag, drawText, measureText, MenuList, type TextStyle } from './widgets';

export type TitleAction = 'start' | 'base' | 'character' | 'save';

/** 版本角标 */
const VERSION = `v${__APP_VERSION__}`;

const CONTROLS: readonly [string, string][] = [
  ['WASD / 方向键', '移动'],
  ['触屏左半屏拖动', '移动（手机 / 平板）'],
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

/** 触屏版的操作说明（手机上没有键盘） */
const TOUCH_CONTROLS: readonly [string, string][] = [
  ['左半屏按住拖动', '移动（轻推慢走、推满快跑）'],
  ['自动', '武器会自动攻击附近的敌人'],
  ['点按卡片', '升级时选择强化'],
  ['右上角按钮', '暂停 / 继续'],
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
/** 窄屏（手机）：按钮加高到 52 便于点按 */
const N_MENU_H = 52;
/** 标题菜单项数（排版用） */
const MENU_COUNT = 5;

/**
 * 标题画面：电影标题卡式排版。
 * 上下黑边 + 左侧/底部渐变压暗，文字压在左下角，右侧留给缓慢环绕的虫群剪影。
 */
export class TitleScreen {
  private readonly menu = new MenuList<'start' | 'base' | 'help' | 'character' | 'save'>([
    { label: '开始游戏', action: 'start', hint: 'Enter' },
    { label: '选择主角', action: 'character', hint: 'C' },
    { label: '基地改装', action: 'base', hint: 'B' },
    { label: '存档管理', action: 'save', hint: 'S' },
    { label: '操作说明', action: 'help' },
  ]);
  private showHelp = false;
  /** 触屏设备：隐藏键帽提示与键位速览，操作说明换成触屏版（跟随 input.showKeyHints） */
  private touch = false;
  /** 菜单按钮高度 / 宽度（窄屏 52 高、占满宽；桌面 46 高、248 宽），由 layout 计算 */
  private menuH = MENU_H;
  private menuW = MENU_W;
  /** 说明面板滑入进度 0~1 */
  private helpK = 0;
  private time = 0;

  update(dt: number, input: Input, w: number, h: number): TitleAction | null {
    this.time += dt;
    this.touch = !input.showKeyHints;
    this.menu.showHints = !this.touch;
    this.helpK = clamp(this.helpK + (this.showHelp ? dt : -dt) * 5, 0, 1);
    if (this.showHelp) {
      if (input.pressedAny('Escape', 'Enter', 'Space', 'Backspace') || input.consumeClick()) this.showHelp = false;
      return null;
    }
    const L = this.layout(w, h);
    this.menuW = w < 640 ? w - 32 : MENU_W;
    this.menu.layout(L.left + this.menuW / 2, L.menuY, this.menuW, this.menuH, MENU_GAP);
    // 专门键：B 直达基地改装，C 直达选择主角
    if (input.pressedAny('KeyB')) return 'base';
    if (input.pressedAny('KeyC')) return 'character';
    if (input.pressedAny('KeyS')) return 'save';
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

    this.drawKeyArt(ctx, w, h, intro);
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
    const narrow = w < 640;
    const credits = `信用点 ${records.credits.toLocaleString('en-US')}`;
    const note =
      records.runs > 0
        ? narrow
          ? `最佳存活 ${formatTime(records.bestTime)} · 最多击杀 ${records.bestKills} · ${credits}`
          : `最佳存活 ${formatTime(records.bestTime)} · 最多击杀 ${records.bestKills} · 共 ${records.runs} 局 · ${credits}`
        : this.touch
          ? '左半屏拖动移动 · 武器自动攻击'
          : 'WASD 移动 · 武器自动攻击 · M 静音';
    drawText(ctx, note, L.left, L.noteY, { size: 11, mono: true, spacing: 0.04, align: 'left', color: TOKENS.steel, alpha: intro });
    // 美术来源标注（概念图由 AI 生成，右下角保留生成标识）；窄屏放不下则省略
    if (!narrow) {
      drawText(ctx, '概念美术与图标 · AI 生成', w - Math.max(24, w * 0.045), L.noteY, { size: 10, mono: true, spacing: 0.08, align: 'right', color: TOKENS.steel, alpha: intro * 0.8 });
    }

    if (!this.touch && w >= 1000 && h >= 560) this.drawLegend(ctx, w, h - L.bars - 28, intro * (1 - this.helpK));
    if (this.helpK > 0) this.drawHelp(ctx, w, h, L.bars);
  }

  /** 由下往上排版：注脚 → 菜单 → 前提 → 英文副标 → 大标题 → 角标行 */
  private layout(w: number, h: number): TitleLayout {
    const bars = clamp(h * 0.055, 14, 52);
    const left = Math.max(24, w * 0.055);
    const titleSize = Math.round(clamp(Math.min(w * 0.11, h * 0.17), 48, 148));
    // 横屏手机（矮屏）：各层间距压缩，保证版本角标不被顶边裁掉
    const compact = h < 520;
    const noteY = h - bars - clamp(h * 0.05, 18, 56);
    const mh = w < 640 ? N_MENU_H : MENU_H;
    this.menuH = mh;
    const menuY = noteY - 26 - (mh * MENU_COUNT + MENU_GAP * (MENU_COUNT - 1));
    const premiseY = menuY - (compact ? 22 : 30);
    const subY = premiseY - (compact ? 36 : 50);
    const titleY = compact ? subY - titleSize * 0.55 : subY - titleSize * 0.22 - titleSize * 0.42;
    const eyebrowY = titleY - titleSize * 0.5 - (compact ? 10 : 18);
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

  /**
   * 主视觉：Seedream 生成的概念图（幸存者 + 火狼面对虫群），cover 铺满 + 极缓的呼吸推拉，
   * 加载完成前为纯黑（与入场黑边衔接）。左侧文字区由 drawScrim 压暗保证可读。
   */
  private drawKeyArt(ctx: CanvasRenderingContext2D, w: number, h: number, intro: number): void {
    const img = loadImage(ASSET.title);
    if (!img) return;
    const zoom = 1.05 + Math.sin(this.time * 0.06) * 0.015;
    const panX = Math.sin(this.time * 0.09) * w * 0.008;
    ctx.save();
    ctx.globalAlpha = intro;
    drawCover(ctx, img, w, h, zoom, panX, 0);
    ctx.restore();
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
    if (!this.touch) drawKey(ctx, 'Esc', px + pw - 26, top + 34, { align: 'right' });

    drawText(ctx, this.touch ? '触屏操作' : '键位', ix, top + 86, { size: 11, weight: 600, spacing: 0.26, align: 'left', color: TOKENS.steel });
    drawRule(ctx, ix, top + 98, iw);
    const controls = this.touch ? TOUCH_CONTROLS : CONTROLS;
    controls.forEach(([key, desc], i) => {
      const y = top + 118 + i * 34;
      drawText(ctx, key, ix, y, { size: 12, weight: 500, spacing: 0.12, align: 'left', color: TOKENS.steel });
      drawText(ctx, desc, ix + iw, y, { size: 13, align: 'right', color: TOKENS.bone });
      drawRule(ctx, ix, y + 17, iw);
    });

    const tipsTop = top + 118 + controls.length * 34 + 22;
    drawText(ctx, '生存要点', ix, tipsTop, { size: 11, weight: 600, spacing: 0.26, align: 'left', color: TOKENS.steel });
    drawRule(ctx, ix, tipsTop + 12, iw);
    TIPS.forEach((tip, i) => {
      drawText(ctx, tip, ix, tipsTop + 34 + i * 24, { size: 11, mono: true, align: 'left', color: TOKENS.steel });
    });
    drawText(ctx, this.touch ? '点击任意处返回' : '按任意键或点击返回', ix, top + ph - 24, { size: 11, weight: 600, spacing: 0.2, align: 'left', color: TOKENS.boneDim });
  }
}
