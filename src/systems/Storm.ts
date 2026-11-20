import { CONFIG } from '../game/config';
import { easeOutCubic, type Vec2 } from '../game/math';
import type { World } from '../game/World';

/**
 * 风暴收缩圈（烬环）：以出生点 (0,0) 为圆心的安全区。
 * 半径是游戏时间的纯函数（第 n 个节拍时缓动到 R0 × ratio^n，不低于下限），无需存档/同步状态。
 * 圈外只烧玩家，敌人不受影响——它们只负责把玩家逼回圈内。
 */

const S = CONFIG.storm;
/** 半径下限（px） */
const MIN_RADIUS = S.initialRadius * S.minRatio;

/** 第 n 次收缩后的目标半径（px） */
function radiusAfter(n: number): number {
  return Math.max(MIN_RADIUS, S.initialRadius * Math.pow(S.shrinkRatio, n));
}

export class Storm {
  /** 当前安全半径（px） */
  radius: number = S.initialRadius;
  /** 玩家当前是否在圈外 */
  playerOutside = false;
  /** 圈外警示强度（0~1，进出圈时淡入淡出，供屏幕红闪/HUD 提示） */
  warn = 0;
  /** 距下一次收缩的秒数；已触底时为 null */
  nextShrinkIn: number | null;
  /** 当前是否处于收缩过渡中 */
  shrinking = false;
  /** 圈外烬烧跳伤计时 */
  private tick: number = S.outsideTick;

  /**
   * shrinkInterval：收缩节拍（秒），默认取 CONFIG；异变「烬环失控」传入更短的节拍。
   * 节拍缩短只让收缩更早触底（半径下限不变），Boss 战安全半径仍 ≥ 下限 840px。
   */
  constructor(private readonly shrinkInterval: number = S.shrinkInterval) {
    this.nextShrinkIn = shrinkInterval;
  }

  /** 当前半径占初始半径的比例 */
  get ratio(): number {
    return this.radius / S.initialRadius;
  }

  update(dt: number, world: World): void {
    const t = world.time;
    const interval = this.shrinkInterval;
    const n = Math.floor(t / interval);
    const from = radiusAfter(n - 1);
    const to = radiusAfter(n);
    const k = n <= 0 ? 1 : Math.min(1, (t - n * interval) / S.shrinkDuration);
    this.radius = n <= 0 ? S.initialRadius : from + (to - from) * easeOutCubic(k);
    this.shrinking = n > 0 && k < 1 && from > to;
    this.nextShrinkIn = radiusAfter(n + 1) < to ? (n + 1) * interval - t : null;

    // 每帧只对玩家做一次平方距离判断
    const p = world.player;
    this.playerOutside = !p.dead && p.x * p.x + p.y * p.y > this.radius * this.radius;
    this.warn = Math.max(0, Math.min(1, this.warn + (this.playerOutside ? dt * 4 : -dt * 2.5)));

    if (!this.playerOutside) {
      this.tick = S.outsideTick;
      return;
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick += S.outsideTick;
      world.burnPlayer(p.maxHp * S.outsideDpsRatio * S.outsideTick);
    }
  }

  /**
   * 把落点钳制进安全圈：若在圈内（含内缩量）原样保留，
   * 否则沿圆心方向拉回到「边界 - inset」处（即候选点与圆心连线和圈的交点附近）。原地修改 pt。
   */
  clampInside(pt: Vec2, inset: number = S.spawnInset): Vec2 {
    const r = Math.max(0, this.radius - inset);
    const d2 = pt.x * pt.x + pt.y * pt.y;
    if (d2 <= r * r) return pt;
    const k = r / Math.sqrt(d2);
    pt.x *= k;
    pt.y *= k;
    return pt;
  }
}

