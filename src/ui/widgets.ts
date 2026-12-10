import type { Vec2 } from '../game/math';
import type { Input } from '../systems/Input';
import { MONO_FONT, PALETTE, rgba, TOKENS, UI_FONT } from '../render/color';

/**
 * UI 通用组件与绘制工具（全部在屏幕空间、CSS 像素下工作）。
 * 视觉语言：深墨底板 + 1px 骨白细线 + 琥珀强调条 + 拉开字距的小标签。
 *
 * 选择屏统一规则（v1.3）：
 * - 字号四档 TYPE：标题 28 / 卡标题 18 / 正文 13 / 注脚 10；
 * - 角标高 20、圆角 3（TAG_H / TAG_RADIUS）；实底琥珀只用于稀有度与「已选中」，其余一律描边（variant: 'outline'）；
 * - 卡片左侧 3px 色条；主按钮琥珀实底斜切，次按钮描边，触区不小于 MIN_TOUCH；
 * - 子页返回统一左上角「‹ 返回」（backRectFor + drawBackButton）。
 * HUD 是局内覆盖层（整体随手机缩一档），仍用紧凑角标，不走这里的固定高度。
 */

/** 字号四档 */
export const TYPE = { title: 28, cardTitle: 18, body: 13, note: 10 } as const;
/** 角标高度与圆角 */
export const TAG_H = 20;
const TAG_RADIUS = 3;
/** 触区最小边长（pt） */
export const MIN_TOUCH = 44;

/** 子页返回按钮的矩形：左上角，72×44（触区不小于 MIN_TOUCH） */
export function backRectFor(w: number): Rect {
  return { x: w < 640 ? 8 : 16, y: 6, w: 72, h: MIN_TOUCH };
}

/** 圆角矩形路径（1px 描边落在半像素上） */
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

/** 子页返回按钮：1px 描边 + 「‹ 返回」 */
export function drawBackButton(ctx: CanvasRenderingContext2D, r: Rect, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha * 0.8;
  ctx.strokeStyle = rgba(TOKENS.bone, 0.32);
  ctx.lineWidth = 1;
  roundRectPath(ctx, r.x, r.y, r.w, r.h, TAG_RADIUS);
  ctx.stroke();
  ctx.restore();
  drawText(ctx, '‹ 返回', r.x + r.w / 2, r.y + r.h / 2 + 1, { size: 12, weight: 700, spacing: 0.1, align: 'center', color: TOKENS.bone, alpha });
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
export function setFontScale(v: number): void {
  fontScale = v;
}

function fontCss(s: TextStyle): string {
  const weight = s.weight ?? 'normal';
  const mono = s.mono === true;
  const size = Math.round(s.size * fontScale * 10) / 10;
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
 * - letterSpacing：只有本模块会改字距，且每次都在 save/restore 内（drawText / measureText / wrapText），
 *   因此进入这里时 ctx 的字距恒为默认 0px——字距为 0 时无需赋值
 */
function applyFont(ctx: CanvasRenderingContext2D, s: TextStyle): number {
  ctx.font = fontCss(s);
  const px = (s.spacing ?? 0) * s.size;
  if (px !== 0) {
    let css = spacingCache.get(px);
    if (css === undefined) {
      css = `${px}px`;
      if (spacingCache.size >= CSS_CACHE_LIMIT) spacingCache.clear();
      spacingCache.set(px, css);
    }
    ctx.letterSpacing = css;
  }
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
  // 性能：去 shadowBlur，glow 改轻量外描边晕，shadow 改 1px 偏移深墨实底 fillText
  if (s.glow) {
    ctx.strokeStyle = s.glow;
    ctx.lineWidth = Math.max(2, (s.glowBlur ?? 16) * 0.25);
    ctx.lineJoin = 'round';
    ctx.globalAlpha = baseAlpha * 0.28;
    ctx.strokeText(text, x + dx, y);
    ctx.globalAlpha = baseAlpha;
  } else if (s.shadow) {
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.fillText(text, x + dx, y + 1);
  }
  ctx.fillStyle = s.color ?? PALETTE.text;
  ctx.fillText(text, x + dx, y);
  ctx.restore();
}

/** 测量文字宽度（不含末尾字距） */
export function measureText(ctx: CanvasRenderingContext2D, text: string, s: TextStyle): number {
  if (!text) return 0;
  const font = fontCss(s);
  const sp = (s.spacing ?? 0) * s.size;
  const key = `${font}|${sp}|${text}`;
  const cached = measureCache.get(key);
  if (cached !== undefined) return cached;
  ctx.save();
  ctx.font = font;
  if (sp !== 0) {
    let css = spacingCache.get(sp);
    if (css === undefined) {
      css = `${sp}px`;
      if (spacingCache.size >= CSS_CACHE_LIMIT) spacingCache.clear();
      spacingCache.set(sp, css);
    }
    ctx.letterSpacing = css;
  }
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
export function fitTextStyle(ctx: CanvasRenderingContext2D, text: string, maxW: number, s: TextStyle, minSize = Math.max(8, s.size - 1.5)): TextStyle {
  let size = s.size;
  while (size > minSize && measureText(ctx, text, { ...s, size }) > maxW) size -= 0.5;
  return size === s.size ? s : { ...s, size };
}

/**
 * 按宽度自动换行（逐字切分，兼容中文）。
 * 数字 / 英文 / 单位连写的词（如 0.55s→0.50s、×1.8）不在中间断开：
 * 断点落在这种词里时，把整个词挪到下一行（词本身比一行还长时才照常逐字切）。
 */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number): string[] {
  const scaled = Math.round(size * fontScale * 10) / 10;
  const cacheKey = `${scaled}|${Math.round(maxWidth)}|${text}`;
  const cached = wrapCache.get(cacheKey);
  if (cached) return cached;
  ctx.save();
  ctx.font = `normal ${scaled}px ${UI_FONT}`;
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
  wrapCache.set(cacheKey, lines);
  return lines;
}

/**
 * 细线描边面板（参考 .m-card）：深墨底板 + 1px 骨白细线；
 * accent 不为空时在顶部画 3px 强调条。
 */
export function drawPanel(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  accent: string | null = TOKENS.signal,
  alpha = 1,
  fill = 0.9,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = rgba(PALETTE.panel, fill);
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = rgba(TOKENS.bone, 0.2);
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w) - 1, Math.round(r.h) - 1);
  if (accent) {
    ctx.fillStyle = accent;
    ctx.fillRect(r.x, r.y, r.w, 3);
  }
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

/** 余烬风按钮：渐变底 + 左侧斜切角 + 内侧静止火星 + 顶高光/底暗边；active 为琥珀实底，否则深色描边 */
export function drawEmberButton(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  active: boolean,
  alpha: number,
  opts: { glow?: boolean; cut?: number } = {},
): void {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  const w = Math.round(r.w);
  const h = Math.round(r.h);
  const cut = opts.cut ?? 10;
  ctx.save();
  ctx.globalAlpha = alpha;
  // 斜切角路径：左上角切掉一个三角
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
  // 性能：active 外发光改双层半透明描边（替代 shadowBlur=20，保持按钮尺寸与样式不变）
  if (active) {
    ctx.strokeStyle = 'rgba(255,138,61,0.16)';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,138,61,0.28)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  if (active) {
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#ffc977');
    grad.addColorStop(1, '#ff8a3d');
    ctx.fillStyle = grad;
  } else {
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, rgba(TOKENS.ink2, 0.9));
    grad.addColorStop(1, rgba(TOKENS.ink, 0.95));
    ctx.fillStyle = grad;
  }
  ctx.fill();
  // 顶部高光 / 底部暗边
  ctx.fillStyle = active ? 'rgba(255,255,255,0.3)' : rgba(TOKENS.bone, 0.1);
  ctx.fillRect(x + cut, y, w - cut, 1);
  ctx.fillStyle = active ? 'rgba(0,0,0,0.25)' : rgba(TOKENS.bone, 0.08);
  ctx.fillRect(x, y + h - 1, w, 1);
  // 右侧内侧静止火星（3 颗，不闪）
  ctx.fillStyle = active ? 'rgba(0,0,0,0.22)' : rgba(TOKENS.signal, 0.35);
  for (const [ex, ey, er] of [[0.86, 0.3, 1.6], [0.92, 0.66, 1.2], [0.8, 0.78, 1]] as const) {
    ctx.beginPath();
    ctx.arc(x + w * ex, y + h * ey, er, 0, Math.PI * 2);
    ctx.fill();
  }
  if (!active) {
    ctx.strokeStyle = rgba(TOKENS.bone, 0.34);
    ctx.lineWidth = 1;
    ctx.stroke();
    // 左侧琥珀刻线（斜边内侧）
    ctx.strokeStyle = rgba(TOKENS.signal, 0.7);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 2, y + cut + 2);
    ctx.lineTo(x + 2, y + h - 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** 1px 水平细线 */
/** 武器稀有度（目录字符串）→ 五档色（与 Rewards.RARITY_COLOR 同一套） */
export const RARITY_HEX: Readonly<Record<string, string>> = { common: '#B9B5AC', uncommon: '#8BCAA1', rare: '#93BFFF', epic: '#C9A6F1', legendary: '#FFD878' };

/** 斜切角槽位框（v1.0.6）：深底 + 1px 描边，左上角切掉一个小三角；不铺满底色时传 fill=null */
export function drawSlotFrame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stroke: string, fill: string | null, cut = 6): void {
  const X = Math.round(x);
  const Y = Math.round(y);
  // 描边落在半像素上：1px 线正好压满一个物理像素，不发虚（DPR≥2 时更明显）
  const o = 0.5;
  ctx.beginPath();
  ctx.moveTo(X + cut + o, Y + o);
  ctx.lineTo(X + w - o, Y + o);
  ctx.lineTo(X + w - o, Y + h - o);
  ctx.lineTo(X + o, Y + h - o);
  ctx.lineTo(X + o, Y + cut + o);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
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
  /** solid = 实底（仅稀有度与「已选中」）；outline = 描边 + 淡底（其余）。缺省 solid，供 HUD 的紧凑角标沿用 */
  variant?: 'solid' | 'outline';
  /** 高度；缺省随字号（HUD 紧凑角标）。选择屏传 TAG_H */
  h?: number;
}

/** 角标占用的宽度与高度（与 drawTag 同一套算法，供调用方居中 / 排版） */
export function tagSize(ctx: CanvasRenderingContext2D, text: string, opts: TagOpts): { w: number; h: number } {
  const size = (opts.size ?? 12) * fontScale;
  const tw = measureText(ctx, text, { size, weight: 800, spacing: 0.06, mono: opts.mono, align: 'left' });
  const padX = Math.round(size * 0.5);
  return { w: Math.round(tw + padX * 2), h: opts.h ?? Math.round(size * 1.55) };
}

/**
 * 角标（参考 .m-tag）：高 20、圆角 3；返回占用宽度。
 * align 为 'left' 时 x 是左边缘，'right' 时是右边缘。
 * 实底琥珀只用于稀有度与「已选中」；其它标签用 variant: 'outline'（描边 + 同色文字）。
 */
export function drawTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, opts: TagOpts = {}): number {
  // 标签随文字缩放（HUD 在手机上整体缩小一档时，标签高度/内边距同步缩小，保持与同行文字对齐）
  const size = (opts.size ?? 12) * fontScale;
  const style: TextStyle = { size, weight: 800, spacing: 0.06, mono: opts.mono, align: 'left', color: opts.color ?? TOKENS.ink };
  const tw = measureText(ctx, text, style);
  const padX = Math.round(size * 0.5);
  const w = Math.round(tw + padX * 2);
  const h = opts.h ?? Math.round(size * 1.55);
  const left = opts.align === 'right' ? x - w : x;
  const top = Math.round(y - h / 2);
  const outline = opts.variant === 'outline';
  const bg = opts.bg ?? (outline ? TOKENS.bone : TOKENS.signal);
  // 描边变体要把颜色调淡：只认 #rrggbb（HUD 传进来的 rgba() 串不走这条分支）
  const hex = /^#[0-9a-f]{6}$/i.test(bg);
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  roundRectPath(ctx, left, top, w, h, TAG_RADIUS);
  if (outline) {
    ctx.fillStyle = hex ? rgba(bg, 0.12) : 'transparent';
    ctx.fill();
    ctx.strokeStyle = hex ? rgba(bg, 0.75) : bg;
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    ctx.fillStyle = bg;
    ctx.fill();
  }
  ctx.restore();
  drawText(ctx, text, left + padX, top + h / 2 + 0.5, { ...style, color: outline ? (opts.color ?? bg) : style.color, alpha: opts.alpha });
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
  const size = (opts.size ?? 10) * fontScale;
  const style: TextStyle = { size, mono: true, weight: 500, align: 'left', color: opts.color ?? TOKENS.bone };
  const tw = measureText(ctx, text, style);
  const w = Math.max(18, tw + 9);
  const h = size + 8;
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
}

/**
 * 竖排菜单：支持鼠标悬停/点击 与 键盘 ↑↓/WS + Enter/Space。
 * 键盘导航为后续接入手柄预留了同样的交互模型。
 * 样式参考 .btn：选中项琥珀实底 + 墨黑字，其余为半透明底板 + 细线框。
 */
export class MenuList<A extends string> {
  selected = 0;
  /** 触屏设备隐藏键帽提示（手机上没有 Enter / Esc） */
  showHints = true;
  private rects: Rect[] = [];

  constructor(private readonly items: readonly MenuItem<A>[]) {}

  layout(cx: number, top: number, width: number, height: number, gap: number): void {
    this.rects = this.items.map((_, i) => ({ x: cx - width / 2, y: top + i * (height + gap), w: width, h: height }));
  }

  update(input: Input): A | null {
    return this.updateScaled(input, 1);
  }

  /** 整体缩放绘制时（横屏矮屏 k<1）：触点除以 k 再命中 */
  updateScaled(input: Input, k: number): A | null {
    const n = this.items.length;
    const pt = (p: Vec2): Vec2 => (k === 1 ? p : { x: p.x / k, y: p.y / k });
    if (input.mouseMoved) {
      const m = pt(input.mouse);
      const i = this.rects.findIndex((r) => contains(r, m));
      if (i >= 0) this.selected = i;
    }
    if (input.pressedAny('ArrowUp', 'KeyW')) this.selected = (this.selected - 1 + n) % n;
    if (input.pressedAny('ArrowDown', 'KeyS')) this.selected = (this.selected + 1) % n;
    if (input.pressedAny('Enter', 'Space', 'NumpadEnter')) return this.items[this.selected]?.action ?? null;
    const click = input.consumeClick();
    if (click) {
      const c = pt(click);
      const i = this.rects.findIndex((r) => contains(r, c));
      if (i >= 0) {
        this.selected = i;
        return this.items[i]?.action ?? null;
      }
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, _time: number, alpha = 1): void {
    this.items.forEach((item, i) => {
      const r = this.rects[i];
      if (!r) return;
      const active = i === this.selected;
      const x = Math.round(r.x);
      const y = Math.round(r.y);
      const w = Math.round(r.w);
      const h = Math.round(r.h);
      drawEmberButton(ctx, { x, y, w, h }, active, alpha, { cut: 9 });
      // 选中项：琥珀底上画一个墨色「▶」出发符（替代原来的刻线）
      if (active) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = TOKENS.ink;
        const ay = y + h / 2;
        ctx.beginPath();
        ctx.moveTo(x + 14, ay - 6);
        ctx.lineTo(x + 22, ay);
        ctx.lineTo(x + 14, ay + 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      drawText(ctx, item.label, x + 32, y + h / 2 + 1, {
        size: 15,
        weight: 700,
        spacing: 0.22,
        align: 'left',
        color: active ? TOKENS.ink : TOKENS.bone,
        alpha,
      });
      if (item.hint && this.showHints) {
        drawKey(ctx, item.hint, x + w - 12, y + h / 2, {
          align: 'right',
          alpha,
          color: active ? TOKENS.ink : TOKENS.bone,
        });
      }
    });
  }
}
