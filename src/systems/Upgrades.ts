import { cardBenefit } from './CardBenefit';
import { computeLinks, linkHintFor, MAX_LINKS } from './Links';
import { ALL_REWARDS, REWARD_BY_ID, RARITY_NAME, RARITY_COLOR, applyReward, bossAlive, type RewardDef } from './Rewards';
import type { World } from '../game/World';

import { PALETTE } from '../render/color';
import { ALL_WEAPON_IDS, CATALOG_MAP, EVOLUTIONS, MAX_WEAPON_SLOTS, RARITY_WEIGHT, catalogEvolutionFor, weaponDefOf, weaponOriginOf, weaponPrefMul, weaponRarity, type EvolutionDef } from '../weapons/registry';
import { GenericWeapon } from '../weapons/catalog/GenericWeapon';
import type { BuildPref } from './BuildPrefs';
import { ITEM_BY_ID, ITEM_DEFS, itemAvailable, itemHash, itemLevelDesc, type ItemDef, type ItemEffectKey } from './Items';
import { hasBeneficiary, itemNeeds, NEEDS_BY_KEY, weaponArch } from './ItemBenefit';
import { MAX_WEAPON_LEVEL, type WeaponId } from '../weapons/Weapon';
import { FEATURED_NEW_MUL, FEATURED_PASSIVE_MUL, FEATURED_UPGRADE_MUL, isFeaturedWeapon } from './Chapters';
import { PASSIVE_DEFS, PASSIVE_IDS, passiveMaxLevel, type PassiveId } from './Passives';
import { synergiesUnlockedBy } from './Synergies';

/** 升级卡图标类型（由 UI 根据它绘制几何图标） */
export type UpgradeIcon = WeaponId | PassiveId | 'heal' | 'supply';
/** v1.0：奖励道具的图标用 'supply'，颜色由稀有度决定 */

/** 升级卡种类：决定品质角标与描边（boost = 军械挑战奖励的强化金卡） */
export type UpgradeKind = 'weapon' | 'passive' | 'evolve' | 'boost' | 'heal' | 'supply' | 'pact';

export interface UpgradeOption {
  /** 唯一标识，用于抽卡去重 */
  readonly key: string;
  readonly kind: UpgradeKind;
  readonly title: string;
  /** 角标：新武器 / Lv 2 → 3 / 被动 / 进化（强化金卡为 Lv 2 → 4） */
  readonly tag: string;
  readonly description: string;
  readonly color: string;
  readonly icon: UpgradeIcon;
  /** v1.2.0：奖励卡的物件图 key（public/items/<key>.webp，见 rewardArtOf）；缺省 = 没有图，走 icon 的线框 */
  readonly art?: string;
  // v1.8.0：发出的卡在提交时核对起始等级，失效返回 false，调用方保留本次升级。
  readonly fromLevel?: number;
  // v1.8.0：只有甘露记录发牌时的禁疗状态，提交前若有变化就换牌。
  readonly healBlocked?: boolean;
  apply(world: World): boolean | void;
  /** v1.0：稀有度（1-5），缺省 1 */
  readonly rarity?: 1 | 2 | 3 | 4 | 5;
  /** v1.0：是否为惊喜位（C 桶） */
  readonly slot?: 'A' | 'B' | 'C';
  /** v1.3：这张卡要场上先有东西接才生效，缺的是这个（卡面写「需要：炮塔」）；缺省 = 不缺 */
  readonly needs?: string;
}

/** 抽卡权重：优先给已有武器升级，其次新武器，被动兜底 */
const WEIGHT_WEAPON_UPGRADE = 3;
const WEIGHT_WEAPON_NEW = 2.5;
const WEIGHT_PASSIVE_UPGRADE = 1.6;

/** 新武器卡：若拿到它能激活协同，在简介末尾追加提示（土豆兄弟式的"组合才有流派"） */
function withSynergyHint(world: World, id: WeaponId, summary: string): string {
  const unlocks = synergiesUnlockedBy(world, id);
  // v1.8.0：只预告按现有顺序还能点亮的条目。惊喜位配对权重仍用原来的标签匹配。
  const active = world.links.active;
  const links = active.length >= MAX_LINKS ? [] : computeLinks([...world.weapons.map(w => w.id), id], active)
    .filter(link => !active.includes(link)).map(link => '联动 → ' + link.def.name);
  const parts: string[] = [];
  if (unlocks.length) parts.push(`⚡ 协同 → ${unlocks.map((s) => s.name).join(' / ')}`);
  if (links.length) parts.push(links.join(' / '));
  return parts.length ? `${summary}　${parts.join('　')}` : summary;
}
const WEIGHT_PASSIVE_NEW = 1.4;
/** v1.2 道具：每张道具卡在道具桶里的基础权重（再乘稀有度权重与流派 ×2） */
const WEIGHT_ITEM = 1;
/** v1.3：已持有道具的升级卡权重倍数（原来 ×40：道具池缩小后不用再硬抬，且一次升级最多出 1 张） */
const HELD_ITEM_UPGRADE_MUL = 3;
/** v1.3：当前没有受益对象（没炮塔 / 没随从 / 没反伤来源…）的道具权重倍数 */
const NO_BENEFICIARY_MUL = 0.25;
/** v1.3：出处幕 = 本幕的武器与道具，权重倍数 */
const HOME_ACT_MUL = 2;
/** 道具稀有度（1~5）→ 武器稀有度名，复用 RARITY_WEIGHT（越稀有越少出） */
const ITEM_RARITY_NAME = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
/** v1.2 道具卡的 key 前缀 */
export const ITEM_KEY_PREFIX = 'item:';
/** 是不是道具卡 */
export function isItemCard(o: Pick<UpgradeOption, 'key'> | null | undefined): boolean {
  return !!o && o.key.startsWith(ITEM_KEY_PREFIX);
}
/** B 位三类内容的比例：被动 40% / 道具 40% / 补给 20%（道具与奖励道具同量级；某类空了顺延） */
/** 「被动」类别里内置被动（力量核心等 6 个，进化线的前提）占的份额，其余是奖励道具里的被动 */
const B_BUILTIN_PASSIVE_SHARE = 0.45;
const B_PASSIVE_UNTIL = 0.4;
const B_ITEM_UNTIL = 0.8;
/** C 位「没见过的被动」分支里，一半概率改发道具 */
const C_ITEM_SHARE = 0.5;
/** 前 OFFER_GUARANTEE_UNTIL 次升级里保证至少出过 1 次新武器和 1 次道具 */
const OFFER_GUARANTEE_UNTIL = 4;
/** 道具断档保护：距上次出道具卡满这么多次升级后，强制补一张道具 */
const ITEM_DROUGHT = 3;
/** v1.6 道具升阶保底：手里有没满级的道具、且连续这么多手没出过它的升级卡时，强制补一张 */
const HELD_ITEM_GAP = 2;
/** 初始武器升阶保底的目标等级：未到该等级前，每 2 手至少发出 1 次初始武器升阶卡 */
const START_UP_LEVEL = 3;
/** 满足进化条件时，每次升级出现进化卡的概率（让 3 分钟关卡内可稳定触达手写及目录超构进化） */
const EVOLVE_CHANCE = 0.55;

const HEAL_RATIO = 0.4;

/** 强化金卡：一次提升的等级数（普通卡的 2 倍效果） */
const BOOST_LEVELS = 2;

interface PoolEntry {
  value: UpgradeOption;
  weight: number;
  /** 不含流派偏好的基础权重（联动抽取用它，Codex：偏好不应改变联动分支内的相对比例） */
  baseWeight?: number;
  /** 该项可升格为强化金卡时的生成函数（剩余等级不足 BOOST_LEVELS 时为空） */
  boost?: () => UpgradeOption;
}

/** 稀有被动（追踪仪）在升级池里的权重折扣：出了就要改变打法，所以比普通被动少见 */
const RARE_PASSIVE_WEIGHT = 0.6;

/**
 * 构建当前可选的全部升级项（带权重）：未满级武器 + 未满级被动。
 * 章节主推只乘在权重上（升级 ×3 / 新武器 ×2 / 被动 ×1.5），不增删任何选项。
 */
// v1.8.0：提交时只重建指定键，避免重新生成几百张无关卡的描述。
/** 道具是否具备进入当前手牌池的资格（角色专属随身信物严格绑定本人） */
export function itemPoolEligible(world: World, d: ItemDef, lv = world.player.items[d.id] ?? 0): boolean {
  if (lv >= d.max) return false;
  if (d.characterId && d.characterId !== world.character.id) return false;
  if (d.homeAct >= 0 && d.homeAct !== world.level.act) return false;
  if (!itemAvailable(d, world.difficulty.chestChanceMul)) return false;
  const needs = itemNeeds(d, world);
  if (world.levelUpCount < 2 && world.player.level <= 3 && needs && !needs.includes('部分需要')) return false;
  return (Object.keys(d.effects) as ItemEffectKey[]).some((k) => !(k in NEEDS_BY_KEY) || hasBeneficiary(world, k));
}

function buildPool(world: World, onlyKey?: string): PoolEntry[] {
  const pool: PoolEntry[] = [];
  // v1.3 出处：本关所属幕；出处幕 = 本幕的武器与道具权重 ×2
  const act = world.level?.act ?? -1;
  // 查不到出处的武器（act = -1）不参与本幕加权：否则没有关卡时两个 -1 会误配成 ×2
  const homeMul = (id: WeaponId): number => {
    const originAct = weaponOriginOf(id).act;
    return originAct >= 0 && originAct === act ? HOME_ACT_MUL : 1;
  };
  const player = world.player;
  const chapter = world.chapters.current;

  for (const id of ALL_WEAPON_IDS) {
    if (onlyKey && onlyKey !== `weapon:${id}`) continue;
    const def = weaponDefOf(id);
    const owned = world.getWeapon(id);
    // 试射票的临时武器不进升级池（到点就回收）
    if (world.trialWeapon?.id === id) continue;
    // 目录武器按稀有度加权：越稀有越少出；L5 偏心骰把稀有以上的权重拉高
    const rarity = weaponRarity(id);
    const rarityW = (RARITY_WEIGHT[rarity] / RARITY_WEIGHT.common) * (rarity !== 'common' ? 1 + 0.25 * world.base('L5') : 1);
    if (owned) {
      if (owned.isMaxed) continue;
      const lv = owned.level;
      const next = lv + 1;
      pool.push({
        weight: WEIGHT_WEAPON_UPGRADE * (isFeaturedWeapon(chapter, id) ? FEATURED_UPGRADE_MUL : 1) * homeMul(id),
        boost: lv + BOOST_LEVELS <= MAX_WEAPON_LEVEL ? () => boostWeaponOption(id, lv) : undefined,
        value: {
          key: `weapon:${id}`,
          kind: 'weapon',
          title: def.name,
          fromLevel: lv,
          tag: `Lv ${owned.level} → ${next}`,
          description: def.describe(next),
          color: def.color,
          icon: id,
          apply: (w) => w.getWeapon(id)?.levelUp(),
        },
      });
    } else if (!world.ownsWeaponLine(id) && world.ownedWeaponCount < MAX_WEAPON_SLOTS) {
      const heroArch = charactersTartArch(world);
      const sameHeroArch = heroArch && CATALOG_MAP.get(id)?.archetype === heroArch ? 1.5 : 1;
      pool.push({
        // v1.0.8 流派偏好：只加权「新武器」候选，本系 ×2 其它 ×1（不惩罚非本系）；跨幕同初武谱系 ×1.5 延续手感
        weight: WEIGHT_WEAPON_NEW * rarityW * (isFeaturedWeapon(chapter, id) ? FEATURED_NEW_MUL : 1) * weaponPrefMul(id, buildPrefOf(world)) * homeMul(id) * sameHeroArch,
        baseWeight: WEIGHT_WEAPON_NEW * rarityW * (isFeaturedWeapon(chapter, id) ? FEATURED_NEW_MUL : 1),
        value: {
          key: `weapon:${id}`,
          kind: 'weapon',
          title: def.name,
          tag: '新武器',
          description: withSynergyHint(world, id, def.summary),
          color: def.color,
          icon: id,
          apply: (w) => w.addWeapon(id),
        },
      });
    }
  }

  // v1.2 道具：每件未满级的道具一张卡（新道具 / 升级），不占武器格与被动栏；
  // 权重 = 稀有度权重 × 流派（道具 pref 与玩家所选流派相同则 ×2，与武器的做法一致）
  // v1.3：① 只出本幕件与通用件；② 已持有道具的升级卡 ×3（每次升级最多 1 张，见 rollUpgrades）；
  //       ③ 场上没有受益对象的道具 ×0.25，卡面写「需要：X」；④ 本幕道具 ×2
  const prefNow = buildPrefOf(world);
  // 前 2 次升级屏蔽带「需要」的无受益道具卡，避免新手开局首升抽到废卡
  const skipNeeds = world.levelUpCount < 2 && player.level <= 3;
  for (const d of ITEM_DEFS) {
    if (onlyKey && onlyKey !== `item:${d.id}`) continue;
    // 角色专属随身信物严格绑定本人，绝不污染其他主角的升级卡池
    if (d.characterId && d.characterId !== world.character.id) continue;
    if (d.homeAct >= 0 && d.homeAct !== act) continue;
    // v1.8.0：出身赠品和发牌共用当前掉率，点名重建与提交也经过这里。
    if (!itemAvailable(d, world.difficulty.chestChanceMul)) continue;
    const lv = player.items[d.id] ?? 0;
    if (lv >= d.max) continue;
    const needs = itemNeeds(d, world);
    if (skipNeeds && needs && !needs.includes('部分需要')) continue;
    const w = WEIGHT_ITEM * (RARITY_WEIGHT[ITEM_RARITY_NAME[d.rarity - 1] ?? 'common'] / RARITY_WEIGHT.common) * (prefNow !== 'free' && d.pref === prefNow ? 2 : 1)
      * (lv > 0 ? HELD_ITEM_UPGRADE_MUL : 1) * (needs ? NO_BENEFICIARY_MUL : 1) * (d.homeAct >= 0 && d.homeAct === act ? HOME_ACT_MUL : 1)
      * (d.characterId === world.character.id && lv === 0 ? 4 : 1);
    pool.push({ value: itemOption(d, lv, needs), weight: w, baseWeight: w });
  }
  // 被动栏位已满时只能升级已有被动（栏位上限受基地「扩容背包」影响）
  const slotsFull = player.passiveCount >= player.mods.passiveSlots;
  for (const id of PASSIVE_IDS) {
    if (onlyKey && onlyKey !== `passive:${id}`) continue;
    const lv = player.passiveLevels[id];
    const max = passiveMaxLevel(id);
    if (lv >= max || (lv === 0 && slotsFull)) continue;
    const def = PASSIVE_DEFS[id];
    pool.push({
      weight:
        (lv === 0 ? WEIGHT_PASSIVE_NEW : WEIGHT_PASSIVE_UPGRADE) * (chapter.passives.includes(id) ? FEATURED_PASSIVE_MUL : 1) * (def.rarity ? RARE_PASSIVE_WEIGHT : 1),
      value: passiveOption(id, lv),
      boost: lv + BOOST_LEVELS <= max ? () => boostPassiveOption(id, lv) : undefined,
    });
  }
  // 封条（U02）：本局放逐的卡不再出现
  return world.banished.size ? pool.filter((e) => !world.banished.has(e.value.key)) : pool;
}

/** 玩家本局所选流派（World.buildPref 由选关界面写入；缺省自由） */
function buildPrefOf(world: World): BuildPref {
  return (world as World & { buildPref?: BuildPref }).buildPref ?? 'free';
}

/** v1.2 道具卡：以「道具」类卡出现（kind 复用 passive，key = item:<id>），角标带稀有度与等级；needs = 卡面「需要：X」 */
export function itemOption(def: ItemDef, lv: number, needs = ''): UpgradeOption {
  return {
    key: `${ITEM_KEY_PREFIX}${def.id}`,
    kind: 'passive',
    title: def.name,
    fromLevel: lv,
    tag: lv === 0 ? '新道具' : `道具 Lv ${lv} → ${lv + 1}`,
    description: itemLevelDesc(def, lv + 1),
    color: def.color,
    icon: `${ITEM_KEY_PREFIX}${def.id}` as UpgradeIcon,
    rarity: def.rarity,
    // v1.8.0：从选项到条件行保持同一个名称。
    needs: needs || undefined,
    apply: (w) => w.addItem(def.id),
  };
}

function wPlayerLv(world: World, id: string): number {
  return world.player.items[id] ?? 0;
}

/** 已持有道具的升级卡（新道具卡不算） */
function isHeldItemUpgrade(o: Pick<UpgradeOption, 'key' | 'tag'>): boolean {
  return isItemCard(o) && o.tag !== '新道具';
}

/** 新武器卡 */
function isFreshWeapon(o: Pick<UpgradeOption, 'kind' | 'tag'>): boolean {
  return o.kind === 'weapon' && o.tag === '新武器';
}

/** 「新卡」= 新武器或新道具（已持有道具的升级卡不算：它不给玩家新的东西） */
function isFreshCard(o: UpgradeOption | undefined): boolean {
  return !!o && (isFreshWeapon(o) || (isItemCard(o) && o.tag === '新道具'));
}

/** 道具卡的效果键集合，同组只比效果、不比倍率。 */
function itemCardKey(o: Pick<UpgradeOption, 'key'>): string {
  if (!isItemCard(o)) return '';
  const def = ITEM_BY_ID.get(o.key.slice(ITEM_KEY_PREFIX.length));
  return def ? Object.keys(def.effects).sort().join('+') : o.key;
}

const HAND_BEHAVIOR: Readonly<Record<string, readonly string[]>> = {
  missile: ['pierce'], missile_prime: ['pierce', '齐射'],
  flamethrower: ['burn', '锥形'], frost: ['chill', 'pierce'], thorns: ['绊脚'], wolf: ['扑咬重生'],
};
const SHARED_FAMILY: Readonly<Record<string, string>> = {
  'passive:power': 'playerDamageMul', 'passive:swiftboots': 'playerSpeedMul', 'passive:cooldown': 'playerCooldownMul',
  'passive:magnet': 'playerPickupMul', 'passive:armor': 'playerArmorAdd', 'reward:P14': 'burnMul',
};

/** 效果族忽略名字、出处与加成大小。效果键本身包含受益对象与触发方式。 */
export function effectFamily(o: UpgradeOption): string {
  if (isItemCard(o)) return itemCardKey(o);
  if (o.key.startsWith('weapon:')) {
    const spec = CATALOG_MAP.get(o.icon);
    const arch = spec?.archetype ?? weaponArch({ id: o.icon });
    if (!arch) return o.key;
    // 手写武器也按实际出手归族；只有不同的出手方式才另列。
    const mods = spec ? [...spec.modifiers] : [...(HAND_BEHAVIOR[o.icon] ?? [])];
    if (spec?.splinter) mods.push('碎片');
    return `打法:${arch}:${mods.sort().join('+')}`;
  }
  return SHARED_FAMILY[o.key] ?? o.key;
}

type SlotRule = (o: UpgradeOption) => boolean;

function surpriseCandidate(o: UpgradeOption, linked: SlotRule): boolean {
  return isItemCard(o) || o.kind === 'pact' || (o.kind === 'supply' && (o.rarity ?? 1) >= 3)
    || (o.kind === 'passive' && (o.key.startsWith('reward:') || o.tag === '被动')) || (o.kind === 'weapon' && linked(o));
}

/** 点名和特殊卡先落座，其次兑现槽位保底，普通槽只在本桶无解时跨桶补。 */
export function settleHand(hand: UpgradeOption[], pool: PoolEntry[], inactive: ReadonlySet<string>, locked: ReadonlySet<string>, limit: number, rules: ReadonlyMap<number, SlotRule> = new Map(), high?: { index: number; rule: SlotRule }, linked: SlotRule = () => false): UpgradeOption[] {
  const used = new Set<string>();
  const keys = new Set<string>();
  let held = false;
  const out: (UpgradeOption | undefined)[] = Array.from({length: limit});
  const legal = (o: UpgradeOption) => !keys.has(o.key) && !used.has(effectFamily(o)) && !(held && isHeldItemUpgrade(o)) && !(o.kind === 'pact' && out.some(x => x?.kind === 'pact'));
  const put = (o: UpgradeOption, i: number) => { out[i] = o; used.add(effectFamily(o)); keys.add(o.key); held ||= isHeldItemUpgrade(o); };
  // v1.8.0：按锁定顺序先放书签，再放橱窗等保底。固定卡也须去重，冲突的空位交给下方保底重抽。
  const fixedKeys = new Set(locked);
  for (const o of hand) if (o.kind === 'evolve' || o.kind === 'boost') fixedKeys.add(o.key);
  for (const key of fixedKeys) {
    const i = hand.findIndex(o => o.key === key);
    const card = hand[i];
    if (card && i < limit && legal(card)) put(card, i);
  }
  const fill = (i: number, deferred: boolean, rule?: SlotRule) => {
    const slot = hand[i]?.slot;
    const candidates = pool.filter(({value: o}) => legal(o) && inactive.has(o.key) === deferred && (!rule || rule(o)) && (o.kind !== 'pact' || (slot === 'C' && !out.some(x => x?.kind === 'pact'))));
    const preferred = candidates.filter(({value: o}) => slot === 'A' ? o.kind === 'weapon' : slot === 'B' ? o.kind !== 'weapon' : slot === 'C' ? surpriseCandidate(o, linked) : true);
    const fallback = slot === 'A' ? candidates.filter(e => !e.value.key.startsWith('reward:')) : [];
    const picked = drawOne(preferred.length ? preferred : fallback.length ? fallback : candidates);
    if (picked) put({...picked.value, slot}, i);
  };
  const unsatisfied = new Set<number>();
  const reserve = (i: number, rule: SlotRule) => {
    const original = hand[i];
    if (original && rule(original) && legal(original) && !inactive.has(original.key)) put(original,i);
    else {
      fill(i,false,rule);
      if (!out[i]) fill(i,true,rule);
    }
  };
  if (high && high.index < limit && !out[high.index]) {
    const highIndex = high.index;
    const other = rules.get(highIndex);
    // 拆槽时先留出另一槽的保底候选，避免联动武器占掉唯一可用的效果族。
    const leavesRoom = (first: UpgradeOption) => [...rules].every(([i, rule]) => {
      if (i >= limit || out[i] || (i === highIndex && (rule(first) || out.some(o => o && rule(o))))) return true;
      return out.some((card, j) => {
        if (card || j === highIndex || (i === highIndex ? rules.has(j) : j !== i)) return false;
        const fits = (o: UpgradeOption) => rule(o) && legal(o) && o.key !== first.key && effectFamily(o) !== effectFamily(first)
          && !(isHeldItemUpgrade(first) && isHeldItemUpgrade(o)) && (o.kind !== 'pact' || (hand[j]?.slot === 'C' && first.kind !== 'pact'));
        const original = hand[j];
        return (original && !inactive.has(original.key) && fits(original)) || pool.some(e => fits(e.value));
      });
    });
    const combined = (o: UpgradeOption) => high.rule(o) && (!other || other(o));
    reserve(highIndex, o => combined(o) && leavesRoom(o));
    if (!out[highIndex] && other) reserve(highIndex, o => high.rule(o) && leavesRoom(o));
    if (!out[highIndex]) reserve(highIndex, combined);
    if (!out[highIndex] && other) reserve(highIndex, high.rule);
  }
  for (const [i,rule] of rules) {
    if (!hand[i] || i >= limit) continue;
    if (!out[i]) reserve(i,rule);
    if (!out[i] || !rule(out[i]!)) unsatisfied.add(i);
  }
  // 稀有度留在惊喜位；同位的新卡保底若没兑现，另找空位。
  const reassigned = new Set<number>();
  for (const i of unsatisfied) {
    const rule = rules.get(i)!;
    if (out.some(o => o && rule(o))) continue;
    for (let j = 0; j < limit; j++) {
      if (out[j] || rules.has(j)) continue;
      reserve(j,rule);
      if (out[j]) { reassigned.add(j); break; }
    }
  }
  hand.slice(0, limit).forEach((o,i) => { if (!out[i] && o.kind !== 'heal' && !inactive.has(o.key) && legal(o)) put(o,i); });
  for (const deferred of [false,true]) {
    for (let i = 0; i < limit; i++) if (!out[i]) fill(i,deferred);
  }
  const movableAt = (o: UpgradeOption, i: number) => o.kind !== 'pact' && !fixedKeys.has(o.key) && !rules.get(i)?.(o) && !reassigned.has(i) && !(high?.index === i && high.rule(o));
  const movable = out.flatMap((o,i) => o && movableAt(o,i) ? [o] : []);
  movable.sort((a,b) => Number(inactive.has(a.key)) - Number(inactive.has(b.key)));
  let next = 0;
  out.forEach((o,i) => {
    if (!o || !movableAt(o,i)) return;
    const card = movable[next++]!;
    out[i] = card.slot === o.slot ? card : {...card, slot: o.slot};
  });
  const result = out.filter((o): o is UpgradeOption => !!o);
  return result.length ? result : [healOption()];
}

/** 被动升级卡 */
export function passiveOption(id: PassiveId, lv: number): UpgradeOption {
  const def = PASSIVE_DEFS[id];
  return {
    key: `passive:${id}`,
    kind: 'passive',
    title: def.name,
    fromLevel: lv,
    tag: lv === 0 ? '被动' : `Lv ${lv} → ${lv + 1}`,
    description: def.describe(lv + 1),
    color: def.color,
    icon: id,
    rarity: def.rarity,
    apply: (w) => w.player.upgradePassive(id),
  };
}

/** 强化金卡 · 武器：同一武器一次 +BOOST_LEVELS 级 */
function boostWeaponOption(id: WeaponId, lv: number): UpgradeOption {
  const def = weaponDefOf(id);
  const to = lv + BOOST_LEVELS;
  return {
    key: `weapon:${id}`,
    kind: 'boost',
    title: def.name,
    fromLevel: lv,
    tag: `Lv ${lv} → ${to}`,
    description: def.describe(to, lv),
    color: def.color,
    icon: id,
    apply: (w) => {
      const wpn = w.getWeapon(id);
      for (let i = 0; i < BOOST_LEVELS; i++) wpn?.levelUp();
    },
  };
}

/** 强化金卡 · 被动：被动一次 +BOOST_LEVELS 级（未获得的被动直接到 Lv BOOST_LEVELS） */
function boostPassiveOption(id: PassiveId, lv: number): UpgradeOption {
  const def = PASSIVE_DEFS[id];
  const to = lv + BOOST_LEVELS;
  return {
    key: `passive:${id}`,
    kind: 'boost',
    title: def.name,
    fromLevel: lv,
    tag: `Lv ${lv} → ${to}`,
    description: def.describe(to),
    color: def.color,
    icon: id,
    apply: (w) => {
      for (let i = 0; i < BOOST_LEVELS; i++) w.player.upgradePassive(id);
    },
  };
}

/** 当前满足条件的进化线（手写 10 把 + 持有满级目录武器的超构觉醒） */
export function availableEvolutions(world: World): EvolutionDef[] {
  const out: EvolutionDef[] = [];
  for (const evo of EVOLUTIONS) {
    // v1.8.0：进化单独抽取，也要遵守放逐和试射票限制。
    if (world.banished.has(`evolve:${evo.to}`) || world.trialWeapon?.id === evo.from) continue;
    const wpn = world.getWeapon(evo.from);
    if (wpn && wpn.isMaxed && world.player.passiveLevels[evo.passive] >= evo.passiveLevel) out.push(evo);
  }
  for (const wpn of world.weapons) {
    if (!(wpn instanceof GenericWeapon) || wpn.prime || !wpn.isMaxed) continue;
    if (world.trialWeapon?.id === wpn.spec.id) continue;
    const evo = catalogEvolutionFor(wpn.spec.id);
    if (!evo || world.banished.has(`evolve:${evo.to}`)) continue;
    if (world.player.passiveLevels[evo.passive] >= evo.passiveLevel) out.push(evo);
  }
  return out;
}

function evolveOption(evo: EvolutionDef): UpgradeOption {
  // v1.8.0：进化角标说明类别，正文给新能力。
  const to = weaponDefOf(evo.to);
  return {
    key: `evolve:${evo.to}`,
    kind: 'evolve',
    title: to.name,
    tag: '进化',
    description: to.summary,
    color: to.color,
    icon: evo.to,
    apply: (w) => w.evolveWeapon(evo),
  };
}

// v1.8.0：各槽暂用甘露占位，整手补完仍无牌可选时才展示。
function healOption(healBlocked = false): UpgradeOption {
  return {
    key: 'heal',
    kind: 'heal',
    healBlocked,
    title: '余烬甘露',
    tag: '恢复',
    description: healBlocked ? '禁疗中 · 现在不回血' : `回复 ${HEAL_RATIO * 100}% 最大生命`,
    color: PALETTE.heal,
    icon: 'heal',
    apply: (w) => {
      const healed = w.player.heal(w.player.maxHp * HEAL_RATIO);
      if (healed > 0) {
        const amount = healed < 0.01 ? '不足 0.01' : '+' + Number(healed.toFixed(2));
        w.texts.add(w.player.x, w.player.y - 24, amount, PALETTE.heal, 16);
      }
    },
  };
}

/** 按权重不放回抽一项 */
function drawOne(pool: PoolEntry[]): PoolEntry | undefined {
  let total = 0;
  for (const p of pool) total += p.weight;
  let roll = Math.random() * total;
  let index = pool.length - 1;
  for (let i = 0; i < pool.length; i++) {
    roll -= (pool[i] as PoolEntry).weight;
    if (roll <= 0) {
      index = i;
      break;
    }
  }
  return pool.splice(index, 1)[0];
}

/**
 * 稀有度加权注入点：军械挑战奖励期间（world.challengeBoostRemaining > 0）
 * v1.8.0：只生成强化金卡，次数留到确认这一手时扣。
 * picks 与 result 一一对应（进化卡 / 恢复卡为 null），rest 为未抽中的池。
 * 1. 优先把已抽中的可强化项随机升格为金卡；
 * 2. 已抽中的都不可强化时，从未抽中的可强化项里按权重补一张，替换末位非进化卡；
 * 3. 整池都无可强化项时退化为普通选项，计数不消耗（顺延到下一次升级）。
 */
function injectRarityBoost(result: UpgradeOption[], picks: (PoolEntry | null)[], rest: PoolEntry[], locked: ReadonlySet<string>, reserved: ReadonlySet<string>): void {
  const drawn: number[] = [];
  const compatible = (p: PoolEntry) => !result.some(o => locked.has(o.key) && effectFamily(o) === effectFamily(p.value));
  picks.forEach((p, i) => {
    if (p?.boost && !locked.has(result[i]!.key) && compatible(p)) drawn.push(i);
  });
  let slot = -1;
  let boost: (() => UpgradeOption) | undefined;
  if (drawn.length > 0) {
    slot = drawn[Math.floor(Math.random() * drawn.length)] ?? 0;
    boost = picks[slot]?.boost;
  } else {
    // 补位：从未抽中（key 不在 result 里）的可强化项里抽，避免同 key 并列；末位起找，但跳过手里唯一的新卡
    boost = drawOne(rest.filter((p) => p.boost && compatible(p) && !result.some((r) => r.key === p.value.key)))?.boost;
    if (boost) {
      const fresh = result.filter(isFreshCard).length;
      for (let i = result.length - 1; i >= 0; i--) {
        const r = result[i];
        if (r && !locked.has(r.key) && r.kind !== 'evolve' && !(fresh === 1 && isFreshCard(r))) {
          slot = i;
          break;
        }
      }
    }
  }
  // v1.8.0：书签、票根和普通保底挤满时，先尝试把原卡按同一键升格。
  // 仍无解时让普通保底、未钉住的随机进化依次让位。书签和惊喜位仍保留。
  if (!boost || slot < 0) {
    const fits = (p: PoolEntry) => p.boost && !result.some(o => reserved.has(o.key) && o.key !== p.value.key && effectFamily(o) === effectFamily(p.value));
    const same = rest.find(p => fits(p) && result.some(o => o.key === p.value.key && !(o.slot === 'C' && reserved.has(o.key))));
    if (same) {
      slot = result.findIndex(o => o.key === same.value.key);
      boost = same.boost;
    } else {
      const free = (o: UpgradeOption) => o.kind !== 'evolve' && !reserved.has(o.key);
      slot = result.findIndex(o => free(o) && !isFreshCard(o));
      if (slot < 0) slot = result.findIndex(free);
      if (slot < 0) slot = result.findIndex(o => o.kind === 'evolve' && !reserved.has(o.key));
      if (slot < 0) return;
      boost = drawOne(rest.filter(p => fits(p) && !reserved.has(p.value.key)))?.boost;
    }
  }
  if (!boost || slot < 0) return;
  result[slot] = { ...boost(), slot: result[slot]?.slot };
}

// v1.9：记录本局是否已刷出过角色专属信物（保证前 3 手必现身一次，强化人物与道具联动）
const keepsakeOffered = new WeakSet<World>();
// v1.9：记录上次触发「已持有道具升级保底」的手号，避免玩家拒选拥有道具（如开局赠礼）时每手无限复刷挤死被动与奖励卡
const heldOfferedAt = new WeakMap<World, number>();

function charactersTartArch(world: World): string | undefined {
  return CATALOG_MAP.get(world.character.startWeapon)?.archetype;
}
type Boss = NonNullable<World['boss']>;
interface Bookmark {
  key: string;
  boss: Boss;
}
interface UpgradeTurn {
  readonly serial: number;
  readonly boost: boolean;
  readonly extra: boolean;
  readonly ticket: boolean;
  /** 只记本手仍可点的键。提交后置空，旧选项立即失效。 */
  hand: Set<string> | null;
  /** 角标暂选，换手即清。 */
  draft: Bookmark | null;
  /** 提交前是上次留下的书签，提交后换成本次确认的书签。 */
  pin: Bookmark | null;
  // v1.8.0：升级冻结期间，角标可复用本手查到的备用关主（包括没有关主）。
  fallbackBoss?: Boss | null;
}
const turns = new WeakMap<World, UpgradeTurn>();
// 幕终两位关主可能先后成为当前目标，切回第一位时仍应记得他用过的书签。
const spent = new WeakSet<Boss>();

function pinBoss(world: World, display?: UpgradeTurn): Boss | null {
  if (world.ended || !world.rewards.owned.has('P24')) return null;
  let boss = world.boss;
  if (!boss || boss.dead) {
    if (display?.fallbackBoss !== undefined && !display.fallbackBoss?.dead) boss = display.fallbackBoss;
    else {
      boss = world.enemies.find(e => e.def.isBoss && !e.dead) ?? null;
      if (display) display.fallbackBoss = boss;
    }
  }
  return boss && !spent.has(boss) ? boss : null;
}

export function canPin(world: World): boolean {
  // v1.8.0：只有绘制角标复用查询，点选和提交时仍核实当前关主。
  const turn = turns.get(world);
  return !!pinBoss(world, turn?.hand && turn.serial === world.levelUpCount ? turn : undefined);
}

export function markedKey(world: World): string | undefined {
  return turns.get(world)?.draft?.key;
}

export function togglePin(world: World, key: string): void {
  const turn = turns.get(world);
  const boss = pinBoss(world);
  if (!boss || turn?.serial !== world.levelUpCount || !turn.hand?.has(key) || world.banished.has(key)) return;
  turn.draft = turn.draft?.key === key ? null : { key, boss };
}

function refundPin(turn: UpgradeTurn): void {
  if (turn.pin) spent.delete(turn.pin.boss);
  turn.pin = null;
}

export function banishUpgrade(world: World, key: string): boolean {
  const turn = turns.get(world);
  if (world.ended || !world.banishPending || turn?.serial !== world.levelUpCount) return false;
  if (!turn.hand || turn.hand.size <= 1 || !turn.hand.delete(key)) return false;
  world.banished.add(key);
  world.banishPending = false;
  if (turn.draft?.key === key) turn.draft = null;
  if (turn.pin?.key === key) refundPin(turn);
  return true;
}

// v1.8.0：普通抽取、点名与提交共用同一套条件。契约同时只准有一张，单挑契还要有活关主。
function rewardAllowed(world: World, r: RewardDef): boolean {
  return !world.banished.has(`reward:${r.id}`) && !world.rewards.owned.has(r.id)
    && (r.kind !== 'pact' || (!world.rewards.pact && (r.op !== 'pactDuel' || bossAlive(world))));
}

function currentOption(world: World, key: string, boost = false): UpgradeOption | undefined {
  // v1.8.0：甘露是最后一张可提交的牌，不进封条池。
  if (key === 'heal') return healOption(world.player.healBlocked);
  if (world.banished.has(key)) return;
  if (key.startsWith('reward:')) {
    const r = REWARD_BY_ID.get(key.slice(7));
    return r && rewardAllowed(world, r) ? rewardOption(r, 'B') : undefined;
  }
  if (key.startsWith('evolve:')) {
    const evo = availableEvolutions(world).find(e => key === `evolve:${e.to}`);
    return evo && evolveOption(evo);
  }
  const entry = buildPool(world, key)[0];
  return boost ? entry?.boost?.() : entry?.value;
}

// v1.8.0：出现次数按最终确认的这手统计。放逐会移除屏幕上的卡，但它已在这手出现过。
function confirmHand(world: World, turn: UpgradeTurn, cards: UpgradeOption[], count: number, picked: UpgradeOption): void {
  const rs = world.rewards;
  if (turn.boost && cards.some(o => o.kind === 'boost')) world.challengeBoostRemaining--;
  if (turn.extra && cards.length > count) rs.extraOption--;
  // 本次又选到金色票根时，新领的资格留给下一次。
  if (turn.ticket && (cards.find(o => o.slot === 'C')?.rarity ?? 1) >= 4 && picked.key !== 'reward:U15') rs.guaranteeHighNext = false;
  if (cards.some(isFreshWeapon)) world.newWeaponOffers++;
  if (cards.some(o => o.key === `weapon:${world.character.startWeapon}` && o.fromLevel !== undefined)) world.startUpOfferHand = turn.serial;
  if (cards.some(isHeldItemUpgrade)) world.heldItemOfferHand = turn.serial;
  if (cards.some(isItemCard)) {
    world.itemOffers++;
    world.lastItemOfferAt = turn.serial;
  }
  // 先让玩家选的卡生效，再决定另一张还能不能钉。格满、签约、自选都不占用书签。
  const draft = turn.draft;
  turn.draft = null;
  turn.pin = null;
  if (draft && draft.key !== picked.key && draft.boss === pinBoss(world) && currentOption(world, draft.key)) {
    turn.pin = draft;
    spent.add(draft.boss);
  }
}

function deal(turn: UpgradeTurn, cards: UpgradeOption[], count: number): UpgradeOption[] {
  const hand = new Set(cards.map(o => o.key));
  turn.hand = hand;
  turn.draft = null;
  turn.fallbackBoss = undefined;
  if (turn.pin && !hand.has(turn.pin.key)) refundPin(turn);
  return cards.map(card => ({
    ...card,
    apply(w) {
      if (turns.get(w) !== turn || w.ended || w.levelUpCount !== turn.serial || turn.hand !== hand || !hand.has(card.key)) return false;
      const live = currentOption(w, card.key, card.kind === 'boost');
      if (turn.pin && turn.pin.key !== card.key && !currentOption(w, turn.pin.key)) refundPin(turn);
      if (!live || live.kind !== card.kind || live.fromLevel !== card.fromLevel || live.healBlocked !== card.healBlocked) {
        if (turn.pin?.key === card.key) refundPin(turn);
        return false;
      }
      turn.hand = null;
      if (live.apply(w) === false) {
        turn.hand = hand;
        return false;
      }
      confirmHand(w, turn, cards, count, live);
      return true;
    },
  }));
}

/**
 * 抽取 count 张不重复的升级卡：未满级武器与未满级被动混在一个池里按权重抽，
 * 满足进化条件时以 EVOLVE_CHANCE 概率把第一张替换为金色进化卡，
 * 最后经稀有度注入点（军械挑战奖励）决定是否升格一张强化金卡。
 */
export function rollUpgrades(world: World, count = 3): UpgradeOption[] {
  // v1.8.0：重掷复用本次资格，连升时按已确认的次数进入下一次。
  let turn = turns.get(world);
  if (!turn || turn.serial !== world.levelUpCount) {
    if (turn?.pin && (turn.hand || turn.serial + 1 !== world.levelUpCount)) refundPin(turn);
    turn = {
      serial: world.levelUpCount, boost: world.challengeBoostRemaining > 0,
      extra: world.rewards.extraOption > 0, ticket: world.rewards.guaranteeHighNext,
      hand: null, draft: null, pin: turn?.pin ?? null,
    };
    turns.set(world, turn);
  } else if (!turn.hand) return [];
  const pinned = turn.pin && currentOption(world, turn.pin.key);
  if (turn.pin && !pinned) refundPin(turn);
  const pinnedKey = pinned?.key ?? null;
  const all = buildPool(world);
  const inactive = new Set<string>();
  const mark = (o: UpgradeOption) => {
    if (cardBenefit(o, world).inactive) inactive.add(o.key);
  };
  for (const e of all) {
    const o = e.value;
    if (isItemCard(o)) {
      const d = ITEM_BY_ID.get(o.key.slice(ITEM_KEY_PREFIX.length))!;
      if (!(Object.keys(d.effects) as ItemEffectKey[]).some(k => hasBeneficiary(world, k))) inactive.add(o.key);
    } else if (o.key === 'passive:homing' || o.key === 'passive:cooldown') mark(o);
  }
  const rewards = ALL_REWARDS.filter(r => rewardAllowed(world, r));
  for (const r of rewards) mark(rewardOption(r, 'B'));
  const pool = all.filter(e => !inactive.has(e.value.key));
  const locked = new Set<string>();
  if (pinnedKey) locked.add(pinnedKey);
  const evolutions = availableEvolutions(world);
  // v1.0 三桶（Codex）：A 稳定成长 / B 规则变化 / C 惊喜位
  const a: UpgradeOption[] = [];
  const b: UpgradeOption[] = [];
  const c: UpgradeOption[] = [];
  const seen = new Set<string>();
  const weaponUps = pool.filter((e) => e.value.kind === 'weapon' && e.value.tag !== '新武器');
  const weaponNew = pool.filter((e) => e.value.kind === 'weapon' && e.value.tag === '新武器');
  const oldPassives = pool.filter((e) => e.value.key.startsWith('passive:'));
  const items = pool.filter((e) => isItemCard(e.value));
  // v1.3 道具两条规矩：一次升级最多 1 张「已持有道具的升级卡」；同手道具卡主效果键不重复。
  // 抽到一张后就把它挡掉的卡从道具桶里拿走（保底补卡也从同一个桶里拿）；
  // 钉卡、保底换卡等直接赋值的路径绕过了这层登记，所以发牌中途和末尾各整理一次手牌（见 tidyHand）。
  let heldTaken = false;
  const itemKeys = new Set<string>();
  const itemAllowed = (o: UpgradeOption): boolean => !(isHeldItemUpgrade(o) && heldTaken) && !itemKeys.has(itemCardKey(o));
  const noteItem = (o: UpgradeOption): void => {
    if (!isItemCard(o)) return;
    if (isHeldItemUpgrade(o)) heldTaken = true;
    itemKeys.add(itemCardKey(o));
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it && !itemAllowed(it.value)) items.splice(i, 1);
    }
  };
  /** 还没进过手牌的新武器 / 新道具 */
  const freshEntry = (e: PoolEntry): boolean => !seen.has(e.value.key) && (e.value.tag === '新武器' || e.value.tag === '新道具');
  /**
   * 整理一手牌（原地改，返回被换掉的桶下标）：守住两条规矩——最多 1 张已持有道具的升级卡、同手道具卡主效果键不重复。
   * keepKey 那张（书签钉住的卡）先登记，犯规的是别的卡；犯规的卡先换成池子里还合法的新道具 / 新武器
   * （经 noteItem 登记，并从桶里拿走），都换不到才用恢复卡。整理后把整手道具卡重新登记一遍，后面的抽取才知道手牌里有什么。
   */
  const tidyHand = (hands: UpgradeOption[][], keepKey: string | null): number[] => {
    const swapped: number[] = [];
    const pos: [number, number][] = [];
    hands.forEach((bk, bi) => bk.forEach((_, ci) => pos.push([bi, ci])));
    // 被钉的卡排最前：它是玩家点名要的，冲突时留它
    pos.sort((p, q) => Number(hands[q[0]]?.[q[1]]?.key === keepKey) - Number(hands[p[0]]?.[p[1]]?.key === keepKey));
    let held = false;
    const keys = new Set<string>();
    for (const [bi, ci] of pos) {
      const o = hands[bi]?.[ci];
      if (!o || !isItemCard(o)) continue;
      const k = itemCardKey(o);
      if (!(isHeldItemUpgrade(o) && held) && !keys.has(k)) {
        if (isHeldItemUpgrade(o)) held = true;
        keys.add(k);
        continue;
      }
      const item = takeWeighted(items.filter((e) => e.value.tag === '新道具' && freshEntry(e) && !keys.has(itemCardKey(e.value))));
      const e = item ?? takeWeighted(weaponNew.filter(freshEntry), true);
      const hand = hands[bi];
      if (!hand) continue;
      hand[ci] = { ...(e?.value ?? healOption()), slot: o.slot };
      if (e) seen.add(e.value.key);
      swapped.push(bi);
    }
    for (const [bi, ci] of pos) {
      const o = hands[bi]?.[ci];
      if (o) noteItem(o);
    }
    return swapped;
  };

  const take = <T,>(arr: T[]): T | null => (arr.length ? (arr.splice(Math.floor(Math.random() * arr.length), 1)[0] as T) : null);
  // 按 PoolEntry.weight 加权抽取并移除（v1.0.8，Codex 评审：原来武器桶用 take 均匀抽，buildPool 算的稀有度/章节/L5 权重根本没被消费）
  const takeWeighted = (arr: PoolEntry[], useBase = false): PoolEntry | null => {
    if (!arr.length) return null;
    const wOf = (e: PoolEntry) => Math.max(0, useBase ? (e.baseWeight ?? e.weight) : e.weight);
    let sum = 0;
    for (const e of arr) sum += wOf(e);
    if (sum <= 0) return take(arr);
    let r = Math.random() * sum;
    for (let i = 0; i < arr.length; i++) {
      const ei = arr[i];
      r -= ei ? wOf(ei) : 0;
      if (r <= 0) {
        const got = arr.splice(i, 1)[0] ?? null;
        if (got) noteItem(got.value);
        return got;
      }
    }
    const last = arr.pop() ?? null;
    if (last) noteItem(last.value);
    return last;
  };
  const push = (bucket: UpgradeOption[], o: UpgradeOption | null) => {
    if (!o || seen.has(o.key)) return false;
    seen.add(o.key);
    bucket.push(o);
    return true;
  };

  // ── A：稳定成长（75% 已持有武器升级，25% 新武器；进化按概率替换）──
  const wantNew = Math.random() < 0.25;
  // picks 与最终 result 一一对应（进化卡 / 奖励卡 / 恢复卡为 null），供稀有度注入点升格
  const picks: (PoolEntry | null)[] = [];
  const aPick0 = wantNew ? takeWeighted(weaponNew) ?? takeWeighted(weaponUps) : takeWeighted(weaponUps) ?? takeWeighted(weaponNew);
  let aPick = aPick0;
  // v1.0.9 流派保底（子涵：选了召唤流派 12 次升级一把召唤武器都没出）：选了流派且该流派武器不足 2 把时，
  // A 位若不是该流派新武器，就强制换成一张该流派新武器（仍按稀有度权重抽）。不占用进化位。
  const pref = buildPrefOf(world);
  if (aPick && pref !== 'free' && evolutions.length === 0) {
    const prefCount = world.weapons.filter((w) => w.id !== world.trialWeapon?.id && weaponPrefMul(w.id, pref) > 1).length;
    const isPref = (e: PoolEntry) => e.value.kind === 'weapon' && e.value.tag === '新武器' && weaponPrefMul(e.value.icon as WeaponId, pref) > 1;
    if (prefCount < 2 && !isPref(aPick)) {
      const cands = weaponNew.filter(isPref);
      if (cands.length) {
        weaponNew.push(aPick); // 原抽到的放回池，B/C 位还能用
        const forced = takeWeighted(cands);
        if (forced) {
          const idx = weaponNew.indexOf(forced);
          if (idx >= 0) weaponNew.splice(idx, 1);
          aPick = forced;
        }
      }
    }
  }
  let aEntry: PoolEntry | null = aPick;
  if (aPick) push(a, { ...aPick.value, slot: 'A' });
  // v1.8.0：被点名的进化直接占进化位，替换掉的武器仍可在书签位补回。
  if (pinned?.kind === 'evolve' || (evolutions.length > 0 && Math.random() < EVOLVE_CHANCE)) {
    const evo = pinned?.kind === 'evolve' ? pinned : evolveOption(evolutions[Math.floor(Math.random() * evolutions.length)]!);
    if (a[0]) seen.delete(a[0].key);
    a.length = 0;
    push(a, { ...evo, slot: 'A' });
    aEntry = null;
  }
  if (!a.length) {
    const p = takeWeighted(oldPassives) ?? takeWeighted(items);
    aEntry = p;
    if (p) push(a, { ...p.value, slot: 'A' });
  }
  if (!a.length) a.push({ ...healOption(), slot: 'A' });
  picks.push(aEntry);

  // ── B：规则变化（70% 被动 / 30% 补给）──
  const availRewards = rewards.filter(r => r.kind !== 'pact' && !inactive.has(`reward:${r.id}`));
  const newPassives = availRewards.filter((r) => r.kind === 'passive');
  const supplies = availRewards.filter((r) => r.kind === 'supply');
  // v1.2：奖励被动 / 道具 / 补给 ≈ 40 / 40 / 20（原来 70 / 0 / 30，道具完全进不来）
  const dirB = Math.random();
  const bEntry =
    dirB < B_PASSIVE_UNTIL
      ? Math.random() < B_BUILTIN_PASSIVE_SHARE
        ? take(oldPassives) ?? take(newPassives) ?? takeWeighted(items) ?? take(supplies)
        : take(newPassives) ?? takeWeighted(items) ?? take(supplies) ?? take(oldPassives)
    : dirB < B_ITEM_UNTIL ? takeWeighted(items) ?? take(newPassives) ?? take(supplies) ?? take(oldPassives)
    : take(supplies) ?? take(newPassives) ?? takeWeighted(items) ?? take(oldPassives);
  if (bEntry) push(b, 'value' in bEntry ? { ...bEntry.value, slot: 'B' } : rewardOption(bEntry, 'B'));
  if (!b.length) b.push({ ...healOption(), slot: 'B' });
  picks.push(bEntry && 'value' in bEntry ? bEntry : null);

  // ── C：惊喜位（35% 联动 / 25% 未见被动 / 20% 挑战 / 20% 高稀有补给）──
  const ownedIds = world.weapons.map((w) => w.id);
  const linked: SlotRule = o => linkHintFor(o.icon as WeaponId, ownedIds).length > 0;
  const dir = Math.random();
  let cPick: UpgradeOption | null = null;
  let cEntry: PoolEntry | null = null;
  if (dir < 0.35) {
    // 能拼出联动的武器：只从 A/B 没拿走的剩余武器里选（修 CC P1-1：原来从未扣减的 pool 重抽，key 冲突时整桶落空）
    const linkable = [...weaponUps, ...weaponNew].filter(e => linked(e.value));
    // v1.6：惊喜位的新武器一律不带流派加权（只按稀有度），每手因此固定留一个「跨系」入口
    const e = takeWeighted(linkable, true) ?? takeWeighted(weaponNew, true) ?? takeWeighted(weaponUps);
    if (e) {
      cPick = { ...e.value, slot: 'C' };
      cEntry = e;
    }
  } else if (dir < 0.6) {
    // v1.2：这个分支一半发「没见过的奖励被动」，一半发道具（按稀有度 / 流派加权）
    if (Math.random() < C_ITEM_SHARE) {
      const e = takeWeighted(items);
      if (e) cPick = { ...e.value, slot: 'C' };
      cEntry = e;
    }
    if (!cPick) {
      const r = take(newPassives) ?? take(supplies);
      if (r) cPick = rewardOption(r, 'C');
    }
  } else if (dir < 0.8) {
    // 挑战卡：同时间最多一个；Boss 相关只在 Boss 存活时
    if (pinned?.kind !== 'pact') {
      const pacts = rewards.filter(r => r.kind === 'pact');
      const r = take(pacts);
      if (r) cPick = rewardOption(r, 'C');
    }
  } else {
    const hi = supplies.filter((r) => r.rarity >= 3);
    const r = take(hi) ?? take(supplies) ?? take(newPassives);
    if (r) cPick = rewardOption(r, 'C');
  }
  // v1.8.0：契约等分支落空时先补齐惊喜位，再判断票根。书签覆盖的旧候选不再占键。
  if (!cPick) {
    const r = take(supplies) ?? take(newPassives) ?? takeWeighted(items) ?? take(oldPassives);
    cPick = r ? ('value' in r ? { ...r.value, slot: 'C' } : rewardOption(r, 'C')) : {...healOption(), slot:'C'};
  }
  if (pinned && !seen.has(pinned.key)) {
    if (b[0]) seen.delete(b[0].key);
    b.length = 0;
    push(b, { ...pinned, slot: 'B' });
    picks[1] = null;
  }
  // 金色票根：惊喜位保证史诗+（只在真正换到史诗卡时才消耗；修 CC P1-3）
  const ticket = turn.ticket;
  if (ticket && (cPick.rarity ?? 1) < 4) {
    const hi = [...supplies, ...newPassives].filter(r => r.rarity >= 4 && !seen.has(`reward:${r.id}`));
    const r = take(hi);
    // v1.2：奖励里没有史诗以上时，用史诗以上的道具卡兑现（否则票根白耗）
    const e = r ? null : takeWeighted(items.filter((x) => (x.value.rarity ?? 1) >= 4));
    if (r || e) {
      cPick = r ? rewardOption(r, 'C') : { ...(e as PoolEntry).value, slot: 'C' };
      cEntry = e;
    }
  }
  // L4 好预兆：每局第 3 次升级，惊喜位最低稀有（必须买了才生效；终审发现原来漏判 base('L4')）
  if (world.base('L4') > 0 && world.levelUpCount + 1 === 3 && cPick && (cPick.rarity ?? 1) < 3) {
    const r3 = take([...supplies, ...newPassives].filter((r) => r.rarity >= 3));
    const e3 = r3 ? null : takeWeighted(items.filter((x) => (x.value.rarity ?? 1) >= 3));
    if (r3 || e3) {
      cPick = r3 ? rewardOption(r3, 'C') : { ...(e3 as PoolEntry).value, slot: 'C' };
      cEntry = e3;
    }
  }
  // v1.8.0：幸运橱窗避开书签的效果族，兜底票根从完整合法奖励中取，不受其他槽抽取、覆盖影响。
  let luckyKey: string | undefined;
  if (world.levelUpCount + 1 === 8 && world.base('L8') > 0) {
    const pinnedFamily = pinned && effectFamily(pinned);
    const leg = takeWeighted(pool.filter(({value: o}) => isFreshWeapon(o) && weaponRarity(o.icon) === 'legendary'
      && effectFamily(o) !== pinnedFamily));
    const u15 = leg ? null : rewards.find(r => r.id === 'U15');
    if (leg) {
      // v1.8.0：幸运橱窗的传说武器也能兑现本次票根。
      cPick = { ...leg.value, rarity: 5, slot: 'C' };
      cEntry = leg;
    } else if (u15) {
      cPick = rewardOption(u15, 'C');
      cEntry = null;
    }
    if (leg || u15) {
      luckyKey = cPick.key;
      // 同一张传说武器或票根可能已在前两位（包括钉住的票根），移到惊喜位，空位统一补抽。
      for (const [i, bucket] of [a, b].entries()) {
        if (bucket[0]?.key !== luckyKey) continue;
        seen.delete(luckyKey);
        bucket[0] = {...healOption(), slot: bucket[0].slot};
        picks[i] = null;
      }
    }
  }
  if (!push(c, cPick)) {
    cEntry = null;
    c.push({ ...healOption(), slot: 'C' });
  }
  picks.push(c.length ? cEntry : null);
  // v1.3 评审：保底之前先整理一次 a / b / c。书签钉住的旧道具卡、保底替换等直接赋值的路径可能带进
  // 第 2 张已持有道具的升级卡或同主效果键的道具卡；在这里换成合法的新卡，后面的保底看到的就是整理后的手牌。
  {
    const hands: UpgradeOption[][] = [a, b, c];
    for (const bi of tidyHand(hands, pinnedKey)) {
      const pi = hands.slice(0, bi).filter((bk) => bk.length).length;
      if (picks[pi] !== undefined) picks[pi] = null;
    }
  }
  // A7 旧梦匣：每局一次，多一张候选（四选一）
  const extra: UpgradeOption[] = [];
  if (turn.extra) {
    const e = take(weaponUps) ?? take(weaponNew) ?? take(supplies) ?? take(newPassives) ?? takeWeighted(items) ?? take(oldPassives);
    const x = e ? ('value' in e ? { ...e.value, slot: 'C' as const } : rewardOption(e, 'C')) : {...healOption(), slot:'C' as const};
    if (!push(extra, x)) extra.push({ ...healOption(), slot: 'C' });
    picks.push(null);
  }

  // ── v1.2 保底（子涵：「来来回回就那么几个」的根因：道具进不了池、新卡出现率太低）──
  // ① 每次升级三张里至少 1 张是「新武器或道具」；
  // ② 本局前 OFFER_GUARANTEE_UNTIL 次升级里保证出过 1 次新武器和 1 次道具：到第 4 次（最后机会）还缺哪种就强制补哪种。
  // 只顶替 B / C（B 被书签钉住时只动 C），进化卡所在的 A 位不动；武器格已满时「新武器」由道具顶上。
  // ③ 道具断档保护：出过道具后，连续 ITEM_DROUGHT 次升级都没再出道具卡时，这次 B/C 补一张道具。
  const buckets: UpgradeOption[][] = [a, b, c];
  const freshWeapon = (o: UpgradeOption | undefined): boolean => !!o && isFreshWeapon(o);
  const hasWeapon = (): boolean => buckets.some((bk) => bk.some(freshWeapon));
  const hasItem = (): boolean => buckets.some((bk) => bk.some(isItemCard));
  const hasNewItem = (): boolean => buckets.some((bk) => bk.some(isFreshCard));
  const lastChance = world.levelUpCount + 1 === OFFER_GUARANTEE_UNTIL;
  // 补的卡只取「新武器 / 新道具」；新道具都发完了（道具断档保护）才退到任意一张合法的道具卡
  const takeFresh = (asWeapon: boolean): UpgradeOption | null => {
    const e =
      // v1.6：保底补的新武器不带流派加权（每手留一个跨系入口）
      takeWeighted((asWeapon ? weaponNew : items).filter(freshEntry), asWeapon) ??
      takeWeighted((asWeapon ? items : weaponNew).filter(freshEntry), !asWeapon) ??
      takeWeighted(items.filter((x) => !seen.has(x.value.key) && itemAllowed(x.value)));
    if (e) seen.add(e.value.key);
    return e ? { ...e.value } : null;
  };
  const want: boolean[] = [];
  if (lastChance && world.newWeaponOffers === 0 && !hasWeapon()) want.push(true);
  if (lastChance && world.itemOffers === 0 && !hasItem()) want.push(false);
  if (want.length === 0 && world.itemOffers > 0 && !hasItem() && world.levelUpCount - world.lastItemOfferAt >= ITEM_DROUGHT) want.push(false);
  // 池里还有新武器 / 新道具时，这一手至少留 1 张新卡（已持有道具的升级卡不算新卡）
  if (want.length === 0 && !hasWeapon() && !hasNewItem()) want.push(Math.random() < 0.5);
  // 被钉的卡这一手自己抽到了（key 已在 seen 里，上面没走「占 B 位」那支）：保底同样不顶掉它，去换别的位
  const highSlot = ticket ? 4 : world.base('L4') && world.levelUpCount === 2 ? 3 : 0;
  // v1.8.0：无传说且票根已放逐时，普通补位仍要接受本次史诗保底检查。
  if (luckyKey && c[0]?.key === luckyKey) locked.add(luckyKey);
  // v1.8.0：先为票根留出惊喜位，避免道具升阶补位后把它锁死。
  const holdsPinned = (bk: UpgradeOption[]): boolean => !!bk[0] && (locked.has(bk[0].key) || (bk === c && (ticket || (highSlot > 0 && (bk[0].rarity ?? 1) >= highSlot))));
  const replaceable = [b, c].filter(bk => bk[0]?.key !== pinnedKey && !(ticket && bk === c));
  want.forEach((asWeapon, i) => {
    const slot = replaceable.filter((bk) => bk.length && !holdsPinned(bk))[i];
    if (!slot || !slot.length) return;
    const forced = takeFresh(asWeapon);
    if (!forced) return;
    slot[0] = { ...forced, slot: slot === b ? 'B' : 'C' };
    const pi = (a.length ? 1 : 0) + (slot === c && b.length ? 1 : 0);
    if (picks[pi] !== undefined) picks[pi] = null;
  });
  // ④ 初始武器升阶保底（Codex 评审：38.6% 的手牌没有任何已持有武器升阶，玩家前 4 手常常升不了开局武器）：
  //    开局武器未到 START_UP_LEVEL 时，第 1~2 手、第 3~4 手各保证发出 1 次它的升阶卡；只顶替非新卡的 B/C 位。
  {
    const startId = world.character.startWeapon;
    const sw = world.getWeapon(startId);
    const hand = world.levelUpCount;
    const winStart = hand < 2 ? 0 : 2;
    const isStartUp = (o: UpgradeOption | undefined): boolean => !!o && o.kind === 'weapon' && o.icon === startId && o.tag !== '新武器';
    if (hand < 4 && sw && sw.level < START_UP_LEVEL && hand === winStart + 1 && world.startUpOfferHand < winStart && !buckets.some((bk) => bk.some(isStartUp))) {
      const e = weaponUps.find((x) => x.value.icon === startId && !seen.has(x.value.key));
      if (e) {
        const freshLeft = buckets.reduce((n, bk) => n + bk.filter(isFreshCard).length, 0);
        // 兜底也不顶掉手里唯一的新卡（评审：升阶保底换掉唯一新卡后，这一手就没有新卡了）；被钉的卡同样不动
        const slot =
          replaceable.find((bk) => bk.length && !holdsPinned(bk) && !freshWeapon(bk[0]) && !isItemCard(bk[0])) ??
          (c.length && !holdsPinned(c) && !(isFreshCard(c[0]) && freshLeft === 1) ? c : null);
        if (slot) {
          slot[0] = { ...e.value, slot: slot === b ? 'B' : 'C' };
          const pi = (a.length ? 1 : 0) + (slot === c && b.length ? 1 : 0);
          if (picks[pi] !== undefined) picks[pi] = null;
        }
      }
    }
  }
  // ⑤ 道具升阶保底（优先于信物保底，不挤占道具升级与开局初武槽位；按上次保底间隔节流，防开局赠礼无限霸占 B 位）
  {
    const held = all.filter((e) => isItemCard(e.value) && isHeldItemUpgrade(e.value) && !inactive.has(e.value.key) && !seen.has(e.value.key));
    const lastHeld = Math.max(world.heldItemOfferHand, heldOfferedAt.get(world) ?? 0);
    if (held.length && world.levelUpCount > 0 && world.levelUpCount - lastHeld >= HELD_ITEM_GAP && !buckets.some((bk) => bk.some(isHeldItemUpgrade))) {
      const e = takeWeighted(held);
      if (e) heldOfferedAt.set(world, world.levelUpCount);
      // 优先顶替「既不是新卡也不是道具」的卡；没有时才顶替一张道具卡，前提是手里还留着别的新卡
      const plain = (o: UpgradeOption | undefined): boolean => !!o && !isFreshCard(o) && !isItemCard(o) && !locked.has(o.key) && o.kind !== 'evolve';
      const itemSpare = (o: UpgradeOption | undefined): boolean => !!o && isItemCard(o) && !isHeldItemUpgrade(o) && !locked.has(o.key)
        && buckets.reduce((n, bk) => n + bk.filter(isFreshCard).length, 0) >= 2;
      const slot = replaceable.find((bk) => bk.length && plain(bk[0])) ?? replaceable.find((bk) => bk.length && itemSpare(bk[0])) ?? null;
      if (e && slot) {
        const from = slot[0]!;
        slot[0] = { ...e.value, slot: from.slot };
        seen.add(e.value.key);
        noteItem(e.value);
        locked.add(e.value.key);
        const pi = (a.length ? 1 : 0) + (slot === c && b.length ? 1 : 0);
        if (picks[pi] !== undefined) picks[pi] = null;
      }
    }
  }
  // ⑥ v1.9 角色专属信物保底：前 3 次升级里若尚未刷出本人随身信物且尚未持有，在第 3 手保底现身（不顶替第 1/2 手的武器与奖励）
  if (world.levelUpCount > 0 && world.levelUpCount < 3 && !keepsakeOffered.has(world)) {
    const heroItem = pool.find((e) => {
      if (!isItemCard(e.value)) return false;
      const d = ITEM_BY_ID.get(e.value.key.slice(ITEM_KEY_PREFIX.length));
      return d?.characterId === world.character.id && wPlayerLv(world, d.id) === 0;
    });
    if (heroItem) {
      keepsakeOffered.add(world);
      const slot = replaceable.find((bk) => bk.length && !holdsPinned(bk) && bk[0]?.kind !== 'weapon' && bk[0]?.kind !== 'evolve' && !locked.has(bk[0]!.key));
      if (slot) {
        slot[0] = { ...heroItem.value, slot: slot === b ? 'B' : 'C' };
        seen.add(heroItem.value.key);
        const pi = (a.length ? 1 : 0) + (slot === c && b.length ? 1 : 0);
        if (picks[pi] !== undefined) picks[pi] = null;
      }
    }
  }
  const start = buckets.flat().find(o => o.icon === world.character.startWeapon && o.tag !== '新武器');
  if (start && world.levelUpCount < 4) locked.add(start.key);
  // 首选保住已抽到的新卡与保底类别，若与点名卡同族则在该类别另挑。
  const result = [...a, ...b, ...c, ...extra];
  const rules = new Map<number, SlotRule>();
  const protect = (o: UpgradeOption | undefined, rule: SlotRule) => {
    if (!o) return;
    const i = result.indexOf(o);
    const prior = rules.get(i);
    rules.set(i, prior ? x => prior(x) && rule(x) : rule);
  };
  const requireSlot = (rule: SlotRule) => {
    const matches = (o: UpgradeOption, i: number) => rule(o) && (rules.get(i)?.(o) ?? true);
    const existing = result.find((o,i) => matches(o,i) && (locked.has(o.key) || rules.has(i))) ?? result.find(matches);
    const free = (o: UpgradeOption, i: number) => !locked.has(o.key) && !rules.has(i) && i !== high?.index && o.kind !== 'evolve';
    protect(existing ?? result.find((o,i) => o.slot !== 'A' && free(o,i)) ?? result.find(free), rule);
  };
  const highIndex = highSlot && c[0] ? result.indexOf(c[0]) : -1;
  const high = highIndex >= 0 ? {index: highIndex, rule: (o: UpgradeOption) => (o.rarity ?? 1) >= highSlot} : undefined;
  if (lastChance && world.newWeaponOffers === 0) requireSlot(isFreshWeapon);
  if ((lastChance && world.itemOffers === 0) || (world.itemOffers > 0 && world.levelUpCount - world.lastItemOfferAt >= ITEM_DROUGHT)) {
    const target = result.find(isItemCard);
    requireSlot(target && target.tag !== '新道具' ? isItemCard : o => isItemCard(o) && o.tag === '新道具');
  }
  if (result.some(isFreshCard) || (!rules.size && pool.some(e => isFreshCard(e.value)))) requireSlot(isFreshCard);
  if (turn.boost) {
    const reserved = new Set<string>();
    if (pinnedKey) reserved.add(pinnedKey);
    if (high || luckyKey) reserved.add(c[0]!.key);
    const boostLocks = new Set([...reserved, ...locked, ...Array.from(rules.keys(), i => result[i]!.key)]);
    injectRarityBoost(result, picks, pool, boostLocks, reserved);
  }
  const rest = [...all, ...rewards.map(r => ({ value: rewardOption(r, 'B'), weight: 1 }))];
  const settled = settleHand(result, rest, inactive, locked, count + extra.length, rules, high, linked);
  // v1.8.0：补位池不含单独抽取的进化。禁疗且只剩甘露时，优先给仍合法的进化。
  if (world.player.healBlocked && settled.length === 1 && settled[0]!.kind === 'heal') {
    const evo = evolutions.length ? evolutions[Math.floor(Math.random() * evolutions.length)] : undefined;
    settled[0] = evo ? { ...evolveOption(evo), slot: 'A' } : healOption(true);
  }
  return deal(turn, settled, count);
}

/**
 * 奖励卡的物件图 key（v1.2.0，原来 51 张奖励卡都是同一个方框线稿）：
 * - 消耗品 → public/items/consumable-1..8.webp、挑战卡 → challenge-1..8.webp，按 id 哈希选；名字与某张图明显对应的走 REWARD_ART_OVERRIDE；
 * - 30 个被动道具 → 复用道具类别图（ITEM_CATEGORY 那一套），按 op 指定。
 */
const REWARD_ART_OVERRIDE: Readonly<Record<string, string>> = {
  U01: 'consumable-2', // 重签券：票券
  U03: 'consumable-1', // 停摆砂：沙漏
  U05: 'consumable-4', // 磁潮罐：罐子
  U06: 'consumable-3', // 烫瓷药贴：药铁盒
  U07: 'consumable-8', // 替换轴承：轴承牌
  U08: 'consumable-7', // 黑玻雨伞：伞
  U09: 'consumable-5', // 行军糖：糖块
  U11: 'consumable-6', // 回声火柴：火柴盒
};

const REWARD_PASSIVE_ART: Readonly<Partial<Record<RewardDef['op'], string>>> = {
  refundCooldownOnReturn: 'cooldown', zoneEchoAfterWalk: 'zone', bossFirstHitCap: 'armor', soloWeaponReplay: 'damage',
  leaveChillTrail: 'chill', pickupStreakBonus: 'pickup', shieldBreakStun: 'knock', zoneGrantsShield: 'zone',
  magnetEveryFifth: 'pickup', chargeKeepOnInterrupt: 'cooldown', firstStatusDouble: 'burn', storeConsumable: 'pickup',
  eliteHotCoin: 'credit', beamGrace: 'burn', reversePhase: 'speed', steadyTightenSpread: 'proj', backwardRangeUp: 'proj',
  armorShatter: 'thorns', blockAfterCalm: 'armor', expiredMineToXp: 'xp', skillSummonAttack: 'summonAtk',
  healOverflowToShield: 'heal', skipWeaponReroll: 'cooldown', pinnedCard: 'xp', skillEcho: 'cooldown',
  novaSingleRefund: 'damage', staticApron: 'burn', lowHpOrbitTighten: 'melee', surviveLethal: 'hp', primeEcho: 'damage',
};

/** v1.6.6：51 张奖励卡每张一张专属图 public/items/reward-<id>.webp；不在表里的新卡走下面的旧规则 */
const REWARD_ART_IDS: ReadonlySet<string> = new Set([
  ...ALL_REWARDS.map((r) => r.id),
]);

export function rewardArtOf(r: RewardDef): string {
  if (REWARD_ART_IDS.has(r.id)) return `reward-${r.id}`;
  if (r.kind === 'pact') return `challenge-${1 + (itemHash(r.id) % 8)}`;
  if (r.kind === 'supply') return REWARD_ART_OVERRIDE[r.id] ?? `consumable-${1 + (itemHash(r.id) % 8)}`;
  return REWARD_PASSIVE_ART[r.op] ?? 'damage';
}

/** 奖励 → 升级卡 */
export function rewardOption(r: RewardDef, slot: 'A' | 'B' | 'C'): UpgradeOption {
  const kind: UpgradeKind = r.kind === 'passive' ? 'passive' : r.kind === 'supply' ? 'supply' : 'pact';
  return {
    key: `reward:${r.id}`,
    kind,
    title: r.name,
    tag: r.kind === 'pact' ? '挑战 · 有代价' : RARITY_NAME[r.rarity],
    // v1.8.0：直接读奖励表的短句或完整说明，不再按编号改写。
    description: r.cardCopy ?? r.copy,
    color: RARITY_COLOR[r.rarity],
    icon: 'supply',
    art: rewardArtOf(r),
    rarity: r.rarity,
    slot,
    apply: (w) => applyReward(r, w),
  };
}
