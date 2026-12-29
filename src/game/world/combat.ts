import { Projectile } from '../../entities/Projectile';
import type { World } from '../World';
import { distSq, removeWhere } from '../math';
import { PALETTE } from '../../render/color';
import { skillBulletVisual } from '../../render/bulletLook';
import { damageEnemy } from '../../systems/Combat';
import { updateStormGates } from '../../systems/BossProps';
import { onReturnHit } from '../../systems/PassiveHooks';
import { pactHurtMul, rewardOnHurt, tryLethalBadge } from '../../systems/Rewards';
import { canHitEnemy } from '../../systems/Combat';
import { hitsSlopeEgg } from '../../systems/Levels';
import { VAMPIRIC_HEAL_RATIO } from '../../entities/Enemy';
import { DEATH_DURATION, RETARGET_RANGE, isDeadEntity } from './types';
import { breakEgg } from './enemies';
import { nearestIn, retargetPool } from './targeting';

export function updateProjectiles(
  world: World,
  dt: number,
  applyDamage: typeof damageEnemy = damageEnemy,
): void {
  const count = world.projectiles.length;
  for (let i = 0; i < count; i++) {
    const p = world.projectiles[i]!;
    if (p.dead) continue;
    if (p.turnRate > 0 && (!p.target || p.target.dead || p.target.phased)) {
      p.target = nearestIn(world, retargetPool(world), p.x, p.y, RETARGET_RANGE, p.hasHits ? p.hitSet : undefined, true, p.ignore);
    }
    if (p.update(dt, world.player) && p.homingAssisted) world.links.homingTurn(p.weapon);
    if (p.dead) continue;

    if (world.eggs.length && world.level.id === 'l03') {
      for (const egg of world.eggs) {
        if (egg.dead || !hitsSlopeEgg(world.level, p, egg)) continue;
        breakEgg(world, egg);
        if (--p.pierce <= 0) { p.dead = true; break; }
      }
      if (p.dead) continue;
    }
    for (const e of world.enemiesNear(p.x, p.y, p.radius, world.scratch)) {
      if (e === p.ignore || p.hasHit(e) || !canHitEnemy(e)) continue;
      const hits = p.recordHit(e);
      if (hits === 2) world.links.fire('pierceSecond', e, p.x, p.y);
      if (p.pierce === 0) world.links.fire('lastHit', e, p.x, p.y);
      const dx = p.vx / p.speed, dy = p.vy / p.speed;
      const hitDamage = p.pierceFalloff ? p.damage * Math.max(0.35, 0.85 ** (hits - 1)) : p.damage;
      const dealt = applyDamage(world, e, hitDamage * (p.dmgMul ?? 1), dx, dy, p.returning ? 40 : p.knockback, { crit: p.crit, weapon: p.weapon });
      if (dealt > 0 && p.returning && p.boomerang) onReturnHit(world, p.boomerang.owner, p.boomerang.baseCooldown, e, p.x, p.y);
      p.onHit?.(world, e, hitDamage, dealt, dx, dy, p);
      p.pierce--;
      if (p.target === e) p.target = null;
      if (p.pierce <= 0) {
        p.dead = true;
        world.particles.burst(p.x, p.y, p.color, 6, 200, { life: 0.25 });
        break;
      }
      p.hitFlash = 0.11;
    }
    if (p.caught) p.dead = true;
  }
}

export function updateEnemyProjectiles(world: World, dt: number): void {
  const { player } = world;
  const hasWalls = world.walls.length > 0;
  for (const b of world.enemyProjectiles) {
    b.update(dt);
    if (b.dead) continue;
    if (hasWalls) {
      let blocked = false;
      for (let wi = 0; wi < world.walls.length; wi++) {
        const wl = world.walls[wi]!;
        if (Math.abs(b.x - wl.x) <= wl.w / 2 + b.radius && Math.abs(b.y - wl.y) <= 8 + b.radius) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        b.dead = true;
        world.particles.burst(b.x, b.y, '#c9b78f', 5, 140, { life: 0.2, size: 1.5 });
        continue;
      }
    }
    const r = b.radius + player.radius;
    if (distSq(b.x, b.y, player.x, player.y) > r * r) continue;
    if (world.skill.passive.reflectLeft > 0) {
      const t = world.nearestEnemies(b.x, b.y, 400, 1, world.scratch)[0];
      if (t) {
        // v1.9 诡术师镜面：反弹弹必暴击（Projectile 内置 crit 标志）且顺手收获 +3 信用点
        world.baseBonus += 3;
        world.texts.add(b.x, b.y - 16, '镜面 +3', PALETTE.gold, 11);
        world.projectiles.push(new Projectile({
          x: b.x, y: b.y, angle: Math.atan2(t.y - b.y, t.x - b.x), speed: 520,
          damage: b.damage * 3, radius: 4, life: 1, pierce: 2, turnRate: 0,
          color: world.character.color, knockback: 80, target: null, crit: true,
          visual: skillBulletVisual(world.character.color, 'star', 'sparkle'), scale: 1.15,
        }));
        b.dead = true;
        world.particles.burst(b.x, b.y, world.character.color, 6, 160, { life: 0.25 });
        continue;
      }
    }
    b.dead = true;
    if (!world.hurtPlayer(b.damage, 'bullet', b.by)) {
      world.particles.burst(b.x, b.y, b.color, 4, 120, { life: 0.2, size: 1.5 });
    }
  }
}

export function updateContactDamage(world: World): void {
  const { player } = world;
  if (player.invuln > 0) return;
  for (const e of world.enemiesNear(player.x, player.y, player.radius, world.scratch)) {
    if (e.allyTouch === world.time) continue;
    const by = e.dashedThisStep ? `${e.def.name} · 冲锋` : e.def.name;
    if (world.hurtPlayer(e.damage, 'contact', by) && e.affix?.id === 'vampiric') {
      const healed = Math.min(e.maxHp - e.hp, Math.round(e.maxHp * VAMPIRIC_HEAL_RATIO));
      e.hp += healed;
      if (healed > 0) world.texts.add(e.x, e.y - e.radius - 6, `+${healed}`, e.affix.color, 12);
      world.particles.burst(e.x, e.y, e.affix.color, 10, 160, { kind: 'dot', life: 0.5, size: 2, drag: 2.5 });
    }
    break;
  }
}

export function hurtPlayer(
  world: World,
  amount: number,
  source: 'contact' | 'bullet' | 'blast' | 'zone' = 'contact',
  by?: string,
): boolean {
  const { player } = world;
  if (world.ashLeft > 0) return false;
  if (source === 'contact' && world.character.id === 'scout' && world.time - world.skill.lastCastAt < 0.2 - 1e-9) return false;
  if (source === 'contact' && world.character.id === 'knight' && world.time - world.skill.lastCastAt < 0.25 - 1e-9) return false;
  if (world.rewards.phaseLeft > 0 && source === 'contact') return false;
  amount = amount * (world.difficulty.enemyDamageMul ?? 1);
  if (world.evacuated) return false;
  amount *= pactHurtMul(world);
  if (amount > 0) amount = Math.max(1, Math.round(amount * player.mods.contactDamageMul));
  if (player.mods.dodgeAdd > 0 && Math.random() < Math.min(0.6, player.mods.dodgeAdd)) {
    world.texts.add(player.x, player.y - 22, '闪避', PALETTE.xp, 13);
    world.particles.burst(player.x, player.y, PALETTE.xp, 6, 120, { life: 0.3, size: 1.6 });
    return false;
  }
  // 先判定无敌/护盾/技能格挡免疫，确认真会受伤后再清连胜/触发护盾吸收与受击钩子
  if (player.dead || player.invuln > 0) return false;
  const hadShield = player.shield > 0;
  const skillAmount = world.skill.onHurt(world, amount);
  if (skillAmount <= 0) {
    world.texts.add(player.x, player.y - 22, hadShield ? '护盾' : '格挡', hadShield ? PALETTE.steel : PALETTE.xp, 13);
    return false;
  }
  world.rewards.pickupStreak = 0;
  world.rewards.calmTime = 0;
  if (hadShield && skillAmount > 0) world.links.fire('shieldAbsorb', null, player.x, player.y);
  if (rewardOnHurt(world, source === 'bullet') === 0) return false;
  amount = skillAmount;
  const effective = Math.max(0, amount - player.shield - (player.block > 0 ? 6 : 0));
  if (saveWithBadge(world, effective)) return false;
  const before = player.hp;
  const hurt = player.takeDamage(amount);
  if (hadShield && player.shield <= 0) world.onShieldBreak(world);
  if (!hurt) return false;
  world.lastHurt = { kind: source, by: by ?? '' };
  amount = before - player.hp;
  world.damageTaken += amount;
  world.camera.shake(0.35);
  world.hitstop = Math.max(world.hitstop, 0.06);
  world.audio.play('hurt');
  world.particles.burst(player.x, player.y, PALETTE.hp, 14, 260, { life: 0.4 });
  if (amount > 0) world.texts.add(player.x, player.y - 22, `-${amount}`, PALETTE.hp, 16);
  const s7 = world.base('S7');
  if (s7 > 0 && world.decoyCd <= 0 && !player.dead) {
    world.decoyCd = 90;
    world.decoy = { x: player.x, y: player.y, left: 1 + s7 };
    world.texts.add(player.x, player.y - 44, '纸壳替身', '#d8cbb0', 13);
  }
  return !player.dead || resolveLethal(world);
}

export function saveWithBadge(world: World, amount: number): boolean {
  if (amount < world.player.hp || world.player.dead) return false;
  if (world.character.passiveKey === 'reviveOnce' && !world.skill.passive.reviveUsed) return false;
  if (world.difficulty.reviveCount > 0 && !world.reviveUsed) return false;
  return tryLethalBadge(world, amount);
}

export function resolveLethal(world: World): boolean {
  const { player } = world;
  const canSaint = world.character.passiveKey === 'reviveOnce' && !world.skill.passive.reviveUsed;
  const canWind = world.difficulty.reviveCount > 0 && !world.reviveUsed;
  if (!world.stretcherUsed && world.base('S9') > 0) {
    world.stretcherUsed = true;
    player.dead = false;
    player.hp = 15;
    player.invuln = 2;
    world.announce('门内担架', '抬回来一条命——剩 15 生命', PALETTE.gold, 3, '保命');
    world.particles.ring(player.x, player.y, PALETTE.gold, 240, 0.7, 6);
    return false;
  }
  if (canSaint || canWind) {
    if (canSaint) world.skill.passive.reviveUsed = true;
    else world.reviveUsed = true;
    player.dead = false;
    player.hp = Math.round(player.maxHp * 0.5);
    player.invuln = 2;
    world.announce('幸存者', '回光返照——你活了下来', PALETTE.gold, 3, '复活');
    world.particles.ring(player.x, player.y, PALETTE.gold, 320, 1, 8);
    return false;
  }
  onPlayerDeath(world);
  return true;
}

export function burnPlayer(world: World, amount: number): void {
  const { player } = world;
  if (world.evacuated) return;
  amount = amount * (world.difficulty.stormDamageMul ?? 1);
  if (saveWithBadge(world, amount)) return;
  const dealt = player.takeTrueDamage(amount);
  if (dealt <= 0) return;
  world.lastHurt = { kind: 'storm', by: '' };
  world.damageTaken += dealt;
  world.camera.shake(0.12);
  world.particles.burst(player.x, player.y, PALETTE.burn, 8, 180, { kind: 'dot', life: 0.45, size: 2, drag: 2 });
  world.texts.add(player.x, player.y - 22, `-${Math.round(dealt * 10) / 10}`, PALETTE.burn, 14);
  if (player.dead) resolveLethal(world);
}

export function onPlayerDeath(world: World): void {
  const { player } = world;
  const gate = world.stormGate;
  const by = world.lastHurt?.kind === 'zone' ? world.lastHurt.by : '';
  const far = [world.exposure?.owner, world.sealPuzzle?.owner].find((owner) => owner &&
    by.startsWith(owner.def.name + ' · ') && (Math.abs(owner.x - world.camera.x) > world.viewW / 2 + owner.radius ||
      Math.abs(owner.y - world.camera.y) > world.viewH / 2 + owner.radius));
  world.fatal = {
    skillReady: world.skill.state.ready && !world.pactSkillLockedCheck(),
    healBlocked: player.healBlocked,
    farFrom: gate && by === gate.owner.def.name + ' · 环门错侧' && world.stormGateSideCheck(gate, player) === null
      ? gate.owner.def.name : far?.def.name,
  };
  if (world.base('S8') > 0) {
    let n = 0;
    for (const e of world.enemiesNear(player.x, player.y, 100, world.scratch)) {
      if (e.dead || e.def.isBoss) continue;
      world.killEnemyDropFalse(e);
      n++;
    }
    world.lastStandKills = n;
    if (n > 0) {
      world.baseBonus += n * 4;
      world.texts.add(player.x, player.y - 40, `临终礼炮 ${n} 只 · +${n * 4}`, PALETTE.gold, 13);
      world.particles.ring(player.x, player.y, PALETTE.emberHot, 100, 0.6, 8);
      world.particles.burst(player.x, player.y, PALETTE.emberHot, 40, 420, { life: 0.8, size: 3 });
    }
  }
  world.deathTimer = DEATH_DURATION;
  world.hitstop = 0.2;
  world.camera.shake(0.9);
  world.audio.play('death');
  world.particles.burst(player.x, player.y, PALETTE.player, 70, 520, { life: 1.1, size: 3 });
  world.particles.burst(player.x, player.y, PALETTE.emberHot, 30, 200, { kind: 'dot', life: 1.4, size: 3, drag: 1.5 });
  world.particles.ring(player.x, player.y, PALETTE.player, 260, 0.8, 6);
}

void Projectile;
void removeWhere;
void isDeadEntity;
void updateStormGates;
