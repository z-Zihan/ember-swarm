import type { Enemy } from '../entities/Enemy';
import type { Player } from '../entities/Player';
import { TAU } from '../game/math';
import { mix, PALETTE, rgba, TOKENS } from './color';
import { drawGlow } from './glow';

/**
 * 生物造型：玩家与各类敌人的程序化矢量绘制。
 * 约定：每个绘制函数都在「局部坐标」下工作（原点为实体中心，+x 为朝向），
 * 由调用方负责 save/translate/rotate；动画全部由 age / 时间的 sin 驱动，不保存额外状态。
 * 性能：同屏 200+ 敌人，单个敌人控制在少量 path 调用内，辉光统一走 drawGlow 贴图。
 */

const WHITE = '#ffffff';
/** 敌人暗部底色：主色与墨黑混合，避免半透明叠加时糊成一片 */
const SHADE_T = 0.78;

/** drawGlow 会把 globalAlpha 重置为 1；这里乘上并恢复当前 alpha，保证淡入/闪烁不被打断 */
function glow(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, radius: number, alpha: number): void {
  const base = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter';
  drawGlow(ctx, color, x, y, radius, alpha * base);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = base;
}

// ───────────────────────── 玩家 ─────────────────────────

const CLOAK_COLOR = '#1f1b18';
const BODY_COLOR = '#3a2f27';

/**
 * 余烬幸存者：兜帽 + 披风的矮壮探险者。
 * 左右按朝向镜像（剪影始终直立），披风随移动向后飘、下摆波动，移动时上下 bob。
 */
export function drawPlayerFigure(ctx: CanvasRenderingContext2D, p: Player, t: number): void {
  const move = p.moving ? 1 : 0;
  const dir = p.facing.x < -0.05 ? -1 : 1;
  // 移动时小跳步，静止时缓慢呼吸
  const bob = move ? -Math.abs(Math.sin(t * 11)) * 2 : Math.sin(t * 2) * 0.5;
  // 披风后飘量：横向移动越多飘得越远，纵向移动时下摆略微上扬
  const drift = -(2 + move * 4 * Math.abs(p.facing.x));
  const lift = move * p.facing.y * -2;
  const wave = Math.sin(t * (move ? 13 : 3)) * (move ? 1.8 : 0.6);
  const stride = move ? Math.sin(t * 14) * 2.4 : 0;
  const flash = p.flash > 0;
  const outline = flash ? WHITE : PALETTE.player;

  ctx.save();
  ctx.translate(p.x, p.y);

  // 脚下阴影（不随 bob 移动）
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 13, 10, 3.5, 0, 0, TAU);
  ctx.fill();

  ctx.translate(0, bob);
  ctx.scale(dir, 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = outline;

  // 双脚（在披风之下，交替迈步）
  ctx.fillStyle = flash ? WHITE : BODY_COLOR;
  ctx.beginPath();
  ctx.roundRect(-4 + stride, 9, 4, 4.5, 1.5);
  ctx.roundRect(1 - stride, 9, 4, 4.5, 1.5);
  ctx.fill();
  ctx.stroke();

  // 披风：从肩部垂下，破碎下摆向后飘动
  ctx.fillStyle = flash ? WHITE : CLOAK_COLOR;
  ctx.beginPath();
  ctx.moveTo(-3, -9);
  ctx.quadraticCurveTo(-9 + drift * 0.6, -2, -12 + drift + wave, 10 + lift);
  ctx.lineTo(-8 + drift * 0.6, 9 + lift * 0.6 - wave * 0.5);
  ctx.lineTo(-5 + drift * 0.4 - wave * 0.5, 12.5 + lift * 0.4);
  ctx.lineTo(-1, 10.5);
  ctx.lineTo(4 + wave * 0.3, 12);
  ctx.quadraticCurveTo(8, 3, 6, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 前襟（披风开口处露出的衣物，无描边）+ 腰带
  ctx.fillStyle = flash ? WHITE : BODY_COLOR;
  ctx.beginPath();
  ctx.moveTo(0, -5);
  ctx.quadraticCurveTo(7, -3, 5.5, 10);
  ctx.lineTo(0.5, 10);
  ctx.quadraticCurveTo(-1, 2, 0, -5);
  ctx.fill();
  ctx.strokeStyle = rgba(PALETTE.emberHot, 0.75);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-0.5, 4.5);
  ctx.lineTo(6, 4.5);
  ctx.stroke();

  // 兜帽：圆顶 + 向后拖曳的软尖
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = outline;
  ctx.fillStyle = flash ? WHITE : CLOAK_COLOR;
  ctx.beginPath();
  ctx.moveTo(-6, -5);
  ctx.quadraticCurveTo(-8, -10, -11 + drift * 0.4, -14 + wave * 0.3);
  ctx.quadraticCurveTo(-6, -20.5, 1, -20);
  ctx.bezierCurveTo(7, -19.5, 10, -13, 8, -6);
  ctx.quadraticCurveTo(1, -3, -6, -5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 兜帽开口（脸部阴影）+ 发光的眼
  ctx.fillStyle = flash ? WHITE : TOKENS.ink;
  ctx.beginPath();
  ctx.ellipse(5, -11.5, 2.8, 3.6, 0, 0, TAU);
  ctx.fill();
  if (!flash) {
    ctx.fillStyle = PALETTE.playerCore;
    ctx.fillRect(5.4, -12.4, 1.6, 1.3);
  }

  // 胸口核心：呼吸灯
  const breathe = 0.5 + Math.sin(t * 6) * 0.5;
  glow(ctx, PALETTE.emberHot, 3, 0, 9 + breathe * 3, 0.5 + breathe * 0.4);
  ctx.fillStyle = PALETTE.playerCore;
  ctx.beginPath();
  ctx.arc(3, 0, 1.8 + breathe * 0.6, 0, TAU);
  ctx.fill();

  ctx.restore();
}

// ───────────────────────── 敌人 ─────────────────────────

/** 按种类分发到专用造型；调用方已设置好出生淡入的 globalAlpha */
export function drawCreature(ctx: CanvasRenderingContext2D, e: Enemy): void {
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (e.def.kind) {
    case 'swarmer':
      ctx.rotate(e.angle);
      drawBeetle(ctx, e);
      break;
    case 'brute':
      ctx.rotate(e.angle);
      drawBrute(ctx, e);
      break;
    case 'elite':
      ctx.rotate(e.angle);
      drawKnight(ctx, e);
      break;
    case 'boss':
      drawKing(ctx, e);
      break;
    case 'mantis':
      ctx.rotate(e.angle);
      drawMantis(ctx, e);
      break;
    case 'spitter':
      drawSpitter(ctx, e);
      break;
    case 'bomber':
      drawBomber(ctx, e);
      break;
  }
  ctx.restore();
}

/** 余烬虫：椭圆甲壳 + 头 + 摆动触角 + 6 条交替迈动的短腿 */
function drawBeetle(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.radius;
  const color = e.def.color;
  const flash = e.flash > 0;
  const gait = e.age * 22;

  // 腿 + 触角：一次 stroke
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const lx = (i - 1) * 0.42 * r;
    for (const side of [-1, 1]) {
      // 三角步态：同侧相邻腿反相，左右也反相
      const swing = Math.sin(gait + (i + (side > 0 ? 1 : 0)) * Math.PI) * 0.28 * r;
      ctx.moveTo(lx, side * 0.4 * r);
      ctx.lineTo(lx + swing, side * 1.05 * r);
    }
  }
  const sway = Math.sin(e.age * 9) * 0.18 * r;
  ctx.moveTo(0.85 * r, -0.12 * r);
  ctx.quadraticCurveTo(1.3 * r, -0.3 * r, 1.55 * r, -0.55 * r + sway);
  ctx.moveTo(0.85 * r, 0.12 * r);
  ctx.quadraticCurveTo(1.3 * r, 0.3 * r, 1.55 * r, 0.55 * r - sway);
  ctx.stroke();

  // 甲壳
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, SHADE_T);
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(-0.15 * r, 0, 0.78 * r, 0.58 * r, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  // 鞘翅中缝
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-0.9 * r, 0);
  ctx.lineTo(0.3 * r, 0);
  ctx.stroke();

  // 头
  ctx.fillStyle = flash ? WHITE : color;
  ctx.beginPath();
  ctx.arc(0.68 * r, 0, 0.3 * r, 0, TAU);
  ctx.fill();

  // 背部余烬斑点
  ctx.fillStyle = flash ? WHITE : PALETTE.emberHot;
  ctx.beginPath();
  ctx.arc(-0.35 * r, -0.22 * r, 0.12 * r, 0, TAU);
  ctx.arc(-0.35 * r, 0.22 * r, 0.12 * r, 0, TAU);
  ctx.fill();
}

/** 熔壳兽：发光熔岩底 + 4 块起伏的岩甲（缝隙透出熔光）+ 小短腿 */
function drawBrute(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.radius;
  const color = e.def.color;
  const flash = e.flash > 0;
  const step = e.age * 8;

  // 四条短腿，对角同步
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, 0.6);
  ctx.beginPath();
  for (const [lx, side, phase] of [[0.45, -1, 0], [0.45, 1, 1], [-0.45, -1, 1], [-0.45, 1, 0]] as const) {
    const off = Math.sin(step + phase * Math.PI) * 0.14 * r;
    ctx.ellipse((lx * r) + off, side * 0.82 * r, 0.22 * r, 0.16 * r, 0, 0, TAU);
  }
  ctx.fill();

  // 熔岩底层：缝隙里透出的光，随时间脉动
  const heat = 0.65 + Math.sin(e.age * 3) * 0.2;
  ctx.fillStyle = flash ? WHITE : mix(PALETTE.ember, PALETTE.emberHot, heat);
  ctx.beginPath();
  ctx.arc(0, 0, 0.88 * r, 0, TAU);
  ctx.fill();

  // 岩甲：从尾到头绘制，每块各自轻微起伏
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, 0.68);
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 4; i++) {
    const cx = (-0.55 + i * 0.36) * r;
    const lift = 1 + Math.sin(step * 0.75 + i * 1.3) * 0.05;
    const ry = (i === 0 || i === 3 ? 0.62 : 0.84) * r * lift;
    ctx.beginPath();
    ctx.ellipse(cx, 0, 0.2 * r * lift, ry, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }

  // 头部 + 一对熔光小眼
  ctx.beginPath();
  ctx.arc(0.88 * r, 0, 0.26 * r, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = flash ? WHITE : PALETTE.emberHot;
  ctx.fillRect(0.92 * r, -0.14 * r, 0.1 * r, 0.08 * r);
  ctx.fillRect(0.92 * r, 0.06 * r, 0.1 * r, 0.08 * r);
}

/** 炽焰精英：盾形躯体 + 头盔 + 前伸长剑 + 身后飘动的火焰缨带（蓄力时变亮） */
function drawKnight(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.radius;
  const color = e.def.color;
  const flash = e.flash > 0;
  const charging = e.dashPhase === 'windup';
  const dashing = e.dashPhase === 'dash';

  // 火焰缨带：三条从背后拖出的波浪带
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = charging ? rgba('#fff1c9', 0.95) : rgba(color, dashing ? 0.85 : 0.6);
  for (let i = 0; i < 3; i++) {
    const side = i - 1;
    const len = (dashing ? 1.9 : 1.4) * r;
    const w = Math.sin(e.age * 10 + i * 2) * 0.35 * r;
    ctx.lineWidth = (charging ? 3.5 : 2.5) - Math.abs(side) * 0.8;
    ctx.beginPath();
    ctx.moveTo(-0.6 * r, side * 0.3 * r);
    ctx.quadraticCurveTo(-0.6 * r - len * 0.5, side * 0.45 * r + w, -0.6 * r - len, side * 0.6 * r - w * 0.6);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  // 长剑：从右手前伸
  ctx.strokeStyle = flash ? WHITE : '#fbf8f1';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0.3 * r, 0.55 * r);
  ctx.lineTo(1.75 * r, 0.55 * r);
  ctx.stroke();
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0.45 * r, 0.32 * r);
  ctx.lineTo(0.45 * r, 0.78 * r);
  ctx.stroke();

  // 盾形躯体
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, SHADE_T);
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0.95 * r, 0);
  ctx.lineTo(0.25 * r, -0.78 * r);
  ctx.lineTo(-0.7 * r, -0.6 * r);
  ctx.lineTo(-0.9 * r, 0);
  ctx.lineTo(-0.7 * r, 0.6 * r);
  ctx.lineTo(0.25 * r, 0.78 * r);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 头盔 + 发光目缝
  ctx.beginPath();
  ctx.arc(0.1 * r, 0, 0.38 * r, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = flash ? WHITE : charging ? '#fff1c9' : color;
  ctx.fillRect(0.22 * r, -0.2 * r, 0.12 * r, 0.4 * r);
}

/** 烬王：大躯体 + 缓慢公转的 6 根棘刺 + 三核多眼（召唤前闪烁） */
function drawKing(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.radius;
  const color = e.def.color;
  const flash = e.flash > 0;
  const shade = flash ? WHITE : mix(color, TOKENS.ink, SHADE_T);

  // 棘刺：独立于朝向缓慢旋转，一次 fill + stroke
  const spin = e.age * 0.4;
  ctx.fillStyle = shade;
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = spin + (i / 6) * TAU;
    const pulse = 1 + Math.sin(e.age * 2 + i) * 0.05;
    ctx.moveTo(Math.cos(a - 0.2) * 0.7 * r, Math.sin(a - 0.2) * 0.7 * r);
    ctx.lineTo(Math.cos(a) * 1.3 * r * pulse, Math.sin(a) * 1.3 * r * pulse);
    ctx.lineTo(Math.cos(a + 0.2) * 0.7 * r, Math.sin(a + 0.2) * 0.7 * r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // 朝向玩家的躯体与一对前钳
  ctx.rotate(e.angle);
  const pinch = Math.sin(e.age * 3) * 0.06 * r;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(0.55 * r, side * 0.5 * r);
    ctx.quadraticCurveTo(1.2 * r, side * (0.55 * r + pinch), 1.15 * r, side * (0.12 * r + pinch));
    ctx.lineTo(0.95 * r, side * 0.3 * r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.82 * r, 0.75 * r, 0, 0, TAU);
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.stroke();
  // 甲壳内缘 + 背部分节
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.45);
  ctx.beginPath();
  ctx.ellipse(0.05 * r, 0, 0.58 * r, 0.52 * r, 0, 0, TAU);
  for (const sx of [-0.62, -0.42]) {
    const h = Math.sqrt(1 - (sx / 0.82) ** 2) * 0.75 * r;
    ctx.moveTo(sx * r, -h);
    ctx.lineTo(sx * r, h);
  }
  ctx.stroke();

  // 三核：召唤前 0.8s 高频闪烁
  const summoning = e.def.summonInterval > 0 && e.summonTimer < 0.8;
  const lit = summoning ? Math.sin(e.age * 40) > 0 : true;
  const coreColor = lit ? PALETTE.gold : color;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    const cx = 0.15 * r + Math.cos(a) * 0.28 * r;
    const cy = Math.sin(a) * 0.28 * r;
    glow(ctx, coreColor, cx, cy, r * (summoning && lit ? 0.6 : 0.4), 1);
  }
  ctx.fillStyle = flash ? WHITE : summoning && lit ? '#fff1c9' : PALETTE.gold;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    const cx = 0.15 * r + Math.cos(a) * 0.28 * r;
    const cy = Math.sin(a) * 0.28 * r;
    ctx.moveTo(cx + 0.1 * r, cy);
    ctx.arc(cx, cy, 0.1 * r, 0, TAU);
  }
  ctx.fill();
}

/** 迅螳：细长躯干 + 一对镰刀前肢（蓄力时高举张开）+ 后腿 */
function drawMantis(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.radius;
  const color = e.def.color;
  const flash = e.flash > 0;
  const raised = e.dashPhase === 'windup' ? 1 : 0;
  const gait = e.age * 18;

  // 后腿
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.8);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const swing = Math.sin(gait + (side > 0 ? Math.PI : 0)) * 0.2 * r;
    ctx.moveTo(-0.2 * r, side * 0.2 * r);
    ctx.lineTo(-0.5 * r + swing, side * 0.95 * r);
    ctx.moveTo(-0.55 * r, side * 0.15 * r);
    ctx.lineTo(-1.0 * r - swing, side * 0.8 * r);
  }
  ctx.stroke();

  // 镰刀前肢：根部 → 肘 → 向内回钩的刃尖
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const spread = 0.75 + raised * 0.35;
    ctx.moveTo(0.35 * r, side * 0.2 * r);
    ctx.lineTo(0.85 * r, side * spread * r);
    ctx.quadraticCurveTo(1.35 * r, side * (spread - 0.05) * r, 1.25 * r, side * (spread - 0.5) * r);
  }
  ctx.stroke();

  // 躯干（细长）
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, SHADE_T);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(-0.3 * r, 0, 0.85 * r, 0.3 * r, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();

  // 三角头 + 复眼
  ctx.beginPath();
  ctx.moveTo(0.85 * r, 0);
  ctx.lineTo(0.4 * r, -0.32 * r);
  ctx.lineTo(0.4 * r, 0.32 * r);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = flash ? WHITE : '#f4fbff';
  ctx.fillRect(0.45 * r, -0.28 * r, 0.14 * r, 0.14 * r);
  ctx.fillRect(0.45 * r, 0.14 * r, 0.14 * r, 0.14 * r);
}

/** 射击前的蓄能提示时长 */
const SPIT_TELL = 0.45;

/** 荆棘炮：缓转的荆棘球茎 + 朝向玩家的炮口（开火前鼓胀发亮） */
function drawSpitter(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.radius;
  const color = e.def.color;
  const flash = e.flash > 0;
  const charge = e.fireTimer < SPIT_TELL ? 1 - Math.max(0, e.fireTimer) / SPIT_TELL : 0;

  // 荆棘外圈（8 根刺，缓慢自转）
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, 0.7);
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const spin = e.age * 0.8;
  for (let i = 0; i < 16; i++) {
    const a = spin + (i / 16) * TAU;
    const rr = i % 2 === 0 ? 1.05 * r : 0.68 * r;
    if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 炮口：朝向玩家，开火前变粗
  ctx.rotate(e.angle);
  const mouthW = (0.28 + charge * 0.12) * r;
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, 0.45);
  ctx.beginPath();
  ctx.roundRect(0.2 * r, -mouthW, 0.95 * r, mouthW * 2, mouthW * 0.6);
  ctx.fill();
  ctx.stroke();

  // 球茎核心 + 炮口光点
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, SHADE_T);
  ctx.beginPath();
  ctx.arc(0, 0, 0.5 * r, 0, TAU);
  ctx.fill();
  ctx.stroke();
  if (charge > 0) {
    glow(ctx, color, 1.15 * r, 0, r * (0.5 + charge * 0.6), charge);
  }
  ctx.fillStyle = flash ? WHITE : charge > 0 ? '#e9ffc8' : color;
  ctx.beginPath();
  ctx.arc(0, 0, 0.2 * r, 0, TAU);
  ctx.fill();
}

/** 自爆蛹：分节的茧 + 搏动；引信点燃后红白急闪并膨胀，外圈显示爆炸范围 */
function drawBomber(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.radius;
  const color = e.def.color;
  const bomb = e.def.bomb;
  const fusing = e.fusing && bomb !== undefined;
  const progress = fusing && bomb ? 1 - e.fuse / bomb.fuseTime : 0;
  const blink = fusing ? Math.sin(e.age * (30 + progress * 30)) > 0 : Math.sin(e.age * 4) > 0.6;
  const flash = e.flash > 0 || (fusing && blink);
  const swell = 1 + Math.sin(e.age * 4) * 0.05 + progress * 0.3;

  if (fusing && bomb) {
    // 爆炸范围预警圈
    ctx.strokeStyle = rgba(color, 0.25 + progress * 0.5);
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, bomb.blastRadius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.rotate(e.angle);
  ctx.scale(swell, swell);

  // 小短腿
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.8);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < 2; i++) {
    const lx = (i - 0.5) * 0.6 * r;
    const swing = Math.sin(e.age * 10 + i * Math.PI) * 0.15 * r;
    ctx.moveTo(lx, -0.6 * r);
    ctx.lineTo(lx + swing, -0.95 * r);
    ctx.moveTo(lx, 0.6 * r);
    ctx.lineTo(lx - swing, 0.95 * r);
  }
  ctx.stroke();

  // 茧体
  ctx.fillStyle = flash ? (fusing ? color : WHITE) : mix(color, TOKENS.ink, SHADE_T);
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.95 * r, 0.72 * r, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  // 分节纹
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const sx of [-0.4, 0.05, 0.5]) {
    const h = Math.sqrt(1 - (sx / 0.95) ** 2) * 0.72 * r;
    ctx.moveTo(sx * r, -h);
    ctx.quadraticCurveTo((sx + 0.12) * r, 0, sx * r, h);
  }
  ctx.stroke();

  // 腹部警报灯
  ctx.fillStyle = blink ? '#fff1c9' : color;
  ctx.beginPath();
  ctx.arc(0, 0, 0.22 * r, 0, TAU);
  ctx.fill();
}
