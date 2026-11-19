import { Boomerang, BOOMERANG_COLOR, BOOMERANG_LABELS, BOOMERANG_STATS } from './Boomerang';
import { ARC_COLOR, ARC_LABELS, ARC_STATS, ChainArc } from './ChainArc';
import { Frost, FROST_COLOR, FROST_LABELS, FROST_STATS } from './Frost';
import { FLAME_COLOR, FLAME_LABELS, FLAME_STATS, Flamethrower } from './Flamethrower';
import { Grenade, GRENADE_COLOR, GRENADE_LABELS, GRENADE_STATS } from './Grenade';
import { MagicMissile, MISSILE_COLOR, MISSILE_LABELS, MISSILE_STATS } from './MagicMissile';
import { Nova, NOVA_COLOR, NOVA_LABELS, NOVA_STATS } from './Nova';
import { ORBIT_COLOR, ORBIT_LABELS, ORBIT_STATS, OrbitBlades } from './OrbitBlades';
import { SpiritWolf, WOLF_COLOR, WOLF_LABELS, WOLF_STATS } from './SpiritWolf';
import { Thorns, THORNS_COLOR, THORNS_LABELS, THORNS_STATS } from './Thorns';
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
  boomerang: {
    id: 'boomerang',
    name: '烬木回旋镖',
    color: BOOMERANG_COLOR,
    summary: '掷出回旋镖，飞出固定距离后折返，去程回程都穿透伤害',
    describe: (lv) => describeLevelUp(BOOMERANG_STATS, BOOMERANG_LABELS, lv),
    create: () => new Boomerang(),
  },
  frost: {
    id: 'frost',
    name: '霜牙',
    color: FROST_COLOR,
    summary: '朝最近的敌人发射穿透冰锥，命中使敌人大幅减速',
    describe: (lv) => describeLevelUp(FROST_STATS, FROST_LABELS, lv),
    create: () => new Frost(),
  },
  wolf: {
    id: 'wolf',
    name: '烬狼',
    color: WOLF_COLOR,
    summary: '召唤幽狼随行，自动扑咬附近的敌人；倒下后会重生',
    describe: (lv) => describeLevelUp(WOLF_STATS, WOLF_LABELS, lv),
    create: () => new SpiritWolf(),
  },
  thorns: {
    id: 'thorns',
    name: '荆棘领域',
    color: THORNS_COLOR,
    summary: '身周展开尖刺领域，区内敌人持续受伤并减速',
    describe: (lv) => describeLevelUp(THORNS_STATS, THORNS_LABELS, lv),
    create: () => new Thorns(),
  },
};

export const WEAPON_IDS = Object.keys(WEAPON_DEFS) as WeaponId[];

/** 武器栏上限 */
export const MAX_WEAPON_SLOTS = 4;
