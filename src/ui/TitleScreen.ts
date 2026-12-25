import { clamp, formatTime } from '../game/math';
import type { Records } from '../game/save';
import { ASSET, drawCover, loadImage } from '../render/assets';
import { rgba, TOKENS } from '../render/color';
import { drawHeroSprite, HERO_PORTRAIT_FRAME, heroSpriteReady } from '../render/heroSprites';
import { BASE_NODE_IDS, baseNodePrice, basePrereqMet } from '../systems/BaseTree';
import { drawCreditIcon, drawSpeakerIcon } from './icons';
import { touchDirections, type Input } from '../systems/Input';
import {
  contains,
  drawEmberButton,
  drawActionButton,
  wrapText,
  drawKeyRow,
  drawRule,
  drawTag,
  drawText,
  fitTextStyle,
  isPressed,
  measureText,
  MIN_TOUCH,
  PAGE_SIDE,
  TAG_H,
  TYPE,
  type Rect,
  type TextStyle,
} from './widgets';

export type TitleAction = 'start' | 'level' | 'character' | 'save' | 'base' | 'mute';

/** 版本角标 */
const VERSION = `v${__APP_VERSION__}`;

// v1.8.0：含触屏方位的键名在绘制时取值，回标题后不用刷新页面。
type Control = [string | (() => string), string];
const CONTROLS: readonly Control[] = [
  ['WASD / 方向键', '移动'],
  [() => `触屏${touchDirections().move}拖动`, '移动（手机 / 平板）'],
  ['自动', '武器会自动攻击附近的敌人'],
  ['1 / 2 / 3 / 4', '升级时按卡片序号选'],
  ['Q / 空格', '技能亮了就按'],
  ['B', '标题画面进入关卡选择'],
  ['Esc', '暂停 / 继续'],
  ['M', '静音开关'],
  ['F3', '显示性能信息'],
];

// v1.8.0：标题和说明共用撤离条件，首局先告诉玩家怎么走、怎么赢、怎么放技能。
const EVAC = '打倒关主，进绿圈守满 10 秒就能撤离';
const TIPS = [
  EVAC,
  '靠近虫群掉落的绿色经验石，经验条满了就能升级',
  '琥珀色精英会冲刺，击败后掉落回血宝箱',
];

/** 触屏版的操作说明（手机上没有键盘） */
const TOUCH_CONTROLS: readonly Control[] = [
  [() => `${touchDirections().move}按住拖动`, '移动（轻推慢走、推满快跑）'],
  ['自动', '武器会自动攻击附近的敌人'],
  ['点按卡片', '升级时选择强化'],
  [() => `${touchDirections().skill}技能`, '亮了就按'],
  ['点右上暂停', '点「继续游戏」回来'],
];

/** 右下角操作速览（参考 .m-legend），每行若干 [键帽..., 说明] */
const LEGEND: readonly (readonly [readonly string[], string])[][] = [
  [
    [['W', 'A', 'S', 'D'], '移动'],
    [['1', '2', '3', '4'], '选择强化'],
  ],
  [
    [['Esc'], '暂停'],
    [['M'], '静音'],
    [['Q / 空格'], '技能'],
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

const MENU_W = 340;
/** 标题菜单项数（排版用） */

/**
 * 标题画面：电影标题卡式排版。
 * 上下黑边 + 左侧/底部渐变压暗，文字压在左下角，右侧留给缓慢环绕的虫群剪影。
 */
export class TitleScreen {
  private heroHalo: HTMLCanvasElement | null = null;

  private drawHeroHalo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, alpha: number): void {
    if (!this.heroHalo) {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const g = c.getContext('2d');
      if (!g) return;
      const grad = g.createRadialGradient(128, 128, 10, 128, 128, 128);
      grad.addColorStop(0, 'rgba(255,173,72,0.22)');
      grad.addColorStop(1, 'rgba(255,173,72,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
      this.heroHalo = c;
    }
    const r = size * 0.62;
    ctx.save();
    ctx.globalAlpha = alpha * 0.9;
    ctx.drawImage(this.heroHalo, x - r, y - r, 2 * r, 2 * r);
    ctx.restore();
  }

  /** v1.0.6（Codex 第 8 节）：一个大入口 + 三个次入口 + 操作说明小链接；不再五个等权菜单项 */
  private readonly primary: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly subs: Rect[] = [
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 0 },
    { x: 0, y: 0, w: 0, h: 0 },
  ];
  // v1.8.0：静音和改装、余额优先固定在顶行，窄矮屏的装饰性版号给控件让位。
  muted = false;
  private muteRect: Rect = { x: 0, y: 0, w: MIN_TOUCH, h: MIN_TOUCH };
  private readonly helpRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly SUB_LABELS: readonly [string, string][] = [
    ['关卡', '选择战场'],
    ['主角', '换人'],
    ['仓库', '存档'],
  ];
  /** 当前选中的主角（由 main 每帧写入，用于主按钮和立绘） */
  heroId = 'survivor';
  heroName = '幸存者';
  /** v1.1.0 主按钮右侧的出击对象：默认「以幸存者出击」；设了关卡名则显示「第 N 关 · 名字 · 难度」 */
  levelLabel = '';
  locked = false;
  private hover: 'primary' | 'sub' | 'help' | null = null;
  private hoverSub = -1;
  private showHelp = false;
  /** 触屏设备：隐藏键帽提示与键位速览，操作说明换成触屏版（跟随 input.showKeyHints） */
  private touch = false;
  /** 说明面板滑入进度 0~1 */
  private helpK = 0;
  // v1.8.0：说明页固定标题和关闭键，正文单独滚动。
  private helpScroll = 0;
  private helpMax = 0;
  private closeRect: Rect = { x: 0, y: 0, w: MIN_TOUCH, h: MIN_TOUCH };
  private baseRect: Rect | null = null;
  // v1.8.0：读档、结算、改装都换整份记录，同一份的更新和绘制共用余额及可买状态。
  private wallet: Records | null = null;
  private creditText = '';
  private canBuy = false;
  private firstRun = true;
  private time = 0;

  update(dt: number, input: Input, w: number, h: number, records: Records): TitleAction | null {
    this.time += dt;
    this.touch = !input.showKeyHints;
    const closing = !this.showHelp && this.helpK > 0;
    this.helpK = clamp(this.helpK + (this.showHelp ? dt : -dt) * 5, 0, 1);
    if (this.showHelp) {
      this.helpScroll = clamp(this.helpScroll + input.wheelY - input.dragDY
        + (input.pressedAny('ArrowDown', 'PageDown') ? 100 : 0)
        - (input.pressedAny('ArrowUp', 'PageUp') ? 100 : 0), 0, this.helpMax);
      if (input.pressedAny('Escape', 'Enter', 'Space', 'Backspace') || input.consumeClick()) {
        input.cancelPendingTouch();
        this.showHelp = false;
      }
      return null;
    }
    // v1.8.0：以按下时能看到的上一帧为准，退场刚好结束这一帧也要作废未抬起的手指。
    if (closing) { input.cancelPendingTouch(); return null; }
    this.layout(w, h, records);
    // 专门键：B 直达关卡，C 直达选择主角，S 存档，H/? 操作说明
    if (input.pressedAny('KeyB')) return 'level';
    if (input.pressedAny('KeyC')) return 'character';
    if (input.pressedAny('KeyS')) return 'save';
    if (input.pressedAny('KeyH', 'Slash')) {
      input.clearClicks();
      this.helpScroll = 0;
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
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return this.locked ? null : 'start';
    const click = input.consumeClick();
    if (click) {
      if (contains(this.muteRect, click)) return 'mute';
      if (this.baseRect && contains(this.baseRect, click)) return 'base';
      if (contains(this.primary, click)) return this.locked ? null : 'start';
      const si = this.subs.findIndex((r) => contains(r, click));
      if (si === 0) return 'level';
      if (si === 1) return 'character';
      if (si === 2) return 'save';
      if (contains(this.helpRect, click)) {
        input.clearClicks();
        this.helpScroll = 0;
        this.showHelp = true;
      }
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, records: Records, futureSave = false): void {
    const L = this.layout(w, h, records);
    // v1.8.0：矮屏优先保留菜单和一行只读提示，在标题下给提示的琥珀短条留出间距。
    if (futureSave && h < 520) {
      L.premiseY = L.menuY - 20;
      L.titleY = L.premiseY - 32 - L.titleSize / 2;
    }
    // 入场：黑边先滑入，文字随后淡入
    const intro = clamp((this.time - 0.15) / 0.8, 0, 1);

    this.drawKeyArt(ctx, w, h, intro);
    this.drawScrim(ctx, w, h);
    this.drawBars(ctx, w, h, L.bars);

    this.drawMute(ctx, intro);
    if (L.eyebrowY - 12 >= this.muteRect.y + MIN_TOUCH) this.drawEyebrow(ctx, L, w, h, intro);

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
    if (h >= 520) drawText(ctx, 'EMBER SWARM', L.left, L.subY, {
      size: Math.round(L.titleSize * 0.22),
      weight: 600,
      spacing: 0.42,
      align: 'left',
      color: TOKENS.signal,
      alpha: intro,
      shadow: true,
    });

    // v1.8.0：本机存档较新时，出发前优先提示去仓库保留原件。
    if (futureSave) {
      const premiseW = Math.min(520, w - L.left * 2);
      drawRule(ctx, L.left, L.premiseY - 22, premiseW, rgba(TOKENS.bone, 0.2), intro);
      ctx.save();
      ctx.globalAlpha = intro;
      ctx.fillStyle = TOKENS.signal;
      ctx.fillRect(L.left, L.premiseY - 24, 72, 3);
      ctx.restore();
      const premise = '新版存档只读，请更新游戏。仓库可导出原文。';
      drawText(ctx, premise, L.left, L.premiseY, fitTextStyle(ctx, premise, premiseW, {
        size: clamp(w * 0.0155, 15, 20),
        weight: 500,
        spacing: 0.03,
        align: 'left',
        color: rgba(TOKENS.bone, 0.9),
        alpha: intro,
        shadow: true,
      }, 11));
    } else {
      this.drawGuide(ctx, L, w, h, intro);
    }

    this.drawMenu(ctx, w, L, intro);

    // 右上角（黑边下方）：持有信用点
    const creditText = futureSave ? '—' : this.creditText;
    const cs = { size: 13, weight: 700, mono: true, align: 'right', color: TOKENS.signal, alpha: intro } as const;
    const cr = w < 640 ? w - PAGE_SIDE : w - Math.max(24, w * 0.045);
    const cy = L.bars + 26;
    if (this.baseRect) drawActionButton(ctx, this.baseRect, '改装', 'secondary', intro, { size: 14, spacing: 0 });
    drawText(ctx, creditText, cr, cy, cs);
    drawCreditIcon(ctx, cr - measureText(ctx, creditText, cs) - 12, cy, 7, TOKENS.signal, intro);
    if (!this.baseRect || creditText.length <= 8) drawText(ctx, '信用点', cr - measureText(ctx, creditText, cs) - 26, cy, { size: TYPE.note, weight: 600, spacing: 0.16, align: 'right', color: TOKENS.steel, alpha: intro });

    const narrow = w < 640;
    const note = narrow
      ? `最佳存活 ${formatTime(records.bestTime)} · 最多击杀 ${records.bestKills}`
      : `最佳存活 ${formatTime(records.bestTime)} · 最多击杀 ${records.bestKills} · 共 ${records.runs} 局`;
    if (!this.firstRun && h >= 520) drawText(ctx, note, L.left, L.noteY, { size: TYPE.note, mono: true, spacing: 0.04, align: 'left', color: TOKENS.steel, alpha: intro });
    if (!narrow && h >= 520) {
      // 桌面右下角有键位说明时，脚注上移一行，避免叠字
      const legend = !this.touch && w >= 1000 && h >= 560;
      drawText(ctx, '概念美术与图标 · AI 生成', w - Math.max(24, w * 0.045), legend ? h - L.bars - 84 : L.noteY, { size: TYPE.note, mono: true, spacing: 0.08, align: 'right', color: TOKENS.steel, alpha: intro * 0.85 });
    }

    if (!this.touch && w >= 1000 && h >= 560) this.drawLegend(ctx, w, h - L.bars - 28, intro * (1 - this.helpK));
    if (this.helpK > 0) this.drawHelp(ctx, w, h, L.bars);
  }

  // v1.8.0：沿用暂停页的扬声器和按下态。
  private drawMute(ctx: CanvasRenderingContext2D, intro: number): void {
    const r = this.muteRect;
    const pressed = isPressed(r);
    drawEmberButton(ctx, r, 'secondary', intro, { pressed });
    drawSpeakerIcon(ctx, r.x + 22, r.y + 22 + Number(pressed), 9, this.muted, this.muted ? TOKENS.alarm : TOKENS.bone, intro);
  }

  private drawEyebrow(ctx: CanvasRenderingContext2D, L: TitleLayout, w: number, h: number, intro: number): void {
    const eyebrow: TextStyle = { size: TYPE.body, weight: 600, spacing: 0.24, align: 'left', color: TOKENS.bone, alpha: intro, shadow: true };
    let x = L.left;
    // 版本号角标：描边（实底琥珀只留给稀有度与「已选中」）
    x += drawTag(ctx, VERSION, x, L.eyebrowY, { size: 11, bg: TOKENS.steel, variant: 'outline', h: TAG_H, mono: true, alpha: intro }) + 14;
    if (h >= 520 || w >= 520) drawText(ctx, '第七避难所', x, L.eyebrowY, eyebrow);
    x += measureText(ctx, '第七避难所', eyebrow) + 14;
    if (w > 560 && h >= 520) drawText(ctx, '余烬纪元 · 第 47 夜 · 03:12', x, L.eyebrowY, { ...eyebrow, color: TOKENS.boneDim });
  }

  // v1.8.0：固定余额和菜单，再排首局三行。矮屏收起陪衬英文、分隔线和战绩。
  private drawGuide(ctx: CanvasRenderingContext2D, L: TitleLayout, w: number, h: number, alpha: number): void {
    const width = Math.min(520, w - L.left * 2);
    if (h >= 520) {
      drawRule(ctx, L.left, L.premiseY - 19, width, rgba(TOKENS.bone, 0.2), alpha);
      drawRule(ctx, L.left, L.premiseY - 19, 72, TOKENS.signal, alpha);
    }
    const lines = this.firstRun ? [
      this.touch ? `${touchDirections().move}拖动移动 · 武器自动攻击` : 'WASD 或方向键移动 · 武器自动攻击',
      EVAC,
      this.touch ? `${touchDirections().skill}技能亮了就按` : '技能亮了按 Q 或空格',
    ] : ['虫巢一关一关打出去。守住信号，肃清五片巢群。'];
    lines.forEach((line, i) => drawText(ctx, line, L.left, L.premiseY + i * (h < 520 ? 18 : 23),
      fitTextStyle(ctx, line, width, { size: h < 520 ? 14 : 16, weight: 600, align: 'left',
        color: i === 1 ? TOKENS.signal : TOKENS.bone, alpha, shadow: true }, 11)));
  }

  private layout(w: number, h: number, records: Records): TitleLayout {
    this.firstRun = records.runs === 0;
    const narrow = w < 640;
    // 竖屏手机不画电影黑边（上下各 46px 占了 11% 屏高），原画铺满；桌面保留
    const compact = h < 520;
    const bars = h > w || compact ? 0 : clamp(h * 0.055, 14, 52);
    const left = narrow ? PAGE_SIDE : Math.max(24, w * 0.055);
    const titleSize = compact ? Math.min(48, Math.round(h * 0.1)) : Math.round(clamp(Math.min(w * 0.11, (h - bars * 2 - 360) * 0.38), 40, 148));
    const noteY = h - bars - clamp(h * 0.045, 16, 52);
    const menuY = compact ? h - 152 : noteY - 182;
    const premiseY = menuY - (compact ? 17 : 28) - (this.firstRun ? (compact ? 36 : 46) : 0);
    const subY = premiseY - 48;
    const titleY = compact ? premiseY - 16 - titleSize / 2 : subY - titleSize * 0.64;
    const eyebrowY = compact ? 26 : titleY - titleSize * 0.5 - 18;
    // 旧档沿用树上的真实价格和前置，余额非零未必有能买的节点。
    if (this.wallet !== records) {
      this.wallet = records;
      this.creditText = records.credits.toLocaleString('en-US');
      this.canBuy = records.credits > 0 && BASE_NODE_IDS.some(id => {
        const price = baseNodePrice(id, records.base[id]);
        return price !== null && records.credits >= price && basePrereqMet(id, records.base);
      });
    }
    const cr = narrow ? w - PAGE_SIDE : w - Math.max(24, w * 0.045);
    this.muteRect.x = left;
    this.muteRect.y = bars + 4;
    const creditSpace = Math.min(142, 82 + this.creditText.length * 8);
    this.baseRect = this.canBuy ? { x: cr - creditSpace - 64, y: bars + 4, w: 64, h: MIN_TOUCH } : null;

    // 同步按钮矩形（确保 update 与 draw 矩形严格一致）
    const mw = narrow ? w - PAGE_SIDE * 2 : MENU_W;
    const ph = compact ? 52 : 56;
    const sy = menuY + ph + (compact ? 4 : 12);
    const gap = 8;
    const sw = (mw - gap * 2) / 3;
    this.primary.x = left; this.primary.y = menuY; this.primary.w = mw; this.primary.h = ph;
    for (let i = 0; i < this.subs.length; i++) {
      const r = this.subs[i] as Rect;
      r.x = left + i * (sw + gap); r.y = sy; r.w = sw; r.h = 48;
    }
    this.helpRect.x = left; this.helpRect.y = sy + 48 + 4; this.helpRect.w = 156; this.helpRect.h = MIN_TOUCH;

    return { left, bars, titleSize, eyebrowY, titleY, subY, premiseY, menuY, noteY };
  }

  /** 菜单区：实心琥珀主按钮（唯一主 CTA）+ 三个描边次入口 + 操作说明链接 */
  private drawMenu(ctx: CanvasRenderingContext2D, w: number, L: TitleLayout, intro: number): void {
    const narrow = w < 640;
    const mw = this.primary.w;
    const x = this.primary.x;
    const ph = this.primary.h;
    const py = this.primary.y;
    const heroReady = heroSpriteReady(this.heroId);
    // 桌面宽屏保留右侧主角立绘；手机竖屏去掉悬浮在火狼背上的重复立绘（留给原画与主按钮内小立绘）
    if (!narrow && heroReady && L.eyebrowY > 50 && w >= 800) {
      const heroSize = clamp(Math.min(py + 28 - L.bars - 16, py + 28 - (L.eyebrowY + 18)), 96, 220);
      const titleW = measureText(ctx, '余烬虫群', { size: L.titleSize, weight: 900, spacing: 0.08, align: 'left', color: TOKENS.bone });
      const hx = Math.min(Math.max(x + mw + 56 + heroSize / 2, L.left + titleW + heroSize / 2 + 16), w - heroSize / 2 - 12);
      const hy = py + 28 - heroSize / 2;
      this.drawHeroHalo(ctx, hx, hy, heroSize, intro);
      // 缓慢呼吸浮动
      drawHeroSprite(ctx, this.heroId, hx, hy + Math.sin(this.time * 1.6) * 4, heroSize, HERO_PORTRAIT_FRAME, 0);
      drawText(ctx, this.heroName, hx, hy + heroSize / 2 + 14, { size: 12, weight: 700, spacing: 0.16, align: 'center', color: TOKENS.bone, alpha: intro, shadow: true });
    }

    // 主按钮（琥珀实底 + 按下态下沉 1px）
    if (this.locked) {
      drawActionButton(ctx, this.primary, this.levelLabel, 'disabled', intro);
      return this.drawSecondary(ctx, x, intro);
    }
    const pPressed = isPressed(this.primary);
    const pDy = pPressed ? 1 : 0;
    drawEmberButton(ctx, this.primary, 'primary', intro, { cut: 12, pressed: pPressed, hovered: this.hover === 'primary' });
    if (heroReady) drawHeroSprite(ctx, this.heroId, x + 32, py + ph / 2 - 2 + pDy, 44, HERO_PORTRAIT_FRAME, 0);
    const titleStartX = x + (heroReady ? 60 : 20);
    const mainStyle = { size: narrow ? 17 : 18, weight: 800, spacing: 0.14, align: 'left', color: TOKENS.ink, alpha: intro } as const;
    const main = this.firstRun ? '立即开战' : '出发前准备';
    const mainW = measureText(ctx, main, mainStyle);
    const subLabel = this.levelLabel || `以${this.heroName}出击`;
    const subMaxW = Math.max(80, x + mw - 14 - (titleStartX + mainW + 12));
    const stack = measureText(ctx, subLabel, { size: 11, weight: 700, spacing: 0.06 }) > subMaxW;
    drawText(ctx, main, titleStartX, py + ph / 2 + 1 + pDy - (stack ? 9 : 0), mainStyle);
    drawText(
      ctx,
      subLabel,
      stack ? titleStartX : x + mw - 14,
      py + ph / 2 + 1 + pDy + (stack ? 11 : 0),
      fitTextStyle(ctx, subLabel, stack ? x + mw - 12 - titleStartX : subMaxW, { size: 12, weight: 700, spacing: 0.06, align: stack ? 'left' : 'right', color: 'rgba(24,20,16,0.78)', alpha: intro }, 10.5),
    );

    this.drawSecondary(ctx, x, intro);
  }

  private drawSecondary(ctx: CanvasRenderingContext2D, x: number, intro: number): void {
    // 三个次入口：描边变体 + 按下态 + 副标 11px
    this.SUB_LABELS.forEach(([label, sub], i) => {
      const r = this.subs[i] as Rect;
      const hov = this.hoverSub === i;
      const down = isPressed(r);
      const dy = down ? 1 : 0;
      drawEmberButton(ctx, r, 'secondary', intro, { cut: 8, pressed: down, hovered: hov });
      drawText(ctx, label, r.x + r.w / 2, r.y + 18 + dy, { size: 14, weight: 800, spacing: 0.14, align: 'center', color: hov ? TOKENS.bone : rgba(TOKENS.bone, 0.92), alpha: intro });
      drawText(ctx, sub, r.x + r.w / 2, r.y + 36 + dy, { size: TYPE.note, weight: 500, spacing: 0.06, align: 'center', color: TOKENS.steel, alpha: intro });
    });

    // 操作说明小链接：44px 高热区，不与上方次按钮重叠
    const helpDown = isPressed(this.helpRect);
    drawText(ctx, `${this.hover === 'help' || helpDown ? '▸ ' : ''}操作说明${this.touch ? '' : '（H）'}`, x + 2, this.helpRect.y + this.helpRect.h / 2 + (helpDown ? 1 : 0), {
      size: 12,
      weight: 600,
      spacing: 0.12,
      align: 'left',
      color: this.hover === 'help' || helpDown ? TOKENS.signal : TOKENS.steel,
      alpha: intro,
    });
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
    if (typeof Image === 'undefined') return;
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
    this.closeRect = { x: px + pw - 56, y: top + 6, w: MIN_TOUCH, h: MIN_TOUCH };
    // 保留点击任意处返回，右上始终画出明确的出口。
    drawEmberButton(ctx, this.closeRect, 'secondary', k, { cut: 6 });
    drawText(ctx, '关闭', this.closeRect.x + 22, top + 28, { size: 14, weight: 700, color: TOKENS.bone });

    const controls = this.touch ? TOUCH_CONTROLS : CONTROLS;
    // v1.8.0：首局用战斗里的精英贴图，换行时给整条说明留出图位。
    const tips = TIPS.flatMap((t, i) => {
      const elite = this.firstRun && i === 2;
      const lines = wrapText(ctx, t, iw - (elite ? 38 : 12), 13);
      const rows = elite && lines.length > 1 ? t.split(/(?<=，)/) : lines;
      return rows.map((text, row) => ({ text, elite, row }));
    });
    const y0 = top + 60;
    const viewH = ph - 100;
    const tipsTop = 62 + controls.length * 34;
    this.helpMax = Math.max(0, tipsTop + tips.length * 24 + 28 - viewH);
    this.helpScroll = clamp(this.helpScroll, 0, this.helpMax);
    const start = y0 - this.helpScroll;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, y0, pw, viewH);
    ctx.clip();
    const heading = { size: 12, weight: 700, align: 'left', color: TOKENS.signal } as const;
    drawText(ctx, this.touch ? '触屏操作' : '键位', ix, start + 18, heading);
    controls.forEach(([label, desc], i) => {
      const key = typeof label === 'string' ? label : label();
      const y = start + 48 + i * 34;
      const style = { size: 12, weight: 500, align: 'left', color: TOKENS.steel } as const;
      drawText(ctx, key, ix, y, style);
      drawText(ctx, desc, ix + iw, y, fitTextStyle(ctx, desc, iw - measureText(ctx, key, style) - 8,
        { size: 13, align: 'right', color: TOKENS.bone }, 11));
      drawRule(ctx, ix, y + 17, iw);
    });
    drawText(ctx, '生存要点', ix, start + tipsTop, heading);
    tips.forEach(({ text, elite, row }, i) => {
      const y = start + tipsTop + 28 + i * 24;
      const icon = elite && !row && loadImage(`${import.meta.env.BASE_URL}sprites/elite.webp`);
      if (icon) ctx.drawImage(icon, ix, y - 12, 24, 24);
      drawText(ctx, text, ix + (elite ? 26 : 0), y, { size: 13, align: 'left', color: TOKENS.bone });
    });
    ctx.restore();
    const more = this.helpScroll < this.helpMax ? (this.touch ? '上推查看更多 · ' : '向下滚动 · ') : '';
    drawText(ctx, more + (this.touch ? '点击任意处返回' : '按 Esc 或点击返回'), ix, top + ph - 20, { size: 12, align: 'left', color: TOKENS.boneDim });
  }
}
