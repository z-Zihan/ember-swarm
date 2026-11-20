import { CONFIG } from '../game/config';

/**
 * 局外基地改装树：节点定义、价格查询与信用点结算公式。
 * 数值全部来自 CONFIG.base / CONFIG.credits；节点效果只在 Passives.computeModifiers 中结算，
 * 这里只负责「是什么、要多少钱、怎么描述」，新增节点时在 BASE_NODE_IDS 与 CONFIG.base 各加一项即可。
 */

export const BASE_NODE_IDS = ['damage', 'slots', 'chest'] as const;
export type BaseNodeId = (typeof BASE_NODE_IDS)[number];

/** 各节点当前等级（存档 v3 的 base 字段） */
export type BaseLevels = Record<BaseNodeId, number>;

export function emptyBaseLevels(): BaseLevels {
  return { damage: 0, slots: 0, chest: 0 };
}

export interface BaseNodeDef {
  readonly name: string;
  /** 一句话定位 */
  readonly summary: string;
  readonly color: string;
  /** 指定等级下的效果描述 */
  effect(lv: number): string;
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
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
  return s.baseSlots + s.step * lv;
}

export const BASE_NODE_DEFS: Readonly<Record<BaseNodeId, BaseNodeDef>> = {
  damage: {
    name: '淬火核心',
    summary: '主武器伤害',
    color: '#d2622a',
    effect: (lv) => `全部武器伤害 +${pct(CONFIG.base.damage.step * lv)}`,
  },
  slots: {
    name: '扩容背包',
    summary: '被动栏位',
    color: '#8d9aa3',
    effect: (lv) => `被动栏位 ${passiveSlotsAt(lv)} 格`,
  },
  chest: {
    name: '开箱技巧',
    summary: '宝箱收益',
    color: '#ffb347',
    effect: (lv) => `宝箱回血 ${pct(chestHealRatioAt(lv))} 最大生命`,
  },
};

/** 节点最高等级 = 价格表长度 */
export function baseNodeMaxLevel(id: BaseNodeId): number {
  return CONFIG.base[id].prices.length;
}

/** 从 lv 升到 lv+1 的价格；已满级返回 null */
export function baseNodePrice(id: BaseNodeId, lv: number): number | null {
  return CONFIG.base[id].prices[lv] ?? null;
}

/** 本局结算信用点：floor((累计经验 × 折算比例 × 异变倍率 + 存活秒数 × 每秒信用点 + 合约奖励) × 撤离倍率) */
export function computeRunCredits(totalXp: number, creditMul: number, time: number, bonus = 0, evacMul = 1): number {
  const c = CONFIG.credits;
  // 合约奖励先加进基数，撤离倍率再乘在总和上
  const v = Math.floor((totalXp * c.xpRatio * creditMul + time * c.perSecond + bonus) * evacMul);
  return Number.isFinite(v) ? Math.max(0, v) : 0;
}
