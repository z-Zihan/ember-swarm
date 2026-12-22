// v1.8.0：军械柜只处理当前这张选择，满编检查实际持有内容
import assert from 'node:assert/strict';
import { fresh, CATALOG_MAP, dt, still, applyReward, REWARD_BY_ID } from './lib/combat-fixture';
import type { World } from '../src/game/World';

function touch(w: World) {
  const chest = w.chests.find(c => c.armory)!;
  w.player.x = chest.x;
  w.player.y = chest.y;
  const before = w.weapons[0];
  w['updatePickups'](dt);
  assert.equal(w.weapons[0], before);
  assert.equal(w.chestCount, 0);
  assert.ok(w.armoryUsed && w.armoryOffer);
  const offer = w.armoryOffer!;
  assert.ok(Object.isFrozen(offer));
  assert.equal(offer.current.id, before!.id);
  assert.equal(offer.current.level, before!.level);
  const spec = CATALOG_MAP.get(offer.next.id)!;
  assert.equal(spec.rarity, 'legendary');
  assert.equal(spec.name, offer.next.name);
  assert.ok(!w.ownsWeaponLine(offer.next.id));
  return offer;
}

for (const [stage, char, level] of [[1, 'knight', 1], [7, 'survivor', 2], [7, 'knight', 3], [13, 'survivor', 3], [15, 'knight', 4]] as const) {
  const w = fresh(stage, char, { F7: 1, F9: 1 });
  const trial = w.weapons[1];
  w.weapons[0]!.levelUp();
  const offer = touch(w);
  assert.equal(offer.next.level, level);
  w.update(dt, still);
  assert.equal(w.armoryOffer, offer);
  assert.ok(w.resolveArmory(offer, true));
  assert.equal(w.armoryOffer, null);
  assert.equal(w.weapons[0]!.id, offer.next.id);
  assert.equal(w.weapons[0]!.level, level);
  assert.ok(w.weapons[1] === trial && w.ownedWeaponCount === 1);
  assert.ok(!w.resolveArmory(offer, true));
}
for (const change of ['取消', '升级', '换武器', '重复', '阵亡', '撤离']) {
  const w = fresh(15, 'survivor', { F9: 1 });
  const offer = touch(w);
  const foreign = touch(fresh(15, 'survivor', { F9: 1 }));
  assert.ok(!w.resolveArmory(foreign, true) && w.armoryOffer === offer);
  if (change === '升级') w.weapons[0]!.levelUp();
  if (change === '换武器') { w.addWeapon('nova'); w.weapons.reverse(); }
  if (change === '重复') w.addWeapon(offer.next.id);
  if (change === '阵亡') w.player.dead = true;
  if (change === '撤离') w.evacuated = true;
  const before = [...w.weapons];
  assert.equal(w.resolveArmory(offer, change !== '取消'), change === '取消');
  assert.equal(w.armoryOffer, null);
  w['updatePickups'](dt);
  assert.ok(!w.armoryOffer && !w.resolveArmory(offer, true));
  assert.deepEqual(w.weapons, before);
}

// v1.8.0：第一幕的出身赠品也占一件，奖励被动算一件，重复升级与一次性补给不占件数
function fullKit(stage: number) {
  const w = fresh(stage, 'survivor', { E6: 1 });
  Object.assign(w.contract, { id: 'fullKit' });
  for (const id in w.player.items) delete w.player.items[id];
  return w;
}
for (const stage of [1, 5]) {
  const w = fullKit(stage);
  Object.assign(w.player.passiveLevels, { power: 5, armor: 3 });
  w.addItem('i118');
  w.addItem('i118');
  applyReward(REWARD_BY_ID.get('U01')!, w);
  w.contract.update(w);
  assert.ok(!w.contract.done);
  applyReward(REWARD_BY_ID.get('P01')!, w);
  w.contract.update(w);
  assert.ok(w.contract.done);
  assert.match(w.contract.def.progress(w), /4\/4/);
  w.contract.update(w);
  assert.equal(w.baseBonus, 10);
}
// v1.8.0：后四幕原有两条达成途径分别验证，四件未达标
for (const stage of [6, 25]) {
  const w = fullKit(stage);
  for (const id of ['i118', 'i124', 'i145', 'i160']) w.addItem(id);
  assert.ok(!w.contract.def.done(w));
  w.addItem('i177');
  assert.ok(w.contract.def.done(w));
  const v = fullKit(stage);
  Object.assign(v.player.passiveLevels, { power: 5, armor: 2 });
  assert.ok(!v.contract.def.done(v));
  v.player.passiveLevels.armor++;
  assert.ok(v.contract.def.done(v));
}
process.stdout.write('K3-7、8 军械柜与满编合约通过\n');
