import { reducedMotion } from './motion';
import {
  AFFIX_DEFS,
  CINDER_SHELL_KINDS,
  BROOD_SHOT_COLOR,
  Enemy,
  ENEMY_DEFS,
  type EnemyKind,
  type VisualVariant,
} from '../entities/Enemy';
import type { Player } from '../entities/Player';
import { CONFIG } from '../game/config';
import { TAU, type Vec2 } from '../game/math';
import { mix, PALETTE, rgba, TOKENS } from './color';
import { drawGlow } from './glow';
import { loadImage } from './assets';
import { drawEnemySprite, preloadEnemySprite } from './enemySprites';
import { drawBossSprite, preloadBossSprite } from './bossSprites';
import { blitLayer, buildLayer, getLayer, type LayerSprite } from './spriteCache';

/**
 * 生物造型：玩家与各类敌人的程序化矢量绘制。
 * 约定：每个绘制函数都在「局部坐标」下工作（原点为实体中心，+x 为朝向），
 * 由调用方负责 save/translate/rotate；动画全部由 age / 时间的 sin 驱动，不保存额外状态。
 * 性能（同屏 420 敌人）：敌人拆成两层——
 * - 静态层（甲壳/身体轮廓/花纹）：按 kind + 变体预渲染进离屏贴图（spriteCache），每帧一次 blit；
 *   受击闪白直接换用同一贴图的白色剪影，不需要重绘路径；
 * - 动态层（四肢/触须/卫星刺/呼吸/眼睛辉光）：实时绘制，同类部件合并进同一条 path。
 * 单个敌人每帧实时 path 控制在 ~6 次以内，辉光统一走 drawGlow 贴图。
 */

const WHITE = '#ffffff';
/** 敌人暗部底色：主色与墨黑混合，避免半透明叠加时糊成一片 */
const SHADE_T = 0.78;
/** 高光/蓄力白：偏暖的米白 */
const HOT_WHITE = '#fff1c9';

/**
 * 按敌种预算 mix(种类主色, target, t)：动态层每帧都要用的派生色在模块加载时一次算好，
 * 渲染热路径直接按 kind 查表，不再每帧拼 mix 缓存键。结果与实时 mix(e.def.color, …) 完全一致
 * （用到这些表的种类，其 def.color 都等于 ENEMY_DEFS[kind].color）。
 */
function kindMix(target: string, t: number): Readonly<Record<EnemyKind, string>> {
  const out = {} as Record<EnemyKind, string>;
  for (const kind of Object.keys(ENEMY_DEFS) as EnemyKind[]) out[kind] = mix(ENEMY_DEFS[kind].color, target, t);
  return out;
}
/** 主色压暗：腿 / 尾刺 / 颌 / 眼柄等动态部件 */
const DARK_25 = kindMix(TOKENS.ink, 0.25);
const DARK_40 = kindMix(TOKENS.ink, 0.4);
const DARK_45 = kindMix(TOKENS.ink, 0.45);
const DARK_55 = kindMix(TOKENS.ink, 0.55);
/** 暗部底色（SHADE_T）：烬王 / 烬之母的卫星刺与前钳 */
const DARK_SHADE = kindMix(TOKENS.ink, SHADE_T);
/** 主色提亮：幻影眼缝 */
const HOT_50 = kindMix(HOT_WHITE, 0.5);

/** drawGlow 会把 globalAlpha 重置为 1；这里乘上并恢复当前 alpha，保证淡入/闪烁不被打断。
 *  性能：在暗色生物本体上直接用 source-over 叠径向亮色渐变贴图，避免每只矢量怪每只眼/光环反复切 lighter ↔ source-over */
function glow(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, radius: number, alpha: number): void {
  const base = ctx.globalAlpha;
  drawGlow(ctx, color, x, y, radius, alpha * base);
  ctx.globalAlpha = base;
}

// ───────────────────────── 玩家 ─────────────────────────

const CLOAK_COLOR = '#1f1b18';
/** 披肩：比外层斗篷略亮一档，叠出层次 */
const MANTLE_COLOR = '#2b2420';
const BODY_COLOR = '#3a2f27';
const SLEEVE_COLOR = '#2f2620';
/** 远侧手臂：压暗，制造前后景深 */
const SLEEVE_FAR_COLOR = mix(SLEEVE_COLOR, TOKENS.ink, 0.45);
/** 脚底到局部原点的距离：前倾/呼吸都以脚底为支点，脚不离地 */
const FOOT_Y = 13;
/** 跑动时的前倾角（≈6.5°） */
const RUN_LEAN = 0.113;
/** 受击后全身闪白的时长 */
const HIT_FLASH = 0.1;

/**
 * 画一条两段式手臂：肩 → 肘 → 手。swing 为正时手臂前摆（+x），bend 为前臂相对上臂的前屈量。
 * 先粗描边再细填色，得到带轮廓的袖子；手为小圆点。
 */
function drawArm(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  swing: number,
  bend: number,
  sleeve: string,
  outline: string,
  hand: string,
): void {
  const a = Math.PI / 2 - swing;
  const ex = sx + Math.cos(a) * 4.2;
  const ey = sy + Math.sin(a) * 4.2;
  const a2 = a - bend;
  const hx = ex + Math.cos(a2) * 3.8;
  const hy = ey + Math.sin(a2) * 3.8;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.lineTo(hx, hy);
  ctx.strokeStyle = outline;
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.strokeStyle = sleeve;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = hand;
  ctx.beginPath();
  ctx.arc(hx, hy, 1.5, 0, TAU);
  ctx.fill();
}

/**
 * 余烬幸存者：兜帽 + 双层斗篷的矮壮探险者。
 * 左右按朝向镜像（剪影始终直立）；移动时：步频随移速加快、双臂反相摆动、身体以脚底为支点前倾、
 * 斗篷后飘且破碎下摆分段波动；静止时：双臂垂放、整体以 1±0.02 缓慢呼吸。
 * 受击后 ~100ms（由 invuln 剩余时间推算）全身闪白。
 */
export function drawPlayerFigure(ctx: CanvasRenderingContext2D, p: Player, t: number): void {
  const move = p.moving ? 1 : 0;
  const dir = p.facing.x < -0.05 ? -1 : 1;
  // 移速越高，步频与摆臂幅度越大（升级「迅捷」后能看出来）
  const pace = p.speed / CONFIG.player.speed;
  const phase = t * 12 * (0.8 + 0.2 * pace);
  const stride = move ? Math.sin(phase) * 2.6 : 0;
  const bob = move ? -Math.abs(Math.sin(phase)) * 1.8 : 0;
  const breath = move ? 1 : 1 + Math.sin(t * 2.4) * 0.02;
  // 纵向移动时侧面前倾不明显，按横向分量衰减
  const lean = move * RUN_LEAN * (0.4 + 0.6 * Math.abs(p.facing.x));
  const armSwing = move ? Math.sin(phase) * 0.75 * Math.min(1.4, pace) : Math.sin(t * 2.4) * 0.04;
  // 披风后飘量：横向移动越多飘得越远，纵向移动时下摆略微上扬
  const drift = -(2 + move * 4 * Math.abs(p.facing.x));
  const lift = move * p.facing.y * -2;
  const wf = move ? 13 : 3;
  const wa = move ? 1.8 : 0.6;
  const w0 = Math.sin(t * wf) * wa;
  const w1 = Math.sin(t * wf + 1.4) * wa;
  const w2 = Math.sin(t * wf + 2.8) * wa;

  const hitAge = CONFIG.player.invulnTime - p.invuln;
  // v1.8.0：矢量回退也禁用由无敌时间推算的白影。
  const flash = !reducedMotion && (p.flash > 0 || (p.invuln > 0 && hitAge < HIT_FLASH));
  const outline = flash ? WHITE : PALETTE.player;
  const cloak = flash ? WHITE : CLOAK_COLOR;
  const body = flash ? WHITE : BODY_COLOR;

  ctx.save();
  ctx.translate(p.x, p.y);

  // 脚下阴影（不随 bob / 前倾移动）
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, FOOT_Y, 10, 3.5, 0, 0, TAU);
  ctx.fill();

  // 以脚底为支点：镜像 → 前倾 → 呼吸缩放，再抬回原点并叠加跳步
  ctx.translate(0, FOOT_Y);
  ctx.scale(dir, 1);
  ctx.rotate(lean);
  ctx.scale(breath, breath);
  ctx.translate(0, -FOOT_Y + bob);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ① 外层长斗篷：肩部垂下，三段破碎下摆各自错相摆动
  ctx.fillStyle = cloak;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-3, -9);
  ctx.quadraticCurveTo(-9 + drift * 0.6, -2, -12 + drift + w0, 10 + lift);
  ctx.lineTo(-8.5 + drift * 0.6 + w1 * 0.4, 8.2 + lift * 0.6);
  ctx.lineTo(-6 + drift * 0.45 + w1, 12.6 + lift * 0.45);
  ctx.lineTo(-3.5 + drift * 0.25, 10);
  ctx.lineTo(-1 + w2 * 0.6, 12.8);
  ctx.lineTo(1.5, 10.5);
  ctx.quadraticCurveTo(5, 3, 4, -5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // ② 远侧手臂（被躯干遮住大半）
  drawArm(ctx, -0.5, -5, -armSwing, move ? 0.5 : 0.12, flash ? WHITE : SLEEVE_FAR_COLOR, outline, body);

  // ③ 双腿：短胫 + 靴子，交替迈步
  ctx.strokeStyle = body;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-1, 8);
  ctx.lineTo(-2 + stride, 10.5);
  ctx.moveTo(2.5, 8);
  ctx.lineTo(3 - stride, 10.5);
  ctx.stroke();
  ctx.fillStyle = body;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-4 + stride, 9.2, 4.2, 4.3, 1.5);
  ctx.roundRect(1 - stride, 9.2, 4.2, 4.3, 1.5);
  ctx.fill();
  ctx.stroke();

  // ④ 前襟（斗篷开口处露出的衣物，无描边）+ 腰带
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -5);
  ctx.quadraticCurveTo(7, -3, 5.5, 10);
  ctx.lineTo(0.5, 10);
  ctx.quadraticCurveTo(-1, 2, 0, -5);
  ctx.fill();
  ctx.strokeStyle = flash ? WHITE : rgba(PALETTE.emberHot, 0.75);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-0.5, 4.5);
  ctx.lineTo(6, 4.5);
  ctx.stroke();

  // ⑤ 内层披肩：更短，两段下摆，与外层错相飘动
  ctx.fillStyle = flash ? WHITE : MANTLE_COLOR;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-5, -7);
  ctx.quadraticCurveTo(-7 + drift * 0.3, -1, -6.5 + drift * 0.35 + w1 * 0.6, 3.2 + lift * 0.3);
  ctx.lineTo(-3.8 + w2 * 0.3, 1.6);
  ctx.lineTo(-1.5 + w2 * 0.6, 4.6);
  ctx.lineTo(1.5, 1.4);
  ctx.quadraticCurveTo(5, -1, 5.5, -6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // ⑥ 兜帽：圆顶 + 向后拖曳的软尖
  ctx.lineWidth = 1.8;
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(-6, -5);
  ctx.quadraticCurveTo(-8, -10, -11 + drift * 0.4, -14 + w0 * 0.3);
  ctx.quadraticCurveTo(-6, -20.5, 1, -20);
  ctx.bezierCurveTo(7, -19.5, 10, -13, 8, -6);
  ctx.quadraticCurveTo(1, -3, -6, -5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 兜帽开口：深色脸部阴影 + 一对发光的眼
  ctx.fillStyle = flash ? WHITE : TOKENS.ink;
  ctx.beginPath();
  ctx.ellipse(5, -11.5, 3, 3.8, 0, 0, TAU);
  ctx.fill();
  if (!flash) {
    glow(ctx, PALETTE.emberHot, 5.6, -12, 5.5, 0.55);
    ctx.fillStyle = PALETTE.playerCore;
    ctx.fillRect(4.2, -12.7, 1.3, 1.3);
    ctx.fillRect(6.3, -12.5, 1.3, 1.2);
  }

  // ⑦ 近侧手臂：摆在躯干前
  drawArm(ctx, 2.5, -4.5, armSwing, move ? 0.45 + Math.max(0, armSwing) * 0.6 : 0.12, flash ? WHITE : SLEEVE_COLOR, outline, body);

  // ⑧ 胸口核心：呼吸灯
  const pulse = 0.5 + Math.sin(t * 6) * 0.5;
  if (!flash) glow(ctx, PALETTE.emberHot, 3, 0, 9 + pulse * 3, 0.5 + pulse * 0.4);
  ctx.fillStyle = flash ? WHITE : PALETTE.playerCore;
  ctx.beginPath();
  ctx.arc(3, 0, 1.8 + pulse * 0.6, 0, TAU);
  ctx.fill();

  ctx.restore();
}

// ───────────────────────── 敌人：静态层 ─────────────────────────

/** 静态层绘制函数：局部坐标、无动画，只在首次生成贴图时调用一次 */
type BodyPainter = (g: CanvasRenderingContext2D, color: string, r: number) => void;

/** 各种类头部中心的 x（单位 r），变体角刺挂在这里 */
const HEAD_X: Readonly<Record<EnemyKind, number>> = {
  swarmer: 0.4,
  brute: 0.86,
  elite: 0.86,
  boss: 0.62,
  mantis: 0.7,
  spitter: 0.3,
  bomber: 0,
  splitter: 0.45,
  healer: 0.35,
  shieldbearer: 0.4,
  phantom: 0.5,
  slime: 0.6,
  broodmother: 0.62,
  screamer: 0.55,
  charger: 0.86,
  carrier: 0.4,
  wisp: 0.5,
  weaver: 0.5,
  sentry: 0.3,
  leaper: 0.78,
  regen: 0.2,
  thorncrown: 0.6,
  icegiant: 0.62,
  bloodlord: 0.58,
  bonefort: 0.7,
  emberbrood: 0.62,
  embergod: 0.66,
  foldbeast: 0.6,
  tracemoth: 0.5,
  louverbeetle: 0.5,
  keyduchess: 0.5,
  weaverwidow: 0.5,
  scalearbiter: 0.55,
  sealpriest: 0.5,
  jawemperor: 0.65,
};

/** 变体角刺：头顶一对前弯角 + 中央冠刺，烘焙进变体的静态层 */
function paintHorns(g: CanvasRenderingContext2D, color: string, r: number, hx: number): void {
  g.fillStyle = mix(color, HOT_WHITE, 0.55);
  g.strokeStyle = mix(color, TOKENS.ink, 0.35);
  g.lineWidth = 1.2;
  g.beginPath();
  for (const side of [-1, 1]) {
    g.moveTo((hx - 0.12) * r, side * 0.14 * r);
    g.quadraticCurveTo((hx + 0.05) * r, side * 0.55 * r, (hx + 0.42) * r, side * 0.52 * r);
    g.quadraticCurveTo((hx + 0.12) * r, side * 0.32 * r, (hx + 0.08) * r, side * 0.06 * r);
    g.closePath();
  }
  g.moveTo((hx - 0.05) * r, -0.08 * r);
  g.lineTo((hx + 0.5) * r, 0);
  g.lineTo((hx - 0.05) * r, 0.08 * r);
  g.closePath();
  g.fill();
  g.stroke();
}

/**
 * 取某种类的静态层贴图：缓存键 = 层名（+ 变体 id）。
 * 命中时零分配（基础层的键是常量字符串）；未命中时惰性生成，带角刺的变体额外烘焙角刺。
 */
function bodyLayer(e: Enemy, layer: string, half: number, paint: BodyPainter, withHorns = true): LayerSprite {
  const v = e.visualVariant;
  const key = v ? `${layer}:${v.id}` : layer;
  const hit = getLayer(key);
  if (hit) return hit;
  const r = e.def.radius;
  const color = e.def.color;
  const horns = withHorns && v !== undefined && v.horns;
  return buildLayer(key, half + (horns ? 0.45 * r : 0), (g) => {
    paint(g, color, r);
    // 只在烘焙时给已有像素罩色；透明处不着色，身体外的预警与闪白走原画法。
    if (CINDER_SHELL_KINDS.has(e.def.kind)) {
      g.save();
      g.globalCompositeOperation = 'source-atop';
      const shell = g.createRadialGradient(-0.24 * r, -0.18 * r, 0, 0, 0, 1.05 * r);
      shell.addColorStop(0, 'rgba(246,153,75,0.76)');
      shell.addColorStop(0.19, 'rgba(129,111,94,0.48)');
      shell.addColorStop(0.7, 'rgba(107,92,80,0.5)');
      shell.addColorStop(1, 'rgba(34,29,27,0.78)');
      g.fillStyle = shell;
      g.fillRect(-half, -half, 2 * half, 2 * half);
      g.restore();
    }
    if (horns) paintHorns(g, color, r, HEAD_X[e.def.kind]);
  });
}

/** 余烬虫静态层：水滴形身体 + 背脊线 + 余烬斑点 + 眼窝 */
function paintSwarmer(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(-1.15 * r, 0);
  g.quadraticCurveTo(-0.5 * r, -0.66 * r, 0.15 * r, -0.58 * r);
  g.arc(0.15 * r, 0, 0.58 * r, -Math.PI / 2, Math.PI / 2);
  g.quadraticCurveTo(-0.5 * r, 0.66 * r, -1.15 * r, 0);
  g.closePath();
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(color, 0.55);
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(-0.95 * r, 0);
  g.lineTo(0, 0);
  g.stroke();
  g.fillStyle = PALETTE.emberHot;
  g.beginPath();
  g.arc(-0.35 * r, -0.22 * r, 0.11 * r, 0, TAU);
  g.arc(-0.35 * r, 0.22 * r, 0.11 * r, 0, TAU);
  g.fill();
  g.fillStyle = TOKENS.ink;
  g.beginPath();
  g.arc(0.4 * r, 0, 0.25 * r, 0, TAU);
  g.fill();
}

/** 熔壳兽静态层：宽六边甲壳 + 内甲 + 两条熔岩甲纹 + 小头与熔光眼 */
function paintBrute(g: CanvasRenderingContext2D, color: string, r: number): void {
  const hex = [0.72, 0, 0.38, -0.92, -0.52, -0.92, -0.88, 0, -0.52, 0.92, 0.38, 0.92];
  g.fillStyle = mix(color, TOKENS.ink, 0.68);
  g.strokeStyle = color;
  g.lineWidth = 2;
  for (const [k, inset] of [[0, 1], [1, 0.62]] as const) {
    g.beginPath();
    for (let i = 0; i < hex.length; i += 2) {
      const x = (hex[i] ?? 0) * r * inset - (1 - inset) * 0.08 * r;
      const y = (hex[i + 1] ?? 0) * r * inset;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    if (k === 0) {
      g.fill();
      g.stroke();
    } else {
      g.strokeStyle = rgba(color, 0.35);
      g.lineWidth = 1;
      g.stroke();
    }
  }
  // 甲壳纹路：两条横贯的熔岩裂缝
  g.strokeStyle = mix(PALETTE.ember, PALETTE.emberHot, 0.5);
  g.lineWidth = 1.7;
  g.beginPath();
  for (const sx of [-0.42, 0.05]) {
    g.moveTo(sx * r, -0.84 * r);
    g.quadraticCurveTo((sx + 0.14) * r, 0, sx * r, 0.84 * r);
  }
  g.stroke();
  // 小头
  g.fillStyle = mix(color, TOKENS.ink, 0.5);
  g.strokeStyle = color;
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(0.86 * r, 0, 0.24 * r, 0, TAU);
  g.fill();
  g.stroke();
  g.fillStyle = PALETTE.emberHot;
  g.fillRect(0.93 * r, -0.13 * r, 0.09 * r, 0.07 * r);
  g.fillRect(0.93 * r, 0.06 * r, 0.09 * r, 0.07 * r);
}

/** 烬王静态层：大甲壳 + 内缘 + 背部分节 + 中脊 + 前额板 + 双眼窝 */
function paintBoss(g: CanvasRenderingContext2D, color: string, r: number): void {
  const shade = mix(color, TOKENS.ink, SHADE_T);
  g.fillStyle = shade;
  g.strokeStyle = color;
  g.lineWidth = 3.5;
  g.beginPath();
  g.ellipse(0, 0, 0.82 * r, 0.75 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(color, 0.45);
  g.lineWidth = 1.5;
  g.beginPath();
  g.ellipse(0.05 * r, 0, 0.58 * r, 0.52 * r, 0, 0, TAU);
  for (const sx of [-0.62, -0.42]) {
    const h = Math.sqrt(1 - (sx / 0.82) ** 2) * 0.75 * r;
    g.moveTo(sx * r, -h);
    g.lineTo(sx * r, h);
  }
  g.stroke();
  // 中脊 + 前额板
  g.fillStyle = mix(color, TOKENS.ink, 0.5);
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-0.72 * r, 0);
  g.lineTo(-0.1 * r, -0.1 * r);
  g.lineTo(0.3 * r, 0);
  g.lineTo(-0.1 * r, 0.1 * r);
  g.closePath();
  g.moveTo(0.78 * r, -0.36 * r);
  g.quadraticCurveTo(0.42 * r, 0, 0.78 * r, 0.36 * r);
  g.quadraticCurveTo(0.95 * r, 0, 0.78 * r, -0.36 * r);
  g.fill();
  g.stroke();
  g.fillStyle = TOKENS.ink;
  g.beginPath();
  g.ellipse(0.52 * r, -0.24 * r, 0.14 * r, 0.11 * r, 0, 0, TAU);
  g.ellipse(0.52 * r, 0.24 * r, 0.14 * r, 0.11 * r, 0, 0, TAU);
  g.fill();
}

/** 迅螳静态层：三节腹 + 胸 + 三角头 + 一对带小眼面的复眼 */
function paintMantis(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  // 从尾到头画，前节压住后节
  for (const [cx, rx, ry] of [[-1.1, 0.26, 0.2], [-0.75, 0.3, 0.27], [-0.36, 0.32, 0.3], [0.15, 0.36, 0.19]] as const) {
    g.beginPath();
    g.ellipse(cx * r, 0, rx * r, ry * r, 0, 0, TAU);
    g.fill();
    g.stroke();
  }
  g.beginPath();
  g.moveTo(1.0 * r, 0);
  g.lineTo(0.45 * r, -0.34 * r);
  g.lineTo(0.45 * r, 0.34 * r);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#f4fbff';
  g.beginPath();
  g.arc(0.58 * r, -0.26 * r, 0.15 * r, 0, TAU);
  g.arc(0.58 * r, 0.26 * r, 0.15 * r, 0, TAU);
  g.fill();
  // 复眼小眼面
  g.fillStyle = rgba(TOKENS.ink, 0.55);
  g.beginPath();
  for (const side of [-1, 1]) {
    for (const [dx, dy] of [[-0.05, -0.04], [0.05, -0.04], [0, 0.05]] as const) {
      g.moveTo((0.58 + dx) * r + 0.035 * r, side * (0.26 + dy) * r);
      g.arc((0.58 + dx) * r, side * (0.26 + dy) * r, 0.035 * r, 0, TAU);
    }
  }
  g.fill();
}

/** 荆棘炮静态层（囊袋）：八瘤囊体 + 叶脉 + 浅色斑 */
function paintSpitterSac(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const x = Math.cos(a) * 0.74 * r;
    const y = Math.sin(a) * 0.74 * r;
    if (i === 0) {
      g.moveTo(x, y);
      continue;
    }
    const am = ((i - 0.5) / n) * TAU;
    g.quadraticCurveTo(Math.cos(am) * 0.98 * r, Math.sin(am) * 0.98 * r, x, y);
  }
  g.closePath();
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(color, 0.45);
  g.lineWidth = 1;
  g.beginPath();
  for (const a of [2.2, 3.1, 4.0]) {
    g.moveTo(0, 0);
    g.quadraticCurveTo(Math.cos(a + 0.3) * 0.4 * r, Math.sin(a + 0.3) * 0.4 * r, Math.cos(a) * 0.7 * r, Math.sin(a) * 0.7 * r);
  }
  g.stroke();
  g.fillStyle = mix(color, '#e9ffc8', 0.4);
  g.beginPath();
  for (const [x, y, s] of [[-0.35, -0.3, 0.09], [-0.15, 0.42, 0.07], [-0.5, 0.12, 0.06]] as const) {
    g.moveTo((x + s) * r, y * r);
    g.arc(x * r, y * r, s * r, 0, TAU);
  }
  g.fill();
}

/** 荆棘炮静态层（炮口）：圆角炮管 + 两道箍环 + 黑色炮膛 */
function paintSpitterMuzzle(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, 0.45);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect(0.25 * r, -0.3 * r, 0.92 * r, 0.6 * r, 0.18 * r);
  g.fill();
  g.stroke();
  g.strokeStyle = mix(color, TOKENS.ink, 0.2);
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(0.62 * r, -0.3 * r);
  g.lineTo(0.62 * r, 0.3 * r);
  g.moveTo(0.88 * r, -0.3 * r);
  g.lineTo(0.88 * r, 0.3 * r);
  g.stroke();
  g.fillStyle = TOKENS.ink;
  g.beginPath();
  g.ellipse(1.13 * r, 0, 0.07 * r, 0.19 * r, 0, 0, TAU);
  g.fill();
}

/** 自爆蛹静态层：圆球身 + 赤道箍 + 铆钉 + 引信底座 */
function paintBomber(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.8;
  g.beginPath();
  g.arc(0, 0, 0.8 * r, 0, TAU);
  g.fill();
  g.stroke();
  g.lineWidth = 1;
  g.beginPath();
  g.ellipse(0, 0.05 * r, 0.8 * r, 0.26 * r, 0, 0, Math.PI);
  g.moveTo(-0.45 * r, -0.62 * r);
  g.quadraticCurveTo(-0.62 * r, 0, -0.45 * r, 0.62 * r);
  g.moveTo(0.45 * r, -0.62 * r);
  g.quadraticCurveTo(0.62 * r, 0, 0.45 * r, 0.62 * r);
  g.stroke();
  g.fillStyle = rgba(color, 0.8);
  g.beginPath();
  for (const [x, y] of [[-0.58, 0.18], [0.58, 0.18], [-0.25, 0.3], [0.25, 0.3]] as const) {
    g.moveTo((x + 0.05) * r, y * r);
    g.arc(x * r, y * r, 0.05 * r, 0, TAU);
  }
  g.fill();
  g.fillStyle = mix(color, TOKENS.ink, 0.45);
  g.strokeStyle = color;
  g.beginPath();
  g.roundRect(-0.14 * r, -0.94 * r, 0.28 * r, 0.2 * r, 0.05 * r);
  g.fill();
  g.stroke();
}

/** 分裂者静态层：沿 y 轴并排的两瓣细胞体 + 内膜 + 两枚细胞核 + 前端口器 */
function paintSplitter(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.6;
  // 两瓣分别 fill + stroke，后画的一瓣压住前一瓣的描边，自然形成中缝
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(0, side * 0.42 * r, 0.72 * r, 0.58 * r, 0, 0, TAU);
    g.fill();
    g.stroke();
  }
  g.strokeStyle = rgba(color, 0.4);
  g.lineWidth = 1;
  g.beginPath();
  for (const side of [-1, 1]) {
    g.moveTo(0.48 * r, side * 0.42 * r);
    g.ellipse(0, side * 0.42 * r, 0.48 * r, 0.36 * r, 0, 0, TAU);
  }
  g.stroke();
  g.fillStyle = mix(color, HOT_WHITE, 0.3);
  g.beginPath();
  for (const side of [-1, 1]) {
    g.moveTo(0.32 * r, side * 0.42 * r);
    g.arc(0.1 * r, side * 0.42 * r, 0.22 * r, 0, TAU);
  }
  g.fill();
  g.fillStyle = mix(color, TOKENS.ink, 0.5);
  g.beginPath();
  for (const side of [-1, 1]) {
    g.moveTo(0.21 * r, side * 0.38 * r);
    g.arc(0.13 * r, side * 0.38 * r, 0.08 * r, 0, TAU);
  }
  g.fill();
  // 口器：前端中缝处的暗色月牙
  g.fillStyle = TOKENS.ink;
  g.beginPath();
  g.ellipse(0.66 * r, 0, 0.1 * r, 0.22 * r, 0, 0, TAU);
  g.fill();
}

/** 小分裂体静态层：单瓣细胞 + 内膜 + 单核 */
function paintSplitterMini(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.beginPath();
  g.ellipse(0, 0, 0.8 * r, 0.7 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(color, 0.4);
  g.lineWidth = 1;
  g.beginPath();
  g.ellipse(0, 0, 0.52 * r, 0.44 * r, 0, 0, TAU);
  g.stroke();
  g.fillStyle = mix(color, HOT_WHITE, 0.3);
  g.beginPath();
  g.arc(0.12 * r, 0, 0.26 * r, 0, TAU);
  g.fill();
  g.fillStyle = TOKENS.ink;
  g.beginPath();
  g.ellipse(0.74 * r, 0, 0.1 * r, 0.2 * r, 0, 0, TAU);
  g.fill();
}

/** 妨愈虫静态层：朝前的钟形伞盖 + 伞肋 + 十字治疗纹 */
function paintHealer(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(-0.35 * r, -0.8 * r);
  g.quadraticCurveTo(0.95 * r, -0.95 * r, 0.95 * r, 0);
  g.quadraticCurveTo(0.95 * r, 0.95 * r, -0.35 * r, 0.8 * r);
  g.quadraticCurveTo(-0.12 * r, 0, -0.35 * r, -0.8 * r);
  g.closePath();
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(color, 0.42);
  g.lineWidth = 1;
  g.beginPath();
  for (const sy of [-0.62, -0.25, 0.25, 0.62]) {
    g.moveTo(-0.22 * r, sy * r);
    g.quadraticCurveTo(0.35 * r, sy * 1.05 * r, 0.82 * r, sy * 0.45 * r);
  }
  g.stroke();
  g.fillStyle = mix(color, HOT_WHITE, 0.55);
  g.beginPath();
  g.rect(0.18 * r, -0.07 * r, 0.42 * r, 0.14 * r);
  g.rect(0.32 * r, -0.21 * r, 0.14 * r, 0.42 * r);
  g.fill();
}

/** 护盾兵静态层（身体）：厚甲壳 + 甲片缝 + 小头与双眼 */
function paintShieldBody(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, 0.7);
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(-0.18 * r, 0, 0.74 * r, 0.8 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(color, 0.4);
  g.lineWidth = 1.2;
  g.beginPath();
  for (const sx of [-0.62, -0.32]) {
    g.moveTo(sx * r, -0.66 * r);
    g.quadraticCurveTo((sx + 0.12) * r, 0, sx * r, 0.66 * r);
  }
  g.moveTo(-0.9 * r, 0);
  g.lineTo(-0.05 * r, 0);
  g.stroke();
  g.fillStyle = mix(color, TOKENS.ink, 0.5);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(0.42 * r, 0, 0.26 * r, 0, TAU);
  g.fill();
  g.stroke();
  g.fillStyle = '#cfe6ff';
  g.beginPath();
  g.arc(0.52 * r, -0.1 * r, 0.06 * r, 0, TAU);
  g.arc(0.52 * r, 0.1 * r, 0.06 * r, 0, TAU);
  g.fill();
}

/** 护盾兵静态层（盾）：前置 180° 厚弧盾板 + 铆钉 + 中央盾徽 */
function paintShield(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, 0.35);
  g.strokeStyle = mix(color, HOT_WHITE, 0.45);
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, 1.2 * r, -Math.PI / 2, Math.PI / 2);
  g.arc(0, 0, 0.92 * r, Math.PI / 2, -Math.PI / 2, true);
  g.closePath();
  g.fill();
  g.stroke();
  // 盾面分段线
  g.strokeStyle = rgba(TOKENS.ink, 0.5);
  g.lineWidth = 1;
  g.beginPath();
  for (const a of [-0.9, 0.9]) {
    g.moveTo(Math.cos(a) * 0.94 * r, Math.sin(a) * 0.94 * r);
    g.lineTo(Math.cos(a) * 1.18 * r, Math.sin(a) * 1.18 * r);
  }
  g.stroke();
  g.fillStyle = mix(color, HOT_WHITE, 0.6);
  g.beginPath();
  for (const a of [-1.3, -0.55, 0.55, 1.3]) {
    const x = Math.cos(a) * 1.06 * r;
    const y = Math.sin(a) * 1.06 * r;
    g.moveTo(x + 0.05 * r, y);
    g.arc(x, y, 0.05 * r, 0, TAU);
  }
  g.fill();
  // 中央盾徽：菱形
  g.fillStyle = mix(color, HOT_WHITE, 0.25);
  g.strokeStyle = TOKENS.ink;
  g.beginPath();
  g.moveTo(1.22 * r, 0);
  g.lineTo(1.06 * r, -0.14 * r);
  g.lineTo(0.9 * r, 0);
  g.lineTo(1.06 * r, 0.14 * r);
  g.closePath();
  g.fill();
  g.stroke();
}

/** 幻影静态层：兜帽状魂体 + 锯齿尾 + 深色面孔 + 体纹 */
function paintPhantom(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0.85 * r, 0);
  g.quadraticCurveTo(0.8 * r, -0.75 * r, 0, -0.7 * r);
  g.quadraticCurveTo(-0.6 * r, -0.62 * r, -1.1 * r, -0.36 * r);
  g.lineTo(-0.82 * r, -0.14 * r);
  g.lineTo(-1.28 * r, 0);
  g.lineTo(-0.82 * r, 0.14 * r);
  g.lineTo(-1.1 * r, 0.36 * r);
  g.quadraticCurveTo(-0.6 * r, 0.62 * r, 0, 0.7 * r);
  g.quadraticCurveTo(0.8 * r, 0.75 * r, 0.85 * r, 0);
  g.closePath();
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(color, 0.35);
  g.lineWidth = 1;
  g.beginPath();
  for (const sy of [-0.35, 0, 0.35]) {
    g.moveTo(-0.05 * r, sy * r);
    g.quadraticCurveTo(-0.45 * r, sy * 1.3 * r, -0.85 * r, sy * 0.8 * r);
  }
  g.stroke();
  g.fillStyle = TOKENS.ink;
  g.beginPath();
  g.ellipse(0.42 * r, 0, 0.3 * r, 0.44 * r, 0, 0, TAU);
  g.fill();
}

/** 冰蛞蝓静态层：前圆后尖的蛞蝓身 + 外套膜 + 背部冰晶 + 体侧斑点 */
function paintSlime(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(-1.25 * r, 0);
  g.quadraticCurveTo(-0.9 * r, -0.5 * r, 0, -0.58 * r);
  g.quadraticCurveTo(0.88 * r, -0.6 * r, 0.9 * r, 0);
  g.quadraticCurveTo(0.88 * r, 0.6 * r, 0, 0.58 * r);
  g.quadraticCurveTo(-0.9 * r, 0.5 * r, -1.25 * r, 0);
  g.closePath();
  g.fill();
  g.stroke();
  // 外套膜
  g.fillStyle = mix(color, TOKENS.ink, 0.55);
  g.strokeStyle = rgba(color, 0.6);
  g.lineWidth = 1.2;
  g.beginPath();
  g.ellipse(0.28 * r, 0, 0.5 * r, 0.4 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  // 背部冰晶：由前到后渐小的菱形
  g.fillStyle = mix(color, '#ffffff', 0.55);
  g.strokeStyle = mix(color, TOKENS.ink, 0.3);
  g.lineWidth = 1;
  g.beginPath();
  for (const [x, s] of [[-0.25, 0.2], [-0.58, 0.16], [-0.88, 0.11]] as const) {
    g.moveTo((x + s) * r, 0);
    g.lineTo(x * r, -s * 0.7 * r);
    g.lineTo((x - s) * r, 0);
    g.lineTo(x * r, s * 0.7 * r);
    g.closePath();
  }
  g.fill();
  g.stroke();
  g.fillStyle = rgba('#ffffff', 0.35);
  g.beginPath();
  for (const [x, y, s] of [[-0.4, -0.36, 0.06], [-0.75, 0.28, 0.05], [0.05, 0.42, 0.05], [-0.1, -0.44, 0.04]] as const) {
    g.moveTo((x + s) * r, y * r);
    g.arc(x * r, y * r, s * r, 0, TAU);
  }
  g.fill();
}

/** 烬之母卵囊腹部的卵泡位置（单位 r，与 paintBroodSac 一致，绘制辉光时复用） */
const BROOD_EGGS: readonly (readonly [number, number])[] = [
  [-0.85, -0.3],
  [-1.15, 0.14],
  [-0.78, 0.3],
  [-1.38, -0.12],
  [-1.08, -0.4],
];

/** 烬之母静态层（卵囊）：身后的大腹 + 分节 + 一簇卵泡 */
function paintBroodSac(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.beginPath();
  g.ellipse(-1.02 * r, 0, 0.72 * r, 0.62 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(color, 0.4);
  g.lineWidth = 1.5;
  g.beginPath();
  for (const sx of [-0.72, -1.02, -1.32]) {
    const h = Math.sqrt(Math.max(0, 1 - ((sx + 1.02) / 0.72) ** 2)) * 0.6 * r;
    g.moveTo(sx * r, -h);
    g.quadraticCurveTo((sx - 0.08) * r, 0, sx * r, h);
  }
  g.stroke();
  g.fillStyle = mix(color, '#ffd0a0', 0.45);
  g.strokeStyle = mix(color, TOKENS.ink, 0.4);
  g.lineWidth = 1.2;
  g.beginPath();
  for (const [x, y] of BROOD_EGGS) {
    g.moveTo((x + 0.12) * r, y * r);
    g.ellipse(x * r, y * r, 0.12 * r, 0.1 * r, 0, 0, TAU);
  }
  g.fill();
  g.stroke();
}

/** 烬之母静态层（头胸）：沿用烬王甲壳，再加一圈背刺冠 */
function paintBroodHead(g: CanvasRenderingContext2D, color: string, r: number): void {
  paintBoss(g, color, r);
  g.fillStyle = mix(color, HOT_WHITE, 0.35);
  g.strokeStyle = mix(color, TOKENS.ink, 0.35);
  g.lineWidth = 1.2;
  g.beginPath();
  for (const a of [-2.3, -1.85, 1.85, 2.3]) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    g.moveTo(ca * 0.72 * r - sa * 0.07 * r, sa * 0.66 * r + ca * 0.07 * r);
    g.lineTo(ca * 1.0 * r, sa * 0.92 * r);
    g.lineTo(ca * 0.72 * r + sa * 0.07 * r, sa * 0.66 * r - ca * 0.07 * r);
    g.closePath();
  }
  g.fill();
  g.stroke();
}

// ───────────────────────── 敌人：分发 + 变体 ─────────────────────────

/** 尖叫者静态层（身体）：细长分节躯干 + 肋纹 + 背脊小刺 + 颈部喉囊轮廓 */
function paintScreamerBody(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(-1.7 * r, 0);
  g.quadraticCurveTo(-1.1 * r, -0.26 * r, -0.3 * r, -0.3 * r);
  g.quadraticCurveTo(0.15 * r, -0.3 * r, 0.35 * r, -0.2 * r);
  g.lineTo(0.35 * r, 0.2 * r);
  g.quadraticCurveTo(0.15 * r, 0.3 * r, -0.3 * r, 0.3 * r);
  g.quadraticCurveTo(-1.1 * r, 0.26 * r, -1.7 * r, 0);
  g.closePath();
  g.fill();
  g.stroke();
  // 肋纹：分节感
  g.strokeStyle = rgba(color, 0.5);
  g.lineWidth = 1;
  g.beginPath();
  for (const x of [-1.25, -0.9, -0.55, -0.2]) {
    const hw = (x < -1 ? 0.18 : 0.26) * r;
    g.moveTo(x * r - 0.06 * r, -hw);
    g.quadraticCurveTo(x * r + 0.08 * r, 0, x * r - 0.06 * r, hw);
  }
  g.stroke();
  // 背脊小刺（沿中线两侧交错）
  g.fillStyle = mix(color, HOT_WHITE, 0.35);
  g.beginPath();
  for (let i = 0; i < 4; i++) {
    const x = (-1.35 + i * 0.35) * r;
    const side = i % 2 === 0 ? -1 : 1;
    g.moveTo(x - 0.08 * r, side * 0.22 * r);
    g.lineTo(x - 0.2 * r, side * 0.42 * r);
    g.lineTo(x + 0.06 * r, side * 0.24 * r);
    g.closePath();
  }
  g.fill();
  // 喉囊：颈部一圈浅色薄膜（蓄力时由动态层在此叠辉光）
  g.strokeStyle = mix(color, '#ffb08a', 0.5);
  g.lineWidth = 1.1;
  g.beginPath();
  g.ellipse(0.12 * r, 0, 0.16 * r, 0.24 * r, 0, 0, TAU);
  g.stroke();
}

/** 尖叫者静态层（头颅）：后脑勺颅骨 + 两侧眼窝 + 颅顶骨缝，下颌铰点藏在颅骨下 */
function paintScreamerHead(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, 0.6);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0.25 * r, -0.2 * r);
  g.quadraticCurveTo(0.3 * r, -0.62 * r, 0.62 * r, -0.5 * r);
  g.quadraticCurveTo(0.82 * r, -0.38 * r, 0.72 * r, -0.16 * r);
  g.lineTo(0.72 * r, 0.16 * r);
  g.quadraticCurveTo(0.82 * r, 0.38 * r, 0.62 * r, 0.5 * r);
  g.quadraticCurveTo(0.3 * r, 0.62 * r, 0.25 * r, 0.2 * r);
  g.closePath();
  g.fill();
  g.stroke();
  // 颅顶骨缝
  g.strokeStyle = rgba(color, 0.55);
  g.lineWidth = 0.9;
  g.beginPath();
  g.moveTo(0.32 * r, 0);
  g.lineTo(0.58 * r, 0);
  g.stroke();
  // 眼窝：两侧深坑 + 余烬瞳点
  g.fillStyle = TOKENS.ink;
  g.beginPath();
  g.arc(0.56 * r, -0.3 * r, 0.11 * r, 0, TAU);
  g.arc(0.56 * r, 0.3 * r, 0.11 * r, 0, TAU);
  g.fill();
  g.fillStyle = PALETTE.emberHot;
  g.beginPath();
  g.arc(0.58 * r, -0.3 * r, 0.045 * r, 0, TAU);
  g.arc(0.58 * r, 0.3 * r, 0.045 * r, 0, TAU);
  g.fill();
}

// v1.8.0：用亮边甲壳、六足和前颚标明关主本体，蓄力和冲锋时按锁定方向画箭头。
function drawArmoredBoss(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const charging = e.dashPhase !== 'idle';
  ctx.rotate(charging && (e.dashDirX || e.dashDirY) ? Math.atan2(e.dashDirY, e.dashDirX) : e.angle);
  ctx.scale(r, r);
  ctx.strokeStyle = charging ? '#ff7040' : '#ffda83';
  ctx.lineWidth = 0.09;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) {
      ctx.moveTo(i * 0.45, side * 0.55);
      ctx.lineTo(i * 0.75, side * 0.95);
      ctx.lineTo(i * 0.8 - 0.23, side * 1.16);
    }
    ctx.moveTo(0.7, side * 0.38);
    ctx.lineTo(1.17, side * 0.44);
    ctx.lineTo(1.3, side * 0.14);
    ctx.stroke();
  }
  // v1.8.0：缺图时的关主也遵循减闪设置，受击只加描边。
  ctx.fillStyle = !reducedMotion && e.flash > 0 ? '#fff1cc' : e.def.color;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#351719';
  ctx.beginPath();
  ctx.ellipse(0.48, 0, 0.42, 0.64, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffb34a';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(0.62, side * 0.27, 0.13, 0, TAU);
    ctx.fill();
  }
  if (charging) {
    ctx.beginPath();
    ctx.moveTo(1.36, -0.5);
    ctx.lineTo(1.94, 0);
    ctx.lineTo(1.36, 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/**
 * 按种类分发到专用造型；调用方已设置好出生淡入的 globalAlpha。
 * 带 visualVariant 的敌人先画光环，再整体按变体倍率放大。
 * 造型统一按 def.radius 绘制：词缀精英放大的碰撞半径由 visualVariant.scale 体现，避免重复放大。
 */
export function drawCreature(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const v = e.visualVariant;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (v) {
    drawAura(ctx, e, v);
    ctx.scale(v.scale, v.scale);
  }
  // v1.0：Boss 优先用 3D 渲染的 8 方向精灵（不随角度连续旋转，而是选帧）
  if (e.def.isBoss && drawBossSprite(ctx, e)) {
    ctx.restore();
    return;
  }
  // v0.7.4：有 AI 生成贴图的种类直接用贴图（随朝向旋转，受击闪白）；其余继续矢量画法
  if (e.def.kind === 'broodmother' && e.casting) drawBroodCastTell(ctx, e);
  if (drawEnemySprite(ctx, e)) {
    ctx.restore();
    return;
  }
  switch (e.def.kind) {
    // v1.8.0：没有专用画法的关主也要能看清碰撞范围和冲锋方向。
    case 'foldbeast':
    case 'tracemoth':
    case 'louverbeetle':
    case 'keyduchess':
    case 'weaverwidow':
    case 'scalearbiter':
    case 'sealpriest':
    case 'jawemperor':
      drawArmoredBoss(ctx, e);
      break;
    case 'swarmer':
      ctx.rotate(e.angle);
      drawSwarmer(ctx, e);
      break;
    case 'brute':
      ctx.rotate(e.angle);
      drawBrute(ctx, e);
      break;
    case 'elite':
      ctx.rotate(e.angle);
      drawElite(ctx, e);
      break;
    case 'boss':
      drawKing(ctx, e);
      break;
    case 'mantis':
      ctx.rotate(e.angle);
      drawMantis(ctx, e);
      break;
    case 'spitter':
      ctx.rotate(e.angle);
      drawSpitter(ctx, e);
      break;
    case 'bomber':
      drawBomber(ctx, e);
      break;
    case 'splitter':
      ctx.rotate(e.angle);
      drawSplitter(ctx, e);
      break;
    case 'healer':
      ctx.rotate(e.angle);
      drawHealer(ctx, e);
      break;
    case 'shieldbearer':
      ctx.rotate(e.angle);
      drawShieldbearer(ctx, e);
      break;
    case 'phantom':
      ctx.rotate(e.angle);
      drawPhantom(ctx, e);
      break;
    case 'slime':
      ctx.rotate(e.angle);
      drawSlime(ctx, e);
      break;
    case 'broodmother':
      drawBroodmother(ctx, e);
      break;
    case 'thorncrown':
      drawThornCrown(ctx, e);
      break;
    case 'icegiant':
      drawIceGiant(ctx, e);
      break;
    case 'bloodlord':
      drawBloodLord(ctx, e);
      break;
    case 'bonefort':
      drawBoneFort(ctx, e);
      break;
    case 'emberbrood':
      drawEmberBrood(ctx, e);
      break;
    case 'embergod':
      drawEmberGod(ctx, e);
      break;
    case 'screamer':
      ctx.rotate(e.angle);
      drawScreamer(ctx, e);
      break;
    case 'charger':
      ctx.rotate(e.angle);
      drawCharger(ctx, e);
      break;
    case 'carrier':
      ctx.rotate(e.angle);
      drawCarrier(ctx, e);
      break;
    case 'wisp':
      ctx.rotate(e.angle);
      drawWisp(ctx, e);
      break;
    case 'weaver':
      ctx.rotate(e.angle);
      drawWeaver(ctx, e);
      break;
    case 'sentry':
      ctx.rotate(e.angle);
      drawSentry(ctx, e);
      break;
    case 'leaper':
      ctx.rotate(e.angle);
      drawLeaper(ctx, e);
      break;
    case 'regen':
      ctx.rotate(e.angle);
      drawRegen(ctx, e);
      break;
  }
  ctx.restore();
}

/** 变体光环：外圈辉光 + 一道缓转的缺口光环；蓄力时增亮 */
function drawAura(ctx: CanvasRenderingContext2D, e: Enemy, v: VisualVariant): void {
  const R = e.def.radius * v.scale;
  const hot = e.dashPhase === 'windup' ? 1 : 0;
  const pulse = 0.5 + Math.sin(e.age * 3) * 0.5;
  glow(ctx, v.auraColor, 0, 0, R * (2.4 + pulse * 0.3), 0.3 + pulse * 0.12 + hot * 0.35);
  const spin = e.age * 1.4;
  ctx.strokeStyle = rgba(v.auraColor, 0.3 + pulse * 0.2 + hot * 0.4);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.3, spin, spin + TAU * 0.42);
  ctx.moveTo(Math.cos(spin + Math.PI) * R * 1.3, Math.sin(spin + Math.PI) * R * 1.3);
  ctx.arc(0, 0, R * 1.3, spin + Math.PI, spin + Math.PI + TAU * 0.42);
  ctx.stroke();
  drawAffixFx(ctx, e, R);
}

/** 坚甲铆钉色：词缀色为常量，模块加载时预算 */
const ARMORED_RIVET = mix(AFFIX_DEFS.armored.color, HOT_WHITE, 0.45);

/** 词缀专属视觉：迅捷残影 / 爆炸脉冲 / 吸血血滴 / 坚甲金属描边（不随朝向旋转） */
function drawAffixFx(ctx: CanvasRenderingContext2D, e: Enemy, R: number): void {
  const affix = e.affix;
  if (!affix) return;
  const c = affix.color;
  switch (affix.id) {
    case 'swift': {
      // 青色残影：沿移动反方向排开 3 个渐淡的身形轮廓
      const bx = -Math.cos(e.angle);
      const by = -Math.sin(e.angle);
      const jitter = Math.sin(e.age * 30) * 0.05 * R;
      for (let i = 1; i <= 3; i++) glow(ctx, c, bx * R * 0.6 * i, by * R * 0.6 * i, R * (1.2 - i * 0.15), 0.3 - i * 0.07);
      ctx.strokeStyle = rgba(c, 0.4);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 1; i <= 3; i++) {
        const k = 1 - i * 0.2;
        const ox = bx * R * 0.6 * i + jitter;
        const oy = by * R * 0.6 * i - jitter;
        ctx.moveTo(ox + Math.cos(e.angle) * R * 0.9 * k, oy + Math.sin(e.angle) * R * 0.9 * k);
        ctx.ellipse(ox, oy, R * 0.9 * k, R * 0.6 * k, e.angle, 0, TAU);
      }
      ctx.stroke();
      break;
    }
    case 'volatile': {
      // 橙红脉冲：一圈圈向内收缩的警示环，核心随之忽明忽暗
      const t = (e.age * 1.6) % 1;
      glow(ctx, c, 0, 0, R * 1.4, 0.25 + (1 - t) * 0.35);
      ctx.strokeStyle = rgba(c, (1 - t) * 0.7);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, R * (1.75 - t * 0.6), 0, TAU);
      ctx.stroke();
      break;
    }
    case 'vampiric': {
      // 紫红血滴：三枚绕身逆转的水滴，尖端朝外
      const spin = -e.age * 1.3;
      ctx.fillStyle = c;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = spin + (i / 3) * TAU;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const cx = ca * R * 1.55;
        const cy = sa * R * 1.55;
        const s = R * 0.16;
        ctx.moveTo(cx + ca * s * 2, cy + sa * s * 2);
        ctx.quadraticCurveTo(cx - sa * s * 1.2, cy + ca * s * 1.2, cx - ca * s, cy - sa * s);
        ctx.quadraticCurveTo(cx + sa * s * 1.2, cy - ca * s * 1.2, cx + ca * s * 2, cy + sa * s * 2);
      }
      ctx.fill();
      break;
    }
    case 'armored': {
      // 金属灰描边：厚钢圈 + 内侧暗线倒角 + 6 颗缓转铆钉
      ctx.strokeStyle = rgba(c, 0.85);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.08, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(TOKENS.ink, 0.6);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.98, 0, TAU);
      ctx.stroke();
      const spin = e.age * 0.5;
      ctx.fillStyle = ARMORED_RIVET;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = spin + (i / 6) * TAU;
        const x = Math.cos(a) * R * 1.08;
        const y = Math.sin(a) * R * 1.08;
        ctx.moveTo(x + 1.8, y);
        ctx.arc(x, y, 1.8, 0, TAU);
      }
      ctx.fill();
      break;
    }
  }
}

// ───────────────────────── 敌人：各种类 ─────────────────────────

/** 余烬虫：水滴身体 + 两根摆动触须 + 单只发光眼；游动时身体纵横交替挤压 */
function drawSwarmer(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const flash = !reducedMotion && e.flash > 0;
  const wobble = Math.sin(e.age * 20) * 0.07;

  // 触须：从头部两侧伸出，左右错相摆动
  const s1 = Math.sin(e.age * 9) * 0.25 * r;
  const s2 = Math.sin(e.age * 9 + 1.6) * 0.25 * r;
  ctx.strokeStyle = flash ? WHITE : e.def.color;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0.55 * r, -0.3 * r);
  ctx.quadraticCurveTo(1.1 * r, -0.4 * r, 1.5 * r, -0.62 * r + s1);
  ctx.moveTo(0.55 * r, 0.3 * r);
  ctx.quadraticCurveTo(1.1 * r, 0.4 * r, 1.5 * r, 0.62 * r + s2);
  ctx.stroke();

  blitLayer(ctx, bodyLayer(e, 'swarmer', 1.3 * r, paintSwarmer), flash, 1 + wobble, 1 - wobble);

  // 单眼
  if (!flash) glow(ctx, PALETTE.emberHot, 0.42 * r, 0, r * 0.9, 0.75);
  ctx.fillStyle = flash ? WHITE : HOT_WHITE;
  ctx.beginPath();
  ctx.arc(0.43 * r, 0, 0.13 * r, 0, TAU);
  ctx.fill();
}

/**
 * 甲壳兽通用形体（熔壳兽 / 精英共用）：4 只短粗腿对角同步迈步 + 甲壳随步伐轻微左右晃 + 甲纹熔光脉动。
 * 返回步相位，供精英叠加额外部件。
 */
function drawShellBeast(ctx: CanvasRenderingContext2D, e: Enemy, layer: string): number {
  const r = e.def.radius;
  const flash = !reducedMotion && e.flash > 0;
  const step = e.age * 8;

  ctx.strokeStyle = flash ? WHITE : DARK_45[e.def.kind];
  ctx.lineWidth = 0.26 * r;
  ctx.beginPath();
  for (const [lx, side, ph] of [[0.4, -1, 0], [0.4, 1, 1], [-0.45, -1, 1], [-0.45, 1, 0]] as const) {
    const off = Math.sin(step + ph * Math.PI) * 0.2 * r;
    ctx.moveTo(lx * r, side * 0.66 * r);
    ctx.lineTo(lx * r + off, side * 1.06 * r);
  }
  ctx.stroke();

  const sway = Math.sin(step) * 0.035;
  ctx.rotate(sway);
  blitLayer(ctx, bodyLayer(e, layer, 1.2 * r, paintBrute), flash);
  if (!flash) glow(ctx, PALETTE.ember, -0.15 * r, 0, r * 1.1, 0.22 + Math.sin(e.age * 3) * 0.12);
  ctx.rotate(-sway);
  return step;
}

/** 熔壳兽：宽六边甲壳 + 2 条熔岩甲纹 + 4 只短粗腿 + 小头 */
function drawBrute(ctx: CanvasRenderingContext2D, e: Enemy): void {
  drawShellBeast(ctx, e, 'brute');
}

/**
 * 炽焰精英：熔壳兽的强化版（琥珀甲壳，体型/光环/角刺由 visualVariant 提供）。
 * 蓄力时双眼燃亮、身后拖出火焰缨带，冲刺时缨带拉长。
 */
function drawElite(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const charging = e.dashPhase === 'windup';
  const dashing = e.dashPhase === 'dash';

  if (charging || dashing) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = charging ? rgba(HOT_WHITE, 0.9) : rgba(color, 0.8);
    ctx.lineWidth = charging ? 3 : 2.4;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const side = i - 1;
      const len = (dashing ? 1.9 : 1.3) * r;
      const w = Math.sin(e.age * 10 + i * 2) * 0.35 * r;
      ctx.moveTo(-0.7 * r, side * 0.35 * r);
      ctx.quadraticCurveTo(-0.7 * r - len * 0.5, side * 0.5 * r + w, -0.7 * r - len, side * 0.65 * r - w * 0.6);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  drawShellBeast(ctx, e, 'elite');
  if (charging && (reducedMotion || e.flash <= 0)) glow(ctx, HOT_WHITE, 0.95 * r, 0, r * 0.8, 0.9);
}

/** 烬王：甲壳 + 公转的 6 枚卫星刺 + 一对前钳 + 双眼（召唤前闪烁）+ 整体呼吸胀缩 */
function drawKing(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const shade = flash ? WHITE : DARK_SHADE[e.def.kind];
  const breath = 1 + Math.sin(e.age * 2.2) * 0.035;

  // 卫星刺：独立于朝向，绕身体公转；每枚菱形刺沿径向朝外，一次 fill + stroke
  const orbit = e.age * 0.9;
  ctx.fillStyle = shade;
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = orbit + (i / 6) * TAU;
    const d = 1.28 * r * breath + Math.sin(e.age * 2 + i) * 0.05 * r;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const cx = ca * d;
    const cy = sa * d;
    ctx.moveTo(cx + ca * 0.22 * r, cy + sa * 0.22 * r);
    ctx.lineTo(cx - sa * 0.08 * r, cy + ca * 0.08 * r);
    ctx.lineTo(cx - ca * 0.12 * r, cy - sa * 0.12 * r);
    ctx.lineTo(cx + sa * 0.08 * r, cy - ca * 0.08 * r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // 朝向玩家的前钳（压在甲壳下）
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

  blitLayer(ctx, bodyLayer(e, 'boss', 0.92 * r, paintBoss), flash, breath, breath);

  // 双眼：召唤前 0.8s 高频闪烁
  const summoning = e.def.summonInterval > 0 && e.summonTimer < 0.8;
  const lit = reducedMotion || !summoning || Math.sin(e.age * 40) > 0;
  const ex = 0.52 * r * breath;
  const ey = 0.24 * r * breath;
  if (!flash) {
    const gc = lit ? PALETTE.gold : color;
    const gr = r * (summoning && lit ? 0.55 : 0.36);
    glow(ctx, gc, ex, -ey, gr, 1);
    glow(ctx, gc, ex, ey, gr, 1);
  }
  ctx.fillStyle = flash ? WHITE : summoning && lit ? HOT_WHITE : PALETTE.gold;
  ctx.beginPath();
  ctx.ellipse(ex, -ey, 0.08 * r, 0.06 * r, 0, 0, TAU);
  ctx.ellipse(ex, ey, 0.08 * r, 0.06 * r, 0, 0, TAU);
  ctx.fill();
}

/**
 * 迅螳：节肢腹 + 复眼 + 一对镰刀臂。
 * 镰刀开合：平时随步伐小幅开合，蓄力时高举张开，冲刺时收拢前刺。
 */
function drawMantis(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const gait = e.age * 18;
  const spread =
    e.dashPhase === 'windup' ? 1.15 : e.dashPhase === 'dash' ? 0.38 : 0.72 + Math.sin(gait * 0.5) * 0.08;
  const reach = e.dashPhase === 'dash' ? 0.25 : 0;

  // 后腿
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.8);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const swing = Math.sin(gait + (side > 0 ? Math.PI : 0)) * 0.2 * r;
    ctx.moveTo(-0.2 * r, side * 0.2 * r);
    ctx.lineTo(-0.5 * r + swing, side * 0.95 * r);
    ctx.moveTo(-0.6 * r, side * 0.2 * r);
    ctx.lineTo(-1.05 * r - swing, side * 0.8 * r);
  }
  ctx.stroke();

  // 节肢腹随步伐轻微摆尾
  const sway = Math.sin(gait * 0.5) * 0.05;
  ctx.rotate(sway);
  blitLayer(ctx, bodyLayer(e, 'mantis', 1.5 * r, paintMantis), flash);
  ctx.rotate(-sway);

  // 镰刀臂：上臂一次 stroke，刀刃一次 fill + stroke
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(0.3 * r, side * 0.15 * r);
    ctx.lineTo((0.8 + reach) * r, side * spread * r);
  }
  ctx.stroke();
  ctx.fillStyle = flash ? WHITE : '#f4fbff';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const ex = (0.8 + reach) * r;
    const ey = side * spread * r;
    ctx.moveTo(ex, ey);
    ctx.quadraticCurveTo(ex + 0.65 * r, ey - side * 0.05 * r, ex + 0.5 * r, ey - side * 0.55 * r);
    ctx.quadraticCurveTo(ex + 0.35 * r, ey - side * 0.15 * r, ex, ey);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  if (e.dashPhase === 'windup' && !flash) glow(ctx, color, 0.6 * r, 0, r * 1.1, 0.8);
}

/** 射击前的蓄能提示时长 */
const SPIT_TELL = 0.45;

/** 荆棘炮：明显呼吸胀缩的囊袋 + 朝向玩家的炮口（开火前鼓胀发亮）+ 尾部三刺 */
function drawSpitter(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const charge = e.fireTimer < SPIT_TELL ? 1 - Math.max(0, e.fireTimer) / SPIT_TELL : 0;
  const b = Math.sin(e.age * 3.2);

  // 尾部三刺：左右错相摆动
  ctx.fillStyle = flash ? WHITE : DARK_55[e.def.kind];
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let i = -1; i <= 1; i++) {
    const w = Math.sin(e.age * 6 + i * 1.2) * 0.12 * r;
    const a = Math.PI + i * 0.5;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const len = i === 0 ? 1.4 : 1.2;
    ctx.moveTo(ca * 0.6 * r - sa * 0.12 * r, sa * 0.6 * r + ca * 0.12 * r);
    ctx.lineTo(ca * len * r - sa * w, sa * len * r + ca * w);
    ctx.lineTo(ca * 0.6 * r + sa * 0.12 * r, sa * 0.6 * r - ca * 0.12 * r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // 囊袋：纵横反相胀缩，蓄力时整体鼓起
  const sx = 1 + b * 0.1 + charge * 0.1;
  const sy = 1 - b * 0.07 + charge * 0.12;
  blitLayer(ctx, bodyLayer(e, 'spitter', 1.05 * r, paintSpitterSac), flash, sx, sy);

  // 炮口：开火前横向变粗
  blitLayer(ctx, bodyLayer(e, 'spitter.muzzle', 1.25 * r, paintSpitterMuzzle, false), flash, 1, 1 + charge * 0.4);
  if (charge > 0 && !flash) glow(ctx, color, 1.15 * r, 0, r * (0.5 + charge * 0.6), charge);
  ctx.fillStyle = flash ? WHITE : charge > 0 ? '#e9ffc8' : color;
  ctx.beginPath();
  ctx.arc(1.12 * r, 0, (0.08 + charge * 0.1) * r, 0, TAU);
  ctx.fill();
}

/** 自爆蛹的悬浮/胀缩参数（绘制与引信火花共用，保证火花落在天线顶端） */
function bomberPose(e: Enemy): { bob: number; swell: number; sway: number } {
  const bomb = e.def.bomb;
  const progress = e.fusing && bomb ? 1 - e.fuse / bomb.fuseTime : 0;
  return {
    bob: Math.sin(e.age * 9) * 0.08 * e.def.radius,
    swell: 1 + Math.sin(e.age * 4) * 0.05 + progress * 0.3,
    sway: Math.sin(e.age * 5) * 0.18 * e.def.radius,
  };
}

const FUSE_TIP_Y = -1.45;
const fuseTip: Vec2 = { x: 0, y: 0 };

/** 自爆蛹引信天线顶端的世界坐标（供 CreatureFx 发射火花；返回共享对象，勿持有） */
export function bomberFuseTip(e: Enemy): Vec2 {
  const { bob, swell, sway } = bomberPose(e);
  const k = swell * (e.visualVariant?.scale ?? 1);
  fuseTip.x = e.x + sway * k;
  fuseTip.y = e.y + (bob + FUSE_TIP_Y * e.def.radius * swell) * (e.visualVariant?.scale ?? 1);
  return fuseTip;
}

/**
 * 自爆蛹：圆球身 + 两片扑动短翼 + 顶部引信天线（点燃后顶端火花由 CreatureFx 发射）。
 * 不随朝向旋转（天线始终朝上），悬浮上下起伏；引信点燃后红白急闪并膨胀，外圈显示爆炸范围。
 */
function drawBomber(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const bomb = e.def.bomb;
  const fusing = e.fusing && bomb !== undefined;
  const progress = fusing && bomb ? 1 - e.fuse / bomb.fuseTime : 0;
  const blink = reducedMotion ? false : fusing ? Math.sin(e.age * (30 + progress * 30)) > 0 : Math.sin(e.age * 4) > 0.6;
  const flash = !reducedMotion && e.flash > 0 || (fusing && blink);
  const { bob, swell, sway } = bomberPose(e);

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

  ctx.translate(0, bob);
  ctx.scale(swell, swell);

  // 短翼：左右对称扑动，引信点燃后扑得更急
  const flap = Math.sin(e.age * (fusing ? 34 : 18));
  ctx.fillStyle = flash ? WHITE : rgba(color, 0.4);
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(side * 0.55 * r, -0.25 * r);
    ctx.quadraticCurveTo(side * 1.35 * r, (-0.95 - flap * 0.35) * r, side * 1.4 * r, (-0.15 + flap * 0.25) * r);
    ctx.quadraticCurveTo(side * 1.0 * r, 0.12 * r, side * 0.55 * r, 0.08 * r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // 引信天线：从底座弯向顶端，随悬浮轻摆
  ctx.strokeStyle = flash ? WHITE : TOKENS.steel;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -0.9 * r);
  ctx.quadraticCurveTo(-sway * 0.6, -1.2 * r, sway, FUSE_TIP_Y * r);
  ctx.stroke();

  blitLayer(ctx, bodyLayer(e, 'bomber', 1.05 * r, paintBomber), flash);

  // 天线顶端：未点燃时暗红火种，点燃后炽白
  if (fusing) glow(ctx, HOT_WHITE, sway, FUSE_TIP_Y * r, r * (0.6 + progress * 0.5), 1);
  ctx.fillStyle = fusing ? HOT_WHITE : PALETTE.ember;
  ctx.beginPath();
  ctx.arc(sway, FUSE_TIP_Y * r, 0.1 * r, 0, TAU);
  ctx.fill();

  // 腹部警报灯
  ctx.fillStyle = blink ? HOT_WHITE : color;
  ctx.beginPath();
  ctx.arc(0, 0.12 * r, 0.2 * r, 0, TAU);
  ctx.fill();
}

/**
 * 分裂者：两瓣细胞体反相胀缩（像随时要裂开）+ 周身纤毛波浪摆动 + 细胞核辉光；
 * 血量过半后中缝透出裂光。小分裂体为单瓣、节奏更快。
 */
function drawSplitter(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const mini = e.isMini;
  const pulse = Math.sin(e.age * (mini ? 11 : 5));
  const ry = mini ? 0.72 : 1.0;

  // 纤毛：一圈短毛沿身体轮廓外伸，波浪式错相摆动
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.75);
  ctx.lineWidth = 1;
  ctx.beginPath();
  const n = mini ? 7 : 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const bx = Math.cos(a) * 0.74 * r;
    const by = Math.sin(a) * ry * r;
    const wave = Math.sin(e.age * 14 + i * 1.3) * 0.35;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a + wave) * 0.32 * r, by + Math.sin(a + wave) * 0.32 * r);
  }
  ctx.stroke();

  const sx = 1 + pulse * 0.04;
  const sy = 1 + pulse * 0.08;
  if (mini) blitLayer(ctx, bodyLayer(e, 'splitter.mini', 0.9 * r, paintSplitterMini), flash, sx, sy);
  else blitLayer(ctx, bodyLayer(e, 'splitter', 1.08 * r, paintSplitter), flash, sx, sy);
  if (flash) return;

  // 细胞核辉光
  if (mini) glow(ctx, HOT_WHITE, 0.12 * r, 0, r * 0.8, 0.5);
  else {
    glow(ctx, color, 0.1 * r, -0.42 * r * sy, r * 0.75, 0.55 + pulse * 0.15);
    glow(ctx, color, 0.1 * r, 0.42 * r * sy, r * 0.75, 0.55 - pulse * 0.15);
  }

  // 半血后中缝裂光：锯齿线从后往前亮起
  if (!mini && e.hp < e.maxHp * 0.5) {
    ctx.strokeStyle = rgba(HOT_WHITE, reducedMotion ? 0.55 : 0.55 + Math.sin(e.age * 18) * 0.25);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-0.62 * r, 0);
    for (let i = 1; i <= 5; i++) ctx.lineTo((-0.62 + i * 0.22) * r, (i % 2 === 0 ? -1 : 1) * 0.06 * r);
    ctx.stroke();
  }
}

/** 治疗前的蓄能提示时长 */
const HEAL_TELL = 0.6;

/**
 * 妨愈虫：水母式钟形伞盖（推水般纵横胀缩）+ 身后 4 条飘带触须 + 3 颗公转的治疗光点；
 * 十字纹常亮绿光，治疗前蓄能时伞盖鼓起、外圈光环向内收拢。
 */
function drawHealer(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const heal = e.def.heal;
  const charge = heal && e.healTimer < HEAL_TELL ? 1 - Math.max(0, e.healTimer) / HEAL_TELL : 0;
  const swim = Math.sin(e.age * 4.5);

  // 触须：从伞盖后缘拖出，随推水节奏摆动
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.6);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const sy of [-0.5, -0.17, 0.17, 0.5]) {
    const w = Math.sin(e.age * 6 + sy * 5) * 0.22 * r;
    ctx.moveTo(-0.3 * r, sy * r);
    ctx.bezierCurveTo(-0.8 * r, sy * r + w, -1.2 * r, sy * 1.2 * r - w, -1.65 * r, sy * 1.1 * r + w);
  }
  ctx.stroke();

  const sx = 1 - swim * 0.06 + charge * 0.08;
  const sy = 1 + swim * 0.08 + charge * 0.1;
  blitLayer(ctx, bodyLayer(e, 'healer', 1.05 * r, paintHealer), flash, sx, sy);
  if (flash) return;

  // 十字纹辉光：常亮，蓄能时增强——最显眼的识别点
  glow(ctx, e.def.color, 0.39 * r, 0, r * (1.1 + charge * 0.9), 0.55 + charge * 0.45);

  // 公转治疗光点
  const orbit = e.age * 2.2;
  ctx.fillStyle = HOT_WHITE;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = orbit + (i / 3) * TAU;
    const x = Math.cos(a) * 1.35 * r;
    const y = Math.sin(a) * 1.35 * r;
    ctx.moveTo(x + 0.09 * r, y);
    ctx.arc(x, y, 0.09 * r, 0, TAU);
  }
  ctx.fill();

  if (charge > 0) {
    ctx.strokeStyle = rgba(color, charge * 0.8);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r * (2.4 - charge * 1.2), 0, TAU);
    ctx.stroke();
  }
}

/**
 * 护盾兵：4 只短腿迈步 + 厚甲身体 + 前置 180° 弧盾（随步伐轻微前后顶）。
 * 格挡时盾缘闪出冷白弧光，与背后受击的暖色火花区分。
 */
function drawShieldbearer(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const flash = !reducedMotion && e.flash > 0;
  const step = e.age * 6;

  ctx.strokeStyle = flash ? WHITE : DARK_40[e.def.kind];
  ctx.lineWidth = 0.24 * r;
  ctx.beginPath();
  for (const [lx, side, ph] of [[0.05, -1, 0], [0.05, 1, 1], [-0.5, -1, 1], [-0.5, 1, 0]] as const) {
    const off = Math.sin(step + ph * Math.PI) * 0.18 * r;
    ctx.moveTo(lx * r, side * 0.66 * r);
    ctx.lineTo(lx * r + off, side * 1.02 * r);
  }
  ctx.stroke();

  const sway = Math.sin(step) * 0.03;
  ctx.rotate(sway);
  blitLayer(ctx, bodyLayer(e, 'shieldbearer', 1.0 * r, paintShieldBody), flash);
  ctx.rotate(-sway);

  // 盾牌：随步伐前顶
  const push = Math.max(0, Math.sin(step * 2)) * 0.04 * r;
  ctx.translate(push, 0);
  blitLayer(ctx, bodyLayer(e, 'shieldbearer.shield', 1.28 * r, paintShield, false), flash);
  const block = reducedMotion ? 0 : e.blockFlash / 0.15;
  if (block > 0 && !flash) {
    glow(ctx, HOT_WHITE, 1.1 * r, 0, r * 1.2, block * 0.8);
    ctx.strokeStyle = rgba(HOT_WHITE, block);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 1.24 * r, -Math.PI / 2 + 0.2, Math.PI / 2 - 0.2);
    ctx.stroke();
  }
  ctx.translate(-push, 0);
}

/**
 * 幻影：兜帽魂体 + 身后 3 缕飘散的灵丝 + 面孔中一对细长眼缝。
 * 虚化时（整体透明度由 Renderer 处理）眼缝转白、外圈浮现缓转的虚线轮廓。
 */
function drawPhantom(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const fade = e.phaseFade;
  const drift = Math.sin(e.age * 3) * 0.08 * r;

  ctx.translate(0, drift);
  // 灵丝：从尾部向后飘
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.45);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let i = -1; i <= 1; i++) {
    const w = Math.sin(e.age * 5 + i * 2) * 0.3 * r;
    ctx.moveTo(-1.0 * r, i * 0.22 * r);
    ctx.quadraticCurveTo(-1.55 * r, i * 0.35 * r + w, -2.0 * r, i * 0.5 * r - w * 0.5);
  }
  ctx.stroke();

  const stretch = 1 + Math.sin(e.age * 6) * 0.04;
  blitLayer(ctx, bodyLayer(e, 'phantom', 1.35 * r, paintPhantom), flash, stretch, 1 / stretch);

  if (!flash) glow(ctx, fade > 0 ? HOT_WHITE : color, 0.45 * r, 0, r * (0.8 + fade * 0.5), 0.6 + fade * 0.4);
  ctx.fillStyle = flash || fade > 0.5 ? WHITE : HOT_50[e.def.kind];
  ctx.beginPath();
  ctx.ellipse(0.5 * r, -0.16 * r, 0.06 * r, 0.16 * r, 0.25, 0, TAU);
  ctx.ellipse(0.5 * r, 0.16 * r, 0.06 * r, 0.16 * r, -0.25, 0, TAU);
  ctx.fill();

  if (fade > 0) {
    ctx.strokeStyle = rgba(color, fade * 0.7);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 5]);
    ctx.lineDashOffset = -e.age * 20;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.45, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
  }
  ctx.translate(0, -drift);
}

/** 冰蛞蝓：蠕动波（纵向伸缩）+ 一对摆动的眼柄（冰蓝眼珠）+ 背部冰晶寒光 */
function drawSlime(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const crawl = Math.sin(e.age * 4);

  // 眼柄：从外套膜前缘伸出，左右错相摆动；一条 path 画柄，一条 path 画眼珠
  const tx = (1.22 + crawl * 0.05) * r;
  const w1 = Math.sin(e.age * 3 - 1) * 0.12 * r;
  const w2 = Math.sin(e.age * 3 + 1) * 0.12 * r;
  ctx.strokeStyle = flash ? WHITE : DARK_25[e.def.kind];
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0.7 * r, -0.18 * r);
  ctx.quadraticCurveTo(1.0 * r, -0.2 * r, tx, -0.42 * r + w1);
  ctx.moveTo(0.7 * r, 0.18 * r);
  ctx.quadraticCurveTo(1.0 * r, 0.2 * r, tx, 0.42 * r + w2);
  ctx.stroke();

  blitLayer(ctx, bodyLayer(e, 'slime', 1.3 * r, paintSlime), flash, 1 + crawl * 0.07, 1 - crawl * 0.05);
  if (!flash) glow(ctx, color, -0.55 * r, 0, r * 1.2, 0.3 + Math.sin(e.age * 2.5) * 0.12);

  ctx.fillStyle = flash ? WHITE : '#e6f6ff';
  ctx.beginPath();
  ctx.moveTo(tx + 0.12 * r, -0.42 * r + w1);
  ctx.arc(tx, -0.42 * r + w1, 0.12 * r, 0, TAU);
  ctx.moveTo(tx + 0.12 * r, 0.42 * r + w2);
  ctx.arc(tx, 0.42 * r + w2, 0.12 * r, 0, TAU);
  ctx.fill();
}

/**
 * 烬之母：烬王造型的扩展——9 枚内外两圈交错公转的卫星刺 + 身后卵囊腹部（卵泡随心跳发光）+ 前钳 + 四眼。
 * 技能前摇：孵卵前卵囊整体炽亮鼓胀；弹幕环前一圈粉红能量环向身体收拢。
 */
/**
 * v1.6.3：烬之母改用生成贴图后，技能前摇（孵卵 / 弹幕环）改用这张通用预警——
 * 一圈随前摇进度向身体收拢的粉红能量环 + 卵囊方向的炽亮。
 */
function drawBroodCastTell(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const brood = e.def.brood;
  if (!brood) return;
  const tell = 1 - Math.max(0, e.skillTimer) / brood.tell;
  const r = e.def.radius;
  const ringR = r * (2.6 - 1.5 * tell);
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.45 * tell;
  ctx.strokeStyle = e.def.color;
  ctx.lineWidth = 2 + 3 * tell;
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawBroodmother(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const shade = flash ? WHITE : DARK_SHADE[e.def.kind];
  const breath = 1 + Math.sin(e.age * 1.8) * 0.035;
  const brood = e.def.brood;
  const tell = brood && e.casting ? 1 - Math.max(0, e.skillTimer) / brood.tell : 0;
  const hatchTell = e.nextHatch ? tell : 0;
  const ringTell = e.nextHatch ? 0 : tell;

  // 卫星刺：9 枚，内外两圈交错
  const orbit = e.age * 0.7;
  ctx.fillStyle = shade;
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const a = orbit + (i / 9) * TAU;
    const d = (i % 2 === 0 ? 1.32 : 1.55) * r * breath + Math.sin(e.age * 2 + i) * 0.05 * r;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const cx = ca * d;
    const cy = sa * d;
    ctx.moveTo(cx + ca * 0.2 * r, cy + sa * 0.2 * r);
    ctx.lineTo(cx - sa * 0.07 * r, cy + ca * 0.07 * r);
    ctx.lineTo(cx - ca * 0.11 * r, cy - sa * 0.11 * r);
    ctx.lineTo(cx + sa * 0.07 * r, cy - ca * 0.07 * r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // 弹幕环前摇：一圈能量环从外向身体收拢
  if (ringTell > 0 && !flash) {
    glow(ctx, BROOD_SHOT_COLOR, 0, 0, r * 2.4, ringTell * 0.6);
    ctx.strokeStyle = rgba(BROOD_SHOT_COLOR, 0.3 + ringTell * 0.6);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r * (2.6 - ringTell * 1.5), 0, TAU);
    ctx.stroke();
  }

  ctx.rotate(e.angle);

  // 卵囊腹部：心跳胀缩，孵卵前鼓胀
  const sac = breath + hatchTell * 0.08;
  blitLayer(ctx, bodyLayer(e, 'broodmother.sac', 1.78 * r, paintBroodSac, false), flash, sac, sac);
  if (!flash) {
    const beat = 0.5 + Math.sin(e.age * 3.6) * 0.5;
    const eggGlow = 0.25 + beat * 0.25 + hatchTell * 0.6;
    for (const [x, y] of BROOD_EGGS) glow(ctx, '#ffb38a', x * r * sac, y * r * sac, r * 0.35, eggGlow);
    if (hatchTell > 0) glow(ctx, HOT_WHITE, -1.02 * r * sac, 0, r * 1.2, hatchTell * 0.7);
  }

  // 前钳
  const pinch = Math.sin(e.age * 3) * 0.06 * r;
  ctx.fillStyle = shade;
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(0.55 * r, side * 0.5 * r);
    ctx.quadraticCurveTo(1.2 * r, side * (0.58 * r + pinch), 1.12 * r, side * (0.12 * r + pinch));
    ctx.lineTo(0.95 * r, side * 0.3 * r);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  blitLayer(ctx, bodyLayer(e, 'broodmother', 1.05 * r, paintBroodHead), flash, breath, breath);

  // 四眼：两对，前大后小；施法前摇时转为炽白
  const lit = tell > 0 ? HOT_WHITE : PALETTE.gold;
  if (!flash) {
    for (const [x, y, s] of [[0.52, 0.24, 0.36], [0.36, 0.38, 0.24]] as const) {
      glow(ctx, lit, x * r * breath, -y * r * breath, r * s * (1 + tell * 0.5), 1);
      glow(ctx, lit, x * r * breath, y * r * breath, r * s * (1 + tell * 0.5), 1);
    }
  }
  ctx.fillStyle = flash ? WHITE : lit;
  ctx.beginPath();
  for (const [x, y, s] of [[0.52, 0.24, 0.08], [0.36, 0.38, 0.055]] as const) {
    for (const side of [-1, 1]) {
      ctx.moveTo(x * r * breath + s * r, side * y * r * breath);
      ctx.ellipse(x * r * breath, side * y * r * breath, s * r, s * 0.75 * r, 0, 0, TAU);
    }
  }
  ctx.fill();
}

const EGG_COLOR = ENEMY_DEFS.broodmother.color;
const EGG_SPRITE_SRC = `${import.meta.env.BASE_URL}sprites/egg.webp`;
/** 卵壳填色 / 描边（常量，模块加载时预算） */
const EGG_FILL = mix(EGG_COLOR, '#ffd0a0', 0.4);
const EGG_STROKE = mix(EGG_COLOR, TOKENS.ink, 0.35);

/** 尖叫者下颌铰点（单位 r）与颌长 */
const JAW_HINGE_X = 0.42;
const JAW_LEN = 1.05;
/** 喉部/口腔辉光色 */
const THROAT_GLOW = '#ff6a3a';

/**
 * 把颌局部坐标 (u 沿颌向前, v 向外) 变换到身体坐标，side = -1 上颌 / 1 下颌。
 * 用手算旋转把上下颌合进同一条 path，避免两次 save/rotate。
 */
function jawPt(ctx: CanvasRenderingContext2D, r: number, side: number, ca: number, sa: number, u: number, v: number, move: boolean): void {
  const lx = u * r;
  const ly = v * r * side;
  const x = JAW_HINGE_X * r + lx * ca - ly * sa * side;
  const y = lx * sa * side + ly * ca;
  if (move) ctx.moveTo(x, y);
  else ctx.lineTo(x, y);
}

/**
 * 尖叫者：细长分节身 + 4 条高跷细腿 + 甩动的鞭尾 + 巨大的上下双颌。
 * 平时颌小幅开合呼吸；蓄力时颌随进度张到近 100°、整头高频震颤、口腔与喉囊橙红炽亮；
 * 被打断硬直时下颌脱力半张、头部低垂摇晃，头顶绕一圈眩晕火星。
 */
function drawScreamer(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const charge = e.screamCharge;
  const stagger = e.staggered;
  const gait = e.age * 14;
  const breathe = Math.sin(e.age * 3.4);
  // 颌半张角：待机 0.12±0.06 / 蓄力 0.25→0.85 / 硬直脱力 0.38
  const gape = stagger ? 0.38 + Math.sin(e.age * 5) * 0.04 : charge > 0 ? 0.25 + charge * 0.6 : 0.12 + breathe * 0.06;
  const ca = Math.cos(gape);
  const sa = Math.sin(gape);

  // 高跷细腿：前后两对，对角同步迈步；蓄力/硬直时站定
  const still = charge > 0 || stagger;
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.8);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (const [hx, fx] of [[-0.1, 0.15], [-0.85, -1.05]] as const) {
      const swing = still ? 0 : Math.sin(gait + (side > 0 ? 0 : Math.PI) + hx * 3) * 0.22 * r;
      ctx.moveTo(hx * r, side * 0.22 * r);
      ctx.lineTo((hx - 0.05) * r + swing * 0.5, side * 0.62 * r);
      ctx.lineTo(fx * r + swing, side * 0.95 * r);
    }
  }
  ctx.stroke();

  // 鞭尾：两段贝塞尔甩动，蓄力时绷直颤抖
  const whip = still ? Math.sin(e.age * 40) * 0.05 * r : Math.sin(e.age * 7) * 0.35 * r;
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-1.6 * r, 0);
  ctx.bezierCurveTo(-1.95 * r, whip, -2.15 * r, -whip, -2.5 * r, whip * 0.6);
  ctx.stroke();

  // 蓄力时整头震颤；硬直时头部低垂摇晃（作用于身体 + 头颅 + 颌）
  ctx.save();
  if (!reducedMotion && charge > 0) ctx.translate(Math.sin(e.age * 63) * 0.05 * r * charge, Math.cos(e.age * 71) * 0.05 * r * charge);
  if (stagger) ctx.rotate(Math.sin(e.age * 4) * 0.12);
  const swell = 1 + charge * 0.08;
  blitLayer(ctx, bodyLayer(e, 'screamer', 1.75 * r, paintScreamerBody, false), flash, 1, (1 + breathe * 0.04) * swell);

  // 口腔：上下颌之间的暗红楔形，张得越大越深
  if (!flash) {
    ctx.fillStyle = mix('#5a0d14', THROAT_GLOW, charge * 0.6);
    ctx.beginPath();
    jawPt(ctx, r, -1, ca, sa, 0, 0, true);
    jawPt(ctx, r, -1, ca, sa, JAW_LEN * 0.9, 0.05, false);
    jawPt(ctx, r, 1, ca, sa, JAW_LEN * 0.9, 0.05, false);
    ctx.closePath();
    ctx.fill();
    // 喉部 + 口腔辉光：平时暗暗地透光，蓄力时炽亮扩大
    glow(ctx, THROAT_GLOW, 0.15 * r, 0, r * (0.6 + charge * 0.9), 0.25 + charge * 0.75);
    if (charge > 0) glow(ctx, THROAT_GLOW, (JAW_HINGE_X + 0.45) * r, 0, r * (0.8 + charge * 1.8), charge);
  }

  // 上下颌：同一条 path，外缘弧形、内缘平直，铰点在颅骨下
  ctx.fillStyle = flash ? WHITE : DARK_45[e.def.kind];
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    jawPt(ctx, r, side, ca, sa, -0.05, 0.02, true);
    jawPt(ctx, r, side, ca, sa, 0.35, 0.34, false);
    jawPt(ctx, r, side, ca, sa, 0.8, 0.26, false);
    jawPt(ctx, r, side, ca, sa, JAW_LEN, 0.04, false);
    jawPt(ctx, r, side, ca, sa, JAW_LEN * 0.92, -0.04, false);
    jawPt(ctx, r, side, ca, sa, 0.1, -0.03, false);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // 獠牙：沿两颌内缘的骨白尖齿
  ctx.fillStyle = flash ? WHITE : HOT_WHITE;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (const u of [0.35, 0.6, 0.85]) {
      jawPt(ctx, r, side, ca, sa, u - 0.07, -0.02, true);
      jawPt(ctx, r, side, ca, sa, u, -0.2 - (u > 0.8 ? 0.06 : 0), false);
      jawPt(ctx, r, side, ca, sa, u + 0.07, -0.02, false);
      ctx.closePath();
    }
  }
  ctx.fill();

  // 变体角刺烘焙在头颅层（盖在颌之上才看得见）
  blitLayer(ctx, bodyLayer(e, 'screamer.head', 0.9 * r, paintScreamerHead), flash, swell, swell);
  ctx.restore();

  // 硬直：头顶一圈公转的眩晕火星
  if (stagger && !flash) {
    const orbit = e.age * 6;
    ctx.fillStyle = HOT_WHITE;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = orbit + (i / 3) * TAU;
      const x = 0.5 * r + Math.cos(a) * 0.7 * r;
      const y = Math.sin(a) * 0.7 * r;
      ctx.moveTo(x + 0.1 * r, y);
      ctx.arc(x, y, 0.1 * r, 0, TAU);
    }
    ctx.fill();
  }
}

/**
 * 烬之母的卵（世界坐标绘制）：卵壳 + 胚胎暗影 + 辉光；
 * 孵化进度越高抖得越厉害、胚胎越大，过半后壳面裂出炽白裂纹。
 */
// ───────────────────────── v0.7 新敌种 ─────────────────────────

/** 裂角兽静态层：长椭圆甲壳 + 三道 V 形背纹 + 头板 + 一对粗壮前弯的裂角 + 熔光眼缝 */
function paintCharger(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.6;
  g.beginPath();
  g.ellipse(-0.08 * r, 0, 1.0 * r, 0.56 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(mix(color, HOT_WHITE, 0.4), 0.85);
  g.lineWidth = 1.2;
  g.beginPath();
  for (let i = 0; i < 3; i++) {
    const x = (-0.62 + i * 0.36) * r;
    g.moveTo(x, -0.38 * r);
    g.lineTo(x + 0.2 * r, 0);
    g.lineTo(x, 0.38 * r);
  }
  g.stroke();
  g.fillStyle = mix(color, TOKENS.ink, 0.12);
  g.beginPath();
  g.ellipse(0.78 * r, 0, 0.32 * r, 0.42 * r, 0, 0, TAU);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.stroke();
  g.fillStyle = mix(color, HOT_WHITE, 0.5);
  g.strokeStyle = mix(color, TOKENS.ink, 0.35);
  g.lineWidth = 1.2;
  g.beginPath();
  for (const s of [-1, 1]) {
    g.moveTo(0.7 * r, s * 0.3 * r);
    g.quadraticCurveTo(1.12 * r, s * 0.42 * r, 1.52 * r, s * 0.88 * r);
    g.quadraticCurveTo(1.18 * r, s * 0.6 * r, 1.02 * r, s * 0.1 * r);
    g.closePath();
  }
  g.fill();
  g.stroke();
  g.fillStyle = PALETTE.emberHot;
  g.beginPath();
  for (const s of [-1, 1]) {
    g.moveTo(0.84 * r, s * 0.2 * r);
    g.lineTo(1.0 * r, s * 0.1 * r);
    g.lineTo(0.9 * r, s * 0.05 * r);
    g.closePath();
  }
  g.fill();
}

/** 裂角兽：四条粗腿；蓄力时角尖发亮、身体压低，冲锋时身后拖出速度线 */
function drawCharger(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const step = e.age * 9;
  ctx.strokeStyle = flash ? WHITE : DARK_45.charger;
  ctx.lineWidth = 0.3 * r;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [lx, side, ph] of [[0.45, -1, 0], [0.45, 1, 1], [-0.5, -1, 1], [-0.5, 1, 0]] as const) {
    const crouch = e.dashPhase === 'windup' ? 0.75 : 1;
    const off = Math.sin(step + ph * Math.PI) * 0.22 * r * (e.dashPhase === 'dash' ? 0.3 : 1);
    ctx.moveTo(lx * r, side * 0.5 * r);
    ctx.lineTo(lx * r + off, side * 1.0 * r * crouch);
  }
  ctx.stroke();
  const sway = Math.sin(step) * 0.03;
  ctx.rotate(sway);
  const sx = e.dashPhase === 'windup' ? 0.92 : e.dashPhase === 'dash' ? 1.08 : 1;
  blitLayer(ctx, bodyLayer(e, 'charger', 1.7 * r, paintCharger), flash, sx, 1 / sx);
  ctx.rotate(-sway);
  if (flash) return;
  if (e.dashPhase === 'windup') {
    const k = 1 - Math.max(0, e.dashTimer) / e.dashProfile.windup;
    glow(ctx, HOT_WHITE, 1.2 * r, -0.6 * r, r * (0.5 + k * 0.5), 0.5 + k * 0.5);
    glow(ctx, HOT_WHITE, 1.2 * r, 0.6 * r, r * (0.5 + k * 0.5), 0.5 + k * 0.5);
  } else if (e.dashPhase === 'dash') {
    ctx.strokeStyle = rgba(color, 0.55);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const y of [-0.4, 0, 0.4]) {
      ctx.moveTo(-1.1 * r, y * r);
      ctx.lineTo(-2.0 * r - Math.sin(e.age * 40 + y) * 0.15 * r, y * r * 0.8);
    }
    ctx.stroke();
  } else glow(ctx, PALETTE.ember, 1.1 * r, 0, r * 0.6, 0.25 + Math.sin(e.age * 3) * 0.1);
}

/** 孕巢虫静态层：鼓胀腹囊 + 三颗发亮的卵囊 + 小头 */
function paintCarrier(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.6;
  g.beginPath();
  g.ellipse(-0.05 * r, 0, 0.95 * r, 0.74 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  for (const [x, y, rr] of CARRIER_EGGS) {
    g.fillStyle = mix(color, HOT_WHITE, 0.45);
    g.beginPath();
    g.arc(x * r, y * r, rr * r, 0, TAU);
    g.fill();
    g.strokeStyle = mix(color, TOKENS.ink, 0.35);
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = rgba(HOT_WHITE, 0.8);
    g.beginPath();
    g.arc((x - 0.08) * r, (y - 0.08) * r, rr * 0.35 * r, 0, TAU);
    g.fill();
  }
  g.fillStyle = mix(color, TOKENS.ink, 0.4);
  g.beginPath();
  g.ellipse(0.92 * r, 0, 0.22 * r, 0.28 * r, 0, 0, TAU);
  g.fill();
  g.strokeStyle = color;
  g.stroke();
  g.fillStyle = PALETTE.emberHot;
  g.beginPath();
  g.arc(1.0 * r, -0.1 * r, 0.05 * r, 0, TAU);
  g.arc(1.0 * r, 0.1 * r, 0.05 * r, 0, TAU);
  g.fill();
}

/** 卵囊位置（单位 r，半径），绘制层与辉光共用 */
const CARRIER_EGGS: readonly (readonly [number, number, number])[] = [
  [-0.42, -0.3, 0.3],
  [-0.15, 0.33, 0.26],
  [0.3, -0.22, 0.24],
];

/** 孕巢虫：六条短足 + 呼吸式鼓胀，三颗卵囊错相发亮 */
function drawCarrier(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const flash = !reducedMotion && e.flash > 0;
  const step = e.age * 7;
  ctx.strokeStyle = flash ? WHITE : DARK_40.carrier;
  ctx.lineWidth = 0.22 * r;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    for (const side of [-1, 1]) {
      const lx = (-0.5 + i * 0.45) * r;
      const off = Math.sin(step + (i + (side > 0 ? 1 : 0)) * 1.6) * 0.12 * r;
      ctx.moveTo(lx, side * 0.6 * r);
      ctx.lineTo(lx + off, side * 0.98 * r);
    }
  }
  ctx.stroke();
  const breathe = 1 + Math.sin(e.age * 3) * 0.04;
  blitLayer(ctx, bodyLayer(e, 'carrier', 1.3 * r, paintCarrier), flash, breathe, 1 / breathe);
  if (flash) return;
  CARRIER_EGGS.forEach(([x, y], i) => glow(ctx, HOT_WHITE, x * r * breathe, y * r, r * 0.45, 0.35 + 0.25 * Math.sin(e.age * 4 + i * 2)));
}

/** 焰魄静态层：泪滴形火团 + 暖白内核 + 白色核心 */
function paintWisp(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, 0.15);
  g.strokeStyle = mix(color, HOT_WHITE, 0.6);
  g.lineWidth = 1.2;
  g.beginPath();
  g.moveTo(-1.25 * r, 0);
  g.quadraticCurveTo(-0.5 * r, -0.75 * r, 0.25 * r, -0.6 * r);
  g.arc(0.3 * r, 0, 0.6 * r, -Math.PI / 2, Math.PI / 2);
  g.quadraticCurveTo(-0.5 * r, 0.75 * r, -1.25 * r, 0);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = rgba(HOT_WHITE, 0.85);
  g.beginPath();
  g.arc(0.32 * r, 0, 0.3 * r, 0, TAU);
  g.fill();
  g.fillStyle = WHITE;
  g.beginPath();
  g.arc(0.36 * r, 0, 0.14 * r, 0, TAU);
  g.fill();
}

/** 焰魄：三条抖动的火舌尾 + 呼吸拉伸 + 高亮辉光（小焰屑同一造型缩小） */
function drawWisp(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const mini = e.isMini;
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.85);
  ctx.lineWidth = mini ? 1.2 : 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = -1; i <= 1; i++) {
    const w = Math.sin(e.age * 14 + i * 2.1) * 0.3 * r;
    ctx.moveTo(-0.9 * r, i * 0.18 * r);
    ctx.quadraticCurveTo(-1.6 * r, i * 0.3 * r + w, -2.1 * r, i * 0.5 * r - w);
  }
  ctx.stroke();
  const stretch = 1 + Math.sin(e.age * 9) * 0.06;
  blitLayer(ctx, bodyLayer(e, mini ? 'wisp.mini' : 'wisp', 1.5 * r, paintWisp), flash, stretch, 1 / stretch);
  if (flash) return;
  glow(ctx, color, 0.3 * r, 0, r * (1.1 + Math.sin(e.age * 8) * 0.15), 0.75);
}

/** 织网者静态层：带 V 纹的腹部 + 头胸部 + 四颗眼 */
function paintWeaver(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.ellipse(-0.45 * r, 0, 0.6 * r, 0.5 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(mix(color, HOT_WHITE, 0.5), 0.8);
  g.lineWidth = 1.1;
  g.beginPath();
  for (let i = 0; i < 3; i++) {
    const x = (-0.7 + i * 0.22) * r;
    g.moveTo(x, -0.3 * r);
    g.lineTo(x + 0.14 * r, 0);
    g.lineTo(x, 0.3 * r);
  }
  g.stroke();
  g.fillStyle = mix(color, TOKENS.ink, 0.1);
  g.beginPath();
  g.ellipse(0.38 * r, 0, 0.4 * r, 0.34 * r, 0, 0, TAU);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.stroke();
  g.fillStyle = PALETTE.emberHot;
  g.beginPath();
  g.arc(0.62 * r, -0.14 * r, 0.07 * r, 0, TAU);
  g.arc(0.62 * r, 0.14 * r, 0.07 * r, 0, TAU);
  g.fill();
  g.fillStyle = HOT_WHITE;
  g.beginPath();
  g.arc(0.5 * r, -0.2 * r, 0.04 * r, 0, TAU);
  g.arc(0.5 * r, 0.2 * r, 0.04 * r, 0, TAU);
  g.fill();
}

/** 织网者：八条节肢步足，即将布网时尾部纺器发亮 */
function drawWeaver(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const step = e.age * 12;
  ctx.strokeStyle = flash ? WHITE : DARK_40.weaver;
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    for (const side of [-1, 1]) {
      const swing = Math.sin(step + (i + (side > 0 ? 2 : 0)) * 1.3) * 0.14 * r;
      const bx = (0.15 + i * 0.12) * r;
      const kx = bx + (0.35 - i * 0.12) * r + swing;
      const ky = side * (0.85 - i * 0.1) * r;
      const fx = bx + (0.75 - i * 0.3) * r + swing * 1.5;
      const fy = side * (1.15 - i * 0.18) * r;
      ctx.moveTo(bx, side * 0.2 * r);
      ctx.lineTo(kx, ky);
      ctx.lineTo(fx, fy);
    }
  }
  ctx.stroke();
  const bob = Math.sin(step * 0.5) * 0.04;
  blitLayer(ctx, bodyLayer(e, 'weaver', 1.2 * r, paintWeaver), flash, 1, 1 + bob);
  if (flash) return;
  const aboutTo = e.def.trail !== undefined && e.trailTimer < 0.35;
  glow(ctx, color, -0.95 * r, 0, r * (aboutTo ? 0.75 : 0.35), aboutTo ? 0.8 : 0.3);
}

/** 哨戒晶静态层：四枚晶簇（前一长、侧两枚、后一短）+ 核心 */
function paintSentry(g: CanvasRenderingContext2D, color: string, r: number): void {
  // [角度, 长度, 半宽]（单位 r）
  const shards: readonly (readonly [number, number, number])[] = [
    [0, 1.25, 0.34],
    [2.3, 0.85, 0.28],
    [-2.3, 0.85, 0.28],
    [Math.PI, 0.6, 0.26],
  ];
  for (const [a, len, hw] of shards) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa;
    const py = ca;
    g.fillStyle = mix(color, TOKENS.ink, 0.2);
    g.strokeStyle = mix(color, HOT_WHITE, 0.5);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-0.1 * ca * r, -0.1 * sa * r);
    g.lineTo(px * hw * r, py * hw * r);
    g.lineTo(ca * len * r, sa * len * r);
    g.lineTo(-px * hw * r, -py * hw * r);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = rgba(HOT_WHITE, 0.35);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(px * hw * 0.4 * r, py * hw * 0.4 * r);
    g.lineTo(ca * len * 0.9 * r, sa * len * 0.9 * r);
    g.closePath();
    g.fill();
  }
  g.fillStyle = mix(color, TOKENS.ink, 0.35);
  g.beginPath();
  g.arc(0, 0, 0.42 * r, 0, TAU);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.stroke();
}

/** 哨戒晶：无肢体；核心随开火倒计时充能发亮，开火前前晶簇尖端出现亮点 */
function drawSentry(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const charge = e.def.ranged ? Math.max(0, Math.min(1, 1 - e.fireTimer / 0.6)) : 0;
  blitLayer(ctx, bodyLayer(e, 'sentry', 1.5 * r, paintSentry), flash);
  if (flash) return;
  glow(ctx, color, 0, 0, r * (0.7 + charge * 0.6), 0.45 + charge * 0.5);
  ctx.fillStyle = charge > 0.6 ? WHITE : mix(color, HOT_WHITE, 0.6);
  ctx.beginPath();
  ctx.arc(0, 0, r * (0.18 + charge * 0.08), 0, TAU);
  ctx.fill();
  if (charge > 0.6) glow(ctx, WHITE, 1.2 * r, 0, r * 0.4, (charge - 0.6) * 2);
}

/** 跃虫静态层：分节的长身 + 头部 + 一对眼 */
function paintLeaper(g: CanvasRenderingContext2D, color: string, r: number): void {
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.ellipse(-0.1 * r, 0, 0.95 * r, 0.42 * r, 0, 0, TAU);
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(mix(color, HOT_WHITE, 0.4), 0.8);
  g.lineWidth = 1;
  g.beginPath();
  for (const x of [-0.35, 0.05]) {
    g.moveTo(x * r, -0.4 * r);
    g.lineTo(x * r, 0.4 * r);
  }
  g.stroke();
  g.fillStyle = mix(color, TOKENS.ink, 0.1);
  g.beginPath();
  g.ellipse(0.78 * r, 0, 0.3 * r, 0.26 * r, 0, 0, TAU);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.stroke();
  g.fillStyle = PALETTE.emberHot;
  g.beginPath();
  g.arc(0.9 * r, -0.1 * r, 0.06 * r, 0, TAU);
  g.arc(0.9 * r, 0.1 * r, 0.06 * r, 0, TAU);
  g.fill();
}

/** 跃虫：折叠的粗后腿（蓄力压紧、跳跃蹬直）+ 两对细前足 + 触角 */
function drawLeaper(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const step = e.age * 16;
  const wind = e.dashPhase === 'windup';
  const dash = e.dashPhase === 'dash';
  ctx.strokeStyle = flash ? WHITE : DARK_40.leaper;
  ctx.lineWidth = 0.2 * r;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const kx = dash ? 0.3 : wind ? -0.55 : -0.3;
    const ky = side * (dash ? 0.95 : 0.85);
    const fx = dash ? -1.2 : wind ? -0.95 : -0.75 + Math.sin(step) * 0.05;
    const fy = side * (dash ? 0.9 : 1.1);
    ctx.moveTo(-0.15 * r, side * 0.25 * r);
    ctx.lineTo(kx * r, ky * r);
    ctx.lineTo(fx * r, fy * r);
  }
  ctx.stroke();
  ctx.lineWidth = 0.1 * r;
  ctx.beginPath();
  for (const [lx, side] of [[0.45, -1], [0.45, 1], [0.15, -1], [0.15, 1]] as const) {
    ctx.moveTo(lx * r, side * 0.2 * r);
    ctx.lineTo(lx * r + Math.sin(step + lx * 7) * 0.08 * r, side * (dash ? 0.6 : 0.75) * r);
  }
  ctx.stroke();
  ctx.strokeStyle = flash ? WHITE : rgba(color, 0.8);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(0.95 * r, side * 0.08 * r);
    ctx.quadraticCurveTo(1.35 * r, side * 0.25 * r + Math.sin(e.age * 10 + side) * 0.08 * r, 1.7 * r, side * 0.45 * r);
  }
  ctx.stroke();
  const sx = wind ? 0.88 : dash ? 1.15 : 1;
  const sy = wind ? 0.86 : dash ? 0.95 : 1;
  blitLayer(ctx, bodyLayer(e, 'leaper', 1.3 * r, paintLeaper), flash, sx, sy);
  if (!flash && wind) glow(ctx, HOT_WHITE, -0.5 * r, 0, r * 0.6, 0.6);
}

/** 再生蛹静态层：不规则蛹体 + 内膜环 + 核心 + 气孔 */
function paintRegen(g: CanvasRenderingContext2D, color: string, r: number): void {
  const pts = [0.95, 0.8, 1.0, 0.75, 0.9, 0.85, 1.0, 0.8];
  g.fillStyle = mix(color, TOKENS.ink, SHADE_T);
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * TAU;
    const rr = (pts[i % 8] as number) * r;
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fill();
  g.stroke();
  g.strokeStyle = rgba(mix(color, HOT_WHITE, 0.5), 0.6);
  g.lineWidth = 1;
  g.beginPath();
  g.arc(0, 0, 0.55 * r, 0, TAU);
  g.stroke();
  g.fillStyle = mix(color, HOT_WHITE, 0.55);
  g.beginPath();
  g.arc(-0.1 * r, 0.05 * r, 0.28 * r, 0, TAU);
  g.fill();
  g.fillStyle = mix(color, TOKENS.ink, 0.5);
  g.beginPath();
  for (const [x, y] of [[0.5, -0.35], [0.55, 0.3], [-0.5, -0.5], [-0.45, 0.55]] as const) {
    g.arc(x * r, y * r, 0.07 * r, 0, TAU);
  }
  g.fill();
}

/** 再生蛹：蠕动伸缩，核心心跳辉光（残血时更快、回血时更亮） */
function drawRegen(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const wob = Math.sin(e.age * 3);
  blitLayer(ctx, bodyLayer(e, 'regen', 1.2 * r, paintRegen), flash, 1 + wob * 0.05, 1 - wob * 0.05);
  if (flash) return;
  const hurt = e.hp < e.maxHp * 0.6;
  const beat = 0.5 + 0.5 * Math.sin(e.age * (hurt ? 9 : 4));
  const healing = e.def.regen !== undefined && e.regenHold <= 0 && e.hp < e.maxHp;
  glow(ctx, healing ? HOT_WHITE : color, -0.1 * r, 0.05 * r, r * (0.6 + beat * 0.3), 0.35 + beat * 0.35 + (healing ? 0.2 : 0));
}

export function drawEgg(ctx: CanvasRenderingContext2D, x: number, y: number, progress: number): void {
  const p = Math.min(1, Math.max(0, progress));
  const shake = reducedMotion ? 0 : Math.sin(p * 60) * p * 1.6;
  const s = 7 + p * 2.5;
  ctx.save();
  ctx.translate(x + shake, y);
  glow(ctx, EGG_COLOR, 0, 0, s * 2.6, 0.35 + p * 0.5);
  // v1.6.3：虫卵换成生成贴图（带半透明幼虫的琥珀卵囊）；临将孵化时叠一道裂纹亮线
  const eggImg = loadImage(EGG_SPRITE_SRC);
  if (eggImg) {
    const d = s * 2.7;
    ctx.drawImage(eggImg, -d / 2, -d / 2, d, d);
    if (p > 0.5) {
      ctx.strokeStyle = rgba(HOT_WHITE, (p - 0.5) * 2);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, -s * 0.2);
      ctx.lineTo(-s * 0.15, -s * 0.45);
      ctx.lineTo(s * 0.1, -s * 0.15);
      ctx.lineTo(s * 0.45, -s * 0.5);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  ctx.fillStyle = EGG_FILL;
  ctx.strokeStyle = EGG_STROKE;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.78, s, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = rgba(TOKENS.ink, 0.3 + p * 0.35);
  ctx.beginPath();
  ctx.ellipse(0, s * 0.12, s * 0.42 * (0.6 + p * 0.4), s * 0.52 * (0.6 + p * 0.4), 0, 0, TAU);
  ctx.fill();
  if (p > 0.5) {
    ctx.strokeStyle = rgba(HOT_WHITE, (p - 0.5) * 2);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, -s * 0.2);
    ctx.lineTo(-s * 0.15, -s * 0.45);
    ctx.lineTo(s * 0.1, -s * 0.15);
    ctx.lineTo(s * 0.45, -s * 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

// ───────────────────────── 按关异步预载 ─────────────────────────

/** 不会带精英词缀的种类（按 def.isBoss 覆盖全部 Boss，加上固定精英，避免未来扩展时漏判） */
export function isNoAffixKind(kind: EnemyKind): boolean {
  const def = ENEMY_DEFS[kind];
  return def.isBoss === true || kind === 'elite';
}

/**
 * 按当前关敌人池 + 本关 Boss 异步预载图片（经 img.decode() 解码完成后再上屏）。
 * 已移除原先同步烘焙 272 张离屏画布（34.8 MB）的 prewarmCreatureLayers()；
 * 无贴图的矢量怪改为首次登场时惰性 buildLayer，开局同步离屏画布降至 0。
 */
export function preloadLevelSprites(enemyKinds: readonly EnemyKind[], bossKinds: readonly string[]): void {
  for (const kind of enemyKinds) preloadEnemySprite(kind);
  for (const kind of bossKinds) preloadBossSprite(kind);
  if (enemyKinds.includes('broodmother')) loadImage(EGG_SPRITE_SRC);
}

// ───────────────────────── v0.9 新 Boss 造型 ─────────────────────────
// 思路：身体复用烬王/孕巢虫的烘焙层（省去为每种 Boss 再烘焙一张），外面加各自独特的饰物做辨识度。

/** 雷冠：身体 + 环绕电弧（3 条随机折线，随时间抖动）+ 顶部王冠尖刺 */
function drawThornCrown(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const breath = 1 + Math.sin(e.age * 2.4) * 0.03;
  // 电弧环
  if (!flash) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) {
      const base = e.age * 2.5 + (k / 3) * TAU;
      ctx.beginPath();
      for (let i = 0; i <= 8; i++) {
        const a = base + (i / 8) * 0.9;
        const d = (1.35 + (i % 2) * 0.12) * r * breath;
        const px = Math.cos(a) * d;
        const py = Math.sin(a) * d;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  // 王冠尖刺（朝上，独立于朝向）
  ctx.save();
  ctx.fillStyle = flash ? WHITE : DARK_SHADE[e.def.kind];
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = -2; i <= 2; i++) {
    const bx = i * 0.26 * r;
    const h = (0.5 - Math.abs(i) * 0.08) * r;
    ctx.moveTo(bx - 0.1 * r, -0.7 * r * breath);
    ctx.lineTo(bx, -0.7 * r * breath - h);
    ctx.lineTo(bx + 0.1 * r, -0.7 * r * breath);
  }
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // 身体
  blitLayer(ctx, bodyLayer(e, 'boss', 0.82 * r, paintBoss), flash, breath, breath);
  if (!flash) {
    glow(ctx, color, 0.4 * r, 0, r * 0.5, 0.8);
  }
  ctx.fillStyle = flash ? WHITE : HOT_WHITE;
  ctx.beginPath();
  ctx.ellipse(0.42 * r, -0.16 * r, 0.07 * r, 0.05 * r, 0, 0, TAU);
  ctx.ellipse(0.42 * r, 0.16 * r, 0.07 * r, 0.05 * r, 0, 0, TAU);
  ctx.fill();
}

/** 冰骸：六边形冰晶身体 + 6 根冰棘 + 脚下冰圈 */
function drawIceGiant(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const breath = 1 + Math.sin(e.age * 1.4) * 0.025;
  // 脚下冰圈
  ctx.save();
  ctx.globalAlpha *= 0.25;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.4, r * 0.8, 0, 0, TAU);
  ctx.stroke();
  ctx.restore();
  // 冰棘：六角向外
  ctx.save();
  ctx.fillStyle = flash ? WHITE : DARK_SHADE[e.def.kind];
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + e.age * 0.15;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ctx.moveTo(ca * 0.8 * r - sa * 0.14 * r, sa * 0.8 * r + ca * 0.14 * r);
    ctx.lineTo(ca * 1.45 * r * breath, sa * 1.45 * r * breath);
    ctx.lineTo(ca * 0.8 * r + sa * 0.14 * r, sa * 0.8 * r - ca * 0.14 * r);
  }
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // 六边形身体（自绘，不用烘焙）
  ctx.save();
  ctx.fillStyle = flash ? WHITE : DARK_SHADE[e.def.kind];
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.PI / 6;
    const px = Math.cos(a) * r * 0.82 * breath;
    const py = Math.sin(a) * r * 0.82 * breath;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 内层冰芯
  ctx.fillStyle = flash ? WHITE : mix(color, HOT_WHITE, 0.6);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.PI / 6 + e.age * 0.3;
    const px = Math.cos(a) * r * 0.42;
    const py = Math.sin(a) * r * 0.42;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (!flash) glow(ctx, color, 0, 0, r * 0.9, 0.5);
}

/** 血侯：身体 + 血雾光环 + 两枚血滴触须 */
function drawBloodLord(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const breath = 1 + Math.sin(e.age * 3) * 0.04;
  // 血雾（脉动）
  if (!flash) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.35 + 0.25 * Math.sin(e.age * 3);
    ctx.globalAlpha *= pulse;
    glow(ctx, color, 0, 0, r * 1.6, 1);
    ctx.restore();
  }
  // 血滴触须：绕身体逆时针
  ctx.save();
  ctx.fillStyle = flash ? WHITE : mix(color, TOKENS.ink, 0.25);
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 1.5;
  const spin = -e.age * 1.3;
  for (let i = 0; i < 3; i++) {
    const a = spin + (i / 3) * TAU;
    const cx = Math.cos(a) * r * 1.25 * breath;
    const cy = Math.sin(a) * r * 1.25 * breath;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 0.18 * r, cy + Math.sin(a) * 0.18 * r);
    ctx.quadraticCurveTo(cx - Math.sin(a) * 0.12 * r, cy + Math.cos(a) * 0.12 * r, cx - Math.cos(a) * 0.1 * r, cy - Math.sin(a) * 0.1 * r);
    ctx.quadraticCurveTo(cx + Math.sin(a) * 0.12 * r, cy - Math.cos(a) * 0.12 * r, cx + Math.cos(a) * 0.18 * r, cy + Math.sin(a) * 0.18 * r);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
  blitLayer(ctx, bodyLayer(e, 'boss', 0.85 * r, paintBoss), flash, breath, breath);
  if (!flash) {
    glow(ctx, color, 0.4 * r, -0.18 * r, r * 0.4, 1);
    glow(ctx, color, 0.4 * r, 0.18 * r, r * 0.4, 1);
  }
  ctx.fillStyle = flash ? WHITE : HOT_WHITE;
  ctx.beginPath();
  ctx.ellipse(0.4 * r, -0.18 * r, 0.07 * r, 0.06 * r, 0, 0, TAU);
  ctx.ellipse(0.4 * r, 0.18 * r, 0.07 * r, 0.06 * r, 0, 0, TAU);
  ctx.fill();
}

/** 骸甲：身体 + 6 块旋转盾板（受击时盾板亮） */
function drawBoneFort(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const breath = 1 + Math.sin(e.age * 1.8) * 0.02;
  // 盾板
  ctx.save();
  ctx.fillStyle = flash ? WHITE : DARK_SHADE[e.def.kind];
  ctx.strokeStyle = flash ? WHITE : color;
  ctx.lineWidth = 2;
  const spin = e.age * 0.5;
  for (let i = 0; i < 6; i++) {
    const a = spin + (i / 6) * TAU;
    ctx.save();
    ctx.rotate(a);
    ctx.translate(r * 1.05 * breath, 0);
    ctx.beginPath();
    ctx.moveTo(-0.12 * r, -0.3 * r);
    ctx.lineTo(0.14 * r, -0.22 * r);
    ctx.lineTo(0.14 * r, 0.22 * r);
    ctx.lineTo(-0.12 * r, 0.3 * r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  blitLayer(ctx, bodyLayer(e, 'boss', 0.95 * r, paintBoss), flash, breath, breath);
  if (!flash) glow(ctx, color, 0.4 * r, 0, r * 0.45, 0.7);
  ctx.fillStyle = flash ? WHITE : PALETTE.gold;
  ctx.beginPath();
  ctx.ellipse(0.45 * r, -0.17 * r, 0.08 * r, 0.06 * r, 0, 0, TAU);
  ctx.ellipse(0.45 * r, 0.17 * r, 0.08 * r, 0.06 * r, 0, 0, TAU);
  ctx.fill();
}

/** 焰蛹：孕巢虫身体 + 背上火焰卵囊（脉动发亮） */
function drawEmberBrood(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const breath = 1 + Math.sin(e.age * 2) * 0.04; // 卵囊脉动用 breath
  void breath;
  // 卵囊火光
  if (!flash) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const a = e.age * 0.8 + (i / 4) * TAU;
      const px = Math.cos(a) * r * 0.55;
      const py = Math.sin(a) * r * 0.4 - r * 0.1;
      const pulse = 0.5 + 0.4 * Math.sin(e.age * 6 + i * 1.7);
      glow(ctx, i % 2 ? PALETTE.emberHot : color, px, py, r * 0.28, pulse);
    }
    ctx.restore();
  }
  drawBroodmother(ctx, e);
}

/** 烬神：三层日冕 + 王体 + 环绕余烬 */
function drawEmberGod(ctx: CanvasRenderingContext2D, e: Enemy): void {
  const r = e.def.radius;
  const color = e.def.color;
  const flash = !reducedMotion && e.flash > 0;
  const breath = 1 + Math.sin(e.age * 1.6) * 0.03;
  // 三层日冕
  if (!flash) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let layer = 0; layer < 3; layer++) {
      const spin = e.age * (0.6 + layer * 0.4) * (layer % 2 ? -1 : 1);
      const n = 12 + layer * 4;
      ctx.strokeStyle = layer === 0 ? color : layer === 1 ? PALETTE.emberHot : PALETTE.hp;
      ctx.globalAlpha = 0.7 - layer * 0.2;
      ctx.lineWidth = 2 - layer * 0.5;
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const a = spin + (i / n) * TAU;
        const d = (1.25 + layer * 0.22 + (i % 2) * 0.1) * r * breath;
        const px = Math.cos(a) * d;
        const py = Math.sin(a) * d;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }
  blitLayer(ctx, bodyLayer(e, 'boss', 1.1 * r, paintBoss), flash, breath, breath);
  if (!flash) {
    glow(ctx, color, 0.42 * r, 0, r * 0.9, 1);
  }
  ctx.fillStyle = flash ? WHITE : HOT_WHITE;
  ctx.beginPath();
  ctx.ellipse(0.44 * r, -0.2 * r, 0.1 * r, 0.07 * r, 0, 0, TAU);
  ctx.ellipse(0.44 * r, 0.2 * r, 0.1 * r, 0.07 * r, 0, 0, TAU);
  ctx.fill();
}
