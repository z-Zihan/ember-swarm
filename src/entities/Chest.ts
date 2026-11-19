import { CONFIG } from '../game/config';

/** 回血宝箱：由精英/Boss 掉落，拾取后回血并吸取全场宝石；大宝箱回复更多 */
export class Chest {
  readonly radius: number;
  readonly healRatio: number;
  dead = false;
  age = 0;

  constructor(
    public x: number,
    public y: number,
    readonly big = false,
  ) {
    this.radius = big ? CONFIG.chest.bigRadius : CONFIG.chest.radius;
    this.healRatio = big ? CONFIG.chest.bigHealRatio : CONFIG.chest.healRatio;
  }

  update(dt: number): void {
    this.age += dt;
  }
}
