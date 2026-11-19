/**
 * 本地存档（最佳记录）。
 * 目前使用 localStorage，后续接入 Steam Cloud 时只需替换这里的读写实现。
 *
 * 版本说明（存储键保持不变，旧档可直接读入）：
 * - v1：bestTime / bestKills / runs（无 version 字段）
 * - v2：新增 version 与 evolutions（历史上解锁过的进化武器 id）
 * 读档时对每个字段做容错，未知/非法的武器 id 会被映射或丢弃，绝不抛错。
 */
import { WEAPON_DEFS } from '../weapons/registry';
import { EVOLVED_WEAPON_IDS, type WeaponId } from '../weapons/Weapon';

const STORAGE_KEY = 'ember-swarm.records.v1';
const SAVE_VERSION = 2;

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
}

function empty(): Records {
  return { version: SAVE_VERSION, bestTime: 0, bestKills: 0, runs: 0, evolutions: [] };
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
      bestTime: Number(data.bestTime) || 0,
      bestKills: Number(data.bestKills) || 0,
      runs: Number(data.runs) || 0,
      // v1 存档没有该字段，readEvolutions 返回空数组
      evolutions: readEvolutions(data.evolutions),
    };
  } catch {
    return empty();
  }
}

export interface RunSubmitResult {
  records: Records;
  newBestTime: boolean;
  newBestKills: boolean;
}

/** 提交一局结果（含本局持有的武器 id，用于记录解锁过的进化），返回更新后的记录以及是否破纪录 */
export function submitRun(time: number, kills: number, weaponIds: readonly WeaponId[] = []): RunSubmitResult {
  const prev = loadRecords();
  const records: Records = {
    version: SAVE_VERSION,
    bestTime: Math.max(prev.bestTime, time),
    bestKills: Math.max(prev.bestKills, kills),
    runs: prev.runs + 1,
    evolutions: readEvolutions([...prev.evolutions, ...weaponIds]),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // 隐私模式等情况下写入失败，忽略即可
  }
  return {
    records,
    newBestTime: time > prev.bestTime,
    newBestKills: kills > prev.bestKills,
  };
}
