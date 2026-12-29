import {
  ARMORED_DAMAGE_MUL,
  VOLATILE_DAMAGE_MUL,
  VOLATILE_DELAY,
  VOLATILE_RADIUS,
  type Enemy,
} from '../entities/Enemy';
import { MUTATION_CATALOG_BY_ID } from './MutationCatalog';
import type { World } from '../game/World';
import { onEnemyKilled } from './PassiveHooks';
import { endPact, pactDamageMul } from './Rewards';
import type { WeaponId } from '../weapons/Weapon';
import { AFFINITY_DAMAGE_MUL, isAffinityWeapon } from './BuildPrefs';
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

/** 护盾格挡的火花色（冷钢白），与背后受击的暖色火花区分 */
const BLOCK_SPARK = '#dfe9f2';
/** 护盾兵背后受击的火花色 */
const BACKSTAB_SPARK = '#ff8a4a';

/** 伤害飘字的合并通道：同一敌人同通道 0.1s 内的伤害合并为一条累加显示 */
const TEXT_HIT = 0;
const TEXT_BLOCKED = 1;
const TEXT_BURN = 2;
/** v1.6 区域 / 光环的持续伤害：按节拍合并（同一敌人 0.45 秒内累加成一条），不再每凑满 1 点就跳一个数 */
const TEXT_ZONE = 3;
const ZONE_TEXT_WINDOW = 0.45;
/** 区域伤害的命中音效最多这么久响一次（原来每个敌人凑满 1 点都响，圈里怪越多越吵） */
const ZONE_SFX_GAP = 0.18;
/** 命中飘字的重击高亮阈值（累计伤害达到即用高亮色） */
const HOT_HIT = 30;

/** 受伤倍率：坚甲词缀减伤 × 尖叫者硬直易伤（灼烧同样生效） */
function armorMul(enemy: Enemy): number {
  const armor = enemy.affix?.id === 'armored' ? ARMORED_DAMAGE_MUL : 1;
  const scream = enemy.def.scream;
  return scream && enemy.staggered ? armor * scream.staggerDamageMul : armor;
}

/**
 * 护盾判定：攻击来向落在正面 halfArc 以内即被格挡。
 * 来向优先取击退方向的反向（投射物飞行方向）；无方向的范围伤害以玩家位置为来源。
 */
function shieldBlocks(world: World, enemy: Enemy, dirX: number, dirY: number): boolean {
  const shield = enemy.def.shield;
  if (!shield) return false;
  let ax = -dirX;
  let ay = -dirY;
  if (ax * ax + ay * ay < 0.01) {
    ax = world.player.x - enemy.x;
    ay = world.player.y - enemy.y;
  }
  const len = Math.hypot(ax, ay) || 1;
  return (ax * Math.cos(enemy.angle) + ay * Math.sin(enemy.angle)) / len > Math.cos(shield.halfArc);
}

// v1.8.0：血月只限制协议那一份。按模拟时间保留最近一秒的实回量，群攻同一刻只记一笔
export class BloodMoonDrain {
  readonly rate = MUTATION_CATALOG_BY_ID.get('bloodMoon')!.effects.playerLifestealAdd!;
  private readonly heals: { at: number; hp: number }[] = [];
  private used = 0;

  apply(world: World, dealt: number): void {
    const now = world.time;
    while (this.heals.length && this.heals[0]!.at <= now - 1 + 1e-9) {
      this.used -= this.heals.shift()!.hp;
    }
    if (this.used >= 2 || world.player.hp >= world.player.maxHp) return;
    const hp = world.player.heal(Math.min(2 - this.used, dealt * this.rate), true);
    if (hp <= 0) return;
    this.used += hp;
    const last = this.heals[this.heals.length - 1];
    if (last?.at === now) last.hp += hp;
    else this.heals.push({ at: now, hp });
  }
}

/** 命中和灼烧共用扣血入口：只按实际扣掉的生命值吸血。 */
function deductHealth(world: World, enemy: Enemy, dmg: number): number {
  const hpBefore = enemy.hp;
  enemy.hp = Math.max(0, hpBefore - dmg);
  const dealt = hpBefore - enemy.hp;
  const steal = (world.player.character?.id === 'vampire' ? 0.04 : 0) + (world.player.mods.lifestealAdd ?? 0) - (world.bloodMoonDrain?.rate ?? 0);
  // v1.8.0：直击与灼烧吸血同样受单挑契约束
  if (steal > 0) world.player.heal(dealt * steal, true);
  world.bloodMoonDrain?.apply(world, dealt);
  return dealt;
}

// v1.8.0：范围查询后可能先有碎瓷等连锁击杀，结算每一击前按当前状态复核
export function canHitEnemy(enemy: Enemy): boolean {
  return !(enemy.dead || enemy.hp <= 0 || enemy.phased);
}

/** 对敌人造成伤害。dirX/dirY 为击退方向（单位向量），返回实扣生命。 */
export function damageEnemy(
  world: World,
  enemy: Enemy,
  baseDamage: number,
  dirX: number,
  dirY: number,
  knockback: number,
  opts?: { crit?: boolean; weapon?: WeaponId; fractional?: boolean; bypassShield?: boolean },
): number {
  // 虚化中的幻影免疫一切伤害
  if (!canHitEnemy(enemy)) return 0;
  const blocked = !opts?.bypassShield && shieldBlocks(world, enemy, dirX, dirY);
  const mul = (blocked && enemy.def.shield ? enemy.def.shield.mul : 1) * armorMul(enemy);
  // v1.2.0 角色擅长流派：造成伤害的武器属于角色 affinity 时 ×1.1（召唤物/炮台/光环/区域的伤害都带武器 id，同样生效）
  const affinityMul = opts?.weapon && isAffinityWeapon(world.character.affinity, opts.weapon) ? AFFINITY_DAMAGE_MUL : 1;
  // 主角专属：对特定敌人伤害修正 + 被动的伤害乘区（由 World.update 每子步算一次写入 cachedFrameMods）
  const skillMul = world.skill ? world.skill.damageMulAgainst(enemy, world) * world.skill.cachedFrameMods.damageMul : 1;
  let dmg = baseDamage * affinityMul * world.player.mods.damageMul * mul * skillMul * pactDamageMul(world, enemy) * world.baseOpeningDamageMul;
  // 标记粉：首次命中 +50%
  if ((enemy as Enemy & { marked?: number }).marked) { dmg *= 1 + ((enemy as Enemy & { markBonus?: number }).markBonus ?? 0.5); (enemy as Enemy & { marked?: number }).marked = 0; }
  // 蜂蜡保险 P03：每场 Boss 首次受伤封顶为 4
  if (enemy.def.isBoss && world.rewards.owned.has('P03') && !enemy.waxDone) {
    enemy.waxDone = true;
    if (dmg > 4) {
      dmg = 4;
      world.texts.add(enemy.x, enemy.y - enemy.radius - 22, '蜂蜡保险', PALETTE.gold, 13);
    }
  }
  // 暴击（角色 / 异变 / 刺客匿踪加成；opts.crit 为烫手纪念币或镜面反击的必暴击）
  const vanishCrit = world.skill && world.skill.passive.vanishLeft > 0 ? 0.35 : 0;
  const crit = (world.player.character?.mods.crit ?? 0) + (world.player.mods.critAdd ?? 0) + vanishCrit;
  // v1.8.0：复用本次判定给画面标出暴击，不能按伤害大小猜测。
  const critical = opts?.crit || (crit > 0 && Math.random() < crit);
  if (critical) {
    dmg *= 1.6 * (world.player.mods.critDamageMul ?? 1); // v1.2 道具：暴击伤害
    // v1.8.0：决斗者暴击时有两成机会伤害再翻倍，仍算一次命中
    if (world.character.passiveKey === 'critChain' && world.character.id === 'duelist' && Math.random() < 0.2) {
      dmg *= 2;
    }
  }
  if (opts?.fractional) {
    // v1.2.0（CC 试玩）：区域/光环每帧伤害 <1 时被托底成 1，实际伤害是预算的 3~6 倍且随帧率变化；
    // 按敌人累计小数，凑满 1 点才结算（击退为 0 的持续伤害路径使用）
    enemy.fracDmg = (enemy.fracDmg ?? 0) + dmg;
    const whole = Math.floor(enemy.fracDmg + 1e-9);
    enemy.fracDmg -= whole;
    if (whole <= 0) return 0;
    dmg = whole;
  } else dmg = Math.max(1, Math.round(dmg));
  const hpBefore = enemy.hp;
  const dealt = deductHealth(world, enemy, dmg);
  // v1.6.2（子涵：秒杀就不要展示具体的伤害了）：满血的怪被一下打死时不跳伤害数字（Boss 除外）
  const oneShot = enemy.hp <= 0 && !enemy.isBoss && hpBefore >= enemy.maxHp - 1e-6;
  // 自愈型：受伤后进入压制期，期间不回血
  if (enemy.def.regen) enemy.regenHold = enemy.def.regen.delay;
  enemy.flash = 0.1;

  // 统一归一化击退方向（防御 SkillSystem/Links 传入未归一化坐标差导致万级像素弹飞）
  const dLen = Math.hypot(dirX, dirY);
  const ndx = dLen > 1e-6 ? dirX / dLen : 0;
  const ndy = dLen > 1e-6 ? dirY / dLen : 0;
  const k = knockback * (world.player.mods.knockMul ?? 1) * (1 - enemy.knockResist); // v1.2 道具：击退力度
  enemy.vx += ndx * k;
  enemy.vy += ndy * k;

  // 尖叫者蓄力中：单次重伤或被击退即打断（霜牙减速的打断在 World.updateScreamer 中判定）
  const scream = enemy.def.scream;
  if (scream && enemy.screamPhase === 'channel' && enemy.hp > 0 && (dmg >= scream.interruptDamage || k >= scream.interruptKnockback)) {
    world.interruptScream(enemy);
  }

  if (blocked) {
    // 格挡：盾面迸出冷白火花，飘字缩小发灰
    enemy.blockFlash = 0.15;
    const fx = enemy.x + Math.cos(enemy.angle) * enemy.radius * 1.1;
    const fy = enemy.y + Math.sin(enemy.angle) * enemy.radius * 1.1;
    world.texts.addDamage(enemy, TEXT_BLOCKED, enemy.x, enemy.y - enemy.radius - 4, dmg, PALETTE.steel, 10, undefined, undefined, undefined, critical);
    world.particles.burst(fx, fy, BLOCK_SPARK, 5, 260, { friendly: !critical, life: 0.2, size: 1.4 });
  } else if (oneShot) {
    // 秒杀：只出火花，不出数字
    world.particles.burst(enemy.x, enemy.y, '#ffffff', 3, 220, { friendly: !critical, life: 0.18, size: 1.6 });
  } else if (opts?.fractional) {
    // v1.6：区域 / 光环的持续伤害走节拍——飘字按敌人合并、不出白色命中火花
    world.texts.addDamage(enemy, TEXT_ZONE, enemy.x, enemy.y - enemy.radius - 4, dmg, PALETTE.text, 12, HOT_HIT, PALETTE.emberHot, ZONE_TEXT_WINDOW, critical);
  } else {
    world.texts.addDamage(enemy, TEXT_HIT, enemy.x, enemy.y - enemy.radius - 4, dmg, PALETTE.text, 13, HOT_HIT, PALETTE.emberHot, undefined, critical);
    world.particles.burst(enemy.x, enemy.y, '#ffffff', 3, 220, { friendly: !critical, life: 0.18, size: 1.6 });
    // 护盾兵被绕背/侧击：额外一簇暖色火花，提示打中了弱点
    if (enemy.def.shield) world.particles.burst(enemy.x, enemy.y, BACKSTAB_SPARK, 5, 200, { friendly: !critical, life: 0.25, size: 1.6 });
  }
  if (opts?.fractional) {
    if (world.time - world.zoneSfxAt >= ZONE_SFX_GAP) {
      world.zoneSfxAt = world.time;
      world.audio.play('hit');
    }
  } else world.audio.play('hit');

  if (enemy.hp <= 0) killEnemy(world, enemy, true, critical);
  return dealt;
}

/**
 * 施加灼烧：叠加一层 DPS（不超过上限）并刷新持续时间。
 * baseDamage 为未乘伤害倍率（mods.damageMul）的命中伤害，跳伤时再统一乘倍率。
 */
export function applyBurn(enemy: Enemy, baseDamage: number, world?: World): void {
  if (enemy.dead || enemy.phased) return;
  // 灰烬病历 P11：对满血敌人的首个异常持续时间翻倍
  let duration = BURN_DURATION;
  if (world && world.rewards.owned.has('P11') && enemy.hp >= enemy.maxHp && !enemy.statusFirstDone) {
    enemy.statusFirstDone = true;
    duration *= 2;
  }
  const dps = baseDamage * BURN_RATIO;
  if (!enemy.burning) enemy.burnTick = BURN_TICK;
  // 保底取高、叠层封顶：低 DPS 速射火武绝不把已有高额灼烧砸低
  const stacked = Math.max(enemy.burnDps + dps * 0.5, dps);
  enemy.burnDps = Math.min(stacked, Math.max(enemy.burnDps, dps) * BURN_MAX_STACKS);
  enemy.burnTime = duration;
}

/** 结算灼烧：每 BURN_TICK 秒跳一次伤害，不触发闪白/击退，飘字用灼烧色 */
export function tickBurn(world: World, enemy: Enemy, dt: number): void {
  if (enemy.dead || !enemy.burning) return;
  const step = Math.min(dt, enemy.burnTime);
  enemy.burnTime -= dt;
  // 虚化期间灼烧照常计时但不结算伤害
  if (!enemy.phased) enemy.burnCarry += enemy.burnDps * pactDamageMul(world, enemy, true) * world.player.mods.damageMul * (world.player.mods.burnMul ?? 1) * armorMul(enemy) * step * (world.rewards.owned.has('P14') ? 1.4 : 1);
  enemy.burnTick -= dt;
  if (enemy.burnTick <= 0 || enemy.burnTime <= 0) {
    enemy.burnTick = BURN_TICK;
    const dmg = Math.floor(enemy.burnCarry);
    if (dmg >= 1) {
      enemy.burnCarry -= dmg;
      deductHealth(world, enemy, dmg);
      world.texts.addDamage(enemy, TEXT_BURN, enemy.x, enemy.y - enemy.radius - 4, dmg, PALETTE.burn, 11);
      if (enemy.hp <= 0) {
        killEnemy(world, enemy);
        return;
      }
    }
  }
  if (enemy.burnTime <= 0) enemy.clearBurn();
}

/** 击杀敌人。dropLoot=false 时不掉经验/宝箱（如自爆蛹自爆） */
export function killEnemy(world: World, enemy: Enemy, dropLoot = true, critical = false): void {
  // v1.8.0：雷役电弧和碎瓷会同步触发下一次击杀，先锁定死亡再发放任何奖励
  if (enemy.dead) return;
  const wasBurning = enemy.burning;
  enemy.dead = true;
  enemy.clearBurn();
  enemy.fuse = -1;
  if (enemy.def.isBoss) {
    world.onBossKilled(enemy);
    // v1.8.0：只认签下的关主，不受血条切换及连锁击破顺序影响
    if (world.rewards.pact?.target === enemy) endPact(world, true);
  }
  if (!dropLoot) {
    // 自爆与临终礼炮不算击杀，不触发击杀被动、不掉落也不发幸运币
    return;
  }
  world.skill.onKill(world, enemy, wasBurning);
  // L6 换色油：每局第一次真正击败精英掉幸运币（+45 信用点，不吃倍率）
  if (!enemy.def.isBoss && (enemy.def.kind === 'elite' || enemy.affix) && !world.firstEliteKilled && world.base('L6') > 0) {
    world.firstEliteKilled = true;
    world.baseBonus += 45;
    world.texts.add(enemy.x, enemy.y - enemy.radius - 26, '幸运币 +45', '#ffd878', 13);
  }
  // v1.8.0：两种挑战都只记实际击杀，排除自爆和临终礼炮。
  // 红线账本：挑战期间每 15 杀记 12 信用点（红线账本单独记入 redLineCredits）
  const rs = world.rewards;
  if (rs.pact?.def.op === 'pactRedLine') {
    rs.pactKills++;
    if (rs.pactKills % (rs.pact.def.args[2] ?? 15) === 0 && rs.redLineCredits < (rs.pact.def.args[4] ?? 120)) {
      rs.redLineCredits += rs.pact.def.args[3] ?? 12;
    }
  }
  if (rs.pact?.def.op === 'pactOverdrive') rs.pactKills++;
  world.kills++;
  world.registerKill();
  // 烫手纪念币 P13 / 开裂瓷釉 P18
  onEnemyKilled(world, enemy, enemy.isBoss || enemy.def.kind === 'elite' || !!enemy.affix);
  // 合约「精英猎手」：普通精英与任意词缀精英都计入
  if (enemy.def.kind === 'elite' || enemy.affix) world.eliteKills++;

  const { x, y, radius } = enemy;
  const def = enemy.def;
  const scale = radius / 10;

  // 爆裂：火花 + 余烬点 + 冲击环
  world.particles.burst(x, y, def.color, Math.round(8 + scale * 6), 260 + scale * 40, { friendly: !critical, life: 0.5 });
  world.particles.burst(x, y, PALETTE.emberHot, Math.round(3 + scale * 3), 120, { friendly: !critical, kind: 'dot', life: 0.7, size: 2.5, drag: 2 });
  world.particles.ring(x, y, def.color, radius * 2.4, 0.3, 2 + scale, !critical);
  // 碎裂：体色亮/暗两种碎片翻滚飞散
  emitShards(world, x, y, def.color, scale);

  world.camera.shake(def.killShake);
  world.audio.play('kill');

  const affix = enemy.affix;
  if (affix) {
    world.texts.add(x, y - radius - 14, `${affix.name}精英 · 击破`, affix.color, 14);
    // 爆炸词缀：死后橙红脉冲预警，0.8s 后自爆
    if (affix.id === 'volatile') {
      world.armBlast(x, y, VOLATILE_RADIUS, enemy.damage * VOLATILE_DAMAGE_MUL, VOLATILE_DELAY, affix.color);
    }
  }
  if (def.split) world.splitEnemy(enemy);
  if (def.puddle) world.addPuddle(x, y, def.puddle);

  // 烬之母：经验炸成一圈宝石 + 大宝箱；波次事件（血月潮/精英突袭）放大掉落
  const brood = def.kind === 'broodmother';
  const xp = enemy.xp * world.events.lootMul(enemy);
  if (brood) world.dropGemRing(x, y, xp);
  else world.dropXp(x, y, xp);
  if (def.dropsChest && Math.random() < (world.difficulty.chestChanceMul ?? 1)) world.spawnChest(x, y, brood);

  switch (def.kind) {
    case 'elite':
      world.hitstop = Math.max(world.hitstop, 0.05);
      break;
    case 'boss':
      world.hitstop = Math.max(world.hitstop, 0.25);
      world.particles.burst(x, y, PALETTE.gold, 60, 600, { life: 1.2, size: 3 });
      world.particles.ring(x, y, PALETTE.gold, 420, 0.9, 8);
      break;
    case 'broodmother':
    case 'emberbrood':
      world.hitstop = Math.max(world.hitstop, 0.3);
      world.particles.burst(x, y, PALETTE.gold, 70, 650, { life: 1.3, size: 3 });
      world.particles.burst(x, y, def.color, 40, 420, { kind: 'shard', life: 1, size: 4, drag: 2.5 });
      world.particles.ring(x, y, PALETTE.gold, 480, 1, 8);
      break;
    case 'embergod':
      world.hitstop = Math.max(world.hitstop, 0.4);
      world.particles.burst(x, y, PALETTE.gold, 90, 700, { life: 1.5, size: 3 });
      world.particles.ring(x, y, PALETTE.gold, 560, 1, 10);
      break;
    case 'jawemperor':
      world.hitstop = Math.max(world.hitstop, 0.4);
      world.particles.burst(x, y, PALETTE.gold, 100, 760, { life: 1.6, size: 3 });
      break;
    default:
      if (enemy.def.isBoss) world.hitstop = Math.max(world.hitstop, 0.25);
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
