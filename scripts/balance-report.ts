/**
 * 平衡性核对脚本：`npx tsx scripts/balance-report.ts`
 * 输出：
 *  1. 13 个武器原型 × 5 稀有度的 Lv1 / Lv5 实测口径单体 DPS 表与极值比；
 *  2. 10 把手写武器的 Lv1 / Lv5 单体 DPS；
 *  3. 25 关 Boss 在普通 / 困难 / 噩梦难度下的实际生成血量表。
 */
import { CATALOG_MAP } from '../src/weapons/registry';
import type { Archetype } from '../src/weapons/catalog/GenericWeapon';
import type { Rarity } from '../src/weapons/catalog/balance';
import { MISSILE_STATS } from '../src/weapons/MagicMissile';
import { ORBIT_STATS } from '../src/weapons/OrbitBlades';
import { NOVA_STATS } from '../src/weapons/Nova';
import { ARC_STATS } from '../src/weapons/ChainArc';
import { FLAME_STATS } from '../src/weapons/Flamethrower';
import { GRENADE_STATS } from '../src/weapons/Grenade';
import { BOOMERANG_STATS } from '../src/weapons/Boomerang';
import { FROST_STATS } from '../src/weapons/Frost';
import { WOLF_STATS } from '../src/weapons/SpiritWolf';
import { THORNS_STATS } from '../src/weapons/Thorns';
import { LEVELS, DIFFICULTIES, levelScaling } from '../src/systems/Levels';
import { BOSSES } from '../src/systems/Bosses';
import { applyDifficultyTier, NO_MUTATION } from '../src/systems/Mutations';
import { CONFIG } from '../src/game/config';

const ARCHS: readonly Archetype[] = [
  'bolt', 'missile', 'orbit', 'nova', 'chain', 'beam',
  'zone', 'lob', 'boomerang', 'summon', 'turret', 'aura', 'burst',
];
const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

/** 按 GenericWeapon.ts 实际物理结算口径计算单把目录武器对单体的理论实测 DPS */
function measuredSingleTargetDps(
  spec: {
    archetype: Archetype;
    stats: { damage: readonly number[]; cooldown: readonly number[]; count: readonly number[]; duration: readonly number[] };
    speed?: number;
    tick?: number;
    volleyGap?: number;
  },
  lv: number,
  missileFocusSingle: boolean,
): number {
  const idx = Math.min(lv, spec.stats.damage.length) - 1;
  const dmg = spec.stats.damage[idx] ?? 0;
  const cd = spec.stats.cooldown[idx] ?? 1;
  const cnt = Math.max(1, Math.round(spec.stats.count[idx] ?? 1));
  const dur = spec.stats.duration[idx] ?? 1;
  switch (spec.archetype) {
    case 'bolt':
      // 每轮向最近敌人连发 cnt 枚
      return (dmg * cnt) / cd;
    case 'missile':
      // 对单体：若复用锁定则 cnt 枚均飞向 Boss；否则仅射 1 枚
      return (dmg * (missileFocusSingle ? cnt : 1)) / cd;
    case 'orbit': {
      // cnt 颗球以角速度 speed rad/s 旋转，单球周期受 0.35s 单球冷却下限约束
      const speed = spec.speed ?? 3;
      const period = Math.max(0.35, (Math.PI * 2) / speed);
      return (dmg * cnt) / period;
    }
    case 'nova':
    case 'lob':
    case 'burst':
    case 'chain':
      // 单体每次触发命中 1 次
      return dmg / cd;
    case 'boomerang':
      // 去程 + 回程各 1 次
      return (dmg * 2) / cd;
    case 'beam':
      return dmg / (spec.tick ?? 0.12);
    case 'aura':
      return dmg / (spec.tick ?? 0.5);
    case 'zone':
      return (dmg * 2 * dur) / cd;
    case 'summon':
      return (dmg * cnt) / 0.5;
    case 'turret':
      return (dmg * 0.9 * Math.min(cnt, dur / cd)) / 0.9;
  }
}

// 检测 GenericWeapon 源码中 missile 是否会复用目标（供报告准确反映当前代码物理行为）
import fs from 'node:fs';
const gwSrc = fs.readFileSync(new URL('../src/weapons/catalog/GenericWeapon.ts', import.meta.url), 'utf8');
const missileReusesTarget = gwSrc.includes('targets[i % targets.length]');
const enemiesSrc = fs.readFileSync(new URL('../src/game/world/enemies.ts', import.meta.url), 'utf8');
const bossAvoidsEnemyHpMul = /def\.isBoss\s*\?\s*hpMul\s*\*\s*d\.bossHpMul\s*\*\s*dualBossMul/.test(enemiesSrc)
  || enemiesSrc.includes('def.isBoss ? hpMul * d.bossHpMul * dualBossMul : hpMul * d.enemyHpMul');

function printDpsTable(lv: number): void {
  console.log(`\n==================== 13 原型 × 5 稀有度 实测单体 DPS (Lv${lv}) ====================`);
  const header = '原型'.padEnd(11) + RARITIES.map((r) => r.padStart(10)).join('') + '   [common min~max]';
  console.log(header);
  console.log('-'.repeat(header.length + 10));
  const commonMeans: { arch: string; mean: number }[] = [];
  const allByRarity = new Map<Rarity, number[]>();
  for (const r of RARITIES) allByRarity.set(r, []);

  for (const arch of ARCHS) {
    const cells: string[] = [];
    let cMin = Infinity;
    let cMax = -Infinity;
    for (const r of RARITIES) {
      const list = [...CATALOG_MAP.values()].filter((w) => w.archetype === arch && w.rarity === r);
      const vals = list.map((w) => measuredSingleTargetDps(w, lv, missileReusesTarget));
      if (!vals.length) {
        cells.push('-'.padStart(10));
        continue;
      }
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      allByRarity.get(r)!.push(mean);
      cells.push(mean.toFixed(1).padStart(10));
      if (r === 'common') {
        commonMeans.push({ arch, mean });
        cMin = Math.min(...vals);
        cMax = Math.max(...vals);
      }
    }
    const rangeStr = Number.isFinite(cMin) ? `   [${cMin.toFixed(1)} ~ ${cMax.toFixed(1)}]` : '';
    console.log(arch.padEnd(11) + cells.join('') + rangeStr);
  }
  console.log('-'.repeat(header.length + 10));
  for (const r of RARITIES) {
    const arr = allByRarity.get(r)!;
    const min = Math.min(...arr);
    const max = Math.max(...arr);
    const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
    console.log(`  ${r.padEnd(10)} 原型均值范围: ${min.toFixed(1)} ~ ${max.toFixed(1)} (极值比 ${(max / min).toFixed(2)}×, 全原型均值 ${avg.toFixed(1)})`);
  }
}

printDpsTable(1);
printDpsTable(5);
console.log('\n连锁类群体额外收益（五级，跳满且每跳命中不同目标，不计首击）：');
for (const w of CATALOG_MAP.values()) {
  if (w.archetype !== 'chain') continue;
  const cnt = w.stats.count[4] ?? 1;
  const single = measuredSingleTargetDps(w, 5, true);
  let extra = 0;
  for (let hop = 1; hop < cnt; hop++) extra += single * (w.chainFall ?? 0.85) ** hop;
  console.log(`${w.id}：单体 ${single.toFixed(1)}，群体额外 +${extra.toFixed(1)} DPS`);
}

console.log('\n==================== 10 把手写武器 单体 DPS (Lv1 / Lv5) ====================');
const legacyRows: [string, number, number][] = [
  ['missile (余烬飞弹)', (MISSILE_STATS.damage[0]! * MISSILE_STATS.count[0]!) / MISSILE_STATS.cooldown[0]!, (MISSILE_STATS.damage[4]! * MISSILE_STATS.count[4]!) / MISSILE_STATS.cooldown[4]!],
  ['orbit (环绕刃)', (ORBIT_STATS.damage[0]! * ORBIT_STATS.count[0]!) / ((Math.PI * 2) / ORBIT_STATS.spin[0]!), (ORBIT_STATS.damage[4]! * ORBIT_STATS.count[4]!) / ((Math.PI * 2) / ORBIT_STATS.spin[4]!)],
  ['nova (烬灭新星)', NOVA_STATS.damage[0]! / NOVA_STATS.cooldown[0]!, NOVA_STATS.damage[4]! / NOVA_STATS.cooldown[4]!],
  ['arc (震荡电弧)', ARC_STATS.damage[0]! / ARC_STATS.cooldown[0]!, ARC_STATS.damage[4]! / ARC_STATS.cooldown[4]!],
  ['flamethrower (烬火喷射)', FLAME_STATS.damage[0]! / FLAME_STATS.interval[0]!, FLAME_STATS.damage[4]! / FLAME_STATS.interval[4]!],
  ['grenade (破片榴弹)', GRENADE_STATS.damage[0]! / 2.4, GRENADE_STATS.damage[4]! / 2.4],
  ['boomerang (烬木回旋镖)', (BOOMERANG_STATS.damage[0]! * 2) / BOOMERANG_STATS.cooldown[0]!, (BOOMERANG_STATS.damage[4]! * 2) / BOOMERANG_STATS.cooldown[4]!],
  ['frost (霜牙)', FROST_STATS.damage[0]! / FROST_STATS.cooldown[0]!, FROST_STATS.damage[4]! / FROST_STATS.cooldown[4]!],
  ['wolf (烬狼)', (WOLF_STATS.damage[0]! * WOLF_STATS.count[0]!) / WOLF_STATS.bite[0]!, (WOLF_STATS.damage[4]! * WOLF_STATS.count[4]!) / WOLF_STATS.bite[4]!],
  ['thorns (荆棘领域)', THORNS_STATS.damage[0]! / 0.5, THORNS_STATS.damage[4]! / 0.5],
];
for (const [name, d1, d5] of legacyRows) {
  console.log(`  ${name.padEnd(26)} Lv1=${d1.toFixed(1).padStart(6)}  Lv5=${d5.toFixed(1).padStart(6)}`);
}

console.log('\n==================== 25 关 Boss 实际生成血量表 ====================');
console.log(`(当前 World.spawnEnemy Boss 是否去除了 enemyHpMul 重复叠乘: ${bossAvoidsEnemyHpMul ? '是' : '否'})`);
console.log('关卡  幕  Boss(时间)                        普通 HP       困难 HP       噩梦 HP');
console.log('-'.repeat(82));
for (let i = 0; i < LEVELS.length; i++) {
  const lv = LEVELS[i]!;
  const bossNames = lv.bosses.map((bi, idx) => `${BOSSES[bi]?.name ?? bi}(${lv.bossTimes[idx]}s)`).join(' + ');
  const hpsByTier: string[] = [];
  for (const tier of DIFFICULTIES) {
    let d = applyDifficultyTier(NO_MUTATION, tier.mods);
    d = applyDifficultyTier(applyDifficultyTier(d, lv.mods), levelScaling(i));
    const vals = lv.bosses.map((bi, idx) => {
      const spec = BOSSES[bi]!;
      const wave = Math.floor((lv.bossTimes[idx] ?? 105) / CONFIG.waves.duration);
      const waveMul = 1 + wave * 0.15;
      const dualMul = lv.bosses.length >= 2 && enemiesSrc.includes('bosses.length >= 2') ? 0.75 : 1;
      const mul = bossAvoidsEnemyHpMul ? waveMul * d.bossHpMul * dualMul : waveMul * d.enemyHpMul * d.bossHpMul;
      return Math.round(spec.def.hp * mul);
    });
    hpsByTier.push(vals.join('+'));
  }
  console.log(
    `${lv.id}   ${lv.act + 1}   ${bossNames.padEnd(32)}  ${hpsByTier[0]!.padStart(11)}   ${hpsByTier[1]!.padStart(11)}   ${hpsByTier[2]!.padStart(11)}`,
  );
}
