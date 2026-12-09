/**
 * 升级奖励扩容（v1.0，Codex 设计）：
 * - 30 个「被动道具」（单局唯一、改变规则，与旧 6 被动共用 6 格）
 * - 15 个「消耗品」（本局有效，即用/装袋）
 * - 6 张「挑战卡」（接受负面换大幅增益，同时间最多一个）
 * 效果走 op 操作码 + args，由 RewardSystem 解释；不执行配置里的脚本。
 */
import type { World } from '../game/World';
import { PALETTE } from '../render/color';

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
  /** 卡面文案 */
  readonly copy: string;
  /** 协同标签（用于适配度加权） */
  readonly synergy?: readonly string[];
}

const R = (id: string, name: string, rarity: Rarity, op: RewardOp, args: readonly number[], icd: number, copy: string, synergy?: readonly string[]): RewardDef => ({ id, kind: 'passive', name, rarity, op, args, icd, copy, synergy });

/** 30 个被动道具 */
export const PASSIVE_REWARDS: readonly RewardDef[] = [
  R('P01', '回程票', 2, 'refundCooldownOnReturn', [0.12], 2, '回程命中：返还该武器 12% 基础冷却。', ['回旋', '邮差']),
  R('P02', '折角地图', 2, 'zoneEchoAfterWalk', [300, 45, 0.4], 0, '每走满 300 距离，下一次地面布设额外投到前方。', ['布场']),
  R('P03', '蜂蜡保险', 2, 'bossFirstHitCap', [4], 0, '每场 Boss 首次受伤时将该次伤害封顶为 4。', ['近战']),
  R('P04', '空仓铃', 3, 'soloWeaponReplay', [3, 0.5], 0, '只有一把武器时，每第三轮免费重放 50% 伤害的一轮。', ['独行']),
  R('P05', '冷凝鞋钉', 1, 'leaveChillTrail', [24, 2, 0.25], 3, '离开冰缓敌人时留下减速足迹。', ['冰缓']),
  R('P06', '账房夹', 1, 'pickupStreakBonus', [8, 4], 0, '连续拾 8 枚经验不受伤，下一枚额外 +4 经验。', ['拾取']),
  R('P07', '破盾铃舌', 3, 'shieldBreakStun', [55, 0.8], 8, '护盾破裂使周围敌人停顿 0.8 秒。', ['屏障']),
  R('P08', '逆光布', 2, 'zoneGrantsShield', [1, 3], 6, '站在己方地面场内 1 秒获得 3 点临时盾。', ['布场']),
  R('P09', '铁屑磁扣', 1, 'magnetEveryFifth', [90], 0, '每第五枚拾取物带回附近一枚经验。', ['拾取']),
  R('P10', '分针匣', 2, 'chargeKeepOnInterrupt', [0.6], 3, '蓄力被打断时保留 60% 进度。', ['蓄力']),
  R('P11', '灰烬病历', 2, 'firstStatusDouble', [], 0, '对满血敌人的首个异常持续时间翻倍。', ['毒蚀']),
  R('P12', '邮袋隔层', 2, 'storeConsumable', [1], 0, '拾取消耗品时可收纳，另增一个专用格。', ['僚机']),
  R('P13', '烫手纪念币', 3, 'eliteHotCoin', [5], 0, '精英掉一枚热币，5 秒内拾取则下一轮主武器必暴击。', ['直射']),
  R('P14', '备用灯丝', 1, 'beamGrace', [0.8], 0, '光束脱靶后保留连续照射计数 0.8 秒。', ['光束']),
  R('P15', '折返脚跟', 2, 'reversePhase', [135, 0.5], 6, '急转反向获得 0.5 秒穿身（不免伤）。', ['回旋']),
  R('P16', '三脚底座', 1, 'steadyTightenSpread', [0.8, 15], 0, '站定 0.8 秒后下一次散射向内收 15°。', ['散射']),
  R('P17', '风向袖标', 2, 'backwardRangeUp', [0.35], 0, '朝移动反方向射出的主弹寿命延长 35%。', ['穿透']),
  R('P18', '开裂瓷釉', 3, 'armorShatter', [32, 0.6], 0, '击破护甲时碎瓷对周围敌人各伤 0.6H。', ['穿透']),
  R('P19', '屏息阀', 3, 'blockAfterCalm', [8, 6], 0, '连续 8 秒未受伤，下一次挥斩获得 1 层格挡。', ['刃弧']),
  R('P20', '回收布袋', 1, 'expiredMineToXp', [4], 0, '过期的地雷化为经验屑。', ['地雷']),
  R('P21', '换班哨', 2, 'skillSummonAttack', [], 5, '主动技能使用后，僚机立刻攻击一次。', ['僚机']),
  R('P22', '补锅片', 3, 'healOverflowToShield', [12], 0, '治疗溢出量一半转盾，上限 12。', ['维修']),
  R('P23', '双栏账本', 3, 'skipWeaponReroll', [2], 0, '每次升级不选武器记一笔；两笔兑换一次免费重掷。', ['成型']),
  R('P24', '灰烬书签', 4, 'pinnedCard', [1], 0, '每场 Boss 战可在升级界面钉住 1 张未选卡。', ['联动']),
  R('P25', '影印胶卷', 4, 'skillEcho', [0.3], 12, '主动技能结束后原地复现 30% 强度的伤害段。', ['主动']),
  R('P26', '脉搏校准器', 2, 'novaSingleRefund', [0.25], 0, '脉冲恰好命中一个敌人时返还 25% 冷却。', ['脉冲']),
  R('P27', '静电围裙', 3, 'staticApron', [10, 3, 0.5], 0, '每拾一枚经验存一电，满 10 电受击时向 3 敌放电。', ['拾取']),
  R('P28', '合页背心', 3, 'lowHpOrbitTighten', [0.35, 0.4, 2, 6], 25, '生命首次低于 35% 时轨道收紧 40%、转速翻倍 6 秒。', ['轨道']),
  R('P29', '替身工牌', 5, 'surviveLethal', [1, 2], 0, '致命伤时销毁此牌，剩 1 点生命并保护 2 秒。', ['近战']),
  R('P30', '空白模具', 4, 'primeEcho', [6, 0.5], 0, '记录下一把升至 V 的武器，其每第六轮获 50% 伤害影印。', ['专精']),
];

const S = (id: string, name: string, rarity: Rarity, op: RewardOp, args: readonly number[], copy: string): RewardDef => ({ id, name, kind: 'supply', rarity, op, args, icd: 0, copy });

/** 15 种消耗品 */
export const SUPPLY_REWARDS: readonly RewardDef[] = [
  S('U01', '重签券', 1, 'rerollAdd', [2], '本局重掷次数 +2。'),
  S('U02', '封条', 2, 'banishOne', [1], '放逐当前候选中的一个，直至本局结束。'),
  S('U03', '停摆砂', 4, 'timeStop', [3], '普通敌与敌弹静止 3 秒；Boss 只减速 30%。'),
  S('U04', '琥珀空投', 3, 'airdrop', [12, 20, 6], '2 秒后脚下落箱：12 生命、20 经验、临时盾 6。'),
  S('U05', '磁潮罐', 1, 'magnetAll', [], '把已在地面的经验全部吸到玩家。'),
  S('U06', '烫瓷药贴', 1, 'healNow', [18], '立即回复 18 生命。'),
  S('U07', '替换轴承', 2, 'resetCooldown', [], '冷却最长的武器立刻就绪一次。'),
  S('U08', '黑玻雨伞', 2, 'bulletShield', [4, 3], '4 秒内抵消前 3 枚普通敌弹。'),
  S('U09', '行军糖', 1, 'speedBoost', [0.35, 8], '移速 +35%，持续 8 秒。'),
  S('U10', '试用执照', 3, 'tempSummon', [12], '生成 12 秒临时僚机，不占格。'),
  S('U11', '回声火柴', 3, 'echoShots', [3, 0.4], '下三轮主武器产生 40% 伤害回声。'),
  S('U12', '标记粉', 2, 'markSix', [6, 6, 0.5], '标记最近 6 敌 6 秒，首次命中各 +50%。'),
  S('U13', '急救钟', 3, 'healOnLow', [8, 0.25, 20], '未来 8 秒内首次低于 25% 生命立即回 20。'),
  S('U14', '地契碎角', 2, 'spawnWall', [50, 6], '生成一面 50 宽的单向挡弹板，持续 6 秒。'),
  S('U15', '金色票根', 5, 'guaranteeHigh', [4], '下一次升级的惊喜位保证史诗以上。'),
];

const Q = (id: string, name: string, op: RewardOp, args: readonly number[], copy: string): RewardDef => ({ id, name, kind: 'pact', rarity: 3, op, args, icd: 0, copy });

/** 6 张挑战卡：代价与收益同开同停 */
export const PACT_REWARDS: readonly RewardDef[] = [
  Q('Q1', '加班潮', 'pactOverdrive', [60, 0.5, 0.8], '60 秒内刷怪 +50%，同期武器伤害 +80%。'),
  Q('Q2', '轻装急送', 'pactLightPack', [45, 0.35, 0.25, 0.7], '45 秒内最大生命 -35%，同期移速 +25%、冷却 ×0.70。'),
  Q('Q3', '静默条款', 'pactSilence', [40, 0.45], '40 秒内禁主动技能，同期联动 CD ×0.45。'),
  Q('Q4', '无灯走廊', 'pactDarkCorridor', [30, 1.8], '30 秒内经验不吸附，到期这批经验 ×1.8 吸回。'),
  Q('Q5', '红线账本', 'pactRedLine', [50, 0.4, 15, 12, 120], '50 秒内受击 +40%，同期每击败 15 敌记 12 信用点。'),
  Q('Q6', '单挑契', 'pactDuel', [0.65, 80], '本场 Boss 战治疗无效，对其伤害 +65%，胜利 +80 信用点。'),
];

export const ALL_REWARDS: readonly RewardDef[] = [...PASSIVE_REWARDS, ...SUPPLY_REWARDS, ...PACT_REWARDS];
export const REWARD_BY_ID: ReadonlyMap<string, RewardDef> = new Map(ALL_REWARDS.map((r) => [r.id, r]));

// ───────────────────────── 运行时 ─────────────────────────

/** 本局已获得的被动道具（单局唯一） */
export class RewardState {
  owned = new Set<string>();
  /** 挑战卡运行时 */
  pact: { def: RewardDef; left: number; killsAtStart: number } | null = null;
  /** 消耗品格（即用型多数即时生效，不占格；这里只记次数型） */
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
  pickupStreak = 0;
  staticCharges = 0;
  calmTime = 0;
  usedLethal = false;
  pactKills = 0;
  pactCredits = 0;
}

/** 应用一个奖励（passive 记 owned；supply 立即生效；pact 设 pact） */
export function applyReward(def: RewardDef, w: World): void {
  const rs = w.rewards;
  if (def.kind === 'passive') {
    rs.owned.add(def.id);
    return;
  }
  if (def.kind === 'pact') {
    rs.pact = { def, left: def.args[0] ?? 30, killsAtStart: w.kills };
    rs.pactKills = 0;
    if (def.op === 'pactLightPack') {
      const p = w.player;
      p.maxHp = Math.round(p.maxHp * (1 - (def.args[1] ?? 0.35)));
      p.hp = Math.min(p.hp, p.maxHp);
    }
    w.announce('挑战', `${def.name}：${def.copy}`, PALETTE.hp, 4, '挑战开始');
    return;
  }
  // supply
  const a = def.args;
  switch (def.op) {
    case 'rerollAdd': rs.rerolls += a[0] ?? 1; break;
    case 'healNow': w.player.hp = Math.min(w.player.maxHp, w.player.hp + (a[0] ?? 18)); break;
    case 'speedBoost': rs.speedBuffLeft = a[1] ?? 8; rs.speedBuffMul = 1 + (a[0] ?? 0.35); break;
    case 'bulletShield': rs.bulletShieldCharges = a[1] ?? 3; rs.bulletShieldLeft = a[0] ?? 4; break;
    case 'magnetAll': for (const g of w.gems) { g.x = w.player.x; g.y = w.player.y; } break;
    case 'resetCooldown': { let best = null as null | { cd: number; reset: () => void }; for (const wp of w.weapons) { const r = (wp as unknown as { resetCooldown?: () => void }).resetCooldown; if (r) { best = { cd: 0, reset: r }; } } if (best) best.reset(); break; }
    case 'echoShots': rs.echoShotsLeft = a[0] ?? 3; break;
    case 'healOnLow': rs.healOnLowLeft = a[0] ?? 8; break;
    case 'guaranteeHigh': rs.guaranteeHighNext = true; break;
    case 'timeStop': w.timeStopLeft = a[0] ?? 3; break;
    case 'airdrop': w.airdropPending = { t: 2, hp: a[0] ?? 12, xp: a[1] ?? 20, shield: a[2] ?? 6 }; break;
    case 'banishOne': w.banishPending = true; break;
    case 'tempSummon': w.skill.passive.minions.push({ x: w.player.x, y: w.player.y, life: a[0] ?? 12, tick: 0, dmg: 15, speed: 220, color: '#83C9BC' }); break;
    case 'markSix': { const ts = w.nearestEnemies(w.player.x, w.player.y, 400, a[0] ?? 6, []); for (const t of ts) { t.marked = a[1] ?? 6; t.markBonus = a[2] ?? 0.5; } break; }
    case 'spawnWall': w.walls.push({ x: w.player.x, y: w.player.y - 40, w: a[0] ?? 50, life: a[1] ?? 6, max: a[1] ?? 6 }); break;
    default: break;
  }
}

/** 每帧推进奖励效果 */
export function updateRewards(dt: number, w: World): void {
  const rs = w.rewards;
  const p = w.player;
  if (rs.speedBuffLeft > 0) rs.speedBuffLeft = Math.max(0, rs.speedBuffLeft - dt);
  if (rs.bulletShieldLeft > 0) { rs.bulletShieldLeft = Math.max(0, rs.bulletShieldLeft - dt); if (rs.bulletShieldLeft === 0) rs.bulletShieldCharges = 0; }
  if (rs.healOnLowLeft > 0) rs.healOnLowLeft = Math.max(0, rs.healOnLowLeft - dt);
  if (rs.healOnLowLeft > 0 && p.hp < p.maxHp * 0.25) { p.hp = Math.min(p.maxHp, p.hp + 20); rs.healOnLowLeft = 0; }
  // 挑战计时
  if (rs.pact) {
    rs.pact.left -= dt;
    if (rs.pact.left <= 0) {
      const def = rs.pact.def;
      if (def.op === 'pactLightPack') { p.maxHp = Math.round(p.maxHp / (1 - (def.args[1] ?? 0.35))); p.hp = Math.min(p.hp, p.maxHp); }
      if (def.op === 'pactDarkCorridor') { const mul = def.args[1] ?? 1.8; for (const g of w.gems) g.value = Math.round(g.value * mul); for (const g of w.gems) { g.x = p.x; g.y = p.y; } }
      w.announce('挑战', `${def.name} 结束`, PALETTE.gold, 2.5);
      rs.pact = null;
    }
  }
  // 逆光布：站在己方区域内 1s 给盾（用 invuln 近似）
  if (rs.owned.has('P08')) {
    const inZone = w.weapons.some((wp) => (wp as unknown as { zones?: { x: number; y: number; r: number }[] }).zones?.some((z) => Math.hypot(z.x - p.x, z.y - p.y) < z.r));
    rs.calmTime = inZone ? rs.calmTime + dt : 0;
    if (rs.calmTime > 1) { p.shield = Math.max(p.shield ?? 0, 3); rs.calmTime = -6; }
  }
  // 屏息阀：连续 8s 未受伤给格挡
  if (rs.owned.has('P19')) {
    rs.calmTime = p.invuln > 0 ? 0 : rs.calmTime + dt;
    if (rs.calmTime > 8) { p.block = Math.max(p.block ?? 0, 1); rs.calmTime = 0; }
  }
}

/** 被动：受击时（替身工牌 / 静电围裙 / 黑玻雨伞） */
export function rewardOnHurt(w: World, amount: number): number | null {
  const rs = w.rewards;
  const p = w.player;
  if (rs.bulletShieldCharges > 0 && rs.bulletShieldLeft > 0) { rs.bulletShieldCharges--; return 0; }
  if (rs.owned.has('P29') && !rs.usedLethal && p.hp - amount <= 0) { rs.usedLethal = true; p.hp = 1; p.invuln = 2; w.texts.add(p.x, p.y - 30, '替身工牌', PALETTE.gold, 16); return 0; }
  if (rs.owned.has('P27') && rs.staticCharges >= 10) { rs.staticCharges = 0; w.rewardDischarge = 12; }
  return null;
}

/** 挑战加成：伤害乘区 */
export function pactDamageMul(w: World): number {
  const rs = w.rewards;
  if (!rs.pact) return 1;
  const op = rs.pact.def.op;
  if (op === 'pactOverdrive') return 1 + (rs.pact.def.args[2] ?? 0.8);
  if (op === 'pactDuel' && w.boss) return 1 + (rs.pact.def.args[0] ?? 0.65);
  return 1;
}

/** 挑战加成：刷怪乘区 */
export function pactSpawnMul(w: World): number {
  const rs = w.rewards;
  return rs.pact?.def.op === 'pactOverdrive' ? 1 + (rs.pact.def.args[1] ?? 0.5) : 1;
}

/** 挑战加成：移速/冷却 */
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

