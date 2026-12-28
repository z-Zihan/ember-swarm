/**
 * 关卡与难度（v1.1.0，子涵：「不同的关卡有不同的敌人和 Boss，每一关都有难度系统」）。
 *
 * 结构：
 *  - 25 关 = 5 幕 × 5 关，每关 3 分钟：关主 Boss 在 bossTimes 到场（普通关 1:45；幕终关 1:00 副将 + 2:00 关主），
 *    v1.8.0：击败全部关主即通关并解锁下一关，守信标累计 10 秒另得撤离加成；
 *  - 每关固定地图、规则修正（mods：冲锋加速 / 远程混编 / 厚甲 / 精英频发 / 刷怪加速 …）、敌人池（含登场秒数）、
 *    Boss、主推流派（只影响升级池主推，不限制选择）；关卡序号自带成长（杂兵血量每关 +3.5%、伤害与关主血量各 +2.5%）；
 *  - 每关 3 档难度（普通 / 困难 / 噩梦）：数值走 MutationModifiers（和异变协议叠加），
 *    行为差异用 flags（困难/噩梦：血量/伤害/词缀提升，噩梦附加精英预警冲锋）；
 *  - 存档 levelProgress[levelId] = 已通关的最高难度档（0 未通 / 1 普通 / 2 困难 / 3 噩梦）；
 *    通关 N 档解锁 N+1 档，通关普通解锁下一关。
 */

import { ENEMY_DEFS, type EnemyKind } from '../entities/Enemy';
import type { WeaponId } from '../weapons/Weapon';
import type { PassiveId } from './Passives';
import type { BuildPref } from './BuildPrefs';

import { distSq } from '../game/math';

/** 裂角坡上，卵壳被持灯人踩到或被流弹打中就会碎。 */
export function hitsSlopeEgg(level: LevelDef, body: { x: number; y: number; radius: number; dead: boolean }, egg: { x: number; y: number }): boolean {
  return level.id === 'l03' && !body.dead && distSq(body.x, body.y, egg.x, egg.y) <= (body.radius + 8) ** 2;
}

export type DifficultyTier = 0 | 1 | 2;
export type LevelId = string;

export interface LevelEnemyEntry {
  readonly kind: EnemyKind;
  /** 从第几秒开始出现（关卡 3 分钟） */
  readonly from: number;
  /** 池内相对权重 */
  readonly weight: number;
}

export interface LevelDef {
  readonly id: LevelId;
  readonly name: string;
  readonly sub: string;
  /** 所属幕（0~4，每幕 5 关） */
  readonly act: number;
  /** 背景贴图序号（public/biomes/b<N>.webp） */
  readonly biome: number;
  /** 本关敌人池（swarmer 永远在） */
  readonly enemies: readonly LevelEnemyEntry[];
  /** v1.7.8：开局教学小虫的出场秒数与每批只数；未配置时只走常规刷怪 */
  readonly openingScouts?: { readonly times: readonly number[]; readonly size: number };
  /** 本关 Boss（对应 BOSSES 下标），最后一个倒地即通关 */
  readonly bosses: readonly number[];
  /** 与 bosses 一一对应的到场秒数 */
  readonly bossTimes: readonly number[];
  /** 关卡规则一句话（关卡屏展示） */
  readonly rule: string;
  /** 开局避难所呼叫里的一句针对本关机制的建议（空 = 用通用句） */
  readonly tip: string;
  /**
   * 这一关的三句话（v1.3，世界圣经见 plan-final 第 0 节；每句 ≤18 字）：
   * brief = 这条街坏在哪；bossLine = 关主是谁、为什么在这；clearLine = 通了什么。
   */
  readonly story: LevelStory;
  /** 关卡规则修正（并入 MutationModifiers，与难度档、异变叠加） */
  readonly mods: Readonly<Record<string, number>>;
  /** 远程混编加成（难度档之外） */
  readonly rangedMixAdd: number;
  /** 主推武器 / 被动（章节主推权重，不限制选择） */
  readonly weapons: readonly WeaponId[];
  readonly passives: readonly PassiveId[];
  /** 推荐流派（只做展示） */
  readonly pref: BuildPref;
  readonly color: string;
}

export interface DifficultyDef {
  readonly tier: DifficultyTier;
  readonly name: string;
  readonly color: string;
  /** 并入 MutationModifiers 的倍率（与玩家选的异变叠加） */
  readonly mods: Readonly<Record<string, number>>;
  /** 行为开关 */
  readonly rangedMixAdd: number;
  /** 噩梦：精英突袭带预警冲锋 */
  readonly eliteCharge: boolean;
  /** 信用点倍率 */
  readonly creditMul: number;
}

export const DIFFICULTIES: readonly DifficultyDef[] = [
  { tier: 0, name: '普通', color: '#9aa0a8', mods: {}, rangedMixAdd: 0, eliteCharge: false, creditMul: 1 },
  { tier: 1, name: '困难', color: '#ffb454', mods: { enemyHpMul: 1.25, enemyDamageMul: 1.2, bossHpMul: 1.2 }, rangedMixAdd: 0.25, eliteCharge: false, creditMul: 1.5 },
  { tier: 2, name: '噩梦', color: '#ff5f7a', mods: { enemyHpMul: 1.6, enemyDamageMul: 1.45, enemySpawnMul: 1.2, bossHpMul: 1.5, eliteChanceMul: 1.6 }, rangedMixAdd: 0.35, eliteCharge: true, creditMul: 2.2 },
];

/** 幕名（每幕 5 关） */
export const ACT_NAMES = ['烬土', '盐与铁', '霜与瓷', '炉火', '环城'] as const;

/** 一幕是什么、谁统治、为什么打它（世界圣经，v1.3；选关页与升级卡出处共用） */
export interface ActInfo {
  readonly name: string;
  /** 这条线是什么样的地方 */
  readonly what: string;
  /** 谁统治这一段 */
  readonly who: string;
  /** 为什么打它 */
  readonly why: string;
  /** 幕色 */
  readonly color: string;
}

export const ACT_INFO: readonly ActInfo[] = [
  { name: '烬土', what: '城边旧哨站，地还烫', who: '烬王占巢，雷冠看门', why: '换班哨哑了，接班的人听不见', color: '#ffb454' },
  { name: '盐与铁', what: '盐田、车场、隘口', who: '骸甲堵路，百叶圣甲守车场', why: '车过不来，避难所没盐没铁', color: '#d8c8a0' },
  { name: '霜与瓷', what: '水渠和瓷宫', who: '封瓷祭主封渠，环钥女爵握闸', why: '渠水进不来，水线一天比一天低', color: '#a8d8e8' },
  { name: '炉火', what: '泵站和管道', who: '秤腹仲裁者按脚步收税', why: '泵站不回，灯油送不到外面四段', color: '#ff8a3c' },
  { name: '环城', what: '税关、吊桥、内廷', who: '铰冠帝蠊坐在总闸上', why: '合上总闸，整条环线一起亮', color: '#e05a8a' },
];

/** 一关的三句话 */
export interface LevelStory {
  readonly brief: string;
  readonly bossLine: string;
  readonly clearLine: string;
}

/**
 * 每关三句话：按关卡 id 写在表里（与关卡顺序无关）。
 * 写 bossLine 前对照 bosses 下标：幕终关两位关主都要点到（BOSSES 顺序见 Bosses.ts）。
 */
const STORY: Readonly<Record<string, LevelStory>> = {
  // ── 一 烬土：烬王占巢，雷冠看门；换班哨哑了 ──
  l01: { brief: '换班哨哑了，哨外全是虫窝。', bossLine: '焰蛹把哨站当巢，在这里下卵。', clearLine: '哨站回讯了，接班的人听见了。' },
  l02: { brief: '小径上的信标灭了，焰魄成群。', bossLine: '雷冠带电守门，替烬王看着巢。', clearLine: '小径的信标重新亮了。' },
  l03: { brief: '裂角兽在坡上冲人，路断了。', bossLine: '冲锋是掩护！烬之母在下卵，先打卵！', clearLine: '坡道通了，下一班能走这条线。' },
  l04: { brief: '谷里全是自爆蛹，落脚就炸。', bossLine: '骸甲从盐场挪窝，堵在谷口收路。', clearLine: '谷里的虫窝拔了，路又通了。' },
  l05: { brief: '巢口的中继灯灭了，把它撑到回讯。', bossLine: '雷冠先到，烬王在巢里等着。', clearLine: '烬王倒了，烬环第一段亮了。' },
  // ── 二 盐与铁：骸甲堵路，百叶圣甲守车场；车过不来 ──
  l06: { brief: '盐路的哨站被远程虫压着，车不敢过。', bossLine: '冰骸从水渠爬来，冻住了盐路。', clearLine: '前哨的炮哑了，盐车可以走了。' },
  l07: { brief: '盐田里全是网，走一步慢一步。', bossLine: '折脊兽把盐田折起来，给骸甲占着。', clearLine: '盐田的网清了，这一段能晒盐。' },
  l08: { brief: '隘口被盾兵堵死，后头还有虫回血。', bossLine: '血侯守隘口收血，车一辆没过。', clearLine: '隘口的墙倒了，铁料车过得去了。' },
  l09: { brief: '车场的轨道歪了，虫从缺口往里冲。', bossLine: '拾迹螟跟着你的脚印摸进车场。', clearLine: '轨道拨正了，车场重新发车。' },
  l10: { brief: '车场灯全灭，装甲虫把车围在里头。', bossLine: '骸甲先堵门，百叶圣甲守着灯。', clearLine: '车场的灯亮了，盐和铁上车了。' },
  // ── 三 霜与瓷：封瓷祭主封渠，环钥女爵握闸；水线一天比一天低 ──
  l11: { brief: '瓷渠没水了，渠底全是冻住的虫。', bossLine: '环钥女爵握着闸，不放水进渠。', clearLine: '渠里来水了，这一段水线回来了。' },
  // v1.8.0：再生蛹停伤后回血，倒下不会复活。
  l12: { brief: '温室里一松手，虫身上的伤就合了。', bossLine: '经纬寡妇在温室牵线，替祭主看渠。', clearLine: '温室的线断了，虫群散了。' },
  l13: { brief: '回廊的冰化不了，幻影贴墙穿行。', bossLine: '封瓷祭主把回廊封了，一滴水不放。', clearLine: '回廊的印解了，冰开始化了。' },
  l14: { brief: '温室的虫多得踩不完，脚都被粘住。', bossLine: '冰骸没死在盐路，退到温室再堵。', clearLine: '温室的虫清空了，渠边能走人。' },
  l15: { brief: '瓷宫的水闸关着，宫里干得发白。', bossLine: '封瓷祭主封宫，烬神趴在水线上。', clearLine: '瓷宫的闸开了，水重新流进渠。' },
  // ── 四 炉火：秤腹仲裁者按脚步收税；泵站不回，灯油送不到外面四段 ──
  l16: { brief: '泵站不回话，灯油压不到外线。', bossLine: '仲裁者守着泵，走一步都要收税。', clearLine: '泵重新转了，灯油送到外面一段。' },
  l17: { brief: '管道一路是爆点，虫贴着管子下蛋。', bossLine: '折脊兽卡在管道里，把路折成死弯。', clearLine: '管道的爆点清了，油能流过去。' },
  l18: { brief: '市场的大钟倒了，暗处全是眼睛。', bossLine: '雷冠没死在烬土，退到市场抢线。', clearLine: '市场的灯接上了，这一段有油。' },
  // v1.8.0：血侯自己回血，按脚程收税的是仲裁者
  l19: { brief: '集市的虫不散，血腥味引来更多。', bossLine: '血侯在集市开席，自己就能回血。', clearLine: '集市散了，送油的班组敢过去了。' },
  l20: { brief: '炉心熄着，四段线都分不到灯油。', bossLine: '百叶圣甲守门，秤腹仲裁者坐炉心。', clearLine: '炉心点着了，外面四段都有油了。' },
  // ── 五 环城：铰冠帝蠊坐在总闸上；合上总闸，整条环线一起亮 ──
  l21: { brief: '税关层层设卡，回执送不进内城。', bossLine: '女爵守税关，要你交了票才放行。', clearLine: '税关放行了，回执往总闸送去。' },
  l22: { brief: '吊桥的线被虫牵住，桥放不下来。', bossLine: '寡妇在桥上牵线，吊桥只听她的。', clearLine: '吊桥放下了，队伍进了外环。' },
  l23: { brief: '外环的齿缺了口，远程虫占满缺口。', bossLine: '巢穴没守住，烬王退到外环了。又见面了！', clearLine: '缺齿补上了，外环这一站通了。' },
  l24: { brief: '内廷暗处全是眼，虫从暗处往外扑。', bossLine: '祭主退进内廷，把门一扇扇封上。', clearLine: '内廷的门开了，总闸就在前面。' },
  l25: { brief: '总闸开着缝，帝蠊坐在闸柄上。', bossLine: '秤腹仲裁者拦路，铰冠帝蠊咬着闸。', clearLine: '总闸合上了，烬环二十五站全亮。' },
};

/** 每句文案的字数上限 */
export const STORY_MAX_LEN = 18;

/** 关卡的数值行（三句话按 id 另写在 STORY 里） */
const LEVEL_ROWS: readonly Omit<LevelDef, 'story' | 'tip'>[] = [
  // ── 第 1 幕 · 烬土 ──
  { id: 'l01', act: 0, name: '哨站外围', sub: '虫群的起点', biome: 1, color: '#ffb454', pref: 'free',
    // v1.7.8：先分批出容易击杀的余烬虫，不提前解锁焰魄。
    openingScouts: { times: [0, 3, 7], size: 6 },
    rule: '焰魄会追人，别直线跑', enemies: [{ kind: 'wisp', from: 30, weight: 0.5 }], bosses: [6], bossTimes: [105], mods: {}, rangedMixAdd: 0,
    weapons: ['flamethrower', 'nova'], passives: ['power'] },
  // v1.8.0：按实际入池和零散刷怪倍率提示
  { id: 'l02', act: 0, name: '焰魄小径', sub: '焰魄成群飘来', biome: 1, color: '#ffb454', pref: 'ranged',
    rule: '开场就有焰魄，零散虫群 +10%', enemies: [{ kind: 'wisp', from: 0, weight: 1.2 }, { kind: 'leaper', from: 40, weight: 0.5 }], bosses: [2], bossTimes: [105], mods: { enemySpawnMul: 1.1 }, rangedMixAdd: 0,
    weapons: ['arc', 'missile'], passives: ['power', 'cooldown'] },
  // v1.8.0：减轻前期冲锋密度，保留关主前的两只教学冲锋
  { id: 'l03', act: 0, name: '裂角坡', sub: '裂角兽蓄力冲锋', biome: 1, color: '#ff9a5c', pref: 'melee',
    rule: '全部敌人移速 +8%', enemies: [{ kind: 'leaper', from: 20, weight: 0.6 }, { kind: 'charger', from: 55, weight: 0.45 }], bosses: [1], bossTimes: [105], mods: { enemySpeedMul: 1.08 }, rangedMixAdd: 0,
    weapons: ['nova', 'thorns'], passives: ['armor', 'power'] },
  { id: 'l04', act: 0, name: '自爆谷', sub: '自爆蛹贴脸引爆', biome: 1, color: '#ffcf6a', pref: 'element',
    rule: '刷怪 +10%', enemies: [{ kind: 'bomber', from: 20, weight: 1 }, { kind: 'splitter', from: 45, weight: 0.8 }], bosses: [5], bossTimes: [105], mods: { enemySpawnMul: 1.1 }, rangedMixAdd: 0,
    weapons: ['frost', 'grenade'], passives: ['power'] },
  // v1.8.0：杂兵一起加血，熔壳兽没有单独的减伤。
  { id: 'l05', act: 0, name: '烬王巢穴', sub: '幕终 · 烬王', biome: 1, color: '#ff7a3c', pref: 'engineer',
    rule: '1:00 雷冠、2:00 烬王，杂兵血量 +10%', enemies: [{ kind: 'brute', from: 30, weight: 0.7 }, { kind: 'charger', from: 50, weight: 0.8 }, { kind: 'wisp', from: 0, weight: 0.5 }], bosses: [2, 0], bossTimes: [60, 120], mods: { enemyHpMul: 1.1 }, rangedMixAdd: 0,
    weapons: ['grenade', 'orbit'], passives: ['power', 'armor'] },
  // ── 第 2 幕 · 盐与铁 ──
  { id: 'l06', act: 1, name: '盐壳前哨', sub: '荆棘炮远程压制', biome: 2, color: '#e8d9a8', pref: 'melee',
    rule: '远程混编 +30%，先拔哨戒晶', enemies: [{ kind: 'spitter', from: 25, weight: 0.65 }, { kind: 'sentry', from: 45, weight: 0.45 }], bosses: [3], bossTimes: [105], mods: {}, rangedMixAdd: 0.3,
    weapons: ['wolf', 'thorns'], passives: ['armor', 'regen'] },
  // v1.8.0：幻影会定时虚化，没有专门绕后或穿墙的动作。
  { id: 'l07', act: 1, name: '织网盐田', sub: '织网者放慢你', biome: 2, color: '#d8e0c8', pref: 'summon',
    rule: '你的移速 -5%，幻影会虚化', enemies: [{ kind: 'weaver', from: 25, weight: 0.9 }, { kind: 'spitter', from: 40, weight: 0.6 }, { kind: 'phantom', from: 60, weight: 0.6 }], bosses: [8], bossTimes: [105], mods: { playerSpeedMul: 0.95 }, rangedMixAdd: 0,
    weapons: ['wolf', 'thorns'], passives: ['cooldown', 'power'] },
  { id: 'l08', act: 1, name: '护盾隘口', sub: '护盾兵挡路', biome: 2, color: '#c8b890', pref: 'engineer',
    rule: '敌人血量 +12%，后面有妨愈虫', enemies: [{ kind: 'shieldbearer', from: 30, weight: 1 }, { kind: 'spitter', from: 35, weight: 0.5 }, { kind: 'healer', from: 55, weight: 0.6 }], bosses: [4], bossTimes: [105], mods: { enemyHpMul: 1.12 }, rangedMixAdd: 0,
    weapons: ['grenade', 'orbit'], passives: ['armor', 'power'] },
  { id: 'l09', act: 1, name: '倾轨车场', sub: '高速突袭', biome: 3, color: '#b8c4cc', pref: 'ranged',
    rule: '刷怪 +15%', enemies: [{ kind: 'charger', from: 25, weight: 0.9 }, { kind: 'mantis', from: 35, weight: 0.9 }, { kind: 'carrier', from: 60, weight: 0.6 }], bosses: [9], bossTimes: [105], mods: { enemySpawnMul: 1.15 }, rangedMixAdd: 0,
    weapons: ['missile', 'arc'], passives: ['cooldown', 'power'] },
  { id: 'l10', act: 1, name: '装甲调车场', sub: '幕终 · 百叶圣甲', biome: 3, color: '#9aa8b0', pref: 'element',
    rule: '1:00 骸甲、2:00 百叶圣甲；敌人血量 +15%', enemies: [{ kind: 'brute', from: 30, weight: 0.8 }, { kind: 'shieldbearer', from: 40, weight: 0.7 }, { kind: 'sentry', from: 55, weight: 0.5 }], bosses: [5, 10], bossTimes: [60, 120], mods: { enemyHpMul: 1.15 }, rangedMixAdd: 0,
    weapons: ['frost', 'grenade'], passives: ['power', 'armor'] },
  // ── 第 3 幕 · 霜与瓷 ──
  { id: 'l11', act: 2, name: '褪色瓷渠', sub: '冰蛞蝓冻慢你', biome: 4, color: '#a8d8e8', pref: 'element',
    rule: '玩家移速 -5%，再生蛹会回血', enemies: [{ kind: 'slime', from: 25, weight: 1 }, { kind: 'regen', from: 40, weight: 0.8 }, { kind: 'wisp', from: 0, weight: 0.4 }], bosses: [11], bossTimes: [105], mods: { playerSpeedMul: 0.95 }, rangedMixAdd: 0,
    weapons: ['frost', 'arc'], passives: ['power', 'regen'] },
  { id: 'l12', act: 2, name: '再生温室', sub: '再生与治愈', biome: 8, color: '#8fd0a8', pref: 'summon',
    rule: '敌人血量 +20%', enemies: [{ kind: 'regen', from: 30, weight: 0.9 }, { kind: 'carrier', from: 45, weight: 0.7 }, { kind: 'healer', from: 60, weight: 0.6 }], bosses: [12], bossTimes: [105], mods: { enemyHpMul: 1.2 }, rangedMixAdd: 0,
    weapons: ['wolf', 'orbit'], passives: ['cooldown', 'power'] },
  { id: 'l13', act: 2, name: '冰渠回廊', sub: '幻影会虚化', biome: 4, color: '#78c0e0', pref: 'melee',
    rule: '全部敌人移速 +8%', enemies: [{ kind: 'slime', from: 25, weight: 0.6 }, { kind: 'phantom', from: 35, weight: 0.9 }, { kind: 'screamer', from: 50, weight: 0.7 }], bosses: [14], bossTimes: [105], mods: { enemySpeedMul: 1.08 }, rangedMixAdd: 0,
    weapons: ['thorns', 'nova'], passives: ['armor', 'power'] },
  { id: 'l14', act: 2, name: '蜡足温室', sub: '虫海战术', biome: 8, color: '#c0e8d0', pref: 'engineer',
    rule: '刷怪 +20%', enemies: [{ kind: 'carrier', from: 30, weight: 0.8 }, { kind: 'splitter', from: 40, weight: 0.8 }, { kind: 'mantis', from: 60, weight: 0.8 }], bosses: [3], bossTimes: [105], mods: { enemySpawnMul: 1.2 }, rangedMixAdd: 0,
    weapons: ['grenade', 'nova'], passives: ['cooldown', 'armor'] },
  // v1.8.0：瓷宫和王座只提高经验折算，时间、合约和关主奖励另算。
  { id: 'l15', act: 2, name: '祭主的瓷宫', sub: '幕终 · 烬神', biome: 4, color: '#e0e8f0', pref: 'ranged',
    rule: '1:00 封瓷祭主、2:00 烬神；经验折算 +20%', enemies: [{ kind: 'slime', from: 25, weight: 0.6 }, { kind: 'shieldbearer', from: 40, weight: 0.6 }, { kind: 'screamer', from: 50, weight: 0.5 }], bosses: [14, 7], bossTimes: [60, 120], mods: { creditMul: 1.2 }, rangedMixAdd: 0,
    weapons: ['missile', 'frost'], passives: ['power', 'cooldown'] },
  // ── 第 4 幕 · 炉火 ──
  // v1.8.0：提示自爆与冲锋的入池时刻
  { id: 'l16', act: 3, name: '焦糖泵站', sub: '自爆蛹开路', biome: 5, color: '#ff8a3c', pref: 'engineer',
    rule: '25 秒起有自爆蛹，1 分钟起有裂角兽', enemies: [{ kind: 'bomber', from: 25, weight: 0.9 }, { kind: 'brute', from: 40, weight: 0.8 }, { kind: 'charger', from: 60, weight: 0.7 }], bosses: [13], bossTimes: [105], mods: {}, rangedMixAdd: 0,
    weapons: ['grenade', 'flamethrower'], passives: ['armor', 'power'] },
  { id: 'l17', act: 3, name: '熔渣管道', sub: '一路爆点', biome: 5, color: '#ff6a2c', pref: 'melee',
    rule: '敌人伤害 +12%', enemies: [{ kind: 'charger', from: 25, weight: 0.9 }, { kind: 'bomber', from: 35, weight: 0.8 }, { kind: 'screamer', from: 50, weight: 0.5 }], bosses: [8], bossTimes: [105], mods: { enemyDamageMul: 1.12 }, rangedMixAdd: 0,
    weapons: ['nova', 'thorns'], passives: ['armor', 'regen'] },
  // v1.8.0：让织网和虚化期间的哨戒火力稀一些
  { id: 'l18', act: 3, name: '倒钟市场', sub: '阴影里的伏击', biome: 6, color: '#c0a070', pref: 'ranged',
    rule: '零散虫群带词缀的概率 ×1.6', enemies: [{ kind: 'phantom', from: 25, weight: 0.9 }, { kind: 'weaver', from: 35, weight: 0.7 }, { kind: 'sentry', from: 45, weight: 0.3 }], bosses: [2], bossTimes: [105], mods: { eliteChanceMul: 1.6 }, rangedMixAdd: 0,
    weapons: ['missile', 'arc'], passives: ['cooldown', 'power'] },
  { id: 'l19', act: 3, name: '血月集市', sub: '虫群不散', biome: 6, color: '#b06060', pref: 'summon',
    rule: '刷怪 +20%', enemies: [{ kind: 'screamer', from: 30, weight: 0.7 }, { kind: 'healer', from: 45, weight: 0.6 }, { kind: 'wisp', from: 0, weight: 0.8 }, { kind: 'brute', from: 50, weight: 0.5 }], bosses: [4], bossTimes: [105], mods: { enemySpawnMul: 1.2 }, rangedMixAdd: 0,
    weapons: ['wolf', 'thorns'], passives: ['power', 'regen'] },
  { id: 'l20', act: 3, name: '仲裁者的炉心', sub: '幕终 · 秤腹仲裁者', biome: 5, color: '#ff5f3c', pref: 'element',
    rule: '1:00 百叶圣甲、2:00 秤腹仲裁者；敌人血量 +25%', enemies: [{ kind: 'brute', from: 30, weight: 0.8 }, { kind: 'shieldbearer', from: 45, weight: 0.7 }, { kind: 'bomber', from: 55, weight: 0.6 }, { kind: 'healer', from: 60, weight: 0.5 }], bosses: [10, 13], bossTimes: [60, 120], mods: { enemyHpMul: 1.25 }, rangedMixAdd: 0,
    weapons: ['frost', 'grenade'], passives: ['power', 'armor'] },
  // ── 第 5 幕 · 环城 ──
  // v1.8.0：给玩家留出绕到射手身边的时间
  { id: 'l21', act: 4, name: '外环税关', sub: '层层设防', biome: 7, color: '#8a9098', pref: 'engineer',
    rule: '远程混编 +35%', enemies: [{ kind: 'sentry', from: 30, weight: 0.55 }, { kind: 'spitter', from: 35, weight: 0.6 }, { kind: 'shieldbearer', from: 65, weight: 0.6 }], bosses: [11], bossTimes: [105], mods: {}, rangedMixAdd: 0.35,
    weapons: ['grenade', 'orbit'], passives: ['armor', 'cooldown'] },
  { id: 'l22', act: 4, name: '税关吊桥', sub: '高速包抄', biome: 7, color: '#7a8088', pref: 'summon',
    rule: '全部敌人移速 +10%', enemies: [{ kind: 'weaver', from: 25, weight: 0.8 }, { kind: 'phantom', from: 35, weight: 0.9 }, { kind: 'charger', from: 50, weight: 0.8 }], bosses: [12], bossTimes: [105], mods: { enemySpeedMul: 1.1 }, rangedMixAdd: 0,
    weapons: ['wolf', 'nova'], passives: ['power', 'cooldown'] },
  // v1.8.0：远程虫之外还有挡路和回血的虫。
  { id: 'l23', act: 4, name: '缺齿环城·外环', sub: '远程虫、护盾兵和妨愈虫', biome: 9, color: '#ff5f7a', pref: 'ranged',
    rule: '杂兵血量 +30%，有护盾兵和妨愈虫', enemies: [{ kind: 'spitter', from: 25, weight: 0.65 }, { kind: 'sentry', from: 40, weight: 0.55 }, { kind: 'shieldbearer', from: 50, weight: 0.55 }, { kind: 'healer', from: 60, weight: 0.45 }], bosses: [0], bossTimes: [105], mods: { enemyHpMul: 1.3 }, rangedMixAdd: 0,
    weapons: ['missile', 'arc'], passives: ['power', 'armor'] },
  { id: 'l24', act: 4, name: '环城内廷', sub: '暗处全是眼', biome: 9, color: '#e05a8a', pref: 'melee',
    rule: '刷怪 +25%', enemies: [{ kind: 'phantom', from: 25, weight: 0.9 }, { kind: 'screamer', from: 35, weight: 0.7 }, { kind: 'regen', from: 50, weight: 0.7 }, { kind: 'carrier', from: 60, weight: 0.6 }], bosses: [14], bossTimes: [105], mods: { enemySpawnMul: 1.25 }, rangedMixAdd: 0,
    weapons: ['thorns', 'nova'], passives: ['armor', 'power'] },
  { id: 'l25', act: 4, name: '铰冠帝蠊的王座', sub: '终关', biome: 9, color: '#ff3c5c', pref: 'free',
    rule: '1:00秤腹仲裁者、2:00铰冠帝蠊，经验折算 +50%', enemies: [{ kind: 'brute', from: 30, weight: 0.6 }, { kind: 'charger', from: 35, weight: 0.7 }, { kind: 'spitter', from: 50, weight: 0.6 }, { kind: 'phantom', from: 60, weight: 0.6 }, { kind: 'screamer', from: 80, weight: 0.5 }], bosses: [13, 15], bossTimes: [60, 120], mods: { creditMul: 1.5 }, rangedMixAdd: 0,
    weapons: ['missile', 'grenade', 'wolf'], passives: ['power', 'armor'] },
];

// v1.8.0：焰屑就是焰魄裂出的小虫，阵亡简报和开场共用同一句应对。
export const WISP_SPLIT_TIP = '焰魄会裂成三只小虫，边打边走';

/**
 * 每关开局一句教学（避难所呼叫）：只写这一关「怎么做」，内容都来自该关的 sub / rule，不新增机制描述。
 */
// v1.8.0：开局广播直接读各关行动提示，不再按整句查找替换。
const OPENING_TIPS: Readonly<Record<string, string>> = {
  // v1.7.8：焰魄从第 30 秒起才进入敌人池。
  l01: '开局先打小虫，攒经验升级',
  // v1.8.0：用一行讲清分裂，避免窄屏末字换行压住署名
  l02: WISP_SPLIT_TIP,
  l03: '裂角兽冲之前会蓄力——看到它蓄力就往侧面让开',
  l04: '自爆蛹靠近就炸，边退边让武器打',
  l05: '1:00 雷冠、2:00 烬王，杂兵血量 +10%，先加伤害',
  l06: '先打哨戒晶和荆棘炮，远程压制就弱了——别站着对射',
  l07: '绕开蛛网，幻影虚化时打不中',
  l08: '护盾兵正面几乎打不动——绕到它身后打，妨愈虫先杀',
  l09: '高速虫突袭——别停太久，边走边打',
  l10: '1:00 出现骸甲、2:00 百叶圣甲；敌人更硬——伤害优先',
  l11: '冰蛞蝓会把你冻慢——先打蛞蝓，别被围在冰里',
  l12: '再生蛹会自己回血——集中火力，一口气打掉',
  l13: '敌人整体更快——保持移动，别被围住',
  l14: '虫挤成片了，带能打一大片的武器',
  l15: '1:00 封瓷祭主、2:00 烬神，经验折算 +20%，多捡经验石',
  // v1.8.0：只提示本关实际出现的两种威胁
  l16: '远离自爆蛹，裂角兽蓄力就侧移',
  l17: '一路上都是爆点，虫也打得更疼——别在原地停留',
  l18: '零散虫群更容易带词缀，别被围住',
  l19: '找绿光的源头，妨愈虫在给别的虫回血',
  l20: '1:00 出现百叶圣甲、2:00 秤腹仲裁者；敌人更硬——护甲和续航优先',
  l21: '远程很多——护盾兵绕后打，再逐个拔掉哨戒晶和荆棘炮',
  l22: '高速虫会包抄——留意身后，别只顾往前',
  l23: '先找绿光，妨愈虫在给别的虫回血，再打远程',
  l24: '虫一拨接一拨，往空地走',
  l25: '1:00 秤腹仲裁者、2:00 铰冠帝蠊，经验折算 +50%，多捡经验石',
};

/** 关卡表（按 id 挂上三句话和开局教学） */
export const LEVELS: readonly LevelDef[] = LEVEL_ROWS.map((l) => ({ ...l, tip: OPENING_TIPS[l.id] ?? '', story: STORY[l.id] ?? { brief: l.rule, bossLine: l.sub, clearLine: '' } }));

/** 关卡序号成长：每往上一关，敌人血量 +3.5%、伤害 +2.5%、Boss 血量 +2.5%（第 25 关 1.84× 普通血 / 1.60× 伤害 / 1.60× Boss 血） */
export function levelScaling(index: number): Readonly<Record<string, number>> {
  return { enemyHpMul: 1 + 0.035 * index, enemyDamageMul: 1 + 0.025 * index, bossHpMul: 1 + 0.025 * index };
}

/** 关卡模式撤离坚守时长（秒） */
export const LEVEL_EVAC_HOLD = 10;

/** 关卡模式波次事件：1:00 起每 60 秒一次 */
export const LEVEL_EVENT_START = 60;
export const LEVEL_EVENT_INTERVAL = 60;

const poolCache = new Map<string, readonly { value: EnemyKind; weight: number }[]>();

export function levelEnemyPool(level: LevelDef, seconds: number, rangedAdd = 0): readonly { value: EnemyKind; weight: number }[] {
  // 按 0.5 秒分桶缓存（原浮点秒数几乎 0% 命中，改为量化桶后命中率 >99.9%）
  const bucket = Math.floor(Math.max(0, seconds) * 2);
  const key = `${level.id}|${bucket}|${rangedAdd}`;
  const hit = poolCache.get(key);
  if (hit) return hit;
  // 提高 swarmer 基础权重（1 → 1.5），保证各关始终有稳定可清小怪与经验供给，避免后期高血/远程怪占比过高引发升不动级死锁
  const out: { value: EnemyKind; weight: number }[] = [{ value: 'swarmer', weight: 1.5 }];
  // v1.8.0：先按教学时刻开放，再给会发射敌弹的种类加权。妨愈虫等保持距离的敌人不算
  for (const e of level.enemies) {
    if (seconds < e.from || e.kind === 'swarmer') continue;
    const weight = ENEMY_DEFS[e.kind].ranged ? e.weight * (1 + rangedAdd) : e.weight;
    out.push({ value: e.kind, weight });
  }
  if (poolCache.size > 256) poolCache.clear();
  poolCache.set(key, out);
  return out;
}

/** 是否是最后一关（结算页不写「下一关已解锁」）；levelAt 会钳到范围内，不能用它判断有没有下一关 */
export function isLastLevel(index: number): boolean {
  return Math.floor(index) >= LEVELS.length - 1;
}

export function levelAt(index: number): LevelDef {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, Math.floor(index)))] as LevelDef;
}

export function difficultyOf(tier: DifficultyTier): DifficultyDef {
  return (DIFFICULTIES[tier] ?? DIFFICULTIES[0]) as DifficultyDef;
}
