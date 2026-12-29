/**
 * 技能系统（v0.9）：执行角色的主动技能与专属被动。
 * 主动技能 = 冷却 + 效果原语；被动 = 在 World 的关键事件（击杀/受击/拾取）上挂钩子。
 * 所有效果都走 World 的既有 API（spawnEnemy / damageEnemy / addPuddle / projectiles），不另起一套。
 */
import { damageEnemy, applyBurn, killEnemy } from './Combat';
import { onSkillCast, onSkillEnd } from './PassiveHooks';
import { ENEMY_DEFS, type Enemy } from '../entities/Enemy';
import { Projectile } from '../entities/Projectile';
import type { World } from '../game/World';
import type { CharacterSpec, PassiveKey } from './Characters';
import { TAU, randRange, removeWhere } from '../game/math';
import { PALETTE } from '../render/color';
import { skillBulletVisual } from '../render/bulletLook';
import { allyBase, type Ally } from '../game/Ally';

export interface SkillBoltEffect {
  readonly pts: readonly { readonly x: number; readonly y: number }[];
  readonly color: string;
  readonly kind: 'lightning' | 'dash';
  t: number;
  readonly max: number;
}

/** 技能运行时状态（每局一个） */
export class SkillState {
  cooldownLeft = 0;
  /** 技能持续时间倒计时（buff 类） */
  activeLeft = 0;
  /** 本帧刚施放（换班哨 P21 在下一次 update 触发） */
  justCast = false;
  /** 技能是否正在生效 */
  get active(): boolean {
    return this.activeLeft > 0;
  }
  get ready(): boolean {
    return this.cooldownLeft <= 0;
  }
  /** 冷却进度 0~1（1 = 就绪） */
  get progress(): number {
    const cd = this.spec.skill.cooldown;
    return cd <= 0 ? 1 : 1 - Math.min(1, this.cooldownLeft / cd);
  }
  constructor(readonly spec: CharacterSpec) {}
}

/** 被动的运行时计数 */
export class PassiveState {
  /** killSpeed 的加速剩余时间 */
  speedBoost = 0;
  /** steady：静止计时 */
  stillTime = 0;
  /** firstHit：本波是否已用过首次免疫 */
  firstHitUsed = false;
  lastWave = -1;
  /** critChain：击杀计数（每 5 次放电） */
  killCount = 0;
  /** regenKill：累计击杀 */
  totalKills = 0;
  /** speedDemon：累计加速 */
  speedStacks = 0;
  /** reviveOnce：是否已用 */
  reviveUsed = false;
  /** 战歌：范围加成剩余 */
  rallyLeft = 0;
  /** 匿踪：剩余 */
  vanishLeft = 0;
  // v1.8.0：匿踪开始时复制坐标，不能引用还在移动的玩家
  readonly lastVisible = { x: 0, y: 0 };
  /** 镜面：剩余 */
  reflectLeft = 0;
  /** 狂怒：剩余 */
  frenzyLeft = 0;
  /** 心静（范围减速）：剩余 */
  slowTimeLeft = 0;
  /** 炮塔 */
  /** v1.6.4：技能炮台同样能引怪、会被打碎（见 Ally） */
  turrets: (Ally & { life: number; tick: number; dmg: number; color: string })[] = [];
  /** 技能召唤物（与武器的 summon 分开） */
  minions: (Ally & { life: number; tick: number; dmg: number; speed: number; color: string; swings?: number; facing?: number; summonTarget?: Enemy | null; rethinkT?: number })[] = [];
  /** 待爆（bomb/meteor）：记录初始总时长 maxT，供线性倒计时预警圈渲染；pull=true 时蓄力期微引力聚怪 */
  pending: { x: number; y: number; r: number; dmg: number; t: number; maxT: number; burn: boolean; pull?: boolean }[] = [];
  /** 镜面持续期自动发射追踪必暴星弹的冷却计时 */
  reflectTick = 0;
  /** 圣盾：剩余无敌 */
  shieldLeft = 0;
  /** 铁壁：剩余 */
  fortifyLeft = 0;
}

export class SkillSystem {
  readonly state: SkillState;
  readonly passive = new PassiveState();
  private readonly scratch: Enemy[] = [];
  /** 最近一次释放的技能（供 HUD 播报） */
  lastCastAt = -99;
  /** 技能瞬态视觉队列：链式闪电（天罚/击杀放电）、冲锋/闪现残影光带 */
  readonly bolts: SkillBoltEffect[] = [];
  /** 技能随从待机护航相位 */
  private minionOrbit = 0;

  constructor(readonly spec: CharacterSpec) {
    this.state = new SkillState(spec);
  }

  /** 添加多段锯齿闪电链（按起终点一次性生成折线点，绘制阶段零随机） */
  addLightning(x1: number, y1: number, x2: number, y2: number, color: string, life = 0.24): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const segs = len > 60 ? 4 : 2;
    const amp = Math.min(18, len * 0.12);
    const pts: { x: number; y: number }[] = [{ x: x1, y: y1 }];
    for (let i = 1; i < segs; i++) {
      const k = i / segs;
      const off = (i % 2 ? 1 : -1) * amp * (0.65 + Math.random() * 0.55);
      pts.push({ x: x1 + dx * k + nx * off, y: y1 + dy * k + ny * off });
    }
    pts.push({ x: x2, y: y2 });
    if (this.bolts.length >= 28) this.bolts.shift();
    this.bolts.push({ pts, color, kind: 'lightning', t: life, max: life });
  }

  /** 添加冲锋/闪现残影光带 */
  addDashTrail(x1: number, y1: number, x2: number, y2: number, color: string, life = 0.28): void {
    const pts = [
      { x: x1, y: y1 },
      { x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5 },
      { x: x2, y: y2 },
    ];
    if (this.bolts.length >= 28) this.bolts.shift();
    this.bolts.push({ pts, color, kind: 'dash', t: life, max: life });
  }

  /** 每帧推进 */
  update(dt: number, world: World): void {
    const s = this.state;
    const p = this.passive;
    const player = world.player;
    const wasActive = s.active && s.activeLeft > 0;
    // 分针匣 P10：主动技能冷却加快 25%
    s.cooldownLeft = Math.max(0, s.cooldownLeft - dt * (world.rewards.owned.has('P10') ? 1.25 : 1));
    s.activeLeft = Math.max(0, s.activeLeft - dt);
    if (wasActive && s.activeLeft <= 0) onSkillEnd(world, true);
    if (s.justCast) {
      s.justCast = false;
      onSkillCast(world);
    }
    p.speedBoost = Math.max(0, p.speedBoost - dt);
    p.rallyLeft = Math.max(0, p.rallyLeft - dt);
    p.vanishLeft = Math.max(0, p.vanishLeft - dt);
    p.reflectLeft = Math.max(0, p.reflectLeft - dt);
    p.frenzyLeft = Math.max(0, p.frenzyLeft - dt);
    p.slowTimeLeft = Math.max(0, p.slowTimeLeft - dt);
    p.shieldLeft = Math.max(0, p.shieldLeft - dt);
    p.fortifyLeft = Math.max(0, p.fortifyLeft - dt);

    // v1.8.0：巫医、圣盾、血祭和击杀回血统一检查禁疗
    // 巫医：击杀叠加回血（每 20 杀 +0.2/s，封顶 2.5/s，遵守受伤停）
    if (this.spec.passiveKey === 'regenKill') {
      const regen = Math.min(2.5, Math.floor(p.totalKills / 20) * 0.2);
      if (regen > 0 && !player.regenHeld && player.hp < player.maxHp) player.heal(regen * dt, true);
    }
    // 行者：静止计时
    if (this.spec.passiveKey === 'steady') {
      p.stillTime = player.moving ? 0 : p.stillTime + dt;
    }

    // 技能瞬态光效衰减（闪电链 / 冲锋残影）
    if (this.bolts.length > 0) {
      for (const b of this.bolts) b.t -= dt;
      removeWhere(this.bolts, (b) => b.t <= 0);
    }
    this.minionOrbit = (this.minionOrbit + dt * 1.8) % TAU;

    // 炮塔（接入基地 T1 射速 / T4 每第 4 枪附灼烧 + summonFifth 联动）
    for (const t of p.turrets) {
      t.life -= dt;
      t.tick -= dt;
      t.hitCd = Math.max(0, t.hitCd - dt);
      world.registerAlly?.(t);
      if (t.tick <= 0) {
        const target = this.nearest(world, t.x, t.y, 320);
        if (target) {
          t.tick = 0.35 * (1 - 0.04 * world.base('T1')) * world.player.mods.turretFireRateMul; // v1.2 道具 + T1
          t.swings = (t.swings ?? 0) + 1;
          const a = Math.atan2(target.y - t.y, target.x - t.x);
          const shotDmg = t.dmg * world.player.mods.turretDamageMul;
          world.projectiles.push(new Projectile({
            x: t.x, y: t.y, angle: a, speed: 620, damage: shotDmg, radius: 4, life: 0.8, pierce: 1, turnRate: 0,
            color: t.color, knockback: 40, target: null,
            visual: skillBulletVisual(t.color, 'needle', 'streak'), scale: 1.05,
            weapon: 'skill_turret',
            onHit: world.base('T4') > 0 && t.swings! % 4 === 0 ? (_w, e, baseDmg) => applyBurn(e, baseDmg * 0.15 * world.base('T4'), _w) : undefined,
          }));
          world.particles.burst(t.x + Math.cos(a) * 10, t.y + Math.sin(a) * 10, t.color, 3, 120, { kind: 'dot', life: 0.14, size: 1.4 });
          world.links?.fire('summonFifth', target, target.x, target.y);
        }
      }
    }
    for (let i = p.turrets.length - 1; i >= 0; i--) {
      const t = p.turrets[i];
      if (t && (t.life <= 0 || !t.alive)) {
        if (!t.alive) world.particles.burst(t.x, t.y, t.color, 12, 180, { kind: 'dot', life: 0.4, size: 1.8 });
        world.unregisterAlly?.(t);
        p.turrets.splice(i, 1);
      }
    }

    // 技能随从（支持均匀护航编队与远距闪现归队）
    // T2 备用导轨：僚机移速 +8%×r
    const minionSpeedMul = (1 + 0.08 * world.base('T2')) * world.player.mods.summonSpeedMul; // v1.2 道具
    const minionTotal = p.minions.length;
    for (let mi = 0; mi < minionTotal; mi++) {
      const m = p.minions[mi]!;
      m.life -= dt;
      m.tick -= dt;
      m.hitCd = Math.max(0, m.hitCd - dt);
      world.registerAlly?.(m);
      // 远距闪现归队（避免主人闪现/冲刺后随从被甩在屏幕外）
      const distP2 = (m.x - player.x) * (m.x - player.x) + (m.y - player.y) * (m.y - player.y);
      if (distP2 > 680 * 680) {
        const a = this.minionOrbit + (mi / Math.max(1, minionTotal)) * TAU;
        m.x = player.x + Math.cos(a) * 44;
        m.y = player.y + Math.sin(a) * 44;
        if (m.summonTarget) {
          world.releaseFocus?.(m, m.summonTarget);
          m.summonTarget = null;
        }
        world.particles.burst(m.x, m.y, m.color, 8, 120, { kind: 'dot', life: 0.25, size: 1.6 });
        continue;
      }
      // v1.7.7 分火：技能随从也登记占用；发现同伴扎堆且附近有别人没被管时改去打它
      let target: Enemy | null = null;
      if (m.summonTarget && m.summonTarget.hp > 0 && !m.summonTarget.phased && Math.hypot(m.summonTarget.x - m.x, m.summonTarget.y - m.y) <= 280) {
        target = m.summonTarget;
        m.rethinkT = (m.rethinkT ?? 0) - dt;
        if (target.focus > 1 && m.rethinkT <= 0) {
          m.rethinkT = 0.35;
          const alt = world.nearestUnclaimed?.(m.x, m.y, 280) ?? null;
          if (alt && alt !== target) {
            world.releaseFocus?.(m, target);
            target = m.summonTarget = alt;
            world.claimFocus?.(m, alt);
          }
        }
      } else {
        target = this.nearest(world, m.x, m.y, 280);
        if (m.summonTarget) world.releaseFocus?.(m, m.summonTarget);
        m.summonTarget = target;
        if (target) world.claimFocus?.(m, target);
        m.rethinkT = 0.35;
      }
      const mSpeed = m.speed * minionSpeedMul;
      if (target) {
        const dx = target.x - m.x;
        const dy = target.y - m.y;
        const len = Math.hypot(dx, dy) || 1;
        m.x += (dx / len) * mSpeed * dt;
        m.y += (dy / len) * mSpeed * dt;
        m.facing = Math.atan2(dy, dx); // v1.2.0：僚机精灵朝向
        if (len < 16 && m.tick <= 0) {
          // T1 随身扳手：僚机攻击间隔 -4%×r
          m.tick = 0.4 * (1 - 0.04 * world.base('T1'));
          m.swings = (m.swings ?? 0) + 1;
          damageEnemy(world, target, m.dmg * world.player.mods.summonDamageMul, dx, dy, 30); // v1.2 道具
          if (this.spec.passiveKey === 'none' && this.spec.id === 'beast') applyBurn(target, m.dmg * 0.3, world);
          // T4 双头插座：僚机每第 4 次攻击附带灼烧
          if (world.base('T4') > 0 && (m.swings ?? 0) % 4 === 0) applyBurn(target, m.dmg * 0.15 * world.base('T4'), world);
          world.links.fire('summonFifth', target, target.x, target.y);
        }
      } else {
        // 待机按槽位均匀护航环绕主人（不再重叠在同一点）
        const a = this.minionOrbit + (mi / Math.max(1, minionTotal)) * TAU;
        const tx = player.x + Math.cos(a) * 46;
        const ty = player.y + Math.sin(a) * 46;
        const dx = tx - m.x;
        const dy = ty - m.y;
        const len = Math.hypot(dx, dy) || 1;
        if (len > 4) {
          const step = Math.min(len, mSpeed * dt);
          m.x += (dx / len) * step;
          m.y += (dy / len) * step;
          m.facing = Math.atan2(dy, dx);
        }
      }
    }
    for (let i = p.minions.length - 1; i >= 0; i--) {
      const m = p.minions[i];
      if (m && (m.life <= 0 || !m.alive)) {
        if (!m.alive) world.particles.burst(m.x, m.y, m.color, 10, 160, { kind: 'dot', life: 0.35, size: 1.7 });
        world.unregisterAlly?.(m);
        if (m.summonTarget) world.releaseFocus?.(m, m.summonTarget);
        p.minions.splice(i, 1);
      }
    }

    // 待爆（bomb / meteor）：噬灵雷蓄力期微引力拉拽周围普通虫群，不再频繁空爆
    for (const b of p.pending) {
      b.t -= dt;
      if (b.pull && b.t > 0 && b.t < 50) {
        const pulled = world.enemiesNear(b.x, b.y, b.r * 0.9, this.scratch);
        const k = Math.min(1, dt * 3.2);
        for (const e of pulled) {
          if (e.dead || e.def.isBoss) continue;
          e.x += (b.x - e.x) * k;
          e.y += (b.y - e.y) * k;
        }
      }
      if (b.t <= 0) {
        const hit = world.enemiesNear(b.x, b.y, b.r, this.scratch);
        for (const e of hit) {
          damageEnemy(world, e, b.dmg, e.x - b.x, e.y - b.y, 220);
          if (b.burn) applyBurn(e, b.dmg * 0.3, world);
        }
        world.camera.shake(0.5);
        // v1.8.0：技能也从模拟前的按键入口触发，显式标出友方光效。
        world.particles.ring(b.x, b.y, this.spec.color, b.r, 0.38, 5, true);
        world.particles.burst(b.x, b.y, this.spec.color, 30, 320, { friendly: true, life: 0.5 });
        b.t = 99;
      }
    }
    removeWhere(p.pending, (b) => b.t >= 50);

    // 心静：周围敌人减速
    if (p.slowTimeLeft > 0) {
      const hit = world.enemiesNear(player.x, player.y, this.spec.skill.power2 ?? 260, this.scratch);
      for (const e of hit) {
        e.snareTime = Math.max(e.snareTime, 0.15);
        e.snareMul = Math.min(e.snareMul, this.spec.skill.power);
      }
    }
    // 诡术师镜面持续期：每 0.55s 自动发射一枚必暴追踪星弹（即使前期没有敌弹也始终有高爽感回报）
    if (p.reflectLeft > 0) {
      p.reflectTick -= dt;
      if (p.reflectTick <= 0) {
        const t = this.nearest(world, player.x, player.y, 360);
        if (t) {
          p.reflectTick = 0.55;
          const a = Math.atan2(t.y - player.y, t.x - player.x);
          const dmg = this.averageWeaponDps(world) * 1.15;
          world.projectiles.push(new Projectile({
            x: player.x, y: player.y, angle: a, speed: 540,
            damage: dmg, radius: 5, life: 0.9, pierce: 2, turnRate: 6,
            color: this.spec.color, knockback: 80, target: t, crit: true,
            visual: skillBulletVisual(this.spec.color, 'star', 'sparkle'), scale: 1.15,
          }));
        }
      }
    } else {
      p.reflectTick = 0;
    }
    // 圣盾回血（持续期内共回复 35% 最大生命）
    if (p.shieldLeft > 0 && this.spec.skill.kind === 'shield') {
      player.heal(((player.maxHp * 0.35) / (this.spec.skill.duration || 4)) * dt, true);
    }
    // 技能自身持续时间结束
    if (s.active && s.activeLeft <= 0) {
      // 匿踪结束等不需要清理
    }
  }

  private nearest(world: World, x: number, y: number, r: number): Enemy | null {
    return world.nearestEnemies(x, y, r, 1, this.scratch)[0] ?? null;
  }

  /** 玩家按下技能 */
  cast(world: World): boolean {
    const allyHp = Math.round(world.player.maxHp * 0.6); // v1.6.4：技能炮台 / 狼群能引怪、能被打掉的生命
    const s = this.state;
    if (!s.ready) return false;
    // 静默条款：挑战期间禁主动技能
    if (world.rewards.pact?.def.op === 'pactSilence') {
      world.texts.add(world.player.x, world.player.y - 40, '静默条款 · 技能封印', '#ff6b5e', 12);
      return false;
    }
    this.state.justCast = true;
    const sk = this.spec.skill;
    const p = world.player;
    const ps = this.passive;
    const color = this.spec.color;
    const dmgBase = this.averageWeaponDps(world) * sk.power;
    s.cooldownLeft = sk.cooldown;
    this.lastCastAt = world.time;
    switch (sk.kind) {
      case 'nova': {
        const r = sk.power2 ?? 150;
        const hit = world.enemiesNear(p.x, p.y, r, this.scratch);
        for (const e of hit) damageEnemy(world, e, dmgBase, e.x - p.x, e.y - p.y, 320);
        world.camera.shake(0.4);
        world.particles.ring(p.x, p.y, color, r, 0.36, 5, true);
        world.particles.ring(p.x, p.y, '#ffd98a', r * 0.62, 0.24, 2.5, true);
        world.particles.burst(p.x, p.y, color, 40, 360, { friendly: true, life: 0.5 });
        break;
      }
      case 'dash':
      case 'blink': {
        const d = sk.power;
        const fx = p.facing.x;
        const fy = p.facing.y;
        const x0 = p.x;
        const y0 = p.y;
        // v1.8.0：冲锋和闪现都在伤害前提交落点
        p.moveBy(fx * d, fy * d);
        this.addDashTrail(x0, y0, p.x, p.y, color);
        if (sk.kind === 'dash') {
          // dash 的 sk.power 是位移距离（200），伤害倍率在 sk.power2（默认 1.2）
          const dashDmg = this.averageWeaponDps(world) * (sk.power2 ?? 1.2);
          const hit = world.enemiesNear(x0 + (fx * d) / 2, y0 + (fy * d) / 2, d / 2 + 20, this.scratch);
          for (const e of hit) damageEnemy(world, e, dashDmg, fx, fy, 200);
        } else if (this.spec.passiveKey === 'burnTouch') {
          // 斥候：blink 的 sk.power 是闪现距离（180），灼烧改按武器 DPS × 0.6
          const blinkBurn = this.averageWeaponDps(world) * 0.6;
          const hit = world.enemiesNear(x0 + (fx * d) / 2, y0 + (fy * d) / 2, d / 2 + 16, this.scratch);
          for (const e of hit) applyBurn(e, blinkBurn, world);
        }
        world.particles.ring(p.x, p.y, color, sk.kind === 'dash' ? 52 : 38, 0.24, 2.5, true);
        world.particles.burst(x0, y0, color, 20, 200, { friendly: true, life: 0.3 });
        break;
      }
      case 'shield': {
        ps.shieldLeft = sk.duration ?? 3;
        p.invuln = Math.max(p.invuln, sk.duration ?? 3);
        world.particles.ring(p.x, p.y, color, 50, 0.35, 3.5, true);
        break;
      }
      case 'fortify': {
        ps.fortifyLeft = sk.duration ?? 5;
        world.particles.ring(p.x, p.y, color, 64, 0.38, 4, true);
        break;
      }
      case 'slowTime': {
        ps.slowTimeLeft = sk.duration ?? 4;
        const r = sk.power2 ?? 260;
        const hit = world.enemiesNear(p.x, p.y, r * 0.65, this.scratch);
        for (const e of hit) damageEnemy(world, e, dmgBase * 0.75, e.x - p.x, e.y - p.y, 160);
        world.particles.ring(p.x, p.y, color, r, 0.45, 3.5, true);
        world.particles.ring(p.x, p.y, PALETTE.gold, r * 0.55, 0.3, 2.5, true);
        break;
      }
      case 'freeze': {
        const r = sk.power2 ?? 200;
        const hit = world.enemiesNear(p.x, p.y, r, this.scratch);
        for (const e of hit) {
          e.chillTime = Math.max(e.chillTime, sk.power);
          e.chillMul = 0.01;
          damageEnemy(world, e, dmgBase * 0.65, e.x - p.x, e.y - p.y, 30);
        }
        world.particles.ring(p.x, p.y, '#cfe8ff', r, 0.42, 4.5, true);
        world.particles.burst(p.x, p.y, '#cfe8ff', 40, 300, { friendly: true, life: 0.6 });
        break;
      }
      case 'summon': {
        const n = sk.power2 ?? 3;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU;
          ps.minions.push({ kind: 'pet', x: p.x + Math.cos(a) * 32, y: p.y + Math.sin(a) * 32, life: sk.duration ?? 10, tick: 0, dmg: dmgBase / 3, speed: 240, color, ...allyBase(allyHp) });
        }
        world.particles.ring(p.x, p.y, color, 48, 0.3, 2.5, true);
        break;
      }
      case 'barrage': {
        const n = sk.power2 ?? 16;
        const vis = skillBulletVisual(color, 'spark', 'sparkle');
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU;
          world.projectiles.push(new Projectile({
            x: p.x, y: p.y, angle: a, speed: 500, damage: dmgBase / 2, radius: 5, life: 1.2, pierce: 2,
            turnRate: 0, color, knockback: 120, target: null, visual: vis, scale: 1.1,
          }));
        }
        world.particles.ring(p.x, p.y, color, 52, 0.26, 3, true);
        break;
      }
      case 'heal': {
        const r = sk.power2 ?? 140;
        const hit = world.enemiesNear(p.x, p.y, r, this.scratch);
        let dealt = 0;
        for (const e of hit) {
          const before = e.hp;
          damageEnemy(world, e, dmgBase, e.x - p.x, e.y - p.y, 60);
          dealt += Math.max(0, before - e.hp);
        }
        p.heal(dealt * 0.5, true);
        world.particles.ring(p.x, p.y, color, r, 0.36, 4, true);
        world.particles.burst(p.x, p.y, color, 22, 240, { friendly: true, life: 0.36 });
        break;
      }
      case 'chain': {
        let cur = this.nearest(world, p.x, p.y, 280);
        let d = dmgBase;
        const seen = new Set<Enemy>();
        let px = p.x;
        let py = p.y;
        for (let i = 0; i < (sk.power2 ?? 8) && cur; i++) {
          seen.add(cur);
          this.addLightning(px, py, cur.x, cur.y, color, 0.28);
          damageEnemy(world, cur, d, cur.x - px, cur.y - py, 40);
          world.particles.burst(cur.x, cur.y, color, 5, 160, { friendly: true, life: 0.22, size: 1.6 });
          d *= 0.9;
          px = cur.x;
          py = cur.y;
          const list = world.nearestEnemies(px, py, 200, 24, this.scratch);
          cur = list.find((e) => !seen.has(e)) ?? null;
        }
        world.camera.shake(0.3);
        break;
      }
      case 'pull': {
        const r = sk.power2 ?? 240;
        const hit = world.enemiesNear(p.x, p.y, r, this.scratch);
        for (const e of hit) {
          const dx = p.x - e.x;
          const dy = p.y - e.y;
          const len = Math.hypot(dx, dy) || 1;
          const pull = len * (1 - sk.power);
          e.x += (dx / len) * pull;
          e.y += (dy / len) * pull;
        }
        world.particles.ring(p.x, p.y, color, r, 0.38, 4, true);
        world.particles.ring(p.x, p.y, '#eaffc2', r * 0.45, 0.28, 2.5, true);
        world.particles.burst(p.x, p.y, color, 20, 220, { friendly: true, life: 0.34 });
        break;
      }
      case 'bomb': {
        ps.pending.push({ x: p.x, y: p.y, r: sk.power2 ?? 200, dmg: dmgBase, t: 1, maxT: 1, burn: false, pull: true });
        break;
      }
      case 'meteor': {
        const n = sk.power2 ?? 6;
        for (let i = 0; i < n; i++) {
          const a = randRange(0, TAU);
          const r = randRange(40, 220);
          const delay = 0.3 + i * 0.15;
          ps.pending.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r, r: 70, dmg: dmgBase / 2, t: delay, maxT: delay, burn: true });
        }
        break;
      }
      case 'frenzy': {
        ps.frenzyLeft = sk.duration ?? 5;
        world.particles.ring(p.x, p.y, color, 52, 0.32, 3, true);
        break;
      }
      case 'execute': {
        const r = sk.power2 ?? 200;
        const hit = world.enemiesNear(p.x, p.y, r, this.scratch);
        let executed = 0;
        for (const e of hit) {
          if (!e.dead && !e.def.isBoss && e.hp > 0 && e.hp < e.maxHp * sk.power) {
            damageEnemy(world, e, e.hp + 999, 0, 0, 0);
            world.particles.burst(e.x, e.y, PALETTE.gold, 14, 240, { friendly: true, life: 0.35, size: 2 });
            executed++;
          }
        }
        world.particles.ring(p.x, p.y, color, r, 0.32, executed > 0 ? 4.5 : 2.5, true);
        if (executed > 0) world.camera.shake(0.28);
        break;
      }
      case 'turret': {
        const tx = p.x + p.facing.x * 30;
        const ty = p.y + p.facing.y * 30;
        ps.turrets.push({ kind: 'turret', x: tx, y: ty, life: sk.power2 ?? 12, tick: 0, dmg: this.averageWeaponDps(world) * 0.5, color, ...allyBase(allyHp), taunt: 240, radius: 15 });
        world.particles.ring(tx, ty, color, 34, 0.28, 2.5, true);
        break;
      }
      case 'vanish': {
        ps.lastVisible.x = p.x;
        ps.lastVisible.y = p.y;
        ps.vanishLeft = sk.duration ?? 3;
        world.particles.burst(p.x, p.y, color, 20, 150, { friendly: true, kind: 'dot', life: 0.42, size: 2.2, drag: 2 });
        break;
      }
      case 'rally': {
        ps.rallyLeft = sk.duration ?? 6;
        world.particles.ring(p.x, p.y, color, 64, 0.36, 3.5, true);
        break;
      }
      case 'reflect': {
        ps.reflectLeft = sk.duration ?? 5;
        world.particles.ring(p.x, p.y, color, 54, 0.36, 3.5, true);
        break;
      }
    }
    return true;
  }

  /** 玩家武器平均 DPS 的粗略估计（用于技能伤害缩放） */
  averageWeaponDps(world: World): number {
    let sum = 0;
    let n = 0;
    for (const w of world.weapons) {
      // F7 试用武器不占格，不计入平均伤害（否则试用期间技能/炮台伤害虚高）
      if (world.trialWeapon && world.weapons.length > 1 && w.id === world.trialWeapon.id) continue;
      n++;
      const def = (world as unknown as { _defOf?: (id: string) => { stats?: { damage: readonly number[]; cooldown: readonly number[] } } })._defOf;
      void def;
      sum += 10 * w.level;
    }
    return Math.max(10, sum / Math.max(1, n)) * world.player.mods.damageMul;
  }

  // ───────── 被动钩子 ─────────
  onKill(world: World, enemy: Enemy, wasBurning = false): void {
    const p = world.player;
    const ps = this.passive;
    ps.totalKills++;
    // 纵火者专属：灼烧中的虫子倒下时触发小范围余烬殉爆并引燃周围虫群
    if (this.spec.id === 'pyro' && (wasBurning || enemy.burning)) {
      const near = world.enemiesNear(enemy.x, enemy.y, 46, this.scratch);
      const splash = this.averageWeaponDps(world) * 0.55;
      for (const other of near) {
        if (other === enemy || other.dead || other.hp <= 0) continue;
        damageEnemy(world, other, splash, other.x - enemy.x, other.y - enemy.y, 35);
        applyBurn(other, splash * 0.4, world);
      }
      world.particles.ring(enemy.x, enemy.y, '#ff7034', 46, 0.22, 2.5, true);
      world.particles.burst(enemy.x, enemy.y, '#ff9e42', 8, 180, { friendly: true, life: 0.26, size: 1.8 });
    }
    switch (this.spec.passiveKey) {
      case 'killHeal':
        // 每 4 次击杀回复 1 点生命（原每次击杀 +1 在后期高达 8~10 HP/s）
        if (ps.totalKills % 4 === 0) p.heal(1, true);
        break;
      case 'killSpeed':
        ps.speedBoost = 2;
        break;
      case 'critChain':
        // 雷役专属：每 5 次击杀放一次电弧（averageWeaponDps 已含全局伤害倍率，不再重复相乘）
        if (this.spec.id === 'volt') {
          ps.killCount++;
          if (ps.killCount % 5 === 0) {
            const t = this.nearest(world, p.x, p.y, 240);
            if (t) {
              this.addLightning(p.x, p.y, t.x, t.y, this.spec.color, 0.22);
              damageEnemy(world, t, this.averageWeaponDps(world) * 0.5, t.x - p.x, t.y - p.y, 20);
            }
          }
        }
        break;
      default:
        break;
    }
  }

  onHurt(world: World, amount: number): number {
    const p = world.player;
    const ps = this.passive;
    switch (this.spec.passiveKey) {
      case 'firstHit': {
        const wave = world.spawner.wave;
        if (ps.lastWave !== wave) {
          ps.lastWave = wave;
          ps.firstHitUsed = false;
        }
        if (!ps.firstHitUsed) {
          // v1.8.0：首次挡住贴身攻击后留出脱离时间
          ps.firstHitUsed = true;
          p.invuln = Math.max(p.invuln, 0.3);
          world.particles.burst(p.x, p.y, PALETTE.steel, 8, 160, { friendly: true, life: 0.25, size: 1.6 });
          return 0;
        }
        break;
      }
      case 'dodge':
        if (Math.random() < 0.15) {
          world.texts.add(p.x, p.y - 22, '闪避', PALETTE.xp, 13);
          world.particles.burst(p.x, p.y, PALETTE.xp, 6, 120, { friendly: true, life: 0.28, size: 1.5 });
          return 0;
        }
        break;
      case 'thorn': {
        const hit = world.enemiesNear(p.x, p.y, 60, this.scratch);
        if (hit.length > 0) world.particles.burst(p.x, p.y, this.spec.color, 8, 180, { friendly: true, life: 0.26, size: 1.6 });
        for (const e of hit) damageEnemy(world, e, amount * 0.2 * world.player.mods.thornsMul, e.x - p.x, e.y - p.y, 60); // v1.2 道具
        break;
      }
      default:
        break;
    }
    if (ps.shieldLeft > 0) return 0;
    if (ps.fortifyLeft > 0) {
      const hit = world.enemiesNear(p.x, p.y, 80, this.scratch);
      for (const e of hit) damageEnemy(world, e, amount * 0.5, e.x - p.x, e.y - p.y, 80);
      return amount * (1 - this.spec.skill.power);
    }
    return amount;
  }

  /** 伤害修正（专属被动：对灼烧/冰缓/远处/精英等） */
  damageMulAgainst(enemy: Enemy, world: World): number {
    let mul = 1;
    switch (this.spec.id) {
      case 'pyro':
        if (enemy.burning) mul *= 1.25;
        break;
      case 'frostwitch':
        if (enemy.chilled) mul *= 1.3;
        break;
      case 'gunslinger':
        if (Math.hypot(enemy.x - world.player.x, enemy.y - world.player.y) > 200) mul *= 1.2;
        break;
      default:
        break;
    }
    if (this.spec.passiveKey === 'bossBane' && (enemy.def.isBoss || !!enemy.affix || enemy.def.kind === 'elite')) mul *= 1.35;
    if (this.spec.passiveKey === 'eliteBane' && (!!enemy.affix || enemy.def.kind === 'elite')) mul *= 1.3;
    return mul;
  }

  /** 复用的每帧属性修正对象：由 World.update 每子步写入一次，Combat 等热路径直接读取，零分配 */
  readonly cachedFrameMods = { speedMul: 1, damageMul: 1, cooldownMul: 1, areaMul: 1, xpMul: 1 };

  /** 每帧的属性修正（被动/技能 buff）：原地写入 cachedFrameMods 返回 */
  frameMods(world: World): { speedMul: number; damageMul: number; cooldownMul: number; areaMul: number; xpMul: number } {
    const ps = this.passive;
    const player = world.player;
    let speed = 1;
    let dmg = 1;
    let cd = 1;
    let area = 1;
    let xp = 1;
    if (ps.speedBoost > 0) speed *= 1.3;
    if (this.spec.passiveKey === 'steady' && ps.stillTime > 1) dmg *= 1.4;
    if (this.spec.passiveKey === 'glass' && player.hp < player.maxHp * 0.5) speed *= 1.3;
    if (this.spec.passiveKey === 'lowHpRage' && player.hp < player.maxHp * 0.35) dmg *= 1.3;
    if (this.spec.passiveKey === 'weaponDiversity') dmg *= 1 + 0.08 * world.weapons.length;
    if (this.spec.passiveKey === 'speedDemon') speed *= 1 + ps.speedStacks * 0.02;
    // v1.8.0：决斗者的暴击翻倍只在伤害结算时处理
    if (ps.frenzyLeft > 0) {
      cd *= 1 - (this.spec.skill.power ?? 0.5);
      speed *= 1 + (this.spec.skill.power2 ?? 0.3);
    }
    if (ps.rallyLeft > 0) area *= 1 + (this.spec.skill.power ?? 0.5);
    if (this.spec.id === 'vampire') {
      // 吸血在命中时处理
    }
    if (this.spec.id === 'scout') xp *= 1;
    const out = this.cachedFrameMods;
    out.speedMul = speed;
    out.damageMul = dmg;
    out.cooldownMul = cd;
    out.areaMul = area;
    out.xpMul = xp;
    return out;
  }

  /** 是否敌人应该忽略玩家（匿踪） */
  get hidden(): boolean {
    return this.passive.vanishLeft > 0;
  }

  get passiveKey(): PassiveKey {
    return this.spec.passiveKey;
  }
}

/** 击杀时经验/暴击等由 World 调用 */
export function onEnemyKilledBySkill(sys: SkillSystem, world: World, e: Enemy): void {
  sys.onKill(world, e);
}

/** 生成一只用于「兽王」被动的临时随从（直接用 World 的 spawnEnemy 不合适，用 SkillSystem 的 minions） */
export function spawnSkillMinion(sys: SkillSystem, x: number, y: number, life: number, dmg: number, color: string): void {
  sys.passive.minions.push({ kind: 'pet', x, y, life, tick: 0, dmg, speed: 220, color, ...allyBase(60) });
}

/** 处决指定敌人（技能用） */
export function executeEnemy(world: World, e: Enemy): void {
  if (!e.def.isBoss) killEnemy(world, e, true);
}

/** 预热引用，避免 tree-shake 误删 */
export const _skillRefs = { ENEMY_DEFS };
