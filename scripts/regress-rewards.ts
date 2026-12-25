// v1.8.0：在真实关卡中核对挑战、协议与被动，逐组报错便于反向验证
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { SoundFx } from '../src/systems/Audio';
import type { World } from '../src/game/World';
import type { Enemy, EnemyKind } from '../src/entities/Enemy';
import type { BaseLevels } from '../src/systems/BaseTree';

const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const load = (file: string) => server.ssrLoadModule('/src/' + file + '.ts');
const game = await load('game/World') as typeof import('../src/game/World');
const { emptyBaseLevels } = await load('systems/BaseTree') as typeof import('../src/systems/BaseTree');
const { EnemyBullet } = await load('entities/EnemyBullet') as typeof import('../src/entities/EnemyBullet');
const { damageEnemy, killEnemy, applyBurn, tickBurn } = await load('systems/Combat') as typeof import('../src/systems/Combat');
const { ALL_REWARDS, applyReward, REWARD_BY_ID, updateRewards, endPact } = await load('systems/Rewards') as typeof import('../src/systems/Rewards');
const { rollMutationOffer } = await load('systems/Mutations') as typeof import('../src/systems/Mutations');
const { levelEnemyPool } = await load('systems/Levels') as typeof import('../src/systems/Levels');
const { cardBenefit } = await load('systems/CardBenefit') as typeof import('../src/systems/CardBenefit');
const { rollUpgrades, togglePin, markedKey, canPin, banishUpgrade } = await load('systems/Upgrades') as typeof import('../src/systems/Upgrades');
const { ITEM_DEFS } = await load('systems/Items') as typeof import('../src/systems/Items');
const { onVolley } = await load('systems/PassiveHooks') as typeof import('../src/systems/PassiveHooks');
const { ALL_WEAPON_IDS, CATALOG_MAP, weaponDefOf } = await load('weapons/registry') as typeof import('../src/weapons/registry');
const { CHARACTERS } = await load('systems/Characters') as typeof import('../src/systems/Characters');
const { LINKS } = await load('systems/Links') as typeof import('../src/systems/Links');
// v1.8.0：同时核对兜底卡实际显示的收益与提交结果。
const { cardTextOf } = await load('ui/LevelUpScreen') as typeof import('../src/ui/LevelUpScreen');
await server.close();

const dt = 1 / 60;
const still = { x: 0, y: 0 };
const audio = new SoundFx();
function fresh(char = 'survivor', base: Partial<BaseLevels> = {}, mutations: string[] = [], stage = 1, tier: 0 | 2 = 0): World {
  let seed = 5678;
  Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  return new game.World(audio, mutations, { ...emptyBaseLevels(), ...base }, 'eliteHunter', char, { levelIndex: stage - 1, difficultyTier: tier });
}
function spawn(w: World, kind: EnemyKind, x = 120, y = 0) {
  const e = w.spawnEnemy(w.enemyDefOf(kind), x, y, 1, 1);
  if (e.isBoss) w.bosses.register(e, w);
  return e;
}
const take = (w: World, id: string) => applyReward(REWARD_BY_ID.get(id)!, w);
const hit = (w: World, e: Enemy) => damageEnemy(w, e, 20, 1, 0, 0);
const close = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-7, x + ' ≠ ' + y);
function only(w: World, id: string) {
  w.weapons.length = 0;
  w.addWeapon(id);
  return w.weapons[0]!;
}
function restrict(w: World, key: string, other?: string, weapon?: string) {
  for (const id of ALL_WEAPON_IDS) if (id !== weapon) w.banished.add('weapon:' + id);
  for (const item of ITEM_DEFS) w.banished.add('item:' + item.id);
  for (const id of Object.keys(w.player.passiveLevels)) w.banished.add('passive:' + id);
  for (const r of ALL_REWARDS) if ('reward:' + r.id !== key && 'reward:' + r.id !== other) w.banished.add('reward:' + r.id);
}
// v1.8.0：书签必须经本手点钉、选另一张、连升重建。重掷不能复用旧卡或提前退钉。
const voucher = 'reward:U01';
function pinAndDeal(w: World, key: string) {
  take(w, 'P24');
  spawn(w, 'emberbrood');
  w.levelUpCount = 7;
  const hand = rollUpgrades(w);
  const old = hand.find(o => o.key === key);
  const other = hand.find(o => o.key === voucher);
  assert.ok(old && other, key + ' 和重签券同手');
  togglePin(w, key);
  assert.equal(markedKey(w), key);
  assert.equal(other.apply(w), true);
  assert.equal(canPin(w), false);
  w.levelUpCount++;
  const first = rollUpgrades(w).find(o => o.key === key);
  assert.ok(first && first !== old);
  assert.equal(first.slot, 'B');
  assert.equal(old.apply(w), false);
  const again = rollUpgrades(w).find(o => o.key === key);
  assert.ok(again && again !== first);
  assert.equal(again.slot, 'B');
  assert.equal(first.apply(w), false);
  assert.equal(canPin(w), false);
  return again;
}
function expectRefund(w: World, key: string) {
  assert.ok(!rollUpgrades(w).some(o => o.key === key));
  assert.equal(canPin(w), true, key + ' 失效没退书签');
  togglePin(w, voucher);
  assert.equal(markedKey(w), voucher);
}

let groups = 0;
function check(name: string, run: () => void) {
  try {
    run();
    groups++;
  } catch (error) {
    process.stderr.write(name + ' ' + String(error) + '\n');
    process.exitCode = 1;
  }
}

check('K2-1 撤牌与旧局', () => {
  const w = fresh();
  // v1.8.0：奖励状态不能再另存一份完整手牌或过期时间。
  for (const field of ['pinned', 'pin', 'pinUntil', 'pinnedFrom']) assert.ok(!(field in w.rewards), field);
  assert.ok(!ALL_REWARDS.some(r => r.id === 'P03'));
  // v1.8.0：已撤下的卡不可能合法钉上，直接验证真实角标拒绝池外键。
  take(w, 'P24');
  spawn(w, 'emberbrood');
  restrict(w, 'reward:P03');
  assert.ok(!rollUpgrades(w).some(o => o.key === 'reward:P03'));
  togglePin(w, 'reward:P03');
  assert.equal(markedKey(w), undefined);
  assert.ok(canPin(w));
  take(w, 'P03');
  const boss = spawn(w, 'boss');
  assert.deepEqual([hit(w, boss), hit(w, boss)], [4, 20]);
});

check('K2-2 重算与到期', () => {
  const w = fresh();
  const p = w.player;
  p.hp = 41;
  take(w, 'Q2');
  p.upgradePassive('power');
  w.addWeapon('nova');
  assert.equal(p.maxHp, 65);
  close(p.hp / p.maxHp, 0.41);
  w.addItem('i056');
  w.refreshItemMods();
  assert.equal(p.maxHp, 70);
  w.update(dt, { x: 1, y: 0 });
  close(p.moveMul, 1.25);
  close(p.mods.cooldownMul, p.baseCooldownMul * 0.7);
  take(w, 'Q1');
  assert.equal(w.rewards.pact?.def.id, 'Q2');
  p.hp = 21;
  updateRewards(45, w);
  assert.equal(p.maxHp, 107);
  close(p.hp / p.maxHp, 0.3);
  assert.equal(w.rewards.pact, null);
  const a = fresh('knight', { S1: 2 });
  a.player.hp = 0.25;
  take(a, 'Q2');
  assert.equal(a.player.maxHp, 88);
  assert.ok(a.player.hp > 0);
  endPact(a);
  close(a.player.hp, 0.25);
  for (const id of ['bard', 'witchdoctor']) {
    const z = fresh(id);
    take(z, 'Q2');
    z.rewards.pact!.left = dt;
    z.skill.state.cooldownLeft = 0;
    assert.ok(z.skill.cast(z));
    z.update(dt, still);
    close(z.player.mods.areaMul / z.player.baseAreaMul, id === 'bard' ? 1.5 : 1);
    close(z.player.mods.cooldownMul / z.player.baseCooldownMul, id === 'witchdoctor' ? 0.55 : 1);
  }
});

check('K2-3 双王与兑现', () => {
  const w = fresh();
  take(w, 'Q6');
  assert.equal(w.rewards.pact, null);
  const a = spawn(w, 'boss');
  take(w, 'Q6');
  endPact(w, true);
  assert.equal(w.rewards.pactCredits, 0);
  const b = spawn(w, 'embergod');
  assert.deepEqual([hit(w, a), hit(w, b), hit(w, spawn(w, 'brute'))], [33, 20, 20]);
  killEnemy(w, b);
  assert.equal(w.rewards.pactCredits, 0);
  assert.ok(w.player.healBlocked);
  applyBurn(a, 100, w);
  a.burnTick = dt;
  a.burnDps = 100;
  const before = a.hp;
  tickBurn(w, a, 0.2);
  assert.equal(before - a.hp, 33);
  killEnemy(w, a);
  killEnemy(w, a);
  assert.deepEqual([w.rewards.pactCredits, w.rewards.pact, w.player.healBlocked], [80, null, false]);
});
// v1.8.0：当场签约和下一手失效都要复核，不能把临时禁疗写成永久封条。
for (const bag of [false, true]) for (const submit of [false, true]) check('禁疗退还药贴书签 ' + bag + '/' + submit, () => {
  const w = fresh(), key = 'reward:U06';
  if (bag) take(w, 'P12');
  restrict(w, key, voucher);
  const old = pinAndDeal(w, key);
  w.player.hp = 60;
  take(w, 'Q6');
  assert.ok(w.player.healBlocked);
  if (submit) {
    assert.equal(old.apply(w), false);
    assert.ok(canPin(w));
  }
  expectRefund(w, key);
  assert.ok(new Set(w.banished).has(key));
  assert.deepEqual(rollUpgrades(w).map(o => o.key), [voucher]);
  assert.equal(w.rewards.storedReplay, null);
  const target = w.rewards.pact!.target!;
  killEnemy(w, spawn(w, 'boss'));
  assert.ok(w.banished.has(key));
  killEnemy(w, target);
  assert.ok(!w.player.healBlocked && !w.banished.has(key));
  const patch = rollUpgrades(w).find(o => o.key === key)!;
  assert.equal(old.apply(w), false);
  assert.equal(patch.apply(w), true);
  assert.equal(w.player.hp, 78);
  assert.equal(w.rewards.storedUsed, bag);
});
check('邮袋旧药贴与禁疗期间的其他补给', () => {
  const w = fresh();
  const target = spawn(w, 'emberbrood');
  w.player.hp = 42;
  take(w, 'P12');
  take(w, 'U06');
  take(w, 'Q6');
  restrict(w, 'reward:U04', 'reward:U13');
  assert.deepEqual(rollUpgrades(w).map(o => o.key).sort(), ['reward:U04', 'reward:U13']);
  w.time = 29;
  updateRewards(dt, w);
  assert.equal(w.player.hp, 60);
  killEnemy(w, target);
  w.time = 30;
  updateRewards(dt, w);
  updateRewards(dt, w);
  assert.equal(w.player.hp, 78);
  assert.equal(w.rewards.storedReplay, null);
});

// v1.8.0：临时占位的甘露不能挤掉普通补给或单独抽取的可用进化。
check('禁疗只剩重签券，重掷和第四格也不填甘露', () => {
  const w = fresh();
  spawn(w, 'emberbrood');
  take(w, 'Q6');
  restrict(w, voucher, 'reward:U06');
  w.rewards.extraOption = 1;
  const before = w.rewards.rerolls;
  const first = rollUpgrades(w), again = rollUpgrades(w);
  for (const hand of [first, again]) assert.deepEqual(hand.map(o => o.key), [voucher]);
  assert.equal(first[0]!.apply(w), false);
  assert.equal(again[0]!.apply(w), true);
  assert.equal(w.rewards.rerolls, before + 2);
});
for (const state of ['可用', '已封', '试射']) check('禁疗甘露与单独抽取的进化 · ' + state, () => {
  const w = fresh();
  while (!w.weapons[0]!.isMaxed) w.weapons[0]!.levelUp();
  for (let i = 0; i < 3; i++) w.player.upgradePassive('power');
  restrict(w, '');
  spawn(w, 'emberbrood');
  const random = Math.random;
  try {
    Math.random = () => 0.9;
    assert.deepEqual(rollUpgrades(w).map(o => o.key), ['heal']);
    take(w, 'Q6');
    const key = 'evolve:missile_prime';
    if (state === '已封') w.banished.add(key);
    if (state === '试射') w.trialWeapon = { id: 'missile', left: 18 };
    const hand = rollUpgrades(w);
    assert.deepEqual(hand.map(o => o.key), [state === '可用' ? key : 'heal']);
    assert.equal(hand[0]!.apply(w), true);
    assert.equal(w.weapons[0]!.id, state === '可用' ? 'missile_prime' : 'missile');
  } finally { Math.random = random; }
});
function trackTexts(w: World) {
  const shown: string[] = [];
  w.texts.add = (_x, _y, text) => { shown.push(text); };
  return shown;
}
check('禁疗无替代仍能提交一张甘露，明示无收益且不报到账', () => {
  const w = fresh();
  w.player.hp = 60;
  spawn(w, 'emberbrood');
  take(w, 'Q6');
  restrict(w, '');
  w.banishPending = true;
  const hand = rollUpgrades(w);
  assert.deepEqual(hand.map(o => o.key), ['heal']);
  const card = hand[0]!, text = cardTextOf(card, w);
  assert.equal(text.headline, '禁疗中 · 现在不回血');
  assert.equal(text.benefit, '');
  assert.equal(banishUpgrade(w, card.key), false);
  const shown = trackTexts(w);
  assert.equal(card.apply(w), true);
  assert.equal(card.apply(w), false);
  assert.equal(w.player.hp, 60);
  assert.deepEqual(shown, []);
});
check('甘露在签约和解约后重新发牌', () => {
  const w = fresh();
  const target = spawn(w, 'emberbrood');
  restrict(w, '');
  const before = rollUpgrades(w)[0]!;
  take(w, 'Q6');
  assert.equal(before.apply(w), false);
  const during = rollUpgrades(w)[0]!;
  killEnemy(w, target);
  assert.equal(during.apply(w), false);
  assert.equal(rollUpgrades(w)[0]!.apply(w), true);
});
check('甘露按原比例治疗，只报实际到账', () => {
  for (const missing of [70, 0, 0.25, 0.001]) {
    const w = fresh();
    restrict(w, '');
    w.player.hp -= missing;
    const card = rollUpgrades(w)[0]!, shown = trackTexts(w);
    assert.equal(cardTextOf(card, w).headline, '回复 40% 最大生命');
    assert.equal(card.apply(w), true);
    const gain = Math.min(missing, w.player.maxHp * 0.4);
    close(w.player.hp, w.player.maxHp - missing + gain);
    assert.deepEqual(shown, gain === 0 ? [] : [gain < 0.01 ? '不足 0.01' : '+' + gain]);
  }
});

// v1.8.0：同一张已收纳的药贴跨过到点、解约和下一步，提示也只出现一次。
function duePatch() {
  const w = fresh();
  w.player.hp = 42;
  take(w, 'P12');
  take(w, 'U06');
  const target = spawn(w, 'emberbrood', 100);
  take(w, 'Q6');
  const stored = w.rewards.storedReplay;
  assert.ok(stored && stored.def.id === 'U06' && stored.at === 30);
  assert.ok(w.player.healBlocked && w.rewards.pact?.left === Infinity);
  const shown = trackTexts(w);
  const notices = () => shown.filter(t => t === '邮袋隔层 · 烫瓷药贴').length;
  w.time = 30;
  updateRewards(dt, w);
  assert.equal(notices(), 0);
  assert.equal(w.rewards.storedReplay, stored);
  assert.equal(w.player.hp, 60);
  return { w, target, stored, notices };
}
for (const path of ['击破', '解除', '有限计时到期']) check('到点禁疗顺延药贴 · ' + path, () => {
  const { w, target, stored, notices } = duePatch();
  take(w, 'U09');
  endPact(w, true);
  killEnemy(w, spawn(w, 'boss'));
  w.time += 60;
  updateRewards(dt, w);
  assert.ok(w.player.healBlocked && w.rewards.speedBuffLeft < 8);
  assert.equal(stored.at, 30);
  assert.equal(w.rewards.storedReplay, stored);
  if (path === '击破') killEnemy(w, target);
  else if (path === '解除') endPact(w);
  else {
    // 单挑契本来不限时，单独覆盖统一计时入口。
    w.rewards.pact!.left = dt;
    updateRewards(dt, w);
  }
  assert.equal(w.player.healBlocked, false);
  assert.equal(w.rewards.pactCredits, path === '击破' ? 80 : 0);
  assert.equal(w.rewards.storedReplay, stored);
  assert.deepEqual([w.player.hp, notices()], [60, 0]);
  w.time += dt;
  updateRewards(dt, w);
  assert.deepEqual([w.player.hp, notices(), w.rewards.storedReplay], [78, 1, null]);
  updateRewards(dt, w);
  assert.deepEqual([w.player.hp, notices()], [78, 1]);
});
check('药贴等待期间再次签约，技能击破解约后等顿帧结束', () => {
  const { w, target, stored, notices } = duePatch();
  endPact(w);
  take(w, 'Q6');
  updateRewards(dt, w);
  assert.equal(w.rewards.storedReplay, stored);
  w['rebuildGrid']();
  target.hp = 1;
  w.skill.state.cooldownLeft = 0;
  assert.ok(w.skill.cast(w));
  assert.ok(target.dead && !w.player.healBlocked && w.hitstop > 0);
  while (w.hitstop > 0) w.update(dt, still);
  assert.deepEqual([w.player.hp, notices()], [60, 0]);
  w.update(dt, still);
  assert.deepEqual([w.player.hp, notices()], [78, 1]);
});
// v1.8.0：僚机在奖励结算之前出手，击破当步还不能重放，下一步要避开解约飘字。
check('僚机先于奖励击破目标，下一步才补药贴', () => {
  const { w, target, stored } = duePatch();
  const positions = new Map<string, number>();
  w.texts.add = (_x, y, text) => { positions.set(text, y); };
  take(w, 'U10');
  Object.assign(w.skill.passive.minions[0]!, { x: target.x, y: target.y });
  target.hp = 1;
  w['rebuildGrid']();
  w.update(dt, still);
  assert.ok(target.dead && !w.player.healBlocked);
  assert.equal(w.rewards.storedReplay, stored);
  assert.equal(w.player.hp, 60);
  while (w.hitstop > 0) w.update(dt, still);
  w.update(dt, still);
  assert.equal(w.player.hp, 78);
  assert.ok(positions.get('单挑契 · +80 信用点')! - positions.get('邮袋隔层 · 烫瓷药贴')! >= 32);
});
for (const end of ['阵亡', '撤离']) check('待补发药贴不进演出和下一局 · ' + end, () => {
  const { w, notices } = duePatch();
  endPact(w);
  if (end === '阵亡') w.burnPlayer(10000);
  else w.evacuated = true;
  assert.ok(w.ended);
  const hp = w.player.hp;
  for (let i = 0; i < 60; i++) w.update(dt, still);
  assert.deepEqual([w.player.hp, notices()], [hp, 0]);
  const next = fresh();
  assert.deepEqual([next.player.healBlocked, next.rewards.storedReplay, next.rewards.storedUsed], [false, null, false]);
});
check('禁疗不改变重签券、行军糖、空投和急救钟的收纳规则', () => {
  for (const id of ['U09', 'U04', 'U13']) {
    const w = fresh();
    spawn(w, 'boss');
    take(w, 'P12');
    const rerolls = w.rewards.rerolls;
    take(w, 'U01');
    assert.deepEqual([w.rewards.rerolls, w.rewards.storedReplay], [rerolls + 2, null]);
    take(w, id);
    take(w, 'Q6');
    w.rewards.speedBuffLeft = w.rewards.healOnLowLeft = 0;
    w.airdropPending = null;
    w.time = 30;
    const shown = trackTexts(w);
    updateRewards(dt, w);
    assert.ok(w.player.healBlocked && !w.rewards.storedReplay);
    assert.deepEqual(shown, ['邮袋隔层 · ' + REWARD_BY_ID.get(id)!.name]);
    if (id === 'U09') assert.equal(w.rewards.speedBuffLeft, 8);
    if (id === 'U04') assert.ok(w.airdropPending);
    if (id === 'U13') assert.equal(w.rewards.healOnLowLeft, 8);
  }
});

// v1.8.0：自爆和临终礼炮都不计击杀。跨过整笔、重复结算和封顶时核对两种挑战。
for (const id of ['Q1', 'Q5']) check('自爆不记账 ' + id, () => {
  const w = fresh();
  take(w, id);
  for (let i = 0; i < 15; i++) w['detonate'](spawn(w, 'bomber', 400));
  assert.deepEqual([w.kills, w.rewards.pactKills, w.rewards.pactCredits], [0, 0, 0]);
  for (let i = 1; i <= 135; i++) {
    killEnemy(w, spawn(w, 'brute'), false);
    const enemy = spawn(w, 'bomber');
    killEnemy(w, enemy);
    killEnemy(w, enemy);
    assert.deepEqual([w.kills, w.rewards.pactKills, w.rewards.pactCredits],
      [i, i, id === 'Q5' ? Math.min(120, Math.floor(i / 15) * 12) : 0]);
  }
  const last = fresh('survivor', { S8: 1 });
  take(last, id);
  for (let i = 0; i < 15; i++) spawn(last, 'brute', 40);
  last['rebuildGrid']();
  last.burnPlayer(10000);
  assert.deepEqual([last.lastStandKills, last.baseBonus], [15, 60]);
  assert.deepEqual([last.kills, last.rewards.pactKills, last.rewards.pactCredits], [0, 0, 0]);
});

check('K2-3 禁疗入口', () => {
  for (const id of ['vampire', 'survivor', 'witchdoctor', 'saint']) {
    const w = fresh(id, {}, ['regenerator']);
    const p = w.player;
    p.hp = 10;
    const boss = spawn(w, 'boss', 100);
    w['rebuildGrid']();
    take(w, 'Q6');
    assert.equal(p.heal(1), 0);
    w.skill.state.cooldownLeft = 0;
    w.skill.cast(w);
    hit(w, boss);
    for (let i = 0; i < 20; i++) w.skill.onKill(w, boss);
    w.skill.update(dt, w);
    p.update(dt, still);
    take(w, 'U06');
    take(w, 'U13');
    take(w, 'U04');
    w.airdropPending!.t = dt;
    w.spawnChest(0, 0, false);
    for (const link of LINKS) if (link.id === 'mech' || link.id === 'poisonMed') link.run(w, null, 0, 0, 0);
    w.update(dt, still);
    assert.deepEqual([p.hp, p.healOverflow, w.airdropPending], [10, 0, null], id);
    killEnemy(w, boss);
    close(p.heal(10), 10);
  }
  const w = fresh();
  const spec = [...CATALOG_MAP.values()].find(c => c.modifiers.includes('lifesteal') && c.archetype === 'nova')!;
  const wp = only(w, spec.id);
  spawn(w, 'boss', 35);
  w['rebuildGrid']();
  w.player.hp = 10;
  take(w, 'Q6');
  wp.update(dt, w);
  close(w.player.hp, 10);
});

check('K2-3 禁疗时不能提示回血', () => {
  const w = fresh('survivor', { S3: 1, A6: 1 });
  const boss = spawn(w, 'boss', 150);
  w.stormGate = { owner: boss, innerRadius: 100, outerRadius: 200, side: 1, t: dt, angle: 0, width: 1 };
  w.player.hp = 10;
  take(w, 'Q6');
  const shown: string[] = [];
  w.texts.add = (_x, _y, text) => { shown.push(text); };
  w.update(dt, still);
  assert.deepEqual([w.gateHealUsed, w.autoPatch, w.player.hp], [true, 0, 10]);
  assert.ok(!shown.some(t => /随身药格 \+|环行证 \+/.test(t)));
});

check('K2-4 协议池', () => {
  // v1.8.0：在有投射敌人的第六关检查完整协议池。
  const ids = rollMutationOffer(999, fresh('survivor', {}, [], 6).level);
  assert.ok(!ids.includes('rangedHorde') && ids.includes('ironRain'));
  assert.equal(ids.length, new Set(ids).size);
  const w = fresh('survivor', {}, [], 6, 2);
  assert.equal(w.spawner.rangedAdd, 0, '关卡与难度不加入协议权重');
  const z = fresh('survivor', {}, ['ironRain'], 15);
  assert.deepEqual(levelEnemyPool(z.level, 100, 0.4), levelEnemyPool(z.level, 100), '没有投射敌人的关不引入新种类');
});
check('K2-4 只调整已登场的投射敌人', () => {
  for (const [id, add] of [['rangedHorde', 0.3], ['ironRain', 0.4]] as const) {
    const w = fresh('survivor', {}, [id], 6, 2);
    assert.equal(w.difficulty.rangedEnemyChanceAdd, add);
    for (const t of [0, 25, 45]) {
      const pool = levelEnemyPool(w.level, t, add);
      assert.deepEqual(pool.map(o => o.value), ['swarmer', 'spitter', 'sentry'].slice(0, t === 0 ? 1 : t === 25 ? 2 : 3));
      for (const [i, o] of pool.entries()) close(o.weight, [1.5, 0.65 * (1 + add), 0.45 * (1 + add)][i]!);
    }
    const count = (mut: string[]) => {
      const z = fresh('survivor', {}, mut, 6, 2);
      z.time = 60;
      let ranged = 0;
      for (let i = 0; i < 900; i++) {
        z.spawner.update(0.5, z);
        ranged += z.enemies.filter(e => e.def.ranged).length;
        z.enemies.length = 0;
      }
      return ranged;
    };
    assert.ok(count([id]) > count([]));
    if (id === 'ironRain') close(w.difficulty.enemyDamageMul, fresh('survivor', {}, [], 6, 2).difficulty.enemyDamageMul * 1.25);
  }
});

check('K2-5 突袭预警与冲锋', () => {
  for (const [stage, random] of [[1, 0], [6, 0.5], [6, 0.99]] as const) {
    const w = fresh('survivor', {}, ['ironRain'], stage, 2);
    w.time = 60;
    Math.random = () => random;
    const e = w.spawner.spawnRaider(w, 0, 'swift');
    assert.equal(e.def.kind, stage === 1 ? 'swarmer' : random === 0.5 ? 'spitter' : 'sentry');
    e.x = 100;
    e.y = 0;
    let warnings = 0;
    let rush = 0;
    for (let i = 0; i < 600; i++) {
      const phase = e.dashPhase;
      const x = e.x;
      e.update(dt, 0, 0);
      if (e.dashPhase === 'windup') warnings++;
      if (phase === 'dash' && e.x < x) rush++;
    }
    assert.ok(warnings >= 53 && warnings <= 56 && rush >= 40, e.def.name);
  }
  const regular = fresh('survivor', {}, [], 3, 2);
  regular.time = 60;
  Math.random = () => 0.99;
  const charger = regular.spawner.spawnRaider(regular, 0, 'swift');
  assert.equal(charger.def, regular.enemyDefOf('charger'), '原生冲锋不改');
  const w = fresh();
  assert.equal(w.spawner.spawnRaider(w, 0, 'swift').def.dash, undefined);
});

check('K2-6 停摆、顿帧与复动', () => {
  const w = fresh();
  const boss = spawn(w, 'boss', 450);
  const bug = spawn(w, 'swarmer', 200);
  const bullet = new EnemyBullet(0, 0, 0, 100, 8, 1, '#fff');
  w.enemyProjectiles.push(bullet);
  w.armBlast(0, 0, 40, 4, dt, '#fff');
  take(w, 'U03');
  w.hitstop = dt;
  w.update(dt, still);
  assert.equal(w.timeStopLeft, 3);
  w.weapons.length = 0;
  for (let i = 0; i < 180; i++) {
    w.hitstop = 0;
    w.update(dt, still);
  }
  assert.deepEqual([bullet.x, bullet.age, bullet.life, bullet.dead, bug.age, w.damageTaken], [0, 0, 1, false, 0, 4]);
  close(boss.age, 2.1);
  close(w.bosses['runtimes'].get(boss)!.cycleT, 2.1);
  w.update(dt, still);
  assert.ok(bullet.dead && bullet.age > 0 && w.damageTaken > 4);
  take(w, 'U03');
  const last = new EnemyBullet(30, 0, 0, 100, 8, 1, '#fff');
  w.enemyProjectiles.push(last);
  w.player.dead = true;
  w.update(dt, still);
  assert.equal(last.age, 0);
});
check('K2-6 邮袋重放和跨帧恢复', () => {
  const w = fresh();
  take(w, 'P12');
  take(w, 'U03');
  w.timeStopLeft = 0;
  w.rewards.storedReplay!.at = dt;
  const b = new EnemyBullet(42, 0, Math.PI, 100, 8, 1, '#fff');
  w.enemyProjectiles.push(b);
  w.update(dt, still);
  close(b.x, 42);
  close(w.timeStopLeft, 3 - dt);
  w.timeStopLeft = dt / 2;
  w.update(dt, still);
  close(b.x, 42 - 50 * dt);
  close(b.life, 1 - dt / 2);
  close(b.age, dt / 2);
});
check('K2-6 烬环致死链', () => {
  for (const storm of [true, false]) {
    const w = fresh('saint', { S9: 1 }, ['secondWind']);
    take(w, 'P29');
    for (const hp of [15, 65, 65, 1, 0]) {
      w.player.hp = 1;
      w.player.invuln = storm ? 9 : 0;
      if (storm) w.burnPlayer(2);
      else w.hurtPlayer(20);
      assert.deepEqual([w.player.hp, w.player.dead], [hp, hp === 0]);
    }
    assert.ok(w.rewards.usedLethal);
  }
  const w = fresh();
  w.player.hp = 1;
  w.player.invuln = 9;
  take(w, 'P29');
  w.burnPlayer(2);
  assert.ok(w.rewards.usedLethal && !w.player.dead);
  w.burnPlayer(2);
  assert.ok(w.player.dead);
});

for (const id of ['P04', 'P30', 'U11', 'F3']) check('K2-7 ' + id, () => {
  const w = fresh('survivor', id === 'F3' ? { F3: 1 } : {});
  const wp = only(w, 'g_bolt_06');
  for (let i = 1; i < 5; i++) wp.levelUp();
  w.addItem('i011');
  w.addItem('i012');
  spawn(w, 'brute', 180);
  w['rebuildGrid']();
  wp.update(dt, w);
  wp.update(dt, w);
  const src = w.projectiles[0]!;
  if (id !== 'F3') take(w, id);
  w.rewards.soloVolleys = 2;
  w.rewards.primeVolleys = w.rewards.tailVolleys = 5;
  onVolley(w, wp, 0);
  const c = w.projectiles[1]!;
  assert.ok(c?.echo && c.pierceFalloff && !c.onHit);
  assert.deepEqual([c.weapon, c.radius, c.speed, c.pierce, c.scale], [wp.id, src.radius, src.speed, 3, src.scale]);
  assert.notEqual(c.hitSet, src.hitSet);
  close(c.damage, src.damage * (id === 'F3' ? 0.35 : id === 'U11' ? 0.4 : 0.5));
  w.projectiles.shift();
  const values: number[] = [];
  for (let i = 0; i < 3; i++) {
    spawn(w, 'brute', c.x + c.vx * dt, c.y + c.vy * dt);
    w['rebuildGrid']();
    w['updateProjectiles'](dt, (_world, _enemy, dmg, _dx, _dy, _knock, opts) => {
      assert.equal(opts?.weapon, wp.id);
      values.push(dmg);
      return dmg;
    });
  }
  assert.equal(values.length, 3);
  values.forEach((v, i) => close(v, c.damage * 0.85 ** i));
  assert.equal(src.hitSet.size, 0);
});

check('K2-8 全武器与进化', () => {
  const continuous = ['orbit', 'orbit_prime', 'thorns', 'flamethrower', 'wolf', 'beam', 'aura', 'summon'];
  for (const id of [...ALL_WEAPON_IDS, 'missile_prime', 'orbit_prime']) {
    const wp = weaponDefOf(id).create();
    const arch = CATALOG_MAP.get(id)?.archetype ?? id;
    assert.equal(wp.remainingCooldown !== null, !continuous.includes(arch), id);
    if (!continuous.includes(arch)) {
      assert.equal(typeof wp.remainingCooldown, 'number', id);
      wp.readyNow();
      assert.equal(wp.remainingCooldown, 0, id);
    }
  }
  const w = fresh();
  const turret = [...CATALOG_MAP.values()].find(c => c.archetype === 'turret' && c.stats.count[0] === 1)!;
  const wp = only(w, turret.id);
  wp.update(dt, w);
  assert.equal(wp.remainingCooldown, null);
  restrict(w, 'reward:U07');
  assert.ok(!rollUpgrades(w).some(o => o.key === 'reward:U07'));
});
check('K2-8 选最长、初武、补位与钉卡', () => {
  const w = fresh('survivor', { F4: 1 });
  w.addWeapon('nova');
  const [a, b] = w.weapons;
  take(w, 'U07');
  assert.deepEqual([a!.remainingCooldown, b!.remainingCooldown], [0.4, 0]);
  b!.update(dt, w);
  w.onBossArrive();
  assert.ok(a!.remainingCooldown === 0 && b!.remainingCooldown! > 0);
  restrict(w, 'reward:U07', voucher);
  const opt = pinAndDeal(w, 'reward:U07');
  assert.equal(cardBenefit(opt, w).target, weaponDefOf('nova').name);
  only(w, 'flamethrower');
  w.onBossArrive();
  assert.ok(!('cooldown' in w.weapons[0]!));
  assert.equal(opt.apply(w), false);
  assert.ok(canPin(w));
  expectRefund(w, opt.key);
});
// v1.8.0：在重建前让所有冷却归零，不依赖旧卡提交或封条代为退钉。
for (const reroll of [false, true]) check('轴承失效退钉一次 ' + (reroll ? '重掷' : '连升'), () => {
  const w = fresh();
  const key = 'reward:U07';
  restrict(w, key, voucher, 'missile');
  take(w, 'P24');
  spawn(w, 'emberbrood');
  w.levelUpCount = 7;
  const hand = rollUpgrades(w);
  assert.ok(hand.some(o => o.key === key));
  togglePin(w, key);
  assert.equal(markedKey(w), key);
  assert.equal(hand.find(o => o.key === 'weapon:missile')!.apply(w), true);
  assert.ok(!canPin(w));
  w.levelUpCount++;
  const old = reroll ? rollUpgrades(w).find(o => o.key === key) : undefined;
  if (reroll) assert.equal(old?.slot, 'B');
  for (const weapon of w.weapons) weapon.readyNow();
  expectRefund(w, key);
  assert.equal(old?.apply(w), reroll ? false : undefined);
  // 再重掷撤销暂钉，机会还在。重新钉住重签券并兑现后，旧轴承不能再退一次。
  const again = rollUpgrades(w);
  assert.ok(canPin(w) && !again.some(o => o.key === key));
  togglePin(w, voucher);
  assert.equal(markedKey(w), voucher);
  assert.equal(again.find(o => o.key === 'weapon:missile')!.apply(w), true);
  assert.ok(!canPin(w));
  w.levelUpCount++;
  const pinned = rollUpgrades(w).find(o => o.key === voucher)!;
  assert.equal(pinned.slot, 'B');
  assert.equal(pinned.apply(w), true);
  w.levelUpCount++;
  rollUpgrades(w);
  assert.equal(pinned.apply(w), false);
  assert.ok(!canPin(w));
  togglePin(w, voucher);
  assert.equal(markedKey(w), undefined);
});
check('K2-8 换位、临时武器失效与全就绪', () => {
  const w = fresh('survivor', { F4: 1 });
  restrict(w, 'reward:U07');
  w.addWeapon('grenade');
  w.weapons.reverse();
  w.onBossArrive();
  assert.deepEqual(w.weapons.map(x => x.remainingCooldown), [0, 0.4]);
  take(w, 'U07');
  assert.ok(!rollUpgrades(w).some(o => o.key === 'reward:U07'));
  w.addWeapon('nova');
  w.trialWeapon = { id: 'nova', left: dt };
  assert.ok(rollUpgrades(w).some(o => o.key === 'reward:U07'));
  w['expireTrialWeapon']();
  assert.ok(!rollUpgrades(w).some(o => o.key === 'reward:U07'));
  w.addWeapon('frost');
  assert.ok(rollUpgrades(w).some(o => o.key === 'reward:U07'));
});
check('K2-8 连发不吞弹', () => {
  const w = fresh();
  const wp = only(w, 'g_bolt_06');
  while (!wp.isMaxed) wp.levelUp();
  spawn(w, 'boss');
  w['rebuildGrid']();
  wp.update(dt, w);
  wp.update(dt, w);
  take(w, 'U07');
  assert.equal(wp.remainingCooldown, 0);
  wp.update(dt, w);
  assert.equal(wp.remainingCooldown, 0);
  for (let i = 0; i < 30; i++) wp.update(dt, w);
  assert.ok(w.projectiles.length > CATALOG_MAP.get(wp.id)!.stats.count[4]!);
});
check('K2-8 邮袋重放与计时尾差', () => {
  const w = fresh();
  const a = w.weapons[0]!;
  a.update(0.4 - Number.EPSILON, w);
  restrict(w, 'reward:U07');
  assert.equal(a.remainingCooldown, 0);
  assert.ok(!rollUpgrades(w).some(o => o.key === 'reward:U07'));
  w.addWeapon('nova');
  take(w, 'P12');
  take(w, 'U07');
  assert.equal(w.weapons[1]!.remainingCooldown, 0);
  const b = only(w, 'grenade');
  assert.ok(b.remainingCooldown! > 0);
  w.time = 30;
  updateRewards(dt, w);
  assert.equal(b.remainingCooldown, 0);
  assert.equal(w.rewards.storedReplay, null);
  const empty = fresh();
  take(empty, 'P12');
  take(empty, 'U07');
  only(empty, 'orbit');
  const before = empty.texts.count;
  empty.time = 30;
  updateRewards(dt, empty);
  assert.equal(empty.texts.count, before, '没有可重置对象时不报重放成功');
  assert.equal(empty.rewards.storedReplay, null);
});

check('K2-9 原镖折返、回程票与回执', () => {
  const w = fresh();
  const wp = only(w, 'g_boomerang_01');
  const spec = CATALOG_MAP.get(wp.id)!;
  const second = [...CATALOG_MAP.values()].find(c => c.modifiers.includes('execute') && c.archetype === 'bolt')!;
  w.addWeapon(second.id);
  take(w, 'P01');
  const e = spawn(w, 'brute', 100);
  e.hp = 10000;
  spawn(w, 'brute', 200, 150);
  w['rebuildGrid']();
  wp.update(dt, w);
  const q = w.projectiles[0]!;
  const cd = wp.remainingCooldown!;
  let max = 0;
  let turns = 0;
  const initial = e.hp;
  for (let i = 0; i < 120 && !q.dead; i++) {
    const prev = q.vx;
    w['updateProjectiles'](dt);
    max = Math.max(max, q.x);
    if (prev > 0 && q.vx < 0) {
      turns++;
      assert.ok(!q.hitSet.has(e));
      assert.equal(wp.remainingCooldown, cd);
      w.player.y = 20;
    }
    if (prev < 0 && !q.dead) assert.ok(q.vx <= 0 && q.vy > 0 && !q.target);
    assert.ok(w.projectiles.length === 1 && w.projectiles[0] === q);
  }
  close(max, spec.stats.range[0]!);
  assert.ok(q.dead && turns === 1);
  assert.equal(initial - e.hp, Math.round(q.damage) * 2);
  close(wp.remainingCooldown!, cd - spec.stats.cooldown[0]! * 0.12);
  assert.equal(w.links.update(dt, w)?.def.id, 'receipt');
  assert.equal(w.gems.at(-1)?.value, 2);
});
check('K2-9 回程击杀、拆线与试射失效', () => {
  for (const expire of [false, true]) {
    const w = fresh();
    const wp = only(w, 'g_boomerang_01');
    w.addWeapon('missile');
    const e = spawn(w, 'brute', 100);
    w['rebuildGrid']();
    wp.update(dt, w);
    if (expire) {
      w.trialWeapon = { id: wp.id, left: dt };
      w['expireTrialWeapon']();
    }
    for (let i = 0; i < 70; i++) w['updateProjectiles'](dt);
    const before = e.hp;
    const fired = w.links.update(dt, w);
    assert.equal(fired?.def.id, expire ? undefined : 'screwLoose');
    assert.equal(e.hp < before, !expire);
  }
  const w = fresh();
  const wp = only(w, 'g_boomerang_01');
  w.addWeapon([...CATALOG_MAP.values()].find(c => c.modifiers.includes('execute') && c.archetype === 'bolt')!.id);
  const e = spawn(w, 'brute', 100);
  w['rebuildGrid']();
  wp.update(dt, w);
  for (let i = 0; i < 30; i++) w['updateProjectiles'](dt);
  e.hp = 1;
  for (let i = 0; i < 35; i++) w['updateProjectiles'](dt);
  assert.ok(e.dead);
  const count = w.gems.length;
  assert.equal(w.links.update(dt, w)?.def.id, 'receipt');
  assert.equal(w.gems.length, count + 1);
});
check('K2-9 脉冲独立计数', () => {
  for (const targets of [0, 1, 2]) {
    const w = fresh();
    const wp = only(w, 'g_nova_01');
    take(w, 'P26');
    for (let j = 0; j < targets; j++) spawn(w, 'brute', 25 + j * 10);
    w['rebuildGrid']();
    wp.update(dt, w);
    const base = CATALOG_MAP.get(wp.id)!.stats.cooldown[0]!;
    for (let i = 0; i < 24; i++) wp.update(dt, w);
    close(wp.remainingCooldown!, base * (targets === 1 ? 0.75 : 1) - 24 * dt);
  }
});
check('K2-10 骑士保护与换波', () => {
  const w = fresh('knight');
  take(w, 'P29');
  w.player.hp = 1;
  assert.ok(!w.hurtPlayer(100));
  assert.ok(!w.rewards.usedLethal, '骑士先挡住，工牌仍在');
  w.player.hp = w.player.maxHp;
  for (const wave of [1, 2]) {
    w.spawner.wave = wave;
    w.player.invuln = 0;
    assert.equal(w.hurtPlayer(20), false);
    close(w.player.invuln, 0.3);
    w.player.update(0.29, still);
    assert.equal(w.hurtPlayer(20, 'bullet'), false);
    w.player.update(0.02, still);
    assert.ok(w.hurtPlayer(20, 'zone'));
  }
});
check('K2-10 角色说明', () => {
  const copy: Record<string, RegExp> = {
    survivor: /4.*1/, scout: /闪现.*灼烧/, bulwark: /60.*20%/, pyro: /灼烧.*25%/, frostwitch: /减速.*3/,
    volt: /240/, vampire: /4%/, engineer: /8%/, beast: /4.*10/, duelist: /两成.*翻倍/,
    alchemist: /基础.*翻倍/, monk: /静止.*40%/, reaper: /关主.*35%/, bard: /新星.*50%/, assassin: /匿踪.*普通/,
    knight: /0\.3/, witchdoctor: /冷却.*45%/, gunslinger: /200.*20%/, saint: /50%/, trickster: /经验.*信用点.*20%/,
  };
  assert.equal(CHARACTERS.length, 20);
  for (const c of CHARACTERS) assert.match(c.desc + c.passive + c.skill.name + c.skill.desc, copy[c.id]!, c.name);
});

// v1.8.0：在真实角色开局中背向来敌移动，目录镖必须以敌人为去程中心，回程仍追玩家
check('复评1 背向追兵与扇形', () => {
  for (const id of ['duelist', 'reaper']) {
    const w = fresh(id);
    const wp = w.weapons[0]!;
    const spec = CATALOG_MAP.get(wp.id)!;
    const target = spawn(w, 'brute', -100);
    const phantom = spawn(w, 'phantom', 35);
    phantom.phaseClock = phantom.def.phase!.period - 0.01;
    phantom.stun = 1;
    const hp = target.hp;
    w.update(dt, { x: 1, y: 0 });
    assert.ok(w.projectiles[0]!.vx < 0 && w.player.facing.x > 0, id);
    for (let j = 0; j < 20; j++) w.update(dt, { x: 1, y: 0 });
    assert.ok(target.hp < hp && w.player.x > 0, id);
    while (!wp.isMaxed) wp.levelUp();
    w.projectiles.length = 0;
    w.enemies.length = 0;
    const other = spawn(w, 'brute', w.player.x, w.player.y + 80);
    w['rebuildGrid']();
    wp.readyNow();
    wp.update(dt, w);
    assert.equal(w.projectiles.length, spec.stats.count[4]);
    w.projectiles.forEach((q, i) => {
      const angle = Math.PI / 2 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.45;
      close(q.vx / q.speed, Math.cos(angle));
      close(q.vy / q.speed, Math.sin(angle));
    });
    other.y += 2000;
    w['rebuildGrid']();
    wp.readyNow();
    const before = w.projectiles.length;
    wp.update(dt, w);
    close(w.projectiles[before]!.vx, w.projectiles[before]!.speed);
  }
});

check('复评1 射程内优先关主和成排追兵', () => {
  const w = fresh('reaper');
  const wp = w.weapons[0]!;
  spawn(w, 'brute', 80);
  spawn(w, 'brute', -100);
  spawn(w, 'brute', -150);
  w['rebuildGrid']();
  wp.update(dt, w);
  assert.ok(w.projectiles[0]!.vx < 0);
  spawn(w, 'boss', 0, 170);
  w['rebuildGrid']();
  wp.readyNow();
  wp.update(dt, w);
  close(w.projectiles.at(-1)!.vy, w.projectiles.at(-1)!.speed);
});

// v1.8.0：从实际发出的卡取受益行，检查普通抽选、仅余一张时补位、钉卡和主备交换
for (const [arch, id, count] of [['boomerang', 'P01', 41], ['nova', 'P26', 43]] as const) {
  check('复评2 受益与发牌 ' + id, () => {
    const key = 'reward:' + id;
    const all = [...CATALOG_MAP.values()].filter(s => s.archetype === arch);
    assert.equal(all.length, count);
    const w = fresh();
    const first = all[0]!.id;
    only(w, first);
    let opt;
    for (let i = 0; i < 500 && !opt; i++) opt = rollUpgrades(w).find(o => o.key === key);
    assert.ok(opt, key + ' 正常抽选');
    const card = opt;
    restrict(w, key, voucher);
    for (const weapon of [arch, ...all.map(spec => spec.id)]) {
      only(w, weapon);
      const benefit = cardBenefit(card, w);
      assert.equal(benefit.inactive, false, weapon);
      assert.equal(benefit.target, weaponDefOf(weapon).name);
      assert.ok(rollUpgrades(w).some(o => o.key === key), weapon);
    }
    only(w, 'missile');
    w.addWeapon(first);
    w.addWeapon(arch);
    assert.equal(cardBenefit(card, w).target, weaponDefOf(first).name + ' 等 2 件');
    w.weapons.reverse();
    const guaranteed = pinAndDeal(w, key);
    assert.ok(guaranteed);
    assert.equal(cardBenefit(guaranteed, w).target, weaponDefOf(arch).name + ' 等 2 件');
    only(w, 'missile');
    assert.ok(cardBenefit(card, w).inactive);
    expectRefund(w, key);
    assert.equal(guaranteed.apply(w), false);
    only(w, first);
    const picked = rollUpgrades(w).find(o => o.key === key);
    assert.ok(picked);
    assert.equal(picked.apply(w), true);
    w.levelUpCount++;
    assert.ok(w.rewards.owned.has(id));
    assert.ok(!rollUpgrades(w).some(o => o.key === key));
  });
}

// v1.8.0：第一击引起碎瓷，第二只仍在范围查询快照中。真实击杀应派发，已经死去的邻居不能占次数
for (const id of ['boomerang', 'g_boomerang_01']) check('复评3 回程连锁 ' + id, () => {
  for (const link of ['receipt', 'screwLoose']) {
    const w = fresh();
    const wp = only(w, id);
    w.addWeapon(link === 'receipt' ? [...CATALOG_MAP.values()].find(c => c.modifiers.includes('execute') && c.archetype === 'bolt')!.id : 'missile');
    take(w, 'P18');
    take(w, 'P01');
    const a = spawn(w, 'elite', 110);
    const b = spawn(w, 'brute', 110);
    a.hp = b.hp = 10000;
    w['rebuildGrid']();
    const fired: string[] = [];
    const fire = w.links.fire.bind(w.links);
    w.links.fire = (on, e, x, y) => {
      if (on === 'returnHit') fired.push(e!.def.kind + '-' + e!.dead);
      fire(on, e, x, y);
    };
    wp.readyNow();
    wp.update(dt, w);
    const cd = wp.remainingCooldown!;
    const step = () => id === 'boomerang' ? wp.update(dt, w) : w['updateProjectiles'](dt);
    for (let n = 0; n < (id === 'boomerang' ? 56 : 30); n++) step();
    assert.ok(a.hp < 10000 && b.hp < 10000 && !fired.length);
    a.hp = b.hp = 1;
    let before = 0;
    for (let n = 0; n < 60 && !a.dead; n++) {
      before = wp.remainingCooldown!;
      step();
    }
    assert.ok(a.dead && b.dead);
    assert.deepEqual(fired, ['elite-true']);
    if (id !== 'boomerang') assert.deepEqual([...w.projectiles[0]!.hitSet], [a]);
    const base = CATALOG_MAP.get(id)?.stats.cooldown[0] ?? 1.6;
    close(wp.remainingCooldown!, Math.max(0, before - (id === 'boomerang' ? dt : 0) - base * 0.12));
    assert.ok(wp.remainingCooldown! < cd);
    const gems = w.gems.length;
    // v1.8.0：回执仍落石。两只都已死，拆线没有目标，不能扣冷却或记生效。
    assert.equal(w.links.update(dt, w)?.def.id, link === 'receipt' ? link : undefined);
    if (link === 'screwLoose') {
      assert.equal(w.links.active.find(l => l.def.id === link)!.cdLeft, 0);
      assert.equal(w.links.effectCount(link), 0);
    }
    assert.equal(w.gems.length - gems, link === 'receipt' ? 1 : 0);
    assert.equal(w.links.update(dt, w), null);
  }
});
for (const id of ['nova', 'g_nova_01']) check('复评3 脉冲连锁 ' + id, () => {
  const w = fresh();
  const wp = only(w, id);
  take(w, 'P18');
  take(w, 'P26');
  const a = spawn(w, 'elite', 10);
  const b = spawn(w, 'brute', 10);
  a.hp = b.hp = 1;
  w['rebuildGrid']();
  wp.readyNow();
  wp.update(dt, w);
  const cd = wp.remainingCooldown!;
  for (let i = 0; i < 40; i++) wp.update(dt, w);
  assert.ok(a.dead && b.dead);
  close(wp.remainingCooldown!, cd * 0.75 - 40 * dt);
});

// v1.8.0：覆盖所有空场重试入口，重置与关主登场均不能绕过索敌间隔
check('复评4 索敌重试全入口', () => {
  const types = ['bolt', 'missile', 'chain', 'lob'];
  const ids = ['missile', 'missile_prime', 'grenade', 'arc', ...[...CATALOG_MAP.values()].filter(c => types.includes(c.archetype)).map(c => c.id)];
  for (const id of ids) {
    const w = fresh('survivor', { F4: 1 });
    const wp = only(w, id);
    wp.readyNow();
    wp.update(dt, w);
    assert.equal(wp.remainingCooldown, 0, id);
    restrict(w, 'reward:U07');
    assert.ok(!rollUpgrades(w).some(o => o.key === 'reward:U07'), id);
    spawn(w, 'boss', 60);
    w['rebuildGrid']();
    wp.update(dt, w);
    assert.equal(wp.remainingCooldown, 0, id + ' 不应提前索敌');
    assert.equal(w.projectiles.length, 0, id);
    for (let i = 0; i < 10; i++) wp.update(dt, w);
    assert.ok(wp.remainingCooldown! > 0, id + ' 应恢复开火');
    w.onBossArrive();
    assert.equal(wp.remainingCooldown, 0, id);
  }
});
check('复评4 炮台等待、扩位与炸毁', () => {
  for (const lost of [false, true]) {
    const w = fresh();
    const wp = only(w, 'g_turret_01') as import('../src/weapons/catalog/GenericWeapon').GenericWeapon;
    wp.update(dt, w);
    const mine = wp['minions'];
    assert.equal(mine.length, 1);
    wp.update(3.21, w);
    assert.equal(wp.remainingCooldown, null);
    if (lost) {
      mine[0]!.alive = false;
      wp.update(dt, w);
      assert.ok(wp.remainingCooldown! > 0);
      take(w, 'U07');
      wp.update(dt, w);
      assert.equal(mine.length, 1);
    } else {
      while (!wp.isMaxed) wp.levelUp();
      assert.equal(wp.remainingCooldown, 0);
      restrict(w, 'reward:U07');
      assert.ok(!rollUpgrades(w).some(o => o.key === 'reward:U07'));
      wp.update(0.5, w);
      assert.equal(mine.length, 2);
    }
  }
});
check('复评4 混持与邮袋', () => {
  for (const replay of [false, true]) {
    const w = fresh();
    if (replay) { take(w, 'P12'); take(w, 'U07'); }
    const a = only(w, 'grenade');
    a.readyNow();
    a.update(dt, w);
    w.addWeapon('nova');
    const b = w.weapons[1]!;
    b.update(0.95, w);
    close(b.remainingCooldown!, 0.05);
    restrict(w, 'reward:U07');
    const opt = rollUpgrades(w).find(o => o.key === 'reward:U07');
    assert.ok(opt);
    assert.equal(cardBenefit(opt, w).target, weaponDefOf('nova').name);
    if (replay) { w.time = 30; updateRewards(dt, w); }
    else opt.apply(w);
    assert.deepEqual([a.remainingCooldown, b.remainingCooldown], [0, 0]);
    assert.ok(!rollUpgrades(w).some(o => o.key === 'reward:U07'));
  }
});

// v1.8.0：真实第九关，未落印使用施法者的时间，已落地从取样起独立预热
function traceRun() {
  const w = fresh('survivor', {}, [], 9);
  w.weapons.length = 0;
  w.player.invuln = 100;
  w.time = w.level.bossTimes[0]!;
  w.spawner.update(dt, w);
  const boss = w.boss!;
  assert.equal(boss.def.kind, 'tracemoth');
  function step(n: number) {
    for (let i = 0; i < n; i++) w.update(dt, still);
  }
  return { w, boss, step };
}
check('复评5 首轮落印、顿帧与清场', () => {
  const { w, boss, step } = traceRun();
  take(w, 'U03');
  w.hitstop = dt;
  step(1);
  assert.equal(w.tracePrints.length, 0);
  step(120);
  close(boss.age, 1.4);
  assert.deepEqual([w.tracePrints.length, w.traceQueue.length], [3, 1]);
  close(w.tracePrints[0]!.t, 2);
  assert.ok(w.tracePrints[0]!.hot && !w.tracePrints[1]!.hot);
  killEnemy(w, boss);
  step(60);
  assert.equal(w.tracePrints.length + w.traceQueue.length, 0);
});
check('复评5 中途停摆、复动和僵直', () => {
  const { w, boss, step } = traceRun();
  step(40);
  assert.equal(w.tracePrints.length, 2);
  take(w, 'U03');
  step(50);
  assert.equal(w.tracePrints.length, 2);
  step(6);
  assert.equal(w.tracePrints.length, 3);
  step(124);
  assert.equal(w.timeStopLeft, 0);
  assert.equal(w.tracePrints.length, 4);
  boss.hp = boss.maxHp / 2;
  step(1);
  assert.equal(w.traceQueue.length, 4);
  boss.stun = 0.6;
  step(33);
  assert.equal(w.traceQueue.length, 4);
  step(35);
  assert.equal(w.traceQueue.length, 3);
});

// v1.8.0：取样跨过停摆终点。最后一帧只将仍在停摆中的半帧减速
check('复评5 半帧恢复和坐标取样', () => {
  const { w, step } = traceRun();
  step(1);
  take(w, 'U03');
  w.timeStopLeft = 0.5 * dt;
  step(39);
  assert.equal(w.tracePrints.length, 1);
  close(w.traceQueue[0]!.left, 0.15 * dt);
  w.player.x = 47;
  step(1);
  assert.equal(w.tracePrints.length, 2);
  assert.equal(w.tracePrints[1]!.x, 47);
  close(w.tracePrints[0]!.t, 41 * dt);
});

// v1.8.0：范围查询后才失效的目标不能参与计数，包括尚未设死亡标记和刚虚化的敌人
check('复评3 脉冲失效目标', () => {
  for (const id of ['nova', 'g_nova_01']) {
    const w = fresh();
    const wp = only(w, id);
    take(w, 'P26');
    spawn(w, 'brute', 5);
    const zero = spawn(w, 'brute', 5);
    const ghost = spawn(w, 'phantom', 5);
    ghost.phaseClock = 0;
    w['rebuildGrid']();
    const query = w.enemiesNear.bind(w);
    w.enemiesNear = (x, y, r, out) => {
      const result = query(x, y, r, out);
      zero.hp = 0;
      ghost.phaseClock = ghost.def.phase!.period - 0.01;
      return result;
    };
    wp.readyNow();
    wp.update(dt, w);
    const cd = wp.remainingCooldown!;
    for (let i = 0; i < 40; i++) wp.update(dt, w);
    close(wp.remainingCooldown!, cd * 0.75 - 40 * dt);
  }
});

// v1.8.0：回程票逐个目标返还，连发逐发计数，同时齐射只耗一次回声
check('建议1 逐目标回程票', () => {
  for (const n of [2, 10]) {
    const w = fresh();
    const wp = only(w, 'g_boomerang_01');
    take(w, 'P01');
    for (let i = 0; i < n; i++) spawn(w, 'brute', 100).hp = 10000;
    w['rebuildGrid']();
    wp.update(dt, w);
    const cd = wp.remainingCooldown!;
    for (let i = 0; i < 120; i++) w['updateProjectiles'](dt);
    close(wp.remainingCooldown!, Math.max(0, cd * (1 - 0.12 * n)));
  }
  assert.equal(REWARD_BY_ID.get('P01')!.icd, 0);
  assert.match(REWARD_BY_ID.get('P01')!.copy, /每命中/);
});
check('建议2 齐射和连发', () => {
  for (const id of ['g_bolt_06', 'missile', 'g_boomerang_01']) {
    const w = fresh();
    const wp = only(w, id);
    while (!wp.isMaxed) wp.levelUp();
    wp.readyNow();
    take(w, 'U11');
    spawn(w, 'brute', 280).hp = 10000;
    const batches: number[] = [];
    for (let n = 0; n < 18; n++) {
      w.update(dt, still);
      const launched = w.projectiles.filter(q => q.age === dt);
      if (launched.length) batches.push(launched.filter(q => q.echo).length);
    }
    if (id === 'g_boomerang_01') {
      assert.deepEqual(batches, [CATALOG_MAP.get(wp.id)!.stats.count[4]]);
      assert.equal(w.rewards.echoShotsLeft, 2);
    } else {
      assert.deepEqual(batches, id === 'missile' ? [1, 1, 1, 0] : [1, 1, 1]);
      assert.equal(w.rewards.echoShotsLeft, 0);
    }
  }
  for (const id of ['U11', 'P04', 'P30']) assert.match(REWARD_BY_ID.get(id)!.copy, /齐射算一批，连发逐发算/);
});

// v1.8.0：筛选、复制和遍历应一致，查看钉卡不应消耗它，也不能跨过下次升级重新补回
check('建议3 排除集合与钉卡', () => {
  const w = fresh();
  const key = 'reward:U07';
  w.banished.add('weapon:grenade');
  const wp = w.weapons[0]!;
  wp.readyNow();
  const copy = new Set(w.banished);
  assert.equal(w.banished.size, copy.size);
  for (const id of [key, 'reward:P03', 'reward:P01', 'reward:P26', 'reward:Q6', 'weapon:grenade']) {
    assert.ok(w.banished.has(id) && copy.has(id), id);
  }
  only(w, 'nova');
  assert.ok(!new Set(w.banished).has(key));
  restrict(w, key, voucher);
  const pin = pinAndDeal(w, key);
  assert.equal(pin.apply(w), true);
  w.levelUpCount++;
  assert.equal(w.weapons[0]!.remainingCooldown, 0);
  assert.ok(!rollUpgrades(w).some(o => o.key === key));
  assert.ok(!canPin(w), '兑现后不能再钉');
  const next = fresh();
  restrict(next, key, voucher);
  const sealed = pinAndDeal(next, key);
  next.banishPending = true;
  assert.ok(banishUpgrade(next, key));
  assert.equal(sealed.apply(next), false);
  expectRefund(next, key);
});

// v1.8.0：把角色描述中的概率、距离和作用范围落实到实际伤害和波纹
check('建议4 决斗者暴击', () => {
  const w = fresh('duelist');
  const e = spawn(w, 'brute');
  e.hp = 10000;
  for (const [roll, expected] of [[0.19999, 384], [0.2, 192]] as const) {
    Math.random = () => roll;
    assert.equal(damageEnemy(w, e, 100, 1, 0, 0, { crit: true }), expected);
  }
});
check('建议4 枪手距离', () => {
  const w = fresh('gunslinger');
  for (const [x, expected] of [[200, 105], [200.01, 126]] as const) {
    const e = spawn(w, 'brute', x);
    e.hp = 10000;
    assert.equal(damageEnemy(w, e, 100, 1, 0, 0), expected);
  }
});
check('建议4 诗人战歌', () => {
  const w = fresh('bard');
  const wp = only(w, 'nova') as import('../src/weapons/Nova').Nova;
  w.addWeapon('g_nova_01');
  const cat = w.weapons[1] as import('../src/weapons/catalog/GenericWeapon').GenericWeapon;
  const pulse = () => {
    wp.readyNow();
    cat.readyNow();
    w.update(dt, still);
    return [wp['waves'].at(-1)!.maxR, cat['pulses'].at(-1)!.max];
  };
  const [radius, area] = pulse();
  assert.equal(radius, 120);
  w.skill.state.cooldownLeft = 0;
  assert.ok(w.skill.cast(w));
  assert.deepEqual(pulse(), [180, area]);
  for (let i = 0; i < 358; i++) w.update(dt, still);
  assert.deepEqual(pulse(), [180, area]);
  w.update(dt, still);
  assert.deepEqual(pulse(), [120, area]);
});

// v1.8.0：风向袖标只认能靠延长寿命飞得更远的弹，目录镖仍能吃其他开火效果
const sleeveKey = 'reward:P17';
function drawSleeve(w: World) {
  for (let i = 0; i < 500; i++) {
    const card = rollUpgrades(w).find(o => o.key === sleeveKey);
    if (card) return card;
  }
  assert.fail('有飞弹时没抽到风向袖标');
}
check('R1 袖标来源与卡面', () => {
  const w = fresh();
  only(w, 'g_boomerang_11');
  w.addWeapon('missile');
  const card = drawSleeve(w);
  for (let i = 0; i < 2; i++) {
    const benefit = cardBenefit(card, w);
    assert.equal(benefit.target, weaponDefOf('missile').name);
    assert.equal(benefit.line, '当前受益：' + benefit.target);
    w.weapons.reverse();
  }
  w.addWeapon('g_bolt_06');
  assert.equal(cardBenefit(card, w).target, weaponDefOf('missile').name + ' 等 2 件');
  // 手写飞弹及其进化，目录追踪、直射、散射、炮塔。手写霜枪等不走通用弹体。
  for (const id of [...ALL_WEAPON_IDS, 'missile_prime', 'orbit_prime']) {
    only(w, id);
    const arch = CATALOG_MAP.get(id)?.archetype;
    const active = arch ? ['missile', 'bolt', 'burst', 'turret'].includes(arch) : id === 'missile' || id === 'missile_prime';
    const benefit = cardBenefit(card, w);
    assert.equal(benefit.inactive, !active, id);
    assert.equal(benefit.target, active ? weaponDefOf(id).name : undefined, id);
    assert.equal(w.banished.has(sleeveKey), !active, id);
  }
});
check('R1 单持目录镖抽选、补位与钉卡', () => {
  const card = drawSleeve(fresh());
  const all = [...CATALOG_MAP.values()].filter(spec => spec.archetype === 'boomerang');
  assert.equal(all.length, 41);
  for (const { id } of all) for (const level of [1, 5]) {
    const w = fresh();
    const wp = only(w, id);
    for (let i = 1; i < level; i++) wp.levelUp();
    assert.ok(!rollUpgrades(w).some(o => o.key === sleeveKey), id);
    restrict(w, sleeveKey);
    // 只留袖标作为补位候选。没有受益武器时，整手应只剩兜底治疗
    const fallback = () => assert.deepEqual(rollUpgrades(w).map(o => o.key), ['heal'], id);
    fallback();
    assert.ok(cardBenefit(card, w).inactive, id);
    assert.ok(!cardBenefit({ ...card, key: 'reward:P16' }, w).inactive, id);
    w.addWeapon('missile');
    assert.ok(rollUpgrades(w).some(o => o.key === sleeveKey), id);
  }
});
// v1.8.0：单持镖不能钉袖标，先在有射手时钉住，再撤下射手，检查重抽与旧卡提交两路。
for (const submit of [false, true]) check('袖标退钉 ' + submit, () => {
  const w = fresh();
  restrict(w, sleeveKey, voucher);
  const old = pinAndDeal(w, sleeveKey);
  only(w, 'g_boomerang_11');
  if (submit) {
    assert.equal(old.apply(w), false);
    assert.ok(canPin(w));
  }
  expectRefund(w, sleeveKey);
  w.addWeapon('missile');
  assert.ok(rollUpgrades(w).some(o => o.key === sleeveKey));
  assert.equal(old.apply(w), false);
  assert.ok(canPin(w));
});
check('R1 试用到期与旧袖标', () => {
  const w = fresh('gunslinger');
  const wp = only(w, 'g_boomerang_11');
  const trial = [...CATALOG_MAP.values()].find(c => c.archetype === 'missile' && c.rarity === 'rare')!;
  w.addWeapon(trial.id);
  w.trialWeapon = { id: trial.id, left: dt };
  drawSleeve(w).apply(w);
  const move = { x: 1, y: 0 };
  spawn(w, 'brute', -100).hp = 10000;
  wp.readyNow();
  w.hitstop = dt;
  w.update(dt, move);
  assert.equal(w.projectiles.length, 0);
  assert.equal(w.weapons.length, 2);
  // 技能先于本步武器开火，已在场的反向弹幕不能跟着回旋镖算进这一轮
  w.skill.state.cooldownLeft = 0;
  assert.ok(w.skill.cast(w));
  const skillShot = w.projectiles.find(q => q.vx < -0.9 * q.speed)!;
  const life = skillShot.life;
  w.update(dt, move);
  close(skillShot.life, life - dt);
  assert.ok(w.rewards.owned.has('P17'));
  assert.deepEqual(w.weapons.map(x => x.id), [wp.id]);
  assert.ok(w.projectiles.some(q => q.boomerang && q.vx < 0));
  assert.ok(!w.links['witnessed'].has('backward'));
  w.addWeapon('missile');
  w.weapons[1]!.readyNow();
  w.update(dt, move);
  assert.match(w.links.notice(0, false) ?? '', /风向袖标/);
});
check('R1 反向飞弹实际航程', () => {
  function fly(owned: boolean, x: number) {
    const w = fresh();
    if (owned) take(w, 'P17');
    // 只留一个靶子，避免新刷出的虫群提前耗完穿透
    w.spawner.update = () => {};
    spawn(w, 'brute', -100).hp = 10000;
    w.weapons[0]!.readyNow();
    w.update(dt, { x, y: 0 });
    const q = w.projectiles[0]!;
    assert.ok(q.vx < 0);
    assert.equal(w.links['witnessed'].has('backward'), owned && x > 0);
    let frames = 1;
    for (; !q.dead && frames < 180; frames++) w.update(dt, { x, y: 0 });
    assert.ok(q.dead);
    return { frames, distance: Math.abs(q.x) };
  }
  const before = fly(false, 1);
  const after = fly(true, 1);
  assert.ok(Math.abs(after.frames - before.frames * 1.35) <= 1);
  assert.ok(after.distance > before.distance * 1.3);
  for (const x of [-1, 0]) assert.deepEqual(fly(true, x), fly(false, x));
});
for (const id of ['P04', 'P30', 'U11', 'F3']) check('R1 同轮复制与三脚底座 ' + id, () => {
  const w = fresh('survivor', id === 'F3' ? { F3: 1 } : {});
  const wp = only(w, 'g_boomerang_03');
  for (let i = 1; i < 5; i++) wp.levelUp();
  spawn(w, 'brute', -100);
  w['rebuildGrid']();
  w.player.update(dt, { x: 1, y: 0 });
  wp.readyNow();
  wp.update(dt, w);
  const shots = [...w.projectiles];
  assert.ok(shots[0]?.boomerang && shots[0].vx < 0);
  const lives = shots.map(q => q.life);
  take(w, 'P17');
  take(w, 'P16');
  if (id !== 'F3') take(w, id);
  w.rewards.steadyReady = true;
  w.rewards.soloVolleys = 2;
  w.rewards.primeVolleys = w.rewards.tailVolleys = 5;
  onVolley(w, wp, 0);
  assert.deepEqual(shots.map(q => q.life), lives);
  assert.ok(!w.links['witnessed'].has('backward'));
  assert.equal(w.projectiles.length, shots.length + (id === 'F3' ? 1 : shots.length));
  for (const q of w.projectiles) {
    assert.ok(q.boomerang && q.dmgMul === 1.3);
    if (!shots.includes(q)) assert.ok(q.echo);
  }
});

process.stdout.write('K2 通过 ' + groups + ' 组，核对 ' + (ALL_WEAPON_IDS.length + 2) + ' 把武器与 20 位角色\n');
