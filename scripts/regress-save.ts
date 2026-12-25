// v1.8.0：用可按键拒写的内存存档模拟空间不足、跨页变动和损坏文件。
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { resolveObjectURL, Blob } from 'node:buffer';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';

const loader = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const save = await loader.ssrLoadModule('/src/game/save.ts') as typeof import('../src/game/save');
const tree = await loader.ssrLoadModule('/src/systems/BaseTree.ts') as typeof import('../src/systems/BaseTree');
const { SaveScreen } = await loader.ssrLoadModule('/src/ui/SaveScreen.ts');
const { GameOverScreen } = await loader.ssrLoadModule('/src/ui/GameOverScreen.ts');
const { checkAchievements } = await loader.ssrLoadModule('/src/systems/Achievements.ts');
await loader.close();
const main = 'ember-swarm.records.v1', bak = main + '.bak', pre = main + '.pre-import';
const db = new Map<string, string>();
const fail = new Set<string>();

const writes: string[] = [];
let interrupt: ((key: string) => void) | undefined;
let throwRead: ((key: string) => boolean) | undefined;
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem(key: string) {
    if (throwRead?.(key)) throw Error('禁止读取');
    return db.get(key) ?? null;
  },
  removeItem(key: string) { assert.fail('不能删除存档 ' + key); },
  setItem(key: string, value: string) {
    writes.push(key);
    if (fail.has(key)) throw Error('空间不足');
    db.set(key, value);
    interrupt?.(key);
  },
} });
const read = save.loadRecords;
const blank = read();
function reset(records: object = { credits: 100 }): void {
  db.clear();
  fail.clear();
  writes.length = 0;
  interrupt = throwRead = undefined;
  const data = 'version' in records ? records : { ...blank, ...records };
  for (const key of [main, bak]) db.set(key, JSON.stringify(data));
}
const run = () => save.submitRun(1, 0);
const incoming = (records: unknown, version = 1) => save.importSave(JSON.stringify({ app: 'ember-swarm', version, records }));
const pairRaw = () => [db.get(main), db.get(bak)];
const ui = new SaveScreen();
const resultScreen = new GameOverScreen();

// v1.8.0：S1c-1。两份合法时只用主档，哪怕备份多打了几关或单独买过改装。
assert.equal(blank.runs, 0);
assert.equal(writes.length, 0);
const a = { ...blank, runs: 1, credits: 500, achievements: { firstRun: 111 }, levelProgress: { l01: 1 } };
const b = { ...a, runs: 4, credits: 880, levelProgress: { l01: 2, l02: 1 }, base: { ...a.base, damage: 1 } };
// v1.8.0：N22。20066eb 没有成就字段，b38cf74 的五关与 8214384 新关可同时存在。
const preAwards = { version: 3, bestTime: 905, bestKills: 167, runs: 3, credits: 2040,
  base: { ...blank.base, damage: 1 }, evolutions: [], evacs: 2 };
const oldFive = { ashen: 1, salt: 2, frost: 3, foundry: 1, crown: 2 };
const mixed = { ...preAwards, totalKills: 334, totalBosses: 4, totalCredits: 1341,
  achievements: { firstRun: 1, kills100: 2, firstEvac: 3, firstBoss: 4, firstBase: 5, oldBadge: 6 },
  charRuns: { survivor: 3, oldHero: 12 }, levelProgress: { ashen: 1, l01: 1 } };
for (const record of [preAwards, mixed, { ...mixed, levelProgress: oldFive },
  { ...mixed, levelProgress: { ...oldFive, l01: 1, l02: 1, l03: 1, l04: 1 } }]) {
  for (const spare of ['双份', '较早备份', '仅备份']) {
    reset(record);
    if (spare === '较早备份') db.set(bak, JSON.stringify({ ...a, credits: 70 }));
    if (spare === '仅备份') db.delete(main);
    const original = read();
    assert.equal(original.credits, 2040, spare);
    assert.deepEqual(original, { ...blank, ...record, version: blank.version });
    assert.deepEqual(save.peekRecords(), original);
    assert(!db.has(main + '.corrupt'));
    const next = save.submitRun(1, 0, [], 0, false, 0, { characterId: 'survivor' }, original);
    assert(next.saved);
    assert.equal(read().runs, 4);
    assert.equal(read().base.damage, 1);
    assert.deepEqual(read().levelProgress, original.levelProgress);
    if ('achievements' in record) {
      assert.equal(read().credits, 2060);
      assert.equal(read().achievements.oldBadge, 6);
      assert.deepEqual(read().charRuns, { survivor: 4, oldHero: 12 });
    }
    assert.equal(db.get(main), db.get(bak));
    const exported = await save.importSave(JSON.stringify(await save.exportSave()));
    assert(exported.ok && exported.same);
    assert.deepEqual(exported.records, read());
  }
}
const mapText = (values: Record<string, number>) => Object.keys(values).sort().map((k) => k + '=' + values[k]).join(',');
const v11 = { ...mixed, levelProgress: oldFive };
const v11Text = [3, 905, 167, 3, 2040, 2, '', JSON.stringify(v11.base, Object.keys(v11.base).sort()), '',
  334, 4, 1341, mapText(v11.achievements), mapText(v11.charRuns), mapText(oldFive)].join('|');
const oldPreview = await save.importSave(JSON.stringify({ app: 'ember-swarm', version: 10, records: v11,
  digest: createHash('sha256').update(v11Text).digest('hex') }));
assert(oldPreview.ok && oldPreview.after === 2040);
assert.equal(save.applyImport(oldPreview), 'confirmed');
assert.deepEqual(read().levelProgress, oldFive);
assert.equal(save.submitRun(1, 0, [], 0, false, 3, { levelClear: { levelId: 'ashen', tier: 2 } }).tierBonus, 0);
for (const key of ['levelProgress', 'achievements', 'charRuns'] as const) {
  const valid = 'a-Z_'.repeat(8);
  reset({ ...a, [key]: { [valid]: 9, [valid + 'x']: 1, 'a?': 1, zero: 0, half: 0.5, ['__proto__']: 1 } });
  assert.deepEqual(read()[key], { [valid]: key === 'levelProgress' ? 3 : 9, half: 0 });
  assert(run().saved);
}
// v1.8.0：N27。单项丢弃沿用旧版，只有整个字段类型异常才回落。启动、通知、基地核对、导出与结算同源。
const intact = { ...blank, runs: 4, credits: 750, totalKills: 200, totalBosses: 4,
  base: { ...blank.base, damage: 1 }, achievements: { firstRun: 123, firstBoss: 2, kills100: 3, firstBase: 4 },
  charRuns: { survivor: 4 }, levelProgress: { l01: 1, l02: 1, l03: 1, l04: 1 } };
// v1.8.0：N27。旧版先转数值再取整。分别走主档、备份、抢救和保存后重读，不能改用较早进度。
const early = { ...a, runs: 2, credits: 530, charRuns: { survivor: 2 }, levelProgress: { l01: 1, l02: 1 } };
for (const [field, id, n] of [
  ['charRuns', 'survivor', 4], ['achievements', 'firstRun', 123], ['levelProgress', 'l04', 1],
  ['levelProgress', 'ashen', 1], ['base', 'damage', 1], ['charRuns', 'oldHero', 7], ['achievements', 'oldBadge', 8],
] as const) {
  const expected = { ...intact, [field]: { ...intact[field], [id]: n } };
  for (const value of [n + 0.5, String(n), String(n + 0.5), [n], [[n]], ' ' + n + 'e0 ', '0x' + n.toString(16), ...(n === 1 ? [true] : [])]) {
    const record = { ...intact, version: 3, [field]: { ...intact[field], [id]: value } };
    assert.deepEqual(await incoming(record), { ok: false, reason: 'bad_values' });
    for (const path of ['早备', '仅主档', '仅备份', '相同双份', '双坏抢救']) {
      reset(record);
      if (path === '早备') db.set(bak, JSON.stringify(early));
      if (path === '仅主档') db.delete(bak);
      if (path === '仅备份') db.delete(main);
      const damaged = path === '双坏抢救';
      if (damaged) {
        db.set(main, JSON.stringify({ ...record, evolutions: '坏', charRuns: { ...record.charRuns, broken: '坏' } }));
        db.set(bak, '{');
      }
      const raw = { main: db.get(main), bak: db.get(bak) };
      const label = [field, id, value, path].join(' ');
      assert.deepEqual(save.peekRecords(), expected, label);
      assert.deepEqual(save.readBaseRecords(), damaged ? null : expected, label);
      assert.deepEqual(writes, []);
      assert.deepEqual(read(), expected, label);
      assert.deepEqual((await save.exportSave()).records, { ...expected, version: 3 });
      assert.equal(db.has(main + '.corrupt'), damaged);
      if (damaged) assert.deepEqual(JSON.parse(db.get(main + '.corrupt')!), raw);
      const next = save.submitRun(1, 0, [], 0, false, 0, { characterId: 'survivor' }, expected);
      assert(next.saved, label);
      assert.deepEqual(next.newAchievements, []);
      assert.equal(next.achievementCredits, 0);
      assert.deepEqual(read(), { ...expected, runs: 5, bestTime: 1, credits: 770, totalCredits: 20,
        charRuns: { ...expected.charRuns, survivor: 5 } }, label);
      assert.deepEqual(pairRaw(), [JSON.stringify(next.records), JSON.stringify(next.records)]);
    }
  }
}
// v1.8.0：本机计数、最佳时间、基地、进化与档位按旧版规整。钳位和去重不算损坏。
reset({ ...intact, runs: '4.9', credits: '750.9', evacs: '0', bestTime: '123.75', bestKills: '50.5',
  totalKills: '2e2', totalBosses: ' 4.5 ', totalCredits: '640', daily: '2026-01-01',
  base: { damage: '99.7', slots: '0' }, levelProgress: { ashen: '4.8', l04: 4 },
  evolutions: ['missile_prime', 'missile_prime'] });
db.set(bak, JSON.stringify(early));
assert.deepEqual(read(), { ...intact, bestTime: 123.75, bestKills: 50.5, totalCredits: 640, daily: '2026-01-01',
  base: { ...blank.base, damage: tree.baseNodeMaxLevel('damage') }, levelProgress: { ashen: 3, l04: 3 }, evolutions: ['missile_prime'] });
assert.deepEqual(writes, []);
assert(run().saved);
assert.equal(read().bestKills, 50.5);
assert((await save.importSave(JSON.stringify(await save.exportSave()))).ok);
reset({ ...intact, daily: '旧日期' });
assert.equal(read().daily, '旧日期');
assert(run().saved);
assert.equal((await save.exportSave()).records.daily, undefined);
for (const field of [{ bestKills: 50.5 }, { daily: '旧日期' }]) {
  assert.deepEqual(await incoming({ ...intact, version: 3, ...field }), { ok: false, reason: 'bad_values' });
}
reset({ ...intact, version: 3, base: { ...intact.base, slots: '3.5' } });
db.set(bak, JSON.stringify(early));
assert.deepEqual([read().base.slots, read().credits], [1, 2100]);
assert(run().saved);
assert.equal(read().credits, 2120);
for (const bad of [{ evolutions: ['missile_prime', 'ghost'] }, { evolutions: [1] },
  { achievements: { ...intact.achievements, 'bad?': 5 } }, { charRuns: { ['z-'.repeat(17)]: 5 } }]) {
  reset(intact);
  db.set(main, JSON.stringify({ ...early, ...bad }));
  assert.equal(read().credits, early.credits);
  assert.deepEqual(writes, []);
}
// v1.8.0：小于一的正数向下取整后为零，保存时不能制造下次读取会误判的坏项。
reset({ ...intact, achievements: { ...intact.achievements, firstRun: '0.5' }, charRuns: { ...intact.charRuns, oldHero: 0.5 } });
db.set(bak, JSON.stringify(early));
assert.deepEqual([read().credits, read().achievements.firstRun, read().charRuns.oldHero], [750, 0, 0]);
assert((await save.importSave(JSON.stringify(await save.exportSave()))).ok);
const subunit = run();
assert(subunit.saved);
assert.deepEqual(subunit.records, read());
assert(run().saved);
assert.equal(read().credits, 790);
assert.equal(read().achievements.firstRun, 1);
assert(!db.has(main + '.corrupt'));
reset({ ...intact, achievements: { ...intact.achievements, firstRun: 0.5 }, charRuns: { survivor: '0.5' } });
const subunitBuy = save.purchaseBaseNode('damage', 1);
assert(subunitBuy);
assert.deepEqual(subunitBuy, read());
assert.deepEqual([subunitBuy.credits, subunitBuy.achievements.firstRun, subunitBuy.charRuns.survivor], [450, 1, undefined]);
assert(!db.has(main + '.corrupt'));
for (const marker of ['1', '2', 1.5, '1.5']) {
  assert.deepEqual(await incoming({ runs: 1, credits: 1, charRuns: { tier_l01_2: marker } }), { ok: false, reason: 'bad_values' });
}
// v1.8.0：初次结算、重试、购买和仓库确认通过同一个入口重读，写后允许等值的本机表示。
for (const action of ['结算', '重试', '购买', '导入']) {
  const seed = { ...intact, charRuns: { survivor: '4.5' } };
  reset(seed);
  db.set(bak, JSON.stringify(early));
  const preview = await incoming({ ...intact, version: 3, credits: 800 });
  assert(preview.ok && preview.before === 750);
  interrupt = (key) => {
    if (key === main || key === bak) db.set(key, db.get(key)!.replace('"survivor":4', '"survivor":"4.5"'));
  };
  if (action === '购买') assert.equal(save.purchaseBaseNode('damage', 1)?.credits, 450);
  else if (action === '导入') {
    assert.equal(save.applyImport(preview), 'confirmed');
    assert.deepEqual(JSON.parse(db.get(pre)!), intact);
  } else {
    if (action === '重试') { fail.add(main); fail.add(bak); }
    let result: ReturnType<typeof run> | undefined;
    assert.doesNotThrow(() => { result = run(); });
    assert(result);
    if (action === '重试') {
      assert.equal(result.status, 'failed');
      assert.deepEqual(writes, [main, bak]);
      fail.clear();
      save.retrySave(result);
    }
    assert(result.saved);
    assert.equal(result.records.credits, 770);
  }
  assert.equal(read().charRuns.survivor, 4);
  assert.equal(read().levelProgress.l04, 1);
  assert(!db.has(main + '.corrupt'));
}
// v1.8.0：N31。外来文件必须逐项拒绝非法值。用可导入的旧版文件做对照，独立于本机的容错规则。
const importable = { ...intact, version: 3, credits: 910 };
assert((await incoming(importable)).ok);
for (const [field, id, value] of [
  ['achievements', 'oldBadge', -1], ['achievements', 'firstRun', 'NaN'],
  ['levelProgress', 'l04', '坏'], ['levelProgress', 'ashen', 0], ['levelProgress', 'l04', -1],
  ['charRuns', 'survivor', {}], ['charRuns', 'oldHero', null], ['charRuns', 'survivor', -1],
  ['base', 'damage', '坏'], ['base', 'slots', false], ['base', 'damage', -1], ['charRuns', 'tier_l01_2', 10],
] as const) {
  const brokenMap = { ...intact, credits: 910, [field]: { ...intact[field], [id]: value } };
  assert.deepEqual(await incoming(brokenMap), { ok: false, reason: 'bad_values' }, field + '.' + id);
  assert.deepEqual(await incoming({ ...brokenMap, version: 3 }), { ok: false, reason: 'bad_values' }, field + '.' + id);
}
// v1.8.0：映射仍为对象时只丢非法项，主备位置、通知、基地核对和导出走同一判断。
for (const field of ['levelProgress', 'achievements', 'charRuns', 'base'] as const) {
  for (const value of [-1, 'NaN', 'Infinity', ' ', null, false, {}, [], [1, 2], 0, '0', '溢出']) {
    const raw = JSON.stringify({ ...intact, credits: 910, [field]: { ...intact[field], old: value } }).replace('"溢出"', '1e999');
    reset(intact);
    db.set(main, raw);
    const expected = { ...intact, credits: 910 };
    for (const load of [read, save.peekRecords, save.readBaseRecords]) assert.deepEqual(load(), expected, field + ' ' + JSON.stringify(value));
    assert.equal((await save.exportSave()).records.credits, 910);
    assert.deepEqual(writes, []);
    assert(run().saved);
    assert.equal(read().credits, 930);
    assert.equal(db.get(main), db.get(bak));
    reset(intact);
    db.set(bak, raw);
    assert.deepEqual(read(), intact);
  }
}
// v1.8.0：坏项遮住对象的转换方法时仍保留其他进度。作为普通映射键的同名项照常读取。
reset(early);
db.set(main, JSON.stringify({ ...intact, credits: { toString: 0 },
  charRuns: { survivor: [4], toString: 3, bad: [{ toString: 1 }] } }));
assert.doesNotThrow(() => read());
assert.deepEqual(read(), { ...intact, credits: 0, charRuns: { survivor: 4, toString: 3 } });
assert(run().saved);
// v1.8.0：N30。四个写入入口初读、重试重读和写后验收都应忽略无关的深层数据。
const withExtra = (text: string) => text.slice(0, -1) + ',"extra":' + '['.repeat(10_000) + '0' + ']'.repeat(10_000) + '}';
for (const action of ['结算', '重试', '购买', '导入']) {
  reset(early);
  db.set(main, withExtra(JSON.stringify(intact)));
  interrupt = (name) => {
    if (name === main || name === bak) db.set(name, withExtra(db.get(name)!));
  };
  if (action === '购买') {
    assert.equal(save.purchaseBaseNode('damage', 1)?.credits, 450);
  } else if (action === '导入') {
    const preview = await incoming(importable);
    assert(preview.ok && preview.before === 750);
    assert.equal(save.applyImport(preview), 'confirmed');
  } else {
    if (action === '重试') { fail.add(main); fail.add(bak); }
    const result = run();
    if (action === '重试') {
      assert.equal(result.status, 'failed');
      fail.clear();
      save.retrySave(result);
    }
    assert.equal(result.status, 'confirmed');
    assert.equal(result.records.credits, 770);
  }
  assert.equal(read().levelProgress.l04, 1);
  assert.equal(db.get(main), db.get(bak));
  assert(!db.has(main + '.corrupt'));
}
// v1.8.0：两个副本均存在结构错误时留存原文，合法字段仍按旧规则还原。
const partial = { ...intact, evolutions: false, levelProgress: { ...oldFive, l04: '1', bad: {} },
  achievements: { ...intact.achievements, firstRun: '123', bad: [] },
  charRuns: { survivor: '4', bad: [1, 2] }, base: { damage: '1', slots: -1 } };
for (const source of [main, bak]) {
  reset(partial);
  db.set(source === main ? bak : main, source === main ? JSON.stringify({ ...partial, credits: 10 }) : '{');
  const raw = { main: db.get(main), bak: db.get(bak) };
  const rescued = { ...intact, levelProgress: { ...oldFive, l04: 1 } };
  assert.deepEqual(save.peekRecords(), rescued);
  assert.deepEqual(writes, []);
  assert.deepEqual(read(), rescued);
  assert(db.has(main + '.corrupt'));
  assert.deepEqual(JSON.parse(db.get(main + '.corrupt')!), raw);
  fail.add(main + '.corrupt');
  const held = run();
  assert.equal(held.status, 'unreadable');
  assert.deepEqual(pairRaw(), [raw.main, raw.bak]);
  fail.clear();
  save.retrySave(held);
  assert(held.saved);
  assert.deepEqual(read(), { ...rescued, runs: 5, credits: 770, bestTime: 1, totalCredits: 20 });
  assert.deepEqual(JSON.parse(db.get(main + '.corrupt')!), raw);
}
// v1.8.0：难度奖的旧档补发、通关、重试和购买后的重读不能把损坏标记当成从未发过。
for (const version of [3, 4]) for (const tier of [1, 2]) {
  const id = 'tier_l01_' + tier;
  const paid = { ...intact, version, levelProgress: { l01: tier + 1 }, charRuns: { ...intact.charRuns, [id]: 2 } };
  const replay = () => save.submitRun(1, 0, [], 0, false, 1, { levelClear: { levelId: 'l01', tier } });
  for (const value of ['2', null, {}, [], 0, 0.5, 10, 1.5, '1.5', '10', -1]) for (const healthy of [true, false]) {
    reset(paid);
    const raw = JSON.stringify({ ...paid, credits: 800, charRuns: { ...paid.charRuns, [id]: value } });
    db.set(main, raw);
    if (!healthy) db.set(bak, raw);
    // v1.8.0：首奖凭据无法辨认时原地结清。小数不能被取整为暂缓领取。
    assert.equal(read().credits, 800);
    assert(!db.has(main + '.corrupt'));
    const n = Number(value);
    assert.equal(read().charRuns[id], n > 0 ? Math.floor(n) : 2);
    assert(save.purchaseBaseNode('damage'));
    fail.add(main); fail.add(bak);
    const before: number = writes.length;
    let held: ReturnType<typeof replay> | undefined;
    assert.doesNotThrow(() => { held = replay(); });
    assert(held);
    assert.deepEqual(writes.slice(before), [main, bak]);
    assert.equal(held.status, 'failed');
    fail.clear();
    save.retrySave(held);
    assert(held.saved);
    assert.equal(held.tierBonus, 0);
    assert.equal(replay().tierBonus, 0);
  }
  reset({ ...paid, charRuns: { [id]: '1' } });
  assert.equal(read().credits, 750);
  assert.equal(replay().tierBonus, tier === 1 ? 150 : 300);
  assert.equal(replay().tierBonus, 0);
}
// v1.8.0：N29。满钱包的确切缓领记录可以补一次。凭据丢弃后按结清处理，不从备份拼回。
for (const tier of [1, 2]) {
  const id = 'tier_l01_' + tier;
  const replay = () => save.submitRun(120, 50, [], 90, false, 1, { levelClear: { levelId: 'l01', tier } });
  reset({ ...intact, credits: 999_999_999_999 });
  const held = replay();
  assert(held.saved && held.tierDeferred && held.records.charRuns[id] === 1);
  assert(save.purchaseBaseNode('damage', 1) && save.purchaseBaseNode('damage', 2));
  const pending = read();
  for (const v of [1, '1', null, 0, {}, -1, '坏', 1.5, 10]) {
    reset(pending);
    db.set(main, JSON.stringify({ ...pending, charRuns: { ...pending.charRuns, [id]: v } }));
    const result = replay();
    assert(result.saved);
    assert.equal(result.tierBonus, v === 1 || v === '1' ? 150 * tier : 0);
    assert.equal(replay().tierBonus, 0);
  }
  // v1.8.0：四个写入口都要验收真实凭据，保守生成的结清值不能证明保存成功。
  for (const action of ['结算', '重试', '购买', '导入']) {
    const paid = { ...intact, charRuns: { ...intact.charRuns, [id]: 2 } };
    reset(action === '购买' ? paid : intact);
    const preview = await incoming({ ...paid, version: 3 });
    assert(preview.ok);
    interrupt = (name) => {
      if (name === main || name === bak) {
        const data = JSON.parse(db.get(name)!);
        data.charRuns[id] = null;
        db.set(name, JSON.stringify(data));
      }
    };
    if (action === '购买') assert.equal(save.purchaseBaseNode('damage'), undefined);
    else if (action === '导入') assert.equal(save.applyImport(preview), 'failed');
    else {
      if (action === '重试') { fail.add(main); fail.add(bak); }
      const result = replay();
      if (action === '重试') { fail.clear(); save.retrySave(result); }
      assert.equal(result.status, 'uncertain');
      assert(!result.saved);
      const before: number = writes.length;
      save.retrySave(result);
      assert.equal(writes.length, before);
    }
    assert(db.has(main + '.corrupt'));
    assert.deepEqual(JSON.parse(db.get(main + '.corrupt')!), { main: db.get(main), bak: db.get(bak) });
    interrupt = undefined;
    assert.equal(replay().tierBonus, 0);
  }
}
// v1.8.0：A7。格式一的文件不能悄悄丢弃零项或未识别的进化。
for (const bad of [{ charRuns: { survivor: 0 } }, { levelProgress: { l04: 0 } },
  { evolutions: ['ghost'] }, { evolutions: ['missile_prime', 'ghost'] }]) {
  assert.deepEqual(await incoming({ ...intact, version: 3, ...bad }), { ok: false, reason: 'bad_values' });
}
// v1.8.0：A5。旧版验摘要前将记录规整成第三版，两代文件都必须能回读且保留难度奖励。
reset({ ...mixed, version: 4, charRuns: { survivor: 3, tier_l01_1: 2 }, levelProgress: { ashen: 1, l01: 2 } });
const transferFile = await save.exportSave();
const canonicalTransfer = (version: number) => createHash('sha256').update([version, 905, 167, 3, 2040, 2, '',
  JSON.stringify(mixed.base, Object.keys(mixed.base).sort()), '', 334, 4, 1341, mapText(mixed.achievements),
  'survivor=3,tier_l01_1=2', 'ashen=1,l01=2'].join('|')).digest('hex');
assert.equal(transferFile.digest, canonicalTransfer(3));
for (const version of [3, 4]) {
  const priorFile = { ...transferFile, records: { ...read(), version }, digest: canonicalTransfer(version) };
  const again = await save.importSave(JSON.stringify(priorFile));
  assert(again.ok && again.same);
  const shortDigest = createHash('sha256').update([version, 905, 167, 3, 2040, 2, '',
    JSON.stringify(mixed.base, Object.keys(mixed.base).sort())].join('|')).digest('hex');
  assert.deepEqual(await save.importSave(JSON.stringify({ ...priorFile, digest: shortDigest })), { ok: false, reason: 'bad_digest' });
  priorFile.records.credits++;
  assert.deepEqual(await save.importSave(JSON.stringify(priorFile)), { ok: false, reason: 'bad_digest' });
}
// v1.8.0：旧关和旧成就也属于开局时已有的永久进度。
reset(mixed);
const startedWithHistory = read();
for (const change of [{ levelProgress: { l01: 1 } }, { achievements: { ...mixed.achievements, oldBadge: 0 } }]) {
  reset({ ...mixed, ...change });
  const held = save.submitRun(1, 0, [], 0, false, 0, {}, startedWithHistory);
  assert.equal(held.status, 'regressed');
  assert.deepEqual(writes, []);
}
reset({ ...a, runs: 2.5, credits: 500.5, levelProgress: { l26: 7 }, base: { retired: 1, damage: 1 } });
assert.deepEqual([read().runs, read().credits, read().levelProgress.l26, read().base.damage], [2, 500, 3, 1]);

// v1.8.0：N23。主备任一初读中断都不结算。原档恢复或另一页推进后，重试按最新进度记一局。
const fullStart = { ...a, credits: 850, runs: 4, totalKills: 200, totalBosses: 4,
  achievements: { firstRun: 1, firstBoss: 1, kills100: 1 }, charRuns: { survivor: 4 },
  levelProgress: { l01: 1, l02: 1, l03: 1, l04: 1 } };
reset(fullStart);
fail.add(main); fail.add(bak);
assert.doesNotThrow(() => assert(!run().saved));
assert.deepEqual(writes, [main, bak]);
for (const failure of ['主备', main, bak, '回退', '双拒']) {
  reset(fullStart);
  const original = read();
  db.set(bak, JSON.stringify({ ...a, credits: 530, runs: 2, levelProgress: { l01: 1, l02: 1 } }));
  if (failure === '回退') db.set(main, '{');
  else throwRead = (name) => failure === '主备' || name === failure;
  fail.add(main); fail.add(bak);
  const held = save.submitRun(1, 0, [], 0, false, 0, { characterId: 'survivor' }, original);
  assert(!held.saved);
  if (failure !== '双拒') assert.deepEqual(writes, []);
  if (failure === '回退') assert.equal(held.status, 'regressed');
  else if (failure !== '双拒') assert.deepEqual(held.records, original);
  const kept = structuredClone(held.records);
  throwRead = () => true;
  save.retrySave(held);
  assert.deepEqual(held.records, kept);
  assert(!held.saved);
  reset(fullStart);
  save.retrySave(held);
  assert(held.saved);
  assert.deepEqual([read().runs, read().credits, read().charRuns.survivor], [5, 870, 5]);
  assert.deepEqual(read().levelProgress, original.levelProgress);
  assert.equal(db.get(main), db.get(bak));
  save.retrySave(held);
  assert.deepEqual(writes, [main, bak]);
}
reset(a);
fail.add(main); fail.add(bak);
const ids: 'missile_prime'[] = ['missile_prime'];
const stats = { characterId: 'survivor', levelClear: { levelId: 'l02', tier: 1 }, damageTaken: 0,
  clearedThisRun: true, weaponCount: 4, maxedWeapons: 1, evolvedThisRun: true };
const heldRun = save.submitRun(130, 77, ids, 155, true, 1, stats, read());
ids.length = 0;
stats.levelClear.tier = 2;
stats.damageTaken = 1;
stats.characterId = 'knight';
save.retrySave(heldRun);
assert(!heldRun.saved);
fail.clear();
const concurrent = save.submitRun(50, 30, [], 100, true, 1, { characterId: 'survivor', levelClear: { levelId: 'l02', tier: 1 } });
assert(concurrent.saved && concurrent.tierBonus === 150);
const spent = save.purchaseBaseNode('damage');
assert(spent);
save.retrySave(heldRun);
assert(heldRun.saved && !heldRun.firstClear);
assert.equal(heldRun.tierBonus, 0);
assert.equal(heldRun.balanceBefore, spent.credits);
assert.deepEqual([read().runs, read().totalKills, read().totalBosses, read().evacs, read().bestTime, read().bestKills], [3, 107, 2, 2, 130, 77]);
assert.deepEqual(read().evolutions, ['missile_prime']);
assert.deepEqual(read().charRuns, { survivor: 2, tier_l02_1: 2 });
assert.deepEqual(read().levelProgress, { l01: 1, l02: 2 });
assert.equal(read().base.damage, 1);
assert.deepEqual(heldRun.newAchievements.sort(), ['firstEvolution', 'kills100', 'maxWeapon', 'noDamage', 'sixWeapons']);
assert.equal(read().credits, spent.credits + 225 + heldRun.achievementCredits);
assert.equal(read().achievements.firstBoss, spent.achievements.firstBoss);

// v1.8.0：N25。封顶、同档重打，主写被拒，备份含本局但实际读取仍是旧主档。
for (const retry of [false, true]) {
  reset({ ...a, runs: 999999999999, credits: 999999999999, totalKills: 50, charRuns: { survivor: 1 } });
  const original = read(), before = db.get(main);
  fail.add(main);
  if (retry) fail.add(bak);
  const result = save.submitRun(175, 133, [], 90, true, 1, { characterId: 'survivor', levelClear: { levelId: 'l01', tier: 0 } }, original);
  if (retry) { fail.delete(bak); save.retrySave(result); }
  assert(!result.saved);
  assert.equal(db.get(main), before);
  assert.equal(db.get(bak), JSON.stringify(result.records));
  assert.deepEqual(read(), original);
  assert.deepEqual([result.records.evacs, result.records.totalKills, result.records.charRuns.survivor], [1, 183, 2]);
  assert(result.newAchievements.length && result.newAchievements.every((id) => !read().achievements[id] && result.records.achievements[id]));
  fail.clear();
  save.retrySave(result);
  assert.deepEqual(read(), original);
}

for (const [primary, spare] of [[a, b], [b, a], [{ ...a, credits: 400 }, a], [a, { ...b, levelProgress: {} }]] as const) {
  reset(primary);
  db.set(bak, JSON.stringify(spare));
  assert.deepEqual(read(), primary);
  const file = await save.importSave(JSON.stringify(await save.exportSave()));
  assert(file.ok && file.same);
  assert.deepEqual(writes, []);
  assert.equal(run().balanceBefore, primary.credits);
}
for (const fragment of ['', '{', '[]', '{}', 'null', '{"version":3}', '{"runs":NaN}', '{"unknown":1}',
  JSON.stringify({ ...a, base: 7 }), JSON.stringify({ ...a, evolutions: {} }), JSON.stringify({ ...a, levelProgress: [] })]) {
  reset(b);
  db.set(main, fragment);
  assert.deepEqual(read(), b, fragment);
  assert.equal(run().balanceBefore, b.credits);
}
reset(a);
throwRead = (k) => k === main;
assert.deepEqual(read(), a);
assert(!run().saved);
assert.deepEqual(writes, []);
reset();
db.set(main, '坏主档');
db.set(bak, '{');
assert.deepEqual(read(), blank);
assert.deepEqual(JSON.parse(db.get(main + '.corrupt')!), { main: '坏主档', bak: '{' });
assert(run().saved);
assert.equal(read().runs, 1);
reset();
db.clear();
for (let i = 0; i < 10; i++) assert.deepEqual(read(), blank);
assert.deepEqual(writes, []);

// v1.8.0：两份原文都坏且留存也失败时，不覆盖原文，恢复空间后可以保存。
reset();
db.set(main, '坏主档');
db.set(bak, '');
fail.add(main + '.corrupt');
const broken = run();
assert(!broken.saved);
assert.deepEqual(pairRaw(), ['坏主档', '']);
fail.clear();
save.retrySave(broken);
assert(broken.saved);
assert(db.has(main + '.corrupt'));
assert.deepEqual(JSON.parse(db.get(main + '.corrupt')!), { main: '坏主档', bak: '' });

// v1.8.0：S1c-2、3、5、6。对每个入口检查尝试次数、两份原文与下一次读取。
for (const action of ['结算', '重试', '购买', '导入']) {
  for (const badMain of [false, true]) for (const badBak of [false, true]) {
    reset(a);
    db.set(bak, JSON.stringify(b));
    const before = pairRaw();
    let pending;
    if (action === '重试') {
      fail.add(main); fail.add(bak);
      pending = run();
      assert(!pending.saved);
      fail.clear();
      writes.length = 0;
    }
    if (badMain) fail.add(main);
    if (badBak) fail.add(bak);
    const confirmed = !badMain;
    if (action === '购买') {
      const purchased = save.purchaseBaseNode('damage');
      assert.equal(!!purchased, confirmed);
      if (!confirmed) assert.equal(purchased, undefined);
      if (purchased) assert.equal(purchased.base.damage, 1);
    } else if (action === '导入') {
      const preview = await incoming({ credits: 999, runs: 10 });
      assert(preview.ok);
      assert.equal(save.applyImport(preview), confirmed ? 'confirmed' : 'failed');
      assert.deepEqual(JSON.parse(db.get(pre)!), a);
    } else {
      if (pending) save.retrySave(pending);
      else pending = run();
      assert.equal(pending.saved, confirmed);
      assert.equal(pending.records.runs, 2);
    }
    assert.deepEqual(writes, action === '导入' ? [pre, main, bak] : [main, bak]);
    const [m, copy] = pairRaw();
    assert.equal(m === before[0], badMain);
    assert.equal(copy === before[1], badBak);
    if (!badMain && !badBak) assert.equal(m, copy);
    const actual = JSON.parse((badMain ? copy : m)!);
    if (!badMain || !badBak) {
      if (pending) assert.deepEqual(actual, pending.records);
      else if (action === '购买') assert.deepEqual([actual.base.damage, actual.credits], [1, 400]);
      else assert.equal(actual.credits, 999);
    }
    assert.deepEqual(read(), badMain ? a : actual);
  }
  // N19 原条件。唯一有效备份写成后，主写和任何第二次备写都会被拒绝。
  for (const raw of [undefined, '坏主档']) {
    reset(a);
    if (raw === undefined) db.delete(main);
    else db.set(main, raw);
    fail.add(main);
    interrupt = (key) => { if (key === bak) fail.add(bak); };
    if (action === '购买') assert.equal(save.purchaseBaseNode('damage')?.base.damage, 1);
    else if (action === '导入') {
      const preview = await incoming({ credits: 999, runs: 10 });
      assert(preview.ok);
      assert.equal(save.applyImport(preview), 'confirmed');
    } else {
      if (action === '重试') fail.add(bak);
      const result = run();
      if (action === '重试') { fail.delete(bak); writes.length = 0; save.retrySave(result); }
      assert(result.saved);
    }
    assert.equal(db.get(main), raw);
    assert.deepEqual(writes.filter((key) => key !== pre), [main, bak]);
    assert.equal(read().credits, action === '购买' ? 400 : action === '导入' ? 999 : 520);
  }
}

// v1.8.0：旧版已通第五关，通线补奖 100 和首次改装奖 50 恰好抵消价格，只有备份升了级。
reset({ ...a, version: 3, runs: 5, credits: 1230, levelProgress: { l01: 1, l02: 1, l03: 1, l04: 1, l05: 1 } });
fail.add(main);
assert.equal(save.purchaseBaseNode('damage'), undefined);
assert.equal(read().base.damage, 0);
const spareUpgrade = JSON.parse(db.get(bak)!);
assert.deepEqual([read().credits, spareUpgrade.credits, spareUpgrade.base.damage], [1230, 1230, 1]);
fail.clear();
assert.equal(save.purchaseBaseNode('damage')?.base.damage, 1);
assert.equal(read().credits, 1230);

// v1.8.0：交易读取自己核对报价，主备失败、抢救档或整档不同均不得写入，包括坏档副本。
for (const change of ['同级余额', '其他进度', '只剩备份', '主读中断', '备读中断', '主备双坏', '仅可抢救', '未来备份', '删除']) {
  reset(a);
  const quote = read();
  if (change === '同级余额') db.set(main, JSON.stringify({ ...a, credits: 900 }));
  if (change === '其他进度') db.set(main, JSON.stringify({ ...a, levelProgress: { l01: 2 } }));
  if (change === '只剩备份') { db.delete(main); db.set(bak, JSON.stringify({ ...a, runs: 9 })); }
  if (change === '主读中断' || change === '备读中断') throwRead = k => k === (change === '主读中断' ? main : bak);
  if (change === '主备双坏' || change === '仅可抢救') {
    for (const k of [main, bak]) db.set(k, change === '主备双坏' ? '{' : JSON.stringify({ ...a, base: '坏' }));
  }
  if (change === '未来备份') db.set(bak, JSON.stringify({ ...a, version: 5 }));
  if (change === '删除') db.clear();
  const previous = new Map(db);
  assert.equal(save.purchaseBaseNode('damage', 0, quote), undefined, change);
  assert.deepEqual(writes, [], change);
  assert.deepEqual(db, previous, change);
}
// 主备切换但整份记录相同时仍可成交，旧调用与带报价调用的普通拒绝都返回空值。
reset(a);
db.delete(main);
assert.equal(save.purchaseBaseNode('damage', 0, read())?.base.damage, 1);
assert.deepEqual(writes, [main, bak]);
reset({ ...a, credits: 1 });
assert.equal(save.purchaseBaseNode('damage', 0, read()), null);
assert.deepEqual(writes, []);

// v1.8.0：N24。只有明确的普通拒绝能返回 null，所有未确认结果都须让基地先核对。
for (const failure of ['初读中断', '主拒', '双拒', '读回中断', '读回原档', '读回变动', '读回双坏', '读回未来版', '报价已变']) {
  reset(a);
  if (failure === '初读中断') throwRead = (k) => k === main;
  if (failure === '主拒' || failure === '双拒') fail.add(main);
  if (failure === '双拒') fail.add(bak);
  interrupt = (key) => {
    if (key !== bak) return;
    if (failure === '读回中断') throwRead = (k) => k === bak;
    if (failure === '读回原档') db.set(main, JSON.stringify(a));
    if (failure === '读回变动') db.set(main, JSON.stringify(b));
    if (failure === '读回未来版') db.set(bak, JSON.stringify({ ...b, version: 5 }));
    if (failure === '读回双坏') {
      for (const name of [main, bak]) db.set(name, JSON.stringify({ ...JSON.parse(db.get(name)!), base: '坏' }));
    }
  };
  assert.equal(save.purchaseBaseNode('damage', failure === '报价已变' ? 1 : 0), undefined, failure);
  if (failure === '初读中断' || failure === '报价已变') assert.deepEqual(writes, []);
}
reset({ ...a, credits: 1 });
assert.equal(save.purchaseBaseNode('damage'), null);
reset(a);
assert.equal(save.purchaseBaseNode('F2'), null);
assert.deepEqual(writes, []);

// v1.8.0：回读中断、内容被替换，或双拒写但内容碰巧一致，都不能确认。
for (const change of [{ evacs: 1 }, { totalKills: 1 }, { totalBosses: 1 }, { totalCredits: 1 },
  { bestTime: 9 }, { bestKills: 10 }, { daily: '2026-01-01' }, { evolutions: ['missile_prime'] },
  { achievements: { firstRun: 1 } }, { charRuns: { survivor: 1 } }, { charRuns: { tier_l01_1: 2 } },
  { base: { damage: 1 } }, { levelProgress: { ashen: 1 } }, { runs: 5 }, { credits: 570 }, { levelProgress: { l02: 1 } }, { levelProgress: { l01: 2 } }, '抛错'] as const) {
  reset();
  interrupt = (key) => {
    if (key !== bak) return;
    if (change === '抛错') throwRead = (k) => k === main;
    else db.set(main, JSON.stringify({ ...JSON.parse(db.get(main)!), ...change }));
  };
  const lost = run();
  assert(!lost.saved);
  const expected = structuredClone(lost.records);
  interrupt = throwRead = undefined;
  assert.deepEqual(JSON.parse(db.get(bak)!), expected);
  const actual = read();
  save.retrySave(lost);
  assert.equal(lost.status, 'uncertain');
  assert.deepEqual(writes, [main, bak]);
  assert.deepEqual(read(), actual);
  assert.deepEqual(lost.records, expected);
  const n: number = writes.length;
  save.retrySave(lost);
  assert.equal(writes.length, n);
}
reset();
fail.add(main); fail.add(bak);
const pending = run();
assert(!pending.saved);
assert.equal(read().credits, 100);
const file = await save.exportSave(pending.records);
const frozen = structuredClone(pending.records);
assert.equal(file.records.credits, 170);
assert.deepEqual(Object.keys(file).sort(), ['app', 'digest', 'exportedAt', 'records', 'version']);
assert((await save.importSave(JSON.stringify(file))).ok);
// v1.8.0：另一页写入与待保存结果相同的进度，双拒写仍须报失败。
db.set(main, JSON.stringify(frozen));
save.retrySave(pending);
assert(!pending.saved);
assert.equal(pending.records.runs, frozen.runs + 1);
fail.clear();
save.retrySave(pending);
assert(pending.saved);
assert.equal(read().runs, 2);
assert.equal(read().credits, 190);
reset(frozen);
const roundtrip = await save.importSave(JSON.stringify(file));
assert(roundtrip.ok && roundtrip.same);
assert.deepEqual(await save.importSave(JSON.stringify({ ...file, records: { ...file.records, credits: 900 } })), { ok: false, reason: 'bad_digest' });

// v1.8.0：读回逐关验收，两关数量相等也可能已经换关或降档。
for (const progress of [{ l01: 1 }, { l02: 2 }]) {
  reset(a);
  interrupt = (k) => {
    if (k === bak) db.set(main, JSON.stringify({ ...JSON.parse(db.get(main)!), levelProgress: progress }));
  };
  const hard = save.submitRun(100, 50, [], 90, false, 1, { levelClear: { levelId: 'l01', tier: 1 } });
  assert(!hard.saved);
  assert.equal(hard.tierBonus, 150);
  assert.equal(hard.records.charRuns.tier_l01_1, 2);
}

// v1.8.0：S1c-4。每次只降低一个永久字段，首次结算和待保存结果重试都要拦住。
const opening = { ...b, totalKills: 10, totalBosses: 2, evacs: 1, achievements: { firstRun: 123, firstBase: 124 } };
const finish = (start: typeof blank) => save.submitRun(100, 1, [], 90, false, 1, { levelClear: { levelId: 'l03', tier: 0 } }, start);
for (const change of [{ runs: 3 }, { totalKills: 9 }, { totalBosses: 1 }, { evacs: 0 },
  { base: { ...blank.base, chest: 1 } }, { levelProgress: { l01: 1, l02: 2 } }, { levelProgress: { l01: 2 } },
  { achievements: { firstRun: 123 } }, { achievements: { firstBase: 124, firstBoss: 125 } }]) {
  for (const retry of [false, true]) {
    reset(opening);
    const start = read();
    fail.add(main); fail.add(bak);
    const waiting = retry ? finish(start) : null;
    reset({ ...opening, ...change });
    const original = pairRaw();
    const held = waiting ?? finish(start);
    if (waiting) save.retrySave(held);
    assert.equal(held.status, 'regressed', JSON.stringify(change));
    assert(!held.saved);
    save.retrySave(held);
    assert(!held.saved);
    assert.deepEqual(writes, []);
    assert.deepEqual(pairRaw(), original);
    const exported = await save.importSave(JSON.stringify(await save.exportSave(held.records)));
    assert(exported.ok && exported.records.levelProgress.l03 === 1);
  }
}
// v1.8.0：N9、N15、N21。真实四关与三关起点，不修补副本。旧页仅换主档也不能被备份反盖。
const four = { ...a, runs: 4, credits: 1280, levelProgress: { l01: 1, l02: 1, l03: 1, l04: 1 } };
const three = { ...a, runs: 3, credits: 1050, levelProgress: { l01: 1, l02: 1, l03: 1 } };
for (const path of ['主档损坏', '另页买两次', '另页先结算', '仅换主档', '清空重建', '清空']) {
  reset(four);
  db.set(bak, JSON.stringify(three));
  const start = read();
  assert.deepEqual(start, four);
  if (path === '仅换主档') { db.set(bak, JSON.stringify(four)); db.set(main, JSON.stringify(a)); }
  else if (path.startsWith('清空')) { db.clear(); if (path === '清空重建') run(); }
  else db.set(main, '{');
  if (path === '另页买两次') for (let i = 0; i < 2; i++) assert(save.purchaseBaseNode('damage'));
  if (path === '另页先结算') assert.equal(run().records.runs, 4);
  const before = pairRaw();
  const held = save.submitRun(100, 50, [], 90, false, 2, { levelClear: { levelId: 'l05', tier: 0 } }, start);
  assert.equal(held.status, 'regressed', path);
  save.retrySave(held);
  assert(!held.saved);
  assert.deepEqual(pairRaw(), before);
  assert(!read().levelProgress.l05);
}
reset(opening);
const start = read();
const other = run();
assert(other.saved);
const advanced = finish(start);
assert(advanced.saved);
assert.equal(advanced.records.runs, 6);
assert.equal(advanced.balanceBefore, other.records.credits);
reset(opening);
const purchased = save.purchaseBaseNode('damage');
assert(purchased);
const afterPurchase = finish(start);
assert(afterPurchase.saved);
assert.equal(afterPurchase.balanceBefore, purchased.credits);
reset({ ...opening, credits: 1, achievements: { firstBase: 1, firstRun: 2 } });
const changedTime = finish(start);
assert(changedTime.saved);
assert.equal(changedTime.balanceBefore, 1);
reset(a);
fail.add(main); fail.add(bak);
const delayed = finish(read());
reset({ ...a, credits: 321, runs: 6 });
save.retrySave(delayed);
assert(delayed.saved);
assert.equal(delayed.balanceBefore, 321);
assert.equal(read().runs, 7);
assert.equal(read().credits, 321 + delayed.creditsGained + delayed.achievementCredits);

// v1.8.0：S1c-6。关数相同也要核对是哪一关、哪一档，取消不写，确认前再留导入前备份。
for (const change of [{ runs: 3 }, { credits: 42 }, { levelProgress: { l02: 1 } }, { levelProgress: { l01: 2 } }]) {
  reset(a);
  ui.open();
  ui.pending = await incoming({ credits: 999, runs: 10 });
  reset({ ...a, ...change });
  ui.confirmImport();
  assert.match(ui.message.text, /重新确认/);
  assert.deepEqual(ui.pending.current, read());
  assert.deepEqual(ui.pending.diff.credits, [read().credits, 999]);
  assert.deepEqual(ui.pending.diff.runs, [read().runs, 10]);
  assert.deepEqual(writes, []);
  ui.update(0.3, { pressedAny: () => false, consumeClick: () => ui.cancelRect }, 390, 844);
  assert.equal(ui.pending, null);
  assert.deepEqual(writes, []);
}
for (const failure of ['拒写', '读错', '抛错', '主档', '读回', '内容不符']) {
  reset(a);
  ui.open();
  // v1.8.0：故障注入要基于有效的预览内容，解析失败时立即报告。
  const draft = await incoming({ credits: 999, runs: 10 });
  if (!draft.ok) throw new Error(draft.reason);
  ui.pending = draft;
  if (failure === '拒写') fail.add(pre);
  if (failure === '主档') fail.add(main);
  interrupt = (k) => {
    if (k === pre && failure === '读错') db.set(pre, '错误');
    if (k === pre && failure === '抛错') throwRead = (name) => name === pre;
    if (k === bak && failure === '读回') throwRead = (name) => name === main;
    if (k === bak && failure === '内容不符') db.set(main, JSON.stringify({ ...draft.records, totalKills: 5 }));
  };
  ui.confirmImport();
  assert.doesNotMatch(ui.message.text, /已导入/);
  if (['拒写', '读错', '抛错'].includes(failure)) {
    assert.equal(ui.pending, draft);
    assert.match(ui.message.text, /没能保留本机进度/);
    assert.deepEqual(writes, [pre]);
    assert.deepEqual(read(), a);
    fail.clear(); interrupt = throwRead = undefined;
    ui.confirmImport();
    assert.equal(ui.pending, null);
    assert.match(ui.message.text, /已导入/);
    assert.equal(read().credits, 999);
    run();
    assert.deepEqual(JSON.parse(db.get(pre)!), a);
  }
}
// v1.8.0：不能把两份都坏时的默认空记录当成已经读回了合法的空档。
reset(a);
const emptyFile = await save.importSave(JSON.stringify(await save.exportSave(blank)));
assert(emptyFile.ok);
interrupt = (k) => { if (k === bak) { db.set(main, '{'); db.set(bak, '{'); } };
assert.equal(save.applyImport(emptyFile), 'failed');

reset({ credits: 170, runs: 1 });
const future = await incoming({ credits: 500 }, 999);
assert(future.ok && future.future);
assert.equal(save.applyImport(future), 'failed');
assert.equal(read().credits, 170);
const futureRecord = await incoming({ version: 99, credits: 10 });
assert(futureRecord.ok && futureRecord.future);
assert.deepEqual(await save.readImportFile({ size: 5242881, text: () => assert.fail('不应读文件') } as unknown as File), { ok: false, reason: 'too_large' });
for (const bad of [[], {}, null, { base: {} }, { version: 3, credits: 8 }]) assert(!(await incoming(bad)).ok);
for (const bad of [{ runs: '1' }, { runs: 2.5 }, { credits: -1 }, { credits: 1e12 },
  { credits: 8, totalKills: 1e30 }, { credits: 2, evolutions: [1] }, { credits: 1, daily: {} },
  { charRuns: [] }, { achievements: '无' }, { levelProgress: { l01: 4 } }, { base: { slots: 4 } }, { base: { F2: 1 } }, { base: { E8: 900 } }]) {
  assert(!(await incoming({ runs: 0, credits: 1, ...bad })).ok, JSON.stringify(bad));
}
reset({ version: 1, bestTime: 0.2, bestKills: 1, runs: 2 });
db.set(main, JSON.stringify({ bestTime: 0.2, bestKills: 1, runs: 2 }));
db.delete(bak);
assert.equal(read().runs, 2);
reset({ version: 2, bestTime: 3, bestKills: 1, runs: 4, evolutions: ['missile_prime', 'missile_prime', 'ghost'] });
assert.deepEqual(read().evolutions, ['missile_prime']);

// v1.8.0：S1c-7。兼容旧文件和旧存档，背包只买一级，通线按实际通关，难度奖励按档结清。
const base = { ...tree.emptyBaseLevels(), slots: 3 };
const old = { version: 3, bestTime: 133.75, bestKills: 40, credits: 200, runs: 3, evacs: 1, base, evolutions: ['missile_prime'] };
const digest = createHash('sha256').update([3, 133.75, 40, 3, 200, 1, 'missile_prime', JSON.stringify(base, Object.keys(base).sort())].join('|')).digest('hex');
const legacy = await save.importSave(JSON.stringify({ app: 'ember-swarm', version: 10, records: old, digest }));
assert(legacy.ok && legacy.after === 1550 && legacy.records.evacs === 1);
for (const withStats of [false, true]) {
  const records = withStats
    ? { ...old, totalKills: 17, totalBosses: 2, totalCredits: 230, achievements: { firstRun: 100 }, charRuns: { survivor: 3 } }
    : { ...old, base: { damage: 1, slots: 3, chest: 0 } };
  const fields = [3, 133.75, 40, 3, 200, 1, 'missile_prime', JSON.stringify(records.base, Object.keys(records.base).sort())];
  if (withStats) fields.push('', 17, 2, 230, 'firstRun=100', 'survivor=3');
  const digest = createHash('sha256').update(fields.join('|')).digest('hex');
  const imported = await save.importSave(JSON.stringify({ app: 'ember-swarm', version: 10, records, digest }));
  assert(imported.ok && imported.after === 1550);
  assert.equal(imported.records.totalKills, withStats ? 17 : 0);
}
reset({ ...old, achievements: { baseFull: 123 }, levelProgress: { l01: 4, l02: 2 } });
assert.equal(read().credits, 200 + 1350 + 300 + 150);
assert.equal(read().levelProgress.l01, 3);
assert.equal(read().base.slots, 1);
assert.equal(tree.passiveSlotsAt(3), 7);
assert.equal(tree.baseNodePrice('slots', 1), null);
assert.equal(tree.baseNodeMaxLevel('slots'), 1);
assert.deepEqual(tree.baseTreeCheck(), []);
const refunded = run();
assert.equal(read().credits, refunded.records.credits);
assert.equal(read().achievements.baseFull, 123);
reset({ ...old, base: { slots: 2 } });
assert.equal(read().credits, 650);
reset({ credits: 800 });
const bought = save.purchaseBaseNode('slots');
assert(bought && bought.credits === 650 && bought.totalCredits === 50);
assert.equal(save.purchaseBaseNode('slots'), null);
const full = tree.emptyBaseLevels();
for (const id of tree.BASE_NODE_IDS) full[id] = tree.baseNodeMaxLevel(id);
full.slots = 1;
reset({ ...old, base: full });
assert(run().newAchievements.includes('baseFull'));

reset();
const slow = save.submitRun(1200, 0);
assert(!slow.newAchievements.some((id) => id.startsWith('survive')));
const clear = (tier: number, n = 2) => save.submitRun(120, 1, [], 120, false, n, { levelClear: { levelId: 'l05', tier } });
assert.equal(clear(1, 1).tierBonus, 0);
assert.equal(read().levelProgress.l05, undefined);
const first = clear(0);
assert(first.firstClear && first.newAchievements.includes('survive10'));
for (const [tier, expected] of [[1, 150], [1, 0], [2, 300], [2, 0], [3, 0], [1.2, 0]]) {
  assert.equal(clear(tier!).tierBonus, expected);
}
assert.equal(read().levelProgress.l05, 3);
assert.equal(read().charRuns.tier_l05_2, 2);
assert.equal(read().totalCredits, read().credits - 100);
reset();
const bonus = save.submitRun(60, 0, [], 0, false, 1, { levelClear: { levelId: 'l01', tier: 1 } });
assert.equal(bonus.creditsGained, 240);
assert.equal(bonus.guarantee, 20);

for (const [levelId, id] of [['l15', 'survive15'], ['l25', 'survive20']] as const) {
  const result = save.submitRun(60, 0, [], 0, false, 2, { levelClear: { levelId, tier: 0 } });
  assert(result.newAchievements.includes(id));
  assert.equal(result.creditsGained, 140);
}
for (const key of [main, bak, 'both']) {
  reset({ runs: 4, credits: 800 });
  const raw = JSON.stringify({ version: 5, credits: 999, runs: 4, extra: [1] });
  if (key === 'both') { db.set(main, raw); db.set(bak, raw); }
  else db.set(key, raw);
  assert(save.hasFutureSave());
  ui.open();
  const original = new Map(db);
  assert(ui.futureLocal);
  const readonlyRun = run();
  assert.equal(readonlyRun.status, 'future');
  save.retrySave(readonlyRun);
  assert(!readonlyRun.saved);
  assert.equal(save.purchaseBaseNode('slots'), undefined);
  const local = await incoming({ credits: 10, runs: 0 });
  assert(local.ok);
  assert.equal(save.applyImport(local), 'future');
  assert.deepEqual(db, original);
}
// v1.8.0：历史文件至少能还原核心统计。接近上限的合法记录仍能导出、回读与继续保存。
for (const bad of [{ evolutions: ['ghost'] }, { version: 2, runs: 0, evolutions: ['ghost'] }, { version: 1, runs: 0 }, { version: 1, runs: 1 }, { version: 2, evolutions: [] },
  { version: 3, credits: 0, base: {}, evolutions: [] }, { credits: 999999999999 }]) {
  assert(!(await incoming(bad)).ok);
}
reset();
const max = 999999999999;
// v1.8.0：A1、A2。记录仓库实际绘制位置，最大余额与局数都须能读全，旧本机编号不再显示或写入。
for (const width of [375, 390, 844]) {
  const rec = { ...read(), credits: max, runs: max, evacs: max };
  const drawn = new Map<string, { x: number; y: number; right: number; size: number }>();
  const ctx = new Proxy({
    font: '', textAlign: '', letterSpacing: '0px',
    size() { return Number(this.font.match(/([\d.]+)px/)![1]); },
    measureText(text: string) {
      return { width: [...text].reduce((w, c) => w + this.size() * (c.charCodeAt(0) < 128 ? 0.65 : 1)
        + parseFloat(this.letterSpacing), 0) };
    },
    fillText(text: string, x: number, y: number) {
      const w = this.measureText(text).width;
      const left = this.textAlign === 'right' ? x - w : x;
      drawn.set(text, { x: left, right: left + w, y, size: this.size() });
    },
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) });
  db.set('ember-swarm.profile', 'abcd1234');
  ui.open();
  ui.layout(width, width === 844 ? 390 : 667, rec);
  ui.exportRect = null; // 只检查余额和局数，跳过依赖浏览器离屏画布的按钮。
  ui.drawSave(ctx, rec, 1);
  const balance = drawn.get('999,999,999,999')!;
  const stats = drawn.get(`共 ${max} 局 · 撤离 ${max} 次`)!;
  assert(balance && stats);
  assert(Math.abs(balance.y - stats.y) > (balance.size + stats.size) / 2);
  assert(balance.right <= ui.panel.x + ui.panel.w - 17);
  assert(stats.x > drawn.get('信用点')!.right);
  assert(![...drawn.keys()].some((text) => /abcd1234/i.test(text)));
  assert.equal(db.get('ember-swarm.profile'), 'abcd1234');
  ui.pending = await incoming({ credits: max - 1, runs: max - 1 });
  ui.pending.diff.credits[0] = max;
  ui.pending.diff.runs[0] = max;
  ui.layout(width, width === 844 ? 390 : 667, rec);
  ui.confirmRect = ui.cancelRect = null;
  ui.drawSave(ctx, rec, 1);
  const comparison = drawn.get('999,999,999,999  →  999,999,999,998');
  assert(comparison && comparison.right <= ui.panel.x + ui.panel.w - 17);
}
const rich = await incoming({ ...old, credits: max, totalCredits: max, runs: max, charRuns: { survivor: max },
  totalKills: max, totalBosses: max, evacs: max, levelProgress: { l01: 2 } });
assert(rich.ok);
assert.equal(save.applyImport(rich), 'confirmed');
fail.add(main);
fail.add(bak);
const capped = save.submitRun(100, 20, [], 100, true, 3, { characterId: 'survivor' });
assert(!capped.saved);
const exported = await save.importSave(JSON.stringify(await save.exportSave(capped.records)));
assert(exported.ok);
assert.deepEqual(exported.records, capped.records);
fail.clear();
save.retrySave(capped);
assert(capped.saved);
assert.equal(read().credits, max);
assert.equal(read().charRuns.survivor, max);
assert(run().saved);

// v1.8.0：旧版可在钱包、累计量和局数已满时继续加钱或记局。完整旧版写回保留关卡并封顶。
const overflow = { ...read(), version: 3, runs: max + 1, credits: max + 200, totalCredits: max + 120,
  totalKills: max + 20, totalBosses: max + 1, charRuns: { survivor: max + 1 }, levelProgress: { l01: 1, l02: 1 } };
for (const key of [main, bak]) db.set(key, JSON.stringify(overflow));
// v1.8.0：读时保留原始计数，准备写入才按现行钱包上限规整。
assert.deepEqual(read(), { ...overflow, version: blank.version });
assert(run().saved);
const bounded = read();
assert.deepEqual([bounded.runs, bounded.credits, bounded.totalCredits, bounded.totalKills, bounded.totalBosses,
  bounded.charRuns.survivor], Array(6).fill(max));
assert.deepEqual(bounded.levelProgress, overflow.levelProgress);
for (const bad of [{ ...overflow, credits: -1 }, { ...overflow, runs: '坏' }]) {
  reset(bad);
  assert.equal(read().runs, bad.runs === '坏' ? 0 : max + 1);
  assert.equal(read().credits, bad.credits === -1 ? 0 : max + 200);
}
assert(!(await incoming(overflow)).ok);
// v1.8.0：累计量仍可按旧版封顶，角色映射越界则须单独拒绝。
const overFile = { ...overflow, charRuns: { survivor: max }, achievements: {}, evolutions: [] };
const rawText = [3, overFile.bestTime, overFile.bestKills, overFile.runs, overFile.credits, overFile.evacs, '',
  JSON.stringify(overFile.base, Object.keys(overFile.base).sort()), '', overFile.totalKills, overFile.totalBosses,
  overFile.totalCredits, '', 'survivor=' + overFile.charRuns.survivor, 'l01=1,l02=1'].join('|');
const overDigest = createHash('sha256').update(rawText).digest('hex');
const overImport = () => save.importSave(JSON.stringify({ app: 'ember-swarm', version: 10, records: overFile, digest: overDigest }));
// v1.8.0：旧版导出超过安全整数范围时不能靠封顶通过文件校验。
const unsafe = 1e30;
const unsafeText = rawText.split('|');
unsafeText[4] = String(unsafe);
const unsafeFile = { app: 'ember-swarm', version: 10, records: { ...overFile, credits: unsafe },
  digest: createHash('sha256').update(unsafeText.join('|')).digest('hex') };
assert.deepEqual(await save.importSave(JSON.stringify(unsafeFile)), { ok: false, reason: 'bad_values' });
const overMapDigest = createHash('sha256').update(rawText.replace('survivor=' + max, 'survivor=' + (max + 1))).digest('hex');
assert.deepEqual(await save.importSave(JSON.stringify({ app: 'ember-swarm', version: 10,
  records: { ...overFile, charRuns: overflow.charRuns }, digest: overMapDigest })), { ok: false, reason: 'bad_values' });
const checked = await overImport();
assert(checked.ok && checked.records.credits === max && checked.records.totalCredits === max);
overFile.credits++;
assert.deepEqual(await overImport(), { ok: false, reason: 'bad_digest' });
// v1.8.0：早期摘要不含日期，合法日期保留，非法日历日期拒绝。
const wallet = { ...base };
for (let i = 1; i <= 8; i++) Object.assign(wallet, { ['E' + i]: 1 });
const text = [3, 133.75, 40, 3, 200, 1, 'missile_prime', JSON.stringify(wallet, Object.keys(wallet).sort())].join('|');
const oldFile = (daily: string) => save.importSave(JSON.stringify({ app: 'ember-swarm', version: 10, records: { ...old, base: wallet, daily },
  digest: createHash('sha256').update(text).digest('hex') }));
assert(!(await oldFile('2026-02-30')).ok);
// v1.8.0：以本地午夜为界，导入期间不受真实换日影响，次日只发一次。
mock.timers.enable({ apis: ['Date'], now: new Date(2026, 1, 28, 23, 59, 59) });
try {
  const today = '2026-02-28';
  const daily = await oldFile(today);
  assert(daily.ok);
  assert.equal(save.applyImport(daily), 'confirmed');
  assert.equal(read().daily, today);
  assert.equal(save.submitRun(80, 21).daily, 0);
  mock.timers.tick(1000);
  assert.equal(save.submitRun(80, 21).daily, 100);
  assert.equal(read().daily, '2026-03-01');
  assert.equal(save.submitRun(80, 21).daily, 0);
} finally { mock.timers.reset(); }
const fourth = { ...old, base: wallet, levelProgress: { l01: 4 } };
assert(!(await incoming(fourth)).ok);
assert(!(await save.importSave(JSON.stringify({ app: 'ember-swarm', version: 10, records: fourth,
  digest: createHash('sha256').update(text).digest('hex') }))).ok);
const fourthFile = { app: 'ember-swarm', version: 10, records: fourth, digest: createHash('sha256').update(text + '||0|0|0|||l01=4').digest('hex') };
const fourthResult = await save.importSave(JSON.stringify(fourthFile));
assert(fourthResult.ok);
assert.equal(fourthResult.records.levelProgress.l01, 3);
assert(!(await save.importSave(JSON.stringify({ ...fourthFile, digest: 'bad' }))).ok);

// v1.8.0：按旧版字段形状写入两份本机记录。
const historic = { ...old, evacs: 0, evolutions: [], bestTime: 0, bestKills: 0, base: {}, credits: 850, runs: 11, levelProgress: { l01: 1 } };
// v1.8.0：导入成功后仓库按钮须下载当前进度。
reset({ ...historic, credits: 140 });
const change = await incoming({ credits: 999, runs: 10 });
assert(change.ok);
assert.equal(save.applyImport(change), 'confirmed');
async function download(click: () => void) {
  // v1.8.0：仓库和结算都记录每次点击，失效地址也计数。等所有摘要与回调完成后只允许一份有效文件。
  const downloads: (Blob | undefined)[] = [];
  const digest = crypto.subtle.digest;
  const tasks: Promise<ArrayBuffer>[] = [];
  // v1.8.0：同时等页面任务和它触发的所有摘要，后续追加的下载也要计数。
  const requests: Promise<void>[] = [];
  const backup = ui.downloadBackup;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    body: { appendChild() {} },
    createElement: () => ({ href: '', remove() {}, click() { downloads.push(resolveObjectURL(this.href)); } }),
  } });
  try {
    ui.downloadBackup = (id: number) => {
      const request = backup.call(ui, id);
      requests.push(request);
      return request;
    };
    crypto.subtle.digest = (...args) => {
      const task = digest.call(crypto.subtle, ...args);
      tasks.push(task);
      return task;
    };
    click();
    if (resultScreen.busy) requests.push(resultScreen.busy);
    assert.equal(requests.length, 1, '一次操作只应发起一次下载任务');
    await requests[0];
    for (const task of tasks) {
      await task;
      await new Promise(resolve => setImmediate(resolve));
    }
  } finally {
    ui.downloadBackup = backup;
    crypto.subtle.digest = digest;
    Reflect.deleteProperty(globalThis, 'document');
  }
  assert.equal(downloads.length, 1, '每次导出应恰好下载一份存档');
  const [blob] = downloads;
  assert.ok(blob instanceof Blob, '下载地址未指向有效文件');
  const exported = await save.importSave(await blob.text());
  assert(exported.ok);
  return exported.records;
}
ui.open();
const downloaded = await download(() => ui.update(0.3, {
  pressedAny: () => false, consumeClick: () => ui.exportRect,
}, 390, 844));
assert.equal(downloaded.credits, 999);
assert.deepEqual(downloaded, change.records);
// v1.8.0：导入后导出当前档，只有明确确认找到文件才关闭首通提醒。
const exportMarker = 'ember-swarm.backup.exported';
assert(!db.has(exportMarker));
ui.update(5, { pressedAny: () => false, consumeClick: () => ui.foundRect }, 390, 844);
assert.equal(db.get(exportMarker), '1');
assert.equal(JSON.parse(db.get(pre)!).credits, 140);

// v1.8.0：结算页直接下载未确认的本局，重试后再标为可用，不把拒写的旧主档拿来导出。
reset(a);
fail.add(main); fail.add(bak);
const unsaved = run();
resultScreen.open({ mutations: [], submit: unsaved });
const choose = (index: number) => {
  resultScreen.selected = index;
  return resultScreen.update(0.7, { pressedAny: (...keys: string[]) => keys.includes('Enter'), consumeClick: () => null }, 390, 844);
};
assert.match(resultScreen.creditProgress.full, /本局备份余额/);
assert.equal(resultScreen.recovery[1].label, '导出本局');
// v1.8.0：在导出请求还未完成时连按两次放弃，既不能离开也不能留下确认态。
assert.deepEqual(await download(() => {
  choose(1);
  assert(resultScreen.busy);
  assert.equal(choose(2), null);
  assert.equal(choose(2), null);
  assert.equal(resultScreen.discardUntil, 0);
}), unsaved.records);
assert(!unsaved.saved && !resultScreen.busy);
assert(!db.has(exportMarker));
const found = resultScreen.layout(390, 844).found;
assert(found);
resultScreen.update(0.3, { pressedAny: () => false, consumeClick: () => found }, 390, 844);
assert.equal(db.get(exportMarker), '1');
assert(!unsaved.saved);
assert.equal(choose(2), null);
resultScreen.update(3.1, { pressedAny: () => false, consumeClick: () => null }, 390, 844);
assert.equal(choose(2), null);
assert.equal(choose(0), null);
assert(!unsaved.saved);
assert.equal(choose(2), null);
assert.equal(choose(2), 'menu');
fail.clear();
choose(0);
assert(unsaved.saved);
assert.match(resultScreen.creditProgress.full, /可用 520/);
assert.deepEqual(read(), unsaved.records);

// v1.8.0：首次和重试时，只要有一份写成后读回中断，都不能再累计。可下载本局原件。
for (const refusal of [main, bak, '无']) for (const retry of [false, true]) {
  reset(a);
  if (retry) { fail.add(main); fail.add(bak); }
  const submit = () => save.submitRun(122, 70, [], 90, true, 1, { levelClear: { levelId: 'l01', tier: 1 } });
  const held = retry ? submit() : null;
  fail.clear();
  fail.add(refusal);
  interrupt = () => { throwRead = (name) => name === main; };
  const lost = held ?? submit();
  if (held) save.retrySave(lost);
  interrupt = throwRead = undefined;
  fail.clear();
  const actual = pairRaw();
  assert.equal(lost.status, 'uncertain');
  assert.equal(lost.tierBonus, 150);
  resultScreen.open({ mutations: [], submit: lost });
  assert.deepEqual(resultScreen.recovery.map((item: { action: string }) => item.action), ['export', 'leave']);
  assert.deepEqual(await download(() => choose(0)), lost.records);
  save.retrySave(lost);
  assert.deepEqual(pairRaw(), actual);
  if (refusal !== main) assert.equal(submit().tierBonus, 0);
}

// v1.8.0：旧档补发和结算都只能全额领取一次性难度奖，来源、累计与钱包按实收核对。
for (const tier of [1, 2]) {
  const amount = tier * 150;
  for (const room of [0, amount - 1, amount]) {
    reset({ ...historic, credits: max - room, totalCredits: 123, levelProgress: { l01: tier + 1 } });
    const rec = read(), paid = room === amount;
    assert.equal(rec.credits - (max - room), paid ? amount : 0);
    assert.equal(rec.totalCredits - 123, paid ? amount : 0);
    assert.equal(rec.charRuns['tier_l01_' + tier], paid ? 2 : 1);
  }
  for (const room of [0, 5, 35, 85, amount - 1, 100 + amount - 1, 100 + amount]) {
    reset({ ...historic, credits: max - room, totalCredits: 123 });
    const finish = () => save.submitRun(100, 20, [], 30, false, 1, { levelClear: { levelId: 'l01', tier } });
    const result = finish();
    const delta = read().credits - result.balanceBefore;
    assert(result.saved);
    assert.equal(delta, read().totalCredits - 123);
    assert.equal(delta, result.creditsGained + result.achievementCredits);
    assert.equal(delta, result.credits + result.bossBonus + result.daily + result.guarantee + result.tierBonus + result.achievementCredits);
    assert.equal(result.credits, Math.min(30, room));
    assert.equal(result.bossBonus, Math.max(0, Math.min(70, room - 30)));
    const paid = room >= 100 + amount;
    assert.equal(result.tierBonus, paid ? amount : 0);
    assert.equal(result.tierDeferred, !paid);
    assert.equal(read().charRuns['tier_l01_' + tier], paid ? 2 : 1);
    assert.equal(read().levelProgress.l01, tier + 1);
    if (!room) {
      resultScreen.open({ mutations: [], submit: result });
      assert.equal(resultScreen.sources.join(' + '), '本局无入账');
      for (let i = 0; i < 3; i++) assert(save.purchaseBaseNode('damage'));
      assert.equal(finish().tierBonus, amount);
      assert.equal(finish().tierBonus, 0);
    }
  }
}
reset({ ...historic, credits: max - 80, totalCredits: 123 });
assert.equal(save.submitRun(100, 20, [], 0, false, 1).guarantee, 10);
reset({ ...historic, credits: max - 30, totalCredits: 123, base: { ...wallet, slots: 1 } });
assert.equal(save.submitRun(100, 20).daily, 30);

// v1.8.0：按旧版完整字段与第十版文件摘要分别读入。每次跨档重打前都经新版导出、重开与导入。
for (const fromFile of [false, true]) for (const room of [0, 299, 300]) for (const order of [[1, 2], [2, 1]]) {
  const rec = { ...historic, base: tree.emptyBaseLevels(), credits: max - room, totalCredits: 123,
    totalKills: 0, totalBosses: 0, achievements: {}, charRuns: {}, levelProgress: { l01: 3 } };
  reset(rec);
  if (fromFile) {
    db.clear();
    const raw = [3, 0, 0, 11, rec.credits, 0, '', JSON.stringify(rec.base, Object.keys(rec.base).sort()), '', 0, 0, 123, '', '', 'l01=3'].join('|');
    const imported = await save.importSave(JSON.stringify({ app: 'ember-swarm', version: 10, records: rec,
      digest: createHash('sha256').update(raw).digest('hex') }));
    assert(imported.ok);
    assert.equal(save.applyImport(imported), 'confirmed');
  }
  let total = read().credits - rec.credits;
  assert.equal(total, room === 300 ? 300 : 0);
  assert.equal(read().totalCredits, 123 + total);
  for (let i = 0; i < 5; i++) assert(save.purchaseBaseNode('damage'));
  for (const tier of [...order, ...order]) {
    const before = read();
    const transfer = JSON.stringify(await save.exportSave());
    db.clear();
    const preview = await save.importSave(transfer);
    assert(preview.ok);
    assert.equal(save.applyImport(preview), 'confirmed');
    assert.equal(read().charRuns.tier_l01_2, total === 300 ? 2 : 1);
    const result = save.submitRun(100, 20, [], 30, false, 1, { levelClear: { levelId: 'l01', tier } });
    assert(result.saved);
    assert.equal(result.tierBonus, tier === 2 && !total ? 300 : 0);
    total += result.tierBonus;
    const delta = read().credits - before.credits;
    assert.equal(delta, read().totalCredits - before.totalCredits);
    assert.equal(delta, 100 + result.tierBonus + result.achievementCredits);
  }
  assert.equal(total, 300);
}

// v1.8.0：R5。按旧客户端读写规则筛选角色表，不能丢奖、重发或把奖励算作角色和成就。
for (const tier of [1, 2]) {
  reset({ ...historic, levelProgress: { l01: tier + 1 } });
  const start = read();
  assert.equal(start.credits, 850 + tier * 150);
  const once = run();
  const { charRuns } = once.records;
  const kept = Object.fromEntries(Object.entries(charRuns).filter(([id, n]) => /^[a-zA-Z0-9_-]{1,32}$/.test(id) && n > 0));
  assert.deepEqual(kept, charRuns);
  assert.equal(kept['tier_l01_' + tier], 2);
  assert(!once.records.achievements.oneChar && !once.records.achievements.allChars);
  const legacy = { ...once.records, version: 3, runs: once.records.runs + 1, credits: once.records.credits + 20, charRuns: kept };
  reset(legacy);
  assert.equal(read().credits, legacy.credits);
  const imported = await save.importSave(JSON.stringify(await save.exportSave()));
  assert(imported.ok && imported.same);
  assert.equal(imported.diff.achievements[1], Object.keys(once.records.achievements).length);
  const again = save.submitRun(100, 25, [], 90, false, 1, { levelClear: { levelId: 'l01', tier } });
  assert.equal(again.tierBonus, 0);
  assert.equal(again.balanceBefore, legacy.credits);
  const file = await save.exportSave();
  delete file.records.charRuns['tier_l01_' + tier];
  assert.deepEqual(await save.importSave(JSON.stringify(file)), { ok: false, reason: 'bad_digest' });
}
// v1.8.0：符合旧规则的陌生键也要保留，且不影响本关的首奖。
const unknown = await incoming({ runs: 1, credits: 1, charRuns: { tier_l26_1: 1, tier_l01_0: 2 }, levelProgress: { l26: 3 } });
assert(unknown.ok && unknown.records.charRuns.tier_l26_1 === 1 && unknown.records.levelProgress.l26 === 3);
assert(!(await incoming({ runs: 1, credits: 1, charRuns: { tier_l01_1: 0 } })).ok);
// v1.8.0：A6。合法正整数也可能超出首奖允许的两种状态。
assert(!(await incoming({ runs: 1, credits: 1, charRuns: { tier_l01_2: 10 } })).ok);
const badAward = await save.exportSave({ ...intact, charRuns: { tier_l01_2: 10 } });
for (const version of [10, 11]) {
  assert.deepEqual(await save.importSave(JSON.stringify({ ...badAward, version })), { ok: false, reason: 'bad_values' });
}

// v1.8.0：角色类判定只数角色。旧页留下的已暂缓记录在消费后仍须重打才补发。
for (const id of ['tier_l01_1', 'survivor']) {
  const ids = checkAchievements({ charRuns: { [id]: 10 } }, new Set());
  assert.equal(ids.includes('oneChar'), id === 'survivor');
}
reset({ ...historic, credits: max, levelProgress: { l01: 3 } });
const deferred = read();
reset({ ...deferred, version: 3, base: { ...deferred.base, damage: 3 }, credits: max - 1050 });
assert.equal(read().credits, max - 1050);
const repeat = (tier: number) => save.submitRun(60, 1, [], 10, false, 1, { levelClear: { levelId: 'l01', tier } });
for (const [tier, amount] of [[1, 0], [2, 300], [2, 0]] as const) assert.equal(repeat(tier).tierBonus, amount);


process.stdout.write('存档通过：S1c-1～7、N22～N29、A6、A7，主备择优、四入口双写验收、回退与重试、导入、旧档退款与首奖\n');

// v1.8.0：半损主档里的任一项都可能是唯一的进度。用相同局数和余额拆开比较每个字段。
const corrupt = main + '.corrupt';
const spare = { ...a, runs: 2, credits: 300, charRuns: { survivor: 2 } };
const recent = { ...spare, runs: 6, credits: 700, levelProgress: { l01: 2, l02: 1 }, charRuns: { survivor: 6, tier_l01_1: 2 } };
function damagedPair(record: object, backup: object = spare) {
  reset(backup);
  db.set(main, JSON.stringify({ ...record, evolutions: null }));
  return { main: db.get(main)!, bak: db.get(bak)! };
}
for (const delta of [
  { runs: 3 }, { credits: 301 }, { bestTime: 0.1 }, { bestKills: 1 }, { totalCredits: 1 }, { totalKills: 1 },
  { totalBosses: 1 }, { evacs: 1 }, { daily: '2026-01-01' }, { levelProgress: { l01: 2 } },
  { levelProgress: { old: 1 } }, { charRuns: { survivor: 3 } }, { charRuns: { old: 1 } },
  { charRuns: { tier_l01_1: 1 } }, { charRuns: { tier_l01_1: 2 } }, { charRuns: { tier_l01_2: 2 } },
  { achievements: { other: 1 } }, { achievements: { firstRun: 112 } }, { base: { F1: 1 } },
  { evolutions: ['missile_prime'], base: null },
]) {
  reset(spare);
  db.set(main, JSON.stringify({ ...spare, evolutions: null, ...delta }));
  assert.deepEqual(read(), spare);
  assert.equal(run().status, 'choice', JSON.stringify(delta));
  assert.deepEqual(writes, []);
}
const replayHard = () => save.submitRun(1, 0, [], 0, false, 1, { levelClear: { levelId: 'l01', tier: 1 } }, read());
for (const side of ['main', 'bak'] as const) {
  const raw = damagedPair(recent);
  assert.deepEqual([read(), save.peekRecords()], [spare, spare]);
  const pending = replayHard();
  assert.equal(pending.tierBonus, 0);
  save.retrySave(pending);
  assert.equal(pending.tierBonus, 0);
  assert.equal(pending.status, 'choice');
  assert.equal(save.purchaseBaseNode('damage', 0, spare), undefined);
  assert.equal(save.purchaseBaseNode('damage'), undefined);
  const imp = await incoming(importable);
  assert(imp.ok);
  assert.equal(save.applyImport(imp), 'backup');
  assert.deepEqual(writes, []);
  assert.deepEqual(pairRaw(), [raw.main, raw.bak]);
  assert.equal(save.resolveDamage(raw, side), true);
  assert.deepEqual(JSON.parse(db.get(corrupt)!), raw);
  assert.equal(db.get(main), db.get(bak));
  assert.deepEqual([read().runs, read().credits], side === 'main' ? [6, 700] : [2, 300]);
  assert.equal(read().charRuns.tier_l01_1, 2);
  assert.deepEqual(read().evolutions, []);
  save.retrySave(pending);
  assert(pending.saved);
  assert.equal(pending.tierBonus, 0);
  assert.equal(replayHard().tierBonus, 0);
}
for (const action of ['结算','重试','购买','导入','恢复','放弃']) {
  for (const failAt of ['写入','读取','内容','换档','成功']) {
    reset(spare);
    fail.add(main); fail.add(bak);
    const retry = run();
    const raw = damagedPair(action === '恢复' || action === '放弃' ? recent : { ...spare, credits: 100 });
    const preview = await incoming(importable);
    assert(preview.ok);
    assert.equal(writes.length, 0);
    if (failAt === '写入') fail.add(corrupt);
    if (failAt === '读取') throwRead = k => k === corrupt;
    interrupt = k => {
      if (k === corrupt && failAt === '内容') db.set(corrupt, '{}');
      if (k === corrupt && failAt === '换档') db.set(bak, JSON.stringify({ version: 5 }));
    };
    const accepted = action === '购买' ? !!save.purchaseBaseNode('damage', 0, spare)
      : action === '导入' ? save.applyImport(preview) === 'confirmed'
      : action === '重试' ? (save.retrySave(retry), retry.saved)
      : action === '结算' ? run().saved : save.resolveDamage(raw, action === '恢复' ? 'main' : 'bak');
    assert.equal(accepted, failAt === '成功', action + failAt);
    const attempted: string[] = writes.slice();
    if (accepted) {
      assert.deepEqual(JSON.parse(db.get(corrupt)!), raw);
      assert(attempted.indexOf(corrupt) >= 0 && attempted.indexOf(corrupt) < attempted.indexOf(main));
      assert.equal(db.get(main), db.get(bak));
    } else {
      assert(!attempted.includes(main) && !attempted.includes(bak));
      assert.equal(db.get(main), raw.main);
    }
  }
}
process.stdout.write('半损主档逐项比较、冷启动、领奖、两种选择、六入口留存故障通过\n');

// v1.8.0：双损坏只能用已核对的原文恢复。预览、确认和写入途中分别打断。
for (const fault of ['主拒读','备拒读','主新版','备新版','换原文','拒存','读回','改留存','拒主写','拒备写','正常']) {
  reset();
  db.set(main, '{'); db.set(bak, '[');
  const raw = { main: '{', bak: '[' };
  const preview = await incoming(importable);
  assert(preview.ok);
  assert.equal(save.applyImport(preview), 'backup');
  assert.deepEqual(writes, []);
  if (fault === '拒存') fail.add(corrupt);
  if (fault === '读回') throwRead = k => k === corrupt;
  const prepared = save.prepareRecovery(raw);
  assert.equal(prepared, fault !== '拒存' && fault !== '读回');
  if (!prepared) { assert.deepEqual(pairRaw(), ['{','[']); continue; }
  assert.deepEqual(JSON.parse(db.get(corrupt)!), raw);
  if (fault === '主拒读' || fault === '备拒读') throwRead = k => k === (fault === '主拒读' ? main : bak);
  if (fault === '主新版' || fault === '备新版') db.set(fault === '主新版' ? main : bak, '{"version":5}');
  if (fault === '换原文') db.set(main, '{{');
  if (fault === '改留存') db.set(corrupt, '{}');
  if (fault === '拒主写') fail.add(main);
  if (fault === '拒备写') fail.add(bak);
  const before = pairRaw();
  assert.equal(save.resolveDamage(raw, preview), fault === '正常', fault);
  if (!['正常','拒主写','拒备写'].includes(fault)) assert.deepEqual(writes, [corrupt],fault);
  if (fault !== '正常') assert.deepEqual(pairRaw(), before);
  else assert.deepEqual([read().credits, db.get(bak)], [910, db.get(main)]);
}
process.stdout.write('双损坏专用恢复、权限、新版、换档、留存和单侧拒写通过\n');

// v1.8.0：文件逐项检查边界，历史键不例外。本机读数仍按原有规则处理。
for (const [field,id,limit] of [
  ['charRuns','survivor',max], ['charRuns','retired',max], ['charRuns','tier_l01_1',2],
  ['achievements','firstRun',8_640_000_000_000_000], ['achievements','oldBadge',8_640_000_000_000_000],
  ['levelProgress','l01',3], ['levelProgress','ghost',3], ['base','damage',tree.baseNodeMaxLevel('damage')],
] as const) {
  const record = (value: number) => ({ version: 1, runs: 1, credits: 1, [field]: { [id]: value } });
  assert((await incoming(record(limit))).ok, field + id);
  for (const n of [limit + 1, 1e30]) assert.deepEqual(await incoming(record(n)), { ok: false, reason: 'bad_values' }, field + id + n);
}
reset({ achievements: { oldBadge: 1e30 }, charRuns: { survivor: 1e30 }, levelProgress: { ghost: 1e30 } });
assert.deepEqual([read().achievements.oldBadge,read().charRuns.survivor,read().levelProgress.ghost], [1e30,1e30,3]);
process.stdout.write('文件四类映射八格上限、安全整数与本机容错通过\n');

// v1.8.0：低版本补奖在结算以前发生。备档也通了困难却没有凭据时，不能遮住主档已结清的事实。
for (const side of ['main','bak'] as const) {
  const prior = { ...spare, version: 3, levelProgress: { l01: 2 } };
  const raw = damagedPair({ ...prior, charRuns: { survivor: 2, tier_l01_1: 2 } }, prior);
  assert.equal(read().credits, 300);
  const retry = replayHard();
  assert.equal(retry.status, 'choice');
  assert.equal(retry.tierBonus, 0);
  assert.equal(retry.balanceBefore, 300);
  assert(save.resolveDamage(raw, side));
  assert.equal(read().credits, 300);
  assert.equal(replayHard().tierBonus, 0);
}
// v1.8.0：同等进度、主档已领、备档待领，和已领但主档的其他计数更小都不能回退。
for (const tier of [1,2]) {
  const id = 'tier_l01_' + tier;
  damagedPair({ ...spare, credits: 1, runs: 1, charRuns: { [id]: 2 } }, { ...spare, charRuns: { [id]: 1 } });
  const held = save.submitRun(1,0,[],0,false,1,{ levelClear:{levelId:'l01',tier} });
  assert.equal(held.status,'choice');
  assert.equal(held.tierBonus,0);
}

// v1.8.0：留存失败不替换原来的导入前快照。两次写之间出现新版时保留新原文。
const smaller = { ...spare, credits: 150 };
damagedPair(smaller);
const subset = await incoming(importable);
assert(subset.ok);
db.set(pre, '上一次导入前的记录');
fail.add(corrupt);
assert.equal(save.applyImport(subset), 'backup');
assert.equal(db.get(pre), '上一次导入前的记录');
for (const stage of ['原文变动','留存变动']) {
  const raw = damagedPair(smaller);
  interrupt = k => {
    if (k === main) db.set(stage === '原文变动' ? bak : corrupt, '{"version":6}');
  };
  assert.equal(run().status, 'uncertain');
  assert.equal(db.get(bak), stage === '原文变动' ? '{"version":6}' : raw.bak);
}
// v1.8.0：领款记录即使藏在损坏容器旁边，也按现有的保守结清规则处理。
damagedPair({ ...spare, charRuns: { tier_l01_1: 1.5 } }, { ...spare, charRuns: { tier_l01_1: 1 } });
assert.equal(replayHard().tierBonus,0);
process.stdout.write('旧档补奖、主备之间换档和导入前快照保护通过\n');
