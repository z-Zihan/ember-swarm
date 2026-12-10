import {
  ARMORED_DAMAGE_MUL,
  VOLATILE_DAMAGE_MUL,
  VOLATILE_DELAY,
  VOLATILE_RADIUS,
  type Enemy,
} from '../entities/Enemy';
import type { World } from '../game/World';
import { onEnemyKilled } from './PassiveHooks';
import { endPact } from './Rewards';
import { pactDamageMul } from './Rewards';
import type { WeaponId } from '../weapons/Weapon';
import { AFFINITY_DAMAGE_MUL, isAffinityWeapon } from './BuildPrefs';
import { mix, PALETTE, TOKENS } from '../render/color';
import { EVAC_COLOR } from './Evac';
import { LEVEL_EVAC_HOLD } from './Levels';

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

/** 命中和灼烧共用扣血入口：只按实际扣掉的生命值吸血。 */
function deductHealth(world: World, enemy: Enemy, dmg: number): number {
  const hpBefore = enemy.hp;
  enemy.hp = Math.max(0, hpBefore - dmg);
  const dealt = hpBefore - enemy.hp;
  const steal = (world.player.character?.id === 'vampire' ? 0.04 : 0) + (world.player.mods.lifestealAdd ?? 0);
  if (steal > 0) world.player.hp = Math.min(world.player.maxHp, world.player.hp + dealt * steal);
  return dealt;
}

/** 对敌人造成伤害。dirX/dirY 为击退方向（单位向量），返回实扣生命。 */
export function damageEnemy(
  world: World,
  enemy: Enemy,
  baseDamage: number,
  dirX: number,
  dirY: number,
  knockback: number,
  opts?: { crit?: boolean; weapon?: WeaponId; fractional?: boolean },
): number {
  // 虚化中的幻影免疫一切伤害
  if (enemy.dead || enemy.phased) return 0;
  const blocked = shieldBlocks(world, enemy, dirX, dirY);
  const mul = (blocked && enemy.def.shield ? enemy.def.shield.mul : 1) * armorMul(enemy);
  // v1.2.0 角色擅长流派：造成伤害的武器属于角色 affinity 时 ×1.1（召唤物/炮台/光环/区域的伤害都带武器 id，同样生效）
  const affinityMul = opts?.weapon && isAffinityWeapon(world.character.affinity, opts.weapon) ? AFFINITY_DAMAGE_MUL : 1;
  // 主角专属：对特定敌人伤害修正 + 被动的伤害乘区（由 World.update 每子步算一次写入 cachedFrameMods）
  const skillMul = world.skill ? world.skill.damageMulAgainst(enemy, world) * world.skill.cachedFrameMods.damageMul : 1;
  let dmg = baseDamage * affinityMul * world.player.mods.damageMul * mul * skillMul * pactDamageMul(world) * world.baseOpeningDamageMul;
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
  // 暴击（角色 / 异变加成；opts.crit 为烫手纪念币的必暴击）
  const crit = (world.player.character?.mods.crit ?? 0) + (world.player.mods.critAdd ?? 0);
  if (opts?.crit || (crit > 0 && Math.random() < crit)) {
    dmg *= 1.6 * (world.player.mods.critDamageMul ?? 1); // v1.2 道具：暴击伤害
    // 决斗者：暴击时 20% 概率再打一次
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

  const k = knockback * (world.player.mods.knockMul ?? 1) * (1 - enemy.knockResist); // v1.2 道具：击退力度
  enemy.vx += dirX * k;
  enemy.vy += dirY * k;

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
    world.texts.addDamage(enemy, TEXT_BLOCKED, enemy.x, enemy.y - enemy.radius - 4, dmg, PALETTE.steel, 10);
    world.particles.burst(fx, fy, BLOCK_SPARK, 5, 260, { life: 0.2, size: 1.4 });
  } else if (oneShot) {
    // 秒杀：只出火花，不出数字
    world.particles.burst(enemy.x, enemy.y, '#ffffff', 3, 220, { life: 0.18, size: 1.6 });
  } else if (opts?.fractional) {
    // v1.6：区域 / 光环的持续伤害走节拍——飘字按敌人合并、不出白色命中火花
    world.texts.addDamage(enemy, TEXT_ZONE, enemy.x, enemy.y - enemy.radius - 4, dmg, PALETTE.text, 12, HOT_HIT, PALETTE.emberHot, ZONE_TEXT_WINDOW);
  } else {
    world.texts.addDamage(enemy, TEXT_HIT, enemy.x, enemy.y - enemy.radius - 4, dmg, PALETTE.text, 13, HOT_HIT, PALETTE.emberHot);
    world.particles.burst(enemy.x, enemy.y, '#ffffff', 3, 220, { life: 0.18, size: 1.6 });
    // 护盾兵被绕背/侧击：额外一簇暖色火花，提示打中了弱点
    if (enemy.def.shield) world.particles.burst(enemy.x, enemy.y, BACKSTAB_SPARK, 5, 200, { life: 0.25, size: 1.6 });
  }
  if (opts?.fractional) {
    if (world.time - world.zoneSfxAt >= ZONE_SFX_GAP) {
      world.zoneSfxAt = world.time;
      world.audio.play('hit');
    }
  } else world.audio.play('hit');

  if (enemy.hp <= 0) killEnemy(world, enemy);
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
  enemy.burnDps = Math.min(enemy.burnDps + dps, dps * BURN_MAX_STACKS);
  enemy.burnTime = duration;
}

/** 结算灼烧：每 BURN_TICK 秒跳一次伤害，不触发闪白/击退，飘字用灼烧色 */
export function tickBurn(world: World, enemy: Enemy, dt: number): void {
  if (enemy.dead || !enemy.burning) return;
  const step = Math.min(dt, enemy.burnTime);
  enemy.burnTime -= dt;
  // 虚化期间灼烧照常计时但不结算伤害
  if (!enemy.phased) enemy.burnCarry += enemy.burnDps * world.player.mods.damageMul * (world.player.mods.burnMul ?? 1) * armorMul(enemy) * step * (world.rewards.owned.has('P14') ? 1.4 : 1);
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
export function killEnemy(world: World, enemy: Enemy, dropLoot = true): void {
  if (world.skill) world.skill.onKill(world, enemy);
  if (enemy.def.isBoss) {
    world.bossesKilled++;
    // v1.1.0 关卡模式：本关第 3 个 Boss（15:00 的通关 Boss）倒地即通关——部署撤离信标，坚守成功结算「通关」
    if (world.level && world.bossesKilled >= world.level.bosses.length) {
      world.deployEvac(enemy.x, enemy.y);
      world.announce('避难所 · 撤离频道', `${enemy.def.name} 已歼灭 · ${world.level.name} 已肃清——坚守信标 ${LEVEL_EVAC_HOLD} 秒完成通关`, EVAC_COLOR, 6, '关卡肃清');
    }
    // 单挑契：任何 Boss 倒下即兑现（+80 信用点）；精英掉落钩子（烫手纪念币 / 开裂瓷釉）
    if (world.rewards.pact?.def.op === 'pactDuel') endPact(world, true);
    onEnemyKilled(world, enemy, true);
    world.onBossKilled(enemy.def.kind); // T5 维修蜂 / E1 记账
  }
  // L6 换色油：每局第一次击败精英掉幸运币（+45 信用点，不吃倍率；300 的进价约 7 局回本）
  if (!enemy.def.isBoss && (enemy.def.kind === 'elite' || enemy.affix) && !world.firstEliteKilled && world.base('L6') > 0) {
    world.firstEliteKilled = true;
    world.baseBonus += 45;
    world.texts.add(enemy.x, enemy.y - enemy.radius - 26, '幸运币 +45', '#ffd878', 13);
  }
  // 红线账本：挑战期间每 15 杀记 12 信用点
  const rs = world.rewards;
  if (rs.pact?.def.op === 'pactRedLine') { rs.pactKills++; if (rs.pactKills % (rs.pact.def.args[2] ?? 15) === 0 && rs.pactCredits < (rs.pact.def.args[4] ?? 120)) rs.pactCredits += rs.pact.def.args[3] ?? 12; }
  if (rs.pact?.def.op === 'pactOverdrive' || rs.pact?.def.op === 'pactDuel') rs.pactKills++;
  if (enemy.dead) return;
  enemy.dead = true;
  enemy.clearBurn();
  enemy.fuse = -1;
  if (!dropLoot) {
    // 自爆不算击杀，也不掉落，表现由调用方负责
    return;
  }
  world.kills++;
  world.registerKill();
  // 烫手纪念币 P13 / 开裂瓷釉 P18
  onEnemyKilled(world, enemy, enemy.def.kind === 'elite' || !!enemy.affix);
  // 合约「精英猎手」：普通精英与任意词缀精英都计入
  if (enemy.def.kind === 'elite' || enemy.affix) world.eliteKills++;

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
      world.announce('幸存者回报', '烬王已陨落。虫群……仍未停息。', PALETTE.gold, 4.5);
      if (world.boss === enemy) world.boss = null;
      break;
    case 'broodmother':
    case 'emberbrood':
      world.hitstop = Math.max(world.hitstop, 0.3);
      world.particles.burst(x, y, PALETTE.gold, 70, 650, { life: 1.3, size: 3 });
      world.particles.burst(x, y, def.color, 40, 420, { kind: 'shard', life: 1, size: 4, drag: 2.5 });
      world.particles.ring(x, y, PALETTE.gold, 480, 1, 8);
      world.announce('幸存者回报', `${def.name}倒下了，巢穴的心跳……停了。`, PALETTE.gold, 4.5);
      if (world.boss === enemy) world.boss = null;
      break;
    case 'embergod':
      // v1.0：烬神死亡 = 中章胜利（锁定 180 信用点）；外环远征继续，铰冠帝蠊死亡才撤离
      world.hitstop = Math.max(world.hitstop, 0.4);
      world.particles.burst(x, y, PALETTE.gold, 90, 700, { life: 1.5, size: 3 });
      world.particles.ring(x, y, PALETTE.gold, 560, 1, 10);
      world.midChapterWon = true;
      world.announce('幸存者回报', '烬神陨落。外环还有八位——继续吗？', PALETTE.gold, 5);
      if (world.boss === enemy) world.boss = null;
      break;
    case 'jawemperor':
      // 远征终 Boss：撤离
      world.hitstop = Math.max(world.hitstop, 0.4);
      world.particles.burst(x, y, PALETTE.gold, 100, 760, { life: 1.6, size: 3 });
      if (!world.deployEvac(x, y)) world.announce('幸存者回报', '远征结束。', PALETTE.gold, 4.5);
      if (world.boss === enemy) world.boss = null;
      break;
    default:
      // 其它 Boss（雷冠/冰骸/血侯/骸甲）：统一播报
      if (enemy.def.isBoss) {
        world.hitstop = Math.max(world.hitstop, 0.25);
        world.announce('幸存者回报', `${def.name}已被击破。虫群仍在逼近……`, PALETTE.gold, 4);
        if (world.boss === enemy) world.boss = null;
      }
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
