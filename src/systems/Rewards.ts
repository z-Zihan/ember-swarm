/**
 * 升级奖励扩容（v1.0，Codex 设计）：
 * - 30 个「被动道具」（单局唯一、改变规则，与旧 6 被动共用 6 格）
 * - 15 个「消耗品」（本局有效，即用/装袋）
 * - 6 张「挑战卡」（接受负面换大幅增益，同时间最多一个）
 * 效果走 op 操作码 + args，由 RewardSystem 解释；不执行配置里的脚本。
 */
import { benefitsFromSleeve, refundTargets } from './ItemBenefit';
import { longestCooldown } from '../weapons/Weapon';
import type { Enemy } from '../entities/Enemy';
import type { World } from '../game/World';
import { PALETTE } from '../render/color';
import { damageEnemy, applyBurn } from './Combat';
import { removeWhere } from '../game/math';
import { allyBase } from '../game/Ally';
import { updatePassives } from './PassiveHooks';

// v1.8.0：仅在治疗实收为正时调用，防止小数回复四舍五入成零。
export function healAmount(value: number): string {
  return value < 0.01 ? '不足 0.01' : '+' + Number(value.toFixed(2));
}

export type Rarity = 1 | 2 | 3 | 4 | 5;
export const RARITY_NAME: Readonly<Record<Rarity, string>> = { 1: '普通', 2: '精良', 3: '稀有', 4: '史诗', 5: '传说' };
export const RARITY_COLOR: Readonly<Record<Rarity, string>> = { 1: '#B9B5AC', 2: '#8BCAA1', 3: '#93BFFF', 4: '#C9A6F1', 5: '#FFD878' };

export type RewardOp =
  | 'refundCooldownOnReturn' // 回程票
  | 'zoneEchoAfterWalk' // 折角地图
  | 'bossFirstHitCap' // 蜂蜡保险
  | 'soloWeaponReplay' // 空仓铃
  | 'leaveChillTrail' // 冷凝鞋钉
  | 'pickupStreakBonus' // 账房夹
  | 'shieldBreakStun' // 破盾铃舌
  | 'zoneGrantsShield' // 逆光布
  | 'magnetEveryFifth' // 铁屑磁扣
  | 'chargeKeepOnInterrupt' // 分针匣
  | 'firstStatusDouble' // 灰烬病历
  | 'storeConsumable' // 邮袋隔层
  | 'eliteHotCoin' // 烫手纪念币
  | 'beamGrace' // 备用灯丝
  | 'reversePhase' // 折返脚跟
  | 'steadyTightenSpread' // 三脚底座
  | 'backwardRangeUp' // 风向袖标
  | 'armorShatter' // 开裂瓷釉
  | 'blockAfterCalm' // 屏息阀
  | 'expiredMineToXp' // 回收布袋
  | 'skillSummonAttack' // 换班哨
  | 'healOverflowToShield' // 补锅片
  | 'skipWeaponReroll' // 双栏账本
  | 'pinnedCard' // 灰烬书签
  | 'skillEcho' // 影印胶卷
  | 'novaSingleRefund' // 脉搏校准器
  | 'staticApron' // 静电围裙
  | 'lowHpOrbitTighten' // 合页背心
  | 'surviveLethal' // 替身工牌
  | 'primeEcho' // 空白模具
  // 消耗品
  | 'rerollAdd' | 'banishOne' | 'timeStop' | 'airdrop' | 'magnetAll' | 'healNow' | 'resetCooldown' | 'bulletShield' | 'speedBoost' | 'tempSummon' | 'echoShots' | 'markSix' | 'healOnLow' | 'spawnWall' | 'guaranteeHigh'
  // 挑战
  | 'pactOverdrive' | 'pactLightPack' | 'pactSilence' | 'pactDarkCorridor' | 'pactRedLine' | 'pactDuel';

export interface RewardDef {
  readonly id: string;
  readonly kind: 'passive' | 'supply' | 'pact';
  readonly name: string;
  readonly rarity: Rarity;
  readonly op: RewardOp;
  readonly args: readonly number[];
  /** 内置 CD（秒），0 = 无 */
  readonly icd: number;
  /** 完整说明 */
  readonly copy: string;
  /** 小卡另有短句时使用 */
  readonly cardCopy?: string;
  /** 协同标签（用于适配度加权） */
  readonly synergy?: readonly string[];
}

// v1.8.0：与拾取判定共用奖励参数，目录和升级卡都读同一句说明。
const R = (id: string, name: string, rarity: Rarity, op: RewardOp, args: readonly number[], icd: number,
  copy: string | ((values: readonly number[]) => string), synergy?: readonly string[]): RewardDef => ({
  id, kind: 'passive', name, rarity, op, args, icd, copy: typeof copy === 'string' ? copy : copy(args), synergy,
});

// v1.8.0：保留齐射和连发的完整说明，卡面短句在同一条奖励上按实际参数生成。
function withCardCopy(reward: RewardDef, format: (values: readonly number[]) => string): RewardDef {
  return { ...reward, cardCopy: format(reward.args) };
}

// v1.8.0：蜂蜡保险仅保留旧局解释，不进入升级候选池
const legacyWax = R('P03', '蜂蜡保险', 2, 'bossFirstHitCap', [4], 0, '每场 关主 首次受伤时将该次伤害封顶为 4。', ['近战']);

export const PASSIVE_REWARDS: readonly RewardDef[] = [
  // v1.8.0：沿用逐目标返还，移除未使用的内置冷却标记
  R('P01', '回程票', 2, 'refundCooldownOnReturn', [0.12], 0, '回程镖每命中一个敌人，返还这把武器 12% 基础冷却。', ['回旋', '邮差']),
  R('P02', '折角地图', 2, 'zoneEchoAfterWalk', [300, 4, 6], 0, '每走满 300 距离，脚下展开一片 4 秒焦土，灼烧踩上的敌人。', ['布场']),
  // v1.8.0：按实际发出的子弹批次计数，同批齐射和逐发连射分开说明
  R('P04', '空仓铃', 3, 'soloWeaponReplay', [3, 0.5], 0, '只带一把武器时，每三批多打半伤弹，不附加状态。齐射算一批，连发逐发算。', ['独行']),
  R('P05', '冷凝鞋钉', 1, 'leaveChillTrail', [70, 2.5, 0.3], 3, '敌人的冰缓结束时冷凝迸溅：周围 70 内的敌人被冰缓 2.5 秒。', ['冰缓']),
  R('P06', '账房夹', 1, 'pickupStreakBonus', [8, 4], 0, ([count, value]) => `没挨打连捡 ${count} 颗经验石，第 ${count} 颗多给 ${value} 经验`, ['拾取']),
  R('P07', '破盾铃舌', 3, 'shieldBreakStun', [55, 0.8], 8, '护盾破裂使周围敌人停顿 0.8 秒。', ['屏障']),
  R('P08', '逆光布', 2, 'zoneGrantsShield', [1, 3], 6, '站在己方地面场内 1 秒获得 3 点临时盾。', ['布场']),
  R('P09', '铁屑磁扣', 1, 'magnetEveryFifth', [90], 0, '每捡 5 颗经验石，试着再吸来附近 1 颗', ['拾取']),
  R('P10', '分针匣', 2, 'chargeKeepOnInterrupt', [0.25], 0, '主动技能冷却加快 25%。', ['主动']),
  R('P11', '灰烬病历', 2, 'firstStatusDouble', [], 0, '对满血敌人的首个异常持续时间翻倍。', ['毒蚀']),
  R('P12', '邮袋隔层', 2, 'storeConsumable', [30], 0, '每局首件可收纳的补给，30 秒后再用一次。药贴遇禁疗等解约。', ['僚机']),
  R('P13', '烫手纪念币', 3, 'eliteHotCoin', [5], 0, ([count]) => `精英掉一枚，${count} 秒内捡起，主武器（第一格）下一轮全部暴击`, ['直射']),
  R('P14', '备用灯丝', 1, 'beamGrace', [0.4], 0, '灼烧伤害 +40%。', ['光束', '毒蚀']),
  R('P15', '折返脚跟', 2, 'reversePhase', [135, 0.5], 6, '急转反向获得 0.5 秒穿身：穿过虫群不受接触伤害（子弹照旧）。', ['回旋']),
  R('P16', '三脚底座', 1, 'steadyTightenSpread', [0.8, 30], 0, '站定 0.8 秒后，下一批子弹伤害 +30%。', ['散射']),
  R('P17', '风向袖标', 2, 'backwardRangeUp', [0.35], 0, '朝移动反方向射出的主弹寿命延长 35%。', ['穿透']),
  R('P18', '开裂瓷釉', 3, 'armorShatter', [120, 0.08], 0, '击破精英时碎瓷迸溅，周围 120 内的敌人各受其最大生命 8% 的伤害。', ['穿透']),
  R('P19', '屏息阀', 3, 'blockAfterCalm', [8, 6], 0, '连续 8 秒未受伤，下一次挥斩获得 1 层格挡。', ['刃弧']),
  R('P20', '回收布袋', 1, 'expiredMineToXp', [4], 0, '每开一个宝箱额外掉 4 枚经验屑。', ['拾取']),
  R('P21', '换班哨', 2, 'skillSummonAttack', [], 5, '主动技能使用后，每只僚机立刻攻击一次（5 秒内置冷却）。', ['僚机']),
  R('P22', '补锅片', 3, 'healOverflowToShield', [12], 0, '治疗溢出量一半转盾，上限 12。', ['维修']),
  R('P23', '双栏账本', 3, 'skipWeaponReroll', [2], 0, '每次升级没选武器卡记一笔；两笔兑换 1 次免费重掷。', ['成型']),
  // v1.8.0：书签卡直接使用完整的关主战名称。
  // v1.8.0：下次发牌要复核条件，失效不消耗这场关主战的书签。
  R('P24', '灰烬书签', 4, 'pinnedCard', [1], 0, '每场关主战期间可钉 1 张未选卡。下次升级还能选就会出现，失效退还书签。', ['联动']),
  R('P25', '影印胶卷', 4, 'skillEcho', [0.3], 12, '主动技能结束后原地复现一段冲击：周围 170 内的敌人受到伤害（12 秒内置冷却）。', ['主动']),
  R('P26', '脉搏校准器', 2, 'novaSingleRefund', [0.25], 0, '脉冲恰好命中一个敌人时返还 25% 冷却。', ['脉冲']),
  R('P27', '静电围裙', 3, 'staticApron', [10, 3, 0.5], 0, '每拾一枚经验存一电，满 10 电受击时向 3 敌放电。', ['拾取']),
  R('P28', '合页背心', 3, 'lowHpOrbitTighten', [0.35, 0.4, 2, 6], 25, '生命首次低于 35% 时轨道收紧 40%、转速翻倍 6 秒。', ['轨道']),
  R('P29', '替身工牌', 5, 'surviveLethal', [1, 2], 0, '致命伤时销毁此牌，剩 1 点生命并保护 2 秒。', ['近战']),
  withCardCopy(R('P30', '空白模具', 4, 'primeEcho', [6, 0.5], 0, '下一把满级武器每六批多打半伤弹，不附加状态。齐射算一批，连发逐发算。', ['专精']),
    ([count]) => `记下第一把开火的满级武器。它每打 ${count} 轮，补射 1 轮，伤害减半`),
];

const S = (id: string, name: string, rarity: Rarity, op: RewardOp, args: readonly number[], copy: string): RewardDef => ({ id, name, kind: 'supply', rarity, op, args, icd: 0, copy });

/** 15 种消耗品 */
export const SUPPLY_REWARDS: readonly RewardDef[] = [
  S('U01', '重签券', 1, 'rerollAdd', [2], '本局重掷次数 +2（升级界面点「重掷」或按 R）。'),
  S('U02', '封条', 2, 'banishOne', [1], '下次升级可封 1 张卡，本局不再抽到它'),
  S('U03', '停摆砂', 4, 'timeStop', [3], '3 秒内虫群和敌弹停住，关主慢 30%。地面危险区照常生效。'),
  S('U04', '琥珀空投', 3, 'airdrop', [12, 20, 6], '2 秒后脚下落箱：12 生命、20 经验、临时盾 6。'),
  S('U05', '磁潮罐', 1, 'magnetAll', [], '把已在地面的经验全部吸到玩家。'),
  S('U06', '烫瓷药贴', 1, 'healNow', [18], '立即回复 18 生命。'),
  S('U07', '替换轴承', 2, 'resetCooldown', [], '剩余冷却最长的武器立即就绪，连发先打完本轮。'),
  S('U08', '黑玻雨伞', 2, 'bulletShield', [4, 3], '4 秒内抵消前 3 枚普通敌弹。'),
  S('U09', '行军糖', 1, 'speedBoost', [0.35, 8], '移速 +35%，持续 8 秒。'),
  S('U10', '试用执照', 3, 'tempSummon', [12], '生成 12 秒临时僚机，不占格。'),
  withCardCopy(S('U11', '回声火柴', 3, 'echoShots', [3, 0.4], '主武器下三批多打 40% 伤害的回声弹，不附加状态。齐射算一批，连发逐发算。'),
    ([count, value]) => `主武器（第一格）接下来 ${count} 轮各补射一轮，伤害为 ${Math.round(value! * 100)}%`),
  S('U12', '标记粉', 2, 'markSix', [6, 6, 0.5], '标记最近 6 敌 6 秒，首次命中各 +50%。'),
  S('U13', '急救钟', 3, 'healOnLow', [8, 0.25, 20], '未来 8 秒内首次低于 25% 生命立即回 20。'),
  S('U14', '地契碎角', 2, 'spawnWall', [50, 6], '在身前生成一面挡弹板（挡敌弹与爆炸），持续 6 秒。'),
  S('U15', '金色票根', 5, 'guaranteeHigh', [4], '下次升级，惊喜位保底史诗，重掷也保留。'),
];

const Q = (id: string, name: string, op: RewardOp, args: readonly number[], copy: string): RewardDef => ({ id, name, kind: 'pact', rarity: 3, op, args, icd: 0, copy });

/** 6 张挑战卡：代价与收益同开同停 */
export const PACT_REWARDS: readonly RewardDef[] = [
  // v1.8.0：写清零散增援、实际吸回范围和击杀奖励上限。
  Q('Q1', '加班潮', 'pactOverdrive', [60, 0.5, 0.8], '60 秒内零散增援 +50%，同期直击伤害 +80%。'),
  Q('Q2', '轻装急送', 'pactLightPack', [45, 0.35, 0.25, 0.7], '45 秒内最大生命 -35%，同期移速 +25%、冷却 ×0.70。'),
  Q('Q3', '静默条款', 'pactSilence', [40, 0.45], '40 秒内禁主动技能，同期联动 CD ×0.45。'),
  Q('Q4', '无灯走廊', 'pactDarkCorridor', [30, 1.8], '30 秒内经验不吸附，到期吸回地上剩余经验，数量 ×1.8。'),
  Q('Q5', '红线账本', 'pactRedLine', [50, 0.4, 15, 12, 120], '50 秒内受击 +40%，每击败 15 只得 12 信用点，最多 120。'),
  Q('Q6', '单挑契', 'pactDuel', [0.65, 80], '对签约时血条上的关主伤害 +65%，击破得 80 信用点。此前禁疗，含吸血和再生。'),
];

export const ALL_REWARDS: readonly RewardDef[] = [...PASSIVE_REWARDS, ...SUPPLY_REWARDS, ...PACT_REWARDS];
export const REWARD_BY_ID: ReadonlyMap<string, RewardDef> = new Map([...ALL_REWARDS, legacyWax].map((r) => [r.id, r]));

// ───────────────────────── 运行时 ─────────────────────────

/** 本局已获得的被动道具（单局唯一） */
export class RewardState {
  owned = new Set<string>();
  /** 挑战卡运行时（单挑契 left = Infinity，到 Boss 死亡为止） */
  pact: { def: RewardDef; left: number; killsAtStart: number; target?: Enemy } | null = null;
  /** 免费重掷次数（重签券 / 双栏账本） */
  rerolls = 0;
  /** 即时 buff */
  speedBuffLeft = 0;
  speedBuffMul = 1;
  bulletShieldCharges = 0;
  bulletShieldLeft = 0;
  echoShotsLeft = 0;
  healOnLowLeft = 0;
  guaranteeHighNext = false;
  /** 计数器 */
  walkDist = 0;
  zoneEchoCharge = 0;
  pickupStreak = 0;
  pickupBonusNext = false;
  pickupCount = 0;
  staticCharges = 0;
  /** 逆光布（站场计时）与屏息阀（未受伤计时）各用独立计数器 */
  zoneTime = 0;
  calmTime = 0;
  usedLethal = false;
  pactKills = 0;
  /** 单挑契信用点（随撤离 ×2） */
  duelCredits = 0;
  /** 红线账本信用点（固定累加，不叠乘撤离倍率） */
  redLineCredits = 0;
  /** 挑战累计信用点（单挑契 + 红线账本） */
  get pactCredits(): number {
    return this.duelCredits + this.redLineCredits;
  }
  set pactCredits(value: number) {
    this.duelCredits = Math.max(0, value - this.redLineCredits);
  }
  // ── v1.0.3 接线的道具状态（实现在 PassiveHooks.ts）──
  soloVolleys = 0;
  steadyTime = 0;
  steadyReady = false;
  hotCoinCrit = false;
  primeWeapon: string | null = null;
  primeVolleys = 0;
  chillTrailCd = 0;
  shieldStunCd = 0;
  summonAttackCd = 0;
  skillEchoCd = 0;
  phaseLeft = 0;
  phaseCd = 0;
  lastFx = 0;
  lastFy = 0;
  wasMoving = false;
  lowHpUsed = false;
  orbitTightenLeft = 0;
  storedUsed = false;
  // v1.8.0：到点后仍禁疗的药贴保留原定时间，另记解约发生在哪个模拟步。
  storedReplay: { def: RewardDef; at: number; releasedAt?: number } | null = null;
  /** 双栏账本：未选武器卡的笔数 */
  skipTally = 0;
  /** A7 旧梦匣：本次升级多一张候选（四选一） */
  extraOption = 0;
  /** 本局用过的重掷次数（L7 留门票判定） */
  rerollsUsed = 0;
  /** F3 尾针槽：初武轮数计数 */
  tailVolleys = 0;
  /** F8 火漆封名：免费重掷是否已发 */
  primeMaxGiven = false;
  // v1.8.0：书签只由升级流程按卡键保管，这里只查询当下不能选的奖励。
  constructor(private readonly world?: World) {}

  unavailable(key: string): boolean {
    if (key === 'reward:P03') return true;
    if (!this.world) return false;
    // v1.8.0：抽卡、补位和书签都按当前装备复核风向袖标的受益对象
    if (key === 'reward:P17') return !this.world.weapons.some(benefitsFromSleeve);
    if (key === 'reward:P01' || key === 'reward:P26') return !refundTargets(this.world, key).length;
    // v1.8.0：禁疗时不发即时药贴，邮袋里已有的药贴到点后等解约。
    if (key === 'reward:U06') return this.world.player.healBlocked;
    if (key === 'reward:U07') return !longestCooldown(this.world.weapons);
    // v1.8.0：静默要有真正生效过的联动，换装后仍认本局记录。
    if (key === 'reward:Q3' && !this.world.links.hasEffect) return true;
    if (key === 'reward:Q6') return !!this.pact || !bossAlive(this.world);
    return !!this.pact && key.startsWith('reward:Q') && REWARD_BY_ID.has(key.slice(7));
  }
}

/** 应用一个奖励（passive 记 owned；supply 立即生效；pact 设 pact） */
export function applyReward(def: RewardDef, w: World): void {
  const rs = w.rewards;
  if (def.kind === 'passive') {
    rs.owned.add(def.id);
    return;
  }
  if (def.kind === 'pact') {
    // v1.8.0：连升、旧钉卡不能覆盖在途挑战。双王时锁定签下那一刻血条对应的实体
    if (rs.pact) return;
    const target = def.op === 'pactDuel' ? duelTarget(w) : undefined;
    if (def.op === 'pactDuel' && !target) return;
    const a = def.args;
    // 单挑契：args[0] 是伤害加成，持续到 Boss 死亡；其余按 args[0] 秒
    const left = def.op === 'pactDuel' ? Infinity : (a[0] ?? 30);
    rs.pact = { def, left, killsAtStart: w.kills, target };
    if (target) w.player.healBlocked = true;
    rs.pactKills = 0;
    if (def.op === 'pactLightPack') {
      // v1.8.0：武器、被动和道具都可能重算属性，只保存挑战倍率
      w.player.pactHpMul = 1 - (a[1] ?? 0.35);
      w.player.recalcStats();
    }
    w.announce('挑战', `${def.name}：${def.copy}`, PALETTE.hp, 4, '挑战开始');
    return;
  }
  applySupply(def, w);
}

/** 消耗品生效（邮袋隔层会收纳第一件并在 30 秒后重放） */
export function applySupply(def: RewardDef, w: World): void {
  const rs = w.rewards;
  const a = def.args;
  switch (def.op) {
    case 'rerollAdd': rs.rerolls += a[0] ?? 1; break;
    case 'guaranteeHigh': rs.guaranteeHighNext = true; break;
    case 'banishOne': w.banishPending = true; break;
    default: break;
  }
  if (replaySupply(def, w) && rs.owned.has('P12') && !rs.storedUsed) {
    rs.storedUsed = true;
    rs.storedReplay = { def, at: w.time + (REWARD_BY_ID.get('P12')?.args[0] ?? 30) };
    w.texts.add(w.player.x, w.player.y - 40, '邮袋隔层 · 已收纳', PALETTE.gold, 12);
  }
}

/** 即时型消耗品的效果本体（邮袋隔层重放也走这里）；返回是否为可重放型 */
export function replaySupply(def: RewardDef, w: World): boolean {
  const rs = w.rewards;
  const a = def.args;
  const p = w.player;
  switch (def.op) {
    // v1.8.0：选卡与邮袋重放均读取当前栏位，试射到期或换装后不重置旧武器
    case 'resetCooldown': {
      const best = longestCooldown(w.weapons);
      if (!best) return false;
      best.readyNow();
      return true;
    }
    case 'healNow': p.heal(a[0] ?? 18); return true;
    case 'speedBoost': rs.speedBuffLeft = a[1] ?? 8; rs.speedBuffMul = 1 + (a[0] ?? 0.35); return true;
    case 'bulletShield': rs.bulletShieldCharges = a[1] ?? 3; rs.bulletShieldLeft = a[0] ?? 4; return true;
    case 'magnetAll': for (const g of w.gems) g.magnet = true; return true;
    case 'timeStop': w.timeStopLeft = a[0] ?? 3; return true;
    case 'airdrop': w.airdropPending = { t: Math.max(0.5, 2 - 0.35 * w.base('E2')), hp: a[0] ?? 12, xp: a[1] ?? 20, shield: a[2] ?? 6 }; return true;
    case 'tempSummon': w.skill.passive.minions.push({ kind: 'pet', x: p.x, y: p.y, life: a[0] ?? 12, tick: 0, dmg: 15, speed: 220, color: '#83C9BC', ...allyBase(60) }); return true;
    case 'echoShots': rs.echoShotsLeft = a[0] ?? 3; return true;
    case 'healOnLow': rs.healOnLowLeft = a[0] ?? 8; return true;
    case 'markSix': { const ts = w.nearestEnemies(p.x, p.y, 400, a[0] ?? 6, []); for (const t of ts) { t.marked = a[1] ?? 6; t.markBonus = a[2] ?? 0.5; } return true; }
    case 'spawnWall': w.walls.push({ x: p.x, y: p.y - 40, w: a[0] ?? 50, life: a[1] ?? 6, max: a[1] ?? 6 }); return true;
    default: return false;
  }
}

/** 挑战结束的统一结算（计时到期 / Boss 死亡） */
export function endPact(w: World, won = false): void {
  const rs = w.rewards;
  if (!rs.pact) return;
  // v1.8.0：兑现需要已击破的签约目标，不能用结束标志代替击破
  if (won && rs.pact.def.op === 'pactDuel' && !rs.pact.target?.dead) return;
  const def = rs.pact.def;
  const p = w.player;
  // v1.8.0：解约当步恢复正常治疗，并按最新构筑还原生命比例
  rs.pact = null;
  if (def.op === 'pactDuel') {
    // v1.8.0：签下活关主即禁疗，击破该目标或直接解约才解除。单挑契本身不限时。
    p.healBlocked = false;
    const replay = rs.storedReplay;
    if (replay?.def.op === 'healNow' && w.time >= replay.at) replay.releasedAt = w.time;
  }
  if (def.op === 'pactLightPack') {
    p.pactHpMul = 1;
    p.recalcStats(true);
    // v1.8.0：到期在本步开火之前，重算上限不能抹掉同时生效的狂怒或战歌
    const fm = w.skill.cachedFrameMods;
    p.mods.cooldownMul = p.baseCooldownMul * fm.cooldownMul;
    p.mods.areaMul = p.baseAreaMul * fm.areaMul;
    p.mods.meleeAreaMul = p.baseMeleeAreaMul * fm.areaMul;
  }
  if (def.op === 'pactDarkCorridor') {
    const mul = def.args[1] ?? 1.8;
    for (const g of w.gems) {
      g.value = Math.round(g.value * mul);
      g.x = p.x;
      g.y = p.y;
    }
  }
  if (def.op === 'pactDuel' && won) {
    const credits = def.args[1] ?? 80;
    rs.duelCredits += credits;
    rs.pactCredits = rs.duelCredits + rs.redLineCredits;
    w.texts.add(p.x, p.y - 76, `${def.name} · +${credits} 信用点`, PALETTE.gold, 16);
  } else {
    w.announce('挑战', `${def.name} ${won ? '兑现' : '结束'}`, PALETTE.gold, 2.5);
  }
}

/** 每帧推进奖励效果 */
export function updateRewards(dt: number, w: World): void {
  const rs = w.rewards;
  const p = w.player;
  if (rs.speedBuffLeft > 0) rs.speedBuffLeft = Math.max(0, rs.speedBuffLeft - dt);
  if (rs.bulletShieldLeft > 0) { rs.bulletShieldLeft = Math.max(0, rs.bulletShieldLeft - dt); if (rs.bulletShieldLeft === 0) rs.bulletShieldCharges = 0; }
  if (rs.healOnLowLeft > 0) rs.healOnLowLeft = Math.max(0, rs.healOnLowLeft - dt);
  if (rs.healOnLowLeft > 0 && p.hp < p.maxHp * 0.25 && !p.healBlocked) {
    const healed = p.heal(20, true);
    rs.healOnLowLeft = 0;
    if (healed > 0) w.texts.add(p.x, p.y - 30, `急救钟 ${healAmount(healed)}`, PALETTE.heal, 13);
  }
  // 挑战计时（单挑契 Infinity，到 Boss 死亡）
  if (rs.pact && Number.isFinite(rs.pact.left)) {
    rs.pact.left -= dt;
    if (rs.pact.left <= 1e-9) endPact(w);
  }
  // 逆光布：站在己方区域内 1s 给盾（之后 6s 冷却）
  if (rs.owned.has('P08')) {
    // v1.8.0：试射结束后由在途弹生成的地面场也算站在场内
    const inZone = w.hasGroundZoneAt(p.x, p.y);
    rs.zoneTime = inZone ? rs.zoneTime + dt : 0;
    if (rs.zoneTime > 1) { p.shield = Math.max(p.shield ?? 0, 3); rs.zoneTime = -6; }
  }
  // 屏息阀：连续 8s 未受伤给格挡
  if (rs.owned.has('P19')) {
    rs.calmTime = p.invuln > 0 ? 0 : rs.calmTime + dt;
    if (rs.calmTime > 8) { p.block = Math.max(p.block ?? 0, 1); rs.calmTime = 0; }
  }
  // 折角地图：累计移动距离
  if (rs.owned.has('P02') && p.moving) rs.zoneEchoCharge += p.speed * p.moveMul * dt;
  // 焦土：每 0.5s 灼烧范围内的敌人
  if (w.emberPatches.length) {
    for (const z of w.emberPatches) {
      z.life -= dt;
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick = 0.5;
        for (const e of w.enemiesNear(z.x, z.y, z.r, [])) if (!e.dead) applyBurn(e, REWARD_BY_ID.get('P02')?.args[2] ?? 6, w);
      }
    }
    removeWhere(w.emberPatches, (z) => z.life <= 0);
  }
  // v1.8.0：僚机可能在本步先击破解约。药贴等下一步，顿帧和局终演出都不推进局内时间。
  const replay = rs.storedReplay;
  const waitForHealing = replay?.def.op === 'healNow' && (p.healBlocked || w.ended || replay.releasedAt === w.time);
  if (replay && w.time >= replay.at && !waitForHealing) {
    const def = replay.def;
    rs.storedReplay = null;
    // v1.8.0：重放成功才提示，顺延的药贴在解约信用点上方另起一行。
    const offset = replay.releasedAt === undefined ? 50 : 108;
    if (replaySupply(def, w)) w.texts.add(p.x, p.y - offset, `邮袋隔层 · ${def.name}`, PALETTE.gold, 13);
  }
  updatePassives(dt, w);
}

// v1.8.0：烬环只共用致命保护，不触发雨伞、静电等普通受击效果
export function tryLethalBadge(w: World, amount: number): boolean {
  const rs = w.rewards;
  const p = w.player;
  if (rs.owned.has('P29') && !rs.usedLethal && p.hp - amount <= 0) {
    rs.usedLethal = true;
    p.hp = 1;
    p.invuln = REWARD_BY_ID.get('P29')?.args[1] ?? 2;
    w.texts.add(p.x, p.y - 30, '替身工牌', PALETTE.gold, 16);
    w.particles.ring(p.x, p.y, PALETTE.gold, 120, 0.5, 5);
    return true;
  }
  return false;
}

/**
 * 受击前置：返回 0 表示完全抵消（黑玻雨伞只挡普通敌弹），null 表示不拦截。
 */
export function rewardOnHurt(w: World, bullet: boolean): number | null {
  const rs = w.rewards;
  const p = w.player;
  if (bullet && rs.bulletShieldCharges > 0 && rs.bulletShieldLeft > 0) {
    rs.bulletShieldCharges--;
    w.texts.add(p.x, p.y - 30, '雨伞', PALETTE.steel, 12);
    return 0;
  }
  if (rs.owned.has('P27') && rs.staticCharges >= 10) {
    // 静电围裙：向最近 3 敌放电
    rs.staticCharges = 0;
    const ts = w.nearestEnemies(p.x, p.y, 220, 3, []);
    for (const t of ts) if (!t.dead) damageEnemy(w, t, 12, (t.x - p.x) / 220, (t.y - p.y) / 220, 30);
    w.particles.ring(p.x, p.y, '#ffe27a', 220, 0.3, 6);
  }
  return null;
}

/** 场上是否有存活的 Boss（Spawner 设 world.boss；测试/特殊生成时可能为空，兜底扫一遍） */
export function bossAlive(w: World): boolean {
  return !!duelTarget(w);
}

// v1.8.0：发卡与签约共用同一个存活判定，后到的关主不能接走旧契约
function duelTarget(w: World): Enemy | undefined {
  if (w.boss?.isBoss && !w.boss.dead) return w.boss;
  return w.enemies.find(e => e.isBoss && !e.dead);
}

/** 挑战加成：伤害乘区 */
export function pactDamageMul(w: World, enemy: Enemy, burn = false): number {
  const rs = w.rewards;
  if (!rs.pact) return 1;
  const op = rs.pact.def.op;
  if (op === 'pactOverdrive' && !burn) return 1 + (rs.pact.def.args[2] ?? 0.8);
  if (op === 'pactDuel' && enemy.isBoss && rs.pact.target === enemy) return 1 + (rs.pact.def.args[0] ?? 0.65);
  return 1;
}

/** 挑战加成：刷怪乘区 */
export function pactSpawnMul(w: World): number {
  const rs = w.rewards;
  return rs.pact?.def.op === 'pactOverdrive' ? 1 + (rs.pact.def.args[1] ?? 0.5) : 1;
}

/** 挑战加成：移速/冷却（World.update 每帧并入 moveMul / mods.cooldownMul） */
export function pactSpeedMul(w: World): number {
  const rs = w.rewards;
  return rs.pact?.def.op === 'pactLightPack' ? 1 + (rs.pact.def.args[2] ?? 0.25) : 1;
}
export function pactCooldownMul(w: World): number {
  const rs = w.rewards;
  if (!rs.pact) return 1;
  return rs.pact.def.op === 'pactLightPack' ? rs.pact.def.args[3] ?? 0.7 : 1;
}
export function pactHurtMul(w: World): number {
  const rs = w.rewards;
  return rs.pact?.def.op === 'pactRedLine' ? 1 + (rs.pact.def.args[1] ?? 0.4) : 1;
}
/** 静默条款：禁主动技能、联动 CD 缩短 */
export function pactSkillLocked(w: World): boolean {
  return w.rewards.pact?.def.op === 'pactSilence';
}
export function pactLinkCdMul(w: World): number {
  const rs = w.rewards;
  return rs.pact?.def.op === 'pactSilence' ? rs.pact.def.args[1] ?? 0.45 : 1;
}
/** 无灯走廊：经验不吸附 */
export function pactNoMagnet(w: World): boolean {
  return w.rewards.pact?.def.op === 'pactDarkCorridor';
}
