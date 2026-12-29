/**
 * 通用参数化武器引擎（v0.9）。
 *
 * 设计目的：把"一种武器 = 一个手写类"改成"一种武器 = 行为原型 + 数值表 + 修饰"，
 * 这样 150 种武器共享 12 个行为原型，数值由 catalog/weapons.ts 的数据表驱动，平衡靠统一的
 * DPS 预算公式（见 balance.ts）而不是逐个手调。
 *
 * 行为原型（archetype）：
 *   bolt      直线弹（扇形/连发）       missile   飞弹（默认直线，追踪仪被动使其转弯）
 *   orbit     环绕物                   nova      周期脉冲（击退）
 *   chain     链式跳跃                 beam      持续锥形（灼烧/冰缓）
 *   zone      落地区域（持续伤害/减速） lob       抛物线投掷（爆炸）
 *   boomerang 折返                     summon    召唤物（自主索敌）
 *   aura      常驻光环（每 tick 结算）  burst     环形弹幕
 *
 * 修饰（modifiers）：burn / chill / knock / pierce / lifesteal / execute / slowzone / web
 */
import type { World } from '../../game/World';
import { chillEnemy, onNovaEnd } from '../../systems/PassiveHooks';
import { TAU, randRange, removeWhere } from '../../game/math';
import { canHitEnemy, damageEnemy, applyBurn } from '../../systems/Combat';
import type { Enemy } from '../../entities/Enemy';
import { Projectile } from '../../entities/Projectile';
import { bulletColorOf, resolveBulletLook, type BulletVisual } from '../../render/bulletLook';
import { mix, rgba } from '../../render/color';
import { reducedMotion } from '../../render/motion';
import { drawEffectCone, drawEffectGlow, drawEffectSolid } from '../../render/effectSprites';
import type { Ally } from '../../game/Ally';
import { drawGlow } from '../../render/glow';
import { drawSummonSprite } from '../../render/summonSprites';
import { MAX_WEAPON_LEVEL, CooldownWeapon, type StatLabel, type WeaponId } from '../Weapon';
import { describeWeaponUpgrade, isSplitMissile, STONE_INNER_RADIUS, type WeaponOrigin } from './describe';

export type Archetype =
  | 'bolt'
  | 'missile'
  | 'orbit'
  | 'nova'
  | 'chain'
  | 'beam'
  | 'zone'
  | 'lob'
  | 'boomerang'
  | 'summon'
  | 'turret'
  | 'aura'
  | 'burst';

export type WeaponModifier = 'burn' | 'chill' | 'knock' | 'pierce' | 'lifesteal' | 'execute' | 'slowzone' | 'web';

/** 通用数值表：所有原型共用同一组字段，未用到的字段忽略 */
export interface GenericStats {
  readonly damage: readonly number[];
  readonly cooldown: readonly number[];
  readonly count: readonly number[];
  readonly range: readonly number[];
  readonly area: readonly number[];
  readonly duration: readonly number[];
}

export const GENERIC_LABELS: Readonly<Record<keyof GenericStats, StatLabel>> = {
  damage: { label: '伤害' },
  cooldown: { label: '冷却', unit: 's', decimals: 2 },
  count: { label: '数量' },
  range: { label: '范围' },
  area: { label: '半径' },
  duration: { label: '持续', unit: 's', decimals: 1 },
};

export interface WeaponSpec {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly archetype: Archetype;
  readonly stats: GenericStats;
  readonly modifiers: readonly WeaponModifier[];
  readonly summary: string;
  /** 流派归属（v1.2）：升级池里选了该流派时，这把「新武器」的权重 ×2（与原型标签加权取较大者） */
  readonly pref?: string;
  /** 弹速（bolt/missile/lob/boomerang） */
  readonly speed?: number;
  /** 弹体半径 */
  readonly radius?: number;
  /** 击退力度 */
  readonly knock?: number;
  /** 追踪转向（missile） */
  readonly turnRate?: number;
  /** 连发间隔（bolt） */
  readonly volleyGap?: number;
  /** 扇形张角（bolt/burst）弧度 */
  readonly spread?: number;
  /** 灼烧 dps 倍率（相对 damage） */
  readonly burnMul?: number;
  /** 冰缓：移速倍率 */
  readonly chillMul?: number;
  /** 链式：跳跃衰减 */
  readonly chainFall?: number;
  /** 召唤物：存在时长 */
  readonly summonLife?: number;
  /** 召唤物：移速 */
  readonly summonSpeed?: number;
  /** 光环 tick 间隔 */
  readonly tick?: number;
  /** 命中时吸血比例 */
  readonly lifesteal?: number;
  /** 处决：低于该血量比例直接击杀 */
  readonly executeAt?: number;
  /** 分裂：击杀时爆出 N 枚小弹 */
  readonly splinter?: number;
  /** 出处（v1.3）：哪一幕的班组打的；升级池给本幕武器加权、卡面角标用 */
  readonly origin?: WeaponOrigin;
}

export function levelValue(arr: readonly number[], lv: number): number {
  return arr[Math.min(arr.length, Math.max(1, lv)) - 1] ?? arr[0] ?? 0;
}

/** 公共静态谓词：消除 GenericWeapon 每步 6 处 removeWhere 闭包分配 */
const isDoneQueue = (x: { t: number }): boolean => x.t <= -50;
const isExpiredT = (x: { t: number }): boolean => x.t <= 0;
const isExpiredLife = (x: { life: number }): boolean => x.life <= 0;
/** v1.6.4：被摧毁的炮台从名单移除（等冷却重架）；阵亡的宠物保留等复活 */
const isMinionGone = (m: Minion): boolean => m.life <= 0 || (m.kind === 'turret' && !m.alive);

/** 通用武器实现 */
export class GenericWeapon extends CooldownWeapon {
  override readonly id: WeaponId;
  // v1.8.0：整轮等待可由替换轴承和醒炉钟清空
  protected override cooldown = 0;
  /** v1.7.7 分火：本武器当前登记占用的目标（见 pickTarget） */
  private aimTarget: Enemy | null = null;
  private queued = 0;
  private volleyTimer = 0;
  /** 本轮连发总发数（排布用） */
  private volleyTotal = 1;
  private angle = 0;
  private tickTimer = 0;
  private readonly scratch: Enemy[] = [];
  private readonly splashScratch: Enemy[] = [];
  /** 召唤物 */
  private readonly minions: Minion[] = [];
  /** v1.0.8 子弹外观缓存（按武器 + 修饰解析一次） */
  private bulletVisualCache: BulletVisual | null = null;
  /** 特效主色缓存（避免 draw 每帧重算 HSL） */
  private fxColor: string | null = null;
  /** 预计算 modifier 标志位，消除每帧/每弹闭包与线性 includes 查找 */
  private readonly modBurn: boolean;
  private readonly modChill: boolean;
  private readonly modKnock: boolean;
  private readonly modLifesteal: boolean;
  private readonly modExecute: boolean;
  private readonly modSlowzone: boolean;
  private readonly modWeb: boolean;
  private readonly modPierce: boolean;
  /** 复用弹体命中回调：全武器共享单一闭包，避免每发子弹新建 onHit 双层闭包 */
  private readonly boundOnHit: NonNullable<Projectile['onHit']>;
  /** 炮台 T4 第 4 枪附灼烧复用回调，避免每轮重新分配闭包 */
  private readonly boundTurretBurnOnHit: NonNullable<Projectile['onHit']>;
  /** 光束内芯单位长度渐变缓存（每把武器只建一次，零每帧分配） */
  private beamInnerGrad: CanvasGradient | null = null;
  private beamCoreGrad: CanvasGradient | null = null;
  private beamCoreColor = '';
  /** 环绕物 */
  private orbs = 0;
  /** orbit：每个敌人对每颗球的上次命中时间（每球独立冷却）；WeakMap 不阻止死亡敌人被 GC */
  private readonly orbHit = new WeakMap<Enemy, Map<number, number>>();
  /** 链式电弧的视觉（存 0.25s） */
  private readonly bolts: { x1: number; y1: number; x2: number; y2: number; t: number }[] = [];
  /** 区域（zone 原型落在地上的圈，自己管理生命周期以便绘制） */
  private readonly zones: { x: number; y: number; r: number; life: number; max: number }[] = [];
  private readonly pulses: { x: number; y: number; r: number; max: number; t: number; targets: number; baseCooldown: number }[] = [];
  private readonly splinters: { x: number; y: number; vx: number; vy: number; life: number; dmg: number }[] = [];
  /** 抛掷物待爆队列（lob） */
  private readonly pendingBlast: { x: number; y: number; r: number; dmg: number; t: number; knock: number }[] = [];

  constructor(readonly spec: WeaponSpec, readonly prime = false) {
    super();
    this.id = (prime ? `evo:${spec.id}` : spec.id) as WeaponId;
    if (prime) this.level = MAX_WEAPON_LEVEL;
    const mods = spec.modifiers;
    this.modBurn = mods.includes('burn');
    this.modChill = mods.includes('chill');
    this.modKnock = mods.includes('knock');
    this.modLifesteal = mods.includes('lifesteal');
    this.modExecute = mods.includes('execute');
    this.modSlowzone = mods.includes('slowzone');
    this.modWeb = mods.includes('web');
    this.modPierce = mods.includes('pierce');
    this.boundOnHit = (world, e, baseDmg, dealt, dx, dy, _shot) => {
      this.hit(world, e, 0, dx, dy, this.spec.knock ?? 60, baseDmg, false, dealt);
      // v1.8.0：炮台退场后，已发出的弹仍可能在击杀时新建减速区
      if (e.dead) world.registerInFlight(this);
    };
    this.boundTurretBurnOnHit = (world, e, baseDmg, dealt, dx, dy, shot) => {
      this.boundOnHit(world, e, baseDmg, dealt, dx, dy, shot);
      const t4 = world.base('T4');
      if (t4 > 0) applyBurn(e, baseDmg * 0.15 * t4, world);
    };
  }

  // v1.8.0：按实际召唤列表画底座，包含登记前的第一帧。
  minionsForRender(): readonly Readonly<Ally>[] {
    return this.minions;
  }

  override deactivate(world: World): void {
    // v1.8.0：先释放武器及随从的分火占用，再清掉武器内部的持续效果
    if (this.aimTarget) world.releaseFocus?.(this, this.aimTarget);
    this.aimTarget = null;
    for (const m of this.minions) this.dismissMinion(world, m);
    if (this.minions.length) world.unregisterAllies?.(this.minions);
    this.minions.length = 0;
    this.zones.length = 0;
    this.pulses.length = 0;
    this.bolts.length = 0;
    this.queued = 0;
    // v1.8.0：离场时只留下已投出的攻击，整局结束则全部清空
    if (world.ended) {
      this.splinters.length = 0;
      this.pendingBlast.length = 0;
    }
  }

  // v1.8.0：常驻攻击不重置。炮台仅在还有空位时可提前部署
  override get remainingCooldown(): number | null {
    switch (this.arch) {
      case 'orbit': case 'aura': case 'beam': case 'summon': return null;
      case 'turret':
        if (this.minions.length >= levelValue(this.spec.stats.count, this.level)) return null;
    }
    return super.remainingCooldown;
  }

  get arch(): Archetype {
    return this.spec.archetype;
  }

  // v1.8.0：逆光布只认仍有效的地面场，沿用严格小于半径的站位判定
  hasGroundZoneAt(x: number, y: number): boolean {
    for (const z of this.zones) {
      if (z.life > 0 && Math.hypot(z.x - x, z.y - y) < z.r) return true;
    }
    return false;
  }

  // v1.8.0：武器离场后只推进已发出的攻击，不再索敌、开火或登记随从
  get hasInFlight(): boolean {
    return this.pendingBlast.length + this.splinters.length + this.zones.length > 0;
  }

  override get evolved(): boolean {
    return this.prime;
  }

  private effectiveDamage(lv: number): number {
    return levelValue(this.spec.stats.damage, lv) * (this.prime ? 1.32 : 1);
  }

  updateInFlight(dt: number, world: World, dmg = this.effectiveDamage(this.level)): void {
    const s = this.spec;
    // 抛掷物待爆：到点范围伤害
    for (const b of this.pendingBlast) {
      b.t -= dt;
      if (b.t <= 0 && b.t > -50) {
        const hit = world.enemiesNear(b.x, b.y, b.r, this.scratch);
        for (const e of hit) this.hit(world, e, b.dmg, e.x - b.x, e.y - b.y, b.knock * 1.4, b.dmg);
        b.t = -99;
      }
    }
    if (this.pendingBlast.length > 0) removeWhere(this.pendingBlast, isDoneQueue);
    // 视觉衰减
    if (this.bolts.length > 0) {
      for (const b of this.bolts) b.t -= dt;
      removeWhere(this.bolts, isExpiredT);
    }
    if (this.zones.length > 0) {
      for (const z of this.zones) {
        z.life -= dt;
        if (this.modSlowzone || s.archetype === 'zone') {
          // 区域内持续伤害 + 减速
          const hit = world.enemiesNear(z.x, z.y, z.r, this.scratch);
          for (const e of hit) {
            if (s.archetype === 'zone') this.hit(world, e, dmg * dt * 2, 0, 0, 0, dmg, true);
            // v1.2.0（CC 试玩）：原来「留下减速区域」的武器（只有 slowzone、没有 burn/chill）一个分支都进不去，区域内 0 帧减速
            if (this.modSlowzone) chillEnemy(world, e, 0.3, s.chillMul ?? 0.6);
            if (s.archetype !== 'zone' && (this.modBurn || this.modChill)) this.hit(world, e, 0, 0, 0, 0, dmg, true);
          }
        }
      }
      removeWhere(this.zones, isExpiredLife);
    }
    if (this.pulses.length > 0) {
      // v1.8.0：目录脉冲瞬时命中，波纹结束才发返还，后续重叠波各算各的
      for (const pu of this.pulses) {
        pu.t -= dt;
        if (pu.t <= 0) onNovaEnd(world, this, pu.baseCooldown, pu.targets);
      }
      removeWhere(this.pulses, isExpiredT);
    }
    // 分裂弹
    if (this.splinters.length > 0) {
      for (const sp of this.splinters) {
        sp.life -= dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        const hit = world.enemiesNear(sp.x, sp.y, 6, this.scratch);
        for (const e of hit) {
          this.hit(world, e, sp.dmg, sp.vx, sp.vy, 20, sp.dmg);
          sp.life = 0;
          break;
        }
      }
      removeWhere(this.splinters, isExpiredLife);
    }
  }

  override update(dt: number, world: World): void {
    const p = world.player;
    const s = this.spec;
    const st = s.stats;
    const lv = this.level;
    const dmg = this.effectiveDamage(lv);
    const cd = levelValue(st.cooldown, lv) * (this.prime ? 0.85 : 1) * p.mods.cooldownMul;
    const extraPrimeCnt = this.prime ? (s.archetype === 'orbit' || s.archetype === 'chain' ? 2 : 1) : 0;
    const cnt = levelValue(st.count, lv) + extraPrimeCnt;
    const range = levelValue(st.range, lv) * (this.prime ? 1.2 : 1);
    // 近战原型（orbit/nova/aura）走 meleeAreaMul（已含协同范围 × 近战道具范围 × 主动技能范围 buff）；区域原型走 zoneAreaMul
    const area = levelValue(st.area, lv) * (this.prime ? 1.2 : 1) * (s.archetype === 'zone' || s.archetype === 'lob' ? p.mods.zoneAreaMul : s.archetype === 'orbit' || s.archetype === 'nova' || s.archetype === 'aura' ? p.mods.meleeAreaMul : 1);
    const dur = levelValue(st.duration, lv) * (this.prime ? 1.25 : 1);
    const knock = s.knock ?? 60;

    this.updateInFlight(dt, world, dmg);
    // 召唤物（v1.0.8：索敌缓存 0.25s；带 sprite 的画精灵图；炮台原地射击）
    // v1.2.0：索敌半径 300 → SUMMON_TARGET_RANGE，攻击带小范围溅射（流派标志手感）
    if (this.minions.length > 0) {
      const minionSpeedBoost = p.mods.summonSpeedMul * (1 + 0.08 * world.base('T2'));
      const totalMinions = this.minions.length;
      let petCount = 0;
      let petSlot = 0;
      for (let i = 0; i < totalMinions; i++) if (this.minions[i]!.kind === 'pet') petCount++;
      for (let mi = 0; mi < totalMinions; mi++) {
        const m = this.minions[mi]!;
        const petIndex = m.kind === 'pet' ? petSlot++ : 0;
        m.life -= dt;
        m.tick -= dt;
        m.hitCd = Math.max(0, m.hitCd - dt);
        // v1.6.4：宠物阵亡后等冷却，在玩家脚边满血复活
        if (!m.alive) {
          if (m.kind === 'pet') {
            m.reviveT = (m.reviveT ?? PET_REVIVE) - dt;
            if (m.reviveT <= 0) {
              const a = (petIndex / Math.max(1, petCount)) * TAU;
              m.x = p.x + Math.cos(a) * 38;
              m.y = p.y + Math.sin(a) * 38;
              m.hp = m.maxHp;
              m.alive = true;
              m.tick = 0;
              this.setMinionTarget(world, m, null);
              world.particles.burst(m.x, m.y, this.effectColor(), 14, 200, { life: 0.4, size: 2 });
            }
          }
          continue; // 被摧毁的炮台 / 阵亡的宠物不登记、不开火
        }
        world.registerAlly?.(m); // 登记给敌人索敌（部分离线检查脚本用的是假 world）
        if (m.speed === 0) {
          // 炮台：固定位置，周期性向射程内最近敌人发射（超构觉醒同时享受射程增益，零闭包分配）
          if (m.tick <= 0) {
            const turretRange = range;
            const t = this.minionTarget(world, m, turretRange, dt);
            if (t) {
              m.tick = 0.9 * p.mods.turretFireRateMul * (1 - 0.04 * world.base('T1'));
              m.facing = Math.atan2(t.y - m.y, t.x - m.x);
              m.swings = (m.swings ?? 0) + 1;
              const d = dmg * 0.9 * p.mods.turretDamageMul;
              const tSpeed = s.speed ?? 520;
              const effSpeed = Math.max(1, tSpeed * p.mods.projSpeedMul);
              const useT4 = world.base('T4') > 0 && m.swings % 4 === 0;
              world.projectiles.push(
                new Projectile({
                  x: m.x,
                  y: m.y,
                  angle: m.facing,
                  speed: tSpeed,
                  damage: d,
                  radius: s.radius ?? 4,
                  life: turretRange / effSpeed,
                  pierce: this.modPierce ? 3 : 0,
                  pierceFalloff: this.modPierce,
                  turnRate: 0,
                  color: s.color,
                  knockback: knock,
                  target: null,
                  visual: this.bulletVisual(),
                  scale: this.bulletScale(),
                  onHit: useT4 ? this.boundTurretBurnOnHit : this.boundOnHit,
                  weapon: this.id,
                }),
              );
              world.particles.burst(m.x + Math.cos(m.facing) * 10, m.y + Math.sin(m.facing) * 10, this.effectColor(), 3, 120, { kind: 'dot', life: 0.14, size: 1.4 });
            } else m.tick = 0.2;
          }
          continue;
        }
        // 宠物远距急速归队（闪现/高速位移后不再掉队在屏幕外打酱油）
        const distPlayer2 = (m.x - p.x) * (m.x - p.x) + (m.y - p.y) * (m.y - p.y);
        if (distPlayer2 > 680 * 680) {
          const a = world.time * 1.6 + (petIndex / Math.max(1, petCount)) * TAU;
          m.x = p.x + Math.cos(a) * 42;
          m.y = p.y + Math.sin(a) * 42;
          this.setMinionTarget(world, m, null);
          world.particles.burst(m.x, m.y, this.effectColor(), 8, 130, { kind: 'dot', life: 0.28, size: 1.6 });
          continue;
        }
        const target = this.minionTarget(world, m, SUMMON_TARGET_RANGE, dt);
        const petSpeed = m.speed * minionSpeedBoost;
        if (target) {
          const dx = target.x - m.x;
          const dy = target.y - m.y;
          const len = Math.hypot(dx, dy) || 1;
          m.facing = Math.atan2(dy, dx);
          if (len > 22) {
            m.x += (dx / len) * petSpeed * dt;
            m.y += (dy / len) * petSpeed * dt;
          }
          if (len < 30 && m.tick <= 0) {
            m.tick = 0.5 * p.mods.cooldownMul * (1 - 0.04 * world.base('T1'));
            m.swings = (m.swings ?? 0) + 1;
            const sd = dmg * p.mods.summonDamageMul; // v1.2 道具：召唤物伤害（CC 试玩：合并时丢失，21 件道具无效）
            const beastBurn = world.character.id === 'beast';
            this.hit(world, target, sd, dx, dy, knock, sd);
            if (beastBurn) applyBurn(target, sd * 0.3, world);
            if (world.base('T4') > 0 && m.swings % 4 === 0) applyBurn(target, sd * 0.15 * world.base('T4'), world);
            world.links?.fire('summonFifth', target, target.x, target.y);
            // 溅射：复用 splashScratch 数组，避免每击 .slice() 分配
            const near = world.enemiesNear(target.x, target.y, SUMMON_SPLASH_RADIUS, this.splashScratch);
            for (const e of near) {
              if (e !== target) {
                this.hit(world, e, sd * SUMMON_SPLASH_MUL, e.x - target.x, e.y - target.y, knock * 0.5, sd * SUMMON_SPLASH_MUL);
                if (beastBurn) applyBurn(e, sd * SUMMON_SPLASH_MUL * 0.3, world);
              }
            }
          }
        } else {
          // 无目标时按槽位均匀护航环绕主人，避免多只随从叠成一团
          const slotAngle = world.time * 1.6 + (petIndex / Math.max(1, petCount)) * TAU;
          const tx = p.x + Math.cos(slotAngle) * 44;
          const ty = p.y + Math.sin(slotAngle) * 44;
          const dx = tx - m.x;
          const dy = ty - m.y;
          const len = Math.hypot(dx, dy) || 1;
          if (len > 4) {
            m.facing = Math.atan2(dy, dx);
            const step = Math.min(len, petSpeed * dt);
            m.x += (dx / len) * step;
            m.y += (dy / len) * step;
          }
        }
      }
      // 炮台被摧毁即移除，并重新走一遍完整的放置冷却（一次性阵地：碎了不能马上补）；阵亡的宠物留在名单里等复活
      let turretLost = false;
      for (const m of this.minions) {
        if (m.kind === 'turret' && !m.alive) {
          turretLost = true;
          world.particles.burst(m.x, m.y, this.effectColor(), 12, 180, { kind: 'dot', life: 0.42, size: 1.9 });
        }
      }
      if (turretLost) {
        // v1.8.0：空位已出现，换成真正的部署冷却，重置后不再等上次的满位检查
        this.retryAfter(0);
        this.cooldown = Math.max(this.cooldown, cd);
      }
      for (let i = this.minions.length - 1; i >= 0; i--) {
        const gone = this.minions[i];
        if (gone && isMinionGone(gone)) {
          this.dismissMinion(world, gone);
          world.unregisterAlly?.(gone);
          this.minions.splice(i, 1);
        }
      }
    }

    // 光环：每 tick 结算（吃冷却加成）
    if (s.archetype === 'aura') {
      this.tickTimer -= dt;
      if (this.tickTimer <= 0) {
        this.tickTimer = (s.tick ?? 0.5) * p.mods.cooldownMul;
        const hit = world.enemiesNear(p.x, p.y, area, this.scratch);
        for (const e of hit) this.hit(world, e, dmg, e.x - p.x, e.y - p.y, knock, dmg);
      }
      return;
    }

    // 环绕物：常驻，按角度每帧结算（转速与单球命中冷却吃冷却加成）
    if (s.archetype === 'orbit') {
      this.orbs = cnt;
      const cdMul = Math.max(0.25, p.mods.cooldownMul);
      this.angle += dt * ((s.speed ?? 3) / cdMul);
      const hitCd = 0.35 * cdMul;
      for (let i = 0; i < cnt; i++) {
        const r = this.orbitRadius(i, area);
        const a = this.angle + (i / cnt) * Math.PI * 2;
        const ox = p.x + Math.cos(a) * r;
        const oy = p.y + Math.sin(a) * r;
        const hit = world.enemiesNear(ox, oy, (s.radius ?? 10) + 6, this.scratch);
        for (const e of hit) {
          let m = this.orbHit.get(e);
          if (!m) {
            m = new Map();
            this.orbHit.set(e, m);
          }
          const last = m.get(i) ?? -99;
          if (world.time - last < hitCd) continue;
          m.set(i, world.time);
          this.hit(world, e, dmg, Math.cos(a), Math.sin(a), knock, dmg);
        }
      }
      return;
    }

    // 持续锥形（beam）：逐帧平滑瞄准射程内最近敌人，tick 结算伤害并向前喷涌烈焰/冰霜/蚀能粒子
    if (s.archetype === 'beam') {
      const half = (s.spread ?? 0.5) / 2;
      const hit = world.enemiesNear(p.x, p.y, range, this.scratch);
      let target: Enemy | null = null;
      let best = Infinity;
      for (const e of hit) {
        if (!canHitEnemy(e)) continue;
        const dx = e.x - p.x, dy = e.y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < best) { best = d2; target = e; }
      }
      const fa = target ? Math.atan2(target.y - p.y, target.x - p.x) : Math.atan2(p.facing.y, p.facing.x);
      this.angle = fa;
      this.tickTimer -= dt;
      if (this.tickTimer <= 0) {
        this.tickTimer = (s.tick ?? 0.12) * p.mods.cooldownMul;
        const beamKnock = Math.max(knock, 16);
        let hitAny = false;
        for (const e of hit) {
          const a = Math.atan2(e.y - p.y, e.x - p.x);
          let d = a - fa;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          if (Math.abs(d) > half) continue;
          this.hit(world, e, dmg, Math.cos(fa), Math.sin(fa), beamKnock, dmg);
          hitAny = true;
        }
        // 实时沿喷射方向喷出池化火焰/冰晶/蚀能火星粒子（仅在锁敌开火时生成，零堆分配、零闲置噪点）
        if (target || hitAny) {
          const fx = this.effectColor();
          const hot = mix(fx, '#fff3c4', 0.45);
          const nx = p.x + Math.cos(fa) * 14;
          const ny = p.y + Math.sin(fa) * 14;
          const count = hitAny ? 3 : 2;
          for (let i = 0; i < count; i++) {
            const spreadA = fa + randRange(-half * 0.72, half * 0.72);
            const spd = randRange(230, 360) * Math.min(1.4, range / 180);
            world.particles.emit(
              i === 0 && this.modBurn ? 'dot' : 'spark',
              nx,
              ny,
              Math.cos(spreadA) * spd,
              Math.sin(spreadA) * spd,
              randRange(0.18, 0.34),
              i === 0 ? randRange(2.4, 3.8) : randRange(1.4, 2.4),
              i === 0 ? hot : fx,
              2.1,
              true,
            );
          }
        }
      }
      return;
    }

    // v1.8.0：索敌和等空位不计入整轮冷却
    const ready = this.advanceCooldown(dt);
    // 直线弹连发队列
    if (s.archetype === 'bolt' && this.queued > 0) {
      this.volleyTimer -= dt;
      if (this.volleyTimer <= 0) {
        this.volleyTimer = s.volleyGap ?? 0.08;
        this.queued--;
        const n = Math.max(1, this.volleyTotal);
        const slot = n - 1 - this.queued; // 0..n-1
        // v1.6.13：同一轮的多发不再前后挤在一条线上——左右错开并排飞出；
        // 配了 spread 的武器按 spread 均匀扇开（以前这个字段对直线弹没生效）
        const fan = n > 1 && s.spread ? ((slot - (n - 1) / 2) * s.spread) / (n - 1) : 0;
        this.fireBolt(world, this.angle + fan + randRange(-0.02, 0.02), dmg, range, knock, slot, n);
      }
    }
    // v1.8.0：重置时先打完已经排好的连发，不能覆盖余弹
    if (!ready || this.queued > 0) return;

    switch (s.archetype) {
      case 'bolt': {
        const t = this.pickTarget(world, p.x, p.y, range);
        if (!t) {
          this.retryAfter();
          return;
        }
        this.angle = Math.atan2(t.y - p.y, t.x - p.x);
        this.queued = cnt;
        this.volleyTotal = cnt;
        this.volleyTimer = 0;
        this.cooldown = cd;
        break;
      }
      case 'missile': {
        const targets = world.nearestEnemies(p.x, p.y, range, cnt, this.scratch);
        if (targets.length === 0) {
          this.retryAfter();
          return;
        }
        const onHit = this.missileHit(range);
        // 目标不足 cnt 时复用锁定已有目标（如单挑 Boss 时多发集火）
        for (let i = 0; i < cnt; i++) {
          const t = targets[i % targets.length];
          if (t) this.fireMissile(world, t, dmg, knock, i, cnt, onHit);
        }
        this.cooldown = cd;
        break;
      }
      case 'burst': {
        // 环形弹幕：有锁定目标时先对准目标双发聚焦点射，其余弹丸沿 360° 均匀散开，兼顾清群与点杀（总弹数仍严格等于 cnt）
        const t = this.nearest(world, p.x, p.y, range + 80);
        const base = t ? Math.atan2(t.y - p.y, t.x - p.x) : this.angle;
        if (t && cnt >= 3) {
          this.fireBolt(world, base - 0.1, dmg, range, knock, 0, 2);
          this.fireBolt(world, base + 0.1, dmg, range, knock, 1, 2);
          const ringN = cnt - 2;
          for (let i = 0; i < ringN; i++) {
            this.fireBolt(world, base + Math.PI / ringN + (i / ringN) * TAU, dmg, range, knock);
          }
        } else {
          for (let i = 0; i < cnt; i++) this.fireBolt(world, (i / cnt) * TAU + base, dmg, range, knock);
        }
        this.angle += 0.3;
        this.cooldown = cd;
        break;
      }
      case 'nova': {
        const hit = world.enemiesNear(p.x, p.y, area, this.scratch);
        // v1.8.0：范围查询按实体去重，跳过前一击连锁带走的目标，不能按波纹消退时的存活数算
        let targets = 0;
        for (const e of hit) {
          if (!canHitEnemy(e)) continue;
          if (this.hit(world, e, dmg, e.x - p.x, e.y - p.y, knock * 1.6, dmg) <= 0) continue;
          targets++;
          if (this.modChill) chillEnemy(world, e, 1, e.chillMul);
        }
        this.pulses.push({ x: p.x, y: p.y, r: area, max: area, t: 0.35, targets, baseCooldown: levelValue(st.cooldown, lv) });
        this.cooldown = cd;
        break;
      }
      case 'chain': {
        const first = this.pickTarget(world, p.x, p.y, range);
        if (!first) {
          this.retryAfter();
          return;
        }
        let cur: Enemy | null = first;
        let curDmg = dmg;
        const visited = new Set<Enemy>();
        let px = p.x;
        let py = p.y;
        for (let i = 0; i < cnt && cur; i++) {
          visited.add(cur);
          this.hit(world, cur, curDmg, cur.x - px, cur.y - py, 10, dmg);
          this.bolts.push({ x1: px, y1: py, x2: cur.x, y2: cur.y, t: 0.18 });
          px = cur.x;
          py = cur.y;
          curDmg *= s.chainFall ?? 0.85;
          cur = this.nearestExcept(world, px, py, (st.range[0] ?? 180) * 0.9, visited);
        }
        this.cooldown = cd;
        break;
      }
      case 'zone': {
        const castRange = Math.max(range, 240);
        const t = this.nearest(world, p.x, p.y, castRange);
        const bx = t ? t.x : p.x + p.facing.x * 120;
        const by = t ? t.y : p.y + p.facing.y * 120;
        // count > 1：围绕落点环形偏移放多个圈
        for (let i = 0; i < cnt; i++) {
          const a = (i / cnt) * Math.PI * 2;
          const off = cnt > 1 ? area * 0.8 : 0;
          this.pushZone(bx + Math.cos(a) * off, by + Math.sin(a) * off, area, dur);
        }
        this.cooldown = cd;
        break;
      }
      case 'lob': {
        // lob 的 stats.range 等于爆炸半径（约 70~90px），实际投掷索敌射程应至少 260px
        const castRange = Math.max(range, 260);
        const targets = world.nearestEnemies(p.x, p.y, castRange, cnt, this.scratch);
        if (targets.length === 0) {
          this.retryAfter();
          return;
        }
        for (const t of targets) this.fireLob(t.x, t.y, dmg, area, knock, dur);
        this.cooldown = cd;
        break;
      }
      case 'boomerang': {
        // v1.8.0：开火时对准射程内的敌人，边退边打也能打到追兵
        const base = this.aimBoomerang(world, range, cnt);
        for (let i = 0; i < cnt; i++) this.fireBoomerang(world, base + this.fanOffset(i), dmg, range, knock);
        this.cooldown = cd;
        break;
      }
      case 'summon': {
        const n = cnt + Math.floor(p.mods.summonCountAdd + 1e-9) + p.mods.extraSynergySummons; // v1.2 道具 + 协同领地：召唤数量
        const spd = (s.summonSpeed ?? 180) * p.mods.summonSpeedMul; // v1.2 道具：召唤物移速
        // v1.6.2：到冷却时不再整群重新生成（会闪现）。v1.6.4：宠物一直在场，阵亡的等 PET_REVIVE 秒复活，
        // 复活中的也算在数量里；这里只补足升级后多出来的那几只
        const owned = this.minions.filter((m) => m.kind === 'pet');
        // 升级后已有宠物的生命上限同步提高（补上差值）
        const petMax = Math.round((PET_HP_BASE + PET_HP_PER_LEVEL * (this.level - 1)) * (this.prime ? 1.35 : 1));
        for (const m of owned) {
          if (m.maxHp < petMax) {
            const add = petMax - m.maxHp;
            m.maxHp = petMax;
            if (m.alive) m.hp += add;
          }
        }
        for (let i = owned.length; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + this.angle;
          this.minions.push(this.makeMinion('pet', p.x + Math.cos(a) * 30, p.y + Math.sin(a) * 30, spd, summonSpriteOf(s.name)));
        }
        this.cooldown = cd;
        break;
      }
      case 'turret': {
        // v1.0.8 定点炮台：同时最多 cnt 座，每座占一个槽位。
        // v1.6.4（子涵：炮台不该收掉重新架设，固定的炮台是一种玩法）：架好以后一直钉在原地，直到被虫打碎；
        // 碎了（或升阶后多出槽位）才在冷却结束后于玩家面前架一座新的
        if (cnt <= 0) break;
        const mine = this.minions.filter((m) => m.kind === 'turret');
        if (mine.length >= cnt) {
          this.retryAfter(0.5);
          break;
        }
        const used = new Set(mine.map((m) => m.slot ?? 0));
        let slot = 0;
        while (used.has(slot)) slot++;
        const a = Math.atan2(p.facing.y, p.facing.x) + (slot - (cnt - 1) / 2) * 0.6;
        const dist = 70 + slot * 14;
        this.minions.push(this.makeMinion('turret', p.x + Math.cos(a) * dist, p.y + Math.sin(a) * dist, 0, turretSpriteOf(s.name), slot));
        this.cooldown = cd;
        break;
      }
      default:
        this.cooldown = cd;
    }
  }

  /** v1.6.4：生成一只召唤物（宠物 / 炮台），生命随武器等级成长 */
  private makeMinion(kind: 'turret' | 'pet', x: number, y: number, speed: number, sprite: string, slot?: number): Minion {
    const lv = this.level - 1;
    const hpMul = this.prime ? 1.35 : 1;
    const maxHp = Math.round((kind === 'turret' ? TURRET_HP_BASE + TURRET_HP_PER_LEVEL * lv : PET_HP_BASE + PET_HP_PER_LEVEL * lv) * hpMul);
    return {
      kind,
      x,
      y,
      life: Number.POSITIVE_INFINITY,
      speed,
      tick: 0.15 * (slot ?? 0),
      sprite,
      slot,
      radius: kind === 'turret' ? TURRET_RADIUS : PET_RADIUS,
      taunt: kind === 'turret' ? TURRET_TAUNT : PET_TAUNT,
      hp: maxHp,
      maxHp,
      alive: true,
      hitCd: 0,
    };
  }

  /** v1.0.8：本武器子弹的固定外观（形状/尾迹/颜色），按武器 id + 修饰解析一次 */
  /** v1.6.2：子弹随武器等级略微变大（只改外观，碰撞半径不变） */
  private bulletScale(): number {
    return 1 + 0.06 * (this.level - 1);
  }

  private bulletVisual(): BulletVisual {
    if (!this.bulletVisualCache) this.bulletVisualCache = resolveBulletLook(this.spec.color, this.spec.archetype, this.spec.modifiers, undefined, this.spec.id);
    return this.bulletVisualCache;
  }

  private dismissMinion(world: World, m: Minion): void {
    this.setMinionTarget(world, m, null);
    m.alive = false;
  }

  /** v1.7.7 分火：随从 / 炮台换目标时登记占用，让后选的去找没人打的敌人 */
  private setMinionTarget(world: World, m: Minion, t: Enemy | null): Enemy | null {
    if (m.target === t) return t;
    if (m.target) world.releaseFocus?.(m, m.target);
    m.target = t;
    if (t) world.claimFocus?.(m, t);
    return t;
  }

  /** v1.0.8 召唤物索敌：0.25s 缓存（按 dt 扣秒，Codex）；目标死亡/虚化/离开半径立即重搜 */
  private minionTarget(world: World, m: Minion, radius: number, dt: number): Enemy | null {
    const cur = m.target;
    if (cur && cur.hp > 0 && !cur.phased && (m.targetTtl ?? 0) > 0) {
      m.targetTtl = (m.targetTtl ?? 0) - dt;
      if (Math.hypot(cur.x - m.x, cur.y - m.y) <= radius) {
        // v1.7.7 分火：缓存期间如果发现好几个同伴都盯着同一个、附近还有别人没被管，就重新挑一次
        m.rethink = (m.rethink ?? 0) - dt;
        if (cur.focus > 1 && m.rethink <= 0) {
          m.rethink = 0.25;
          const alt = world.nearestUnclaimed?.(m.x, m.y, radius) ?? null;
          if (alt && alt !== cur) this.setMinionTarget(world, m, alt);
        }
        return m.target ?? null;
      }
    }
    const t = this.nearest(world, m.x, m.y, radius);
    this.setMinionTarget(world, m, t);
    m.targetTtl = 0.25;
    m.rethink = 0.35;
    return t;
  }

  /**
   * v1.7.7 分火：武器开火时选目标。最近敌人已被别的武器 / 随从盯着时，让给没人管的敌人；
   * 本武器上一次的目标先释放，再登记新目标。只有射程内确实有别的敌人才会换。
   */
  private pickTarget(world: World, x: number, y: number, r: number): Enemy | null {
    const t = this.nearest(world, x, y, r);
    if (this.aimTarget && this.aimTarget !== t) world.releaseFocus?.(this, this.aimTarget);
    if (t && t !== this.aimTarget) world.claimFocus?.(this, t);
    this.aimTarget = t;
    return t;
  }

  private nearest(world: World, x: number, y: number, r: number): Enemy | null {
    const list = world.nearestEnemies(x, y, r, 1, this.scratch);
    return list[0] ?? null;
  }

  private nearestExcept(world: World, x: number, y: number, r: number, skip?: ReadonlySet<Enemy>): Enemy | null {
    const list = world.nearestEnemies(x, y, r, 24, this.scratch);
    for (const e of list) if (!skip?.has(e)) return e;
    return null;
  }

  /** 统一命中结算：伤害 + 修饰（直接读预计算标志，零闭包） */
  private hit(world: World, e: Enemy, dmg: number, dx: number, dy: number, knock: number, baseDmg: number, fractional = false, dealt = 0): number {
    const len = Math.hypot(dx, dy) || 1;
    if (dmg > 0) dealt = damageEnemy(world, e, dmg, dx / len, dy / len, knock, { weapon: this.id, fractional });
    const wasChill = e.chillTime > 0;
    if (this.modBurn) applyBurn(e, baseDmg * (this.spec.burnMul ?? 0.3), world);
    if (this.spec.archetype === 'beam') world.links.fire('beamFocus', e, e.x, e.y);
    if (this.modChill) {
      chillEnemy(world, e, 1.2, this.spec.chillMul ?? 0.6);
    }
    // 联动事件：看敌人身上的状态（不论哪把武器加的）
    if (world.links) {
      // 灼烧 + 冰缓 同存（本次命中后）
      if (e.burning && e.chillTime > 0) world.links.fire('hitStatus', e, e.x, e.y);
      // 刃击冰缓者
      if (wasChill && (this.spec.archetype === 'boomerang' || this.spec.archetype === 'orbit')) world.links.fire('bladeChill', e, e.x, e.y);
      // 带击退的命中打到冰缓者（"推入区域"的近似）
      if (this.modKnock && wasChill) world.links.fire('pushedIntoZone', e, e.x, e.y);
      // 击杀冰缓者
      if (e.dead && wasChill) world.links.fire('killWhileChilled', e, e.x, e.y);
    }
    if (this.modLifesteal) {
      // v1.2.0（CC 试玩）：弹体路径的 dmg=0（伤害已由 World 结算），吸血要按实际结算伤害 dealt 算
      const heal = dealt * (this.spec.lifesteal ?? 0.05);
      // v1.8.0：武器自带吸血也受单挑契约束
      world.player.heal(heal, true);
    }
    if (this.modExecute && !e.dead && e.hp > 0 && e.hp < e.maxHp * (this.spec.executeAt ?? 0.15) && !e.def.isBoss) {
      damageEnemy(world, e, e.hp * 4 + 20, dx / len, dy / len, 0, { weapon: this.id, bypassShield: true });
    }
    if (this.spec.splinter && e.dead) {
      for (let i = 0; i < this.spec.splinter; i++) {
        const a = Math.random() * Math.PI * 2;
        this.splinters.push({ x: e.x, y: e.y, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260, life: 0.5, dmg: baseDmg * 0.4 });
      }
    }
    if (this.modSlowzone && e.dead) {
      this.pushZone(e.x, e.y, 40, 2);
    }
    if (this.modWeb && !e.dead) {
      e.snareTime = Math.max(e.snareTime, 0.6);
      e.snareMul = Math.min(e.snareMul, 0.5);
    }
    return dealt;
  }

  /** 第 slot 发（共 n 发）在枪口左右错开的距离：相邻两发并排、不重叠；发数多时整体不超过约 48px */
  private muzzleOffset(slot: number, n: number): number {
    if (n <= 1) return 0;
    const step = Math.min((this.spec.radius ?? 4) * 2.2 + 10, 48 / (n - 1));
    return (slot - (n - 1) / 2) * step;
  }

  private fireBolt(world: World, angle: number, dmg: number, range: number, knock: number, slot = 0, n = 1): void {
    const p = world.player;
    const speed = this.spec.speed ?? 520;
    const off = this.muzzleOffset(slot, n);
    const effSpeed = Math.max(1, speed * p.mods.projSpeedMul);
    world.projectiles.push(
      new Projectile({
        x: p.x + Math.cos(angle + Math.PI / 2) * off,
        y: p.y + Math.sin(angle + Math.PI / 2) * off,
        angle,
        speed,
        damage: dmg,
        radius: this.spec.radius ?? 4,
        life: range / effSpeed,
        pierce: this.modPierce ? 3 : 0,
        pierceFalloff: this.modPierce,
        turnRate: 0,
        color: this.spec.color,
        knockback: knock,
        target: null,
        visual: this.bulletVisual(),
        scale: this.bulletScale(),
        onHit: this.boundOnHit,
        weapon: this.id,
      }),
    );
  }

  // v1.8.0：石片环固定一片护身，画面与命中共用轨道，范围加成仍作用于外圈
  private orbitRadius(slot: number, outer: number): number {
    return this.id === 'g_orbit_01' && slot === 0 ? STONE_INNER_RADIUS : outer;
  }

  // v1.8.0：陨星锤和星陨纸鹤每轮共用一次裂弹，命中顺序可能与发射顺序不同
  private missileHit(range: number): NonNullable<Projectile['onHit']> {
    if (!isSplitMissile(this.id)) return this.boundOnHit;
    let split = false;
    return (world, e, baseDmg, dealt, dx, dy, shot) => {
      this.boundOnHit(world, e, baseDmg, dealt, dx, dy, shot);
      if (split || dealt <= 0) return;
      split = true;
      for (let i = 0; i < 2; i++) {
        const target = i === 0 && canHitEnemy(e) ? e : this.nearestExcept(world, shot.x, shot.y, range, shot.hasHits ? shot.hitSet : undefined);
        const angle = target ? Math.atan2(target.y - shot.y, target.x - shot.x) : Math.atan2(dy, dx);
        // 沿用出膛时的尺寸、速度与整轮强化，不复制命中回调或再触发开火奖励
        const child = new Projectile({
          x: shot.x, y: shot.y, angle, speed: shot.speed, radius: shot.radius, life: 2.2,
          damage: shot.damage / 2, pierce: 0, knockback: 0, turnRate: this.spec.turnRate ?? 6,
          color: shot.color, target, visual: shot.visual, scale: shot.scale, weapon: shot.weapon,
        }, true);
        if (i === 1) child.ignore = e;
        child.crit = shot.crit;
        child.dmgMul = shot.dmgMul;
        world.projectiles.push(child);
      }
    };
  }

  private fireMissile(world: World, target: Enemy, dmg: number, knock: number, slot: number, n: number, onHit: Projectile['onHit']): void {
    const p = world.player;
    const a = Math.atan2(target.y - p.y, target.x - p.x) + randRange(-0.04, 0.04);
    // v1.6.13：多发导弹同样左右错开，不打成一股
    const off = this.muzzleOffset(slot, n);
    world.projectiles.push(
      new Projectile({
        x: p.x + Math.cos(a + Math.PI / 2) * off,
        y: p.y + Math.sin(a + Math.PI / 2) * off,
        angle: a,
        speed: this.spec.speed ?? 380,
        damage: dmg,
        radius: this.spec.radius ?? 5,
        life: 2.2,
        pierce: this.modPierce ? 2 : 0,
        pierceFalloff: this.modPierce,
        // v1.2.0：追踪弹默认直线飞行，只有装了被动「追踪仪」才恢复转弯率（homingMul，0 = 不转向）
        homingAssisted: (this.spec.turnRate ?? 6) * p.mods.homingMul > 0,
        turnRate: (this.spec.turnRate ?? 6) * p.mods.homingMul,
        color: this.spec.color,
        knockback: knock,
        target,
        visual: this.bulletVisual(),
        scale: this.bulletScale(),
        onHit,
        weapon: this.id,
      }),
    );
  }

  private fireLob(tx: number, ty: number, dmg: number, area: number, knock: number, dur: number): void {
    // 抛物线用 zone 模拟落点：短暂延迟后在落点造成范围伤害 + 残留区域
    const flight = 0.35;
    if (this.modSlowzone) this.zones.push({ x: tx, y: ty, r: area, life: flight + dur, max: flight + dur });
    this.pendingBlast.push({ x: tx, y: ty, r: area, dmg, t: flight, knock });
  }

  // v1.8.0：瞄准和实射共用原来的扇形角度
  private fanOffset(i: number): number {
    return (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.45;
  }

  // v1.8.0：只在开火时看最近八个合法目标，优先关主，其余选能扫到更多近敌的方向
  private aimBoomerang(world: World, range: number, count: number): number {
    const p = world.player;
    const targets = world.nearestEnemies(p.x, p.y, range, 8, this.scratch);
    let angle = Math.atan2(p.facing.y, p.facing.x);
    let best = 0;
    for (const target of targets) {
      const base = Math.atan2(target.y - p.y, target.x - p.x);
      if (target.isBoss || targets.length === 1) return base;
      // 一只虫在多条射线上也只记一次，距离近的权重更高
      let covered = 0, score = 0;
      for (let i = 0; i < count; i++) {
        const a = base + this.fanOffset(i);
        const ux = Math.cos(a), uy = Math.sin(a);
        for (let j = 0; j < targets.length; j++) {
          const e = targets[j];
          if (!e || (covered & (1 << j))) continue;
          const dx = e.x - p.x, dy = e.y - p.y;
          const radius = e.radius + (this.spec.radius ?? 8);
          if (dx * ux + dy * uy < 0 || Math.abs(dx * uy - dy * ux) > radius) continue;
          covered |= 1 << j;
          score += 1 / (radius + Math.hypot(dx, dy));
        }
      }
      if (score > best) { best = score; angle = base; }
    }
    return angle;
  }

  private fireBoomerang(world: World, angle: number, dmg: number, range: number, knock: number): void {
    const p = world.player;
    // v1.8.0：同一发飞到端点再返回，不再排队生成第二发
    const speed = this.spec.speed ?? 420;
    const proj = new Projectile({
      x: p.x,
      y: p.y,
      angle,
      speed,
      damage: dmg,
      radius: this.spec.radius ?? 8,
      // v1.8.0：去程只飞一倍射程，按出手时加成后的弹速计算
      life: range / (speed * p.mods.projSpeedMul),
      boomerang: { owner: this, range, baseCooldown: levelValue(this.spec.stats.cooldown, this.level) },
      pierce: 99,
      turnRate: 0,
      color: this.spec.color,
      knockback: knock,
      target: null,
      visual: this.bulletVisual(),
      scale: this.bulletScale(),
      onHit: this.boundOnHit,
      weapon: this.id,
    });
    world.projectiles.push(proj);
  }

  // v1.8.0：持有和离场后的命中区域共用底色、边线、贴图和到期渐隐（统一采用元素色 fx，杜绝绿框套红焰）
  private drawGroundZones(ctx: CanvasRenderingContext2D, fx = this.effectColor()): void {
    // 区域
    for (const z of this.zones) {
      const zk = Math.min(1, z.life / 0.3);
      ctx.save();
      ctx.globalAlpha = 0.1 * zk;
      ctx.fillStyle = fx;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.34 * zk;
      ctx.strokeStyle = fx;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
      // v1.6.1：焦裂地面贴图（按语义元素色发光）盖在底色上；边界线保留，方便看清范围
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.78 * zk;
      drawEffectGlow(ctx, 'zone', fx, z.x, z.y, z.r, (z.x + z.y) * 0.01);
      ctx.restore();
    }
  }

  private pushZone(x: number, y: number, r: number, life: number): void {
    if (this.zones.length >= 24) this.zones.shift();
    this.zones.push({ x, y, r, life, max: life });
  }

  private effectColor(): string {
    if (this.fxColor === null) {
      this.fxColor = bulletColorOf(this.spec.color, this.spec.modifiers, this.spec.archetype, this.id);
    }
    return this.fxColor;
  }

  private ensureBeamGradients(ctx: CanvasRenderingContext2D, fx: string): void {
    if (this.beamCoreColor !== fx) {
      this.beamCoreColor = fx;
      const core = mix(fx, '#fff8dc', 0.55);
      const inner = ctx.createLinearGradient(0, 0, 1, 0);
      inner.addColorStop(0, rgba(core, 0.5));
      inner.addColorStop(0.32, rgba(fx, 0.3));
      inner.addColorStop(0.76, rgba(fx, 0.08));
      inner.addColorStop(1, rgba(fx, 0));
      this.beamInnerGrad = inner;

      const hot = ctx.createLinearGradient(0, 0, 1, 0);
      hot.addColorStop(0, rgba('#ffffff', 0.62));
      hot.addColorStop(0.38, rgba(core, 0.28));
      hot.addColorStop(0.78, rgba(core, 0));
      this.beamCoreGrad = hot;
    }
  }

  override draw(ctx: CanvasRenderingContext2D, world: World): void {
    const s = this.spec;
    const p = world.player;
    const fx = this.effectColor();
    this.drawPendingBlasts(ctx);
    this.drawGroundZones(ctx, fx);
    // 脉冲
    for (const pu of this.pulses) {
      const k = 1 - pu.t / 0.35;
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.65;
      ctx.strokeStyle = fx;
      ctx.lineWidth = 3 * (1 - k);
      ctx.beginPath();
      ctx.arc(pu.x, pu.y, pu.max * k, 0, TAU);
      ctx.stroke();
      ctx.restore();
      // v1.6.1：扩散的符文光环
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (1 - k) * 0.72;
      drawEffectGlow(ctx, 'aura', fx, pu.x, pu.y, pu.max * k);
      ctx.restore();
    }
    // 链式电弧：双层高能辉光（外层元素辉光 + 内层白亮核心，3 段锯齿高频跳电）
    for (const b of this.bolts) {
      const a = Math.min(1, b.t / 0.1);
      const dx = b.x2 - b.x1;
      const dy = b.y2 - b.y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const j1 = randRange(-9, 9);
      const j2 = randRange(-9, 9);
      const p1x = b.x1 + dx * 0.35 + nx * j1;
      const p1y = b.y1 + dy * 0.35 + ny * j1;
      const p2x = b.x1 + dx * 0.7 + nx * j2;
      const p2y = b.y1 + dy * 0.7 + ny * j2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = fx;
      ctx.globalAlpha = a * 0.55;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = a * 0.92;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.restore();
    }
    // 环绕物（绘制半径与 update 判定半径完全一致：含 prime 1.2x + 协同 + 近战道具 + 诗人战歌）
    if (s.archetype === 'orbit' && this.orbs > 0) {
      const outer = levelValue(s.stats.area, this.level) * (this.prime ? 1.2 : 1) * p.mods.meleeAreaMul;
      for (let i = 0; i < this.orbs; i++) {
        const r = this.orbitRadius(i, outer);
        const a = this.angle + (i / this.orbs) * TAU;
        const ox = p.x + Math.cos(a) * r;
        const oy = p.y + Math.sin(a) * r;
        // 旋刃尾迹弧光（按元素色绘制，增强高速切割动感）
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = fx;
        ctx.globalAlpha = 0.34;
        ctx.lineWidth = Math.max(2, (s.radius ?? 9) * 0.32);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, a - 0.44, a);
        ctx.stroke();
        drawGlow(ctx, fx, ox, oy, (s.radius ?? 9) * 3.1, 0.52);
        ctx.restore();
        // v1.6.1：三刃环绕物实物图（按语义元素色着色）；贴图没就绪时回退到色块
        if (drawEffectSolid(ctx, 'orb', fx, ox, oy, (s.radius ?? 9) * 3.8 * (1 + 0.05 * (this.level - 1)), a + Math.PI / 2 + world.time * 6)) continue;
        ctx.save();
        ctx.fillStyle = fx;
        ctx.beginPath();
        ctx.arc(ox, oy, s.radius ?? 9, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
    // 召唤物（v1.0.8：有精灵图画精灵，否则色块）
    // v1.6.2（子涵：宠物、武器升级，外形会变吗）：原来升到几级都长一个样。现在随从 / 炮台随武器等级变大，
    // 3 级起脚下多一圈蓝光、5 级换成金光；子弹也随之变大
    const tier = this.level >= MAX_WEAPON_LEVEL ? 2 : this.level >= 3 ? 1 : 0;
    const mSize = 40 * (1 + 0.06 * (this.level - 1));
    for (const m of this.minions) {
      if (!m.alive) continue; // 阵亡的宠物等复活，不画
      if (tier > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.45 + 0.15 * Math.sin(world.time * 5);
        ctx.strokeStyle = MINION_TIER_COLOR[tier];
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(m.x, m.y + mSize * 0.36, mSize * 0.42, mSize * 0.16, 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      if (m.sprite && drawSummonSprite(ctx, m.sprite, m.x, m.y, mSize, m.facing ?? 0, 1)) {
        // v1.6.4：炮台 / 宠物会被虫打，掉血后头顶显示一条生命条
        if (m.hp < m.maxHp) {
          const bw = mSize * 0.8;
          const by = m.y - mSize * 0.62;
          ctx.save();
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = 'rgba(0,0,0,0.7)';
          ctx.fillRect(m.x - bw / 2 - 1, by - 1, bw + 2, 6);
          ctx.fillStyle = m.hp / m.maxHp > 0.4 ? '#7fdc8a' : '#ff6b5e';
          ctx.fillRect(m.x - bw / 2, by, bw * Math.max(0, m.hp / m.maxHp), 4);
          ctx.restore();
        }
        continue;
      }
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.fillStyle = fx;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 7 * (mSize / 40), 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // 锥形喷射（火焰喷射器 / 极寒冷雾 / 裂解光束）：统一语义元素色 fx + 有机光锥贴图 + 平滑渐变火舌内芯 + 喷口炽光 + 流动光丝，彻底消除硬切扇形贴片与绿焰错色
    if (s.archetype === 'beam') {
      const fa = this.angle;
      const half = (s.spread ?? 0.5) / 2;
      const r = levelValue(s.stats.range, this.level) * (this.prime ? 1.2 : 1);
      const cosF = Math.cos(fa);
      const sinF = Math.sin(fa);
      const pulse = reducedMotion ? 1 : 0.9 + 0.1 * Math.sin(world.time * 22);
      const core = mix(fx, '#fff5d0', 0.58);
      // 1. 底层：按语义元素色 fx 着色的有机喷射锥贴图
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.82 * pulse;
      if (!drawEffectCone(ctx, fx, p.x, p.y, fa, r, half)) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.2 * pulse;
        ctx.fillStyle = fx;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.arc(p.x, p.y, r, fa - half, fa + half);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 2. 中层：无硬边平滑渐消火舌内芯（局部坐标单位长度渐变，远端柔和衰减至 0）
      this.ensureBeamGradients(ctx, fx);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(fa);
      ctx.globalCompositeOperation = 'lighter';
      ctx.scale(r, 1);
      if (this.beamInnerGrad) {
        ctx.fillStyle = this.beamInnerGrad;
        ctx.beginPath();
        ctx.moveTo(0.02, -0.06);
        ctx.lineTo(0.76, -0.34);
        ctx.quadraticCurveTo(0.92, 0, 0.76, 0.34);
        ctx.lineTo(0.02, 0.06);
        ctx.closePath();
        ctx.fill();
      }
      if (this.beamCoreGrad) {
        ctx.fillStyle = this.beamCoreGrad;
        ctx.beginPath();
        ctx.moveTo(0.02, -0.03);
        ctx.lineTo(0.54, -0.15);
        ctx.quadraticCurveTo(0.68, 0, 0.54, 0.15);
        ctx.lineTo(0.02, 0.03);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 3. 喷口炽热点燃辉光 + 流动火舌光丝
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, fx, p.x + cosF * 15, p.y + sinF * 15, 24 * pulse, 0.52);
      ctx.strokeStyle = core;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const ph = world.time * 13 + i * 1.37 + fa * 2.5;
        const len = r * (0.34 + 0.56 * ((Math.sin(ph) + 1) / 2));
        const off = (i / 5 - 0.5) * half * 1.55 + Math.sin(world.time * 16 + i * 2.1) * 0.04;
        ctx.globalAlpha = 0.24 + 0.2 * ((Math.cos(ph) + 1) / 2);
        ctx.lineWidth = 1 + (i % 2) * 0.9;
        ctx.beginPath();
        ctx.moveTo(p.x + cosF * 12, p.y + sinF * 12);
        ctx.lineTo(p.x + Math.cos(fa + off) * len, p.y + Math.sin(fa + off) * len);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 光环（绘制半径与 update 判定半径完全一致，统一采用语义元素色 fx）
    if (s.archetype === 'aura') {
      const r = levelValue(s.stats.area, this.level) * (this.prime ? 1.2 : 1) * p.mods.meleeAreaMul;
      ctx.save();
      ctx.globalAlpha = 0.09;
      ctx.fillStyle = fx;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.34;
      ctx.strokeStyle = fx;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
      // v1.6.1：缓慢转动的符文光环（按语义元素色发光），替代单一的描边圆
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.9;
      drawEffectGlow(ctx, 'aura', fx, p.x, p.y, r, world.time * 0.35);
      ctx.restore();
    }
    this.drawSplinters(ctx);
  }

  // v1.8.0：离场只画仍在结算的攻击。持有时保留落点、地面、武器本体、碎片的原顺序。
  drawInFlight(ctx: CanvasRenderingContext2D): void {
    this.drawPendingBlasts(ctx);
    this.drawGroundZones(ctx, this.effectColor());
    this.drawSplinters(ctx);
  }

  private drawPendingBlasts(ctx: CanvasRenderingContext2D): void {
    const fx = this.effectColor();
    // 待爆
    for (const b of this.pendingBlast) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = fx;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * (1 - b.t / 0.35), 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSplinters(ctx: CanvasRenderingContext2D): void {
    // 分裂弹
    for (const sp of this.splinters) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, sp.life / 0.2);
      ctx.fillStyle = this.spec.color;
      ctx.fillRect(sp.x - 2, sp.y - 2, 4, 4);
      ctx.restore();
    }
  }
}

/** v1.0.8 召唤物精灵映射：武器名 → public/summons/<key>.webp（没有映射的按名字关键词归到已有精灵） */
const SUMMON_SPRITE: Readonly<Record<string, string>> = {
  '猎犬哨': 'hound', '熔岩犬': 'hound', '霜狼群': 'hound',
  '碎石傀儡': 'golem', '盾卫傀儡': 'golem', '烬王亲卫': 'golem',
  '食腐鸦': 'crow', '火蜥蜴': 'hound', '冰狐': 'hound', '蜂群': 'swarm', '雷隼': 'falcon', '血蝠': 'bat',
};

/** v1.3.x 飞行召唤物专属精灵（public/summons/<key>.webp）：按名字关键词归到蜂群 / 乌鸦 / 猎隼 / 蝙蝠 */
const SUMMON_FLYER: readonly (readonly [RegExp, string])[] = [
  [/蜂|蛾/, 'swarm'], [/鸦/, 'crow'], [/隼|枭|雀/, 'falcon'], [/蝠/, 'bat'],
];

/** 名字里带这些字的召唤物按四足野兽处理（现有精灵只有猎犬 / 傀儡两种） */
const SUMMON_BEAST_WORDS = /犬|狼|豺|狐|蜥|鹿|犀|蟾|象|貂|鼬/;

/**
 * v1.2.0：weapons-v12 的 39 把召唤武器不在 SUMMON_SPRITE 里，随从原来画成半径 7 的纯色圆点；
 * 按名字关键词归到现有精灵（蜂 / 蛾 / 鸦 / 隼 / 蝠 → 对应飞行精灵，其余四足野兽 → 猎犬，剩下的 → 傀儡）。
 */
function summonSpriteOf(name: string): string {
  return SUMMON_SPRITE[name] ?? SUMMON_PET_ART[name]
    ?? SUMMON_FLYER.find(([re]) => re.test(name))?.[1]
    ?? (SUMMON_BEAST_WORDS.test(name) ? 'hound' : 'golem');
}

/**
 * v1.6.7 专属外观：39 把召唤武器按动物种类各有一个 3D 低模（public/summons/pet-<种类>.webp），
 * 没有专属图的（鸦 / 犬 / 蜂 / 隼 / 傀儡）沿用原有精灵，仍走下面的关键词归类。
 */
const SUMMON_PET_ART: Readonly<Record<string, string>> = {
  '灰蹄虫哨': 'pet-bug', '盐背甲虫笼': 'pet-saltbeetle', '锡皮甲虫': 'pet-saltbeetle', '瓷脚跳蚤盒': 'pet-flea', '炭头蛾灯': 'pet-moth',
  '霜翅双蛾盏': 'pet-moth', '骨尾鼠铃': 'pet-rat', '霜须蛐笼': 'pet-cricket', '锈足驮虫牌': 'pet-packbug', '焦糖缚足蛛匣': 'pet-spider',
  '琥珀织冠蛛卵': 'pet-spider', '云母雷蛛': 'pet-spider', '烬鬃冲锋豕角': 'pet-boar', '白瓷幼犀印': 'pet-rhino', '血珀髓蛭盅': 'pet-leech',
  '水银蛭': 'pet-leech', '税印裁首螳笼': 'pet-mantis', '霜壳螳螂': 'pet-mantis', '灰鲸撞钟槌': 'pet-whale', '红窑逐火蜥笛': 'pet-salamander',
  '硫磺蜥': 'pet-salamander', '霜陵挽车鹿铃': 'pet-deer', '烬海赤鳐旗': 'pet-ray', '白骨开城象印': 'pet-elephant',
  '万蜕虫后出巡辇': 'pet-queenbug', '冰釉狐': 'pet-fox', '蜡壳蟾蜍': 'pet-toad', '革甲蟑卫': 'pet-roach', '皮甲蜈蚣': 'pet-centipede',
  '铅壳盾蟹': 'pet-crab', '环城巡鸦笛': 'crow', '油纸鸦': 'crow', '盐关猎犬哨': 'hound', '黄铜哨犬': 'hound', '骨针蜂巢盒': 'swarm',
  '赤铜工蜂': 'swarm', '蜡翅夜枭': 'falcon', '万翎陨雀': 'falcon', '沥青傀儡': 'golem',
};

/** v1.6.7 炮台外观：武器名 → turret-<序号>（与 weapons-v12.ts 里 32 把炮台的先后顺序一致） */
const TURRET_ART: Readonly<Record<string, string>> = {
  '锈棚守门弩台': 'turret-1', '盐瓮喷珠台': 'turret-2', '灰巷短哨塔': 'turret-3', '骨轴弹片座': 'turret-4', '炭炉火籽台': 'turret-5',
  '霜檐滴针塔': 'turret-6', '糖丝绊虫机座': 'turret-7', '黑瓷双眼弩塔': 'turret-8', '钟舌逐客炮座': 'turret-9', '烬瓦巡火楼': 'turret-10',
  '朱印核税哨台': 'turret-11', '琥珀黏网转塔': 'turret-12', '盐脊透甲长台': 'turret-13', '冻钟报点塔': 'turret-14', '环城四闸联弩楼': 'turret-15',
  '灰海焚帆灯塔': 'turret-16', '终税裁决钟楼': 'turret-17', '铜管哨枪': 'turret-18', '汽阀速射台': 'turret-19', '松脂火哨': 'turret-20',
  '沥青胶炮': 'turret-21', '冰釉针塔': 'turret-22', '锡壳双管台': 'turret-23', '铆钉重机枪': 'turret-24', '蛛丝缚枪台': 'turret-25',
  '水银毒液台': 'turret-26', '蛾群引导塔': 'turret-27', '朱漆连珠楼': 'turret-28', '铬钢雷矛台': 'turret-29', '霜火轮转塔': 'turret-30',
  '蜡壳工蜂巢': 'turret-31', '陨铁要塞': 'turret-32',
};

/** 没有专属图的炮台（旧版哨戒铆钉枪等、技能哨戒炮、道具临时炮台）仍用通用炮台图 */
function turretSpriteOf(name: string): string {
  return TURRET_ART[name] ?? 'turret';
}

/** v1.6.2 随从等级光环色：下标 1 = 3~4 级（冰蓝），2 = 5 级（金色） */
const MINION_TIER_COLOR: readonly ['', string, string] = ['', '#5ec8ff', '#ffcf5e'];

/** v1.2.0 召唤物索敌半径（原 300：走位时随从经常找不到目标而干跟着玩家） */
const SUMMON_TARGET_RANGE = 400;
/** v1.2.0 召唤物攻击溅射半径与溅射伤害倍率 */
const SUMMON_SPLASH_RADIUS = 46;
const SUMMON_SPLASH_MUL = 0.5;

/**
 * v1.6.4（子涵：固定的炮台是一种玩法，炮台 / 宠物都要能引怪、能被打）：
 * 炮台钉在地上不再收起或搬家，会被虫打碎，碎了等冷却再架一座；单座输出约为单只宠物的 2 倍。
 * 宠物一直在场，会被虫打死，PET_REVIVE 秒后在玩家脚边复活。
 */
const TURRET_HP_BASE = 120;
const TURRET_HP_PER_LEVEL = 24;
const TURRET_RADIUS = 15;
/** 炮台嘲讽半径（约等于射程）：普通敌人进来就改打炮台 */
const TURRET_TAUNT = 240;
const PET_HP_BASE = 40;
const PET_HP_PER_LEVEL = 8;
const PET_RADIUS = 10;
const PET_TAUNT = 150;
const PET_REVIVE = 5;

interface Minion extends Ally {
  life: number;
  speed: number;
  tick: number;
  /** v1.0.8 精灵 key（public/summons/<key>.webp 8 帧环绕）；无则画色块 */
  sprite?: string;
  /** 朝向（弧度） */
  facing?: number;
  /** 索敌缓存（审阅者建议：召唤物每子步扫全场 → 0.25s 缓存） */
  target?: Enemy | null;
  targetTtl?: number;
  /** v1.7.7 分火：下次重新考虑目标的时间（按 dt 扣） */
  rethink?: number;
  /** 炮台槽位（0..cnt-1） */
  slot?: number;
  /** 宠物：距复活的剩余时间 */
  reviveT?: number;
  /** 炮台 / 宠物的等级外观随武器（绘制用） */
  tier?: number;
}

/**
 * 从 spec 生成升级描述（v1.3）：出手句 + 升级前后的实际数值（见 describe.ts 的 describeWeaponUpgrade）。
 * 玩家一眼看到"变了什么"。
 */
export function describeGeneric(spec: WeaponSpec, toLevel: number, fromLevel?: number): string {
  return describeWeaponUpgrade(spec, toLevel, fromLevel);
}
