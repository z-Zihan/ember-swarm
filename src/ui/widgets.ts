import type { Vec2 } from '../game/math';
import type { Input } from '../systems/Input';
import { ASSET, drawCover, loadImage } from '../render/assets';
import { glowSprite } from '../render/glow';
import { mix, MONO_FONT, PALETTE, rgba, TOKENS, UI_FONT } from '../render/color';
import { drawBoltIcon, drawLockIcon } from './icons';

/**
 * UI 通用组件与绘制工具（全部在屏幕空间、CSS 像素下工作）。
 * 视觉语言（v1.7.0 改版）：「篝火边的深色玻璃」——圆角深色面板 + 柔和的琥珀主色 + 大字层级。
 *
 * 统一规范：
 * - 字号四档 TYPE：标题 30 / 卡标题 19 / 正文 14 / 注脚 12；
 * - 角标高 22、圆角 6（TAG_H / TAG_RADIUS）；实底仅用于稀有度与「已选中」，其余为无边框的柔和深色小胶囊；
 * - 形状：按钮圆角 10、面板圆角 12、页签圆角 9、角标圆角 6；不再使用斜切角与 0px 直角；
 * - 按钮四变体：primary（琥珀实底 + 柔光，一屏唯一）/ secondary（半透明深底 + 细描边）/ danger（红色描边警示）/ disabled（哑光灰）+ 按下态；
 * - 主按钮的柔光用预渲染贴图，不在每帧调用 shadowBlur（手机上每次都会触发独立的高斯模糊）；
 * - 子页返回统一左上角 76×44（backRectFor + drawBackButton + drawPageHeader），触区 ≥ MIN_TOUCH(44pt)。
 * HUD 是局内覆盖层（整体随手机缩一档），仍用紧凑角标，不走这里的固定高度。
 */

/** 字号四档 */
export const TYPE = { title: 30, cardTitle: 19, body: 14, note: 12 } as const;
/** 角标高度与圆角 */
export const TAG_H = 22;
const TAG_RADIUS = 6;
/** 触区最小边长（pt） */
export const MIN_TOUCH = 44;
/** 手机竖屏标准左右边距（全站对齐） */
export const PAGE_SIDE = 14;

/** v1.7.8 快速选卡：暂停页与选卡页共用偏好，首次使用时才读存储。 */
const QUICK_PICK_KEY = 'ember.quickPick';
let quickPick: boolean | undefined;

export function quickPickEnabled(): boolean {
  if (quickPick === undefined) {
    try {
      // v1.7.10 触屏首次选卡默认点一次即选；存过「关」仍走确认键。
      const saved = localStorage.getItem(QUICK_PICK_KEY);
      quickPick = saved === null || saved === '1';
    } catch {
      quickPick = true;
    }
  }
  return quickPick;
}

export function toggleQuickPick(): void {
  quickPick = !quickPickEnabled();
  try {
    localStorage.setItem(QUICK_PICK_KEY, quickPick ? '1' : '0');
  } catch {
    // 存储不可写时，本次页面内仍按刚选的模式操作。
  }
}

/** 当前按住的屏幕坐标（由 main.ts 每帧从 input.pointerDown 同步，供全站按钮立即反馈按下态） */
let currentPointerDown: Vec2 | null = null;
export function setPointerDown(p: Vec2 | null): void {
  currentPointerDown = p;
}

/** 判定按钮当前是否处于按住状态（scale 用于 PauseMenu / GameOverScreen 的横屏矮屏缩放坐标系） */
export function isPressed(r: Rect, scale = 1): boolean {
  const p = currentPointerDown;
  if (!p) return false;
  const pt = scale === 1 ? p : { x: p.x / scale, y: p.y / scale };
  return contains(r, pt);
}

/** 子页返回按钮的矩形：全端统一左上角 76×44（x=14, y=8..52，触区 ≥ MIN_TOUCH） */
export function backRectFor(_w?: number): Rect {
  return { x: PAGE_SIDE, y: 8, w: 76, h: MIN_TOUCH };
}

/** 圆角矩形路径：inset 为向内收缩的像素（填充用 0，描边用 0.5 让 1px 线压满物理像素） */
export function roundPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, inset = 0): void {
  const X = x + inset;
  const Y = y + inset;
  const W = w - inset * 2;
  const H = h - inset * 2;
  const k = Math.max(0, Math.min(r, W / 2, H / 2));
  ctx.beginPath();
  ctx.moveTo(X + k, Y);
  ctx.lineTo(X + W - k, Y);
  ctx.quadraticCurveTo(X + W, Y, X + W, Y + k);
  ctx.lineTo(X + W, Y + H - k);
  ctx.quadraticCurveTo(X + W, Y + H, X + W - k, Y + H);
  ctx.lineTo(X + k, Y + H);
  ctx.quadraticCurveTo(X, Y + H, X, Y + H - k);
  ctx.lineTo(X, Y + k);
  ctx.quadraticCurveTo(X, Y, X + k, Y);
  ctx.closePath();
}

/** 圆角矩形路径（1px 描边落在半像素上，仅用于角标 TAG_RADIUS=2） */
function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const X = Math.round(x) + 0.5;
  const Y = Math.round(y) + 0.5;
  const W = Math.round(w) - 1;
  const H = Math.round(h) - 1;
  const k = Math.min(r, W / 2, H / 2);
  ctx.beginPath();
  ctx.moveTo(X + k, Y);
  ctx.lineTo(X + W - k, Y);
  ctx.quadraticCurveTo(X + W, Y, X + W, Y + k);
  ctx.lineTo(X + W, Y + H - k);
  ctx.quadraticCurveTo(X + W, Y + H, X + W - k, Y + H);
  ctx.lineTo(X + k, Y + H);
  ctx.quadraticCurveTo(X, Y + H, X, Y + H - k);
  ctx.lineTo(X, Y + k);
  ctx.quadraticCurveTo(X, Y, X + k, Y);
  ctx.closePath();
}

/** 子页返回按钮：锻造黑曜徽章 +「返回」，触区仍是 76×44 */
export function drawBackButton(ctx: CanvasRenderingContext2D, r: Rect, alpha = 1, pressed?: boolean): void {
  const down = pressed ?? isPressed(r);
  const dy = down ? 1 : 0;
  const cx = Math.round(r.x) + 18;
  const cy = Math.round(r.y) + r.h / 2 + dy;
  const box = 34;
  const bx = cx - box / 2;
  const by = cy - box / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  // 锻造黑曜胶囊底框（把图标与文字收成统一视觉按钮）
  roundPath(ctx, r.x, r.y + dy, r.w, r.h, 10);
  const pillGrad = ctx.createLinearGradient(0, r.y + dy, 0, r.y + r.h + dy);
  pillGrad.addColorStop(0, down ? '#1a1d27' : '#222533');
  pillGrad.addColorStop(1, down ? '#11131a' : '#151720');
  ctx.fillStyle = pillGrad;
  ctx.fill();
  ctx.strokeStyle = down ? rgba(TOKENS.signal, 0.55) : rgba('#ffe0b8', 0.22);
  ctx.lineWidth = 1;
  ctx.stroke();
  // 顶部 1px 金属高光
  ctx.save();
  roundPath(ctx, r.x, r.y + dy, r.w, r.h, 10);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,240,220,0.14)';
  ctx.fillRect(r.x, r.y + dy, r.w, 1);
  ctx.restore();

  // 左侧圆角黑曜箭头槽
  roundPath(ctx, bx, by, box, box, 8);
  ctx.fillStyle = down ? rgba(TOKENS.signal, 0.2) : rgba('#0b0c11', 0.55);
  ctx.fill();
  ctx.strokeStyle = down ? rgba(TOKENS.signal, 0.65) : rgba('#ffe0b8', 0.16);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // 左箭头（2px 锐利折线）
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = down ? TOKENS.signalHot : TOKENS.bone;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + 2, cy - 5);
  ctx.lineTo(cx - 3.5, cy);
  ctx.lineTo(cx + 2, cy + 5);
  ctx.stroke();
  ctx.restore();
  drawText(ctx, '返回', cx + 28, cy + 0.5, { size: 13.5, weight: 700, spacing: 0.06, align: 'left', color: down ? TOKENS.signalHot : TOKENS.bone, alpha });
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function contains(r: Rect, p: Vec2): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

// v1.8.0：基地和异变确认前先算还需滚多少。视口比整行矮时，优先完整露出行尾的操作键。
export const CONFIRM_KEYS = ['Enter', 'Space', 'NumpadEnter'] as const;
export function revealOffset(row: Rect, view: Rect): number {
  const bottom = row.y + row.h - (view.y + view.h);
  if (row.h > view.h || bottom > 0) return bottom;
  return Math.min(0, row.y - view.y);
}

export interface TextStyle {
  size: number;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  weight?: 'normal' | 'bold' | number;
  /** 等宽数字字体 */
  mono?: boolean;
  /** 字距（em），标签类文字通常 0.2~0.35 */
  spacing?: number;
  /** 投影：深底上的细字用柔和黑影提高可读性 */
  shadow?: boolean;
  /** 辉光颜色；UI 文字数量少，可以直接用 shadowBlur */
  glow?: string;
  glowBlur?: number;
  alpha?: number;
}

/** 字体串缓存：weight → mono → size → css 串（HUD 每帧几十次 drawText/measureText，不再每次拼接） */
const fontCache = new Map<string | number, Map<boolean, Map<number, string>>>();
/** 字距串缓存：像素值 → css 串 */
const spacingCache = new Map<number, string>();
/** 缓存条目上限：警报横幅入场时字距/字号连续变化，超过即整表清空，防止无界增长 */
const CSS_CACHE_LIMIT = 256;
let fontCacheEntries = 0;

/** 文字缩放系数：手机游戏内 HUD 用（菜单/卡片不缩，保证可读）；由 HUD.draw 进入时设置、离开时恢复 */
let fontScale = 1;
// v1.8.0：角标、折行和字距共用一次换算。字号下限只在战斗 HUD 内生效。
let fontFloor = 0;
export function setFontScale(v: number, floor = 0): void {
  fontScale = v;
  fontFloor = floor;
}

function fontPixels(size: number): number {
  return Math.max(fontFloor, Math.round(size * fontScale * 10) / 10);
}

function fontCss(s: TextStyle): string {
  const weight = s.weight ?? 'normal';
  const mono = s.mono === true;
  const size = fontPixels(s.size);
  let byMono = fontCache.get(weight);
  if (!byMono) {
    byMono = new Map();
    fontCache.set(weight, byMono);
  }
  let bySize = byMono.get(mono);
  if (!bySize) {
    bySize = new Map();
    byMono.set(mono, bySize);
  }
  let css = bySize.get(size);
  if (css === undefined) {
    css = `${weight} ${size}px ${mono ? MONO_FONT : UI_FONT}`;
    if (++fontCacheEntries > CSS_CACHE_LIMIT) {
      // 清空后当前这条仍写回刚取到的 bySize（它已脱离缓存，下次重建）
      fontCache.clear();
      fontCacheEntries = 0;
    }
    bySize.set(size, css);
  }
  return css;
}

/**
 * 设置字体与字距；返回字距像素值，供对齐补偿。
 * - font：缓存串直接赋值（浏览器对"与当前串相同"的赋值有快速路径；读回 ctx.font 做比较反而更贵，实测）
 * - 字距显式设置，避免调用方已有字距污染绘制或测宽。
 */
function applyFont(ctx: CanvasRenderingContext2D, s: TextStyle): number {
  ctx.font = fontCss(s);
  const px = (s.spacing ?? 0) * fontPixels(s.size);
  if (px !== 0) {
    let css = spacingCache.get(px);
    if (css === undefined) {
      css = `${px}px`;
      if (spacingCache.size >= CSS_CACHE_LIMIT) spacingCache.clear();
      spacingCache.set(px, css);
    }
    ctx.letterSpacing = css;
  } else ctx.letterSpacing = '0px';
  return px;
}

/** measureText 宽度缓存（上限 512，满时清空，消除手机 HUD 每帧重复测字） */
const measureCache = new Map<string, number>();
const MEASURE_CACHE_LIMIT = 512;
/** wrapText 结果缓存（上限 256，满时清空） */
const wrapCache = new Map<string, string[]>();
const WRAP_CACHE_LIMIT = 256;
/** 中文避头标点与自然停顿标点（模块级只建一次，避免 wrapText 每次重建 Set） */
const NO_LINE_START = new Set(['.', ',', ':', ';', '!', '?', '，', '。', '：', '；', '！', '？', '、', '）', '」', '』', '”', '’', '%']);
const BREAK_AFTER = new Set(['，', '、', '；', '：', '。']);
const WORD_CHAR_RE = /[0-9A-Za-z.%+×:→/]/;

export function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, s: TextStyle): void {
  ctx.save();
  const sp = applyFont(ctx, s);
  const align = s.align ?? 'center';
  ctx.textAlign = align;
  ctx.textBaseline = s.baseline ?? 'middle';
  const baseAlpha = s.alpha ?? 1;
  ctx.globalAlpha = baseAlpha;
  // 字距会在末字后多留一段空白，居中/右对齐时补回去（同参考里的 margin-right: -.24em）
  const dx = align === 'center' ? sp / 2 : align === 'right' || align === 'end' ? sp : 0;
  // 低频大标题（glow）保留柔光；高频文本投影（shadow，HUD 每帧几十次）用 1px 偏移深墨实底避免高频 shadowBlur
  if (s.glow) {
    ctx.shadowColor = s.glow;
    ctx.shadowBlur = s.glowBlur ?? 16;
  } else if (s.shadow) {
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.fillText(text, x + dx, y + 1);
  }
  ctx.fillStyle = s.color ?? PALETTE.text;
  ctx.fillText(text, x + dx, y);
  ctx.restore();
}

// v1.8.0：界面试排与实画共用字体、字距补偿和基线，计入字形越界和下移一像素的投影。
export function textBounds(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, style: TextStyle): Rect {
  ctx.save();
  const spacing = applyFont(ctx, style);
  const align = style.align ?? 'center';
  ctx.textAlign = align;
  ctx.textBaseline = style.baseline ?? 'middle';
  const m = ctx.measureText(text);
  ctx.restore();
  const fraction = align === 'center' ? 0.5 : align === 'right' || align === 'end' ? 1 : 0;
  const left = Math.max(m.actualBoundingBoxLeft ?? 0, m.width * fraction);
  const right = Math.max(m.actualBoundingBoxRight ?? 0, m.width * (1 - fraction));
  const ascent = m.actualBoundingBoxAscent ?? fontPixels(style.size) / 2;
  const descent = m.actualBoundingBoxDescent ?? fontPixels(style.size) / 2;
  return { x: x + spacing * fraction - left, y: y - ascent, w: left + right, h: ascent + descent + (style.shadow ? 1 : 0) };
}

/** 相对绘制基线的实测字形下沿。 */
export function textDescent(ctx: CanvasRenderingContext2D, text: string, style: TextStyle): number {
  ctx.save();
  applyFont(ctx, style);
  ctx.textBaseline = style.baseline ?? 'middle';
  const descent = ctx.measureText(text).actualBoundingBoxDescent;
  ctx.restore();
  return descent ?? style.size / 2;
}

/** 测量文字宽度（不含末尾字距） */
export function measureText(ctx: CanvasRenderingContext2D, text: string, s: TextStyle): number {
  if (!text) return 0;
  const font = fontCss(s);
  const sp = (s.spacing ?? 0) * fontPixels(s.size);
  const key = `${font}|${sp}|${text}`;
  const cached = measureCache.get(key);
  if (cached !== undefined) return cached;
  ctx.save();
  applyFont(ctx, s);
  const w = ctx.measureText(text).width - sp;
  ctx.restore();
  if (measureCache.size >= MEASURE_CACHE_LIMIT) measureCache.clear();
  measureCache.set(key, w);
  return w;
}

/**
 * 文字超宽时逐级缩小字号直到放得下（下限 minSize），返回可直接传给 drawText 的样式；
 * 不超宽时原样返回。用于「必须单行、不能换行」的说明文字（关卡规则、行尾提示）。
 */
export function fitTextStyle(ctx: CanvasRenderingContext2D, text: string, maxW: number, s: TextStyle, minSize = Math.max(10.5, s.size - 1.5)): TextStyle {
  let size = s.size;
  while (size > minSize && measureText(ctx, text, { ...s, size }) > maxW) size -= 0.5;
  return size === s.size ? s : { ...s, size };
}

/** 单行在最小字号仍放不下时省略，不拆开代理对。 */
export function ellipsize(ctx: CanvasRenderingContext2D, text: string, width: number, style: TextStyle): string {
  if (measureText(ctx, text, style) <= width) return text;
  if (measureText(ctx, '…', style) > width) return '';
  const chars = Array.from(text);
  while (chars.length && measureText(ctx, chars.join('') + '…', style) > width) chars.pop();
  return chars.join('') + '…';
}

/**
 * 按宽度自动换行（逐字切分，兼容中文）。
 * 数字 / 英文 / 单位连写的词（如 0.55s→0.50s、×1.8）不在中间断开：
 * 断点落在这种词里时，把整个词挪到下一行（词本身比一行还长时才照常逐字切）。
 */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  size: number,
  weight: 'normal' | 'bold' | number = 'normal',
): string[] {
  const scaled = fontPixels(size);
  const cacheKey = `${weight}|${scaled}|${maxWidth}|${text}`;
  const cached = wrapCache.get(cacheKey);
  if (cached) return cached.slice();
  ctx.save();
  ctx.font = `${weight} ${scaled}px ${UI_FONT}`;
  ctx.letterSpacing = '0px';
  const lines: string[] = [];
  let line = '';
  for (const ch of text) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxWidth && line) {
      if (NO_LINE_START.has(ch)) {
        // 标点跟着上一行；若上一行只有很少字符则把最后一个字一起带到下一行
        if ([...line].length > 1) {
          lines.push(next);
          line = '';
          continue;
        }
      } else if (WORD_CHAR_RE.test(ch) && WORD_CHAR_RE.test(line[line.length - 1] ?? '')) {
        // 断点落在连写的数字 / 单位里：回退到这个词的开头再断
        let j = line.length - 1;
        while (j > 0 && WORD_CHAR_RE.test(line[j - 1] ?? '')) j--;
        if (j > 0) {
          lines.push(line.slice(0, j));
          line = line.slice(j) + ch;
          continue;
        }
      } else {
        // 没有避头标点问题：若本行后半段（后 40%）有逗号 / 顿号等自然停顿，优先在那里断行，
        // 避免把「强化击退」这类短语从中间切开（如「…敌人，强 / 击退」）
        const cs = [...line];
        let bi = -1;
        for (let k = cs.length - 1; k >= Math.ceil(cs.length * 0.6); k--) {
          if (BREAK_AFTER.has(cs[k] ?? '')) {
            bi = k + 1;
            break;
          }
        }
        if (bi > 0) {
          lines.push(cs.slice(0, bi).join(''));
          line = cs.slice(bi).join('') + ch;
          continue;
        }
      }
      lines.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  ctx.restore();
  if (wrapCache.size >= WRAP_CACHE_LIMIT) wrapCache.clear();
  wrapCache.set(cacheKey, lines.slice());
  return lines;
}

/** 圆角：面板 12 / 按钮 10 / 页签 9 */
export const RADIUS = { panel: 12, button: 10, tab: 9 } as const;

/**
 * 锻造黑曜面板（Obsidian & Forged Ember）：
 * 深暖黑曜石渐变 + 剪裁顶边 1.2px 玻璃高光 + 剪裁左上角氛围辉光 + 底部阴影 + 精炼 1px 外框 + 四角细微铆钉高亮。
 * accent 传入非琥珀色时描边与氛围光染成该色；传 null 不染色。
 */
export function drawPanel(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  accent: string | null = TOKENS.signal,
  alpha = 1,
  fill = 0.93,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  const rad = RADIUS.panel;
  // 大面板保留柔和物理底影（小尺寸战斗卡片不加额外重叠圆角，确保 HUD 墨迹边界检测零冲突）
  if (r.h > 64) {
    roundPath(ctx, r.x, r.y + 3, r.w, r.h, rad);
    ctx.fillStyle = rgba('#030407', 0.55 * fill);
    ctx.fill();
  }

  roundPath(ctx, r.x, r.y, r.w, r.h, rad);
  const grad = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  if (grad) {
    grad.addColorStop(0, rgba('#222533', fill));
    grad.addColorStop(0.55, rgba('#161923', fill));
    grad.addColorStop(1, rgba('#101219', fill));
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = rgba('#181b24', fill);
  }
  ctx.fill();

  const tinted = !!accent && accent !== TOKENS.signal && /^#[0-9a-f]{6}$/i.test(accent);
  const glowHex = tinted ? (accent as string) : TOKENS.signal;

  // 剪裁内部光影层：左上角氛围辉光 + 顶部 1px 锻面高光 + 底部 1px 收口暗边
  if (r.h > 64) {
    ctx.save();
    roundPath(ctx, r.x, r.y, r.w, r.h, rad);
    ctx.clip();
    const amb = ctx.createRadialGradient(r.x + r.w * 0.16, r.y - r.h * 0.08, 4, r.x + r.w * 0.16, r.y, Math.max(r.w * 0.72, 160));
    if (amb) {
      amb.addColorStop(0, rgba(glowHex, tinted ? 0.16 : 0.08));
      amb.addColorStop(1, rgba(glowHex, 0));
      ctx.fillStyle = amb;
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    ctx.fillStyle = rgba('#ffe9c8', tinted ? 0.22 : 0.15);
    ctx.fillRect(r.x, r.y, r.w, 1);
    ctx.fillStyle = rgba('#000000', 0.42);
    ctx.fillRect(r.x, r.y + r.h - 1, r.w, 1);
    ctx.restore();
  }

  ctx.strokeStyle = tinted ? rgba(accent as string, 0.52) : rgba('#ffe5c2', 0.13);
  ctx.lineWidth = 1;
  roundPath(ctx, r.x, r.y, r.w, r.h, rad, 0.5);
  ctx.stroke();
  ctx.restore();
}

/**
 * 横屏矮屏（手机横过来，高 <520）时，把一张按「虚拟高度」设计的竖版面板整体等比缩小绘制：
 * 返回缩放系数 k（放得下时为 1）。调用方在 draw 里 ctx.scale(k,k) 并按虚拟尺寸布局，
 * 点击命中时把触点除以 k 即可。
 */
export const SHORT_H = 520;
export function shortScale(w: number, h: number, virtualH: number): number {
  if (h >= SHORT_H || w < 640) return 1;
  return Math.min(1, h / virtualH);
}

/** 按钮语义变体：主（琥珀实底，一屏唯一）/ 次（深底描边）/ 危险（警报红警示）/ 禁用（哑光灰，无亮条） */
export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'disabled';

export interface EmberButtonOpts {
  glow?: boolean;
  /** 左上斜切尺寸：小 6 / 常 10 / 大 12 */
  cut?: number;
  /** 是否按下（缺省自动按 isPressed(r) 判定，disabled 时恒为 false） */
  pressed?: boolean;
  /** 悬停 / 键盘聚焦高亮 */
  hovered?: boolean;
  /** 缩放坐标系（用于 PauseMenu / GameOverScreen 横屏矮屏） */
  scale?: number;
}

function resolveVariant(v: ButtonVariant | boolean): ButtonVariant {
  if (typeof v === 'boolean') return v ? 'primary' : 'secondary';
  return v;
}

/**
 * 锻造余烬按钮（Obsidian & Forged Ember）：
 * - primary：熔铸琥珀金属板（三段暖金渐变 + 剪裁斜向金属光泽 + 顶 1.5px 白金高光 + 底接触影 + 预渲染柔光）
 * - secondary：精工黑曜石金属板（深曜渐变 + 顶 1px 温暖玻璃高光 + 底部余烬指示短条 + 暖金细边）
 * - danger：深红警示板（暗红渐变 + 霓红细边 + 顶红高光）
 * - disabled：内陷哑光黑曜槽
 * 全部不用实时 shadowBlur，确保移动端 60fps 零卡顿。
 */
export function drawEmberButton(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  variantOrActive: ButtonVariant | boolean,
  alpha: number,
  opts: EmberButtonOpts = {},
): void {
  const variant = resolveVariant(variantOrActive);
  const disabled = variant === 'disabled';
  const pressed = !disabled && (opts.pressed ?? isPressed(r, opts.scale ?? 1));
  const hovered = !disabled && !pressed && opts.hovered === true;
  const x = r.x;
  const dy = pressed ? 1 : 0;
  const y = r.y + dy;
  const w = r.w;
  const h = r.h;
  const rad = Math.min(RADIUS.button, h / 2 - 1);

  ctx.save();
  ctx.globalAlpha = alpha;

  if (variant === 'primary' && !pressed) {
    // 主按钮暖金余烬辉光（预渲染贴图横向拉宽）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * (hovered ? 0.52 : 0.36);
    ctx.drawImage(glowSprite('#ff8f32'), x - w * 0.08, y - h * 0.45, w * 1.16, h * 1.9);
    ctx.restore();
  }

  // 物理接触柔和投影直接挂在主圆角填充上（单底板 + 软投影，既更柔和又避免多画一层重叠圆角框）
  if (variant !== 'disabled') {
    ctx.shadowColor = pressed ? 'rgba(0,0,0,0.32)' : variant === 'primary' ? 'rgba(0,0,0,0.52)' : 'rgba(0,0,0,0.38)';
    ctx.shadowBlur = pressed ? 4 : variant === 'primary' ? 10 : 7;
    ctx.shadowOffsetY = pressed ? 1 : variant === 'primary' ? 3 : 2;
  }
  roundPath(ctx, x, y, w, h, rad);
  if (variant === 'primary') {
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    if (grad) {
      grad.addColorStop(0, hovered ? '#fff1c2' : pressed ? '#f3af55' : '#ffdc8a');
      grad.addColorStop(0.12, hovered ? '#ffd87a' : pressed ? '#e89b3f' : '#ffc864');
      grad.addColorStop(0.52, hovered ? '#ffbe57' : pressed ? '#e59135' : '#ffa93d');
      grad.addColorStop(0.9, hovered ? '#e67d22' : pressed ? '#c96b18' : '#dc741d');
      grad.addColorStop(1, hovered ? '#b85612' : pressed ? '#9a4b0d' : '#a85112');
      ctx.fillStyle = grad;
    } else ctx.fillStyle = '#ffa93d';
  } else if (variant === 'danger') {
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    if (grad) {
      grad.addColorStop(0, hovered ? '#5c2229' : pressed ? '#281014' : '#4a1c22');
      grad.addColorStop(0.14, hovered ? '#46181d' : pressed ? '#230d10' : '#39161b');
      grad.addColorStop(1, hovered ? '#240c10' : pressed ? '#16080b' : '#1b0a0d');
      ctx.fillStyle = grad;
    } else ctx.fillStyle = '#39161b';
  } else if (variant === 'disabled') {
    ctx.fillStyle = 'rgba(20,22,30,0.78)';
  } else {
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    if (grad) {
      grad.addColorStop(0, hovered ? '#3e4359' : pressed ? '#1d202c' : '#35394c');
      grad.addColorStop(0.12, hovered ? '#2e3244' : pressed ? '#181a24' : '#272a38');
      grad.addColorStop(0.88, hovered ? '#202331' : pressed ? '#13151d' : '#171923');
      grad.addColorStop(1, hovered ? '#26201c' : pressed ? '#13141b' : '#221d1a');
      ctx.fillStyle = grad;
    } else ctx.fillStyle = '#1d202c';
  }
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // 外框线（保持单圆角填充 + 单圆角描边 + 紧随文字的干净墨迹分组）
  if (variant === 'primary') {
    ctx.strokeStyle = hovered ? 'rgba(255,244,210,0.92)' : 'rgba(255,224,158,0.68)';
    ctx.lineWidth = 1;
    roundPath(ctx, x, y, w, h, rad, 0.5);
    ctx.stroke();
  } else if (variant === 'danger') {
    ctx.strokeStyle = rgba(TOKENS.alarm, hovered ? 0.95 : 0.65);
    ctx.lineWidth = 1.2;
    roundPath(ctx, x, y, w, h, rad, 0.5);
    ctx.stroke();
  } else if (variant === 'disabled') {
    ctx.strokeStyle = rgba('#ffffff', 0.08);
    ctx.lineWidth = 1;
    roundPath(ctx, x, y, w, h, rad, 0.5);
    ctx.stroke();
  } else {
    ctx.strokeStyle = hovered ? rgba(TOKENS.signal, 0.58) : rgba('#ffd9b0', 0.2);
    ctx.lineWidth = 1;
    roundPath(ctx, x, y, w, h, rad, 0.5);
    ctx.stroke();
  }
  void dy;
  ctx.restore();
}

/** 按钮内文字颜色（按变体统一） */
export function buttonTextColor(variant: ButtonVariant): string {
  switch (variant) {
    case 'primary':
      return '#1a0f05';
    case 'danger':
      return '#ff998c';
    case 'disabled':
      return TOKENS.muted;
    case 'secondary':
      return TOKENS.bone;
  }
}

/**
 * 标准行动按钮：斜切铭牌底 + 可选前导「▶」出发符 + 居中标签 + 可选右侧快捷键键帽。
 * 自动处理按下态（下沉 1px）与超宽字号自适应。
 */
export function drawActionButton(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  label: string,
  variant: ButtonVariant,
  alpha = 1,
  opts: EmberButtonOpts & { arrow?: boolean; size?: number; spacing?: number; hint?: string; showHint?: boolean } = {},
): void {
  const disabled = variant === 'disabled';
  const pressed = !disabled && (opts.pressed ?? isPressed(r, opts.scale ?? 1));
  drawEmberButton(ctx, r, variant, alpha, { ...opts, pressed });

  const dy = pressed ? 2 : 0;
  const labelCenter = r.x + r.w / 2;
  const cy = r.y + r.h / 2 + 0.5 + dy;
  const color = buttonTextColor(variant);
  const showArrow = opts.arrow === true && !disabled;
  const baseSize = opts.size ?? (variant === 'primary' ? 16 : 15);
  const spacing = opts.spacing ?? 0.1;
  const hintSpace = opts.hint && opts.showHint && keyHintsVisible && !deviceIsTouch
    ? Math.max(18, measureText(ctx, opts.hint, { size: 10, mono: true, weight: 500 }) + 9) + 8 : 0;
  const cx = labelCenter - hintSpace / 2;
  const arrowSpace = showArrow ? 16 : 0;
  const maxTextW = Math.max(0, r.w - 28 - arrowSpace - hintSpace);
  const style = fitTextStyle(
    ctx,
    label,
    maxTextW,
    { size: baseSize, weight: variant === 'primary' ? 800 : 700, spacing, align: 'center', color, alpha },
    11,
  );
  label = ellipsize(ctx, label, maxTextW, style);
  const tw = measureText(ctx, label, style);

  if (showArrow) {
    const gap = 8;
    const triW = 7;
    const totalW = triW + gap + tw;
    const sx = cx - totalW / 2;
    const sy = r.y + r.h / 2 + dy;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = variant === 'primary' ? TOKENS.ink : variant === 'danger' ? TOKENS.alarm : TOKENS.signal;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 5.5);
    ctx.lineTo(sx + triW, sy);
    ctx.lineTo(sx, sy + 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    drawText(ctx, label, sx + triW + gap + tw / 2, cy, style);
  } else {
    drawText(ctx, label, cx, cy, style);
  }

  if (opts.hint && opts.showHint) {
    drawKey(ctx, opts.hint, r.x + r.w - 12, r.y + r.h / 2 + dy, {
      align: 'right',
      alpha,
      color: variant === 'primary' ? TOKENS.ink : TOKENS.bone,
    });
  }
}

/** 子页统一底图：实色深黑曜底（淡入不透底层杂字）+ 原画氛围覆层 + 地平线熔炉余烬微光 + 阅读压暗 */
export function drawScreenBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fade = 1,
  assetSrc: string = ASSET.title,
): void {
  ctx.fillStyle = TOKENS.ink;
  ctx.fillRect(0, 0, w, h);

  if (typeof Image !== 'undefined') {
    const img = loadImage(assetSrc);
    if (img) {
      ctx.save();
      ctx.globalAlpha = fade * 0.44;
      drawCover(ctx, img, w, h, 1.04);
      ctx.restore();
    }
  }
  // 柔和熔炉余烬氛围光（避免子页灰暗死板，同时保证前景文字极高可读性）
  ctx.save();
  ctx.globalAlpha = fade;
  const hearth = ctx.createRadialGradient(w * 0.72, h * 0.18, 20, w * 0.72, h * 0.18, Math.max(w, h) * 0.75);
  hearth.addColorStop(0, 'rgba(224,104,36,0.14)');
  hearth.addColorStop(0.45, 'rgba(180,76,24,0.05)');
  hearth.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hearth;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // 上部保留画面，向下逐渐压到深黑曜，内容区始终高对比可读
  const vg = ctx.createLinearGradient(0, 0, 0, h);
  vg.addColorStop(0, `rgba(9,10,15,${0.56 * fade})`);
  vg.addColorStop(0.45, `rgba(9,10,15,${0.8 * fade})`);
  vg.addColorStop(1, `rgba(9,10,15,${0.95 * fade})`);
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
}

export interface PageHeaderOpts {
  title: string;
  /** 顶栏返回键右侧的描边角标（可选，如「战役」「异变协议」） */
  tag?: { text: string; color?: string };
  /** 顶栏返回键/角标右侧的眉标文字（居中于 y=30，如「第七避难所 · 档案」） */
  eyebrow?: string;
  /** 顶栏右上角文字（居中于 y=30，如「异变 ×1.00」） */
  topRight?: { text: string; color?: string; mono?: boolean };
  /** 大标题右侧文字（居中于 titleY，如「已选：幸存者」） */
  titleRight?: { text: string; color?: string; mono?: boolean; size?: number };
  /** 返回按钮矩形（缺省用 backRectFor(w)） */
  backRect?: Rect;
  /** 大标题 y 坐标（缺省 74，与返回键底边 52 留足 22px 中心距 / ~8px 字顶距） */
  titleY?: number;
  /** 大标题与细线左边界（缺省 PAGE_SIDE = 14） */
  left?: number;
  /** 细线右边界（缺省 w - left） */
  right?: number;
  /** 是否在标题下方绘制 1px 细线 + 琥珀短条 */
  rule?: boolean;
  alpha?: number;
}

/**
 * 子页统一顶栏：左上角 76×44 返回键（y=8..52）+ 居中于 y=30 的角标/眉标 + y=74 大标题。
 * 所有游戏外子页（关卡/选角/异变/基地/仓库）共用，彻底消除贴死与重叠。
 */
export function drawPageHeader(
  ctx: CanvasRenderingContext2D,
  w: number,
  opts: PageHeaderOpts,
): { backRect: Rect; titleY: number; bottomY: number; titleEnd: number } {
  const alpha = opts.alpha ?? 1;
  const back = opts.backRect ?? backRectFor(w);
  const left = opts.left ?? PAGE_SIDE;
  const right = opts.right ?? w - left;
  const topMidY = back.y + back.h / 2; // 30
  const titleY = opts.titleY ?? 74;

  // 顶栏柔和黑曜底带，让返回键、眉标与右上信息形成清晰视觉导航栏
  ctx.save();
  ctx.globalAlpha = alpha;
  const navGrad = ctx.createLinearGradient(0, 0, 0, back.y + back.h + 10);
  navGrad.addColorStop(0, 'rgba(9,10,15,0.78)');
  navGrad.addColorStop(0.72, 'rgba(12,14,20,0.42)');
  navGrad.addColorStop(1, 'rgba(12,14,20,0)');
  ctx.fillStyle = navGrad;
  ctx.fillRect(0, 0, w, back.y + back.h + 10);
  ctx.restore();

  drawBackButton(ctx, back, alpha);

  let cursorX = back.x + back.w + 12;
  let topRightW = 0;
  if (opts.topRight) {
    const trStyle: TextStyle = {
      size: TYPE.body,
      weight: 700,
      mono: opts.topRight.mono ?? true,
      align: 'right',
      color: opts.topRight.color ?? TOKENS.boneDim,
      alpha,
    };
    const tagSpace = opts.tag ? tagSize(ctx, opts.tag.text, { size: TYPE.note }).w + 10 : 0;
    const text = ellipsize(ctx, opts.topRight.text, right - cursorX - tagSpace, trStyle);
    drawText(ctx, text, right, topMidY, trStyle);
    topRightW = measureText(ctx, text, trStyle) + 12;
  }

  if (opts.tag) {
    const tw = drawTag(ctx, opts.tag.text, cursorX, topMidY, {
      size: TYPE.note,
      bg: opts.tag.color ?? TOKENS.signal,
      variant: 'outline',
      h: TAG_H,
      alpha,
    });
    cursorX += tw + 10;
  }

  if (opts.eyebrow) {
    const maxW = right - topRightW - cursorX;
    const ebStyle: TextStyle = {
      size: TYPE.note,
      weight: 600,
      spacing: 0.16,
      align: 'left',
      color: TOKENS.steel,
      alpha,
    };
    const style = fitTextStyle(ctx, opts.eyebrow, maxW, ebStyle, 10.5);
    drawText(ctx, ellipsize(ctx, opts.eyebrow, maxW, style), cursorX, topMidY, style);
  }

  let titleWidth = right - left;
  if (opts.titleRight) {
    const style: TextStyle = {
      size: opts.titleRight.size ?? TYPE.note,
      weight: 700,
      mono: opts.titleRight.mono ?? false,
      spacing: opts.titleRight.mono ? 0.04 : 0.1,
      align: 'right',
      color: opts.titleRight.color ?? TOKENS.signal,
      alpha,
    };
    const text = ellipsize(ctx, opts.titleRight.text, titleWidth - 44, style);
    drawText(ctx, text, right, titleY + 1, style);
    titleWidth -= measureText(ctx, text, style) + 10;
  }
  const titleStyle = fitTextStyle(ctx, opts.title, titleWidth, { size: TYPE.title, weight: 900, spacing: 0.06, align: 'left', color: TOKENS.bone, alpha, shadow: true }, TYPE.cardTitle);
  // v1.8.0：基地余额从标题实画右沿之后排，避免另外猜字号和字距。
  const title = ellipsize(ctx, opts.title, titleWidth, titleStyle);
  drawText(ctx, title, left - 1, titleY, titleStyle);

  let bottomY = titleY + 22;
  if (opts.rule) {
    // 一条极淡的分隔线，不再压琥珀短条
    const ruleY = titleY + 24;
    drawRule(ctx, left, ruleY, right - left, rgba('#ffffff', 0.09), alpha);
    bottomY = ruleY + 6;
  }

  return { backRect: back, titleY, bottomY, titleEnd: left - 1 + measureText(ctx, title, titleStyle) };
}

export interface SegmentedTabItem {
  label: string;
  /** 可选第二行小字（如仓库页签、桌面基地分支说明） */
  sub?: string;
  active: boolean;
  /** 激活态强调色（缺省 TOKENS.signal） */
  accent?: string;
  /** 锁定 / 不可点态（显示固定灰 + 可选矢量锁图标） */
  disabled?: boolean;
  locked?: boolean;
  hovered?: boolean;
}

/**
 * 统一分段页签 / 选项卡控件：圆角 9；未选中为半透明深底无描边，选中为抬亮的深底 + 琥珀细描边 + 琥珀文字。
 * 关卡页幕/难度、异变页打法偏好、基地页分支、仓库页签全部复用。
 */
export function drawSegmentedTabs(
  ctx: CanvasRenderingContext2D,
  rects: readonly Rect[],
  items: readonly SegmentedTabItem[],
  alpha = 1,
  opts: { scale?: number; textSize?: number; subSize?: number; hitRects?: readonly Rect[] } = {},
): void {
  const scale = opts.scale ?? 1;
  const textSize = opts.textSize ?? TYPE.body;
  const subSize = opts.subSize ?? TYPE.note;

  items.forEach((item, i) => {
    const r = rects[i];
    if (!r) return;
    const hitR = opts.hitRects?.[i] ?? r;
    const accent = item.accent ?? TOKENS.signal;
    const disabled = item.disabled === true || item.locked === true;
    const pressed = !disabled && isPressed(hitR, scale);
    const x = r.x;
    const y = r.y + (pressed ? 1 : 0);
    const w = r.w;
    const h = r.h;

    ctx.save();
    ctx.globalAlpha = alpha;
    const rad = Math.min(RADIUS.tab, h / 2 - 1);
    roundPath(ctx, x, y, w, h, rad);
    if (item.active && !disabled) {
      const grad = ctx.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, pressed ? '#232634' : '#2c3042');
      grad.addColorStop(1, pressed ? '#181b25' : '#1b1e2a');
      ctx.fillStyle = grad;
      ctx.fill();
      // 激活态内部顶部微弱强调色浸染 + 底部 2.5px 能量条
      ctx.save();
      roundPath(ctx, x, y, w, h, rad);
      ctx.clip();
      ctx.fillStyle = rgba(accent, 0.16);
      ctx.fillRect(x, y, w, h * 0.45);
      ctx.fillStyle = rgba('#ffffff', 0.14);
      ctx.fillRect(x, y, w, 1);
      ctx.fillStyle = accent;
      ctx.fillRect(x + 8, y + h - 3, Math.max(12, w - 16), 2.5);
      ctx.restore();
      ctx.strokeStyle = rgba(accent, 0.72);
      ctx.lineWidth = 1.2;
      roundPath(ctx, x, y, w, h, rad, 0.5);
      ctx.stroke();
    } else {
      ctx.fillStyle = pressed
        ? rgba('#ffffff', 0.13)
        : item.hovered && !disabled
          ? rgba('#2a2e3f', 0.88)
          : disabled
            ? 'rgba(14,16,22,0.55)'
            : 'rgba(20,22,31,0.82)';
      ctx.fill();
      ctx.save();
      roundPath(ctx, x, y, w, h, rad);
      ctx.clip();
      if (!disabled) {
        ctx.fillStyle = 'rgba(255,240,220,0.08)';
        ctx.fillRect(x, y, w, 1);
      }
      ctx.restore();
      ctx.strokeStyle = disabled ? rgba('#ffffff', 0.06) : item.hovered ? rgba('#ffe0b8', 0.3) : rgba('#ffe0b8', 0.12);
      ctx.lineWidth = 1;
      roundPath(ctx, x, y, w, h, rad, 0.5);
      ctx.stroke();
    }
    ctx.restore();

    const textColor = disabled ? TOKENS.muted : item.active ? accent : TOKENS.bone;
    const hasSub = !!item.sub;
    const labelY = hasSub ? y + h / 2 - 8 : y + h / 2 + 1;
    const lockSize = 4.5;
    const lockGap = item.locked ? lockSize * 2 + 5 : 0;
    const style = fitTextStyle(
      ctx,
      item.label,
      Math.max(24, w - 10 - lockGap),
      { size: textSize, weight: item.active ? 800 : 600, spacing: 0.08, align: 'center', color: textColor, alpha },
      10.5,
    );

    const label = ellipsize(ctx, item.label, w - 10 - lockGap, style);
    if (item.locked) {
      const tw = measureText(ctx, label, style);
      const total = tw + 5 + lockSize * 2;
      const sx = x + w / 2 - total / 2;
      drawText(ctx, label, sx + tw / 2, labelY, style);
      drawLockIcon(ctx, sx + tw + 5 + lockSize, labelY - 1, lockSize, TOKENS.muted, alpha);
    } else {
      drawText(ctx, label, x + w / 2, labelY, style);
    }

    if (hasSub && item.sub) {
      const subStyle = fitTextStyle(
        ctx,
        item.sub,
        Math.max(24, w - 10),
        { size: subSize, weight: 500, mono: true, spacing: 0.04, align: 'center', color: item.active ? TOKENS.bone : TOKENS.steel, alpha },
        10.5,
      );
      drawText(ctx, ellipsize(ctx, item.sub, w - 10, subStyle), x + w / 2, y + h / 2 + 10, subStyle);
    }
  });
}

/** 1px 水平细线 */
/** 武器稀有度（目录字符串）→ 五档色（与 Rewards.RARITY_COLOR 同一套） */
export const RARITY_HEX: Readonly<Record<string, string>> = { common: '#B9B5AC', uncommon: '#8BCAA1', rare: '#93BFFF', epic: '#C9A6F1', legendary: '#FFD878' };

/** 圆角槽位框：深底（可选）+ 1px 描边；描边压在半像素上 */
export function drawSlotFrame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stroke: string, fill: string | null, cut = 10): void {
  if (fill) {
    roundPath(ctx, Math.round(x), Math.round(y), Math.round(w), Math.round(h), cut);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  roundPath(ctx, Math.round(x), Math.round(y), Math.round(w), Math.round(h), cut, 0.5);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
}

export function drawRule(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, color = rgba(TOKENS.bone, 0.2), alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), 1);
  ctx.restore();
}

export interface TagOpts {
  size?: number;
  /** 角标颜色：实底 = 底色；描边 = 描边与文字色 */
  bg?: string;
  color?: string;
  align?: 'left' | 'right';
  alpha?: number;
  mono?: boolean;
  /** solid = 实底（仅稀有度与「已选中」）；outline = 描边 + 不透明深混色底（其余）。缺省 solid，供 HUD 的紧凑角标沿用 */
  variant?: 'solid' | 'outline';
  /** 高度；缺省随字号（HUD 紧凑角标）。选择屏传 TAG_H */
  h?: number;
  /** 可选前置单色矢量图标（替代系统 Emoji 🔒 / ⚡） */
  icon?: 'lock' | 'bolt';
}

/** 角标占用的宽度与高度（与 drawTag 同一套算法，供调用方居中 / 排版） */
export function tagSize(ctx: CanvasRenderingContext2D, text: string, opts: TagOpts): { w: number; h: number } {
  const size = fontPixels(opts.size ?? 12);
  const tw = measureText(ctx, text, { size: opts.size ?? 12, weight: 800, spacing: 0.06, mono: opts.mono, align: 'left' });
  const padX = Math.round(size * 0.5);
  const iconW = opts.icon ? Math.round(size * 0.95) + 4 : 0;
  return { w: Math.round(tw + padX * 2 + iconW), h: opts.h ?? Math.round(size * 1.55) };
}

/**
 * 角标（参考 .m-tag）：高 20、圆角 2；返回占用宽度。
 * align 为 'left' 时 x 是左边缘，'right' 时是右边缘。
 * 实底琥珀只用于稀有度与「已选中」；其它标签用 variant: 'outline'（描边 + 不透明深混色底，骑框线时不透线）。
 */
export function drawTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, opts: TagOpts = {}): number {
  // 标签随文字缩放（HUD 在手机上整体缩小一档时，标签高度/内边距同步缩小，保持与同行文字对齐）
  const size = fontPixels(opts.size ?? 12);
  const style: TextStyle = { size: opts.size ?? 12, weight: 800, spacing: 0.06, mono: opts.mono, align: 'left', color: opts.color ?? TOKENS.ink };
  const tw = measureText(ctx, text, style);
  const padX = Math.round(size * 0.5);
  const iconSize = opts.icon ? Math.round(size * 0.48) : 0;
  const iconW = opts.icon ? Math.round(size * 0.95) + 4 : 0;
  const w = Math.round(tw + padX * 2 + iconW);
  const h = opts.h ?? Math.round(size * 1.55);
  const left = opts.align === 'right' ? x - w : x;
  const top = Math.round(y - h / 2);
  const outline = opts.variant === 'outline';
  const bg = opts.bg ?? (outline ? TOKENS.bone : TOKENS.signal);
  // 描边变体使用不透明深混色底（mix(ink, bg, 0.14)），骑框线时彻底遮挡下方细线
  const hex = /^#[0-9a-f]{6}$/i.test(bg);
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  roundRectPath(ctx, left, top, w, h, TAG_RADIUS);
  if (outline) {
    // 深黑曜混色胶囊底（单笔填充，紧接标签文字，确保 HUD 墨迹归组与清晰度一致）
    ctx.fillStyle = hex ? mix('#161923', bg, 0.16) : '#161923';
    ctx.fill();
  } else {
    const baseFill = hex ? mix(bg, '#000000', 0.12) : bg;
    const solidGrad = ctx.createLinearGradient(0, top, 0, top + h);
    if (solidGrad) {
      solidGrad.addColorStop(0, bg);
      solidGrad.addColorStop(1, baseFill);
      ctx.fillStyle = solidGrad;
    } else {
      ctx.fillStyle = bg;
    }
    ctx.fill();
  }
  ctx.restore();
  const fg = outline ? (opts.color ?? bg) : style.color;
  if (opts.icon === 'lock') {
    drawLockIcon(ctx, left + padX + iconSize, top + h / 2 - 0.5, iconSize, fg ?? TOKENS.bone, opts.alpha ?? 1);
  } else if (opts.icon === 'bolt') {
    drawBoltIcon(ctx, left + padX + iconSize, top + h / 2, iconSize, fg ?? TOKENS.signal, opts.alpha ?? 1);
  }
  drawText(ctx, text, left + padX + iconW, top + h / 2 + 0.5, { ...style, color: fg, alpha: opts.alpha });
  return w;
}

/** 键帽（参考 kbd）：1px 细线框 + 等宽小字。返回占用宽度 */
/**
 * 键帽总开关（由 main 每帧同步）：
 * - keyHintsVisible：当前是否允许画键帽（桌面 true；触屏只有外接键盘正在用时 true）
 * - deviceIsTouch：本机是否为触屏设备——true 时键帽一律不画（即使外接键盘短暂用过，手机屏幕上也不该出现 Esc/Enter）
 */
export let keyHintsVisible = true;
let deviceIsTouch = false;
export function setKeyHintsVisible(v: boolean): void {
  keyHintsVisible = v;
}
export function setKeyHintsDeviceTouch(v: boolean): void {
  deviceIsTouch = v;
}

export function drawKey(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: { align?: 'left' | 'right'; alpha?: number; color?: string; size?: number } = {},
): number {
  if (!keyHintsVisible || deviceIsTouch) return 0;
  const size = opts.size ?? 10;
  const style: TextStyle = { size, mono: true, weight: 500, align: 'left', color: opts.color ?? TOKENS.bone };
  const tw = measureText(ctx, text, style);
  const w = Math.max(18, tw + 9);
  const h = fontPixels(size) + 8;
  const left = opts.align === 'right' ? x - w : x;
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.fillStyle = rgba(TOKENS.ink, 0.45);
  ctx.fillRect(Math.round(left), Math.round(y - h / 2), Math.round(w), h);
  ctx.strokeStyle = rgba(opts.color ?? TOKENS.bone, 0.45);
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(left) + 0.5, Math.round(y - h / 2) + 0.5, Math.round(w) - 1, h - 1);
  ctx.restore();
  drawText(ctx, text, left + (w - tw) / 2, y + 0.5, { ...style, alpha: opts.alpha });
  return w;
}

/**
 * 右对齐的键位提示行：若干组 [键帽..., 说明]，从 right 向左排（参考 .m-legend）。
 * label 为说明文字样式（需右对齐）。
 */
export function drawKeyRow(
  ctx: CanvasRenderingContext2D,
  groups: readonly (readonly [readonly string[], string])[],
  right: number,
  y: number,
  label: TextStyle,
): void {
  const alpha = label.alpha ?? 1;
  let x = right;
  for (let gi = groups.length - 1; gi >= 0; gi--) {
    const group = groups[gi];
    if (!group) continue;
    const [keys, desc] = group;
    drawText(ctx, desc, x, y, label);
    x -= measureText(ctx, desc, label) + 6;
    for (let ki = keys.length - 1; ki >= 0; ki--) x -= drawKey(ctx, keys[ki] ?? '', x, y, { align: 'right', alpha }) + 3;
    x -= 18;
  }
}

/** 全屏墨色遮罩（参考 .m-veil） */
export function dimScreen(ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number): void {
  ctx.fillStyle = `rgba(6,8,10,${alpha})`;
  ctx.fillRect(0, 0, w, h);
}

export interface MenuItem<A extends string> {
  label: string;
  action: A;
  /** 右侧快捷键提示（以键帽形式绘制） */
  hint?: string;
  /** 语义变体（缺省第 0 项 primary，其余 secondary；如弃局按钮传 danger） */
  variant?: ButtonVariant;
}

/**
 * 竖排菜单：支持鼠标悬停/点击 与 键盘 ↑↓/WS + Enter/Space。
 * 一屏仅一个琥珀实底主按钮，其余按语义呈 secondary / danger；文字居中 + 按下态立即反馈。
 */
export class MenuList<A extends string> {
  selected = 0;
  /** 触屏设备隐藏键帽提示（手机上没有 Enter / Esc） */
  showHints = true;
  private rects: Rect[] = [];
  private readonly items: MenuItem<A>[];

  constructor(items: readonly MenuItem<A>[]) {
    this.items = items.map((it) => ({ ...it }));
  }

  /** 动态更新指定动作的文案（如暂停页「返回标题」的 3 秒二次确认） */
  setLabel(action: A, label: string): void {
    const it = this.items.find((x) => x.action === action);
    if (it) it.label = label;
  }

  /** 读取当前布局矩形（用于自检断言与外部对齐） */
  getRects(): readonly Rect[] {
    return this.rects;
  }

  layout(cx: number, top: number, width: number, height: number, gap: number): void {
    this.rects = this.items.map((_, i) => ({ x: cx - width / 2, y: top + i * (height + gap), w: width, h: height }));
  }

  update(input: Input): A | null {
    return this.updateScaled(input, 1);
  }

  private allowed(i: number): boolean {
    const item = this.items[i];
    return !!item && item.variant !== 'disabled';
  }

  private step(direction: number): void {
    const n = this.items.length;
    for (let d = 1; d <= n; d++) {
      const i = (this.selected + direction * d + n) % n;
      if (this.allowed(i)) { this.selected = i; return; }
    }
  }

  /** 整体缩放绘制时（横屏矮屏 k<1）：触点除以 k 再命中 */
  updateScaled(input: Input, k: number): A | null {
    const pt = (p: Vec2): Vec2 => (k === 1 ? p : { x: p.x / k, y: p.y / k });
    if (input.mouseMoved) {
      const m = pt(input.mouse);
      const i = this.rects.findIndex((r) => contains(r, m));
      if (this.allowed(i)) this.selected = i;
    }
    if (input.pressedAny('ArrowUp', 'KeyW')) this.step(-1);
    if (input.pressedAny('ArrowDown', 'KeyS')) this.step(1);
    if (this.allowed(this.selected) && input.pressedAny('Enter', 'Space', 'NumpadEnter')) return this.items[this.selected]!.action;
    const click = input.consumeClick();
    if (click) {
      const c = pt(click);
      const i = this.rects.findIndex((r) => contains(r, c));
      if (this.allowed(i)) {
        this.selected = i;
        return this.items[i]!.action;
      }
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, _time: number, alpha = 1, scale = 1): void {
    this.items.forEach((item, i) => {
      const r = this.rects[i];
      if (!r) return;
      const enabled = this.allowed(i);
      const variant: ButtonVariant = enabled ? item.variant ?? (i === 0 ? 'primary' : 'secondary') : 'disabled';
      const focused = enabled && i === this.selected;
      drawActionButton(ctx, r, item.label, variant, alpha, {
        cut: variant === 'primary' ? 12 : 10,
        hovered: focused && this.showHints,
        scale,
        arrow: variant === 'primary' || (focused && this.showHints),
        size: variant === 'primary' ? 16 : 15,
        spacing: 0.12,
        hint: item.hint,
        showHint: this.showHints,
      });
    });
  }
}
