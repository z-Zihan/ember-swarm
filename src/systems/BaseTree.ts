import { CONFIG } from '../game/config';

/**
 * 局外基地改装树（v1.0.4：Codex 设计的六分支 53 节点）。
 * - 旧 3 节点（淬火核心 / 扩容背包 / 开箱技巧）保留原价与等级，分别归入火工 / 技工 / 运气分支
 * - 50 个新节点价格 = 10 × ceil(b × 1.6^已购等级 / 10)；前置默认 1 级
 * - 这里只负责「是什么、要多少钱、怎么描述、前置是否满足」；效果在各系统的钩子里读 world.base(id)
 * 原则：前两次购买就能改变一项操作习惯，末端购买才改变开局规则。
 */

export type BaseBranch = 'F' | 'S' | 'E' | 'T' | 'A' | 'L';

export const BASE_BRANCHES: readonly { id: BaseBranch; name: string; sub: string; color: string }[] = [
  { id: 'F', name: '火工', sub: '开局火力与主武器', color: '#d2622a' },
  { id: 'S', name: '生存', sub: '生命、保护与保命', color: '#8d9aa3' },
  { id: 'E', name: '经济', sub: '信用点与补给', color: '#ffb347' },
  { id: 'T', name: '技工', sub: '僚机、技能与放逐', color: '#83C9BC' },
  { id: 'A', name: '感知', sub: '拾取与走位', color: '#93BFFF' },
  { id: 'L', name: '运气', sub: '开箱、重掷与稀有', color: '#C9A6F1' },
];

interface NewNode {
  readonly id: string;
  readonly branch: BaseBranch;
  readonly name: string;
  readonly max: number;
  /** 价格基数 */
  readonly b: number;
  /** 前置：[节点 id, 所需等级]；缺省等级 1 */
  readonly prereq?: readonly (readonly [string, number?])[];
  readonly effect: (lv: number) => string;
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;

// v1.8.0：基地和开局试射提示都明确指出空出来的是武器格。
export const trialWeaponNote = (seconds: number): string => `${seconds} 秒，不占武器格`;

/** 50 个新节点（效果文案与实现一致；原稿里依赖不存在机制的在实现时改成了同主题效果） */
export const NEW_BASE_NODES: readonly NewNode[] = [
  // ── F 火工 ──
  { id: 'F1', branch: 'F', name: '热机床', max: 3, b: 100, effect: (r) => `开局 30 秒武器伤害 +${pct(0.08 * r)}` },
  // v1.8.0：只延长符合条件的弹体寿命，目录回旋镖仍按原射程折返。
  { id: 'F2', branch: 'F', name: '加长夹具', max: 3, b: 150, prereq: [['F1']], effect: (r) => `直射或穿透弹飞行时间 +${pct(0.05 * r)}（回旋镖除外）` },
  // v1.8.0：这些改装跟随第一格，换装后仍适用。
  { id: 'F3', branch: 'F', name: '尾针槽', max: 3, b: 240, prereq: [['F1']], effect: (r) => `主武器（第一格）每打 ${7 - r} 轮子弹，多射 1 枚尾针，伤害为首弹的 35%` },
  { id: 'F4', branch: 'F', name: '醒炉钟', max: 1, b: 420, prereq: [['F3']], effect: () => `关主登场时，清空主武器（第一格）的下轮冷却` },
  { id: 'F5', branch: 'F', name: '磨边台', max: 3, b: 160, prereq: [['F2']], effect: (r) => `环绕刃与回旋镖伤害 +${pct(0.06 * r)}` },
  // v1.8.0：击退随时间衰减，用余烬虫的宽度说明两档大致多推多远。
  { id: 'F6', branch: 'F', name: '碎星夹', max: 2, b: 240, prereq: [['F2']], effect: (r) => `环绕刃和剑刃风暴把关主以外的敌人多推开约${r === 1 ? '半只' : '一只'}余烬虫宽，同一只 4 秒内只推一次` },
  { id: 'F7', branch: 'F', name: '试射票', max: 2, b: 380, prereq: [['F4']], effect: (r) => `开局额外试用一把随机稀有武器 ${trialWeaponNote(12 + 6 * r)}` },
  { id: 'F8', branch: 'F', name: '火漆封名', max: 1, b: 650, prereq: [['F5'], ['damage']], effect: () => `主武器（第一格）升到满级 时送 1 次免费重掷` },
  // v1.8.0：柜子只给预览，碰到后仍可保留原武器。
  { id: 'F9', branch: 'F', name: '遗物军械柜', max: 1, b: 2400, prereq: [['F7'], ['F8']], effect: () => `开局脚边有军械柜，碰到先看随机传说武器和等级，再决定换不换主武器（第一格）（每局一次）` },
  // ── S 生存 ──
  { id: 'S1', branch: 'S', name: '厚帆布', max: 3, b: 100, effect: (r) => `最大生命 +${5 * r}` },
  { id: 'S2', branch: 'S', name: '缓冲跟', max: 3, b: 180, prereq: [['S1']], effect: (r) => `受击后的保护时间延长 ${(0.06 * r).toFixed(2)} 秒` },
  { id: 'S3', branch: 'S', name: '随身药格', max: 1, b: 260, prereq: [['S1']], effect: () => `开局自带一枚药贴：首次低于 40% 生命时自动回复 18` },
  // v1.8.0：护盾可能提前耗尽，剩下的到时撤掉。
  { id: 'S4', branch: 'S', name: '安全线', max: 3, b: 240, prereq: [['S2']], effect: (r) => `每局第一次低于 20% 生命时获得 ${4 * r} 点临时护盾，最多持续 5 秒` },
  { id: 'S5', branch: 'S', name: '遮风墙', max: 2, b: 320, prereq: [['S3']], effect: (r) => `关主 登场时在身后立一块挡弹板，持续 ${3 + r} 秒` },
  { id: 'S6', branch: 'S', name: '热水袋', max: 3, b: 140, prereq: [['S3']], effect: (r) => `宝箱额外回复 ${2 * r} 生命` },
  { id: 'S7', branch: 'S', name: '纸壳替身', max: 2, b: 450, prereq: [['S4']], effect: (r) => `每 90 秒内的第一次受击留下假人，吸引普通敌 ${1 + r} 秒` },
  { id: 'S8', branch: 'S', name: '临终礼炮', max: 1, b: 500, prereq: [['S6']], effect: () => `真正倒下时释放余烬花，清除周围 100 内的普通敌，每只 +4 信用点（计入结算）` },
  { id: 'S9', branch: 'S', name: '门内担架', max: 1, b: 2200, prereq: [['S7'], ['S8']], effect: () => `每局一次：致命伤改为剩 15 生命并保护 2 秒（替身工牌优先消耗）` },
  // ── E 经济 ──
  { id: 'E1', branch: 'E', name: '口袋账册', max: 3, b: 120, effect: (r) => `每击败一种不同的 关主 额外记 ${6 * r} 信用点` },
  { id: 'E2', branch: 'E', name: '快递绳', max: 3, b: 140, prereq: [['E1']], effect: (r) => `空投落地提前 ${(0.35 * r).toFixed(2)} 秒` },
  { id: 'E3', branch: 'E', name: '分拣盘', max: 3, b: 180, prereq: [['E1']], effect: (r) => `每 20 枚击杀经验里的最后一枚 +${r}` },
  { id: 'E4', branch: 'E', name: '旧物置换', max: 3, b: 240, prereq: [['E2']], effect: (r) => `每局第一次放逐返 ${15 * r} 信用点` },
  { id: 'E5', branch: 'E', name: '加餐票', max: 1, b: 360, prereq: [['E3']], effect: () => `每 4 次升级送一碗热汤：回复 6 生命` },
  { id: 'E6', branch: 'E', name: '合约公章', max: 2, b: 300, prereq: [['E4']], effect: (r) => `每局达成地图合约时追加 ${10 * r} 信用点` },
  // v1.8.0：购买前和已购行共用说明，按烬神奖励的有效局和撤离条件写。
  { id: 'E7', branch: 'E', name: '体面撤离', max: 1, b: 650, prereq: [['E5'], ['slots']], effect: () => `第 15 关有效局，击破烬神并成功撤离，额外得 80 信用点` },
  { id: 'E8', branch: 'E', name: '周转金', max: 1, b: 1000, prereq: [['E6'], ['E7']], effect: () => `每天第一场有效结算额外送 100 信用点` },
  // ── T 技工 ──
  { id: 'T1', branch: 'T', name: '随身扳手', max: 3, b: 100, effect: (r) => `僚机攻击间隔 -${pct(0.04 * r)}` },
  { id: 'T2', branch: 'T', name: '备用导轨', max: 3, b: 140, prereq: [['T1']], effect: (r) => `僚机移速 +${pct(0.08 * r)}` },
  { id: 'T3', branch: 'T', name: '缓存晶片', max: 3, b: 180, prereq: [['T1']], effect: (r) => `主动技能开局已充能 ${pct(0.4 + 0.2 * r)}` },
  { id: 'T4', branch: 'T', name: '双头插座', max: 2, b: 240, prereq: [['T2']], effect: (r) => `僚机每第 4 次攻击附带灼烧（强度 ${pct(0.15 * r)}）` },
  { id: 'T5', branch: 'T', name: '维修蜂巢', max: 3, b: 260, prereq: [['T3']], effect: (r) => `关主 倒下后放出维修蜂，4 秒内共回复 ${4 * r} 生命` },
  { id: 'T6', branch: 'T', name: '校验灯', max: 2, b: 300, prereq: [['T4']], effect: (r) => `精英出现即被标记 ${3 * r} 秒，首次命中 +20%` },
  { id: 'T7', branch: 'T', name: '口袋工作台', max: 1, b: 600, prereq: [['T5'], ['slots']], effect: () => `每局自带一次放逐（不耗封条）` },
  { id: 'T8', branch: 'T', name: '热插拔', max: 1, b: 2000, prereq: [['T6'], ['T7']], effect: () => `每场 关主 登场时，若主动技能在冷却中则立刻就绪` },
  // ── A 感知 ──
  { id: 'A1', branch: 'A', name: '感烬触须', max: 3, b: 100, effect: (r) => `经验吸引距离 +${6 * r}` },
  { id: 'A2', branch: 'A', name: '冷灰步', max: 3, b: 160, prereq: [['A1']], effect: (r) => `每移动 240 距离留下 2 秒灰印，第一个踩上的普通敌减速 ${pct(0.15 * r)}` },
  { id: 'A3', branch: 'A', name: '回响洞', max: 1, b: 260, prereq: [['A1']], effect: () => `脉冲每第 8 次追加一发 30% 伤害的回声` },
  { id: 'A4', branch: 'A', name: '灰影墙', max: 3, b: 230, prereq: [['A2']], effect: (r) => `主动技能使用后获得 ${(0.3 * r).toFixed(1)} 秒穿身（不受接触伤害）` },
  { id: 'A5', branch: 'A', name: '情绪灯', max: 2, b: 220, prereq: [['A3']], effect: (r) => `生命低于一半时经验吸引距离再 +${10 * r}` },
  // v1.8.0：环行证看女爵的口令，与安全区无关。
  { id: 'A6', branch: 'A', name: '环行证', max: 2, b: 300, prereq: [['A4']], effect: (r) => `每局第一次站对女爵的内外圈，回复 ${3 * r} 生命` },
  // v1.8.0：目录直接说明首次升级重掷后的候选数。
  { id: 'A7', branch: 'A', name: '旧梦匣', max: 1, b: 720, prereq: [['A5']], effect: () => `每局首次升级四选一，重掷仍有四张` },
  { id: 'A8', branch: 'A', name: '灰身', max: 1, b: 1800, prereq: [['A6'], ['A7']], effect: () => `每局第一次低于 10% 生命时化为灰影 3 秒：不攻击、不受伤、可移动（不拦致命一击）` },
  // ── L 运气 ──
  { id: 'L1', branch: 'L', name: '摸彩布', max: 3, b: 100, effect: (r) => `开箱额外掉 4 经验的概率 +${pct(0.08 * r)}` },
  { id: 'L2', branch: 'L', name: '双面签', max: 2, b: 180, prereq: [['L1']], effect: (r) => `开局重掷次数 +${r}` },
  { id: 'L3', branch: 'L', name: '不空手', max: 1, b: 240, prereq: [['L1']], effect: () => `每局第一个宝箱额外回复 18 生命` },
  { id: 'L4', branch: 'L', name: '好预兆', max: 1, b: 350, prereq: [['L2']], effect: () => `每局第 3 次升级，惊喜位最低稀有` },
  { id: 'L5', branch: 'L', name: '偏心骰', max: 3, b: 250, prereq: [['L3']], effect: (r) => `稀有以上武器在候选里出现的权重 +${pct(0.25 * r)}` },
  { id: 'L6', branch: 'L', name: '换色油', max: 1, b: 300, prereq: [['L3'], ['chest']], effect: () => `每局第一次击败精英掉一枚幸运币（+45 信用点）` },
  { id: 'L7', branch: 'L', name: '留门票', max: 2, b: 430, prereq: [['L4']], effect: (r) => `本局没用过重掷且为有效局：结算 +${25 * r} 信用点` },
  { id: 'L8', branch: 'L', name: '幸运橱窗', max: 1, b: 2000, prereq: [['L5'], ['L7']], effect: () => `每局第 8 次升级，惊喜位给一把可用的传说武器；没有则给金色票根` },
];

/** 旧节点 → 分支 */
const OLD_BRANCH: Readonly<Record<'damage' | 'slots' | 'chest', BaseBranch>> = { damage: 'F', slots: 'T', chest: 'L' };

export const OLD_NODE_IDS = ['damage', 'slots', 'chest'] as const;
/** 全部节点 id（显式元组，保证 BaseNodeId 是字面量联合；baseTreeCheck 校验与 NEW_BASE_NODES 一致） */
export const BASE_NODE_IDS = ['damage', 'slots', 'chest', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8'] as const;
export type BaseNodeId = (typeof BASE_NODE_IDS)[number];

/** 各节点当前等级（存档 v3 的 base 字段；旧档缺的新节点读回 0） */
export type BaseLevels = Record<BaseNodeId, number>;

export function emptyBaseLevels(): BaseLevels {
  const out = {} as BaseLevels;
  for (const id of BASE_NODE_IDS) out[id] = 0;
  return out;
}

export interface BaseNodeDef {
  readonly id: BaseNodeId;
  readonly name: string;
  /** 一句话定位 */
  readonly summary: string;
  readonly color: string;
  readonly branch: BaseBranch;
  readonly max: number;
  /** 指定等级下的效果描述 */
  effect(lv: number): string;
  /** 前置：[节点 id, 所需等级] */
  readonly prereq: readonly (readonly [BaseNodeId, number])[];
}

/** 普通宝箱在指定开箱技巧等级下的回血比例 */
export function chestHealRatioAt(lv: number): number {
  const c = CONFIG.base.chest;
  return Math.min(c.cap, CONFIG.chest.healRatio + c.step * lv);
}

/** 大宝箱在指定开箱技巧等级下的回血比例 */
export function bigChestHealRatioAt(lv: number): number {
  const c = CONFIG.base.chest;
  return Math.min(c.bigCap, CONFIG.chest.bigHealRatio + c.step * lv);
}

/** 指定扩容背包等级下的被动栏位数 */
export function passiveSlotsAt(lv: number): number {
  const s = CONFIG.base.slots;
  // v1.8.0：只有七种被动，旧档的高等级也只开第七格。
  return s.baseSlots + s.step * Math.min(1, lv);
}

const newById = new Map(NEW_BASE_NODES.map((n) => [n.id, n]));

export const BASE_NODE_DEFS: Readonly<Record<BaseNodeId, BaseNodeDef>> = Object.fromEntries(
  BASE_NODE_IDS.map((id) => {
    const color = BASE_BRANCHES.find((b) => b.id === OLD_BRANCH[id as keyof typeof OLD_BRANCH])?.color ?? '#d2622a';
    // v1.8.0：全程加成与热机床开场 30 秒区分。
    if (id === 'damage') return [id, { id, name: '淬火核心', summary: '旧火 · 全部武器伤害', color, branch: 'F', max: CONFIG.base.damage.prices.length, effect: (lv) => `全程武器伤害 +${pct(CONFIG.base.damage.step * lv)}`, prereq: [] }];
    if (id === 'slots') return [id, { id, name: '扩容背包', summary: '旧包 · 开第七格被动', color, branch: 'T', max: 1, effect: (lv) => `被动栏位 ${passiveSlotsAt(lv)} 格`, prereq: [] }];
    if (id === 'chest') return [id, { id, name: '开箱技巧', summary: '旧箱 · 宝箱收益', color, branch: 'L', max: CONFIG.base.chest.prices.length, effect: (lv) => `宝箱回血 ${pct(chestHealRatioAt(lv))} 最大生命`, prereq: [] }];
    const n = newById.get(id) as NewNode;
    return [id, { id, name: n.name, summary: BASE_BRANCHES.find((b) => b.id === n.branch)?.sub ?? '', color, branch: n.branch, max: n.max, effect: n.effect, prereq: (n.prereq ?? []).map(([p, lv]) => [p as BaseNodeId, lv ?? 1] as const) }];
  }),
) as Readonly<Record<BaseNodeId, BaseNodeDef>>;

/** 某分支的节点（按定义顺序） */
export function baseNodesOfBranch(branch: BaseBranch): BaseNodeDef[] {
  return BASE_NODE_IDS.map((id) => BASE_NODE_DEFS[id]).filter((d) => d.branch === branch);
}

/** 节点最高等级：旧节点 = 价格表长度；新节点 = 定义 max */
// ── 改装目标：玩家在基地页用 ☆ 标记的下一个想买的节点（只存本机，不进存档文件） ──
const BASE_TARGET_KEY = 'ember.baseTarget';
export function getBaseTarget(): BaseNodeId | null {
  try {
    const v = localStorage.getItem(BASE_TARGET_KEY);
    return v && BASE_NODE_IDS.includes(v as BaseNodeId) ? (v as BaseNodeId) : null;
  } catch { return null; }
}
export function setBaseTarget(id: BaseNodeId | null): boolean {
  try {
    if (id) localStorage.setItem(BASE_TARGET_KEY, id); else localStorage.removeItem(BASE_TARGET_KEY);
    return true;
  } catch { return false; /* 隐私模式等不能写存储 */ }
}
/** 目标节点相对当前记录的一句话：还差多少信用点 / 已经买得起 / 已升满或未设置 */
export function baseGoalStatus(records: { credits: number; base: Record<string, number> }): { id: BaseNodeId; name: string; text: string; ready: boolean } | null {
  const id = getBaseTarget();
  if (!id) return null;
  const def = BASE_NODE_DEFS[id];
  const lv = records.base[id] ?? 0;
  const price = baseNodePrice(id, lv);
  const missing = basePrereqMissing(id, records.base as never);
  const name = def?.name ?? id;
  if (price === null) {
    // 目标已升满：自动取消，不在基地页里叫玩家「去基地换一个」
    setBaseTarget(null);
    return null;
  }
  if (missing.length > 0) return { id, name, text: `改装目标「${name}」：先买 ${missing.join('、')}`, ready: false };
  const diff = price - records.credits;
  if (diff > 0) return { id, name, text: `改装目标「${name}」还差 ${diff} 信用点`, ready: false };
  return { id, name, text: `信用点够了，可以去基地买「${name}」`, ready: true };
}

export function baseNodeMaxLevel(id: BaseNodeId): number {
  // v1.8.0：满改判定与商店同用一级上限，旧价表保留给退款。
  if (id === 'slots') return 1;
  const prices = (CONFIG.base as Record<string, { prices: readonly number[] } | undefined>)[id];
  return prices ? prices.prices.length : (newById.get(id)?.max ?? 0);
}

/** 从 lv 升到 lv+1 的价格；已满级返回 null */
export function baseNodePrice(id: BaseNodeId, lv: number): number | null {
  if (id === 'slots' && lv >= 1) return null;
  const prices = (CONFIG.base as Record<string, { prices: readonly number[] } | undefined>)[id];
  if (prices) return prices.prices[lv] ?? null;
  const n = newById.get(id);
  if (!n || lv >= n.max) return null;
  return 10 * Math.ceil((n.b * Math.pow(1.6, lv)) / 10);
}

/** 前置是否满足（全部满足才可购买） */
export function basePrereqMet(id: BaseNodeId, levels: Readonly<BaseLevels>): boolean {
  return BASE_NODE_DEFS[id].prereq.every(([p, lv]) => (levels[p] ?? 0) >= lv);
}

/** 未满足的前置描述（空数组 = 可买） */
export function basePrereqMissing(id: BaseNodeId, levels: Readonly<BaseLevels>): string[] {
  return BASE_NODE_DEFS[id].prereq.filter(([p, lv]) => (levels[p] ?? 0) < lv).map(([p, lv]) => `${BASE_NODE_DEFS[p].name} ${lv} 级`);
}

/** 本局结算信用点：floor((累计经验 × 折算比例 × 异变倍率 + 存活秒数 × 每秒信用点 + 合约奖励) × 撤离倍率) */
export function computeRunCredits(totalXp: number, creditMul: number, time: number, bonus = 0, evacMul = 1): number {
  const c = CONFIG.credits;
  const v = Math.floor((totalXp * c.xpRatio * creditMul + time * c.perSecond + bonus) * evacMul);
  return Number.isFinite(v) ? Math.max(0, v) : 0;
}

/** 开发期树校验：环依赖 / 不可达 / 价格非正 / 满级再买；返回问题列表（空 = 通过） */
export function baseTreeCheck(): string[] {
  const problems: string[] = [];
  // id 集合一致（BASE_NODE_IDS 显式元组 vs 新节点定义）
  for (const n of NEW_BASE_NODES) if (!(BASE_NODE_IDS as readonly string[]).includes(n.id)) problems.push(`BASE_NODE_IDS 缺 ${n.id}`);
  if (BASE_NODE_IDS.length !== NEW_BASE_NODES.length + OLD_NODE_IDS.length) problems.push('BASE_NODE_IDS 数量与定义不一致');
  for (const d of Object.values(BASE_NODE_DEFS)) {
    if (d.max <= 0) problems.push(`${d.id} max<=0`);
    for (let lv = 0; lv < d.max; lv++) {
      const p = baseNodePrice(d.id, lv);
      if (p === null || p <= 0) problems.push(`${d.id} 第 ${lv + 1} 级价格非正`);
    }
    if (baseNodePrice(d.id, d.max) !== null) problems.push(`${d.id} 满级后仍可购买`);
    for (const [p] of d.prereq) if (!BASE_NODE_DEFS[p]) problems.push(`${d.id} 前置 ${p} 不存在`);
    // 可达性：沿前置回溯不回到自己
    const seen = new Set<string>([d.id]);
    const stack = [...d.prereq.map(([p]) => p)];
    while (stack.length) {
      const cur = stack.pop() as string;
      if (cur === d.id) { problems.push(`${d.id} 前置成环`); break; }
      if (seen.has(cur)) continue;
      seen.add(cur);
      stack.push(...(BASE_NODE_DEFS[cur as BaseNodeId]?.prereq ?? []).map(([p]) => p));
    }
  }
  return problems;
}
