import { CONFIG } from '../game/config';
import { distSq } from '../game/math';
import type { World } from '../game/World';

/**
 * 撤离信标（v0.6 胜利结局）：烬之母死后在尸体处部署，玩家在圈内累积坚守进度，
 * 离圈暂停但不清零，进度满 holdTime 秒即撤离成功。只负责计时与判定，表现由 Renderer / HUD 读取。
 */

/** 信标主色（撤离绿） */
export const EVAC_COLOR = '#7dffa0';

const E = CONFIG.evac;

export class EvacBeacon {
  readonly radius: number = E.radius;
  /** 已坚守秒数（0 ~ holdTime） */
  progress = 0;
  /** 玩家当前是否在信标圈内 */
  inside = false;
  /** 部署后经过的时间（表现用：展开动画 / 光柱脉动） */
  age = 0;

  constructor(
    readonly x: number,
    readonly y: number,
    /** 坚守时长（秒）：默认 60，关卡模式 10 */
    readonly holdTime: number = E.holdTime,
  ) {}

  /** 坚守进度比例（0~1） */
  get ratio(): number {
    return Math.min(1, this.progress / this.holdTime);
  }

  get complete(): boolean {
    return this.progress >= this.holdTime;
  }

  update(dt: number, world: World): void {
    this.age += dt;
    const p = world.player;
    const r = this.radius;
    this.inside = !p.dead && distSq(p.x, p.y, this.x, this.y) <= r * r;
    if (this.inside) this.progress = Math.min(this.holdTime, this.progress + dt);
  }
}
