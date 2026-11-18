/** 敌方子弹：直线飞行，命中玩家后消失（与玩家投射物分开存放，互不干扰） */
export class EnemyBullet {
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
