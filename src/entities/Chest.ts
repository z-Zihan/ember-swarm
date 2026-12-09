import { CONFIG } from '../game/config';

/**
 * 回血宝箱：由精英/Boss 掉落，拾取后回血并吸取全场宝石；大宝箱回复更多。
 * 回血比例受基地「开箱技巧」影响，统一读 player.mods.chestHealRatio / bigChestHealRatio。
 */
export class Chest {
  readonly radius: number;
  dead = false;
  age = 0;
  /** F9 遗物军械柜：碰到即用随机传说武器替换初武 */
  armory = false;

  constructor(
    public x: number,
    public y: number,
    readonly big = false,
  ) {
    this.radius = big ? CONFIG.chest.bigRadius : CONFIG.chest.radius;
  }

  update(dt: number): void {
    this.age += dt;
  }
}
