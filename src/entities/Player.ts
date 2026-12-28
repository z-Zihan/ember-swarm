import type { CharacterSpec } from '../systems/Characters';
import { CONFIG, xpToNextLevel } from '../game/config';
import type { Vec2 } from '../game/math';
import type { BaseLevels } from '../systems/BaseTree';
import { emptyItems, ITEM_BY_ID, itemBonuses, type ItemLevels } from '../systems/Items';
import type { MutationModifiers } from '../systems/Mutations';
import type { SynergyDef } from '../systems/Synergies';
import { PROJ_MOD } from './Projectile';
import {
  computeModifiers,
  emptyPassiveLevels,
  REGEN_HOLD,
  REGEN_INTERVAL,
  passiveMaxLevel,
  type PassiveId,
  type PlayerModifiers,
} from '../systems/Passives';

/**
 * 玩家实体：位置、生命、经验与各项属性。
 * 属性统一由被动等级推导（recalcStats → PlayerModifiers），避免多处直接改数值导致状态不一致。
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
  /** Boss 冲击附加的减速（持续型，与场地减速分开） */
  slamSlowTime = 0;
  slamSlowMul = 1;
  /** 临时盾（逆光布 / 空投）：先于生命扣减 */
  shield = 0;
  /** 格挡层数（屏息阀）：每层挡 6 点 */
  block = 0;
  pickupRange: number = CONFIG.player.pickupRange;
  /** 本局异变的修正层（由 World 开局写入，玩家侧乘区在 recalcStats 中并入 mods） */
  mutation: MutationModifiers | null = null;
  /** 局外基地改装等级（由 World 开局写入，在 recalcStats 中并入 mods） */
  base: BaseLevels | null = null;
  /** 当前激活的构筑协同（由 World 在武器变化时刷新，recalcStats 中并入 mods） */
  synergies: readonly SynergyDef[] = [];
  /** 本局主角（属性修正在 recalcStats 中并入） */
  character: CharacterSpec | null = null;
  /** 被动道具汇总出的属性修正（武器伤害/冷却等统一读这里） */
  mods: PlayerModifiers = computeModifiers(emptyPassiveLevels());
  /** recalcStats 算出的基础冷却/范围（技能 buff 在此之上叠乘，见 World.update） */
  baseCooldownMul = 1;
  baseAreaMul = 1;
  baseMeleeAreaMul = 1;
  /** 再生苔回复计时 */
  regenTimer: number = REGEN_INTERVAL;
  /** 玩家自己的累计游戏时间（秒），用于判断「受伤后多久」 */
  private clock = 0;
  /** 最近一次真正掉血的时刻（clock）；-Infinity = 本局还没受过伤 */
  lastHurtAt = -Infinity;

  /** 再生类回血是否处于失效期：受伤后 REGEN_HOLD 秒内不生效 */
  get regenHeld(): boolean {
    return this.clock - this.lastHurtAt < REGEN_HOLD;
  }

  level = 1;
  xp = 0;
  /** 本局累计获得的经验（不随升级扣减，信用点结算读取） */
  totalXp = 0;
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
  /** 补锅片 P22：本帧治疗溢出量（updateRewards 读取后清零） */
  healOverflow = 0;
  /** 单挑契：治疗无效 */
  healBlocked = false;
  // v1.8.0：轻装急送按包含基地加成的完整生命上限打折
  pactHpMul = 1;

  readonly passiveLevels = emptyPassiveLevels();
  /** v1.2 道具：id → 等级（效果经 recalcStats 并入 mods；世界侧乘区由 World.refreshItemMods 并入 difficulty） */
  readonly items: ItemLevels = emptyItems();

  constructor(private readonly onPositionChanged: () => void) {}

  // v1.8.0：移动、技能和机关统一写完两个坐标再采样，不能等到下一步或只看最后一次位移
  moveBy(dx: number, dy: number): void {
    this.x += dx;
    this.y += dy;
    this.onPositionChanged();
  }

  update(dt: number, move: Vec2): void {
    // v1.8.0：烬环先收缩，原地不动或当步被烬环烧倒也要检查当前位置
    if (this.dead) return this.moveBy(0, 0);
    this.moveBy(move.x * this.speed * this.moveMul * dt, move.y * this.speed * this.moveMul * dt);
    this.moving = move.x !== 0 || move.y !== 0;
    if (this.moving) {
      this.facing.x = move.x;
      this.facing.y = move.y;
    }
    this.clock += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt);
    if (this.mods.regenPerSec > 0 && !this.regenHeld && this.hp < this.maxHp) this.heal(this.mods.regenPerSec * dt, true);
    this.slamSlowTime = Math.max(0, this.slamSlowTime - dt);
  }

  /** 推进再生苔计时，到点时回复并返回实际回复量（否则 0）；受伤后的失效期内计时暂停 */
  tickRegen(dt: number): number {
    const amount = this.mods.regenPerTick;
    if (this.dead || amount <= 0 || this.regenHeld) return 0;
    this.regenTimer -= dt;
    if (this.regenTimer > 0) return 0;
    this.regenTimer += REGEN_INTERVAL;
    return this.heal(amount);
  }

  /** 受到伤害；处于无敌帧时忽略并返回 false */
  takeDamage(amount: number): boolean {
    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, amount);
      this.shield -= absorbed;
      amount -= absorbed;
      if (amount <= 0) return false;
    }
    if (this.block > 0 && amount > 0) {
      this.block--;
      amount = Math.max(0, amount - 6);
      if (amount <= 0) return false;
    }
    if (this.dead || this.invuln > 0) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.lastHurtAt = this.clock;
    // S2 缓冲跟：受击保护延长 0.06s×r
    this.invuln = CONFIG.player.invulnTime + 0.06 * (this.base?.S2 ?? 0);
    this.flash = 0.12;
    if (this.hp <= 0) this.dead = true;
    return true;
  }

  /**
   * 真实伤害（烬环烬烧）：无视无敌帧、不触发新的无敌帧，避免与接触伤害互相吞跳。
   * 返回实际扣除量。
   */
  takeTrueDamage(amount: number): number {
    if (this.dead || amount <= 0) return 0;
    const before = this.hp;
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp < before) this.lastHurtAt = this.clock;
    this.flash = 0.12;
    if (this.hp <= 0) this.dead = true;
    return before - this.hp;
  }

  /** 治疗，返回实际回复量（v1.2：道具的治疗倍率在这里乘入，覆盖宝箱 / 升级 / 道具 / 技能等全部治疗来源） */
  // v1.8.0：吸血等原本直接加血的来源也遵守禁疗，保留其原定数额和不转盾的规则
  heal(amount: number, fixed = false): number {
    if (this.healBlocked || this.dead) return 0;
    if (!fixed) amount *= this.mods.healMul;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    const got = this.hp - before;
    if (!fixed) this.healOverflow += Math.max(0, amount - got);
    return got;
  }

  addXp(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.xp += amount;
    this.totalXp += amount;
    while (this.xp >= this.xpToNext) {
      this.xp -= this.xpToNext;
      this.level++;
      this.xpToNext = xpToNextLevel(this.level);
      this.pendingLevelUps++;
    }
  }

  /** 已获得（等级 > 0）的被动种类数，用于被动栏位上限判定 */
  get passiveCount(): number {
    let n = 0;
    for (const id of Object.keys(this.passiveLevels) as PassiveId[]) if (this.passiveLevels[id] > 0) n++;
    return n;
  }

  /** v1.2 道具 +1 级（未登记或已满级时忽略），返回是否生效；世界侧乘区由调用方（World.addItem）刷新 */
  upgradeItem(id: string): boolean {
    const def = ITEM_BY_ID.get(id);
    if (!def || (this.items[id] ?? 0) >= def.max) return false;
    this.items[id] = (this.items[id] ?? 0) + 1;
    this.recalcStats();
    return true;
  }

  /** 被动 +1 级（已满级时忽略），返回是否生效 */
  upgradePassive(id: PassiveId): boolean {
    if (this.passiveLevels[id] >= passiveMaxLevel(id)) return false;
    this.passiveLevels[id]++;
    this.recalcStats();
    return true;
  }

  /** 根据被动等级重新计算所有派生属性 */
  recalcStats(keepRatio = this.pactHpMul !== 1): void {
    const base = CONFIG.player;
    this.mods = computeModifiers(this.passiveLevels, this.mutation ?? undefined, this.base ?? undefined, this.synergies, itemBonuses(this.items));
    // 主角属性修正并入
    const ch = this.character;
    const chHp = ch?.mods.hp ?? 1;
    const chSp = ch?.mods.speed ?? 1;
    const chDmg = ch?.mods.damage ?? 1;
    const chCd = ch?.mods.cooldown ?? 1;
    const chPk = ch?.mods.pickup ?? 1;
    const chAr = ch?.mods.armor ?? 1;
    this.mods = {
      ...this.mods,
      speedMul: this.mods.speedMul * chSp,
      damageMul: this.mods.damageMul * chDmg,
      cooldownMul: this.mods.cooldownMul * chCd,
      pickupMul: this.mods.pickupMul * chPk,
      contactDamageMul: this.mods.contactDamageMul * chAr,
    };
    this.speed = base.speed * this.mods.speedMul;
    this.pickupRange = base.pickupRange * this.mods.pickupMul;
    this.baseCooldownMul = this.mods.cooldownMul;
    this.baseAreaMul = this.mods.areaMul;
    this.baseMeleeAreaMul = this.mods.meleeAreaMul;
    PROJ_MOD.speed = this.mods.projSpeedMul;
    PROJ_MOD.size = this.mods.projSizeMul;
    // 异变的最大生命倍率：按比例调整当前血量
    // S1 厚帆布：最大生命 +5×r
    const fullMax = Math.round(base.maxHp * this.mods.hpMul * chHp) + 5 * (this.base?.S1 ?? 0);
    const newMax = Math.max(1, Math.round(fullMax * this.pactHpMul));
    if (newMax !== this.maxHp) {
      const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
      this.maxHp = newMax;
      // v1.8.0：再生和环伤能留下不足 1 点生命，切换上限不能把活人舍入成 0
      const hp = this.maxHp * ratio;
      this.hp = Math.min(this.maxHp, keepRatio ? hp : Math.round(hp));
    }
  }
}
