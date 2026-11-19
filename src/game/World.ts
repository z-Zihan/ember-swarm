import { Chest } from '../entities/Chest';
import { Enemy, ENEMY_DEFS, type EnemyDef } from '../entities/Enemy';
import { EnemyBullet } from '../entities/EnemyBullet';
import { Gem } from '../entities/Gem';
import { Player } from '../entities/Player';
import type { Projectile } from '../entities/Projectile';
import { Camera } from '../render/Camera';
import { CreatureFx } from '../render/creatureFx';
import { PALETTE } from '../render/color';
import { FloatingTexts } from '../render/FloatingText';
import { ParticleSystem } from '../render/Particles';
import type { SoundFx } from '../systems/Audio';
import { damageEnemy, emitShards, killEnemy, tickBurn } from '../systems/Combat';
import { Spawner, waveParams } from '../systems/Spawner';
import { SpatialHash } from '../systems/SpatialHash';
import { WEAPON_DEFS } from '../weapons/registry';
import type { Weapon, WeaponId } from '../weapons/Weapon';
import { CONFIG } from './config';
import { distSq, removeWhere, TAU, type Vec2 } from './math';

/** 无线电呼叫字幕（波次、Boss 等），HUD 以打字机效果逐字显示 */
export interface Banner {
  /** 呼叫方标签，如「避难所呼叫」 */
  who: string;
  /** 字幕正文 */
  line: string;
  color: string;
  /** 可选的屏幕警报横幅文字（Boss 等重大事件） */
  warn?: string;
  time: number;
  duration: number;
}

/** 敌人之间的分离力度 */
const SEPARATION = 9;
/** 玩家死亡后到进入结算前的演出时长 */
const DEATH_DURATION = 1.8;
/** 单只 Boss 召唤的小怪数量 */
const BOSS_SUMMON_COUNT = 10;
/** 大额经验拆分成多颗宝石时，单颗的最大值 */
const MAX_GEM_VALUE = 25;
/** 敌方子弹颜色：白芯 + 酸绿光晕，与玩家投射物区分 */
export const ENEMY_SHOT_COLOR = '#c8f08a';

/**
 * 一局游戏的全部运行时状态与模拟逻辑。
 * 每次开新局都创建新的 World，天然保证状态干净。
 */
export class World {
  readonly player = new Player();
  readonly enemies: Enemy[] = [];
  readonly projectiles: Projectile[] = [];
  /** 敌方投射物（荆棘炮的子弹） */
  readonly enemyProjectiles: EnemyBullet[] = [];
  readonly gems: Gem[] = [];
  readonly chests: Chest[] = [];
  readonly weapons: Weapon[] = [];

  readonly particles = new ParticleSystem(CONFIG.render.maxParticles);
  readonly texts = new FloatingTexts(CONFIG.render.maxFloatTexts);
  readonly camera = new Camera();
  readonly enemyGrid = new SpatialHash<Enemy>(64);
  readonly spawner = new Spawner();
  /** 生物附带的纯表现粒子（扬尘、引信火花） */
  private readonly creatureFx = new CreatureFx();

  /** 本局已进行的游戏时间（不含暂停/升级） */
  time = 0;
  kills = 0;
  /** 顿帧剩余时间：大于 0 时冻结模拟，强化打击感 */
  hitstop = 0;
  banner: Banner | null = null;
  boss: Enemy | null = null;
  /** 当前视口尺寸（CSS 像素），由 Game 在每帧同步，用于刷怪距离计算 */
  viewW = 1280;
  viewH = 720;

  private deathTimer = 0;
  private readonly scratch: Enemy[] = [];

  constructor(readonly audio: SoundFx) {
    this.addWeapon('missile');
  }

  /** 玩家死亡且演出结束 */
  get isOver(): boolean {
    return this.player.dead && this.deathTimer <= 0;
  }

  // ───────────────────────── 武器 ─────────────────────────

  getWeapon(id: WeaponId): Weapon | undefined {
    return this.weapons.find((w) => w.id === id);
  }

  addWeapon(id: WeaponId): void {
    if (this.getWeapon(id)) return;
    this.weapons.push(WEAPON_DEFS[id].create());
  }

  // ───────────────────────── 生成 ─────────────────────────

  spawnEnemy(def: EnemyDef, x: number, y: number, hpMul: number, speedMul: number): Enemy {
    const e = new Enemy(def, x, y, hpMul, speedMul);
    this.enemies.push(e);
    return e;
  }

  /** 掉落经验：大额拆成多颗，超出上限时合并进最早的宝石 */
  dropXp(x: number, y: number, total: number): void {
    let remaining = total;
    while (remaining > 0) {
      const value = Math.min(remaining, MAX_GEM_VALUE);
      remaining -= value;
      if (this.gems.length >= CONFIG.gem.maxCount) {
        const oldest = this.gems[0];
        if (oldest) {
          oldest.value += value;
          continue;
        }
      }
      this.gems.push(new Gem(x, y, value));
    }
  }

  spawnChest(x: number, y: number): void {
    this.chests.push(new Chest(x, y));
  }

  announce(who: string, line: string, color: string, duration: number, warn?: string): void {
    this.banner = { who, line, color, warn, time: 0, duration };
  }

  // ───────────────────────── 查询 ─────────────────────────

  /** 与圆 (x, y, r) 相交的存活敌人（精确判定） */
  enemiesNear(x: number, y: number, r: number, out: Enemy[]): Enemy[] {
    this.enemyGrid.query(x, y, r, out);
    removeWhere(out, (e) => {
      if (e.dead) return true;
      const rr = r + e.radius;
      return distSq(x, y, e.x, e.y) > rr * rr;
    });
    return out;
  }

  /** range 内距离最近的 count 个敌人，按距离升序写入 out */
  nearestEnemies(x: number, y: number, range: number, count: number, out: Enemy[]): Enemy[] {
    this.enemiesNear(x, y, range, out);
    out.sort((a, b) => distSq(x, y, a.x, a.y) - distSq(x, y, b.x, b.y));
    if (out.length > count) out.length = count;
    return out;
  }

  /** range 内最近的敌人，可排除一组敌人（如已被穿透过的） */
  findNearestEnemy(x: number, y: number, range: number, exclude?: ReadonlySet<Enemy>): Enemy | null {
    let best: Enemy | null = null;
    let bestD = Infinity;
    for (const e of this.enemiesNear(x, y, range, this.scratch)) {
      if (exclude?.has(e)) continue;
      const d = distSq(x, y, e.x, e.y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  // ───────────────────────── 模拟 ─────────────────────────

  update(dt: number, move: Vec2): void {
    this.camera.update(dt);
    this.updateBanner(dt);

    // 顿帧：只让相机继续震动，其余全部冻结
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }

    if (this.player.dead) {
      // 死亡演出：怪物继续围上来，粒子继续飞，然后进入结算
      this.deathTimer -= dt;
      this.rebuildGrid();
      this.updateEnemies(dt);
      this.updateEnemyProjectiles(dt);
      this.creatureFx.update(dt, this);
      this.particles.update(dt);
      this.texts.update(dt);
      removeWhere(this.enemies, (e) => e.dead);
      removeWhere(this.enemyProjectiles, (b) => b.dead);
      return;
    }

    this.time += dt;
    this.spawner.update(dt, this);
    this.player.update(dt, move);

    this.rebuildGrid();
    this.updateEnemies(dt);
    for (const w of this.weapons) w.update(dt, this);
    this.updateProjectiles(dt);
    this.updateEnemyProjectiles(dt);
    this.updateContactDamage();
    this.updatePickups(dt);

    this.creatureFx.update(dt, this);
    this.particles.update(dt);
    this.texts.update(dt);
    this.camera.follow(this.player.x, this.player.y, dt);

    removeWhere(this.enemies, (e) => e.dead);
    removeWhere(this.projectiles, (p) => p.dead);
    removeWhere(this.enemyProjectiles, (b) => b.dead);
    removeWhere(this.gems, (g) => g.dead);
    removeWhere(this.chests, (c) => c.dead);
  }

  private updateBanner(dt: number): void {
    if (!this.banner) return;
    this.banner.time += dt;
    if (this.banner.time >= this.banner.duration) this.banner = null;
  }

  private rebuildGrid(): void {
    this.enemyGrid.clear();
    for (const e of this.enemies) if (!e.dead) this.enemyGrid.insert(e);
  }

  private updateEnemies(dt: number): void {
    const { player } = this;
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.update(dt, player.x, player.y);

      // 分离：把重叠的邻居推开，避免怪物挤成一个点；只移动自己，邻居会在它自己的回合处理
      for (const o of this.enemyGrid.query(e.x, e.y, e.radius, this.scratch)) {
        if (o === e || o.dead) continue;
        const dx = e.x - o.x;
        const dy = e.y - o.y;
        const minD = e.radius + o.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD || d2 < 0.0001) continue;
        const d = Math.sqrt(d2);
        // 体型越大越难被推动
        const weight = o.radius / (e.radius + o.radius);
        const push = (minD - d) * SEPARATION * weight * dt;
        e.x += (dx / d) * push;
        e.y += (dy / d) * push;
      }

      if (e.def.summonInterval > 0 && !player.dead) {
        e.summonTimer -= dt;
        if (e.summonTimer <= 0) {
          e.summonTimer = e.def.summonInterval;
          this.summonAround(e);
        }
      }

      const ranged = e.def.ranged;
      if (ranged && !player.dead) {
        e.fireTimer -= dt;
        if (e.fireTimer <= 0 && distSq(e.x, e.y, player.x, player.y) < ranged.fireRange * ranged.fireRange) {
          e.fireTimer = ranged.fireInterval;
          const a = Math.atan2(player.y - e.y, player.x - e.x);
          this.enemyProjectiles.push(
            new EnemyBullet(e.x, e.y, a, ranged.shotSpeed, ranged.shotDamage, ranged.shotLife, ENEMY_SHOT_COLOR),
          );
          this.particles.burst(e.x, e.y, e.def.color, 4, 120, { life: 0.2, size: 1.5 });
          this.audio.play('spit');
        }
      }

      if (e.def.bomb && e.fuse === 0) this.detonate(e);

      tickBurn(this, e, dt);
    }
  }

  /** 自爆蛹引信燃尽：对玩家结算范围伤害，自身不掉落 */
  private detonate(e: Enemy): void {
    const bomb = e.def.bomb;
    if (!bomb || e.dead) return;
    killEnemy(this, e, false);
    const { player } = this;
    const r = bomb.blastRadius + player.radius;
    if (!player.dead && distSq(e.x, e.y, player.x, player.y) < r * r) this.hurtPlayer(bomb.blastDamage);
    this.camera.shake(0.3);
    this.audio.play('boom');
    this.particles.burst(e.x, e.y, e.def.color, 28, 420, { life: 0.55, size: 2.5 });
    this.particles.burst(e.x, e.y, PALETTE.emberHot, 12, 160, { kind: 'dot', life: 0.7, size: 3, drag: 2 });
    this.particles.ring(e.x, e.y, e.def.color, bomb.blastRadius, 0.35, 5);
    emitShards(this, e.x, e.y, e.def.color, e.radius / 10);
  }

  /** Boss 召唤：在自身周围一圈生成小怪 */
  private summonAround(e: Enemy): void {
    const p = waveParams(Math.max(0, this.spawner.wave));
    const r = e.radius + 30;
    for (let i = 0; i < BOSS_SUMMON_COUNT; i++) {
      if (this.enemies.length >= CONFIG.waves.maxEnemies) break;
      const a = (i / BOSS_SUMMON_COUNT) * TAU;
      this.spawnEnemy(ENEMY_DEFS.swarmer, e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, p.hpMul, p.speedMul);
    }
    this.particles.ring(e.x, e.y, e.def.color, r * 2, 0.5, 4);
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      // 目标丢失后就近重新索敌
      if (p.turnRate > 0 && (!p.target || p.target.dead)) {
        p.target = this.findNearestEnemy(p.x, p.y, 320, p.hitSet);
      }
      p.update(dt);
      if (p.dead) continue;

      for (const e of this.enemiesNear(p.x, p.y, p.radius, this.scratch)) {
        if (p.hitSet.has(e)) continue;
        p.hitSet.add(e);
        damageEnemy(this, e, p.damage, p.vx / p.speed, p.vy / p.speed, p.knockback);
        p.pierce--;
        if (p.target === e) p.target = null;
        if (p.pierce <= 0) {
          p.dead = true;
          this.particles.burst(p.x, p.y, p.color, 6, 200, { life: 0.25 });
          break;
        }
      }
    }
  }

  /** 敌方子弹：命中玩家即消失（无敌帧期间同样被"挡下"） */
  private updateEnemyProjectiles(dt: number): void {
    const { player } = this;
    for (const b of this.enemyProjectiles) {
      b.update(dt);
      if (b.dead) continue;
      const r = b.radius + player.radius;
      if (distSq(b.x, b.y, player.x, player.y) > r * r) continue;
      b.dead = true;
      if (!this.hurtPlayer(b.damage)) {
        this.particles.burst(b.x, b.y, b.color, 4, 120, { life: 0.2, size: 1.5 });
      }
    }
  }

  private updateContactDamage(): void {
    const { player } = this;
    if (player.invuln > 0) return;
    for (const e of this.enemiesNear(player.x, player.y, player.radius, this.scratch)) {
      this.hurtPlayer(e.damage);
      break;
    }
  }

  /** 玩家受伤的统一入口（接触/子弹/爆炸），无敌帧内返回 false */
  hurtPlayer(amount: number): boolean {
    const { player } = this;
    if (!player.takeDamage(amount)) return false;
    this.camera.shake(0.35);
    this.hitstop = Math.max(this.hitstop, 0.06);
    this.audio.play('hurt');
    this.particles.burst(player.x, player.y, PALETTE.hp, 14, 260, { life: 0.4 });
    this.texts.add(player.x, player.y - 22, `-${amount}`, PALETTE.hp, 16);
    if (player.dead) this.onPlayerDeath();
    return true;
  }

  private onPlayerDeath(): void {
    const { player } = this;
    this.deathTimer = DEATH_DURATION;
    this.hitstop = 0.2;
    this.camera.shake(0.9);
    this.audio.play('death');
    this.particles.burst(player.x, player.y, PALETTE.player, 70, 520, { life: 1.1, size: 3 });
    this.particles.burst(player.x, player.y, PALETTE.emberHot, 30, 200, { kind: 'dot', life: 1.4, size: 3, drag: 1.5 });
    this.particles.ring(player.x, player.y, PALETTE.player, 260, 0.8, 6);
  }

  private updatePickups(dt: number): void {
    const { player } = this;
    const range2 = player.pickupRange * player.pickupRange;
    const collect = player.radius + 6;

    for (const g of this.gems) {
      if (!g.magnet && distSq(g.x, g.y, player.x, player.y) < range2) g.magnet = true;
      g.update(dt, player.x, player.y);
      if (g.magnet && distSq(g.x, g.y, player.x, player.y) < collect * collect) {
        g.dead = true;
        player.addXp(g.value);
        this.audio.play('pickup');
        this.particles.burst(g.x, g.y, g.color, 3, 90, { kind: 'dot', life: 0.3, size: 1.5 });
      }
    }

    for (const c of this.chests) {
      c.update(dt);
      const r = player.radius + c.radius;
      if (distSq(c.x, c.y, player.x, player.y) > r * r) continue;
      c.dead = true;
      const healed = player.heal(player.maxHp * CONFIG.chest.healRatio);
      // 宝箱额外效果：吸取全场经验宝石
      for (const g of this.gems) g.magnet = true;
      this.audio.play('chest');
      this.camera.shake(0.2);
      this.particles.burst(c.x, c.y, PALETTE.gold, 36, 380, { life: 0.7, size: 2.5 });
      this.particles.ring(c.x, c.y, PALETTE.gold, 120, 0.5, 4);
      this.texts.add(player.x, player.y - 26, `+${Math.round(healed)} HP`, PALETTE.heal, 18);
    }
  }
}
