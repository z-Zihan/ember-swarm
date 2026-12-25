import { stormGateSide, updateBossProps, updateStormGates, type BossProp } from '../systems/BossProps';
import type { BuildPref } from '../systems/BuildPrefs';
import { REWARD_BY_ID, healAmount, RewardState, updateRewards, pactHurtMul, rewardOnHurt, tryLethalBadge, pactCooldownMul, pactSpeedMul, pactNoMagnet, pactSkillLocked } from '../systems/Rewards';
import { onReturnHit, onVolley, onPickup, onChest, onChillEnd, onShieldBreak } from '../systems/PassiveHooks';
import { LinkSystem, type LinkDef } from '../systems/Links';
import { BOSSES } from '../systems/Bosses';
import { BossSystem, LESSON_SECONDS } from '../systems/BossSystem';
import { CHARACTER_BY_ID, DEFAULT_CHARACTER_ID, type CharacterSpec } from '../systems/Characters';
import { SkillSystem } from '../systems/SkillSystem';
import { Chest } from '../entities/Chest';

import {
  BROOD_SHOT_COLOR,
  Enemy,
  ENEMY_DEFS,
  HEAL_BEAM_COLOR,
  SCREAM_COLOR,
  VAMPIRIC_HEAL_RATIO,
  type BroodProfile,
  type EliteAffix,
  type EnemyDef,
  type EnemyKind,
  type PuddleProfile,
  type ScreamProfile,
} from '../entities/Enemy';
import { EnemyBullet } from '../entities/EnemyBullet';
import { Gem } from '../entities/Gem';
import { Player } from '../entities/Player';
import { Projectile } from '../entities/Projectile';
import { Camera } from '../render/Camera';
import { CreatureFx } from '../render/creatureFx';
import { preloadLevelSprites } from '../render/creatures';
import { preloadHeroSprite } from '../render/heroSprites';
import { PALETTE } from '../render/color';
import { FloatingTexts } from '../render/FloatingText';
import { ParticleSystem } from '../render/Particles';
import type { SoundFx } from '../systems/Audio';
import { BloodMoonDrain, canHitEnemy, damageEnemy, emitShards, killEnemy, tickBurn } from '../systems/Combat';
import { computeRunCredits, trialWeaponNote, type BaseLevels, type BaseNodeId } from '../systems/BaseTree';
import { ChapterTracker } from '../systems/Chapters';
import { ContractTracker, rollContract, type ContractId } from '../systems/Contracts';
import { EVAC_COLOR, EvacBeacon } from '../systems/Evac';
import { EventDirector } from '../systems/Events';
import { LEVEL_EVAC_HOLD, LEVEL_EVENT_INTERVAL, LEVEL_EVENT_START, levelScaling } from '../systems/Levels';
import { applyDifficultyTier, computeMutationModifiers, creditMultiplier, type MutationId, type MutationModifiers } from '../systems/Mutations';
import { itemBonuses, itemWorldEffects, itemAvailable, itemsForAct, type ItemBonuses } from '../systems/Items';
import { hitsSlopeEgg, difficultyOf, levelAt, type DifficultyTier, type LevelDef } from '../systems/Levels';
import { Spawner, waveParams } from '../systems/Spawner';
import { SpatialHash } from '../systems/SpatialHash';
import { Storm } from '../systems/Storm';
import { activeSynergies } from '../systems/Synergies';
import { GenericWeapon } from '../weapons/catalog/GenericWeapon';
import { baseWeaponOf, CATALOG_MAP, weaponDefOf, type EvolutionDef } from '../weapons/registry';
import type { Weapon, WeaponId } from '../weapons/Weapon';
import { CONFIG, levelXpMul, startWeaponBonusLevels, startWeaponMeleeBonus } from './config';
import { distSq, randInt, randRange, removeWhere, TAU, type Vec2 } from './math';
import type { Ally } from './Ally';

/** 公共静态谓词：避免每子步 removeWhere 重复创建匿名闭包 */
const isDeadEntity = (x: { dead: boolean }): boolean => x.dead;
const isLifeExpired = (x: { life: number }): boolean => x.life <= 0;
const isTimeExpired = (x: { time: number }): boolean => x.time <= 0;

// v1.8.0：界面只读快照，确认时交回同一份，旧弹窗不能操作另一局的武器
type ArmoryWeapon = Readonly<{ id: WeaponId; name: string; level: number }>;
export interface ArmoryOffer {
  readonly current: ArmoryWeapon;
  readonly next: ArmoryWeapon;
}

// v1.8.0：在横幅合并或被后续子步替换前交给界面，阅读计时只属于界面。
export interface BattleResult {
  readonly who: string;
  readonly line: string;
  readonly color: string;
  readonly duration: number;
}

/** 无线电呼叫字幕（波次、Boss 等），HUD 以打字机效果逐字显示 */
export interface Banner {
  /** 呼叫方标签，如「避难所呼叫」 */
  who: string;
  /** 字幕正文 */
  line: string;
  color: string;
  /** 可选的屏幕警报横幅文字（Boss 等重大事件） */
  warn?: string;
  /** v1.8.0：站位指令保留到关门，最终击破和撤离指令连续播完 */
  stage?: 'gate' | 'cleared' | 'evac';
  // v1.8.0：首招与击破可以同屏，读完再接最近的普通消息
  cue?: 'lesson' | 'arrival' | 'defeat' | 'order';
  holdUntil?: number;
  result?: BattleResult;
  next?: Banner;
  time: number;
  duration: number;
}

// v1.8.0：击破正文的最短展示时间，不延迟另一位关主的首招
const DEFEAT_SECONDS = 1.5;
/** 敌人之间的分离力度 */
const SEPARATION = 9;
/** 玩家死亡后到进入结算前的演出时长 */
const DEATH_DURATION = 1.8;
/** 单只 Boss 召唤的小怪数量 */
const BOSS_SUMMON_COUNT = 10;
/** 连杀窗口（秒）：这么久没新击杀就连杀清零 */
const COMBO_WINDOW = 2.2;
/** 连杀里程碑：到达时飘字 + 震屏 */
const COMBO_MILESTONES: ReadonlySet<number> = new Set([10, 25, 50, 100, 150, 200, 300, 500]);
/** 大额经验拆分成多颗宝石时，单颗的最大值 */
const MAX_GEM_VALUE = 25;
/** 敌方子弹颜色：白芯 + 酸绿光晕，与玩家投射物区分 */
export const ENEMY_SHOT_COLOR = '#c8f08a';
/** 场上水洼上限，超出时挤掉最旧的 */
const MAX_PUDDLES = 24;
/** 第二 Boss 死亡时宝石圈的颗数 */
const BOSS_GEM_RING = 18;
/** 查询半径超过该值时不走网格，直接线性遍历（大半径要扫上百个格子，反而更慢） */
const LINEAR_QUERY_RADIUS = 250;
/** v1.2.0 Boss 分火：Boss 离玩家不超过此距离时，直射/召唤/炮台每隔一次查询优先打 Boss；玩家身边此范围内有其它敌人时让位自保 */
const BOSS_FOCUS_RANGE = 220;
const BOSS_SELF_DEFEND_RANGE = 64;
/** Boss 分火交替频率（Hz）：取非整数避免与武器冷却共振 */
const BOSS_FOCUS_HZ = 2.7;
/** nearestEnemies 用插入法维护前 k 个的上限，超过则退回全量排序 */
const TOP_K_MAX = 8;
/**
 * v1.7.7 分火：每个「已有盯梢」折算成的距离代价（像素平方）。
 * 候选到查询点的距离差小于它时，后来者才会改选没人打的敌人；差得远仍然选最近的。
 */
const FOCUS_PENALTY = 260 * 260;
/** 投射物目标丢失后的重新索敌半径 */
const RETARGET_RANGE = 320;
/** 粒子视口剔除的额外边距（与 Renderer 的剔除边距一致，覆盖震屏偏移） */
const PARTICLE_VIEW_MARGIN = 80;
/** v1.3 出身幕开局的 homeLine 广播排在开局呼叫（Spawner 第 0 波，5 秒）之后 */
const HOME_LINE_AT = 5.3;

/** 冰蛞蝓死后留下的减速水洼 */
export interface Puddle {
  x: number;
  y: number;
  readonly radius: number;
  readonly slowMul: number;
  /** 蛛网外观（织网者）；false 为冰水洼 */
  readonly web: boolean;
  life: number;
  readonly maxLife: number;
}

/** 延时爆炸（爆炸词缀精英的遗爆）：预警结束后对玩家结算范围伤害 */
export interface PendingBlast {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly damage: number;
  readonly color: string;
  time: number;
  readonly maxTime: number;
}

/** 烬之母产下的卵：孵化倒计时结束后孵出余烬虫 */
export interface Egg extends BossProp {
  readonly x: number;
  readonly y: number;
  time: number;
  readonly maxTime: number;
  dead: boolean;
}

// v1.8.0：封条永久记录，临时失效按当前局面计算。抽选、补位和复制名单看到同一批排除项
class UpgradeExclusions {
  private readonly sealed = new Set<string>();

  constructor(private readonly rewards: RewardState) {}

  add(key: string): this { this.sealed.add(key); return this; }

  has(key: string): boolean {
    return this.sealed.has(key) || this.rewards.unavailable(key);
  }

  *[Symbol.iterator](): IterableIterator<string> {
    yield* this.sealed;
    for (const id of REWARD_BY_ID.keys()) {
      const key = 'reward:' + id;
      if (!this.sealed.has(key) && this.rewards.unavailable(key)) yield key;
    }
  }

  get size(): number {
    let count = 0;
    for (const _key of this) count++;
    return count;
  }
}

/**
 * 一局游戏的全部运行时状态与模拟逻辑。
 * 每次开新局都创建新的 World，天然保证状态干净。
 */
export class World {
  // v1.8.0：每次位移落地即按当时的女爵指令记录站位，早于技能伤害和通关锁定
  readonly player = new Player(() => this.contract.trackRing(this, this.stormGate));
  readonly enemies: Enemy[] = [];
  readonly projectiles: Projectile[] = [];
  /** 敌方投射物（荆棘炮的子弹） */
  readonly enemyProjectiles: EnemyBullet[] = [];
  readonly gems: Gem[] = [];
  readonly chests: Chest[] = [];
  readonly puddles: Puddle[] = [];
  readonly blasts: PendingBlast[] = [];
  readonly eggs: Egg[] = [];
  readonly weapons: Weapon[] = [];
  // v1.8.0：离场武器的待爆和分裂弹仍按原时钟结算，不占武器栏
  private readonly inFlight: GenericWeapon[] = [];

  /** 本局结束时是否已停用武器（只做一次） */
  private weaponsDeactivated = false;

  /** 连杀计数（爽感反馈）：COMBO_WINDOW 秒内没有新击杀就清零 */
  combo = 0;
  comboTimer = 0;
  /** 连杀数字的弹跳量（0~1，新击杀时置 1 后衰减） */
  comboPop = 0;
  /** 本局最高连杀（结算展示用） */
  bestCombo = 0;

  readonly particles = new ParticleSystem(CONFIG.render.maxParticles);
  readonly texts = new FloatingTexts(CONFIG.render.maxFloatTexts);
  readonly camera = new Camera();
  readonly enemyGrid = new SpatialHash<Enemy>(64);
  readonly spawner = new Spawner();
  /** 波次事件（血月潮 / 精英突袭 / 补给空投 / 军械挑战） */
  readonly events = new EventDirector();
  /** 章节进度（每 5 分钟一章，升级池按章主推加权） */
  readonly chapters = new ChapterTracker();
  /** 风暴收缩圈（烬环）：收缩节拍受异变影响，在构造函数中创建 */
  readonly storm: Storm;
  /** 本局启用的异变（只影响本局，不写存档） */
  readonly mutations: readonly MutationId[];
  // v1.8.0：吸血额度属于本局，不随换装、道具刷新和下一次血月潮重置
  readonly bloodMoonDrain: BloodMoonDrain | null;
  /** 本局难度修正层（异变乘区汇总，敌人生成 / 刷怪 / 烬环统一读这里） */
  /** 本局难度汇总（关卡 / 难度档 / 异变 + v1.2 道具的世界侧乘区，后者由 refreshItemMods 重新叠入） */
  difficulty;
  /** v1.1.0 关卡（0 起）与难度档 */
  levelIndex = 0;
  difficultyTier: DifficultyTier = 0;
  get level(): LevelDef {
    return levelAt(this.levelIndex);
  }
  /** 军械挑战奖励：剩余几次升级必含 1 张强化金卡（Upgrades.rollUpgrades 消耗） */
  challengeBoostRemaining = 0;
  /** 本局随机合约（只影响本局，不写存档） */
  readonly contract: ContractTracker;
  /**
   * 撤离阶段：击败本关全部关主后部署信标（evac 非空）→ 坚守 → evacuated 置位，
   * 演出 outroTimer 秒后 isOver 为真，由 Game 走与死亡相同的 gameover 流转。
   */
  evac: EvacBeacon | null = null;
  /** 本局已撤离成功（胜利） */
  evacuated = false;
  /** 生物附带的纯表现粒子（扬尘、引信火花） */
  private readonly creatureFx = new CreatureFx();

  /** 本局已进行的游戏时间（不含暂停/升级） */
  time = 0;
  kills = 0;
  /** 本局击杀的精英数（普通精英 + 词缀精英，合约「精英猎手」读取） */
  eliteKills = 0;
  /** 顿帧剩余时间：大于 0 时冻结模拟，强化打击感 */
  hitstop = 0;
  banner: Banner | null = null;
  onBattleResult?: (result: BattleResult) => void;
  /** v1.3 出身幕开局：homeLine 广播的倒计时；null = 本局不播（不在出身幕出勤，或已播过） */
  private homeLineDelay: number | null = null;
  /** v1.3 出身幕开局送出的那件本幕普通道具（名字，用于浮字提示） */
  private homeGiftName = '';
  // v1.8.0：按出场顺序维护存活关主，血条和分火优先看最后到场的那一位
  private readonly liveBosses: Enemy[] = [];
  boss: Enemy | null = null;

  bossesAlive(): readonly Enemy[] {
    return this.liveBosses;
  }

  /** 当前视口尺寸（CSS 像素），由 Game 在每帧同步，用于刷怪距离计算 */
  viewW = 1280;
  viewH = 720;
  /** 镜头缩放（手机 < 1），HUD 把世界坐标换算到屏幕时乘它 */
  viewZoom = 1;

  private deathTimer = 0;
  /** 撤离成功后到进入结算前的演出倒计时 */
  private outroTimer = 0;
  private readonly scratch: Enemy[] = [];
  private readonly allyScratch: Enemy[] = [];
  /** nearestEnemies 的候选缓冲与距离缓冲（top-k 插入用） */
  /** v1.7.7 分火：每帧开头清零，见 update */
  /** v1.7.7 分火：每个敌人当前被哪些单位盯着（随从 / 炮台 / 弹体），用于后来者让开 */
  private readonly focusOwners = new Map<Enemy, Set<object>>();
  private readonly nearScratch: Enemy[] = [];
  private readonly nearDist: number[] = [];
  /** 子步序号：投射物索敌候选池按子步失效 */
  private stepIndex = 0;
  private retargetStep = -1;
  private readonly retargetCache: Enemy[] = [];

  /** 本局击败的 Boss 数（结算 perBoss 用） */
  bossesKilled = 0;
  /** v1.0.8 成就：本局实际承受的伤害（护盾吸收的不算） */
  damageTaken = 0;
  /** 最后一次有效受伤的来源（结算页写死因用）：kind 与凶手名（烬环没有凶手） */
  lastHurt: { kind: 'contact' | 'bullet' | 'blast' | 'zone' | 'storm'; by: string } | null = null;
  // v1.8.0：只定格真正阵亡的那一下。同一步稍后还可能解封技能、移除机关或切换关主。
  private fatal: { readonly skillReady: boolean; readonly healBlocked: boolean; readonly farFrom?: string } | undefined;
  get fatalContext() { return this.fatal; }
  /** v1.0.8 成就：本局是否进化过武器 */
  evolvedThisRun = false;
  /** v1.0.8 流派偏好（出发前选；'free' = 不干预升级候选） */
  buildPref: BuildPref = 'free';
  /** v1.6 区域伤害上次响命中音的时刻（见 Combat.ts 的 ZONE_SFX_GAP） */
  zoneSfxAt = -1;
  /** 第 15 关已击破烬神，成功撤离才发额外信用点 */
  midChapterWon = false;

  /** 低功耗模式（多子步时由 main 置真）：分离每 2 步一次、粒子只推进寿命不运动 */
  lowPower = false;
  private separateTick = 0;

  /** 本局主角（v0.9） */
  readonly character: CharacterSpec;
  /** 主角技能系统 */
  readonly skill: SkillSystem;
  /** Boss 阶段/技能时间轴（v0.9） */
  readonly bosses = new BossSystem();
  /** 武器联动（v1.0） */
  readonly links = new LinkSystem();
  /** 升级奖励（v1.0：30 被动 + 消耗品 + 挑战） */
  readonly rewards = new RewardState(this);
  /** 消耗品/挑战的临时状态 */
  timeStopLeft = 0;
  airdropPending: { t: number; hp: number; xp: number; shield: number } | null = null;
  banishPending = false;
  readonly banished = new UpgradeExclusions(this.rewards);
  /** 折角地图：焦土 */
  emberPatches: { x: number; y: number; r: number; life: number; tick: number }[] = [];
  // ── 基地节点运行时（v1.0.4；等级从 player.base 读，局内不变） ──
  /** 经济类节点追加的信用点（不吃倍率） */
  baseBonus = 0;
  /** E1 口袋账册：本局击败过的 Boss 种类 */
  readonly bossKinds = new Set<string>();
  /** S7 纸壳替身 */
  decoy: { x: number; y: number; left: number } | null = null;
  /** v1.6.4 我方可被攻击的召唤物（炮台 / 宠物）：生成时登记（registerAlly），消失时注销（unregisterAlly） */
  readonly allies: Ally[] = [];
  decoyCd = 0;
  /** A2 冷灰步：灰印 */
  ashPatches: { x: number; y: number; r: number; life: number }[] = [];
  ashWalk = 0;
  /** A8 灰身 */
  ashLeft = 0;
  ashUsed = false;
  /** S4 安全线：限时护盾 */
  shieldTimed: { amount: number; left: number } | null = null;
  safeLineUsed = false;
  /** T5 维修蜂巢 */
  regenBee: { left: number; perSec: number } | null = null;
  /** S3 随身药格：剩余自动药贴 */
  autoPatch = 0;
  /** 本局升级次数（E5 / L4 / L8） */
  levelUpCount = 0;
  /** v1.2：不含道具的难度汇总（关卡 / 难度档 / 异变），道具乘区每次刷新都从它重新叠 */
  private baseDifficulty: MutationModifiers | null = null;
  /** v1.2：本局升级卡里「新武器」「道具」各出现过几次（前 4 次升级的保底读它） */
  newWeaponOffers = 0;
  itemOffers = 0;
  /** 上一次升级屏里出道具卡时的 levelUpCount（道具断档保护用）；-99 = 本局还没出过 */
  lastItemOfferAt = -99;
  /** v1.2.0 初始武器升阶保底（Codex 评审）：最近一次「发出初始武器升阶卡」的升级序号，按 2 手一个窗口检查 */
  startUpOfferHand = -1;
  /** v1.6 道具升阶保底：最近一次「发出已持有道具升级卡」的升级序号，按 HELD_ITEM_GAP 手一个窗口检查 */
  heldItemOfferHand = -99;
  chestCount = 0;
  firstEliteKilled = false;
  gateHealUsed = false;
  banishCount = 0;
  stretcherUsed = false;
  /** S8 临终礼炮清除数（结算页显示；每只 +4 信用点计入结算） */
  lastStandKills = 0;
  /** F7 试射票：临时试用武器（不占格） */
  trialWeapon: { id: WeaponId; left: number } | null = null;
  /** F9 遗物军械柜 */
  armoryUsed = false;
  private readonly openingWeaponLevel: number;
  private pendingArmory: { weapon: Weapon; offer: ArmoryOffer } | null = null;

  // v1.8.0：只在武器及等级仍与预览一致时接受选择，升级、进化或另一条途径拿到候选时作废
  get armoryOffer(): ArmoryOffer | null {
    const pending = this.pendingArmory;
    if (!pending || this.ended) return null;
    const { weapon, offer } = pending;
    return weapon === this.weapons[0] && weapon.level === offer.current.level && !this.ownsWeaponLine(offer.next.id)
      ? offer : null;
  }

  resolveArmory(offer: ArmoryOffer, accept: boolean): boolean {
    if (!this.pendingArmory || this.pendingArmory.offer !== offer) return false;
    const valid = this.armoryOffer === offer;
    this.pendingArmory = null;
    if (!valid || !accept) return valid;
    const next = weaponDefOf(offer.next.id).create();
    for (let i = 1; i < offer.next.level; i++) next.levelUp();
    this.removeWeapon(0, next);
    this.announce('遗物军械柜', `${offer.current.name} → ${offer.next.name}（传说）`, PALETTE.gold, 4, '换装');
    this.particles.ring(this.player.x, this.player.y, PALETTE.gold, 200, 0.7, 6);
    return true;
  }
  /** v1.0.5：每把武器开火后的后坐（0~1，每帧衰减），浮游炮绘制用 */
  weaponKick: number[] = [];

  /** 基地节点等级（未改装 = 0） */
  base(id: BaseNodeId): number {
    return this.player.base?.[id] ?? 0;
  }

  /** 开局 30 秒内的武器伤害乘区（F1 热机床） */
  get baseOpeningDamageMul(): number {
    const r = this.base('F1');
    return r > 0 && this.time < 30 ? 1 + 0.08 * r : 1;
  }

  /** 不含试用武器的武器数（占格判定） */
  get ownedWeaponCount(): number {
    return this.weapons.length - (this.trialWeapon ? 1 : 0);
  }

  /** 开局生效的基地效果 */
  private applyBaseOpening(): void {
    const rs = this.rewards;
    rs.rerolls += this.base('L2');
    if (this.base('T7') > 0) this.banishPending = true;
    if (this.base('S3') > 0) this.autoPatch = 1;
    if (this.base('A7') > 0) rs.extraOption = 1;
    // T3 缓存晶片：技能开局需充能 60%，每级 -20%（3 级 = 开局即可用）
    const sk = this.skill.spec.skill;
    this.skill.state.cooldownLeft = sk.cooldown * Math.max(0, 0.6 - 0.2 * this.base('T3'));
    // F7 试射票：随机稀有武器试用
    const f7 = this.base('F7');
    if (f7 > 0) {
      const cand = [...CATALOG_MAP.values()].filter((c) => c.rarity === 'rare' && !this.ownsWeaponLine(c.id as WeaponId));
      const pick = cand[Math.floor(Math.random() * cand.length)];
      if (pick) {
        this.weapons.push(weaponDefOf(pick.id as WeaponId).create());
        this.trialWeapon = { id: pick.id as WeaponId, left: 12 + 6 * f7 };
        this.refreshSynergies();
        // v1.8.0：用实际试用时长，和基地共用武器格说明。
        this.announce('试射票', `试用 ${pick.name}（${trialWeaponNote(this.trialWeapon.left)}）`, PALETTE.gold, 3);
      }
    }
    // F9 遗物军械柜：碰到脚边的柜子再给出候选
    if (this.base('F9') > 0) this.spawnArmory(this.player.x + 70, this.player.y);
  }

  private spawnArmory(x: number, y: number): void {
    const c = new Chest(x, y, false);
    c.armory = true;
    this.chests.push(c);
  }

  // v1.8.0：到期、换装、进化先让旧武器释放占用和随从，已出膛的弹由世界继续推进
  private removeWeapon(index: number, replacement?: Weapon): void {
    const old = this.weapons[index];
    if (!old) return;
    old.deactivate(this);
    if (this.trialWeapon?.id === old.id) {
      if (replacement) this.trialWeapon.id = replacement.id;
      else this.trialWeapon = null;
    }
    if (replacement) this.weapons[index] = replacement;
    else this.weapons.splice(index, 1);
    if (old instanceof GenericWeapon) this.registerInFlight(old);
    this.refreshSynergies();
  }

  // v1.8.0：离场时或在途弹命中后都可能有待结算效果，同一把武器每步只推进一次
  registerInFlight(weapon: GenericWeapon): void {
    if (!weapon.hasInFlight || this.weapons.includes(weapon) || this.inFlight.includes(weapon)) return;
    this.inFlight.push(weapon);
  }

  // v1.8.0：仅借出当前队列，离场后的攻击由战斗子步推进，画面只看尚存的区域。
  inFlightWeapons(): readonly GenericWeapon[] {
    return this.inFlight;
  }

  // v1.8.0：在途弹也能留下有效地面场，两个队列互斥，命中任意一个区域即可
  hasGroundZoneAt(x: number, y: number): boolean {
    for (const w of this.weapons) if (w instanceof GenericWeapon && w.hasGroundZoneAt(x, y)) return true;
    for (const w of this.inFlight) if (w.hasGroundZoneAt(x, y)) return true;
    return false;
  }

  /** 试用武器到点回收 */
  private expireTrialWeapon(): void {
    const t = this.trialWeapon;
    if (!t) return;
    const i = this.weapons.findIndex((w) => w.id === t.id);
    if (i >= 0) {
      const name = weaponDefOf(t.id).name;
      this.removeWeapon(i);
      this.announce('试射票', `${name} 试用结束`, PALETTE.steel, 2);
    } else this.trialWeapon = null;
  }

  /** Boss 登场（BossSystem.register 调用）：F4 醒炉钟 / S5 遮风墙 / T8 热插拔 */
  onBossArrive(): void {
    const p = this.player;
    if (this.base('F4') > 0) {
      // v1.8.0：初武只走整轮冷却接口，持续型不会被写入无效字段
      this.weapons[0]?.readyNow();
    }
    const s5 = this.base('S5');
    if (s5 > 0) {
      const fl = Math.hypot(p.facing.x, p.facing.y) || 1;
      this.walls.push({ x: p.x - (p.facing.x / fl) * 46, y: p.y - (p.facing.y / fl) * 46, w: 120, life: 3 + s5, max: 3 + s5 });
      this.announce('遮风墙', '身后立起挡弹板', PALETTE.steel, 2);
    }
    if (this.base('T8') > 0 && this.skill.state.cooldownLeft > 0) {
      this.skill.state.cooldownLeft = 0;
      this.announce('热插拔', '主动技能已就绪', '#83C9BC', 2);
    }
  }

  /** Boss 倒下（Combat.killEnemy 调用）：T5 维修蜂 / E1 记账 */
  onBossKilled(enemy: Enemy): void {
    // v1.8.0：先补选存活关主，连锁伤害可能在同一步里击倒下一位
    removeWhere(this.liveBosses, isDeadEntity);
    this.boss = this.liveBosses.at(-1) ?? null;
    this.bosses.unregister(enemy, this);
    this.bossKinds.add(enemy.def.kind);
    this.bossesKilled++;
    const god = this.level.id === 'l15' && enemy.def.kind === 'embergod';
    if (god) this.midChapterWon = true;

    // v1.8.0：击破全部关主就通关；只有实际部署成功，才接着播守圈指令
    const cleared = this.bossesKilled === this.level.bosses.length && !this.boss;
    // v1.8.0：技能可在战斗子步前通关，机关注销后按击破落点锁定守圈人，不能等到下次移动
    if (cleared && this.contract.id === 'ringKeeper') this.contract.update(this);
    const deployed = cleared && this.deployEvac(enemy.x, enemy.y);
    const line = god ? '烬神倒了，瓷宫的水闸露出来了。' : `${enemy.def.name}已击破。`;
    // v1.8.0：同屏的登场故事已经点明剩下的关主
    const teaching = this.banner?.cue === 'lesson' && this.banner.time < LESSON_SECONDS;
    const next = this.boss && !teaching ? `还剩${this.boss.def.name}。` : '';
    this.announce('幸存者回报', line + next, PALETTE.gold, deployed ? 2 : 4, cleared ? '关主已清' : undefined, deployed ? 'cleared' : undefined, 'defeat', line);

    const t5 = this.base('T5');
    if (t5 > 0) this.regenBee = { left: 4, perSec: t5 };
  }

  /** 每帧推进的基地效果 */
  private updateBasePerFrame(dt: number): void {
    const p = this.player;
    const rs = this.rewards;
    // A1 感烬触须 / A5 情绪灯：拾取距离
    p.pickupRange = CONFIG.player.pickupRange * p.mods.pickupMul + 6 * this.base('A1') + (p.hp < p.maxHp * 0.5 ? 10 * this.base('A5') : 0);
    // S4 安全线：第一次低于 20% 给限时护盾
    if (!this.safeLineUsed && this.base('S4') > 0 && p.hp > 0 && p.hp < p.maxHp * 0.2) {
      this.safeLineUsed = true;
      const amt = 4 * this.base('S4');
      p.shield = (p.shield ?? 0) + amt;
      this.shieldTimed = { amount: amt, left: 5 };
      this.texts.add(p.x, p.y - 40, `安全线 +${amt} 盾`, PALETTE.steel, 13);
    }
    if (this.shieldTimed) {
      this.shieldTimed.left -= dt;
      if (this.shieldTimed.left <= 0) {
        p.shield = Math.max(0, (p.shield ?? 0) - this.shieldTimed.amount);
        this.shieldTimed = null;
      }
    }
    // T5 维修蜂
    if (this.regenBee) {
      // 维修蜂属于再生类回血：受伤后 3 秒内不生效，计时同步暂停（否则每次 Boss 后的蜂都会在受击中被白白消耗）
      if (!p.regenHeld) {
        this.regenBee.left -= dt;
        p.heal(this.regenBee.perSec * dt);
      }
      if (this.regenBee.left <= 0) this.regenBee = null;
    }
    // A8 灰身：首次低于 10%（先于药贴判定，否则药贴会把血线拉回去）
    if (!this.ashUsed && this.base('A8') > 0 && p.hp > 0 && p.hp < p.maxHp * 0.1) {
      this.ashUsed = true;
      this.ashLeft = 3;
      this.announce('灰身', '化为灰影——3 秒内不攻击、不受伤', '#cfd6dc', 2.5);
    }
    // S3 随身药格
    if (this.autoPatch > 0 && p.hp > 0 && p.hp < p.maxHp * 0.4) {
      this.autoPatch--;
      // v1.8.0：只报实收，保留原来的消耗次数。
      const healed = p.heal(18);
      if (healed > 0) this.texts.add(p.x, p.y - 40, `随身药格 ${healAmount(healed)}`, PALETTE.heal, 13);
    }
    // A2 冷灰步
    const a2 = this.base('A2');
    if (a2 > 0 && p.moving) {
      this.ashWalk += p.speed * p.moveMul * dt;
      if (this.ashWalk >= 240) {
        this.ashWalk -= 240;
        if (this.ashPatches.length < 6) this.ashPatches.push({ x: p.x, y: p.y, r: 26, life: 2 });
      }
    }
    for (let i = this.ashPatches.length - 1; i >= 0; i--) {
      const z = this.ashPatches[i];
      if (!z) continue;
      z.life -= dt;
      if (z.life <= 0) { this.ashPatches.splice(i, 1); continue; }
      const e = this.enemiesNear(z.x, z.y, z.r, this.scratch).find((o) => !o.dead && !o.def.isBoss);
      if (e) {
        e.chillTime = Math.max(e.chillTime, 2);
        e.chillMul = Math.min(e.chillMul, 1 - 0.15 * a2);
        this.particles.burst(z.x, z.y, '#9aa3a8', 6, 90, { kind: 'dot', life: 0.4, size: 2 });
        this.ashPatches.splice(i, 1);
      }
    }
    // S7 纸壳替身
    this.decoyCd = Math.max(0, this.decoyCd - dt);
    if (this.decoy) {
      this.decoy.left -= dt;
      if (this.decoy.left <= 0) this.decoy = null;
    }
    if (this.ashLeft > 0) {
      this.ashLeft = Math.max(0, this.ashLeft - dt);
      if (this.ashLeft <= 0) this.announce('灰身', '灰影散去', '#cfd6dc', 1.5);
    }
    // 浮游炮后坐衰减
    for (let i = 0; i < this.weaponKick.length; i++) { const k = this.weaponKick[i]; if (k !== undefined && k > 0) this.weaponKick[i] = Math.max(0, k - dt * 6); }
    // F7 试用武器计时
    if (this.trialWeapon) {
      this.trialWeapon.left -= dt;
      if (this.trialWeapon.left <= 0) this.expireTrialWeapon();
    }
    void rs;
  }
  /** 挡弹板 */
  readonly walls: { x: number; y: number; w: number; life: number; max: number }[] = [];
  /** 静电围裙放电请求（Combat 消费） */
  /** v1.0 Boss 场景物（BossProps.ts 推进） */
  foldWalls: import('../systems/BossProps').FoldWall[] = [];
  tracePrints: import('../systems/BossProps').TracePrint[] = [];
  coverBoards: import('../systems/BossProps').CoverBoard[] = [];
  exposure: BossProp & { angle: number; t: number; tick: number; left: number } | null = null;
  stormGate: import('../systems/BossProps').StormGate | null = null;
  weftLines: import('../systems/BossProps').WeftLine[] = [];
  weftHook: { line: import('../systems/BossProps').WeftLine | null; left: number } = { line: null, left: 0 };
  duty: BossProp & { left: number; allow: number; walked: number; lastX: number; lastY: number } | null = null;
  mintSeals: import('../systems/BossProps').MintSeal[] = [];
  sealPuzzle: BossProp & { order: number[]; progress: number; left: number } | null = null;
  sealSpots: import('../systems/BossProps').SealSpot[] = [];
  jaws: import('../systems/BossProps').Jaw[] = [];
  // v1.8.0：拾迹螟待落的脚印按施法关主剩余时间取样
  traceQueue: (BossProp & { left: number })[] = [];
  /** 最近一次触发的联动（HUD 播报用，1 帧） */
  lastLink: { def: LinkDef } | null = null;

  constructor(
    readonly audio: SoundFx,
    mutations: readonly MutationId[] = [],
    base?: Readonly<BaseLevels>,
    contract: ContractId = rollContract(),
    characterId: string = DEFAULT_CHARACTER_ID,
    run: { levelIndex?: number; difficultyTier?: DifficultyTier } = {},
  ) {
    this.mutations = mutations;
    this.bloodMoonDrain = mutations.includes('bloodMoon') ? new BloodMoonDrain() : null;
    this.levelIndex = run.levelIndex ?? 0;
    this.difficultyTier = run.difficultyTier ?? 0;
    this.contract = new ContractTracker(contract);
    this.difficulty = applyDifficultyTier(computeMutationModifiers(mutations), difficultyOf(this.difficultyTier).mods);
    // v1.1.1：关卡规则修正（冲锋加速 / 厚甲 / 精英频发…）+ 关卡序号成长，都与难度档、异变叠乘
    this.difficulty = applyDifficultyTier(applyDifficultyTier(this.difficulty, this.level.mods), levelScaling(this.levelIndex));
    this.events.configure(LEVEL_EVENT_START, LEVEL_EVENT_INTERVAL);
    this.storm = new Storm(CONFIG.storm.shrinkInterval * (this.difficulty.stormShrinkMul ?? 1));
    this.character = CHARACTER_BY_ID.get(characterId) ?? CHARACTER_BY_ID.get(DEFAULT_CHARACTER_ID)!;
    // v1.8.0：在道具快照前将角色倍率并入拾取经验，之后刷新道具也只乘一次
    const xp = this.character.mods.xp;
    if (xp !== undefined) this.difficulty = applyDifficultyTier(this.difficulty, { xpGainMul: xp });
    this.skill = new SkillSystem(this.character);
    // v1.2.0 流派偏好默认 = 角色擅长流派（异变屏可改，main.startRun 会用玩家选择覆盖）
    this.buildPref = this.character.affinity;
    this.baseDifficulty = { ...this.difficulty }; // v1.2：道具的世界侧乘区在它之上叠
    this.player.mutation = this.difficulty;
    this.player.character = this.character;
    // 基地改装等级在开局时快照，局内不再变化
    this.player.base = base ? { ...base } : null;
    this.player.recalcStats();
    this.addWeapon(this.character.startWeapon);
    // v1.6 越级出征补给：高关卡的敌人更厚，初始武器按关卡序号先升几级（环绕 / 光环开局不再 60 秒 0 击杀）
    const supply = startWeaponBonusLevels(this.levelIndex) + startWeaponMeleeBonus(this.levelIndex, this.character.startWeapon);
    for (let i = supply; i > 0; i--) this.getWeapon(this.character.startWeapon)?.levelUp();
    // v1.8.0：只继承初武实际拿到的越级补给，不复制后续升级
    this.openingWeaponLevel = this.weapons[0]!.level;
    // 异变「远程潮/铁雨」：把远程权重增量交给 Spawner
    this.spawner.rangedAdd = this.difficulty.rangedEnemyChanceAdd ?? 0;
    // v1.8.0：关卡与难度的混编增量不并入协议权重，保留原来的出怪强度
    this.spawner.eliteCharge = difficultyOf(this.difficultyTier).eliteCharge;
    this.spawner.level = this.level;
    // 关卡主推：替换章节主推（升级池只读 chapters.current）
    const lv = this.level;
    this.chapters.override = { name: lv.name, short: lv.name.slice(0, 2), color: lv.color, sub: lv.sub, weapons: lv.weapons, passives: lv.passives, armoryBonus: 0 };
    // 仅按当前关敌人池 + 本关 Boss + 主角异步预载图片（0 张同步离屏画布）
    const enemyKinds = ['swarmer' as const, ...lv.enemies.map((e) => e.kind)];
    const bossKinds = lv.bosses.map((idx) => BOSSES[idx]?.kind).filter((k): k is NonNullable<typeof k> => !!k);
    preloadLevelSprites(enemyKinds, bossKinds);
    preloadHeroSprite(this.character.id);
    this.applyBaseOpening();
    this.applyHomeActOpening();
  }

  /**
   * v1.3 出身幕开局：角色在这一幕出勤（homeAct = 本关所属幕）时，送一件本幕的普通道具（稀有度 1），
   * 并在开局呼叫播完后播一句 homeLine。在别的幕出勤不触发。
   */
  private applyHomeActOpening(): void {
    if (this.character.homeAct !== this.level.act) return;
    // v1.8.0：开局赠品同样不能送满掉率的钥匙。
    const gifts = itemsForAct(this.level.act, true).filter((d) => d.rarity === 1 && itemAvailable(d, this.difficulty.chestChanceMul));
    const gift = gifts.length ? gifts[randInt(0, gifts.length - 1)] : undefined;
    if (gift && this.addItem(gift.id)) this.homeGiftName = gift.name;
    this.homeLineDelay = HOME_LINE_AT;
  }

  /** 本局结算信用点倍率（每个异变 +25%，Phase G 信用点系统读取） */
  get creditMul(): number {
    return creditMultiplier(this.mutations) * difficultyOf(this.difficultyTier).creditMul;
  }

  /** 撤离信用点倍率：撤离成功 ×2，否则 ×1 */
  get evacMul(): number {
    return this.evacuated ? CONFIG.evac.creditMul : 1;
  }

  /**
   * v1.8.0：对局部分按 BaseTree.computeRunCredits 计算，另加挑战与基地奖励。
   * 第 15 关击破烬神并成功撤离的有效局，另加 180 及 E7 每级 80，不再乘撤离倍率。
   */
  get runCredits(): number {
    const greedy = this.character.passiveKey === 'greedy' ? 1.2 : 1;
    const valid = this.time >= CONFIG.credits.validSeconds || this.kills >= CONFIG.credits.validKills;
    const mid = this.midChapterWon && this.evacuated && valid ? 180 + 80 * this.base('E7') : 0;
    // 经济类节点追加（不吃倍率）：E1 不同 Boss 记账 / L7 没用重掷 / 局内追加
    const e1 = 6 * this.base('E1') * this.bossKinds.size;
    const l7 = valid && this.base('L7') > 0 && this.rewards.rerollsUsed === 0 ? 25 * this.base('L7') : 0;
    return computeRunCredits(this.player.totalXp, this.creditMul * (this.difficulty.creditMul ?? 1) * greedy, this.time, this.contract.bonus, this.evacMul) + mid + this.rewards.pactCredits + e1 + l7 + this.baseBonus;
  }

  /** 撤离阶段刷怪强度倍率（信标部署后、撤离成功前为 1.5，Spawner 读取） */
  get evacSpawnMul(): number {
    return this.evac && !this.evacuated ? CONFIG.evac.spawnMul : 1;
  }

  /** 本局已结束（死亡或撤离成功），之后不再推进时间、不再升级/暂停 */
  get ended(): boolean {
    return this.player.dead || this.evacuated;
  }

  /** 死亡 / 撤离成功的演出结束，可以进入结算 */
  get isOver(): boolean {
    return (this.player.dead && this.deathTimer <= 0) || (this.evacuated && this.outroTimer <= 0);
  }

  // ───────────────────────── 武器 ─────────────────────────

  getWeapon(id: WeaponId): Weapon | undefined {
    return this.weapons.find((w) => w.id === id);
  }

  /** 是否已拥有该武器或其进化形态 */
  /** v1.2：把玩家身上的道具汇总成乘区；玩家侧进 Player.mods，世界侧叠到 difficulty 上 */
  refreshItemMods(): ItemBonuses {
    const b = itemBonuses(this.player.items);
    this.difficulty = applyDifficultyTier(this.baseDifficulty ?? this.difficulty, itemWorldEffects(b));
    this.player.mutation = this.difficulty;
    this.player.recalcStats();
    return b;
  }

  /** v1.2：获得 / 升级一件道具（已满级或未登记返回 false） */
  addItem(id: string): boolean {
    if (!this.player.upgradeItem(id)) return false;
    this.refreshItemMods();
    return true;
  }

  ownsWeaponLine(id: WeaponId): boolean {
    return this.weapons.some((w) => baseWeaponOf(w.id) === id);
  }

  addWeapon(id: WeaponId): void {
    if (this.ownsWeaponLine(id)) return;
    this.weapons.push(weaponDefOf(id).create());
    this.refreshSynergies();
  }

  /**
   * 武器栏变化后刷新构筑协同：新激活的协同写进玩家乘区，并给出横幅 + 特效提示。
   * 进化形态按基础武器归属，进化不会丢失已激活的协同。
   */
  refreshSynergies(): void {
    const { player } = this;
    // 联动：武器栏变化时刷新；新激活的播报
    const newLinks = this.links.refresh(this.weapons.map((w) => w.id));
    for (const l of newLinks) {
      this.texts.add(player.x, player.y - 60, `联动 · ${l.def.name}`, '#ffd878', 16);
      this.particles.ring(player.x, player.y, '#ffd878', 140, 0.5, 4);
    }
    const before = new Set(player.synergies.map((s) => s.id));
    player.synergies = activeSynergies(this);
    player.recalcStats();
    for (const s of player.synergies) {
      if (before.has(s.id)) continue;
      this.texts.add(player.x, player.y - 46, `协同激活 · ${s.name}`, s.color, 18);
      this.particles.ring(player.x, player.y, s.color, 160, 0.6, 4);
      this.particles.burst(player.x, player.y, s.color, 24, 260, { life: 0.6, size: 2.2 });
      this.announce('构筑协同', `${s.name}：${s.desc}`, s.color, 3.4, `协同 · ${s.name}`);
      this.camera.shake(0.15);
      this.audio.play('levelup');
    }
  }

  /** 击杀登记：推进连杀计数，里程碑给出飘字 + 震屏 */
  registerKill(): void {
    this.combo++;
    this.comboTimer = COMBO_WINDOW;
    this.comboPop = 1;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    if (COMBO_MILESTONES.has(this.combo)) {
      const { player } = this;
      this.texts.add(player.x, player.y - 34, `连杀 ×${this.combo}`, PALETTE.emberHot, 20);
      this.particles.ring(player.x, player.y, PALETTE.emberHot, 110, 0.4, 3);
      this.camera.shake(0.08);
    }
  }

  /** 进化：原武器原地替换为超形态（保持武器栏位置） */
  evolveWeapon(evo: EvolutionDef): void {
    const i = this.weapons.findIndex((w) => w.id === evo.from);
    if (i < 0) return;
    this.removeWeapon(i, weaponDefOf(evo.to).create());
    const { player } = this;
    const def = weaponDefOf(evo.to);
    // v1.8.0：两条进化路线共用卡面和成就的叫法。
    this.texts.add(player.x, player.y - 30, `武器进化 · ${def.name}`, PALETTE.gold, 20);
    this.particles.burst(player.x, player.y, PALETTE.gold, 50, 460, { life: 0.9, size: 2.6 });
    this.particles.ring(player.x, player.y, def.color, 220, 0.7, 5);
    this.camera.shake(0.3);
  }

  // ───────────────────────── 生成 ─────────────────────────

  /** 供测试脚本使用：按名字取敌人定义（游戏代码请直接用 ENEMY_DEFS） */
  enemyDefOf(kind: EnemyKind): EnemyDef {
    return ENEMY_DEFS[kind];
  }

  spawnEnemy(def: EnemyDef, x: number, y: number, hpMul: number, speedMul: number, affix?: EliteAffix): Enemy {
    // 异变的敌人生命/移速乘区在此统一乘入（零散/成群/精英/Boss/分裂/召唤都经过这里）
    const d = this.difficulty;
    // Boss 只吃 bossHpMul，不再重复叠乘 enemyHpMul；双 Boss 幕终关单只 ×0.75 避免 3 分钟内总血量过高
    const dualBossMul = def.isBoss && this.level.bosses.length >= 2 ? 0.75 : 1;
    const hpScale = def.isBoss ? hpMul * d.bossHpMul * dualBossMul : hpMul * d.enemyHpMul;
    const e = new Enemy(def, x, y, hpScale, speedMul * d.enemySpeedMul, affix);
    if (d.enemyKnockResistAdd !== 0) e.knockResistAdd = d.enemyKnockResistAdd; // v1.2：道具可以降低敌人的击退抗性（负值）
    // T6 校验灯：精英一出现就被标记
    const t6 = this.base('T6');
    if (affix && !def.isBoss && t6 > 0) { e.marked = 3 * t6; e.markBonus = 0.2; }
    this.enemies.push(e);
    if (e.isBoss) {
      this.liveBosses.push(e);
      this.boss = e;
    }
    return e;
  }

  /** 场上敌人（含待孵化的卵）是否已达上限：分裂体/召唤物都要受它约束 */
  get enemiesFull(): boolean {
    return this.enemies.length + this.eggs.length >= CONFIG.waves.maxEnemies;
  }

  /** 掉落经验：大额拆成多颗，超出上限时合并进最早的宝石 */
  dropXp(x: number, y: number, total: number): void {
    let remaining = total;
    const e3 = this.base('E3');
    while (remaining > 0) {
      let value = Math.min(remaining, MAX_GEM_VALUE);
      remaining -= value;
      // E3 分拣盘：每 20 枚击杀经验里的最后一枚 +r
      this.gemDropCount = (this.gemDropCount + 1) % 20;
      if (e3 > 0 && this.gemDropCount === 0) value += e3;
      this.pushGem(x, y, value);
    }
  }
  private gemDropCount = 0;

  /** 在 (x, y) 周围炸出一圈宝石（Boss 掉落 / 补给宝石雨），总经验平分到每颗 */
  dropGemRing(x: number, y: number, total: number, count: number = BOSS_GEM_RING): void {
    const value = Math.max(1, Math.round(total / count));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU;
      const g = this.pushGem(x + Math.cos(a) * 40, y + Math.sin(a) * 40, value);
      if (!g) continue;
      g.vx = Math.cos(a) * 420;
      g.vy = Math.sin(a) * 420;
    }
  }

  /** 新增一颗宝石；超出上限时合并进最早的宝石并返回 undefined */
  pushGem(x: number, y: number, value: number): Gem | undefined {
    if (this.gems.length >= CONFIG.gem.maxCount) {
      const oldest = this.gems[0];
      if (oldest) {
        oldest.value += value;
        return undefined;
      }
    }
    const g = new Gem(x, y, value);
    this.gems.push(g);
    return g;
  }

  spawnChest(x: number, y: number, big = false): void {
    this.chests.push(new Chest(x, y, big));
  }

  /** 分裂者死亡：裂成派生小体，向两侧弹开；受场上数量上限约束 */
  splitEnemy(e: Enemy): void {
    const split = e.def.split;
    if (!split) return;
    const p = waveParams(Math.max(0, this.spawner.wave));
    for (let i = 0; i < split.count; i++) {
      if (this.enemiesFull) break;
      const a = e.angle + Math.PI / 2 + (i / split.count) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const c = this.spawnEnemy(split.child, e.x + ca * e.radius * 0.5, e.y + sa * e.radius * 0.5, p.hpMul, p.speedMul);
      c.vx = ca * 220;
      c.vy = sa * 220;
      // 跳过出生淡入，裂开即可见
      c.age = 0.25;
    }
  }

  /** 冰蛞蝓死亡：原地留下减速水洼 */
  addPuddle(x: number, y: number, puddle: PuddleProfile): void {
    if (this.puddles.length >= MAX_PUDDLES) this.puddles.shift();
    this.puddles.push({
      x,
      y,
      radius: puddle.radius,
      slowMul: puddle.slowMul,
      web: puddle.web === true,
      life: puddle.duration,
      maxLife: puddle.duration,
    });
  }

  /** 布置一次延时爆炸（预警 delay 秒后结算） */
  armBlast(x: number, y: number, radius: number, damage: number, delay: number, color: string): void {
    this.blasts.push({ x, y, radius, damage, color, time: delay, maxTime: delay });
  }

  announce(who: string, line: string, color: string, duration: number, warn?: string, stage?: Banner['stage'], cue?: Banner['cue'], resultLine?: string): void {
    // v1.8.0：只转交关门和击破的事实，不把后续故事或「还剩谁」缓存成结果。
    const result = resultLine ? { who, line: resultLine, color, duration: cue === 'defeat' && !stage ? DEFEAT_SECONDS : duration } : undefined;
    if (result) this.onBattleResult?.(result);
    // v1.8.0：波次、挑战和转阶段共用这里；关门或女爵死亡会先撤掉门再播结果
    if (this.banner?.stage === 'gate') {
      if (this.stormGate && !stage) return;
    } else if (this.banner?.stage && !this.evacuated) return;
    // v1.8.0：所有普通插播共用一处优先级，不能在同一子步把首招和故事一起冲掉
    const current = this.banner;
    const holdUntil = cue === 'lesson' ? LESSON_SECONDS : cue === 'defeat' ? DEFEAT_SECONDS : undefined;
    const incoming: Banner = { who, line, color, warn, time: 0, duration, stage, cue, holdUntil, result };
    if (!stage && !this.evacuated && current?.holdUntil && current.time < current.holdUntil) {
      if (!cue) {
        current.next = incoming;
        return;
      }
      // v1.8.0：技能可在登场前击破，武器和灼烧也可在登场后击破。两种顺序都让首招立即显示
      if ((current.cue === 'defeat' && cue === 'lesson') || (current.cue === 'lesson' && cue === 'defeat')) {
        const lesson = cue === 'lesson' ? incoming : current;
        const report = cue === 'defeat' ? incoming : current;
        lesson.result = report.result;
        lesson.line = report.line + lesson.line;
        lesson.holdUntil = Math.max(LESSON_SECONDS, lesson.time + DEFEAT_SECONDS);
        lesson.next ??= report.next;
        this.banner = lesson;
        return;
      }
    }
    this.banner = incoming;
  }

  // ───────────────────────── 查询 ─────────────────────────

  /**
   * 与圆 (x, y, r) 相交的存活敌人（精确判定）。
   * r > LINEAR_QUERY_RADIUS 时直接线性遍历本子步入网格的敌人（几百次 Map.get 不如扫一遍数组）；
   * 候选集合与网格查询相同，只有完全等距时的先后可能不同。
   */
  /** v1.2.0 Boss 分火开关（每两次查询选一次 Boss）与贴身检查用草稿数组 */
  private focusScratch: Enemy[] = [];

  enemiesNear(x: number, y: number, r: number, out: Enemy[]): Enemy[] {
    if (r > LINEAR_QUERY_RADIUS) {
      out.length = 0;
      for (const e of this.enemyGrid.all) if (this.inReach(e, x, y, r)) out.push(e);
      return out;
    }
    this.enemyGrid.query(x, y, r, out);
    // 内联过滤（原 removeWhere + 闭包每次查询都要分配）
    let w = 0;
    for (let i = 0; i < out.length; i++) {
      const e = out[i] as Enemy;
      if (this.inReach(e, x, y, r)) out[w++] = e;
    }
    out.length = w;
    return out;
  }

  /** 精确判定：存活、未虚化（虚化中的幻影不可被选中、不阻挡投射物）且与圆 (x, y, r) 相交 */
  private inReach(e: Enemy, x: number, y: number, r: number): boolean {
    if (!canHitEnemy(e)) return false;
    const rr = r + e.radius;
    return distSq(x, y, e.x, e.y) <= rr * rr;
  }

  /**
   * range 内距离最近的 count 个敌人，按距离升序写入 out。
   * count ≤ TOP_K_MAX 时用插入法维护前 k 个（距离只算一次），否则退回全量排序；
   * 等距时保持遍历顺序在前者优先，与原稳定排序一致。
   */
  nearestEnemies(x: number, y: number, range: number, count: number, out: Enemy[]): Enemy[] {
    return this.nearestEnemiesRaw(x, y, range, count, out);
  }

  /**
   * v1.7.7 分火：range 内「没人盯」的敌人里离 (x, y) 最近的那个；没有就返回 null。
   * 给随从 / 炮台用：发现自己和同伴扎堆时，优先去补没人管的位置。
   */
  nearestUnclaimed(x: number, y: number, range: number): Enemy | null {
    let best: Enemy | null = null;
    let bestD = Infinity;
    const rr = range * range;
    for (const e of this.enemies) {
      if (!this.inReach(e, x, y, range) || e.focus > 0) continue;
      const d = distSq(x, y, e.x, e.y);
      if (d < bestD && d <= rr) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  /**
   * v1.7.7 分火：登记「owner 现在盯着 e」。
   * 查询本身不算占用（武器每帧都可能查询），只有真正锁定 / 开始追打的才算，否则计数会被查询次数刷高。
   * 返回 true 表示这是一次新的占用。
   */
  claimFocus(owner: object, e: Enemy): boolean {
    let m = this.focusOwners.get(e);
    if (!m) {
      m = new Set();
      this.focusOwners.set(e, m);
    }
    if (m.has(owner)) return false;
    m.add(owner);
    e.focus = m.size;
    return true;
  }

  /** owner 不再盯着它（目标换了 / 单位消失） */
  releaseFocus(owner: object, e: Enemy): void {
    const m = this.focusOwners.get(e);
    if (!m || !m.delete(owner)) return;
    if (m.size === 0) this.focusOwners.delete(e);
    e.focus = m.size;
  }

  private nearestEnemiesRaw(x: number, y: number, range: number, count: number, out: Enemy[]): Enemy[] {
    const cand = this.enemiesNear(x, y, range, this.nearScratch);
    out.length = 0;
    if (count <= 0) return out;
    const dist = this.nearDist;
    if (count > TOP_K_MAX) {
      for (const e of cand) out.push(e);
      // v1.7.7 分火：排序键同样带上已有人盯梢的代价
      out.sort((a, b) => distSq(x, y, a.x, a.y) + a.focus * FOCUS_PENALTY - (distSq(x, y, b.x, b.y) + b.focus * FOCUS_PENALTY));
      if (out.length > count) out.length = count;
      return out;
    }
    if (cand.length > 0) {
      const b = this.bossFocus(x, y, range, undefined);
      if (b) {
        // Boss 置于首位，其余 count-1 个直接走 top-k 插入法，零临时数组与 sort 闭包分配
        out[0] = b;
        const limit = count - 1;
        let n = 0;
        if (limit > 0) {
          for (const e of cand) {
            if (e === b) continue;
            const d = distSq(x, y, e.x, e.y) + e.focus * FOCUS_PENALTY;
            if (n === limit && d >= (dist[n - 1] as number)) continue;
            let i = n < limit ? n++ : n - 1;
            while (i > 0 && (dist[i - 1] as number) > d) {
              dist[i] = dist[i - 1] as number;
              out[i + 1] = out[i] as Enemy;
              i--;
            }
            dist[i] = d;
            out[i + 1] = e;
          }
        }
        out.length = 1 + n;
        return out;
      }
    }
    let n = 0;
    for (const e of cand) {
      const d = distSq(x, y, e.x, e.y) + e.focus * FOCUS_PENALTY;
      if (n === count && d >= (dist[n - 1] as number)) continue;
      // 从尾部向前挪，找到插入位置（严格小于才前移，保持等距时的先来后到）
      let i = n < count ? n++ : n - 1;
      while (i > 0 && (dist[i - 1] as number) > d) {
        dist[i] = dist[i - 1] as number;
        out[i] = out[i - 1] as Enemy;
        i--;
      }
      dist[i] = d;
      out[i] = e;
    }
    out.length = n;
    return out;
  }

  /** range 内最近的敌人，可排除一组敌人（如已被穿透过的） */
  findNearestEnemy(x: number, y: number, range: number, exclude?: ReadonlySet<Enemy>): Enemy | null {
    return this.nearestIn(this.enemiesNear(x, y, range, this.scratch), x, y, range, exclude, false);
  }

  /**
   * 在候选列表中找 range 内最近者。checkReach=true 时候选未经精确筛选（投射物索敌缓存），
   * 这里补做与 enemiesNear 相同的判定。
   */
  /**
   * v1.2.0 Boss 分火（Codex 评审：成型构筑清上千杂兵却打不到 Boss——所有直射武器永远选最近的杂兵）。
   * Boss 存活、在 (x,y) 的射程内且离玩家 ≤ BOSS_FOCUS_RANGE 时，每隔一次查询把 Boss 作为首选目标；
   * 玩家 BOSS_SELF_DEFEND_RANGE 内有贴身威胁时让位自保。只影响「选谁打」，不恢复弹体追踪。
   */
  private bossFocus(x: number, y: number, range: number, exclude: ReadonlySet<Enemy> | undefined): Enemy | null {
    const b = this.boss;
    if (!b || b.dead || b.phased || exclude?.has(b)) return null;
    if (distSq(b.x, b.y, this.player.x, this.player.y) > BOSS_FOCUS_RANGE * BOSS_FOCUS_RANGE) return null;
    if (!this.inReach(b, x, y, range)) return null;
    const threat = this.enemiesNear(this.player.x, this.player.y, BOSS_SELF_DEFEND_RANGE, this.focusScratch);
    for (const e of threat) if (e !== b && !e.dead && !e.phased) return null;
    // 按时间窗口交替（约 0.37s 一换）而不是按查询次数：武器每帧都查询、只在冷却好时开火，按查询翻转会让分火比例被稀释
    return Math.floor(this.time * BOSS_FOCUS_HZ) % 2 === 0 ? b : null;
  }

  private nearestIn(
    cand: readonly Enemy[],
    x: number,
    y: number,
    range: number,
    exclude: ReadonlySet<Enemy> | undefined,
    checkReach: boolean,
    ignore?: Enemy,
  ): Enemy | null {
    if (!checkReach) {
      const b = this.bossFocus(x, y, range, exclude);
      if (b) return b;
    }
    let best: Enemy | null = null;
    let bestD = Infinity;
    for (const e of cand) {
      if (checkReach && !this.inReach(e, x, y, range)) continue;
      if (e === ignore || exclude?.has(e)) continue;
      // v1.7.7 分火：已被别的单位锁定的敌人加距离代价，后来者转向没人打的敌人（只有一个敌人时照旧集火）
      const d = distSq(x, y, e.x, e.y) + e.focus * FOCUS_PENALTY;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  /**
   * 投射物重新索敌的候选池：同一子步内只从网格全集筛一次"未虚化"的敌人，之后各投射物复用
   * （虚化状态只在 updateEnemies 中推进，投射物阶段内不变；死亡在使用时再判）。
   */
  private retargetPool(): readonly Enemy[] {
    if (this.retargetStep !== this.stepIndex) {
      this.retargetStep = this.stepIndex;
      const pool = this.retargetCache;
      pool.length = 0;
      for (const e of this.enemyGrid.all) if (!e.dead && !e.phased) pool.push(e);
    }
    return this.retargetCache;
  }

  // ───────────────────────── 模拟 ─────────────────────────

  update(dt: number, move: Vec2): void {
    this.particles.lowPower = this.lowPower;
    this.stepIndex++;
    this.camera.update(dt);
    // 连杀窗口：超时未再击杀则清零；数字弹跳量衰减
    if (!this.ended && this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
    this.comboPop = Math.max(0, this.comboPop - dt * 3);
    // 粒子按相机视野剔除：视野外的粒子只计寿命、不推进运动
    const vw = this.viewW / 2 + PARTICLE_VIEW_MARGIN;
    const vh = this.viewH / 2 + PARTICLE_VIEW_MARGIN;
    this.particles.setView(this.camera.x - vw, this.camera.y - vh, this.camera.x + vw, this.camera.y + vh);
    this.updateBanner(dt);
    // v1.3 出身幕开局：等开局的「避难所呼叫」（5 秒）播完，再播 homeLine 并提示班组留下的道具
    if (this.homeLineDelay !== null) {
      this.homeLineDelay -= dt;
      if (this.homeLineDelay <= 0) {
        this.homeLineDelay = null;
        const c = this.character;
        this.announce(c.name, c.homeLine, c.color, 4.5);
        if (this.homeGiftName) this.texts.add(this.player.x, this.player.y - 44, `班组留下的：${this.homeGiftName}`, PALETTE.gold, 13);
      }
    }

    // 顿帧：只让相机继续震动，其余全部冻结
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }

    if (this.ended) {
      // 本局结束的那一帧：停用所有武器（清掉弹体 / 火焰 / 电弧等残留，停止开火），再清空场上我方投射物与待爆物
      if (!this.weaponsDeactivated) {
        this.weaponsDeactivated = true;
        for (const w of this.weapons) w.deactivate(this);
        for (const w of this.inFlight) w.deactivate(this);
        this.inFlight.length = 0;
        this.allies.length = 0;
        this.projectiles.length = 0;
        this.blasts.length = 0;
      }
      // v1.8.0：死亡或撤离的子步已结算完毕，演出只推进表现，不能再触发灼烧、孵化和命中
      if (this.evacuated) this.outroTimer -= dt;
      else this.deathTimer -= dt;
      // v1.8.0：停摆中的弹幕在结算演出也不再移动
      if (this.timeStopLeft <= 0) for (const b of this.enemyProjectiles) b.update(dt);
      this.creatureFx.update(dt, this);
      this.particles.update(dt);
      this.texts.update(dt);
      removeWhere(this.enemyProjectiles, isDeadEntity);
      return;
    }

    // 异变「再生潮」：受伤的敌人每秒回复
    if (this.difficulty.enemyRegenAdd > 0) {
      const regen = this.difficulty.enemyRegenAdd;
      // Boss 免疫异变再生（否则百分比回血对 Boss 是 DPS 检查，后期数学上不可杀）
      for (const e of this.enemies) if (e.hp < e.maxHp && !e.dead && !e.def.isBoss) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * regen * dt);
    }
    this.time += dt;
    // 先推进烬环半径，本帧的刷怪/事件落点按最新边界钳制
    this.storm.update(dt, this);
    this.spawner.update(dt, this);
    this.events.update(dt, this);
    this.chapters.update(dt, this);
    this.player.moveMul = this.puddleSlowAt(this.player.x, this.player.y);
    // 主角被动的移速修正（击杀加速 / 狂怒 / 玻璃）
    const fm = this.skill.frameMods(this);
    this.player.moveMul *= fm.speedMul;
    if (this.player.slamSlowTime > 0) this.player.moveMul *= this.player.slamSlowMul;
    // v1.0.3：行军糖 / 轻装急送的移速乘区
    if (this.rewards.speedBuffLeft > 0) this.player.moveMul *= this.rewards.speedBuffMul;
    this.player.moveMul *= pactSpeedMul(this);
    // 技能 buff 的冷却/范围乘区：就地写入 mods（避免每子步 { ...player.mods } 浅拷贝 30+ 字段）
    this.player.mods.cooldownMul = this.player.baseCooldownMul * fm.cooldownMul * pactCooldownMul(this);
    this.player.mods.areaMul = this.player.baseAreaMul * fm.areaMul;
    this.player.update(dt, move);
    this.skill.update(dt, this);
    // v1.8.0：先结算已有的门，新指令从下一步才开始扣时，留足 2.4 秒
    if (this.stormGate) updateStormGates(this, dt);
    updateRewards(dt, this);
    // v1.8.0：含邮袋重放，敌弹与普通敌只走未停摆的时长。关主行动与技能共用慢钟，地面机关照常
    const frozen = this.timeStopLeft >= dt - 1e-9 ? dt : this.timeStopLeft;
    const enemyDt = dt - frozen;
    const bossDt = dt - frozen * 0.3;
    this.timeStopLeft = Math.max(0, this.timeStopLeft - frozen);
    if (this.timeStopLeft < 1e-9) this.timeStopLeft = 0;
    this.bosses.update(bossDt, this);
    updateBossProps(this, dt);
    this.updateBasePerFrame(dt);
    for (const wall of this.walls) wall.life -= dt;
    removeWhere(this.walls, isLifeExpired);
    // v1.8.0：单挑契只拦截空投里的治疗，经验和盾照发
    const airdrop = this.airdropPending;
    if (airdrop) {
      airdrop.t -= dt;
      if (airdrop.t <= 0) {
        this.player.heal(airdrop.hp, true);
        this.dropXp(this.player.x, this.player.y, airdrop.xp);
        this.player.shield = Math.max(this.player.shield, airdrop.shield);
        this.airdropPending = null;
        this.particles.ring(this.player.x, this.player.y, PALETTE.gold, 120, 0.5, 5);
      }
    }
    const fired = this.links.update(dt, this);
    if (fired) {
      this.lastLink = fired;
      this.texts.add(this.player.x, this.player.y - 60, fired.def.toast, '#ffd878', 13);
    }
    this.updateRegen(dt);

    this.rebuildGrid();
    this.updateEnemies(enemyDt, bossDt);
    // v1.8.0：在手、离场武器和己方弹体共用同一个近身粒子标记。
    this.particles.weaponEffects = true;
    if (this.ashLeft <= 0) {
      for (const w of this.weapons) {
        const n0 = this.projectiles.length;
        w.update(dt, this);
        // v1.0.3：开火钩子（新增弹体 = 这一轮）
        if (this.projectiles.length > n0) onVolley(this, w, n0);
      }
      // v1.8.0：已投出的攻击保留原武器的命中效果，落地后释放队列
      for (let i = this.inFlight.length - 1; i >= 0; i--) {
        const w = this.inFlight[i]!;
        const n0 = this.projectiles.length;
        w.updateInFlight(dt, this);
        if (this.projectiles.length > n0) onVolley(this, w, n0);
        if (!w.hasInFlight) this.inFlight.splice(i, 1);
      }
    }
    this.updateProjectiles(dt);
    this.particles.weaponEffects = false;
    if (enemyDt > 0) this.updateEnemyProjectiles(enemyDt);
    this.updateHazards(dt);
    this.updateContactDamage();
    this.updatePickups(dt);
    this.contract.update(this);
    this.updateEvac(dt);

    this.creatureFx.update(dt, this);
    this.particles.update(dt);
    this.texts.update(dt);
    this.camera.follow(this.player.x, this.player.y, dt);

    // v1.7.7 分火：死掉的敌人从占用表里清掉，避免 Map 一直变大
    if (this.focusOwners.size > 0) for (const e of [...this.focusOwners.keys()]) if (e.dead) this.focusOwners.delete(e);
    removeWhere(this.enemies, isDeadEntity);
    removeWhere(this.projectiles, isDeadEntity);
    removeWhere(this.enemyProjectiles, isDeadEntity);
    removeWhere(this.gems, isDeadEntity);
    removeWhere(this.chests, isDeadEntity);
  }

  /**
   * 部署撤离信标（最后一位关主倒下时调用）。落点钳进烬环安全圈（内缩一个信标半径），
   * 保证坚守圈完整处于圈内。玩家已死亡 / 已部署过时不部署并返回 false。
   */
  deployEvac(x: number, y: number): boolean {
    if (this.evac || this.ended) return false;
    const pt = this.storm.clampInside({ x, y }, CONFIG.evac.radius);
    const beacon = new EvacBeacon(pt.x, pt.y, this.level ? LEVEL_EVAC_HOLD : CONFIG.evac.holdTime);
    this.evac = beacon;
    this.particles.ring(beacon.x, beacon.y, EVAC_COLOR, beacon.radius * 2, 0.8, 6);
    this.particles.burst(beacon.x, beacon.y, EVAC_COLOR, 40, 360, { life: 0.9, size: 2.4 });
    return true;
  }

  /** 撤离阶段：推进坚守进度，满额即撤离成功 */
  private updateEvac(dt: number): void {
    const evac = this.evac;
    if (!evac || this.evacuated) return;
    evac.update(dt, this);
    if (!evac.complete || this.player.dead) return;
    this.evacuated = true;
    this.outroTimer = CONFIG.evac.outroTime;
    const p = this.player;
    this.announce(
      '避难所 · 值班台',
      // v1.3：回执里写这一关「通了什么」（story.clearLine）；没有关卡文案时回退旧句
      this.level?.story?.clearLine ? `回执已送达。${this.level.story.clearLine}` : '撤离成功。欢迎回家，幸存者。',
      EVAC_COLOR,
      5,
      '撤离成功',
    );
    this.texts.add(p.x, p.y - 30, `撤离奖励 ×${CONFIG.evac.creditMul}`, PALETTE.gold, 20);
    this.particles.burst(evac.x, evac.y, EVAC_COLOR, 60, 520, { life: 1.1, size: 3 });
    this.particles.ring(evac.x, evac.y, PALETTE.gold, 320, 0.9, 6);
    this.camera.shake(0.4);
    this.audio.play('levelup');
  }

  /** 再生苔：每隔固定时间回一次血并飘字 */
  private updateRegen(dt: number): void {
    const healed = this.player.tickRegen(dt);
    if (healed > 0) {
      const p = this.player;
      this.texts.add(p.x, p.y - 22, healAmount(healed), PALETTE.heal, 12);
    }
  }

  private updateBanner(dt: number): void {
    if (!this.banner) return;
    // v1.8.0：顿帧期间门不扣时，指令也只跟着门的实际倒计时走
    if (this.banner.stage === 'gate' && this.stormGate) return;
    this.banner.time += dt;
    // v1.8.0：只延后普通消息，首招和击破已经同屏
    const next = this.banner.next;
    if (next && !this.ended && this.banner.time >= (this.banner.holdUntil ?? 0)) {
      this.banner = next;
      return;
    }
    if (this.banner.time < this.banner.duration) return;
    const stage = this.banner.stage;
    this.banner = null;
    if (stage === 'cleared' && this.evac && !this.ended) {
      this.announce('避难所 · 撤离频道', `进绿圈，守满 ${this.evac.holdTime} 秒撤离`, EVAC_COLOR, 6, '撤离信标已开启', 'evac');
    }
  }

  private rebuildGrid(): void {
    this.enemyGrid.clear();
    for (const e of this.enemies) if (!e.dead) this.enemyGrid.insert(e);
  }

  private updateEnemies(enemyDt: number, bossDt = enemyDt): void {
    const { player } = this;
    this.separateTick++;
    // 击退衰减只依赖 dt，提到循环外只算一次 Math.exp
    const decay = Math.exp(-9 * enemyDt);
    const bossDecay = bossDt === enemyDt ? decay : Math.exp(-9 * bossDt);
    const skipSep = this.lowPower && (this.separateTick & 1) === 1;
    const hidden = this.skill.hidden;
    const decoy = this.decoy;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (!e.isBoss && enemyDt <= 0) {
        // v1.8.0：停摆时仍会判接触，但不能沿用上一步的冲锋。
        e.dashedThisStep = false;
        continue;
      }
      const dt = e.isBoss ? bossDt : enemyDt;
      const knockDecay = e.isBoss ? bossDecay : decay;
      e.chillAmp = player.mods.chillMul; // v1.2 道具：冰缓强度
      // v1.8.0：匿踪时普通敌人只知道施放点，关主仍追踪本人
      const lost = hidden && !e.def.isBoss;
      const target = lost ? this.skill.passive.lastVisible : player;
      if (lost) e.update(dt, target.x, target.y, knockDecay, true);
      else if (decoy && !e.def.isBoss) e.update(dt, decoy.x, decoy.y, knockDecay); // S7 纸壳替身
      else if (!player.dead && this.chaseAlly(e, dt, knockDecay)) {
        // v1.6.4：附近有炮台 / 宠物时改追它，贴身把接触伤害打在它身上（见 chaseAlly）
      } else e.update(dt, player.x, player.y, knockDecay);

      // v1.8.0：省电只跳过分离，射击、召唤和异常状态仍逐子步结算
      if (!skipSep && enemyDt > 0) {
        for (const o of this.enemyGrid.query(e.x, e.y, e.radius, this.scratch)) {
          if (o === e || o.dead) continue;
          const dx = e.x - o.x;
          const dy = e.y - o.y;
          const minD = e.radius + o.radius;
          const d2 = dx * dx + dy * dy;
          if (d2 >= minD * minD || d2 < 0.0001) continue;
          const d = Math.sqrt(d2);
          // 体型越大越难被推动
          const weight = o.radius / (e.radius + o.radius);
          const push = (minD - d) * SEPARATION * weight * dt;
          e.x += (dx / d) * push;
          e.y += (dy / d) * push;
        }
      }

      if (e.def.summonInterval > 0 && !player.dead) {
        e.summonTimer -= dt;
        if (e.summonTimer <= 0) {
          e.summonTimer = e.def.summonInterval;
          this.summonAround(e);
        }
      }

      // 织网者：每隔一段时间在脚下留一张蛛网（减速水洼）
      const trail = e.def.trail;
      if (trail && !player.dead) {
        e.trailTimer -= dt;
        if (e.trailTimer <= 0) {
          e.trailTimer = trail.interval;
          this.addPuddle(e.x, e.y, trail.puddle);
        }
      }

      const ranged = e.def.ranged;
      if (ranged && !player.dead) {
        e.fireTimer -= dt;
        if (e.fireTimer <= 0 && distSq(e.x, e.y, target.x, target.y) < ranged.fireRange * ranged.fireRange) {
          e.fireTimer = ranged.fireInterval;
          const a = Math.atan2(target.y - e.y, target.x - e.x);
          this.enemyProjectiles.push(
            EnemyBullet.fire(e, '射击', a, ranged.shotSpeed, ranged.shotDamage, ranged.shotLife, ENEMY_SHOT_COLOR),
          );
          this.particles.burst(e.x, e.y, e.def.color, 4, 120, { life: 0.2, size: 1.5 });
          this.audio.play('spit');
        }
      }

      if (e.def.bomb && e.fuse === 0) this.detonate(e);
      if (e.def.heal && !player.dead) this.updateHealer(e, dt);
      if (e.def.brood && !player.dead) this.updateBrood(e, e.def.brood, dt);
      if (e.def.scream && !player.dead) this.updateScreamer(e, e.def.scream, dt, target);

      tickBurn(this, e, dt);
      if (e.chillEnded) { e.chillEnded = false; onChillEnd(this, e); }
    }
  }

  /**
   * v1.6.4 仇恨：普通敌人进入召唤物的嘲讽半径后改追召唤物；贴身后每 0.6s 打它一次（与玩家无敌帧同节奏），
   * 这一帧不再对玩家结算接触伤害。返回 true = 本帧在追召唤物。Boss、匿踪、纸壳替身优先级更高。
   */
  private chaseAlly(e: Enemy, dt: number, knockDecay: number): boolean {
    if (e.def.isBoss) return false;
    let a = e.ally;
    if (a && (!a.alive || distSq(e.x, e.y, a.x, a.y) > (a.taunt + 60) * (a.taunt + 60))) {
      a = null;
      e.ally = null;
    }
    if (!a) {
      e.allyScan -= dt;
      if (e.allyScan <= 0) {
        e.allyScan = 0.25 + Math.random() * 0.1;
        let best: Ally | null = null;
        let bestD = Infinity;
        for (const o of this.allies) {
          if (!o.alive) continue;
          const d = distSq(e.x, e.y, o.x, o.y);
          if (d < o.taunt * o.taunt && d < bestD) {
            bestD = d;
            best = o;
          }
        }
        e.ally = a = best;
      }
    }
    if (!a) return false;
    e.update(dt, a.x, a.y, knockDecay);
    const r = e.radius + a.radius;
    if (distSq(e.x, e.y, a.x, a.y) < r * r && this.hurtAlly(a, e.damage)) e.allyTouch = this.time;
    return true;
  }

  /** v1.6.4：召唤物登记到仇恨名单（已登记过则不重复） */
  registerAlly(a: Ally): void {
    if (!this.allies.includes(a)) this.allies.push(a);
  }

  /** v1.6.4：召唤物被摧毁 / 到期 / 本局结束，从仇恨名单注销 */
  unregisterAlly(a: Ally): void {
    const i = this.allies.indexOf(a);
    if (i >= 0) this.allies.splice(i, 1);
    // v1.8.0：离场时立即解除追击，避免敌人继续持有失效随从
    for (const e of this.enemies) if (e.ally === a) e.ally = null;
  }

  // v1.8.0：整把武器离场时只扫一遍敌人，保留对其他随从的追击
  unregisterAllies(group: readonly Ally[]): void {
    if (group.length === 1) return this.unregisterAlly(group[0]!);
    const gone = new Set(group);
    removeWhere(this.allies, ally => gone.has(ally));
    for (const e of this.enemies) if (e.ally && gone.has(e.ally)) e.ally = null;
  }

  /** 召唤物受击（与玩家同节奏的 0.6s 受击间隔、吃难度敌人伤害倍率）；返回 false = 这一帧没打上（间隔中或已毁） */
  hurtAlly(a: Ally, amount: number): boolean {
    if (!a.alive || a.hitCd > 0) return false;
    a.hitCd = 0.6;
    a.hp -= Math.max(1, Math.round(amount * (this.difficulty.enemyDamageMul ?? 1)));
    this.particles.burst(a.x, a.y, '#ff9a6a', 4, 140, { life: 0.25, size: 1.5 });
    if (a.hp <= 0) {
      a.hp = 0;
      a.alive = false;
      this.particles.burst(a.x, a.y, a.kind === 'turret' ? '#ffb060' : '#ff6b5e', 22, 300, { life: 0.55, size: 2.5 });
      // v1.8.0：随从和炮台沿用道具页的叫法。
      this.texts.add(a.x, a.y - 20, a.kind === 'turret' ? '炮台被摧毁' : '随从阵亡', '#ff8a6a', 12);
      if (a.kind === 'turret') this.camera.shake(0.15);
    }
    return true;
  }

  /** 自爆蛹引信燃尽：对玩家结算范围伤害，自身不掉落 */
  private detonate(e: Enemy): void {
    const bomb = e.def.bomb;
    if (!bomb || e.dead) return;
    killEnemy(this, e, false);
    const { player } = this;
    const r = bomb.blastRadius + player.radius;
    if (!player.dead && distSq(e.x, e.y, player.x, player.y) < r * r) this.hurtPlayer(bomb.blastDamage, 'blast');
    // v1.6.4：爆炸同样波及范围内的炮台 / 宠物
    for (const a of this.allies) {
      if (a.alive && distSq(e.x, e.y, a.x, a.y) < (bomb.blastRadius + a.radius) ** 2) {
        a.hitCd = 0;
        this.hurtAlly(a, bomb.blastDamage);
      }
    }
    this.camera.shake(0.3);
    this.audio.play('boom');
    this.particles.burst(e.x, e.y, e.def.color, 28, 420, { life: 0.55, size: 2.5 });
    this.particles.burst(e.x, e.y, PALETTE.emberHot, 12, 160, { kind: 'dot', life: 0.7, size: 3, drag: 2 });
    this.particles.ring(e.x, e.y, e.def.color, bomb.blastRadius, 0.35, 5);
    emitShards(this, e.x, e.y, e.def.color, e.radius / 10);
  }

  /** 妨愈虫：周期性给半径内受伤的友军回血（不治疗 Boss 与其他妨愈虫，防止互奶拖时间） */
  private updateHealer(e: Enemy, dt: number): void {
    const heal = e.def.heal;
    if (!heal) return;
    e.healTimer -= dt;
    if (e.healTimer > 0) return;
    e.healTimer = heal.interval;
    let healed = 0;
    for (const o of this.enemiesNear(e.x, e.y, heal.radius, this.allyScratch)) {
      if (o === e || o.isBoss || o.def.heal || o.hp >= o.maxHp) continue;
      const amount = Math.max(1, Math.round(o.maxHp * heal.ratio));
      o.hp = Math.min(o.maxHp, o.hp + amount);
      this.healBeam(e, o, amount);
      if (++healed >= heal.maxTargets) break;
    }
    // 无论是否奶到人都放一圈脉冲，让玩家一眼认出治疗者
    this.particles.ring(e.x, e.y, HEAL_BEAM_COLOR, heal.radius, 0.5, healed > 0 ? 3 : 1.5);
  }

  /** 治疗光束：沿连线撒一串上浮的绿色光点 + 目标处小爆闪 */
  private healBeam(from: Enemy, to: Enemy, amount: number): void {
    const steps = 7;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.particles.emit(
        'dot',
        from.x + (to.x - from.x) * t,
        from.y + (to.y - from.y) * t,
        randRange(-10, 10),
        -24,
        0.3 + t * 0.2,
        2.2 - t * 0.6,
        HEAL_BEAM_COLOR,
        2,
      );
    }
    this.particles.burst(to.x, to.y, HEAL_BEAM_COLOR, 5, 90, { kind: 'dot', life: 0.45, size: 1.8, drag: 3 });
    this.texts.add(to.x, to.y - to.radius - 4, `+${amount}`, HEAL_BEAM_COLOR, 10);
  }

  /** 烬之母：孵卵 / 弹幕环轮替释放 */
  private updateBrood(e: Enemy, brood: BroodProfile, dt: number): void {
    e.skillTimer -= dt;
    if (e.skillTimer > 0) return;
    e.skillTimer = brood.interval;
    if (e.nextHatch) this.layEggs(e, brood);
    else this.fireRing(e, brood);
    e.nextHatch = !e.nextHatch;
  }

  /**
   * 尖叫者：冷却结束且进入射程后原地蓄力，蓄满召唤一圈余烬虫。
   * 被霜牙冻住时喉咙发不出声：冷却好了也不开始蓄力；蓄力中被冻住则判定打断。
   */
  private updateScreamer(e: Enemy, scream: ScreamProfile, dt: number, target: Vec2): void {
    e.screamTimer -= dt;
    switch (e.screamPhase) {
      case 'idle': {
        if (e.screamTimer > 0 || e.chilled) return;
        const r = scream.triggerRange;
        if (distSq(e.x, e.y, target.x, target.y) > r * r) return;
        e.screamPhase = 'channel';
        e.screamTimer = scream.channel;
        this.audio.play('scream');
        break;
      }
      case 'channel':
        if (e.chilled) {
          this.interruptScream(e);
          return;
        }
        if (e.screamTimer <= 0) {
          e.screamPhase = 'idle';
          e.screamTimer = scream.cooldown;
          this.screamSummon(e, scream);
        }
        break;
      case 'stagger':
        if (e.screamTimer <= 0) {
          e.screamPhase = 'idle';
          e.screamTimer = scream.cooldown;
        }
        break;
    }
  }

  /** 打断尖叫：进入硬直（受伤加深），飘字「打断!」+ 白闪；只在蓄力中生效 */
  interruptScream(e: Enemy): void {
    const scream = e.def.scream;
    if (!scream || e.screamPhase !== 'channel' || e.dead) return;
    e.screamPhase = 'stagger';
    e.screamTimer = scream.stagger;
    e.flash = 0.22;
    this.texts.add(e.x, e.y - e.radius - 14, '打断!', '#ffffff', 16);
    this.particles.burst(e.x, e.y, '#ffffff', 10, 240, { life: 0.3, size: 1.8 });
    this.particles.ring(e.x, e.y, SCREAM_COLOR, e.radius * 3, 0.3, 2.5);
    this.audio.play('zap');
  }

  /** 尖叫完成：在自身周围一圈召唤普通余烬虫（计入敌人上限，不带分裂逻辑） */
  private screamSummon(e: Enemy, scream: ScreamProfile): void {
    const p = waveParams(Math.max(0, this.spawner.wave));
    const count = randInt(scream.summonMin, scream.summonMax);
    const r = e.radius + 26;
    const offset = randRange(0, TAU);
    for (let i = 0; i < count; i++) {
      if (this.enemiesFull) break;
      const a = offset + (i / count) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const c = this.spawnEnemy(ENEMY_DEFS.swarmer, e.x + ca * r, e.y + sa * r, p.hpMul, p.speedMul);
      c.vx = ca * 160;
      c.vy = sa * 160;
      c.age = 0.25;
    }
    this.particles.ring(e.x, e.y, SCREAM_COLOR, scream.ringRadius, 0.45, 4);
    this.particles.burst(e.x, e.y, SCREAM_COLOR, 16, 320, { life: 0.45, size: 2 });
    this.camera.shake(0.12);
  }

  /** 在自身周围的卵位产卵，卵计入敌人上限 */
  private layEggs(e: Enemy, brood: BroodProfile): void {
    const count = randInt(brood.hatchMin, brood.hatchMax);
    const r = e.radius + 28;
    const offset = randRange(0, TAU);
    for (let i = 0; i < count; i++) {
      if (this.enemiesFull) break;
      const a = offset + (i / count) * TAU;
      const x = e.x + Math.cos(a) * r;
      const y = e.y + Math.sin(a) * r;
      this.eggs.push({ owner: e, x, y, time: brood.eggTime, maxTime: brood.eggTime, dead: false });
      this.particles.burst(x, y, e.def.color, 4, 80, { kind: 'dot', life: 0.35, size: 2, drag: 3 });
    }
    this.particles.ring(e.x, e.y, e.def.color, r * 1.6, 0.45, 3);
  }

  /** 弹幕环：随机初相的等角度环形弹，间隙可走位穿过 */
  private fireRing(e: Enemy, brood: BroodProfile): void {
    const count = randInt(brood.ringMin, brood.ringMax);
    const offset = randRange(0, TAU);
    for (let i = 0; i < count; i++) {
      const a = offset + (i / count) * TAU;
      this.enemyProjectiles.push(
        // v1.8.0：自行放出的弹环也要记录烬之母，保留原来的出手位置和寿命
        EnemyBullet.fire(e, '弹环', a, brood.ringSpeed, brood.ringDamage, brood.ringLife, BROOD_SHOT_COLOR, e.radius * 0.8),
      );
    }
    this.particles.ring(e.x, e.y, BROOD_SHOT_COLOR, e.radius * 2.2, 0.4, 4);
    this.camera.shake(0.15);
    this.audio.play('spit');
  }

  private breakEgg(egg: Egg): void {
    egg.dead = true;
    this.particles.burst(egg.x, egg.y, ENEMY_DEFS.broodmother.color, 8, 160, { kind: 'shard', life: 0.4 });
    this.texts.add(egg.x, egg.y - 12, '卵碎了', PALETTE.emberHot, 12);
  }

  /** 地面/延时危害：水洼计时、遗爆结算、卵孵化 */
  private updateHazards(dt: number): void {
    for (const pd of this.puddles) pd.life -= dt;
    removeWhere(this.puddles, isLifeExpired);

    const { player } = this;
    for (const b of this.blasts) {
      b.time -= dt;
      if (b.time > 0) continue;
      const r = b.radius + player.radius;
      if (!player.dead && distSq(b.x, b.y, player.x, player.y) < r * r) this.hurtPlayer(b.damage, 'blast');
      this.camera.shake(0.3);
      this.audio.play('boom');
      this.particles.burst(b.x, b.y, b.color, 26, 420, { life: 0.55, size: 2.5 });
      this.particles.burst(b.x, b.y, PALETTE.emberHot, 10, 160, { kind: 'dot', life: 0.7, size: 3, drag: 2 });
      this.particles.ring(b.x, b.y, b.color, b.radius, 0.35, 5);
    }
    removeWhere(this.blasts, isTimeExpired);

    if (this.eggs.length > 0) {
      const p = waveParams(Math.max(0, this.spawner.wave));
      for (const egg of this.eggs) {
        if (egg.dead) continue;
        if (hitsSlopeEgg(this.level, player, egg)) {
          this.breakEgg(egg);
          continue;
        }
        egg.time -= dt;
        if (egg.time > 0) continue;
        egg.dead = true;
        // 卵在产下时已占用名额，这里只防御极端情况
        if (this.enemies.length < CONFIG.waves.maxEnemies) {
          const c = this.spawnEnemy(ENEMY_DEFS.swarmer, egg.x, egg.y, p.hpMul, p.speedMul);
          c.age = 0.25;
        }
        const shell = ENEMY_DEFS.broodmother.color;
        this.particles.burst(egg.x, egg.y, shell, 8, 160, { kind: 'shard', life: 0.4, size: 2, drag: 3 });
      }
      removeWhere(this.eggs, isDeadEntity);
    }
  }

  /** 某点所在水洼的最强减速倍率（不在水洼内为 1，多个水洼不叠乘） */
  private puddleSlowAt(x: number, y: number): number {
    let mul = 1;
    for (const pd of this.puddles) {
      if (pd.slowMul < mul && distSq(x, y, pd.x, pd.y) < pd.radius * pd.radius) mul = pd.slowMul;
    }
    return mul;
  }

  /** Boss 召唤：在自身周围一圈生成小怪 */
  private summonAround(e: Enemy): void {
    const p = waveParams(Math.max(0, this.spawner.wave));
    const r = e.radius + 30;
    // Boss 放一圈 10 只；孕巢虫只放 3 只
    const count = e.isBoss ? BOSS_SUMMON_COUNT : 3;
    for (let i = 0; i < count; i++) {
      if (this.enemiesFull) break;
      const a = (i / count) * TAU;
      this.spawnEnemy(ENEMY_DEFS.swarmer, e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, p.hpMul, p.speedMul);
    }
    this.particles.ring(e.x, e.y, e.def.color, r * 2, 0.5, 4);
  }

  // v1.7.11：靠穿透修饰获得的穿透，每多打一只伤害递减（第 2 只 85%，最低 35%）；回旋镖等自带的穿透不递减。
  // 结算函数做成参数只为回归检查能记录入参。
  private updateProjectiles(dt: number, applyDamage = damageEnemy): void {
    // v1.8.0：命中时产生的追击弹从下一步开始移动，重新索敌也遵守原目标限制
    const count = this.projectiles.length;
    for (let i = 0; i < count; i++) {
      const p = this.projectiles[i]!;
      if (p.dead) continue;
      // 目标丢失后就近重新索敌
      if (p.turnRate > 0 && (!p.target || p.target.dead || p.target.phased)) {
        p.target = this.nearestIn(this.retargetPool(), p.x, p.y, RETARGET_RANGE, p.hitSet, true, p.ignore);
      }
      if (p.update(dt, this.player) && p.homingAssisted) this.links.homingTurn(p.weapon);
      if (p.dead) continue;

      if (this.eggs.length && this.level.id === 'l03') {
        for (const egg of this.eggs) {
          if (egg.dead || !hitsSlopeEgg(this.level, p, egg)) continue;
          this.breakEgg(egg);
          if (--p.pierce <= 0) { p.dead = true; break; }
        }
        if (p.dead) continue;
      }
      for (const e of this.enemiesNear(p.x, p.y, p.radius, this.scratch)) {
        // v1.8.0：连锁击杀后不消耗穿透，也不触发联动
        if (e === p.ignore || p.hitSet.has(e) || !canHitEnemy(e)) continue;
        p.hitSet.add(e);
        // v1.7.13：pierceSecond（串灯）= 这颗子弹打到第二个不同的敌人，必须有穿透才可能发生。
        // lastHit（临时通电）保持原来的触发方式：不穿透的子弹命中时触发。
        if (p.hitSet.size === 2) this.links.fire('pierceSecond', e, p.x, p.y);
        if (p.pierce === 0) this.links.fire('lastHit', e, p.x, p.y);
        const dx = p.vx / p.speed, dy = p.vy / p.speed;
        // v1.7.11：hitSet 此时已包含当前敌人；首只满伤，之后逐只乘 0.85，最低保留 35%。
        const hitDamage = p.pierceFalloff ? p.damage * Math.max(0.35, 0.85 ** (p.hitSet.size - 1)) : p.damage;
        // v1.8.0：回程沿用原有击退，真实命中才触发回程票和联动
        const dealt = applyDamage(this, e, hitDamage * (p.dmgMul ?? 1), dx, dy, p.returning ? 40 : p.knockback, { crit: p.crit, weapon: p.weapon });
        if (dealt > 0 && p.returning && p.boomerang) onReturnHit(this, p.boomerang.owner, p.boomerang.baseCooldown, e, p.x, p.y);
        p.onHit?.(this, e, hitDamage, dealt, dx, dy, p);
        p.pierce--;
        if (p.target === e) p.target = null;
        if (p.pierce <= 0) {
          p.dead = true;
          this.particles.burst(p.x, p.y, p.color, 6, 200, { life: 0.25 });
          break;
        }
      }
      if (p.caught) p.dead = true;
    }
  }

  /** 敌方子弹：命中玩家即消失（无敌帧期间同样被"挡下"） */
  private updateEnemyProjectiles(dt: number): void {
    const { player } = this;
    for (const b of this.enemyProjectiles) {
      b.update(dt);
      if (b.dead) continue;
      // 地契碎角：挡弹板
      if (this.walls.length && this.walls.some((wl) => Math.abs(b.x - wl.x) <= wl.w / 2 + b.radius && Math.abs(b.y - wl.y) <= 8 + b.radius)) {
        b.dead = true;
        this.particles.burst(b.x, b.y, '#c9b78f', 5, 140, { life: 0.2, size: 1.5 });
        continue;
      }
      const r = b.radius + player.radius;
      if (distSq(b.x, b.y, player.x, player.y) > r * r) continue;
      // 镜面（诡术师）：子弹反弹回最近敌人
      if (this.skill.passive.reflectLeft > 0) {
        const t = this.nearestEnemies(b.x, b.y, 400, 1, this.scratch)[0];
        if (t) {
          this.projectiles.push(new Projectile({ x: b.x, y: b.y, angle: Math.atan2(t.y - b.y, t.x - b.x), speed: 520, damage: b.damage * 3, radius: 4, life: 1, pierce: 2, turnRate: 0, color: this.character.color, knockback: 80, target: null }));
          b.dead = true;
          this.particles.burst(b.x, b.y, this.character.color, 6, 160, { life: 0.25 });
          continue;
        }
      }
      b.dead = true;
      if (!this.hurtPlayer(b.damage, 'bullet', b.by)) {
        this.particles.burst(b.x, b.y, b.color, 4, 120, { life: 0.2, size: 1.5 });
      }
    }
  }

  private updateContactDamage(): void {
    const { player } = this;
    if (player.invuln > 0) return;
    // 护甲减伤（contactDamageMul）统一在 hurtPlayer 中结算，这里不再预乘
    for (const e of this.enemiesNear(player.x, player.y, player.radius, this.scratch)) {
      // v1.6.4：这一帧正在打炮台 / 宠物的敌人，不再同时伤害玩家
      if (e.allyTouch === this.time) continue;
      // v1.8.0：冲锋仍走接触判定，只在实际冲刺时记招式
      const by = e.dashedThisStep ? `${e.def.name} · 冲锋` : e.def.name;
      if (this.hurtPlayer(e.damage, 'contact', by) && e.affix?.id === 'vampiric') {
        // 吸血词缀：命中玩家时回复自身 30% 最大生命
        const healed = Math.min(e.maxHp - e.hp, Math.round(e.maxHp * VAMPIRIC_HEAL_RATIO));
        e.hp += healed;
        if (healed > 0) this.texts.add(e.x, e.y - e.radius - 6, `+${healed}`, e.affix.color, 12);
        this.particles.burst(e.x, e.y, e.affix.color, 10, 160, { kind: 'dot', life: 0.5, size: 2, drag: 2.5 });
      }
      break;
    }
  }

  /** 玩家受伤的统一入口（接触/子弹/爆炸/区域），无敌帧内返回 false；source='bullet' 为普通敌弹（黑玻雨伞只挡这种） */
  hurtPlayer(amount: number, source: 'contact' | 'bullet' | 'blast' | 'zone' = 'contact', by?: string): boolean {
    const { player } = this;
    if (this.ashLeft > 0) return false; // A8 灰身：不受伤
    // v1.8.0：斥候落地只免接触，沿用成功施放的模拟时刻，顿帧不扣保护时间。
    if (source === 'contact' && this.character.id === 'scout' && this.time - this.skill.lastCastAt < 0.2 - 1e-9) return false;
    if (this.rewards.phaseLeft > 0 && source === 'contact') return false; // 折返脚跟：穿身
    // 异变的敌人伤害乘区
    amount = amount * (this.difficulty.enemyDamageMul ?? 1);
    // 撤离成功后的演出期间玩家已登机，不再受伤
    if (this.evacuated) return false;
    amount *= pactHurtMul(this);
    // 护甲统一减免接触 / 弹幕 / 爆炸 / 区域伤害（仅 burnPlayer 烬环灼烧走真实伤害）
    if (amount > 0) amount = Math.max(1, Math.round(amount * player.mods.contactDamageMul));
    // v1.2 道具闪避：按概率完全避开这一击（不进入无敌帧、不打断连拾 / 镇定）
    if (player.mods.dodgeAdd > 0 && Math.random() < Math.min(0.6, player.mods.dodgeAdd)) {
      this.texts.add(player.x, player.y - 22, '闪避', PALETTE.xp, 13);
      this.particles.burst(player.x, player.y, PALETTE.xp, 6, 120, { life: 0.3, size: 1.6 });
      return false;
    }
    this.rewards.pickupStreak = 0;
    this.rewards.calmTime = 0;
    if (player.dead || player.invuln > 0) return false;
    const hadShield = player.shield > 0;
    if (hadShield && amount > 0) this.links.fire('shieldAbsorb', null, player.x, player.y);
    if (rewardOnHurt(this, source === 'bullet') === 0) return false;
    // 主角被动：首次受击免疫 / 闪避 / 铁壁减伤（反伤在钩子里做）
    amount = this.skill.onHurt(this, amount);
    if (amount <= 0) {
      this.texts.add(player.x, player.y - 22, '闪避', PALETTE.xp, 13);
      return false;
    }
    // v1.8.0：骑士免伤、铁壁和护盾实际挡下的部分不应消耗工牌
    const effective = Math.max(0, amount - player.shield - (player.block > 0 ? 6 : 0));
    if (this.saveWithBadge(effective)) return false;
    const before = player.hp;
    const hurt = player.takeDamage(amount);
    if (hadShield && player.shield <= 0) onShieldBreak(this);
    if (!hurt) return false;
    this.lastHurt = { kind: source, by: by ?? '' };
    amount = before - player.hp;
    this.damageTaken += amount;
    this.camera.shake(0.35);
    this.hitstop = Math.max(this.hitstop, 0.06);
    this.audio.play('hurt');
    this.particles.burst(player.x, player.y, PALETTE.hp, 14, 260, { life: 0.4 });
    if (amount > 0) this.texts.add(player.x, player.y - 22, `-${amount}`, PALETTE.hp, 16);
    // S7 纸壳替身：每 90 秒内的第一次受击留假人
    const s7 = this.base('S7');
    if (s7 > 0 && this.decoyCd <= 0 && !player.dead) {
      this.decoyCd = 90;
      this.decoy = { x: player.x, y: player.y, left: 1 + s7 };
      this.texts.add(player.x, player.y - 44, '纸壳替身', '#d8cbb0', 13);
    }
    return !player.dead || this.resolveLethal();
  }

  // v1.8.0：保留原优先级，有免费复活时留住工牌。烬环只略过无敌和减伤
  private saveWithBadge(amount: number): boolean {
    if (amount < this.player.hp || this.player.dead) return false;
    if (this.character.passiveKey === 'reviveOnce' && !this.skill.passive.reviveUsed) return false;
    if (this.difficulty.reviveCount > 0 && !this.reviveUsed) return false;
    return tryLethalBadge(this, amount);
  }

  private resolveLethal(): boolean {
    const { player } = this;
    const canSaint = this.character.passiveKey === 'reviveOnce' && !this.skill.passive.reviveUsed;
    const canWind = this.difficulty.reviveCount > 0 && !this.reviveUsed;
    // S9 门内担架：每局一次致命伤改 15 生命（替身工牌已在前面优先消耗）
    if (!this.stretcherUsed && this.base('S9') > 0) {
      this.stretcherUsed = true;
      player.dead = false;
      player.hp = 15;
      player.invuln = 2;
      this.announce('门内担架', '抬回来一条命——剩 15 生命', PALETTE.gold, 3, '保命');
      this.particles.ring(player.x, player.y, PALETTE.gold, 240, 0.7, 6);
      return false;
    }
    // 复活：圣者被动（每局一次 50%）/ 异变 secondWind（额外 1 次）
    if (canSaint || canWind) {
      if (canSaint) this.skill.passive.reviveUsed = true;
      else this.reviveUsed = true;
      player.dead = false;
      player.hp = Math.round(player.maxHp * 0.5);
      player.invuln = 2;
      this.announce('幸存者', '回光返照——你活了下来', PALETTE.gold, 3, '复活');
      this.particles.ring(player.x, player.y, PALETTE.gold, 320, 1, 8);
      return false;
    }
    this.onPlayerDeath();
    return true;
  }

  /** 异变 secondWind 的复活是否已用 */
  private reviveUsed = false;
  /** 异变「黑潮」：视野收缩（Renderer 据此把镜头拉近 + 暗角加重） */
  get darkNight(): boolean {
    return (this.difficulty.nightVisionLoss ?? 0) > 0;
  }

  /**
   * 烬环烬烧：走真实伤害（无视甲壳减免与无敌帧），反馈比受击轻——
   * 不顿帧、只轻微震屏，飘字用灼烧色，避免每 0.5s 一次的跳伤打断操作手感。
   */
  burnPlayer(amount: number): void {
    const { player } = this;
    if (this.evacuated) return;
    amount = amount * (this.difficulty.stormDamageMul ?? 1);
    if (this.saveWithBadge(amount)) return;
    const dealt = player.takeTrueDamage(amount);
    if (dealt <= 0) return;
    this.lastHurt = { kind: 'storm', by: '' };
    this.damageTaken += dealt; // v1.0.8 审阅 M3：烬环灼烧也算受伤（无伤成就）
    this.camera.shake(0.12);
    this.particles.burst(player.x, player.y, PALETTE.burn, 8, 180, { kind: 'dot', life: 0.45, size: 2, drag: 2 });
    this.texts.add(player.x, player.y - 22, `-${Math.round(dealt * 10) / 10}`, PALETTE.burn, 14);
    if (player.dead) this.resolveLethal();
  }

  private onPlayerDeath(): void {
    const { player } = this;
    // v1.8.0：女爵按场地外界，其余两位固定关主只认致死机关的主人已完全在镜头外。
    // 不从关卡、出场时长或当前血条推测玩家之前的走位。
    const gate = this.stormGate;
    const by = this.lastHurt?.kind === 'zone' ? this.lastHurt.by : '';
    const far = [this.exposure?.owner, this.sealPuzzle?.owner].find(owner => owner &&
      by.startsWith(owner.def.name + ' · ') && (Math.abs(owner.x - this.camera.x) > this.viewW / 2 + owner.radius ||
        Math.abs(owner.y - this.camera.y) > this.viewH / 2 + owner.radius));
    this.fatal = {
      skillReady: this.skill.state.ready && !pactSkillLocked(this),
      healBlocked: player.healBlocked,
      farFrom: gate && by === gate.owner.def.name + ' · 环门错侧' && stormGateSide(gate, player) === null
        ? gate.owner.def.name : far?.def.name,
    };
    // S8 临终礼炮：清除周围 100 内的普通敌（不掉落经验），每只 +4 信用点计入结算（它是 S9 的必经前置，不能只是摆设）
    if (this.base('S8') > 0) {
      let n = 0;
      for (const e of this.enemiesNear(player.x, player.y, 100, this.scratch)) {
        if (e.dead || e.def.isBoss) continue;
        killEnemy(this, e, false);
        n++;
      }
      this.lastStandKills = n;
      if (n > 0) {
        this.baseBonus += n * 4;
        this.texts.add(player.x, player.y - 40, `临终礼炮 ${n} 只 · +${n * 4}`, PALETTE.gold, 13);
        this.particles.ring(player.x, player.y, PALETTE.emberHot, 100, 0.6, 8);
        this.particles.burst(player.x, player.y, PALETTE.emberHot, 40, 420, { life: 0.8, size: 3 });
      }
    }
    this.deathTimer = DEATH_DURATION;
    this.hitstop = 0.2;
    this.camera.shake(0.9);
    this.audio.play('death');
    this.particles.burst(player.x, player.y, PALETTE.player, 70, 520, { life: 1.1, size: 3 });
    this.particles.burst(player.x, player.y, PALETTE.emberHot, 30, 200, { kind: 'dot', life: 1.4, size: 3, drag: 1.5 });
    this.particles.ring(player.x, player.y, PALETTE.player, 260, 0.8, 6);
  }

  private updatePickups(dt: number): void {
    const { player } = this;
    const range2 = player.pickupRange * player.pickupRange;
    const collect = player.radius + 6;

    for (const g of this.gems) {
      if (g.hot !== undefined) {
        g.hot -= dt;
        if (g.hot <= 0) {
          g.dead = true;
          continue;
        }
      }
      if (!g.magnet && !pactNoMagnet(this) && distSq(g.x, g.y, player.x, player.y) < range2) g.magnet = true;
      g.update(dt, player.x, player.y);
      if (g.magnet && distSq(g.x, g.y, player.x, player.y) < collect * collect) {
        g.dead = true;
        const bonus = onPickup(this, g.hot !== undefined);
        // 拾取时附近有异常状态的敌人 → 联动 pickupNearStatus
        if (this.links.active.length && this.enemiesNear(g.x, g.y, 130, this.scratch).some((e) => e.burning || e.chilled)) this.links.fire('pickupNearStatus', null, g.x, g.y);
        player.addXp((g.value + bonus) * (this.difficulty.xpGainMul ?? 1) * levelXpMul(this.levelIndex));
        this.audio.play('pickup');
        this.particles.burst(g.x, g.y, g.color, 3, 90, { kind: 'dot', life: 0.3, size: 1.5 });
      }
    }

    for (const c of this.chests) {
      c.update(dt);
      const r = player.radius + c.radius;
      if (distSq(c.x, c.y, player.x, player.y) > r * r) continue;
      c.dead = true;
      // v1.8.0：每局只抽一次。触碰不销毁初武，放弃也不重抽
      if (c.armory) {
        const weapon = this.weapons[0];
        if (this.armoryUsed || this.ended || !weapon || this.trialWeapon?.id === weapon.id) continue;
        this.armoryUsed = true;
        const cand = [...CATALOG_MAP.values()].filter(x => x.rarity === 'legendary' && !this.ownsWeaponLine(x.id));
        const pick = cand[Math.floor(Math.random() * cand.length)];
        if (pick) {
          const current = Object.freeze({ id: weapon.id, name: weaponDefOf(weapon.id).name, level: weapon.level });
          const next = Object.freeze({ id: pick.id, name: pick.name, level: this.openingWeaponLevel });
          this.pendingArmory = { weapon, offer: Object.freeze({ current, next }) };
        }
        continue;
      }
      this.chestCount++;
      onChest(this, c.x, c.y);
      // L3 不空手：第一个宝箱额外回 18
      const l3 = this.chestCount === 1 && this.base('L3') > 0 ? 18 : 0;
      // L1 摸彩布：额外掉 4 经验
      if (this.base('L1') > 0 && Math.random() < 0.08 * this.base('L1')) this.dropXp(c.x, c.y, 4);
      const chestMul = this.character.passiveKey === 'chestDouble' ? 2 : 1;
      const healed = player.heal(player.maxHp * (c.big ? player.mods.bigChestHealRatio : player.mods.chestHealRatio) * (this.difficulty.healMul ?? 1) * chestMul + 2 * this.base('S6') + l3);
      // 宝箱额外效果：吸取全场经验宝石
      for (const g of this.gems) g.magnet = true;
      this.audio.play('chest');
      this.camera.shake(0.2);
      this.particles.burst(c.x, c.y, PALETTE.gold, 36, 380, { life: 0.7, size: 2.5 });
      this.particles.ring(c.x, c.y, PALETTE.gold, 120, 0.5, 4);
      // v1.8.0：禁疗或满血时照常吸石，不报零回复。
      if (healed > 0) this.texts.add(player.x, player.y - 26, `${healAmount(healed)} HP`, PALETTE.heal, 18);
    }
  }
}
