import { Chest } from '../../entities/Chest';
import { CONFIG } from '../config';
import type { World } from '../World';
import { randInt } from '../math';
import { PALETTE } from '../../render/color';
import { healAmount, type RewardState } from '../../systems/Rewards';
import { trialWeaponNote } from '../../systems/BaseTree';
import { CATALOG_MAP, weaponDefOf } from '../../weapons/registry';
import type { WeaponId } from '../../weapons/Weapon';
import type { ArmoryOffer } from './types';

export function armoryOfferOf(world: World): ArmoryOffer | null {
  const pending = world.pendingArmory;
  if (!pending || world.ended) return null;
  const { weapon, offer } = pending;
  return weapon === world.weapons[0] && weapon.level === offer.current.level && !world.ownsWeaponLine(offer.next.id)
    ? offer : null;
}

export function resolveArmoryOffer(world: World, offer: ArmoryOffer, accept: boolean): boolean {
  if (!world.pendingArmory || world.pendingArmory.offer !== offer) return false;
  const valid = armoryOfferOf(world) === offer;
  world.pendingArmory = null;
  if (!valid || !accept) return valid;
  const next = weaponDefOf(offer.next.id).create();
  for (let i = 1; i < offer.next.level; i++) next.levelUp();
  world.removeWeapon(0, next);
  world.announce('遗物军械柜', `${offer.current.name} → ${offer.next.name}（传说）`, PALETTE.gold, 4, '换装');
  world.particles.ring(world.player.x, world.player.y, PALETTE.gold, 200, 0.7, 6);
  return true;
}

export function applyBaseOpening(world: World): void {
  const rs: RewardState = world.rewards;
  rs.rerolls += world.base('L2');
  if (world.base('T7') > 0) world.banishPending = true;
  if (world.base('S3') > 0) world.autoPatch = 1;
  if (world.base('A7') > 0) rs.extraOption = 1;
  const sk = world.skill.spec.skill;
  world.skill.state.cooldownLeft = sk.cooldown * Math.max(0, 0.6 - 0.2 * world.base('T3'));
  const f7 = world.base('F7');
  if (f7 > 0) {
    const cand = [...CATALOG_MAP.values()].filter((c) => c.rarity === 'rare' && !world.ownsWeaponLine(c.id as WeaponId));
    const pick = cand[Math.floor(Math.random() * cand.length)];
    if (pick) {
      world.weapons.push(weaponDefOf(pick.id as WeaponId).create());
      world.trialWeapon = { id: pick.id as WeaponId, left: 12 + 6 * f7 };
      world.refreshSynergies();
      world.announce('试射票', `试用 ${pick.name}（${trialWeaponNote(world.trialWeapon.left)}）`, PALETTE.gold, 3);
    }
  }
  if (world.base('F9') > 0) spawnArmory(world, world.player.x + 70, world.player.y);
}

export function spawnArmory(world: World, x: number, y: number): void {
  const c = new Chest(x, y, false);
  c.armory = true;
  world.chests.push(c);
}

export function expireTrialWeapon(world: World): void {
  const t = world.trialWeapon;
  if (!t) return;
  const i = world.weapons.findIndex((w) => w.id === t.id);
  if (i >= 0) {
    const name = weaponDefOf(t.id).name;
    world.removeWeapon(i);
    world.announce('试射票', `${name} 试用结束`, PALETTE.steel, 2);
  } else world.trialWeapon = null;
}

export function onBossArrive(world: World): void {
  const p = world.player;
  if (world.base('F4') > 0) {
    world.weapons[0]?.readyNow();
  }
  const s5 = world.base('S5');
  if (s5 > 0) {
    const fl = Math.hypot(p.facing.x, p.facing.y) || 1;
    world.walls.push({ x: p.x - (p.facing.x / fl) * 46, y: p.y - (p.facing.y / fl) * 46, w: 120, life: 3 + s5, max: 3 + s5 });
    world.announce('遮风墙', '身后立起挡弹板', PALETTE.steel, 2);
  }
  if (world.base('T8') > 0 && world.skill.state.cooldownLeft > 0) {
    world.skill.state.cooldownLeft = 0;
    world.announce('热插拔', '主动技能已就绪', '#83C9BC', 2);
  }
}

export function updateBasePerFrame(world: World, dt: number): void {
  const p = world.player;
  p.pickupRange = CONFIG.player.pickupRange * p.mods.pickupMul + 6 * world.base('A1') + (p.hp < p.maxHp * 0.5 ? 10 * world.base('A5') : 0);
  if (!world.safeLineUsed && world.base('S4') > 0 && p.hp > 0 && p.hp < p.maxHp * 0.2) {
    world.safeLineUsed = true;
    const amt = 4 * world.base('S4');
    p.shield = (p.shield ?? 0) + amt;
    world.shieldTimed = { amount: amt, left: 5 };
    world.texts.add(p.x, p.y - 40, `安全线 +${amt} 盾`, PALETTE.steel, 13);
  }
  if (world.shieldTimed) {
    world.shieldTimed.left -= dt;
    if (world.shieldTimed.left <= 0) {
      p.shield = Math.max(0, (p.shield ?? 0) - world.shieldTimed.amount);
      world.shieldTimed = null;
    }
  }
  if (world.regenBee) {
    if (!p.regenHeld) {
      world.regenBee.left -= dt;
      p.heal(world.regenBee.perSec * dt);
    }
    if (world.regenBee.left <= 0) world.regenBee = null;
  }
  if (!world.ashUsed && world.base('A8') > 0 && p.hp > 0 && p.hp < p.maxHp * 0.1) {
    world.ashUsed = true;
    world.ashLeft = 3;
    world.announce('灰身', '化为灰影——3 秒内不攻击、不受伤', '#cfd6dc', 2.5);
  }
  if (world.autoPatch > 0 && p.hp > 0 && p.hp < p.maxHp * 0.4) {
    world.autoPatch--;
    const healed = p.heal(18);
    if (healed > 0) world.texts.add(p.x, p.y - 40, `随身药格 ${healAmount(healed)}`, PALETTE.heal, 13);
  }
  const a2 = world.base('A2');
  if (a2 > 0 && p.moving) {
    world.ashWalk += p.speed * p.moveMul * dt;
    if (world.ashWalk >= 240) {
      world.ashWalk -= 240;
      if (world.ashPatches.length < 6) world.ashPatches.push({ x: p.x, y: p.y, r: 26, life: 2 });
    }
  }
  for (let i = world.ashPatches.length - 1; i >= 0; i--) {
    const z = world.ashPatches[i];
    if (!z) continue;
    z.life -= dt;
    if (z.life <= 0) { world.ashPatches.splice(i, 1); continue; }
    const e = world.enemiesNear(z.x, z.y, z.r, world.scratch).find((o) => !o.dead && !o.def.isBoss);
    if (e) {
      e.chillTime = Math.max(e.chillTime, 2);
      e.chillMul = Math.min(e.chillMul, 1 - 0.15 * a2);
      world.particles.burst(z.x, z.y, '#9aa3a8', 6, 90, { kind: 'dot', life: 0.4, size: 2 });
      world.ashPatches.splice(i, 1);
    }
  }
  world.decoyCd = Math.max(0, world.decoyCd - dt);
  if (world.decoy) {
    world.decoy.left -= dt;
    if (world.decoy.left <= 0) world.decoy = null;
  }
  if (world.ashLeft > 0) {
    world.ashLeft = Math.max(0, world.ashLeft - dt);
    if (world.ashLeft <= 0) world.announce('灰身', '灰影散去', '#cfd6dc', 1.5);
  }
  for (let i = 0; i < world.weaponKick.length; i++) {
    const k = world.weaponKick[i];
    if (k !== undefined && k > 0) world.weaponKick[i] = Math.max(0, k - dt * 6);
  }
  if (world.trialWeapon) {
    world.trialWeapon.left -= dt;
    if (world.trialWeapon.left <= 0) expireTrialWeapon(world);
  }
  void randInt;
}
