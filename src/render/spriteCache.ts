/**
 * 生物静态层缓存：把不含动画的部分（甲壳/身体轮廓/花纹）预渲染到离屏 canvas。
 * 每个 key 首次使用时惰性生成一张常规贴图 + 一张纯白剪影（受击闪白用），之后每帧只需一次 drawImage。
 * 贴图按局部坐标绘制：原点在贴图中心，单位与世界像素一致，绘制时按 SPRITE_RES 超采样保证缩放/高 DPR 下清晰。
 */

/** 超采样倍率：桌面 DPR 2 + 精英 1.3x 用 3；触屏端降至 2 省 55% 离屏像素内存 */
const IS_TOUCH_DEVICE =
  typeof window !== 'undefined' &&
  (Boolean(window.matchMedia?.('(pointer: coarse)').matches) || (typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0));
const SPRITE_RES = IS_TOUCH_DEVICE ? 2 : 3;

export interface LayerSprite {
  readonly canvas: HTMLCanvasElement;
  /** 纯白剪影：受击闪白时替换常规贴图 */
  readonly white: HTMLCanvasElement;
  /** 局部坐标下的半边长（贴图覆盖 [-half, half]²） */
  readonly half: number;
}

/** 在局部坐标下绘制静态层；ctx 已平移到中心并按超采样缩放 */
export type LayerPainter = (ctx: CanvasRenderingContext2D) => void;

const cache = new Map<string, LayerSprite>();

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('无法创建生物贴图上下文');
  return [canvas, g];
}

/** 查缓存；命中时调用方无需构造绘制闭包（每帧热路径零分配） */
export function getLayer(key: string): LayerSprite | undefined {
  return cache.get(key);
}

/** 首次生成静态层贴图并缓存；half 为局部坐标下需要覆盖的半边长 */
export function buildLayer(key: string, half: number, paint: LayerPainter): LayerSprite {
  const size = Math.ceil(half * 2 * SPRITE_RES);
  const [canvas, g] = createCanvas(size);
  g.translate(size / 2, size / 2);
  g.scale(SPRITE_RES, SPRITE_RES);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  paint(g);

  // 白色剪影：复制常规贴图后用 source-in 整体染白，保留抗锯齿边缘
  const [white, w] = createCanvas(size);
  w.drawImage(canvas, 0, 0);
  w.globalCompositeOperation = 'source-in';
  w.fillStyle = '#ffffff';
  w.fillRect(0, 0, size, size);

  const sprite: LayerSprite = { canvas, white, half };
  cache.set(key, sprite);
  return sprite;
}

/** 把静态层贴到当前局部坐标原点；sx/sy 用于呼吸胀缩等廉价形变 */
export function blitLayer(ctx: CanvasRenderingContext2D, sprite: LayerSprite, flash: boolean, sx = 1, sy = 1): void {
  const hw = sprite.half * sx;
  const hh = sprite.half * sy;
  ctx.drawImage(flash ? sprite.white : sprite.canvas, -hw, -hh, hw * 2, hh * 2);
}

/** 当前缓存的贴图数量（调试用） */
export function layerCacheSize(): number {
  return cache.size;
}
