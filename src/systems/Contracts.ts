import { CONFIG } from '../game/config';
import type { World } from '../game/World';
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
}

const C = CONFIG.contract;

/** 达到门槛等级的被动个数 */
function passivesAtLevel(world: World): number {
  let n = 0;
  for (const id of PASSIVE_IDS) if (world.player.passiveLevels[id] >= C.passiveLevel) n++;
  return n;
}

export const CONTRACT_DEFS: Readonly<Record<ContractId, ContractDef>> = {
  eliteHunter: {
    id: 'eliteHunter',
    name: '精英猎手',
    description: `本局击杀 ${C.eliteKills} 只精英（含词缀精英）`,
    done: (w) => w.eliteKills >= C.eliteKills,
    progress: (w) => `${Math.min(w.eliteKills, C.eliteKills)}/${C.eliteKills}`,
  },
  scavenger: {
    id: 'scavenger',
    name: '清道夫',
    description: `累计击杀 ${C.totalKills}`,
    done: (w) => w.kills >= C.totalKills,
    progress: (w) => `${Math.min(w.kills, C.totalKills)}/${C.totalKills}`,
  },
  ringKeeper: {
    id: 'ringKeeper',
    name: '守圈人',
    // 「全程」以烬环收缩完毕（Storm.nextShrinkIn 为 null 且不在过渡中）为终点：此前从未出圈即达成；出圈一次即失败
    description: '烬环收缩完毕前从未踏出烬环',
    done: (w) => w.storm.nextShrinkIn === null && !w.storm.shrinking,
    progress: () => '',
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
    // 采用放宽判定：4 个被动各达 3 级以上（金卡 +2 级一次跨级也自然计入），比「4 个满级」实现与体验都更简单
    description: `${C.passiveCount} 个被动各达 ${C.passiveLevel} 级以上`,
    done: (w) => passivesAtLevel(w) >= C.passiveCount,
    progress: (w) => `${Math.min(passivesAtLevel(w), C.passiveCount)}/${C.passiveCount}`,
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

  constructor(readonly id: ContractId) {}

  get def(): ContractDef {
    return CONTRACT_DEFS[this.id];
  }

  /** 本局合约奖励（未达成为 0） */
  get bonus(): number {
    return this.done ? C.bonus : 0;
  }

  /** 逐帧判定；达成瞬间飘字 + 音效 */
  update(world: World): void {
    if (this.done || this.failed) return;
    if (this.id === 'ringKeeper' && world.storm.playerOutside) {
      this.failed = true;
      world.texts.add(world.player.x, world.player.y - 44, `合约失败 · ${this.def.name}`, PALETTE.steel, 15);
      return;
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
