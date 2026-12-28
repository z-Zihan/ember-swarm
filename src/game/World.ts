import { stormGateSide, updateBossProps, updateStormGates, type FoldWall, type Jaw, type MintSeal, type SealSpot, type StormGate, type TracePrint, type WeftLine, type BossProp } from '../systems/BossProps';
import type { BuildPref } from '../systems/BuildPrefs';
import { RewardState, updateRewards, pactCooldownMul, pactSpeedMul, pactNoMagnet, pactSkillLocked } from '../systems/Rewards';
import { onShieldBreak, onVolley } from '../systems/PassiveHooks';
import { LinkSystem, type LinkDef } from '../systems/Links';
import { BOSSES } from '../systems/Bosses';
import { BossSystem, LESSON_SECONDS } from '../systems/BossSystem';
import { CHARACTER_BY_ID, DEFAULT_CHARACTER_ID, type CharacterSpec } from '../systems/Characters';
import { SkillSystem } from '../systems/SkillSystem';
import { Enemy, ENEMY_DEFS, type EliteAffix, type EnemyDef, type EnemyKind } from '../entities/Enemy';
import type { EnemyBullet } from '../entities/EnemyBullet';
import type { Gem } from '../entities/Gem';
import type { Chest } from '../entities/Chest';
import { Player } from '../entities/Player';
import type { Projectile } from '../entities/Projectile';
import { Camera } from '../render/Camera';
import { CreatureFx } from '../render/creatureFx';
import { preloadLevelSprites } from '../render/creatures';
import { preloadHeroSprite } from '../render/heroSprites';
import { PALETTE } from '../render/color';
import { FloatingTexts } from '../render/FloatingText';
import { ParticleSystem } from '../render/Particles';
import type { SoundFx } from '../systems/Audio';
import { BloodMoonDrain, damageEnemy, killEnemy } from '../systems/Combat';
import { computeRunCredits } from '../systems/BaseTree';
import { ChapterTracker } from '../systems/Chapters';
import { ContractTracker, rollContract, type ContractId } from '../systems/Contracts';
import type { EvacBeacon } from '../systems/Evac';
import { EventDirector } from '../systems/Events';
import { LEVEL_EVENT_INTERVAL, LEVEL_EVENT_START, levelScaling } from '../systems/Levels';
import { applyDifficultyTier, computeMutationModifiers, creditMultiplier, type MutationId, type MutationModifiers } from '../systems/Mutations';
import { hasBeneficiary, NEEDS_BY_KEY } from '../systems/ItemBenefit';
import { itemBonuses, itemWorldEffects, itemsForAct, itemAvailable, type ItemBonuses, type ItemEffectKey } from '../systems/Items';
import { difficultyOf, levelAt, type DifficultyTier, type LevelDef } from '../systems/Levels';
import { Spawner } from '../systems/Spawner';
import { SpatialHash } from '../systems/SpatialHash';
import { Storm } from '../systems/Storm';
import { activeSynergies } from '../systems/Synergies';
import { GenericWeapon } from '../weapons/catalog/GenericWeapon';
import { baseWeaponOf, CATALOG_MAP, weaponDefOf, type EvolutionDef } from '../weapons/registry';
import type { Weapon, WeaponId } from '../weapons/Weapon';
import { CONFIG, startWeaponBonusLevels, startWeaponMeleeBonus } from './config';
import { randInt, removeWhere, type Vec2 } from './math';
import type { Ally } from './Ally';
import {
  COMBO_MILESTONES,
  COMBO_WINDOW,
  HOME_LINE_AT,
  PARTICLE_VIEW_MARGIN,
  UpgradeExclusions,
  isDeadEntity,
  isLifeExpired,
  type ArmoryOffer,
  type BattleResult,
  type Banner,
  type Egg,
  type PendingBlast,
  type Puddle,
} from './world/types';
import {
  claimFocus as claimFocusImpl,
  enemiesNear as enemiesNearImpl,
  nearestEnemies as nearestEnemiesImpl,
  nearestIn as nearestInImpl,
  nearestUnclaimed as nearestUnclaimedImpl,
  pruneFocusOwners,
  releaseFocus as releaseFocusImpl,
} from './world/targeting';
import {
  applyBaseOpening as applyBaseOpeningImpl,
  armoryOfferOf,
  expireTrialWeapon as expireTrialWeaponImpl,
  onBossArrive as onBossArriveImpl,
  resolveArmoryOffer,
  updateBasePerFrame as updateBasePerFrameImpl,
} from './world/baseRuntime';
import {
  addPuddle as addPuddleImpl,
  armBlast as armBlastImpl,
  detonate as detonateImpl,
  hurtAlly as hurtAllyImpl,
  interruptScream as interruptScreamImpl,
  rebuildGrid as rebuildGridImpl,
  registerAlly as registerAllyImpl,
  spawnEnemy as spawnEnemyImpl,
  splitEnemy as splitEnemyImpl,
  unregisterAllies as unregisterAlliesImpl,
  unregisterAlly as unregisterAllyImpl,
  updateEnemies as updateEnemiesImpl,
  updateHazards as updateHazardsImpl,
  puddleSlowAt,
} from './world/enemies';
import {
  burnPlayer as burnPlayerImpl,
  hurtPlayer as hurtPlayerImpl,
  updateContactDamage as updateContactDamageImpl,
  updateEnemyProjectiles as updateEnemyProjectilesImpl,
  updateProjectiles as updateProjectilesImpl,
} from './world/combat';
import {
  announce as announceImpl,
  deployEvac as deployEvacImpl,
  dropGemRing as dropGemRingImpl,
  dropXp as dropXpImpl,
  pushGem as pushGemImpl,
  spawnChest as spawnChestImpl,
  updateBanner as updateBannerImpl,
  updateEvac as updateEvacImpl,
  updatePickups as updatePickupsImpl,
  updateRegen as updateRegenImpl,
} from './world/pickups';

export { ENEMY_SHOT_COLOR, UpgradeExclusions } from './world/types';
export type { ArmoryOffer, ArmoryWeapon, Banner, BattleResult, Egg, PendingBlast, Puddle } from './world/types';

export { stormGateSide };

/**
 * 一局游戏的全部运行时状态与顶层协调器。
 * 各子域逻辑拆分至 `src/game/world/`（targeting / baseRuntime / enemies / combat / pickups / types）。
 */
export class World {
  // v1.8.0：每次位移落地即按当时的女爵指令记录站位，早于技能伤害和通关锁定
  readonly player = new Player(() => this.contract.trackRing(this, this.stormGate));
  readonly enemies: Enemy[] = [];
  readonly projectiles: Projectile[] = [];
  readonly enemyProjectiles: EnemyBullet[] = [];
  readonly gems: Gem[] = [];
  readonly chests: Chest[] = [];
  readonly puddles: Puddle[] = [];
  readonly blasts: PendingBlast[] = [];
  readonly eggs: Egg[] = [];
  readonly weapons: Weapon[] = [];
  /** @internal */ readonly inFlight: GenericWeapon[] = [];
  private weaponsDeactivated = false;

  combo = 0;
  comboTimer = 0;
  comboPop = 0;
  bestCombo = 0;

  readonly particles = new ParticleSystem(CONFIG.render.maxParticles);
  readonly texts = new FloatingTexts(CONFIG.render.maxFloatTexts);
  readonly camera = new Camera();
  readonly enemyGrid = new SpatialHash<Enemy>(64);
  readonly spawner = new Spawner();
  readonly events = new EventDirector();
  readonly chapters = new ChapterTracker();
  readonly storm: Storm;
  readonly mutations: readonly MutationId[];
  readonly bloodMoonDrain: BloodMoonDrain | null;
  difficulty: MutationModifiers;
  levelIndex = 0;
  difficultyTier: DifficultyTier = 0;
  get level(): LevelDef {
    return levelAt(this.levelIndex);
  }
  challengeBoostRemaining = 0;
  readonly contract: ContractTracker;
  evac: EvacBeacon | null = null;
  evacuated = false;
  private readonly creatureFx = new CreatureFx();

  time = 0;
  kills = 0;
  eliteKills = 0;
  hitstop = 0;
  banner: Banner | null = null;
  onBattleResult?: (result: BattleResult) => void;
  /** @internal */ homeLineDelay: number | null = null;
  private homeGiftName = '';
  readonly liveBosses: Enemy[] = [];
  boss: Enemy | null = null;

  bossesAlive(): readonly Enemy[] {
    return this.liveBosses;
  }

  viewW = 1280;
  viewH = 720;
  viewZoom = 1;

  /** @internal */ deathTimer = 0;
  /** @internal */ outroTimer = 0;
  readonly scratch: Enemy[] = [];
  /** @internal */ readonly allyScratch: Enemy[] = [];
  /** @internal */ readonly focusOwners = new Map<Enemy, Set<object>>();
  /** @internal */ readonly focusScratch: Enemy[] = [];
  /** @internal */ readonly nearScratch: Enemy[] = [];
  /** @internal */ readonly nearDist: number[] = [];
  /** @internal */ stepIndex = 0;
  /** @internal */ retargetStep = -1;
  /** @internal */ readonly retargetCache: Enemy[] = [];

  bossesKilled = 0;
  damageTaken = 0;
  lastHurt: { kind: 'contact' | 'bullet' | 'blast' | 'zone' | 'storm'; by: string } | null = null;
  /** @internal */ fatal: { readonly skillReady: boolean; readonly healBlocked: boolean; readonly farFrom?: string } | undefined;
  get fatalContext() { return this.fatal; }
  evolvedThisRun = false;
  buildPref: BuildPref = 'free';
  zoneSfxAt = -1;
  midChapterWon = false;

  lowPower = false;
  /** @internal */ separateTick = 0;

  readonly character: CharacterSpec;
  readonly skill: SkillSystem;
  readonly bosses = new BossSystem();
  readonly links = new LinkSystem();
  readonly rewards = new RewardState(this);

  timeStopLeft = 0;
  airdropPending: { t: number; hp: number; xp: number; shield: number } | null = null;
  banishPending = false;
  readonly banished = new UpgradeExclusions(this.rewards);
  emberPatches: { x: number; y: number; r: number; life: number; tick: number }[] = [];

  baseBonus = 0;
  readonly bossKinds = new Set<string>();
  decoy: { x: number; y: number; left: number } | null = null;
  readonly allies: Ally[] = [];
  decoyCd = 0;
  ashPatches: { x: number; y: number; r: number; life: number }[] = [];
  ashWalk = 0;
  ashLeft = 0;
  ashUsed = false;
  shieldTimed: { amount: number; left: number } | null = null;
  safeLineUsed = false;
  regenBee: { left: number; perSec: number } | null = null;
  autoPatch = 0;
  levelUpCount = 0;
  private baseDifficulty: MutationModifiers | null = null;
  newWeaponOffers = 0;
  itemOffers = 0;
  lastItemOfferAt = -99;
  startUpOfferHand = -1;
  heldItemOfferHand = -99;
  chestCount = 0;
  firstEliteKilled = false;
  gateHealUsed = false;
  banishCount = 0;
  stretcherUsed = false;
  lastStandKills = 0;
  trialWeapon: { id: WeaponId; left: number } | null = null;
  armoryUsed = false;
  /** @internal */ readonly openingWeaponLevel: number;
  /** @internal */ pendingArmory: { weapon: Weapon; offer: ArmoryOffer } | null = null;
  /** @internal */ reviveUsed = false;

  get armoryOffer(): ArmoryOffer | null {
    return armoryOfferOf(this);
  }

  resolveArmory(offer: ArmoryOffer, accept: boolean): boolean {
    return resolveArmoryOffer(this, offer, accept);
  }

  weaponKick: number[] = [];

  base(id: import('../systems/BaseTree').BaseNodeId): number {
    return this.player.base?.[id] ?? 0;
  }

  get baseOpeningDamageMul(): number {
    const r = this.base('F1');
    return r > 0 && this.time < 30 ? 1 + 0.08 * r : 1;
  }

  get ownedWeaponCount(): number {
    return this.weapons.length - (this.trialWeapon ? 1 : 0);
  }

  /** 供内部模块与测试复用 */
  readonly enemyCtor = Enemy;

  // Boss 场景物件与地面设施
  readonly walls: { x: number; y: number; w: number; life: number; max: number }[] = [];
  foldWalls: FoldWall[] = [];
  tracePrints: TracePrint[] = [];
  coverBoards: import('../systems/BossProps').CoverBoard[] = [];
  exposure: BossProp & { angle: number; t: number; tick: number; left: number } | null = null;
  stormGate: StormGate | null = null;
  weftLines: WeftLine[] = [];
  weftHook: { line: WeftLine | null; left: number } = { line: null, left: 0 };
  duty: BossProp & { left: number; allow: number; walked: number; lastX: number; lastY: number } | null = null;
  mintSeals: MintSeal[] = [];
  sealPuzzle: BossProp & { order: number[]; progress: number; left: number } | null = null;
  sealSpots: SealSpot[] = [];
  jaws: Jaw[] = [];
  traceQueue: (BossProp & { left: number })[] = [];
  lastLink: { def: LinkDef } | null = null;

  constructor(
    readonly audio: SoundFx,
    mutations: readonly MutationId[] = [],
    base?: Readonly<import('../systems/BaseTree').BaseLevels>,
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
    this.difficulty = applyDifficultyTier(applyDifficultyTier(this.difficulty, this.level.mods), levelScaling(this.levelIndex));
    this.events.configure(LEVEL_EVENT_START, LEVEL_EVENT_INTERVAL);
    this.storm = new Storm(CONFIG.storm.shrinkInterval * (this.difficulty.stormShrinkMul ?? 1));
    this.character = CHARACTER_BY_ID.get(characterId) ?? CHARACTER_BY_ID.get(DEFAULT_CHARACTER_ID)!;
    const xp = this.character.mods.xp;
    if (xp !== undefined) this.difficulty = applyDifficultyTier(this.difficulty, { xpGainMul: xp });
    this.skill = new SkillSystem(this.character);
    this.buildPref = this.character.affinity;
    this.baseDifficulty = { ...this.difficulty };
    this.player.mutation = this.difficulty;
    this.player.character = this.character;
    this.player.base = base ? { ...base } : null;
    this.player.recalcStats();
    this.addWeapon(this.character.startWeapon);
    const supply = startWeaponBonusLevels(this.levelIndex) + startWeaponMeleeBonus(this.levelIndex, this.character.startWeapon);
    for (let i = supply; i > 0; i--) this.getWeapon(this.character.startWeapon)?.levelUp();
    this.openingWeaponLevel = this.weapons[0]!.level;
    this.spawner.rangedAdd = this.difficulty.rangedEnemyChanceAdd ?? 0;
    const diff = difficultyOf(this.difficultyTier);
    this.spawner.eliteCharge = diff.eliteCharge;
    this.spawner.tierRangedAdd = diff.rangedMixAdd;
    this.spawner.level = this.level;
    const lv = this.level;
    this.chapters.override = { name: lv.name, short: lv.name.slice(0, 2), color: lv.color, sub: lv.sub, weapons: lv.weapons, passives: lv.passives, armoryBonus: 0 };
    const enemyKinds = ['swarmer' as const, ...lv.enemies.map((e) => e.kind)];
    const bossKinds = lv.bosses.map((idx) => BOSSES[idx]?.kind).filter((k): k is NonNullable<typeof k> => !!k);
    preloadLevelSprites(enemyKinds, bossKinds);
    preloadHeroSprite(this.character.id);
    this.applyBaseOpening();
    this.applyHomeActOpening();
  }

  applyHomeActOpening(): void {
    if (this.character.homeAct !== this.level.act) return;
    // 优先发本幕 1 星且当前主角立刻生效的道具；若本幕白装均偏召唤/炮台（如焦土对幸存者），
    // 自动从通用白装中补一件当前生效的开局礼，根除新手第 1 局 100% 拿到废道具的体验断层
    const usefulFor = (d: { readonly effects: Readonly<Record<string, number>> }): boolean =>
      (Object.keys(d.effects) as ItemEffectKey[]).some((k) => k === 'critDamageMul' || !(k in NEEDS_BY_KEY) || hasBeneficiary(this, k));
    const actGifts = itemsForAct(this.level.act, true)
      .filter((d) => !d.characterId && d.rarity === 1 && itemAvailable(d, this.difficulty.chestChanceMul));
    const usefulAct = actGifts.filter(usefulFor);
    const commonFallback = usefulAct.length
      ? usefulAct
      : itemsForAct(-1, false).filter((d) => !d.characterId && d.rarity === 1 && itemAvailable(d, this.difficulty.chestChanceMul) && usefulFor(d));
    const pool = commonFallback.length ? commonFallback : actGifts;
    const gift = pool.length ? pool[randInt(0, pool.length - 1)] : undefined;
    if (gift && this.addItem(gift.id)) this.homeGiftName = gift.name;
    this.homeLineDelay = HOME_LINE_AT;
  }

  get creditMul(): number {
    return creditMultiplier(this.mutations) * difficultyOf(this.difficultyTier).creditMul;
  }

  get evacMul(): number {
    return this.evacuated ? CONFIG.evac.creditMul : 1;
  }

  get runCredits(): number {
    const greedy = this.character.passiveKey === 'greedy' ? 1.2 : 1;
    const valid = this.time >= CONFIG.credits.validSeconds || this.kills >= CONFIG.credits.validKills;
    const mid = this.midChapterWon && this.evacuated && valid ? 180 + 80 * this.base('E7') : 0;
    const e1 = 6 * this.base('E1') * this.bossKinds.size;
    const l7 = valid && this.base('L7') > 0 && this.rewards.rerollsUsed === 0 ? 25 * this.base('L7') : 0;
    return computeRunCredits(
      this.player.totalXp,
      this.creditMul * (this.difficulty.creditMul ?? 1) * greedy,
      this.time,
      this.contract.bonus + this.rewards.duelCredits,
      this.evacMul,
    ) + mid + this.rewards.redLineCredits + e1 + l7 + this.baseBonus;
  }

  get evacSpawnMul(): number {
    return this.evac && !this.evacuated ? CONFIG.evac.spawnMul : 1;
  }

  get ended(): boolean {
    return this.player.dead || this.evacuated;
  }

  get isOver(): boolean {
    return (this.player.dead && this.deathTimer <= 0) || (this.evacuated && this.outroTimer <= 0);
  }

  get darkNight(): boolean {
    return (this.difficulty.nightVisionLoss ?? 0) > 0;
  }

  // ── 内部桥接辅助（供 world/*.ts 子模块调用） ──
  /** @internal */ pactNoMagnetCheck(): boolean { return pactNoMagnet(this); }
  /** @internal */ pactSkillLockedCheck(): boolean { return pactSkillLocked(this); }
  /** @internal */ stormGateSideCheck(gate: StormGate, p: { x: number; y: number }) { return stormGateSide(gate, p); }
  /** @internal */ onShieldBreak(w: World): void { onShieldBreak(w); }
  /** @internal */ killEnemyDropFalse(e: Enemy): void { killEnemy(this, e, false); }
  /** @internal */ catalogLegendValues() { return [...CATALOG_MAP.values()].filter((x) => x.rarity === 'legendary'); }

  // ───────────────────────── 武器与构筑 ─────────────────────────

  getWeapon(id: WeaponId): Weapon | undefined {
    return this.weapons.find((w) => w.id === id);
  }

  refreshItemMods(): ItemBonuses {
    const b = itemBonuses(this.player.items);
    this.difficulty = applyDifficultyTier(this.baseDifficulty ?? this.difficulty, itemWorldEffects(b));
    this.player.mutation = this.difficulty;
    this.player.recalcStats();
    return b;
  }

  addItem(id: string): boolean {
    if (!this.player.upgradeItem(id)) return false;
    this.refreshItemMods();
    return true;
  }

  ownsWeaponLine(id: WeaponId): boolean {
    const base = baseWeaponOf(id);
    return this.weapons.some((w) => baseWeaponOf(w.id) === base || baseWeaponOf(w.id) === id);
  }

  addWeapon(id: WeaponId): void {
    if (this.ownsWeaponLine(id)) return;
    this.weapons.push(weaponDefOf(id).create());
    this.weaponKick.push(0);
    this.refreshSynergies();
  }

  refreshSynergies(): void {
    const { player } = this;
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

  evolveWeapon(evo: EvolutionDef): void {
    const i = this.weapons.findIndex((w) => w.id === evo.from);
    if (i < 0) return;
    const targetId = (evo as EvolutionDef & { resultId?: WeaponId }).resultId ?? evo.to;
    this.removeWeapon(i, weaponDefOf(targetId).create());
    const { player } = this;
    const def = weaponDefOf(targetId);
    this.texts.add(player.x, player.y - 30, `武器进化 · ${def.name}`, PALETTE.gold, 20);
    this.particles.burst(player.x, player.y, PALETTE.gold, 50, 460, { life: 0.9, size: 2.6 });
    this.particles.ring(player.x, player.y, def.color, 220, 0.7, 5);
    this.camera.shake(0.3);
  }

  /** @internal */ removeWeapon(index: number, replacement?: Weapon): void {
    const old = this.weapons[index];
    if (!old) return;
    old.deactivate(this);
    if (this.trialWeapon?.id === old.id) {
      if (replacement) this.trialWeapon.id = replacement.id;
      else this.trialWeapon = null;
    }
    if (replacement) {
      this.weapons[index] = replacement;
      this.weaponKick[index] = 1;
    } else {
      this.weapons.splice(index, 1);
      this.weaponKick.splice(index, 1);
    }
    if (old instanceof GenericWeapon) this.registerInFlight(old);
    this.refreshSynergies();
  }

  registerInFlight(weapon: GenericWeapon): void {
    if (!weapon.hasInFlight || this.weapons.includes(weapon) || this.inFlight.includes(weapon)) return;
    this.inFlight.push(weapon);
  }

  inFlightWeapons(): readonly GenericWeapon[] {
    return this.inFlight;
  }

  hasGroundZoneAt(x: number, y: number): boolean {
    for (const w of this.weapons) if (w instanceof GenericWeapon && w.hasGroundZoneAt(x, y)) return true;
    for (const w of this.inFlight) if (w.hasGroundZoneAt(x, y)) return true;
    return false;
  }

  onBossArrive(): void { onBossArriveImpl(this); }

  onBossKilled(enemy: Enemy): void {
    removeWhere(this.liveBosses, isDeadEntity);
    this.boss = this.liveBosses.at(-1) ?? null;
    this.bosses.unregister(enemy, this);
    this.bossKinds.add(enemy.def.kind);
    this.bossesKilled++;
    const god = this.level.id === 'l15' && enemy.def.kind === 'embergod';
    if (god) this.midChapterWon = true;
    const cleared = this.bossesKilled === this.level.bosses.length && !this.boss;
    if (cleared && this.contract.id === 'ringKeeper') this.contract.update(this);
    const deployed = cleared && this.deployEvac(enemy.x, enemy.y);
    const line = god ? '烬神倒了，瓷宫的水闸露出来了。' : `${enemy.def.name}已击破。`;
    const teaching = this.banner?.cue === 'lesson' && this.banner.time < LESSON_SECONDS;
    const next = this.boss && !teaching ? `还剩${this.boss.def.name}。` : '';
    this.announce('幸存者回报', line + next, PALETTE.gold, deployed ? 2 : 4, cleared ? '关主已清' : undefined, deployed ? 'cleared' : undefined, 'defeat', line);
    const t5 = this.base('T5');
    if (t5 > 0) this.regenBee = { left: 4, perSec: t5 };
    // v1.9 击破前哨副关主战利品闭环：非自带宝箱的副关主倒下时，若场上尚无未拾取宝箱，补投一口大补给箱
    if (!cleared && !this.ended && !enemy.def.dropsChest && this.chests.every((c) => c.dead)) this.spawnChest(enemy.x, enemy.y, true);
  }

  // ───────────────────────── 实体 / 索敌 / 战斗委托 ─────────────────────────

  enemyDefOf(kind: EnemyKind): EnemyDef {
    return ENEMY_DEFS[kind];
  }

  spawnEnemy(def: EnemyDef, x: number, y: number, hpMul: number, speedMul: number, affix?: EliteAffix): Enemy {
    return spawnEnemyImpl(this, def, x, y, hpMul, speedMul, affix);
  }

  get enemiesFull(): boolean {
    return this.enemies.length + this.eggs.length >= CONFIG.waves.maxEnemies;
  }

  dropXp(x: number, y: number, total: number): void { dropXpImpl(this, x, y, total); }
  /** @internal */ gemDropCount = 0;
  dropGemRing(x: number, y: number, total: number, count?: number): void { dropGemRingImpl(this, x, y, total, count); }
  pushGem(x: number, y: number, value: number) { return pushGemImpl(this, x, y, value); }
  spawnChest(x: number, y: number, big = false): void { spawnChestImpl(this, x, y, big); }
  splitEnemy(e: Enemy): void { splitEnemyImpl(this, e); }
  addPuddle(x: number, y: number, puddle: import('../entities/Enemy').PuddleProfile): void { addPuddleImpl(this, x, y, puddle); }
  armBlast(x: number, y: number, radius: number, damage: number, delay: number, color: string): void { armBlastImpl(this, x, y, radius, damage, delay, color); }

  announce(
    who: string, line: string, color: string, duration: number,
    warn?: string, stage?: Banner['stage'], cue?: Banner['cue'], resultLine?: string,
  ): void {
    announceImpl(this, who, line, color, duration, warn, stage, cue, resultLine);
  }

  enemiesNear(x: number, y: number, r: number, out: Enemy[]): Enemy[] {
    return enemiesNearImpl(this, x, y, r, out);
  }

  nearestEnemies(x: number, y: number, range: number, count: number, out: Enemy[]): Enemy[] {
    return nearestEnemiesImpl(this, x, y, range, count, out);
  }

  nearestUnclaimed(x: number, y: number, range: number): Enemy | null {
    return nearestUnclaimedImpl(this, x, y, range);
  }

  claimFocus(owner: object, e: Enemy): boolean { return claimFocusImpl(this, owner, e); }
  releaseFocus(owner: object, e: Enemy): void { releaseFocusImpl(this, owner, e); }

  findNearestEnemy(x: number, y: number, range: number, exclude?: ReadonlySet<Enemy>): Enemy | null {
    return nearestInImpl(this, enemiesNearImpl(this, x, y, range, this.scratch), x, y, range, exclude, false);
  }

  registerAlly(a: Ally): void { registerAllyImpl(this, a); }
  unregisterAlly(a: Ally): void { unregisterAllyImpl(this, a); }
  unregisterAllies(group: readonly Ally[]): void { unregisterAlliesImpl(this, group); }
  hurtAlly(a: Ally, amount: number): boolean { return hurtAllyImpl(this, a, amount); }
  interruptScream(e: Enemy): void { interruptScreamImpl(this, e); }

  hurtPlayer(amount: number, source: 'contact' | 'bullet' | 'blast' | 'zone' = 'contact', by?: string): boolean {
    return hurtPlayerImpl(this, amount, source, by);
  }

  burnPlayer(amount: number): void { burnPlayerImpl(this, amount); }
  deployEvac(x: number, y: number): boolean { return deployEvacImpl(this, x, y); }

  // ───────────────────────── 主模拟步 ─────────────────────────

  update(dt: number, move: Vec2): void {
    this.particles.lowPower = this.lowPower;
    this.stepIndex++;
    this.camera.update(dt);
    if (!this.ended && this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
    this.comboPop = Math.max(0, this.comboPop - dt * 3);
    const vw = this.viewW / 2 + PARTICLE_VIEW_MARGIN;
    const vh = this.viewH / 2 + PARTICLE_VIEW_MARGIN;
    this.particles.setView(this.camera.x - vw, this.camera.y - vh, this.camera.x + vw, this.camera.y + vh);
    this.updateBanner(dt);
    if (this.homeLineDelay !== null) {
      this.homeLineDelay -= dt;
      if (this.homeLineDelay <= 0) {
        this.homeLineDelay = null;
        const c = this.character;
        this.announce(c.name, c.homeLine, c.color, 4.5);
        if (this.homeGiftName) this.texts.add(this.player.x, this.player.y - 44, `班组留下的：${this.homeGiftName}`, PALETTE.gold, 13);
      }
    }

    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }

    if (this.ended) {
      if (!this.weaponsDeactivated) {
        this.weaponsDeactivated = true;
        for (const w of this.weapons) w.deactivate(this);
        for (const w of this.inFlight) w.deactivate(this);
        this.inFlight.length = 0;
        this.allies.length = 0;
        this.projectiles.length = 0;
        this.blasts.length = 0;
      }
      if (this.evacuated) this.outroTimer -= dt;
      else this.deathTimer -= dt;
      if (this.timeStopLeft <= 0) for (const b of this.enemyProjectiles) b.update(dt);
      this.creatureFx.update(dt, this);
      this.particles.update(dt);
      this.texts.update(dt);
      removeWhere(this.enemyProjectiles, isDeadEntity);
      return;
    }

    if (this.difficulty.enemyRegenAdd > 0) {
      const regen = this.difficulty.enemyRegenAdd;
      for (const e of this.enemies) if (e.hp < e.maxHp && !e.dead && !e.def.isBoss) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * regen * dt);
    }
    this.time += dt;
    this.storm.update(dt, this);
    this.spawner.update(dt, this);
    this.events.update(dt, this);
    this.chapters.update(dt, this);
    this.player.moveMul = puddleSlowAt(this, this.player.x, this.player.y);
    const fm = this.skill.frameMods(this);
    this.player.moveMul *= fm.speedMul;
    if (this.player.slamSlowTime > 0) this.player.moveMul *= this.player.slamSlowMul;
    if (this.rewards.speedBuffLeft > 0) this.player.moveMul *= this.rewards.speedBuffMul;
    this.player.moveMul *= pactSpeedMul(this);
    this.player.mods.cooldownMul = this.player.baseCooldownMul * fm.cooldownMul * pactCooldownMul(this);
    this.player.mods.areaMul = this.player.baseAreaMul * fm.areaMul;
    this.player.mods.meleeAreaMul = this.player.baseMeleeAreaMul * fm.areaMul;
    this.player.update(dt, move);
    this.skill.update(dt, this);
    if (this.stormGate) updateStormGates(this, dt);
    updateRewards(dt, this);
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
    this.particles.weaponEffects = true;
    if (this.ashLeft <= 0) {
      for (let wi = 0; wi < this.weapons.length; wi++) {
        const w = this.weapons[wi]!;
        const n0 = this.projectiles.length;
        const cd0 = w.remainingCooldown;
        w.update(dt, this);
        const cd1 = w.remainingCooldown;
        if (this.projectiles.length > n0 || (cd0 !== null && cd1 !== null && cd1 > cd0 + 0.05)) {
          this.weaponKick[wi] = 1;
        }
        if (this.projectiles.length > n0) onVolley(this, w, n0);
      }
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

    pruneFocusOwners(this);
    removeWhere(this.enemies, isDeadEntity);
    removeWhere(this.projectiles, isDeadEntity);
    removeWhere(this.enemyProjectiles, isDeadEntity);
    removeWhere(this.chests, isDeadEntity);
  }

  // ── 供回归脚本调用的薄委托方法 ──
  /** @internal */ applyBaseOpening(): void { applyBaseOpeningImpl(this); }
  /** @internal */ expireTrialWeapon(): void { expireTrialWeaponImpl(this); }
  /** @internal */ updateBasePerFrame(dt: number): void { updateBasePerFrameImpl(this, dt); }
  /** @internal */ rebuildGrid(): void { rebuildGridImpl(this); }
  /** @internal */ updateEnemies(enemyDt: number, bossDt = enemyDt): void { updateEnemiesImpl(this, enemyDt, bossDt); }
  /** @internal */ updateProjectiles(dt: number, applyDamage = damageEnemy): void { updateProjectilesImpl(this, dt, applyDamage); }
  /** @internal */ updateEnemyProjectiles(dt: number): void { updateEnemyProjectilesImpl(this, dt); }
  /** @internal */ updateContactDamage(): void { updateContactDamageImpl(this); }
  /** @internal */ updateHazards(dt: number): void { updateHazardsImpl(this, dt); }
  /** @internal */ updatePickups(dt: number): void { updatePickupsImpl(this, dt); }
  /** @internal */ updateEvac(dt: number): void { updateEvacImpl(this, dt); }
  /** @internal */ updateRegen(dt: number): void { updateRegenImpl(this, dt); }
  /** @internal */ updateBanner(dt: number): void { updateBannerImpl(this, dt); }
  /** @internal */ detonate(e: Enemy): void { detonateImpl(this, e); }
}
