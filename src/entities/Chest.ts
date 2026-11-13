import { CONFIG } from '../game/config';

/** 回血宝箱：由精英/Boss 掉落，拾取后回血并吸取全场宝石 */
export class Chest {
  readonly radius = CONFIG.chest.radius;
  dead = false;
  age = 0;

  constructor(
    public x: number,
    public y: number,
  ) {}

  update(dt: number): void {
    this.age += dt;
  }
}
