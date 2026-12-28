/**
 * 我方可被攻击的召唤物（v1.6.4，子涵：炮台 / 宠物要能吸引仇恨、能被攻击、能被摧毁）。
 * 由武器（GenericWeapon 的随从 / 炮台）每帧登记到 world.allies；敌人索敌时在嘲讽半径内优先追它，
 * 贴身后把接触伤害打到它身上，而不是玩家。
 */
export interface Ally {
  /** turret = 固定炮台（一次性阵地，碎了要等冷却重架）；pet = 宠物（阵亡后冷却复活） */
  readonly kind: 'turret' | 'pet';
  x: number;
  y: number;
  /** 碰撞半径（敌人贴到 radius 之和以内开始打它） */
  radius: number;
  /** 嘲讽半径：普通敌人进入后改追它（Boss 不吃嘲讽） */
  readonly taunt: number;
  hp: number;
  maxHp: number;
  /** false = 已被摧毁 / 阵亡（由武器负责移除或复活） */
  alive: boolean;
  /** 受击间隔（与玩家无敌帧一致 0.6s） */
  hitCd: number;
  /** T4 双头插座：累计攻击次数，每第 4 次附带灼烧 */
  swings?: number;
}

/** 技能召唤物（哨戒炮、群狼、道具临时随从）共用的仇恨 / 生命字段：炮台嘲讽 240、宠物 150，受击间隔 0.6s */
export function allyBase(hp: number): Pick<Ally, 'radius' | 'taunt' | 'hp' | 'maxHp' | 'alive' | 'hitCd'> {
  return { radius: 12, taunt: 150, hp, maxHp: hp, alive: true, hitCd: 0 };
}
