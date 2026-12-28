import { resultExit } from '../game/StateMachine';
import { clamp, easeOutCubic, formatTime } from '../game/math';
import { ACHIEVEMENT_BY_ID } from '../systems/Achievements';
import { BACKUP_ERRORS, BACKUP_FOUND, confirmBackupFound, downloadSave, retrySave, sameRecord, type DownloadReceipt, type RunSubmitResult } from '../game/save';
import { PALETTE, rgba, TOKENS } from '../render/color';
import { drawHeroSprite, HERO_PORTRAIT_FRAME, heroSpriteReady } from '../render/heroSprites';
import { touchDirections, type Input } from '../systems/Input';
import { CONTRACT_DEFS, type ContractId } from '../systems/Contracts';
import { WISP_SPLIT_TIP } from '../systems/Levels';
import { WISP_MINI } from '../entities/Enemy';
import { type MutationId, mutationDefOf } from '../systems/Mutations';
import { CHARACTER_BY_ID, type SkillKind } from '../systems/Characters';
import { baseGoalStatus, baseNodePrice, type BaseNodeId } from '../systems/BaseTree';
import { baseWeaponOf, CATALOG_MAP, EVOLUTIONS, catalogEvolutionFor, weaponDefOf } from '../weapons/registry';
import { MAX_WEAPON_LEVEL, type WeaponId } from '../weapons/Weapon';
import { PASSIVE_DEFS } from '../systems/Passives';
import { SYNERGIES } from '../systems/Synergies';
import { availableEvolutions } from '../systems/Upgrades';
import type { World } from '../game/World';
import { broodBurstAdvice, canTeachBroodBurst, SKILL_ACTION } from './battleSignals';
import { drawCreditIcon } from './icons';
import { loadImage } from '../render/assets';
import {
  contains, dimScreen, drawActionButton, drawPanel, drawRule, drawText,
  ellipsize, fitTextStyle, isPressed, measureText, MIN_TOUCH, roundPath, type MenuItem, type Rect, type TextStyle,
} from './widgets';

type RecoveryAction = 'save' | 'export' | 'leave';
export type GameOverAction = 'retry' | 'menu' | 'base' | 'save' | 'next' | 'workshop';

/** 一局的结算数据 */
export interface RunSummary {
  time: number;
  kills: number;
  level: number;
  submit: RunSubmitResult;
  // v1.8.0：仅当结算后实际存档发生变化时置真。
  unconfirmed?: boolean;
  /** 本局启用的异变 */
  mutations: readonly MutationId[];
  // v1.8.0：阵亡、撤离和清关是三条独立记录，武器只带走结算时的名字索引和等级。
  dead?: boolean;
  weapons?: readonly { id: WeaponId; level: number; trial: boolean }[];
  evacuated?: boolean;
  /** 打掉本关全部关主即解锁 */
  levelCleared?: boolean;
  // v1.8.0：只在确知是首关时回放焰蛹教学。
  levelId?: string;
  levelName?: string;
  /** v1.3：这一关「通了什么」（story.clearLine），通关时写在简报里 */
  clearLine?: string;
  /** 本局合约与达成状态（bonus 为已计入信用点的奖励） */
  contract?: { id: ContractId; done: boolean; bonus: number; report?: string };
  /** 本局主角 */
  characterId?: string;
  /** 本局难度档（0 普通 / 1 困难 / 2 噩梦） */
  difficultyTier?: number;
  /** 本局累计受到的伤害（无伤判定用） */
  damageTaken?: number;
  /** 本关关主总数（结算页写「关主 1/3」） */
  bossesTotal?: number;
  /** 本关是否是最后一关（通关时不写「下一关已解锁」） */
  lastLevel?: boolean;
  /** 最后一次有效受伤的来源（死亡时写死因） */
  lastHurt?: { kind: string; by: string } | null;
  // v1.8.0：死亡瞬间的状态与本局配方都只供简报使用，不进入存档。
  readonly fatalContext?: World['fatalContext'];
  readonly recipe?: string;
}

// v1.8.0：按还缺的等级数排序，协同缺一件算一步。同差距优先进化，再按目录顺序。
// 试用不算持有，已进化的武器只按基础线参与协同。条件齐了还要拿进化卡。
export function closestRecipe(world: World): string | undefined {
  const owned = world.weapons.filter(w => w.id !== world.trialWeapon?.id);
  const ready = availableEvolutions(world);
  let best: string | undefined;
  let gap = Infinity;
  const evoCandidates: typeof EVOLUTIONS = [
    ...EVOLUTIONS,
    ...owned.flatMap((w) => {
      const evo = catalogEvolutionFor(w.id);
      return evo ? [evo] : [];
    }),
  ];
  for (const evo of evoCandidates) {
    if (owned.some(w => w.id === evo.to) || world.banished.has('evolve:' + evo.to)) continue;
    const w = owned.find(w => w.id === evo.from);
    const lv = world.player.passiveLevels[evo.passive];
    if (!w && !lv) continue;
    const weapon = weaponDefOf(evo.from).name, passive = PASSIVE_DEFS[evo.passive].name;
    const dw = Math.max(0, MAX_WEAPON_LEVEL - (w?.level ?? 0));
    const dp = Math.max(0, evo.passiveLevel - lv);
    if (dw + dp >= gap) continue;
    if (ready.includes(evo)) return `${weapon} + ${passive} · 还差进化卡`;
    gap = dw + dp;
    if (!dw) best = `${weapon} ${w!.level} 级 · ${passive}还差 ${dp} 级`;
    else if (!dp) best = `${passive} ${lv} 级 · ${weapon}还差 ${dw} 级`;
    else best = `${weapon} ${w?.level ?? 0}/${MAX_WEAPON_LEVEL} 级 · ${passive} ${lv}/${evo.passiveLevel} 级`;
  }
  if (gap > 1) {
    const act = world.level?.act ?? 0;
    for (const { weapons: [a, b] } of SYNERGIES) {
      const first = owned.find(w => baseWeaponOf(w.id) === a || CATALOG_MAP.get(baseWeaponOf(w.id))?.archetype === a);
      const second = owned.find(w => baseWeaponOf(w.id) === b || CATALOG_MAP.get(baseWeaponOf(w.id))?.archetype === b);
      if (!!first !== !!second) {
        const held = (first ?? second)!;
        const missingId = first ? b : a;
        const partnerId = CATALOG_MAP.has(held.id)
          ? ([...CATALOG_MAP.values()].find(c => c.archetype === missingId && c.origin?.act === act)?.id ?? missingId)
          : missingId;
        return `${weaponDefOf(held.id).name} · 还差${weaponDefOf(partnerId).name}`;
      }
    }
  }
  return best;
}

// v1.8.0：只有能立即脱身、控场、护身、回血或加速的技能才给保命提示。动作沿用战斗教学。
const RESCUE = new Set<SkillKind>(['nova','blink','fortify','freeze','heal','slowTime','vanish','dash','frenzy','shield','reflect']);
function skillHint(s: RunSummary, touch: boolean): string {
  const kind = CHARACTER_BY_ID.get(s.characterId ?? '')?.skill.kind;
  if (!s.dead || s.evacuated || !s.fatalContext?.skillReady || !kind || !RESCUE.has(kind)) return '';
  if (kind === 'heal' && s.fatalContext.healBlocked) return '';
  const action = kind === 'shield' && s.fatalContext.healBlocked ? SKILL_ACTION[kind].split('并')[0] : SKILL_ACTION[kind];
  // v1.8.0：通用和反弹技能都指向换手后的圆钮。
  return `${kind === 'reflect' ? '飞弹迎面时' : '被围时'}按${touch ? touchDirections().skill + '圆钮' : ' Q 或空格'}，${action}`;
}

// v1.8.0：类别和完整招式必须同时匹配。距离只用该机关命中时的记录。
function moveAdvice(kind: string, by: string, s: RunSummary): string | undefined {
  if (kind === 'contact') {
    // v1.8.0：致死时能放爆发才建议贴身，不能用演出结束时的冷却倒推。
    if (by === '焰蛹') return canTeachBroodBurst(s.levelId, s.characterId, s.fatalContext?.skillReady)
      ? broodBurstAdvice() + '，放完拉开' : '别贴着焰蛹，离开虫卵，给自己留条退路';
    if (by === '裂角兽 · 冲锋') return '看到裂角兽蓄力，往两侧躲开冲锋';
    // v1.8.0：只有焰屑接触致死才复用分裂教学。
    if (by === WISP_MINI.name) return WISP_SPLIT_TIP;
  }
  if (kind !== 'zone') return;
  const farFrom = s.fatalContext?.farFrom;
  switch (by) {
    case '经纬寡妇 · 线扣': return '被挂住就快去碰白线头';
    case '秤腹仲裁者 · 步税': return '少走几步，有印就踩「免」字消掉步数';
    case '铰冠帝蠊 · 剪颚': return '守住轴心或跑出颚尖';
    case '百叶圣甲 · 曝光': return farFrom === '百叶圣甲' ? '靠近圣甲，灯亮时站到板影里' : '灯亮时站到板影里';
    case '环钥女爵 · 环门错侧': return farFrom === '环钥女爵' ? '靠近女爵，站到金圈亮处' : '看女爵身边的金圈，站到亮处';
    case '封瓷祭主 · 解印超时':
    case '封瓷祭主 · 踩错印': return farFrom === '封瓷祭主' ? '靠近祭主，按顺序踩印' : '按顺序踩印，踩对了就能解开';
  }
  return;
}

/** 结算评级（适配 3 分钟关卡：结合通关 / 难度 / 无伤 / 存活时长） */
function ratingOf(s: RunSummary): { name: string; sub: string } {
  // v1.8.0：只有撤离才交班，守圈时倒下也保留清关功劳。
  if (s.levelCleared && !s.evacuated) return { name: '坚守者', sub: '路给下一班打通了' };
  const tier = s.difficultyTier ?? 0;
  const noHit = s.damageTaken !== undefined && s.damageTaken === 0;
  if (s.evacuated && !s.dead) {
    if (tier >= 2 || noHit) return { name: '守夜班', sub: noHit ? '没挨一下就交了班' : '灯芯烧满才交班' };
    if (tier === 1) return { name: '老兵', sub: '虫群记住了你' };
    return { name: '坚守者', sub: '信号接通了' };
  }
  if (s.time >= 150) return { name: '坚守者', sub: '差一点就换班' };
  if (s.time >= 90) return { name: '初燃', sub: '火种未灭' };
  return { name: '余烬', sub: '下一班再回来' };
}

// v1.8.0：提交失败和回读不符都要提示，解锁文案、去向和首通入口一同收起。
function saveWarning(s: RunSummary): string {
  if (!s.submit.saved) {
    // v1.8.0：备档仍能玩，但在仓库选择以前不能保存本局。
    return s.submit.status === 'choice' ? '本局未保存，请到「仓库 → 存档」选进度'
      : s.submit.status === 'uncertain' ? '保存未确认，建议先导出本局'
      : s.submit.status === 'future' ? '存档版本较新，本局未保存，请更新游戏'
      : s.submit.status === 'regressed' ? '存档与开局时不一致，本局结果已保留' : '本局未保存，结果暂时留在本页';
  }
  return s.unconfirmed ? '存档未确认，勿清除数据' : '';
}

// v1.8.0：解锁看清关，撤离加成看撤离。上次受伤可能已经过去很久，只有未撤离且阵亡才是死因。
function outcome(s: RunSummary) {
  const dead = s.dead ?? !s.evacuated;
  const title = !s.levelCleared ? '关主未清' : saveWarning(s) ? '关主已清'
    : s.lastLevel ? '关主已清 · 已是最后一关' : '关主已清 · 下一关已解锁';
  const subtitle = s.evacuated ? '撤离成功' : !dead ? '未撤离 · 未获撤离加成'
    : s.levelCleared ? '撤离途中倒下 · 未获撤离加成' : '中途倒下 · 未能撤离';
  const fatal = dead && !s.evacuated ? s.lastHurt : null;
  const by = fatal?.by.trim();
  let cause = '', advice = '';
  if (fatal) {
    switch (fatal.kind) {
      case 'storm': cause = by || '烬环外灼烧'; advice = '看到警报就往安全区里走'; break;
      case 'zone': cause = by || '地面灼伤'; advice = '离开伤你的地面，绕到空地上再打'; break;
      case 'blast': cause = by || '爆炸波及'; advice = '看到地上的红圈，先走出去'; break;
      case 'bullet': cause = by || '被虫群的弹丸击中'; advice = '迎面有弹丸，往两边躲'; break;
      // v1.8.0：招式也可能走接触入口，不能给所有招式都加上「咬伤」。
      case 'contact': cause = by === '余烬虫' ? '余烬虫贴身咬伤' : by || '近身受伤'; advice = '拖着走，别让虫贴上来'; break;
      default: cause = by || '受伤倒下';
    }
    if (by) advice = moveAdvice(fatal.kind, by, s) ?? advice;
  }
  return { title, subtitle, cause, advice, accent: s.levelCleared ? TOKENS.signal : TOKENS.alarm,
    status: s.evacuated ? PALETTE.xp : dead ? TOKENS.alarm : TOKENS.boneDim };
}

function creditSources(sub: RunSubmitResult): string[] {
  const parts: string[] = [];
  const add = (name: string, amount: number): void => {
    if (amount > 0) parts.push(`${name} ${amount.toLocaleString('en-US')}`);
  };
  add('对局', sub.credits);
  add('关主奖励', sub.bossBonus);
  add('每日', sub.daily);
  add('保底', sub.guarantee);
  add('成就', sub.achievementCredits);
  return parts.length ? parts : ['本局无入账'];
}

// v1.8.0：每列按实际可用宽度排字，长账目分行，不做整卡缩放。
function line(ctx: CanvasRenderingContext2D, r: Rect, y: number, text: string, size: number,
  color: string, alpha: number, weight = 600, align: CanvasTextAlign = 'left'): void {
  const style: TextStyle = fitTextStyle(ctx, text, r.w, { size, weight, color, align, alpha }, 11);
  const x = align === 'right' ? r.x + r.w : align === 'center' ? r.x + r.w / 2 : r.x;
  drawText(ctx, ellipsize(ctx, text, r.w, style), x, r.y + y, style);
}

export class GameOverScreen {
  // v1.8.0：保存失败时底栏切换为恢复菜单，与正常出口共用触区布局和键盘焦点。
  private recovery: MenuItem<RecoveryAction>[] = [];
  get records(): RunSubmitResult['records'] | undefined { return this.summary?.submit.records; }

  // v1.8.0：下载、留存提示和回执共用同一个任务，完成前不接受重试或离开。
  private busy: Promise<void> | null = null;
  // v1.8.0：本局文件可能是唯一能带走的进度，下载说明保留到返回战报或选择下一步。
  private receipt: DownloadReceipt | null = null;
  private downloadId = 0;
  private notice = '';
  private discardUntil = 0;
  private summary: RunSummary | null = null;
  private time = 0;
  private selected = 0;
  private showHints = false;
  private showBackupNote = false;
  private openFailed = false;
  private keepCardHeight = false;
  private sources: string[] = [];
  private creditProgress = { full: '', parts: [] as string[] };
  private accountLines?: { width: number; sources: string[]; progress: string[] };
  // v1.8.0：以本页显示的节点为准，不能在松手时跳到另一页刚改的目标。
  private goal?: BaseNodeId;
  get targetNode(): BaseNodeId | undefined { return this.goal; }
  private offerBase = false;
  private touch = false;
  private mutationLine = '';
  private badges: RunSubmitResult['newAchievements'] = [];
  private badgeNames = '';
  private weapons: string[] = [];

  open(summary: RunSummary): void {
    this.summary = summary;
    this.time = 0;
    this.mutationLine = '异变 · ' + (summary.mutations.map(id => mutationDefOf(id).name).join(' · ') || '无');
    this.weapons = (summary.weapons ?? []).map(w =>
      `${weaponDefOf(w.id).name} ${w.level} 级${w.trial ? ' 试用' : ''}`);
    this.refreshResult(summary.submit);
  }

  // v1.8.0：重试会重新结算，账目、首通、成就和恢复动作都按最新回执重建。
  private refreshResult(sub: RunSubmitResult): void {
    this.selected = this.discardUntil = 0;
    this.receipt = null;
    this.downloadId++;
    this.notice = '';
    if (this.summary) this.summary.unconfirmed = false;
    this.recovery = [];
    if (!sub.saved) {
      const items = this.recovery;
      if (sub.status !== 'uncertain') items.push({ label: '重试保存', action: 'save', variant: 'primary' });
      if (sub.status !== 'unreadable') items.push({ label: '导出本局', action: 'export', variant: items.length ? 'secondary' : 'primary' });
      items.push({ label: '放弃保存并返回标题', action: 'leave', variant: 'danger' });
    }
    this.sources = sub.status === 'unreadable' ? [] : creditSources(sub);
    this.goal = undefined;
    this.offerBase = false;
    this.creditProgress = this.creditProgressLine(sub);
    this.accountLines = undefined;
    this.badges = sub.newAchievements.slice(0, 3);
    this.badgeNames = this.badges.map(id => ACHIEVEMENT_BY_ID.get(id)?.name ?? id).join(' · ');
    this.showBackupNote = false;
    this.openFailed = false;
    this.keepCardHeight = false;
    // v1.8.0：仓库导出的是已保存的数据。提交失败时不引导玩家去备份旧进度。
    if (sub.saved && sub.firstClear && this.summary?.levelCleared) {
      try {
        this.showBackupNote = localStorage.getItem(BACKUP_FOUND) !== '1';
      } catch {
        this.showBackupNote = true;
      }
    }
  }

  // v1.8.0：读回不符就收起入口，初始化失败则保留原触区供重试。两条路径都不重新提交。
  saveChanged(): void {
    this.receipt = null;
    this.downloadId++;
    if (this.summary) this.summary.unconfirmed = true;
    // 跨页变化可能发生在按下与松手之间，不能把重开按钮移到原备份入口下面。
    if (this.showBackupNote) this.keepCardHeight = true;
    this.showBackupNote = false;
    if (!this.recovery.length && this.selected >= 2) this.selected = -1;
  }

  warehouseFailed(): void {
    this.openFailed = true;
  }

  // v1.8.0：余额只在两笔之间断行，改装目标按名字与状态断行，绝不省略数字或目标名。
  private creditProgressLine(sub: RunSubmitResult) {
    const pair = (first: string, second: string, join = ' ') => ({ full: first + join + second, parts: [first, second] });
    const rec = sub.records;
    if (sub.status === 'unreadable') return pair('本局统计已保留，', '请重试保存', '');
    if (!sub.saved) return pair('本局备份余额', rec.credits.toLocaleString('en-US'));
    const g = baseGoalStatus(rec);
    if (g) {
      const price = baseNodePrice(g.id, rec.base[g.id] ?? 0);
      if (price !== null) {
        const diff = price - rec.credits;
        if (diff > 0) return pair(`距离 ${g.name}`, `还差 ${diff.toLocaleString('en-US')}`);
        // v1.8.0：钱够时可查看节点，前置不满足仍由基地拦下购买。
        this.goal = g.id;
        return g.ready ? pair('信用点已够', `回基地升级 ${g.name}`, '，') : pair(g.name, '还需先满足前置');
      }
    }
    this.offerBase = !!this.summary?.dead && !this.summary.evacuated && !this.summary.levelCleared && rec.credits > 0;
    return pair(`入场 ${sub.balanceBefore.toLocaleString('en-US')}`, `可用 ${rec.credits.toLocaleString('en-US')}`, '  →  ');
  }

  private accountText(ctx: CanvasRenderingContext2D, width: number) {
    if (this.accountLines?.width === width) return this.accountLines;
    const fits = (text: string, size: number) => measureText(ctx, text, { size, weight: 600 }) <= width;
    const { full, parts } = this.creditProgress;
    const progress = fits(full, 12) ? [full] : parts;
    const sources: string[] = [];
    // 先缩掉分隔留白，再按完整项目折行。
    let group: string[] = [];
    const compact = (items: string[]) => items.join('+').replace('关主奖励', '关主');
    const flush = () => {
      const spaced = group.join(' + ');
      sources.push(fits(spaced, 12) ? spaced : compact(group));
    };
    for (const part of this.sources) {
      if (group.length && (group.length === 3 || !fits(compact([...group, part]), 11))) {
        flush();
        group = [];
      }
      group.push(part);
    }
    if (group.length) flush();
    // v1.8.0：读档失败的原因和难度奖都必须完整可见。窄栏按语义断行，先计入行数再排下方内容。
    const sub = this.summary?.submit;
    const extra = (left: string, right: string) => {
      if (fits(left + right, 11)) sources.push(left + right);
      else sources.push(left, right);
    };
    if (sub?.status === 'unreadable') extra('读不到存档，', '暂时无法结算');
    else if (sub) {
      if (sub.tierBonus) extra(`${this.summary?.difficultyTier === 2 ? '噩梦' : '困难'}首次击破全部关主`, ` +${sub.tierBonus}`);
      if (sub.tierDeferred) extra('钱包放不下难度奖，', '腾出空位再过本档可领');
    }
    this.accountLines = { width, sources, progress };
    return this.accountLines;
  }

  // v1.8.0：必须项先分区。底部操作、首通入口、结果和死因、本局战绩、武器与入账不互借空间。
  // 评级、故事、历史及成就详情只用余量。极窄时标题跨栏，左列战绩与武器，右列入账与备份。
  private layout(w: number, h: number) {
    const split = w > h || h < 600 || w <= 340;
    const slim = split && w < 600;
    const tight = Math.min(w,h) <= 360;
    // v1.8.0：矮屏恢复菜单横排，优先保留 44 高的按键和两行保存警告，收紧卡片留白。
    const recovering = this.recovery.length > 0;
    const tiny = slim && h < 500;
    const dense = tiny || h < 380 || (recovering && h < 400);
    const margin = dense ? 3 : tight ? 6 : 12;
    const pad = dense ? 4 : tight ? 8 : 15;
    const gap = dense ? 4 : tight ? 6 : 10;
    const cw = Math.min(w - margin * 2, split ? 820 : 430);
    // v1.8.0：撤回备份入口后，单栏和分栏都保留原卡片高度，避免松手时误触底部按钮。
    const reserveBackup = this.showBackupNote || this.keepCardHeight;
    const shortReport = !reserveBackup && this.weapons.length <= 2;
    const maxH = split ? (slim ? 536 : shortReport ? 398 : 428) : reserveBackup ? 766 : shortReport ? 670 : 704;
    const ch = Math.min(h - margin * 2, maxH + (recovering ? 40 : 0));
    const card = { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
    const x = card.x + pad, y = card.y + pad, iw = cw - pad * 2;
    const bottom = card.y + ch - pad;
    const stacked = !split && h >= (recovering ? 740 : 720);
    const bh = h < 400 ? MIN_TOUCH : 48;
    const n = recovering ? this.recovery.length : 2;
    const space = iw - (n - 1) * gap;
    const lastW = stacked ? iw : recovering ? Math.max(130, space / n) : space / n;
    const bw = stacked ? iw : (space - lastW) / (n - 1);
    const menuY = bottom - bh - (stacked ? (bh + gap) * (n - 1) : 0);
    const actions = Array.from({length: n}, (_, i) => ({
      x: stacked ? x : x + i * (bw + gap), y: stacked ? menuY + i * (bh + gap) : menuY,
      w: i === n - 1 ? lastW : bw, h: bh,
    }));
    const foot = recovering ? { x, y: menuY - 36, w: iw, h: 34 } : null;
    const col = split ? (iw - gap * 2) / 2 : iw;
    const end = (foot?.y ?? menuY) - gap;
    // v1.8.0：回执页必须保留结果、致死建议、技能、配方、保存警告和全部操作。
    // 宽屏左边放结果与去向，右边放回执。窄屏上下排，战绩、武器和账目详情由「返回战报」展开。
    const sideReceipt = !!this.receipt && split && !slim;
    // v1.8.0：先占满 44 的入口、存档警告和金额，再排结果、建议、战绩和武器。
    // 极矮窄屏把标题与撤离合成两行，改装键挪到左列底部。详情和评级只能使用余量。
    const s = this.summary;
    const enabled = s && !saveWarning(s);
    const canNext = enabled && s.levelCleared && !s.lastLevel;
    const canWorkshop = enabled && (this.goal || this.offerBase);
    const routeW = this.receipt && slim ? this.showBackupNote && canWorkshop ? (iw - gap) / 2 : iw : col;
    const routeX = sideReceipt ? x : x + iw - routeW;
    const backup = this.showBackupNote ? { x: routeX, y: end - MIN_TOUCH, w: routeW, h: MIN_TOUCH } : null;
    const baseLeft = (tiny || (!!this.receipt && slim)) && !!backup;
    const under = backup ? backup.y - gap : end;
    const workshop = canWorkshop
      ? { x: baseLeft ? x : routeX, y: (baseLeft ? end : under) - MIN_TOUCH, w: routeW, h: MIN_TOUCH } : null;
    const accountEnd = workshop && !baseLeft ? workshop.y - gap : under;
    const receiptW = sideReceipt ? col : iw;
    const found = this.receipt ? { x: x + iw - receiptW, y: (sideReceipt ? end : accountEnd) - MIN_TOUCH,
      w: (receiptW - gap) / 2, h: MIN_TOUCH } : null;
    const dismiss = found && { ...found, x: found.x + found.w + gap };
    const available = (split ? end : accountEnd) - y;
    const rows = Math.ceil(this.weapons.length / (slim ? 1 : 2));
    const weaponH = (rows + 1) * (dense ? 15 : available < 450 ? 19 : 23) + 4;
    const statH = tiny || (dense && available < 250) ? 20 : slim ? 70 : available < 330 || dense ? 44 : 58;
    const headMax = s?.evacuated ? 144 : 202;
    const limit = available - statH - weaponH - gap - (split ? 0 : 132);
    const headH = tiny ? 94 : found
      ? Math.min(headMax, sideReceipt ? accountEnd - y : Math.max(148, found.y - y - 150))
      : Math.min(headMax, split ? limit : Math.max(148,limit), slim ? available - 206 : Infinity);
    const head = { x, y, w: slim ? iw : col, h: headH };
    const receiptY = sideReceipt ? y : y + headH;
    const receiptBox = found && { x: found.x, y: receiptY, w: receiptW, h: found.y - receiptY };
    const next = canNext ? { x, y: tiny ? y : y + (headH < 180 ? 17 : 23),
      w: tiny ? Math.round(iw / 2) : head.w, h: MIN_TOUCH } : null;
    const stats = { x, y: y + headH, w: col, h: statH };
    const weapons = { x, y: stats.y + statH, w: col, h: weaponH };
    const accountY = split ? (slim ? stats.y : y) : weapons.y + weaponH + gap;
    const account = { x: x + iw - col, y: accountY, w: col, h: accountEnd - accountY };
    const buttons = [...actions];
    if (backup) buttons.push(backup);
    if (workshop) buttons.push(workshop);
    if (next) buttons.push(next);
    // v1.8.0：回执是可选操作，排在原有去向之后，弹出时不抢走键盘焦点。
    if (found && dismiss) buttons.push(found, dismiss);
    return { card, head, stats, weapons, account, backup, retry: actions[0]!, exit: actions[1]!, actions, foot, slim,
      tiny, workshop, next, buttons, receiptBox, found, dismiss };
  }

  update(dt: number, input: Input, w: number, h: number): GameOverAction | null {
    this.time += dt;
    this.showHints = input.showKeyHints;
    this.touch = input.isTouch;
    if (this.busy || this.time < 0.35) {
      input.consumeClick();
      return null;
    }
    // v1.8.0：旋转后按新触区判定，键盘和点击走相同的出口。默认回车仍重试。
    const { buttons, backup, next, workshop, found, dismiss } = this.layout(w,h);
    // v1.8.0：只认按下时的回执、尺寸和按钮，异步下载、重试或转屏后旧触点不能确认新文件。
    const id = this.downloadId;
    input.tapTarget = this.recovery.length || found
      ? point => [id, w, h, !!found, buttons.findIndex(r => contains(r, point))].join('/') : null;
    if (input.mouseMoved) {
      const i = buttons.findIndex(r => contains(r, input.mouse));
      if (i >= 0) this.selected = i;
    }
    const n = buttons.length;
    // v1.8.0：回执关闭或入口撤回后先保留空焦点防连按，首次逆向选择从末项开始。
    if (input.pressedAny('ArrowUp', 'KeyW', 'ArrowLeft', 'KeyA')) {
      this.selected = this.selected < 0 ? n - 1 : (this.selected + n - 1) % n;
    }
    if (input.pressedAny('ArrowDown', 'KeyS', 'ArrowRight', 'KeyD')) this.selected = (this.selected + 1) % n;
    const click = input.consumeClick();
    const i = click ? buttons.findIndex(r => contains(r, click)) : input.pressedAny('Enter','Space','NumpadEnter') ? this.selected : -1;
    const button = buttons[i];
    if (button && (button === found || button === dismiss)) {
      if (click?.bounds && (!contains(button, click.bounds.min) || !contains(button, click.bounds.max))) return null;
      this.discardUntil = 0;
      if (button === found) {
        // v1.8.0：读回失败时保留按钮供重试，不承诺下次首通的提醒状态。
        const status = confirmBackupFound();
        if (status !== 'confirmed') {
          this.notice = BACKUP_ERRORS[status];
          return null;
        }
        if (this.showBackupNote) this.keepCardHeight = true;
        this.showBackupNote = false;
      }
      this.receipt = null;
      this.notice = '';
      this.selected = -1;
      return null;
    }
    const sub = this.summary?.submit;
    if (sub && !sub.saved) {
      const choice = this.recovery[i]?.action;
      if (choice) this.selected = i;
      if (choice === 'leave') {
        if (this.time < this.discardUntil) return 'menu';
        this.discardUntil = this.time + 3;
      } else if (choice) {
        this.discardUntil = 0;
        this.notice = '';
        if (choice === 'save') {
          // v1.8.0：重算后余额、奖励来源、首通提醒和可用操作都可能改变。
          // v1.8.0：同一局重试成功后仍可确认已下载的文件。只忽略这次重算产生的新成就时间差。
          const { records, newAchievements } = sub;
          const receipt = this.receipt;
          retrySave(sub);
          this.refreshResult(sub);
          if (receipt && sub.saved) {
            const achievements = { ...sub.records.achievements };
            for (const key of newAchievements) {
              if (sub.newAchievements.includes(key)) achievements[key] = records.achievements[key]!;
            }
            if (sameRecord(records, { ...sub.records, achievements })) this.receipt = receipt;
          }
          if (sub.status === 'failed') this.notice = '仍未保存，请先导出本局';
        } else {
          const id = ++this.downloadId;
          this.receipt = null;
          this.busy = downloadSave(sub.records, receipt => {
            if (id === this.downloadId) this.receipt = receipt;
          }).then(usable => {
            if (!usable && id === this.downloadId) this.notice = '仅供留存、本版不能导入，请勿清除本机数据';
          }).catch(() => {
            if (id === this.downloadId) this.notice = '导出失败，请重试';
          }).finally(() => { this.busy = null; });
        }
      }
      return null;
    }
    if (i === 0) return 'retry';
    if (i === 1) return resultExit(this.summary?.levelCleared).action;
    if (next && buttons[i] === next) return 'next';
    if (workshop && buttons[i] === workshop) return 'workshop';
    return backup && button === backup ? 'save' : null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const s = this.summary;
    if (!s) return;
    const fade = clamp(this.time / 0.35, 0, 1);
    dimScreen(ctx, w, h, 0.72 * fade);
    const { card, head, stats, weapons, account, backup, retry, exit, actions, foot, slim, tiny, workshop, next, buttons,
      receiptBox, found, dismiss } = this.layout(w,h);
    const result = outcome(s);
    drawPanel(ctx, card, null, fade, 0.98);
    drawRule(ctx, head.x, card.y + 3, card.w - 2 * (head.x - card.x), result.accent, fade);
    if (next) this.drawRoute(ctx, next, buttons.indexOf(next), fade);
    this.drawResult(ctx, s, head, result, fade, tiny, next);
    if (workshop) {
      this.drawRoute(ctx, workshop, buttons.indexOf(workshop), fade);
      const inner = { ...workshop, x: workshop.x + 5, w: workshop.w - 33 };
      const { full, parts } = this.creditProgress;
      const lines = !this.goal ? ['关卡 → 改装基地']
        : measureText(ctx,full,{size:14,weight:700}) <= inner.w ? [full] : parts.map(part => part.replace('回基地升级', '升级'));
      lines.forEach((text,i) => line(ctx, inner, lines.length === 1 ? 22 : 13 + 18*i, text, 14, TOKENS.signal, fade, 700, 'center'));
    }
    if (this.receipt && receiptBox && found && dismiss) {
      this.drawReceipt(ctx, receiptBox, this.receipt, fade);
      drawActionButton(ctx, found, '我已找到文件', 'secondary', fade,
        { size: 14, hovered: this.showHints && this.selected === buttons.indexOf(found) });
      drawActionButton(ctx, dismiss, '返回战报', 'secondary', fade,
        { size: 14, hovered: this.showHints && this.selected === buttons.indexOf(dismiss) });
    } else {
      this.drawStats(ctx, s, stats, slim, fade);
      this.drawWeapons(ctx, weapons, slim, fade);
      this.drawAccount(ctx, s, account, fade, !!workshop && !!this.goal);
    }
    if (backup) this.drawBackup(ctx, backup, fade);
    const hints = this.showHints;
    if (foot) {
      const reminder = s.submit.status === 'choice' ? '导出本局只含备份和本局进度，请先留好文件'
        : s.submit.status === 'uncertain' ? '请重新打开游戏查看存档'
        : s.submit.status === 'unreadable' ? '刷新会丢失本局，请先重试，不要刷新页面'
        : '刷新会丢失本局，请先重试或导出，不要刷新页面';
      line(ctx, foot, 8, this.receipt ? saveWarning(s) : this.notice || saveWarning(s), 13, PALETTE.hp, fade);
      line(ctx, foot, 25, reminder, 13, PALETTE.hp, fade);
      this.recovery.forEach((item, i) => {
        const label = item.action === 'leave' && this.time < this.discardUntil ? '确认放弃本局进度' : item.label;
        drawActionButton(ctx, actions[i]!, label, item.variant ?? 'secondary', fade,
          { hovered: hints && this.selected === i, spacing: 0 });
      });
      return;
    }
    drawActionButton(ctx, retry, retry.w < 170 ? '再来 · 重抽合约' : '再来一局 · 重抽合约', 'primary', fade, {
      hovered: hints && this.selected === 0, arrow: retry.w > 220, spacing: 0.04,
      hint: 'Enter', showHint: hints && this.selected === 0 && retry.w > 265,
    });
    drawActionButton(ctx, exit, resultExit(s.levelCleared).label, 'secondary', fade, {
      hovered: hints && this.selected === 1, arrow: hints && this.selected === 1,
    });
  }

  // v1.8.0：回执按实际缺关行数留位。极矮屏先去掉标题，再合并下载说明，保留文件名和错误反馈。
  private drawReceipt(ctx: CanvasRenderingContext2D, r: Rect, receipt: DownloadReceipt, a: number): void {
    const { filename, lines, gaps, hint } = receipt;
    const compact = r.h < (lines.length + gaps.length + 1) * 17;
    const intro = compact ? ['下载列表里找 ' + filename, lines[2]!] : lines;
    const title = r.h >= (intro.length + gaps.length + 2) * 24;
    const rows = [...(title ? ['本局备份'] : []), ...intro, ...gaps, this.notice || hint];
    const step = Math.min(34, r.h / rows.length);
    const first = (r.h - step * (rows.length - 1)) / 2;
    drawRule(ctx, r.x, r.y, r.w, TOKENS.steel, a);
    rows.forEach((text, i) => line(ctx, r, first + i * step, text,
      title && !i ? 20 : compact ? 13 : 15,
      text.includes(filename) ? TOKENS.signal : gaps.includes(text) || text === this.notice ? TOKENS.alarm : TOKENS.bone,
      a, 600, 'center'));
  }

  // v1.8.0：亮边和箭头标明去向，键盘聚焦与按住共用高亮。
  private drawRoute(ctx: CanvasRenderingContext2D, r: Rect, index: number, a: number): void {
    const active = isPressed(r) || (this.showHints && this.selected === index);
    ctx.save();
    ctx.globalAlpha = a;
    roundPath(ctx, r.x, r.y, r.w, r.h, 8, 0.5);
    ctx.fillStyle = rgba(TOKENS.signal, active ? 0.28 : 0.09);
    ctx.strokeStyle = rgba(TOKENS.signal, active ? 1 : 0.65);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    line(ctx, { ...r, w: r.w - 6 }, 21, '›', r.w < 200 ? 15 : 20, TOKENS.signal, a, 800, 'right');
  }

  private drawResult(ctx: CanvasRenderingContext2D, s: RunSummary, r: Rect, result: ReturnType<typeof outcome>,
    a: number, tiny: boolean, next: Rect | null): void {
    const { title, subtitle, cause, advice, accent, status } = result;
    const rating = ratingOf(s);
    const ch = CHARACTER_BY_ID.get(s.characterId ?? 'survivor');
    const compact = r.h < 180;
    const big = r.h >= 180;
    const band = compact ? 17 : 23;
    const dual = s.bossesTotal === 2;
    const level = s.levelName ?? '本关';
    const heading = dual && r.w < 310 ? level : `避难所简报 · ${level}`;
    const bosses = `关主 ${s.submit.bossesKilled}/${s.bossesTotal ?? s.submit.bossesKilled}${dual ? '（含副将）' : ''}`;
    let y: number;
    if (tiny) {
      const left = { ...r, w: Math.round(r.w / 2) };
      const right = { ...r, x: r.x + left.w + 3, w: r.w - left.w - 3 };
      line(ctx, { ...left, w: left.w - (next ? 22 : 0) }, 12, next ? '已清 · 下一关已解锁' : title, 14, accent, a, 900, 'center');
      line(ctx, { ...left, w: left.w - (next ? 22 : 0) }, 31, subtitle.replace('撤离途中倒下 · 未获撤离加成','途中倒下 · 无撤离加成'), 12, status, a, 700, 'center');
      line(ctx, right, 12, bosses, 13, accent, a, 700, 'right');
      const fatal = '死因 · ' + cause;
      const label = measureText(ctx, fatal, { size: 12, weight: 700 }) <= right.w ? fatal : cause;
      line(ctx, right, 31, cause ? label : level, 12, TOKENS.bone, a, 700, 'right');
      y = 53;
    } else {
      line(ctx, { ...r, w: r.w - (dual ? 128 : 82) }, band / 2, heading, compact ? 12 : 13, TOKENS.boneDim, a);
      line(ctx, r, band / 2, bosses, 13, accent, a, 700, 'right');
      const titleH = next ? next.h : compact ? 22 : 34;
      const titleBox = next ? { ...r, x: r.x + 8, w: r.w - 38 } : r;
      line(ctx, titleBox, band + titleH / 2, title, compact ? 18 : 24, accent, a, 900);
      y = band + titleH + (compact ? 10 : 14);
      line(ctx, r, y, subtitle, compact ? 14 : 17, status, a, 800);
      y += compact ? 17 : 23;
      if (cause) {
        line(ctx, r, y, '死因 · ' + cause, compact ? 13 : 15, TOKENS.bone, a, 700);
        y += compact ? 16 : 20;
      }
    }
    const skill = skillHint(s, this.touch);
    for (const [text,color] of [[advice && '下一局 · ' + advice,TOKENS.boneDim], [skill,TOKENS.bone],
      [s.recipe && '配方 · ' + s.recipe,TOKENS.signalHot]] as const) {
      if (!text) continue;
      line(ctx, r, y, text, 13, color, a);
      y += compact ? 16 : 20;
    }
    if (s.levelCleared && s.clearLine && y + 10 < r.h) {
      line(ctx, r, y, s.clearLine, 13, TOKENS.bone, a);
      y += 21;
    }
    if (ch && y + 13 < r.h) {
      const sprite = heroSpriteReady(ch.id);
      if (sprite) drawHeroSprite(ctx, ch.id, r.x + 10, r.y + y, 22, HERO_PORTRAIT_FRAME, 0);
      const offset = sprite ? 24 : 0;
      line(ctx, { ...r, x: r.x + offset, w: r.w - offset }, y,
        `${ch.name} · ${rating.name}　${rating.sub}`, big ? 13 : 12, TOKENS.signalHot, a);
    }
  }

  private drawStats(ctx: CanvasRenderingContext2D, s: RunSummary, r: Rect, slim: boolean, a: number): void {
    if (r.h === 20) {
      line(ctx, r, 10, `${formatTime(s.time)}  ${s.kills}杀  ${s.level}级`, 12, TOKENS.bone, a);
      return;
    }
    const stats = [
      { name: '存活时间', value: formatTime(s.time), best: s.submit.newBestTime },
      { name: '击杀', value: s.kills.toLocaleString('en-US'), best: s.submit.newBestKills },
      { name: '等级', value: String(s.level), best: false },
    ];
    stats.forEach(({name,value,best},i) => {
      if (slim) {
        const y = (i + 0.5) * r.h / 3;
        line(ctx, r, y, name, 12, TOKENS.boneDim, a);
        line(ctx, r, y, value, 14, best ? TOKENS.signal : TOKENS.bone, a, 800, 'right');
        return;
      }
      const width = (r.w - 12) / 3;
      const cell = { x: r.x + i * (width + 6), y: r.y, w: width, h: r.h - 6 };
      drawPanel(ctx, cell, null, a, 0.9);
      // v1.8.0：三栏战绩只在能完整放下时附带新纪录标签。
      const label = name + ' · 新纪录';
      line(ctx, cell, cell.h * 0.28, best && measureText(ctx,label,{size:12,weight:600}) <= width ? label : name, 12, best ? TOKENS.signal : TOKENS.boneDim, a, 600, 'center');
      line(ctx, cell, cell.h * 0.71, value, r.h < 55 ? 17 : 21, TOKENS.bone, a, 800, 'center');
    });
  }

  private drawWeapons(ctx: CanvasRenderingContext2D, r: Rect, slim: boolean, a: number): void {
    const cols = slim ? 1 : 2;
    const step = (r.h - 4) / (1 + Math.ceil(this.weapons.length / cols));
    line(ctx, r, step / 2, '本局武器', 12, TOKENS.signal, a, 700);
    this.weapons.forEach((name, i) => {
      const width = r.w / cols;
      const cell = { ...r, x: r.x + i % cols * width, w: width - 3 };
      line(ctx, cell, step * (1.5 + Math.floor(i / cols)), name, 14, TOKENS.bone, a);
    });
  }

  // v1.8.0：备份入口独立占位，与仓库的存档页签同名，提醒本身也可点。
  private drawBackup(ctx: CanvasRenderingContext2D, r: Rect, a: number): void {
    const active = isPressed(r) || (this.showHints && this.selected === 2);
    ctx.save();
    ctx.globalAlpha = a;
    roundPath(ctx,r.x,r.y,r.w,r.h,9,0.5);
    ctx.strokeStyle = rgba(TOKENS.signal, active ? 1 : 0.6);
    ctx.fillStyle = rgba(TOKENS.signal, active ? 0.18 : 0.05);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    const small = r.w < 280;
    const inner = { ...r, x: r.x + 10, w: r.w - 20 };
    const note = this.openFailed ? '仓库未打开，点此重试' : small ? '首通 · 建议导出备份' : '第一次通关 · 建议导出备份';
    line(ctx, inner, small ? 12 : 22, note, 13, this.openFailed ? TOKENS.alarm : TOKENS.bone, a, 500, small ? 'center' : 'left');
    line(ctx, inner, small ? 30 : 22, '仓库 → 存档', 14, TOKENS.signal, a, 800, small ? 'center' : 'right');
  }

  // v1.8.0：先排实付分项、余额与保存警告，再按剩余高度放合约、去向与可折叠的详情。
  private drawAccount(ctx: CanvasRenderingContext2D, s: RunSummary, r: Rect, a: number, goalButton: boolean): void {
    const sub = s.submit;
    const warning = sub.saved ? saveWarning(s) : '';
    const narrow = r.w < 260;
    const inset = narrow ? 4 : 12;
    const row = { ...r, x: r.x + inset, w: r.w - 2 * inset };
    const { sources, progress: lines } = this.accountText(ctx, row.w);
    const progress = goalButton ? [] : lines;
    const short = r.h < 155;
    const count = sources.length + progress.length + (warning ? 1 : 0);
    const top = short ? 22 : narrow ? 26 : 37;
    const step = Math.max(14, Math.min(short ? 14 : narrow ? 16 : 19, Math.floor((r.h - top - (warning || !sub.saved ? 5 : 22)) / Math.max(1,count))));
    const creditH = top + count * step + 5;
    ctx.save();
    ctx.globalAlpha = a;
    roundPath(ctx, r.x, r.y, r.w, creditH, 10);
    ctx.fillStyle = rgba(TOKENS.signal, 0.08);
    ctx.fill();
    ctx.strokeStyle = rgba(TOKENS.signal, 0.36);
    ctx.stroke();
    ctx.restore();
    const total = sub.creditsGained + sub.achievementCredits;
    const amount = Math.round(total * easeOutCubic(clamp(this.time / 0.9,0,1)));
    if (!narrow) drawCreditIcon(ctx, row.x + 10, row.y + top / 2, 10, TOKENS.signal, a);
    const offset = narrow ? 0 : 28;
    line(ctx, { ...row, x: row.x + offset }, top / 2, '本局信用点', narrow ? 12 : 15, TOKENS.bone, a);
    const numberW = row.w - (narrow ? 63 : 112);
    line(ctx, { ...row, x: row.x + row.w - numberW, w: numberW }, top / 2, sub.status === 'unreadable' ? '待结算' : amount.toLocaleString('en-US'), narrow || short ? 16 : 25, TOKENS.signal, a, 900, 'right');
    let y = top + step / 2;
    for (const source of sources) {
      line(ctx, row, y, source, narrow ? 12 : 13, TOKENS.signalHot, a);
      y += step;
    }
    for (const part of progress) {
      const style = fitTextStyle(ctx, part, row.w, { size: 13, weight: 600, color: TOKENS.bone, alpha: a, align: 'left' }, 11);
      drawText(ctx, part, row.x, row.y + y, style);
      y += step;
    }
    if (warning) line(ctx, row, y, warning, 13, TOKENS.alarm, a, 800);

    const c = s.contract;
    const name = c ? CONTRACT_DEFS[c.id].name : '无';
    const note = c?.done ? `已计入对局 · 基础 +${c.bonus}` : '未达成';
    const route = !s.levelCleared && !this.offerBase && !this.goal ? '标题 → 关卡 → 改装基地'
      : s.levelCleared && s.lastLevel ? '标题 → 关卡 → 换个难度' : '';
    const room = r.h - creditH;
    const lh = Math.min(25, Math.max(15, Math.floor((room - 6) / 4)));
    const next = (text: string, color: string): boolean => {
      if (y + lh > r.h) return false;
      line(ctx, r, y + lh / 2, text, 13, color, a);
      y += lh;
      return true;
    };
    y = creditH + (room >= 95 ? 6 : 2);
    // v1.8.0：满编按道具和被动判定。先留住结果和到账说明，进度能同行就同行，否则另起一行。
    if (c?.report) {
      const color = c.done ? TOKENS.signal : TOKENS.bone;
      const status = `合约 · ${name} ${note}`;
      const detail = narrow ? c.report.replaceAll(' ','') : c.report;
      const full = `${status} · ${detail}`;
      if (measureText(ctx,full,{size:13,weight:600}) <= r.w) next(full,color);
      else {
        if (narrow && c.done) {
          if (y + 3 * lh <= r.h) {
            next(`合约 · ${name} 达成`,color);
            next(note,color);
          } else next(`${name} 达成 +${c.bonus}`,color);
        } else next(status,color);
        next(detail,TOKENS.bone);
      }
      if (route && sub.saved && !warning) next(route,TOKENS.bone);
    } else if (narrow) {
      if (route && sub.saved && !warning) next(route,TOKENS.bone);
      if (y + 2 * lh <= r.h) {
        next(`本局合约 · ${name}`,TOKENS.boneDim);
        next(note,c?.done ? TOKENS.signal : TOKENS.boneDim);
      } else next(`合约 · ${name} ${c?.done ? '达成' : '未达成'}`, TOKENS.boneDim);
    } else {
      next(`本局合约 · ${name}　${note}`,c?.done ? TOKENS.signal : TOKENS.bone);
      if (route && sub.saved && !warning) next(route,TOKENS.bone);
    }
    const compactMutations = measureText(ctx,this.mutationLine,{size:13,weight:600}) > r.w;
    next(compactMutations ? `异变 · ${s.mutations.length} 项` : this.mutationLine,TOKENS.boneDim);
    const ids = sub.newAchievements;
    if (ids.length && y + lh <= r.h) {
      if (narrow || lh < 21 || measureText(ctx,this.badgeNames,{size:12,weight:600}) + 120 > r.w || (!s.evacuated && ids.includes('firstEvac'))) next(`新成就 · ${ids.length} 项`, TOKENS.signal);
      else {
        const badges = this.badges;
        let left = 0;
        for (const id of badges) {
          const image = loadImage(`${import.meta.env.BASE_URL}ach/${id}.webp`);
          if (!image) break;
          ctx.save();
          ctx.globalAlpha = a;
          ctx.drawImage(image,r.x + left,r.y + y + lh / 2 - 10,20,20);
          ctx.restore();
          left += 23;
        }
        const more = ids.length > badges.length ? ` 等 ${ids.length} 项` : '';
        line(ctx, { ...r, x: r.x + left, w: r.w - left }, y + lh / 2, (left ? '' : '成就 · ') + this.badgeNames + more, 12, TOKENS.signal, a);
        y += lh;
      }
    }
    const rec = sub.records;
    if (!narrow) next(`历史最佳 ${formatTime(rec.bestTime)} · ${rec.bestKills} 击杀 · 共 ${rec.runs} 局`, TOKENS.steel);
  }
}
