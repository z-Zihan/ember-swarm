import type { Enemy } from '../entities/Enemy';
import type { World } from '../game/World';
import { PALETTE } from '../render/color';

/**
 * 战斗结算：所有对敌人造成伤害的入口都走这里，
 * 统一处理伤害倍率、击退、受击反馈与击杀掉落，武器只负责"打到谁"。
 */

/** 对敌人造成伤害。dirX/dirY 为击退方向（单位向量） */
export function damageEnemy(
  world: World,
  enemy: Enemy,
  baseDamage: number,
  dirX: number,
  dirY: number,
  knockback: number,
): void {
  if (enemy.dead) return;
  const dmg = Math.max(1, Math.round(baseDamage * world.player.might));
  enemy.hp -= dmg;
  enemy.flash = 0.1;

  const k = knockback * (1 - enemy.def.knockbackResist);
  enemy.vx += dirX * k;
  enemy.vy += dirY * k;

  world.texts.add(enemy.x, enemy.y - enemy.radius - 4, String(dmg), dmg >= 30 ? PALETTE.emberHot : PALETTE.text);
  world.particles.burst(enemy.x, enemy.y, '#ffffff', 3, 220, { life: 0.18, size: 1.6 });
  world.audio.play('hit');

  if (enemy.hp <= 0) killEnemy(world, enemy);
}

export function killEnemy(world: World, enemy: Enemy): void {
  if (enemy.dead) return;
  enemy.dead = true;
  world.kills++;

  const { x, y, radius } = enemy;
  const def = enemy.def;
  const scale = radius / 10;

  // 爆裂：火花 + 余烬点 + 冲击环
  world.particles.burst(x, y, def.color, Math.round(8 + scale * 6), 260 + scale * 40, { life: 0.5 });
  world.particles.burst(x, y, PALETTE.emberHot, Math.round(3 + scale * 3), 120, { kind: 'dot', life: 0.7, size: 2.5, drag: 2 });
  world.particles.ring(x, y, def.color, radius * 2.4, 0.3, 2 + scale);

  world.camera.shake(def.killShake);
  world.audio.play('kill');

  world.dropXp(x, y, def.xp);
  if (def.dropsChest) world.spawnChest(x, y);

  switch (def.kind) {
    case 'elite':
      world.hitstop = Math.max(world.hitstop, 0.05);
      break;
    case 'boss':
      world.hitstop = Math.max(world.hitstop, 0.25);
      world.particles.burst(x, y, PALETTE.gold, 60, 600, { life: 1.2, size: 3 });
      world.particles.ring(x, y, PALETTE.gold, 420, 0.9, 8);
      world.announce('幸存者回报', '烬王已陨落。虫群……仍未停息。', PALETTE.gold, 4.5);
      if (world.boss === enemy) world.boss = null;
      break;
    default:
      break;
  }
}
