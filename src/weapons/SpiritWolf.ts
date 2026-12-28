import type { Enemy } from '../entities/Enemy';
import { CONFIG } from '../game/config';
import { damp, distSq, levelValue, randRange, TAU } from '../game/math';
import type { World } from '../game/World';
import { rgba } from '../render/color';
import { reducedMotion } from '../render/motion';
import { drawGlow } from '../render/glow';
import { applyBurn, damageEnemy } from '../systems/Combat';
import { MAX_WEAPON_LEVEL, Weapon, type StatLabel, type StatTable, type WeaponId } from './Weapon';

type WolfStat = 'damage' | 'count' | 'hp' | 'bite';

export const WOLF_STATS: StatTable<WolfStat> = {
  damage: [10, 12, 15, 18, 22],
  // 1 级 1 只，每 3 级 +1（上限 4，当前等级上限内最多 2 只）
  count: [1, 1, 1, 2, 2],
  // 生命加厚（v0.7）：幽狼不再被围 5 秒就倒，玩家能清楚看到它随行扑咬
  hp: [90, 105, 125, 145, 170],
  bite: [0.8, 0.75, 0.7, 0.65, 0.6],
};

export const WOLF_LABELS: Readonly<Record<WolfStat, StatLabel>> = {
  damage: { label: '伤害' },
  count: { label: '幽狼数' },
  hp: { label: '生命' },
  bite: { label: '扑咬间隔', unit: 's', decimals: 2 },
};

export const WOLF_COLOR = '#ff7a3d';
export const WOLF_PRIME_COLOR = '#ffd166';
export const WOLF_PRIME = {
  extraCount: 1,
  hpMul: 1.6,
  damageMul: 1.4,
  respawn: 2.5,
  scaleMul: 1.22,
} as const;

/** 幽狼数量硬上限（协同「领地」可额外 +1） */
const MAX_WOLVES = 5;
/** 锁敌范围：6 格 */
const LOCK_RANGE = CONFIG.render.gridSize * 6;
/** 离玩家超过该距离就放弃目标、跑回玩家身边 */
const LEASH = LOCK_RANGE * 1.4;
/** 离玩家过远（如玩家高速移动）直接传送回身边 */
const TELEPORT = 900;
/** 被打死后的重生时间（v0.7 缩短，避免长时间"没有狼"） */
const RESPAWN = 5;
const RADIUS = 10;
const CHASE_SPEED = 320;
const ROAM_SPEED = 230;
/** 游荡时绕玩家的半径与角速度 */
const ROAM_RADIUS = 64;
const ROAM_SPIN = 0.9;
/** 速度平滑系数：越大转向越灵活 */
const STEER = 8;
const KNOCKBACK = 120;
/** 受击后的无敌时间 */
const INVULN = 0.75;
/** 扑咬时的前冲视觉时长 */
const LUNGE_TIME = 0.16;
/** 体型放大（v0.7）：在怪堆里一眼能认出来 */
const BODY_SCALE = 1.25;
/** 狼群围猎：2 只及以上幽狼盯住同一目标时触发围猎协同伤害倍率 */
const PACK_FLANK_MUL = 1.15;
/** 烬狼王群（wolf_prime）：每第 3 次扑咬触发余烬狼啸 AoE */
const PRIME_HOWL_EVERY = 3;
const PRIME_HOWL_RADIUS = 56;
const PRIME_HOWL_DMG_MUL = 0.55;

interface Wolf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  hp: number;
  dead: boolean;
  /** 死亡后的重生倒计时 */
  respawn: number;
  biteTimer: number;
  invuln: number;
  flash: number;
  lunge: number;
  /** 步态相位：驱动腿与尾巴摆动 */
  gait: number;
  /** T4 双头插座：每 4 次扑咬附灼烧 */
  swings: number;
  /** 游荡时在玩家周围的相位 */
  roam: number;
  target: Enemy | null;
}

/** 烬狼：召唤幽狼绕身游荡，锁定附近敌人扑咬；被打死后一段时间在玩家身边重生；prime=true 进化为「烬狼王群」 */
export class SpiritWolf extends Weapon {
  override readonly id: WeaponId;
  private readonly wolves: Wolf[] = [];
  /** 其他狼已锁定的目标，尽量让多只狼分散扑咬 */
  private readonly claimed = new Set<Enemy>();
  private readonly scratch: Enemy[] = [];
  /** 狼群护航编队共享旋转相位（保证任意数量幽狼严格等角分布，不叠点） */
  private packPhase = 0;

  constructor(private readonly prime = false) {
    super();
    this.id = prime ? 'wolf_prime' : 'wolf';
    if (prime) this.level = MAX_WEAPON_LEVEL;
  }

  // v1.8.0：向战场开放只读视图，复活和死亡仍由武器维护。
  wolvesForRender(): readonly Readonly<Wolf>[] {
    return this.wolves;
  }

  maxHpForRender(): number {
    return this.maxHp;
  }

  override deactivate(): void {
    this.wolves.length = 0;
  }

  private get maxHp(): number {
    return levelValue(WOLF_STATS.hp, this.level) * (this.prime ? WOLF_PRIME.hpMul : 1);
  }

  override update(dt: number, world: World): void {
    const player = world.player;
    const rawCount = levelValue(WOLF_STATS.count, this.level) + (this.prime ? WOLF_PRIME.extraCount : 0) + world.player.mods.extraWolves;
    const count = Math.min(this.prime ? MAX_WOLVES + 1 : MAX_WOLVES, rawCount);
    const maxHp = this.maxHp;
    while (this.wolves.length < count) this.wolves.push(this.spawn(world, maxHp));

    this.claimed.clear();
    for (const w of this.wolves) if (!w.dead && w.target && !w.target.dead) this.claimed.add(w.target);

    // 缓存移速倍率（追击与跟队游荡共用，防止加速流派/闪现后游荡狼脱节）
    const speedBoost = world.player.mods.summonSpeedMul * (1 + 0.08 * world.base('T2'));
    this.packPhase = (this.packPhase + ROAM_SPIN * dt) % TAU;
    const total = this.wolves.length;
    for (let wi = 0; wi < total; wi++) {
      const w = this.wolves[wi]!;
      if (w.dead) {
        w.respawn -= dt;
        if (w.respawn <= 0) this.revive(world, w, maxHp);
        continue;
      }
      w.biteTimer -= dt;
      w.invuln = Math.max(0, w.invuln - dt);
      w.flash = Math.max(0, w.flash - dt);
      w.lunge = Math.max(0, w.lunge - dt);
      w.roam = (w.roam + ROAM_SPIN * dt) % TAU;

      const toPlayer2 = distSq(w.x, w.y, player.x, player.y);
      if (toPlayer2 > TELEPORT * TELEPORT) {
        this.revive(world, w, w.hp);
        continue;
      }
      this.retarget(world, w, toPlayer2);

      // 期望速度：有目标时全速追击，否则按编队槽位严格等角环绕玩家护航（不再重叠成一团）
      let tx: number;
      let ty: number;
      let maxSpeed: number;
      if (w.target) {
        tx = w.target.x;
        ty = w.target.y;
        maxSpeed = CHASE_SPEED * speedBoost;
      } else {
        const slotAngle = this.packPhase + (wi / Math.max(1, total)) * TAU;
        tx = player.x + Math.cos(slotAngle) * ROAM_RADIUS;
        ty = player.y + Math.sin(slotAngle) * ROAM_RADIUS;
        maxSpeed = ROAM_SPEED * speedBoost;
      }
      const dx = tx - w.x;
      const dy = ty - w.y;
      const d = Math.hypot(dx, dy) || 1;
      const speed = w.target ? maxSpeed : Math.min(maxSpeed, d * 4);
      w.vx = damp(w.vx, (dx / d) * speed, STEER, dt);
      w.vy = damp(w.vy, (dy / d) * speed, STEER, dt);
      w.x += w.vx * dt;
      w.y += w.vy * dt;
      const moving = Math.hypot(w.vx, w.vy);
      if (moving > 12) w.heading = Math.atan2(w.vy, w.vx);
      w.gait += moving * dt * 0.09;

      if (w.target) this.tryBite(world, w);
      this.takeHits(world, w);
    }
  }

  /** 目标失效或被拉得太远时放弃，空闲时锁定 LOCK_RANGE 内最近的敌人 */
  private retarget(world: World, w: Wolf, toPlayer2: number): void {
    const player = world.player;
    const t = w.target;
    if (t && (t.dead || toPlayer2 > LEASH * LEASH || distSq(t.x, t.y, player.x, player.y) > LEASH * LEASH)) {
      this.claimed.delete(t);
      w.target = null;
    }
    if (w.target || toPlayer2 > LOCK_RANGE * LOCK_RANGE) return;
    const target =
      world.findNearestEnemy(w.x, w.y, LOCK_RANGE, this.claimed) ?? world.findNearestEnemy(w.x, w.y, LOCK_RANGE);
    if (target) {
      w.target = target;
      this.claimed.add(target);
    }
  }

  private tryBite(world: World, w: Wolf): void {
    const t = w.target;
    if (!t || w.biteTimer > 0) return;
    const reach = RADIUS + t.radius + 4;
    if (distSq(w.x, w.y, t.x, t.y) > reach * reach) return;
    w.biteTimer = levelValue(WOLF_STATS.bite, this.level) * world.player.mods.cooldownMul * (1 - 0.04 * world.base('T1'));
    w.lunge = LUNGE_TIME;
    w.swings++;
    const dx = t.x - w.x;
    const dy = t.y - w.y;
    const d = Math.hypot(dx, dy) || 1;
    w.heading = Math.atan2(dy, dx);
    // 狼群围猎协同：同目标被 ≥2 只幽狼同时锁定时触发围猎增伤
    let packCount = 0;
    for (const other of this.wolves) {
      if (!other.dead && other.target === t) packCount++;
    }
    const flankMul = packCount >= 2 ? PACK_FLANK_MUL : 1;
    const dmg = levelValue(WOLF_STATS.damage, this.level) * (this.prime ? WOLF_PRIME.damageMul : 1) * flankMul * world.player.mods.summonDamageMul;
    damageEnemy(world, t, dmg, dx / d, dy / d, KNOCKBACK, { weapon: this.id }); // v1.2 道具：召唤物伤害
    if (world.character.id === 'beast' || this.prime) applyBurn(t, dmg * 0.3, world);
    if (world.base('T4') > 0 && w.swings % 4 === 0) applyBurn(t, dmg * 0.15 * world.base('T4'), world);
    world.links?.fire('summonFifth', t, t.x, t.y);
    world.particles.burst(t.x - (dx / d) * t.radius, t.y - (dy / d) * t.radius, this.prime ? WOLF_PRIME_COLOR : WOLF_COLOR, 5, 160, { life: 0.22, size: 1.5 });
    // 烬狼王群（wolf_prime）：每第 3 次扑咬释放余烬狼啸，小范围溅射并引燃周围虫群
    if (this.prime && w.swings % PRIME_HOWL_EVERY === 0) {
      const howlDmg = dmg * PRIME_HOWL_DMG_MUL;
      const near = world.enemiesNear(t.x, t.y, PRIME_HOWL_RADIUS, this.scratch);
      for (const e of near) {
        if (e === t || e.dead || e.hp <= 0) continue;
        damageEnemy(world, e, howlDmg, e.x - t.x, e.y - t.y, KNOCKBACK * 0.5, { weapon: this.id });
        applyBurn(e, howlDmg * 0.3, world);
      }
      world.particles.ring(t.x, t.y, WOLF_PRIME_COLOR, PRIME_HOWL_RADIUS, 0.26, 3);
    }
  }

  /** 敌人接触伤害：狼不会被玩家伤害，只会被敌人碰撞扣血 */
  private takeHits(world: World, w: Wolf): void {
    if (w.invuln > 0) return;
    const [e] = world.enemiesNear(w.x, w.y, RADIUS, this.scratch);
    if (!e) return;
    w.hp -= e.damage;
    w.invuln = INVULN;
    w.flash = 0.12;
    if (w.hp > 0) return;
    w.dead = true;
    w.respawn = this.prime ? WOLF_PRIME.respawn : RESPAWN;
    w.target = null;
    world.particles.burst(w.x, w.y, this.prime ? WOLF_PRIME_COLOR : WOLF_COLOR, 18, 240, { life: 0.5, size: 2 });
    world.particles.burst(w.x, w.y, '#ffc977', 6, 90, { kind: 'dot', life: 0.7, size: 2.2, drag: 2 });
  }

  private spawn(world: World, hp: number): Wolf {
    const w: Wolf = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      heading: 0,
      hp,
      dead: false,
      respawn: 0,
      biteTimer: 0,
      invuln: 0,
      flash: 0,
      lunge: 0,
      gait: 0,
      swings: 0,
      roam: Math.random() * TAU,
      target: null,
    };
    this.revive(world, w, hp);
    return w;
  }

  /** 在玩家身边（重新）现身 */
  private revive(world: World, w: Wolf, hp: number): void {
    const player = world.player;
    const a = randRange(0, TAU);
    w.x = player.x + Math.cos(a) * 36;
    w.y = player.y + Math.sin(a) * 36;
    w.vx = 0;
    w.vy = 0;
    w.heading = a;
    w.hp = hp;
    w.dead = false;
    w.invuln = 1;
    w.target = null;
    const color = this.prime ? WOLF_PRIME_COLOR : WOLF_COLOR;
    world.particles.burst(w.x, w.y, color, 12, 150, { life: 0.4, size: 1.6 });
    world.particles.ring(w.x, w.y, color, 46, 0.4, 3);
  }

  override draw(ctx: CanvasRenderingContext2D): void {
    const maxHp = this.maxHp;
    const color = this.prime ? WOLF_PRIME_COLOR : WOLF_COLOR;
    const scale = BODY_SCALE * (this.prime ? WOLF_PRIME.scaleMul : 1);
    for (const w of this.wolves) {
      if (w.dead) continue;
      // v1.8.0：减闪时保留狼的本色和透明度，不改变受击与复活计时。
      const blink = !reducedMotion && w.invuln > 0 && Math.floor(w.invuln * 16) % 2 === 0;
      const alpha = blink ? 0.55 : 0.92;
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, color, w.x, w.y, RADIUS * 3.2 * scale, 0.7 * alpha);
      ctx.globalCompositeOperation = 'source-over';

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(w.x, w.y);
      ctx.rotate(w.heading);
      ctx.scale(scale, scale);
      // 扑咬时整体前冲
      if (w.lunge > 0) ctx.translate(Math.sin((w.lunge / LUNGE_TIME) * Math.PI) * 5, 0);
      drawWolfBody(ctx, w, color);
      ctx.restore();

      if (w.hp < maxHp) {
        const bw = 22;
        const y = w.y - RADIUS - 10;
        const ratio = Math.max(0, w.hp) / maxHp;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(w.x - bw / 2 - 0.5, y - 0.5, bw + 1, 3.5);
        ctx.fillStyle = ratio <= 0.4 ? '#ff5a5f' : color;
        ctx.fillRect(w.x - bw / 2, y, bw * ratio, 2.5);
      }
    }
  }
}

/** 俯视火狼剪影（朝 +x）：四腿交替摆动 + 尾巴甩动 + 尖吻 + 双耳 */
function drawWolfBody(ctx: CanvasRenderingContext2D, w: Wolf, color: string): void {
  const swing = Math.sin(w.gait * TAU);
  const body = !reducedMotion && w.flash > 0 ? '#fff1c9' : color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 腿：对角两两同相
  ctx.strokeStyle = rgba('#ff5a20', 0.9);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (const [lx, ly, phase] of [
    [6, -5, 1],
    [6, 5, -1],
    [-6, -5, -1],
    [-6, 5, 1],
  ] as const) {
    const s = swing * phase * 4;
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + s, ly + Math.sign(ly) * 4);
  }
  ctx.stroke();

  // 尾：随步态甩动的锥形火焰
  const tailSway = Math.sin(w.gait * TAU * 0.5 + 1) * 5;
  ctx.fillStyle = rgba('#ff5a20', 0.85);
  ctx.beginPath();
  ctx.moveTo(-9, -2.5);
  ctx.quadraticCurveTo(-17, tailSway * 0.5 - 3, -23, tailSway);
  ctx.quadraticCurveTo(-17, tailSway * 0.5 + 3, -9, 2.5);
  ctx.closePath();
  ctx.fill();

  // 躯干
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(0, 0, 11, 5.5, 0, 0, TAU);
  ctx.fill();

  // 头 + 尖吻
  ctx.beginPath();
  ctx.moveTo(8, -4.5);
  ctx.quadraticCurveTo(13, -4.5, 20, 0);
  ctx.quadraticCurveTo(13, 4.5, 8, 4.5);
  ctx.closePath();
  ctx.fill();

  // 双耳
  ctx.fillStyle = '#ffc977';
  ctx.beginPath();
  ctx.moveTo(10, -3.5);
  ctx.lineTo(8, -7.5);
  ctx.lineTo(13, -4);
  ctx.moveTo(10, 3.5);
  ctx.lineTo(8, 7.5);
  ctx.lineTo(13, 4);
  ctx.fill();

  // 脊背亮线 + 眼
  ctx.strokeStyle = rgba('#fff1c9', 0.7);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-8, 0);
  ctx.lineTo(9, 0);
  ctx.stroke();
  ctx.fillStyle = '#fff8e8';
  ctx.beginPath();
  ctx.arc(14, -1.8, 0.9, 0, TAU);
  ctx.moveTo(14.9, 1.8);
  ctx.arc(14, 1.8, 0.9, 0, TAU);
  ctx.fill();
}
