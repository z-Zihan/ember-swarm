import type { World } from '../game/World';
import { baseWeaponOf } from '../weapons/registry';
import type { WeaponId } from '../weapons/Weapon';

/**
 * 构筑协同（v0.7）：同时持有两把指定武器即激活套装效果，效果走玩家乘区（Passives.computeModifiers）。
 * 参考「土豆兄弟」的构筑思路——单件只是数值，组合才有流派；升级卡会提示"拿到这件可激活哪个协同"。
 */
export type SynergyId = 'blades' | 'elements' | 'blast' | 'domain' | 'barrage';

export interface SynergyDef {
  readonly id: SynergyId;
  readonly name: string;
  /** 同时持有这两把（进化形态按基础武器归属）即激活 */
  readonly weapons: readonly [WeaponId, WeaponId];
  readonly desc: string;
  readonly color: string;
  /** 以下为乘区，缺省为 1 / 0 */
  readonly damageMul?: number;
  readonly cooldownMul?: number;
  readonly areaMul?: number;
  readonly extraWolves?: number;
}

export const SYNERGIES: readonly SynergyDef[] = [
  {
    id: 'blades',
    name: '刃舞',
    weapons: ['orbit', 'boomerang'],
    desc: '环绕刃 + 回旋镖：范围 +20%，冷却 -10%',
    color: '#8fd8ff',
    areaMul: 1.2,
    cooldownMul: 0.9,
  },
  {
    id: 'elements',
    name: '霜火',
    weapons: ['frost', 'flamethrower'],
    desc: '霜牙 + 烬火喷射：全武器伤害 +15%',
    color: '#ffb347',
    damageMul: 1.15,
  },
  {
    id: 'blast',
    name: '爆破',
    weapons: ['grenade', 'nova'],
    desc: '破片榴弹 + 烬灭新星：范围 +25%，冷却 -10%',
    color: '#ff7a3d',
    areaMul: 1.25,
    cooldownMul: 0.9,
  },
  {
    id: 'domain',
    name: '领地',
    weapons: ['thorns', 'wolf'],
    desc: '荆棘领域 + 烬狼：幽狼 +1，领域范围 +20%',
    color: '#ff5a20',
    extraWolves: 1,
    areaMul: 1.2,
  },
  {
    id: 'barrage',
    name: '弹幕',
    weapons: ['missile', 'arc'],
    desc: '余烬飞弹 + 震荡电弧：冷却 -15%',
    color: '#ffe27a',
    cooldownMul: 0.85,
  },
];

type WeaponHolder = Pick<World, 'weapons'>;

function owns(world: WeaponHolder, id: WeaponId): boolean {
  return world.weapons.some((w) => baseWeaponOf(w.id) === id);
}

/** 当前已激活的协同 */
export function activeSynergies(world: WeaponHolder): readonly SynergyDef[] {
  return SYNERGIES.filter((s) => s.weapons.every((id) => owns(world, id)));
}

/** 再获得 weapon 时会新激活的协同（用于升级卡提示）；已激活的不重复提示 */
export function synergiesUnlockedBy(world: WeaponHolder, weapon: WeaponId): readonly SynergyDef[] {
  return SYNERGIES.filter((s) => {
    if (!s.weapons.includes(weapon)) return false;
    if (s.weapons.every((id) => owns(world, id))) return false;
    return s.weapons.every((id) => id === weapon || owns(world, id));
  });
}
