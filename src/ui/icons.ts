import { TAU } from '../game/math';
import { rgba, TOKENS } from '../render/color';
import { drawGlow } from '../render/glow';
import { polygonPath } from '../render/shapes';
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
  if (typeof icon === 'string' && (icon.endsWith('_prime') || icon.startsWith('evo:'))) {
    // 进化形态：沿用原武器图标，外加金色四角星芒
    const base = icon.startsWith('evo:') ? icon.slice(4) : icon.slice(0, -6);
    drawUpgradeIcon(ctx, base as UpgradeIcon, x, y, size, color);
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

/* ───────────────────────── 异变轮廓（v1.3） ─────────────────────────
 * 每个异变 id 一套专属轮廓：由几条图元拼成，全部异变同一画法（描边 + 同色淡底 + 辉光）。
 * 图元坐标与半径都以 size 为单位、相对图标中心（范围约 ±0.8），换尺寸不用改数据。 */

/** 顶点（x, y），单位 = size */
type Pt = readonly [number, number];
type Prim =
  /** 闭合多边形：f=1 实心，否则描边 + 淡底 */
  | { t: 'pg'; pts: readonly Pt[]; f?: 1 }
  /** 开放折线 */
  | { t: 'ln'; pts: readonly Pt[] }
  /** 椭圆 / 椭圆弧（a0→a1，弧度；缺省整圈） */
  | { t: 'arc'; rx: number; ry: number; a0?: number; a1?: number; x?: number; y?: number };
type Glyph = readonly Prim[];

/** 顶点表（把字面量标成元组数组，map 解构时才有类型） */
const pts = (p: readonly Pt[]): readonly Pt[] => p;
const pg = (...pts: Pt[]): Prim => ({ t: 'pg', pts });
const solid = (...pts: Pt[]): Prim => ({ t: 'pg', pts, f: 1 });
const ln = (...pts: Pt[]): Prim => ({ t: 'ln', pts });
/** 正 n 边形顶点（半径 r、旋转 a、圆心 x,y） */
function ring(r: number, n: number, a = 0, x = 0, y = 0): Pt[] {
  return Array.from({ length: n }, (_, i) => [x + Math.cos(a + (i / n) * TAU) * r, y + Math.sin(a + (i / n) * TAU) * r] as const);
}
/** n 角星顶点（外半径 r1、内半径 r2） */
function starPts(r1: number, r2: number, n: number, x = 0, y = 0): Pt[] {
  return Array.from({ length: n * 2 }, (_, i) => {
    const r = i % 2 === 0 ? r1 : r2;
    const a = -Math.PI / 2 + (i / (n * 2)) * TAU;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r] as const;
  });
}
/** 实心小点 */
const dot = (x: number, y: number, r = 0.11): Prim => solid(...ring(r, 10, 0, x, y));
/** 速度符号「›」（尖端正对 +x，整体平移到 x,y） */
const chev = (x: number, y: number, r: number): Prim => ln([x - r * 0.6, y - r], [x + r * 0.4, y], [x - r * 0.6, y + r]);
/** 实心箭头：尖端在 (x, y)，朝向 ang */
function arrow(x: number, y: number, ang: number, r: number): Prim {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const bx = x - c * r;
  const by = y - s * r;
  return solid([x, y], [bx - s * r * 0.55, by + c * r * 0.55], [bx + s * r * 0.55, by - c * r * 0.55]);
}
/** 盾形（k 为缩放） */
const shieldPts = (k = 1): Pt[] => pts([[0, -0.75], [0.58, -0.45], [0.6, 0.05], [0.36, 0.52], [0, 0.78], [-0.36, 0.52], [-0.6, 0.05], [-0.58, -0.45]]).map(([x, y]: Pt) => [x * k, y * k] as const);
/** 王冠（k 缩放，x 平移） */
const crownPts = (k = 1, x = 0): Pt[] => pts([[-0.6, 0.45], [-0.62, -0.3], [-0.3, 0.02], [0, -0.48], [0.3, 0.02], [0.62, -0.3], [0.6, 0.45]]).map(([px, py]: Pt) => [x + px * k, py * k] as const);
/** 三道爪痕 */
const claw = (x: number, y: number): Prim[] => [
  ln([x - 0.34, y - 0.5], [x - 0.12, y - 0.05], [x - 0.1, y + 0.5]),
  ln([x, y - 0.58], [x + 0.1, y - 0.05], [x + 0.04, y + 0.5]),
  ln([x + 0.34, y - 0.5], [x + 0.32, y - 0.05], [x + 0.18, y + 0.5]),
];
/** 波浪线（三条） */
const waves = (): Prim[] => [-0.36, 0, 0.36].map((cy) => ln([-0.7, cy], [-0.47, cy - 0.14], [-0.23, cy], [0, cy - 0.14], [0.23, cy], [0.47, cy - 0.14], [0.7, cy]));
/** 闪电（实心） */
const bolt = (k = 1, x = 0, y = 0): Prim => solid(...pts([[0.18, -0.72], [-0.32, 0.06], [-0.04, 0.1], [-0.2, 0.72], [0.34, -0.12], [0.04, -0.08]]).map(([px, py]: Pt) => [x + px * k, y + py * k] as const));
/** 十字准星（缺圆心点） */
const cross = (r: number): Prim[] => [ln([0, -r], [0, -r * 0.45]), ln([0, r * 0.45], [0, r]), ln([-r, 0], [-r * 0.45, 0]), ln([r * 0.45, 0], [r, 0])];
/** 沙漏 */
const hourglass = (k = 1): Prim[] => [ln(...pts([[-0.45, -0.6], [0.45, -0.6], [-0.45, 0.6], [0.45, 0.6]]).map(([x, y]: Pt) => [x * k, y * k] as const)), solid(...pts([[-0.14, 0.14], [0.14, 0.14], [0, 0.42]]).map(([x, y]: Pt) => [x * k, y * k] as const))];
/** 水滴 */
const dropPts = (k = 1, x = 0, y = 0): Pt[] => pts([[0, -0.7], [0.34, -0.16], [0.5, 0.14], [0.42, 0.46], [0.2, 0.64], [0, 0.68], [-0.2, 0.64], [-0.42, 0.46], [-0.5, 0.14], [-0.34, -0.16]]).map(([px, py]: Pt) => [x + px * k, y + py * k] as const);

/** 各异变的轮廓（id → 图元） */
const MUTATION_GLYPH: Readonly<Record<string, Glyph>> = {
  // ── 敌方：速度 / 数量 ──
  swiftHorde: [chev(-0.46, 0, 0.24), chev(0, 0, 0.24), chev(0.46, 0, 0.24)],
  sprinters: [chev(-0.18, 0, 0.46), chev(0.34, 0, 0.46), ln([-0.74, -0.5], [-0.1, -0.5]), ln([-0.74, 0.5], [-0.1, 0.5])],
  crawlers: [dot(-0.5, -0.24), dot(-0.18, -0.3), dot(0.14, -0.26), dot(0.46, -0.3), dot(-0.34, 0.2), dot(-0.02, 0.26), dot(0.3, 0.2), ln([-0.72, 0.56], [0.72, 0.56])],
  denseHorde: [-0.36, 0, 0.36].flatMap((cy) => [-0.36, 0, 0.36].map((cx) => dot(cx, cy, 0.1))),
  endlessTide: waves(),
  trickle: [{ t: 'arc', rx: 0.4, ry: 0.4, x: -0.22, y: 0.04 }, dot(0.4, -0.34, 0.12), dot(0.5, 0.16, 0.12), dot(0.26, 0.44, 0.1)],
  swarmMind: [pg(...ring(0.62, 6, Math.PI / 6)), ln([-0.36, 0], [0.16, 0]), arrow(0.36, 0, 0, 0.2), ln([0.5, -0.26], [0.5, 0.26])],
  regenerating: [{ t: 'arc', rx: 0.56, ry: 0.56, a0: 0.5, a1: 5.6 }, arrow(Math.cos(0.5) * 0.56, Math.sin(0.5) * 0.56, 0.5 + Math.PI / 2, 0.24), dot(0, 0, 0.12)],
  frenzy: [chev(-0.3, 0, 0.5), ...claw(0.3, 0)],
  rangedHorde: [ln([-0.66, 0.5], [0.46, -0.42]), arrow(0.62, -0.55, -Math.PI / 4, 0.28), ln([-0.66, 0.2], [-0.4, 0.5]), ln([-0.36, 0.54], [-0.1, 0.84])],
  ironRain: [arrow(-0.42, 0.5, Math.PI / 2, 0.3), ln([-0.42, -0.6], [-0.42, 0.3]), arrow(0.02, 0.66, Math.PI / 2, 0.3), ln([0.02, -0.5], [0.02, 0.46]), arrow(0.46, 0.38, Math.PI / 2, 0.3), ln([0.46, -0.68], [0.46, 0.18])],

  // ── 敌方：生命 / 伤害 ──
  armoredHorde: [pg(...shieldPts()), ln([0, -0.45], [0, 0.45])],
  ironHide: [pg(...shieldPts()), pg(...shieldPts(0.58))],
  titan: [pg([-0.74, 0.6], [-0.66, -0.1], [-0.3, -0.36], [0.3, -0.36], [0.66, -0.1], [0.74, 0.6]), dot(0, -0.56, 0.17), ln([-0.3, 0.6], [-0.3, 0.1]), ln([0.3, 0.6], [0.3, 0.1])],
  glassCannon: [pg(...ring(0.66, 4, 0)), ln([0, -0.66], [-0.1, -0.2], [0.12, 0.04], [-0.06, 0.34], [0, 0.66]), solid([0, -0.66], [0.18, -0.3], [0.02, -0.22])],
  glassFortress: [pg([-0.56, 0.66], [-0.56, -0.5], [-0.34, -0.5], [-0.34, -0.28], [-0.1, -0.28], [-0.1, -0.5], [0.14, -0.5], [0.14, -0.28], [0.38, -0.28], [0.38, -0.5], [0.58, -0.5], [0.58, 0.66]), ln([0.04, -0.1], [-0.12, 0.18], [0.06, 0.34], [-0.04, 0.62])],
  savage: claw(0, 0),
  brutal: [pg([-0.7, -0.34], [-0.46, 0.42], [-0.24, -0.1], [0, 0.5], [0.24, -0.1], [0.46, 0.42], [0.7, -0.34], [0.7, -0.34]), ln([-0.7, -0.34], [0.7, -0.34]), dot(-0.46, -0.5, 0.09), dot(0, -0.5, 0.09), dot(0.46, -0.5, 0.09)],
  apocalypse: [pg(...starPts(0.72, 0.4, 8)), dot(0, 0, 0.13)],
  bloodMoon: [{ t: 'arc', rx: 0.56, ry: 0.56, x: -0.08, y: -0.1 }, { t: 'arc', rx: 0.46, ry: 0.46, x: 0.2, y: -0.18 }, solid(...dropPts(0.34, 0.3, 0.46))],

  // ── 精英 / Boss ──
  eliteHunt: [pg(...starPts(0.7, 0.3, 5))],
  eliteParade: [{ t: 'arc', rx: 0.74, ry: 0.36 }, pg(...starPts(0.28, 0.12, 5, -0.36, 0)), pg(...starPts(0.28, 0.12, 5, 0.36, 0))],
  bossRush: [pg(...crownPts()), ln([-0.6, 0.2], [0.6, 0.2])],
  twinBoss: [pg(...crownPts(0.6, -0.36)), pg(...crownPts(0.6, 0.36))],
  hunters: [arrow(-0.68, -0.68, Math.PI / 4, 0.26), arrow(0.68, -0.68, (3 * Math.PI) / 4, 0.26), arrow(0, 0.74, -Math.PI / 2, 0.26), dot(0, 0, 0.15)],

  // ── 烬环 ──
  stormRampage: [{ t: 'arc', rx: 0.74, ry: 0.74 }, ...[Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4].map((a) => arrow(Math.cos(a) * 0.3, Math.sin(a) * 0.3, a + Math.PI, 0.3))],
  stormFury: [{ t: 'arc', rx: 0.74, ry: 0.74 }, bolt(0.8, 0, 0)],
  burningEdge: [{ t: 'arc', rx: 0.6, ry: 0.6 }, ...[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((a) => arrow(Math.cos(a) * 0.82, Math.sin(a) * 0.82, a, 0.3))],
  calmStorm: [{ t: 'arc', rx: 0.7, ry: 0.7 }, solid([-0.26, -0.3], [-0.06, -0.3], [-0.06, 0.3], [-0.26, 0.3]), solid([0.06, -0.3], [0.26, -0.3], [0.26, 0.3], [0.06, 0.3])],

  // ── 玩家被削弱（轮廓外再压一道警报色斜杠） ──
  dullRounds: [pg([-0.24, -0.62], [0.24, -0.62], [0.24, 0.3], [0.12, 0.3], [0.12, 0.62], [-0.12, 0.62], [-0.12, 0.3], [-0.24, 0.3]), ln([-0.24, 0.3], [0.24, 0.3]), ln([-0.24, 0.46], [0.24, 0.46])],
  rustyBlades: [pg([0.02, -0.74], [0.2, -0.2], [0.12, -0.12], [0.24, -0.02], [0.14, 0.06], [0.06, 0.3], [-0.1, 0.2]), ln([-0.5, 0.4], [-0.16, 0.06]), ln([-0.56, 0.56], [-0.28, 0.28]), ln([-0.66, 0.66], [-0.62, 0.62])],
  greedPenalty: [{ t: 'arc', rx: 0.44, ry: 0.44, a0: Math.PI, a1: TAU, x: 0, y: 0.18 }, ln([-0.44, 0.18], [-0.44, 0.6]), ln([0.44, 0.18], [0.44, 0.6]), dot(0.62, -0.5, 0.13)],
  shortArms: [{ t: 'arc', rx: 0.44, ry: 0.44, a0: -0.9, a1: 0.9, x: -0.5, y: 0 }, dot(0.6, 0, 0.13), ln([0.08, 0], [0.2, 0]), ln([0.32, 0], [0.44, 0])],
  heavyBoots: [pg([-0.2, -0.66], [0.14, -0.66], [0.14, 0.1], [0.6, 0.36], [0.62, 0.62], [-0.2, 0.62]), solid([-0.44, -0.52], [-0.2, -0.52], [-0.2, -0.22], [-0.44, -0.22]), ln([-0.2, -0.4], [0.14, -0.4])],
  slowHands: hourglass(),
  frailBody: [dot(0, -0.56, 0.16), pg([-0.14, -0.32], [0.14, -0.32], [0.1, 0.26], [-0.1, 0.26]), ln([-0.08, 0.26], [-0.16, 0.7]), ln([0.08, 0.26], [0.16, 0.7]), ln([-0.14, -0.16], [-0.4, 0.1]), ln([0.14, -0.16], [0.4, 0.1])],
  noHealing: [pg(...dropPts(0.92, 0, 0.04))],
  scarceLoot: [pg([-0.62, -0.2], [-0.5, -0.54], [0.5, -0.54], [0.62, -0.2], [0.62, 0.56], [-0.62, 0.56]), ln([-0.62, -0.2], [0.62, -0.2]), ln([-0.26, 0.16], [-0.08, 0.16]), ln([0.1, 0.16], [0.28, 0.16])],
  darkNight: [{ t: 'arc', rx: 0.72, ry: 0.72 }, ...[0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * TAU + Math.PI / 6; return ln([Math.cos(a) * 0.72, Math.sin(a) * 0.72], [Math.cos(a) * 0.4, Math.sin(a) * 0.4]); }), dot(0, 0, 0.12)],
  famine: [{ t: 'arc', rx: 0.58, ry: 0.5, a0: 0, a1: Math.PI, y: -0.16 }, ln([-0.58, -0.16], [0.58, -0.16]), ln([-0.3, 0.56], [0.3, 0.56])],

  // ── 玩家受益 / 有得有失 ──
  adrenaline: [bolt(1, 0, 0)],
  quickdraw: [{ t: 'arc', rx: 0.46, ry: 0.46 }, ...cross(0.74), ln([0, 0], [0, -0.3]), ln([0, 0], [0.2, 0.1]), dot(0, 0, 0.08)],
  keenEye: [{ t: 'arc', rx: 0.7, ry: 0.44, a0: Math.PI, a1: TAU }, { t: 'arc', rx: 0.7, ry: 0.44, a0: 0, a1: Math.PI }, dot(0, 0, 0.2)],
  vampiric: [solid([-0.4, -0.5], [-0.12, -0.5], [-0.26, 0.1]), solid([0.12, -0.5], [0.4, -0.5], [0.26, 0.1]), solid(...dropPts(0.4, 0, 0.42))],
  thickSkin: [pg(...ring(0.7, 6, Math.PI / 6)), pg(...ring(0.4, 6, Math.PI / 6))],
  fastLearner: [ln([-0.62, 0.6], [-0.62, 0.2]), ln([-0.22, 0.6], [-0.22, -0.1]), ln([0.18, 0.6], [0.18, -0.4]), arrow(0.56, -0.56, -Math.PI / 4, 0.32), ln([0.1, -0.14], [0.5, -0.52])],
  regenerator: [{ t: 'arc', rx: 0.68, ry: 0.68 }, solid([-0.13, -0.44], [0.13, -0.44], [0.13, -0.13], [0.44, -0.13], [0.44, 0.13], [0.13, 0.13], [0.13, 0.44], [-0.13, 0.44], [-0.13, 0.13], [-0.44, 0.13], [-0.44, -0.13], [-0.13, -0.13])],
  secondWind: [{ t: 'arc', rx: 0.66, ry: 0.66, a0: -1.2, a1: 2.2 }, { t: 'arc', rx: 0.42, ry: 0.42, a0: 2.2, a1: 5.4, x: 0.06, y: 0.06 }, { t: 'arc', rx: 0.18, ry: 0.18, a0: -0.9, a1: 2.4, x: 0.02, y: 0.02 }, arrow(Math.cos(-1.2) * 0.66, Math.sin(-1.2) * 0.66, -1.2 - Math.PI / 2, 0.22)],
  lucky: [{ t: 'arc', rx: 0.3, ry: 0.3, x: -0.26, y: -0.22 }, { t: 'arc', rx: 0.3, ry: 0.3, x: 0.26, y: -0.22 }, { t: 'arc', rx: 0.3, ry: 0.3, x: -0.26, y: 0.3 }, { t: 'arc', rx: 0.3, ry: 0.3, x: 0.26, y: 0.3 }, ln([0, 0.3], [0.12, 0.74])],
  hoarder: [pg([-0.5, 0.66], [-0.62, 0.1], [-0.3, -0.3], [0.3, -0.3], [0.62, 0.1], [0.5, 0.66]), ln([-0.3, -0.3], [0.3, -0.3]), ln([-0.34, -0.48], [0.34, -0.48]), dot(-0.2, 0.2, 0.1), dot(0.06, 0.3, 0.1), dot(0.3, 0.14, 0.1)],
  overcharge: [ln([-0.2, -0.5], [-0.2, 0.5]), ln([-0.02, -0.5], [-0.02, 0.5]), { t: 'arc', rx: 0.5, ry: 0.62, a0: -1.1, a1: 1.1, x: 0.22, y: 0 }, bolt(0.34, -0.5, 0)],
};

/** 没登记的 id（以后新增异变）：圆环 + 中心点 */
const FALLBACK_GLYPH: Glyph = [{ t: 'arc', rx: 0.66, ry: 0.66 }, dot(0, 0, 0.16)];

/** 压斜杠的「削弱玩家」类异变 */
const DEBUFF_IDS: ReadonlySet<string> = new Set(['dullRounds', 'rustyBlades', 'greedPenalty', 'shortArms', 'heavyBoots', 'slowHands', 'frailBody', 'noHealing', 'scarceLoot', 'darkNight', 'famine']);

/** 按图元表画一套轮廓（坐标以 size 为单位） */
function drawGlyph(ctx: CanvasRenderingContext2D, g: Glyph, x: number, y: number, s: number, color: string): void {
  ctx.fillStyle = rgba(color, 0.22);
  ctx.strokeStyle = color;
  for (const m of g) {
    ctx.beginPath();
    if (m.t === 'arc') {
      ctx.ellipse(x + (m.x ?? 0) * s, y + (m.y ?? 0) * s, m.rx * s, m.ry * s, 0, m.a0 ?? 0, m.a1 ?? TAU);
      if (m.a0 === undefined) {
        ctx.fill();
        ctx.stroke();
      } else ctx.stroke();
      continue;
    }
    m.pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(x + px * s, y + py * s) : ctx.lineTo(x + px * s, y + py * s)));
    if (m.t === 'pg') {
      ctx.closePath();
      if (m.f === 1) {
        ctx.fillStyle = color;
        ctx.fill();
        ctx.fillStyle = rgba(color, 0.22);
      } else {
        ctx.fill();
        ctx.stroke();
      }
    } else ctx.stroke();
  }
}

/**
 * 异变图标（v1.3）：每个异变 id 一套专属轮廓（见 MUTATION_GLYPH），同一画法只换身份色；
 * 「削弱玩家」类额外压一道警报色斜杠。未知 id 回退到圆环 + 中心点。
 */
export function drawMutationIcon(
  ctx: CanvasRenderingContext2D,
  id: MutationId,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(ctx, color, x, y, size * 1.8, 0.45);
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.5, size * 0.1);
  drawGlyph(ctx, MUTATION_GLYPH[id] ?? FALLBACK_GLYPH, x, y, size, color);
  ctx.restore();
  if (DEBUFF_IDS.has(id)) drawStrike(ctx, x, y, size);
}

/** v1.6.5：异变用了生成图之后，「削弱玩家」类仍要在图标上压一道警报色斜杠，一眼分得出利弊 */
export function drawMutationDebuffMark(ctx: CanvasRenderingContext2D, id: MutationId, x: number, y: number, s: number): void {
  if (DEBUFF_IDS.has(id)) drawStrike(ctx, x, y, s);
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

/** 单色矢量挂锁图标（替代系统 Emoji 🔒），以 (x, y) 为中心、size 为半径 */
export function drawLockIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string = TOKENS.muted,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.3, size * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const bw = size * 1.35;
  const bh = size * 1.05;
  const bx = x - bw / 2;
  const by = y - size * 0.1;
  // 锁梁（上半圆拱）
  ctx.beginPath();
  ctx.arc(x, by, size * 0.44, Math.PI, 0);
  ctx.stroke();
  // 锁身
  ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.round(bw) - 1, Math.round(bh) - 1);
  // 锁孔小点
  ctx.beginPath();
  ctx.arc(x, by + bh * 0.52, Math.max(1, size * 0.16), 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** 单色矢量闪电图标（替代系统 Emoji ⚡），以 (x, y) 为中心、size 为半径 */
export function drawBoltIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string = TOKENS.signal,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + size * 0.22, y - size * 0.92);
  ctx.lineTo(x - size * 0.52, y + size * 0.08);
  ctx.lineTo(x - size * 0.04, y + size * 0.08);
  ctx.lineTo(x - size * 0.24, y + size * 0.92);
  ctx.lineTo(x + size * 0.52, y - size * 0.08);
  ctx.lineTo(x + size * 0.04, y - size * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** 单色矢量喇叭静音开关图标，以 (x, y) 为中心、size 为半径 */
export function drawSpeakerIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  muted: boolean,
  color: string = TOKENS.bone,
  alpha = 1,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.18);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // 喇叭主体
  ctx.beginPath();
  ctx.moveTo(x - size * 0.78, y - size * 0.28);
  ctx.lineTo(x - size * 0.35, y - size * 0.28);
  ctx.lineTo(x + size * 0.15, y - size * 0.72);
  ctx.lineTo(x + size * 0.15, y + size * 0.72);
  ctx.lineTo(x - size * 0.35, y + size * 0.28);
  ctx.lineTo(x - size * 0.78, y + size * 0.28);
  ctx.closePath();
  ctx.fill();
  if (muted) {
    // 静音：右侧小叉
    const cx = x + size * 0.56;
    const r = size * 0.28;
    ctx.beginPath();
    ctx.moveTo(cx - r, y - r);
    ctx.lineTo(cx + r, y + r);
    ctx.moveTo(cx + r, y - r);
    ctx.lineTo(cx - r, y + r);
    ctx.stroke();
  } else {
    // 发声：两道声波弧
    ctx.beginPath();
    ctx.arc(x + size * 0.16, y, size * 0.4, -0.72, 0.72);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + size * 0.16, y, size * 0.72, -0.78, 0.78);
    ctx.stroke();
  }
  ctx.restore();
}
