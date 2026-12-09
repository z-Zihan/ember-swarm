/**
 * BossSystem（v0.9）：按 BossSpec 的阶段时间轴驱动 Boss 行为。
 * - 阶段按血量切换（hpAbove），切换时播报台词 + 短暂无敌演出
 * - 每阶段一条时间轴（cycle 秒循环），到点释放 move
 * - move 直接操作 Enemy 状态（dashPhase）/ World API（spawnEnemy / enemyProjectiles / eggs / announce）
 */
import { ENEMY_DEFS, type Enemy } from '../entities/Enemy';
import { EnemyBullet } from '../entities/EnemyBullet';
import type { World } from '../game/World';
import { randRange, removeWhere, TAU } from '../game/math';
import { PALETTE } from '../render/color';
import { BOSS_BY_KIND, type BossMove, type BossPhase, type BossSpec } from './Bosses';

interface Runtime {
  readonly boss: Enemy;
  readonly spec: BossSpec;
  phaseIndex: number;
  /** 时间轴内已触发的 at 集合（本周期） */
  fired: Set<number>;
  cycleT: number;
  /** 待落的雨点 */
  readonly rain: { x: number; y: number; r: number; dmg: number; t: number }[];
  /** 连发环（storm） */
  readonly stormQueue: { count: number; speed: number; dmg: number; t: number }[];
  /** 阶段切换的无敌演出 */
  phaseShift: number;
}

export class BossSystem {
  private readonly runtimes = new Map<Enemy, Runtime>();
  /** 当前 Boss 的阶段（供 HUD 画阶段点） */
  readonly phaseOf = new Map<Enemy, number>();

  update(dt: number, world: World): void {
    // 清理已死 Boss
    for (const e of this.runtimes.keys()) {
      if (e.dead || e.hp <= 0) {
        this.runtimes.delete(e);
        this.phaseOf.delete(e);
      }
    }
    for (const rt of this.runtimes.values()) this.tick(rt, dt, world);
  }

  /** Boss 登场：登记运行时（由 Spawner.spawnBoss 调用） */
  register(boss: Enemy, world: World): void {
    const list = BOSS_BY_KIND.get(boss.def.kind);
    // 同 kind 多个 Boss 时按名字匹配
    const spec = list?.find((b) => b.def.name === boss.def.name) ?? list?.[0];
    if (!spec) return;
    this.runtimes.set(boss, { boss, spec, phaseIndex: 0, fired: new Set(), cycleT: 0, rain: [], stormQueue: [], phaseShift: 0 });
    this.phaseOf.set(boss, 0);
    // 登场演出：横幅 + 震屏 + 短暂定格
    world.announce('避难所 · 紧急频道', `${spec.name} · ${spec.title} —— ${spec.intro}`, PALETTE.boss, 5.5, `${spec.name} 降临`);
    world.camera.shake(0.8);
  }

  private tick(rt: Runtime, dt: number, world: World): void {
    const { boss, spec } = rt;
    const p = world.player;
    // 阶段切换
    const ratio = Math.max(0, boss.hp) / boss.maxHp;
    // 阶段阈值 hpAbove = 「血量高于此比例时处于该阶段」；取第一个满足 ratio > hpAbove 的阶段
    // （最后一档 hpAbove=0 是兜底：血量再低也不会低于 0，所以用 >= 0 判定）
    let idx = spec.phases.length - 1;
    for (let i = 0; i < spec.phases.length; i++) {
      const th = spec.phases[i]?.hpAbove ?? 0;
      if (ratio > th) {
        idx = i;
        break;
      }
    }
    // 阶段只前进不回退（回血不退阶段）
    if (idx < rt.phaseIndex) idx = rt.phaseIndex;
    if (idx !== rt.phaseIndex) {
      rt.phaseIndex = idx;
      this.phaseOf.set(boss, idx);
      rt.fired.clear();
      rt.cycleT = 0;
      rt.phaseShift = 0.6;
      const line = spec.phaseLines[Math.min(idx - 1, spec.phaseLines.length - 1)];
      if (line) world.announce(spec.name, line, spec.def.color, 3.5, 'Boss 变化');
      world.camera.shake(0.5);
    }
    const phase = spec.phases[rt.phaseIndex];
    if (!phase) return;
    if (rt.phaseShift > 0) {
      rt.phaseShift -= dt;
      if (rt.phaseShift <= 0) boss.bossSpeedMul = phase.speedMul ?? 1;
    }
    // 阶段移速：Enemy.speedMul 是构造期只读，用 bossSpeedMul 字段（Enemy 上新增）
    boss.bossSpeedMul = phase.speedMul ?? 1;

    // 时间轴
    rt.cycleT += dt;
    if (rt.cycleT >= phase.cycle) {
      rt.cycleT -= phase.cycle;
      rt.fired.clear();
    }
    for (const step of phase.timeline) {
      if (rt.cycleT >= step.at && !rt.fired.has(step.at)) {
        rt.fired.add(step.at);
        this.fire(rt, step.move, world);
      }
    }

    // 雨点（rain）
    for (const r of rt.rain) {
      r.t -= dt;
      if (r.t <= 0) {
        const dx = p.x - r.x;
        const dy = p.y - r.y;
        if (Math.hypot(dx, dy) < r.r + p.radius) world.hurtPlayer(r.dmg);
        world.particles.burst(r.x, r.y, spec.def.color, 14, 200, { life: 0.4 });
        world.camera.shake(0.15);
        r.t = 99;
      }
    }
    removeWhere(rt.rain, (r) => r.t >= 50);
    // 连发环（storm）
    for (const q of rt.stormQueue) {
      q.t -= dt;
      if (q.t <= 0) {
        this.ring(boss, world, q.count, q.speed, q.dmg, 0);
        q.t = 99;
      }
    }
    removeWhere(rt.stormQueue, (q) => q.t >= 50);
  }

  private fire(rt: Runtime, move: BossMove, world: World): void {
    const { boss, spec } = rt;
    const p = world.player;
    switch (move.kind) {
      case 'summon': {
        for (let i = 0; i < move.count; i++) {
          if (world.enemiesFull) break;
          const a = (i / move.count) * TAU + randRange(-0.3, 0.3);
          const kind = move.kinds[i % move.kinds.length] ?? 'swarmer';
          const d = randRange(60, 60 + move.spread);
          const x = boss.x + Math.cos(a) * d;
          const y = boss.y + Math.sin(a) * d;
          world.spawnEnemy(ENEMY_DEFS[kind], x, y, 0.8, 1.1);
        }
        world.particles.burst(boss.x, boss.y, spec.def.color, 20, 220, { life: 0.4 });
        break;
      }
      case 'ring':
        this.ring(boss, world, move.count, move.speed, move.damage, move.offset ?? 0);
        break;
      case 'storm':
        for (let i = 0; i < move.rings; i++) rt.stormQueue.push({ count: move.count, speed: move.speed, dmg: move.damage, t: i * move.interval });
        break;
      case 'aimed': {
        const base = Math.atan2(p.y - boss.y, p.x - boss.x);
        for (let i = 0; i < move.count; i++) {
          const a = base + (i - (move.count - 1) / 2) * move.spread;
          this.bullet(world, boss.x, boss.y, a, move.speed, move.damage, spec.def.color);
        }
        break;
      }
      case 'dash':
        // 复用 Enemy 的冲刺状态机
        boss.dashPhase = 'windup';
        boss.dashTimer = move.windup;
        boss.dashProfile = { ...boss.dashProfile, windup: move.windup, duration: move.duration, speedMul: move.speedMul, triggerRange: 9999 };
        break;
      case 'eggs': {
        for (let i = 0; i < move.count; i++) {
          const a = randRange(0, TAU);
          const d = randRange(40, 140);
          world.eggs.push({ x: boss.x + Math.cos(a) * d, y: boss.y + Math.sin(a) * d, time: move.hatch, maxTime: move.hatch, dead: false });
        }
        break;
      }
      case 'scream': {
        for (let i = 0; i < move.count; i++) {
          if (world.enemiesFull) break;
          const a = (i / move.count) * TAU;
          const kind = move.kinds[i % move.kinds.length] ?? 'swarmer';
          const ring = Math.hypot(world.viewW, world.viewH) / 2 + 40;
          world.spawnEnemy(ENEMY_DEFS[kind], p.x + Math.cos(a) * ring, p.y + Math.sin(a) * ring, 1, 1.15);
        }
        world.camera.shake(0.4);
        break;
      }
      case 'slam': {
        const r = move.radius;
        const dx = p.x - boss.x;
        const dy = p.y - boss.y;
        if (Math.hypot(dx, dy) < r + p.radius) {
          world.hurtPlayer(move.damage);
          if (move.slow) {
            p.slamSlowTime = 1.5;
            p.slamSlowMul = move.slow;
          }
        }
        world.particles.burst(boss.x, boss.y, spec.def.color, 40, 380, { life: 0.5 });
        world.camera.shake(0.6);
        break;
      }
      case 'heal':
        boss.hp = Math.min(boss.maxHp, boss.hp + boss.maxHp * move.ratio);
        world.texts.add(boss.x, boss.y - boss.radius - 10, `+${Math.round(boss.maxHp * move.ratio)}`, PALETTE.xp, 14);
        break;
      case 'phase':
        // 虚化：Boss 没有幻影的 phase 机制，改为短暂加速撤离（不无敌，避免拖时间）
        boss.bossSpeedMul = 2.2;
        rt.phaseShift = Math.max(rt.phaseShift, move.duration);
        break;
      case 'pull': {
        const r = move.radius;
        const dx = boss.x - p.x;
        const dy = boss.y - p.y;
        const len = Math.hypot(dx, dy);
        if (len < r && len > 1) {
          const pull = (r - len) * move.strength * 0.5;
          p.x += (dx / len) * pull;
          p.y += (dy / len) * pull;
        }
        break;
      }
      case 'rain': {
        for (let i = 0; i < move.count; i++) {
          const a = randRange(0, TAU);
          const d = randRange(0, move.radius);
          rt.rain.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, r: 34, dmg: move.damage, t: move.delay + i * 0.08 });
        }
        break;
      }
    }
  }

  private ring(boss: Enemy, world: World, count: number, speed: number, dmg: number, offset: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + offset;
      this.bullet(world, boss.x, boss.y, a, speed, dmg, boss.def.color);
    }
  }

  private bullet(world: World, x: number, y: number, angle: number, speed: number, dmg: number, color: string): void {
    world.enemyProjectiles.push(new EnemyBullet(x, y, angle, speed, dmg, 3.5, color));
  }

  /** 待落的雨点（Renderer 画预警圈） */
  pendingRain(): { x: number; y: number; r: number; t: number }[] {
    const out: { x: number; y: number; r: number; t: number }[] = [];
    for (const rt of this.runtimes.values()) for (const r of rt.rain) if (r.t < 50) out.push(r);
    return out;
  }

  /** 当前 Boss 的阶段数（HUD 用） */
  phaseCount(boss: Enemy): number {
    return this.runtimes.get(boss)?.spec.phases.length ?? 0;
  }
  currentPhase(boss: Enemy): number {
    return this.phaseOf.get(boss) ?? 0;
  }
  phaseLabel(boss: Enemy): string {
    const rt = this.runtimes.get(boss);
    return rt ? `${rt.phaseIndex + 1}/${rt.spec.phases.length}` : '';
  }
  bossSpec(boss: Enemy): BossSpec | undefined {
    return this.runtimes.get(boss)?.spec;
  }
}

export type { BossPhase };
