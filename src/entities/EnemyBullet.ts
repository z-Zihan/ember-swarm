import type { Enemy } from './Enemy';

/** 敌方子弹：直线飞行，命中玩家后消失（与玩家投射物分开存放，互不干扰） */
export class EnemyBullet {
  // v1.8.0：实体射击和关主时间轴共用出手快照，施法者退场后仍能报出招式
  static fire(owner: Enemy, move: '射击' | '扇射' | '弹环' | '连发弹环', angle: number,
    speed: number, damage: number, life: number, color: string, offset = 0): EnemyBullet {
    const by = owner.isBoss ? `${owner.def.name} · ${move}` : undefined;
    const shot = new EnemyBullet(owner.x, owner.y, angle, speed, damage, life, color, by);
    if (offset) {
      shot.x += Math.cos(angle) * offset;
      shot.y += Math.sin(angle) * offset;
    }
    return shot;
  }

  readonly vx: number;
  readonly vy: number;
  readonly radius = 5;
  age = 0;
  dead = false;

  constructor(
    public x: number,
    public y: number,
    angle: number,
    speed: number,
    readonly damage: number,
    public life: number,
    readonly color: string,
    // v1.8.0：关主弹幕带上施法者和招式，普通敌弹沿用原来的死因
    readonly by?: string,
  ) {
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
  }

  update(dt: number): void {
    this.age += dt;
    this.life -= dt;
    if (this.life <= 0) {
      this.dead = true;
      return;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
}
