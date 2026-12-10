import assert from 'node:assert/strict';
import { effectFamily, itemOption, passiveOption, rollUpgrades, settleHand, type UpgradeOption } from '../src/systems/Upgrades';
import { cardBenefit } from '../src/systems/CardBenefit';
import { ITEM_BY_ID, ITEM_DEFS } from '../src/systems/Items';
import { weaponDefOf } from '../src/weapons/registry';
import { CHARACTERS } from '../src/systems/Characters';
import { ChapterTracker } from '../src/systems/Chapters';
import { LinkSystem } from '../src/systems/Links';
import { RewardState } from '../src/systems/Rewards';
import { computeModifiers, emptyPassiveLevels } from '../src/systems/Passives';
import { onVolley } from '../src/systems/PassiveHooks';
import { Projectile } from '../src/entities/Projectile';
import type { World } from '../src/game/World';

// 无画布的出勤快照，用真实武器实例、道具表和抽卡入口。
function shift(ids = ['missile'], index = 0): World {
  const weapons = ids.map(id => weaponDefOf(id).create());
  const character = CHARACTERS[index]!;
  const passiveLevels = emptyPassiveLevels();
  return { character, weapons, getWeapon: (id: string) => weapons.find(w => w.id === id), ownsWeaponLine: (id: string) => ids.includes(id), ownedWeaponCount: ids.length,
    player: { character, passiveLevels, mods: computeModifiers(passiveLevels), items: {}, level: 4, passiveCount: 0, facing: {x:1,y:0}, moving: false },
    level: {act: index % 5}, levelUpCount: 4, newWeaponOffers: 1, itemOffers: 1, lastItemOfferAt: 3, startUpOfferHand: -1, challengeBoostRemaining: 0,
    rewards: new RewardState(), skill: { passive: { minions: [] } }, buildPref: character.affinity, enemies: [], banished: new Set(), chapters: new ChapterTracker(),
    base: () => 0, weaponKick: [], projectiles: [], links: new LinkSystem(),
  } as unknown as World;
}
const item = (id: string, lv = 0) => itemOption(ITEM_BY_ID.get(id)!, lv);
const weapon = (id: string): UpgradeOption => ({...passiveOption('power', 0), key: `weapon:${id}`, kind:'weapon', icon:id, title:weaponDefOf(id).name, tag:'新武器'});
const empty = new Set<string>();
const entry = (value: UpgradeOption) => ({value, weight: 1});
const w = shift();
const [a,b,d] = ['i001','i005','i042'].map(id => item(id));
assert.equal(effectFamily(a), effectFamily(b));
assert.equal(effectFamily(weapon('g_missile_01')), effectFamily(weapon('g_missile_02')));
assert.equal(effectFamily(weapon('orbit')), effectFamily(weapon('g_orbit_02')));
assert.notEqual(effectFamily(weapon('g_bolt_01')), effectFamily(weapon('g_bolt_04')));
assert.deepEqual(settleHand([a,b], [a,b].map(entry), empty, empty, 3), [a]);
const unavailable = new Set([d.key]);
const power = passiveOption('power',0);
assert.deepEqual(settleHand([d,a,b], [a,b,d,power].map(entry), unavailable, empty, 2).map(o=>o.key), [power.key,a.key]);
assert.equal(settleHand([d,a], [d,a,power].map(entry), unavailable, new Set([d.key]), 2)[0]?.key, d.key);
assert.equal(settleHand([a,b,d], [a,b,d].map(entry), unavailable, empty, 3).length, 2);
assert.equal(cardBenefit(d,w).line, '尚无炮塔｜本班暂不生效');
assert.match(cardBenefit(item('i109'),w).line, /幸存者.*护甲.*0 → \+0.03/);
assert.match(cardBenefit(d,shift(['g_turret_01','g_turret_02'])).line, /等 2 件.*×1 → ×0.95/);
w.player.items.i042 = 1;
const turret = shift(['g_turret_01']); turret.player.items.i042 = 1;
assert.match(cardBenefit(item('i042',1),turret).line, /×0.95 → ×0.9025/);
assert.match(cardBenefit(passiveOption('homing',0),w).line, /余烬飞弹.*0% → 50%/);
assert.ok(cardBenefit(passiveOption('homing',0),turret).inactive);
for (const suffix of ['长柄','挡肩','饲块','短簧']) {
  const list = ITEM_DEFS.filter(i=>i.name.endsWith(suffix));
  assert.ok(list.length >= 3 && list.every(i=>i.fieldUse));
  assert.equal(new Set(list.map(i=>i.fieldUse)).size,list.length);
}
for (const [id, use] of [['g_missile_01','锁得远'],['g_missile_02','拐弯'],['g_orbit_01','外沿'],['g_orbit_02','贴身']]) assert.ok(weaponDefOf(id).summary.includes(use));

// 固定随机序列，逐手检查最终交到界面的卡，而非只检查候选表。
let seed = 737, hands = 0;
const random = Math.random;
try {
  Math.random = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 2**32);
  for (let i = 0; i < CHARACTERS.length; i++) {
    const run = shift([CHARACTERS[i]!.startWeapon],i);
    for (let j = 0; j < 20; j++) {
      run.levelUpCount = j;
      const cards = rollUpgrades(run);
      assert.equal(cards.length,3);
      assert.equal(new Set(cards.map(effectFamily)).size,3, cards.map(o=>o.key).join('、'));
      assert.ok(cards.every(o=>!cardBenefit(o,run).inactive), cards.map(o=>o.key).join('、'));
      hands++;
    }
  }
} finally { Math.random = random; }

const shot = (angle: number, turnRate = 0) => new Projectile({x:0,y:0,angle,speed:50,turnRate,damage:2,radius:1,life:2,pierce:0,color:'#fff',knockback:1,target:null,weapon:'missile'});
const p = shot(0,1);
assert.equal(p.update(0.01),false);
p.target = {x:0,y:20,dead:false} as typeof p.target;
assert.ok(p.update(0.01) && p.vy > 0);
w.links.homingTurn(p.weapon); w.links.homingTurn(p.weapon);
w.rewards.owned.add('P16'); w.rewards.owned.add('P17');
const q = shot(Math.PI); w.projectiles.push(q);
onVolley(w,w.weapons[0]!,0); assert.equal(q.dmgMul,undefined); assert.equal(q.life,2);
w.rewards.steadyReady = true; w.player.moving = true;
onVolley(w,w.weapons[0]!,0); assert.equal(q.dmgMul,1.3); assert.equal(q.life,2.7);
assert.equal(w.links.notice(10,true),undefined);
for (const part of ['追踪仪','三脚底座','风向袖标']) assert.ok(w.links.notice(2.5,false)?.includes(part));
onVolley(w,w.weapons[0]!,0); assert.equal(w.links.notice(1,false),undefined);
console.log(`通过：${hands} 手三选、4 组道具用途、4 把武器用途、3 类实效提示；缺装补位、书签和提示避让断言通过。`);
