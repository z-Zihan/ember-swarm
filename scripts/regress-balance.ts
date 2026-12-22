// v1.8.0：按实际发射、碰撞、刷怪与回血路径锁住数值，连同相邻的武器和协议一起核对
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { SoundFx } from '../src/systems/Audio';
import type { World } from '../src/game/World';
import type { WeaponId } from '../src/weapons/Weapon';
import type { EnemyKind } from '../src/entities/Enemy';

const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const load = (file: string) => server.ssrLoadModule('/src/' + file + '.ts');
const game = await load('game/World') as typeof import('../src/game/World');
const { LEVELS, levelEnemyPool } = await load('systems/Levels') as typeof import('../src/systems/Levels');
const { CATALOG_MAP } = await load('weapons/registry') as typeof import('../src/weapons/registry');
const { damageEnemy, tickBurn } = await load('systems/Combat') as typeof import('../src/systems/Combat');
await server.close();
const audio = new SoundFx();
const dt = 1 / 60;
function run(mutations: string[] = [], char = 'survivor', stage = 1): World {
  let seed = 42;
  Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  return new game.World(audio, mutations, undefined, 'eliteHunter', char, { levelIndex: stage - 1 });
}
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} 应为 ${b}`);
function fire(id: WeaponId, level = 5) {
  const w = run();
  w.weapons.length = 0;
  w.addWeapon(id);
  const wp = w.weapons[0]!;
  wp.level = level;
  const target = w.spawnEnemy(w.enemyDefOf('brute'), 90, 0, 1000, 1);
  w['rebuildGrid']();
  wp.update(dt, w);
  return { w, wp, target };
}

// v1.8.0：末步不足一帧也必须飞到端点，回程按当时玩家位置计时，复制镖同理
for (const spec of CATALOG_MAP.values()) {
  if (spec.archetype !== 'boomerang') continue;
  const { w } = fire(spec.id);
  const first = w.projectiles[0]!;
  for (const q of [first, first.copyEcho(0.5, 8)]) {
    w.player.y = 0;
    const range = spec.stats.range[4]!;
    close(q.life, range / q.speed);
    const { x, y } = q;
    for (let n = 0; n < Math.ceil(range / q.speed / dt - 1e-9); n++) q.update(dt, w.player);
    close(Math.hypot(q.x - x, q.y - y), range);
    close(q.life, 0);
    assert.ok(!q.dead && !q.returning);
    w.player.y += 90;
    const back = Math.hypot(q.x - w.player.x, q.y - w.player.y) / q.speed;
    q.update(dt, w.player);
    assert.ok(q.returning && !q.dead && !q.target);
    close(q.life, back + 0.45 - dt);
    w.player.y = 5000;
    for (let n = 0; n < 200 && !q.dead; n++) q.update(dt, w.player);
    assert.ok(q.dead && !q.caught);
  }
}

// v1.8.0：本轮首枚实际命中才裂弹，漏掉首发、复制弹先到、单靶、换装后命中都不能多裂
for (const id of ['g_missile_12', 'g_missile_41', 'g_missile_01']) {
  const { w, target, wp } = fire(id);
  const volley = [...w.projectiles];
  const first = volley[0]!;
  assert.ok(volley.length >= 2 && first.turnRate === 0);
  first.y = 600;
  const echo = first.copyEcho(0.35, 0);
  w.projectiles.unshift(echo);
  for (const q of [echo, ...volley.slice(1)]) {
    q.x = target.x;
    q.y = target.y;
    q.dmgMul = 1.3;
  }
  w['removeWeapon'](0);
  w['updateProjectiles'](dt);
  const children = w.projectiles.slice(1 + volley.length);
  assert.equal(children.length, id === 'g_missile_01' ? 0 : 2);
  for (const child of children) {
    assert.ok(child.turnRate > 0 && child.weapon === wp.id && child.dmgMul === 1.3);
    close(child.damage, first.damage / 2);
  }
  first.x = target.x;
  first.y = target.y;
  for (let n = 0; n < 5; n++) w['updateProjectiles'](dt);
  assert.equal(w.projectiles.length, volley.length + 1 + children.length);
  if (children.length) {
    assert.equal(children.filter(q => q.dead).length, 1, '原靶只能被一枚回击');
    const other = w.spawnEnemy(w.enemyDefOf('brute'), 210, 0, 5, 1);
    w['rebuildGrid']();
    w.update(dt, { x: 0, y: 0 });
    assert.equal(children.find(q => !q.dead)?.target, other);
  }
}

// v1.8.0：逐级记录每一片实际查碰撞的圆心，扩范围不能把内片也推走
for (const id of ['g_orbit_01', 'g_orbit_10']) for (let level = 1; level <= 5; level++) {
  const { w, wp } = fire(id, level);
  const radii: number[] = [];
  w.enemiesNear = (x, y) => { radii.push(Math.hypot(x - w.player.x, y - w.player.y)); return []; };
  w.player.x += 30;
  Object.assign(w.player.mods, { meleeAreaMul: 1.3 });
  wp.update(dt, w);
  const st = CATALOG_MAP.get(id)!.stats;
  assert.equal(radii.length, st.count[level - 1]);
  radii.forEach((r, i) => close(r, id === 'g_orbit_01' && i === 0 ? 55 : st.area[level - 1]! * 1.3));
}

function entry(stage: number, kind: EnemyKind, at: number, weight: number): void {
  const pool = (time: number) => levelEnemyPool(LEVELS[stage - 1]!, time).find(e => e.value === kind)?.weight;
  assert.equal(pool(at - 0.001), undefined);
  assert.equal(pool(at), weight);
  assert.equal(pool(180), weight);
}
entry(3, 'charger', 55, 0.45);
entry(18, 'sentry', 45, 0.3);
entry(21, 'shieldbearer', 65, 0.6);
// v1.8.0：外环晚出护盾兵反而增多了射手，保留原时刻
entry(23, 'shieldbearer', 50, 0.55);
for (const [stage, pattern] of [[2, /焰魄/], [16, /自爆蛹/]] as const) {
  const l = LEVELS[stage - 1]!;
  assert.ok(l.tip.length <= 16);
  if (stage === 2) {
    assert.equal(run().enemyDefOf('wisp').split?.count, 3);
    assert.match(l.tip, /三只/);
    assert.equal(l.mods.enemySpawnMul, 1.1);
    assert.match(l.rule, /10%/);
  } else {
    entry(16, 'bomber', 25, 0.9);
    entry(16, 'charger', 60, 0.7);
    assert.match(l.rule, /25 秒.*1 分钟/);
    assert.match(l.tip, /裂角兽/);
  }
  for (const line of [l.tip, l.rule]) {
    assert.match(line, pattern);
    assert.doesNotMatch(line, /翻倍|远程/);
  }
}
{
  const w = run([], 'survivor', 3);
  w.time = 104;
  w.spawner['groupTimer'] = 0;
  w.spawner.update(dt, w);
  assert.equal(w.enemies.filter(e => e.def.kind === 'charger').length, 2, '关主前保留两只教学冲锋');
}

// v1.8.0：跨整秒、同帧群攻、灼烧、顿帧共用最近一秒额度，只计实际多回的血
function hit(w: World, amount: number): number {
  const e = w.spawnEnemy(w.enemyDefOf('brute'), 600, 0, 1000, 1);
  return damageEnemy(w, e, amount, 1, 0, 0);
}
{
  const w = run(['bloodMoon']);
  w.time = 0.95;
  hit(w, 200);
  const p = w.player;
  p.hp = 10;
  p.healBlocked = true;
  hit(w, 200);
  p.healBlocked = false;
  const dealt = hit(w, 20);
  close(p.hp, 10 + dealt * 0.05);
  w.time = 1.01;
  const e = w.enemies[0]!;
  e.burnTime = 2;
  e.burnDps = 500;
  tickBurn(w, e, 0.2);
  close(p.hp, 12);
  w.hitstop = 2;
  w.update(1, { x: 0, y: 0 });
  hit(w, 100);
  close(p.hp, 12);
  w.time = 1.95;
  hit(w, 200);
  close(p.hp, 12 + dealt * 0.05);
  w.time = 2.02;
  hit(w, 200);
  close(p.hp, 14);
}
for (const moon of [false, true]) {
  const w = run(moon ? ['bloodMoon', 'vampiric'] : ['vampiric'], 'vampire');
  w.addItem('i118');
  w.player.hp = 5;
  const dealt = hit(w, 100) + hit(w, 100);
  close(w.player.hp, 5 + dealt * 0.08 + (moon ? 2 : 0));
}
// v1.8.0：主动技能在模拟开始前命中，同帧武器不应再拿一次额度
{
  const w = run(['bloodMoon']);
  w.player.hp = 20;
  for (let i = 0; i < 6; i++) w.spawnEnemy(w.enemyDefOf('brute'), 60 + i, 0, 100, 1);
  w['rebuildGrid']();
  w.skill.state.cooldownLeft = 0;
  assert.ok(w.skill.cast(w));
  close(w.player.hp, 22);
  w.addItem('i011');
  w.update(dt, { x: 1, y: 0 });
  hit(w, 200);
  close(w.player.hp, 22);
}
process.stdout.write('K3-1～5 及 K3-9 数值与相邻路径通过\n');
