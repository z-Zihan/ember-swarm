import type { World } from '../game/World';

import { PALETTE } from '../render/color';
import { ALL_WEAPON_IDS, EVOLUTIONS, MAX_WEAPON_SLOTS, RARITY_WEIGHT, weaponDefOf, weaponRarity, type EvolutionDef } from '../weapons/registry';
import { MAX_WEAPON_LEVEL, type WeaponId } from '../weapons/Weapon';
import { FEATURED_NEW_MUL, FEATURED_PASSIVE_MUL, FEATURED_UPGRADE_MUL, isFeaturedWeapon } from './Chapters';
import { PASSIVE_DEFS, PASSIVE_IDS, PASSIVE_MAX_LEVEL, type PassiveId } from './Passives';
import { synergiesUnlockedBy } from './Synergies';

/** 升级卡图标类型（由 UI 根据它绘制几何图标） */
export type UpgradeIcon = WeaponId | PassiveId | 'heal' | 'supply';

/** 升级卡种类：决定品质角标与描边（boost = 军械挑战奖励的强化金卡） */
export type UpgradeKind = 'weapon' | 'passive' | 'evolve' | 'boost' | 'heal';

export interface UpgradeOption {
  /** 唯一标识，用于抽卡去重 */
  readonly key: string;
  readonly kind: UpgradeKind;
  readonly title: string;
  /** 角标：新武器 / Lv 2 → 3 / 被动 / 进化（强化金卡为 Lv 2 → 4） */
  readonly tag: string;
  readonly description: string;
  readonly color: string;
  readonly icon: UpgradeIcon;
  apply(world: World): void;
}

/** 抽卡权重：优先给已有武器升级，其次新武器，被动兜底 */
const WEIGHT_WEAPON_UPGRADE = 3;
const WEIGHT_WEAPON_NEW = 2.5;
const WEIGHT_PASSIVE_UPGRADE = 1.6;

/** 新武器卡：若拿到它能激活协同，在简介末尾追加提示（土豆兄弟式的"组合才有流派"） */
function withSynergyHint(world: World, id: WeaponId, summary: string): string {
  const unlocks = synergiesUnlockedBy(world, id);
  return unlocks.length > 0 ? `${summary}　⚡ 协同 → ${unlocks.map((s) => s.name).join(' / ')}` : summary;
}
const WEIGHT_PASSIVE_NEW = 1.4;
/** 满足进化条件时，每次升级出现进化卡的概率 */
const EVOLVE_CHANCE = 0.1;

const HEAL_RATIO = 0.4;

/** 强化金卡：一次提升的等级数（普通卡的 2 倍效果） */
const BOOST_LEVELS = 2;

interface PoolEntry {
  value: UpgradeOption;
  weight: number;
  /** 该项可升格为强化金卡时的生成函数（剩余等级不足 BOOST_LEVELS 时为空） */
  boost?: () => UpgradeOption;
}

/**
 * 构建当前可选的全部升级项（带权重）：未满级武器 + 未满级被动。
 * 章节主推只乘在权重上（升级 ×3 / 新武器 ×2 / 被动 ×1.5），不增删任何选项。
 */
function buildPool(world: World): PoolEntry[] {
  const pool: PoolEntry[] = [];
  const player = world.player;
  const chapter = world.chapters.current;

  for (const id of ALL_WEAPON_IDS) {
    const def = weaponDefOf(id);
    const owned = world.getWeapon(id);
    // 目录武器按稀有度加权：越稀有越少出
    const rarityW = RARITY_WEIGHT[weaponRarity(id)] / RARITY_WEIGHT.common;
    if (owned) {
      if (owned.isMaxed) continue;
      const lv = owned.level;
      const next = lv + 1;
      pool.push({
        weight: WEIGHT_WEAPON_UPGRADE * (isFeaturedWeapon(chapter, id) ? FEATURED_UPGRADE_MUL : 1),
        boost: lv + BOOST_LEVELS <= MAX_WEAPON_LEVEL ? () => boostWeaponOption(id, lv) : undefined,
        value: {
          key: `weapon:${id}`,
          kind: 'weapon',
          title: def.name,
          tag: `Lv ${owned.level} → ${next}`,
          description: def.describe(next),
          color: def.color,
          icon: id,
          apply: (w) => w.getWeapon(id)?.levelUp(),
        },
      });
    } else if (!world.ownsWeaponLine(id) && world.weapons.length < MAX_WEAPON_SLOTS) {
      pool.push({
        weight: WEIGHT_WEAPON_NEW * rarityW * (isFeaturedWeapon(chapter, id) ? FEATURED_NEW_MUL : 1),
        value: {
          key: `weapon:${id}`,
          kind: 'weapon',
          title: def.name,
          tag: '新武器',
          description: withSynergyHint(world, id, def.summary),
          color: def.color,
          icon: id,
          apply: (w) => w.addWeapon(id),
        },
      });
    }
  }

  // 被动栏位已满时只能升级已有被动（栏位上限受基地「扩容背包」影响）
  const slotsFull = player.passiveCount >= player.mods.passiveSlots;
  for (const id of PASSIVE_IDS) {
    const lv = player.passiveLevels[id];
    if (lv >= PASSIVE_MAX_LEVEL || (lv === 0 && slotsFull)) continue;
    pool.push({
      weight:
        (lv === 0 ? WEIGHT_PASSIVE_NEW : WEIGHT_PASSIVE_UPGRADE) * (chapter.passives.includes(id) ? FEATURED_PASSIVE_MUL : 1),
      value: passiveOption(id, lv),
      boost: lv + BOOST_LEVELS <= PASSIVE_MAX_LEVEL ? () => boostPassiveOption(id, lv) : undefined,
    });
  }
  return pool;
}

/** 被动升级卡 */
export function passiveOption(id: PassiveId, lv: number): UpgradeOption {
  const def = PASSIVE_DEFS[id];
  return {
    key: `passive:${id}`,
    kind: 'passive',
    title: def.name,
    tag: lv === 0 ? '被动' : `Lv ${lv} → ${lv + 1}`,
    description: def.describe(lv + 1),
    color: def.color,
    icon: id,
    apply: (w) => w.player.upgradePassive(id),
  };
}

/** 强化金卡 · 武器：同一武器一次 +BOOST_LEVELS 级 */
function boostWeaponOption(id: WeaponId, lv: number): UpgradeOption {
  const def = weaponDefOf(id);
  const to = lv + BOOST_LEVELS;
  return {
    key: `weapon:${id}`,
    kind: 'boost',
    title: def.name,
    tag: `Lv ${lv} → ${to}`,
    description: def.describe(to, lv),
    color: def.color,
    icon: id,
    apply: (w) => {
      const wpn = w.getWeapon(id);
      for (let i = 0; i < BOOST_LEVELS; i++) wpn?.levelUp();
    },
  };
}

/** 强化金卡 · 被动：被动一次 +BOOST_LEVELS 级（未获得的被动直接到 Lv BOOST_LEVELS） */
function boostPassiveOption(id: PassiveId, lv: number): UpgradeOption {
  const def = PASSIVE_DEFS[id];
  const to = lv + BOOST_LEVELS;
  return {
    key: `passive:${id}`,
    kind: 'boost',
    title: def.name,
    tag: `Lv ${lv} → ${to}`,
    description: def.describe(to),
    color: def.color,
    icon: id,
    apply: (w) => {
      for (let i = 0; i < BOOST_LEVELS; i++) w.player.upgradePassive(id);
    },
  };
}

/** 当前满足条件的进化线（基础武器满级 + 被动达标） */
export function availableEvolutions(world: World): EvolutionDef[] {
  return EVOLUTIONS.filter((evo) => {
    const wpn = world.getWeapon(evo.from);
    return !!wpn && wpn.isMaxed && world.player.passiveLevels[evo.passive] >= evo.passiveLevel;
  });
}

function evolveOption(evo: EvolutionDef): UpgradeOption {
  const from = weaponDefOf(evo.from);
  const to = weaponDefOf(evo.to);
  return {
    key: `evolve:${evo.to}`,
    kind: 'evolve',
    title: to.name,
    tag: '进化',
    description: `${from.name}觉醒为超形态：${to.summary}`,
    color: to.color,
    icon: evo.to,
    apply: (w) => w.evolveWeapon(evo),
  };
}

/** 全部升满后的兜底选项 */
function healOption(): UpgradeOption {
  return {
    key: 'heal',
    kind: 'heal',
    title: '余烬甘露',
    tag: '恢复',
    description: `回复 ${HEAL_RATIO * 100}% 最大生命`,
    color: PALETTE.heal,
    icon: 'heal',
    apply: (w) => {
      const healed = w.player.heal(w.player.maxHp * HEAL_RATIO);
      w.texts.add(w.player.x, w.player.y - 24, `+${Math.round(healed)}`, PALETTE.heal, 16);
    },
  };
}

/** 按权重不放回抽一项 */
function drawOne(pool: PoolEntry[]): PoolEntry | undefined {
  let total = 0;
  for (const p of pool) total += p.weight;
  let roll = Math.random() * total;
  let index = pool.length - 1;
  for (let i = 0; i < pool.length; i++) {
    roll -= (pool[i] as PoolEntry).weight;
    if (roll <= 0) {
      index = i;
      break;
    }
  }
  return pool.splice(index, 1)[0];
}

/**
 * 稀有度加权注入点：军械挑战奖励期间（world.challengeBoostRemaining > 0）
 * 保证本次选项恰含 1 张强化金卡，并消耗 1 次计数。
 * picks 与 result 一一对应（进化卡 / 恢复卡为 null），rest 为未抽中的池。
 * 1. 优先把已抽中的可强化项随机升格为金卡；
 * 2. 已抽中的都不可强化时，从未抽中的可强化项里按权重补一张，替换末位非进化卡；
 * 3. 整池都无可强化项时退化为普通选项，计数不消耗（顺延到下一次升级）。
 */
function injectRarityBoost(world: World, result: UpgradeOption[], picks: (PoolEntry | null)[], rest: PoolEntry[]): void {
  if (world.challengeBoostRemaining <= 0) return;
  const drawn: number[] = [];
  picks.forEach((p, i) => {
    if (p?.boost) drawn.push(i);
  });
  let slot = -1;
  let boost: (() => UpgradeOption) | undefined;
  if (drawn.length > 0) {
    slot = drawn[Math.floor(Math.random() * drawn.length)] ?? 0;
    boost = picks[slot]?.boost;
  } else {
    boost = drawOne(rest.filter((p) => p.boost))?.boost;
    for (let i = result.length - 1; i >= 0; i--) {
      if (result[i]?.kind !== 'evolve') {
        slot = i;
        break;
      }
    }
  }
  if (!boost || slot < 0) return;
  result[slot] = boost();
  world.challengeBoostRemaining--;
}

/**
 * 抽取 count 张不重复的升级卡：未满级武器与未满级被动混在一个池里按权重抽，
 * 满足进化条件时以 EVOLVE_CHANCE 概率把第一张替换为金色进化卡，
 * 最后经稀有度注入点（军械挑战奖励）决定是否升格一张强化金卡。
 */
export function rollUpgrades(world: World, count = 3): UpgradeOption[] {
  const pool = buildPool(world);
  const result: UpgradeOption[] = [];
  const picks: (PoolEntry | null)[] = [];
  while (result.length < count) {
    const picked = drawOne(pool);
    if (!picked) break;
    result.push(picked.value);
    picks.push(picked);
  }
  if (result.length < count) {
    result.push(healOption());
    picks.push(null);
  }

  const evolutions = availableEvolutions(world);
  if (evolutions.length > 0 && Math.random() < EVOLVE_CHANCE) {
    const evo = evolutions[Math.floor(Math.random() * evolutions.length)] as EvolutionDef;
    result[0] = evolveOption(evo);
    picks[0] = null;
  }
  injectRarityBoost(world, result, picks, pool);
  return result;
}
