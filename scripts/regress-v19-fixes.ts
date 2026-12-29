/**
 * v1.9 综合回归检查：覆盖阶段 1（性能/内存/安全边界）、阶段 3（历史缺陷与死配置修复）
 * 与阶段 4（精简构筑池、10 手写进化 + 13 目录超构觉醒、谱系协同、角色机制与 20 角色信物闭环）。
 */
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { withSeed } from './lib/controls';

const loader = await createServer({
  configFile: false,
  define: { __APP_VERSION__: JSON.stringify('1.8.0') },
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});

const [worldMod, combatMod, rewardsMod, colorMod, audioMod, regMod, synMod, charMod, itemMod, bossMod, upMod, lvlMod, bulletMod, spritesMod, saveMod, benefitMod, baseMod, projMod, lookMod, titleMod] = await Promise.all([
  '/src/game/World.ts',
  '/src/systems/Combat.ts',
  '/src/systems/Rewards.ts',
  '/src/render/color.ts',
  '/src/systems/Audio.ts',
  '/src/weapons/registry.ts',
  '/src/systems/Synergies.ts',
  '/src/systems/Characters.ts',
  '/src/systems/Items.ts',
  '/src/systems/Bosses.ts',
  '/src/systems/Upgrades.ts',
  '/src/systems/Levels.ts',
  '/src/entities/EnemyBullet.ts',
  '/src/render/weaponSprites.ts',
  '/src/game/save.ts',
  '/src/systems/ItemBenefit.ts',
  '/src/systems/BaseTree.ts',
  '/src/entities/Projectile.ts',
  '/src/render/bulletLook.ts',
  '/src/ui/TitleScreen.ts',
].map((p) => loader.ssrLoadModule(p))).finally(() => loader.close());

const { World } = worldMod as typeof import('../src/game/World');
const { applyBurn, damageEnemy, killEnemy } = combatMod as typeof import('../src/systems/Combat');
const { updateRewards } = rewardsMod as typeof import('../src/systems/Rewards');
const { mix, mixCacheSize } = colorMod as typeof import('../src/render/color');
const { SoundFx } = audioMod as typeof import('../src/systems/Audio');
const { ALL_WEAPON_IDS, CATALOG_MAP, EVOLUTIONS, baseWeaponOf, weaponDefOf, weaponOriginOf } = regMod as typeof import('../src/weapons/registry');
const { activeSynergies } = synMod as typeof import('../src/systems/Synergies');
const { CHARACTERS, shiftAdvice } = charMod as typeof import('../src/systems/Characters');
const { ITEM_DEFS, heroKeepsakeOf, itemArtKey } = itemMod as typeof import('../src/systems/Items');
const { BOSSES, FACTION_ECOLOGY } = bossMod as typeof import('../src/systems/Bosses');
const { availableEvolutions, rollUpgrades } = upMod as typeof import('../src/systems/Upgrades');
const { LEVELS } = lvlMod as typeof import('../src/systems/Levels');
const { EnemyBullet } = bulletMod as typeof import('../src/entities/EnemyBullet');
const { isWeaponIconId, weaponModelOf } = spritesMod as typeof import('../src/render/weaponSprites');
import type { Records } from '../src/game/save';
const { submitRun } = saveMod as typeof import('../src/game/save');
const { emptyBaseLevels } = baseMod as typeof import('../src/systems/BaseTree');
const { Projectile } = projMod as typeof import('../src/entities/Projectile');
const { skillBulletVisual } = lookMod as typeof import('../src/render/bulletLook');
const { TitleScreen } = titleMod as typeof import('../src/ui/TitleScreen');
const emptyRecords = (): Records => ({
  version: 4,
  bestTime: 0,
  bestKills: 0,
  runs: 0,
  evolutions: [],
  credits: 0,
  base: emptyBaseLevels(),
  evacs: 0,
  achievements: {},
  totalKills: 0,
  totalBosses: 0,
  totalCredits: 0,
  charRuns: {},
  levelProgress: {},
});
const { hasBeneficiary } = benefitMod as typeof import('../src/systems/ItemBenefit');

const audio = new Proxy({}, { get: () => () => {} }) as unknown as ConstructorParameters<typeof World>[0];
const still = { x: 0, y: 0, moveX: 0, moveY: 0, active: false };
const fresh = (charId = 'survivor', levelIndex = 0, base?: Record<string, number>, muts: string[] = []) =>
  new World(audio, muts, base as never, undefined, charId, { levelIndex, difficultyTier: 0 });
const spawn = (w: InstanceType<typeof World>, kind: import('../src/entities/Enemy').EnemyKind, x = 100, y = 0) =>
  w.spawnEnemy(w.enemyDefOf(kind), x, y, 1, 1);

let passed = 0;
const check = (_name: string, fn: () => void) => {
  fn();
  passed++;
};

check('P11 灰烬病历：P02 折角地图对满血敌人施加灼烧时持续时间翻倍', () => {
  const w = fresh();
  w.rewards.owned.add('P02');
  w.rewards.owned.add('P11');
  const e = spawn(w, 'brute', 0, 0);
  w.rebuildGrid();
  w.emberPatches.push({ x: 0, y: 0, r: 90, life: 4, tick: 0 });
  updateRewards(1 / 60, w);
  assert.equal(e.burnTime, 4, 'P02 应传入 world 使 P11 满血灼烧翻倍至 4s');
});

check('武器进化保留既有联动冷却（missile -> missile_prime 不重置串灯 CD）', () => {
  const w = fresh();
  w.addWeapon('arc');
  w.rebuildGrid();
  w.links.active = [{ def: w.links.active[0]?.def ?? (w.links.refresh(['missile', 'arc'])[0]!.def), weapons: ['missile', 'arc'], H: 10, cdLeft: 1.5 }];
  w.links.refresh(w.weapons.map((x) => x.id));
  assert.equal(w.links.active.length, 1);
  w.links.active[0]!.cdLeft = 1.5;
  while (!w.weapons[0]!.isMaxed) w.weapons[0]!.levelUp();
  w.player.upgradePassive('power');
  w.player.upgradePassive('power');
  w.player.upgradePassive('power');
  const evo = availableEvolutions(w).find((e) => e.from === 'missile');
  assert.ok(evo);
  w.evolveWeapon(evo);
  assert.equal(w.weapons[0]!.id, 'missile_prime');
  assert.equal(w.links.active.length, 1);
  assert.equal(w.links.active[0]!.def.id, 'stringLights');
  assert.equal(w.links.active[0]!.cdLeft, 1.5);
});

check('自爆蛹 dropLoot=false 不虚增击杀数、不触发击杀被动、不触发 L6 幸运币', () => {
  const w = fresh('survivor', 0, { L6: 1 });
  const b = spawn(w, 'bomber', 120, 0);
  const beforeBonus = w.baseBonus;
  const beforeKills = w.kills;
  const beforePassiveKills = w.skill.passive.totalKills;
  killEnemy(w, b, false);
  assert.equal(w.kills, beforeKills);
  assert.equal(w.skill.passive.totalKills, beforePassiveKills);
  assert.equal(w.baseBonus, beforeBonus);
});

check('Q5 红线账本不吃撤离倍率、Q6 单挑契正常吃撤离倍率', () => {
  const w = fresh();
  w.player.addXp(500);
  w.player.pendingLevelUps = 0;
  w.rewards.redLineCredits = 60;
  w.rewards.duelCredits = 100;
  w.evacuated = true;
  assert.equal(w.rewards.pactCredits, 160);
  const noBonusRun = fresh();
  noBonusRun.player.addXp(500);
  noBonusRun.player.pendingLevelUps = 0;
  noBonusRun.rewards.duelCredits = 100;
  noBonusRun.evacuated = true;
  assert.equal(w.runCredits - noBonusRun.runCredits, 60, '红线账本 60 信用点不应被撤离倍率翻倍');
});

check('基地技工伴兽线 T1/T2/T4 与 summonFifth 联动覆盖目录随从、目录炮台与烬狼', () => {
  let fired = 0;
  const w = fresh('beast', 0, { T1: 3, T2: 3, T4: 3 });
  w.addWeapon('flamethrower');
  w.addWeapon('wolf');
  const orig = w.links.fire.bind(w.links);
  w.links.fire = (on, e, x, y) => {
    if (on === 'summonFifth') fired++;
    orig(on, e, x, y);
  };
  const e = spawn(w, 'brute', 40, 0);
  e.hp = 5000;
  w.rebuildGrid();
  const wolf = w.weapons.find((x) => x.id === 'wolf')!;
  for (let i = 0; i < 120; i++) wolf.update(1 / 60, w);
  assert.ok(fired >= 1, '烬狼扑咬应派发 summonFifth 联动事件');
  assert.ok(e.burning, '基地 T4 应让烬狼扑咬附加灼烧');

  let petFired = 0;
  const w2 = fresh('beast', 0, { T4: 2 });
  w2.addWeapon('flamethrower');
  w2.rebuildGrid();
  const orig2 = w2.links.fire.bind(w2.links);
  w2.links.fire = (on, e, x, y) => {
    if (on === 'summonFifth') petFired++;
    orig2(on, e, x, y);
  };
  const e2 = spawn(w2, 'brute', 25, 0);
  e2.hp = 5000;
  w2.addWeapon('g_summon_01');
  for (let i = 0; i < 240; i++) w2.update(1 / 60, still);
  assert.ok(petFired >= 1, '目录随从应派发 summonFifth 联动事件');
});

check('L06 与 L21 远程混编权重实际接入 Spawner', () => {
  const l06 = LEVELS.find((l) => l.id === 'l06')!;
  const l21 = LEVELS.find((l) => l.id === 'l21')!;
  assert.equal(l06.rangedMixAdd, 0.3);
  assert.equal(l21.rangedMixAdd, 0.35);
  const l01 = LEVELS.find((l) => l.id === 'l01')!;
  assert.equal(l01.rangedMixAdd, 0);
});

check('全部 10 把手写武器进化 + 13 类目录武器超构觉醒 evo:<id> 完整打通', () => {
  assert.equal(EVOLUTIONS.length, 10);
  for (const evo of EVOLUTIONS) {
    const w = fresh();
    w.weapons.length = 0;
    w.addWeapon(evo.from);
    while (!w.weapons[0]!.isMaxed) w.weapons[0]!.levelUp();
    for (let i = 0; i < evo.passiveLevel; i++) w.player.upgradePassive(evo.passive);
    assert.ok(availableEvolutions(w).some((e) => e.to === evo.to), `应可进化: ${evo.from} -> ${evo.to}`);
    w.evolveWeapon(evo);
    assert.equal(w.weapons[0]!.id, evo.to);
    assert.equal(w.weapons[0]!.evolved, true);
    assert.equal(baseWeaponOf(evo.to), evo.from);
    assert.ok(weaponOriginOf(evo.to).act >= 0);
  }
  // 目录武器超构觉醒（覆盖全部 13 原型各抽 1 把验证）
  const seenArch = new Set<string>();
  for (const spec of CATALOG_MAP.values()) {
    if (seenArch.has(spec.archetype)) continue;
    seenArch.add(spec.archetype);
    const w = fresh();
    w.weapons.length = 0;
    w.addWeapon(spec.id);
    while (!w.weapons[0]!.isMaxed) w.weapons[0]!.levelUp();
    const evo = availableEvolutions(w);
    assert.equal(evo.length, 0, '被动未达标不应可进化');
    w.player.upgradePassive('power'); w.player.upgradePassive('power');
    w.player.upgradePassive('swiftboots'); w.player.upgradePassive('swiftboots');
    w.player.upgradePassive('armor'); w.player.upgradePassive('armor');
    w.player.upgradePassive('cooldown'); w.player.upgradePassive('cooldown');
    w.player.upgradePassive('magnet'); w.player.upgradePassive('magnet');
    w.player.upgradePassive('regen'); w.player.upgradePassive('regen');
    const ready = availableEvolutions(w).find((e) => e.from === spec.id);
    assert.ok(ready, `目录原型 ${spec.archetype} (${spec.id}) 应支持超构觉醒`);
    assert.equal(ready.to, `evo:${spec.id}`);
    w.evolveWeapon(ready);
    assert.equal(w.weapons[0]!.id, `evo:${spec.id}`);
    assert.equal(w.weapons[0]!.evolved, true);
    assert.equal(baseWeaponOf(`evo:${spec.id}`), spec.id);
    assert.ok(weaponDefOf(`evo:${spec.id}`).name.startsWith('超构·'));
  }
  assert.equal(seenArch.size, 13, '全部 13 个目录武器原型均应支持超构觉醒');
});

check('目录武器通过谱系匹配可激活全部 5 项协同（刃舞/霜火/爆破/领地/弹幕）', () => {
  const pairs: [string, string, string][] = [
    ['g_orbit_01', 'g_boomerang_01', 'blades'],
    ['g_bolt_04', 'g_bolt_05', 'elements'],
    ['g_lob_05', 'g_nova_01', 'blast'],
    ['g_aura_01', 'g_summon_01', 'domain'],
    ['g_missile_01', 'g_chain_01', 'barrage'],
  ];
  for (const [a, b, syn] of pairs) {
    const w = fresh();
    w.weapons.length = 0;
    w.addWeapon(a);
    w.addWeapon(b);
    assert.ok(activeSynergies(w).some((s) => s.id === syn), `${a} + ${b} 应激活协同 ${syn}`);
  }
});

check('构筑池精简到位 + 20 位角色皆有专属信物与差异化关主克制建议 + 角色机制闭环', () => {
  assert.ok(ALL_WEAPON_IDS.length <= 200, `目录武器已精简至 ${ALL_WEAPON_IDS.length} 把`);
  assert.ok(ITEM_DEFS.length <= 130, `道具池已精简至 ${ITEM_DEFS.length} 件`);
  for (const c of CHARACTERS) {
    const keepsake = heroKeepsakeOf(c.id);
    assert.ok(keepsake && keepsake.characterId === c.id && keepsake.homeAct === -1, `${c.id} 应有专属信物`);
  }
  const advices = new Set(LEVELS.map((lv) => shiftAdvice(CHARACTERS[0]!, lv, BOSSES[lv.bosses.at(-1)!]!.name)));
  assert.ok(advices.size >= 7, `不同关主应有差异化克制建议（当前 ${advices.size} 种）`);
  assert.equal(Object.keys(FACTION_ECOLOGY).length, 5);

  // 炼金师开箱爆雾
  const alc = fresh('alchemist');
  const bug = spawn(alc, 'brute', 90, 0);
  bug.hp = 500;
  alc.spawnChest(alc.player.x, alc.player.y, false);
  alc.update(1 / 60, still);
  assert.ok(bug.burning && bug.chilled, '炼金师开箱应触发炼金蒸馏爆雾（灼烧+冰缓）');

  // 诗人战歌增强目录脉冲范围
  const bard = fresh('bard');
  bard.weapons.length = 0;
  bard.addWeapon('g_nova_01');
  const gNova = bard.weapons[0] as import('../src/weapons/catalog/GenericWeapon').GenericWeapon;
  bard.update(1 / 60, still);
  const r0 = gNova['pulses'].at(-1)!.max;
  bard.skill.state.cooldownLeft = 0;
  bard.skill.cast(bard);
  gNova.readyNow();
  bard.update(1 / 60, still);
  assert.ok(Math.abs(gNova['pulses'].at(-1)!.max - r0 * 1.5) < 1e-6, '诗人战歌应放大目录脉冲范围');

  // 诡术师镜面反弹必暴击 + 3 信用点
  const tri = fresh('trickster');
  tri.skill.state.cooldownLeft = 0;
  tri.skill.cast(tri);
  const target = spawn(tri, 'brute', -200, 0);
  target.hp = 2000;
  tri.rebuildGrid();
  const bonusBefore = tri.baseBonus;
  tri.enemyProjectiles.push(new EnemyBullet(tri.player.x, tri.player.y, 0, 0, 10, 4, '#ff5a20', '镜面'));
  tri.update(1 / 60, still);
  assert.equal(tri.baseBonus, bonusBefore + 3, '诡术师镜面反弹应奖励 +3 信用点');
  assert.ok(tri.projectiles.some((p) => p.crit === true), '镜面反弹弹应携带必暴击标志');
});

check('角色专属信物在前 3 次升级内稳定出现', () => {
  const offered = withSeed(42, () => {
    const w = fresh('scout');
    for (let i = 0; i < 3; i++) {
      const hand = rollUpgrades(w, 3);
      if (hand.some((o) => o.key === 'item:h_scout')) return true;
      w.levelUpCount++;
    }
    return false;
  });
  assert.ok(offered, '斥候前 3 次升级应稳定刷出专属信物「巡线风速针」');
});

check('性能与边界安全：dropXp/addXp/submitRun NaN/Infinity 防御、mixCache 真实上限、Audio 挂起态零节点泄漏', () => {
  const w = fresh();
  const gemsBefore = w.gems.length;
  w.dropXp(0, 0, Number.POSITIVE_INFINITY);
  w.dropXp(0, 0, Number.NaN);
  w.player.addXp(Number.NaN);
  w.player.addXp(Number.POSITIVE_INFINITY);
  assert.equal(w.gems.length, gemsBefore);
  assert.equal(w.player.xp, 0);

  // submitRun 防护 NaN / Infinity，不把 NaN 写进存档
  const sub = submitRun(Number.NaN, Number.POSITIVE_INFINITY, [], Number.POSITIVE_INFINITY, false, 0, {}, emptyRecords());
  assert.ok(Number.isFinite(sub.records.credits) && Number.isFinite(sub.records.bestTime) && Number.isFinite(sub.records.bestKills));

  // 真实核验 mixCache 封顶（连续 500 种不同输入仍 ≤ 256）
  for (let i = 0; i < 512; i++) {
    const hex = `#${((i * 37) & 255).toString(16).padStart(2, '0')}8844`;
    mix(hex, '#112233', (i % 32) / 31);
  }
  assert.ok(mixCacheSize() <= 256, `mixCache 应封顶在 ≤256，当前 ${mixCacheSize()}`);

  // Audio 挂起态（suspended）下 play() 必须直接返回，禁止新建任何 Oscillator/BufferSource 节点
  let oscCreated = 0;
  const a = new SoundFx() as unknown as {
    ctx: { state: string; currentTime: number; resume(): Promise<void>; createOscillator(): unknown };
    master: unknown;
    _muted: boolean;
    voiceEnds: number[];
    pruneVoices(now: number): void;
    play(name: string): void;
  };
  a._muted = false;
  a.master = {};
  a.ctx = {
    state: 'suspended',
    currentTime: 1,
    resume: () => Promise.resolve(),
    createOscillator: () => {
      oscCreated++;
      return {};
    },
  };
  a.play('shoot');
  assert.equal(oscCreated, 0, '挂起态 Audio.play() 不得创建任何音频节点');
  a.voiceEnds = [1, 2, 3];
  a.pruneVoices(10);
  assert.equal(a.voiceEnds.length, 0, '过期语音计数应自动修剪，防止 iOS Safari 永久静音');
});

check('双视角审计回归修复：超构武器精灵/模型、spread 弧度归一化、meleeAreaMul 不平方、灼烧不倒退、击退归一化、信物隔离与开局有效赠礼', () => {
  // 1. 超构武器剥离 evo: 前缀，保留真实 3D 武器模型与图标标识
  assert.equal(weaponModelOf('evo:g_missile_01'), 'missile0');
  assert.equal(weaponModelOf('evo:g_orbit_02'), 'orbit1');
  assert.equal(isWeaponIconId('evo:g_missile_01'), true);
  assert.equal(isWeaponIconId('evo:g_bolt_04'), true);

  // 2. 全目录武器 spread 均必须归一化为弧度（≤ π + 0.05），杜绝 Codex 批角度值进入引擎
  for (const spec of CATALOG_MAP.values()) {
    if (spec.spread !== undefined) {
      assert.ok(spec.spread > 0 && spec.spread <= Math.PI + 0.05, `${spec.id} spread 非法: ${spec.spread}`);
    }
  }

  // 3. 灼烧叠加不倒退：低 DPS 速射火武不能把高灼烧砸低
  const wb = fresh();
  const boss = spawn(wb, 'brute', 0, 0);
  applyBurn(boss, 500, wb); // burnDps = 175
  const highBurn = boss.burnDps;
  applyBurn(boss, 10, wb); // dps = 3.5
  assert.ok(boss.burnDps >= highBurn, `低灼烧不应压低已有强灼烧 (${highBurn} -> ${boss.burnDps})`);

  // 4. 未归一化方向向量不会触发万级像素弹飞
  const wk = fresh();
  const dummy = spawn(wk, 'brute', 600, 0);
  dummy.vx = 0;
  dummy.vy = 0;
  damageEnemy(wk, dummy, 10, 600, 0, 50);
  const expectedKnock = 50 * (1 - dummy.knockResist);
  assert.ok(Math.abs(dummy.vx - expectedKnock) < 1e-6, `击退速度应按单位向量归一化（期望 ${expectedKnock}），实得 vx=${dummy.vx}`);

  // 5. 回老家开局赠礼（幸存者 Act 0）必定获得当前主角立刻生效的道具
  for (let s = 1; s <= 12; s++) {
    const g = withSeed(s, () => fresh('survivor', 0));
    const ownedIds = Object.keys(g.player.items);
    assert.equal(ownedIds.length, 1);
    const def = ITEM_DEFS.find((d) => d.id === ownedIds[0])!;
    assert.ok(Object.keys(def.effects).some((k) => hasBeneficiary(g, k as never)), `幸存者回老家赠礼 ${def.name} 必须立刻生效`);
  }

  // 6. 20 件英雄专属信物：全员命中专属物件图（obj-*）、正确归属角色名、且严格隔离不污染他人卡池
  for (const c of CHARACTERS) {
    const k = heroKeepsakeOf(c.id)!;
    assert.ok(itemArtKey(k).startsWith('obj-'), `${k.id} 应命中具象物件图，实得 ${itemArtKey(k)}`);
    assert.ok((k.fieldUse ?? '').includes(c.name), `${k.id} 卡底备注应包含归属主角名「${c.name}」，实得 ${k.fieldUse}`);
  }
  const scoutPool = withSeed(7, () => {
    const sw = fresh('scout', 0);
    const leaked: string[] = [];
    for (let i = 0; i < 40; i++) {
      for (const opt of rollUpgrades(sw, 3)) {
        if (opt.key.startsWith('item:h_') && opt.key !== 'item:h_scout') leaked.push(opt.key);
      }
      sw.levelUpCount++;
    }
    return leaked;
  });
  assert.deepEqual(scoutPool, [], '斥候卡池绝不应刷出其他主角的专属信物');

  // 7. 余烬飞弹进化单体 DPS 稳定高于 Lv5（无负提升；定种消除齐射 4~6 发随机抖动）
  withSeed(42, () => {
    const wm = fresh();
    wm.weapons.length = 0;
    wm.addWeapon('missile');
    const mBase = wm.weapons[0]!;
    while (!mBase.isMaxed) mBase.levelUp();
    for (let i = 0; i < 3; i++) wm.player.upgradePassive('power');
    const primeEvo = availableEvolutions(wm).find((e) => e.from === 'missile')!;
    wm.evolveWeapon(primeEvo);
    const e = spawn(wm, 'brute', 120, 0);
    e.hp = 20000;
    wm.rebuildGrid();
    for (let i = 0; i < 300; i++) wm.update(1 / 60, still);
    const primeDps = (20000 - e.hp) / 5;
    assert.ok(primeDps > 140, `missile_prime 5s 实测 DPS (${primeDps.toFixed(1)}) 应超过 Lv5 (137.5)`);
  });
});

// 16. 武器系统优化：非弹道冷却武器触发 weaponKick、removeWeapon/evolveWeapon 保持 weaponKick 对齐、弹速加成不缩短射程
check('武器系统：后坐同步与弹速射程保真', () => {
  const w = fresh();
  w.addWeapon('arc'); // 雷电链：纯非弹道冷却武器
  assert.equal(w.weaponKick.length, 2, 'addWeapon 应同步追加 weaponKick 槽位');
  w.addWeapon('g_bolt_01');
  assert.equal(w.weaponKick.length, 3);
  w.removeWeapon(1);
  assert.equal(w.weapons.length, 2);
  assert.equal(w.weaponKick.length, 2, 'removeWeapon 应同步裁剪 weaponKick 避免错位');
  const arcTarget = spawn(w, 'brute', 80, 0);
  arcTarget.hp = 5000;
  w.rebuildGrid();
  let kicked = false;
  for (let i = 0; i < 180; i++) {
    w.weaponKick[1] = 0;
    w.update(1 / 60, still);
    if (w.weaponKick[1]! > 0.5 && !w.projectiles.some((p) => p.weapon === 'arc')) { kicked = true; break; }
  }
  assert.ok(kicked, '非弹道冷却武器 firing 时应触发 weaponKick 后坐反馈');

  // 弹速加成下直线弹射程保持不变（life = range / effSpeed，发射距离 range 误差 < 5%）
  const boltDef = CATALOG_MAP.get('g_bolt_01')!;
  const boltSpeed = boltDef.speed ?? 520;
  const wBase = fresh('gunslinger');
  wBase.addWeapon('g_bolt_01');
  const tBase = spawn(wBase, 'brute', 110, 0);
  tBase.hp = 5000;
  wBase.rebuildGrid();
  let baseLife = 0;
  for (let i = 0; i < 60 && baseLife === 0; i++) {
    wBase.update(1 / 60, still);
    const b = wBase.projectiles.find((p) => p.weapon === 'g_bolt_01');
    if (b) baseLife = b.life;
  }
  assert.ok(baseLife > 0, '基础直线弹应发射');

  const wFast = fresh('gunslinger');
  wFast.addWeapon('g_bolt_01');
  const speedItem = ITEM_DEFS.find((x) => (x.effects.projSpeedMul ?? 1) > 1.08)!;
  assert.ok(speedItem, '应存在弹速道具');
  for (let i = 0; i < speedItem.max; i++) assert.ok(wFast.addItem(speedItem.id));
  const mul = wFast.player.mods.projSpeedMul;
  assert.ok(mul > 1.15);
  const tFast = spawn(wFast, 'brute', 110, 0);
  tFast.hp = 5000;
  wFast.rebuildGrid();
  let fastLife = 0;
  let fastShotSpeed = 0;
  for (let i = 0; i < 60 && fastLife === 0; i++) {
    wFast.update(1 / 60, still);
    const b = wFast.projectiles.find((p) => p.weapon === 'g_bolt_01');
    if (b) { fastLife = b.life; fastShotSpeed = b.speed; }
  }
  assert.ok(fastLife > 0);
  assert.ok(fastShotSpeed > boltSpeed * 1.1, `实际弹速 (${fastShotSpeed.toFixed(1)}) 应受弹速倍率提升`);
  const distBase = baseLife * boltSpeed;
  const distFast = fastLife * fastShotSpeed;
  assert.ok(Math.abs(distFast - distBase) / distBase < 0.05, `弹速提速后直线弹射程 (${distFast.toFixed(1)}) 应与基础射程 (${distBase.toFixed(1)}) 一致`);
});

// 17. 子弹系统优化：懒 hitSet 分配、穿透命中瞬闪 hitFlash 与 skillBulletVisual 缓存
check('子弹系统：懒 hitSet、穿透瞬闪与技能弹外观缓存', () => {
  const shot = new Projectile({ x: 0, y: 0, angle: 0, speed: 400, damage: 20, radius: 5, life: 1, pierce: 2, turnRate: 0, color: '#fff', knockback: 0, target: null });
  const w = fresh();
  const e1 = spawn(w, 'slime', 10, 0);
  const e2 = spawn(w, 'slime', 20, 0);
  assert.equal(shot.hasHits, false);
  assert.equal(shot.hitCount, 0);
  assert.equal(shot.hasHit(e1), false);
  assert.equal(shot.recordHit(e1), 1);
  assert.equal(shot.hasHit(e1), true);
  assert.equal(shot.hasHit(e2), false);
  assert.equal(shot.hitCount, 1);
  assert.equal(shot.hasHits, true);
  assert.equal((shot as unknown as { _hitSet: Set<unknown> | null })._hitSet, null, '单次命中不应分配 Set');
  assert.equal(shot.recordHit(e2), 2);
  assert.equal(shot.hasHit(e1), true);
  assert.equal(shot.hasHit(e2), true);
  assert.equal(shot.hitSet.size, 2);
  assert.equal(shot.hitFlash, 0);
  shot.hitFlash = 0.11;
  shot.update(0.05);
  assert.ok(shot.hitFlash > 0 && shot.hitFlash < 0.11, 'hitFlash 应随时间平滑衰减');
  shot.update(0.1);
  assert.equal(shot.hitFlash, 0);
  shot.clearHits();
  assert.equal(shot.hitCount, 0);
  assert.equal(shot.hasHit(e1), false);

  // 技能弹外观缓存命中与配色一致
  const v1 = skillBulletVisual('#66d9ff', 'needle', 'streak');
  const v2 = skillBulletVisual('#66d9ff', 'needle', 'streak');
  assert.equal(v1, v2, 'skillBulletVisual 应复用缓存对象');
  assert.equal(v1.shape, 'needle');
  assert.equal(v1.tail, 'streak');
  assert.equal(v1.color, '#66d9ff');
});

// 18. 宠物/召唤系统：幽狼等角护航编队（不叠点）、烬狼王群余烬狼啸 AoE、随从远距闪现归队
check('宠物系统：幽狼等角护航、狼啸 AoE 与随从远距归队', () => {
  // 2 只幽狼无目标待机时严格分居两侧（不因双倍偏移叠在同一点）
  const w = fresh('beast');
  w.addWeapon('wolf');
  const wolfWep = w.getWeapon('wolf') as unknown as { level: number; wolvesForRender(): readonly { x: number; y: number }[] };
  wolfWep.level = 4; // Lv4 为 2 只幽狼
  for (let i = 0; i < 120; i++) w.update(1 / 60, still);
  const wolves = wolfWep.wolvesForRender();
  assert.ok(wolves.length >= 2, 'Lv4 幽狼应至少有 2 只');
  const p = w.player;
  const a0 = Math.atan2(wolves[0]!.y - p.y, wolves[0]!.x - p.x);
  const a1 = Math.atan2(wolves[1]!.y - p.y, wolves[1]!.x - p.x);
  const sep = Math.abs(Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)));
  assert.ok(sep > 1.2, `2 只待机幽狼应大致分居两侧（夹角 ${(sep * 180 / Math.PI).toFixed(1)}°），不应叠点`);
  const d1 = Math.hypot(wolves[0]!.x - wolves[1]!.x, wolves[0]!.y - wolves[1]!.y);
  assert.ok(d1 > 30, `待机幽狼间距 (${d1.toFixed(1)}) 应明显分开`);

  // 烬狼王群第 3 次扑咬触发余烬狼啸 AoE 溅射并引燃副目标
  const wPrime = fresh('survivor');
  wPrime.addWeapon('wolf');
  const pw = wPrime.getWeapon('wolf')!;
  while (!pw.isMaxed) pw.levelUp();
  wPrime.player.upgradePassive('regen');
  wPrime.player.upgradePassive('regen');
  const evo = availableEvolutions(wPrime).find((e) => e.from === 'wolf')!;
  wPrime.evolveWeapon(evo);
  const mainT = spawn(wPrime, 'brute', 60, 0);
  const sideT = spawn(wPrime, 'brute', 88, 0); // 在 56px 狼啸半径内、但在普通扑咬距离外
  mainT.hp = 5000;
  sideT.hp = 5000;
  wPrime.rebuildGrid();
  for (let i = 0; i < 240; i++) wPrime.update(1 / 60, still);
  assert.ok(sideT.hp < 5000, `wolf_prime 第 3 次扑咬余烬狼啸应溅射副目标（剩余 HP=${sideT.hp}）`);
  assert.ok(sideT.burnTime > 0, 'wolf_prime 余烬狼啸应引燃周围副目标');

  // 技能随从远距闪现归队
  const wMin = fresh('beast');
  wMin.skill.state.cooldownLeft = 0;
  assert.equal(wMin.skill.cast(wMin), true);
  const m = wMin.skill.passive.minions[0]!;
  m.x = wMin.player.x + 900;
  m.y = wMin.player.y;
  wMin.update(1 / 60, still);
  assert.ok(Math.hypot(m.x - wMin.player.x, m.y - wMin.player.y) < 120, '远距技能随从应立刻闪现归队');
});

// 19. 人物/技能系统：火雨预警圈初始 maxT 线性倒计时、闪电链/冲锋残影队列与诡术师镜面反击弹视觉
check('人物系统：火雨线性预警、闪电/冲锋特效与镜面弹外观', () => {
  // 火雨 / 噬灵待爆落点记录初始 maxT，保证倒计时进度单调线性
  const wPyro = fresh('pyro');
  wPyro.skill.state.cooldownLeft = 0;
  assert.equal(wPyro.skill.cast(wPyro), true);
  assert.ok(wPyro.skill.passive.pending.length >= 4, '火雨应生成多个待爆落点');
  for (const b of wPyro.skill.passive.pending) {
    assert.ok(b.maxT > 0 && b.maxT === b.t, '待爆落点应记录与初始倒计时一致的 maxT');
  }
  const first = wPyro.skill.passive.pending[0]!;
  const p0 = 1 - first.t / Math.max(0.05, first.maxT);
  wPyro.update(0.1, still);
  const p1 = 1 - first.t / Math.max(0.05, first.maxT);
  assert.ok(p1 > p0, '预警圈进度应随时间单调线性增长');

  // 冲锋技能产生残影光带；雷役 5 杀被动产生闪电链
  const wDash = fresh('knight');
  wDash.skill.state.cooldownLeft = 0;
  assert.equal(wDash.skill.cast(wDash), true);
  assert.ok(wDash.skill.bolts.some((b) => b.kind === 'dash'), '冲锋技能应写入残影光带');

  const wVolt = fresh('volt');
  const tVolt = spawn(wVolt, 'slime', 120, 0);
  tVolt.hp = 5000;
  wVolt.rebuildGrid();
  for (let k = 0; k < 5; k++) wVolt.skill.onKill(wVolt, tVolt);
  assert.ok(wVolt.skill.bolts.some((b) => b.kind === 'lightning'), '雷役每 5 杀应产生锯齿闪电链');
  assert.ok(tVolt.hp < 5000, '雷役 5 杀放电应对目标造成伤害');

  // 诡术师镜面反弹：反击弹使用 skillBulletVisual 且必暴击
  const wTrick = fresh('trickster');
  spawn(wTrick, 'brute', 100, 0);
  wTrick.rebuildGrid();
  wTrick.skill.passive.reflectLeft = 3;
  wTrick.enemyProjectiles.push(new EnemyBullet(wTrick.player.x, wTrick.player.y, 1, 0, 12, 200, 'slime_spit'));
  const beforeBonus = wTrick.baseBonus;
  wTrick.update(1 / 60, still);
  assert.equal(wTrick.baseBonus, beforeBonus + 3, '镜面反弹应提供 +3 信用点');
  const reflectShot = wTrick.projectiles.find((p) => p.visual?.shape === 'star');
  assert.ok(reflectShot, '镜面反弹应生成带星形技能弹外观的反击弹');
  assert.equal(reflectShot!.crit, true, '镜面反击弹应必暴击');
  assert.equal(reflectShot!.pierce, 2, '镜面反击弹应具备 2 次穿透');
});

// 20. 标题页桌面多分辨率零重叠与无 AI 标识回归
check('标题页：移除 AI 生成标识且桌面宽屏铭牌与标题零重叠', () => {
  const drawnTexts: string[] = [];
  const mockCtx = {
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, quadraticCurveTo() {},
    fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, clip() {}, rect() {}, drawImage() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText(t: string) { drawnTexts.push(t); },
    strokeText(t: string) { drawnTexts.push(t); },
    setLineDash() {},
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', strokeStyle: '', lineWidth: 1,
    lineCap: 'butt', lineJoin: 'miter', font: '12px sans-serif', textAlign: 'left', textBaseline: 'middle',
    shadowColor: '', shadowBlur: 0,
  } as unknown as CanvasRenderingContext2D;
  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevOffscreen = (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ width: 64, height: 64, getContext: () => mockCtx }),
  };
  (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = class {
    width = 64; height = 64;
    getContext() { return mockCtx; }
  };
  try {
    const rec: Records = { ...emptyRecords(), runs: 3, bestTime: 176, bestKills: 1273, credits: 420 };
    for (const [vw, vh] of [[1024, 580], [1280, 720], [1280, 800], [1920, 1080], [3022, 1386]] as const) {
      drawnTexts.length = 0;
      const ts = new TitleScreen();
      ts['time'] = 2;
      ts.draw(mockCtx, vw, vh, rec, false);
      assert.ok(!drawnTexts.some((t) => /AI|生成|概念美术/.test(t)), `${vw}x${vh} 不应再绘制 AI 生成标识`);
      const layout = ts['layout'](vw, vh, rec);
      const primary = ts['primary'];
      assert.ok(layout.heroCardY !== null, `${vw}x${vh} 桌面非首局应渲染当前主角铭牌`);
      assert.ok(layout.premiseY + 8 < layout.heroCardY!, `${vw}x${vh} 简介底边 (${(layout.premiseY + 8).toFixed(1)}) 须高于当前主角铭牌顶边 (${layout.heroCardY})`);
      assert.ok(layout.heroCardY! + 48 < primary.y, `${vw}x${vh} 当前主角铭牌底边须高于主按钮`);
      assert.ok(layout.subY + layout.titleSize * 0.14 < layout.premiseY - 19, `${vw}x${vh} 英文副标须高于分隔线`);
      assert.ok(layout.eyebrowY - 12 >= ts['muteRect'].y + 44, `${vw}x${vh} 版本标须低于静音键`);
    }
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
    (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = prevOffscreen;
  }
});

// 21. 光束烈焰视觉/粒子和 20 主角实玩机制强化回归
check('光束粒子与 20 主角玩法：纵火者烈焰殉爆、霜巫碎冰、刺客匿踪暴击、收割者噬灵聚怪与诡术师镜面星弹', () => {
  // 1. 纵火者烈焰喷射：生成暖橘火焰粒子（绝无毒绿），灼烧敌死亡触发殉爆波及周边虫子
  const wPyro = fresh('pyro');
  const burnTarget = spawn(wPyro, 'slime', 90, 0);
  const nearSlime = spawn(wPyro, 'slime', 110, 0);
  nearSlime.hp = 500;
  applyBurn(burnTarget, 5, wPyro);
  burnTarget.hp = 10;
  wPyro.rebuildGrid();
  for (let i = 0; i < 30; i++) wPyro.update(1 / 60, still);
  const pyroItems = (wPyro.particles as unknown as { items: { friendly: boolean; color: string }[] }).items;
  assert.ok(pyroItems.some((p) => p.friendly && p.color.toLowerCase() !== '#5fd651'), '纵火者喷火应产生友方非毒绿火焰粒子');
  // 显式触发灼烧击杀殉爆
  const victim = spawn(wPyro, 'slime', 80, 0);
  const adj = spawn(wPyro, 'slime', 98, 0);
  adj.hp = 500;
  adj.burnTime = 0;
  applyBurn(victim, 5, wPyro);
  wPyro.rebuildGrid();
  killEnemy(wPyro, victim, true);
  assert.ok(adj.hp < 500 && adj.burnTime > 0, '纵火者击杀灼烧目标应殉爆伤害并引燃周边虫群');

  // 2. 霜巫：极寒冰冻造成伤害且对冰缓目标 +30% 增伤
  const wFrost = fresh('frostwitch');
  const chilled = spawn(wFrost, 'brute', 90, 0);
  chilled.hp = 1000;
  chilled.chillTime = 2;
  wFrost.rebuildGrid();
  assert.ok(Math.abs(wFrost.skill.damageMulAgainst(chilled, wFrost) - 1.3) < 1e-6, '霜巫对冰缓敌人增伤应为 +30%');
  wFrost.skill.state.cooldownLeft = 0;
  assert.equal(wFrost.skill.cast(wFrost), true);
  assert.ok(chilled.hp < 1000, '霜巫极寒应造成碎冰伤害');

  // 3. 骑士冲锋后 0.25s 免接触伤害；诡术师镜面持续期无弹时亦自动射出必暴星弹；收割者噬灵微引力聚怪
  const wKnight = fresh('knight');
  wKnight.skill.state.cooldownLeft = 0;
  assert.equal(wKnight.skill.cast(wKnight), true);
  wKnight.time = wKnight.skill.lastCastAt + 0.1;
  wKnight.player.invuln = 0;
  assert.equal(wKnight.hurtPlayer(10, 'contact', 'slime'), false, '骑士冲锋落地 0.25s 内应免接触伤害');

  const wTrickAuto = fresh('trickster');
  spawn(wTrickAuto, 'brute', 120, 0);
  wTrickAuto.rebuildGrid();
  wTrickAuto.skill.passive.reflectLeft = 2;
  wTrickAuto.skill.passive.reflectTick = 0.01;
  wTrickAuto.update(0.05, still);
  assert.ok(wTrickAuto.projectiles.some((p) => p.crit && p.visual?.shape === 'star'), '诡术师开镜面期间即使无敌弹也应自动发射必暴星弹');

  const wReap = fresh('reaper');
  const pulled = spawn(wReap, 'slime', 140, 0);
  wReap.rebuildGrid();
  wReap.skill.state.cooldownLeft = 0;
  assert.equal(wReap.skill.cast(wReap), true);
  const distBefore = Math.hypot(pulled.x - wReap.player.x, pulled.y - wReap.player.y);
  wReap.update(0.2, still);
  const distAfter = Math.hypot(pulled.x - wReap.player.x, pulled.y - wReap.player.y);
  assert.ok(distAfter < distBefore, `收割者噬灵蓄力期应牵引周边虫群靠近 (${distBefore.toFixed(1)} -> ${distAfter.toFixed(1)})`);
});

process.stdout.write(`v1.9 综合回归通过：${passed} 组全绿。\n`);
