import type { World } from '../game/World';

export type WeaponId =
  | 'missile'
  | 'orbit'
  | 'nova'
  | 'arc'
  | 'flamethrower'
  | 'grenade'
  | 'boomerang'
  | 'frost'
  | 'wolf'
  | 'thorns'
  // 进化形态（手写 10 把 + 目录武器超构觉醒 `evo:<id>`）
  | 'missile_prime'
  | 'orbit_prime'
  | 'nova_prime'
  | 'arc_prime'
  | 'flamethrower_prime'
  | 'grenade_prime'
  | 'boomerang_prime'
  | 'frost_prime'
  | 'wolf_prime'
  | 'thorns_prime'
  // v0.9：目录武器，id 形如 g_<archetype>_<n>；超构进化形态形如 evo:g_<archetype>_<n>
  | (string & {});
export type WeaponLayer = 'under' | 'over';

export const MAX_WEAPON_LEVEL = 5;

/** 手写进化形态的武器 id：直接以满级形态出场，不再升级 */
export const EVOLVED_WEAPON_IDS: ReadonlySet<WeaponId> = new Set<WeaponId>([
  'missile_prime',
  'orbit_prime',
  'nova_prime',
  'arc_prime',
  'flamethrower_prime',
  'grenade_prime',
  'boomerang_prime',
  'frost_prime',
  'wolf_prime',
  'thorns_prime',
]);

/** 是否为已进化武器（含手写进化形态与目录武器超构觉醒 `evo:<baseId>`） */
export function isEvolvedWeaponId(id: WeaponId): boolean {
  return EVOLVED_WEAPON_IDS.has(id) || id.startsWith('evo:');
}

/** 数值表：每个字段一个按等级排列的数组（下标 0 = Lv1） */
export type StatTable<K extends string> = Readonly<Record<K, readonly number[]>>;

export interface StatLabel {
  label: string;
  unit?: string;
  decimals?: number;
}

/**
 * 根据数值表自动生成"升到某级"的描述，如：伤害 10→12 · 飞弹数 1→2。
 * fromLevel 缺省为 toLevel - 1；强化金卡一次跨 2 级时传入起始等级。
 * 描述与数值始终同源，调参后无需手动改文案。
 */
export function describeLevelUp<K extends string>(
  table: StatTable<K>,
  labels: Readonly<Record<K, StatLabel>>,
  toLevel: number,
  fromLevel: number = toLevel - 1,
): string {
  const parts: string[] = [];
  for (const key of Object.keys(labels) as K[]) {
    const arr = table[key];
    const from = arr[fromLevel - 1];
    const to = arr[toLevel - 1];
    if (from === undefined || to === undefined || from === to) continue;
    const { label, unit = '', decimals = 0 } = labels[key];
    parts.push(`${label} ${from.toFixed(decimals)}${unit}→${to.toFixed(decimals)}${unit}`);
  }
  return parts.join(' · ');
}

/**
 * 武器基类。
 * 武器只负责"何时攻击、打到谁"，伤害结算统一走 systems/Combat。
 * 视觉上自带 draw，新增武器时可以完全自包含。
 */
export abstract class Weapon {
  abstract readonly id: WeaponId;
  /** 绘制层：under 在敌人下方，over 在敌人上方 */
  readonly layer: WeaponLayer = 'over';
  level = 1;

  // v1.8.0：持续型没有可清空的整轮冷却，攻击间隔、复活计时和蓄力不在此列
  get remainingCooldown(): number | null { return null; }
  readyNow(): void {}

  /** 是否为进化形态 */
  get evolved(): boolean {
    return EVOLVED_WEAPON_IDS.has(this.id);
  }

  get isMaxed(): boolean {
    return this.level >= MAX_WEAPON_LEVEL;
  }

  levelUp(): void {
    if (!this.isMaxed) this.level++;
  }

  abstract update(dt: number, world: World): void;

  /**
   * 本局结束（死亡 / 撤离）时调用一次：清掉武器内部的弹体、火焰、电弧等残留并停止开火。
   * 不实现的话，残留会冻结在结算屏背后的世界里，看起来像「游戏结束了还在开火」。
   */
  deactivate(_world: World): void {}

  /** 在世界坐标系中绘制武器自身的视觉（投射物由渲染器统一绘制） */
  draw(_ctx: CanvasRenderingContext2D, _world: World): void {}
}

// v1.8.0：只清下轮等待，已排队的连发、在途攻击与回收条件不变
export abstract class CooldownWeapon extends Weapon {
  protected abstract cooldown: number;
  private retryLeft = 0;

  // v1.8.0：空场等下一次索敌，没开火就不产生可重置的冷却
  protected retryAfter(delay = 0.1): void {
    this.retryLeft = delay;
  }

  protected advanceCooldown(dt: number): boolean {
    this.cooldown -= dt;
    if (this.retryLeft > 0) this.retryLeft -= dt;
    return this.cooldown <= 0 && this.retryLeft <= 0;
  }

  // v1.8.0：倒计时累减的浮点尾差不能让已就绪的武器收到替换轴承
  override get remainingCooldown(): number | null { return this.cooldown > 1e-9 ? this.cooldown : 0; }

  override readyNow(): void {
    if (this.remainingCooldown !== null) this.cooldown = 0;
  }

  refundCooldown(seconds: number): void {
    this.cooldown = Math.max(0, this.cooldown - seconds);
  }
}

// v1.8.0：发牌、卡面和实际选择共用剩余时间，同值时保留栏位靠前的武器
export function longestCooldown(weapons: readonly Weapon[]): Weapon | undefined {
  let best: Weapon | undefined;
  let max = 0;
  for (const weapon of weapons) {
    const left = weapon.remainingCooldown;
    if (left !== null && left > max) {
      best = weapon;
      max = left;
    }
  }
  return best;
}
