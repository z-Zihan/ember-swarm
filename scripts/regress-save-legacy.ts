// v1.8.0：N27、N28。固定种子对照 v1.7.13 的本机读档，持续集成不依赖其他工作区。
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import type { Records } from '../src/game/save';

const open = (root?: string) => createServer({
  root, configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const loader = await open();
const save = await loader.ssrLoadModule('/src/game/save.ts') as typeof import('../src/game/save');
const tree = await loader.ssrLoadModule('/src/systems/BaseTree.ts') as typeof import('../src/systems/BaseTree');
const { EVOLVED_WEAPON_IDS } = await loader.ssrLoadModule('/src/weapons/Weapon.ts') as typeof import('../src/weapons/Weapon');
const { departureFor } = await loader.ssrLoadModule('/src/ui/LevelScreen.ts') as typeof import('../src/ui/LevelScreen');
await loader.close();
const key = 'ember-swarm.records.v1', bak = key + '.bak';
const db = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (name: string) => db.get(name) ?? null,
  setItem: (name: string, text: string) => db.set(name, text),
} });
// 本地复核可另外传入未改动的主仓库，对同一批输入再跑一次真实旧模块。
const baseline = process.argv[2] ? await open(process.argv[2]) : null;
const old = await baseline?.ssrLoadModule('/src/game/save.ts') as typeof save | undefined;
await baseline?.close();
const blank = save.loadRecords();
const early: Records = { ...blank, runs: 2, credits: 530, levelProgress: { l01: 1, l02: 1 } };
const full = { ...blank, runs: 4, credits: 750, base: { ...blank.base, damage: 1 }, totalKills: 200, totalBosses: 4,
  achievements: { firstRun: 123, firstBoss: 2, firstBase: 3, kills100: 4 },
  charRuns: { survivor: 4 }, levelProgress: { l01: 1, l02: 1, l03: 1, l04: 1 } };
function pair(main: unknown, spare?: unknown): void {
  db.clear();
  if (main !== undefined) db.set(key, JSON.stringify(main));
  if (spare !== undefined) db.set(bak, JSON.stringify(spare));
}

// 独立保留旧版的字段语义，尤其是先判断正数、再取整，和旧版背包上限。
type Raw = Record<string, unknown>;
function reference(data: Raw): Records {
  const number = (value: unknown) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const map = (raw: unknown) => {
    const values: Record<string, number> = {};
    if (raw && typeof raw === 'object') for (const [id, value] of Object.entries(raw)) {
      if (/^[a-zA-Z0-9_-]{1,32}$/.test(id) && number(value) > 0) values[id] = Math.floor(number(value));
    }
    return values;
  };
  const base = tree.emptyBaseLevels();
  for (const id of tree.BASE_NODE_IDS) {
    const max = id === 'slots' ? 3 : tree.baseNodeMaxLevel(id);
    base[id] = Math.min(max, Math.floor(number((data.base as Raw)?.[id])));
  }
  const result: Records = {
    ...blank, version: 3, base, bestTime: number(data.bestTime), bestKills: number(data.bestKills),
    ...(typeof data.daily === 'string' ? { daily: data.daily } : {}),
    achievements: map(data.achievements), levelProgress: map(data.levelProgress), charRuns: map(data.charRuns),
    evolutions: Array.isArray(data.evolutions) ? [...new Set(data.evolutions.filter(id => EVOLVED_WEAPON_IDS.has(id)))] : [],
  };
  for (const field of ['runs', 'credits', 'evacs', 'totalKills', 'totalBosses', 'totalCredits'] as const) {
    result[field] = Math.floor(number(data[field]));
  }
  return result;
}

let state = 8214384;
const pick = <T>(values: readonly T[]) => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return values[Math.floor(state / 4294967296 * values.length)]!;
};
const values = [0, 1, -2, 4.5, 0.5, '0.9', 123, true, false, null, undefined, ' 4e0 ', '1e2', '0x10', '0b11',
  '0o10', '1e999', 'NaN', '坏', '', '  ', '1.5', '  +4 ', '0', '1e-5', '1e15', {}, { a: 1 }, [], [1], [4], [[7]], [1, 2]];
const value = () => pick(values);
const maps = ['base', 'levelProgress', 'charRuns', 'achievements'] as const;
let fallback = 0, caps = 0, refunds = 0;
for (let i = 0; i < 2000; i++) {
  // 用现行记录版本隔离历史补奖，另在存档回归中检查第三版升档与补奖。
  const data: Raw = { version: blank.version,
    base: { damage: value(), slots: value(), F1: value(), chest: value() },
    charRuns: { survivor: value(), oldHero: value(), 'bad!': value() },
    achievements: { firstRun: value(), oldBadge: value(), ['__proto__']: value() },
    levelProgress: { l05: value(), l15: value(), ashen: value(), ['z'.repeat(33)]: value() },
    evolutions: ['missile_prime', value(), 'ghost', 'missile_prime'], daily: pick([value(), '2026-01-01']) };
  for (const field of ['bestTime', 'bestKills', 'runs', 'credits', 'evacs', 'totalKills', 'totalBosses', 'totalCredits']) data[field] = value();
  if (i % 3 === 0) data[pick([...maps, 'evolutions'])] = value();
  if (i % 5 === 0) delete data[pick([...maps, 'evolutions'])];
  if (data.credits === undefined) data.credits = 0;
  pair(data, early);
  const raw = JSON.parse(db.get(key)!) as Raw;
  const prior = reference(raw);
  if (old) assert.deepEqual(old.loadRecords(), prior, '旧版基准 ' + i);
  const invalid = maps.some(k => k in raw && (!raw[k] || typeof raw[k] !== 'object' || Array.isArray(raw[k])))
    || ('evolutions' in raw && !Array.isArray(raw.evolutions));
  const expected = invalid ? structuredClone(early) : prior;
  expected.version = blank.version;
  if (invalid) fallback++;
  for (const id of Object.keys(expected.levelProgress)) {
    if (expected.levelProgress[id]! > 3) { caps++; expected.levelProgress[id] = 3; }
  }
  if (expected.base.slots > 1) {
    refunds++;
    expected.credits = Math.min(999_999_999_999, expected.credits + (expected.base.slots === 3 ? 1350 : 450));
    expected.base.slots = 1;
  }
  assert.deepEqual(save.loadRecords(), expected, '逐字段对照 ' + i + ' ' + db.get(key));
  assert(!db.has(key + '.corrupt'));
}
assert(fallback > 0 && caps > 0 && refunds > 0);
process.stdout.write('旧档对照 2000 份，整字段回落 ' + fallback + ' 份，档位封顶 ' + caps + ' 项，背包退款 ' + refunds + ' 份\n');

// v1.8.0：N30。直接拼接原文，避免构造样本时由序列化先耗尽调用栈。
const deep = (depth: number) => '{"d":'.repeat(depth) + '1' + '}'.repeat(depth);
const legacy = { ...full, version: 3 };
const nested = (data: Raw, text: string) => JSON.stringify(data).replace('"占位"', text);
for (const [label, text] of [
  ['无关字段八千层', nested({ ...legacy, extra: '占位' }, deep(8000))],
  ['角色表八千层', nested({ ...legacy, charRuns: { ...legacy.charRuns, retired: '占位' } }, deep(8000))],
  ['无关字段一万层', nested({ ...legacy, extra: '占位' }, deep(10000))],
  ['无关大数组', nested({ ...legacy, extra: '占位' }, '[' + '1,'.repeat(100_000) + '0]')],
] as const) {
  assert.deepEqual(reference(JSON.parse(text)), legacy, label);
  for (const source of [key, bak]) {
    pair(undefined, early);
    if (source === bak) db.set(key, '{');
    db.set(source, text);
    if (old) assert.deepEqual(old.loadRecords(), legacy, label);
    // 启动、跨页通知、基地核价、版本探测、仓库导出和预览都要选中同一份进度。
    const start = save.loadRecords();
    assert.deepEqual(start, full, label);
    assert.deepEqual(save.peekRecords(), full, label);
    assert.deepEqual(save.readBaseRecords(), full, label);
    assert(!save.hasFutureSave());
    const file = await save.exportSave();
    assert.deepEqual(file.records, legacy, label);
    const preview = await save.importSave(JSON.stringify(file));
    assert(preview.ok && preview.same, label);
    assert.equal(db.get(source), text);
    const result = save.submitRun(1, 0, [], 0, false, 0, { characterId: 'survivor' }, start);
    assert.equal(result.status, 'confirmed', label);
    const saved = { ...full, runs: 5, credits: 770, totalCredits: 20, bestTime: 1, charRuns: { survivor: 5 } };
    for (const name of [key, bak]) assert.deepEqual(JSON.parse(db.get(name)!), saved, label);
    assert.deepEqual(save.loadRecords(), saved, label);
    assert(!db.has(key + '.corrupt'), label);
  }
}
pair(undefined, early);
db.set(key, '{"runs":4,"extra":}');
assert.deepEqual(save.loadRecords(), early);
// 数值转换本身也可能抛错。计数、基地节点和三种映射各自丢弃坏值，同档的数组数字仍按旧版转换。
const badNumber = [{ toString: 0 }];
pair({ ...legacy, bestTime: badNumber, totalCredits: badNumber, credits: [[750]],
  base: { damage: [1], slots: badNumber }, achievements: { ...full.achievements, retired: badNumber },
  levelProgress: { ...full.levelProgress, retired: badNumber },
  charRuns: { survivor: [4], tier_l01_1: badNumber, toString: 3 } }, early);
assert.doesNotThrow(() => save.loadRecords());
assert.deepEqual(save.loadRecords(), { ...full, charRuns: { survivor: 4, tier_l01_1: 2, toString: 3 } });
assert(!db.has(key + '.corrupt'));
// 旧版转换深层数组可能耗尽调用栈。即使转换抛错，仍只丢弃这一项。
db.set(key, nested({ ...legacy, charRuns: { survivor: 4, retired: '占位' } }, '['.repeat(10_000) + '1,2' + ']'.repeat(10_000)));
assert.doesNotThrow(() => save.loadRecords());
assert.deepEqual(save.loadRecords(), full);
process.stdout.write('深层对象、大数组和主备互换通过，短局后 5 局、770 点、四关、一级改装\n');

// v1.8.0：五个字段分别测试缺省、类型错误、主备互换及双坏留存。计数只有旧版转换规则。
for (const field of [...maps, 'evolutions']) {
  const withField = (v: unknown) => ({ ...full, [field]: v });
  for (const v of [null, false, 1, '坏', field === 'evolutions' ? {} : []]) {
    pair(withField(v), early);
    assert.deepEqual(save.loadRecords(), early, field);
    pair(early, withField(v));
    assert.deepEqual(save.loadRecords(), early, field);
    pair(withField(v), withField(v));
    assert.equal(save.readBaseRecords(), null);
    assert.equal(save.loadRecords().credits, 750);
    assert(db.has(key + '.corrupt'));
    assert.deepEqual(JSON.parse(db.get(key + '.corrupt')!), { main: db.get(key), bak: db.get(bak) });
  }
  pair(withField(undefined), early);
  assert.equal(save.loadRecords().credits, 750);
}
for (const raw of [{ runs: [4] }, { credits: null }, { runs: -1 }, { credits: {} }, { credits: '0x10' },
  { totalKills: '1e2', totalBosses: true, evacs: [5] }, { runs: 1, credits: 20, version: 3 }]) {
  pair(raw, early);
  assert.deepEqual(save.loadRecords(), { ...reference(raw), version: blank.version });
}
for (const version of [3, 4]) for (const [slots, refund] of [[0, 0], [1, 0], ['2.9', 450], [[3], 1350], [999, 1350]] as const) {
  pair({ ...full, version, base: { damage: true, slots } }, early);
  const rec = save.loadRecords();
  assert.deepEqual([rec.base.slots, rec.base.damage, rec.credits], [slots === 0 ? 0 : 1, 1, 750 + refund]);
  assert(save.submitRun(1, 0).saved);
  assert.equal(save.loadRecords().credits, 770 + refund);
}

// v1.8.0：N28。从选关到开局共用 departureFor。重试、购买、导出和预览均视零档与未记录为未通关。
function locked(rec: Records) {
  assert.equal(rec.levelProgress.l05 ?? 0, 0);
  assert.equal(departureFor(rec.levelProgress, 5, 0), null);
  assert.equal(departureFor(rec.levelProgress, 4, 1)?.tier, 0);
  assert.equal(departureFor(rec.levelProgress, 4, 0)?.tier, 0);
  assert(!rec.achievements.survive10);
}
for (const n of [0.5, '0.5', '0.9', [0.75]]) {
  const main = { ...full, levelProgress: { ...full.levelProgress, l05: n } };
  for (const path of ['主档', '备份', '双坏']) {
    if (path === '主档') pair(main, early);
    if (path === '备份') pair({ ...main, base: false }, main);
    if (path === '双坏') pair({ ...main, evolutions: false }, { ...early, base: false });
    const rec = save.loadRecords();
    assert.equal(rec.levelProgress.l05, 0);
    locked(rec);
    const file = await save.exportSave();
    assert.equal(file.records.levelProgress.l05, undefined);
    const preview = await save.importSave(JSON.stringify(file));
    assert(preview.ok && preview.same);
    const end = save.submitRun(1, 0, [], 0, false, 0, { characterId: 'survivor' }, rec);
    assert(end.saved && !end.newAchievements.includes('survive10'));
    assert.deepEqual([end.records.runs, end.records.credits, end.achievementCredits], [5, 770, 0]);
    assert.equal(db.get(key), db.get(bak));
    locked(save.loadRecords());
  }
  pair(main);
  const start = save.loadRecords();
  const pending = await save.importSave(JSON.stringify(await save.exportSave()));
  assert(pending.ok);
  pair(full);
  assert.equal(save.applyImport(pending), 'confirmed');
  assert(save.submitRun(1, 0, [], 0, false, 0, {}, start).saved);
  pair(main);
  const bought = save.purchaseBaseNode('damage', 1);
  assert(bought && bought.credits === 450);
  locked(bought);
  assert.equal(bought.levelProgress.l05, undefined);
  pair(main);
  const held = save.submitRun(1, 0, [], 0, false, 0, {}, { ...start, runs: 5 });
  assert.equal(held.status, 'regressed');
  pair({ ...full, runs: 5 });
  save.retrySave(held);
  assert(held.saved && held.records.credits === 770);
  locked(held.records);
}
for (const n of [1.5, '4', [4]]) {
  pair({ ...full, levelProgress: { ...full.levelProgress, l05: n } }, early);
  const rec = save.loadRecords();
  assert.equal(rec.levelProgress.l05, n === 1.5 ? 1 : 3);
  assert.equal(departureFor(rec.levelProgress, 5, 0)?.tier, 0);
  assert.equal(departureFor(rec.levelProgress, 4, 1)?.tier, 1);
}
process.stdout.write('读取与关卡通过，五字段结构、零档锁关、重试、购买、导出和预览\n');
