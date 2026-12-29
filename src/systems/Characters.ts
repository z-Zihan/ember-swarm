/**
 * 角色目录（v0.9）：20 个可选主角。
 * 每个角色 = 主题色 / 初始武器 / 属性修正 / 专属被动 / 主动技能（有冷却）。
 * 主动技能由通用效果原语组合（见 active 字段），World 的 SkillSystem 统一执行。
 *
 * 流派（v1.2.0）：每个角色带 affinity（擅长流派），异变屏默认选中它、用本系武器伤害 +10%；初始武器都属于该流派。
 *
 * 平衡：每个角色的属性修正总和为 0（有强就有弱），技能强度按冷却长度分级：
 *   8s 轻技能 / 15s 中技能 / 25s 重技能 / 40s 终极技能。
 */
import type { BuildPref } from './BuildPrefs';
import { BOSSES } from './Bosses';
import type { LevelDef } from './Levels';
import type { WeaponId } from '../weapons/Weapon';

export type SkillKind =
  | 'nova' // 以自身为中心的范围伤害 + 击退
  | 'dash' // 向朝向瞬移一段距离，路径上造成伤害
  | 'shield' // 短时间无敌 / 护盾
  | 'slowTime' // 周围敌人减速
  | 'summon' // 召唤一组随从
  | 'barrage' // 环形弹幕
  | 'heal' // 回血
  | 'chain' // 链式闪电
  | 'pull' // 把周围敌人向自己拉近两成（聚怪）
  | 'bomb' // 延迟大爆炸
  | 'frenzy' // 短时间攻速/移速大幅提升
  | 'freeze' // 冻结周围敌人
  | 'reflect' // 反弹投射物一段时间
  | 'meteor' // 落下一串陨石
  | 'blink' // 向摇杆方向闪现（无伤害，纯位移）
  | 'fortify' // 短时间受伤减免 + 反伤
  | 'vanish' // 短时间隐身（敌人不索敌）
  | 'rally' // 短时间所有武器范围 +50%
  | 'execute' // 对周围低血敌人直接处决
  | 'turret'; // 放置一座自动炮塔

export interface ActiveSkill {
  readonly kind: SkillKind;
  readonly name: string;
  readonly desc: string;
  /** 冷却（秒） */
  readonly cooldown: number;
  /** 效果持续（秒；瞬时技能为 0） */
  readonly duration?: number;
  /** 主数值：伤害倍率（相对玩家武器平均 DPS）/ 位移距离 / 减速比例 / 吸血量等 */
  readonly power: number;
  /** 次级数值：数量 / 半径 */
  readonly power2?: number;
}

export interface CharacterSpec {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly color: string;
  readonly coreColor: string;
  readonly desc: string;
  /**
   * 出身幕（v1.3，0~4）：在出身幕出勤时，开局播一句 homeLine，并送一件本幕的普通道具
   * （选角页显示「出身：烬土」；接线在 main.ts / 选角页）。
   */
  readonly homeAct: number;
  /** 在出身幕开局时播的一句台词（≤16 字） */
  readonly homeLine: string;
  /** 初始武器（替代默认的余烬飞弹） */
  readonly startWeapon: WeaponId;
  /**
   * 擅长流派（v1.2.0）：按初始武器的原型与角色定位指定。① 异变屏流派标签默认选中它；
   * ② 用该流派的武器时伤害 +10%（BuildPrefs.AFFINITY_DAMAGE_MUL）；free = 均衡，两者都不触发。
   */
  readonly affinity: BuildPref;
  /** 属性修正（倍率；1 为无变化） */
  readonly mods: {
    readonly hp?: number;
    readonly speed?: number;
    readonly damage?: number;
    readonly cooldown?: number;
    readonly pickup?: number;
    readonly armor?: number;
    readonly xp?: number;
    readonly crit?: number;
  };
  /** 专属被动（一句话描述，由 CharacterSystem 执行） */
  readonly passive: string;
  readonly passiveKey: PassiveKey;
  readonly skill: ActiveSkill;
}

export type PassiveKey =
  | 'none'
  | 'killHeal' // 击杀回血
  | 'killSpeed' // 击杀后短时间加速
  | 'lowHpRage' // 低血时伤害提升
  | 'chestDouble' // 宝箱基础回血翻倍
  | 'firstHit' // 每波首次受击无效，保护 0.3 秒
  | 'critChain' // 雷役按击杀放电，决斗者暴击时有两成再翻倍
  | 'xpMagnet' // 经验拾取范围翻倍
  | 'burnTouch' // 闪现中点附近附加灼烧
  | 'dodge' // 15% 闪避
  | 'bossBane' // 对精英和关主直击伤害 +35%
  | 'eliteBane' // 对精英伤害 +30%
  | 'regenKill' // 击杀叠加回血（本局累计）
  | 'weaponDiversity' // 每持有一把不同武器 +8% 伤害
  | 'steady' // 静止不动时伤害 +40%
  | 'glass' // 生命低于 50% 时移速 +30%
  | 'thorn' // 受击反伤
  | 'greedy' // 信用点 +20%
  | 'speedDemon' // 移速每 30 秒 +2%（本局累计）
  | 'reviveOnce'; // 每局一次自动复活

const C = {
  ember: '#ff8a3d',
  frost: '#8fd3ff',
  volt: '#c9b6ff',
  blood: '#ff5a6e',
  toxi: '#9be36b',
  bone: '#e8e4da',
  gold: '#ffd166',
  shadow: '#9a8fcf',
  steel: '#b7c2cc',
  rose: '#ff9ecb',
  cyan: '#7ef0e0',
  crimson: '#d62839',
  mint: '#a8f0c8',
  amber: '#f4a261',
  violet: '#b388eb',
  lime: '#b5e48c',
  ice: '#cfe8ff',
  smoke: '#8d99ae',
  sun: '#ffe08a',
  void: '#6c5ce7',
} as const;

export function shiftRoute(c: CharacterSpec, level: LevelDef): string {
  return c.homeAct === level.act ? `${level.name} · 回老家值班` : `${level.name} · 去外地支援`;
}

export function shiftAdvice(c: CharacterSpec, level: LevelDef, bossName: string): string {
  if (level.id === 'l03') {
    if (c.id === 'scout') return '横着闪过裂角兽，回头踩卵。';
    if (c.id === 'survivor') return '用余烬爆发推开虫群，再去踩卵。';
    return '躲开冲锋，趁卵没孵出来踩碎它。';
  }
  const finalKind = BOSSES[level.bosses.at(-1) ?? 0]?.kind ?? 'boss';
  const mobile = (c.mods.speed ?? 1) >= 1.08 || c.skill.kind === 'blink' || c.skill.kind === 'dash' || c.skill.kind === 'vanish';
  const sturdy = (c.mods.hp ?? 1) >= 1.2 || (c.mods.armor ?? 1) < 1 || c.skill.kind === 'shield' || c.skill.kind === 'fortify' || c.skill.kind === 'heal';
  const zoneOrSummon = c.affinity === 'summon' || c.affinity === 'engineer' || c.skill.kind === 'turret' || c.skill.kind === 'summon' || c.skill.kind === 'freeze' || c.skill.kind === 'slowTime';
  switch (finalKind) {
    case 'boss':
      return mobile ? `留横向空地，等${bossName}冲锋落地再拉枪线。` : sturdy ? `正面顶住虫群，侧闪避开${bossName}的直线冲锋。` : `多绕障碍拉距，等${bossName}冲锋停稳再回击。`;
    case 'broodmother':
    case 'emberbrood':
      return zoneOrSummon ? `压住${bossName}周围的卵区，别让小虫堆起来。` : `留好清场技能，优先踩碎${bossName}产下的虫卵。`;
    case 'embergod':
      return `贴着风暴内圈走位，留技能扛过${bossName}的二阶段狂暴。`;
    case 'louverbeetle':
      return sturdy ? `靠近${bossName}借掩体板影吃招，别在探照灯下硬站。` : `灯亮前先找好板影，边退边磨${bossName}。`;
    case 'scalearbiter':
      return zoneOrSummon ? `站稳输出${bossName}，少挪步就能白赚步税窗口。` : `少走碎步，趁${bossName}放「免」字印时一起清零步数。`;
    case 'weaverwidow':
      return mobile ? `被${bossName}线扣挂住立刻位移去碰白线头解开。` : `优先打掉线扣别被拖进${bossName}的经纬网。`;
    case 'keyduchess':
      return `盯紧${bossName}身边的金圈亮面，切门瞬间站进安全侧。`;
    case 'sealpriest':
      return mobile ? `按顺序快踩封印印，借位移抢在${bossName}收印前解开。` : `先把周围小虫推开，稳稳踩完${bossName}的封印顺序。`;
    case 'jawemperor':
      return sturdy ? `开减伤或位移绕到${bossName}轴心侧，避开剪颚尖端。` : `拉开距离看清${bossName}的剪颚张角，退到颚外输出。`;
    default:
      return `留点空地，看清${bossName}起手提示再交位移技能。`;
  }
}

// v1.8.0：逐人核对伤害、治疗和技能的实际作用范围，避免把初武效果写成全局加成
// v1.8.0：称号和出身故事在角色表定稿，选角页直接使用。
export const CHARACTERS: readonly CharacterSpec[] = [
  {
    id: 'survivor', homeAct: 0, homeLine: '这条线我走过，灯还认得我。',
    name: '幸存者', title: '无名的持灯人', color: C.ember, coreColor: '#fff1c9',
    desc: '均衡的开局角色，没有短板。击杀回血让续航更稳。',
    startWeapon: 'missile',
    affinity: 'free',
    mods: {},
    passive: '每倒下 4 只虫回 1 点生命', passiveKey: 'killHeal',
    skill: { kind: 'nova', name: '余烬爆发', desc: '以自身为中心释放冲击波，伤害并击退周围敌人', cooldown: 12, power: 1.4, power2: 150 },
  },
  {
    id: 'scout', homeAct: 0, homeLine: '先跑一圈，看看哪段线还通。',
    name: '斥候', title: '跑得比风快', color: C.cyan, coreColor: '#eafffb',
    desc: '移速与拾取范围拉满，血量偏低。她一闪身，虫就扑空了。',
    startWeapon: 'g_bolt_01',
    affinity: 'ranged',
    mods: { speed: 1.2, pickup: 1.4, hp: 0.92 },
    passive: '闪现时灼烧路程中点附近的虫群', passiveKey: 'burnTouch',
    // v1.8.0：落地只挡接触，仍需躲子弹。
    skill: { kind: 'blink', name: '疾影闪现', desc: '向前闪现 180，灼烧路径并落地 0.2 秒免接触伤害', cooldown: 5.5, power: 180 },
  },
  {
    id: 'bulwark', homeAct: 1, homeLine: '隘口我来堵，你们先过去。',
    name: '壁垒', title: '移动的城墙', color: C.steel, coreColor: '#f2f5f8',
    desc: '极高生命与护甲，伤害和移速偏低。适合站在怪堆里硬扛。',
    startWeapon: 'g_nova_01',
    affinity: 'melee',
    mods: { hp: 1.5, armor: 0.7, speed: 0.85, damage: 0.95 },
    passive: '受击时对 60 内的敌人反伤 20%', passiveKey: 'thorn',
    skill: { kind: 'fortify', name: '铁壁', desc: '6 秒内减伤 60%，对 80 内的敌人再反伤 50%', cooldown: 16, power: 0.6, duration: 6 },
  },
  {
    id: 'pyro', homeAct: 0, homeLine: '地是烫的，正好省我的火柴。',
    name: '纵火者', title: '把一切点着', color: C.crimson, coreColor: '#ffd6c9',
    desc: '烈焰喷口起手点燃虫群，灼烧敌倒下会殉爆引燃周围，火雨收尾。',
    startWeapon: 'g_beam_01',
    affinity: 'element',
    mods: { damage: 1.18, hp: 0.92, cooldown: 0.88 },
    passive: '对灼烧中的敌人直击 +25%，灼烧虫死亡时殉爆', passiveKey: 'none',
    skill: { kind: 'meteor', name: '火雨', desc: '在周围落下 6 颗火陨石', cooldown: 14, power: 1.8, power2: 6 },
  },
  {
    id: 'frostwitch', homeAct: 2, homeLine: '渠里没水了，冰先替我说话。',
    name: '霜巫', title: '寒冷是她的话', color: C.ice, coreColor: '#ffffff',
    desc: '冰棱连发冻结虫群，对减速目标爆发碎冰增伤。',
    startWeapon: 'g_missile_05',
    affinity: 'element',
    mods: { cooldown: 0.94, damage: 1.06, speed: 0.98 },
    passive: '对冰缓中的敌人直击伤害 +30%', passiveKey: 'none',
    skill: { kind: 'freeze', name: '极寒', desc: '让周围敌人减速 3 秒并造成碎冰伤害', cooldown: 15, power: 3, power2: 230 },
  },
  {
    id: 'volt', homeAct: 3, homeLine: '泵站的电还通着，借我用用。',
    name: '雷役', title: '乌云的仆人', color: C.volt, coreColor: '#f0eaff',
    desc: '高频链式闪电开局，清屏节奏明快。脆皮但爆发极高。',
    startWeapon: 'g_chain_01',
    affinity: 'element',
    mods: { damage: 1.12, hp: 0.9, cooldown: 0.88 },
    passive: '每倒下 5 只虫，向 240 内的敌人放电', passiveKey: 'critChain',
    skill: { kind: 'chain', name: '天罚', desc: '闪电最多击中 12 个敌人', cooldown: 13, power: 1.9, power2: 12 },
  },
  {
    id: 'vampire', homeAct: 3, homeLine: '管道是热的，虫血也是热的。',
    name: '血裔', title: '靠别人的血活着', color: C.blood, coreColor: '#ffe0e4',
    desc: '猩红环刃贴身拦怪，高吸血以战养战，被围时开血祭反吸。',
    startWeapon: 'g_orbit_10',
    affinity: 'melee',
    mods: { hp: 0.98, damage: 1.2, crit: 0.1 },
    passive: '获得 4% 吸血', passiveKey: 'none',
    skill: { kind: 'heal', name: '血祭', desc: '打伤周围敌人，回收实伤的一半作为生命', cooldown: 12, power: 1.3, power2: 150 },
  },
  {
    id: 'engineer', homeAct: 1, homeLine: '车场的扳手还挂在我腰上。',
    name: '工匠', title: '会走路的军火库', color: C.amber, coreColor: '#fff4dc',
    desc: '高频雷管搭配哨戒炮阵地，边绕圈边铺火力网。',
    startWeapon: 'g_lob_05',
    affinity: 'engineer',
    mods: { cooldown: 0.95, speed: 0.96, damage: 1.06 },
    passive: '武器越多伤害越高（每把 +8%）', passiveKey: 'weaponDiversity',
    skill: { kind: 'turret', name: '哨戒炮', desc: '架一座能被打碎的炮台，最多撑 12 秒', cooldown: 15, power: 1.1, power2: 12 },
  },
  {
    id: 'beast', homeAct: 0, homeLine: '哨站是老地方，狼也熟。',
    name: '驭兽者', title: '狼群的朋友', color: C.toxi, coreColor: '#eaffd9',
    desc: '快速吹哨召出火猎犬围攻虫群，召唤随从替她打。',
    startWeapon: 'g_summon_01',
    affinity: 'summon',
    mods: { hp: 0.95, damage: 1.0, cooldown: 0.72 },
    passive: '随从攻击附带灼烧', passiveKey: 'none',
    skill: { kind: 'summon', name: '群狼', desc: '叫来 4 只狼，最多留 10 秒', cooldown: 16, power: 1.1, power2: 4 },
  },
  {
    id: 'duelist', homeAct: 1, homeLine: '车场的账，今天一并算清。',
    name: '决斗者', title: '一击必杀', color: C.gold, coreColor: '#fff9e6',
    desc: '超高暴击与双倍暴伤，霜火飞轮高频往返收割，斩首清残血。',
    startWeapon: 'g_boomerang_11',
    affinity: 'melee',
    mods: { crit: 0.25, damage: 1.2, cooldown: 1.08, hp: 0.95 },
    passive: '暴击有两成再翻倍', passiveKey: 'critChain',
    skill: { kind: 'execute', name: '斩首', desc: '处决周围生命低于 25% 的敌人（关主除外）', cooldown: 13, power: 0.25, power2: 220 },
  },
  {
    id: 'alchemist', homeAct: 2, homeLine: '渠边的水样，我拿去验一验。',
    name: '炼金师', title: '瓶子里什么都有', color: C.lime, coreColor: '#f3ffe0',
    desc: '高频铺燃焰池烧灼虫群，引力瓶聚怪一锅端，开箱触发炼金爆雾。',
    startWeapon: 'g_zone_04',
    affinity: 'element',
    mods: { damage: 1.06, cooldown: 0.92, pickup: 1.15 },
    passive: '宝箱基础回血翻倍并释放炼金爆雾', passiveKey: 'chestDouble',
    skill: { kind: 'pull', name: '引力瓶', desc: '把周围敌人向自己拉近两成', cooldown: 12, power: 0.78, power2: 270 },
  },
  {
    id: 'monk', homeAct: 4, homeLine: '内廷太吵，我先静一静。',
    name: '行者', title: '静如处子', color: C.bone, coreColor: '#ffffff',
    desc: '灼热气浪近身护体，心静震退减速虫群，站稳输出伤害极高。',
    startWeapon: 'g_aura_01',
    affinity: 'melee',
    mods: { damage: 1.15, speed: 0.95, cooldown: 0.94 },
    passive: '静止 1 秒后伤害 +40%', passiveKey: 'steady',
    skill: { kind: 'slowTime', name: '心静', desc: '震退并减速周围敌人 70%，持续 4 秒', cooldown: 15, power: 0.3, power2: 260, duration: 4 },
  },
  {
    id: 'reaper', homeAct: 3, homeLine: '这一段的路，由我来收尾。',
    name: '收割者', title: '低语着带走他们', color: C.shadow, coreColor: '#e6e0ff',
    desc: '专打精英和关主。噬灵牵引周围虫群后猛烈起爆。',
    startWeapon: 'g_boomerang_03',
    affinity: 'melee',
    mods: { damage: 1.08, xp: 0.9 },
    passive: '对精英和关主直击伤害 +35%', passiveKey: 'bossBane',
    skill: { kind: 'bomb', name: '噬灵', desc: '脚下埋雷并牵引周围虫群，1 秒后大范围爆炸', cooldown: 15, power: 2.6, power2: 220 },
  },
  {
    id: 'bard', homeAct: 3, homeLine: '泵一响，这街就有了节拍。',
    name: '诗人', title: '用噪音杀人', color: C.rose, coreColor: '#fff0f6',
    desc: '高频聚焦弹幕起手，开战歌让全场范围武器大幅扩张。',
    startWeapon: 'g_burst_01',
    affinity: 'ranged',
    mods: { cooldown: 0.88, pickup: 1.2 },
    passive: '击杀后 2 秒内移速 +30%', passiveKey: 'killSpeed',
    skill: { kind: 'rally', name: '战歌', desc: '6 秒内新星、榴弹、环绕、荆棘与全范围武器范围 +50%', cooldown: 14, power: 0.5, duration: 6 },
  },
  {
    id: 'assassin', homeAct: 4, homeLine: '税关的眼线多，跟紧我的影子。',
    name: '刺客', title: '你没看见我', color: C.smoke, coreColor: '#e9edf2',
    desc: '高速穿透连发 + 闪避匿踪，隐身期间暴击大涨收割脆皮。',
    startWeapon: 'g_bolt_09',
    affinity: 'ranged',
    mods: { hp: 0.85, speed: 1.16, crit: 0.16 },
    passive: '15% 概率闪避攻击', passiveKey: 'dodge',
    skill: { kind: 'vanish', name: '匿踪', desc: '3 秒内普通敌人只瞄准你消失的位置，且暴击率 +35%', cooldown: 13, duration: 3, power: 3 },
  },
  {
    id: 'knight', homeAct: 1, homeLine: '这段路我巡过班，跟我走。',
    name: '骑士', title: '荣誉即生命', color: C.sun, coreColor: '#fffbe6',
    desc: '护甲与生命扎实，冲锋陷阵冲散怪堆并短暂免受贴身误伤。',
    startWeapon: 'g_orbit_01',
    affinity: 'melee',
    mods: { hp: 1.25, armor: 0.85, speed: 0.98, damage: 1.08 },
    passive: '每波首次受击无效，保护 0.3 秒', passiveKey: 'firstHit',
    skill: { kind: 'dash', name: '冲锋', desc: '向前冲锋 200 打伤路径敌人，落地 0.25 秒免接触伤害', cooldown: 8, power: 200, power2: 1.3 },
  },
  {
    id: 'witchdoctor', homeAct: 2, homeLine: '这渠的虫我认得，别踩它的卵。',
    name: '巫医', title: '背药箱的巡渠人', color: C.mint, coreColor: '#e8fff3',
    desc: '快速召唤碎石傀儡顶前排，杀虫叠再生，狂怒全员加速。',
    startWeapon: 'g_summon_04',
    affinity: 'summon',
    mods: { hp: 1.15, damage: 1.08, xp: 1.1, cooldown: 0.9 },
    passive: '每 20 杀再生 +0.2/秒，最多 2.5/秒，受伤暂停', passiveKey: 'regenKill',
    skill: { kind: 'frenzy', name: '狂怒', desc: '5 秒内武器冷却 -45%、移速 +40%', cooldown: 18, power: 0.45, duration: 5, power2: 0.4 },
  },
  {
    id: 'gunslinger', homeAct: 4, homeLine: '环城的路我熟，六发就够。',
    name: '枪手', title: '六发，六个', color: C.violet, coreColor: '#f6efff',
    desc: '高速穿透双点+弹幕轮切，远距离直击增伤，万弹齐发清场。',
    startWeapon: 'g_burst_05',
    affinity: 'ranged',
    mods: { damage: 1.05, cooldown: 0.92, hp: 0.92 },
    passive: '对 200 以外的敌人直击伤害 +20%', passiveKey: 'none',
    skill: { kind: 'barrage', name: '万弹齐发', desc: '向四周喷射 24 发弹幕', cooldown: 12, power: 1.1, power2: 24 },
  },
  {
    id: 'saint', homeAct: 2, homeLine: '瓷宫的灯灭了，我来点回去。',
    name: '圣者', title: '光不灭', color: C.gold, coreColor: '#fff8dc',
    desc: '高生命高护甲的护灯近战守卫，斥力场推怪，圣盾无敌回血。',
    startWeapon: 'g_aura_05',
    affinity: 'melee',
    mods: { hp: 1.3, armor: 0.8, damage: 1.0, speed: 0.92 },
    passive: '每局复活一次，恢复 50% 生命', passiveKey: 'reviveOnce',
    skill: { kind: 'shield', name: '圣盾', desc: '4 秒内持续回血，免疫烬环以外的伤害', cooldown: 20, power: 4, duration: 4 },
  },
  {
    id: 'trickster', homeAct: 4, homeLine: '总闸的钥匙，镜子里有把一样的。',
    name: '诡术师', title: '镜子里的那个', color: C.void, coreColor: '#e8e2ff',
    desc: '开镜面把敌弹变成必暴击反击并赏信用点，无弹时自动发射追踪星弹。',
    startWeapon: 'g_missile_09',
    affinity: 'ranged',
    mods: { speed: 1.1, hp: 0.9, cooldown: 0.98 },
    passive: '经验折算的信用点 +20%', passiveKey: 'greedy',
    skill: { kind: 'reflect', name: '镜面', desc: '5 秒内反弹敌弹（必暴击且 +3 信用点）并自动发射必暴星弹', cooldown: 15, power: 5, duration: 5 },
  },
];

export const CHARACTER_BY_ID: ReadonlyMap<string, CharacterSpec> = new Map(CHARACTERS.map((c) => [c.id, c]));
export const DEFAULT_CHARACTER_ID = 'survivor';

/** 角色属性修正 → 一句话 */
export function describeMods(c: CharacterSpec): string {
  const parts: string[] = [];
  const m = c.mods;
  const pct = (v: number, up: string, down: string) => (v > 1 ? `${up} +${Math.round((v - 1) * 100)}%` : `${down} -${Math.round((1 - v) * 100)}%`);
  if (m.hp && m.hp !== 1) parts.push(pct(m.hp, '生命', '生命'));
  if (m.speed && m.speed !== 1) parts.push(pct(m.speed, '移速', '移速'));
  if (m.damage && m.damage !== 1) parts.push(pct(m.damage, '伤害', '伤害'));
  if (m.cooldown && m.cooldown !== 1) parts.push(m.cooldown < 1 ? `冷却 -${Math.round((1 - m.cooldown) * 100)}%` : `冷却 +${Math.round((m.cooldown - 1) * 100)}%`);
  if (m.pickup && m.pickup !== 1) parts.push(pct(m.pickup, '拾取', '拾取'));
  if (m.armor && m.armor !== 1) parts.push(m.armor < 1 ? `受伤 -${Math.round((1 - m.armor) * 100)}%` : `受伤 +${Math.round((m.armor - 1) * 100)}%`);
  if (m.xp && m.xp !== 1) parts.push(pct(m.xp, '经验', '经验'));
  if (m.crit) parts.push(`暴击 +${Math.round(m.crit * 100)}%`);
  return parts.join(' · ') || '无属性修正';
}
