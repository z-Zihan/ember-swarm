// v1.8.0：对照同一子步数、同一个目标和同一颗经验石，检查战斗规则
import assert from 'node:assert/strict';
import type { GenericWeapon } from '../src/weapons/catalog/GenericWeapon';
import { CATALOG_MAP, EVOLUTIONS, EnemyBullet, REWARD_BY_ID, applyReward, combat, dt, fresh, kill, spawn, still } from './lib/combat-fixture';

// K1-1：故意让第一次射击落在省电模式跳过分离的子步附近
for (const lowPower of [false, true]) {
  const w = fresh();
  w.weapons.length = 0;
  w.lowPower = lowPower;
  const e = spawn(w, 'spitter', 220);
  e.fireTimer = 0.8;
  combat.applyBurn(e, 10, w);
  for (let i = 0; i < 60; i++) w.update(dt, still);
  assert.deepEqual([w.enemyProjectiles.length, +e.fireTimer.toFixed(6), +e.burnTime.toFixed(6), e.maxHp - e.hp],
    [1, 2.4, 1, 1], 'K1-1 射击与灼烧时钟');
}

// 首个省电子步恰好不做分离，让剩下的七种行为都在这一步到期
{
  const w = fresh();
  w.lowPower = true;
  w.weapons.length = 0;
  w.rewards.owned.add('P05');
  const carrier = spawn(w, 'carrier', 400);
  const spider = spawn(w, 'weaver', -450);
  const healer = spawn(w, 'healer', -200);
  const hurt = spawn(w, 'brute', -270);
  const mother = spawn(w, 'broodmother', 650);
  const screamer = spawn(w, 'screamer', 200);
  const bomb = spawn(w, 'bomber', 300);
  const chilled = spawn(w, 'swarmer', -600);
  carrier.summonTimer = spider.trailTimer = healer.healTimer = mother.skillTimer = screamer.screamTimer = dt;
  hurt.hp = 1;
  bomb.fuse = chilled.chillTime = dt;
  w.update(dt, still);
  assert.ok(carrier.summonTimer > dt && w.puddles.some(p => p.web) && hurt.hp > 1, 'K1-1 召唤、尾迹与治疗');
  assert.ok(w.eggs.length && screamer.screamPhase === 'channel' && bomb.dead && w.rewards.chillTrailCd > 0,
    'K1-1 孵卵、尖叫、自爆与冰缓结束');
}

// K1-2：第五杀的电弧应跳过刚倒下的雷冠，仍可命中附近活虫
{
  const w = fresh(5, 'volt');
  const boss = spawn(w, 'thorncrown');
  const other = spawn(w, 'brute', 100);
  w.skill.passive.killCount = 4;
  w['rebuildGrid']();
  kill(w, boss);
  assert.ok(other.hp < other.maxHp, 'K1-2 第五杀应击中活虫');
  combat.killEnemy(w, boss);
  assert.deepEqual([w.bossesKilled, w.kills, w.skill.passive.killCount, w.chests.length, w.evac],
    [1, 1, 5, 1, null], 'K1-2 雷役与重复死亡');
}
{
  const w = fresh(5);
  w.rewards.owned.add('P18');
  w.rewards.owned.add('P13');
  const boss = spawn(w, 'thorncrown');
  // 左侧精英引爆更左边的虫，右侧虫只有第一层能炸到，复用同一候选数组会漏掉它
  const elite = spawn(w, 'elite', -100);
  const left = spawn(w, 'swarmer', -200);
  const right = spawn(w, 'swarmer', 100);
  elite.hp = left.hp = right.hp = 1;
  const zero = spawn(w, 'elite', 30);
  zero.hp = 0;
  w['rebuildGrid']();
  kill(w, boss);
  assert.ok(left.dead && right.dead && elite.dead && !zero.dead, 'K1-2 碎瓷连爆的两层候选与零血目标');
  assert.deepEqual([w.bossesKilled, w.kills, w.eliteKills, w.skill.passive.totalKills, w.gems.filter(g => g.hot).length, w.evac],
    [1, 4, 1, 4, 2, null], 'K1-2 连爆不可重复计奖');
}

// K1-6：用真实试射票的抽取和到期入口，只控制抽中的武器
function trial(id: string, f7 = 1) {
  const w = fresh();
  const candidates = [...CATALOG_MAP.values()].filter(c => c.rarity === 'rare' && c.id !== w.weapons[0]!.id);
  const i = candidates.findIndex(c => c.id === id);
  assert.ok(i >= 0);
  w.player.base = { ...w.player.base!, F7: f7 };
  const random = Math.random;
  Math.random = () => (i + 0.5) / candidates.length;
  try { w['applyBaseOpening'](); } finally { Math.random = random; }
  assert.equal(w.trialWeapon?.id, id);
  return w;
}

for (const armory of [false, true]) {
  const w = armory ? fresh(1, 'beast', { F9: 1 }) : trial('g_summon_30');
  const old = w.weapons[armory ? 0 : 1]!;
  const target = spawn(w, 'brute', 120);
  w['rebuildGrid']();
  old.update(dt, w);
  old.update(dt, w);
  const allies = [...w.allies];
  assert.ok(allies.length && target.focus > 0);
  target.ally = allies[0]!;
  if (armory) {
    w.player.x = w.chests.find(c => c.armory)!.x;
    w['updatePickups'](dt);
    // v1.8.0：确认换装后再核对旧随从退场
    assert.ok(w.armoryUsed && w.armoryOffer && w.resolveArmory(w.armoryOffer, true));
  } else {
    w.trialWeapon!.left = dt;
    w.update(dt, still);
  }
  assert.ok(!w.weapons.includes(old) && allies.every(a => !a.alive), 'K1-6 旧武器和随从应退场');
  assert.deepEqual([w.allies.length, target.ally, target.focus, w.ownedWeaponCount, w.trialWeapon],
    [0, null, 0, 1, null], 'K1-6 到期与换装必须释放仇恨和目标占用');
}
{
  // v1.8.0：一群随从离场只查一次敌人名单，保留其他武器的随从和追击
  const w = trial('g_summon_30');
  w.addItem('i025');
  w.addWeapon('g_summon_01');
  const old = w.weapons[1]!;
  const retained = w.weapons[2]!;
  for (let i = 0; i < 2; i++) retained.update(dt, w);
  const keep = [...w.allies];
  for (let i = 0; i < 2; i++) old.update(dt, w);
  const leaving = w.allies.slice(keep.length);
  assert.ok(keep.length && leaving.length > 1);
  const chasers = w.allies.map(ally => {
    const e = spawn(w, 'brute', 120);
    e.ally = ally;
    return e;
  });
  let scans = 0;
  const iterator = w.enemies[Symbol.iterator].bind(w.enemies);
  w.enemies[Symbol.iterator] = () => { scans++; return iterator(); };
  w['expireTrialWeapon']();
  assert.equal(scans, 1, 'A2 批量退场只扫描一次敌人');
  assert.deepEqual(w.allies, keep);
  assert.deepEqual(chasers.map(e => e.ally), [...keep, ...leaving.map(() => null)]);
}
{
  const bolt = [...CATALOG_MAP.values()].find(c => c.rarity === 'rare' && c.archetype === 'bolt')!;
  const w = trial(bolt.id);
  const target = spawn(w, 'brute', 140);
  w['rebuildGrid']();
  for (let i = 0; i < 2; i++) w.weapons[1]!.update(dt, w);
  const shot = w.projectiles[0]!;
  assert.ok(shot && target.focus > 0);
  w.trialWeapon!.left = dt;
  w.update(dt, still);
  assert.ok(w.projectiles.includes(shot) && target.focus === 0, 'K1-6 离场释放武器占用并保留在途弹体');
  // 扇射可能偏离中心，把目标放在这颗弹的弹道上
  target.x = shot.x + shot.vx * 0.1;
  target.y = shot.y + shot.vy * 0.1;
  w['rebuildGrid']();
  for (let i = 0; i < 60 && !shot.dead; i++) w['updateProjectiles'](dt);
  assert.ok(shot.hitSet.has(target), 'K1-6 在途弹体仍能命中');
}
{
  const w = fresh();
  const old = w.weapons[0]!;
  let stopped = 0;
  old.deactivate = () => { stopped++; };
  w.evolveWeapon(EVOLUTIONS.find(e => e.from === old.id)!);
  assert.ok(stopped === 1 && w.weapons[0]!.evolved, 'K1-6 进化必须停用原武器');
}

// v1.8.0：试射首发后下一步到期，逐步对照不移除时的落地伤害、弹道、回程和命中
function trialFlight(id: string, expire: boolean) {
  const w = trial(id);
  // v1.8.0：在途本体的伤害对照排除「拆线」，它仅在两把武器都还在栏时有效
  if (id === 'g_boomerang_07') w.links.active = w.links.active.filter(l => l.def.id !== 'screwLoose');
  w.weapons[0]!.update = () => {};
  const old = w.getWeapon(id)!;
  const target = w.spawnEnemy(w.enemyDefOf('brute'), 150, 0, 4, 1);
  w.trialWeapon!.left = expire ? 2 * dt : 2;
  w.update(dt, still);
  if (expire) old.update = () => assert.fail('R3 离场后不能再推进整把武器');
  const frames = [];
  for (let i = 0; i < 54; i++) {
    w.update(dt, still);
    const shots = w.projectiles.filter(p => p.weapon === id);
    frames.push({
      damage: target.maxHp - target.hp, burn: target.burnTime,
      shots: shots.map(p => [p.x, p.y, p.vx, p.vy, p.damage, !!p.onHit, p.hitSet.has(target)]),
    });
  }
  assert.equal(w.weapons.includes(old), !expire);
  assert.equal(w['inFlight'].length, 0, 'R3 落地后释放队列');
  return frames;
}
for (const id of ['g_lob_08', 'g_boomerang_07', 'g_lob_09']) {
  const control = trialFlight(id, false);
  if (id === 'g_lob_08') assert.equal(control[31]!.damage, 42);
  // v1.8.0：试射镖原弹折返，两发都要掉头，不能另生两发
  if (id === 'g_boomerang_07') {
    assert.deepEqual([control[0]!.shots.length, control[31]!.shots.length], [2, 2]);
    assert.ok(control[0]!.shots.every(q => Number(q[2]) > 0) && control[31]!.shots.every(q => Number(q[2]) < 0));
  }
  if (id === 'g_lob_09') assert.ok(control[31]!.burn > 0);
  const expired = trialFlight(id, true);
  for (const [i, frame] of expired.entries()) assert.deepEqual(frame, control[i], 'R3 试射到期不改变在途攻击 ' + id);
}
{
  // v1.8.0：试射结束后，落地击杀产生的分裂弹仍然飞完
  const spec = [...CATALOG_MAP.values()].find(c => c.rarity === 'rare' && c.splinter)!;
  const w = trial(spec.id);
  w.weapons[0]!.update = () => {};
  spawn(w, 'brute', 150).hp = 1;
  w.trialWeapon!.left = dt * 2;
  for (let i = 0; i < 25; i++) w.update(dt, still);
  assert.ok(w.kills === 1 && w['inFlight'][0]?.['splinters'].length === spec.splinter, 'R3 落地分裂');
  for (let i = 0; i < 35; i++) w.update(dt, still);
  assert.equal(w['inFlight'].length, 0);
}
{
  // v1.8.0：工匠扔出手雷后捡换装柜，屏蔽新武器以便只看原来的手雷
  const w = fresh(1, 'engineer', { F9: 1 });
  const target = spawn(w, 'brute', 150);
  w.update(dt, still);
  w.player.x = w.chests.find(c => c.armory)!.x;
  w.update(dt, still);
  // v1.8.0：确认换装后，旧手雷仍应落地
  assert.ok(w.armoryOffer && w.resolveArmory(w.armoryOffer, true));
  assert.ok(w.armoryUsed && w['inFlight'].length === 1);
  w.weapons[0]!.update = () => {};
  for (let i = 0; i < 25; i++) w.update(dt, still);
  assert.ok(target.hp < target.maxHp, 'R3 换装不吞手雷');
}
for (const id of ['g_lob_08', 'g_boomerang_07']) {
  const w = trial(id);
  const target = spawn(w, 'brute', 150);
  w.trialWeapon!.left = 2 * dt;
  w.update(dt, still);
  w.update(dt, still);
  // v1.8.0：在途回旋镖由世界直接持有，抛掷物仍在原武器的待爆队列
  const old = w['inFlight'][0];
  if (id === 'g_boomerang_07') assert.ok(w.projectiles.some(q => q.weapon === id && !!q.boomerang));
  else assert.ok(old?.hasInFlight);
  w.player.invuln = 0;
  w.hurtPlayer(1e6, 'bullet');
  const before = [target.hp, w.kills, w.runCredits];
  for (let i = 0; i < 60; i++) w.update(dt, still);
  assert.ok(w.ended && !old?.hasInFlight && !w['inFlight'].length && !w.projectiles.length, 'R3 死亡演出清空攻击');
  assert.deepEqual([target.hp, w.kills, w.runCredits], before);
}

// v1.8.0：实际试射时长为 18 或 24 秒，控制首个目标入场，令炮弹在 17.80 秒出膛、18.05 秒命中
function turretFlight(f7: 1 | 2) {
  const id = 'g_turret_18';
  const w = trial(id, f7);
  w.weapons[0]!.update = () => {};
  w.spawner.update = () => {};
  const turret = w.getWeapon(id) as GenericWeapon;
  for (let i = 0; i < 1067; i++) w.update(dt, still);
  const target = spawn(w, 'brute', 242);
  target.hp = 1;
  const near = spawn(w, 'brute', 267);
  w.update(dt, still);
  const shot = w.projectiles.find(p => p.weapon === id);
  assert.ok(shot?.onHit && w.allies.length === 1);
  for (let i = 1069; i <= 1080; i++) w.update(dt, still);
  assert.equal(w.weapons.includes(turret), f7 === 2);
  if (f7 === 1) {
    assert.ok(!w.allies.length && !target.focus && !turret.hasInFlight && !w['inFlight'].length);
    turret.update = () => assert.fail('R3 离场炮台不得恢复开火');
  }
  for (let i = 1081; i <= 1100; i++) {
    w.update(dt, still);
    assert.equal(target.dead, i >= 1083, 'R3 炮弹命中时刻');
  }
  assert.equal(w.kills, 1);
  // v1.8.0：保留真实弹体，再次调用命中回调时也带上来源。
  return { w, turret, near, shot, onHit: shot.onHit };
}
{
  const held = turretFlight(2);
  const { w, turret, near, shot, onHit } = turretFlight(1);
  const zone = turret['zones'][0]!;
  assert.equal(held.near.chillTime, 0.3);
  assert.deepEqual([near.chillTime, near.chillMul, zone.life],
    [held.near.chillTime, held.near.chillMul, held.turret['zones'][0]!.life], 'R3 炮台离场后命中仍产生减速');
  assert.ok(Math.abs(zone.life - (2 - 17 * dt)) < 1e-6);
  assert.equal(held.w['inFlight'].length, 0, 'R3 在场武器不能重复推进');
  held.w['expireTrialWeapon']();
  assert.ok(!held.turret.hasInFlight && !held.w['inFlight'].length, 'R3 离场时已有区域仍须清除');

  // 再触发一次同源炮弹的击杀回调，两个区域只推进一个子步
  const other = spawn(w, 'brute', 300);
  kill(w, other);
  onHit(w, other, 1, 1, 1, 0, shot);
  assert.equal(turret['zones'].length, 2);
  assert.equal(w['inFlight'].length, 1, 'R3 同一炮台只登记一次');
  const life = zone.life;
  w.update(dt, still);
  assert.equal(zone.life, life - dt);
  for (let i = 0; i < 150; i++) w.update(dt, still);
  assert.ok(!turret.hasInFlight && !w['inFlight'].length && !w.allies.length && !near.focus && !near.chillTime,
    'R3 减速结束后不残留队列、随从或占用');
}
{
  const { w, turret } = turretFlight(1);
  const zone = turret['zones'][0]!;
  const life = zone.life;
  w.player.invuln = 0;
  w.hurtPlayer(1e6, 'bullet');
  // 走过阵亡顿帧，区域应直接清理，不能继续推进
  for (let i = 0; i < 15; i++) w.update(dt, still);
  assert.equal(zone.life, life);
  assert.ok(w.ended && !turret.hasInFlight && !w['inFlight'].length, 'R3 阵亡清理离场后产生的减速区');
}

// v1.8.0：在途炮弹击杀后走入减速区，逆光布对已到期和仍持有的转塔计时相同
for (const f7 of [1, 2]) {
  const id = 'g_turret_18';
  const w = trial(id, f7);
  const turret = w.getWeapon(id) as GenericWeapon;
  w.weapons[0]!.update = () => {};
  w.spawner.update = () => {};
  applyReward(REWARD_BY_ID.get('P08')!, w);
  let inside = 0;
  for (let step = 1; step <= 1160; step++) {
    if (step === 1068) spawn(w, 'brute', 242).hp = 1;
    w.update(dt, step >= 1020 && step < 1098 ? { x: 1, y: 0 } : still);
    if (step === 1068) assert.ok(w.projectiles.some(p => p.weapon === id));
    if (step < 1083) continue;
    const zone = turret['zones'][0]!;
    assert.ok(w.kills === 1 && zone.life > 0 && w.weapons.includes(turret) === (f7 === 2));
    inside = Math.hypot(w.player.x - zone.x, w.player.y - zone.y) < zone.r ? inside + 1 : 0;
    if (!inside) assert.equal(w.rewards.zoneTime, 0, 'N1 区域外不累计');
    if (inside < 60) assert.equal(w.player.shield, 0, 'N1 不足一秒不给盾');
  }
  assert.ok(inside > 60);
  assert.equal(w.player.shield, 3, `N1 试射票 ${f7} 级的逆光布护盾`);
  assert.ok(w.rewards.zoneTime < -5 && w.rewards.zoneTime >= -6, 'N1 发盾后进入冷却');
  const zone = turret['zones'][0]!;
  assert.ok(w.hasGroundZoneAt(zone.x, zone.y) && !w.hasGroundZoneAt(zone.x, zone.y + zone.r), 'N1 区域边界不计入场内');
  w.player.shield = 0;
  for (let i = 0; i < 120; i++) w.update(dt, still);
  assert.ok(!w.hasGroundZoneAt(zone.x, zone.y), 'N1 已过期区域不能命中');
  assert.deepEqual([turret['zones'].length, w.rewards.zoneTime, w.player.shield], [0, 0, 0], 'N1 区域消失后不再计时或发盾');
}

// K1-7：道具刷新不丢失也不重复应用角色倍率，直接授予与关卡倍率一样不参与拾取
for (const [id, expected] of [['survivor', 20], ['reaper', 18], ['witchdoctor', 22]] as const) {
  const w = fresh(1, id);
  w.refreshItemMods();
  w.refreshItemMods();
  w.pushGem(0, 0, 20);
  w.update(dt, still);
  assert.equal(w.player.totalXp, expected, 'K1-7 ' + id);
  w.player.addXp(20);
  assert.equal(w.player.totalXp, expected + 20);
}

// K1-8：施放点不在原点，玩家随后移到射程外，普通怪看不到这次位移
{
  const w = fresh(1, 'assassin');
  w.weapons.length = 0;
  w.player.x = 40;
  w.player.y = 25;
  const flying = new EnemyBullet(40, -180, Math.PI / 2, 60, 10, 3, '#fff');
  w.enemyProjectiles.push(flying);
  w.skill.state.cooldownLeft = 0;
  assert.ok(w.skill.cast(w));
  const chaser = spawn(w, 'swarmer', 110, 25);
  const shooter = spawn(w, 'spitter', 260, 25);
  const boss = spawn(w, 'thorncrown', -140, 25);
  const dash = spawn(w, 'mantis', -80, -70);
  dash.dashPhase = 'dash';
  dash.dashDirX = -1;
  dash.dashDirY = 0;
  dash.dashTimer = 0.2;
  w.player.y = 600;
  shooter.fireTimer = 0;
  w.update(dt, still);
  const shot = w.enemyProjectiles[1]!;
  assert.ok(flying.y > -180 && flying.x === 40, 'K1-8 施放前的弹仍按原方向飞行');
  assert.ok(chaser.x < 110 && chaser.y === 25, 'K1-8 普通怪追向施放点');
  assert.ok(shot && shot.vx < 0 && Math.abs(shot.vy) < 1e-8, 'K1-8 新发射击瞄准最后可见点');
  assert.ok(boss.y > 25 && dash.x < -80 && dash.y === -70, 'K1-8 关主免疫，已锁定的冲锋照走');
  const start = shot.x;
  w.player.x = -300;
  for (let i = 0; i < 65; i++) w.update(dt, still);
  assert.ok(shot.x < start && Math.abs(shot.y - 25) < 1e-8, 'K1-8 已出膛的弹不改方向');
  for (let i = 0; i < 15; i++) {
    w.update(dt, still);
    assert.ok(Math.hypot(chaser.x - 40, chaser.y - 25) < 1e-6, 'K1-8 追到施放点后停留');
  }
  w.skill.passive.vanishLeft = dt;
  w.update(dt, still);
  assert.ok(chaser.y > 25, 'K1-8 匿踪结束重新追击');
}
process.stdout.write('战斗回归通过（省电、雷役、碎瓷、试射票、换装、进化、经验、匿踪）\n');
