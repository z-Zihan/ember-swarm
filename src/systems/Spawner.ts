import { ENEMY_DEFS, type EnemyKind } from '../entities/Enemy';
import { CONFIG } from '../game/config';
import { randRange, TAU, weightedPick } from '../game/math';
import type { World } from '../game/World';
import { PALETTE } from '../render/color';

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
  /** 成群冲锋的间隔与规模 */
  groupInterval: number;
  groupSize: number;
  /** 精英间隔 */
  eliteInterval: number;
  /** 属性倍率 */
  hpMul: number;
  speedMul: number;
}

/** 新型敌人开始出现的波次（0 起算） */
const NEW_KINDS_WAVE = 2;

/** 由波次推导刷怪参数（公式化，便于无限波次延伸） */
export function waveParams(wave: number): WaveParams {
  // 新型敌人从 NEW_KINDS_WAVE 起进池，此后逐波加权
  const n = wave - NEW_KINDS_WAVE;
  return {
    rate: 1.3 + wave * 0.95,
    bruteWeight: wave === 0 ? 0 : Math.min(0.4, 0.12 + wave * 0.07),
    mantisWeight: n < 0 ? 0 : Math.min(0.2, 0.08 + n * 0.03),
    spitterWeight: n < 0 ? 0 : Math.min(0.12, 0.05 + n * 0.02),
    bomberWeight: n < 0 ? 0 : Math.min(0.15, 0.06 + n * 0.025),
    groupInterval: Math.max(3.5, 9 - wave * 1.1),
    groupSize: 6 + wave * 4,
    eliteInterval: Math.max(15, 42 - wave * 5),
    hpMul: 1 + wave * 0.45,
    speedMul: 1 + Math.min(wave * 0.04, 0.3),
  };
}

/** 精英最早出现时间（秒） */
const ELITE_START = 35;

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
  private bossSpawned = false;
  /** 下一次成群冲锋的方向，提前确定以便无线电播报 */
  private groupAngle = randRange(0, TAU);

  update(dt: number, world: World): void {
    const wave = Math.floor(world.time / CONFIG.waves.duration);
    if (wave !== this.wave) {
      this.wave = wave;
      const from = headingName(this.groupAngle);
      if (wave === 0) world.announce('避难所呼叫', '信号已接通。虫群正在集结——坚持住，撑到天亮。', PALETTE.emberHot, 5);
      else world.announce('避难所呼叫', `第 ${wave + 1} 波 · 虫群自${from}逼近`, PALETTE.emberHot, 4.2);
    }

    if (!this.bossSpawned && world.time >= CONFIG.waves.bossTime) {
      this.bossSpawned = true;
      this.spawnBoss(world, wave);
    }

    const p = waveParams(wave);

    this.trickle += p.rate * dt;
    while (this.trickle >= 1) {
      this.trickle -= 1;
      const kind = weightedPick<EnemyKind>([
        { value: 'swarmer', weight: 1 - p.bruteWeight - p.mantisWeight - p.spitterWeight - p.bomberWeight },
        { value: 'brute', weight: p.bruteWeight },
        { value: 'mantis', weight: p.mantisWeight },
        { value: 'spitter', weight: p.spitterWeight },
        { value: 'bomber', weight: p.bomberWeight },
      ]);
      this.spawnAtEdge(world, kind, randRange(0, TAU), 0, p);
    }

    this.groupTimer -= dt;
    if (this.groupTimer <= 0) {
      this.groupTimer = p.groupInterval;
      // 成群冲锋：同一方向一大团小怪
      const angle = this.groupAngle;
      this.groupAngle = randRange(0, TAU);
      const spread = 40 + p.groupSize * 2;
      for (let i = 0; i < p.groupSize; i++) this.spawnAtEdge(world, 'swarmer', angle, spread, p);
    }

    if (world.time >= ELITE_START) {
      this.eliteTimer -= dt;
      if (this.eliteTimer <= 0) {
        this.eliteTimer = p.eliteInterval;
        this.spawnAtEdge(world, 'elite', randRange(0, TAU), 0, p);
      }
    }
  }

  /** 在以玩家为中心、刚好位于屏幕外的圆环上生成敌人 */
  private spawnAtEdge(world: World, kind: EnemyKind, angle: number, spread: number, p: WaveParams): void {
    if (world.enemies.length >= CONFIG.waves.maxEnemies) return;
    const ringRadius = Math.hypot(world.viewW, world.viewH) / 2 + CONFIG.waves.spawnMargin;
    const x = world.player.x + Math.cos(angle) * ringRadius + randRange(-spread, spread);
    const y = world.player.y + Math.sin(angle) * ringRadius + randRange(-spread, spread);
    world.spawnEnemy(ENEMY_DEFS[kind], x, y, p.hpMul, p.speedMul);
  }

  private spawnBoss(world: World, wave: number): void {
    const angle = randRange(0, TAU);
    const ringRadius = Math.hypot(world.viewW, world.viewH) / 2 + CONFIG.waves.spawnMargin;
    const x = world.player.x + Math.cos(angle) * ringRadius;
    const y = world.player.y + Math.sin(angle) * ringRadius;
    const boss = world.spawnEnemy(ENEMY_DEFS.boss, x, y, 1 + wave * 0.15, 1);
    world.boss = boss;
    world.announce(
      '避难所 · 紧急频道',
      `${ENEMY_DEFS.boss.name}自${headingName(angle)}苏醒，正朝你压过来——撑住！`,
      PALETTE.boss,
      5.5,
      `${ENEMY_DEFS.boss.name} 降临`,
    );
    world.camera.shake(0.6);
    world.audio.play('boss');
  }
}
