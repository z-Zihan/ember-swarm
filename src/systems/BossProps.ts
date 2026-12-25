/**
 * Boss 场景物（v1.0 第 3 批）：Codex 设计的 8 个新 Boss 各有一个专属机制，
 * 需要独立的场景实体（墙 / 脚印 / 遮光板 / 烬环门 / 线扣 / 税印 / 解印 / 剪颚）。
 * 全部由 BossSystem 生成、World 推进、Renderer 绘制；Boss 死亡时 disposeEncounter 清理。
 */
import { healAmount } from './Rewards';
import type { Enemy } from '../entities/Enemy';
import type { World } from '../game/World';
import { distSq, removeWhere, type Vec2 } from '../game/math';
import { PALETTE } from '../render/color';

// v1.8.0：幕终关的机关由各自的施法者持有，归属不随血条切换
export interface BossProp {
  readonly owner: Enemy;
}

// v1.8.0：机关归属以施法者为准。保留原有穿身免疫，区域伤害不再记成虫群贴身
function hurtByProp(w: World, prop: BossProp, amount: number, move: string): boolean {
  if (w.rewards.phaseLeft > 0) return false;
  return w.hurtPlayer(amount, 'zone', `${prop.owner.def.name} · ${move}`);
}

// ───────────────────────── 折墙（B09 折脊兽） ─────────────────────────
/** 地上虚线折起的墙：预警 1.1s → 升起伤人 → 成墙后只挡通行 */
export interface FoldWall extends BossProp {
  x1: number; y1: number; x2: number; y2: number;
  /** 状态：0 预警 / 1 升起中（伤人）/ 2 成墙 */
  state: 0 | 1 | 2;
  t: number;
  thickness: number;
  life: number;
}

export function updateFoldWalls(w: World, dt: number): void {
  const p = w.player;
  for (const wall of w.foldWalls) {
    wall.t += dt;
    if (wall.state === 0 && wall.t >= 1.1) {
      wall.state = 1;
      wall.t = 0;
      // 升起伤害：踩在墙线上的人
      if (distToSegment(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2) < wall.thickness + p.radius) hurtByProp(w, wall, 14, '折墙');
    } else if (wall.state === 1 && wall.t >= 0.3) {
      wall.state = 2;
    }
    wall.life -= dt;
    // 成墙后挡通行：把玩家推到墙的一侧
    if (wall.state === 2 && wall.life > 0) {
      const d = distToSegment(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2);
      if (d < wall.thickness + p.radius) {
        // 推到最近端点方向的外侧
        const side = pointSide(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2);
        const nx = -(wall.y2 - wall.y1);
        const ny = wall.x2 - wall.x1;
        const len = Math.hypot(nx, ny) || 1;
        const push = (wall.thickness + p.radius - d) * side;
        // v1.8.0：每面折墙推移后都要记录落点，同一步可能再次被推回
        p.moveBy((nx / len) * push, (ny / len) * push);
      }
    }
  }
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointSide(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  return (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1) >= 0 ? 1 : -1;
}

// ───────────────────────── 脚印（B10 拾迹螟） ─────────────────────────
/** 玩家走过的位置烙热：每枚独立延迟 1.2s 后变热，半径 16u，伤害 10 */
export interface TracePrint extends BossProp {
  x: number; y: number;
  t: number;
  hot: boolean;
  hitCooldown: number;
}

export function updateTracePrints(w: World, dt: number): void {
  const p = w.player;
  // v1.8.0：关主时钟决定取样时机，落地后的预热和伤害仍按地面危险区计时
  for (let i = w.traceQueue.length - 1; i >= 0; i--) {
    const q = w.traceQueue[i];
    if (q && q.left <= 1e-9) { w.tracePrints.push({ owner: q.owner, x: p.x, y: p.y, t: 0, hot: false, hitCooldown: 0 }); w.traceQueue.splice(i, 1); }
  }
  for (const pr of w.tracePrints) {
    pr.t += dt;
    pr.hitCooldown = Math.max(0, pr.hitCooldown - dt);
    if (!pr.hot && pr.t >= 1.2) pr.hot = true;
    if (pr.hot && pr.hitCooldown <= 0 && distSq(p.x, p.y, pr.x, pr.y) < (16 + p.radius) ** 2) {
      if (hurtByProp(w, pr, 10, '烫脚印')) pr.hitCooldown = 1;
    }
  }
}

// ───────────────────────── 遮光板 + 定向曝光（B11 百叶圣甲） ─────────────────────────
export interface CoverBoard extends BossProp {
  x: number; y: number;
  w: number; h: number;
  /** 耐久；≤0 破碎 */
  hp: number;
  /** 救命板（不可破坏） */
  unbreakable: boolean;
  broken: boolean;
}

export function updateExposure(w: World, dt: number): void {
  const ex = w.exposure;
  if (!ex) return;
  ex.t += dt;
  // 曝光有时长（1.5s 预警 + move.duration），到期自动结束（修 CC P1-4：原来永不结束）
  ex.left -= dt;
  if (ex.left <= 0) {
    w.exposure = null;
    return;
  }
  // 曝光中：每 0.75s 对不在任何板影内的玩家造成 8 伤
  if (ex.t >= 1.5) {
    ex.tick += dt;
    if (ex.tick >= 0.75) {
      ex.tick = 0;
      const p = w.player;
      const inShadow = w.coverBoards.some((b) => b.owner === ex.owner && !b.broken && inBoardShadow(p.x, p.y, b, ex.angle));
      if (!inShadow) hurtByProp(w, ex, 8, '曝光');
    }
  }
}

/** 板影：沿光照方向（angle）从板延伸出的矩形区域 */
function inBoardShadow(px: number, py: number, b: CoverBoard, angle: number): boolean {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // 玩家相对板中心
  const rx = px - b.x;
  const ry = py - b.y;
  // 沿光方向的投影（板后方为正）
  const along = rx * dx + ry * dy;
  const perp = Math.abs(-rx * dy + ry * dx);
  // 站上板本身也算在影里（板厚 b.h），与玩家直觉一致
  return along > -b.h / 2 && along < 200 && perp < b.w / 2;
}

// ───────────────────────── 烬环门（B12 环钥女爵） ─────────────────────────
export interface StormGate extends BossProp {
  readonly innerRadius: number;
  readonly outerRadius: number;
  /** 门中心角（弧度） */
  angle: number;
  /** 门宽（弧度） */
  width: number;
  /** 目标侧：0 内 / 1 外 */
  side: 0 | 1;
  /** 开门倒计时 */
  t: number;
}

// v1.8.0：关门与守圈人共用同一条内外圈分界，场地外两侧都不算
export function stormGateSide(g: StormGate, p: Vec2): 0 | 1 | null {
  const d2 = distSq(p.x, p.y, g.owner.x, g.owner.y);
  if (d2 > g.outerRadius ** 2) return null;
  return d2 < g.innerRadius ** 2 ? 0 : 1;
}

export function updateStormGates(w: World, dt: number): void {
  const g = w.stormGate;
  if (!g) return;
  g.t -= dt;
  if (w.banner?.stage === 'gate') w.banner.time = w.banner.duration - g.t;
  // v1.8.0：只认女爵身边的内圈和外圈，跑出整块场地也算走错
  if (g.t <= 1e-9) {
    const p = w.player;
    const ok = stormGateSide(g, p) === g.side;
    if (!ok) hurtByProp(w, g, 16, '环门错侧');
    // A6 环行证：每局第一次走对回复生命
    else if (w.base('A6') > 0 && !w.gateHealUsed) {
      w.gateHealUsed = true;
      // v1.8.0：环行证仍消耗首次机会，只报实际回复。
      const healed = w.player.heal(3 * w.base('A6'));
      if (healed > 0) w.texts.add(p.x, p.y - 44, `环行证 ${healAmount(healed)}`, '#8fd0a8', 13);
    }
    // v1.8.0：先解除指令保护，让落脚结果接管播报
    w.stormGate = null;
    // v1.8.0：关门结果交给界面保留，普通横幅仍走原来的优先级。
    const result = ok ? '落脚正确' : '错侧 · 受罚';
    w.announce('环钥女爵', result, ok ? PALETTE.gold : PALETTE.hp, 2, undefined, undefined, undefined, result);
  }
}

// ───────────────────────── 线扣（B13 经纬寡妇） ─────────────────────────
export interface WeftLine extends BossProp {
  x1: number; y1: number; x2: number; y2: number;
  readonly window: number;
  /** 留存秒 */
  life: number;
  /** 已挂扣的玩家（只挂一个） */
  hooked: boolean;
  /** 解扣端点（亮起的较近端） */
  freeEnd: 0 | 1;
}

// v1.8.0：解扣、超时、线断和关主退场统一撤销该线的操作提示
function releaseWeft(w: World, line: WeftLine): void {
  w.weftHook.line = null;
  w.bosses.onWeftRelease(line, w);
}

export function updateWeftLines(w: World, dt: number): void {
  const p = w.player;
  const hook = w.weftHook;
  for (const l of w.weftLines) {
    l.life -= dt;
    if (!hook.line && !l.hooked && distToSegment(p.x, p.y, l.x1, l.y1, l.x2, l.y2) < 6) {
      l.hooked = true;
      hook.line = l;
      hook.left = l.window;
      // 较近端点亮
      const d0 = Math.hypot(p.x - l.x1, p.y - l.y1);
      const d1 = Math.hypot(p.x - l.x2, p.y - l.y2);
      l.freeEnd = d0 < d1 ? 0 : 1;
    }
  }
  if (hook.line) {
    hook.left -= dt;
    const l = hook.line;
    const ex = l.freeEnd === 0 ? l.x1 : l.x2;
    const ey = l.freeEnd === 0 ? l.y1 : l.y2;
    if (Math.hypot(p.x - ex, p.y - ey) < 14) {
      releaseWeft(w, l);
      w.texts.add(p.x, p.y - 30, '解扣', PALETTE.gold, 14);
    } else if (hook.left <= 0) {
      hurtByProp(w, l, 15, '线扣');
      releaseWeft(w, l);
    } else if (l.life <= 0) {
      releaseWeft(w, l);
      w.texts.add(p.x, p.y - 30, '线已断', '#b04050', 12);
    } else w.bosses.onWeftHook(l, w);
  }
}

// ───────────────────────── 税印 + 脚程（B14 秤腹仲裁者） ─────────────────────────
export interface MintSeal extends BossProp {
  x: number; y: number;
  used: boolean;
}

export function updateDuty(w: World, dt: number): void {
  const d = w.duty;
  if (!d) return;
  d.left -= dt;
  // 只累计主动移动
  const p = w.player;
  const moved = Math.hypot(p.x - d.lastX, p.y - d.lastY);
  d.lastX = p.x;
  d.lastY = p.y;
  if (moved < 30) d.walked += moved;
  // 踏印清零
  for (const s of w.mintSeals) {
    if (s.owner === d.owner && !s.used && distSq(p.x, p.y, s.x, s.y) < 20 ** 2) {
      s.used = true;
      d.walked = 0;
    }
  }
  if (d.left <= 0) {
    const over = Math.max(0, d.walked - d.allow);
    if (over > 0) hurtByProp(w, d, 14, '步税');
    w.duty = null;
    removeWhere(w.mintSeals, (seal) => seal.owner === d.owner);
  }
}

// ───────────────────────── 解印（B15 封瓷祭主） ─────────────────────────
export interface SealSpot extends BossProp {
  x: number; y: number;
  /** 印符索引 0/1/2 */
  glyph: number;
  /** 玩家是否正在印上（需离开再进入） */
  on: boolean;
}

export function updateSeals(w: World, dt: number): void {
  const s = w.sealPuzzle;
  if (!s) return;
  s.left -= dt;
  const p = w.player;
  for (const spot of w.sealSpots) {
    if (spot.owner !== s.owner) continue;
    const on = distSq(p.x, p.y, spot.x, spot.y) < 22 ** 2;
    if (on && !spot.on) {
      // 进入：判定是否正确
      const want = s.order[s.progress];
      if (spot.glyph === want) {
        s.progress++;
        w.texts.add(spot.x, spot.y - 20, '✓', PALETTE.gold, 16);
        if (s.progress >= s.order.length) {
          // 完成：撤壳 + 僵直
          s.owner.stun = 1.5;
          w.texts.add(p.x, p.y - 40, '解印 · 僵直', PALETTE.gold, 18);
          w.sealPuzzle = null;
          removeWhere(w.sealSpots, (spot) => spot.owner === s.owner);
          return;
        }
      } else {
        hurtByProp(w, s, 8, '踩错印');
        s.progress = Math.max(0, s.progress - 1);
        w.texts.add(spot.x, spot.y - 20, '✗', PALETTE.hp, 16);
      }
    }
    spot.on = on;
  }
  if (s.left <= 0) {
    hurtByProp(w, s, 12, '解印超时');
    w.sealPuzzle = null;
    removeWhere(w.sealSpots, (spot) => spot.owner === s.owner);
  }
}

// ───────────────────────── 剪颚（B16 铰冠帝蠊） ─────────────────────────
export interface Jaw extends BossProp {
  /** 轴心 */
  cx: number; cy: number;
  /** 轴向角 */
  axis: number;
  /** 当前夹角（两颚张开角的一半，从初始 70° 合到 0） */
  spread: number;
  /** 初始夹角 */
  spread0: number;
  /** 颚长 */
  len: number;
  /** 状态：0 预警 / 1 闭合中 */
  state: 0 | 1;
  t: number;
  hit: boolean;
}

export function updateJaws(w: World, dt: number): void {
  const p = w.player;
  for (const j of w.jaws) {
    j.t += dt;
    if (j.state === 0 && j.t >= 1.1) {
      j.state = 1;
      j.t = 0;
    } else if (j.state === 1) {
      j.spread = j.spread0 * (1 - Math.min(1, j.t / 0.5));
      // 命中：两条旋转胶囊；轴心 18u 内安全
      const d = Math.hypot(p.x - j.cx, p.y - j.cy);
      if (!j.hit && d > 18 && d < j.len) {
        const a = Math.atan2(p.y - j.cy, p.x - j.cx);
        let rel = a - j.axis;
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        if (Math.abs(Math.abs(rel) - j.spread) < 0.12) {
          j.hit = true;
          hurtByProp(w, j, 18, '剪颚');
        }
      }
    }
  }
}

// ───────────────────────── 统一推进 + 清理 ─────────────────────────
export function updateBossProps(w: World, dt: number): void {
  if (w.foldWalls.length) updateFoldWalls(w, dt);
  if (w.tracePrints.length || w.traceQueue.length) updateTracePrints(w, dt);
  if (w.exposure) updateExposure(w, dt);
  if (w.weftLines.length || w.weftHook.line) updateWeftLines(w, dt);
  if (w.duty) updateDuty(w, dt);
  if (w.sealPuzzle) updateSeals(w, dt);
  if (w.jaws.length) updateJaws(w, dt);
  // 清理过期（原地压缩，不每帧分配新数组）
  if (w.foldWalls.length) removeWhere(w.foldWalls, (x) => x.life <= 0);
  if (w.tracePrints.length) removeWhere(w.tracePrints, (x) => x.t >= 4);
  if (w.weftLines.length) removeWhere(w.weftLines, (x) => x.life <= 0);
  if (w.jaws.length) removeWhere(w.jaws, (x) => x.state !== 0 && x.t >= 1.5);
}

// v1.8.0：只撤下这位关主的场景物，包括尚未落地的脚印与未孵化的卵
export function disposeEncounter(w: World, owner: Enemy): void {
  const owned = (prop: BossProp): boolean => prop.owner === owner;
  removeWhere(w.foldWalls, owned);
  removeWhere(w.tracePrints, owned);
  removeWhere(w.traceQueue, owned);
  removeWhere(w.coverBoards, owned);
  removeWhere(w.weftLines, owned);
  removeWhere(w.mintSeals, owned);
  removeWhere(w.sealSpots, owned);
  removeWhere(w.jaws, owned);
  removeWhere(w.eggs, owned);
  if (w.exposure?.owner === owner) w.exposure = null;
  if (w.stormGate?.owner === owner) w.stormGate = null;
  if (w.weftHook.line?.owner === owner) releaseWeft(w, w.weftHook.line);
  if (w.duty?.owner === owner) w.duty = null;
  if (w.sealPuzzle?.owner === owner) w.sealPuzzle = null;
}
