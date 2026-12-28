import {
  BROOD_SHOT_COLOR,
  ENEMY_DEFS,
  HEAL_BEAM_COLOR,
  SCREAM_COLOR,
  type BroodProfile,
  type EliteAffix,
  type EnemyDef,
  type PuddleProfile,
  type ScreamProfile,
} from '../../entities/Enemy';
import { EnemyBullet } from '../../entities/EnemyBullet';
import { CONFIG } from '../config';
import type { Ally } from '../Ally';
import type { World } from '../World';
import { distSq, randInt, randRange, removeWhere, TAU, type Vec2 } from '../math';
import { PALETTE } from '../../render/color';
import { emitShards, killEnemy, tickBurn } from '../../systems/Combat';
import { onChillEnd } from '../../systems/PassiveHooks';
import { hitsSlopeEgg } from '../../systems/Levels';
import { Spawner, waveParams } from '../../systems/Spawner';
import {
  BOSS_SUMMON_COUNT,
  ENEMY_SHOT_COLOR,
  MAX_PUDDLES,
  SEPARATION,
  isDeadEntity,
  isLifeExpired,
  isTimeExpired,
  type Puddle,
} from './types';

export function spawnEnemy(
  world: World,
  def: EnemyDef,
  x: number,
  y: number,
  hpMul: number,
  speedMul: number,
  affix?: EliteAffix,
) {
  const d = world.difficulty;
  const dualBossMul = def.isBoss && world.level.bosses.length >= 2 ? 0.75 : 1;
  const hpScale = def.isBoss ? hpMul * d.bossHpMul * dualBossMul : hpMul * d.enemyHpMul;
  const e = new (world.enemyCtor)(def, x, y, hpScale, speedMul * d.enemySpeedMul, affix);
  if (d.enemyKnockResistAdd !== 0) e.knockResistAdd = d.enemyKnockResistAdd;
  const t6 = world.base('T6');
  if (affix && !def.isBoss && t6 > 0) { e.marked = 3 * t6; e.markBonus = 0.2; }
  world.enemies.push(e);
  if (e.isBoss) {
    world.liveBosses.push(e);
    world.boss = e;
  }
  return e;
}

export function rebuildGrid(world: World): void {
  world.enemyGrid.clear();
  for (const e of world.enemies) if (!e.dead) world.enemyGrid.insert(e);
}

export function updateEnemies(world: World, enemyDt: number, bossDt = enemyDt): void {
  const { player } = world;
  world.separateTick++;
  const decay = Math.exp(-9 * enemyDt);
  const bossDecay = bossDt === enemyDt ? decay : Math.exp(-9 * bossDt);
  const skipSep = world.lowPower && (world.separateTick & 1) === 1;
  const hidden = world.skill.hidden;
  const decoy = world.decoy;
  for (const e of world.enemies) {
    if (e.dead) continue;
    if (!e.isBoss && enemyDt <= 0) {
      e.dashedThisStep = false;
      continue;
    }
    const dt = e.isBoss ? bossDt : enemyDt;
    const knockDecay = e.isBoss ? bossDecay : decay;
    e.chillAmp = player.mods.chillMul;
    const lost = hidden && !e.def.isBoss;
    const target = lost ? world.skill.passive.lastVisible : player;
    if (lost) e.update(dt, target.x, target.y, knockDecay, true);
    else if (decoy && !e.def.isBoss) e.update(dt, decoy.x, decoy.y, knockDecay);
    else if (!player.dead && chaseAlly(world, e, dt, knockDecay)) {
      // 贴身攻击召唤物，本帧不再对玩家结算接触伤害
    } else e.update(dt, player.x, player.y, knockDecay);

    if (!skipSep && enemyDt > 0) {
      for (const o of world.enemyGrid.query(e.x, e.y, e.radius, world.scratch)) {
        if (o === e || o.dead) continue;
        const dx = e.x - o.x;
        const dy = e.y - o.y;
        const minD = e.radius + o.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD || d2 < 0.0001) continue;
        const d = Math.sqrt(d2);
        const weight = o.radius / (e.radius + o.radius);
        const push = (minD - d) * SEPARATION * weight * dt;
        e.x += (dx / d) * push;
        e.y += (dy / d) * push;
      }
    }

    if (e.def.summonInterval > 0 && !player.dead) {
      e.summonTimer -= dt;
      if (e.summonTimer <= 0) {
        e.summonTimer = e.def.summonInterval;
        summonAround(world, e);
      }
    }

    const trail = e.def.trail;
    if (trail && !player.dead) {
      e.trailTimer -= dt;
      if (e.trailTimer <= 0) {
        e.trailTimer = trail.interval;
        addPuddle(world, e.x, e.y, trail.puddle);
      }
    }

    const ranged = e.def.ranged;
    if (ranged && !player.dead) {
      e.fireTimer -= dt;
      if (e.fireTimer <= 0 && distSq(e.x, e.y, target.x, target.y) < ranged.fireRange * ranged.fireRange) {
        e.fireTimer = ranged.fireInterval;
        const a = Math.atan2(target.y - e.y, target.x - e.x);
        world.enemyProjectiles.push(
          EnemyBullet.fire(e, '射击', a, ranged.shotSpeed, ranged.shotDamage, ranged.shotLife, ENEMY_SHOT_COLOR),
        );
        world.particles.burst(e.x, e.y, e.def.color, 4, 120, { life: 0.2, size: 1.5 });
        world.audio.play('spit');
      }
    }

    if (e.def.bomb && e.fuse === 0) detonate(world, e);
    if (e.def.heal && !player.dead) updateHealer(world, e, dt);
    if (e.def.brood && !player.dead) updateBrood(world, e, e.def.brood, dt);
    if (e.def.scream && !player.dead) updateScreamer(world, e, e.def.scream, dt, target);

    tickBurn(world, e, dt);
    if (e.chillEnded) { e.chillEnded = false; onChillEnd(world, e); }
  }
}

function chaseAlly(world: World, e: World['enemies'][number], dt: number, knockDecay: number): boolean {
  if (e.def.isBoss) return false;
  let a = e.ally;
  if (a && (!a.alive || distSq(e.x, e.y, a.x, a.y) > (a.taunt + 60) * (a.taunt + 60))) {
    a = null;
    e.ally = null;
  }
  if (!a) {
    e.allyScan -= dt;
    if (e.allyScan <= 0) {
      e.allyScan = 0.25 + Math.random() * 0.1;
      let best: Ally | null = null;
      let bestD = Infinity;
      for (const o of world.allies) {
        if (!o.alive) continue;
        const d = distSq(e.x, e.y, o.x, o.y);
        if (d < o.taunt * o.taunt && d < bestD) {
          bestD = d;
          best = o;
        }
      }
      e.ally = a = best;
    }
  }
  if (!a) return false;
  e.update(dt, a.x, a.y, knockDecay);
  const r = e.radius + a.radius;
  if (distSq(e.x, e.y, a.x, a.y) < r * r && hurtAlly(world, a, e.damage)) e.allyTouch = world.time;
  return true;
}

export function registerAlly(world: World, a: Ally): void {
  if (!world.allies.includes(a)) world.allies.push(a);
}

export function unregisterAlly(world: World, a: Ally): void {
  const i = world.allies.indexOf(a);
  if (i >= 0) world.allies.splice(i, 1);
  for (const e of world.enemies) if (e.ally === a) e.ally = null;
}

export function unregisterAllies(world: World, group: readonly Ally[]): void {
  if (group.length === 1) return unregisterAlly(world, group[0]!);
  const gone = new Set(group);
  removeWhere(world.allies, (ally) => gone.has(ally));
  for (const e of world.enemies) if (e.ally && gone.has(e.ally)) e.ally = null;
}

export function hurtAlly(world: World, a: Ally, amount: number): boolean {
  if (!a.alive || a.hitCd > 0) return false;
  a.hitCd = 0.6;
  a.hp -= Math.max(1, Math.round(amount * (world.difficulty.enemyDamageMul ?? 1)));
  world.particles.burst(a.x, a.y, '#ff9a6a', 4, 140, { life: 0.25, size: 1.5 });
  if (a.hp <= 0) {
    a.hp = 0;
    a.alive = false;
    world.particles.burst(a.x, a.y, a.kind === 'turret' ? '#ffb060' : '#ff6b5e', 22, 300, { life: 0.55, size: 2.5 });
    world.texts.add(a.x, a.y - 20, a.kind === 'turret' ? '炮台被摧毁' : '随从阵亡', '#ff8a6a', 12);
    if (a.kind === 'turret') world.camera.shake(0.15);
  }
  return true;
}

export function detonate(world: World, e: World['enemies'][number]): void {
  const bomb = e.def.bomb;
  if (!bomb || e.dead) return;
  killEnemy(world, e, false);
  const { player } = world;
  const r = bomb.blastRadius + player.radius;
  if (!player.dead && distSq(e.x, e.y, player.x, player.y) < r * r) world.hurtPlayer(bomb.blastDamage, 'blast');
  for (const a of world.allies) {
    if (a.alive && distSq(e.x, e.y, a.x, a.y) < (bomb.blastRadius + a.radius) ** 2) {
      a.hitCd = 0;
      hurtAlly(world, a, bomb.blastDamage);
    }
  }
  world.camera.shake(0.3);
  world.audio.play('boom');
  world.particles.burst(e.x, e.y, e.def.color, 28, 420, { life: 0.55, size: 2.5 });
  world.particles.burst(e.x, e.y, PALETTE.emberHot, 12, 160, { kind: 'dot', life: 0.7, size: 3, drag: 2 });
  world.particles.ring(e.x, e.y, e.def.color, bomb.blastRadius, 0.35, 5);
  emitShards(world, e.x, e.y, e.def.color, e.radius / 10);
}

function updateHealer(world: World, e: World['enemies'][number], dt: number): void {
  const heal = e.def.heal;
  if (!heal) return;
  e.healTimer -= dt;
  if (e.healTimer > 0) return;
  e.healTimer = heal.interval;
  let healed = 0;
  for (const o of world.enemiesNear(e.x, e.y, heal.radius, world.allyScratch)) {
    if (o === e || o.isBoss || o.def.heal || o.hp >= o.maxHp) continue;
    const amount = Math.max(1, Math.round(o.maxHp * heal.ratio));
    o.hp = Math.min(o.maxHp, o.hp + amount);
    healBeam(world, e, o, amount);
    if (++healed >= heal.maxTargets) break;
  }
  world.particles.ring(e.x, e.y, HEAL_BEAM_COLOR, heal.radius, 0.5, healed > 0 ? 3 : 1.5);
}

function healBeam(world: World, from: World['enemies'][number], to: World['enemies'][number], amount: number): void {
  const steps = 7;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    world.particles.emit(
      'dot',
      from.x + (to.x - from.x) * t,
      from.y + (to.y - from.y) * t,
      randRange(-10, 10),
      -24,
      0.3 + t * 0.2,
      2.2 - t * 0.6,
      HEAL_BEAM_COLOR,
      2,
    );
  }
  world.particles.burst(to.x, to.y, HEAL_BEAM_COLOR, 5, 90, { kind: 'dot', life: 0.45, size: 1.8, drag: 3 });
  world.texts.add(to.x, to.y - to.radius - 4, `+${amount}`, HEAL_BEAM_COLOR, 10);
}

function updateBrood(world: World, e: World['enemies'][number], brood: BroodProfile, dt: number): void {
  e.skillTimer -= dt;
  if (e.skillTimer > 0) return;
  e.skillTimer = brood.interval;
  if (e.nextHatch) layEggs(world, e, brood);
  else fireRing(world, e, brood);
  e.nextHatch = !e.nextHatch;
}

function updateScreamer(world: World, e: World['enemies'][number], scream: ScreamProfile, dt: number, target: Vec2): void {
  e.screamTimer -= dt;
  switch (e.screamPhase) {
    case 'idle': {
      if (e.screamTimer > 0 || e.chilled) return;
      const r = scream.triggerRange;
      if (distSq(e.x, e.y, target.x, target.y) > r * r) return;
      e.screamPhase = 'channel';
      e.screamTimer = scream.channel;
      world.audio.play('scream');
      break;
    }
    case 'channel':
      if (e.chilled) {
        interruptScream(world, e);
        return;
      }
      if (e.screamTimer <= 0) {
        e.screamPhase = 'idle';
        e.screamTimer = scream.cooldown;
        screamSummon(world, e, scream);
      }
      break;
    case 'stagger':
      if (e.screamTimer <= 0) {
        e.screamPhase = 'idle';
        e.screamTimer = scream.cooldown;
      }
      break;
  }
}

export function interruptScream(world: World, e: World['enemies'][number]): void {
  const scream = e.def.scream;
  if (!scream || e.screamPhase !== 'channel' || e.dead) return;
  e.screamPhase = 'stagger';
  e.screamTimer = scream.stagger;
  e.flash = 0.22;
  world.texts.add(e.x, e.y - e.radius - 14, '打断!', '#ffffff', 16);
  world.particles.burst(e.x, e.y, '#ffffff', 10, 240, { life: 0.3, size: 1.8 });
  world.particles.ring(e.x, e.y, SCREAM_COLOR, e.radius * 3, 0.3, 2.5);
  world.audio.play('zap');
}

function screamSummon(world: World, e: World['enemies'][number], scream: ScreamProfile): void {
  const p = waveParams(Math.max(0, world.spawner.wave));
  const count = randInt(scream.summonMin, scream.summonMax);
  const r = e.radius + 26;
  const offset = randRange(0, TAU);
  for (let i = 0; i < count; i++) {
    if (world.enemiesFull) break;
    const a = offset + (i / count) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const c = spawnEnemy(world, ENEMY_DEFS.swarmer, e.x + ca * r, e.y + sa * r, p.hpMul, p.speedMul);
    c.vx = ca * 160;
    c.vy = sa * 160;
    c.age = 0.25;
  }
  world.particles.ring(e.x, e.y, SCREAM_COLOR, scream.ringRadius, 0.45, 4);
  world.particles.burst(e.x, e.y, SCREAM_COLOR, 16, 320, { life: 0.45, size: 2 });
  world.camera.shake(0.12);
}

function layEggs(world: World, e: World['enemies'][number], brood: BroodProfile): void {
  const count = randInt(brood.hatchMin, brood.hatchMax);
  const r = e.radius + 28;
  const offset = randRange(0, TAU);
  for (let i = 0; i < count; i++) {
    if (world.enemiesFull) break;
    const a = offset + (i / count) * TAU;
    const x = e.x + Math.cos(a) * r;
    const y = e.y + Math.sin(a) * r;
    world.eggs.push({ owner: e, x, y, time: brood.eggTime, maxTime: brood.eggTime, dead: false });
    world.particles.burst(x, y, e.def.color, 4, 80, { kind: 'dot', life: 0.35, size: 2, drag: 3 });
  }
  world.particles.ring(e.x, e.y, e.def.color, r * 1.6, 0.45, 3);
}

function fireRing(world: World, e: World['enemies'][number], brood: BroodProfile): void {
  const count = randInt(brood.ringMin, brood.ringMax);
  const offset = randRange(0, TAU);
  for (let i = 0; i < count; i++) {
    const a = offset + (i / count) * TAU;
    world.enemyProjectiles.push(
      EnemyBullet.fire(e, '弹环', a, brood.ringSpeed, brood.ringDamage, brood.ringLife, BROOD_SHOT_COLOR, e.radius * 0.8),
    );
  }
  world.particles.ring(e.x, e.y, BROOD_SHOT_COLOR, e.radius * 2.2, 0.4, 4);
  world.camera.shake(0.15);
  world.audio.play('spit');
}

export function breakEgg(world: World, egg: World['eggs'][number]): void {
  egg.dead = true;
  world.particles.burst(egg.x, egg.y, ENEMY_DEFS.broodmother.color, 8, 160, { kind: 'shard', life: 0.4 });
  world.texts.add(egg.x, egg.y - 12, '卵碎了', PALETTE.emberHot, 12);
}

export function updateHazards(world: World, dt: number): void {
  for (const pd of world.puddles) pd.life -= dt;
  removeWhere(world.puddles, isLifeExpired);

  const { player } = world;
  for (const b of world.blasts) {
    b.time -= dt;
    if (b.time > 0) continue;
    const r = b.radius + player.radius;
    if (!player.dead && distSq(b.x, b.y, player.x, player.y) < r * r) world.hurtPlayer(b.damage, 'blast');
    world.camera.shake(0.3);
    world.audio.play('boom');
    world.particles.burst(b.x, b.y, b.color, 26, 420, { life: 0.55, size: 2.5 });
    world.particles.burst(b.x, b.y, PALETTE.emberHot, 10, 160, { kind: 'dot', life: 0.7, size: 3, drag: 2 });
    world.particles.ring(b.x, b.y, b.color, b.radius, 0.35, 5);
  }
  removeWhere(world.blasts, isTimeExpired);

  if (world.eggs.length > 0) {
    const p = waveParams(Math.max(0, world.spawner.wave));
    for (const egg of world.eggs) {
      if (egg.dead) continue;
      if (hitsSlopeEgg(world.level, player, egg)) {
        breakEgg(world, egg);
        continue;
      }
      egg.time -= dt;
      if (egg.time > 0) continue;
      egg.dead = true;
      if (world.enemies.length < CONFIG.waves.maxEnemies) {
        const c = spawnEnemy(world, ENEMY_DEFS.swarmer, egg.x, egg.y, p.hpMul, p.speedMul);
        c.age = 0.25;
      }
      const shell = ENEMY_DEFS.broodmother.color;
      world.particles.burst(egg.x, egg.y, shell, 8, 160, { kind: 'shard', life: 0.4, size: 2, drag: 3 });
    }
    removeWhere(world.eggs, isDeadEntity);
  }
}

export function puddleSlowAt(world: World, x: number, y: number): number {
  let mul = 1;
  for (const pd of world.puddles) {
    if (pd.slowMul < mul && distSq(x, y, pd.x, pd.y) < pd.radius * pd.radius) mul = pd.slowMul;
  }
  return mul;
}

export function summonAround(world: World, e: World['enemies'][number]): void {
  const p = waveParams(Math.max(0, world.spawner.wave));
  const r = e.radius + 30;
  const count = e.isBoss ? BOSS_SUMMON_COUNT : 3;
  for (let i = 0; i < count; i++) {
    if (world.enemiesFull) break;
    const a = (i / count) * TAU;
    spawnEnemy(world, ENEMY_DEFS.swarmer, e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, p.hpMul, p.speedMul);
  }
  world.particles.ring(e.x, e.y, e.def.color, r * 2, 0.5, 4);
}

export function splitEnemy(world: World, e: World['enemies'][number]): void {
  const split = e.def.split;
  if (!split) return;
  const p = waveParams(Math.max(0, world.spawner.wave));
  for (let i = 0; i < split.count; i++) {
    if (world.enemiesFull) break;
    const a = e.angle + Math.PI / 2 + (i / split.count) * TAU;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const c = spawnEnemy(world, split.child, e.x + ca * e.radius * 0.5, e.y + sa * e.radius * 0.5, p.hpMul, p.speedMul);
    c.vx = ca * 220;
    c.vy = sa * 220;
    c.age = 0.25;
  }
}

export function addPuddle(world: World, x: number, y: number, puddle: PuddleProfile): void {
  if (world.puddles.length >= MAX_PUDDLES) world.puddles.shift();
  const next: Puddle = {
    x,
    y,
    radius: puddle.radius,
    slowMul: puddle.slowMul,
    web: puddle.web === true,
    life: puddle.duration,
    maxLife: puddle.duration,
  };
  world.puddles.push(next);
}

export function armBlast(world: World, x: number, y: number, radius: number, damage: number, delay: number, color: string): void {
  world.blasts.push({ x, y, radius, damage, color, time: delay, maxTime: delay });
}

// Keep unused imports clean
void Spawner;
export { spawnEnemy as spawnEnemyImpl };
