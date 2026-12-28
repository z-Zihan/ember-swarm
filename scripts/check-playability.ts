/**
 * v1.6 可玩性五条的回归检查（无头、真实 World + 抽卡入口；不启动网页）。
 * 运行：node_modules/.bin/tsx scripts/check-playability.ts
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { ItemEffectKey } from '../src/systems/Items';
import { createServer } from 'vite';
import { withSeed } from './lib/controls';

const loader = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
  // v1.8.0：只在检查时读取正常池，保留产品的筛选逻辑，不从最后发出的三张卡猜测候选。
  plugins: [{
    name: 'observe-held-items', enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/systems/Upgrades.ts')) return;
      const pool = 'const pool = all.filter(e => !inactive.has(e.value.key));';
      assert.ok(code.includes(pool), '未找到正常候选池');
      return code.replace(pool, `${pool}
        observedPools.push(pool.filter(e => isHeldItemUpgrade(e.value)).map(e => e.value.key.slice(ITEM_KEY_PREFIX.length)).sort());`)
        + '\nexport const observedPools: string[][] = [];';
    },
  }],
});
// v1.8.0：在同一个世界里取道具表和受益规则。
const [game, up, cfg, items, benefit] = await Promise.all([
  '/src/game/World.ts', '/src/systems/Upgrades.ts', '/src/game/config.ts', '/src/systems/Items.ts', '/src/systems/ItemBenefit.ts',
].map(p => loader.ssrLoadModule(p))).finally(() => loader.close());
const { ITEM_BY_ID } = items! as typeof import('../src/systems/Items');
const { hasBeneficiary, itemNeeds } = benefit! as typeof import('../src/systems/ItemBenefit');
const { World } = game! as typeof import('../src/game/World');
const { rollUpgrades, observedPools } = up! as typeof import('../src/systems/Upgrades') & { observedPools: string[][] };
const { startWeaponBonusLevels, startWeaponMeleeBonus, isShortRangeStartWeapon, levelXpMul } = cfg! as typeof import('../src/game/config');

const audio = new Proxy({}, { get: () => () => {} }) as unknown as ConstructorParameters<typeof World>[0];
const newWorld = (charId: string, levelIndex: number) => new World(audio, [], undefined, undefined, charId, { levelIndex, difficultyTier: 0 });
const isItem = (o: { key: string }) => o.key.startsWith('item:');
const isHeldUp = (o: { key: string; tag: string }) => isItem(o) && o.tag !== '新道具';
let expects = 0;
const check = (cond: unknown, msg: string) => { assert.ok(cond, msg); expects++; };

// ── 8 越级出征补给：前 6 关不加，之后每 6 关 +1，最多 +2；环绕 / 光环开局在高关确实带级 ──
check(startWeaponBonusLevels(0) === 0 && startWeaponBonusLevels(5) === 0 && startWeaponBonusLevels(6) === 1 && startWeaponBonusLevels(12) === 2 && startWeaponBonusLevels(24) === 2, '初始武器补给级数');
for (const [c, idx, lv] of [['knight', 0, 1], ['knight', 5, 1], ['knight', 12, 4], ['monk', 20, 4], ['duelist', 20, 3], ['scout', 6, 2], ['scout', 24, 3]] as const) {
  const w = withSeed(1, () => newWorld(c, idx));
  check(w.weapons[0]!.level === lv, `${c} 第 ${idx + 1} 关初始武器应为 ${lv} 级，实际 ${w.weapons[0]!.level}`);
}
// 贴身类初始武器（环绕 / 新星 / 光环）从第 7 关起再多 1 级；回旋镖、远程不算
check(isShortRangeStartWeapon('g_orbit_01') && isShortRangeStartWeapon('g_nova_01') && isShortRangeStartWeapon('g_aura_05'), '贴身类判定');
check(!isShortRangeStartWeapon('g_boomerang_11') && !isShortRangeStartWeapon('g_bolt_01') && !isShortRangeStartWeapon('missile'), '非贴身类判定');
check(startWeaponMeleeBonus(5, 'g_orbit_01') === 0 && startWeaponMeleeBonus(6, 'g_orbit_01') === 1 && startWeaponMeleeBonus(20, 'g_bolt_01') === 0, '贴身类额外补给');
// ── 9 关卡经验系数：随关卡序号线性上调，与敌人血量同幅度 ──
check(levelXpMul(0) === 1 && Math.abs(levelXpMul(20) - 1.7) < 1e-9, '经验系数');
// 拾取入口确实乘了它（读 world/pickups.ts 源码）
{
  const src = (await import('node:fs')).readFileSync(new URL('../src/game/world/pickups.ts', import.meta.url), 'utf8');
  check(/addXp\(\(g\.value \+ bonus\) \* \((?:this|world)\.difficulty\.xpGainMul \?\? 1\) \* levelXpMul\((?:this|world)\.levelIndex\)\)/.test(src), 'World 的经验拾取应乘关卡经验系数');
}

// v1.8.0：有效手按发牌前的升阶资格判定。至少一件已持有道具可进正常池才计时。
// Upgrades.ts:182–192、209–210 排除外幕、满级、封条和早期整件缺对象的道具。
// 同文件 710–719、1061–1072 只给至少一条效果有受益对象的道具升阶保底。
// ItemBenefit.ts:105–156 包含技能、被动和临时僚机。部分生效也算，不等技能冷却。
// 无效手跳过且不清零。有效手即使最后没位置补卡也照计，不能拿抽牌结果反推资格。
function eligible(world: InstanceType<typeof World>, id: string): boolean {
  const d = ITEM_BY_ID.get(id);
  const lv = world.player.items[id] ?? 0;
  if (!d || lv <= 0 || lv >= d.max || world.banished.has('item:' + id)) return false;
  if (d.characterId && d.characterId !== world.character.id) return false;
  if (d.homeAct >= 0 && d.homeAct !== world.level.act) return false;
  if (world.levelUpCount < 2 && world.player.level <= 3) {
    const needs = itemNeeds(d, world);
    if (needs && !needs.includes('部分需要')) return false;
  }
  return (Object.keys(d.effects) as ItemEffectKey[]).some(k => hasBeneficiary(world, k));
}

// v1.8.0：每手必须恰好观测一次，逐件比对，避免一件可升级的道具掩盖另一件的遗漏。
function deal(w: InstanceType<typeof World>) {
  const expected = Object.keys(w.player.items).filter(id => eligible(w, id)).sort();
  const cards = rollUpgrades(w, 3);
  assert.deepEqual(observedPools.splice(0), [expected], `${w.level.id} 第 ${w.levelUpCount + 1} 手道具升级候选与资格判断不一致`);
  expects++;
  return { cards, hasUpgradable: expected.length > 0 };
}

// v1.8.0：五幕、四角色、早期限制两侧，逐件覆盖未持有、已持有、封条、满级。
withSeed(91, () => {
  for (const level of [0, 5, 10, 15, 20]) for (const char of ['scout', 'beast', 'pyro', 'survivor']) {
    for (const [serial, lv] of [[0, 1], [1, 3], [1, 4], [2, 1], [6, 9]] as const) {
      for (const state of ['empty', 'own', 'blocked', 'max']) {
        const w = newWorld(char, level);
        w.levelUpCount = serial;
        w.player.level = lv;
        w.player.pendingLevelUps = 1;
        for (const [id, d] of ITEM_BY_ID) {
          w.player.items[id] = state === 'empty' ? 0 : state === 'max' ? d.max : 1;
          if (state === 'blocked') w.banished.add('item:' + id);
        }
        deal(w);
      }
    }
  }
});

withSeed(1, () => {
  const w = newWorld('scout', 0);
  w.player.pendingLevelUps = 1;
  Object.assign(w.player.items, { i024: 1, i025: 2, i030: 1, i063: 1 });
  check(!eligible(w, 'i024'), '引路铃还没有随从');
  check(eligible(w, 'i030'), '只有护甲生效也能升级');
  check(!eligible(w, 'i063'), '其他幕的道具不入池');
  deal(w);
  w.addWeapon('wolf');
  check(eligible(w, 'i024'), '取得烬狼后引路铃可以升级');
  deal(w);
  check(!eligible(w, 'i025'), '两级封顶的道具已满级');
  w.banished.add('item:i024');
  check(!eligible(w, 'i024'), '封掉的升级不能计入断档');
  deal(w);
});

// v1.8.0：只带巢口火镰，防止别的道具补位掩盖它无法升级。四手都不用新道具。
withSeed(1, () => {
  const w = newWorld('pyro', 0);
  for (const id of Object.keys(w.player.items)) delete w.player.items[id];
  check(w.addItem('i034'), '取得巢口火镰');
  for (let hand = 0; hand < 4; hand++) {
    w.player.pendingLevelUps = 1;
    w.levelUpCount = hand;
    check(eligible(w, 'i034'), '巢口火镰应有灼烧来源');
    const { cards } = deal(w);
    const fire = cards.find(o => o.key === 'item:i034' && isHeldUp(o));
    if (fire) {
      check(fire.apply(w) !== false && w.player.items.i034 === 2, '火镰能实际升到二级');
      return;
    }
    const pick = cards.find(o => o.kind === 'weapon');
    assert.ok(pick && pick.apply(w) !== false);
  }
  assert.fail('巢口火镰连续 4 个有效手都没有升级卡');
});

// v1.8.0：保留原来的前三组，追加评审发现断档的两组。逐手摘要只含实际牌序，不含种子标签。
for (const seed of [1, 2, 3, 11, 12]) withSeed(seed, () => {
  const sequence = createHash('sha256');
  let maxGap = 0; let multi = 0; let total = 0; const runs = 12, hands = 40;
  for (let i = 0; i < runs; i++) {
    const character = ['scout', 'pyro', 'beast'][i % 3]!;
    const w = newWorld(character, i % 25);
    const recent: string[] = [];
    const p = w.player;
    let since = 0;
    for (let hand = 0; hand < hands; hand++) {
      p.pendingLevelUps = 1; w.levelUpCount = hand;
      const { cards: hand0, hasUpgradable } = deal(w);
      sequence.update(JSON.stringify(hand0.map(o => o.key)));
      const held = hand0.filter(isHeldUp);
      total += held.length; if (held.length > 1) multi++;
      if (hasUpgradable) { if (held.length) since = 0; else { since++; maxGap = Math.max(maxGap, since); } }
      if (hasUpgradable) recent.push(`第${hand + 1}手 ${hand0.map(o => o.key).join('、')}`);
      if (recent.length > 4) recent.shift();
      if ((hasUpgradable && since === 4) || held.length > 1) {
        process.stderr.write(`种子 ${seed}，${character} 第 ${i + 1} 关第 ${hand + 1} 手，最近几手 ${recent.join(' / ')}\n`);
      }
      // 玩家：有升级卡就拿，没有就拿一张新道具
      (held[0] ?? hand0.find((o) => isItem(o) && o.tag === '新道具') ?? hand0[0])!.apply(w);
      p.pendingLevelUps = 0;
    }
  }
  process.stdout.write(`种子 ${seed}：${runs} 局 × ${hands} 手，升级卡 ${total} 张，最长断档 ${maxGap} 手，多张同手 ${multi} 次，牌序 ${sequence.digest('hex')}。\n`);
  check(multi === 0, `同一手出现多张道具升级卡：${multi} 次`);
  // 保底可能没有可顶替的卡，仍要求有效手之间最多断档三手。
  check(maxGap <= 3, `道具升级卡最长断档 ${maxGap} 手（应 ≤ 3）`);
  check(total / runs >= 4, `平均每 40 手只出 ${(total / runs).toFixed(1)} 张道具升级卡`);
});

process.stdout.write(`通过：${expects} 项断言（越级补给、经验系数、道具升阶保底、候选池逐手对照）。\n`);
