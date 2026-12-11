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
import { CONFIG } from './config';
import { BASE_NODE_IDS, baseNodeMaxLevel, baseNodePrice, basePrereqMet, emptyBaseLevels, type BaseLevels, type BaseNodeId } from '../systems/BaseTree';
import { WEAPON_DEFS } from '../weapons/registry';
import { EVOLVED_WEAPON_IDS, type WeaponId } from '../weapons/Weapon';
import { achievementReward, checkAchievements, type AchievementId, type AchievementStats } from '../systems/Achievements';

const STORAGE_KEY = 'ember-swarm.records.v1';
const SAVE_VERSION = 3;
/** 导出文件格式版本 */
const EXPORT_VERSION = 10;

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
  /** E8 周转金：上次领取每日首场奖励的日期（YYYY-MM-DD，本地时区）；旧档缺失 */
  daily?: string;
  // ── v1.0.8 成就系统（旧档缺失时全部回落 0 / 空） ──
  /** 已解锁的成就 → 解锁时间戳（ms） */
  achievements: Record<string, number>;
  /** 累计击杀（跨局） */
  totalKills: number;
  /** 累计击败 Boss（跨局） */
  totalBosses: number;
  /** 累计获得的信用点（跨局，不含成就奖励） */
  totalCredits: number;
  /** 每个角色完成的局数 */
  charRuns: Record<string, number>;
  /** v1.1.0 关卡进度：关卡 id → 已通关的最高难度档（0/缺省 = 未通关，1 普通 / 2 困难 / 3 噩梦） */
  levelProgress: Record<string, number>;
}

function empty(): Records {
  return { version: SAVE_VERSION, bestTime: 0, bestKills: 0, runs: 0, evolutions: [], credits: 0, base: emptyBaseLevels(), evacs: 0, achievements: {}, totalKills: 0, totalBosses: 0, totalCredits: 0, charRuns: {}, levelProgress: {} };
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

const BACKUP_KEY = 'ember-swarm.records.v1.bak';
const CORRUPT_KEY = 'ember-swarm.records.v1.corrupt';
/** 读档时发现主备都坏：先把原始字符串留在这里，下一次 persist 时存到 .corrupt（不丢数据） */
let pendingCorrupt: string | null = null;

/** 已知字段名（"合法但空"的 {} 没有任何字段 → 视为损坏，回落备份） */
const RECORD_FIELDS = ['bestTime', 'bestKills', 'runs', 'evolutions', 'credits', 'base', 'evacs'] as const;

/** 把一段存档文本规整为记录；缺失/空对象/解析失败/非对象 → null */
function parseRecords(raw: string | null): Records | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (!RECORD_FIELDS.some((k) => k in d)) return null;
  return loadFrom(d);
}

/** 写入存档：双写（主 + 备份），任一成功即可；返回是否写成功（结算页据此提示"未保存"） */
function persist(records: Records): boolean {
  const json = JSON.stringify(records);
  let ok = false;
  // 主备双坏后恢复：覆盖前把原始数据留档，人工可找回
  if (pendingCorrupt) {
    try {
      localStorage.setItem(CORRUPT_KEY, pendingCorrupt);
    } catch {
      // 忽略
    }
    pendingCorrupt = null;
  }
  try {
    localStorage.setItem(STORAGE_KEY, json);
    ok = true;
  } catch {
    // 忽略
  }
  try {
    localStorage.setItem(BACKUP_KEY, json);
    ok = true;
  } catch {
    // 忽略
  }
  return ok;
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
  let main: string | null = null;
  let bak: string | null = null;
  try {
    main = localStorage.getItem(STORAGE_KEY);
  } catch {
    main = null;
  }
  try {
    bak = localStorage.getItem(BACKUP_KEY);
  } catch {
    bak = null;
  }
  // v1.0：主档损坏 / 缺失 / 空对象都回落备份（玩家反馈"打了几把信用点没留"）
  const a = parseRecords(main);
  if (a) return a;
  const b = parseRecords(bak);
  if (b) return b;
  // 主备都没救：有原始数据才留档（全新安装两者都为空不算损坏）
  if (main || bak) {
    pendingCorrupt = JSON.stringify({ savedAt: new Date().toISOString(), main, bak });
  }
  return empty();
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

/** 某角色完成局数 +1 */
function addCharRun(prev: Record<string, number>, id: string | undefined): Record<string, number> {
  if (!id) return { ...prev };
  return { ...prev, [id]: (prev[id] ?? 0) + 1 };
}

/** 本地日期（YYYY-MM-DD） */
function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface RunSubmitResult {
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
  /** 写盘是否成功（失败时结算页显示"未保存，请勿清除数据"） */
  saved: boolean;
  /** v1.0.8：本局新解锁的成就（按达成顺序）及其信用点奖励 */
  newAchievements: AchievementId[];
  achievementCredits: number;
}

/**
 * v1.0.8：成就判定 + 发奖（结算与基地购买共用）。就地修改 records，返回新解锁的 id 与奖励。
 * 时间戳是领奖凭证：同一次写入里完成「检查 → 记时间 → 加信用点 → 保存」。
 */
/** 通关记录：只升不降 */
function applyLevelClear(prev: Record<string, number>, clear?: { levelId: string; tier: number }): Record<string, number> {
  if (!clear) return prev;
  return { ...prev, [clear.levelId]: Math.max(prev[clear.levelId] ?? 0, clear.tier + 1) };
}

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
    evacs: records.evacs, evolutions: records.evolutions.length,
  };
  const ids = checkAchievements(stats, new Set(Object.keys(records.achievements)));
  const credits = achievementReward(ids);
  for (const id of ids) records.achievements[id] = Date.now();
  if (credits > 0) records.credits += credits;
  return { ids, credits };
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
  run: Partial<AchievementStats> & { levelClear?: { levelId: string; tier: number } } = {},
): RunSubmitResult {
  const prev = loadRecords();
  const bossBonus = Math.floor(readCount(bossesKilled)) * CONFIG.credits.perBoss;
  const valid = time >= CONFIG.credits.validSeconds || kills >= CONFIG.credits.validKills;
  const floor = valid ? CONFIG.credits.guaranteeRun : CONFIG.credits.guaranteeShort;
  // E8 周转金：每天第一场有效结算 +100（按本地日期，一天一次）
  const today = todayKey();
  const daily = valid && (prev.base.E8 ?? 0) > 0 && prev.daily !== today ? 100 : 0;
  const runCredits = Math.floor(readCount(credits));
  const earned = runCredits + bossBonus + daily;
  const gained = Math.max(floor, earned);
  const guarantee = gained - earned;
  const records: Records = {
    version: SAVE_VERSION,
    ...(daily > 0 ? { daily: today } : prev.daily ? { daily: prev.daily } : {}),
    bestTime: Math.max(prev.bestTime, time),
    bestKills: Math.max(prev.bestKills, kills),
    runs: prev.runs + 1,
    evolutions: readEvolutions([...prev.evolutions, ...weaponIds]),
    credits: prev.credits + gained,
    base: prev.base,
    evacs: prev.evacs + (evacuated ? 1 : 0),
    achievements: { ...prev.achievements },
    totalKills: prev.totalKills + Math.floor(readCount(kills)),
    totalBosses: prev.totalBosses + Math.floor(readCount(bossesKilled)),
    totalCredits: prev.totalCredits + earned,
    charRuns: addCharRun(prev.charRuns, run.characterId),
    levelProgress: applyLevelClear(prev.levelProgress, run.levelClear),
  };
  // 成就：用「本局结束后的累计值」判定，达成的立即发信用点
  const { ids: newIds, credits: achievementCredits } = grantAchievements(records, { time, evacuated, bossesKilled: Math.floor(readCount(bossesKilled)), ...run });
  const saved = persist(records);
  return {
    newAchievements: newIds,
    achievementCredits,
    records,
    newBestTime: time > prev.bestTime,
    newBestKills: kills > prev.bestKills,
    creditsGained: gained,
    credits: runCredits,
    bossBonus,
    daily,
    earned,
    guarantee,
    bossesKilled: Math.floor(readCount(bossesKilled)),
    balanceBefore: prev.credits,
    saved,
  };
}

/** 基地节点升级：成功返回更新后的记录；已满级或信用点不足返回 null（存档不变） */
export function purchaseBaseNode(id: BaseNodeId): Records | null {
  const prev = loadRecords();
  const lv = prev.base[id];
  const price = baseNodePrice(id, lv);
  // 前置未满足 / 已满级 / 信用点不足：存档不变
  if (price === null || prev.credits < price || !basePrereqMet(id, prev.base)) return null;
  const records: Records = { ...prev, credits: prev.credits - price, base: { ...prev.base, [id]: lv + 1 } };
  // v1.0.8：基地成就（首次改装 / 筑巢 / 堡垒）在购买时判定；写盘失败返回 null（原来忽略 persist 结果）
  const { credits } = grantAchievements(records, {});
  void credits;
  return persist(records) ? records : null;
}

// ───────────────────────── v1.0 导出 / 导入（跨域名迁移、换手机） ─────────────────────────

/** 导出文件结构：摘要 = 各字段规范化拼接的 SHA-256（防文件损坏，不是反作弊） */
export interface ExportFile {
  app: 'ember-swarm';
  version: typeof EXPORT_VERSION;
  exportedAt: string;
  profileId: string;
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
function canonical(r: Records): string {
  const ids = Object.keys(r.achievements).sort();
  const ach = ids.map((k) => `${k}=${Math.floor(r.achievements[k] ?? 0)}`).join(',');
  const chars = Object.keys(r.charRuns).sort().map((k) => `${k}=${Math.floor(r.charRuns[k] ?? 0)}`).join(',');
  const lv = Object.keys(r.levelProgress).sort().map((k) => `${k}=${Math.floor(r.levelProgress[k] ?? 0)}`).join(',');
  return `${canonicalV1(r)}|${r.daily ?? ''}|${r.totalKills}|${r.totalBosses}|${r.totalCredits}|${ach}|${chars}|${lv}`;
}

/** 导出为 JSON 文本（调用方负责触发下载 / 分享） */
export async function exportSave(): Promise<ExportFile> {
  const records = loadRecords();
  let profileId = '';
  try {
    profileId = localStorage.getItem('ember-swarm.profile') ?? '';
    if (!profileId) {
      profileId = crypto.randomUUID();
      localStorage.setItem('ember-swarm.profile', profileId);
    }
  } catch {
    profileId = 'local';
  }
  return { app: 'ember-swarm', version: EXPORT_VERSION, exportedAt: new Date().toISOString(), profileId, records, digest: await sha256(canonical(records)) };
}

export type ImportResult =
  | { ok: true; records: Records; before: number; after: number; same: boolean; diff: { levels: [number, number]; achievements: [number, number]; credits: [number, number]; runs: [number, number] } }
  | { ok: false; reason: 'too_large' | 'bad_json' | 'bad_format' | 'bad_digest' | 'bad_values' };

/** 导入：限 5MB、校验格式/摘要/数值；返回本机与来档余额供 UI 确认（确认后再调 applyImport） */
export async function importSave(text: string): Promise<ImportResult> {
  if (text.length > 5 * 1024 * 1024) return { ok: false, reason: 'too_large' };
  let file: ExportFile;
  try {
    file = JSON.parse(text) as ExportFile;
  } catch {
    return { ok: false, reason: 'bad_json' };
  }
  if (!file || file.app !== 'ember-swarm' || typeof file.records !== 'object' || file.records === null) return { ok: false, reason: 'bad_format' };
  const r = file.records;
  const rec = loadFrom(r);
  // 数值合法性
  if (![rec.bestTime, rec.bestKills, rec.runs, rec.credits, rec.evacs].every((v) => Number.isFinite(v) && v >= 0 && v < 1e12)) return { ok: false, reason: 'bad_values' };
  // 摘要（有则校验；旧档无摘要放行）。v1.0.8 之前的导出用 v1 摘要算法：先按新算法验，不过再按旧算法验，
  // 这样玩家换机时只有旧文件也能导入（Codex 评审建议）
  if (file.digest) {
    const d = await sha256(canonical(rec));
    const dOld = await sha256(canonicalV1(rec));
    if (d !== file.digest && dOld !== file.digest) return { ok: false, reason: 'bad_digest' };
    // 只有 v1 摘要匹配 = 旧格式导出：v1 摘要不覆盖成就/累计量/角色局数，这些字段不能信（Codex）
    if (d !== file.digest) {
      rec.achievements = {};
      rec.charRuns = {};
      rec.levelProgress = {};
      rec.totalKills = 0;
      rec.totalBosses = 0;
      rec.totalCredits = 0;
    }
  }
  const current = loadRecords();
  const before = current.credits;
  // 「是否同一份进度」比较整份记录，不能只看余额（两台设备都是 0 信用点但关卡进度不同的情况很常见）
  const same = JSON.stringify(rec) === JSON.stringify(current);
  // 恢复前给玩家看的差异：本机 vs 来档（关卡进度 / 成就数 / 信用点 / 局数）
  const clearedOf = (r: Records): number => Object.values(r.levelProgress ?? {}).filter((v) => (v ?? 0) >= 1).length;
  const achOf = (r: Records): number => Object.keys(r.achievements ?? {}).length;
  const diff = {
    levels: [clearedOf(current), clearedOf(rec)] as [number, number],
    achievements: [achOf(current), achOf(rec)] as [number, number],
    credits: [current.credits, rec.credits] as [number, number],
    runs: [current.runs, rec.runs] as [number, number],
  };
  return { ok: true, records: rec, before, after: rec.credits, same, diff };
}

/** 应用导入：自动备份当前档到 .pre-import，再写入 */
export function applyImport(records: Records): boolean {
  const cur = loadRecords();
  try {
    localStorage.setItem('ember-swarm.records.v1.pre-import', JSON.stringify(cur));
  } catch {
    // 忽略
  }
  return persist({ ...records, version: SAVE_VERSION });
}

/** 下载导出文件（浏览器） */
export async function downloadSave(): Promise<void> {
  const file = await exportSave();
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `embersave-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 从本地文件系统选择 .json 导入（浏览器） */
export function pickAndImportSave(onResult: (r: ImportResult) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    onResult(await importSave(await f.text()));
  };
  input.click();
}
