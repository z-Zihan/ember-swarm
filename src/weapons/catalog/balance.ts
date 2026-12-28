/**
 * 武器平衡预算（v0.9）。
 *
 * 原则：同一稀有度下，所有武器的「理论 DPS × 命中系数」落在同一带宽内，差异来自手感（射程/范围/控制/修饰），
 * 而不是数值碾压。命中系数按原型估算：aura/nova/beam 这类必然命中的系数 1.0；bolt/missile 这类可能落空的 0.8~0.9；
 * orbit 这类需要贴近的 0.75；召唤物按「常驻 + 贴身攻击」计 1.0（v1.2.0：随从存活时间不再短于冷却，
 * 不再有整段空窗；走位损耗由 GenericWeapon 的索敌半径/溅射补）。控制型（chill/knock/web）DPS 预算打 8 折。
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

/**
 * 5 级 DPS 基准曲线（Lv1 → Lv5）。
 * v0.9.1：Lv5 从 40 上调到 62，与旧手写武器（余烬飞弹 Lv5 ≈ 81 瞬时 / 综合约 60）对齐，
 * 否则 150 把新 common 都是旧武器的下位替代。
 */
export const DPS_CURVE = [14, 22, 34, 47, 62] as const;

/** 控制型修饰的 DPS 折扣 */
const CONTROL_MUL = 0.82;
/** 实战命中率 / 群伤溢出校准：回旋镖穿透略微收敛，直线/追踪弹微幅上调手感 */
const ARCH_BUDGET_FACTOR: Readonly<Record<string, number>> = {
  boomerang: 0.94,
  bolt: 1.04,
  missile: 1.03,
};
const positive = (v: number): boolean => Number.isFinite(v) && v > 0;

/**
 * 单体 DPS 的唯一口径：生成器反解它，审计调用它。
 * 每个原型一个 (perHit → dps) 的函数；statsFromBudget 对每个原型写了对应的反解。
 */
export function dpsOf(arch: string, perHit: number, cnt: number, cd: number, dur: number, tick: number, speed?: number): number {
  switch (arch) {
    case 'bolt':
      // 每轮向目标连发 cnt 枚，计入 0.85 命中系数
      return (perHit * cnt * 0.85) / cd;
    case 'burst':
      return perHit / cd; // 单体吃 1 发
    case 'missile':
      // 目标不足时复用锁定同一单体，按 cnt × 0.85 命中系数估算
      return (perHit * cnt * 0.85) / cd;
    case 'chain':
      // 连跳只增加群体收益，不增加单体命中次数。
      return perHit / cd;
    case 'boomerang':
      return (perHit * 2) / cd;
    case 'orbit': {
      // 按实际旋转周期（2π / speed，受 0.35s 单球命中冷却下限约束）反解
      const period = Math.max(0.35, (Math.PI * 2) / (speed ?? 3));
      return (perHit * cnt * 0.85) / period;
    }
    case 'nova':
    case 'lob':
      return perHit / cd;
    case 'beam':
      return perHit / tick;
    case 'zone':
      return (perHit * 2 * dur) / cd; // 持续伤害（无落地）
    case 'summon':
      // v1.2.0：随从存活 ≥ 冷却（常驻），每 0.5s 贴身打 1 次，不再乘 0.7 的贴身折扣
      return (perHit * cnt) / 0.5;
    case 'turret':
      // 每 cd 秒放 1 座炮台，每座生存 dur 秒、每 0.9s 一发（0.9× 伤害）
      // 场上最多 min(cnt, dur/cd) 座同时存在，每座每 0.9s 一发（0.9× 伤害）
      return (perHit * 0.9 * Math.min(cnt, dur / cd)) / 0.9;
    case 'aura':
      return perHit / tick;
    default:
      return perHit / cd;
  }
}

/** 理论单体 DPS（审计用）：与 statsFromBudget 完全同口径 */
export function theoreticalDps(spec: { archetype: string; stats: { damage: readonly number[]; cooldown: readonly number[]; count: readonly number[]; duration: readonly number[] }; tick?: number; speed?: number }, lv: number): number {
  const st = spec.stats;
  const perHit = st.damage[Math.min(lv, st.damage.length) - 1] ?? 0;
  const cd = st.cooldown[Math.min(lv, st.cooldown.length) - 1] ?? 1;
  const cnt = Math.max(1, Math.round(st.count[Math.min(lv, st.count.length) - 1] ?? 1));
  const dur = st.duration[Math.min(lv, st.duration.length) - 1] ?? 1;
  return dpsOf(spec.archetype, perHit, cnt, cd, dur, spec.tick ?? (spec.archetype === 'beam' ? 0.12 : 0.5), spec.speed);
}

/** 校验一把武器 5 级 DPS 是否落在预算带宽内（±25%），返回越界的等级与偏差 */
export function auditDps(spec: Parameters<typeof theoreticalDps>[0], rarity: Rarity, band = 0.25): { lv: number; dps: number; target: number; dev: number }[] {
  const out: { lv: number; dps: number; target: number; dev: number }[] = [];
  for (let lv = 1; lv <= 5; lv++) {
    const dps = theoreticalDps(spec, lv);
    const ctrl = 'modifiers' in spec && (spec.modifiers as readonly string[]).some((m) => m === 'chill' || m === 'knock' || m === 'web' || m === 'slowzone') ? CONTROL_MUL : 1;
    const archFactor = ARCH_BUDGET_FACTOR[spec.archetype] ?? 1;
    const target = (DPS_CURVE[lv - 1] ?? DPS_CURVE[4]) * RARITY_MUL[rarity] * ctrl * archFactor;
    const dev = (dps - target) / target;
    if (Math.abs(dev) > band) out.push({ lv, dps: +dps.toFixed(1), target: +target.toFixed(1), dev: +dev.toFixed(2) });
  }
  return out;
}

/**
 * 由「目标 DPS + 原型 + 稀有度」反推 5 级数值表。
 * v0.9.1 按 CC 评审重写：以「单体 DPS」为预算口径（Boss 战的实际体验），
 * 扩散型（burst/chain/missile/boomerang）单体只吃一部分，按 50% 预算反推；
 * beam/aura 去掉覆盖率折扣（Boss 战覆盖率≈100%）；zone 去掉"落地一次"；
 * 控制型修饰在这里就打 82% 折（之前只在审计里乘，生成器漏了）。
 */
export function statsFromBudget(opts: {
  id: string;
  archetype: string;
  rarity: Rarity;
  cooldown: readonly number[];
  count: readonly number[];
  size: readonly number[];
  tick?: number;
  speed?: number;
  duration?: readonly number[];
  modifiers?: readonly string[];
}): { damage: readonly number[]; cooldown: readonly number[]; count: readonly number[]; range: readonly number[]; area: readonly number[]; duration: readonly number[] } {
  const rm = RARITY_MUL[opts.rarity];
  const ctrl = opts.modifiers?.some((m) => m === 'chill' || m === 'knock' || m === 'web' || m === 'slowzone') ? CONTROL_MUL : 1;
  const archFactor = ARCH_BUDGET_FACTOR[opts.archetype] ?? 1;
  const dmg: number[] = [];
  for (let lv = 1; lv <= 5; lv++) {
    const target = (DPS_CURVE[lv - 1] ?? DPS_CURVE[4]) * rm * ctrl * archFactor;
    const cd = opts.cooldown[lv - 1] ?? 1;
    const cnt = Math.max(1, Math.round(opts.count[lv - 1] ?? 1));
    const dur = opts.duration?.[lv - 1] ?? 1;
    const tick = opts.tick ?? (opts.archetype === 'beam' ? 0.12 : 0.5);
    // 统一反解 dpsOf：perHit = target / (∂dps/∂perHit)，避免任何原型漏写 case
    const unitDps = dpsOf(opts.archetype, 1, cnt, cd, dur, tick, opts.speed);
    const perHit = target / unitDps;
    const damage = Math.max(1, Math.round(perHit * 10) / 10);
    if (!positive(cd) || !positive(tick) || (opts.archetype === 'orbit' && !positive(opts.speed ?? 3)) ||
        !positive(unitDps) || !positive(perHit) || !positive(damage)) {
      throw new Error(`武器 ${opts.id} 等级 ${lv} 的伤害预算无效`);
    }
    dmg.push(damage);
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
