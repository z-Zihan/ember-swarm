/**
 * v1.6 可玩性五条的回归检查（无头、真实 World + 抽卡入口；不启动网页）。
 * 运行：node_modules/.bin/tsx scripts/check-playability.ts
 */
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const [game, up, cfg] = await Promise.all(['/src/game/World.ts', '/src/systems/Upgrades.ts', '/src/game/config.ts'].map((p) => loader.ssrLoadModule(p))).finally(() => loader.close());
const { World } = game! as typeof import('../src/game/World');
const { rollUpgrades } = up! as typeof import('../src/systems/Upgrades');
const { startWeaponBonusLevels, startWeaponMeleeBonus, isShortRangeStartWeapon, levelXpMul } = cfg! as typeof import('../src/game/config');

const audio = new Proxy({}, { get: () => () => {} }) as unknown as ConstructorParameters<typeof World>[0];
const newWorld = (charId: string, levelIndex: number) => new World(audio, [], undefined, undefined, charId, { levelIndex, difficultyTier: 0 });
const isItem = (o: { key: string }) => o.key.startsWith('item:');
const isHeldUp = (o: { key: string; tag: string }) => isItem(o) && o.tag !== '新道具';
let expects = 0;
const check = (cond: unknown, msg: string) => { assert.ok(cond, msg); expects++; };

// v1.8.0：在创建世界前固定随机源，覆盖随机合约、出身赠品和后续抽卡。异常退出也要还原。
function withSeed<T>(seed: number, run: () => T): T {
  const random = Math.random;
  try {
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    return run();
  } finally { Math.random = random; }
}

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
// 拾取入口确实乘了它（读源码，避免为了测而造一个带方法的晶体对象）
{
  const src = (await import('node:fs')).readFileSync(new URL('../src/game/World.ts', import.meta.url), 'utf8');
  check(/addXp\(\(g\.value \+ bonus\) \* \(this\.difficulty\.xpGainMul \?\? 1\) \* levelXpMul\(this\.levelIndex\)\)/.test(src), 'World 的经验拾取应乘关卡经验系数');
}

// ── 6 道具升阶保底：手里有没满级的道具后，最多隔 2 手补一张它的升级卡（那一手没有可顶替的卡时顺延）；同手不超过 1 张 ──
for (const seed of [1, 2, 3]) withSeed(seed, () => {
  let maxGap = 0; let multi = 0; let total = 0; const runs = 12, hands = 40;
  for (let i = 0; i < runs; i++) {
    const character = ['scout', 'pyro', 'beast'][i % 3]!;
    const w = newWorld(character, i % 25);
    const recent: string[] = [];
    const p = w.player;
    let since = 0;
    for (let hand = 0; hand < hands; hand++) {
      p.pendingLevelUps = 1; w.levelUpCount = hand;
      const hand0 = rollUpgrades(w, 3);
      const held = hand0.filter(isHeldUp);
      total += held.length; if (held.length > 1) multi++;
      const hasUpgradable = Object.values(p.items).some((v) => typeof v === 'number' && v < 3);
      if (hasUpgradable) { if (held.length) since = 0; else { since++; maxGap = Math.max(maxGap, since); } }
      recent.push(hand0.map(o => o.key).join('、'));
      if (recent.length > 4) recent.shift();
      if (since === 4 || held.length > 1) {
        process.stderr.write(`种子 ${seed}，${character} 第 ${i + 1} 关第 ${hand + 1} 手，最近几手 ${recent.join(' / ')}\n`);
      }
      // 玩家：有升级卡就拿，没有就拿一张新道具
      (held[0] ?? hand0.find((o) => isItem(o) && o.tag === '新道具') ?? hand0[0])!.apply(w);
      p.pendingLevelUps = 0;
    }
  }
  process.stdout.write(`种子 ${seed}：${runs} 局 × ${hands} 手，升级卡 ${total} 张，最长断档 ${maxGap} 手，多张同手 ${multi} 次。\n`);
  check(multi === 0, `同一手出现多张道具升级卡：${multi} 次`);
  // 那一手三张都是新卡 / 被钉 / 进化，或手里的道具当前没有受益对象时，顺延一手
  check(maxGap <= 3, `道具升级卡最长断档 ${maxGap} 手（应 ≤ 3）`);
  check(total / runs >= 4, `平均每 40 手只出 ${(total / runs).toFixed(1)} 张道具升级卡`);
});

process.stdout.write(`通过：${expects} 项断言（越级补给、经验系数、道具升阶保底）。\n`);
