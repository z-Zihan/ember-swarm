import { AFFIX_IDS, ENEMY_DEFS, type Enemy, type EliteAffix, type EnemyKind } from '../entities/Enemy';
import { CONFIG } from '../game/config';
import { damp, randInt, randRange, TAU, weightedPick, type Vec2 } from '../game/math';
import type { World } from '../game/World';
import { PALETTE } from '../render/color';
import { BLOOD_MOON_SPAWN_MUL } from './Events';

/** 某一波的刷怪参数 */
export interface WaveParams {
  /** 零散刷怪速率（只/秒） */
  rate: number;
  /** 零散刷怪中坦克的占比 */
  bruteWeight: number;
  /** 新型敌人（迅螳 / 荆棘炮 / 自爆蛹）在零散刷怪中的权重 */
  mantisWeight: number;
  spitterWeight: number;
  bomberWeight: number;
  /** v0.6 尖叫者：SCREAMER_WAVE（第 4 分钟）起进入原权重表，与荆棘炮同档 */
  screamerWeight: number;
  /**
   * v0.4 新敌种（分裂者 / 冰蛞蝓 / 护盾兵 / 妨愈虫 / 幻影）在零散刷怪中的总占比：
   * 先按此概率决定是否出新敌种，再在已解锁的新敌种里按 NEW_KIND_TABLE 权重抽取，
   * 不挤占原有权重表（原表权重和最高已达 0.87）。
   */
  newKindShare: number;
  /** 成群冲锋的间隔与规模 */
  groupInterval: number;
  groupSize: number;
  /** 精英间隔 */
  eliteInterval: number;
  /** 属性倍率 */
  hpMul: number;
  speedMul: number;
}

/** 某波的有效刷怪速率（只/秒）：零散刷怪 × 事件倍率 + 成群冲锋折算的平均速率 */
function effectiveRate(p: WaveParams, trickleMul: number): number {
  return p.rate * trickleMul + p.groupSize / p.groupInterval;
}

/** 新型敌人开始出现的波次（0 起算）。需在 MAX_SPAWN_RATE 之前声明：后者在模块加载时即调用 waveParams */
const NEW_KINDS_WAVE = 0;
/** 尖叫者解锁波次（0 起算）：由 ENEMY_DEFS.screamer.unlockTime 换算，240s → 第 4 波（4:00 起）。同样需先于 MAX_SPAWN_RATE 声明 */
const SCREAMER_WAVE = Math.floor((ENEMY_DEFS.screamer.unlockTime ?? 240) / CONFIG.waves.duration);

/** waveParams 按波次号缓存（纯函数、只读结果）。需在 MAX_SPAWN_RATE 之前声明：后者在模块加载时即调用 waveParams */
const waveCache = new Map<number, Readonly<WaveParams>>();

/** v1.7.8：把尸潮表的满量程与关主调度分开；关卡 HUD 按原注释的 600s 标尺，不在模块加载时读旧时间表。 */
function peakSpawnRate(seconds: number): number {
  return effectiveRate(waveParams(Math.floor(seconds / CONFIG.waves.duration)), BLOOD_MOON_SPAWN_MUL);
}
const MAX_SPAWN_RATE = peakSpawnRate(600);
/** 尸潮强度的平滑系数（1/秒）：波次切换/血月潮开始时约 1 秒内过渡到位 */
const INTENSITY_DAMP = 3;

/** v0.4/v0.7 新敌种：解锁波次与池内相对权重（v0.7.1 起第 1 分钟就有新面孔，前 4 分钟凑齐 10+ 种） */
const NEW_KIND_TABLE: readonly { kind: EnemyKind; wave: number; weight: number }[] = [
  { kind: 'wisp', wave: 0, weight: 0.6 },
  { kind: 'leaper', wave: 0, weight: 0.5 },
  { kind: 'splitter', wave: 1, weight: 1 },
  { kind: 'slime', wave: 2, weight: 0.9 },
  { kind: 'charger', wave: 2, weight: 0.9 },
  { kind: 'weaver', wave: 2, weight: 0.6 },
  { kind: 'shieldbearer', wave: 3, weight: 0.7 },
  { kind: 'carrier', wave: 3, weight: 0.6 },
  { kind: 'sentry', wave: 3, weight: 0.55 },
  { kind: 'regen', wave: 3, weight: 0.5 },
  // 妨愈虫偏少，避免满屏治疗拖时间
  { kind: 'healer', wave: 5, weight: 0.45 },
  { kind: 'phantom', wave: 6, weight: 0.8 },
];

/** 由波次推导刷怪参数（公式化，便于无限波次延伸）；同一波次复用缓存对象，调用方只读 */
export function waveParams(wave: number): Readonly<WaveParams> {
  let p = waveCache.get(wave);
  if (p === undefined) {
    p = computeWaveParams(wave);
    waveCache.set(wave, p);
  }
  return p;
}

function computeWaveParams(wave: number): WaveParams {
  // 新型敌人从 NEW_KINDS_WAVE 起进池，此后逐波加权
  const n = wave - NEW_KINDS_WAVE;
  const ns = wave - SCREAMER_WAVE;
  return {
    // v0.7：开局压力下调（1.3 → 0.9/秒），之后每波仍 +0.95
    rate: 0.9 + wave * 0.95,
    bruteWeight: wave === 0 ? 0 : Math.min(0.4, 0.12 + wave * 0.07),
    // 迅螳从第 1 分钟就少量出现：开局就有"会冲刺的怪"，不再是单调的余烬虫
    mantisWeight: Math.min(0.2, 0.06 + wave * 0.025),
    // 荆棘炮 / 自爆蛹从第 2 分钟（wave 1）进入
    spitterWeight: wave < 1 ? 0 : Math.min(0.12, 0.05 + (wave - 1) * 0.02),
    bomberWeight: wave < 1 ? 0 : Math.min(0.15, 0.06 + (wave - 1) * 0.025),
    // 与荆棘炮同档（起步 0.05、逐波 +0.02），封顶 0.1 给零散余烬虫留至少 3% 权重
    screamerWeight: ns < 0 ? 0 : Math.min(0.1, 0.05 + ns * 0.02),
    newKindShare: n < 0 ? 0 : Math.min(0.3, 0.08 + n * 0.035),
    // 成群冲锋：开局 12s 一次、每次 5 只，逐波加密加大
    groupInterval: Math.max(3.5, 12 - wave * 1.3),
    groupSize: 5 + wave * 4,
    eliteInterval: Math.max(15, 42 - wave * 5),
    // 生命成长放缓（0.45 → 0.25/波）：基础飞弹 10 伤在前 2 分钟仍能一两发清掉小怪，
    // 第 5 分钟 2.25×、第 10 分钟 3.75×，玩家靠升级与武器数量追上曲线，不再"打不死"
    hpMul: 1 + wave * 0.25,
    speedMul: 1 + Math.min(wave * 0.04, 0.3),
  };
}

/** 精英最早出现时间（秒） */
const ELITE_START = 35;

/** 词缀精英概率表：mid = 45 秒后，late = 105 秒后（适配 3 分钟关卡） */
export interface AffixChanceTable {
  readonly mid: number;
  readonly late: number;
}

/** 零散刷怪升级为词缀精英的默认概率：45s 后 6%，105s 后 14% */
export const DEFAULT_AFFIX_CHANCE: AffixChanceTable = { mid: 0.06, late: 0.14 };

function affixChance(time: number, table: AffixChanceTable): number {
  return time >= 105 ? table.late : time >= 45 ? table.mid : 0;
}

import { BOSSES } from './Bosses';
import { levelEnemyPool, type LevelDef } from './Levels';
import { pactSpawnMul } from './Rewards';

/** Boss 时间表对应的 Boss（与 CONFIG.waves.bossTimes 一一对应；超出时循环最后一个） */
const BOSS_ORDER = BOSSES;

const HEADINGS = ['东侧', '东南方', '南侧', '西南方', '西侧', '西北方', '北侧', '东北方'] as const;

/** 角度 → 八方位名称（屏幕坐标，y 轴向下，0 为正东） */
function headingName(angle: number): string {
  const i = Math.round((((angle % TAU) + TAU) % TAU) / (TAU / 8)) % 8;
  return HEADINGS[i] ?? HEADINGS[0];
}

/**
 * 刷怪系统：零散刷怪 + 定时成群冲锋 + 精英 + Boss。
 * 敌人统一在屏幕外的圆环上生成，然后涌向玩家。
 */
export class Spawner {
  wave = -1;
  private trickle = 0;
  private groupTimer = 6;
  private eliteTimer = 10;
  /** v1.7.8：下一批待出场的教学小虫，不占用常规冲锋计时器 */
  private openingScoutIndex = 0;
  /** 下一个待触发的 Boss 在时间表中的下标 */
  private bossIndex = 0;
  /** 下一次成群冲锋的方向，提前确定以便无线电播报 */
  private groupAngle = randRange(0, TAU);
  /** 尸潮强度（0~1，已平滑）：当前有效刷怪速率 / 本局最大刷怪速率，供 HUD 尸潮表读取 */
  intensity = 0;
  /** 刷怪点计算用的临时向量，避免每只怪分配对象 */
  private readonly pt: Vec2 = { x: 0, y: 0 };
  /** 零散刷怪的种类权重表：复用同一数组，波次变化时才改写权重（顺序与原字面量一致） */
  private readonly kindTable: { value: EnemyKind; weight: number }[] = [
    { value: 'swarmer', weight: 0 },
    { value: 'brute', weight: 0 },
    { value: 'mantis', weight: 0 },
    { value: 'spitter', weight: 0 },
    { value: 'bomber', weight: 0 },
    { value: 'screamer', weight: 0 },
  ];
  private kindTableWave = Number.NaN;
  /** 异变「远程潮」的权重增量（World 开局写入） */
  rangedAdd = 0;
  /** 难度档远程混编增量（与异变 rangedAdd 隔离，独立计入关卡远程池） */
  tierRangedAdd = 0;
  /** v1.1.0 关卡：有 level 时零散刷怪按关卡敌人池、Boss 按关卡时间表 */
  level: LevelDef | null = null;
  /** 噩梦难度：精英突袭带预警冲锋 */
  eliteCharge = false;

  update(dt: number, world: World): void {
    // 异变「无尽潮」：波次间隔缩短（更快进入下一波）
    const waveDur = CONFIG.waves.duration * (world.difficulty.hordeIntervalMul ?? 1);
    const wave = Math.floor(world.time / waveDur);
    if (wave !== this.wave) {
      this.wave = wave;
      const from = headingName(this.groupAngle);
      if (wave === 0) world.announce('避难所呼叫', world.level?.tip ? `信号已接通。${world.level.tip}。` : '信号已接通。虫群正在集结——坚持住，撑到换班。', PALETTE.emberHot, 5);
      else world.announce('避难所呼叫', `第 ${wave + 1} 波 · 虫群自${from}逼近`, PALETTE.emberHot, 4.2);
    }

    // 关卡模式：Boss 时间表来自关卡（3 分钟关：1:45 关主，幕终关 1:00 + 2:00）
    const bossTimes = this.level ? this.level.bossTimes : CONFIG.waves.bossTimes;
    const bossCap = this.level ? this.level.bosses.length : bossTimes.length;
    while (this.bossIndex < bossCap && world.time >= (bossTimes[this.bossIndex] ?? Infinity)) {
      const lv = this.level;
      const spec = lv
        ? (BOSS_ORDER[lv.bosses[this.bossIndex] ?? 0] ?? BOSS_ORDER[0])
        : (BOSS_ORDER[Math.min(this.bossIndex, BOSS_ORDER.length - 1)] ?? BOSS_ORDER[0]);
      this.bossIndex++;
      if (spec) this.spawnBoss(world, wave, spec.def.kind);
    }

    const p = waveParams(wave);
    // v1.7.8：教学小虫沿原刷怪环分散出场。移动时让一只位于前进方向，方便沿路打掉、拾取。
    const opening = this.level?.openingScouts;
    if (opening && world.time >= (opening.times[this.openingScoutIndex] ?? Infinity)) {
      this.openingScoutIndex++;
      const player = world.player;
      const angle = player.moving ? Math.atan2(player.facing.y, player.facing.x) : randRange(0, TAU);
      // 只削弱额外出场的小虫，不改缓存的波次参数，也不让整批虫从同一侧压上来。
      const scout = { ...p, hpMul: p.hpMul * 0.5, speedMul: p.speedMul * 0.85 };
      for (let i = 0; i < opening.size; i++) {
        this.spawnAtEdge(world, 'swarmer', angle + TAU * i / opening.size, 0, scout);
      }
    }
    // 撤离阶段（最后的尸潮）：零散刷怪速率与成群冲锋频率同乘，等价于有效刷怪速率整体 ×evacMul
    const evacMul = world.evacSpawnMul;
    // v1.7.8：只加密零散来敌，尸潮表与实际刷怪使用同一倍率；成群冲锋不扩编。
    const trickleMul = world.events.spawnRateMul * this.lateTrickleMul(world);
    // v1.7.8：无关卡的旧模式仍以其末位 Boss 所在波次为满量程。
    const peak = this.level ? MAX_SPAWN_RATE : peakSpawnRate(bossTimes[bossTimes.length - 1] ?? 600);
    const raw = Math.min(1, (effectiveRate(p, trickleMul) * evacMul) / peak);
    this.intensity = damp(this.intensity, raw, INTENSITY_DAMP, dt);

    // 血月潮等事件只放大零散刷怪速率，总量仍受 maxEnemies 硬顶
    this.trickle += p.rate * trickleMul * evacMul * dt * (world.difficulty.enemySpawnMul ?? 1) * pactSpawnMul(world);
    while (this.trickle >= 1) {
      this.trickle -= 1;
      // 满员时这一只本来就生成不了（spawnAtEdge 会直接返回），跳过种类/词缀抽取
      if (world.enemiesFull) continue;
      const kind = this.level
        ? weightedPick<EnemyKind>(levelEnemyPool(this.level, world.time, this.rangedAdd + this.tierRangedAdd + (this.level.rangedMixAdd ?? 0)))
        : Math.random() < p.newKindShare ? pickNewKind(wave) : weightedPick<EnemyKind>(this.kindWeights(wave, p));
      // 只有零散刷怪会升级为词缀精英（成群冲锋数量大，不参与）
      const affix = Math.random() < Math.min(0.35, affixChance(world.time, DEFAULT_AFFIX_CHANCE) * (world.difficulty.eliteChanceMul ?? 1)) ? AFFIX_IDS[randInt(0, AFFIX_IDS.length - 1)] : undefined;
      this.spawnAtEdge(world, kind, randRange(0, TAU), 0, p, affix);
    }

    this.groupTimer -= dt;
    if (this.groupTimer <= 0) {
      this.groupTimer = p.groupInterval / evacMul;
      // 成群冲锋：同一方向一大团小怪
      const angle = this.groupAngle;
      this.groupAngle = randRange(0, TAU);
      const spread = 40 + p.groupSize * 2;
      // 下批冲锋赶不上关主时，用这批的头两个名额给玩家认招。
      const left = (this.level?.bossTimes[0] ?? 0) - world.time;
      const guard = this.level?.id === 'l03' && left > 0 && left <= this.groupTimer;
      for (let i = 0; i < p.groupSize; i++) this.spawnAtEdge(world, guard && i < 2 ? 'charger' : 'swarmer', angle, spread, p);
    }

    if (world.time >= ELITE_START) {
      this.eliteTimer -= dt;
      if (this.eliteTimer <= 0) {
        this.eliteTimer = p.eliteInterval;
        this.spawnAtEdge(world, 'elite', randRange(0, TAU), 0, p);
      }
    }
  }

  /** v1.7.8：后三幕从 60s 起用 45s 渐增补怪速率，接近目标密度就收油，不一次补齐缺口。 */
  private lateTrickleMul(world: World): number {
    const lv = this.level;
    const time = world.time;
    if (!lv || lv.act <= 1 || time <= 60) return 1;
    const target = lv.act === 2 ? 90 : lv.act === 3 ? 110 : 115;
    const gap = target - world.enemies.length;
    if (gap <= 0) return 1;

    const ramp = Math.min(1, (time - 60) / 45);
    // bossIndex 已越过刚登场的 Boss：同时看前后两个时间点，幕终双 Boss 也适用。
    const sinceBoss = time - (lv.bossTimes[this.bossIndex - 1] ?? -Infinity);
    const untilBoss = this.bossIndex < lv.bosses.length ? (lv.bossTimes[this.bossIndex] ?? Infinity) - time : Infinity;
    const distance = Math.min(sinceBoss, untilBoss);
    // 前后 3s 只给 60% 的额外速率，至 8s 平滑恢复；压低的部分不记欠账。
    const bossEase = 0.6 + 0.4 * Math.min(1, Math.max(0, (distance - 3) / 5));
    // v1.7.8：第 11~15 关给成型构筑更高的补怪上限；三档都按剩余缺口收油。
    const extra = lv.act === 2 ? Math.min(48, gap * 2) : Math.min(24, gap * 1.25);
    return 1 + ramp * bossEase * extra;
  }

  /** 零散刷怪的种类权重表（按波次改写复用的数组） */
  private kindWeights(wave: number, p: Readonly<WaveParams>): readonly { value: EnemyKind; weight: number }[] {
    const t = this.kindTable;
    if (this.kindTableWave !== wave) {
      this.kindTableWave = wave;
      (t[0] as { weight: number }).weight =
        1 - p.bruteWeight - p.mantisWeight - p.spitterWeight - p.bomberWeight - p.screamerWeight;
      (t[1] as { weight: number }).weight = p.bruteWeight;
      (t[2] as { weight: number }).weight = p.mantisWeight;
      // 异变「远程潮 / 铁雨」：远程敌人权重提升（从近战权重里挪）
      const rangedAdd = this.rangedAdd;
      (t[3] as { weight: number }).weight = p.spitterWeight + rangedAdd * 0.5;
      (t[4] as { weight: number }).weight = p.bomberWeight + rangedAdd * 0.3;
      (t[5] as { weight: number }).weight = p.screamerWeight + rangedAdd * 0.2;
      (t[0] as { weight: number }).weight = Math.max(0.05, (t[0] as { weight: number }).weight - rangedAdd);
    }
    return t;
  }

  /** 下一个 Boss 的出现时间与名称（全部出场后为 null），供 HUD 倒计时 */
  get nextBoss(): { time: number; name: string } | null {
    const lv = this.level;
    const time = lv ? lv.bossTimes[this.bossIndex] : CONFIG.waves.bossTimes[this.bossIndex];
    if (lv && this.bossIndex >= lv.bosses.length) return null;
    const spec = lv ? BOSS_ORDER[lv.bosses[this.bossIndex] ?? 0] : BOSS_ORDER[Math.min(this.bossIndex, BOSS_ORDER.length - 1)];
    return time === undefined || !spec ? null : { time, name: spec.def.name };
  }

  /**
   * 精英突袭：在 angle 方向的屏幕外生成一只必带词缀的精英，种类从当前已解锁池抽取。
   * 事件只刷 3 只，不受场上数量上限约束，保证事件必定兑现。
   */
  spawnRaider(world: World, angle: number, affix: EliteAffix): Enemy {
    const wave = Math.max(0, this.wave);
    const p = waveParams(wave);
    const kinds = this.level ? levelEnemyPool(this.level, world.time).map((k) => k.value) : unlockedKinds(wave);
    const kind = kinds[randInt(0, kinds.length - 1)] ?? 'brute';
    const pt = this.edgePoint(world, angle, 0);
    // v1.8.0：噩梦突袭仅给没有原生冲锋的敌人一次带预警的冲锋
    const def = this.eliteCharge && !ENEMY_DEFS[kind].dash ? { ...ENEMY_DEFS[kind], dash: { once: true, windup: 0.9, duration: 0.7, speedMul: 4.2, triggerRange: 420 } } : ENEMY_DEFS[kind];
    return world.spawnEnemy(def, pt.x, pt.y, p.hpMul, p.speedMul, affix);
  }

  /**
   * 以玩家为中心、刚好位于屏幕外的圆环上取刷怪点，再钳制进烬环安全圈
   * （圈外候选点沿圆心方向拉回到边界内侧）。返回内部复用的向量，调用方需立即取值。
   */
  private edgePoint(world: World, angle: number, spread: number): Vec2 {
    const ringRadius = Math.hypot(world.viewW, world.viewH) / 2 + CONFIG.waves.spawnMargin;
    const pt = this.pt;
    pt.x = world.player.x + Math.cos(angle) * ringRadius + randRange(-spread, spread);
    pt.y = world.player.y + Math.sin(angle) * ringRadius + randRange(-spread, spread);
    return world.storm.clampInside(pt);
  }

  /** 在以玩家为中心、刚好位于屏幕外的圆环上生成敌人（钳制在安全圈内） */
  private spawnAtEdge(
    world: World,
    kind: EnemyKind,
    angle: number,
    spread: number,
    p: Readonly<WaveParams>,
    affix?: EliteAffix,
  ): void {
    if (world.enemiesFull) return;
    const pt = this.edgePoint(world, angle, spread);
    world.spawnEnemy(ENEMY_DEFS[kind], pt.x, pt.y, p.hpMul, p.speedMul, affix);
  }

  private spawnBoss(world: World, wave: number, kind: EnemyKind): void {
    const def = ENEMY_DEFS[kind];
    const { x, y } = this.edgePoint(world, randRange(0, TAU), 0);
    const boss = world.spawnEnemy(def, x, y, 1 + wave * 0.15, 1);
    // v1.8.0：由世界在生成时更新存活关主名单和当前目标
    // 登场横幅由 BossSystem.register 统一播（含称号与台词）
    world.bosses.register(boss, world);
    world.camera.shake(0.6);
    world.audio.play('boss');
  }
}

/**
 * 当前波次已解锁的普通敌种（供精英突袭挑选）。
 * 不含自爆蛹：它自爆不掉落，会吞掉突袭的 3 倍奖励。
 */
function unlockedKinds(wave: number): EnemyKind[] {
  const p = waveParams(wave);
  const kinds: EnemyKind[] = ['swarmer'];
  if (p.bruteWeight > 0) kinds.push('brute');
  if (p.mantisWeight > 0) kinds.push('mantis');
  if (p.spitterWeight > 0) kinds.push('spitter');
  if (p.screamerWeight > 0) kinds.push('screamer');
  for (const k of NEW_KIND_TABLE) if (wave >= k.wave) kinds.push(k.kind);
  return kinds;
}

/** 各波次已解锁的新敌种抽取池（按波次缓存） */
const newKindPools = new Map<number, readonly { value: EnemyKind; weight: number }[]>();

/** 在已解锁的新敌种里按权重抽一个 */
function pickNewKind(wave: number): EnemyKind {
  let pool = newKindPools.get(wave);
  if (pool === undefined) {
    const built: { value: EnemyKind; weight: number }[] = [];
    for (const k of NEW_KIND_TABLE) if (wave >= k.wave) built.push({ value: k.kind, weight: k.weight });
    pool = built;
    newKindPools.set(wave, pool);
  }
  return pool.length > 0 ? weightedPick(pool) : 'swarmer';
}
