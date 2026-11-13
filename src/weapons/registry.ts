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
};

export const WEAPON_IDS = Object.keys(WEAPON_DEFS) as WeaponId[];

/** 武器栏上限 */
export const MAX_WEAPON_SLOTS = 4;
