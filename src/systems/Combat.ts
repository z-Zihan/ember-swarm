import type { Enemy } from '../entities/Enemy';
import type { World } from '../game/World';
import { mix, PALETTE, TOKENS } from '../render/color';

/**
 * 战斗结算：所有对敌人造成伤害的入口都走这里，
 * 统一处理伤害倍率、击退、受击反馈与击杀掉落，武器只负责"打到谁"。
 */

/** 灼烧持续时间（秒），每次新命中都会刷新 */
export const BURN_DURATION = 2;
/** 灼烧每秒伤害 = 命中伤害 × 该比例 */
export const BURN_RATIO = 0.3;
/** 灼烧最多叠加的层数（按单层 DPS 计上限） */
const BURN_MAX_STACKS = 5;
/** 灼烧跳伤间隔 */
const BURN_TICK = 0.5;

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

/**
 * 施加灼烧：叠加一层 DPS（不超过上限）并刷新持续时间。
 * baseDamage 为未乘 might 的命中伤害，跳伤时再统一乘倍率。
 */
export function applyBurn(enemy: Enemy, baseDamage: number): void {
  if (enemy.dead) return;
  const dps = baseDamage * BURN_RATIO;
  if (!enemy.burning) enemy.burnTick = BURN_TICK;
  enemy.burnDps = Math.min(enemy.burnDps + dps, dps * BURN_MAX_STACKS);
  enemy.burnTime = BURN_DURATION;
}

/** 结算灼烧：每 BURN_TICK 秒跳一次伤害，不触发闪白/击退，飘字用灼烧色 */
export function tickBurn(world: World, enemy: Enemy, dt: number): void {
  if (enemy.dead || !enemy.burning) return;
  const step = Math.min(dt, enemy.burnTime);
  enemy.burnTime -= dt;
  enemy.burnCarry += enemy.burnDps * world.player.might * step;
  enemy.burnTick -= dt;
  if (enemy.burnTick <= 0 || enemy.burnTime <= 0) {
    enemy.burnTick = BURN_TICK;
    const dmg = Math.floor(enemy.burnCarry);
    if (dmg >= 1) {
      enemy.burnCarry -= dmg;
      enemy.hp -= dmg;
      world.texts.add(enemy.x, enemy.y - enemy.radius - 4, String(dmg), PALETTE.burn, 11);
      if (enemy.hp <= 0) {
        killEnemy(world, enemy);
        return;
      }
    }
  }
  if (enemy.burnTime <= 0) enemy.clearBurn();
}

/** 击杀敌人。dropLoot=false 时不掉经验/宝箱（如自爆蛹自爆） */
export function killEnemy(world: World, enemy: Enemy, dropLoot = true): void {
  if (enemy.dead) return;
  enemy.dead = true;
  enemy.clearBurn();
  enemy.fuse = -1;
  if (!dropLoot) {
    // 自爆不算击杀，也不掉落，表现由调用方负责
    return;
  }
  world.kills++;

  const { x, y, radius } = enemy;
  const def = enemy.def;
  const scale = radius / 10;

  // 爆裂：火花 + 余烬点 + 冲击环
  world.particles.burst(x, y, def.color, Math.round(8 + scale * 6), 260 + scale * 40, { life: 0.5 });
  world.particles.burst(x, y, PALETTE.emberHot, Math.round(3 + scale * 3), 120, { kind: 'dot', life: 0.7, size: 2.5, drag: 2 });
  world.particles.ring(x, y, def.color, radius * 2.4, 0.3, 2 + scale);
  // 碎裂：体色亮/暗两种碎片翻滚飞散
  emitShards(world, x, y, def.color, scale);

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

/** 死亡碎裂碎片：一半主色、一半暗部色，数量/尺寸随体型增长（纯表现） */
export function emitShards(world: World, x: number, y: number, color: string, scale: number): void {
  const count = Math.round(3 + scale * 1.5);
  const opts = { kind: 'shard', life: 0.6, size: 1.8 + scale * 1.1, drag: 3.5 } as const;
  world.particles.burst(x, y, color, count, 200 + scale * 35, opts);
  world.particles.burst(x, y, mix(color, TOKENS.ink, 0.5), count, 160 + scale * 30, opts);
}
