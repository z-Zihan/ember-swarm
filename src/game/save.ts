/**
 * 本地存档（最佳记录）。
 * 目前使用 localStorage，后续接入 Steam Cloud 时只需替换这里的读写实现。
 *
 * 版本说明（存储键保持不变，旧档可直接读入）：
 * - v1：bestTime / bestKills / runs（无 version 字段）
 * - v2：新增 version 与 evolutions（历史上解锁过的进化武器 id）
 * - v3：新增 credits（跨局信用点）与 base（基地改装树各节点等级）；v2 档缺失时默认 0
 * - v3（v0.6 追加，版本号不变）：新增 evacs（撤离成功次数）；旧档缺失 / 非法时回落 0
 * 读档时对每个字段做容错，未知/非法的武器 id 会被映射或丢弃，绝不抛错。
 */
import { BASE_NODE_IDS, baseNodeMaxLevel, baseNodePrice, emptyBaseLevels, type BaseLevels, type BaseNodeId } from '../systems/BaseTree';
import { WEAPON_DEFS } from '../weapons/registry';
import { EVOLVED_WEAPON_IDS, type WeaponId } from '../weapons/Weapon';

const STORAGE_KEY = 'ember-swarm.records.v1';
const SAVE_VERSION = 3;

/**
 * 旧 / 别名武器 id → 现行 id。
 * 改名或合并武器时在此登记，读档时自动迁移；映射为 null 表示该 id 已废弃、直接丢弃。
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
}

function empty(): Records {
  return { version: SAVE_VERSION, bestTime: 0, bestKills: 0, runs: 0, evolutions: [], credits: 0, base: emptyBaseLevels(), evacs: 0 };
}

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

/** 写入存档；隐私模式 / 配额满等情况下写入失败，忽略即可 */
function persist(records: Records): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // 忽略
  }
}

/** 把任意值规整为现行武器 id；无法识别时返回 null */
export function normalizeWeaponId(raw: unknown): WeaponId | null {
  if (typeof raw !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(LEGACY_WEAPON_IDS, raw)) return LEGACY_WEAPON_IDS[raw] ?? null;
  return Object.prototype.hasOwnProperty.call(WEAPON_DEFS, raw) ? (raw as WeaponId) : null;
}

/** 读取进化列表：只保留合法的进化 id，去重 */
function readEvolutions(raw: unknown): WeaponId[] {
  if (!Array.isArray(raw)) return [];
  const out: WeaponId[] = [];
  for (const item of raw) {
    const id = normalizeWeaponId(item);
    if (id && EVOLVED_WEAPON_IDS.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

export function loadRecords(): Records {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty();
    const data = JSON.parse(raw) as Partial<Record<keyof Records, unknown>> | null;
    if (!data || typeof data !== 'object') return empty();
    return {
      version: SAVE_VERSION,
      bestTime: readCount(data.bestTime),
      bestKills: readCount(data.bestKills),
      runs: Math.floor(readCount(data.runs)),
      // v1 存档没有该字段，readEvolutions 返回空数组
      evolutions: readEvolutions(data.evolutions),
      // v1 / v2 存档没有以下字段，回落 0
      credits: Math.floor(readCount(data.credits)),
      base: readBase(data.base),
      // v0.6 之前的存档没有该字段，回落 0
      evacs: Math.floor(readCount(data.evacs)),
    };
  } catch {
    return empty();
  }
}

export interface RunSubmitResult {
  records: Records;
  newBestTime: boolean;
  newBestKills: boolean;
  /** 本局入账的信用点 */
  creditsGained: number;
}

/**
 * 提交一局结果（含本局持有的武器 id，用于记录解锁过的进化；credits 为本局结算的信用点；
 * evacuated 为本局是否撤离成功），返回更新后的记录以及是否破纪录
 */
export function submitRun(
  time: number,
  kills: number,
  weaponIds: readonly WeaponId[] = [],
  credits = 0,
  evacuated = false,
): RunSubmitResult {
  const prev = loadRecords();
  const gained = Math.floor(readCount(credits));
  const records: Records = {
    version: SAVE_VERSION,
    bestTime: Math.max(prev.bestTime, time),
    bestKills: Math.max(prev.bestKills, kills),
    runs: prev.runs + 1,
    evolutions: readEvolutions([...prev.evolutions, ...weaponIds]),
    credits: prev.credits + gained,
    base: prev.base,
    evacs: prev.evacs + (evacuated ? 1 : 0),
  };
  persist(records);
  return {
    records,
    newBestTime: time > prev.bestTime,
    newBestKills: kills > prev.bestKills,
    creditsGained: gained,
  };
}

/** 基地节点升级：成功返回更新后的记录；已满级或信用点不足返回 null（存档不变） */
export function purchaseBaseNode(id: BaseNodeId): Records | null {
  const prev = loadRecords();
  const lv = prev.base[id];
  const price = baseNodePrice(id, lv);
  if (price === null || prev.credits < price) return null;
  const records: Records = { ...prev, credits: prev.credits - price, base: { ...prev.base, [id]: lv + 1 } };
  persist(records);
  return records;
}
