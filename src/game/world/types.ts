import type { BossProp } from '../../systems/BossProps';
import type { RewardState } from '../../systems/Rewards';
import { REWARD_BY_ID } from '../../systems/Rewards';
import type { WeaponId } from '../../weapons/Weapon';

export type ArmoryWeapon = Readonly<{ id: WeaponId; name: string; level: number }>;
export interface ArmoryOffer {
  readonly current: ArmoryWeapon;
  readonly next: ArmoryWeapon;
}

export interface BattleResult {
  readonly who: string;
  readonly line: string;
  readonly color: string;
  readonly duration: number;
}

/** 无线电呼叫字幕（波次、Boss 等），HUD 以打字机效果逐字显示 */
export interface Banner {
  who: string;
  line: string;
  color: string;
  warn?: string;
  stage?: 'gate' | 'cleared' | 'evac';
  cue?: 'lesson' | 'arrival' | 'defeat' | 'order';
  holdUntil?: number;
  result?: BattleResult;
  next?: Banner;
  time: number;
  duration: number;
}

/** 冰蛞蝓 / 织网者留下的减速水洼 */
export interface Puddle {
  x: number;
  y: number;
  readonly radius: number;
  readonly slowMul: number;
  readonly web: boolean;
  life: number;
  readonly maxLife: number;
}

/** 延时爆炸（爆炸词缀精英的遗爆） */
export interface PendingBlast {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
  readonly color: string;
  time: number;
  readonly maxTime: number;
}

/** 烬之母产下的卵 */
export interface Egg extends BossProp {
  readonly x: number;
  readonly y: number;
  time: number;
  readonly maxTime: number;
  dead: boolean;
}

export const DEFEAT_SECONDS = 1.5;
export const SEPARATION = 9;
export const DEATH_DURATION = 1.8;
export const BOSS_SUMMON_COUNT = 10;
export const COMBO_WINDOW = 2.2;
export const COMBO_MILESTONES: ReadonlySet<number> = new Set([10, 25, 50, 100, 150, 200, 300, 500]);
export const MAX_GEM_VALUE = 25;
export const ENEMY_SHOT_COLOR = '#c8f08a';
export const MAX_PUDDLES = 24;
export const BOSS_GEM_RING = 18;
export const LINEAR_QUERY_RADIUS = 250;
export const BOSS_FOCUS_RANGE = 220;
export const BOSS_SELF_DEFEND_RANGE = 64;
export const BOSS_FOCUS_HZ = 2.7;
export const TOP_K_MAX = 8;
export const FOCUS_PENALTY = 260 * 260;
export const RETARGET_RANGE = 320;
export const PARTICLE_VIEW_MARGIN = 80;
export const HOME_LINE_AT = 5.3;

export const isDeadEntity = (x: { dead: boolean }): boolean => x.dead;
export const isLifeExpired = (x: { life: number }): boolean => x.life <= 0;
export const isTimeExpired = (x: { time: number }): boolean => x.time <= 0;

/** 封条永久记录 + 奖励临时失效统一视图 */
export class UpgradeExclusions {
  private readonly sealed = new Set<string>();

  constructor(private readonly rewards: RewardState) {}

  add(key: string): this {
    this.sealed.add(key);
    return this;
  }

  has(key: string): boolean {
    return this.sealed.has(key) || this.rewards.unavailable(key);
  }

  *[Symbol.iterator](): IterableIterator<string> {
    yield* this.sealed;
    for (const id of REWARD_BY_ID.keys()) {
      const key = 'reward:' + id;
      if (!this.sealed.has(key) && this.rewards.unavailable(key)) yield key;
    }
  }

  get size(): number {
    let count = 0;
    for (const _key of this) count++;
    return count;
  }
}
