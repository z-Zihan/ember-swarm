import { Chest } from '../../entities/Chest';
import { Gem } from '../../entities/Gem';
import { CONFIG, levelXpMul } from '../config';
import type { World } from '../World';
import { distSq, removeWhere, TAU } from '../math';
import { PALETTE } from '../../render/color';
import { applyBurn } from '../../systems/Combat';
import { EVAC_COLOR, EvacBeacon } from '../../systems/Evac';
import { LESSON_SECONDS } from '../../systems/BossSystem';
import { LEVEL_EVAC_HOLD } from '../../systems/Levels';
import { healAmount } from '../../systems/Rewards';
import { onChest, onPickup } from '../../systems/PassiveHooks';
import { weaponDefOf } from '../../weapons/registry';
import { BOSS_GEM_RING, DEFEAT_SECONDS, MAX_GEM_VALUE, isDeadEntity, type Banner } from './types';

export function dropXp(world: World, x: number, y: number, total: number): void {
  if (!Number.isFinite(total) || total <= 0) return;
  const e3 = world.base('E3');
  // 场上宝石已达上限时直接并入首颗宝石，避免无效循环和重复 E3 计数
  if (world.gems.length >= CONFIG.gem.maxCount) {
    const oldest = world.gems[0];
    if (oldest) oldest.value += total;
    return;
  }
  let remaining = total;
  while (remaining > 0) {
    let value = Math.min(remaining, MAX_GEM_VALUE);
    remaining -= value;
    world.gemDropCount = (world.gemDropCount + 1) % 20;
    if (e3 > 0 && world.gemDropCount === 0) value += e3;
    pushGem(world, x, y, value);
    // 防止单次超大额经验掉落把空场瞬间塞满
    if (world.gems.length >= CONFIG.gem.maxCount) {
      const oldest = world.gems[0];
      if (oldest && remaining > 0) {
        oldest.value += remaining;
        remaining = 0;
      }
    }
  }
}

export function dropGemRing(world: World, x: number, y: number, total: number, count: number = BOSS_GEM_RING): void {
  if (!Number.isFinite(total) || total <= 0) return;
  const value = Math.max(1, Math.round(total / count));
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    const g = pushGem(world, x + Math.cos(a) * 40, y + Math.sin(a) * 40, value);
    if (!g) continue;
    g.vx = Math.cos(a) * 420;
    g.vy = Math.sin(a) * 420;
  }
}

export function pushGem(world: World, x: number, y: number, value: number): Gem | undefined {
  if (world.gems.length >= CONFIG.gem.maxCount) {
    const oldest = world.gems[0];
    if (oldest) {
      oldest.value += value;
      return undefined;
    }
  }
  const g = new Gem(x, y, value);
  world.gems.push(g);
  return g;
}

export function spawnChest(world: World, x: number, y: number, big = false): void {
  world.chests.push(new Chest(x, y, big));
}

export function updatePickups(world: World, dt: number): void {
  const { player } = world;
  const range2 = player.pickupRange * player.pickupRange;
  const collect = player.radius + 6;

  for (const g of world.gems) {
    if (g.hot !== undefined) {
      g.hot -= dt;
      if (g.hot <= 0) {
        g.dead = true;
        continue;
      }
    }
    if (!g.magnet && !world.pactNoMagnetCheck() && distSq(g.x, g.y, player.x, player.y) < range2) g.magnet = true;
    g.update(dt, player.x, player.y);
    if (g.magnet && distSq(g.x, g.y, player.x, player.y) < collect * collect) {
      g.dead = true;
      const bonus = onPickup(world, g.hot !== undefined);
      if (world.links.active.length && world.enemiesNear(g.x, g.y, 130, world.scratch).some((e) => e.burning || e.chilled)) {
        world.links.fire('pickupNearStatus', null, g.x, g.y);
      }
      player.addXp((g.value + bonus) * (world.difficulty.xpGainMul ?? 1) * levelXpMul(world.levelIndex));
      world.audio.play('pickup');
      world.particles.burst(g.x, g.y, g.color, 3, 90, { kind: 'dot', life: 0.3, size: 1.5 });
    }
  }
  removeWhere(world.gems, isDeadEntity);

  for (const c of world.chests) {
    c.update(dt);
    const r = player.radius + c.radius;
    if (distSq(c.x, c.y, player.x, player.y) > r * r) continue;
    c.dead = true;
    if (c.armory) {
      const weapon = world.weapons[0];
      if (world.armoryUsed || world.ended || !weapon || world.trialWeapon?.id === weapon.id) continue;
      world.armoryUsed = true;
      const cand = [...world.catalogLegendValues()].filter((x) => !world.ownsWeaponLine(x.id));
      const pick = cand[Math.floor(Math.random() * cand.length)];
      if (pick) {
        const current = Object.freeze({ id: weapon.id, name: weaponDefOf(weapon.id).name, level: weapon.level });
        const next = Object.freeze({ id: pick.id, name: pick.name, level: world.openingWeaponLevel });
        world.pendingArmory = { weapon, offer: Object.freeze({ current, next }) };
      }
      continue;
    }
    world.chestCount++;
    onChest(world, c.x, c.y);
    const l3 = world.chestCount === 1 && world.base('L3') > 0 ? 18 : 0;
    if (world.base('L1') > 0 && Math.random() < 0.08 * world.base('L1')) dropXp(world, c.x, c.y, 4);
    const chestMul = world.character.passiveKey === 'chestDouble' ? 2 : 1;
    const healed = player.heal(player.maxHp * (c.big ? player.mods.bigChestHealRatio : player.mods.chestHealRatio) * (world.difficulty.healMul ?? 1) * chestMul + 2 * world.base('S6') + l3);
    for (const g of world.gems) g.magnet = true;
    // v1.9 炼金师被动闭环：开箱额外触发炼金蒸馏爆雾（150px 灼烧 + 冰缓）
    if (world.character.passiveKey === 'chestDouble') {
      const blastTargets = world.enemiesNear(c.x, c.y, 150, world.scratch);
      const baseBurn = 10 * player.level;
      for (const e of blastTargets) {
        applyBurn(e, baseBurn, world);
        e.chillTime = Math.max(e.chillTime, 2);
        e.chillMul = Math.min(e.chillMul, 0.65);
      }
      world.particles.ring(c.x, c.y, '#9be36b', 150, 0.45, 4, true);
      world.texts.add(player.x, player.y - 46, '炼金蒸馏爆雾', '#b5e48c', 14);
    }
    world.audio.play('chest');
    world.camera.shake(0.2);
    world.particles.burst(c.x, c.y, PALETTE.gold, 36, 380, { life: 0.7, size: 2.5 });
    world.particles.ring(c.x, c.y, PALETTE.gold, 120, 0.5, 4);
    if (healed > 0) world.texts.add(player.x, player.y - 26, `${healAmount(healed)} HP`, PALETTE.heal, 18);
  }
  removeWhere(world.chests, isDeadEntity);
}

export function deployEvac(world: World, x: number, y: number): boolean {
  if (world.evac || world.ended) return false;
  const pt = world.storm.clampInside({ x, y }, CONFIG.evac.radius);
  const beacon = new EvacBeacon(pt.x, pt.y, world.level ? LEVEL_EVAC_HOLD : CONFIG.evac.holdTime);
  world.evac = beacon;
  world.particles.ring(beacon.x, beacon.y, EVAC_COLOR, beacon.radius * 2, 0.8, 6);
  world.particles.burst(beacon.x, beacon.y, EVAC_COLOR, 40, 360, { life: 0.9, size: 2.4 });
  return true;
}

export function updateEvac(world: World, dt: number): void {
  const evac = world.evac;
  if (!evac || world.evacuated) return;
  evac.update(dt, world);
  if (!evac.complete || world.player.dead) return;
  world.evacuated = true;
  world.outroTimer = CONFIG.evac.outroTime;
  const p = world.player;
  world.announce(
    '避难所 · 值班台',
    world.level?.story?.clearLine ? `回执已送达。${world.level.story.clearLine}` : '撤离成功。欢迎回家，幸存者。',
    EVAC_COLOR,
    5,
    '撤离成功',
  );
  world.texts.add(p.x, p.y - 30, `撤离奖励 ×${CONFIG.evac.creditMul}`, PALETTE.gold, 20);
  world.particles.burst(evac.x, evac.y, EVAC_COLOR, 60, 520, { life: 1.1, size: 3 });
  world.particles.ring(evac.x, evac.y, PALETTE.gold, 320, 0.9, 6);
  world.camera.shake(0.4);
  world.audio.play('levelup');
}

export function updateRegen(world: World, dt: number): void {
  const healed = world.player.tickRegen(dt);
  if (healed > 0) {
    const p = world.player;
    world.texts.add(p.x, p.y - 22, healAmount(healed), PALETTE.heal, 12);
  }
}

export function updateBanner(world: World, dt: number): void {
  if (!world.banner) return;
  if (world.banner.stage === 'gate' && world.stormGate) return;
  world.banner.time += dt;
  const next = world.banner.next;
  if (next && !world.ended && world.banner.time >= (world.banner.holdUntil ?? 0)) {
    world.banner = next;
    return;
  }
  if (world.banner.time < world.banner.duration) return;
  const stage = world.banner.stage;
  world.banner = null;
  if (stage === 'cleared' && world.evac && !world.ended) {
    world.announce('避难所 · 撤离频道', `进绿圈，守满 ${world.evac.holdTime} 秒撤离`, EVAC_COLOR, 6, '撤离信标已开启', 'evac');
  }
}

export function announce(
  world: World,
  who: string,
  line: string,
  color: string,
  duration: number,
  warn?: string,
  stage?: Banner['stage'],
  cue?: Banner['cue'],
  resultLine?: string,
): void {
  const result = resultLine
    ? { who, line: resultLine, color, duration: cue === 'defeat' && !stage ? DEFEAT_SECONDS : duration }
    : undefined;
  if (result) world.onBattleResult?.(result);
  if (world.banner?.stage === 'gate') {
    if (world.stormGate && !stage) return;
  } else if (world.banner?.stage && !world.evacuated) return;
  const current = world.banner;
  const holdUntil = cue === 'lesson' ? LESSON_SECONDS : cue === 'defeat' ? DEFEAT_SECONDS : undefined;
  const incoming: Banner = { who, line, color, warn, time: 0, duration, stage, cue, holdUntil, result };
  if (!stage && !world.evacuated && current?.holdUntil && current.time < current.holdUntil) {
    if (!cue) {
      current.next = incoming;
      return;
    }
    if ((current.cue === 'defeat' && cue === 'lesson') || (current.cue === 'lesson' && cue === 'defeat')) {
      const lesson = cue === 'lesson' ? incoming : current;
      const report = cue === 'defeat' ? incoming : current;
      lesson.result = report.result;
      lesson.line = report.line + lesson.line;
      lesson.holdUntil = Math.max(LESSON_SECONDS, lesson.time + DEFEAT_SECONDS);
      lesson.next ??= report.next;
      world.banner = lesson;
      return;
    }
  }
  world.banner = incoming;
}
