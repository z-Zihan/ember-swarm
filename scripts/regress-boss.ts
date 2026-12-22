// v1.8.0：关卡表实际调度 → 战斗击杀 → 场景清理、信标、撤离及倒地演出
import assert from 'node:assert/strict';
import { EnemyBullet, REWARD_BY_ID, applyReward, combat, dt, fresh, kill, props, spawn, still } from './lib/combat-fixture';

function encounter(stage: number, E7 = 0) {
  const w = fresh(stage, 'survivor', { E7 });
  w.weapons.length = 0;
  w.time = 130;
  w.spawner.update(dt, w);
  const bosses = w.enemies.filter(e => e.isBoss);
  assert.equal(bosses.length, w.level.bosses.length);
  assert.deepEqual(w.bossesAlive(), bosses);
  assert.deepEqual([...w.bosses.phaseOf.keys()], bosses);
  assert.equal(w.boss, bosses.at(-1));
  assert.equal(w.evac, null);
  return { w, bosses };
}

// K1-3、K1-5：全关正序，五个幕终关再走倒序，逐次检查关主、击杀、部署位置与播报
for (let stage = 1; stage <= 25; stage++) {
  for (const reverse of stage % 5 === 0 ? [false, true] : [false]) {
    const { w, bosses } = encounter(stage);
    if (reverse) bosses.reverse();
    let deployments = 0;
    const deploy = w.deployEvac.bind(w);
    w.deployEvac = (x, y) => { deployments++; return deploy(x, y); };
    for (const [i, boss] of bosses.entries()) {
      kill(w, boss);
      const last = i === bosses.length - 1;
      assert.deepEqual([w.kills, w.bossesKilled, w.bossKinds.size], [i + 1, i + 1, i + 1]);
      assert.equal(w.boss, bosses[i + 1] ?? null, 'K1-3 目标须补选为存活关主');
      assert.deepEqual(w.bossesAlive(), bosses.slice(i + 1));
      assert.deepEqual([...w.bosses.phaseOf.keys()], w.bossesAlive(), 'A3 阶段表与存活名单一致');
      assert.deepEqual(bosses.filter(e => w.bosses.bossSpec(e)), w.bossesAlive(), 'A3 施法时间轴与存活名单一致');
      assert.equal(deployments, last ? 1 : 0, 'K1-5 只有最后一击可部署一次');
      assert.equal(!!w.evac, last);
      if (boss.def.kind === 'embergod') assert.match(w.banner!.line, /烬神.*瓷宫/);
      if (!last) continue;
      assert.deepEqual([w.evac!.x, w.evac!.y], [boss.x, boss.y]);
      const first = w.banner!;
      assert.ok(first.line.includes(boss.def.name) && first.stage === 'cleared', 'K1-5 先报击破');
      w.announce('突袭', '插播', '#fff', 1);
      assert.equal(w.banner, first);
      // 让真实波次、事件与主动插播都经过，等待第二段播报
      for (let f = 0; f < 240 && w.banner === first; f++) w.update(dt, still);
      assert.equal(w.banner?.line, '进绿圈，守满 10 秒撤离', 'K1-5 撤离指令');
      const instruction = w.banner!;
      w.announce('突袭', '插播', '#fff', 1);
      assert.equal(w.banner, instruction, 'K1-5 撤离指令不可被盖掉');
      w['updateBanner'](instruction.duration);
      w.announce('突袭', '恢复播报', '#fff', 1);
      assert.equal(w.banner?.line, '恢复播报');
    }
  }
}
{
  // 先击杀副将时，第二位还没出场也不能部署
  const w = fresh(5);
  w.time = 60;
  w.spawner.update(dt, w);
  kill(w, w.boss!);
  assert.deepEqual([w.boss, w.bossesKilled, w.evac], [null, 1, null]);
  w.time = 120;
  w.spawner.update(dt, w);
  assert.equal(w.boss?.def.name, '烬王');
  kill(w, w.boss!);
  assert.ok(w.evac);
}

// K1-3：后到者死亡不影响先到者的印、挡板、曝光、税印与脚程
for (const stage of [15, 20, 25]) {
  const { w, bosses } = encounter(stage);
  w.bosses.update(stage === 20 ? 3 : 1, w);
  const retained = stage === 15 ? w.sealSpots : stage === 20 ? w.coverBoards : w.mintSeals;
  const effect = () => stage === 15 ? w.sealPuzzle : stage === 20 ? w.exposure : w.duty;
  const size = retained.length;
  assert.ok(size && retained.every(prop => prop.owner === bosses[0]) && effect()?.owner === bosses[0]);
  if (stage === 25) assert.equal(w.jaws[0]?.owner, bosses[1]);
  kill(w, bosses[1]!);
  w.bosses.update(dt, w);
  assert.ok(retained.length === size && effect()?.owner === bosses[0], 'K1-3 不得清掉另一位关主的机关');
  assert.equal(w.jaws.length, 0);
  kill(w, bosses[0]!);
  assert.equal(retained.length, 0);
  assert.equal(effect(), null);
}
{
  const { w, bosses } = encounter(15);
  w.bosses.update(dt, w);
  for (const glyph of w.sealPuzzle!.order) {
    const spot = w.sealSpots.find(s => s.glyph === glyph)!;
    w.player.x = spot.x;
    w.player.y = spot.y;
    props.updateSeals(w, dt);
  }
  assert.deepEqual(bosses.map(e => e.stun), [1.5, 0], 'K1-3 解印只眩晕施法者');
  // v1.8.0：解印后立即压入下一阶段，僵直结束才允许重开印阵
  const priest = bosses[0]!;
  combat.damageEnemy(w, priest, priest.maxHp / 2, 0, 0, 0);
  for (let i = 0; i < 92 && priest.stun > 0; i++) {
    w.update(dt, still);
    assert.ok(!w.sealPuzzle && !w.sealSpots.length, 'A1 祭主僵直期间不得重开印阵');
  }
  assert.equal(priest.stun, 0);
  w.update(dt, still);
  assert.equal(w.sealPuzzle?.owner, priest, 'A1 僵直结束后继续施法');
}
{
  const w = fresh(5);
  const wall = spawn(w, 'foldbeast');
  const trace = spawn(w, 'tracemoth');
  w.bosses.update(dt, w);
  props.updateTracePrints(w, dt);
  assert.ok(w.foldWalls.length && w.traceQueue.length && w.tracePrints[0]?.owner === trace);
  kill(w, wall);
  assert.ok(!w.foldWalls.length && w.tracePrints.length && w.traceQueue.length);
  kill(w, trace);
  assert.equal(w.tracePrints.length + w.traceQueue.length, 0);
}
{
  const w = fresh(5);
  const spider = spawn(w, 'weaverwidow');
  const mother = spawn(w, 'broodmother');
  w.bosses.update(1, w);
  w.weftHook.line = w.weftLines[0]!;
  assert.ok(w.eggs.length && w.weftHook.line.owner === spider);
  kill(w, mother);
  assert.ok(!w.eggs.length && w.weftHook.line);
  kill(w, spider);
  assert.ok(!w.weftLines.length && !w.weftHook.line);
}

// v1.8.0：逐一走完玩家位移来源，出圈后立即或再过一个子步用余烬爆发击破最后一位关主
for (const [source, stage, hero, inset] of [
  ['血侯牵引', 19, 'survivor', 60],
  ['烬神牵引', 15, 'survivor', 60],
  ['折脊兽折墙', 17, 'survivor', 3],
  ['键盘或摇杆移动', 1, 'survivor', 1],
  ['骑士冲锋', 1, 'knight', 100],
  ['斥候闪现', 1, 'scout', 100],
] as const) {
  for (const wait of [false, true]) {
    const label = `N2 ${source}出圈${wait ? '等一步' : '立即'}击破`;
    const w = fresh(stage, hero, { E6: 1 }, 'ringKeeper');
    w.player.invuln = 1e5;
    w.weapons[0]!.update = () => {};
    w.time = 105 - dt;
    w.update(dt, still);
    if (source === '烬神牵引') {
      // 烬神正常在两分钟时才登场，提前叫出第二位关主以覆盖合约尚未锁定的时序
      kill(w, w.boss!);
      w.hitstop = 0;
      spawn(w, 'embergod');
    }
    const boss = w.boss!;
    const r = w.storm.radius;
    w.player.x = r - inset;
    boss.x = r - (stage === 17 ? 90 : 20);
    boss.y = 0;
    assert.ok(!w.contract.failed && !w.contract.done && w.base('E6') === 1, label);
    if (source === '折脊兽折墙') {
      w.foldWalls.push({ owner: boss, x1: r - 10, y1: -100, x2: r - 10, y2: 100, state: 2, t: 1, thickness: 24, life: 2 });
    }
    if (hero === 'survivor') {
      boss.hp = source === '烬神牵引' ? boss.maxHp / 2 : 1;
      w.update(dt, source === '键盘或摇杆移动' ? { x: 1, y: 0 } : still);
    } else {
      w['rebuildGrid']();
      w.skill.state.cooldownLeft = 0;
      assert.ok(w.skill.cast(w), label);
    }
    assert.ok(!w.stormGate && w.player.x > w.storm.radius && !boss.dead, label);
    const failedOnExit = w.contract.failed;
    const time = w.time;
    if (wait) w.update(dt, still);
    assert.equal(w.time, wait ? time + dt : time, label);
    // 冲锋和闪现已占用角色技能，测试中借用幸存者的主动技能，保持击破方式一致
    const finisher = hero === 'survivor' ? w.skill : fresh().skill;
    finisher.state.cooldownLeft = 0;
    boss.hp = 1;
    assert.ok(finisher.cast(w) && w.bossesKilled === w.level.bosses.length && w.evac, label);
    assert.deepEqual([w.contract.failed, w.contract.done, w.contract.bonus, w.baseBonus], [true, false, 0, 0], label);
    assert.ok(failedOnExit, `${label}前应已记录出圈`);
  }
}
{
  // v1.8.0：按原时间表登场时已满两分钟，烬神第二阶段再拉出圈也不撤回或重发奖励
  const w = fresh(15, 'survivor', { E6: 1 }, 'ringKeeper');
  w.weapons.length = 0;
  w.time = 120 - dt;
  w.update(dt, still);
  const boss = w.boss!;
  assert.ok(boss.def.kind === 'embergod' && w.contract.done);
  boss.x = w.storm.radius - 20;
  boss.y = 0;
  boss.hp = boss.maxHp / 2;
  w.player.x = w.storm.radius - 60;
  w.update(dt, still);
  assert.ok(w.player.x > w.storm.radius);
  assert.deepEqual([w.contract.failed, w.contract.done, w.contract.bonus, w.baseBonus], [false, true, 100, 10]);
}
{
  // v1.8.0：第一面墙推出圈，第二面墙立刻推回，只在子步末尾检查会漏掉第一次出圈
  const w = fresh(17, 'survivor', { E6: 1 }, 'ringKeeper');
  const r = w.storm.radius;
  const owner = spawn(w, 'foldbeast', r - 90);
  w.player.x = r - 3;
  for (const x of [r - 10, r + 30]) {
    w.foldWalls.push({ owner, x1: x, y1: -100, x2: x, y2: 100, state: 2, t: 1, thickness: 24, life: 2 });
  }
  props.updateFoldWalls(w, dt);
  assert.ok(w.player.x < r - 3 && w.contract.failed, 'N2 两面墙之间的出圈也要记录');
  kill(w, owner);
  assert.deepEqual([w.contract.done, w.contract.bonus, w.baseBonus], [false, 0, 0]);
}
{
  // v1.8.0：斜向沿圈边走时单独更新横坐标会短暂越界，必须按完整落点判断
  const w = fresh(1, 'survivor', {}, 'ringKeeper');
  const k = Math.SQRT1_2;
  const start = (w.storm.radius - 1) * k;
  w.player.x = w.player.y = start;
  w.update(dt, { x: k, y: -k });
  assert.ok(Math.hypot(w.player.x, start) > w.storm.radius && Math.hypot(w.player.x, w.player.y) < w.storm.radius);
  assert.ok(!w.contract.failed, 'N2 斜向移动只检查完整落点');
  w.time = 45;
  w.update(dt, still);
  assert.ok(w.storm.playerOutside && w.contract.failed, 'N2 原地不动时仍要检查烬环收缩');
}

// K1-4：两侧都能在烬环深处走对；最外边界之外不算外圈
for (const [side, distance, ok] of [[0, 100, true], [0, 180, false], [1, 100, false], [1, 125, true], [1, 250, true], [1, 251, false]] as const) {
  const w = fresh(11);
  const boss = spawn(w, 'keyduchess', 900);
  w.bosses.update(dt, w);
  assert.equal(!!w.stormGate, false, 'K1-4 屏外不能发出够不着的指令');
  w.player.x = 1000;
  w.bosses.update(side ? 6 : 12, w);
  const gate = w.stormGate;
  assert.ok(gate && gate.owner === boss && gate.side === side && gate.t === 2.4, 'K1-4 给足 2.4 秒');
  w.player.x = boss.x + distance;
  const hp = w.player.hp;
  for (let i = 0; i < 143; i++) props.updateStormGates(w, dt);
  assert.ok(w.stormGate && w.player.hp === hp, 'K1-4 不可提前关门');
  props.updateStormGates(w, dt);
  assert.equal(w.stormGate, null);
  assert.equal(w.player.hp === hp, ok, 'K1-4 内外圈判定');
}
{
  const w = fresh(21, 'survivor', {}, 'ringKeeper');
  w.weapons.length = 0;
  const boss = spawn(w, 'keyduchess', w.storm.radius - 80);
  w.player.x = boss.x - 100;
  w.bosses.update(dt, w);
  props.updateStormGates(w, 2.4);
  w.bosses.update(6, w);
  w.player.x = boss.x + 180;
  w.update(dt, still);
  assert.ok(w.storm.playerOutside && !w.contract.failed, 'K1-4 按外圈指令出圈豁免守圈人');
  props.updateStormGates(w, 2.4);
  w.player.x = boss.x - 100;
  w.update(dt, still);
  assert.ok(!w.contract.failed && !w.storm.playerOutside);
  w.player.x = boss.x + 180;
  w.update(dt, still);
  assert.ok(w.contract.failed, 'K1-4 回来后再自行出圈仍失败');
}
{
  // 用完整子步验证首帧不会扣掉一格时间，换阶段时仍应走完原指令
  const w = fresh(11);
  w.weapons.length = 0;
  const boss = spawn(w, 'keyduchess', 100);
  w.update(dt, still);
  const gate = w.stormGate;
  const instruction = w.banner;
  assert.equal(gate?.t, 2.4);
  boss.hp = boss.maxHp / 2;
  w.update(dt, still);
  assert.equal(w.stormGate, gate);
  assert.equal(w.banner, instruction, 'K1-4 转阶段不可盖掉站位指令');
  kill(w, boss);
  assert.equal(w.stormGate, null);
  assert.equal(w.banner?.stage, 'cleared', 'R1 女爵倒下后改播击破');
}

// v1.8.0：第 11 关按真实时间表出场，转阶段的站位指令横跨自然波次、插播和顿帧
function duchess() {
  const w = fresh(11, 'survivor', {}, 'ringKeeper');
  w.weapons.length = 0;
  w.player.invuln = 1e5;
  w.time = 105 - dt;
  w.update(dt, still);
  const boss = w.boss!;
  assert.equal(boss.def.kind, 'keyduchess');
  boss.y = 0;
  return { w, boss };
}
{
  const { w, boss } = duchess();
  boss.x = 140;
  while (w.time < 119.79) w.update(dt, still);
  combat.damageEnemy(w, boss, boss.maxHp * 0.4, 0, 0, 0);
  w.update(dt, still);
  const instruction = w.banner!;
  assert.equal(instruction.line, '退到女爵身边的外圈');
  assert.equal(w.spawner.wave, 1);
  for (let i = 1; i < 144; i++) {
    w.update(dt, still);
    assert.ok(w.stormGate && w.banner === instruction, 'R1 跨波次保留指令直到关门');
    if (i === 138) {
      w.announce('挑战', '插播', '#fff', 2);
      assert.equal(w.banner, instruction, 'R1 拦截普通插播');
      const t = instruction.time;
      w.hitstop = 0.25;
      while (w.hitstop > 0) w.update(dt, still);
      assert.ok(w.banner === instruction && instruction.time === t, 'R1 顿帧不得提前消耗指令时间');
    }
  }
  assert.equal(w.spawner.wave, 2);
  w.player.x = boss.x + 180;
  w.player.y = boss.y;
  w.update(dt, still);
  assert.ok(!w.stormGate && w.banner?.line === '落脚正确', 'R1 关门结果接管');
  w.announce('挑战', '恢复播报', '#fff', 2);
  assert.equal(w.banner?.line, '恢复播报');
}

// v1.8.0：第 143、144 步用同一移动同时跨过烬环与女爵外圈的分界
function crossRing(step: number, offset: number, burn = false) {
  const { w, boss } = duchess();
  boss.x = w.storm.radius - offset;
  w.player.x = w.storm.radius - 1;
  while (!w.stormGate && w.time < 112) w.update(dt, still);
  assert.equal(w.stormGate?.side, 1);
  for (let i = 1; i < step; i++) w.update(dt, still);
  boss.x = w.storm.radius - offset;
  for (const e of w.enemies) if (!e.isBoss) e.x = e.y = 0;
  if (burn) {
    boss.hp = 1;
    combat.applyBurn(boss, 1e4, w);
    boss.burnTick = dt;
  }
  assert.ok(w.player.x < w.storm.radius && w.player.x - boss.x < 125);
  w.update(dt, { x: 1, y: 0 });
  assert.ok(w.player.x > w.storm.radius);
  return { w, boss };
}
for (const step of [143, 144]) {
  const { w, boss } = crossRing(step, 124);
  assert.ok(w.player.x - boss.x >= 125);
  for (let i = step; i <= 145; i++) w.update(dt, still);
  assert.equal(w.banner?.line, '落脚正确');
  assert.ok(!w.contract.failed, 'R2 关门前一步与关门当步出圈都应豁免');
  w.update(dt, { x: -1, y: 0 });
  assert.ok(w.player.x < w.storm.radius && !w.contract.failed);
  w.update(dt, { x: 1, y: 0 });
  assert.ok(w.contract.failed, 'R2 回到烬环后自行出圈仍失败');
}
{
  const { w, boss } = crossRing(143, 95);
  assert.ok(!w.contract.failed, 'R2 穿过内圈的途中允许继续移动');
  w.update(dt, still);
  assert.equal(w.banner?.line, '错侧 · 受罚');
  kill(w, boss);
  for (let i = 0; i < 25; i++) w.update(dt, still);
  assert.deepEqual([w.contract.failed, w.contract.done, w.contract.bonus], [true, false, 0], 'R2 错侧击破不得拿守圈人奖励');
}
{
  const { w } = crossRing(143, 121);
  w.time = 120 - dt;
  w.update(dt, { x: 1, y: 0 });
  assert.ok(w.contract.done && !w.contract.failed, 'R2 先经过内圈再正确落脚');
}
{
  const { w } = crossRing(142, 95);
  w.time = 120 - dt;
  w.update(dt, still);
  assert.ok(!w.contract.done && !w.contract.failed, 'R2 关门前跨过两分钟暂缓发奖');
  w.update(dt, still);
  assert.ok(w.contract.failed && !w.contract.bonus, 'R2 关门时错侧不能提前锁定合约');
}
for (const correct of [true, false]) {
  const { w } = crossRing(143, correct ? 124 : 95, true);
  assert.ok(w.bossesKilled === 1 && !w.stormGate);
  assert.deepEqual([w.contract.done, w.contract.failed], [correct, !correct], 'R2 同步击破按本步落点结算');
}

// v1.8.0：等到女爵发出外圈指令，按实际输入顺序先施放再推进战斗
function atOuterGate(hero: string, E6 = 0) {
  const w = fresh(11, hero, { E6 }, 'ringKeeper');
  w.weapons[0]!.update = () => {};
  w.player.invuln = 1e5;
  w.time = 105 - dt;
  w.update(dt, still);
  const boss = w.boss!;
  boss.x = w.storm.radius - 60;
  boss.y = 0;
  w.player.x = boss.x - 50;
  while (w.stormGate?.side !== 1 && w.time < 112) w.update(dt, still);
  const gate = w.stormGate;
  assert.ok(gate?.side === 1 && gate.owner === boss && !w.contract.failed);
  return { w, boss };
}

for (const mode of ['步行灼烧', '冲锋击破', '冲锋灼烧']) {
  for (const distance of [150, 100]) {
    const { w, boss } = atOuterGate('knight');
    const walk = mode === '步行灼烧';
    const direct = mode === '冲锋击破';
    boss.x = w.storm.radius - (walk ? distance - 1 : 60);
    boss.y = 0;
    // 判定后女爵还可能受到击退或挤压，按施放时的圆心核对落点
    const landingX = boss.x + distance;
    w.player.x = landingX - (walk ? w.player.speed * w.player.moveMul * dt : 200);
    assert.ok(w.player.x < w.storm.radius);
    w['rebuildGrid']();
    boss.hp = direct ? 1 : 100;
    if (!direct) {
      combat.applyBurn(boss, 1e5, w);
      boss.burnTick = dt;
    }
    if (!walk) {
      w.skill.state.cooldownLeft = 0;
      assert.ok(w.skill.cast(w));
      assert.equal(boss.dead, direct, 'R2 直接击破发生在战斗子步之前');
      assert.equal(!!w.stormGate, !direct);
    }
    w.update(dt, walk ? { x: 1, y: 0 } : still);
    assert.ok(w.player.x > w.storm.radius && Math.abs(w.player.x - landingX) < 1e-6);
    assert.ok(w.bossesKilled === 1 && w.evac);
    for (let i = 0; i < 25; i++) w.update(dt, still);
    assert.deepEqual([w.contract.done, w.contract.failed, w.contract.bonus],
      distance === 150 ? [true, false, 100] : [false, true, 0], `R2 ${mode}距女爵 ${distance} 的合约结算`);
  }
}

// v1.8.0：冲锋击破的顿帧结束后继续向外走，不能修改通关时已确定的合约或重复发放公章奖励
for (const [distance, inset, won] of [
  [249, 100, true], [250, 100, true], [251, 100, false], [100, 60, false],
  [150, 151, true], // 落在烬环内一步，通关后才出圈
] as const) {
  for (const move of [still, { x: 1, y: 0 }]) {
    const { w, boss } = atOuterGate('knight', 1);
    boss.x = w.storm.radius - inset;
    boss.y = 0;
    boss.hp = 1;
    w.player.x = boss.x + distance - 200;
    assert.ok(w.player.x < w.storm.radius);
    w['rebuildGrid']();
    w.skill.state.cooldownLeft = 0;
    assert.ok(w.skill.cast(w) && w.hitstop > 0 && w.bossesKilled === 1 && w.evac);
    assert.equal(w.player.x - boss.x, distance);
    const time = w.time;
    for (let i = 0; i < 30 && w.hitstop > 0; i++) w.update(dt, move);
    assert.ok(w.hitstop <= 0);
    assert.equal(w.time, time);
    w.update(dt, move);
    assert.equal(w.player.x > w.storm.radius, distance > inset || move.x === 1);
    assert.equal(w.player.x - boss.x > 250, distance > 250 || (move.x === 1 && distance >= 249));
    for (let i = 0; i < 30; i++) w.update(dt, move);
    assert.deepEqual([w.contract.done, w.contract.failed, w.contract.bonus, w.baseBonus],
      won ? [true, false, 100, 10] : [false, true, 0, 0], `R2 距女爵 ${distance} 击破后方向 ${move.x}`);
  }
}
{
  // v1.8.0：指令结束后再冲出烬环，即使当场击破也没有豁免
  const { w, boss } = atOuterGate('knight', 1);
  props.updateStormGates(w, 2.4);
  boss.x = w.storm.radius - 100;
  boss.y = 0;
  boss.hp = 1;
  w.player.x = boss.x - 50;
  w['rebuildGrid']();
  w.skill.state.cooldownLeft = 0;
  assert.ok(!w.stormGate && w.skill.cast(w) && w.evac && w.player.x > w.storm.radius);
  assert.deepEqual([w.contract.failed, w.contract.bonus, w.baseBonus], [true, 0, 0], 'R2 无指令时冲锋出圈不能领赏');
}
{
  // v1.8.0：延迟爆炸发生在移动之后，提前锁定合约也必须等到这一步的落点已记录
  const { w, boss } = atOuterGate('reaper');
  w.player.x = w.storm.radius - 1;
  boss.x = w.storm.radius - 90;
  w.skill.state.cooldownLeft = 0;
  assert.ok(w.skill.cast(w));
  for (let i = 0; i < 59; i++) w.update(dt, still);
  assert.ok(w.stormGate?.side === 1 && !w.contract.failed);
  boss.hp = 1;
  w.update(dt, { x: 1, y: 0 });
  assert.ok(w.player.x > w.storm.radius && w.evac && w.bossesKilled === 1);
  assert.deepEqual([w.contract.failed, w.contract.bonus], [true, 0], 'R2 错侧出圈当步的延迟击破不能领赏');
}

// K1-5：固定 130 秒、零经验、无合约奖励，分开核算击破、守圈、撤离
for (const E7 of [0, 1]) {
  const { w, bosses } = encounter(15, E7);
  kill(w, bosses[1]!);
  assert.equal(w.runCredits, 130, 'K1-5 先击破烬神不发奖励');
  kill(w, bosses[0]!);
  w.player.x = w.evac!.x;
  w.player.y = w.evac!.y;
  w['updateEvac'](5);
  w.player.x += 400;
  w['updateEvac'](4);
  assert.deepEqual([w.runCredits, w.evacuated, w.evac!.progress], [130, false, 5]);
  w.player.x = w.evac!.x;
  w['updateEvac'](5);
  assert.deepEqual([w.evacuated, w.runCredits], [true, 440 + 80 * E7], 'K1-5 烬神和 E7 仅在撤离后发放一次');
}
{
  const { w, bosses } = encounter(1);
  w.deployEvac = () => false;
  kill(w, bosses[0]!);
  assert.ok(!w.banner?.stage && !w.evac, 'K1-5 部署失败不排入撤离播报');
  assert.doesNotMatch(w.banner!.line, /远征结束|撤离|绿圈/);
}

// v1.8.0：单挑契只兑现一次，保留击破与剩余目标，只有部署成功才提示守圈
for (const mode of ['部署', '烬环致死', '先杀烬神']) {
  const { w, bosses } = encounter(mode === '先杀烬神' ? 15 : 1);
  applyReward(REWARD_BY_ID.get('Q6')!, w);
  const boss = bosses.at(-1)!;
  if (mode === '烬环致死') {
    w.player.hp = 1;
    w.player.x = w.storm.radius + 2;
    w.storm['tick'] = dt;
    boss.hp = 1;
    combat.applyBurn(boss, 1e4, w);
    boss.burnTick = dt;
    w.update(dt, still);
    assert.ok(w.player.dead && w.lastHurt?.kind === 'storm');
  } else kill(w, boss);
  assert.deepEqual([w.bossesKilled, w.rewards.pact, w.rewards.pactCredits], [1, null, 80], 'R4 单挑契兑现');
  assert.equal(!!w.evac, mode === '部署');
  if (mode === '先杀烬神') {
    assert.match(w.banner!.line, /烬神.*瓷宫.*还剩封瓷祭主/, 'R4 保留瓷宫剩余目标');
    kill(w, bosses[0]!);
    assert.equal(w.rewards.pactCredits, 80, 'R4 第二次击破不能重复兑现');
  } else {
    assert.equal(w.banner!.line, boss.def.name + '已击破。', 'R4 保留击破播报');
    assert.equal(w.banner!.stage, w.evac ? 'cleared' : undefined);
    w['updateBanner'](w.banner!.duration);
    assert.equal(w.banner?.stage, w.evac ? 'evac' : undefined);
  }
}

// K1-5：用敌弹与灼烧在真实子步中制造同归于尽、守圈阵亡、死后残火
for (const mode of ['同时', '守圈', '余火']) {
  const { w, bosses } = encounter(1);
  const boss = bosses[0]!;
  if (mode === '守圈') {
    kill(w, boss);
    w.hitstop = 0;
    w.player.x = w.evac!.x;
    w.player.y = w.evac!.y;
    w['updateEvac'](10 - dt);
  } else {
    boss.hp = 1;
    combat.applyBurn(boss, 1000, w);
    boss.burnTick = mode === '同时' ? dt : 0.5;
  }
  w.player.invuln = 0;
  w.enemyProjectiles.push(new EnemyBullet(w.player.x, w.player.y, 0, 1, 1e5, 1, '#fff'));
  w.update(dt, still);
  const cleared = mode !== '余火';
  assert.deepEqual([w.player.dead, w.evacuated, w.bossesKilled, !!w.evac], [true, false, +cleared, cleared]);
  const snapshot = () => [w.time, w.kills, w.bossesKilled, w.skill.passive.totalKills, w.runCredits, w.evacuated, w.evac?.progress, boss.hp, boss.burnTime];
  const before = snapshot();
  for (let f = 0; f < 200 && !w.isOver; f++) w.update(dt, still);
  assert.ok(w.isOver);
  assert.deepEqual(snapshot(), before, 'K1-5 演出不再更新统计或灼烧：' + mode);
}
process.stdout.write('关主回归通过（25 关、5 关倒序、机关归属、守圈人 6 个位移来源各 2 种时序、女爵、播报、撤离奖励、死亡子步）\n');
