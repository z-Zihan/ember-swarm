import { rgba } from './color';

/**
 * 辉光贴图缓存。
 * 大量实体逐个使用 shadowBlur 代价很高，这里为每种颜色预渲染一张径向渐变贴图，
 * 绘制时配合 'lighter' 叠加模式缩放贴上即可得到廉价的发光效果。
 */
const SPRITE_SIZE = 64;
const cache = new Map<string, HTMLCanvasElement>();

export function glowSprite(color: string): HTMLCanvasElement {
  let canvas = cache.get(color);
  if (canvas) return canvas;
  canvas = document.createElement('canvas');
  canvas.width = canvas.height = SPRITE_SIZE;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('无法创建辉光贴图上下文');
  const c = SPRITE_SIZE / 2;
  const grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, rgba(color, 0.9));
  grad.addColorStop(0.2, rgba(color, 0.45));
  grad.addColorStop(0.5, rgba(color, 0.12));
  grad.addColorStop(1, rgba(color, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  cache.set(color, canvas);
  return canvas;
}

/** 在 (x, y) 绘制半径为 radius 的辉光；调用方负责设置 'lighter' 混合模式 */
export function drawGlow(
  ctx: CanvasRenderingContext2D,
  color: string,
  x: number,
  y: number,
  radius: number,
  alpha = 1,
): void {
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  ctx.drawImage(glowSprite(color), x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = 1;
}
