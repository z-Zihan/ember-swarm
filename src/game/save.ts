/**
 * 本地存档（最佳记录）。
 * 目前使用 localStorage，后续接入 Steam Cloud 时只需替换这里的读写实现。
 *
 * 版本说明（主备沿用原键）：
 * - v1：bestTime / bestKills / runs（无 version 字段）
 * - v2：新增 version 与 evolutions（历史上解锁过的进化武器 id）
 * - v3：新增 credits（跨局信用点）与 base（基地改装树各节点等级）；v2 档缺失时默认 0
 * - v3（v0.6 追加，版本号不变）：新增 evacs（撤离成功次数）；旧档缺失 / 非法时回落 0
 * - v4：困难和噩梦奖励、背包退款。v1.7.13 仍可读写同一份进度。
 */
import { CONFIG } from './config';
import { BASE_NODE_IDS, baseNodeMaxLevel, baseNodePrice, basePrereqMet, emptyBaseLevels, type BaseLevels, type BaseNodeId } from '../systems/BaseTree';
import { WEAPON_DEFS } from '../weapons/registry';
import { EVOLVED_WEAPON_IDS, isEvolvedWeaponId, type WeaponId } from '../weapons/Weapon';
import { CATALOG_MAP } from '../weapons/registry';
import { LEVELS } from '../systems/Levels';
import { ACHIEVEMENT_BY_ID, achievementReward, checkAchievements, type AchievementId, type AchievementStats } from '../systems/Achievements';

// v1.8.0：共用主备。旧页保存会把 version 写回 3、丢弃陌生顶层字段，因此不增加顶层字段。
// 背包按实际等级退款并降至一级。难度奖随角色表保留。旧页累计收入不含保底与成就，无法事后补算。
const STORAGE_KEY = 'ember-swarm.records.v1';
const SAVE_VERSION = 4;
/** 导出文件格式版本 */
const EXPORT_VERSION = 11;

/**
 * 旧 / 别名武器 id → 现行 id。
 * 改名或合并武器时在此登记，读档时自动替换；映射为 null 表示该 id 已废弃、直接丢弃。
 */
const LEGACY_WEAPON_IDS: Readonly<Record<string, WeaponId | null>> = {};

export interface Records {
  version: number;
  bestTime: number;
  bestKills: number;
  runs: number;
  /** 历史上解锁过的进化武器（去重） */
  evolutions: WeaponId[];
  /** 持有的信用点（跨局累积的元货币） */
  credits: number;
  /** 基地改装树各节点等级 */
  base: BaseLevels;
  /** 撤离成功（通关）次数 */
  evacs: number;
  /** E8 周转金：上次领取每日首场奖励的日期（YYYY-MM-DD，本地时区）；旧档缺失 */
  daily?: string;
  // ── v1.0.8 成就系统（旧档缺失时全部回落 0 / 空） ──
  /** 已解锁的成就 → 解锁时间戳（ms） */
  achievements: Record<string, number>;
  /** 累计击杀（跨局） */
  totalKills: number;
  /** 累计击败 Boss（跨局） */
  totalBosses: number;
  /** 累计获得的信用点（跨局，含保底和成就奖励） */
  totalCredits: number;
  /** 每个角色完成的局数，另保留每关难度奖的领取记录 */
  charRuns: Record<string, number>;
  /** v1.1.0 关卡进度：关卡 id → 已通关的最高难度档（0/缺省 = 未通关，1 普通 / 2 困难 / 3 噩梦） */
  levelProgress: Record<string, number>;
}

function empty(): Records {
  return { version: SAVE_VERSION, bestTime: 0, bestKills: 0, runs: 0, evolutions: [], credits: 0, base: emptyBaseLevels(), evacs: 0, achievements: {}, totalKills: 0, totalBosses: 0, totalCredits: 0, charRuns: {}, levelProgress: {} };
}

// v1.8.0：本机主备先检查核心字段类型，旧档缺少的可选统计按原规则补齐。
const BACKUP_KEY = STORAGE_KEY + '.bak';
const PRE_IMPORT_KEY = STORAGE_KEY + '.pre-import';
const levelIds = new Set(LEVELS.map((level) => level.id));
const nodeIds = new Set<string>(BASE_NODE_IDS);
const counters = ['bestKills', 'runs', 'credits', 'evacs', 'totalKills', 'totalBosses', 'totalCredits'] as const;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
// v1.8.0：计数达到存档上限后封顶，后续局数、通关和导出仍可正常保存。
const MAX_COUNT = 999_999_999_999;
const add = (value: number, delta: number): number => Math.min(MAX_COUNT, value + delta);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MAX_COUNT;

// v1.8.0：旧版读角色表保留 1～32 位字母、数字、横线或下划线组成的键和正整数值。
// 每档单独记 1（钱包不足）或 2（已结清）。键不属于角色，值低于旧版十局成就门槛。
// 不放入成就表或关卡表，以免旧版预览多算成就或通关数。
const awardKey = (id: string, tier: number): string => `tier_${id}_${tier}`;
const awardKeys = new Set(LEVELS.flatMap(({ id }) => [awardKey(id, 1), awardKey(id, 2)]));

// v1.8.0：沿用旧版键名规则。逐项过滤，目录更替不影响整份进度。文件在规整前另验原值。
const validId = (id: string) => /^[a-zA-Z0-9_-]{1,32}$/.test(id);
const nonnegative = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const positiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;
function validDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

// v1.8.0：与 v1.7.13 共用相同的转换顺序，单个值规整失败不能导致整份进度回退。
/** 非负有限数；非法值回落 0 */
function readCount(raw: unknown): number {
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** 读取基地等级：逐节点取整并钳到 [0, 最高等级]，缺失 / 非法回落 0 */
function readBase(raw: unknown): BaseLevels {
  const out = emptyBaseLevels();
  if (!raw || typeof raw !== 'object') return out;
  const data = raw as Partial<Record<BaseNodeId, unknown>>;
  for (const id of BASE_NODE_IDS) {
    out[id] = Math.min(baseNodeMaxLevel(id), Math.floor(readCount(data[id])));
  }
  return out;
}

/** 读取「id → 正整数」映射（成就解锁时间 / 角色局数）；非法项丢弃 */
function readIdMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(k)) continue;
    const n = readCount(v);
    if (n > 0) out[k] = Math.floor(n);
  }
  return out;
}

function loadFrom(data: Partial<Record<keyof Records, unknown>>): Records {
  return {
    version: SAVE_VERSION,
    bestTime: readCount(data.bestTime),
    bestKills: readCount(data.bestKills),
    runs: Math.floor(readCount(data.runs)),
    evolutions: readEvolutions(data.evolutions),
    credits: Math.floor(readCount(data.credits)),
    base: readBase(data.base),
    evacs: Math.floor(readCount(data.evacs)),
    ...(typeof data.daily === 'string' ? { daily: data.daily } : {}),
    achievements: readIdMap(data.achievements),
    totalKills: Math.floor(readCount(data.totalKills)),
    totalBosses: Math.floor(readCount(data.totalBosses)),
    totalCredits: Math.floor(readCount(data.totalCredits)),
    charRuns: readIdMap(data.charRuns),
    levelProgress: readIdMap(data.levelProgress),
  };
}

// v1.8.0：文件和写入前的记录仍严格验原值。本机旧档另按旧版规则读取。
function validFields(d: Record<string, unknown>, source: 'file' | 'historical' | 'normalized'): boolean {
  const version = d.version === undefined ? 1 : d.version;
  if (!count(version) || version < 1 || version > SAVE_VERSION) return false;
  const legacy = version < SAVE_VERSION;
  // v1.8.0：旧记录允许缺少后加的字段，残片不能压过完整副本。
  if (legacy) {
    if (!count(d.runs)) return false;
    const stats = 'bestTime' in d && 'bestKills' in d;
    if (version === 1 && !stats && !count(d.credits)) return false;
    if (version === 2 && (!Array.isArray(d.evolutions) || (!stats && !readEvolutions(d.evolutions).length))) return false;
    if (version === 3) {
      if (!count(d.credits)) return false;
      // v1.8.0：只有局数和余额无法辨认旧档。缺统计时仍可抢救已有基地或关卡进度。
      if (!stats && ![d.base, d.levelProgress].some((map) => isObject(map) && Object.values(map).some((v) => count(v) && v > 0))) return false;
    }
  } else if (Object.keys(empty()).some((key) => !(key in d))) return false;
  if ('bestTime' in d && (!nonnegative(d.bestTime) || d.bestTime >= 1e12)) return false;
  for (const key of counters) {
    if (key === 'bestKills' && source === 'normalized' && nonnegative(d[key]) && d[key] <= MAX_COUNT) continue;
    if (key in d && !count(d[key])) return false;
  }
  if ('daily' in d && !(source === 'normalized' ? typeof d.daily === 'string' : validDay(d.daily))) return false;
  if ('evolutions' in d && (!Array.isArray(d.evolutions) || d.evolutions.some((id) => typeof id !== 'string'))) return false;
  if ('base' in d && !isObject(d.base)) return false;
  if (isObject(d.base)) {
    for (const [id, lv] of Object.entries(d.base)) {
      if (!nodeIds.has(id) || !count(lv)) return false;
      const max = legacy && id === 'slots' ? CONFIG.base.slots.prices.length : baseNodeMaxLevel(id as BaseNodeId);
      if (lv > max) return false;
    }
    const base = { ...emptyBaseLevels(), ...d.base };
    if (source !== 'normalized' && BASE_NODE_IDS.some((id) => base[id] > 0 && !basePrereqMet(id, base))) return false;
  }
  for (const key of ['achievements', 'charRuns', 'levelProgress'] as const) {
    if (!(key in d)) continue;
    const map = d[key];
    if (!isObject(map)) return false;
    for (const [id, value] of Object.entries(map)) {
      if (!validId(id)) return false;
      if (!positiveInt(value) && (key === 'achievements' || value !== 0)) return false;
      if (key === 'charRuns' && awardKeys.has(id) && value !== 1 && value !== 2) return false;
      // v1.8.0：在文件原值上验上限。成就用毫秒时间，只有旧版带关卡摘要的记录可留第四档。
      if (source !== 'normalized') {
        if (!Number.isSafeInteger(value)) return false;
        if (key === 'achievements' && value > 8_640_000_000_000_000) return false;
        if (key === 'charRuns' && value > MAX_COUNT) return false;
        if (key === 'levelProgress' && value > (source === 'historical' && levelIds.has(id) ? 4 : 3)) return false;
      }
    }
  }
  return true;
}

// v1.8.0：读完旧字段再套用现行档位上限和背包退款。零档仍是未通关。
function upgrade(raw: Record<string, unknown>, r: Records, paid?: Set<string>): Records {
  for (const [id, tier] of Object.entries(r.levelProgress)) r.levelProgress[id] = Math.min(3, tier);
  const slots = Math.min(CONFIG.base.slots.prices.length, Math.floor(readCount(isObject(raw.base) ? raw.base.slots : 0)));
  if (slots > r.base.slots) {
    const refund = CONFIG.base.slots.prices.slice(r.base.slots, slots).reduce((sum, price) => sum + price, 0);
    r.credits = add(r.credits, refund);
  }
  if (raw.version !== SAVE_VERSION) {
    for (const [id, progress] of Object.entries(r.levelProgress)) {
      // v1.8.0：历史进度每关只补最高档一次，低档同时结清。
      if (!levelIds.has(id) || progress < 2) continue;
      const tier = progress >= 3 ? 2 : 1;
      const key = awardKey(id, tier);
      // v1.8.0：另一份原文已经结清时，升级旧档也不能先补一次再去比较。
      if (paid?.has(key)) r.charRuns[key] = 2;
      if (Object.hasOwn(r.charRuns, key)) continue;
      if (tier === 2) r.charRuns[awardKey(id, 1)] ??= 2;
      const bonus = tier === 2 ? 300 : 150;
      // 钱包装不下时只保留重打资格。旧版写回后也不能提前补发。
      if (MAX_COUNT - r.credits < bonus) {
        r.charRuns[key] = 1;
        continue;
      }
      r.charRuns[key] = 2;
      r.credits = add(r.credits, bonus);
      r.totalCredits = add(r.totalCredits, bonus);
    }
  }
  return r;
}

// v1.8.0：旧文件的残片检查只用于导入，不参与本机主备选择。
function readFileRecords(raw: unknown, source: 'file' | 'historical' = 'file'): Records | null {
  if (!isObject(raw) || !validFields(raw, source)) return null;
  const r = loadFrom(raw);
  if (raw.version !== SAVE_VERSION && sameRecord(r, empty()) && !('bestTime' in raw && 'bestKills' in raw)) return null;
  return writableMaps(upgrade(raw, r));
}

// v1.8.0：旧页结算没有上限。只救完整 v3 的安全整数溢出，仍须通过全部字段检查。
// 文件按封顶前的原值验摘要。本机读取仍按主档优先。
function boundedLegacy(raw: unknown): Records | null {
  if (!isObject(raw) || raw.version !== 3 || !isObject(raw.charRuns) || Object.keys(empty()).some((key) => !(key in raw))) return null;
  const cap = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? Math.min(MAX_COUNT, v) : v;
  const bounded: Record<string, unknown> = { ...raw };
  for (const key of counters) bounded[key] = cap(raw[key]);
  return readFileRecords(bounded, 'historical');
}

// v1.8.0：保留旧版对记录的识别规则。仅五个容器类型不对时优先读另一份。
const RECORD_FIELDS = ['bestTime', 'bestKills', 'runs', 'evolutions', 'credits', 'base', 'evacs'] as const;
const mapFields = ['base', 'levelProgress', 'achievements', 'charRuns'] as const;

// v1.8.0：遮住 toString 的对象或过深的数组会让数值转换抛错。只在出错时逐项处理旧版实际读取的数值。
function loadLocalFields(raw: Record<string, unknown>): Records {
  try { return loadFrom(raw); }
  catch (error) {
    if (!(error instanceof TypeError || error instanceof RangeError)) throw error;
  }
  function recoverCounts(data: Record<string, unknown>, keys: readonly string[]): void {
    for (const key of keys) {
      const value = data[key];
      if (!value || typeof value !== 'object') continue;
      try { data[key] = readCount(value); }
      catch { data[key] = 0; }
    }
  }
  recoverCounts(raw, ['bestTime', ...counters]);
  for (const field of mapFields) {
    const map = raw[field];
    if (isObject(map)) recoverCounts(map, field === 'base' ? BASE_NODE_IDS : Object.keys(map).filter(validId));
  }
  return loadFrom(raw);
}

function parseRecords(data: unknown, recover = false) {
  if (!isObject(data) || !RECORD_FIELDS.some((key) => key in data)) return null;
  if (typeof data.version === 'number' && Number.isInteger(data.version) && data.version > SAVE_VERSION) return null;
  const raw = { ...data };
  for (const field of mapFields) {
    if (!(field in raw) || isObject(raw[field])) continue;
    if (!recover) return null;
    delete raw[field];
  }
  if ('evolutions' in raw && !Array.isArray(raw.evolutions) && !recover) return null;
  const r = loadLocalFields(raw);
  // v1.8.0：首奖也由旧版角色表读取。只补回被丢弃的已有凭据，不改变副本选择。
  // 保守补出的结清状态及取整前不准确的凭据不能用来证明刚写入成功或重新领奖。
  const unverified: string[] = [];
  if (isObject(raw.charRuns)) for (const [id, item] of Object.entries(raw.charRuns)) {
    if (!awardKeys.has(id)) continue;
    if (!Object.hasOwn(r.charRuns, id)) r.charRuns[id] = 2;
    const value = readCount(item);
    if (value !== 1 && value !== 2) unverified.push(id);
  }
  return { raw, records: r, unverified };
}

// v1.8.0：只按内容查缺项。余额会被消费，不能单独用来判定整档先后。历史键也逐个核对。
function hasExtra(main: Records, bak: Records): boolean {
  return regressed(main, bak) || main.credits > bak.credits || main.totalCredits > bak.totalCredits
    || main.bestTime > bak.bestTime || main.bestKills > bak.bestKills
    || main.evolutions.some(id => !bak.evolutions.includes(id))
    || Object.entries(main.achievements).some(([id, time]) => bak.achievements[id] !== time)
    || Object.entries(main.charRuns).some(([id, n]) => !Object.hasOwn(bak.charRuns, id) || n > bak.charRuns[id]!)
    || (main.daily !== undefined && main.daily !== bak.daily
      && (!validDay(main.daily) || !validDay(bak.daily) || main.daily > bak.daily));
}

type RawPair = { main: string | null; bak: string | null };
const CORRUPT_KEY = STORAGE_KEY + '.corrupt';
function unchanged(raw: RawPair): boolean {
  try { return localStorage.getItem(STORAGE_KEY) === raw.main && localStorage.getItem(BACKUP_KEY) === raw.bak; }
  catch { return false; }
}

// v1.8.0：留存必须逐字读回，且留存期间两份原文都不能变。
function archive(raw: RawPair, verifyOnly = false, main = raw.main): boolean {
  try {
    const text = JSON.stringify(raw);
    if (!verifyOnly) localStorage.setItem(CORRUPT_KEY, text);
    return localStorage.getItem(CORRUPT_KEY) === text && unchanged({ main, bak: raw.bak });
  } catch { return false; }
}

function readLocal(keepCorrupt = true, verify = false) {
  let readable = true;
  const future: Record<string, string> = {};
  function read(key: string) {
    let raw: string | null;
    try { raw = localStorage.getItem(key); }
    catch { readable = false; return { raw: null, data: null }; }
    let data: unknown;
    // v1.8.0：沿用旧版的普通解析，避免递归回调因无关字段过深而误判整档损坏。
    try { data = raw === null ? null : JSON.parse(raw); }
    catch { data = null; }
    // v1.8.0：保留已有的版本校验。不能把新版本原件当成坏档覆盖。
    if (raw && isObject(data) && typeof data.version === 'number' && Number.isInteger(data.version) && data.version > SAVE_VERSION) {
      future[key] = raw;
    }
    return { raw, data };
  }
  const main = read(STORAGE_KEY);
  const bak = read(BACKUP_KEY);
  const primary = parseRecords(main.data);
  const records = primary ?? parseRecords(bak.data);
  const raw = { main: main.raw, bak: bak.raw };
  const newer = Object.keys(future).length ? future : null;
  // v1.8.0：验收时留存受损凭据的原文，普通读档仍以所选副本为准。
  const damagedAward = verify && !!records?.unverified.length;
  if (keepCorrupt && readable && (!records || damagedAward) && !newer && (main.raw !== null || bak.raw !== null)) {
    if (!archive(raw)) readable = false;
  }
  // v1.8.0：仍优先用完整备档，抢救值不能作为写后验收的证据。先比较原始凭据，再比迁移后的进度。
  const rescued = primary ? null : parseRecords(main.data, true);
  const current = records ?? rescued ?? parseRecords(bak.data, true);
  const skipped = records && rescued ? rescued : null;
  let choice: Records | null = null;
  let paid: Set<string> | undefined;
  if (skipped && records) {
    const mainRecord = skipped.records;
    const backup = records.records;
    const extra = hasExtra(mainRecord, backup) || skipped.unverified.some(id => backup.charRuns[id] !== 2);
    paid = new Set([...skipped.unverified, ...records.unverified]);
    for (const id of awardKeys) {
      if (mainRecord.charRuns[id] === 2 || backup.charRuns[id] === 2) paid.add(id);
    }
    upgrade(skipped.raw, mainRecord, paid);
    upgrade(records.raw, backup, paid);
    if (extra || hasExtra(mainRecord, backup)) choice = mainRecord;
  } else if (current) upgrade(current.raw, current.records);
  const damaged = !current && main.raw !== null && bak.raw !== null;
  return { raw, skipped, choice, paid, damaged, records: current?.records ?? empty(), unverified: current?.unverified ?? [], found: !!records, readable,
    absent: main.raw === null && bak.raw === null, future: newer };
}

export function loadRecords(): Records {
  return readLocal().records;
}

// v1.8.0：菜单收到存储通知时只刷新画面，避免在另一页写入期间留存中间状态。
export function peekRecords(): Records {
  return readLocal(false).records;
}

export function hasFutureSave(): boolean {
  return !!readLocal(false).future;
}

// v1.8.0：仓库一次只读取得主备状态和新版原文，避免核对后再次取原文时拒读，误下普通空档。
export function readWarehouse() {
  const local = readLocal(false);
  if (!local.readable) return { kind: 'unavailable', damaged: null } as const;
  if (local.future) return { kind: 'future', raw: local.future } as const;
  if (!local.found && !local.absent) return { kind: 'unavailable', damaged: local.damaged && unchanged(local.raw) ? local.raw : null } as const;
  // 沿用导出时对异常难度奖凭据的处理，不能只靠画面上规整过的数值证明备份无误。
  const exportRecords = local.unverified.length ? writableMaps(local.records, local.unverified) : local.records;
  // v1.8.0：仓库只展示两种选择实际会写入的差异，避免误报会丢失已领凭据。
  const options = local.choice ? { main: recoveryRecord(local, 'main'), bak: recoveryRecord(local, 'bak') } : null;
  return { kind: 'ordinary', records: local.records, exportRecords, raw: local.raw, choice: local.choice, options } as const;
}

// v1.8.0：缺省和零档描述同一进度。导出、保存、回退和预览按照相同的关卡内容比较。
function clearedLevels(progress: Records['levelProgress']): Records['levelProgress'] {
  return Object.fromEntries(Object.entries(progress).filter(([, tier]) => tier > 0));
}

export function sameRecord(a: Records, b: Records): boolean {
  return canonicalV2({ ...a, levelProgress: clearedLevels(a.levelProgress) })
    === canonicalV2({ ...b, levelProgress: clearedLevels(b.levelProgress) });
}

function sameProgress(a: Records, b: Records): boolean {
  const before = clearedLevels(a.levelProgress);
  const after = clearedLevels(b.levelProgress);
  return a.runs === b.runs && a.credits === b.credits
    && Object.keys(before).length === Object.keys(after).length
    && Object.entries(before).every(([id, tier]) => after[id] === tier);
}

// v1.8.0：写出时才套用计数上限。零局、零档省略，保留已解锁的成就和已结清的凭据。
function writableMaps(records: Records, unverified: readonly string[] = []): Records {
  const achievements = { ...records.achievements };
  const charRuns = { ...records.charRuns };
  for (const id of Object.keys(achievements)) if (achievements[id] === 0) achievements[id] = 1;
  for (const id of unverified) charRuns[id] = 2;
  for (const [id, n] of Object.entries(charRuns)) {
    if (n === 0) delete charRuns[id];
    else charRuns[id] = Math.min(MAX_COUNT, n);
  }
  const out = { ...records, achievements, charRuns, levelProgress: clearedLevels(records.levelProgress) };
  for (const key of counters) out[key] = Math.min(MAX_COUNT, out[key]);
  out.bestTime = Math.min(MAX_COUNT, out.bestTime);
  return out;
}

// v1.8.0：沿用 v1.7.13 的同步双写。失败的那份原样保留，主备可能不一致，之后仍优先读有效主档。
// 不回滚也不删除。多个标签页或新旧版本共用这两个键，读回只能确认当时的结果，不能保证并发一致性。
function persist(records: Records, local: ReturnType<typeof readLocal>, archived = false): { status: 'confirmed' | 'uncertain' | 'failed'; actual: Records | null } {
  if (!validFields({ ...records }, 'normalized')) return { status: 'failed', actual: null };
  // v1.8.0：即使主档是备档的子集，也要先留下可核对的原件。
  if (local.choice || (local.skipped && !archive(local.raw, archived))) return { status: 'failed', actual: null };
  const json = JSON.stringify(records);
  let wrote = false;
  for (const key of [STORAGE_KEY, BACKUP_KEY]) {
    if (key === BACKUP_KEY && local.skipped && !archive(local.raw, true, wrote ? json : local.raw.main)) {
      return { status: wrote ? 'uncertain' : 'failed', actual: null };
    }
    try {
      localStorage.setItem(key, json);
      wrote = true;
    } catch { /* 另一份仍要独立尝试 */ }
  }
  if (!wrote) return { status: 'failed', actual: null };
  // v1.8.0：四条写入路径统一验收整份规整后的记录。只要写成过一份，就不能再次累计本局。
  const after = readLocal(true, true);
  const actual = after.readable && after.found && !after.choice && !after.unverified.length && !after.future ? after.records : null;
  return { status: actual && sameRecord(actual, records) ? 'confirmed' : 'uncertain', actual };
}

// v1.8.0：损坏现场没有可用的导入前记录，保留两份原串，不用空记录覆盖上一次导入前快照。
export function prepareRecovery(raw: RawPair): boolean {
  const local = readLocal(false);
  return local.readable && !local.future && local.damaged && local.raw.main === raw.main && local.raw.bak === raw.bak
    && unchanged(raw) && archive(raw);
}

// v1.8.0：保留实际结清凭据。不能把另一份在内存中刚算出的历史补奖当成已领。
function keepPayments(records: Records, local: ReturnType<typeof readLocal>): void {
  if (!local.choice || !local.paid) return;
  for (const id of local.paid) records.charRuns[id] = 2;
  for (const day of [local.choice.daily, local.records.daily]) {
    if (validDay(day) && (!records.daily || records.daily < day)) records.daily = day;
  }
}

// v1.8.0：预览与落盘沿用同一份选档规则。两处都在核实存在冲突后才取主档。
function recoveryRecord(local: ReturnType<typeof readLocal>, choice: 'main' | 'bak'): Records {
  const records = choice === 'main' ? writableMaps(local.choice!, local.skipped?.unverified)
    : writableMaps(local.records, local.unverified);
  keepPayments(records, local);
  return records;
}

// v1.8.0：专用确认只认原来的两份原文。先写主档再核对，失败时只撤回仍是自己写下的内容。
export function resolveDamage(raw: RawPair, choice: 'main' | 'bak' | ImportPreview): boolean {
  const local = readLocal(false);
  if (!local.readable || local.future || raw.main === null || raw.bak === null
    || local.raw.main !== raw.main || local.raw.bak !== raw.bak) return false;
  let records: Records;
  if (typeof choice === 'string') {
    if (!local.choice) return false;
    if (!archive(raw)) return false;
    records = recoveryRecord(local, choice);
  } else {
    if (!local.damaged || choice.future || !archive(raw, true)) return false;
    records = choice.records;
  }
  if (!validFields({ ...records }, 'normalized')) return false;
  const text = JSON.stringify(records);
  const written: [string, string][] = [];
  try {
    localStorage.setItem(STORAGE_KEY, text);
    written.push([STORAGE_KEY, raw.main]);
    if (archive(raw, true, text)) {
      localStorage.setItem(BACKUP_KEY, text);
      written.push([BACKUP_KEY, raw.bak]);
      if (unchanged({ main: text, bak: text })) return true;
    }
  } catch { /* 下面仅在原文仍能核实时撤回 */ }
  for (const [key, before] of written) {
    try {
      if (localStorage.getItem(key) === text) localStorage.setItem(key, before);
    } catch { /* 无法重读或撤回时，原件仍保存在损坏留存里 */ }
  }
  return false;
}

/** 把任意值规整为现行武器 id；无法识别时返回 null */
export function normalizeWeaponId(raw: unknown): WeaponId | null {
  if (typeof raw !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(LEGACY_WEAPON_IDS, raw)) return LEGACY_WEAPON_IDS[raw] ?? null;
  return Object.prototype.hasOwnProperty.call(WEAPON_DEFS, raw) ? (raw as WeaponId) : null;
}

/** 读取进化列表：只保留合法的进化 id（手写进化与已注册目录超构进化），去重 */
function readEvolutions(raw: unknown): WeaponId[] {
  if (!Array.isArray(raw)) return [];
  const out: WeaponId[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if ((EVOLVED_WEAPON_IDS.has(item) || (item.startsWith('evo:') && !!CATALOG_MAP.get(item.slice(4)))) && !out.includes(item)) {
      out.push(item);
    }
  }
  return out;
}

void isEvolvedWeaponId;

/** 某角色完成局数 +1 */
function addCharRun(prev: Record<string, number>, id: string | undefined): Record<string, number> {
  if (!id) return { ...prev };
  return { ...prev, [id]: add(prev[id] ?? 0, 1) };
}

/** 本地日期（YYYY-MM-DD） */
function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// v1.8.0：保留本局统计，重试不再使用上一次算出的累计量和余额。
type RunStats = Partial<AchievementStats> & { levelClear?: { levelId: string; tier: number } };
interface RunInput {
  time: number;
  kills: number;
  weaponIds: readonly WeaponId[];
  credits: number;
  evacuated: boolean;
  bossesKilled: number;
  run: RunStats;
}

export interface RunSubmitResult {
  input: RunInput;
  // v1.8.0：开局进度只用于结算和重试时的回退检查，不写入存档。
  opening: Records;
  status: 'confirmed' | 'failed' | 'regressed' | 'future' | 'unreadable' | 'uncertain' | 'choice';
  firstClear: boolean;
  tierBonus: number;
  tierDeferred: boolean;
  records: Records;
  newBestTime: boolean;
  newBestKills: boolean;
  /** v1.7.8：含保底、不含成就；成就另由 achievementCredits 返回 */
  creditsGained: number;
  /** v1.7.8：对局、关主、每日的实际入账分项，只随本次结算返回 */
  credits: number;
  bossBonus: number;
  daily: number;
  /** 不含保底的应得 */
  earned: number;
  /** 保底补足 */
  guarantee: number;
  /** 本局击败的 Boss 数 */
  bossesKilled: number;
  /** 入场余额（结算页三行用） */
  balanceBefore: number;
  /** 是否已按启动时的路径读回本次结果 */
  saved: boolean;
  /** v1.0.8：本局新解锁的成就（按达成顺序）及其信用点奖励 */
  newAchievements: AchievementId[];
  achievementCredits: number;
}

// v1.8.0：结算与购买都按钱包实收累计，成就本身带来的收入也可能触发下一档。
function grantAchievements(records: Records, run: Partial<AchievementStats>): { ids: AchievementId[]; credits: number } {
  const baseLevels = BASE_NODE_IDS.reduce((a, id) => a + (records.base[id] ?? 0), 0);
  const stats: AchievementStats = {
    time: 0, kills: 0, evacuated: false, bossesKilled: 0,
    weaponCount: run.weaponCount ?? 0, maxedWeapons: run.maxedWeapons ?? 0, evolvedThisRun: run.evolvedThisRun ?? false,
    damageTaken: run.damageTaken ?? 1, characterId: run.characterId ?? '',
    ...run,
    // 基地、累计量、历史解锁一律取本次结算的 records，不被局内快照覆盖（Codex）
    totalKills: records.totalKills, totalBosses: records.totalBosses, totalCreditsEarned: records.totalCredits,
    runs: records.runs, charRuns: records.charRuns, baseLevels, baseMaxed: BASE_NODE_IDS.every((id) => (records.base[id] ?? 0) >= baseNodeMaxLevel(id)),
    evacs: records.evacs, evolutions: records.evolutions.length, levelProgress: records.levelProgress,
  };
  const before = records.credits;
  const ids: AchievementId[] = [];
  for (;;) {
    const next = checkAchievements({ ...stats, totalCreditsEarned: records.totalCredits }, new Set(Object.keys(records.achievements)));
    if (!next.length) break;
    for (const id of next) records.achievements[id] = Date.now();
    const reward = achievementReward(next);
    const received = Math.min(reward, MAX_COUNT - records.credits);
    records.credits += received;
    records.totalCredits = add(records.totalCredits, received);
    ids.push(...next);
  }
  return { ids, credits: records.credits - before };
}

// v1.8.0：逐关、逐项核对永久进度。消费会减少余额，成就时间也不表示解锁数量。
function regressed(start: Records, current: Records): boolean {
  return current.runs < start.runs
    || current.totalKills < start.totalKills
    || current.totalBosses < start.totalBosses
    || current.evacs < start.evacs
    || Object.entries(clearedLevels(start.levelProgress)).some(([id, tier]) => !Object.hasOwn(current.levelProgress, id) || (current.levelProgress[id] ?? 0) < tier)
    || Object.keys(start.achievements).some((id) => !Object.hasOwn(current.achievements, id))
    || BASE_NODE_IDS.some((id) => current.base[id] < start.base[id]);
}

/**
 * 提交一局结果。v1.0 信用点规则（Codex 设计）：
 *   应得 = 经验×0.5×倍率 + 存活秒 + Boss×70 + 合约
 *   有效局（存活 ≥60s 或击杀 ≥20）到账 = max(90, 应得)；非有效但正常战败 = max(20, 应得)
 */
export function submitRun(
  time: number,
  kills: number,
  weaponIds: readonly WeaponId[] = [],
  credits = 0,
  evacuated = false,
  bossesKilled = 0,
  /** v1.0.8：成就判定用的本局统计（缺省时只判定跨局类成就） */
  run: RunStats = {},
  opening?: Records,
): RunSubmitResult {
  const input = { time, kills, weaponIds: [...weaponIds], credits, evacuated, bossesKilled,
    run: { ...run, levelClear: run.levelClear && { ...run.levelClear } } };
  return settleRun(input, opening);
}

// v1.8.0：初次提交与重试都从读档开始，保留原开局基准。读取异常时不在空档或落后副本上结算。
function settleRun(input: RunInput, opening?: Records): RunSubmitResult {
  const { time, kills, weaponIds, credits, evacuated, bossesKilled, run } = input;
  const local = readLocal();
  if (!local.readable) {
    const records = opening ?? empty();
    return { input, opening: records, status: 'unreadable', saved: false, records,
      firstClear: false, tierBonus: 0, tierDeferred: false, newAchievements: [], achievementCredits: 0,
      newBestTime: false, newBestKills: false, creditsGained: 0, credits: 0, bossBonus: 0, daily: 0,
      earned: 0, guarantee: 0, bossesKilled, balanceBefore: records.credits };
  }
  // v1.8.0：先规整再结算，让画面、导出和双写使用同一份结果。
  // v1.8.0：待选择时只能导出本局，不能从旧备档再次领走已经结清的奖励。
  const prev = writableMaps(local.records, local.unverified);
  if (local.choice) {
    keepPayments(prev, local);
    Object.assign(prev.achievements, local.choice.achievements);
  }
  const today = todayKey();
  const levelProgress = { ...prev.levelProgress };
  const charRuns = addCharRun(prev.charRuns, run.characterId);
  let firstClear = false;
  let tierBonus = 0;
  let tierDeferred = false;
  // v1.8.0：按结算顺序分配剩余空间，所有来源只显示实际入账的部分。
  let room = MAX_COUNT - prev.credits;
  const receive = (amount: number): number => {
    const received = Math.min(room, amount);
    room -= received;
    return received;
  };
  const safeFloor = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
  const runCredits = receive(safeFloor(credits));
  const safeTime = safeFloor(time);
  const safeKills = safeFloor(kills);
  const safeBosses = safeFloor(bossesKilled);
  const bossBonus = receive(bossesKilled * CONFIG.credits.perBoss);
  const valid = time >= CONFIG.credits.validSeconds || kills >= CONFIG.credits.validKills;
  const floor = valid ? CONFIG.credits.guaranteeRun : CONFIG.credits.guaranteeShort;
  const daily = receive(valid && (prev.base.E8 ?? 0) > 0 && (prev.daily ?? '') < today ? 100 : 0);
  const guarantee = receive(Math.max(0, floor - runCredits - bossBonus - daily));
  const clear = run.levelClear;
  const level = clear && LEVELS.find((candidate) => candidate.id === clear.levelId);
  if (clear && level && bossesKilled >= level.bosses.length && Number.isInteger(clear.tier) && clear.tier >= 0 && clear.tier <= 2) {
    const { levelId, tier } = clear;
    const old = levelProgress[levelId] ?? 0;
    firstClear = old === 0;
    levelProgress[levelId] = Math.max(old, tier + 1);
    const key = awardKey(levelId, tier);
    if (tier > 0 && charRuns[key] !== 2) {
      const bonus = tier === 1 ? 150 : 300;
      if (room >= bonus) {
        tierBonus = receive(bonus);
        charRuns[key] = 2;
      } else {
        charRuns[key] = 1;
        tierDeferred = true;
      }
    }
  }
  const earned = runCredits + bossBonus + daily + tierBonus;
  const gained = earned + guarantee;
  const records: Records = {
    version: SAVE_VERSION,
    ...(daily > 0 ? { daily: today } : prev.daily ? { daily: prev.daily } : {}),
    bestTime: Math.max(prev.bestTime, safeTime),
    bestKills: Math.max(prev.bestKills, safeKills),
    runs: add(prev.runs, 1),
    evolutions: readEvolutions([...prev.evolutions, ...weaponIds]),
    credits: prev.credits + gained,
    base: prev.base,
    evacs: add(prev.evacs, evacuated ? 1 : 0),
    achievements: { ...prev.achievements },
    totalKills: add(prev.totalKills, safeKills),
    totalBosses: add(prev.totalBosses, safeBosses),
    totalCredits: add(prev.totalCredits, gained),
    charRuns,
    levelProgress,
  };
  // 成就：用「本局结束后的累计值」判定，达成的立即发信用点
  const { ids: newIds, credits: achievementCredits } = grantAchievements(records, { ...run, time, kills, evacuated, bossesKilled });
  const status = local.future ? 'future' : local.choice ? 'choice'
    : opening && regressed(opening, local.records) ? 'regressed' : persist(records, local).status;
  return {
    input, opening: opening ?? prev, status, saved: status === 'confirmed',
    firstClear, tierBonus, tierDeferred, records,
    newAchievements: newIds, achievementCredits,
    newBestTime: time > prev.bestTime,
    newBestKills: kills > prev.bestKills,
    creditsGained: gained, credits: runCredits, bossBonus, daily, earned, guarantee,
    bossesKilled, balanceBefore: prev.credits,
  };
}

// v1.8.0：已有一份写成但未核实时只可导出。重试读不到时，保留此前可供导出的完整结果。
export function retrySave(result: RunSubmitResult): void {
  if (result.saved || result.status === 'uncertain') return;
  const next = settleRun(result.input, result.opening);
  if (next.status === 'unreadable' && result.status !== 'unreadable') result.status = 'failed';
  else Object.assign(result, next);
}

// v1.8.0：基地核对期间只读。主备读取异常或没有可用记录时不能重新开放购买。
export function readBaseRecords(allowEmpty = false): Records | null {
  const local = readLocal(false);
  // v1.8.0：报价与仓库入口可以识别确实为空的本机，写后核对仍必须读到有效副本。
  return local.readable && !local.future && (local.found || (allowEmpty && local.absent)) ? local.records : null;
}

// v1.8.0：普通拒绝返回 null。无法确认读写结果或画面报价已过期时，统一返回 undefined，先核对再买。
export function purchaseBaseNode(id: BaseNodeId, quotedLevel?: number, quote?: Records): Records | null | undefined {
  // v1.8.0：带报价时先只读，连受损原文也不写。用真正参与扣款的记录核对，不能沿用派发时的读数。
  const local = readLocal(quote === undefined);
  if (local.future || !local.readable || local.choice) return undefined;
  if (quote && ((!local.found && !local.absent) || !sameRecord(quote, local.records))) return undefined;
  // v1.8.0：购买也会判成就，沿用结算的零值处理。
  const prev = writableMaps(local.records, local.unverified);
  const lv = prev.base[id];
  if (quotedLevel !== undefined && quotedLevel !== lv) return undefined;
  const price = baseNodePrice(id, lv);
  if (price === null || prev.credits < price || !basePrereqMet(id, prev.base)) return null;
  const records = { ...prev, credits: prev.credits - price,
    achievements: { ...prev.achievements }, base: { ...prev.base, [id]: lv + 1 } };
  grantAchievements(records, {});
  const { status, actual } = persist(records, local);
  if (status === 'confirmed') return actual;
  return undefined;
}

// ───────────────────────── v1.0 导出 / 导入（换网址、换手机） ─────────────────────────

/** 导出文件结构：摘要 = 各字段规范化拼接的 SHA-256（防文件损坏，不是反作弊） */
export interface ExportFile {
  app: 'ember-swarm';
  version: typeof EXPORT_VERSION;
  exportedAt: string;
  records: Records;
  digest: string;
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** v1 导出摘要（v1.0.7 及之前的导出文件用这个；不能改，否则旧文件验不过） */
function canonicalV1(r: Records): string {
  return [r.version, r.bestTime, r.bestKills, r.runs, r.credits, r.evacs, [...r.evolutions].sort().join(','), JSON.stringify(r.base, Object.keys(r.base).sort())].join('|');
}

/** v2 导出摘要（v1.0.8 起）：在 v1 基础上追加成就 / 累计统计 / 角色局数，键排序保证稳定 */
function canonicalV2(r: Records, withLevels = true): string {
  const ids = Object.keys(r.achievements).sort();
  const ach = ids.map((k) => `${k}=${Math.floor(r.achievements[k] ?? 0)}`).join(',');
  const chars = Object.keys(r.charRuns).sort().map((k) => `${k}=${Math.floor(r.charRuns[k] ?? 0)}`).join(',');
  const lv = Object.keys(r.levelProgress).sort().map((k) => `${k}=${Math.floor(r.levelProgress[k] ?? 0)}`).join(',');
  return `${canonicalV1(r)}|${r.daily ?? ''}|${r.totalKills}|${r.totalBosses}|${r.totalCredits}|${ach}|${chars}${withLevels ? '|' + lv : ''}`;
}

// v1.8.0：旧版验摘要前把版本号写成 3。文件使用双方共有的第三版字段，仍用第十一版文件标明已结算。
export async function exportSave(current?: Records): Promise<ExportFile> {
  return buildExport(current, sha256);
}

async function buildExport(current: Records | undefined, digest: typeof sha256): Promise<ExportFile> {
  const { records: source, unverified } = current ? { records: current, unverified: [] } : readLocal();
  // v1.8.0：本机兼容旧版小数和日期字符串，文件仍只接受整数击杀和有效日期。
  const records = { ...writableMaps(source, unverified), version: 3 };
  records.bestKills = Math.floor(records.bestKills);
  if (!validDay(records.daily)) delete records.daily;
  return { app: 'ember-swarm', version: EXPORT_VERSION, exportedAt: new Date().toISOString(), records, digest: await digest(canonicalV2(records)) };
}

// v1.8.0：只按现有关卡的顺序提示缺口。历史键不代表下一关，零档位不算通关，不补写进度。
function levelGaps(records: Records): string[] {
  const cleared = LEVELS.map(level => (records.levelProgress[level.id] ?? 0) > 0);
  const last = cleared.lastIndexOf(true);
  // v1.8.0：连续缺关用区间。25 关最分散时用半角分隔，窄屏也能列全。
  const missing: string[] = [];
  for (let i = 0; i < last; i++) {
    if (cleared[i]) continue;
    const start = i;
    while (i + 1 < last && !cleared[i + 1]) i++;
    missing.push(start === i ? String(i + 1) : `${start + 1}-${i + 1}`);
  }
  if (!missing.length) return [];
  const reached = `通到第 ${last + 1} 关，`;
  return missing.length === 1 ? [`${reached}第 ${missing[0]} 关没有通关记录`]
    : [reached + '以下关卡没有通关记录', missing.join(',')];
}

export type ImportPreview = {
  gaps: string[];
  ok: true;
  records: Records;
  current: Records;
  future: boolean;
  same: boolean;
  before: number;
  after: number;
  diff: { levels: [number, number]; achievements: [number, number]; credits: [number, number]; runs: [number, number] };
};
export type ImportResult = ImportPreview
  | { ok: false; reason: 'too_large' | 'read_failed' | 'bad_json' | 'bad_format' | 'bad_digest' | 'bad_values' };

function preview(records: Records, future: boolean, current: Records): ImportPreview {
  const cleared = (r: Records): number => Object.values(r.levelProgress).filter((v) => v > 0).length;
  return { ok: true, records, current, future, gaps: levelGaps(records), before: current.credits, after: records.credits,
    same: !future && sameRecord(records, current),
    diff: {
      levels: [cleared(current), cleared(records)],
      achievements: [Object.keys(current.achievements).length, Object.keys(records.achievements).length],
      credits: [current.credits, records.credits], runs: [current.runs, records.runs],
    },
  };
}

// v1.8.0：先看字节数再读文件，避免大文件占满内存。
const MAX_BYTES = 5 * 1024 * 1024;
export async function readImportFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_BYTES) return { ok: false, reason: 'too_large' };
  // v1.8.0：选择后文件可能已移走或失去权限，和文件内容校验失败分开提示。
  let text: string;
  try { text = await file.text(); }
  catch { return { ok: false, reason: 'read_failed' }; }
  return importSave(text);
}

export async function importSave(text: string): Promise<ImportResult> {
  const result = await validateFile(text);
  if (!result.ok) return result;
  const local = readLocal(false);
  if (!local.readable) return { ok: false, reason: 'read_failed' };
  return preview(result.records, result.future, local.records);
}

// v1.8.0：导入和下载共用字节上限、原始字段与摘要校验。校验本身不读取或写入存档。
async function validateFile(text: string, digest = sha256): Promise<Exclude<ImportResult, ImportPreview> | Pick<ImportPreview, 'ok' | 'records' | 'future'>> {
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) return { ok: false, reason: 'too_large' };
  let file: unknown;
  try { file = JSON.parse(text); }
  catch { return { ok: false, reason: 'bad_json' }; }
  if (!isObject(file) || file.app !== 'ember-swarm' || !isObject(file.records)) return { ok: false, reason: 'bad_format' };
  const raw = file.records;
  const format = file.version === undefined ? 1 : file.version;
  const version = raw.version === undefined ? 1 : raw.version;
  if (!count(format) || !format || !count(version) || !version || !Object.keys(raw).length) return { ok: false, reason: 'bad_format' };
  if (format > EXPORT_VERSION || version > SAVE_VERSION) {
    // 未知版本仅展示认识的统计，不按旧规则退款或导入。
    const info = empty();
    for (const key of counters) if (count(raw[key])) info[key] = raw[key];
    if (isObject(raw.levelProgress)) for (const [id, v] of Object.entries(raw.levelProgress)) {
      if (levelIds.has(id) && count(v)) info.levelProgress[id] = v;
    }
    if (isObject(raw.achievements)) for (const id of Object.keys(raw.achievements)) {
      if (ACHIEVEMENT_BY_ID.has(id)) info.achievements[id] = 1;
    }
    return { ok: true, records: info, future: true };
  }
  // v1.8.0：格式一没有完整摘要，预览前拒绝会被悄悄丢弃的零项和未知进化。
  if (format === 1) {
    for (const map of [raw.charRuns, raw.levelProgress]) {
      if (isObject(map) && Object.values(map).includes(0)) return { ok: false, reason: 'bad_values' };
    }
    if (Array.isArray(raw.evolutions) && raw.evolutions.some((item) => !readEvolutions([item]).length)) {
      return { ok: false, reason: 'bad_values' };
    }
  }
  // 旧导出按当时已有的核心字段验收，允许缺失后来才有的字段。
  if (version >= 2 && !Array.isArray(raw.evolutions)) return { ok: false, reason: 'bad_values' };
  if (version >= 3 && !isObject(raw.base)) return { ok: false, reason: 'bad_values' };
  // v1.8.0：允许旧客户端误写的第四档先参与原始摘要核验，仅带关卡的旧摘要通过后可规整。
  const historical = version === 3 && format === 10 && typeof file.digest === 'string';
  // v1.8.0：本版导出已包含退款与补奖。兼容先前版本号为 4 的文件，按文件原版本号验摘要。
  const compatible = format === EXPORT_VERSION && version === 3;
  const rec = readFileRecords(compatible ? { ...raw, version: SAVE_VERSION } : raw, historical ? 'historical' : 'file')
    ?? (historical ? boundedLegacy(raw) : null);
  if (!rec || (format === EXPORT_VERSION && !compatible && version !== SAVE_VERSION)) return { ok: false, reason: 'bad_values' };
  if (version === SAVE_VERSION || format >= 10 || 'digest' in file) {
    if (typeof file.digest !== 'string') return { ok: false, reason: 'bad_digest' };
    if (version === SAVE_VERSION || compatible) {
      if (file.digest !== await digest(canonicalV2({ ...rec, version }))) return { ok: false, reason: 'bad_digest' };
    } else {
      // v1.8.0：按原始版本、原始背包和余额验旧摘要，避免退款改变验算结果。
      // v1.0.0 的基地只有三项，v1.0.8 的摘要尚无关卡字段。按文件当年的键集合验算。
      const old = { ...empty(), ...raw, version } as Records;
      if (file.digest !== await digest(canonicalV2(old, 'levelProgress' in raw))) {
        if (Object.values(old.levelProgress).some((tier) => tier > 3) || file.digest !== await digest(canonicalV1(old))) return { ok: false, reason: 'bad_digest' };
        // v1.8.0：当年的摘要未含 daily，保留已验证的合法日期，避免当天再次发放周转金。
        const legacy = readFileRecords({ version, ...(old.daily ? { daily: old.daily } : {}), bestTime: old.bestTime, bestKills: old.bestKills, runs: old.runs,
          credits: old.credits, evacs: old.evacs, evolutions: old.evolutions, base: old.base });
        return legacy ? { ok: true, records: legacy, future: false } : { ok: false, reason: 'bad_values' };
      }
    }
  }
  return { ok: true, records: rec, future: false };
}

// v1.8.0：预览过期时先重看差额。导入前备份须能原样读回，替换后再核对整份进度。
export function applyImport(pending: ImportPreview): 'confirmed' | 'failed' | 'backup' | 'future' | ImportPreview {
  if (pending.future) return 'failed';
  const local = readLocal(false);
  if (local.future) return 'future';
  if (!local.readable || local.choice || (!local.found && !local.absent)) return 'backup';
  if (!sameProgress(pending.current, local.records)) return preview(pending.records, false, local.records);
  // v1.8.0：留存失败也不能动上次的导入前快照。真正替换前再核对一次。
  if (local.skipped && !archive(local.raw)) return 'backup';
  const before = JSON.stringify(local.records);
  try {
    localStorage.setItem(PRE_IMPORT_KEY, before);
    if (localStorage.getItem(PRE_IMPORT_KEY) !== before) return 'backup';
  } catch { return 'backup'; }
  if (!unchanged(local.raw)) return 'backup';
  return persist(pending.records, local, true).status === 'confirmed' ? 'confirmed' : 'failed';
}

// v1.8.0：按实际下载的排版验文件。不能迁移时只交付原文，文件名与内容都标明用途。
export const ARCHIVE_ONLY = '仅供留存、本版不能导入';
export async function prepareBackup(records: Records, raw?: RawPair) {
  // v1.8.0：仅本次下载复用相同内容的摘要。回读规整结果不同就重新计算，导入外部文件不共享。
  const hashes = new Map<string, Promise<string>>();
  const digest = (content: string) => {
    const hash = hashes.get(content) ?? sha256(content);
    hashes.set(content, hash);
    return hash;
  };
  try {
    const file = await buildExport(records, digest);
    const text = JSON.stringify(file, null, 2);
    const result = await validateFile(text, digest);
    if (result.ok && !result.future && sameRecord({ ...file.records, version: SAVE_VERSION }, result.records)) {
      return { records: file.records, usable: true, text };
    }
  } catch { /* 摘要计算失败时也只留原文 */ }
  return { records, usable: false, text: JSON.stringify({ 说明: ARCHIVE_ONLY, ...(raw ?? { run: records }) }, null, 2) };
}

// v1.8.0：下载请求不代表文件已经到手。只有玩家确认后才记住关闭首通提醒的选择。
export const BACKUP_FOUND = 'ember-swarm.backup.exported';
// v1.8.0：本次写入可能失败，也可能已经写入却无法读回。以实际标记为准，不能撤销先前的选择。
export const BACKUP_ERRORS = {
  failed: '没能记住选择，首通时仍会提醒',
  unknown: '无法核实提醒设置，请再试一次',
};
export function confirmBackupFound(): 'confirmed' | keyof typeof BACKUP_ERRORS {
  try { localStorage.setItem(BACKUP_FOUND, '1'); }
  catch { /* 可能已有关闭标记，仍要核对 */ }
  try {
    return localStorage.getItem(BACKUP_FOUND) === '1' ? 'confirmed' : 'failed';
  } catch { return 'unknown'; }
}

export function downloadReceipt(filename: string, records: Records) {
  return {
    filename, gaps: levelGaps(records),
    lines: ['已请求下载，请在下载列表里找', filename, '传到新设备后，点「导入备份」'],
    hint: '点「我已找到文件」可关闭首通备份提醒',
  };
}
export type DownloadReceipt = ReturnType<typeof downloadReceipt>;

export function downloadText(text: string, usable = true): string {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `embersave-${usable ? '' : ARCHIVE_ONLY + '-'}${new Date().toISOString().slice(0, 10)}.json`;
  try {
    document.body.appendChild(a);
    a.click();
    return a.download;
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** 下载导出文件（浏览器） */
export async function downloadSave(records?: Records, onReady?: (receipt: DownloadReceipt) => void): Promise<boolean> {
  let file: Awaited<ReturnType<typeof prepareBackup>>;
  if (!records) {
    const current = readWarehouse();
    if (current.kind === 'unavailable') throw Error('读不到存档');
    if (current.kind === 'ordinary' && current.choice) throw Error('请先选择存档');
    if (current.kind === 'future') {
      downloadText(JSON.stringify(current.raw, null, 2), false);
      return false;
    }
    file = await prepareBackup(current.exportRecords, current.raw);
    if (!unchanged(current.raw)) throw Error('存档已变');
  } else file = await prepareBackup(records);
  const filename = downloadText(file.text, file.usable);
  if (file.usable) onReady?.(downloadReceipt(filename, file.records));
  return file.usable;
}

/** 从本地文件系统选择 .json 导入（浏览器） */
export function pickAndImportSave(onResult: (r: ImportResult) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      onResult(await readImportFile(f));
    } catch { onResult({ ok: false, reason: 'bad_format' }); }
  };
  input.click();
}
