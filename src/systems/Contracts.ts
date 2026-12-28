import { CONFIG } from '../game/config';
import type { World } from '../game/World';
import { stormGateSide, type StormGate } from './BossProps';
import { PALETTE } from '../render/color';
import { PASSIVE_IDS } from './Passives';

/**
 * 每局随机合约（v0.6）：开局从合约池抽 1 条，局内逐帧程序化判定，达成即锁定并在结算时加信用点。
 * 只影响本局，不写存档。
 */

export type ContractId = 'eliteHunter' | 'scavenger' | 'ringKeeper' | 'armsMaster' | 'fullKit';

export const CONTRACT_IDS: readonly ContractId[] = ['eliteHunter', 'scavenger', 'ringKeeper', 'armsMaster', 'fullKit'];

export interface ContractDef {
  readonly id: ContractId;
  readonly name: string;
  /** 目标说明（异变屏 / 暂停菜单展示） */
  readonly description: string;
  /** 是否已满足达成条件 */
  done(world: World): boolean;
  /** HUD 进度短字（如「2/3」）；无进度概念时返回空串 */
  progress(world: World): string;
  // v1.8.0：多种达成方式并列时，结算需要看到每一项，不能只看战斗中领先的一项。
  report?(world: World): string;
}

const C = CONFIG.contract;

/** 守圈人：关卡模式 2:00 前或通关前从未踏出烬环 */
const RING_KEEPER_SECONDS = 120;
/** 满编出发：持有道具件数门槛 / 内置被动总等级门槛（满足其一即可） */
const FULL_KIT_ITEMS = C.fullKitItems;
const FULL_KIT_PASSIVE_LEVELS = C.fullKitPassiveLevels;

/** 当前持有道具件数（等级 > 0，零数组分配） */
function ownedItemCount(world: World): number {
  let n = 0;
  const items = world.player.items;
  for (const k in items) if (Object.prototype.hasOwnProperty.call(items, k) && items[k]! > 0) n++;
  return n;
}

/** 当前内置被动总等级 */
function totalPassiveLevels(world: World): number {
  let n = 0;
  for (const id of PASSIVE_IDS) n += world.player.passiveLevels[id];
  return n;
}

// v1.8.0：首幕混算道具、内置被动和常驻奖励被动。补给与挑战不在持有集合中
function firstKitCount(world: World): number {
  let count = ownedItemCount(world) + world.rewards.owned.size;
  for (const id of PASSIVE_IDS) if (world.player.passiveLevels[id] > 0) count++;
  return Math.min(count, C.passiveCount);
}

// v1.8.0：合约只看本局，异变页和暂停页直接读取同一份目标。
export const CONTRACT_DEFS: Readonly<Record<ContractId, ContractDef>> = {
  eliteHunter: {
    id: 'eliteHunter',
    name: '精英猎手',
    description: `本局打倒 ${C.eliteKills} 只精英，带特殊能力的也算`,
    done: (w) => w.eliteKills >= C.eliteKills,
    progress: (w) => `${Math.min(w.eliteKills, C.eliteKills)}/${C.eliteKills}`,
  },
  scavenger: {
    id: 'scavenger',
    name: '清道夫',
    description: `本局击杀 ${C.totalKills} 只`,
    done: (w) => w.kills >= C.totalKills,
    progress: (w) => `${Math.min(w.kills, C.totalKills)}/${C.totalKills}`,
  },
  ringKeeper: {
    id: 'ringKeeper',
    name: '守圈人',
    // 适配 3 分钟关卡：2:00 前（或通关前 / 烬环收缩完毕前）从未踏出烬环即达成；出圈一次即失败
    description: '2:00 前或通关前从未踏出烬环',
    done: (w) => w.time >= RING_KEEPER_SECONDS || w.evacuated || w.bossesKilled >= w.level.bosses.length || (w.storm.nextShrinkIn === null && !w.storm.shrinking),
    progress: (w) => `${Math.min(RING_KEEPER_SECONDS, Math.floor(w.time))}s/${RING_KEEPER_SECONDS}s`,
  },
  armsMaster: {
    id: 'armsMaster',
    name: '军械大师',
    description: '任意武器升至满级（进化也算）',
    done: (w) => w.weapons.some((wpn) => wpn.isMaxed || wpn.evolved),
    progress: () => '',
  },
  fullKit: {
    id: 'fullKit',
    name: '满编出发',
    // v1.8.0：首幕按件数，后四幕保留原来的两条达成途径
    description: `首幕凑齐 ${C.passiveCount} 件被动或道具，之后要 ${FULL_KIT_ITEMS} 件道具或被动共 ${FULL_KIT_PASSIVE_LEVELS} 级`,
    done: w => w.level.act === 0 ? firstKitCount(w) >= C.passiveCount
      : ownedItemCount(w) >= FULL_KIT_ITEMS || totalPassiveLevels(w) >= FULL_KIT_PASSIVE_LEVELS,
    report: w => w.level.act === 0 ? `被动和道具 ${firstKitCount(w)}/${C.passiveCount} 件`
      : `道具 ${ownedItemCount(w)}/${FULL_KIT_ITEMS} 件或被动 ${totalPassiveLevels(w)}/${FULL_KIT_PASSIVE_LEVELS} 级`,
    progress: (w) => {
      if (w.level.act === 0) return `${firstKitCount(w)}/${C.passiveCount} 件`;
      const ic = ownedItemCount(w);
      const pl = totalPassiveLevels(w);
      return ic / FULL_KIT_ITEMS >= pl / FULL_KIT_PASSIVE_LEVELS
        ? `${Math.min(ic, FULL_KIT_ITEMS)}/${FULL_KIT_ITEMS} 道具`
        : `${Math.min(pl, FULL_KIT_PASSIVE_LEVELS)}/${FULL_KIT_PASSIVE_LEVELS} 被动`;
    },
  },
};

/** 从合约池等概率抽 1 条 */
export function rollContract(): ContractId {
  return CONTRACT_IDS[Math.floor(Math.random() * CONTRACT_IDS.length)] ?? 'scavenger';
}

/** 本局合约的运行时状态（挂在 World 上） */
export class ContractTracker {
  /** 已达成（锁定，之后不会再失败） */
  done = false;
  /** 已失败（仅守圈人会失败） */
  failed = false;

  // v1.8.0：跨圈途中先挂起合约，关门或击破女爵时按最后一次落点确认
  private pendingExit: StormGate | null = null;
  private correctSide = false;
  private returning: StormGate | null = null;

  constructor(readonly id: ContractId) {}

  get def(): ContractDef {
    return CONTRACT_DEFS[this.id];
  }

  /** 本局合约奖励（未达成为 0） */
  get bonus(): number {
    return this.done ? C.bonus : 0;
  }

  // v1.8.0：烬环伤害在移动前结算，合约按移动后的位置同时检查烬环与女爵的圈
  trackRing(world: World, gate: StormGate | null): void {
    if (this.id !== 'ringKeeper' || this.done || this.failed) return;
    const p = world.player;
    const outside = p.x * p.x + p.y * p.y > world.storm.radius ** 2;
    if (!outside || gate?.side === 0) this.returning = null;
    if (gate?.side === 1 && (outside || gate === this.pendingExit)) {
      const side = stormGateSide(gate, p);
      this.pendingExit = gate;
      this.correctSide = side === 1;
      this.returning = outside && this.correctSide ? gate : null;
      if (side !== null) return;
    }
    // 正确落脚后可以穿过内圈返回，离开女爵的场地或回到烬环即结束这次豁免
    if (outside && (!this.returning || stormGateSide(this.returning, p) === null)) this.failRing(world);
  }

  private failRing(world: World): void {
    this.failed = true;
    world.texts.add(world.player.x, world.player.y - 44, `合约失败 · ${this.def.name}`, PALETTE.steel, 15);
  }

  /** 逐帧判定；达成瞬间飘字 + 音效 */
  update(world: World): void {
    if (this.done || this.failed) return;
    if (this.pendingExit) {
      if (world.stormGate === this.pendingExit) return;
      this.pendingExit = null;
      if (!this.correctSide) return this.failRing(world);
    }
    if (!this.def.done(world)) return;
    this.done = true;
    const p = world.player;
    // E6 合约公章：达成合约追加信用点（不吃倍率）
    if (world.base('E6') > 0) world.baseBonus += 10 * world.base('E6');
    world.texts.add(p.x, p.y - 44, `合约达成 · 信用点 +${C.bonus}`, PALETTE.gold, 20);
    world.particles.ring(p.x, p.y, PALETTE.gold, 160, 0.6, 4);
    world.audio.play('chest');
  }
}
