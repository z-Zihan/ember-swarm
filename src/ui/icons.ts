import { TAU } from '../game/math';
import { rgba, TOKENS } from '../render/color';
import { drawGlow } from '../render/glow';
import { polygonPath, starPath } from '../render/shapes';
import type { MutationId } from '../systems/Mutations';
import type { UpgradeIcon } from '../systems/Upgrades';

/**
 * 升级图标：纯几何绘制，以 (x, y) 为中心、size 为外接半径。
 * 武器/被动图标在升级卡与 HUD 武器栏/被动栏中共用。
 */
export function drawUpgradeIcon(
  ctx: CanvasRenderingContext2D,
  icon: UpgradeIcon,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  if (icon === 'missile_prime' || icon === 'orbit_prime') {
    // 进化形态：沿用原武器图标，外加金色四角星芒
    drawUpgradeIcon(ctx, icon === 'missile_prime' ? 'missile' : 'orbit', x, y, size, color);
    drawEvolvedSparks(ctx, x, y, size);
    return;
  }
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
    case 'boomerang': {
      // 十字回旋镖 + 一道回旋弧线
      ctx.strokeStyle = rgba(color, 0.45);
      ctx.beginPath();
      ctx.arc(x, y, s * 0.78, -Math.PI * 0.9, -Math.PI * 0.2);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        const c = Math.cos(a);
        const n = Math.sin(a);
        ctx.moveTo(x + (c - n) * s * 0.1, y + (n + c) * s * 0.1);
        ctx.quadraticCurveTo(x + (c * 0.4 + n * 0.15) * s, y + (n * 0.4 - c * 0.15) * s, x + (c * 0.62 + n * 0.14) * s, y + (n * 0.62 - c * 0.14) * s);
        ctx.quadraticCurveTo(x + c * 0.38 * s, y + n * 0.38 * s, x + (c + n) * s * 0.1, y + (n - c) * s * 0.1);
      }
      ctx.fill();
      ctx.fillStyle = '#ffc977';
      ctx.beginPath();
      ctx.arc(x, y, s * 0.12, 0, TAU);
      ctx.fill();
      break;
    }
    case 'frost': {
      // 斜向冰锥 + 三颗冰晶点
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = rgba('#d8f1ff', 0.9);
      ctx.beginPath();
      ctx.moveTo(s * 0.75, 0);
      ctx.lineTo(-s * 0.2, -s * 0.22);
      ctx.lineTo(-s * 0.6, -s * 0.08);
      ctx.lineTo(-s * 0.45, 0);
      ctx.lineTo(-s * 0.6, s * 0.08);
      ctx.lineTo(-s * 0.2, s * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = Math.max(1, s * 0.07);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = color;
      for (const [px, py] of [[-0.55, -0.35], [0.4, 0.55], [-0.15, 0.7]] as const) {
        polygonPath(ctx, x + s * px, y + s * py, s * 0.1, 4, 0);
        ctx.fill();
      }
      break;
    }
    case 'wolf': {
      // 狼头正面：尖耳 + 倒三角长吻 + 双眼
      ctx.beginPath();
      ctx.moveTo(x - s * 0.6, y - s * 0.7);
      ctx.lineTo(x - s * 0.25, y - s * 0.3);
      ctx.lineTo(x + s * 0.25, y - s * 0.3);
      ctx.lineTo(x + s * 0.6, y - s * 0.7);
      ctx.lineTo(x + s * 0.62, y - s * 0.05);
      ctx.lineTo(x, y + s * 0.75);
      ctx.lineTo(x - s * 0.62, y - s * 0.05);
      ctx.closePath();
      ctx.fillStyle = rgba(color, 0.35);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff1c9';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x + side * s * 0.12, y - s * 0.02);
        ctx.lineTo(x + side * s * 0.38, y - s * 0.12);
        ctx.lineTo(x + side * s * 0.3, y + s * 0.05);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'thorns': {
      // 圆环 + 向外的尖刺
      ctx.strokeStyle = rgba(color, 0.6);
      ctx.beginPath();
      ctx.arc(x, y, s * 0.42, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        const len = i % 2 === 0 ? 0.8 : 0.66;
        ctx.moveTo(x + Math.cos(a - 0.2) * s * 0.42, y + Math.sin(a - 0.2) * s * 0.42);
        ctx.lineTo(x + Math.cos(a) * s * len, y + Math.sin(a) * s * len);
        ctx.lineTo(x + Math.cos(a + 0.2) * s * 0.42, y + Math.sin(a + 0.2) * s * 0.42);
      }
      ctx.fill();
      ctx.fillStyle = rgba(color, 0.5);
      ctx.beginPath();
      ctx.arc(x, y, s * 0.14, 0, TAU);
      ctx.fill();
      break;
    }
    case 'armor': {
      // 盾形甲壳 + 中脊
      ctx.beginPath();
      ctx.moveTo(x, y - s * 0.75);
      ctx.lineTo(x + s * 0.6, y - s * 0.45);
      ctx.quadraticCurveTo(x + s * 0.6, y + s * 0.35, x, y + s * 0.8);
      ctx.quadraticCurveTo(x - s * 0.6, y + s * 0.35, x - s * 0.6, y - s * 0.45);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y - s * 0.45);
      ctx.lineTo(x, y + s * 0.45);
      ctx.stroke();
      break;
    }
    case 'supply': {
      // 补给箱：方箱 + 十字绑带
      ctx.strokeRect(x - s * 0.6, y - s * 0.5, s * 1.2, s * 1.0);
      ctx.beginPath();
      ctx.moveTo(x, y - s * 0.5);
      ctx.lineTo(x, y + s * 0.5);
      ctx.moveTo(x - s * 0.6, y - s * 0.1);
      ctx.lineTo(x + s * 0.6, y - s * 0.1);
      ctx.stroke();
      break;
    }
    case 'swiftboots': {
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
    case 'power': {
      // 火焰形
      ctx.beginPath();
      ctx.moveTo(x, y - s * 0.8);
      ctx.quadraticCurveTo(x + s * 0.75, y, x + s * 0.35, y + s * 0.6);
      ctx.quadraticCurveTo(x, y + s * 0.8, x - s * 0.35, y + s * 0.6);
      ctx.quadraticCurveTo(x - s * 0.75, y, x, y - s * 0.8);
      ctx.fill();
      break;
    }
    case 'cooldown': {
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
    case 'homing': {
      // 追踪仪：准星环 + 斜向追踪的箭头
      ctx.beginPath();
      ctx.arc(x, y - s * 0.15, s * 0.52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - s * 0.7, y - s * 0.7);
      ctx.lineTo(x + s * 0.55, y + s * 0.2);
      ctx.moveTo(x + s * 0.55, y + s * 0.2);
      ctx.lineTo(x + s * 0.1, y + s * 0.22);
      ctx.moveTo(x + s * 0.55, y + s * 0.2);
      ctx.lineTo(x + s * 0.38, y - s * 0.2);
      ctx.stroke();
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

/** 进化图标的金色星芒：四角小十字 */
function drawEvolvedSparks(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.fillStyle = '#ffd98a';
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const cx = x + sx * s * 0.85;
    const cy = y + sy * s * 0.85;
    const r = Math.max(2, s * 0.22);
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.3, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r * 0.3, cy);
    ctx.closePath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx, cy + r * 0.3);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy - r * 0.3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 异变图标：尽量复用升级图标的几何（移速/甲壳/飞弹/磁石），
 * 「削弱玩家」类异变额外压一道斜杠；烬环与精英为专属图形。
 */
export function drawMutationIcon(
  ctx: CanvasRenderingContext2D,
  id: MutationId,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  switch (id) {
    case 'swiftHorde':
      drawUpgradeIcon(ctx, 'swiftboots', x, y, size, color);
      return;
    case 'armoredHorde':
      drawUpgradeIcon(ctx, 'armor', x, y, size, color);
      return;
    case 'dullRounds':
      drawUpgradeIcon(ctx, 'missile', x, y, size, color);
      drawStrike(ctx, x, y, size);
      return;
    case 'greedPenalty':
      drawUpgradeIcon(ctx, 'magnet', x, y, size, color);
      drawStrike(ctx, x, y, size);
      return;
  }
  const s = size;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(ctx, color, x, y, s * 1.8, 0.45);
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, s * 0.12);
  ctx.lineJoin = 'round';
  if (id === 'stormRampage') {
    // 烬环 + 四向内压箭头
    ctx.beginPath();
    ctx.arc(x, y, s * 0.75, 0, TAU);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const tip = s * 0.2;
      const base = s * 0.5;
      ctx.beginPath();
      ctx.moveTo(x + ca * tip, y + sa * tip);
      ctx.lineTo(x + ca * base - sa * s * 0.16, y + sa * base + ca * s * 0.16);
      ctx.lineTo(x + ca * base + sa * s * 0.16, y + sa * base - ca * s * 0.16);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // 精英猎场：五角星
    starPath(ctx, x, y, s * 0.8, s * 0.36, 5, -Math.PI / 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** 削弱标记：左上到右下的警报红斜杠 */
function drawStrike(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.strokeStyle = TOKENS.alarm;
  ctx.lineWidth = Math.max(1.5, s * 0.14);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - s * 0.75, y - s * 0.75);
  ctx.lineTo(x + s * 0.75, y + s * 0.75);
  ctx.stroke();
  ctx.restore();
}

/** 信用点图标：六边形代币 + 内嵌菱形刻印（结算页 / 基地改装共用） */
export function drawCreditIcon(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string = TOKENS.signal, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(ctx, color, x, y, size * 1.8, 0.4);
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.14);
  ctx.lineJoin = 'round';
  polygonPath(ctx, x, y, size, 6, Math.PI / 6);
  ctx.stroke();
  polygonPath(ctx, x, y, size * 0.42, 4, 0);
  ctx.fill();
  ctx.restore();
}
