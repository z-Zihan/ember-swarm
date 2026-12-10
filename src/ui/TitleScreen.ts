import { clamp, formatTime } from '../game/math';
import type { Records } from '../game/save';
import { ASSET, drawCover, loadImage } from '../render/assets';
import { rgba, TOKENS } from '../render/color';
import { drawGlow } from '../render/glow';
import { drawHeroSprite, HERO_PORTRAIT_FRAME, heroSpriteReady } from '../render/heroSprites';
import { drawCreditIcon } from './icons';
import type { Input } from '../systems/Input';
import { contains, drawEmberButton, drawKey, drawKeyRow, drawRule, drawTag, drawText, measureText, TAG_H, TYPE, type Rect, type TextStyle } from './widgets';

export type TitleAction = 'start' | 'level' | 'character' | 'save';

/** 版本角标 */
const VERSION = `v${__APP_VERSION__}`;

const CONTROLS: readonly [string, string][] = [
  ['WASD / 方向键', '移动'],
  ['触屏左半屏拖动', '移动（手机 / 平板）'],
  ['自动', '武器会自动攻击附近的敌人'],
  ['1 / 2 / 3 或 点击', '升级时选择强化'],
  ['B', '标题画面进入关卡选择'],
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
/** 标题菜单项数（排版用） */

/**
 * 标题画面：电影标题卡式排版。
 * 上下黑边 + 左侧/底部渐变压暗，文字压在左下角，右侧留给缓慢环绕的虫群剪影。
 */
export class TitleScreen {
  /** v1.0.6（Codex 第 8 节）：一个大入口 + 三个次入口 + 操作说明小链接；不再五个等权菜单项 */
  private readonly primary: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly subs: Rect[] = [
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 0 },
  ];
  private readonly helpRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly SUB_LABELS: readonly [string, string][] = [
    ['关卡', '选择战场'],
    ['幸存者', '选择主角'],
    ['仓库', '存档'],
  ];
  /** 当前选中的主角（由 main 每帧写入，用于主按钮和立绘） */
  heroId = 'survivor';
  heroName = '幸存者';
  /** v1.1.0 主按钮右侧的出击对象：默认「以幸存者出击」；设了关卡名则显示「第 N 关 · 名字 · 难度」 */
  levelLabel = '';
  private hover: 'primary' | 'sub' | 'help' | null = null;
  private hoverSub = -1;
  private showHelp = false;
  /** 触屏设备：隐藏键帽提示与键位速览，操作说明换成触屏版（跟随 input.showKeyHints） */
  private touch = false;
  /** 说明面板滑入进度 0~1 */
  private helpK = 0;
  private time = 0;

  update(dt: number, input: Input, w: number, h: number): TitleAction | null {
    this.time += dt;
    this.touch = !input.showKeyHints;
    this.helpK = clamp(this.helpK + (this.showHelp ? dt : -dt) * 5, 0, 1);
    if (this.showHelp) {
      if (input.pressedAny('Escape', 'Enter', 'Space', 'Backspace') || input.consumeClick()) this.showHelp = false;
      return null;
    }
    this.layout(w, h);
    // 专门键：B 直达基地改装，C 直达选择主角，S 存档，H/? 操作说明
    if (input.pressedAny('KeyB')) return 'level';
    if (input.pressedAny('KeyC')) return 'character';
    if (input.pressedAny('KeyS')) return 'save';
    if (input.pressedAny('KeyH', 'Slash')) {
      this.showHelp = true;
      return null;
    }
    // 悬停高亮（触屏无悬停）
    this.hover = null;
    this.hoverSub = -1;
    if (input.mouseMoved) {
      if (contains(this.primary, input.mouse)) this.hover = 'primary';
      else if (contains(this.helpRect, input.mouse)) this.hover = 'help';
      else this.hoverSub = this.subs.findIndex((r) => contains(r, input.mouse));
    }
    if (this.time < 0.35) {
      input.consumeClick();
      return null;
    }
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return 'start';
    const click = input.consumeClick();
    if (click) {
      if (contains(this.primary, click)) return 'start';
      const si = this.subs.findIndex((r) => contains(r, click));
      if (si === 0) return 'level';
      if (si === 1) return 'character';
      if (si === 2) return 'save';
      if (contains(this.helpRect, click)) this.showHelp = true;
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, records: Records): void {
    const L = this.layout(w, h);
    // 入场：黑边先滑入，文字随后淡入
    const intro = clamp((this.time - 0.15) / 0.8, 0, 1);

    this.drawKeyArt(ctx, w, h, intro);
    this.drawScrim(ctx, w, h);
    this.drawBars(ctx, w, h, L.bars);

    // 角标行（参考 .m-eyebrow）
    const eyebrow: TextStyle = { size: TYPE.body, weight: 600, spacing: 0.24, align: 'left', color: TOKENS.bone, alpha: intro, shadow: true };
    let x = L.left;
    // 版本号角标：描边（实底琥珀只留给稀有度与「已选中」）
    x += drawTag(ctx, VERSION, x, L.eyebrowY, { size: 11, bg: TOKENS.steel, variant: 'outline', h: TAG_H, mono: true, alpha: intro }) + 14;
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
    drawText(ctx, '虫巢一关一关打出去。守住信号，肃清五片巢群。', L.left, L.premiseY, {
      size: clamp(w * 0.0155, 15, 20),
      weight: 500,
      spacing: 0.03,
      align: 'left',
      color: rgba(TOKENS.bone, 0.9),
      alpha: intro,
      shadow: true,
    });

    this.drawMenu(ctx, w, L, intro);

    // 右上角（黑边下方）：持有信用点（v1.0.6）——放这里不与标题右侧的立绘、底部注脚抢位
    const creditText = records.credits.toLocaleString('en-US');
    const cs = { size: 13, weight: 700, mono: true, align: 'right', color: TOKENS.signal, alpha: intro } as const;
    const cr = w - Math.max(24, w * 0.045);
    const cy = L.bars + 18;
    drawText(ctx, creditText, cr, cy, cs);
    drawCreditIcon(ctx, cr - measureText(ctx, creditText, cs) - 12, cy, 7, TOKENS.signal, intro);
    drawText(ctx, '信用点', cr - measureText(ctx, creditText, cs) - 26, cy, { size: 10, weight: 600, spacing: 0.2, align: 'right', color: TOKENS.steel, alpha: intro });

    // 等宽注脚：战绩或基础操作（信用点已在右上角单独显示，这里不再重复）
    const narrow = w < 640;
    const note =
      records.runs > 0
        ? narrow
          ? `最佳存活 ${formatTime(records.bestTime)} · 最多击杀 ${records.bestKills}`
          : `最佳存活 ${formatTime(records.bestTime)} · 最多击杀 ${records.bestKills} · 共 ${records.runs} 局`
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
    // v1.0.6：主按钮 56 + 间距 12 + 次按钮 48 + 间距 8 + 说明链接 22
    const menuY = noteY - 22 - (56 + 12 + 48 + 8 + 22);
    const premiseY = menuY - (compact ? 22 : 30);
    const subY = premiseY - (compact ? 36 : 50);
    const titleY = compact ? subY - titleSize * 0.55 : subY - titleSize * 0.22 - titleSize * 0.42;
    const eyebrowY = titleY - titleSize * 0.5 - (compact ? 10 : 18);
    return { left, bars, titleSize, eyebrowY, titleY, subY, premiseY, menuY, noteY };
  }

  /** v1.0.6 菜单区：主角立绘 + 实心琥珀主按钮 + 三个次入口 + 操作说明链接 */
  private drawMenu(ctx: CanvasRenderingContext2D, w: number, L: TitleLayout, intro: number): void {
    const narrow = w < 640;
    const mw = narrow ? w - 32 : MENU_W;
    const x = L.left;
    const ph = 56;
    const py = L.menuY;
    // 主角立绘：标题右侧、主按钮上方，底边高于前提细线，不压任何文字
    // 窄屏：贴右缘，高度受「角标行上方 50 → 前提细线」限制；桌面：菜单列右侧，与大标题同高时让到标题右边
    const heroReady = heroSpriteReady(this.heroId);
    const premiseTop = L.premiseY - 24;
    const heroSize = narrow
      ? clamp(premiseTop - 6 - (L.eyebrowY - 50), 84, 140)
      : clamp(Math.min(py + 28 - L.bars - 16, py + 28 - (L.eyebrowY + 18)), 96, 220);
    const titleW = measureText(ctx, '余烬虫群', { size: L.titleSize, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone });
    const hx = narrow
      ? w - heroSize / 2 - 8
      : Math.min(Math.max(x + mw + 56 + heroSize / 2, L.left + titleW + heroSize / 2 + 16), w - heroSize / 2 - 12);
    const hy = narrow ? premiseTop - 6 - heroSize / 2 : py + 28 - heroSize / 2;
    if (heroReady) {
      drawGlow(ctx, '#ffad48', hx, hy, heroSize * 0.62, intro * 0.25);
      // 缓慢呼吸浮动
      drawHeroSprite(ctx, this.heroId, hx, hy + Math.sin(this.time * 1.6) * 4, heroSize, HERO_PORTRAIT_FRAME, 0);
      // 窄屏不写名字（主按钮右侧已有「以X出击」，且下方紧挨前提文字）；桌面写在立绘下方
      if (!narrow) drawText(ctx, this.heroName, hx, hy + heroSize / 2 + 14, { size: 12, weight: 700, spacing: 0.16, align: 'center', color: TOKENS.bone, alpha: intro, shadow: true });
    }
    this.primary.x = x; this.primary.y = py; this.primary.w = mw; this.primary.h = ph;
    const hot = this.hover === 'primary';
    drawEmberButton(ctx, { ...this.primary, x: x - (hot ? 2 : 0), w: mw + (hot ? 4 : 0) }, true, intro, { cut: 14 });
    // 按钮内：小立绘 + 主文案 + 出击对象
    if (heroReady) drawHeroSprite(ctx, this.heroId, x + 34, py + ph / 2 - 2, 44, HERO_PORTRAIT_FRAME, 0);
    drawText(ctx, '开始出发', x + (heroReady ? 64 : 22), py + ph / 2 + 1, { size: narrow ? 18 : 19, weight: 800, spacing: 0.18, align: 'left', color: TOKENS.ink, alpha: intro });
    drawText(ctx, this.levelLabel || `以${this.heroName}出击`, x + mw - 18, py + ph / 2 + 1, { size: 11, weight: 700, spacing: 0.12, align: 'right', color: 'rgba(33,26,20,0.75)', alpha: intro });
    // 次入口：三等分
    const sy = py + ph + 12;
    const gap = 8;
    const sw = (mw - gap * 2) / 3;
    this.SUB_LABELS.forEach(([label, sub], i) => {
      const r = this.subs[i] as Rect;
      r.x = x + i * (sw + gap); r.y = sy; r.w = sw; r.h = 48;
      const hov = this.hoverSub === i;
      drawEmberButton(ctx, { ...r, y: sy - (hov ? 1 : 0) }, false, intro * (hov ? 1 : 0.92), { cut: 8 });
      drawText(ctx, label, r.x + r.w / 2, sy + 19, { size: 14, weight: 800, spacing: 0.16, align: 'center', color: hov ? TOKENS.bone : rgba(TOKENS.bone, 0.85), alpha: intro });
      drawText(ctx, sub, r.x + r.w / 2, sy + 36, { size: 9, weight: 500, spacing: 0.1, align: 'center', color: TOKENS.steel, alpha: intro });
    });
    // 操作说明小链接：热区加高到 44（文字位置不变），满足触屏最小点按尺寸
    this.helpRect.x = x; this.helpRect.y = sy + 48 + 8 - 11; this.helpRect.w = 150; this.helpRect.h = 44;
    drawText(ctx, `${this.hover === 'help' ? '▸ ' : ''}操作说明${this.touch ? '' : '（H）'}`, x + 2, this.helpRect.y + 22, { size: 11, weight: 600, spacing: 0.14, align: 'left', color: this.hover === 'help' ? TOKENS.signal : TOKENS.steel, alpha: intro });
  }

  private scrimW = 0;
  private scrimH = 0;
  private scrimGx: CanvasGradient | null = null;
  private scrimGy: CanvasGradient | null = null;

  /** 阅读用压暗：左侧横向 + 底部纵向两层渐变（按视口尺寸缓存，不每帧新建） */
  private drawScrim(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!this.scrimGx || !this.scrimGy || this.scrimW !== w || this.scrimH !== h) {
      const gx = ctx.createLinearGradient(0, 0, w, 0);
      gx.addColorStop(0, 'rgba(6,8,10,0.82)');
      gx.addColorStop(0.38, 'rgba(6,8,10,0.5)');
      gx.addColorStop(0.72, 'rgba(6,8,10,0)');
      const gy = ctx.createLinearGradient(0, h, 0, 0);
      gy.addColorStop(0, 'rgba(6,8,10,0.7)');
      gy.addColorStop(0.46, 'rgba(6,8,10,0)');
      this.scrimGx = gx;
      this.scrimGy = gy;
      this.scrimW = w;
      this.scrimH = h;
    }
    ctx.fillStyle = this.scrimGx;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = this.scrimGy;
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
