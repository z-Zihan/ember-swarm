import { clamp, wrapAngle } from '../game/math';
import type { Enemy } from './Enemy';
import type { BulletVisual } from '../render/bulletLook';
import type { CooldownWeapon, WeaponId } from '../weapons/Weapon';

/** v1.2 道具：玩家投射物的弹速 / 弹体倍率（Player.recalcStats 写入；敌人子弹走 EnemyBullet，不受影响） */
export const PROJ_MOD = { speed: 1, size: 1 };

export interface ProjectileInit {
  x: number;
  y: number;
  angle: number;
  speed: number;
  damage: number;
  radius: number;
  life: number;
  /** 可命中的敌人数量 */
  pierce: number;
  /** v1.7.11：靠穿透修饰获得的穿透要收递减代价；回旋镖等自带的穿透不收 */
  pierceFalloff?: boolean;
  /** 发射时是否用到了追踪仪的转向加成 */
  homingAssisted?: boolean;
  /** 追踪转向速度（弧度/秒），0 为直线飞行 */
  turnRate: number;
  color: string;
  knockback: number;
  target: Enemy | null;
  // v1.8.0：回旋镖记录出手时的武器和射程，换装后不向同名新武器返还
  boomerang?: { readonly owner: CooldownWeapon; readonly range: number; readonly baseCooldown: number };
  /** 命中回调（目录武器用它附加灼烧/冰缓/吸血/处决等修饰） */
  onHit?: (world: import('../game/World').World, enemy: Enemy, baseDmg: number, dealt: number, dx: number, dy: number, shot: Projectile) => void;
  /** v1.2.0：发射它的武器 id（角色擅长流派加成要知道伤害来自哪把武器） */
  weapon?: WeaponId;
  /** v1.0.8：子弹外观（形状/拖尾/拉伸/自转），缺省 null = 旧画法 */
  visual?: BulletVisual | null;
  /** v1.6.2：外观缩放（武器等级越高子弹略大；碰撞半径不变） */
  scale?: number;
  /** 必暴击标志（诡术师镜面反弹弹等） */
  crit?: boolean;
}

/** 通用投射物（目前用于飞弹，后续新武器可复用） */
export class Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly speed: number;
  /** 发射时的基础伤害；穿透命中不同目标时各自回传实伤。 */
  readonly damage: number;
  readonly radius: number;
  life: number;
  pierce: number;
  pierceFalloff?: boolean;
  /** 烫手纪念币：本轮必暴击 */
  crit?: boolean;
  /** 影印弹与尾针不重复施加原武器的命中效果 */
  echo?: boolean;
  /** 三脚底座 P16：本轮伤害倍率 */
  dmgMul?: number;
  readonly homingAssisted: boolean;
  readonly turnRate: number;
  readonly color: string;
  readonly knockback: number;
  target: Enemy | null;
  // v1.8.0：第二枚追击弹不能锁回或撞回原目标，也不把它算进穿透次数
  ignore?: Enemy;
  readonly onHit?: ProjectileInit['onHit'];
  /** v1.2.0 发射它的武器 id（缺省 = 手写武器/技能等不参与流派加成的来源） */
  readonly weapon?: WeaponId;
  /** 已命中过的敌人（按需懒分配 Set：单发命中仅存单个引用，避免每秒数百个无用 Set 引发 GC 抖动） */
  private _hitSet: Set<Enemy> | null = null;
  private _firstHit: Enemy | null = null;
  private _hitCount = 0;
  dead = false;
  age = 0;
  /** 穿透命中瞬闪计时（0~0.11s），用于绘制穿透高光脉冲 */
  hitFlash = 0;
  /** v1.0.8：子弹外观（由发射它的武器解析一次；null 时按旧画法画） */
  visual: BulletVisual | null;
  /** v1.6.2：外观缩放，缺省 1 */
  readonly scale: number;

  // v1.8.0：每发独立记录折返点和回收状态，去程最后一次碰撞仍属去程
  readonly boomerang?: ProjectileInit['boomerang'];
  private distanceLeft = 0;
  returning = false;
  caught = false;

  get hitCount(): number {
    return this._hitCount;
  }

  get hasHits(): boolean {
    return this._hitCount > 0;
  }

  /** 兼容外部读取命中集合；仅在真正访问完整 Set 时才按需分配 */
  get hitSet(): Set<Enemy> {
    if (this._hitSet === null) {
      this._hitSet = new Set<Enemy>();
      if (this._firstHit !== null) {
        this._hitSet.add(this._firstHit);
        this._firstHit = null;
      }
    }
    return this._hitSet;
  }

  hasHit(enemy: Enemy): boolean {
    return this._hitSet !== null ? this._hitSet.has(enemy) : this._firstHit === enemy;
  }

  recordHit(enemy: Enemy): number {
    this._hitCount++;
    if (this._hitSet !== null) {
      this._hitSet.add(enemy);
    } else if (this._firstHit === null) {
      this._firstHit = enemy;
    } else {
      this._hitSet = new Set<Enemy>([this._firstHit, enemy]);
      this._firstHit = null;
    }
    return this._hitCount;
  }

  clearHits(): void {
    this._hitCount = 0;
    this._firstHit = null;
    this._hitSet?.clear();
  }

  constructor(init: ProjectileInit, finalSizeAndSpeed = false) {
    this.boomerang = init.boomerang;
    this.distanceLeft = init.boomerang?.range ?? 0;
    this.x = init.x;
    this.y = init.y;
    this.speed = finalSizeAndSpeed ? init.speed : init.speed * PROJ_MOD.speed;
    this.vx = Math.cos(init.angle) * this.speed;
    this.vy = Math.sin(init.angle) * this.speed;
    this.damage = init.damage;
    this.radius = finalSizeAndSpeed ? init.radius : init.radius * PROJ_MOD.size;
    this.life = init.life;
    this.pierce = init.pierce;
    this.pierceFalloff = init.pierceFalloff === true;
    this.homingAssisted = init.homingAssisted === true;
    this.turnRate = init.turnRate;
    this.color = init.color;
    this.knockback = init.knockback;
    this.target = init.target;
    this.onHit = init.onHit;
    this.weapon = init.weapon;
    this.visual = init.visual ?? null;
    this.scale = init.scale ?? 1;
    this.crit = init.crit;
  }

  // v1.8.0：复制成品弹，不再乘弹速与尺寸。保留来源和穿透规则，命中集合独立，不复制异常回调
  copyEcho(mul: number, offset: number, angleOffset = 0, color = this.color): Projectile {
    const angle = Math.atan2(this.vy, this.vx) + angleOffset;
    const c = new Projectile({
      x: this.x - Math.sin(angle) * offset, y: this.y + Math.cos(angle) * offset, angle,
      speed: this.speed, radius: this.radius, life: this.life, damage: this.damage * mul,
      pierce: this.pierce, pierceFalloff: this.pierceFalloff, knockback: this.knockback,
      homingAssisted: this.homingAssisted, turnRate: this.turnRate, target: this.target,
      color, visual: this.visual, scale: this.scale, weapon: this.weapon, boomerang: this.boomerang,
    }, true);
    c.echo = true;
    c.crit = this.crit;
    c.dmgMul = this.dmgMul;
    return c;
  }

  // v1.8.0：去程按射程截到端点，回程按折返时距离留出 0.45 秒追人的余量
  private flyBoomerang(dt: number, player: { x: number; y: number; radius: number }): void {
    if (!this.returning && this.distanceLeft <= 0) {
      this.returning = true;
      this.clearHits();
      this.pierce = 99;
      this.life = Math.hypot(player.x - this.x, player.y - this.y) / this.speed + 0.45;
    }
    if (!this.returning) {
      // 末步按剩余路程收尾，不能因寿命先减到零而丢掉端点碰撞和整段回程
      const travel = this.distanceLeft <= this.speed * dt + 1e-9 ? this.distanceLeft : this.speed * dt;
      this.distanceLeft -= travel;
      this.life = this.distanceLeft / this.speed;
      this.x += this.vx * travel / this.speed;
      this.y += this.vy * travel / this.speed;
      return;
    }
    this.life -= dt;
    if (this.life <= 0) {
      this.dead = true;
      return;
    }
    const dx = player.x - this.x, dy = player.y - this.y;
    const d = Math.hypot(dx, dy);
    this.vx = dx / (d || 1) * this.speed;
    this.vy = dy / (d || 1) * this.speed;
    const travel = Math.min(d, this.speed * dt);
    this.x += this.vx * travel / this.speed;
    this.y += this.vy * travel / this.speed;
    this.caught = d - travel <= player.radius + this.radius;
  }

  /** 返回这一帧是否真的改变了飞行方向。 */
  update(dt: number, player?: { x: number; y: number; radius: number }): boolean {
    let turned = false;
    this.age += dt;
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt);
    if (this.boomerang && player) {
      this.flyBoomerang(dt, player);
      return false;
    }
    this.life -= dt;
    if (this.life <= 0) {
      this.dead = true;
      return false;
    }
    const t = this.target;
    if (t && !t.dead && this.turnRate > 0) {
      const current = Math.atan2(this.vy, this.vx);
      const desired = Math.atan2(t.y - this.y, t.x - this.x);
      const maxTurn = this.turnRate * dt;
      const angle = current + clamp(wrapAngle(desired - current), -maxTurn, maxTurn);
      turned = Math.abs(angle - current) > 1e-6 && this.speed > 0;
      this.vx = Math.cos(angle) * this.speed;
      this.vy = Math.sin(angle) * this.speed;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    return turned;
  }
}
