import { STAT_IDS, STAT_MAX_LEVEL, type StatId } from '../entities/Player';
import type { World } from '../game/World';
import { PALETTE } from '../render/color';
import { MAX_WEAPON_SLOTS, WEAPON_DEFS, WEAPON_IDS } from '../weapons/registry';
import type { WeaponId } from '../weapons/Weapon';

/** 升级卡图标类型（由 UI 根据它绘制几何图标） */
export type UpgradeIcon = WeaponId | StatId | 'heal';

export interface UpgradeOption {
  /** 唯一标识，用于抽卡去重 */
  readonly key: string;
  readonly title: string;
  /** 角标：新武器 / Lv 2 → 3 / 属性 */
  readonly tag: string;
  readonly description: string;
  readonly color: string;
  readonly icon: UpgradeIcon;
  apply(world: World): void;
}

interface StatDef {
  readonly name: string;
  readonly color: string;
  readonly description: string;
}

export const STAT_DEFS: Readonly<Record<StatId, StatDef>> = {
  vitality: { name: '熔心', color: '#ff5a40', description: '最大生命 +20，并立即回复 20' },
  swiftness: { name: '疾风', color: '#e8e4da', description: '移动速度 +8%' },
  magnet: { name: '引力', color: '#8d9aa3', description: '拾取范围 +35%' },
  might: { name: '烈焰', color: '#d2622a', description: '所有武器伤害 +12%' },
  haste: { name: '迅捷', color: '#ffb347', description: '所有武器冷却 -7%' },
  regen: { name: '再燃', color: '#b4cf9a', description: '每秒回复 0.5 生命' },
};

/** 抽卡权重：优先给已有武器升级，其次新武器，属性兜底 */
const WEIGHT_WEAPON_UPGRADE = 3;
const WEIGHT_WEAPON_NEW = 2.5;
const WEIGHT_STAT = 1.4;

const HEAL_RATIO = 0.4;

/** 构建当前可选的全部升级项（带权重） */
function buildPool(world: World): { value: UpgradeOption; weight: number }[] {
  const pool: { value: UpgradeOption; weight: number }[] = [];
  const player = world.player;

  for (const id of WEAPON_IDS) {
    const def = WEAPON_DEFS[id];
    const owned = world.getWeapon(id);
    if (owned) {
      if (owned.isMaxed) continue;
      const next = owned.level + 1;
      pool.push({
        weight: WEIGHT_WEAPON_UPGRADE,
        value: {
          key: `weapon:${id}`,
          title: def.name,
          tag: `Lv ${owned.level} → ${next}`,
          description: def.describe(next),
          color: def.color,
          icon: id,
          apply: (w) => w.getWeapon(id)?.levelUp(),
        },
      });
    } else if (world.weapons.length < MAX_WEAPON_SLOTS) {
      pool.push({
        weight: WEIGHT_WEAPON_NEW,
        value: {
          key: `weapon:${id}`,
          title: def.name,
          tag: '新武器',
          description: def.summary,
          color: def.color,
          icon: id,
          apply: (w) => w.addWeapon(id),
        },
      });
    }
  }

  for (const id of STAT_IDS) {
    const lv = player.statLevels[id];
    if (lv >= STAT_MAX_LEVEL) continue;
    const def = STAT_DEFS[id];
    pool.push({
      weight: WEIGHT_STAT,
      value: {
        key: `stat:${id}`,
        title: def.name,
        tag: lv === 0 ? '属性' : `Lv ${lv} → ${lv + 1}`,
        description: def.description,
        color: def.color,
        icon: id,
        apply: (w) => w.player.upgradeStat(id),
      },
    });
  }
  return pool;
}

/** 全部升满后的兜底选项 */
function healOption(): UpgradeOption {
  return {
    key: 'heal',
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

/** 抽取 count 张不重复的升级卡 */
export function rollUpgrades(world: World, count = 3): UpgradeOption[] {
  const pool = buildPool(world);
  const result: UpgradeOption[] = [];
  while (result.length < count && pool.length > 0) {
    let total = 0;
    for (const p of pool) total += p.weight;
    let roll = Math.random() * total;
    let index = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      roll -= (pool[i] as { weight: number }).weight;
      if (roll <= 0) {
        index = i;
        break;
      }
    }
    const [picked] = pool.splice(index, 1);
    if (picked) result.push(picked.value);
  }
  if (result.length < count) result.push(healOption());
  return result;
}
