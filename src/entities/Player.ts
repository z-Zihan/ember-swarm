import { CONFIG, xpToNextLevel } from '../game/config';
import type { Vec2 } from '../game/math';

/** 可通过升级卡提升的玩家属性 */
export const STAT_IDS = ['vitality', 'swiftness', 'magnet', 'might', 'haste', 'regen'] as const;
export type StatId = (typeof STAT_IDS)[number];

export const STAT_MAX_LEVEL = 5;

/** 每级属性带来的加成 */
export const STAT_STEP: Readonly<Record<StatId, number>> = {
  vitality: 20, // 最大生命 +20
  swiftness: 0.08, // 移速 +8%
  magnet: 0.35, // 拾取范围 +35%
  might: 0.12, // 伤害 +12%
  haste: 0.07, // 冷却 -7%
  regen: 0.5, // 每秒回复 +0.5
};

/**
 * 玩家实体：位置、生命、经验与各项属性。
 * 属性统一由 statLevels 推导（recalcStats），避免多处直接改数值导致状态不一致。
 */
export class Player {
  x = 0;
  y = 0;
  readonly radius = CONFIG.player.radius;

  maxHp: number = CONFIG.player.maxHp;
  hp: number = this.maxHp;
  speed: number = CONFIG.player.speed;
  /** 场地减速倍率（冰蛞蝓水洼等），由 World 每帧写入 */
  moveMul = 1;
  pickupRange: number = CONFIG.player.pickupRange;
  /** 伤害倍率 */
  might = 1;
  /** 冷却倍率（越小越快） */
  cooldownMul = 1;
  /** 每秒生命回复 */
  regen = 0;

  level = 1;
  xp = 0;
  xpToNext = xpToNextLevel(1);
  /** 尚未处理的升级次数（一次拾取可能连升多级） */
  pendingLevelUps = 0;

  /** 剩余无敌时间 */
  invuln = 0;
  /** 受击闪白计时 */
  flash = 0;
  /** 朝向（最近一次移动方向，单位向量） */
  readonly facing: Vec2 = { x: 1, y: 0 };
  moving = false;
  dead = false;

  readonly statLevels: Record<StatId, number> = {
    vitality: 0,
    swiftness: 0,
    magnet: 0,
    might: 0,
    haste: 0,
    regen: 0,
  };

  update(dt: number, move: Vec2): void {
    if (this.dead) return;
    this.moving = move.x !== 0 || move.y !== 0;
    if (this.moving) {
      this.x += move.x * this.speed * this.moveMul * dt;
      this.y += move.y * this.speed * this.moveMul * dt;
      this.facing.x = move.x;
      this.facing.y = move.y;
    }
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt);
    if (this.regen > 0) this.hp = Math.min(this.maxHp, this.hp + this.regen * dt);
  }

  /** 受到伤害；处于无敌帧时忽略并返回 false */
  takeDamage(amount: number): boolean {
    if (this.dead || this.invuln > 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.invuln = CONFIG.player.invulnTime;
    this.flash = 0.12;
    if (this.hp <= 0) this.dead = true;
    return true;
  }

  /** 治疗，返回实际回复量 */
  heal(amount: number): number {
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  addXp(amount: number): void {
    this.xp += amount;
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++;
      this.xpToNext = xpToNextLevel(this.level);
      this.pendingLevelUps++;
    }
  }

  upgradeStat(id: StatId): void {
    this.statLevels[id] = Math.min(STAT_MAX_LEVEL, this.statLevels[id] + 1);
    this.recalcStats();
  }

  /** 根据属性等级重新计算所有派生属性 */
  recalcStats(): void {
    const lv = this.statLevels;
    const base = CONFIG.player;
    const oldMax = this.maxHp;
    this.maxHp = base.maxHp + lv.vitality * STAT_STEP.vitality;
    // 生命上限提升的部分同时回复
    this.hp = Math.min(this.maxHp, this.hp + Math.max(0, this.maxHp - oldMax));
    this.speed = base.speed * (1 + lv.swiftness * STAT_STEP.swiftness);
    this.pickupRange = base.pickupRange * (1 + lv.magnet * STAT_STEP.magnet);
    this.might = 1 + lv.might * STAT_STEP.might;
    this.cooldownMul = 1 - lv.haste * STAT_STEP.haste;
    this.regen = lv.regen * STAT_STEP.regen;
  }
}
