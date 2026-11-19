import type { World } from '../game/World';
import { randRange } from '../game/math';
import { mix, PALETTE, TOKENS } from './color';
import { bomberFuseTip } from './creatures';

/** 脚下灰尘的最小间隔（秒）：每 90ms 最多 1 颗 */
const DUST_INTERVAL = 0.09;
/** 引信火花发射率（颗/秒/只） */
const FUSE_SPARK_RATE = 45;
const DUST_COLOR = mix(TOKENS.steel, TOKENS.ink, 0.62);
const FUSE_SPARK_COLOR = '#fff1c9';

/**
 * 生物附带的纯表现粒子：玩家移动扬尘、自爆蛹引信火花。
 * 只往粒子系统里发射，不读写任何玩法数值；由 World 在模拟步内调用，保证与帧率无关。
 */
export class CreatureFx {
  private dustTimer = 0;

  update(dt: number, world: World): void {
    const { player, particles } = world;

    this.dustTimer = Math.max(0, this.dustTimer - dt);
    if (!player.dead && player.moving && this.dustTimer <= 0) {
      this.dustTimer = DUST_INTERVAL;
      // 落在后脚附近，向移动反方向轻微飘散并上浮
      const fx = player.facing.x;
      const fy = player.facing.y;
      particles.emit(
        'dust',
        player.x - fx * 4 + randRange(-2, 2),
        player.y + 12 + randRange(-1, 1),
        -fx * 22 + randRange(-8, 8),
        -fy * 22 - randRange(6, 14),
        randRange(0.35, 0.5),
        randRange(1.6, 2.4),
        DUST_COLOR,
        4,
      );
    }

    for (const e of world.enemies) {
      if (e.dead || !e.fusing || Math.random() > FUSE_SPARK_RATE * dt) continue;
      const tip = bomberFuseTip(e);
      const a = -Math.PI / 2 + randRange(-1.1, 1.1);
      const s = randRange(60, 140);
      particles.emit(
        'spark',
        tip.x,
        tip.y,
        Math.cos(a) * s,
        Math.sin(a) * s,
        randRange(0.12, 0.25),
        1.3,
        Math.random() < 0.5 ? FUSE_SPARK_COLOR : PALETTE.emberHot,
        5,
      );
    }
  }
}
