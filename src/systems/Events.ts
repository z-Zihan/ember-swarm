import { healAmount } from './Rewards';
import { AFFIX_IDS, type Enemy } from '../entities/Enemy';
import { distSq, randInt, randRange, TAU } from '../game/math';
import type { World } from '../game/World';
import { PALETTE, TOKENS } from '../render/color';
import { PASSIVE_DEFS, PASSIVE_IDS, passiveMaxLevel } from './Passives';

/**
 * 波次事件（血月潮 / 精英突袭 / 补给空投 / 军械挑战）：从 EVENT_START 秒起每 EVENT_INTERVAL 秒随机触发一次（不连续重复），
 * 触发时 HUD 顶部横幅提示，不打断操作。
 * 刷怪本身仍由 Spawner 负责，这里只提供倍率与一次性生成请求。
 */

export type WaveEventId = 'bloodMoon' | 'eliteRaid' | 'supplyDrop' | 'armory';

const EVENT_IDS: readonly WaveEventId[] = ['bloodMoon', 'eliteRaid', 'supplyDrop', 'armory'];

/** 首次事件时间与间隔（秒） */
const EVENT_START = 180;
const EVENT_INTERVAL = 180;
/** 顶部横幅时长（秒） */
const BANNER_DURATION = 3;

/** 血月潮：持续时间、刷怪速率倍率、宝石掉落倍率 */
const BLOOD_MOON_DURATION = 25;
export const BLOOD_MOON_SPAWN_MUL = 2.2;
const BLOOD_MOON_GEM_MUL = 2;
/** 血月 vignette 淡入/淡出时长 */
const BLOOD_MOON_FADE = 1.5;

/** 精英突袭：数量与击杀宝石倍率 */
const RAID_COUNT = 3;
const RAID_LOOT_MUL = 3;

/** 补给空投：落点距玩家的范围、落地预警时长、拾取半径 */
const DROP_MIN_DIST = 200;
const DROP_MAX_DIST = 400;
const DROP_WARN_TIME = 1;
export const CRATE_RADIUS = 16;
/** 补给内容：回血比例 / 宝石雨颗数与总经验（按当前升级所需经验的比例） */
/** 补给空投回血比例（按最大生命）。v1.2.0：0.5 → 0.3（下调到原来的 60%，子涵：回血特别快） */
const SUPPLY_HEAL_RATIO = 0.3;
const GEM_RAIN_COUNT = 20;
const GEM_RAIN_XP_SHARE = 0.8;

/**
 * 军械挑战：限时击杀任务（纯任务，不改刷怪压力）。
 * 挑战时长 90s < 事件间隔 180s，且血月潮只有 25s，两者在时间上天然错开、不会叠加。
 */
const ARMORY_DURATION = 90;
const ARMORY_KILL_GOAL = 40;
/** 成功奖励：接下来几次升级必含 1 张强化金卡（写入 World.challengeBoostRemaining） */
const ARMORY_BOOST_COUNT = 3;
/** 挑战结果横幅时长（秒） */
const ARMORY_RESULT_DURATION = 3;

export const BLOOD_MOON_COLOR = '#c4283a';
const RAID_COLOR = '#ff6a3d';

interface EventMeta {
  readonly title: string;
  readonly sub: string;
  readonly color: string;
}

const EVENT_META: Readonly<Record<WaveEventId, EventMeta>> = {
  bloodMoon: { title: '血月潮', sub: `${BLOOD_MOON_DURATION} 秒内虫群倍增 · 宝石掉落 ×${BLOOD_MOON_GEM_MUL}`, color: BLOOD_MOON_COLOR },
  eliteRaid: { title: '精英突袭', sub: `${RAID_COUNT} 只词缀精英逼近 · 击杀掉落 ×${RAID_LOOT_MUL}`, color: RAID_COLOR },
  supplyDrop: { title: '补给空投', sub: '金色补给箱正在附近降落', color: PALETTE.gold },
  armory: { title: '军械挑战', sub: `${ARMORY_DURATION} 秒内击杀 ${ARMORY_KILL_GOAL} 名敌人`, color: PALETTE.gold },
};

/** HUD 顶部的事件横幅 */
export interface EventBanner {
  readonly title: string;
  readonly sub: string;
  readonly color: string;
  time: number;
  readonly duration: number;
}

/** 补给箱：先有 DROP_WARN_TIME 的落地阴影预警，落地后可拾取 */
export interface SupplyCrate {
  readonly x: number;
  readonly y: number;
  /** 剩余预警时间，<= 0 表示已落地 */
  warn: number;
  /** 落地后的存在时间（表现用） */
  age: number;
}

/** 进行中的军械挑战（HUD 读取倒计时与进度） */
export interface ArmoryChallenge {
  /** 剩余秒数 */
  left: number;
  /** 已计入的击杀数（封顶 goal） */
  kills: number;
  readonly goal: number;
  /** 挑战开始时的总击杀数 */
  readonly startKills: number;
}

export class EventDirector {
  banner: EventBanner | null = null;
  crate: SupplyCrate | null = null;
  challenge: ArmoryChallenge | null = null;
  /** 血月潮剩余时间 */
  private bloodMoon = 0;
  private nextTime = EVENT_START;
  private interval = EVENT_INTERVAL;

  /** 关卡模式：3 分钟关从 1:00 起每 60 秒一次事件 */
  configure(start: number, interval: number): void {
    this.nextTime = start;
    this.interval = interval;
  }
  private last: WaveEventId | null = null;
  /** 精英突袭生成的精英（击杀时掉落加倍） */
  private readonly raiders = new WeakSet<Enemy>();

  get bloodMoonActive(): boolean {
    return this.bloodMoon > 0;
  }

  /** 血月潮剩余秒数 */
  get bloodMoonLeft(): number {
    return this.bloodMoon;
  }

  /** 血月 vignette 强度（0~1，首尾淡入淡出） */
  get bloodMoonIntensity(): number {
    if (this.bloodMoon <= 0) return 0;
    const elapsed = BLOOD_MOON_DURATION - this.bloodMoon;
    return Math.min(1, elapsed / BLOOD_MOON_FADE, this.bloodMoon / BLOOD_MOON_FADE);
  }

  /** 零散刷怪速率倍率（Spawner 读取） */
  get spawnRateMul(): number {
    return this.bloodMoon > 0 ? BLOOD_MOON_SPAWN_MUL : 1;
  }

  /** 敌人击杀时的经验掉落倍率（Combat 读取） */
  lootMul(e: Enemy): number {
    let mul = this.bloodMoon > 0 ? BLOOD_MOON_GEM_MUL : 1;
    if (this.raiders.has(e)) {
      this.raiders.delete(e);
      mul *= RAID_LOOT_MUL;
    }
    return mul;
  }

  update(dt: number, world: World): void {
    if (this.banner) {
      this.banner.time += dt;
      if (this.banner.time >= this.banner.duration) this.banner = null;
    }
    if (this.bloodMoon > 0) this.bloodMoon = Math.max(0, this.bloodMoon - dt);
    if (this.crate) this.updateCrate(dt, world, this.crate);
    if (this.challenge) this.updateChallenge(dt, world, this.challenge);

    if (world.time >= this.nextTime) {
      this.nextTime += this.interval;
      const options = EVENT_IDS.filter((id) => id !== this.last);
      const id = options[randInt(0, options.length - 1)] ?? 'supplyDrop';
      this.trigger(world, id);
    }
  }

  private trigger(world: World, id: WaveEventId): void {
    this.last = id;
    const meta = EVENT_META[id];
    this.showBanner(meta.title, meta.sub, meta.color, BANNER_DURATION);
    switch (id) {
      case 'bloodMoon':
        this.bloodMoon = BLOOD_MOON_DURATION;
        world.camera.shake(0.25);
        break;
      case 'eliteRaid': {
        // 三只精英从均分的三个方向包抄
        const offset = randRange(0, TAU);
        for (let i = 0; i < RAID_COUNT; i++) {
          const affix = AFFIX_IDS[randInt(0, AFFIX_IDS.length - 1)] ?? 'armored';
          const e = world.spawner.spawnRaider(world, offset + (i / RAID_COUNT) * TAU, affix);
          this.raiders.add(e);
        }
        break;
      }
      case 'supplyDrop': {
        const a = randRange(0, TAU);
        const d = randRange(DROP_MIN_DIST, DROP_MAX_DIST);
        // 落点钳制进烬环安全圈，避免补给落在圈外逼玩家送命
        const pt = world.storm.clampInside({ x: world.player.x + Math.cos(a) * d, y: world.player.y + Math.sin(a) * d });
        this.crate = { x: pt.x, y: pt.y, warn: DROP_WARN_TIME, age: 0 };
        break;
      }
      case 'armory':
        this.challenge = { left: ARMORY_DURATION, kills: 0, goal: ARMORY_KILL_GOAL, startKills: world.kills };
        break;
    }
    world.audio.play(id === 'supplyDrop' || id === 'armory' ? 'select' : 'boss');
  }

  private showBanner(title: string, sub: string, color: string, duration: number): void {
    this.banner = { title, sub, color, time: 0, duration };
  }

  /** 军械挑战：计时与击杀进度；达标即成功并发放强化金卡，超时则静默失败（无惩罚） */
  private updateChallenge(dt: number, world: World, c: ArmoryChallenge): void {
    c.left = Math.max(0, c.left - dt);
    c.kills = Math.min(c.goal, world.kills - c.startKills);
    if (c.kills >= c.goal) {
      this.challenge = null;
      // 章节稀有度小加权：第 3 章起奖励次数 +1（金卡注入逻辑本身不变）
      const count = ARMORY_BOOST_COUNT + world.chapters.current.armoryBonus;
      world.challengeBoostRemaining += count;
      this.showBanner('军械挑战完成', `接下来 ${count} 次升级必含 1 张强化金卡`, PALETTE.gold, ARMORY_RESULT_DURATION);
      world.audio.play('chest');
      const p = world.player;
      world.particles.ring(p.x, p.y, PALETTE.gold, 160, 0.6, 4);
      world.texts.add(p.x, p.y - 30, '军械解锁 · 强化金卡', PALETTE.gold, 18);
    } else if (c.left <= 0) {
      this.challenge = null;
      this.showBanner('军械挑战失败', '时限已到 · 无惩罚', TOKENS.steel, ARMORY_RESULT_DURATION);
    }
  }

  private updateCrate(dt: number, world: World, c: SupplyCrate): void {
    if (c.warn > 0) {
      c.warn -= dt;
      if (c.warn <= 0) {
        // 落地：扬尘 + 冲击环
        world.camera.shake(0.2);
        world.audio.play('boom');
        world.particles.burst(c.x, c.y, PALETTE.gold, 24, 300, { life: 0.5, size: 2 });
        world.particles.ring(c.x, c.y, PALETTE.gold, 90, 0.4, 3);
      }
      return;
    }
    c.age += dt;
    const p = world.player;
    const r = p.radius + CRATE_RADIUS;
    if (p.dead || distSq(c.x, c.y, p.x, p.y) > r * r) return;
    this.crate = null;
    this.openCrate(world, c);
  }

  /** 开箱：回血 / 宝石雨 / 随机被动 +1 三选一（被动全满时不进池） */
  private openCrate(world: World, c: SupplyCrate): void {
    const p = world.player;
    const growable = PASSIVE_IDS.filter((id) => p.passiveLevels[id] < passiveMaxLevel(id));
    const rewards = growable.length > 0 ? 3 : 2;
    const roll = randInt(0, rewards - 1);
    if (roll === 0) {
      const healed = p.heal(p.maxHp * SUPPLY_HEAL_RATIO);
      // v1.8.0：补给和宝箱都只报实际回血。
      if (healed > 0) world.texts.add(p.x, p.y - 26, `补给 · ${healAmount(healed)} HP`, PALETTE.heal, 18);
    } else if (roll === 1) {
      world.dropGemRing(c.x, c.y, Math.max(GEM_RAIN_COUNT, Math.round(p.xpToNext * GEM_RAIN_XP_SHARE)), GEM_RAIN_COUNT);
      world.texts.add(p.x, p.y - 26, '补给 · 宝石雨', PALETTE.xp, 18);
    } else {
      const id = growable[randInt(0, growable.length - 1)] ?? 'regen';
      p.upgradePassive(id);
      const def = PASSIVE_DEFS[id];
      world.texts.add(p.x, p.y - 26, `补给 · ${def.name} Lv ${p.passiveLevels[id]}`, def.color, 18);
    }
    world.audio.play('chest');
    world.camera.shake(0.2);
    world.particles.burst(c.x, c.y, PALETTE.gold, 36, 380, { life: 0.7, size: 2.5 });
    world.particles.ring(c.x, c.y, PALETTE.gold, 120, 0.5, 4);
  }
}
