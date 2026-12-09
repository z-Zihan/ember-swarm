/**
 * 武器平衡预算（v0.9）。
 *
 * 原则：同一稀有度下，所有武器的「理论 DPS × 命中系数」落在同一带宽内，差异来自手感（射程/范围/控制/修饰），
 * 而不是数值碾压。命中系数按原型估算：aura/nova/beam 这类必然命中的系数 1.0；bolt/missile 这类可能落空的 0.8~0.9；
 * orbit/summon 这类需要贴近的 0.75。控制型（chill/knock/web）DPS 预算打 8 折。
 *
 * 基准：Lv1 单体 DPS ≈ 14，Lv5 ≈ 40（与手写的余烬飞弹 12 伤 / 0.55s ≈ 22 的瞬时 + 空窗综合后接近）。
 * 稀有度：common 1.0 / uncommon 1.12 / rare 1.25 / epic 1.4 / legendary 1.6。
 */
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export const RARITY_MUL: Readonly<Record<Rarity, number>> = {
  common: 1,
  uncommon: 1.12,
  rare: 1.25,
  epic: 1.4,
  legendary: 1.6,
};

/** 原型命中系数 */
const ARCHETYPE_EFF: Readonly<Record<string, number>> = {
  bolt: 0.85,
  missile: 0.9,
  orbit: 0.75,
  nova: 1,
  chain: 1,
  beam: 0.95,
  zone: 0.8,
  lob: 0.85,
  boomerang: 0.85,
  summon: 0.75,
  aura: 1,
  burst: 0.8,
};

/** 5 级 DPS 基准曲线（Lv1 → Lv5） */
export const DPS_CURVE = [14, 19, 25, 32, 40] as const;

/** 控制型修饰的 DPS 折扣 */
const CONTROL_MUL = 0.82;

/** 理论 DPS：按原型计算 */
export function theoreticalDps(spec: { archetype: string; stats: { damage: readonly number[]; cooldown: readonly number[]; count: readonly number[]; duration: readonly number[] }; modifiers: readonly string[] }, lv: number): number {
  const a = spec.archetype;
  const st = spec.stats;
  const dmg = st.damage[Math.min(lv, st.damage.length) - 1] ?? 0;
  const cd = st.cooldown[Math.min(lv, st.cooldown.length) - 1] ?? 1;
  const cnt = st.count[Math.min(lv, st.count.length) - 1] ?? 1;
  const dur = st.duration[Math.min(lv, st.duration.length) - 1] ?? 1;
  let raw = 0;
  switch (a) {
    case 'bolt':
    case 'missile':
    case 'burst':
    case 'chain':
      raw = (dmg * cnt) / cd;
      break;
    case 'orbit':
      raw = (dmg * cnt) / 0.35; // 每 0.35s 可重复命中
      break;
    case 'nova':
      raw = dmg / cd;
      break;
    case 'beam':
      raw = (dmg / ((spec as { tick?: number }).tick ?? 0.12)) * 0.6; // 0.12s 一 tick，锥形命中率
      break;
    case 'zone':
      raw = dmg * 2 + (dmg * 2 * dur) / cd; // 落地一次 + 持续
      break;
    case 'lob':
      raw = dmg / cd;
      break;
    case 'boomerang':
      raw = (dmg * 2 * cnt) / cd; // 去回两程
      break;
    case 'summon':
      raw = (dmg * cnt) / 0.5; // 召唤物 0.5s 一击
      break;
    case 'aura':
      raw = (dmg / ((spec as { tick?: number }).tick ?? 0.5)) * 0.5; // 光环内平均一半时间
      break;
    default:
      raw = dmg / cd;
  }
  const eff = ARCHETYPE_EFF[a] ?? 0.85;
  const ctrl = spec.modifiers.some((m) => m === 'chill' || m === 'knock' || m === 'web' || m === 'slowzone') ? CONTROL_MUL : 1;
  return raw * eff * ctrl;
}

/** 校验一把武器 5 级 DPS 是否落在预算带宽内（±25%），返回越界的等级与偏差 */
export function auditDps(spec: Parameters<typeof theoreticalDps>[0], rarity: Rarity, band = 0.25): { lv: number; dps: number; target: number; dev: number }[] {
  const out: { lv: number; dps: number; target: number; dev: number }[] = [];
  for (let lv = 1; lv <= 5; lv++) {
    const dps = theoreticalDps(spec, lv);
    const target = (DPS_CURVE[lv - 1] ?? DPS_CURVE[4]) * RARITY_MUL[rarity];
    const dev = (dps - target) / target;
    if (Math.abs(dev) > band) out.push({ lv, dps: +dps.toFixed(1), target: +target.toFixed(1), dev: +dev.toFixed(2) });
  }
  return out;
}

/**
 * 由「目标 DPS + 原型 + 稀有度」反推 5 级数值表。
 * 设计武器时只给手感参数（冷却/数量/范围曲线），伤害由预算算出——保证 150 把数值自动平衡。
 */
export function statsFromBudget(opts: {
  archetype: string;
  rarity: Rarity;
  /** 每级冷却（秒），长度 5 */
  cooldown: readonly number[];
  /** 每级数量，长度 5 */
  count: readonly number[];
  /** 每级范围/半径/持续（按原型解释），长度 5 */
  size: readonly number[];
  tick?: number;
  duration?: readonly number[];
}): { damage: readonly number[]; cooldown: readonly number[]; count: readonly number[]; range: readonly number[]; area: readonly number[]; duration: readonly number[] } {
  const eff = ARCHETYPE_EFF[opts.archetype] ?? 0.85;
  const rm = RARITY_MUL[opts.rarity];
  const dmg: number[] = [];
  for (let lv = 1; lv <= 5; lv++) {
    const target = (DPS_CURVE[lv - 1] ?? DPS_CURVE[4]) * rm;
    const cd = opts.cooldown[lv - 1] ?? 1;
    const cnt = opts.count[lv - 1] ?? 1;
    const dur = opts.duration?.[lv - 1] ?? 1;
    let perHit: number;
    switch (opts.archetype) {
      case 'bolt':
      case 'missile':
      case 'burst':
      case 'chain':
      case 'boomerang':
        perHit = target / ((cnt * (opts.archetype === 'boomerang' ? 2 : 1)) / cd) / eff;
        break;
      case 'orbit':
        perHit = target / (cnt / 0.35) / eff;
        break;
      case 'nova':
      case 'lob':
        perHit = target * cd / eff;
        break;
      case 'beam':
        perHit = (target * (opts.tick ?? 0.12)) / 0.6 / eff;
        break;
      case 'zone':
        perHit = target / (2 + (2 * dur) / cd) / eff;
        break;
      case 'summon':
        perHit = target / (cnt / 0.5) / eff;
        break;
      case 'aura':
        perHit = (target * (opts.tick ?? 0.5)) / 0.5 / eff;
        break;
      default:
        perHit = target * cd / eff;
    }
    // 控制型折扣
    dmg.push(Math.max(1, Math.round(perHit)));
  }
  return {
    damage: dmg,
    cooldown: opts.cooldown,
    count: opts.count,
    range: opts.size,
    area: opts.size,
    duration: opts.duration ?? [1, 1, 1, 1, 1],
  };
}
