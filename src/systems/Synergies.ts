import { CATALOG_MAP, baseWeaponOf, weaponDefOf } from '../weapons/registry';
import type { WeaponId } from '../weapons/Weapon';

/**
 * 构筑协同（v0.7 + v1.9 原型谱系化）：同时持有两把指定谱系武器（手写或同原型/元素目录武器皆可）即激活套装效果，
 * 效果走玩家乘区（Passives.computeModifiers）。
 * 参考「土豆兄弟」的构筑思路——单件只是数值，组合才有流派；升级卡会提示"拿到这件可激活哪个协同"。
 */
export type SynergyId = 'blades' | 'elements' | 'blast' | 'domain' | 'barrage';

export interface SynergyDef {
  readonly id: SynergyId;
  readonly name: string;
  /** 同时持有这两把/两类谱系（进化形态按基础武器归属）即激活 */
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
    desc: '环绕系 + 回旋镖系：范围 +20%，冷却 -10%',
    color: '#8fd8ff',
    areaMul: 1.2,
    cooldownMul: 0.9,
  },
  {
    id: 'elements',
    name: '霜火',
    weapons: ['frost', 'flamethrower'],
    desc: '冰缓系 + 灼烧系：全武器伤害 +15%',
    color: '#ffb347',
    damageMul: 1.15,
  },
  {
    id: 'blast',
    name: '爆破',
    weapons: ['grenade', 'nova'],
    desc: '抛掷系 + 脉冲系：范围 +25%，冷却 -10%',
    color: '#ff7a3d',
    areaMul: 1.25,
    cooldownMul: 0.9,
  },
  {
    id: 'domain',
    name: '领地',
    weapons: ['thorns', 'wolf'],
    desc: '光环系 + 随从系：随从 +1，领域范围 +20%',
    color: '#ff5a20',
    extraWolves: 1,
    areaMul: 1.2,
  },
  {
    id: 'barrage',
    name: '弹幕',
    weapons: ['missile', 'arc'],
    desc: '飞弹系 + 链电系：冷却 -15%',
    color: '#ffe27a',
    cooldownMul: 0.85,
  },
];

type WeaponHolder = { readonly weapons: readonly { readonly id: WeaponId }[] };

const SYNERGY_ARCH: Readonly<Record<string, string>> = {
  orbit: 'orbit',
  boomerang: 'boomerang',
  grenade: 'lob',
  nova: 'nova',
  thorns: 'aura',
  wolf: 'summon',
  missile: 'missile',
  arc: 'chain',
};

function weaponMatchesSynergySlot(weaponId: WeaponId, slotId: WeaponId): boolean {
  const base = baseWeaponOf(weaponId);
  if (base === slotId) return true;
  const spec = CATALOG_MAP.get(base);
  if (!spec) return false;
  if (slotId === 'frost') return spec.modifiers.includes('chill') || spec.modifiers.includes('slowzone');
  if (slotId === 'flamethrower') return spec.modifiers.includes('burn');
  const wantArch = SYNERGY_ARCH[slotId];
  return !!wantArch && spec.archetype === wantArch;
}

function matchesPair(world: WeaponHolder, a: WeaponId, b: WeaponId): boolean {
  for (let i = 0; i < world.weapons.length; i++) {
    if (!weaponMatchesSynergySlot(world.weapons[i]!.id, a)) continue;
    for (let j = 0; j < world.weapons.length; j++) {
      if (i !== j && weaponMatchesSynergySlot(world.weapons[j]!.id, b)) return true;
    }
  }
  return false;
}

/** 当前已激活的协同（必须由两把不同武器共同触发，防止单把双元素武器自激活协同） */
export function activeSynergies(world: WeaponHolder): readonly SynergyDef[] {
  return SYNERGIES.filter((s) => matchesPair(world, s.weapons[0], s.weapons[1]));
}

/** 再获得 weapon 时会新激活的协同（用于升级卡提示）；已激活的不重复提示 */
export function synergiesUnlockedBy(world: WeaponHolder, weapon: WeaponId): readonly SynergyDef[] {
  return SYNERGIES.filter((s) => {
    const [a, b] = s.weapons;
    if (!weaponMatchesSynergySlot(weapon, a) && !weaponMatchesSynergySlot(weapon, b)) return false;
    if (matchesPair(world, a, b)) return false;
    const next = { weapons: [...world.weapons, { id: weapon }] };
    return matchesPair(next, a, b);
  });
}

/** 推荐能补齐某协同的目录/手写参考武器名（给结算页「配方」用） */
export function sampleSynergyPartner(ownedId: WeaponId, missingSlot: WeaponId, act: number): WeaponId {
  const target = CATALOG_MAP.get(ownedId);
  if (!target || missingSlot === 'frost' || missingSlot === 'flamethrower') return missingSlot;
  const wantedArch = missingSlot;
  const candidates = [...CATALOG_MAP.values()].filter((c) => c.archetype === wantedArch);
  const sameAct = candidates.filter((c) => c.origin?.act === act);
  const pool = sameAct.length ? sameAct : candidates;
  return pool[0]?.id ?? missingSlot;
}

void weaponDefOf;
