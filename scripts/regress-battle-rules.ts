// v1.8.0：以实际命中、发牌和到账量检查战斗规则，所有随机试验均可复跑。
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fresh, spawn, dt, still, props, applyReward, REWARD_BY_ID, combat } from './lib/combat-fixture';
import type { GenericWeapon } from '../src/weapons/catalog/GenericWeapon';

const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const load = (path: string) => server.ssrLoadModule('/src/' + path + '.ts');
const { LINKS } = await load('systems/Links') as typeof import('../src/systems/Links');
const { rollMutationOffer } = await load('systems/Mutations') as typeof import('../src/systems/Mutations');
const { LEVELS, levelEnemyPool } = await load('systems/Levels') as typeof import('../src/systems/Levels');
const { rollUpgrades } = await load('systems/Upgrades') as typeof import('../src/systems/Upgrades');
const { ITEM_DEFS, ITEM_BY_ID, itemsForAct } = await load('systems/Items') as typeof import('../src/systems/Items');
const { ALL_WEAPON_IDS, weaponDefOf } = await load('weapons/registry') as typeof import('../src/weapons/registry');
const { ALL_REWARDS } = await load('systems/Rewards') as typeof import('../src/systems/Rewards');
await server.close();

type Run = ReturnType<typeof fresh>;
const take = (w: Run, id: string) => applyReward(REWARD_BY_ID.get(id)!, w);
const failures: string[] = [];
function check(name: string, fn: () => void) {
  const rand = Math.random;
  try { fn(); }
  catch (e) { failures.push(name); process.stderr.write(name + ' ' + (e instanceof Error ? e.stack : String(e)) + '\n'); }
  finally { Math.random = rand; }
}

check('闪现只挡接触', () => {
  for (const kind of ['contact','bullet','zone','blast'] as const) {
    const w = fresh(1, 'scout');
    assert.equal(w.skill.cast(w), false);
    assert.ok(w.hurtPlayer(5, 'contact'));
    w.player.invuln = 0;
    w.skill.state.cooldownLeft = 0;
    w.time = 108;
    assert.ok(w.skill.cast(w));
    assert.equal(w.hurtPlayer(5, kind), kind !== 'contact', kind);
    if (kind !== 'contact') continue;
    const hp = w.player.hp;
    w.hitstop = 0.1;
    w.update(dt, still);
    assert.equal(w.time, 108);
    w.hitstop = 0;
    spawn(w, 'brute', w.player.x, w.player.y);
    for (let i = 0; i < 11; i++) w.update(dt, still);
    assert.equal(w.player.hp, hp);
    w.update(dt, still);
    assert.ok(w.player.hp < hp);
  }
  const w = fresh();
  w.skill.state.cooldownLeft = 0;
  assert.ok(w.skill.cast(w) && w.hurtPlayer(10, 'contact'));
});

const dependent = ['steam','stringLights','stepHere','neon','frostSign','badNews','echo','liveWire',
  'bullseye','lastStop','shieldGift','frostTrail','staticApron','screwLoose','grounded'];
for (const id of dependent) check('空目标与坐标补找 ' + id, () => {
  const w = fresh(), def = LINKS.find(d => d.id === id)!;
  const link = { def, cdLeft: 0, H: 10, weapons: ['arc','missile'] as const };
  w.links.active = [link];
  const e = spawn(w, 'charger', 800);
  e.dead = true;
  const fire = () => {
    w.links.fire(def.on, ['staticApron','shieldGift'].includes(id) ? null : e, 10, 0);
    return w.links.update(0, w);
  };
  w['rebuildGrid']();
  assert.equal(fire(), null);
  assert.deepEqual([link.cdLeft, w.links.effectCount(id)], [0,0]);
  const ghost = spawn(w, 'phantom', 10);
  ghost.phaseClock = ghost.def.phase!.period - 0.01;
  assert.ok(ghost.phased);
  w['rebuildGrid']();
  assert.equal(fire(), null);
  assert.deepEqual([link.cdLeft, w.links.effectCount(id)], [0,0]);
  const neighbor = spawn(w, 'charger', 20);
  w['rebuildGrid']();
  assert.ok(fire());
  assert.deepEqual([link.cdLeft, w.links.effectCount(id)], [def.cd,1]);
  assert.ok(neighbor.hp < neighbor.maxHp || neighbor.chilled || neighbor.burning || neighbor.snareTime > 0);
  assert.equal(fire(), null);
  assert.equal(w.links.effectCount(id), 1);
});

check('空事件不挡同帧后来的有效事件', () => {
  const w = fresh(), def = LINKS.find(d=>d.id==='stringLights')!;
  const live = spawn(w,'charger',500);
  w['rebuildGrid']();
  w.links.active = [{def,cdLeft:0,H:10,weapons:['arc','missile']}];
  w.links.fire('pierceSecond',null,0,0);
  w.links.fire('pierceSecond',live,500,0);
  w.links.update(0,w);
  assert.ok(live.hp < live.maxHp);
  assert.equal(w.links.effectCount(def.id),1);
});

check('坏消息确由击杀冰缓者传火', () => {
  const w = fresh();
  w.links.refresh(['flamethrower','thorns']);
  const e = spawn(w,'charger'), a = spawn(w,'charger',45), b = spawn(w,'charger',-50), c = spawn(w,'charger',95);
  w['rebuildGrid']();
  e.chillTime = 1;
  (weaponDefOf('g_bolt_01').create() as GenericWeapon)['hit'](w,e,999,1,0,0,10);
  assert.ok(e.dead);
  e.x = 900;
  w.links.update(0,w);
  assert.ok(a.burning && b.burning && !c.burning);
  assert.equal(w.links.effectCount('badNews'), 1);
});

function only(w: Run, ...keys: string[]) {
  for (const k of [...ALL_WEAPON_IDS.map(id => 'weapon:' + id), ...ITEM_DEFS.map(d => 'item:' + d.id),
    ...Object.keys(w.player.passiveLevels).map(id => 'passive:' + id), ...ALL_REWARDS.map(r => 'reward:' + r.id)]) {
    if (!keys.includes(k)) w.banished.add(k);
  }
}
for (const id of ['i059','i338']) check('钥匙看实际掉率 ' + id, () => {
  const w = fresh(21);
  only(w,'item:' + id);
  assert.equal(rollUpgrades(w)[0]?.key, 'heal');
  w.difficulty = { ...w.difficulty, chestChanceMul: 0.99 };
  const key = rollUpgrades(w)[0]!;
  assert.equal(key.key, 'item:' + id);
  w.difficulty = { ...w.difficulty, chestChanceMul: 1.01 };
  assert.equal(key.apply(w), false);
  assert.equal(rollUpgrades(w)[0]?.key, 'heal');
});
check('有其他收益的复合钥匙仍能发', () => {
  const w = fresh(21);
  only(w,'item:i117');
  assert.equal(rollUpgrades(w)[0]?.key, 'item:i117');
});
check('第五幕出身赠品也要筛钥匙', () => {
  const gifts = itemsForAct(4,true).filter(d => d.rarity === 1);
  const pos = gifts.findIndex(d => d.id === 'i059');
  assert.ok(pos >= 0);
  for (const chance of [0.6,1]) {
    const w = fresh(21,'monk');
    w.difficulty = { ...w.difficulty, chestChanceMul: chance };
    const seen: string[] = [];
    w.addItem = id => { seen.push(id); return true; };
    Math.random = () => (pos + 0.5) / gifts.length;
    w['applyHomeActOpening']();
    assert.equal(seen.length,1);
    assert.equal(seen[0] === 'i059',chance < 1);
  }
});
check('静默条款看本局生效', () => {
  const w = fresh();
  only(w, 'reward:Q3');
  w.links.refresh(['orbit','thorns']);
  const first = () => rollUpgrades(w)[0]!.key;
  assert.equal(first(), 'heal');
  w.player.invuln = 2;
  w.links.fire('shieldAbsorb',null,0,0);
  w.links.update(dt,w);
  assert.equal(first(), 'heal');
  w.player.invuln = 0;
  w.links.fire('shieldAbsorb',null,0,0);
  w.links.update(6,w);
  w.links.refresh([]);
  assert.equal(first(), 'reward:Q3');
  take(w,'Q1');
  assert.equal(first(), 'heal');
});
check('满联动只过滤提示', () => {
  const w = fresh();
  w.addWeapon('arc');
  w.addWeapon('flamethrower');
  assert.equal(w.links.active.length,3);
  only(w,'weapon:frost');
  const card = rollUpgrades(w)[0]!;
  assert.equal(card.key,'weapon:frost');
  assert.doesNotMatch(card.description,/联动 →/);
  assert.ok(card.apply(w));
  assert.equal(w.links.active.length,3);
});
check('说明符合兑现条件', () => {
  for (const [id, pattern] of [['Q1',/零散增援.*80%/],['Q4',/地上剩余经验/],['Q5',/120/]] as const) assert.match(REWARD_BY_ID.get(id)!.copy,pattern);
  assert.match(ITEM_BY_ID.get('i057')!.desc,/百分点/);
  assert.match(ITEM_BY_ID.get('i058')!.desc,/受伤.*3 秒/);
});

check('铁雨逐关不放回', () => {
  let seed = 12137;
  Math.random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 2**32;
  assert.ok(!rollMutationOffer(999).includes('ironRain'));
  const counts = LEVELS.map(level => {
    const normal = levelEnemyPool(level,180);
    const changed = levelEnemyPool(level,180,0.4).filter((e,i) => e.weight > normal[i]!.weight);
    let seen = false;
    for (let i = 0; i < 512; i++) {
      const offer = rollMutationOffer(3,level);
      assert.equal(new Set(offer).size,3);
      assert.ok(!offer.includes('rangedHorde'));
      if (offer.includes('ironRain')) seen = true;
    }
    assert.equal(seen, !!changed.length, level.id);
    const all = rollMutationOffer(999,level);
    assert.equal(all.length, new Set(all).size);
    assert.equal(all.includes('ironRain'), seen);
    return changed.length;
  });
  process.stdout.write('远程种类 ' + counts.join(',') + '\n');
});

for (const source of ['宝箱','大宝箱','补给','环行证','随身药格','再生苔','急救钟']) check('实际回血 ' + source, () => {
  for (const state of ['禁疗','满血','拒收','少量']) {
    const w = fresh(1,'survivor',{ A6:1 });
    const p = w.player;
    p.hp = state === '满血' ? p.maxHp : state === '禁疗' ? 8 : p.maxHp - 0.125;
    p.healBlocked = state === '禁疗';
    // v1.8.0：低血触发的急救钟另模拟治疗未到账，不能把前置触发条件当成实收。
    if (state === '拒收') p.heal = () => 0;
    const shown: string[] = [];
    w.texts.add = (_x,_y,t) => { shown.push(t); };
    Math.random = () => 0;
    if (source.endsWith('宝箱')) {
      w.spawnChest(0,0,source === '大宝箱');
      w['updatePickups'](dt);
    } else if (source === '补给') w.events['openCrate'](w,{x:0,y:0,warn:0,age:0});
    else if (source === '环行证') {
      w.stormGate = { owner:spawn(w,'keyduchess'),innerRadius:125,outerRadius:250,side:0,angle:0,width:1,t:dt };
      props.updateStormGates(w,dt);
    } else if (source === '再生苔') {
      p.upgradePassive('regen');
      w['updateRegen'](6);
    } else {
      if (state !== '满血') {
        p.hp = 5;
        p.maxHp = 22;
        Object.assign(p.mods, { healMul: 2 });
      }
      if (source === '随身药格') { w.autoPatch = 1; w['updateBasePerFrame'](dt); }
      else { take(w,'U13'); w.update(dt,still); }
    }
    const receipts = shown.filter(t => /HP|环行证|药格|急救钟|不足|^\+/.test(t));
    if (state !== '少量') assert.deepEqual(receipts,[]);
    else assert.match(receipts.join(''), source === '急救钟' || source === '随身药格' ? /\+17/ : /\+0.13/);
  }
});
check('合约兑现分行', () => {
  const w = fresh(1,'survivor',{},'ringKeeper');
  const ys: number[] = [];
  w.texts.add = (_x,y,t) => { if (t.includes('信用点')) ys.push(y); };
  const boss = spawn(w,'emberbrood');
  take(w,'Q6');
  combat.killEnemy(w,boss);
  assert.equal(ys.length,2);
  assert.ok(Math.abs(ys[0]! - ys[1]!) >= 30);
});
assert.deepEqual(failures, []);
process.stdout.write('战斗规则通过，15 条联动、25 关、7 种回血来源\n');
