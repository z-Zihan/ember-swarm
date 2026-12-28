/**
 * BossSystem（v0.9）：按 BossSpec 的阶段时间轴驱动 Boss 行为。
 * - 阶段按血量切换（hpAbove），切换时播报台词 + 短暂无敌演出
 * - 每阶段一条时间轴（cycle 秒循环），到点释放 move
 * - move 直接操作 Enemy 状态（dashPhase）/ World API（spawnEnemy / enemyProjectiles / eggs / announce）
 */
import { ENEMY_DEFS, type Enemy, type EnemyKind } from '../entities/Enemy';
import { EnemyBullet } from '../entities/EnemyBullet';
import type { Banner, World } from '../game/World';
import { CONFIG } from '../game/config';
import { distSq, randRange, removeWhere, TAU } from '../game/math';
import { PALETTE } from '../render/color';
import { BOSSES, BOSS_BY_KIND, type BossMove, type BossPhase, type BossSpec } from './Bosses';
import type { LevelDef } from './Levels';
import { disposeEncounter, type WeftLine } from './BossProps';

// v1.8.0：与画面上的大字显示时长一致，正文有时间打完并停留
export const LESSON_SECONDS = 3.4;
// v1.8.0：转阶段警报与界面识别共用同一句，避免换词后丢失阶段预告。
export const PHASE_WARNING = '关主 变化';

interface Runtime {
  readonly boss: Enemy;
  readonly spec: BossSpec;
  // v1.8.0：按实体保留登场字幕，开局即施法时让指令和故事同时可见
  intro: Banner | null;
  pendingPhase?: Banner;
  // v1.8.0：当前线扣的临时指令和已经展示过的教学分开记
  weftLesson?: { line: WeftLine; notice: Banner; story: Banner | null };
  weftTaught: boolean;
  phaseIndex: number;
  /** 时间轴内已触发的 at 集合（本周期） */
  fired: Set<number>;
  // v1.8.0：界面按实际出过的招式结束预告，换阶段或进入下一轮不把它重置。
  readonly cast: Set<BossMove['kind']>;
  cycleT: number;
  /** 待落的雨点 / 延迟重击（Renderer 画预警圈） */
  readonly rain: { kind: 'slam' | 'rain'; x: number; y: number; r: number; dmg: number; t: number; slow?: number }[];
  /** 连发环（storm） */
  readonly stormQueue: { count: number; speed: number; dmg: number; t: number }[];
  /** 阶段切换的无敌演出 */
  phaseShift: number;
}

/**
 * 这位关主登场时播的那一句（本关 story.bossLine，v1.3 接线）。
 * 本关只有一位关主、或这句拆不开：整句；幕终关两位（bosses 长度 2，按 bossTimes 分先后）：各取半句。
 */
export function bossStoryLine(spec: BossSpec, level: LevelDef | null): string {
  const line = level?.story?.bossLine ?? '';
  if (!line) return spec.intro;
  const at = BOSSES.indexOf(spec);
  const slot = at >= 0 ? level!.bosses.indexOf(at) : -1;
  const two = !!level && level.bosses.length === 2 && level.bossTimes.length === 2;
  if (slot < 0 || !two) return line;
  const first = (level!.bossTimes[0] ?? 0) <= (level!.bossTimes[1] ?? 0) ? 0 : 1;
  const ci = line.indexOf('，');
  if (ci < 0) return line;
  const half = slot === first ? line.slice(0, ci) : line.slice(ci + 1);
  return /[。！？]$/.test(half) ? half : `${half}。`;
}

// v1.8.0：首招预告占用原有的登场大字，正文保留故事。线扣等到首次挂上线再说
function firstMoveHint(kind: EnemyKind, level: string): string | undefined {
  switch (kind) {
    case 'broodmother': if (level === 'l03') return '踩掉脚边的卵'; break;
    // v1.8.0：首招教学比召援早，满员时也可能没有援军。
    case 'bonefort': if (level === 'l10') return '当心援军，离开重击圈'; break;
    case 'louverbeetle': if (level === 'l10') return '灯亮时站到板影里'; break;
    case 'keyduchess': if (level === 'l11') return '靠近女爵，分清内外圈'; break;
    case 'scalearbiter': if (level === 'l16' || level === 'l25') return '少走，踩税印清零'; break;
    case 'jawemperor': if (level === 'l25') return '守住轴心或跑出颚尖'; break;
  }
  return undefined;
}

export class BossSystem {
  private readonly runtimes = new Map<Enemy, Runtime>();
  // v1.8.0：教学、转阶段和排队的口令都跟随实际施法者。广播合并后仍可独立校验。
  private readonly sources = new WeakMap<Banner, Enemy>();

  sourceOf(banner: Banner): Enemy | undefined {
    return this.sources.get(banner);
  }

  hasCast(boss: Enemy, move: BossMove['kind']): boolean {
    return this.runtimes.get(boss)?.cast.has(move) ?? false;
  }

  // v1.8.0：跨阶段的同名招式不能靠历史施放记录判断，连发之间也可能暂时没有在途弹。
  hasUpcoming(boss: Enemy, move: BossMove['kind']): boolean {
    const rt = this.runtimes.get(boss);
    if (!rt) return false;
    if (move === 'storm' && rt.stormQueue.length) return true;
    return rt.spec.phases[rt.phaseIndex]!.timeline.some(step => step.move.kind === move && !rt.fired.has(step.at));
  }

  hasLanding(boss: Enemy): boolean {
    return !!this.runtimes.get(boss)?.rain.length;
  }

  private notify(world: World, boss: Enemy, ...args: Parameters<World['announce']>): void {
    const current = world.banner, queued = current?.next;
    world.announce(...args);
    const notice = world.banner !== current ? world.banner : current?.next !== queued ? current?.next : null;
    if (notice) this.sources.set(notice, boss);
  }

  /** 当前 Boss 的阶段（供 HUD 画阶段点） */
  readonly phaseOf = new Map<Enemy, number>();

  // v1.8.0：死亡当步立即停掉该关主的时间轴和机关，不等下一帧全场清理
  unregister(boss: Enemy, world: World): void {
    disposeEncounter(world, boss);
    // v1.8.0：只撤回这位关主的教学和待播阶段提示，保留另一位的首招与挑战结果
    const rt = this.runtimes.get(boss);
    const intro = rt?.intro;
    if (intro && world.banner === intro && intro.cue === 'lesson') world.banner = null;
    if (rt?.pendingPhase && world.banner?.next === rt.pendingPhase) world.banner.next = undefined;
    this.runtimes.delete(boss);
    this.phaseOf.delete(boss);
  }

  update(dt: number, world: World): void {
    for (const rt of this.runtimes.values()) this.tick(rt, dt, world);
  }

  /** Boss 登场：登记运行时（由 Spawner.spawnBoss 调用） */
  register(boss: Enemy, world: World): void {
    // 基地节点：F4 醒炉钟 / S5 遮风墙 / T8 热插拔
    world.onBossArrive();
    const list = BOSS_BY_KIND.get(boss.def.kind);
    // 同 kind 多个 Boss 时按名字匹配
    const spec = list?.find((b) => b.def.name === boss.def.name) ?? list?.[0];
    if (!spec) return;
    this.phaseOf.set(boss, 0);
    // 登场演出：横幅 + 震屏 + 短暂定格
    // v1.3：小字一行写「名字 · 派系 · 头衔」，正文播这一关的 story.bossLine（它是谁、为什么在这）；
    // 幕终关两位关主：先到的那位用前半句，后到的用后半句
    const hint = firstMoveHint(spec.kind, world.level.id);
    // v1.8.0：首印与挂扣在稍后的机关子步才知道内容，先保留它们的登场故事
    const lesson = hint || (world.level.id === 'l15' && spec.kind === 'sealpriest')
      || (world.level.id === 'l12' && spec.kind === 'weaverwidow');
    const previous = world.banner;
    this.notify(world, boss, `${spec.name} · ${spec.faction} · ${spec.title}`, bossStoryLine(spec, world.spawner.level),
      PALETTE.boss, 5.5, hint ?? `${spec.name} 降临`, undefined, lesson ? 'lesson' : 'arrival');
    const intro = world.banner === previous ? null : world.banner;
    this.runtimes.set(boss, {
      boss, spec, intro, weftTaught: false, phaseIndex: 0, fired: new Set(), cast: new Set(), cycleT: 0,
      rain: [], stormQueue: [], phaseShift: 0,
    });
    world.camera.shake(0.8);
  }

  // v1.8.0：解扣、超时和断线判断后才发出指令。被关门等拦下时，下步仍可重试
  onWeftHook(line: WeftLine, world: World): void {
    const rt = this.runtimes.get(line.owner);
    if (!rt || rt.weftLesson || rt.weftTaught || world.level.id !== 'l12' || world.ended) return;
    const previous = world.banner;
    const story = previous === rt.intro ? rt.intro : null;
    this.notify(world, line.owner, rt.spec.name, story?.line ?? '跑到亮起来的那一头就能解扣。', PALETTE.gold, 3, '快去碰白线头', undefined, 'lesson');
    if (world.banner && world.banner !== previous) rt.weftLesson = { line, notice: world.banner, story };
  }

  // v1.8.0：只收掉对应线扣的那条指令，原故事按已经过的时间续播
  onWeftRelease(line: WeftLine, world: World): void {
    const rt = this.runtimes.get(line.owner);
    const lesson = rt?.weftLesson;
    if (!rt || !lesson || lesson.line !== line) return;
    rt.weftLesson = undefined;
    const { notice, story } = lesson;
    // v1.8.0：初始大字透明，解扣当帧也可能连跑多个子步。横幅实际走过一帧上限才算展示过，含顿帧
    rt.weftTaught = notice.time > CONFIG.maxFrameTime;
    if (world.banner !== notice) return;
    if (story && story.time + notice.time < story.duration && !line.owner.dead) {
      story.time += notice.time;
      story.warn = undefined;
      story.next = notice.next ?? story.next;
      world.banner = story;
    } else world.banner = notice.next ?? null;
  }

  private tick(rt: Runtime, dt: number, world: World): void {
    const { boss, spec } = rt;
    // v1.8.0：祭主本来就不移动，解印僵直期间还要暂停施法，避免转阶段立即重开印阵
    if (boss.stun > 0) return;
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
      // v1.8.0：第十二关第一次挂线才教找线头，别在末段重复。第二十二关保留原提醒
      const line = spec.kind === 'weaverwidow' && world.level.id === 'l12' && idx === 2
        ? '解扣的时间更短了' : spec.phaseLines[Math.min(idx - 1, spec.phaseLines.length - 1)];
      if (line) {
        const previous = world.banner?.next;
        this.notify(world, boss, spec.name, line, spec.def.color, 3.5, PHASE_WARNING);
        if (world.banner?.next !== previous) rt.pendingPhase = world.banner?.next;
      }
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

    // v1.8.0：仅推进本关主已排队的取样，施法当帧不提前扣下一枚的间隔
    for (const q of world.traceQueue) if (q.owner === boss) q.left -= dt;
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

    // 雨点 / 预警重击（rain / slam）
    for (const r of rt.rain) {
      r.t -= dt;
      if (r.t <= 0) {
        const dx = p.x - r.x;
        const dy = p.y - r.y;
        if (Math.hypot(dx, dy) < r.r + p.radius) {
          // v1.8.0：同样的落点判定，雷冠落电雨，焰蛹与烬神落火雨
          const move = r.kind === 'slam' ? '重击' : spec.kind === 'thorncrown' ? '电雨' : '火雨';
          world.hurtPlayer(r.dmg, 'blast', `${spec.name} · ${move}`);
          if (r.slow !== undefined && r.slow < 1) {
            p.slamSlowTime = 1.5;
            p.slamSlowMul = r.slow;
          }
        }
        const slam = r.kind === 'slam';
        world.particles.burst(r.x, r.y, spec.def.color, slam ? 40 : 14, slam ? 380 : 200, { life: slam ? 0.5 : 0.4 });
        world.camera.shake(slam ? 0.6 : 0.15);
        r.t = 99;
      }
    }
    removeWhere(rt.rain, (r) => r.t >= 50);
    // 连发环（storm）
    for (const q of rt.stormQueue) {
      q.t -= dt;
      if (q.t <= 0) {
        this.ring(boss, world, q.count, q.speed, q.dmg, 0, '连发弹环');
        q.t = 99;
      }
    }
    removeWhere(rt.stormQueue, (q) => q.t >= 50);
  }

  private fire(rt: Runtime, move: BossMove, world: World): void {
    const { boss, spec } = rt;
    const p = world.player;
    // v1.8.0：女爵距离不合适会跳过开门，只有真实开门才结束预告。
    if (move.kind !== 'gate') rt.cast.add(move.kind);
    switch (move.kind) {
      case 'summon': {
        // v1.3：召的是本关已经到场的虫（虫群沿旧线搬家）；本关一种都没到时才回退到脚本里写死的种类
        const kinds = bossSummonKinds(world, move.kinds);
        for (let i = 0; i < move.count; i++) {
          if (world.enemiesFull) break;
          const a = (i / move.count) * TAU + randRange(-0.3, 0.3);
          const kind = kinds[i % kinds.length] ?? 'swarmer';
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
          world.enemyProjectiles.push(EnemyBullet.fire(boss, '扇射', a, move.speed, move.damage, 3.5, spec.def.color));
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
          world.eggs.push({ owner: boss, x: boss.x + Math.cos(a) * d, y: boss.y + Math.sin(a) * d, time: move.hatch, maxTime: move.hatch, dead: false });
        }
        break;
      }
      case 'scream': {
        const kinds = bossSummonKinds(world, move.kinds);
        for (let i = 0; i < move.count; i++) {
          if (world.enemiesFull) break;
          const a = (i / move.count) * TAU;
          const kind = kinds[i % kinds.length] ?? 'swarmer';
          const ring = Math.hypot(world.viewW, world.viewH) / 2 + 40;
          world.spawnEnemy(ENEMY_DEFS[kind], p.x + Math.cos(a) * ring, p.y + Math.sin(a) * ring, 1, 1.15);
        }
        world.camera.shake(0.4);
        break;
      }
      case 'slam': {
        // 0.75s 地面预警圈后结算重击（复用 rt.rain，让玩家有明确躲避窗口）
        rt.rain.push({ kind: 'slam', x: boss.x, y: boss.y, r: move.radius, dmg: move.damage, t: 0.75, slow: move.slow });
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
          // v1.8.0：被血侯或烬神拉出烬环也要立即记录站位
          p.moveBy((dx / len) * pull, (dy / len) * pull);
        }
        break;
      }
      case 'rain': {
        for (let i = 0; i < move.count; i++) {
          const a = randRange(0, TAU);
          const d = randRange(0, move.radius);
          rt.rain.push({ kind: 'rain', x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, r: 34, dmg: move.damage, t: move.delay + i * 0.08 });
        }
        break;
      }
      // ───────────────────────── v1.0 场景机制 ─────────────────────────
      case 'fold': {
        // 折墙：以玩家为中心的几条平行/折线墙
        for (let i = 0; i < move.count; i++) {
          const ang = randRange(0, Math.PI);
          const cx = p.x + randRange(-80, 80);
          const cy = p.y + randRange(-80, 80);
          const half = randRange(70, 120);
          world.foldWalls.push({ owner: boss, x1: cx - Math.cos(ang) * half, y1: cy - Math.sin(ang) * half, x2: cx + Math.cos(ang) * half, y2: cy + Math.sin(ang) * half, state: 0, t: 0, thickness: move.thickness, life: 1.1 + 0.3 + move.life });
        }
        world.camera.shake(0.2);
        break;
      }
      case 'trace': {
        // 脚印：从现在起每 interval 秒取一次玩家位置，共 count 枚
        for (let i = 0; i < move.count; i++) world.traceQueue.push({ owner: boss, left: i * move.interval });
        break;
      }
      case 'cover': {
        // 遮光板：以 Boss 为中心环形放几块；第一块是救命板（不可破坏）
        removeWhere(world.coverBoards, (prop) => prop.owner === boss);
        for (let i = 0; i < move.count; i++) {
          const a = (i / move.count) * TAU + randRange(-0.2, 0.2);
          const d = randRange(90, 160);
          world.coverBoards.push({ owner: boss, x: boss.x + Math.cos(a) * d, y: boss.y + Math.sin(a) * d, w: 38, h: 14, hp: move.hp, unbreakable: i === 0, broken: false });
        }
        break;
      }
      case 'light': {
        // 定向曝光：1.5s 预警后每 0.75s 灼烧不在影内者
        world.exposure = { owner: boss, angle: (move.angle * Math.PI) / 180, t: 0, tick: 0, left: 1.5 + move.duration };
        // v1.8.0：车场登场时已讲过板影，后续仍保留实际光照预警
        if (world.level.id !== 'l10') this.notify(world, boss, '百叶圣甲', '灯亮——站到板影里', PALETTE.gold, 1.5);
        break;
      }
      case 'gate': {
        // v1.8.0：女爵在屏外出生，玩家靠近后才发指令，转阶段也不抢占上一轮的时间
        const outerRadius = 250;
        if (world.stormGate || distSq(p.x, p.y, boss.x, boss.y) > outerRadius ** 2) break;
        rt.cast.add(move.kind);
        world.stormGate = {
          owner: boss, innerRadius: outerRadius / 2, outerRadius, side: move.side, t: 2.4,
          angle: (move.centerAngle * Math.PI) / 180, width: move.width,
        };
        // v1.8.0：近身开门时指令优先，与同帧的登场提示合并
        const intro = world.level.id === 'l11' && rt.intro === world.banner && rt.intro?.time === 0 ? rt.intro : null;
        const instruction = move.side === 0 ? '靠近女爵，回到内圈' : '退到女爵身边的外圈';
        if (intro) {
          // 不重新播一次大字，故事让到署名行，站位指令仍给足开门时长
          intro.who = `环钥女爵 · ${intro.line}`;
          intro.line = instruction;
          intro.color = PALETTE.gold;
          intro.stage = 'gate';
          intro.cue = undefined;
          intro.holdUntil = undefined;
          intro.next = undefined;
          intro.time = 0;
          intro.duration = world.stormGate.t;
          rt.intro = null;
        } else this.notify(world, boss, '环钥女爵', instruction, PALETTE.gold, world.stormGate.t, undefined, 'gate');
        break;
      }
      case 'weft': {
        // 线：玩家周围生成短线段；window = 解扣时限（按阶段收紧）
        for (let i = 0; i < move.count; i++) {
          const a = randRange(0, TAU);
          const cx = p.x + randRange(-60, 60);
          const cy = p.y + randRange(-60, 60);
          const half = randRange(40, 100);
          world.weftLines.push({ owner: boss, window: move.window ?? 2.2, x1: cx - Math.cos(a) * half, y1: cy - Math.sin(a) * half, x2: cx + Math.cos(a) * half, y2: cy + Math.sin(a) * half, life: move.life, hooked: false, freeEnd: 0 });
        }
        break;
      }
      case 'mint': {
        // 税印：玩家周围放可清零的印
        removeWhere(world.mintSeals, (prop) => prop.owner === boss);
        for (let i = 0; i < move.count; i++) {
          const a = randRange(0, TAU);
          world.mintSeals.push({ owner: boss, x: p.x + Math.cos(a) * randRange(80, 160), y: p.y + Math.sin(a) * randRange(80, 160), used: false });
        }
        break;
      }
      case 'duty': {
        // 计税：接下来 seconds 秒累计移动距离，超过 allow 结算伤害
        world.duty = { owner: boss, left: move.seconds, allow: move.allow, walked: 0, lastX: p.x, lastY: p.y };
        // v1.8.0：首招已讲过清零，后续只报本轮时限，不盖掉登场故事
        if (world.level.id === 'l16' || world.level.id === 'l25') {
          // v1.8.0：提前击破、同一步替换步税时，两层飘字都立刻撤下。
          const duty = world.duty;
          world.texts.add(p.x, p.y - 44, `步税 · ${move.seconds} 秒内少走`, PALETTE.hp, 14, () => world.duty === duty);
        } else this.notify(world, boss, '仲裁者', `${move.seconds} 秒内少走`, PALETTE.hp, 1.5);
        break;
      }
      case 'seal': {
        // 解印：三印布在玩家周围，按顺序踩
        const glyphs = [0, 1, 2].sort(() => Math.random() - 0.5);
        const order: number[] = [];
        for (let i = 0; i < move.length; i++) order.push(glyphs[i % 3] ?? 0);
        removeWhere(world.sealSpots, (prop) => prop.owner === boss);
        for (let g = 0; g < 3; g++) {
          const a = (g / 3) * TAU + randRange(-0.3, 0.3);
          const d = randRange(36, 72);
          world.sealSpots.push({ owner: boss, x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, glyph: g, on: false });
        }
        world.sealPuzzle = { owner: boss, order, progress: 0, left: move.seconds };
        // v1.8.0：瓷宫首道印和登场同帧，顺序放在大字里，后续只更新本轮顺序
        const sequence = order.map(g => ['点', '杠', '叉'][g]).join(' → ');
        if (world.level.id === 'l15' && rt.intro && world.banner === rt.intro && rt.intro.time < LESSON_SECONDS) {
          rt.intro.warn = `踩印顺序 ${sequence}`;
        } else this.notify(world, boss, '祭主', `踩印顺序：${sequence}`, PALETTE.gold, 3, undefined, undefined, 'order');
        break;
      }
      case 'jaw': {
        // 剪颚：以玩家当前位置为轴心，预警后闭合
        world.jaws.push({ owner: boss, cx: p.x, cy: p.y, axis: (move.axis * Math.PI) / 180, spread: (move.spread * Math.PI) / 180, spread0: (move.spread * Math.PI) / 180, len: move.len, state: 0, t: 0, hit: false });
        break;
      }
    }
  }

  // v1.8.0：时间轴和实体弹环统一由弹丸记录来处
  private ring(boss: Enemy, world: World, count: number, speed: number, dmg: number, offset: number, move: '弹环' | '连发弹环' = '弹环'): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + offset;
      world.enemyProjectiles.push(EnemyBullet.fire(boss, move, a, speed, dmg, 3.5, boss.def.color));
    }
  }

  private readonly rainScratch: { x: number; y: number; r: number; t: number }[] = [];

  /** 待落的雨点（Renderer 画预警圈；复用缓冲数组减少每帧分配） */
  pendingRain(): readonly { x: number; y: number; r: number; t: number }[] {
    this.rainScratch.length = 0;
    for (const rt of this.runtimes.values()) for (const r of rt.rain) if (r.t < 50) this.rainScratch.push(r);
    return this.rainScratch;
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

/** Boss 召唤只许普通怪：关主与精英（kind 'elite'）都不在名单里，缺定义的种类也不要 */
function isSummonableKind(kind: EnemyKind): boolean {
  return kind !== 'elite' && !ENEMY_DEFS[kind]?.isBoss;
}

/**
 * Boss 这一招召哪些小怪（v1.3）：取本关敌人表里「已经到时间」的种类（虫群沿旧线搬家，召来的就是这条街上的虫）；
 * 本关一种都没到（空集，或没有关卡）时回退到脚本里写死的 fallback。
 * 主池与回退池都只许普通怪：回退池同样滤掉关主与精英（评审：主池有过滤、回退池没有）。
 */
export function bossSummonKinds(world: World, fallback: readonly EnemyKind[]): readonly EnemyKind[] {
  const lv = world.level;
  const safeFallback = fallback.filter(isSummonableKind);
  if (!lv) return safeFallback;
  const pool = lv.enemies.filter((e) => world.time >= e.from && isSummonableKind(e.kind)).map((e) => e.kind);
  return pool.length ? pool : safeFallback;
}
