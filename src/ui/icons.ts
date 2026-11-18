import { TAU } from '../game/math';
import { rgba } from '../render/color';
import { drawGlow } from '../render/glow';
import { polygonPath } from '../render/shapes';
import type { UpgradeIcon } from '../systems/Upgrades';

/**
 * 升级图标：纯几何绘制，以 (x, y) 为中心、size 为外接半径。
 * 武器/属性图标在升级卡与 HUD 武器栏中共用。
 */
export function drawUpgradeIcon(
  ctx: CanvasRenderingContext2D,
  icon: UpgradeIcon,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(ctx, color, x, y, size * 1.8, 0.45);
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const s = size;

  switch (icon) {
    case 'missile': {
      // 斜向飞行的光球 + 拖尾
      ctx.strokeStyle = rgba(color, 0.6);
      ctx.lineWidth = s * 0.35;
      ctx.beginPath();
      ctx.moveTo(x - s * 0.7, y + s * 0.7);
      ctx.lineTo(x + s * 0.1, y - s * 0.1);
      ctx.stroke();
      ctx.fillStyle = '#fbf8f1';
      ctx.beginPath();
      ctx.arc(x + s * 0.25, y - s * 0.25, s * 0.3, 0, TAU);
      ctx.fill();
      break;
    }
    case 'orbit': {
      ctx.strokeStyle = rgba(color, 0.4);
      ctx.beginPath();
      ctx.arc(x, y, s * 0.7, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = '#f4f6f5';
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU - Math.PI / 2;
        ctx.save();
        ctx.translate(x + Math.cos(a) * s * 0.7, y + Math.sin(a) * s * 0.7);
        ctx.rotate(a + Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(s * 0.3, 0);
        ctx.lineTo(0, -s * 0.1);
        ctx.lineTo(-s * 0.3, 0);
        ctx.lineTo(0, s * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(x, y, s * 0.15, 0, TAU);
      ctx.fill();
      break;
    }
    case 'nova': {
      for (let i = 1; i <= 3; i++) {
        ctx.globalAlpha = 1 - (i - 1) * 0.28;
        ctx.beginPath();
        ctx.arc(x, y, s * 0.28 * i, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'arc': {
      // 锯齿闪电 + 两端节点
      ctx.lineWidth = Math.max(1.5, s * 0.14);
      ctx.beginPath();
      ctx.moveTo(x - s * 0.7, y + s * 0.55);
      ctx.lineTo(x - s * 0.2, y + s * 0.05);
      ctx.lineTo(x - s * 0.05, y + s * 0.35);
      ctx.lineTo(x + s * 0.25, y - s * 0.2);
      ctx.lineTo(x + s * 0.35, y + s * 0.05);
      ctx.lineTo(x + s * 0.7, y - s * 0.55);
      ctx.stroke();
      ctx.fillStyle = '#f4fbff';
      for (const [px, py] of [[-0.7, 0.55], [0.7, -0.55]] as const) {
        ctx.beginPath();
        ctx.arc(x + s * px, y + s * py, s * 0.14, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'flamethrower': {
      // 喷口 + 向右展开的锥形火舌
      ctx.fillStyle = rgba(color, 0.35);
      ctx.beginPath();
      ctx.moveTo(x - s * 0.45, y);
      ctx.lineTo(x + s * 0.75, y - s * 0.55);
      ctx.quadraticCurveTo(x + s * 0.95, y, x + s * 0.75, y + s * 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x - s * 0.35, y);
      ctx.lineTo(x + s * 0.45, y - s * 0.28);
      ctx.quadraticCurveTo(x + s * 0.6, y, x + s * 0.45, y + s * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff1c9';
      ctx.fillRect(x - s * 0.8, y - s * 0.12, s * 0.4, s * 0.24);
      break;
    }
    case 'grenade': {
      // 圆壳 + 引信火花
      ctx.beginPath();
      ctx.arc(x - s * 0.05, y + s * 0.12, s * 0.5, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + s * 0.2, y - s * 0.3);
      ctx.quadraticCurveTo(x + s * 0.35, y - s * 0.65, x + s * 0.6, y - s * 0.6);
      ctx.stroke();
      ctx.fillStyle = '#ffc977';
      ctx.beginPath();
      ctx.arc(x + s * 0.62, y - s * 0.62, s * 0.14, 0, TAU);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x - s * 0.05, y + s * 0.12, s * 0.2, 0, TAU);
      ctx.fill();
      break;
    }
    case 'vitality': {
      // 十字
      const w = s * 0.32;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - s * 0.7, w, s * 1.4, 3);
      ctx.roundRect(x - s * 0.7, y - w / 2, s * 1.4, w, 3);
      ctx.fill();
      break;
    }
    case 'swiftness': {
      // 双箭头
      for (const off of [-0.3, 0.25]) {
        ctx.beginPath();
        ctx.moveTo(x + s * (off - 0.25), y - s * 0.5);
        ctx.lineTo(x + s * (off + 0.25), y);
        ctx.lineTo(x + s * (off - 0.25), y + s * 0.5);
        ctx.stroke();
      }
      break;
    }
    case 'magnet': {
      // U 形磁铁
      ctx.lineWidth = s * 0.28;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.arc(x, y, s * 0.45, 0, Math.PI);
      ctx.moveTo(x - s * 0.45, y);
      ctx.lineTo(x - s * 0.45, y - s * 0.55);
      ctx.moveTo(x + s * 0.45, y);
      ctx.lineTo(x + s * 0.45, y - s * 0.55);
      ctx.stroke();
      break;
    }
    case 'might': {
      // 火焰形
      ctx.beginPath();
      ctx.moveTo(x, y - s * 0.8);
      ctx.quadraticCurveTo(x + s * 0.75, y, x + s * 0.35, y + s * 0.6);
      ctx.quadraticCurveTo(x, y + s * 0.8, x - s * 0.35, y + s * 0.6);
      ctx.quadraticCurveTo(x - s * 0.75, y, x, y - s * 0.8);
      ctx.fill();
      break;
    }
    case 'haste': {
      // 沙漏
      ctx.beginPath();
      ctx.moveTo(x - s * 0.5, y - s * 0.65);
      ctx.lineTo(x + s * 0.5, y - s * 0.65);
      ctx.lineTo(x - s * 0.5, y + s * 0.65);
      ctx.lineTo(x + s * 0.5, y + s * 0.65);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'regen': {
      polygonPath(ctx, x, y, s * 0.7, 6, 0);
      ctx.stroke();
      const w = s * 0.2;
      ctx.fillRect(x - w / 2, y - s * 0.4, w, s * 0.8);
      ctx.fillRect(x - s * 0.4, y - w / 2, s * 0.8, w);
      break;
    }
    case 'heal': {
      // 水滴
      ctx.beginPath();
      ctx.moveTo(x, y - s * 0.75);
      ctx.bezierCurveTo(x + s * 0.7, y, x + s * 0.5, y + s * 0.7, x, y + s * 0.7);
      ctx.bezierCurveTo(x - s * 0.5, y + s * 0.7, x - s * 0.7, y, x, y - s * 0.75);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}
