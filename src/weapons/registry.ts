import { ARC_COLOR, ARC_LABELS, ARC_STATS, ChainArc } from './ChainArc';
import { FLAME_COLOR, FLAME_LABELS, FLAME_STATS, Flamethrower } from './Flamethrower';
import { Grenade, GRENADE_COLOR, GRENADE_LABELS, GRENADE_STATS } from './Grenade';
import { MagicMissile, MISSILE_COLOR, MISSILE_LABELS, MISSILE_STATS } from './MagicMissile';
import { Nova, NOVA_COLOR, NOVA_LABELS, NOVA_STATS } from './Nova';
import { ORBIT_COLOR, ORBIT_LABELS, ORBIT_STATS, OrbitBlades } from './OrbitBlades';
import { describeLevelUp, type Weapon, type WeaponId } from './Weapon';

/** 武器注册表：新增武器只需实现 Weapon 子类并在此登记 */
export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  readonly color: string;
  /** 获得新武器时展示的简介 */
  readonly summary: string;
  /** 升到 toLevel 时的描述 */
  describe(toLevel: number): string;
  create(): Weapon;
}

export const WEAPON_DEFS: Readonly<Record<WeaponId, WeaponDef>> = {
  missile: {
    id: 'missile',
    name: '余烬飞弹',
    color: MISSILE_COLOR,
    summary: '自动锁定最近的敌人，发射追踪飞弹',
    describe: (lv) => describeLevelUp(MISSILE_STATS, MISSILE_LABELS, lv),
    create: () => new MagicMissile(),
  },
  orbit: {
    id: 'orbit',
    name: '环绕刃',
    color: ORBIT_COLOR,
    summary: '光刃环绕自身旋转，切割靠近的敌人',
    describe: (lv) => describeLevelUp(ORBIT_STATS, ORBIT_LABELS, lv),
    create: () => new OrbitBlades(),
  },
  nova: {
    id: 'nova',
    name: '烬灭新星',
    color: NOVA_COLOR,
    summary: '周期性释放冲击波，伤害并击退周围敌人',
    describe: (lv) => describeLevelUp(NOVA_STATS, NOVA_LABELS, lv),
    create: () => new Nova(),
  },
  arc: {
    id: 'arc',
    name: '震荡电弧',
    color: ARC_COLOR,
    summary: '链式闪电命中最近的敌人，并在附近敌人间连续跳跃',
    describe: (lv) => describeLevelUp(ARC_STATS, ARC_LABELS, lv),
    create: () => new ChainArc(),
  },
  flamethrower: {
    id: 'flamethrower',
    name: '烬火喷射',
    color: FLAME_COLOR,
    summary: '朝移动方向持续锥形喷火，命中附加可叠加的灼烧',
    describe: (lv) => describeLevelUp(FLAME_STATS, FLAME_LABELS, lv),
    create: () => new Flamethrower(),
  },
  grenade: {
    id: 'grenade',
    name: '破片榴弹',
    color: GRENADE_COLOR,
    summary: '向附近的敌人抛出榴弹，落地爆炸并击退周围敌人',
    describe: (lv) => describeLevelUp(GRENADE_STATS, GRENADE_LABELS, lv),
    create: () => new Grenade(),
  },
};

export const WEAPON_IDS = Object.keys(WEAPON_DEFS) as WeaponId[];

/** 武器栏上限 */
export const MAX_WEAPON_SLOTS = 4;
