// 基地强化项目的图标（public/base/<id>.webp）；表里没有的项目不画图标

import { loadImage } from '../render/assets';
export const BASE_NODE_ART: Partial<Record<string, string>> = {
  F1: 'F1', F2: 'F2', F3: 'F3', F4: 'F4', F5: 'F5', F6: 'F6', F7: 'F7', F8: 'F8', F9: 'F9',
  S1: 'S1', S2: 'S2', S3: 'S3', S4: 'S4', S5: 'S5', S6: 'S6', S7: 'S7', S8: 'S8', S9: 'S9',
  E1: 'E1', E2: 'E2', E3: 'E3', E4: 'E4', E5: 'E5', E6: 'E6', E7: 'E7', E8: 'E8',
  T1: 'T1', T2: 'T2', T3: 'T3', T4: 'T4', T5: 'T5', T6: 'T6', T7: 'T7', T8: 'T8',
  A1: 'A1', A2: 'A2', A3: 'A3', A4: 'A4', A5: 'A5', A6: 'A6', A7: 'A7', A8: 'A8',
  L1: 'L1', L2: 'L2', L3: 'L3', L4: 'L4', L5: 'L5', L6: 'L6', L7: 'L7', L8: 'L8',
  // 三个保留下来的旧节点
  damage: 'damage', slots: 'slots', chest: 'chest',
};

export function baseNodeArtOf(id: string): string | undefined {
  return BASE_NODE_ART[id];
}

// 画在节点卡片左侧：图片没加载好就什么都不画
export function drawNodeIcon(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, h: number, compact: boolean, locked: boolean, alpha: number): void {
  const img = loadImage(`${import.meta.env.BASE_URL}base/${key}.webp`);
  if (!img) return;
  const pad = compact ? 10 : 14;
  const size = Math.min(46, h - 14);
  const cx = x + pad + size / 2;
  const cy = y + h / 2;
  ctx.save();
  ctx.globalAlpha = alpha * (locked ? 0.35 : 1);
  ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();
}
