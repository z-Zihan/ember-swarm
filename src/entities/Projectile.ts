import { clamp, wrapAngle } from '../game/math';
import type { Enemy } from './Enemy';
import type { BulletVisual } from '../render/bulletLook';
import type { WeaponId } from '../weapons/Weapon';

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
  /** 命中回调（目录武器用它附加灼烧/冰缓/吸血/处决等修饰） */
  onHit?: (world: import('../game/World').World, enemy: Enemy, baseDmg: number, dealt: number, dx: number, dy: number) => void;
  /** v1.2.0：发射它的武器 id（角色擅长流派加成要知道伤害来自哪把武器） */
  weapon?: WeaponId;
  /** v1.0.8：子弹外观（形状/拖尾/拉伸/自转），缺省 null = 旧画法 */
  visual?: BulletVisual | null;
  /** v1.6.2：外观缩放（武器等级越高子弹略大；碰撞半径不变） */
  scale?: number;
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
  /** 影印弹（空仓铃 / 空白模具 / 回声火柴）：仅用于区分视觉 */
  echo?: boolean;
  /** 三脚底座 P16：本轮伤害倍率 */
  dmgMul?: number;
  readonly homingAssisted: boolean;
  readonly turnRate: number;
  readonly color: string;
  readonly knockback: number;
  target: Enemy | null;
  readonly onHit?: ProjectileInit['onHit'];
  /** v1.2.0 发射它的武器 id（缺省 = 手写武器/技能等不参与流派加成的来源） */
  readonly weapon?: WeaponId;
  /** 已命中过的敌人，防止同一发对同一目标重复结算 */
  readonly hitSet = new Set<Enemy>();
  dead = false;
  age = 0;
  /** v1.0.8：子弹外观（由发射它的武器解析一次；null 时按旧画法画） */
  visual: BulletVisual | null;
  /** v1.6.2：外观缩放，缺省 1 */
  readonly scale: number;

  constructor(init: ProjectileInit) {
    this.x = init.x;
    this.y = init.y;
    this.speed = init.speed * PROJ_MOD.speed;
    this.vx = Math.cos(init.angle) * this.speed;
    this.vy = Math.sin(init.angle) * this.speed;
    this.damage = init.damage;
    this.radius = init.radius * PROJ_MOD.size;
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
  }

  /** 返回这一帧是否真的改变了飞行方向。 */
  update(dt: number): boolean {
    let turned = false;
    this.age += dt;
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
