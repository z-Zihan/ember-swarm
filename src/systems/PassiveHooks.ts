/**
 * 被动道具 / 消耗品 / 挑战卡的「消费者」（v1.0.3，修 CC 审阅 P0-1/P0-6/P1）。
 * Rewards.ts 只定义数据；效果在这里按钩子实现，各系统在关键时刻调用：
 *   onVolley（一把武器开火后，新弹体 = 一轮）/ onPickup / onChest / onChillEnd / onEnemyKilled
 *   onSkillCast / onSkillEnd / updatePassives（每帧）
 * 文案与实现一致：凡是原 Codex 文案在当前武器库里没有对应机制的（蓄力/光束计数/地雷），
 * 已在 Rewards.ts 改成可实现且同主题的效果。
 */
import type { World } from '../game/World';
import type { Enemy } from '../entities/Enemy';
import { Projectile } from '../entities/Projectile';
import type { Weapon } from '../weapons/Weapon';
import { damageEnemy } from './Combat';
import { PALETTE } from '../render/color';
import { REWARD_BY_ID } from './Rewards';
import { CATALOG_MAP } from '../weapons/registry';

const scratch: Enemy[] = [];

/** 读道具参数（缺失时用默认值） */
function arg(id: string, i: number, d: number): number {
  return REWARD_BY_ID.get(id)?.args[i] ?? d;
}

/** 把 start..end 的弹体按 mul 复制一份（横向错开 offset），返回复制数 */
function cloneVolley(world: World, start: number, mul: number, offset: number): number {
  const end = world.projectiles.length;
  let n = 0;
  for (let i = start; i < end; i++) {
    const p = world.projectiles[i];
    if (!p || p.dead) continue;
    const a = Math.atan2(p.vy, p.vx);
    const ox = -Math.sin(a) * offset;
    const oy = Math.cos(a) * offset;
    const c = new Projectile({ x: p.x + ox, y: p.y + oy, angle: a, speed: p.speed, damage: p.damage * mul, radius: p.radius, life: p.life, pierce: p.pierce, turnRate: p.turnRate, homingAssisted: p.homingAssisted, color: p.color, visual: p.visual, knockback: p.knockback, target: p.target ?? null });
    c.echo = true;
    world.projectiles.push(c);
    n++;
  }
  return n;
}

/**
 * 开火钩子：World 在每把武器 update 前记下弹体数，update 后把新增区间交给这里。
 * 涉及：空仓铃 P04 / 三脚底座 P16 / 风向袖标 P17 / 烫手纪念币 P13 / 空白模具 P30 / 回声火柴 U11
 */
export function onVolley(world: World, weapon: Weapon, start: number): void {
  const end = world.projectiles.length;
  if (end <= start) return;
  const rs = world.rewards;
  const p = world.player;
  const primary = world.weapons[0] === weapon;
  const volley: Projectile[] = [];
  for (let i = start; i < end; i++) {
    const q = world.projectiles[i];
    if (q && !q.dead) volley.push(q);
  }
  if (volley.length === 0) return;
  // 浮游炮后坐（绘制用）
  const wi = world.weapons.indexOf(weapon);
  if (wi >= 0) world.weaponKick[wi] = 1;

  // 烫手纪念币：主武器下一轮必暴击
  if (rs.hotCoinCrit && primary) {
    rs.hotCoinCrit = false;
    for (const q of volley) q.crit = true;
    world.texts.add(p.x, p.y - 46, '烫手 · 必暴击', PALETTE.gold, 13);
  }
  // 三脚底座：站定 0.8 秒后下一轮伤害 +30%
  if (rs.owned.has('P16') && rs.steadyReady) {
    rs.steadyReady = false;
    const mul = 1 + arg('P16', 1, 30) / 100;
    for (const q of volley) q.dmgMul = (q.dmgMul ?? 1) * mul;
    world.links.witness('steady', '站稳了，三脚底座让这轮子弹更疼');
  }
  // 风向袖标：朝移动反方向射出的弹体寿命 +35%
  if (rs.owned.has('P17') && p.moving) {
    const fl = Math.hypot(p.facing.x, p.facing.y) || 1;
    const fx = p.facing.x / fl;
    const fy = p.facing.y / fl;
    const lifeMul = 1 + arg('P17', 0, 0.35);
    for (const q of volley) {
      if ((q.vx * fx + q.vy * fy) / (q.speed || 1) < -0.2) {
        q.life *= lifeMul;
        world.links.witness('backward', '朝身后打，风向袖标让子弹飞得更远');
      }
    }
  }
  // F2 加长夹具：直射 / 穿透类射程 +
  const f2 = world.base('F2');
  if (f2 > 0) {
    const cat = CATALOG_MAP.get(weapon.id);
    // 直射（bolt 原型）或穿透（手写飞弹及其进化 / 目录 pierce 修饰）；不 import Links 以免模块环
    if (cat?.archetype === 'bolt' || cat?.modifiers.includes('pierce') || weapon.id === 'missile' || weapon.id === 'missile_prime') {
      const lifeMul = 1 + 0.05 * f2;
      for (const q of volley) q.life *= lifeMul;
    }
  }
  // F3 尾针槽：初武每第 (7-r) 轮追加一枚 35% 尾针
  const f3 = world.base('F3');
  if (f3 > 0 && primary) {
    rs.tailVolleys = (rs.tailVolleys + 1) % (7 - f3);
    if (rs.tailVolleys === 0) {
      const src = volley[0];
      if (src) {
        const a = Math.atan2(src.vy, src.vx) + 0.18;
        const c = new Projectile({ x: src.x, y: src.y, angle: a, speed: src.speed, damage: src.damage * 0.35, radius: src.radius, life: src.life, pierce: src.pierce, turnRate: src.turnRate, homingAssisted: src.homingAssisted, color: '#ffd878', visual: src.visual, knockback: src.knockback, target: src.target ?? null });
        c.echo = true;
        world.projectiles.push(c);
      }
    }
  }
  // 空仓铃：只有一把武器时每第三轮重放 50%
  // 试用武器（F7）不占格，也不该让「空仓铃」失效（子涵 12-09：终审 F7 问题）
  if (rs.owned.has('P04') && world.ownedWeaponCount === 1) {
    rs.soloVolleys = (rs.soloVolleys + 1) % Math.round(arg('P04', 0, 3));
    if (rs.soloVolleys === 0) {
      cloneVolley(world, start, arg('P04', 1, 0.5), 9);
      world.texts.add(p.x, p.y - 46, '空仓铃', PALETTE.gold, 13);
    }
  }
  // 空白模具：记录的满级武器每第六轮获 50% 影印
  if (rs.owned.has('P30')) {
    if (!rs.primeWeapon && weapon.level >= 5) rs.primeWeapon = weapon.id;
    if (rs.primeWeapon === weapon.id) {
      rs.primeVolleys = (rs.primeVolleys + 1) % Math.round(arg('P30', 0, 6));
      if (rs.primeVolleys === 0) cloneVolley(world, start, arg('P30', 1, 0.5), -9);
    }
  }
  // 回声火柴：主武器下 N 轮 40% 回声
  if (rs.echoShotsLeft > 0 && primary) {
    rs.echoShotsLeft--;
    cloneVolley(world, start, 0.4, 12);
  }
}

/** 拾取钩子（每捡一枚经验）：账房夹 P06 / 铁屑磁扣 P09 / 静电围裙 P27 / 烫手纪念币 P13 */
export function onPickup(world: World, hot: boolean): number {
  const rs = world.rewards;
  const p = world.player;
  let bonus = 0;
  if (hot) {
    rs.hotCoinCrit = true;
    world.texts.add(p.x, p.y - 46, '烫手纪念币', PALETTE.gold, 13);
    world.audio.play('chest');
  } else {
    rs.pickupCount++;
    if (rs.owned.has('P06')) {
      rs.pickupStreak++;
      if (rs.pickupStreak >= arg('P06', 0, 8)) {
        rs.pickupStreak = 0;
        rs.pickupBonusNext = true;
        world.texts.add(p.x, p.y - 40, '账房夹 · 下一枚 +4', PALETTE.gold, 12);
      }
      if (rs.pickupBonusNext) {
        rs.pickupBonusNext = false;
        bonus = arg('P06', 1, 4);
      }
    }
    if (rs.owned.has('P09') && rs.pickupCount % 5 === 0) {
      // 带回附近一枚未吸附的经验
      let best: { x: number; y: number; magnet: boolean; dead: boolean } | null = null;
      let bd = arg('P09', 0, 90) ** 2;
      for (const g of world.gems) {
        if (g.magnet || g.dead) continue;
        const d = (g.x - p.x) ** 2 + (g.y - p.y) ** 2;
        if (d < bd) {
          bd = d;
          best = g;
        }
      }
      if (best) best.magnet = true;
    }
    if (rs.owned.has('P27')) rs.staticCharges = Math.min(10, rs.staticCharges + 1);
  }
  return bonus;
}

/** 宝箱钩子：回收布袋 P20（宝箱额外掉经验屑） */
export function onChest(world: World, x: number, y: number): void {
  if (!world.rewards.owned.has('P20')) return;
  world.dropXp(x, y, arg('P20', 0, 4) * 2);
}

/** 敌人冰缓结束：冷凝鞋钉 P05（周围敌人被冰缓） */
export function onChillEnd(world: World, e: Enemy): void {
  const rs = world.rewards;
  if (!rs.owned.has('P05') || rs.chillTrailCd > 0) return;
  rs.chillTrailCd = REWARD_BY_ID.get('P05')?.icd ?? 3;
  const r = arg('P05', 0, 70);
  const time = arg('P05', 1, 2.5);
  const mul = arg('P05', 2, 0.25);
  for (const o of world.enemiesNear(e.x, e.y, r, scratch)) {
    if (o === e || o.dead) continue;
    o.chillTime = Math.max(o.chillTime, time);
    o.chillMul = Math.min(o.chillMul, 1 - mul);
  }
  world.particles.ring(e.x, e.y, '#bfe8ff', r, 0.35, 3);
}

/** 击杀钩子：烫手纪念币 P13（精英掉热币）、开裂瓷釉 P18（精英碎瓷） */
export function onEnemyKilled(world: World, e: Enemy, elite: boolean): void {
  const rs = world.rewards;
  if (!elite) return;
  if (rs.owned.has('P13')) {
    const g = world.pushGem(e.x, e.y, 1);
    if (g) g.hot = arg('P13', 0, 5);
  }
  if (rs.owned.has('P18')) {
    const r = arg('P18', 0, 120);
    const dmg = Math.max(6, Math.round(e.maxHp * 0.08));
    // v1.8.0：碎瓷可以触发下一次碎瓷，每层独立保存候选，跳过已被内层击倒的目标
    for (const o of world.enemiesNear(e.x, e.y, r, [])) {
      if (o === e || o.dead || o.hp <= 0) continue;
      damageEnemy(world, o, dmg, (o.x - e.x) / r, (o.y - e.y) / r, 60);
    }
    world.particles.ring(e.x, e.y, '#e8e2d4', r, 0.4, 5);
  }
}

/** 护盾破裂：破盾铃舌 P07 + 联动 shieldBreak */
export function onShieldBreak(world: World): void {
  world.links.fire('shieldBreak', null, world.player.x, world.player.y);
  const rs = world.rewards;
  if (!rs.owned.has('P07') || rs.shieldStunCd > 0) return;
  rs.shieldStunCd = REWARD_BY_ID.get('P07')?.icd ?? 8;
  const r = arg('P07', 0, 55);
  for (const e of world.enemiesNear(world.player.x, world.player.y, r, scratch)) {
    if (e.dead || e.def.isBoss) continue;
    e.stun = Math.max(e.stun ?? 0, arg('P07', 1, 0.8));
  }
  world.particles.ring(world.player.x, world.player.y, PALETTE.steel, r, 0.4, 4);
}

/** 主动技能使用后：换班哨 P21（僚机立刻攻击一次） */
export function onSkillCast(world: World): void {
  const rs = world.rewards;
  const hasP21 = rs.owned.has('P21');
  if (!hasP21 && world.base('A4') === 0) return;
  if (hasP21 && rs.summonAttackCd > 0) { if (world.base('A4') > 0) world.rewards.phaseLeft = Math.max(world.rewards.phaseLeft, 0.3 * world.base('A4')); return; }
  // A4 灰影墙：技能使用后短暂穿身（不需要持有 P21）
  const a4 = world.base('A4');
  if (a4 > 0) world.rewards.phaseLeft = Math.max(world.rewards.phaseLeft, 0.3 * a4);
  if (!hasP21) return;
  rs.summonAttackCd = REWARD_BY_ID.get('P21')?.icd ?? 5;
  const dmg = Math.max(8, world.skill.averageWeaponDps(world) * 0.5);
  for (const m of world.skill.passive.minions) {
    const t = world.nearestEnemies(m.x, m.y, 280, 1, scratch)[0];
    if (!t) continue;
    damageEnemy(world, t, dmg, (t.x - m.x) / 280, (t.y - m.y) / 280, 40);
    world.particles.burst(t.x, t.y, m.color, 5, 180, { life: 0.25 });
  }
}

/** 主动技能结束：影印胶卷 P25（原地复现一段伤害） */
export function onSkillEnd(world: World, wasActive: boolean): void {
  const rs = world.rewards;
  if (!wasActive || !rs.owned.has('P25') || rs.skillEchoCd > 0) return;
  rs.skillEchoCd = REWARD_BY_ID.get('P25')?.icd ?? 12;
  const dmg = Math.max(6, world.skill.averageWeaponDps(world) * 0.6);
  const p = world.player;
  const r = 170;
  for (const e of world.enemiesNear(p.x, p.y, r, scratch)) {
    if (e.dead) continue;
    damageEnemy(world, e, dmg, (e.x - p.x) / r, (e.y - p.y) / r, 50);
  }
  world.particles.ring(p.x, p.y, PALETTE.gold, r, 0.5, 6);
  world.texts.add(p.x, p.y - 50, '影印胶卷', PALETTE.gold, 13);
}

/** 回程命中：回程票 P01（返还该武器基础冷却的一部分）。weapon 需暴露 cooldown / baseCooldown */
export function refundOnReturn(world: World, weapon: Weapon, baseCooldown: number): void {
  if (!world.rewards.owned.has('P01')) return;
  const w = weapon as unknown as { cooldown?: number };
  if (typeof w.cooldown === 'number') w.cooldown = Math.max(0, w.cooldown - baseCooldown * arg('P01', 0, 0.12));
}

/** 脉冲恰好命中一个敌人：脉搏校准器 P26 */
export function refundOnSoloNova(world: World, weapon: Weapon, baseCooldown: number): void {
  if (!world.rewards.owned.has('P26')) return;
  const w = weapon as unknown as { cooldown?: number };
  if (typeof w.cooldown === 'number') w.cooldown = Math.max(0, w.cooldown - baseCooldown * arg('P26', 0, 0.25));
}

/** 施加冰缓（统一入口，灰烬病历 P11：满血敌人首个异常时间翻倍） */
export function chillEnemy(world: World, e: Enemy, time: number, mul: number): void {
  let t = time;
  if (world.rewards.owned.has('P11') && e.hp >= e.maxHp && !e.statusFirstDone) {
    e.statusFirstDone = true;
    t *= 2;
  }
  e.chillTime = Math.max(e.chillTime, t);
  if (mul < 1) e.chillMul = Math.min(e.chillMul, mul);
}

/** 每帧推进的被动效果（由 updateRewards 调用） */
export function updatePassives(dt: number, w: World): void {
  const rs = w.rewards;
  const p = w.player;
  // 各类内置 CD
  rs.chillTrailCd = Math.max(0, rs.chillTrailCd - dt);
  rs.shieldStunCd = Math.max(0, rs.shieldStunCd - dt);
  rs.summonAttackCd = Math.max(0, rs.summonAttackCd - dt);
  rs.skillEchoCd = Math.max(0, rs.skillEchoCd - dt);
  rs.phaseCd = Math.max(0, rs.phaseCd - dt);
  // 三脚底座：站定计时
  if (rs.owned.has('P16')) {
    if (p.moving) rs.steadyTime = 0;
    else {
      rs.steadyTime += dt;
      if (rs.steadyTime >= arg('P16', 0, 0.8)) rs.steadyReady = true;
    }
  }
  // 折角地图：走满距离在脚下留焦土
  if (rs.owned.has('P02')) {
    const need = arg('P02', 0, 300);
    if (rs.zoneEchoCharge >= need) {
      rs.zoneEchoCharge -= need;
      w.emberPatches.push({ x: p.x, y: p.y, r: 70, life: arg('P02', 1, 4), tick: 0 });
      w.texts.add(p.x, p.y - 40, '折角地图', PALETTE.burn, 12);
    }
  }
  // 补锅片：治疗溢出转盾
  if (rs.owned.has('P22') && p.healOverflow > 0) {
    p.shield = Math.min(arg('P22', 0, 12), Math.max(p.shield ?? 0, (p.shield ?? 0) + Math.floor(p.healOverflow * 0.5)));
  }
  p.healOverflow = 0;
  // 合页背心：生命首次低于 35% 轨道收紧
  if (rs.owned.has('P28') && !rs.lowHpUsed && p.hp < p.maxHp * arg('P28', 0, 0.35)) {
    rs.lowHpUsed = true;
    rs.orbitTightenLeft = arg('P28', 3, 6);
    w.texts.add(p.x, p.y - 50, '合页背心', PALETTE.gold, 14);
    w.particles.ring(p.x, p.y, PALETTE.gold, 90, 0.4, 4);
  }
  if (rs.orbitTightenLeft > 0) rs.orbitTightenLeft = Math.max(0, rs.orbitTightenLeft - dt);
  // 折返脚跟：急转反向 → 穿身
  if (rs.owned.has('P15') && p.moving && rs.phaseCd <= 0) {
    const fl = Math.hypot(p.facing.x, p.facing.y) || 1;
    const fx = p.facing.x / fl;
    const fy = p.facing.y / fl;
    if (rs.lastFx !== 0 || rs.lastFy !== 0) {
      const dot = fx * rs.lastFx + fy * rs.lastFy;
      // 夹角 ≥ 135° 视为急转反向
      if (dot < -0.7 && rs.wasMoving) {
        rs.phaseLeft = arg('P15', 1, 0.5);
        rs.phaseCd = REWARD_BY_ID.get('P15')?.icd ?? 6;
        w.texts.add(p.x, p.y - 40, '折返', PALETTE.steel, 12);
      }
    }
    rs.lastFx = fx;
    rs.lastFy = fy;
  }
  rs.wasMoving = p.moving;
  if (rs.phaseLeft > 0) {
    rs.phaseLeft = Math.max(0, rs.phaseLeft - dt);
    if (Math.random() < 0.5) w.particles.burst(p.x, p.y, '#cfd6dc', 1, 30, { kind: 'dot', life: 0.3, size: 2 });
  }
}
