// v1.8.0：固定种子驱动真实发牌、角标和提交。每组重开一局，避免上一组的保底影响下一组。
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import type { World as Run } from '../src/game/World';
import type { UpgradeOption as Card } from '../src/systems/Upgrades';
import type { Input } from '../src/systems/Input';
import { emptyBaseLevels, type BaseLevels } from '../src/systems/BaseTree';

const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const [game, up, ui, rewards, registry, items] = await Promise.all([
  '/src/game/World.ts', '/src/systems/Upgrades.ts', '/src/ui/LevelUpScreen.ts',
  '/src/systems/Rewards.ts', '/src/weapons/registry.ts', '/src/systems/Items.ts',
].map(p => loader.ssrLoadModule(p))).finally(() => loader.close());
const { World } = game! as typeof import('../src/game/World');
const { rollUpgrades, markedKey, canPin, availableEvolutions, effectFamily, settleHand } = up! as typeof import('../src/systems/Upgrades');
const { LevelUpScreen } = ui! as typeof import('../src/ui/LevelUpScreen');
const { applyReward, REWARD_BY_ID, ALL_REWARDS } = rewards! as typeof import('../src/systems/Rewards');
const { ALL_WEAPON_IDS, weaponRarity } = registry! as typeof import('../src/weapons/registry');
const { ITEM_DEFS } = items! as typeof import('../src/systems/Items');
const audio = new Proxy({}, { get: () => () => {} }) as unknown as ConstructorParameters<typeof World>[0];

const fresh = (o: Card) => o.tag === '新武器';
const boost = (o: Card) => o.kind === 'boost';
const key = (id: string) => (o: Card) => o.key === id;
const upgrade = (w: Run, o: Card) => {
  assert.equal(o.apply(w), true, o.key);
  w.levelUpCount++;
  w.player.pendingLevelUps--;
};
function setup(base: Partial<BaseLevels> = {}) {
  const w = new World(audio, [], {...emptyBaseLevels(), ...base}, undefined, 'survivor');
  w.levelUpCount = 6;
  w.player.level = 11;
  w.player.pendingLevelUps = 4;
  w.boss = w.spawnEnemy(w.enemyDefOf('emberbrood'), 200, 0, 1, 1);
  w.rewards.owned.add('P24');
  const screen = new LevelUpScreen();
  screen.onReroll = () => rollUpgrades(w);
  const draw = (accept: (h: Card[]) => boolean = () => true) => {
    for (let i = 0; i < 1500; i++) {
      const hand = rollUpgrades(w);
      if (accept(hand)) {
        screen.open(hand, w);
        return hand;
      }
    }
    throw new Error('找不到指定手牌');
  };
  const corner = (mode: 'pin' | 'banish', o: Card) => {
    assert.equal(screen['cornerMode'](), mode);
    const pos = screen['options'].indexOf(o);
    assert.ok(pos >= 0);
    screen['toggleCorner'](mode, pos);
  };
  const press = (code: string, dt = 0.7) => screen.update(dt, {
    showKeyHints: true, pressedAny: (...codes: string[]) => codes.includes(code), consumeClick: () => null,
  } as unknown as Input, 390, 844);
  return { w, screen, draw, corner, press };
}
function ready(w: Run, id = 'missile', passive: 'power' | 'swiftboots' = 'power') {
  const weapon = w.getWeapon(id)!;
  while (!weapon.isMaxed) weapon.levelUp();
  for (let i = 0; i < 3; i++) w.player.upgradePassive(passive);
}
function restrict(w: Run, keep: string[]) {
  for (const k of [...ALL_WEAPON_IDS.map(id => 'weapon:' + id), ...ITEM_DEFS.map(i => 'item:' + i.id),
    ...Object.keys(w.player.passiveLevels).map(id => 'passive:' + id), ...ALL_REWARDS.map(r => 'reward:' + r.id)]) {
    if (!keep.includes(k)) w.banished.add(k);
  }
}

const random = Math.random;
let seed = 37;
let groups = 0;
function test(name: string, check: () => void) {
  seed = 37;
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  try { check(); groups++; }
  catch (cause) { throw new Error(name, { cause }); }
  finally { Math.random = random; }
}

test('钉卡只保留键，下一次重建；重掷仍有，选后同一关主不能再钉', () => {
  const {w, draw, corner, press, screen} = setup({L2: 1});
  const start = key('weapon:missile');
  const h = draw(h => h.some(start));
  const old = h.find(start)!;
  corner('pin', old);
  // v1.8.0：角标暂选只留键，确认前不占机会。
  assert.equal(markedKey(w), old.key);
  assert.ok(canPin(w));
  upgrade(w, h.find(o => o !== old)!);
  w.getWeapon('missile')!.levelUp();
  assert.equal(draw().find(start)?.tag, 'Lv 2 → 3');
  assert.equal(screen['cornerMode'](), null);
  press('KeyR');
  const again = screen['options'].filter(start);
  assert.equal(again.length, 1);
  assert.equal(old.apply(w), false);
  upgrade(w, again[0]!);
  assert.equal(w.getWeapon('missile')!.level, 3);
  draw();
  assert.equal(screen['cornerMode'](), null);
  const first = w.boss;
  w.boss = w.spawnEnemy(w.enemyDefOf('emberbrood'), 400, 0, 1, 1);
  assert.equal(screen['cornerMode'](), 'pin');
  w.boss = first;
  assert.equal(screen['cornerMode'](), null);
});

for (const path of ['取消', '重掷', '自选', '已放逐', '选后满格', '下次满格', '提交时满格', '兑现时放逐']) {
  test('书签返还 · ' + path, () => {
    const {w, draw, corner, screen, press} = setup({L2: 1});
    w.addWeapon('nova'); w.addWeapon('arc');
    const h = draw(h => h.filter(fresh).length >= 2);
    const [pin, other] = h.filter(fresh);
    corner('pin', pin!);
    if (path === '取消') corner('pin', pin!);
    if (path === '已放逐') w.banished.add(pin!.key);
    if (path === '重掷') {
      press('KeyR');
      upgrade(w, screen['options'][0]!);
    } else {
      upgrade(w, path === '自选' ? pin! : path === '选后满格' ? other! : h.find(o => !fresh(o))!);
    }
    if (path === '下次满格') w.addWeapon(other!.icon);
    const next = draw();
    if (path === '选后满格' || path === '下次满格') assert.ok(!next.some(fresh));
    if (path === '已放逐') assert.ok(!next.some(key(pin!.key)));
    if (path === '提交时满格' || path === '兑现时放逐') {
      const carried = next.find(key(pin!.key))!;
      assert.ok(carried);
      if (path === '兑现时放逐') {
        w.banishPending = true;
        corner('banish', carried);
      } else w.addWeapon(other!.icon);
      assert.equal(carried.apply(w), false);
      assert.ok(!w.getWeapon(pin!.icon));
    }
    assert.ok(w.ownedWeaponCount <= 4);
    assert.equal(screen['cornerMode'](), 'pin');
  });
}

for (const path of ['自选', '下一次已有契约', '提交时已有契约', '关主已死']) {
  test('契约 · ' + path, () => {
    const {w, draw, corner, screen} = setup();
    const pact = key(path === '关主已死' ? 'reward:Q6' : 'reward:Q2');
    const h = draw(h => h.some(pact));
    const card = h.find(pact)!;
    corner('pin', card);
    upgrade(w, path === '自选' ? card : h.find(fresh) ?? h.find(o => o !== card)!);
    if (path === '下一次已有契约') applyReward(REWARD_BY_ID.get('Q1')!, w);
    const next = draw();
    if (path === '关主已死' || path === '提交时已有契约') {
      const pending = next.find(pact)!;
      assert.ok(pending);
      if (path === '关主已死') w.boss!.dead = true;
      else applyReward(REWARD_BY_ID.get('Q1')!, w);
      const before = w.rewards.pact;
      assert.equal(pending.apply(w), false);
      assert.equal(w.rewards.pact, before);
      assert.equal(w.player.pactHpMul, 1);
      if (path === '关主已死') w.boss!.dead = false;
    } else assert.ok(next.every(o => o.kind !== 'pact'));
    if (path === '自选') {
      assert.equal(card.apply(w), false);
      assert.equal(w.player.maxHp, 65);
      // v1.8.0：内核改用生命倍率，解约时仍应恢复到完整上限。
      assert.equal(w.player.pactHpMul, 0.65);
      rewards!.updateRewards(45,w);
      assert.equal(w.player.maxHp, 100);
    }
    assert.equal(screen['cornerMode'](), 'pin');
  });
}

test('同一键变成升阶卡、等级变化、被动已领、试用或演出中都要拒绝旧卡', () => {
  const {w, draw} = setup();
  const h = draw(h => h.some(fresh));
  const weapon = h.find(fresh)!;
  w.addWeapon(weapon.icon);
  assert.equal(weapon.apply(w), false);
  assert.equal(w.getWeapon(weapon.icon)?.level, 1);
  const old = draw(h => h.some(key(weapon.key))).find(key(weapon.key))!;
  w.getWeapon(weapon.icon)!.levelUp();
  assert.equal(old.apply(w), false);
  const owned = (o: Card) => o.key.startsWith('reward:P');
  const passive = draw(h => h.some(owned)).find(owned)!;
  w.rewards.owned.add(passive.key.slice(7));
  assert.equal(passive.apply(w), false);
  ready(w);
  const evo = draw(h => h.some(o => o.kind === 'evolve')).find(o => o.kind === 'evolve')!;
  w.trialWeapon = {id: 'missile', left: 1};
  assert.equal(evo.apply(w), false);
  w.trialWeapon = null;
  w.evacuated = true;
  assert.equal(evo.apply(w), false);
  assert.ok(w.getWeapon('missile'));
});

test('重掷失败保留原牌和次数，重掷后旧预览不能提交', () => {
  const {w, draw, press, screen} = setup({L2: 1});
  const hand = draw();
  const reroll = screen.onReroll;
  screen.onReroll = () => [];
  assert.equal(press('KeyR'), null);
  assert.equal(screen['options'], hand);
  assert.deepEqual([w.rewards.rerolls, w.rewards.rerollsUsed], [1, 0]);
  screen.onReroll = reroll;
  screen['tapped'] = hand[0]!;
  press('KeyR');
  assert.equal(screen['tapped'], null);
  assert.equal(hand[0]!.apply(w), false);
});

test('回填已钉的进化前、提交前分别检查放逐集合', () => {
  const {w, draw, screen, corner} = setup();
  ready(w);
  const evo = key('evolve:missile_prime');
  const h = draw(h => h.some(evo));
  corner('pin', h.find(evo)!);
  upgrade(w, h[1]!);
  w.banished.add('evolve:missile_prime');
  Math.random = () => 0;
  assert.ok(draw().every(o => !evo(o)));
  assert.equal(screen['cornerMode'](), 'pin');
  const other = setup();
  ready(other.w);
  const shown = other.draw().find(evo)!;
  other.w.banished.add(shown.key);
  assert.equal(shown.apply(other.w), false);
  assert.ok(other.w.getWeapon('missile'));
});

test('选走最后一格被动，钉住的另一种被动要退回书签', () => {
  const {w, draw, corner, screen} = setup();
  for (const id of ['power', 'cooldown', 'magnet', 'swiftboots', 'homing'] as const) w.player.upgradePassive(id);
  restrict(w, ['passive:armor', 'passive:regen', 'reward:U01']);
  const hand = draw();
  corner('pin', hand.find(key('passive:armor'))!);
  upgrade(w, hand.find(key('passive:regen'))!);
  assert.equal(w.player.passiveCount, w.player.mods.passiveSlots);
  assert.ok(!draw().some(key('passive:armor')));
  assert.equal(screen['cornerMode'](), 'pin');
});

test('初武与已持有道具按最终手牌记一次，提交失败可重试', () => {
  const {w, draw, press, screen} = setup({L2: 1});
  w.levelUpCount = 1;
  w.addItem('i057');
  restrict(w, ['weapon:missile', 'item:i057', 'reward:U01']);
  draw();
  press('KeyR');
  const held = screen['options'].find(key('item:i057'))!;
  const give = w.addItem;
  w.addItem = () => false;
  assert.equal(held.apply(w), false);
  assert.deepEqual([w.startUpOfferHand, w.heldItemOfferHand, w.itemOffers], [-1, -99, 0]);
  w.addItem = give;
  upgrade(w, held);
  assert.deepEqual([w.startUpOfferHand, w.heldItemOfferHand, w.itemOffers], [1, 1, 1]);
  assert.equal(w.player.items.i057, 2);
});

test('试射票不占格、不能升级，第四把能拿，第五把即使刚抽到也不能拿', () => {
  const {w, draw} = setup({F7: 1});
  w.addWeapon('arc'); w.addWeapon('nova');
  assert.equal(w.ownedWeaponCount, 3);
  const trial = w.trialWeapon!.id;
  const hand = draw(h => h.some(fresh));
  assert.ok(hand.every(o => o.icon !== trial));
  upgrade(w, hand.find(fresh)!);
  assert.equal(w.weapons.length, 5);
  assert.equal(w.ownedWeaponCount, 4);
  assert.ok(draw().every(o => !fresh(o) && o.icon !== trial));
  w.trialWeapon!.left = 0.001;
  w.update(1 / 60, {x: 0, y: 0});
  assert.equal(w.trialWeapon, null);
  assert.equal(w.weapons.length, 4);
  assert.equal(w.ownedWeaponCount, 4);
  const second = setup();
  second.w.addWeapon('arc'); second.w.addWeapon('nova');
  const [a,b] = second.draw(h => h.filter(fresh).length >= 2).filter(fresh);
  second.w.addWeapon(b!.icon);
  assert.equal(a!.apply(second.w), false);
  assert.equal(second.w.ownedWeaponCount, 4);
});

test('重掷只换手牌，连升逐次扣；入场、换手、跨局、重复提交均不能多扣', () => {
  const {w, draw, screen, press} = setup({A7: 1, L2: 2});
  w.challengeBoostRemaining = 3;
  w.rewards.guaranteeHighNext = true;
  const old = draw()[0]!;
  press('KeyR', 0.1);
  for (let i = 2; i >= 0; i--) {
    const h = screen['options'];
    assert.equal(h.filter(boost).length, 1);
    assert.equal(h.length, 4);
    assert.ok((h.find(o => o.slot === 'C')?.rarity ?? 1) >= 4);
    assert.deepEqual([w.levelUpCount, w.rewards.rerolls, w.rewards.rerollsUsed, w.challengeBoostRemaining,
      w.rewards.extraOption, w.rewards.guaranteeHighNext, w.newWeaponOffers, w.itemOffers, w.lastItemOfferAt],
      [6, i, 2 - i, 3, 1, true, 0, 0, -99]);
    assert.equal(press('KeyR'), null);
  }
  assert.equal(old.apply(w), false);
  const hand = screen['options'];
  const pick = press('Digit1')!;
  assert.equal(pick.apply(setup().w), false);
  assert.equal(pick.apply(w), true);
  assert.equal(hand[1]!.apply(w), false);
  assert.equal(w.newWeaponOffers, Number(hand.some(fresh)));
  assert.equal(w.itemOffers, Number(hand.some(o => o.key.startsWith('item:'))));
  assert.deepEqual([w.challengeBoostRemaining, w.rewards.extraOption, w.rewards.guaranteeHighNext], [2, 0, false]);
  w.levelUpCount++; w.player.pendingLevelUps--;
  for (let i = 2; i >= 0; i--) {
    const h = draw();
    assert.equal(h.length, 3);
    assert.equal(h.filter(boost).length, Number(i > 0));
    upgrade(w, h[0]!);
    assert.equal(w.challengeBoostRemaining, Math.max(0, i - 1));
  }
});

test('票根续领，缺卡时保送与额外位顺延，失败提交不扣资格', () => {
  const {w, draw} = setup({A7: 1});
  w.rewards.guaranteeHighNext = true;
  w.challengeBoostRemaining = 3;
  restrict(w, ['reward:U01', 'reward:U02']);
  const h = draw();
  upgrade(w, h[0]!);
  assert.deepEqual([w.challengeBoostRemaining, w.rewards.extraOption, w.rewards.guaranteeHighNext], [3, 1, true]);
  w.banished['sealed'].clear();
  const ticket = key('reward:U15');
  const next = draw(h => h.some(ticket));
  const gold = next.find(boost)!;
  w.banished.add(gold.key);
  assert.equal(gold.apply(w), false);
  assert.deepEqual([w.challengeBoostRemaining, w.rewards.extraOption, w.rewards.guaranteeHighNext], [3, 1, true]);
  upgrade(w, next.find(ticket)!);
  assert.equal(w.rewards.guaranteeHighNext, true);
});

test('书签、强化与票根叠加，重掷不能让道具升阶顶掉资格', () => {
  for (const serial of [1, 6, 7]) {
    const {w, draw, corner} = setup({L8: 1});
    w.levelUpCount = serial - 1;
    const start = key('weapon:missile');
    const h = draw(h => h.some(start) && h.some(o => o.key.startsWith('item:')));
    corner('pin', h.find(start)!);
    upgrade(w, h.find(o => o.key.startsWith('item:'))!);
    w.rewards.guaranteeHighNext = true;
    w.challengeBoostRemaining = 3;
    for (let i = 0; i < 12; i++) {
      const current = draw();
      assert.equal(current.filter(start).length, 1);
      assert.equal(current.filter(boost).length, 1);
      assert.ok((current.find(o => o.slot === 'C')?.rarity ?? 1) >= 4);
      assert.equal(w.challengeBoostRemaining, 3);
      assert.equal(w.rewards.guaranteeHighNext, true);
    }
  }
});

// v1.8.0：初发、连升、重掷都检查最终手牌。A 位进化、B 位书签、C 位契约落空和补给、
// 票根、幸运橱窗及军械强化都要遵守同一套去重规则，确认前保留资格。
function conflict(serial: number, lucky = true) {
  const game = setup({L2: 2, L8: Number(lucky)});
  const {w, screen, press} = game;
  w.levelUpCount = serial;
  w.player.level = serial + 2;
  w.player.pendingLevelUps = 2;
  w.itemOffers = 3;
  w.newWeaponOffers = 2;
  w.lastItemOfferAt = w.heldItemOfferHand = serial - 1;
  const commit = (i: number) => upgrade(w, press('Digit' + (i + 1))!);
  const check = (pin?: string) => {
    const h = screen['options'];
    assert.deepEqual(h.map(o => o.slot), ['A', 'B', 'C']);
    assert.equal(new Set(h.map(o => o.key)).size, 3);
    assert.equal(new Set(h.map(effectFamily)).size, 3, h.map(o => o.key).join('、'));
    if (pin) assert.equal(h.filter(key(pin)).length, 1);
    return h[2]!;
  };
  const reroll = (next: number) => {
    const old = screen['options'][0]!;
    seed = next;
    press('KeyR');
    assert.equal(w.rewards.rerolls, 1);
    assert.equal(old.apply(w), false);
  };
  return {...game, commit, check, reroll};
}

for (const pinEvo of [false, true]) test('军械强化与票根叠加 · ' + (pinEvo ? '指定进化' : '随机进化'), () => {
  const {w, draw, corner, commit, screen, check, reroll} = conflict(10, false);
  ready(w);
  seed = 211;
  const h = draw();
  assert.deepEqual(h.map(o => o.key), ['evolve:missile_prime', 'item:i111', 'reward:U15']);
  const pin = h[pinEvo ? 0 : 1]!;
  corner('pin', pin);
  commit(2);
  w.events['trigger'](w, 'armory');
  w.kills += 40;
  w.events.update(0.01, w);
  seed = 1;
  draw();
  for (const again of [false, true]) {
    if (again) reroll(2);
    assert.ok((check(pin.key).rarity ?? 1) >= 4);
    assert.equal(screen['options'].filter(boost).length, 1);
    assert.equal(w.challengeBoostRemaining, 3);
    assert.equal(w.rewards.guaranteeHighNext, true);
  }
  commit(0);
  assert.equal(w.challengeBoostRemaining, 2);
  assert.equal(w.rewards.guaranteeHighNext, false);
});

for (const path of ['覆盖补给', '放逐票根', '未购橱窗', '自然抽到票根', '钉住票根', '再次领取']) {
  test('满格且已有契约 · ' + path, () => {
    const {w, draw, corner, commit, check, reroll, screen} = conflict(6, path !== '未购橱窗');
    for (const id of ['nova', 'arc', 'wolf']) w.addWeapon(id);
    applyReward(REWARD_BY_ID.get('Q1')!, w);
    seed = 27;
    const h = draw();
    assert.deepEqual(h.map(o => o.key), ['weapon:arc', 'item:i025', 'reward:U15']);
    const pin = path === '放逐票根' || path === '自然抽到票根' ? undefined : h[path === '钉住票根' ? 2 : 1];
    if (pin) corner('pin', pin);
    commit(path === '钉住票根' ? 0 : 2);
    w.banishPending = path === '放逐票根';
    seed = 1;
    draw();
    for (const again of [false, true]) {
      if (again) reroll(3168);
      const c = check(pin?.key);
      assert.ok((c.rarity ?? 1) >= 4, c.key);
      if (path === '放逐票根' && again) assert.ok(!screen['options'].some(key('reward:U15')));
      else if (path !== '未购橱窗') assert.equal(c.key, 'reward:U15');
      assert.equal(w.rewards.guaranteeHighNext, path !== '钉住票根');
      if (w.banishPending) corner('banish', c);
    }
    commit(path === '再次领取' ? 2 : 0);
    assert.equal(w.rewards.guaranteeHighNext, path === '再次领取');
  });
}

test('票根已放逐且唯一史诗先被规则位抽走，惊喜位不能锁定普通补给', () => {
  const {w, draw, check, commit, press} = conflict(7);
  for (const id of ['nova', 'arc', 'wolf']) w.addWeapon(id);
  applyReward(REWARD_BY_ID.get('Q1')!, w);
  applyReward(REWARD_BY_ID.get('U15')!, w);
  restrict(w, ['weapon:missile', 'reward:U03', 'reward:U05', 'reward:U06']);
  Math.random = () => 0;
  draw();
  assert.equal(check().key, 'reward:U03');
  press('KeyR');
  assert.equal(check().key, 'reward:U03');
  commit(0);
  assert.equal(w.rewards.guaranteeHighNext, false);
});

test('唯一传说已在成长位时移到惊喜位，原位补牌且全手不重复', () => {
  const {w, draw, check, commit} = conflict(7);
  restrict(w, ['weapon:g_missile_41', 'reward:U01', 'reward:U05', 'reward:U06']);
  Math.random = () => 0;
  draw();
  assert.equal(check().key, 'weapon:g_missile_41');
  commit(2);
  assert.ok(w.getWeapon('g_missile_41'));
});

test('幸运橱窗避开书签同族，有其他传说武器时仍保送传说', () => {
  const {draw, corner, commit, check, reroll} = conflict(6);
  seed = 20;
  const pin = draw(h => h[0]?.key === 'weapon:g_missile_12')[0]!;
  assert.equal(pin.key, 'weapon:g_missile_12');
  const same = {...pin, key: 'weapon:g_missile_41', icon: 'g_missile_41'};
  assert.equal(effectFamily(pin), effectFamily(same));
  corner('pin', pin);
  commit(1);
  seed = 2;
  draw();
  for (const again of [false, true]) {
    if (again) reroll(46);
    const c = check(pin.key);
    assert.equal(c.tag, '新武器');
    assert.equal(weaponRarity(c.icon), 'legendary');
    assert.notEqual(c.key, same.key);
  }
  commit(2);
});

test('仅剩与书签同族的传说武器时，橱窗改发票根', () => {
  const {w, draw, corner, commit, check, reroll} = conflict(6);
  seed = 20;
  const pin = draw(h => h[0]?.key === 'weapon:g_missile_12')[0]!;
  corner('pin', pin);
  commit(1);
  restrict(w, [pin.key, 'weapon:g_missile_41', 'weapon:missile', 'reward:U15', 'reward:U05']);
  seed = 2;
  draw();
  assert.equal(check(pin.key).key, 'reward:U15');
  reroll(46);
  assert.equal(check(pin.key).key, 'reward:U15');
  commit(2);
  assert.equal(w.rewards.guaranteeHighNext, true);
});

test('固定候选先保留书签，冲突位从合法池重新保底', () => {
  const {draw} = conflict(6);
  seed = 20;
  const pin: Card = {...draw(h => h[0]?.key === 'weapon:g_missile_12')[0]!, slot: 'B'};
  const same: Card = {...pin, key: 'weapon:g_missile_41', icon: 'g_missile_41', slot: 'A'};
  const other: Card = {...same, key: 'weapon:g_burst_13', icon: 'g_burst_13'};
  const pool = [same, pin, other].map(value => ({value, weight: 1}));
  const h = settleHand([same, pin], pool, new Set(), new Set([pin.key, same.key]), 2, new Map([[0, fresh]]));
  assert.deepEqual(h.map(o => o.key), [other.key, pin.key]);
});

test('书签角标在冻结期间只查一次备用关主，换手和关主失效时重新判断', () => {
  const {w, draw, screen, press} = setup({L2: 1});
  w.boss!.dead = true;
  w.boss = null;
  draw();
  let scans = 0;
  Object.assign(w, {enemies: new Proxy(w.enemies, {get(target, k, receiver) {
    if (k === '0') scans++;
    return Reflect.get(target, k, receiver);
  }})});
  for (let i = 0; i < 120; i++) assert.equal(screen['cornerMode'](), null);
  assert.equal(scans, 1);
  const next = w.spawnEnemy(w.enemyDefOf('emberbrood'), 400, 0, 1, 1);
  // v1.8.0：内核在生成时自动选中关主，手动清空当前目标才能测到备用查询。
  w.boss = null;
  press('KeyR');
  // v1.8.0：发牌时契约另查关主，只计角标读取。
  scans = 0;
  for (let i = 0; i < 120; i++) assert.equal(screen['cornerMode'](), 'pin');
  assert.equal(scans, 1);
  next.dead = true;
  assert.equal(screen['cornerMode'](), null);
});

// v1.8.0：两条线交换放逐和正常进化的角色，分别验证放逐只影响本局、本线。
for (const id of ['missile', 'orbit'] as const) test('放逐进化后重掷、强制命中、旧选项和书签均不能绕过 · ' + id, () => {
  const prepare = (w: Run, weapon: 'missile' | 'orbit') => {
    if (!w.getWeapon(weapon)) w.addWeapon(weapon);
    ready(w, weapon, weapon === 'orbit' ? 'swiftboots' : 'power');
  };
  const {w, draw, corner, screen, press} = setup({L2: 1, E4: 1});
  prepare(w, id);
  const evo = key('evolve:' + id + '_prime');
  const h = draw(h => h.some(evo));
  corner('pin', h.find(evo)!);
  upgrade(w, h.find(fresh) ?? h[1]!);
  w.banishPending = true;
  const next = draw();
  const carried = next.find(evo)!;
  corner('banish', carried);
  assert.equal(screen['cornerMode'](), 'pin');
  assert.equal(carried.apply(w), false);
  assert.equal(w.getWeapon(id)!.level, 5);
  assert.deepEqual([w.banishCount, w.baseBonus], [1, 15]);
  Math.random = () => 0;
  press('KeyR');
  assert.ok(!screen['options'].some(evo));
  assert.equal(availableEvolutions(w).length, 0);
  upgrade(w, screen['options'][0]!);
  const otherId = id === 'missile' ? 'orbit' : 'missile';
  const passive = otherId === 'orbit' ? 'swiftboots' : 'power';
  prepare(w, otherId);
  const other = draw().find(key('evolve:' + otherId + '_prime'))!;
  assert.ok(other);
  w.player.passiveLevels[passive] = 2;
  assert.equal(other.apply(w), false);
  w.player.passiveLevels[passive] = 3;
  upgrade(w, draw().find(key('evolve:' + otherId + '_prime'))!);
  assert.ok(w.getWeapon(otherId + '_prime'));
  assert.ok(!draw().some(evo));
  const freshRun = setup();
  prepare(freshRun.w, id);
  assert.ok(freshRun.draw().some(evo));
});

// v1.8.0：在规则入口同时验证退钉和禁疗，包含下一手重建与旧手提交。
test('钉药贴后签单挑契', () => {
  const { w, draw, corner } = setup();
  restrict(w, ['reward:U06', 'reward:Q6', 'reward:U01']);
  const hand = draw(h => h.some(key('reward:U06')) && h.some(key('reward:Q6')));
  const patch = hand.find(key('reward:U06'))!;
  corner('pin', patch);
  assert.equal(markedKey(w), patch.key);
  upgrade(w, hand.find(key('reward:Q6'))!);
  assert.ok(w.player.healBlocked && canPin(w));
  assert.equal(patch.apply(w), false);
  assert.ok(!draw().some(key(patch.key)) && canPin(w));
});

// v1.8.0：只剩进化和另有补给两种牌池，固定抽值分别覆盖概率两侧。
for (const more of [false, true]) test('禁疗进化边界，另有补给 ' + more, () => {
  for (const blocked of [false, true]) {
    const { w } = setup();
    ready(w);
    restrict(w, more ? ['reward:U01'] : []);
    if (blocked) applyReward(REWARD_BY_ID.get('Q6')!, w);
    let evolutions = 0, supplies = 0;
    for (let i = 0; i < 100; i++) {
      Math.random = () => i / 100;
      const cards = rollUpgrades(w);
      assert.ok(cards.length);
      const evolved = cards.some(key('evolve:missile_prime'));
      assert.equal(evolved, (blocked && !more) || i < 55);
      if (evolved) evolutions++;
      else if (cards.some(key('reward:U01'))) supplies++;
      else assert.deepEqual(cards.map(o => o.key), ['heal']);
    }
    assert.deepEqual([evolutions, supplies], [blocked && !more ? 100 : 55, more ? 45 : 0]);
  }
});
for (const why of ['缺等级', '缺被动', '试射', '封条']) test('禁疗不能绕过' + why, () => {
  const { w } = setup();
  ready(w);
  restrict(w, []);
  applyReward(REWARD_BY_ID.get('Q6')!, w);
  if (why === '缺等级') w.weapons[0]!.level--;
  if (why === '缺被动') w.player.passiveLevels.power--;
  if (why === '试射') w.trialWeapon = { id: 'missile', left: 1 };
  if (why === '封条') w.banished.add('evolve:missile_prime');
  for (const n of [0, 0.99]) {
    Math.random = () => n;
    assert.deepEqual(rollUpgrades(w).map(o => o.key), ['heal']);
  }
});

process.stdout.write(`升级规则通过 ${groups} 组（钉卡、重掷、放逐、试用、提交校验）\n`);
